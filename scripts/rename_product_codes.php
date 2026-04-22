<?php
/**
 * 把 products.code 里带数字 4 的编号全部替换为不含 4 的最近连续编号。
 *
 * 规则：按当前 code 字典序稳定排序，然后 ID001, ID002, ID003, ID005...
 * 遇到含 '4' 的数字（4, 14, 24, 40-49, ..., 140-149 等）一律跳过。
 *
 * 用法（服务器上执行）：
 *   php scripts/rename_product_codes.php --confirm=YES
 *
 * 不加 --confirm 仅预览映射，不落库。
 */

$confirm = null;
foreach ($argv as $a) {
    if (strpos($a, '--confirm=') === 0) $confirm = substr($a, strlen('--confirm='));
}
$dryRun = ($confirm !== 'YES');

$root = dirname(__DIR__);
require_once $root . '/config/database.php';
$pdo = Database::getInstance()->getConnection();
$pdo->setAttribute(PDO::ATTR_ERRMODE, PDO::ERRMODE_EXCEPTION);

echo ($dryRun ? '[DRY RUN] ' : '[APPLY] ') . "开始处理 products.code\n";

$rows = $pdo->query("SELECT id, code FROM products ORDER BY code ASC")->fetchAll();
echo '共 ' . count($rows) . " 条产品\n";

$cursor = 1;
$remap = [];
$unchanged = 0;

foreach ($rows as $r) {
    while (strpos((string)$cursor, '4') !== false) $cursor++;
    $newCode = 'ID' . str_pad((string)$cursor, 3, '0', STR_PAD_LEFT);
    if ($r['code'] !== $newCode) {
        $remap[] = ['id' => (int)$r['id'], 'old' => $r['code'], 'new' => $newCode];
    } else {
        $unchanged++;
    }
    $cursor++;
}

echo "变更 " . count($remap) . " 条，保持不变 $unchanged 条\n";
foreach (array_slice($remap, 0, 20) as $m) {
    echo "  #{$m['id']} {$m['old']} → {$m['new']}\n";
}
if (count($remap) > 20) echo '  ... 以及其他 ' . (count($remap) - 20) . " 条\n";

if ($dryRun) {
    echo "\n⚠ 这是预览，未落库。执行：php scripts/rename_product_codes.php --confirm=YES\n";
    exit(0);
}

if (empty($remap)) {
    echo "无变更。\n";
    exit(0);
}

// 两步走：先统一改成临时编码避免唯一冲突，再改成目标
$pdo->beginTransaction();
try {
    $tmp = $pdo->prepare("UPDATE products SET code=? WHERE id=?");
    foreach ($remap as $m) {
        $tmp->execute(['__TMP_' . $m['id'], $m['id']]);
    }
    foreach ($remap as $m) {
        $tmp->execute([$m['new'], $m['id']]);
    }
    $pdo->commit();
    echo "\n✅ 完成：已更新 " . count($remap) . " 条 code\n";
} catch (Exception $e) {
    $pdo->rollBack();
    fwrite(STDERR, "❌ 失败，已回滚：" . $e->getMessage() . "\n");
    exit(1);
}
