<?php
/**
 * KBLI 全量同步脚本
 *
 * 思路：OSS 没公开 OpenAPI，反向工程的搜索 endpoint 可能随时改。本脚本：
 *   1. 尝试多个已知 endpoint，找到能用的
 *   2. 按 2 位部门前缀（01-99）逐个搜索，每次最多取 200 条
 *   3. 解析多种可能的响应结构（OSS / 第三方镜像）
 *   4. 入 kbli_cache 表，断点续传（已存在的跳过 except --refresh）
 *   5. 全部完成后批量调 Azure Translator 翻译 title → title_zh
 *
 * 用法：
 *   php scripts/sync_kbli.php                # 拉数据 + 翻译，跳过已有
 *   php scripts/sync_kbli.php --refresh      # 强制重拉所有
 *   php scripts/sync_kbli.php --no-translate # 只拉，不翻译
 *   php scripts/sync_kbli.php --section 46   # 只拉 46xx 部门
 */

require_once __DIR__ . '/../config/database.php';

$REFRESH = in_array('--refresh', $argv ?? [], true);
$NO_TRANSLATE = in_array('--no-translate', $argv ?? [], true);
$SECTION = null;
foreach ($argv ?? [] as $i => $a) {
    if ($a === '--section' && isset($argv[$i + 1])) { $SECTION = trim($argv[$i + 1]); break; }
}

$pdo = Database::getInstance()->getConnection();

echo "=== KBLI 同步 ===\n";
echo "模式: " . ($REFRESH ? "刷新所有" : "增量（跳过已存在）") . "\n";
if ($NO_TRANSLATE) echo "翻译: 关闭\n"; else echo "翻译: 开启（Azure，前提是配了 Key）\n";
if ($SECTION) echo "限定部门: " . $SECTION . "xx\n";
echo "\n";

