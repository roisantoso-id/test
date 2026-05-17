<?php
/**
 * KBLI 全量同步脚本
 *
 * 思路：OSS 没公开 OpenAPI，反向工程的搜索 endpoint 可能随时改。本脚本：
 *   1. 尝试多个已知 endpoint，找到能用的
 *   2. 按 2 位部门前缀（01-99）逐个搜索，每次最多取 200 条
 *   3. 解析多种可能的响应结构（OSS / 第三方镜像）
 *   4. 入 kbli_cache 表，断点续传（已存在的跳过 except --refresh）
 *   5. 全部完成后批量翻译 title → title_zh（OpenAI 优先，Azure 兜底）
 *
 * 用法：
 *   php scripts/sync_kbli.php                # 拉数据 + 翻译，跳过已有
 *   php scripts/sync_kbli.php --refresh      # 强制重拉所有
 *   php scripts/sync_kbli.php --no-translate # 只拉，不翻译
 *   php scripts/sync_kbli.php --section 46   # 只拉 46xx 部门
 *   php scripts/sync_kbli.php --retranslate  # 不拉数据，用 OpenAI 把已有 title 全部重翻一遍
 *                                            #（修复早期 Azure 机翻产生的坏译名）
 *   php scripts/sync_kbli.php --fetch-risk   # 不拉数据，抓 OSS 详情页填 risk_detail（按经营规模分
 *                                            # 的风险等级+许可类型）+ risk_level（取 Usaha Besar）
 *                                            # 配 --refresh 强制全部重抓，否则跳过已有 risk_detail
 */

require_once __DIR__ . '/../config/database.php';
require_once __DIR__ . '/../includes/kbli_helpers.php';

$REFRESH = in_array('--refresh', $argv ?? [], true);
$NO_TRANSLATE = in_array('--no-translate', $argv ?? [], true);
$RETRANSLATE = in_array('--retranslate', $argv ?? [], true);
$FETCH_RISK = in_array('--fetch-risk', $argv ?? [], true);
$SECTION = null;
foreach ($argv ?? [] as $i => $a) {
    if ($a === '--section' && isset($argv[$i + 1])) { $SECTION = trim($argv[$i + 1]); break; }
}

$pdo = Database::getInstance()->getConnection();
// 长跑脚本要等住 SQLite 文件锁，否则生产 API 一写就被 "database is locked" 干掉
$pdo->exec("PRAGMA busy_timeout = 30000");

echo "=== KBLI 同步 ===\n";
if ($RETRANSLATE) {
    echo "模式: 重翻（不拉数据，OpenAI 重新翻译所有 title）\n\n";
} elseif ($FETCH_RISK) {
    echo "模式: 抓风险（不拉数据，抓 OSS 详情页填 risk_detail / risk_level）"
        . ($REFRESH ? " · 全部重抓\n\n" : " · 跳过已有\n\n");
} else {
    echo "模式: " . ($REFRESH ? "刷新所有" : "增量（跳过已存在）") . "\n";
    if ($NO_TRANSLATE) echo "翻译: 关闭\n"; else echo "翻译: 开启（OpenAI 优先，Azure 兜底，前提是配了 Key）\n";
    if ($SECTION) echo "限定部门: " . $SECTION . "xx\n";
    echo "\n";
}

// --retranslate：跳过抓取，直接用 OpenAI 把 kbli_cache 里所有 title 重新翻译一遍。
// 必须绕过 translations 缓存（坏翻译就存在那里），调 kbliTranslateViaOpenAI 后覆盖写。
if ($RETRANSLATE) {
    require_once __DIR__ . '/../includes/openai_vision.php';
    if (!function_exists('kbliTranslateViaOpenAI')) {
        echo "kbliTranslateViaOpenAI 不可用，无法重翻\n";
        exit(1);
    }
    $rows = $pdo->query("SELECT title FROM kbli_cache WHERE title != ''")->fetchAll(PDO::FETCH_COLUMN);
    $titles = array_values(array_unique(array_filter(
        array_map(fn($t) => trim((string)$t), $rows),
        fn($t) => $t !== ''
    )));
    echo "[重翻] 待重翻 title: " . count($titles) . " 条（OpenAI）\n\n";
    if (empty($titles)) { echo "kbli_cache 为空，先跑一次普通同步\n"; exit(0); }

    $done = 0; $failed = 0;
    foreach (array_chunk($titles, 40) as $i => $chunk) {
        echo "  第 " . ($i + 1) . " 批（" . count($chunk) . " 条）...\n";
        $map = kbliTranslateViaOpenAI($pdo, $chunk);
        foreach ($chunk as $t) {
            $zh = $map[$t] ?? '';
            if ($zh === '') { $failed++; continue; }
            execSqlWithRetry($pdo, "UPDATE kbli_cache SET title_zh=? WHERE title=?", [$zh, $t]);
            execSqlWithRetry($pdo, "INSERT OR REPLACE INTO translations (source_text, target_lang, translated, updated_at) VALUES (?, 'zh', ?, (datetime('now','+7 hours')))", [$t, $zh]);
            $done++;
        }
        usleep(200000);
    }
    echo "\n[重翻] 完成：成功 {$done}，失败/跳过 {$failed}\n";
    exit(0);
}

