<?php
// 清理老数据里 products.required_documents 的 |upstream / @upstream / company_reg / @company 标记。
// upstream 机制已废弃：所有 required_documents 一律按客户提交。
//
// 用法（生产）：
//   cd /www/wwwroot/os.bantuqifu.com
//   php scripts/strip_upstream.php

require_once __DIR__ . '/../config/database.php';

$pdo = Database::getInstance()->getConnection();
$rows = $pdo->query("SELECT id, name_zh, required_documents FROM products WHERE required_documents IS NOT NULL AND required_documents != ''")->fetchAll(PDO::FETCH_ASSOC);

$changed = 0;
foreach ($rows as $r) {
    $raw = (string)$r['required_documents'];
    $new = $raw;

    // JSON 形式：去掉每项的 source 字段
    $parsed = json_decode($raw, true);
    if (is_array($parsed)) {
        $touched = false;
        foreach ($parsed as &$d) {
            if (is_array($d) && array_key_exists('source', $d)) {
                unset($d['source']);
                $touched = true;
            }
        }
        unset($d);
        if ($touched) {
            $new = json_encode($parsed, JSON_UNESCAPED_UNICODE);
        }
    } else {
        // 行式：name|type|source —— 把第三段 source（若为 upstream 系列）剔掉
        $lines = preg_split('/\r?\n/', $raw);
        $out = [];
        foreach ($lines as $line) {
            $parts = explode('|', $line);
            if (count($parts) >= 3) {
                $src = strtolower(trim($parts[2]));
                if (in_array($src, ['upstream', '@upstream', 'company_reg', '@company'], true)) {
                    $parts = array_slice($parts, 0, 2);
                }
            }
            $out[] = implode('|', $parts);
        }
        $new = implode("\n", $out);
    }

    if ($new !== $raw) {
        $stmt = $pdo->prepare("UPDATE products SET required_documents = ? WHERE id = ?");
        $stmt->execute([$new, (int)$r['id']]);
        $changed++;
        echo "更新产品 #{$r['id']} {$r['name_zh']}\n";
    }
}

echo "完成，共更新 {$changed} 条产品。\n";
