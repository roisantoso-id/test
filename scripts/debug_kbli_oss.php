<?php
/**
 * 一次性调试：直接 curl OSS，打印完整响应让我看结构
 *
 * 用法： php scripts/debug_kbli_oss.php 46642
 */

$code = $argv[1] ?? '46642';

$endpoints = [
    'gw.autocomplete.id' => 'https://gw.oss.go.id/v2/portal/autocomplete?kategori=kbli&search=' . urlencode($code) . '&lang=id&localization=id',
    'gw.autocomplete.en' => 'https://gw.oss.go.id/v2/portal/autocomplete?kategori=kbli&search=' . urlencode($code) . '&lang=en&localization=en',
    'oss.proxy.search'   => 'https://oss.go.id/api/proxy/v1/kbli/v1/kbli/search?term=' . urlencode($code) . '&limit=5',
];

foreach ($endpoints as $name => $url) {
    echo "==================================================\n";
    echo "[$name]\n";
    echo "URL: $url\n\n";

    $ch = curl_init($url);
    curl_setopt_array($ch, [
        CURLOPT_RETURNTRANSFER => true,
        CURLOPT_HEADER => true,
        CURLOPT_TIMEOUT => 10,
        CURLOPT_FOLLOWLOCATION => true,
        CURLOPT_SSL_VERIFYPEER => true,
        CURLOPT_HTTPHEADER => [
            'Accept: application/json',
            'Accept-Language: id,en;q=0.9',
            'User-Agent: Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0',
            'Referer: https://oss.go.id/',
            'Origin: https://oss.go.id',
        ],
    ]);
    $resp = curl_exec($ch);
    $httpCode = curl_getinfo($ch, CURLINFO_HTTP_CODE);
    $headerSize = curl_getinfo($ch, CURLINFO_HEADER_SIZE);
    $err = curl_error($ch);
    curl_close($ch);

    echo "HTTP Status: $httpCode\n";
    if ($err) echo "curl error: $err\n";

    $headers = substr($resp, 0, $headerSize);
    $body = substr($resp, $headerSize);

    echo "\n--- Response Headers ---\n";
    echo trim($headers) . "\n";

    echo "\n--- Body (前 2000 字符) ---\n";
    echo substr($body, 0, 2000) . "\n";

    if (strlen($body) > 2000) echo "\n... (截断，原文 " . strlen($body) . " 字符)\n";

    // 尝试 JSON 解析
    $json = json_decode($body, true);
    if (is_array($json)) {
        echo "\n--- JSON 结构（顶层 keys）---\n";
        echo implode(', ', array_keys($json)) . "\n";
        if (isset($json['data']) && is_array($json['data'])) {
            echo "data 是数组，共 " . count($json['data']) . " 条\n";
            if (count($json['data']) > 0 && is_array($json['data'][0])) {
                echo "首条 keys: " . implode(', ', array_keys($json['data'][0])) . "\n";
                echo "首条 raw: " . json_encode($json['data'][0], JSON_UNESCAPED_UNICODE | JSON_PRETTY_PRINT) . "\n";
            }
        }
    } else {
        echo "\n[非 JSON 响应]\n";
    }
    echo "\n";
}
