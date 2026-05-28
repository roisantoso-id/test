<?php
// 银行对账单 AI 解析：调用 OpenAI Vision/Chat，按银行 prompt 抽出交易列表
// 返回：['ok'=>bool, 'rows'=>[{txn_date, amount, currency, counterparty, reference, bank_ref}, ...], 'error'=>string]
//
// 多页 PDF 策略：
//   超过 5 页时用 poppler-utils 的 pdfseparate + pdfunite 切成 5 页/份的子 PDF，
//   分批调 OpenAI，结果合并；这样单次请求不会撞 OpenAI 5min 处理预算。

require_once __DIR__ . '/openai_vision.php'; // 复用 openaiOcrConfig

const BANK_PROMPTS = [
    'bca' => [
        'currency' => 'IDR',
        'name' => 'BCA（Bank Central Asia，印尼）',
        'extra' => '印尼盾对账单。BCA 日期格式通常 DD/MM/YYYY 或 DD-MM。CR = 入账（正数），DB = 出账（负数）。Beneficiary / Mutasi Kredit 是对方信息。Description / Keterangan 是备注。',
    ],
    'icbc' => [
        'currency' => 'CNY',
        'name' => '工商银行（ICBC，对公人民币）',
        'extra' => '中国人民币对公对账单。交易日期常见 YYYY-MM-DD 或 YYYYMMDD。借方=出账（负），贷方=入账（正）。对方户名、对方账号、摘要、用途、流水号是主要字段。',
    ],
    'cmb' => [
        'currency' => 'CNY',
        'name' => '招商银行（CMB，对公人民币）',
        'extra' => '中国人民币对公对账单。和 ICBC 类似但栏目名略不同：交易金额、收入/支出方向、对方账号名称、附言。',
    ],
];

// 找系统二进制：优先常见绝对路径，回退 which
function bankFindBinary(array $candidates): ?string {
    foreach ($candidates as $p) if (is_executable($p)) return $p;
    if (function_exists('exec')) {
        $base = basename($candidates[0] ?? '');
        if ($base) {
            @exec('which ' . escapeshellarg($base) . ' 2>/dev/null', $o);
            if (!empty($o) && is_executable(trim($o[0]))) return trim($o[0]);
        }
    }
    return null;
}

// 用 poppler-utils 把 PDF 切成 $pagesPerChunk 页一份的子 PDF 二进制数组。
// 失败返回空数组，调用方应回退到整份 PDF 单次调用。
function bankPdfSplitToChunks(string $pdfBin, int $pagesPerChunk = 5): array {
    if (!function_exists('exec')) return [];
    $pdfsep  = bankFindBinary(['/usr/bin/pdfseparate', '/usr/local/bin/pdfseparate', '/bin/pdfseparate']);
    $pdfunite = bankFindBinary(['/usr/bin/pdfunite', '/usr/local/bin/pdfunite', '/bin/pdfunite']);
    if (!$pdfsep || !$pdfunite) {
        error_log('bankPdfSplitToChunks: poppler-utils not found (need pdfseparate+pdfunite); fallback to single call');
        return [];
    }

    $tmpDir = sys_get_temp_dir() . '/bankpdf_' . uniqid();
    if (!mkdir($tmpDir, 0700, true)) return [];

    try {
        $inFile = $tmpDir . '/in.pdf';
        if (file_put_contents($inFile, $pdfBin) === false) return [];

        // 切单页：out-1.pdf, out-2.pdf, ...
        $cmd = escapeshellarg($pdfsep) . ' ' . escapeshellarg($inFile) . ' ' . escapeshellarg($tmpDir . '/p-%d.pdf') . ' 2>&1';
        @exec($cmd, $o, $code);
        if ($code !== 0) {
            error_log('bankPdfSplitToChunks: pdfseparate failed code=' . $code . ' out=' . implode(' ', $o));
            return [];
        }
        $pages = glob($tmpDir . '/p-*.pdf') ?: [];
        if (empty($pages)) return [];
        usort($pages, function ($a, $b) {
            preg_match('/p-(\d+)\.pdf$/', $a, $ma);
            preg_match('/p-(\d+)\.pdf$/', $b, $mb);
            return ((int)($ma[1] ?? 0)) - ((int)($mb[1] ?? 0));
        });

        // 5 页一组：单页直接复用，多页用 pdfunite 合并
        $chunks = [];
        $idx = 0;
        foreach (array_chunk($pages, $pagesPerChunk) as $group) {
            $idx++;
            $outFile = $tmpDir . '/chunk-' . $idx . '.pdf';
            if (count($group) === 1) {
                copy($group[0], $outFile);
            } else {
                $cmd = escapeshellarg($pdfunite);
                foreach ($group as $g) $cmd .= ' ' . escapeshellarg($g);
                $cmd .= ' ' . escapeshellarg($outFile) . ' 2>&1';
                @exec($cmd, $o2, $code2);
                if ($code2 !== 0 || !file_exists($outFile)) {
                    error_log('bankPdfSplitToChunks: pdfunite chunk ' . $idx . ' failed code=' . $code2 . ' out=' . implode(' ', (array)$o2));
                    return [];
                }
            }
            $bin = @file_get_contents($outFile);
            if ($bin === false) return [];
            $chunks[] = $bin;
        }
        return $chunks;
    } finally {
        // cleanup
        foreach (glob($tmpDir . '/*') ?: [] as $f) @unlink($f);
        @rmdir($tmpDir);
    }
}