// --fetch-risk：遍历 kbli_cache，抓 OSS 详情页填 risk_detail（按规模分风险+许可）
// + risk_level（取 Usaha Besar） + oss_detail_id（详情页 UUID，前端拼"在 OSS 查看"链接）
if ($FETCH_RISK) {
    // 缺 risk_detail 或缺 oss_detail_id 都重抓（一次请求顺带把两个都填了）
    $where = $REFRESH
        ? "length(code) = 5"
        : "length(code) = 5 AND (risk_detail IS NULL OR risk_detail = '' OR oss_detail_id IS NULL OR oss_detail_id = '' OR description IS NULL OR description = '')";
    // 拉 code + 现有 description（决定是否需要写描述：不覆盖 PDF 已有的）
    $rows = $pdo->query("SELECT code, description FROM kbli_cache WHERE $where ORDER BY code")->fetchAll(PDO::FETCH_ASSOC);
    $total = count($rows);
    echo "[抓风险] 待处理: {$total} 个码" . ($REFRESH ? "（--refresh：全部重抓）" : "（缺 risk_detail/oss_detail_id/description 任一项的）") . "\n\n";
    if ($total === 0) { echo "没有待处理的码\n"; exit(0); }

    $done = 0; $failed = 0; $i = 0;
    foreach ($rows as $r) {
        $code = (string)$r['code'];
        $hadDesc = trim((string)($r['description'] ?? '')) !== '';
        $i++;
        if ($i % 25 === 0) echo "  进度 {$i}/{$total} · 成功 {$done} · 失败 {$failed}\n";
        $result = fetchKbliRiskFromOSS($code);
        if (empty($result)) { $failed++; usleep(300000); continue; }
        $scales = $result['scales'] ?? [];
        $ossId = (string)($result['oss_id'] ?? '');
        $ossDesc = (string)($result['description'] ?? '');
        $def = kbliPickDefaultScale($scales);
        $riskLevel = (string)($def['risk'] ?? '');

        // 只更新非空字段，避免把已抓到的好数据冲成空
        $sets = []; $args = [];
        if (!empty($scales))  { $sets[] = 'risk_detail = ?';   $args[] = json_encode($scales, JSON_UNESCAPED_UNICODE); }
        if ($riskLevel !== '') { $sets[] = 'risk_level = ?';    $args[] = $riskLevel; }
        if ($ossId !== '')     { $sets[] = 'oss_detail_id = ?'; $args[] = $ossId; }
        // 描述只在原本为空 + OSS 返回了非空描述时填，避免覆盖 2025 PDF 已写入的描述
        if (!$hadDesc && $ossDesc !== '') { $sets[] = 'description = ?'; $args[] = $ossDesc; }
        if (!empty($sets)) {
            $args[] = $code;
            execSqlWithRetry($pdo, "UPDATE kbli_cache SET " . implode(', ', $sets) . " WHERE code = ?", $args);
        }
        $done++;
        usleep(400000); // 每个码 2 个请求（搜索+详情页），节流慢一点别被 OSS 拦
    }
    echo "\n[抓风险] 完成：成功 {$done}，失败/跳过 {$failed}\n";
    exit(0);
}

// 候选 endpoint：[url, queryBuilder]
// 实测仅 gw.autocomplete 可用，每次返回 5 条相邻码字符串
$ENDPOINTS = [
    [
        'name' => 'oss.gw.autocomplete',
        'url' => 'https://gw.oss.go.id/v2/portal/autocomplete',
        'qb' => fn($term) => ['kategori' => 'kbli', 'search' => $term, 'lang' => 'id', 'localization' => 'id'],
    ],
];

