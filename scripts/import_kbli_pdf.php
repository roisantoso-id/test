<?php
/**
 * 把 config/kbli/kbli_2025.json（KBLI 2025 标准，来自 BPS 第 7/2025 号规章 PDF）
 * 导入 kbli_cache，并用 OpenAI 翻译标题成中文。
 *
 * JSON 由 scripts/parse_kbli_2025_pdf.py 生成（如 BPS 更新 KBLI，重跑那个脚本生成新 JSON）。
 *
 * 用法:
 *   php scripts/import_kbli_pdf.php                # 导入 + 翻译新增的标题
 *   php scripts/import_kbli_pdf.php --no-translate # 只导入不翻译（之后用 sync_kbli.php 的 [3/3] 步骤补）
 *   php scripts/import_kbli_pdf.php --file path/to/other.json  # 用别的 JSON 源
 *
 * 注意：
 *   - 用 upsertKbliCache 的"非空才覆盖"逻辑，已有的 title_zh / risk_detail 不会被冲掉
 *   - KBLI 2025 vs OSS（仍跑 KBLI 2020）会有码差异：新码 OSS 详情页找不到，
 *     --fetch-risk 抓不到风险等级。这是预期，不是 bug。
 */

require_once __DIR__ . '/../config/database.php';
require_once __DIR__ . '/../includes/kbli_helpers.php';
require_once __DIR__ . '/../includes/openai_vision.php';

$NO_TRANSLATE = in_array('--no-translate', $argv ?? [], true);
$jsonPath = __DIR__ . '/../config/kbli/kbli_2025.json';
foreach ($argv ?? [] as $i => $a) {
    if ($a === '--file' && isset($argv[$i + 1])) { $jsonPath = $argv[$i + 1]; break; }
}

if (!is_file($jsonPath)) {
    fwrite(STDERR, "JSON 不存在: $jsonPath\n");
    exit(1);
}
$raw = file_get_contents($jsonPath);
$data = json_decode($raw, true);
if (!is_array($data)) {
    fwrite(STDERR, "JSON 解析失败: $jsonPath\n");
    exit(1);
}

$pdo = Database::getInstance()->getConnection();
// 长跑脚本要等住 SQLite 文件锁，否则生产 API 一写就被 "database is locked" 干掉
$pdo->exec("PRAGMA busy_timeout = 30000");

echo "=== 导入 KBLI 2025 ===\n";
echo "源: {$jsonPath}（" . count($data) . " 条）\n\n";

// 1) 导入 / 更新（不动 title_zh、risk_level、risk_detail —— upsertKbliCache 已经"非空才覆盖"）
echo "[1/2] 写入 kbli_cache\n";
$existsStmt = $pdo->prepare("SELECT 1 FROM kbli_cache WHERE code = ?");
$inserted = 0; $updated = 0; $skipped = 0;
foreach ($data as $e) {
    $code = (string)($e['code'] ?? '');
    $title = trim((string)($e['title'] ?? ''));
    $description = trim((string)($e['description'] ?? ''));
    if (!preg_match('/^\d{5}$/', $code) || $title === '') { $skipped++; continue; }

    $existsStmt->execute([$code]);
    $had = (bool)$existsStmt->fetchColumn();

    upsertKbliCache($pdo, [
        'code'        => $code,
        'title'       => $title,
        'description' => $description,
        'title_zh'    => '',       // 让 [2/2] 翻译步骤填
        'risk_level'  => '',       // 非空才覆盖 → 不会清掉已有的
        'risk_detail' => '',       // 同上
        'min_capital' => 0,
        'source'      => 'bps_2025',
    ]);
    if ($had) $updated++; else $inserted++;
}
echo "  新增 $inserted · 更新 $updated · 跳过 $skipped\n\n";

if ($NO_TRANSLATE) {
    echo "[2/3] 跳过翻译（--no-translate）\n";
    echo "[3/3] 跳过翻译（--no-translate）\n";
    exit(0);
}

