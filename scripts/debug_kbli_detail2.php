<?php
/**
 * 续探：找对 https://gw.oss.go.id/v2/portal/kbli 的参数名
 * 上次试 ?kbli=46642 返回的是 kode=3811 → 参数名被忽略了
 */

$code = $argv[1] ?? '46642';

$paramVariants = [
    'kode'        => "?kode=$code",
    'code'        => "?code=$code",
    'search'      => "?search=$code",
    'q'           => "?q=$code",
    'kbli_kode'   => "?kbli_kode=$code",
    'kategori'    => "?kategori=kbli&search=$code",
    'kategori+kode' => "?kategori=kbli&kode=$code",
    'lang+kode'   => "?lang=id&kode=$code",
    'kode+lang'   => "?kode=$code&lang=id&localization=id",
    'search+lang' => "?search=$code&lang=id&localization=id",
];

$base = 'https://gw.oss.go.id/v2/portal/kbli';

foreach ($paramVariants as $name => $qs) {
    $url = $base . $qs;
    $ch = curl_init($url);
    curl_setopt_array($ch, [
        CURLOPT_RETURNTRANSFER => true,
        CURLOPT_TIMEOUT => 8,
        CURLOPT_FOLLOWLOCATION => true,
        CURLOPT_HTTPHEADER => [
            'Accept: application/json',
            'Accept-Language: id,en;q=0.9',
            'User-Agent: Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/120.0',
            'Referer: https://oss.go.id/',
            'Origin: https://oss.go.id',
        ],
    ]);
    $body = curl_exec($ch);
    $httpCode = curl_getinfo($ch, CURLINFO_HTTP_CODE);
    curl_close($ch);

    echo "=== [$name] ===\n";
    echo "URL: $url\n";
    echo "HTTP: $httpCode\n";

    if ($httpCode === 200 && $body) {
        $json = json_decode($body, true);
        if (is_array($json)) {
            // 找 result 列表里第一条的 kode 字段
            $list = $json['data']['result'] ?? $json['data'] ?? [];
            $found = null;
            $first = null;
            if (is_array($list)) {
                foreach ($list as $row) {
                    $src = $row['_source'] ?? $row;
                    $kode = (string)($src['kode'] ?? $src['kbli'] ?? $src['code'] ?? '');
                    if ($first === null) $first = $kode;
                    if ($kode === $code) { $found = $src; break; }
                }
            }
            if ($found) {
                echo "✅ 命中目标 $code！\n";
                echo "Source 完整结构:\n";
                echo json_encode($found, JSON_UNESCAPED_UNICODE | JSON_PRETTY_PRINT) . "\n";
                exit(0); // 找到立即退出
            } else {
                echo "首条 kode: $first（不是 $code，参数被忽略）\n";
            }
        }
    } else {
        echo "失败\n";
    }
    echo "\n";
    usleep(200000);
}

echo "所有变种都没命中目标 code。考虑两种可能：\n";
echo "1. 这个 endpoint 是全文搜索而非精确查（用 47711 这种确定存在的码再试可能匹配上）\n";
echo "2. 真正的 detail endpoint 还没找到，需要用浏览器 F12 查 OSS 网页查 KBLI 详情时的 XHR 请求\n";