// 估算 PDF 页数：扫 PDF 流里 "/Type /Page"（不算 /Pages）
function bankEstimatePdfPages(string $pdfBin): int {
    return (int)preg_match_all('#/Type\s*/Page[^s]#', $pdfBin, $_unused);
}

// 单次 OpenAI 调用（一份 PDF 或一张图），返回 ['ok'=>bool, 'rows'=>[...], 'error'=>string]
function bankCallOpenAI(array $cfg, array $b, string $fileBinary, string $origName, string $mimeOrPdf): array {
    $isPdf = ($mimeOrPdf === 'application/pdf');

    $systemPrompt = "你是银行对账单 OCR + 结构化抽取工具。看图后必须只输出一个 JSON 对象，结构严格如下：\n"
        . "{\"rows\":[{\"txn_date\":\"YYYY-MM-DD HH:MM:SS 或 YYYY-MM-DD\",\"amount\":<数字>,\"currency\":\"" . $b['currency'] . "\","
        . "\"counterparty\":\"<对方户名/付款方/收款方>\",\"reference\":\"<摘要/备注/用途>\","
        . "\"bank_ref\":\"<银行流水号，如有>\"}]}\n"
        . "银行：" . $b['name'] . "。" . $b['extra'] . "\n"
        . "规则：\n"
        . "1) amount **正数=入账**（这个账户收到钱），**负数=出账**（这个账户付出去）。方向判断错了金额可能会被对账系统错配商机。\n"
        . "2) 金额不要带千分位逗号，不要带货币符号，纯数字（可带小数）。\n"
        . "3) txn_date 必须 YYYY-MM-DD 格式，能读到具体时分秒就带上。\n"
        . "4) bank_ref 是银行自己的流水号 / Reference No / Trace No，是去重的关键。读不到留空字符串，**不要瞎编**。\n"
        . "5) counterparty / reference 尽量原样抄录，不要意译；中英文/印尼语保持原文。\n"
        . "6) 表头、汇总行、期初/期末余额行**不要**作为交易行输出。\n"
        . "7) 如果图片/文档不是对账单或完全识别不了，返回 {\"rows\":[]}。\n"
        . "8) **多页 PDF**：每一页的交易都要抽，不要只识第一页。\n"
        . "只输出 JSON，不要 markdown 包裹，不要解释。";

    if ($isPdf) {
        $userContent = [
            ['type' => 'text', 'text' => '请识别这份' . $b['name'] . '对账单（文件：' . $origName . '），逐页提取所有交易。'],
            ['type' => 'file', 'file' => [
                'filename' => $origName !== '' ? $origName : 'statement.pdf',
                'file_data' => 'data:application/pdf;base64,' . base64_encode($fileBinary),
            ]],
        ];
    } else {
        $dataUrl = 'data:' . $mimeOrPdf . ';base64,' . base64_encode($fileBinary);
        $userContent = [
            ['type' => 'text', 'text' => '请识别这张' . $b['name'] . '对账单（文件：' . $origName . '）。'],
            ['type' => 'image_url', 'image_url' => ['url' => $dataUrl]],
        ];
    }

    $body = json_encode([
        'model' => $cfg['model'],
        'messages' => [
            ['role' => 'system', 'content' => $systemPrompt],
            ['role' => 'user', 'content' => $userContent],
        ],
        'response_format' => ['type' => 'json_object'],
        'temperature' => 0,
    ], JSON_UNESCAPED_UNICODE);

    $ch = curl_init($cfg['endpoint']);
    curl_setopt_array($ch, [
        CURLOPT_RETURNTRANSFER => true,
        CURLOPT_POST => true,
        CURLOPT_POSTFIELDS => $body,
        CURLOPT_HTTPHEADER => ['Content-Type: application/json', 'Authorization: Bearer ' . $cfg['api_key']],
        CURLOPT_TIMEOUT => 300,
        CURLOPT_CONNECTTIMEOUT => 15,
    ]);
    $resp = curl_exec($ch);
    $httpCode = (int)curl_getinfo($ch, CURLINFO_HTTP_CODE);
    $curlErr = curl_error($ch);
    curl_close($ch);

    if ($resp === false) {
        $msg = $curlErr;
        if (stripos($curlErr, 'timed out') !== false || stripos($curlErr, 'timeout') !== false) {
            $msg = 'OpenAI 处理超时（' . $curlErr . '）';
        }
        return ['ok' => false, 'error' => 'OpenAI 网络错误: ' . $msg];
    }
    if ($httpCode >= 400) return ['ok' => false, 'error' => 'OpenAI HTTP ' . $httpCode . ': ' . substr($resp, 0, 500)];

    $payload = json_decode($resp, true);
    $content = $payload['choices'][0]['message']['content'] ?? '';
    if ($content === '') return ['ok' => false, 'error' => 'OpenAI 返回为空'];

    $parsed = json_decode($content, true);
    $rows = $parsed['rows'] ?? [];
    if (!is_array($rows)) $rows = [];

    $clean = [];
    foreach ($rows as $r) {
        if (!is_array($r)) continue;
        $clean[] = [
            'txn_date' => trim((string)($r['txn_date'] ?? '')),
            'amount' => (float)($r['amount'] ?? 0),
            'currency' => $b['currency'],
            'counterparty' => trim((string)($r['counterparty'] ?? '')),
            'reference' => trim((string)($r['reference'] ?? '')),
            'bank_ref' => trim((string)($r['bank_ref'] ?? '')),
        ];
    }
    return ['ok' => true, 'rows' => $clean];
}