// 2) 翻译 title：找 title_zh 为空的，批量调 OpenAI
echo "[2/3] OpenAI 翻译 title → title_zh\n";
if (!function_exists('kbliTranslateViaOpenAI')) {
    echo "  kbliTranslateViaOpenAI 不可用，跳过\n";
} else {
    $pending = $pdo->query("SELECT title FROM kbli_cache WHERE (title_zh IS NULL OR title_zh = '') AND title != ''")
        ->fetchAll(PDO::FETCH_COLUMN);
    $titles = array_values(array_unique(array_filter(
        array_map(fn($t) => trim((string)$t), $pending),
        fn($t) => $t !== ''
    )));
    echo "  待翻 " . count($titles) . " 条\n";
    if (empty($titles)) {
        echo "  无需翻译\n";
    } else {
        $done = 0; $failed = 0;
        foreach (array_chunk($titles, 40) as $i => $chunk) {
            echo "  第 " . ($i + 1) . " 批（" . count($chunk) . " 条）...\n";
            $map = kbliTranslateViaOpenAI($pdo, $chunk);
            if (empty($map)) {
                echo "  OpenAI 未配置或这批全部失败，继续下一批\n";
                $failed += count($chunk);
                continue;
            }
            // 整批 UPDATE 包成一个事务：只抢一次写锁，生产 API 等几十毫秒就过
            $batchDone = 0; $batchFailed = 0;
            $pdo->beginTransaction();
            try {
                foreach ($chunk as $t) {
                    $zh = $map[$t] ?? '';
                    if ($zh === '') { $batchFailed++; continue; }
                    execSqlWithRetry($pdo, "UPDATE kbli_cache SET title_zh = ? WHERE title = ?", [$zh, $t]);
                    execSqlWithRetry($pdo, "INSERT OR REPLACE INTO translations (source_text, target_lang, translated, updated_at) VALUES (?, 'zh', ?, (datetime('now','+7 hours')))", [$t, $zh]);
                    $batchDone++;
                }
                $pdo->commit();
                $done += $batchDone;
                $failed += $batchFailed;
            } catch (Exception $e) {
                if ($pdo->inTransaction()) $pdo->rollBack();
                echo "  这批回滚（锁冲突或其他错）: " . $e->getMessage() . "\n";
                $failed += count($chunk); // 整批算失败，重跑会从 title_zh='' 的码继续
            }
            // PASSIVE checkpoint：保持 WAL 文件小（优化项，失败就跳过）
            try { $pdo->exec("PRAGMA wal_checkpoint(PASSIVE)"); } catch (Throwable $e) { /* ignore */ }
            usleep(200000);
        }
        echo "  完成：成功 {$done}，失败/跳过 {$failed}\n";
    }
}

// 3) 翻译 description：找 description_zh 为空但 description 非空的，批量调 OpenAI
echo "\n[3/3] OpenAI 翻译 description → description_zh\n";
if (!function_exists('kbliTranslateDescViaOpenAI')) {
    echo "  kbliTranslateDescViaOpenAI 不可用，跳过\n";
    exit(0);
}

$pendingDesc = $pdo->query("SELECT description FROM kbli_cache WHERE (description_zh IS NULL OR description_zh = '') AND description != ''")
    ->fetchAll(PDO::FETCH_COLUMN);
$descs = array_values(array_unique(array_filter(
    array_map(fn($d) => trim((string)$d), $pendingDesc),
    fn($d) => $d !== ''
)));
echo "  待翻 " . count($descs) . " 条（每批 20 条，描述较长，慢些）\n";
if (empty($descs)) { echo "  无需翻译\n"; exit(0); }

$ddone = 0; $dfailed = 0;
foreach (array_chunk($descs, 20) as $i => $chunk) {
    echo "  第 " . ($i + 1) . " 批（" . count($chunk) . " 条）...\n";
    $map = kbliTranslateDescViaOpenAI($pdo, $chunk);
    if (empty($map)) {
        echo "  OpenAI 未配置或这批全部失败，继续下一批\n";
        $dfailed += count($chunk);
        continue;
    }
    // 整批 UPDATE 包成一个事务：只抢一次写锁，生产 API 等几十毫秒就过
    $batchDone = 0; $batchFailed = 0;
    $pdo->beginTransaction();
    try {
        foreach ($chunk as $d) {
            $zh = $map[$d] ?? '';
            if ($zh === '') { $batchFailed++; continue; }
            execSqlWithRetry($pdo, "UPDATE kbli_cache SET description_zh = ? WHERE description = ?", [$zh, $d]);
            $batchDone++;
        }
        $pdo->commit();
        $ddone += $batchDone;
        $dfailed += $batchFailed;
    } catch (Exception $e) {
        if ($pdo->inTransaction()) $pdo->rollBack();
        echo "  这批回滚（锁冲突或其他错）: " . $e->getMessage() . "\n";
        $dfailed += count($chunk); // 整批算失败，重跑会从 description_zh='' 的码继续
    }
    // PASSIVE checkpoint：保持 WAL 文件小（优化项，失败就跳过）
    try { $pdo->exec("PRAGMA wal_checkpoint(PASSIVE)"); } catch (Throwable $e) { /* ignore */ }
    usleep(300000);
}
echo "\n[3/3] 完成：成功 {$ddone}，失败/跳过 {$dfailed}\n";
