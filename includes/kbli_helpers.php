<?php
/**
 * KBLI 共享 helper —— api/handler.php 和 scripts/sync_kbli.php 都要用。
 * 单独成文件，避免两边各定义一份导致 require 时 Cannot redeclare 致命错误。
 */

/**
 * 执行 SQL，撞上 SQLite "database is locked" 时指数退避重试。
 * 长跑脚本（KBLI 同步/翻译）用这个包所有 UPDATE/INSERT，扛得住生产 API 并发写入。
 * 即便 PRAGMA busy_timeout 设了 30s，遇到长事务/checkpoint 还是可能超时，再加一层重试更稳。
 */
function execSqlWithRetry(PDO $pdo, string $sql, array $args, int $maxRetries = 10): void {
    $delay = 500000; // 500ms 起步
    for ($i = 0; $i <= $maxRetries; $i++) {
        try {
            $pdo->prepare($sql)->execute($args);
            return;
        } catch (PDOException $e) {
            if ($i < $maxRetries && stripos($e->getMessage(), 'locked') !== false) {
                usleep($delay);
                $delay = min($delay * 2, 5000000); // 翻倍，上限 5s
                continue;
            }
            throw $e;
        }
    }
}

// 把 OSS / 各种来源的风险等级原始字符串归一成 rendah / menengah / menengah_tinggi / tinggi
function normalizeRiskLevel(string $raw): string {
    $s = mb_strtolower(trim($raw));
    if ($s === '') return '';
    if (strpos($s, 'rendah') !== false) return 'rendah';
    if (strpos($s, 'menengah tinggi') !== false || strpos($s, 'menengah_tinggi') !== false) return 'menengah_tinggi';
    if (strpos($s, 'menengah') !== false) return 'menengah';
    if (strpos($s, 'tinggi') !== false) return 'tinggi';
    return $s;
}

// 轻量 HTTP GET（独立命名，避免和 sync_kbli.php 的 httpGet 撞名）
function kbliHttpGet(string $url, int $timeout = 12): ?string {
    $ch = curl_init($url);
    curl_setopt_array($ch, [
        CURLOPT_RETURNTRANSFER => true,
        CURLOPT_TIMEOUT => $timeout,
        CURLOPT_CONNECTTIMEOUT => 6,
        CURLOPT_FOLLOWLOCATION => true,
        CURLOPT_HTTPHEADER => [
            'Accept: application/json,text/html',
            'Accept-Language: id,en;q=0.9',
            'User-Agent: Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/120.0',
            'Referer: https://oss.go.id/',
        ],
    ]);
    $body = curl_exec($ch);
    $code = curl_getinfo($ch, CURLINFO_HTTP_CODE);
    curl_close($ch);
    if ($code >= 400 || !$body) return null;
    return $body;
}

/**
 * 从 OSS 详情页抓某个 KBLI 的「按经营规模分的风险等级 + 许可类型」+ 详情页 UUID + 印尼文描述。
 * 链路：搜索接口拿 _id 和 uraian（描述）→ 抓 oss.go.id/en/kbli/detail/{_id} 页面 → 解析内嵌的 KbliResikos。
 * OSS 公开 API 不直接给 risk_level，只有详情页 HTML（Next.js SSR payload）里有。
 *
 * @return array 成功返回 [
 *   'oss_id' => 'd2d3221f-c568-4f3e-83be-76b345e0d013',
 *   'description' => '本组印尼文描述...',  // 来自搜索 endpoint 的 _source.localization.id.uraian
 *   'scales' => [
 *     ['scale_code'=>'04','scale_name'=>'Usaha Besar','risk_raw'=>'Menengah Tinggi',
 *      'risk'=>'menengah_tinggi','licenses'=>['Sertifikat Standar']], ... 4 个规模
 *   ],
 * ]；失败返回 []
 */
