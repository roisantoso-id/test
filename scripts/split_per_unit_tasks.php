<?php
/**
 * 把已有的"1 任务 + N 个申请人"老结构拆分成 N 个任务（每任务 1 位申请人）。
 *
 * 拆分规则：
 *   - 原 task id 保留 → 变成 #1 任务（保留 delivery_files、vendor_portal、step_progress 等）
 *   - 申请人 #2..#N 复制原任务核心字段，但 applicants 只保留对应那 1 位
 *   - 新任务 status 复用原 task 状态；assigned_to / assigned_team 复用
 *   - service_name 加 " · 申请人#N" 后缀
 *   - 设置 unit_key=申请人 idx（字符串），collection_mode='per_unit'
 *
 * 已经只有 1 位申请人 / applicants 为空 / unit_key 已设置 的任务跳过
 *
 * 用法（生产）：
 *   cd /www/wwwroot/os.bantuqifu.com
 *   cp data/bantucrm.db data/bantucrm.db.bak_$(date +%F_%H%M)
 *   php scripts/split_per_unit_tasks.php       # dry run 预览
 *   php scripts/split_per_unit_tasks.php --apply  # 真正写入
 */

require_once __DIR__ . '/../config/database.php';

// Inline 复制 handler.php 里的命名 helper（handler.php include 即触发路由分发，CLI 下不能直接复用）
function taskServiceNameWithApplicant(string $base, $unitKey, array $applicant): string {
    $idx = (int)$unitKey ?: (int)($applicant['idx'] ?? 1);
    $zh = trim((string)($applicant['name_zh'] ?? ''));
    $py = trim((string)($applicant['name_pinyin'] ?? ''));
    if ($zh && $py) return $base . ' · ' . $zh . '(' . $py . ')#' . $idx;
    if ($zh) return $base . ' · ' . $zh . '#' . $idx;
    if ($py) return $base . ' · ' . $py . '#' . $idx;
    return $base . ' · 申请人#' . $idx;
}
function stripTaskApplicantSuffix(string $serviceName): string {
    return preg_replace('/\s*·\s*[^·]*#\d+\s*$/u', '', $serviceName) ?? $serviceName;
}

$apply = in_array('--apply', $argv ?? [], true);
$pdo = Database::getInstance()->getConnection();

// 拉所有 applicants 长度 > 1 的任务
$rows = $pdo->query("SELECT * FROM delivery_tasks
                     WHERE applicants IS NOT NULL
                       AND applicants != ''
                       AND applicants != '[]'
                     ORDER BY id")->fetchAll(PDO::FETCH_ASSOC);

$plan = []; // [{taskId, applicants:[..], serviceName}]
foreach ($rows as $r) {
    $apps = json_decode($r['applicants'] ?? '[]', true);
    if (!is_array($apps) || count($apps) <= 1) continue;
    // 已经设置过 unit_key 的（说明可能是新建后又被回滚）跳过
    if (!empty($r['unit_key'])) continue;
    $plan[] = [
        'task' => $r,
        'applicants' => $apps,
    ];
}

if (empty($plan)) {
    echo "没有需要拆分的任务。\n";
    exit(0);
}

echo (count($plan)) . " 条任务需要拆分（每条 " . array_sum(array_map(fn($p) => count($p['applicants']) - 1, $plan)) . " 个新增）\n\n";

foreach ($plan as $p) {
    $t = $p['task'];
    $apps = $p['applicants'];
    $count = count($apps);
    $base = (string)($t['service_name'] ?? '');
    echo "  [#{$t['id']}] {$base}（{$count} 位申请人 → 拆成 {$count} 个任务）\n";
}

if (!$apply) {
    echo "\n[dry-run] 加 --apply 真正执行。\n";
    exit(0);
}

echo "\n开始拆分...\n";
$pdo->beginTransaction();
try {
    foreach ($plan as $p) {
        $t = $p['task'];
        $apps = $p['applicants'];
        $base = (string)($t['service_name'] ?? '');

        // 第一位申请人 → 更新原 task
        $first = $apps[0];
        $firstIdx = (int)($first['idx'] ?? 1);
        $firstApplicants = json_encode([$first], JSON_UNESCAPED_UNICODE);
        $firstServiceName = taskServiceNameWithApplicant($base, (string)$firstIdx, $first);

        $u = $pdo->prepare("UPDATE delivery_tasks
                            SET service_name = ?, applicants = ?, unit_key = ?, collection_mode = 'per_unit', updated_at = (datetime('now','localtime'))
                            WHERE id = ?");
        $u->execute([$firstServiceName, $firstApplicants, (string)$firstIdx, $t['id']]);
        echo "  [#{$t['id']}] 更新为「{$firstServiceName}」\n";

        // 其余申请人 → 新建任务
        for ($i = 1; $i < count($apps); $i++) {
            $ap = $apps[$i];
            $idx = (int)($ap['idx'] ?? ($i + 1));
            $newApplicants = json_encode([$ap], JSON_UNESCAPED_UNICODE);
            $newServiceName = taskServiceNameWithApplicant($base, (string)$idx, $ap);
            // 复制原 task 大部分字段；不复制 vendor_portal_token（每位独立）/ delivery_files（留在 #1，避免重复显示）
            $insert = $pdo->prepare("INSERT INTO delivery_tasks
                (opportunity_id, opportunity_name, customer_name, product_id, service_name, service_code,
                 assigned_team, assigned_dispatcher_id, assigned_to, status,
                 delivery_steps, step_progress, required_delivery_documents,
                 created_by, assigned_at, started_at, applicants, unit_key, collection_mode)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'per_unit')");
            $insert->execute([
                $t['opportunity_id'],
                $t['opportunity_name'],
                $t['customer_name'],
                $t['product_id'],
                $newServiceName,
                $t['service_code'],
                $t['assigned_team'],
                $t['assigned_dispatcher_id'] ?? 0,
                $t['assigned_to'] ?? null,
                $t['status'],
                $t['delivery_steps'],
                $t['step_progress'],
                $t['required_delivery_documents'],
                $t['created_by'],
                $t['assigned_at'],
                $t['started_at'],
                $newApplicants,
                (string)$idx,
            ]);
            $newId = (int)$pdo->lastInsertId();
            echo "  [#{$t['id']}] → 新建 #{$newId}「{$newServiceName}」\n";
        }
    }
    $pdo->commit();
    echo "\n完成。\n";
} catch (Exception $e) {
    $pdo->rollBack();
    echo "失败：" . $e->getMessage() . "\n";
    exit(1);
}