// 找到第一个能返回非空数据的 endpoint（用 47711 这条公认存在的码探测）
function probeEndpoint(array $endpoints): ?array {
    foreach ($endpoints as $ep) {
        echo "  探测: {$ep['name']} ({$ep['url']}) ... ";
        $body = httpGet($ep['url'], ($ep['qb'])('47711'));
        if ($body === null) { echo "网络失败\n"; continue; }
        $json = json_decode($body, true);
        if (is_array($json)) {
            $list = $json['data'] ?? $json['result'] ?? $json['hits'] ?? $json;
            if (is_array($list) && count($list) > 0) { echo "OK (" . count($list) . " 条)\n"; return $ep; }
            echo "返回结构未识别\n"; continue;
        }
        echo "非 JSON 响应\n";
    }
    return null;
}

function httpGet(string $url, array $params): ?string {
    $u = $url . '?' . http_build_query($params);
    $ch = curl_init($u);
    curl_setopt_array($ch, [
        CURLOPT_RETURNTRANSFER => true,
        CURLOPT_TIMEOUT => 15,
        CURLOPT_CONNECTTIMEOUT => 5,
        CURLOPT_FOLLOWLOCATION => true,
        CURLOPT_HTTPHEADER => [
            'Accept: application/json',
            'User-Agent: Mozilla/5.0 (BantuCRM KBLI sync)',
        ],
    ]);
    $body = curl_exec($ch);
    $code = curl_getinfo($ch, CURLINFO_HTTP_CODE);
    curl_close($ch);
    if ($code >= 400 || !$body) return null;
    return $body;
}

// normalizeRiskLevel 在 includes/kbli_helpers.php（与 api/handler.php 共用）

// 把响应统一抽成 [{code,title,description,risk_level}, ...]
// 兼容 字符串 / autocomplete 对象 / 完整记录 三种格式
function parseRows(array $list): array {
    $out = [];
    foreach ($list as $row) {
        $code = ''; $title = ''; $description = ''; $riskRaw = '';
        if (is_string($row)) {
            if (preg_match('/^(\d{5})\b\s*[-–]\s*(.+)$/u', $row, $m)) {
                $code = $m[1]; $title = trim($m[2]);
            }
        } elseif (is_array($row)) {
            $code = (string)($row['kbli'] ?? $row['code'] ?? $row['kode'] ?? $row['value'] ?? '');
            $title = (string)($row['judul'] ?? $row['title'] ?? $row['nama'] ?? $row['name'] ?? '');
            if (($code === '' || $title === '') && isset($row['label'])) {
                if (preg_match('/^(\d{5})\b\s*[-–]\s*(.+)$/u', (string)$row['label'], $m)) {
                    if ($code === '') $code = $m[1];
                    if ($title === '') $title = trim($m[2]);
                }
            }
            $description = (string)($row['deskripsi'] ?? $row['description'] ?? '');
            $riskRaw = (string)($row['skala_resiko'] ?? $row['risk_level'] ?? $row['tingkat_resiko'] ?? '');
        }
        if (!preg_match('/^\d{5}$/', $code)) continue;
        $out[] = [
            'code' => $code,
            'title' => $title,
            'description' => $description,
            'risk_level' => normalizeRiskLevel($riskRaw),
            'source' => 'oss',
        ];
    }
    return $out;
}

// 批量翻译 + 写库（直接用 OpenAI；不 require handler.php —— 本脚本和 handler.php
// 都定义了 normalizeRiskLevel，require 会触发重复声明致命错误）
function translateAndUpdate($pdo, array $codes): int {
    if (empty($codes)) return 0;
    require_once __DIR__ . '/../includes/openai_vision.php';
    if (!function_exists('kbliTranslateViaOpenAI')) {
        echo "  kbliTranslateViaOpenAI 不可用，跳过翻译\n"; return 0;
    }

    // 取出待翻译 title（从 cache 里 title_zh 为空的）
    $ph = implode(',', array_fill(0, count($codes), '?'));
    $stmt = $pdo->prepare("SELECT code, title FROM kbli_cache WHERE code IN ($ph) AND (title_zh IS NULL OR title_zh = '') AND title != ''");
    $stmt->execute($codes);
    $todo = $stmt->fetchAll();
    if (empty($todo)) return 0;

    $titles = array_values(array_unique(array_column($todo, 'title')));
    echo "  翻译 " . count($titles) . " 条 title（OpenAI）...\n";
    $map = kbliTranslateViaOpenAI($pdo, $titles);
    if (empty($map)) {
        echo "  OpenAI 未配置或全部失败，跳过翻译（这些 title 之后可由实时搜索补翻译）\n";
        return 0;
    }

    $translated = 0;
    foreach ($todo as $r) {
        $zh = $map[(string)$r['title']] ?? '';
        if ($zh === '') continue;
        execSqlWithRetry($pdo, "UPDATE kbli_cache SET title_zh=? WHERE code=?", [$zh, $r['code']]);
        execSqlWithRetry($pdo, "INSERT OR REPLACE INTO translations (source_text, target_lang, translated, updated_at) VALUES (?, 'zh', ?, (datetime('now','+7 hours')))", [(string)$r['title'], $zh]);
        $translated++;
    }
    return $translated;
}

