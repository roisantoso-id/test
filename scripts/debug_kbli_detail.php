<?php
/**
 * 探测 OSS 是否有"KBLI 详情"endpoint，能返回 risk_level / description
 * 用法： php scripts/debug_kbli_detail.php 46642
 *
 * 试 ~10 个常见路径，凡是 200 + JSON 都打印响应让我看
 */

$code = $argv[1] ?? '46642';

$candidates = [
    // gw 网关常见模式
    'gw.kbli.detail.path'      => "https://gw.oss.go.id/v2/portal/kbli/$code",
    'gw.kbli.detail.query'     => "https://gw.oss.go.id/v2/portal/kbli?kbli=$code",
    'gw.kbli.search'           => "https://gw.oss.go.id/v2/portal/search?kategori=kbli&search=$code&lang=id",
    'gw.kbli.risk'             => "https://gw.oss.go.id/v2/portal/kbli/risk?kbli=$code",
    'gw.risk.kbli'             => "https://gw.oss.go.id/v2/portal/risk-kbli?kbli=$code",
    'gw.lihatkbli'             => "https://gw.oss.go.id/v2/portal/lihat-kbli?kbli=$code",
    'gw.kbli.show'             => "https://gw.oss.go.id/v2/portal/kbli/show/$code",
    'gw.detail.kbli'           => "https://gw.oss.go.id/v2/portal/detail-kbli?kbli=$code",
    'gw.kbli.risk.detail'      => "https://gw.oss.go.id/v2/portal/risk-kbli/detail?kbli=$code",
    'gw.v1.kbli'               => "https://gw.oss.go.id/v1/portal/kbli/$code",
    'gw.kbli.byKode'           => "https://gw.oss.go.id/v2/portal/kbli/byKode/$code",
    // 内部 master 数据模式
    'gw.master.kbli'           => "https://gw.oss.go.id/v2/portal/master/kbli/$code",
    'gw.master.kbli.q'         => "https://gw.oss.go.id/v2/portal/master/kbli?kbli=$code",
];

foreach ($candidates as $name => $url) {
    $ch = curl_init($url);
    curl_setopt_array($ch, [
        CURLOPT_RETURNTRANSFER => true,
        CURLOPT_HEADER => false,
        CURLOPT_TIMEOUT => 8,
        CURLOPT_FOLLOWLOCATION => true,
        CURLOPT_HTTPHEADER => [
            'Accept: application/json',
            'Accept-Language: id,en;q=0.9',
            'User-Agent: Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/120.0',
            'Referer: https://oss.go.id/',
            'Origin: https://oss.go.id',
        ],
    ]);
    $body = curl_exec($ch);
    $httpCode = curl_getinfo($ch, CURLINFO_HTTP_CODE);
    curl_close($ch);

    // 只打印有意义的（200 + 看起来是 JSON）
    $isJson = $body && (substr(trim($body), 0, 1) === '{' || substr(trim($body), 0, 1) === '[');
    $marker = ($httpCode === 200 && $isJson) ? '✅' : ($httpCode === 200 ? '🟡' : '❌');

    echo "$marker [$name] HTTP $httpCode\n";
    echo "   URL: $url\n";

    if ($httpCode === 200 && $isJson) {
        $json = json_decode($body, true);
        if (is_array($json)) {
            // 打印顶层 keys 和 body 前 800 字符
            echo "   顶层 keys: " . implode(', ', array_keys($json)) . "\n";
            echo "   Body 前 800 字符:\n";
            echo "   " . str_replace("\n", "\n   ", substr($body, 0, 800)) . "\n";
        }
    } elseif ($httpCode !== 404 && $httpCode !== 403) {
        // 非 404/403 但也非 JSON 的，打前 300 字符看是 HTML 还是其他
        echo "   Body 前 300 字符: " . substr(preg_replace('/\s+/', ' ', $body ?: ''), 0, 300) . "\n";
    }
    echo "\n";
    usleep(200000);
}
