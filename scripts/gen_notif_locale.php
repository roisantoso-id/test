<?php
// 从 api/notif_templates.php 读取，生成 3 个 locale 文件需要插入的 JS 键值对
// 输出：写到 /tmp/notif_zh.txt /tmp/notif_en.txt /tmp/notif_id.txt
require __DIR__ . '/../api/notif_templates.php';

function convertBraces(string $s): string {
    // PHP 模板用 {{var}} → 前端 react-intl 用 {var}
    return preg_replace('/\{\{(\w+)\}\}/', '{$1}', $s);
}

function escapeJs(string $s): string {
    // 字符串里的 ' 转义；保留中文
    return str_replace(["\\", "'", "\n"], ["\\\\", "\\'", "\\n"], $s);
}

$tpls = notif_templates();
foreach (['zh' => 'zh', 'en' => 'en', 'id' => 'id'] as $shortKey => $loc) {
    $lines = [];
    foreach ($tpls as $key => $byLang) {
        $entry = $byLang[$loc] ?? $byLang['zh'];
        $title = escapeJs(convertBraces($entry['title']));
        $content = escapeJs(convertBraces($entry['content']));
        $lines[] = "  'notif.tpl.{$key}.title': '{$title}',";
        $lines[] = "  'notif.tpl.{$key}.content': '{$content}',";
    }
    file_put_contents("/tmp/notif_{$shortKey}.txt", implode("\n", $lines) . "\n");
    echo "Wrote /tmp/notif_{$shortKey}.txt (" . count($lines) . " lines)\n";
}