// =========== 主流程 ===========

echo "[1/3] 探测可用 endpoint\n";
$ENDPOINT = probeEndpoint($ENDPOINTS);
if ($ENDPOINT === null) {
    echo "\n所有 endpoint 都拉不到数据。\n";
    echo "可能原因：\n";
    echo "  · OSS 改了接口（最常见）→ 联系开发者更新 endpoint 列表\n";
    echo "  · 服务器无外网/防火墙拦截\n";
    echo "  · OSS 临时停服\n\n";
    echo "兜底建议：手工导出 OSS Excel，转 CSV 后用 import_kbli_csv.php 导入（待开发）\n";
    exit(1);
}
echo "  使用: {$ENDPOINT['name']}\n\n";

echo "[2/3] 按 3 位前缀扫描（autocomplete 是模糊匹配，每次返回 5 条相邻码）\n";
// 全部 3 位前缀 000-999；KBLI 实际不会全占用，但模糊匹配能扩散到相邻码
// 如指定 --section 则仅扫该 2 位前缀的 10 个 3 位子前缀（如 46 → 460-469）
$prefixes = [];
if ($SECTION) {
    $secStr = str_pad((string)$SECTION, 2, '0', STR_PAD_LEFT);
    for ($i = 0; $i <= 9; $i++) $prefixes[] = $secStr . $i;
} else {
    for ($i = 0; $i <= 999; $i++) $prefixes[] = str_pad((string)$i, 3, '0', STR_PAD_LEFT);
}

$totalNew = 0;
$totalSkipped = 0;
$totalErrors = 0;
$progress = 0;

foreach ($prefixes as $prefix) {
    $progress++;
    if ($progress % 50 === 0) {
        echo "  进度 {$progress}/" . count($prefixes) . " · 新增 {$totalNew} · 跳过 {$totalSkipped}\n";
    }
    $body = httpGet($ENDPOINT['url'], ($ENDPOINT['qb'])($prefix));
    if (!$body) { $totalErrors++; usleep(500000); continue; }
    $json = json_decode($body, true);
    if (!is_array($json)) { $totalErrors++; continue; }
    $list = $json['data'] ?? $json['result'] ?? $json;
    if (!is_array($list)) { $totalErrors++; continue; }
    $rows = parseRows($list);
    foreach ($rows as $row) {
        // 检查是否已存在
        $exists = $pdo->prepare("SELECT title_zh FROM kbli_cache WHERE code = ?");
        $exists->execute([$row['code']]);
        $existRow = $exists->fetch();
        if ($existRow && !$REFRESH) { $totalSkipped++; continue; }
        try {
            execSqlWithRetry($pdo,
                "INSERT INTO kbli_cache (code, title, title_zh, description, risk_level, source, fetched_at)
                 VALUES (?, ?, '', ?, ?, ?, (datetime('now','+7 hours')))
                 ON CONFLICT(code) DO UPDATE SET
                     title=excluded.title,
                     description=excluded.description,
                     risk_level=excluded.risk_level,
                     source=excluded.source,
                     fetched_at=(datetime('now','+7 hours'))",
                [$row['code'], $row['title'], $row['description'], $row['risk_level'], $row['source']]
            );
            $totalNew++;
        } catch (PDOException $e) {
            $totalErrors++;
        }
    }
    usleep(150000); // 节流 150ms，1000 个前缀约 2.5 分钟
}

echo "\n  汇总：新增 {$totalNew}，跳过已存在 {$totalSkipped}，失败 {$totalErrors}\n\n";

if ($NO_TRANSLATE) {
    echo "[3/3] 跳过翻译（--no-translate）\n";
    exit(0);
}

echo "[3/3] 批量翻译 title → title_zh\n";
// 取所有 title_zh 为空的码
$pending = $pdo->query("SELECT code FROM kbli_cache WHERE title_zh = '' OR title_zh IS NULL")->fetchAll(PDO::FETCH_COLUMN);
echo "  待翻译: " . count($pending) . " 条\n";
if (count($pending) > 0) {
    $translated = translateAndUpdate($pdo, $pending);
    echo "  完成翻译: $translated 条\n";
}

echo "\n=== 完成 ===\n";
$totalCached = (int)$pdo->query("SELECT COUNT(*) FROM kbli_cache")->fetchColumn();
echo "kbli_cache 共 $totalCached 条\n";
