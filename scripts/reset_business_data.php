<?php
/**
 * 上线前一次性清理业务流水数据。
 *
 * 清理范围（主数据保留）：
 *   - 商机 + 报价 + 客户提交资料 + 商机附件 + 付款凭证 + 跟进 + 利润 + 流转记录
 *   - 合同、发票、旧财务
 *   - 交付任务 + 任务成本
 *   - 供应商/销售/执行/渠道 四类提成与结算
 *   - 线索 + 线索跟进
 *   - 邮件收件箱 + 邮件附件
 *   - 通知 + 活动流
 *
 * 保留：users / role_permissions / sales_teams / customers / products /
 *       channels / vendors / product_vendors / vendor_categories /
 *       customer_sources / payment_accounts / system_settings /
 *       login_logs / operation_logs
 *
 * 同时清理：
 *   - 上述表里记录的 oss:// 对象（OSS 端删除）
 *   - data/uploads/ 下的业务子目录（本地文件删除）
 *
 * 用法（服务器上执行）：
 *   php scripts/reset_business_data.php --confirm=YES-WIPE
 *
 * 执行前会自动备份数据库到 data/bantucrm.db.bak.YYYYMMDD_HHMMSS
 */

// -------------------- 解析参数 --------------------
$confirm = null;
foreach ($argv as $a) {
    if (strpos($a, '--confirm=') === 0) {
        $confirm = substr($a, strlen('--confirm='));
    }
}

if ($confirm !== 'YES-WIPE') {
    fwrite(STDERR, "危险操作！不会自动执行。\n");
    fwrite(STDERR, "用法: php scripts/reset_business_data.php --confirm=YES-WIPE\n");
    exit(1);
}

$root = dirname(__DIR__);
require_once $root . '/config/database.php';

// -------------------- 1. 定位 DB + 备份 --------------------
$dbPath = $root . '/data/bantucrm.db';
if (!file_exists($dbPath)) {
    fwrite(STDERR, "DB 文件不存在: $dbPath\n");
    exit(1);
}
$stamp = date('Ymd_His');
$backup = $dbPath . '.bak.' . $stamp;
if (!copy($dbPath, $backup)) {
    fwrite(STDERR, "备份失败: $backup\n");
    exit(1);
}
echo "✅ 已备份 DB → $backup\n";

$pdo = Database::getInstance()->getConnection();
$pdo->setAttribute(PDO::ATTR_ERRMODE, PDO::ERRMODE_EXCEPTION);

// -------------------- 2. 收集 OSS key --------------------
echo "\n📦 扫描待删 OSS 对象...\n";
$ossCollect = [];
$pick = function (string $sql) use ($pdo, &$ossCollect) {
    try {
        $rows = $pdo->query($sql)->fetchAll(PDO::FETCH_COLUMN);
        foreach ($rows as $p) {
            if (is_string($p) && strpos($p, 'oss://') === 0) {
                $ossCollect[$p] = true;
            }
        }
    } catch (PDOException $e) {
        // 表或列可能不存在，忽略
    }
};
$pick("SELECT file_path FROM opportunity_documents WHERE file_path IS NOT NULL");
$pick("SELECT file_path FROM opportunity_files WHERE file_path IS NOT NULL");
$pick("SELECT receipt_file_path FROM opportunity_payments WHERE receipt_file_path IS NOT NULL");
$pick("SELECT voucher_file_path FROM opportunity_payments WHERE voucher_file_path IS NOT NULL");
$pick("SELECT invoice_file_path FROM opportunity_payments WHERE invoice_file_path IS NOT NULL");
$pick("SELECT file_path FROM mailbox_attachments WHERE file_path IS NOT NULL");
$pick("SELECT receipt_file_path FROM task_costs WHERE receipt_file_path IS NOT NULL");
$pick("SELECT delivery_file_path FROM delivery_tasks WHERE delivery_file_path IS NOT NULL");
echo "  找到 " . count($ossCollect) . " 个 OSS 对象\n";

// -------------------- 3. 执行 DB DELETE --------------------
$tables = [
    // 子表先删
    'task_costs',
    'delivery_tasks',
    'opportunity_payments',
    'opportunity_profits',
    'opportunity_transfers',
    'opportunity_followups',
    'opportunity_documents',
    'opportunity_files',
    'quotation_items',
    'contracts',
    'invoices',
    'finance',
    'executor_commissions',
    'vendor_settlements',
    'commission_settlements',
    'executor_commission_settlements',
    'channel_commissions',
    'channel_settlements',
    'mailbox_attachments',
    'mailbox_messages',
    'notifications',
    'activities',
    'lead_followups',
    'leads',
    // 主表最后
    'opportunities',
];

