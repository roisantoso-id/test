<?php
// 批量去掉 products.required_documents 里每项资料名开头的人工编号（1. / 2、/ （3）/ 4) 等）。
// 系统在很多地方会自动编号，手填的编号会重复。
//
// 用法（生产）：
//   cd /www/wwwroot/os.bantuqifu.com
//   php scripts/strip_doc_numbering.php          # 预演（dry-run），只打印将要改的内容
//   php scripts/strip_doc_numbering.php --apply   # 真正写库

require_once __DIR__ . '/../config/database.php';

$apply = in_array('--apply', $argv, true);
$pdo = Database::getInstance()->getConnection();

// 去掉开头编号：可选括号 + 数字 + 可选括号 + 可选分隔符(. 、． ) ） : ： , ) + 空格
// 例： "1.护照" "2、证件照" "（3）itas" "4) 手持照" "5：邮箱"  →  "护照" / "证件照" / ...
function stripNum(string $name): string {
    $s = trim($name);
    // 至少要有"数字 + 分隔符/括号"才剥，避免误伤纯文字开头
    $new = preg_replace('/^\s*[\(（]?\s*\d+\s*[\)）]?\s*[.．、，:：)]\s*/u', '', $s);
    if ($new === null) return $s;
    $new = trim($new);
    // 剥完为空（极端：资料名就叫"1."）则保留原值
    return $new !== '' ? $new : $s;
}

$rows = $pdo->query("SELECT id, code, name_zh, required_documents FROM products WHERE required_documents IS NOT NULL AND required_documents != ''")->fetchAll(PDO::FETCH_ASSOC);

$changed = 0;
$upd = $pdo->prepare("UPDATE products SET required_documents = ?, updated_at = (datetime('now','+7 hours')) WHERE id = ?");

foreach ($rows as $r) {
    $raw = (string)$r['required_documents'];
    $new = null;
    $touched = false;

    $parsed = json_decode($raw, true);
    if (is_array($parsed)) {
        // JSON 数组形式 [{name,type},...]
        foreach ($parsed as &$d) {
            if (is_array($d) && isset($d['name'])) {
                $stripped = stripNum((string)$d['name']);
                if ($stripped !== (string)$d['name']) { $d['name'] = $stripped; $touched = true; }
            }
        }
        unset($d);
        if ($touched) $new = json_encode($parsed, JSON_UNESCAPED_UNICODE);
    } else {
        // 行格式 name|type[|source]
        $lines = preg_split('/\r?\n/', $raw);
        $outLines = [];
        foreach ($lines as $line) {
            $parts = explode('|', $line);
            $name = $parts[0] ?? '';
            $stripped = stripNum($name);
            if ($stripped !== trim($name)) $touched = true;
            $parts[0] = $stripped;
            $outLines[] = implode('|', $parts);
        }
        if ($touched) $new = implode("\n", $outLines);
    }

    if ($touched && $new !== null && $new !== $raw) {
        $changed++;
        echo "── #{$r['id']} [{$r['code']}] {$r['name_zh']}\n";
        echo "  旧: " . str_replace("\n", " / ", $raw) . "\n";
        echo "  新: " . str_replace("\n", " / ", $new) . "\n";
        if ($apply) $upd->execute([$new, $r['id']]);
    }
}

echo "\n" . ($apply ? "已写库" : "预演（未写库，加 --apply 才真正修改）") . "：共 {$changed} 个产品需要清理。\n";