// 候选 endpoint：[url, queryBuilder]
// queryBuilder 接收 search term（5位部门或单个码），返回 query 数组
$ENDPOINTS = [
    [
        'name' => 'oss.gw.autocomplete',
        'url' => 'https://gw.oss.go.id/v2/portal/autocomplete',
        'qb' => fn($term) => ['kategori' => 'kbli', 'search' => $term, 'lang' => 'id', 'localization' => 'id'],
    ],
    [
        'name' => 'oss.proxy.search',
        'url' => 'https://oss.go.id/api/proxy/v1/kbli/v1/kbli/search',
        'qb' => fn($term) => ['term' => $term, 'limit' => 500],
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

function normalizeRiskLevel(string $raw): string {
    $s = mb_strtolower(trim($raw));
    if ($s === '') return '';
    if (strpos($s, 'rendah') !== false) return 'rendah';
    if (strpos($s, 'menengah tinggi') !== false || strpos($s, 'menengah_tinggi') !== false) return 'menengah_tinggi';
    if (strpos($s, 'menengah') !== false) return 'menengah';
    if (strpos($s, 'tinggi') !== false) return 'tinggi';
    return $s;
}

// 把响应统一抽成 [{code,title,description,risk_level}, ...]
// 兼容 autocomplete (label/value) 和 完整记录 (kbli/judul) 两种格式
function parseRows(array $list): array {
    $out = [];
    foreach ($list as $row) {
        if (!is_array($row)) continue;
        $code = (string)($row['kbli'] ?? $row['code'] ?? $row['kode'] ?? $row['value'] ?? '');
        $title = (string)($row['judul'] ?? $row['title'] ?? $row['nama'] ?? $row['name'] ?? '');
        // autocomplete 形态：label = "46442 - Perdagangan Besar..."
        if (($code === '' || $title === '') && isset($row['label'])) {
            if (preg_match('/^(\d{5})\b\s*[-–\s]\s*(.+)$/', (string)$row['label'], $m)) {
                if ($code === '') $code = $m[1];
                if ($title === '') $title = trim($m[2]);
            }
        }
        if (!preg_match('/^\d{5}$/', $code)) continue;
        $out[] = [
            'code' => $code,
            'title' => $title,
            'description' => (string)($row['deskripsi'] ?? $row['description'] ?? ''),
            'risk_level' => normalizeRiskLevel((string)($row['skala_resiko'] ?? $row['risk_level'] ?? $row['tingkat_resiko'] ?? '')),
            'source' => 'oss',
        ];
    }
    return $out;
}

// 批量翻译 + 写库
function translateAndUpdate($pdo, array $codes): int {
    if (empty($codes)) return 0;
    require_once __DIR__ . '/../api/handler.php';
    if (!function_exists('callAzureTranslator')) {
        echo "  callAzureTranslator 不存在，跳过翻译\n"; return 0;
    }
    // 拿 Azure key
    $apiKey = ''; $region = '';
    try {
        $s = $pdo->prepare("SELECT setting_key, setting_value FROM system_settings WHERE setting_key IN ('azure_translator_key','azure_translator_region')");
        $s->execute();
        require_once __DIR__ . '/../includes/oss.php';
        foreach ($s->fetchAll() as $r) {
            $k = $r['setting_key']; $v = (string)($r['setting_value'] ?? '');
            if ($v === '') continue;
            if ($k === 'azure_translator_key') {
                $apiKey = function_exists('decryptSecret') ? (@decryptSecret($v) ?: $v) : $v;
            } elseif ($k === 'azure_translator_region') {
                $region = trim($v);
            }
        }
    } catch (Exception $e) {}
    if ($apiKey === '') { echo "  未配置 Azure Translator Key，跳过翻译\n"; return 0; }

    // 取出待翻译 title（从 cache 里 title_zh 为空的）
    $ph = implode(',', array_fill(0, count($codes), '?'));
    $stmt = $pdo->prepare("SELECT code, title FROM kbli_cache WHERE code IN ($ph) AND (title_zh IS NULL OR title_zh = '') AND title != ''");
    $stmt->execute($codes);
    $todo = $stmt->fetchAll();
    if (empty($todo)) return 0;

    $titles = array_column($todo, 'title');
    $codeByTitle = [];
    foreach ($todo as $r) $codeByTitle[$r['title']] = $r['code'];

    // Azure 一次最多 100 条，分批；KBLI title 是印尼文，from='id'
    $translated = 0;
    foreach (array_chunk($titles, 50) as $batchIdx => $chunk) {
        echo "  Azure 翻译第 " . ($batchIdx + 1) . " 批（" . count($chunk) . " 条）...\n";
        try {
            $result = callAzureTranslator($chunk, 'zh', $apiKey, $region, 'id');
            foreach ($result as $src => $tgt) {
                if ($tgt === '' || $tgt === $src) continue;
                $code = $codeByTitle[$src] ?? null;
                if (!$code) continue;
                $pdo->prepare("UPDATE kbli_cache SET title_zh=? WHERE code=?")->execute([$tgt, $code]);
                // 同步进 translations 缓存
                $pdo->prepare("INSERT OR REPLACE INTO translations (source_text, target_lang, translated, updated_at) VALUES (?, 'zh', ?, CURRENT_TIMESTAMP)")
                    ->execute([$src, $tgt]);
                $translated++;
            }
        } catch (Exception $e) {
            echo "  翻译失败: " . $e->getMessage() . "\n";
        }
        usleep(200000); // 200ms 节流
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

echo "[2/3] 按部门前缀拉取\n";
$sectionsToScan = $SECTION ? [$SECTION] : range(1, 99);
$totalNew = 0;
$totalSkipped = 0;
$totalErrors = 0;

foreach ($sectionsToScan as $sec) {
    $secStr = str_pad((string)$sec, 2, '0', STR_PAD_LEFT);
    echo "  部门 {$secStr}xx ... ";
    $body = httpGet($ENDPOINT['url'], ($ENDPOINT['qb'])($secStr));
    if (!$body) { echo "拉取失败\n"; $totalErrors++; usleep(500000); continue; }
    $json = json_decode($body, true);
    if (!is_array($json)) { echo "JSON 解析失败\n"; $totalErrors++; continue; }
    $list = $json['data'] ?? $json['result'] ?? $json;
    if (!is_array($list)) { echo "结构不识别\n"; $totalErrors++; continue; }
    $rows = parseRows($list);
    $secNew = 0; $secSkipped = 0;
    foreach ($rows as $row) {
        // 部门匹配（容错：API 可能返回跨部门的）
        if (substr($row['code'], 0, 2) !== $secStr) continue;
        // 检查是否已存在
        $exists = $pdo->prepare("SELECT title_zh FROM kbli_cache WHERE code = ?");
        $exists->execute([$row['code']]);
        $existRow = $exists->fetch();
        if ($existRow && !$REFRESH) { $secSkipped++; continue; }
        // upsert
        try {
            $pdo->prepare("INSERT INTO kbli_cache (code, title, title_zh, description, risk_level, source, fetched_at)
                           VALUES (?, ?, '', ?, ?, ?, CURRENT_TIMESTAMP)
                           ON CONFLICT(code) DO UPDATE SET
                               title=excluded.title,
                               description=excluded.description,
                               risk_level=excluded.risk_level,
                               source=excluded.source,
                               fetched_at=CURRENT_TIMESTAMP")
                ->execute([$row['code'], $row['title'], $row['description'], $row['risk_level'], $row['source']]);
            $secNew++;
        } catch (PDOException $e) {
            echo "\n    插入失败 {$row['code']}: " . $e->getMessage();
            $totalErrors++;
        }
    }
    echo "新增 {$secNew}，跳过 {$secSkipped}\n";
    $totalNew += $secNew;
    $totalSkipped += $secSkipped;
    usleep(300000); // 节流 300ms 避免被风控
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