function fetchKbliRiskFromOSS(string $code): array {
    if (!preg_match('/^\d{5}$/', $code)) return [];

    // 1) 搜索接口拿 _id（_source.kode 精确命中目标码的那条），顺手抠 uraian 作为描述
    $searchUrl = 'https://gw.oss.go.id/v2/portal/kbli?' . http_build_query([
        'search' => $code, 'lang' => 'id', 'localization' => 'id',
    ]);
    $body = kbliHttpGet($searchUrl);
    if ($body === null) return [];
    $json = json_decode($body, true);
    $results = $json['data']['result'] ?? null;
    if (!is_array($results)) return [];
    $id = ''; $desc = '';
    foreach ($results as $r) {
        if ((string)($r['_source']['kode'] ?? '') === $code) {
            $id = (string)($r['_id'] ?? '');
            $loc = $r['_source']['localization'] ?? [];
            $desc = (string)($loc['id']['uraian'] ?? $loc['en']['uraian'] ?? '');
            break;
        }
    }
    if ($id === '') return [];

    // 2) 抓详情页 HTML
    $html = kbliHttpGet('https://oss.go.id/en/kbli/detail/' . rawurlencode($id), 15);
    if ($html === null) return [];

    // 3) RSC payload 把 JSON 转义成 \" \\，反转义一层后提取内嵌的 "KbliResikos":[...]
    $h = str_replace(['\\"', '\\\\'], ['"', '\\'], $html);
    $pos = strpos($h, '"KbliResikos"');
    if ($pos === false) return [];
    $start = strpos($h, '[', $pos);
    if ($start === false) return [];
    $depth = 0; $inStr = false; $esc = false; $len = strlen($h); $end = -1;
    for ($j = $start; $j < $len; $j++) {
        $c = $h[$j];
        if ($esc) { $esc = false; continue; }
        if ($c === '\\') { $esc = true; continue; }
        if ($c === '"') { $inStr = !$inStr; continue; }
        if ($inStr) continue;
        if ($c === '[') { $depth++; }
        elseif ($c === ']') { $depth--; if ($depth === 0) { $end = $j; break; } }
    }
    if ($end < 0) return [];
    $arr = json_decode(substr($h, $start, $end - $start + 1), true);
    if (!is_array($arr)) return [];

    // 4) 抽每个规模的 风险等级 + 许可类型
    $out = [];
    foreach ($arr as $e) {
        if (!is_array($e)) continue;
        $su = $e['SkalaUsaha'] ?? [];
        $scaleCode = (string)($su['kode'] ?? '');
        $scaleName = (string)($su['localization']['en']['uraian'] ?? $su['localization']['id']['uraian'] ?? '');
        $riskRaw   = (string)($e['Resiko']['localization']['en']['uraian'] ?? $e['Resiko']['localization']['id']['uraian'] ?? '');
        if ($scaleCode === '' || $riskRaw === '') continue;
        $licenses = [];
        foreach (($e['KbliIzins'] ?? []) as $z) {
            $lt = (string)($z['JenisPerizinan']['localization']['en']['uraian'] ?? $z['JenisPerizinan']['localization']['id']['uraian'] ?? '');
            if ($lt !== '' && !in_array($lt, $licenses, true)) $licenses[] = $lt;
        }
        $out[] = [
            'scale_code' => $scaleCode,
            'scale_name' => $scaleName,
            'risk_raw'   => $riskRaw,
            'risk'       => normalizeRiskLevel($riskRaw),
            'licenses'   => $licenses,
        ];
    }
    usort($out, fn($a, $b) => strcmp($a['scale_code'], $b['scale_code']));
    return ['oss_id' => $id, 'description' => $desc, 'scales' => $out];
}

// 从 fetchKbliRiskFromOSS 返回的 scales 里取「默认规模」（Usaha Besar / kode 04）那条；没有则取最后一条
function kbliPickDefaultScale(array $scales): ?array {
    foreach ($scales as $s) {
        if (($s['scale_code'] ?? '') === '04') return $s;
    }
    return $scales ? end($scales) : null;
}

/**
 * 写一条记录到 kbli_cache（已存在则更新）。
 * title_zh / description_zh / risk_level / risk_detail / oss_detail_id 只在新值非空时覆盖
 * —— 很多 upsert 路径（相邻码、JSON 兜底、PDF 导入）不带这些字段，不能把已翻好的数据冲掉。
 */
function upsertKbliCache($pdo, array $row): void {
    if (empty($row['code']) || empty($row['title'])) return;
    try {
        execSqlWithRetry($pdo,
            "INSERT INTO kbli_cache (code, title, title_zh, description, description_zh, risk_level, risk_detail, oss_detail_id, min_capital, source, fetched_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, (datetime('now','+7 hours')))
             ON CONFLICT(code) DO UPDATE SET
                 title=excluded.title,
                 title_zh=CASE WHEN excluded.title_zh != '' THEN excluded.title_zh ELSE kbli_cache.title_zh END,
                 description=excluded.description,
                 description_zh=CASE WHEN excluded.description_zh != '' THEN excluded.description_zh ELSE kbli_cache.description_zh END,
                 risk_level=CASE WHEN excluded.risk_level != '' THEN excluded.risk_level ELSE kbli_cache.risk_level END,
                 risk_detail=CASE WHEN excluded.risk_detail != '' THEN excluded.risk_detail ELSE kbli_cache.risk_detail END,
                 oss_detail_id=CASE WHEN excluded.oss_detail_id != '' THEN excluded.oss_detail_id ELSE kbli_cache.oss_detail_id END,
                 min_capital=excluded.min_capital,
                 source=excluded.source,
                 fetched_at=(datetime('now','+7 hours'))",
            [
                $row['code'],
                $row['title'],
                $row['title_zh'] ?? '',
                $row['description'] ?? '',
                $row['description_zh'] ?? '',
                $row['risk_level'] ?? '',
                $row['risk_detail'] ?? '',
                $row['oss_detail_id'] ?? '',
                (int)($row['min_capital'] ?? 0),
                $row['source'] ?? '',
            ]
        );
    } catch (PDOException $e) { error_log('upsertKbliCache failed: ' . $e->getMessage()); }
}
