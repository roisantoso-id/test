<?php
/**
 * 存量 PT PMA / PMDN 商机迁移脚本
 *
 * 用途：
 *   - 启用 schema (pt_company_v1) 之前已存在的 PT PMA / PMDN 商机
 *   - 它们的 opportunity_documents 表里有大量中文 doc_name 的旧文件（"董事 1 KTP" 等）
 *   - 这些文件本身保留（不动），但需要在 opportunity_form_data 写一个空数据行，
 *     让前端 SchemaRenderer 加载时不会一片空白报错
 *
 * 做的事：
 *   1. 找所有 quotation_items 关联的 product 的 document_schema_code = 'pt_company_v1'
 *   2. 对每个这样的 (opportunity_id, quotation_item_id) 组合，如果 opportunity_form_data
 *      没有记录，插入一行 data_json='{}', legacy_migrated=1
 *   3. 旧的 opportunity_documents 文件不动（doc_name 是中文，新 UI 里"找不到对应字段"
 *      但文件仍可以从老的资料 list 看到——已切换的商机若想看老文件，可在数据库查 SQL）
 *
 * 用法：
 *   php scripts/migrate_pt_company_schema.php          # 干跑（不写入）
 *   php scripts/migrate_pt_company_schema.php --apply  # 真正写入
 */

require_once __DIR__ . '/../config/database.php';

$apply = in_array('--apply', $argv ?? [], true);

echo "=== PT PMA/PMDN 商机 schema 迁移 ===\n";
echo "模式: " . ($apply ? "WRITE" : "DRY RUN（加 --apply 才真改）") . "\n\n";

$pdo = Database::getInstance()->getConnection();

// 1) 找所有引用 pt_company_v1 schema 的产品
$prodStmt = $pdo->query("SELECT id, code, name_zh FROM products WHERE document_schema_code = 'pt_company_v1'");
$products = $prodStmt->fetchAll();
if (empty($products)) {
    echo "没有产品启用 pt_company_v1 schema。请先去「服务定价」把 PT PMA / PT PMDN 的「结构化文档 Schema」改成 pt_company_v1。\n";
    exit(0);
}
echo "启用 schema 的产品：\n";
foreach ($products as $p) {
    echo "  - [{$p['id']}] {$p['code']} {$p['name_zh']}\n";
}
echo "\n";

$productIds = array_map(fn($p) => (int)$p['id'], $products);
$placeholders = implode(',', array_fill(0, count($productIds), '?'));

// 2) 找所有引用这些产品的 quotation_items
$qiStmt = $pdo->prepare("SELECT qi.id as quotation_item_id, qi.opportunity_id, qi.product_id,
                                qi.service_name, qi.quantity,
                                o.name as opportunity_name
                         FROM quotation_items qi
                         JOIN opportunities o ON o.id = qi.opportunity_id
                         WHERE qi.product_id IN ($placeholders)
                         ORDER BY o.id, qi.id");
$qiStmt->execute($productIds);
$items = $qiStmt->fetchAll();

if (empty($items)) {
    echo "没有商机使用这些产品。\n";
    exit(0);
}

echo "找到 " . count($items) . " 个商机服务条目需要处理：\n";
$inserted = 0;
$skipped = 0;
foreach ($items as $it) {
    // 检查是否已有 opportunity_form_data
    $check = $pdo->prepare("SELECT id FROM opportunity_form_data WHERE opportunity_id=? AND quotation_item_id=? AND unit_key=?");
    $check->execute([(int)$it['opportunity_id'], (int)$it['quotation_item_id'], '']);
    $exists = $check->fetch();

    // 统计这个条目下已有的 opportunity_documents 数量
    $docCnt = $pdo->prepare("SELECT COUNT(*) FROM opportunity_documents WHERE opportunity_id=? AND product_id=?");
    $docCnt->execute([(int)$it['opportunity_id'], (int)$it['product_id']]);
    $oldDocsCount = (int)$docCnt->fetchColumn();

    $status = $exists ? '已迁移' : '待迁移';
    echo "  - opp[{$it['opportunity_id']}] {$it['opportunity_name']} · qi[{$it['quotation_item_id']}] {$it['service_name']} · 老文件 {$oldDocsCount} 条 · $status\n";

    if ($exists) { $skipped++; continue; }

    if ($apply) {
        $ins = $pdo->prepare("INSERT INTO opportunity_form_data
            (opportunity_id, quotation_item_id, unit_key, schema_code, schema_version, data_json, legacy_migrated)
            VALUES (?, ?, '', 'pt_company_v1', '1.0', '{}', 1)");
        $ins->execute([(int)$it['opportunity_id'], (int)$it['quotation_item_id']]);
        $inserted++;
    } else {
        $inserted++;
    }
}

echo "\n=== 结果 ===\n";
echo "新增 opportunity_form_data 行: $inserted\n";
echo "跳过（已存在）: $skipped\n";

if (!$apply) {
    echo "\n这是干跑。确认无误后加 --apply 真正执行：\n";
    echo "  php scripts/migrate_pt_company_schema.php --apply\n";
} else {
    echo "\n迁移完成。\n";
    echo "提示：旧的 opportunity_documents 中文 doc_name 文件不会自动迁到 schema 字段位置，\n";
    echo "      销售在新 UI 看到的是空表单，需要根据老文件内容手动重填结构化字段。\n";
    echo "      老文件本身仍可在 DB 直接查 SELECT * FROM opportunity_documents WHERE opportunity_id=X。\n";
}