function openaiParseBankStatement(PDO $pdo, string $bankCode, string $fileBinary, string $origName): array {
    if (!isset(BANK_PROMPTS[$bankCode])) {
        return ['ok' => false, 'error' => '不支持的银行：' . $bankCode];
    }
    $cfg = openaiOcrConfig($pdo);
    if (!$cfg) {
        return ['ok' => false, 'error' => 'OpenAI 未配置：系统设置 → OCR 里填 API Key'];
    }
    $b = BANK_PROMPTS[$bankCode];

    $isPdf = strncmp(substr($fileBinary, 0, 4), "%PDF", 4) === 0;

    if (!$isPdf) {
        // 图片：单次调用
        $head = substr($fileBinary, 0, 16);
        if (strncmp($head, "\x89PNG\r\n\x1a\n", 8) === 0) $mime = 'image/png';
        elseif (strncmp($head, "\xFF\xD8\xFF", 3) === 0) $mime = 'image/jpeg';
        elseif (strncmp($head, "RIFF", 4) === 0 && substr($head, 8, 4) === 'WEBP') $mime = 'image/webp';
        else return ['ok' => false, 'error' => '只支持 PDF / JPG / PNG / WebP（CSV/Excel 暂未做直接解析，可先截图或导出 PDF）'];
        return bankCallOpenAI($cfg, $b, $fileBinary, $origName, $mime);
    }

    // PDF：检查大小 + 估算页数 + 决定是否切块
    if (strlen($fileBinary) > 20 * 1024 * 1024) {
        return ['ok' => false, 'error' => 'PDF 超过 20MB 上限，建议拆分上传'];
    }
    $pageCount = bankEstimatePdfPages($fileBinary);
    $sizeMb = round(strlen($fileBinary) / 1024 / 1024, 2);
    error_log("openai_bank: parsing {$origName} pages~{$pageCount} size={$sizeMb}MB bank={$bankCode}");

    // 5 页以下直接整份调；多页用 poppler 切成 5 页/份分批调
    $pagesPerChunk = 5;
    $chunks = ($pageCount > $pagesPerChunk)
        ? bankPdfSplitToChunks($fileBinary, $pagesPerChunk)
        : [];

    if (empty($chunks)) {
        // 小 PDF 或切分失败 → 整份单次调
        return bankCallOpenAI($cfg, $b, $fileBinary, $origName, 'application/pdf');
    }

    // 多块顺序调用并合并 rows
    error_log("openai_bank: split into " . count($chunks) . " chunks of {$pagesPerChunk} pages");
    $allRows = [];
    foreach ($chunks as $i => $chunkBin) {
        $chunkName = sprintf('%s [chunk %d/%d]', $origName, $i + 1, count($chunks));
        $r = bankCallOpenAI($cfg, $b, $chunkBin, $chunkName, 'application/pdf');
        if (!$r['ok']) {
            // 某一段失败：返回错误但带上已识别的行供人工核对
            return ['ok' => false, 'error' => '第 ' . ($i + 1) . '/' . count($chunks) . ' 段失败：' . $r['error'] . '（已识别 ' . count($allRows) . ' 行）'];
        }
        $allRows = array_merge($allRows, $r['rows']);
    }
    return ['ok' => true, 'rows' => $allRows];
}

// 计算去重 hash：account_id + txn_date + amount + counterparty + bank_ref
function bankTxnDedupHash(int $accountId, array $row): string {
    $key = $accountId . '|' . ($row['txn_date'] ?? '') . '|' . number_format((float)($row['amount'] ?? 0), 2, '.', '')
         . '|' . ($row['counterparty'] ?? '') . '|' . ($row['bank_ref'] ?? '');
    return md5($key);
}