echo "\n🗑  清空业务表...\n";
$pdo->beginTransaction();
try {
    $pdo->exec("PRAGMA foreign_keys = OFF");
    foreach ($tables as $t) {
        try {
            $cnt = (int)$pdo->query("SELECT COUNT(*) FROM $t")->fetchColumn();
            $pdo->exec("DELETE FROM $t");
            echo "  $t: $cnt → 0\n";
        } catch (PDOException $e) {
            echo "  $t: 跳过（" . $e->getMessage() . "）\n";
        }
    }
    try {
        $pdo->exec("DELETE FROM sqlite_sequence WHERE name IN ('" . implode("','", $tables) . "')");
    } catch (PDOException $e) {}
    $pdo->exec("PRAGMA foreign_keys = ON");
    $pdo->commit();
    echo "✅ DB 清理完成\n";
} catch (Exception $e) {
    $pdo->rollBack();
    fwrite(STDERR, "❌ DB 清理失败: " . $e->getMessage() . "\n");
    exit(1);
}

// VACUUM 回收空间（不能在事务里跑）
try {
    $pdo->exec("VACUUM");
    echo "✅ VACUUM 完成\n";
} catch (PDOException $e) {
    echo "⚠️  VACUUM 失败: " . $e->getMessage() . "\n";
}

// -------------------- 4. 删 OSS 对象 --------------------
if (!empty($ossCollect)) {
    echo "\n☁️  删除 OSS 对象...\n";
    require_once $root . '/includes/oss.php';
    try {
        $client = ossClient($pdo);
        $cfg = ossGetConfig($pdo);
        if (!$client || !$cfg) {
            echo "  ⚠️  OSS 未配置，跳过 OSS 删除\n";
        } else {
            $bucket = $cfg['bucket'];
            $ok = 0; $fail = 0;
            foreach (array_keys($ossCollect) as $oss) {
                // 解析 oss://bucket/key
                if (!preg_match('#^oss://([^/]+)/(.+)$#', $oss, $m)) {
                    $fail++;
                    continue;
                }
                $b = $m[1]; $key = $m[2];
                try {
                    $client->deleteObject($b, $key);
                    $ok++;
                } catch (Exception $e) {
                    $fail++;
                    echo "  ❌ $oss: " . $e->getMessage() . "\n";
                }
            }
            echo "  删除成功 $ok / 失败 $fail\n";
        }
    } catch (Exception $e) {
        echo "  ⚠️  OSS 客户端初始化失败: " . $e->getMessage() . "\n";
    }
}

// -------------------- 5. 清本地 uploads 业务子目录 --------------------
echo "\n📁 清理 data/uploads/ 业务子目录...\n";
$uploadDir = $root . '/data/uploads';
$keepSubdirs = []; // 目前没有要保留的业务子目录，全清
if (is_dir($uploadDir)) {
    $subs = scandir($uploadDir);
    foreach ($subs as $sub) {
        if ($sub === '.' || $sub === '..') continue;
        $full = $uploadDir . '/' . $sub;
        if (!is_dir($full)) continue;
        if (in_array($sub, $keepSubdirs, true)) {
            echo "  保留: $sub\n";
            continue;
        }
        rrmdir($full);
        echo "  已删: $sub\n";
    }
} else {
    echo "  无 uploads 目录，跳过\n";
}

function rrmdir(string $dir): void {
    if (!is_dir($dir)) return;
    $items = scandir($dir);
    foreach ($items as $it) {
        if ($it === '.' || $it === '..') continue;
        $p = $dir . '/' . $it;
        is_dir($p) ? rrmdir($p) : @unlink($p);
    }
    @rmdir($dir);
}

// -------------------- 6. 验证 --------------------
echo "\n📊 清理后行数：\n";
$verify = [
    'opportunities', 'quotation_items', 'contracts', 'opportunity_payments',
    'delivery_tasks', 'task_costs', 'invoices', 'finance',
    'executor_commissions', 'vendor_settlements',
    'commission_settlements', 'executor_commission_settlements',
    'channel_commissions', 'channel_settlements',
    'mailbox_messages', 'mailbox_attachments',
    'notifications', 'activities',
    'leads', 'lead_followups',
];
foreach ($verify as $t) {
    try {
        $c = (int)$pdo->query("SELECT COUNT(*) FROM $t")->fetchColumn();
        echo "  $t = $c\n";
    } catch (PDOException $e) {
        echo "  $t = (不存在)\n";
    }
}

echo "\n✅ 全部完成。备份文件: $backup\n";
echo "   如需回滚: cp $backup $dbPath\n";
