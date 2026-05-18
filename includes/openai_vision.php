<?php
/**
 * OpenAI Vision 护照识别 — 替换原阿里云 OCR
 *
 * 对外接口（兼容旧 aliyunRecognizePassport 的返回结构）：
 *   - openaiRecognizePassport($pdo, $imageBinary, $logContext)
 *   - flattenPassportFields($raw)        — 复用旧的字段扁平化逻辑
 *   - readFileBinaryByPath($pdo, $path)  — 兼容本地路径 / OSS 路径
 *   - logPassportOcr($pdo, $context, $result) — 写 operation_logs 表
 *
 * Prompt 让 OpenAI 输出阿里云市场返回的 JSON 格式：
 *   {"success":true,"code":200,"data":{"passportNumber":...,"name":...,"namePinyin":...,
 *    "countryNumber":"CHN","birthDate":"YYYY-MM-DD","validDate":"YYYY-MM-DD",
 *    "issueDate":"YYYY-MM-DD","sex":"M|F","birthPlace":"..."}}
 * 这样 flattenPassportFields 不需要任何改动就能 parse。
 */

require_once __DIR__ . '/oss.php'; // encryptSecret / decryptSecret

function openaiOcrConfig($pdo): ?array {
    try {
        $stmt = $pdo->query("SELECT setting_key, setting_value FROM system_settings WHERE setting_key LIKE 'ocr.openai.%'");
        $map = [];
        foreach ($stmt->fetchAll() as $r) $map[$r['setting_key']] = (string)$r['setting_value'];

        $apiKey = (string)($map['ocr.openai.api_key'] ?? '');
        if ($apiKey !== '' && function_exists('decryptSecret')) {
            try { $apiKey = decryptSecret($apiKey); } catch (Exception $e) {}
        }
        if ($apiKey === '') return null;

        return [
            'api_key'  => $apiKey,
            'model'    => trim((string)($map['ocr.openai.model'] ?? 'gpt-4.1-mini')) ?: 'gpt-4.1-mini',
            'endpoint' => trim((string)($map['ocr.openai.endpoint'] ?? '')) ?: 'https://api.openai.com/v1/chat/completions',
        ];
    } catch (Exception $e) {
        return null;
    }
}

/**
 * 把任意 vendor 的 JSON 扁平抽出统一字段（保留旧名称兼容）
 */
function flattenPassportFields(array $raw): array {
    $flat = [];
    array_walk_recursive($raw, function ($v, $k) use (&$flat) {
        if (is_string($v) || is_numeric($v)) {
            $flat[strtolower((string)$k)] = (string)$v;
        }
    });
    $get = function (array $keys) use ($flat) {
        foreach ($keys as $k) {
            $lk = strtolower($k);
            if (isset($flat[$lk]) && $flat[$lk] !== '') return $flat[$lk];
        }
        return '';
    };
    $explicitZh = $get(['ChineseName', 'NameInChinese', 'cn_name', 'name_cn', 'chinese_name', 'chineseName']);
    $explicitPinyin = $get(['NameInPinyin', 'EnglishName', 'NameEn', 'name_en', 'pinyin', 'name_pinyin', 'englishName', 'namePY', 'name_py', 'NamePY', 'NamePinYin', 'pinyinName', 'namePinyin']);
    $genericName = $get(['Name', 'name']);
    $nameZh = $explicitZh;
    $namePinyin = $explicitPinyin;
    if ($genericName !== '') {
        $isAscii = preg_match('/^[A-Za-z\s\.\-<,]+$/u', $genericName) === 1;
        if ($isAscii) {
            if ($namePinyin === '') $namePinyin = $genericName;
        } else {
            if ($nameZh === '') $nameZh = $genericName;
        }
    }

    return [
        'name'            => $nameZh !== '' ? $nameZh : $namePinyin,
        'name_zh'         => $nameZh,
        'name_pinyin'     => $namePinyin,
        'passport_number' => $get(['PassportNo', 'PassportNumber', 'passportNumber', 'passport_no', 'passportno', 'passport_number', 'number', 'idnumber']),
        'nationality'     => $get(['countryNumber', 'CountryNumber', 'country_number', 'IssuingCountry', 'Nationality', 'nationality']) ?: ($get(['Country', 'country']) ?: 'CHN'),
        'birth_date'      => $get(['BirthDate', 'DateOfBirth', 'birth_date', 'birthday', 'dob', 'brith', 'birthDate']),
        'expiry_date'     => $get(['ExpiryDate', 'DateOfExpiry', 'expiry_date', 'expiry', 'date_of_expiry', 'validuntil', 'valid_until', 'expiration', 'validDate', 'valid_date', 'expiryDate']),
        'issue_date'      => $get(['IssueDate', 'DateOfIssue', 'issue_date', 'date_of_issue', 'issueDate']),
        'gender'          => $get(['Sex', 'Gender', 'sex', 'gender']),
        'birth_place'     => $get(['BirthPlace', 'PlaceOfBirth', 'birth_place', 'place_of_birth', 'birthPlace']),
        'mrz_line1'       => $get(['MrzLine1', 'mrzLine1', 'mrz_line1', 'MRZLine1']),
        'mrz_line2'       => $get(['MrzLine2', 'mrzLine2', 'mrz_line2', 'MRZLine2']),
    ];
}

/**
 * ICAO 9303 MRZ 校验位算法：A=10..Z=35，'<'=0，0-9 取原值，
 * 加权 [7,3,1] 循环求和后 mod 10。
 */
function mrzCheckDigit(string $field): int {
    $weights = [7, 3, 1];
    $sum = 0;
    $len = strlen($field);
    for ($i = 0; $i < $len; $i++) {
        $c = $field[$i];
        if ($c >= '0' && $c <= '9') $v = ord($c) - ord('0');
        elseif ($c >= 'A' && $c <= 'Z') $v = ord($c) - ord('A') + 10;
        elseif ($c === '<') $v = 0;
        else return -1; // 出现非法字符（MRZ 应该只有 A-Z 0-9 <）
        $sum += $v * $weights[$i % 3];
    }
    return $sum % 10;
}

/**
 * 严格校验 OpenAI 返回的护照号：
 * 1) 长度 / 国籍格式合理（中国 9 位、其它 6-10 位）
 * 2) 若返回了 MRZ，用 ICAO 9303 校验位算法验证 MRZ 准确性
 * 3) MRZ 推出的护照号与印刷号交叉对比，必须一致
 *
 * 任何一项不通过就直接拒，让用户人工核对原件 —— 不让 OpenAI 在合规文件上蒙混过关。
 * @return array ['ok' => bool, 'error' => string|null]
 */
function validatePassportRecognition(array $fields): array {
    $printed = strtoupper(preg_replace('/\s/', '', (string)($fields['passport_number'] ?? '')));
    if ($printed === '') return ['ok' => false, 'error' => '未识别到护照号'];

    // 通用长度校验：6-10 位（覆盖主流国家护照号）
    $printedLen = strlen($printed);
    if ($printedLen < 6 || $printedLen > 10) {
        return ['ok' => false, 'error' => "护照号 '{$printed}' 长度 {$printedLen} 位异常（应为 6-10 位），请人工核对原件"];
    }

    // 中国护照专项：必须 9 位、1-2 字母 + 数字
    $nat = strtoupper(substr((string)($fields['nationality'] ?? ''), 0, 3));
    if ($nat === 'CHN') {
        if ($printedLen !== 9 || !preg_match('/^[A-Z]{1,2}\d{7,8}$/', $printed)) {
            return ['ok' => false, 'error' => "中国护照号必须 9 位且开头 1-2 个字母，识别到 '{$printed}'（{$printedLen} 位），请人工核对原件"];
        }
    }

    // MRZ 交叉校验（拿到 MRZ 第二行才能做）
    $mrz2 = strtoupper(preg_replace('/\s/', '', (string)($fields['mrz_line2'] ?? '')));
    if (strlen($mrz2) >= 44) {
        // TD3 第 2 行：前 9 位是护照号字段（含 < 填充），第 10 位（索引 9）是该字段校验位
        $mrzField = substr($mrz2, 0, 9);
        $mrzCheck = $mrz2[9];
        $calcCheck = mrzCheckDigit($mrzField);
        if ($calcCheck === -1) {
            return ['ok' => false, 'error' => "MRZ 第二行含非法字符: '{$mrzField}'，识别可能错位，请人工核对"];
        }
        if ((string)$calcCheck !== $mrzCheck) {
            return ['ok' => false, 'error' => "MRZ 校验位不匹配（字段 '{$mrzField}' 算出 {$calcCheck} ≠ 读到 '{$mrzCheck}'），护照号识别有误，请人工核对原件"];
        }
        // MRZ 校验位通过 → 提取护照号（去 < 填充）与印刷号对比
        $mrzNumber = str_replace('<', '', $mrzField);
        if ($printed !== $mrzNumber) {
            return ['ok' => false, 'error' => "护照号识别冲突：印刷号 '{$printed}' ≠ MRZ 推出的 '{$mrzNumber}'，请人工核对原件"];
        }
    } else {
        // MRZ 没读到 → 单凭印刷号 + 长度校验通过，记日志但放行
        error_log("validatePassportRecognition: 未拿到完整 MRZ（长度 " . strlen($mrz2) . "），单凭印刷号 {$printed} 通过");
    }

    return ['ok' => true, 'error' => null];
}

function readFileBinaryByPath($pdo, string $filePath): ?string {
    if ($filePath === '') return null;
    if (preg_match('#^oss://#', $filePath)) {
        require_once __DIR__ . '/oss.php';
        try {
            [$bucket, $key] = parseOssPath($filePath);
            if (!$bucket || !$key) return null;
            $client = ossPublicClient($pdo);
            if (!$client) return null;
            $bin = $client->getObject($bucket, $key);
            return is_string($bin) && $bin !== '' ? $bin : null;
        } catch (Exception $e) {
            error_log('OSS read failed for ' . $filePath . ': ' . $e->getMessage());
            return null;
        }
    }
    $abs = $filePath;
    if (!preg_match('#^/#', $abs)) {
        $abs = __DIR__ . '/../' . ltrim($abs, '/');
    }
    if (!is_readable($abs)) return null;
    $bin = @file_get_contents($abs);
    return $bin === false ? null : $bin;
}

function logPassportOcr($pdo, array $context, array $result): void {
    try {
        $userId = function_exists('currentUserIdSafe') ? (int)currentUserIdSafe() : 0;
        $username = '';
        if ($userId) {
            try {
                $u = $pdo->prepare("SELECT name FROM users WHERE id = ?");
                $u->execute([$userId]);
                $username = (string)($u->fetchColumn() ?: '');
            } catch (Exception $e) {}
        }
        $detail = [
            'trigger'   => $context['trigger'] ?? '',
            'doc_id'    => $context['doc_id'] ?? 0,
            'doc_name'  => $context['doc_name'] ?? '',
            'file_path' => $context['file_path'] ?? '',
            'task_id'   => $context['task_id'] ?? 0,
            'opp_id'    => $context['opp_id'] ?? 0,
            'ok'        => !empty($result['ok']),
            'mode'      => $result['mode'] ?? 'openai',
            'model'     => $result['model'] ?? '',
            'http_code' => $result['http_code'] ?? 0,
            'usage'     => $result['usage'] ?? null,
            'error'     => $result['error'] ?? '',
            'data'      => $result['data'] ?? null,
        ];
        $docId = (int)($context['doc_id'] ?? 0);
        $taskId = (int)($context['task_id'] ?? 0);
        $stmt = $pdo->prepare("INSERT INTO operation_logs (user_id, username, action, target_type, target_id, detail, ip) VALUES (?, ?, 'passport_ocr', ?, ?, ?, ?)");
        $stmt->execute([
            $userId,
            $username,
            $docId > 0 ? 'opportunity_document' : ($taskId > 0 ? 'delivery_task' : ''),
            $docId > 0 ? $docId : $taskId,
            json_encode($detail, JSON_UNESCAPED_UNICODE),
            $_SERVER['REMOTE_ADDR'] ?? '',
        ]);
    } catch (Exception $e) {
        error_log('logPassportOcr failed: ' . $e->getMessage());
    }
}

/**
 * 把 PDF 第 1 页转成 JPG（200 DPI），用于喂 OpenAI Vision。
 * 依赖系统的 pdftoppm（poppler-utils）；没装就返回 null，让上层降级到错误提示。
 */
function pdfFirstPageToJpeg(string $pdfBin): ?string {
    if (!function_exists('exec')) return null;
    // 直接查常见绝对路径，避开 PHP-FPM 的 PATH 限制 / 子壳 builtin 差异
    $candidates = ['/usr/bin/pdftoppm', '/usr/local/bin/pdftoppm', '/opt/homebrew/bin/pdftoppm', '/bin/pdftoppm'];
    $pdftoppm = null;
    foreach ($candidates as $p) {
        if (is_executable($p)) { $pdftoppm = $p; break; }
    }
    // 兜底：试 which / command -v（万一装在非标准路径）
    if ($pdftoppm === null) {
        @exec('which pdftoppm 2>/dev/null', $whichOut);
        if (!empty($whichOut) && is_executable(trim($whichOut[0]))) $pdftoppm = trim($whichOut[0]);
    }
    if ($pdftoppm === null) {
        error_log('pdfFirstPageToJpeg: pdftoppm not found at any known path');
        return null;
    }

    $tmpPdf = tempnam(sys_get_temp_dir(), 'kbliocr_') . '.pdf';
    if (file_put_contents($tmpPdf, $pdfBin) === false) { @unlink($tmpPdf); return null; }
    $outPrefix = $tmpPdf . '_p';
    // -r 200: 200 DPI；-f 1 -l 1: 只第 1 页；-jpeg: JPEG 输出
    $cmd = escapeshellarg($pdftoppm) . ' -jpeg -r 200 -f 1 -l 1 '
        . escapeshellarg($tmpPdf) . ' ' . escapeshellarg($outPrefix) . ' 2>&1';
    @exec($cmd, $output, $code);
    @unlink($tmpPdf);
    // pdftoppm 输出文件名固定为 {prefix}-1.jpg
    $jpgPath = $outPrefix . '-1.jpg';
    if ($code !== 0 || !file_exists($jpgPath)) {
        @unlink($jpgPath);
        error_log('pdfFirstPageToJpeg failed: code=' . $code . ' cmd=' . $cmd . ' out=' . implode(' ', (array)$output));
        return null;
    }
    $jpg = @file_get_contents($jpgPath);
    @unlink($jpgPath);
    return $jpg !== false ? $jpg : null;
}

/**
 * 用 OpenAI Vision 识别护照
 * @param string $imageBinary 图片二进制（≤ 10MB；OpenAI 接受 PNG/JPEG/WebP/GIF；PDF 会自动转 JPG）
 * @param array  $logContext  日志上下文：doc_id / task_id / opp_id / doc_name / file_path / trigger
 * @return array  ['ok' => bool, 'data' => [normalized fields], 'raw' => array, 'error' => string|null]
 */
function openaiRecognizePassport($pdo, string $imageBinary, array $logContext = []): array {
    $cfg = openaiOcrConfig($pdo);
    if (!$cfg) {
        $r = ['ok' => false, 'error' => 'OCR 未配置：请在系统设置中配置 OpenAI API Key'];
        if (!empty($logContext)) logPassportOcr($pdo, $logContext, $r);
        return $r;
    }

    // PDF：尝试用 pdftoppm 转第 1 页为 JPG。失败时给精确诊断（区分 exec 禁用 / 未装 / 转失败）
    if (strncmp(substr($imageBinary, 0, 4), "%PDF", 4) === 0) {
        $jpg = pdfFirstPageToJpeg($imageBinary);
        if ($jpg !== null) {
            $imageBinary = $jpg;
        } else {
            // 精确诊断到底卡在哪里
            if (!function_exists('exec')) {
                $err = 'OCR 失败：PHP 的 exec 函数被 php.ini 禁用，无法调用 pdftoppm 转 PDF。'
                    . '解决：宝塔面板 → 软件商店 → 已安装 → PHP-X.X → 设置 → 「禁用函数」里删掉 exec'
                    . '（建议同时删掉 shell_exec），保存后重启 PHP-FPM。';
            } elseif (!is_executable('/usr/bin/pdftoppm')
                      && !is_executable('/usr/local/bin/pdftoppm')
                      && !is_executable('/bin/pdftoppm')) {
                $err = 'OCR 失败：服务器未装 poppler-utils（pdftoppm）。'
                    . '阿里云 Linux 跑 dnf install -y poppler-utils 即可；Debian/Ubuntu 跑 apt install -y poppler-utils。';
            } else {
                $err = 'OCR 失败：pdftoppm 已装但转换失败（可能 PDF 损坏 / 加密 / 在非标准路径）。'
                    . '看 PHP error log（搜 pdfFirstPageToJpeg）能看到完整命令和 pdftoppm 的输出。';
            }
            $r = ['ok' => false, 'mode' => 'openai', 'error' => $err];
            if (!empty($logContext)) logPassportOcr($pdo, $logContext, $r);
            return $r;
        }
    }

    // 严格嗅探 mime —— OpenAI Vision 只接受 PNG/JPEG/GIF/WebP。
    // 其它格式（HEIC/TIFF/BMP 等）提前返回清楚错误，不浪费 API 调用 + 不给用户神秘 400
    $head = substr($imageBinary, 0, 16);
    $mime = '';
    if (strncmp($head, "\x89PNG\r\n\x1a\n", 8) === 0) {
        $mime = 'image/png';
    } elseif (strncmp($head, "\xFF\xD8\xFF", 3) === 0) {
        $mime = 'image/jpeg';
    } elseif (strncmp($head, "GIF8", 4) === 0) {
        $mime = 'image/gif';
    } elseif (strncmp($head, "RIFF", 4) === 0 && substr($head, 8, 4) === 'WEBP') {
        $mime = 'image/webp';
    } else {
        // 识别常见不支持格式给针对性提示
        $brand = substr($head, 8, 4);
        $hexHead = bin2hex(substr($head, 0, 8));
        if (substr($head, 4, 4) === 'ftyp' && in_array($brand, ['heic','heix','hevc','hevx','mif1','msf1'], true)) {
            $err = 'OCR 失败：这张是 HEIC 格式（iPhone 默认拍照格式），OpenAI 不支持。'
                . '解决：iPhone 设置 → 相机 → 格式 → 选「最兼容」改成 JPEG；或先在电脑上转成 JPG 再上传。';
        } elseif (strncmp($head, "II\x2A\x00", 4) === 0 || strncmp($head, "MM\x00\x2A", 4) === 0) {
            $err = 'OCR 失败：TIFF 格式不被 OpenAI 支持，请转成 JPG/PNG 后再上传。';
        } elseif (strncmp($head, "BM", 2) === 0) {
            $err = 'OCR 失败：BMP 格式不被 OpenAI 支持，请转成 JPG/PNG 后再上传。';
        } else {
            $err = "OCR 失败：不识别的图片格式（前 8 字节: $hexHead）。请确认是 JPG / PNG / WebP / GIF。";
        }
        $r = ['ok' => false, 'error' => $err, 'mode' => 'openai'];
        if (!empty($logContext)) logPassportOcr($pdo, $logContext, $r);
        return $r;
    }

    $base64 = base64_encode($imageBinary);
    $dataUrl = 'data:' . $mime . ';base64,' . $base64;

    $systemPrompt = "你是护照 OCR 工具。看图后必须只输出一个 JSON 对象，结构严格如下：\n"
        . "{\"success\":true,\"code\":200,\"data\":{"
        . "\"passportNumber\":\"<护照号，仅大写字母+数字，无空格>\","
        . "\"name\":\"<中国护照填中文姓名；非中国护照填空字符串>\","
        . "\"namePinyin\":\"<姓名拼音/拉丁转写；中国护照填签发拼音；非中国护照填本地拉丁姓名>\","
        . "\"countryNumber\":\"<ISO 3166 三字母国籍代码，如 CHN/IDN/USA/GBR>\","
        . "\"birthDate\":\"<出生日期 YYYY-MM-DD>\","
        . "\"validDate\":\"<护照到期日期 YYYY-MM-DD>\","
        . "\"issueDate\":\"<护照签发日期 YYYY-MM-DD>\","
        . "\"sex\":\"<M 或 F>\","
        . "\"birthPlace\":\"<出生地，可读取则填，否则空>\","
        . "\"mrzLine1\":\"<MRZ 第一行 44 个字符原文，逐字符抄录，包括 < 填充符；读不到填空字符串>\","
        . "\"mrzLine2\":\"<MRZ 第二行 44 个字符原文，逐字符抄录，包括 < 填充符；读不到填空字符串>\""
        . "}}\n"
        . "**MRZ 必须逐字符原样抄录**：底部两行机读区是后端校验护照号准确性的关键，"
        . "不允许"美化"、不允许省略 < 填充符、不允许把 0 写成 O 或反过来。如果某行确实模糊不清，留空字符串，不要瞎猜。\n"
        . "**护照号识别规则（重要）**：\n"
        . "1) 中国护照号**总共 9 个字符**，有两种格式，都要支持：\n"
        . "   a. 老版：1 个大写字母 + 8 位数字，例：E12345678 / G98765432\n"
        . "   b. 新版（国家移民管理局签发）：2 个大写字母 + 7 位数字，例：EA1234567 / ER6798798 / EF9876543\n"
        . "   不论哪种都是 9 位。多识别一位或少识别一位都是错误。\n"
        . "2) 印尼护照号通常是 8 个大写字母数字混合（如 A1234567 或 X9876543）。\n"
        . "3) **优先以护照信息页上『护照号码 / Passport No.』那一栏印刷的号码为准**；与 MRZ 不一致时以该栏为准。\n"
        . "4) MRZ 第二行前若干位是护照号字段，但**最后多 1 位是校验位，不属于护照号**。例：MRZ `ER67987983CHN...`，护照号是 `ER6798798`（去掉末位校验数字 3），不是 `ER67987983` 也不是 `E67987983`。\n"
        . "5) 不要把页码 / 编号 / 签发机关代码混进护照号。\n"
        . "6) 护照号必须只包含大写 A-Z 和 0-9，绝对不能有 < 空格 横线。\n"
        . "7) 识别完后数一遍：中国护照号必须正好 9 位，且开头字母数要么 1 个要么 2 个。\n"
        . "识别不到的字段填空字符串而非 null。如完全不是护照图片，返回 {\"success\":false,\"code\":400,\"data\":{}}。"
        . "只输出 JSON，不要 markdown，不要解释。";

    $body = json_encode([
        'model' => $cfg['model'],
        'messages' => [
            ['role' => 'system', 'content' => $systemPrompt],
            ['role' => 'user', 'content' => [
                ['type' => 'text', 'text' => '请识别这张护照。'],
                ['type' => 'image_url', 'image_url' => ['url' => $dataUrl]],
            ]],
        ],
        'response_format' => ['type' => 'json_object'],
        'temperature' => 0,
    ], JSON_UNESCAPED_UNICODE);

    $ch = curl_init($cfg['endpoint']);
    curl_setopt_array($ch, [
        CURLOPT_RETURNTRANSFER => true,
        CURLOPT_POST => true,
        CURLOPT_POSTFIELDS => $body,
        CURLOPT_HTTPHEADER => [
            'Content-Type: application/json',
            'Authorization: Bearer ' . $cfg['api_key'],
        ],
        CURLOPT_TIMEOUT => 60,
        CURLOPT_CONNECTTIMEOUT => 15,
    ]);
    $resp = curl_exec($ch);
    $httpCode = (int)curl_getinfo($ch, CURLINFO_HTTP_CODE);
    $err = curl_error($ch);
    curl_close($ch);

    if ($resp === false) {
        $r = ['ok' => false, 'error' => 'OpenAI 网络错误: ' . $err, 'http_code' => $httpCode];
        logPassportOcr($pdo, $logContext, $r);
        return $r;
    }
    if ($httpCode !== 200) {
        $r = ['ok' => false, 'error' => 'OpenAI HTTP ' . $httpCode . ': ' . substr($resp, 0, 500), 'http_code' => $httpCode];
        logPassportOcr($pdo, $logContext, $r);
        return $r;
    }

    $json = json_decode($resp, true);
    if (!is_array($json) || empty($json['choices'][0]['message']['content'])) {
        $r = ['ok' => false, 'error' => 'OpenAI 响应解析失败', 'http_code' => $httpCode, 'raw' => substr($resp, 0, 500)];
        logPassportOcr($pdo, $logContext, $r);
        return $r;
    }

    $content = (string)$json['choices'][0]['message']['content'];
    $parsed = json_decode($content, true);
    if (!is_array($parsed)) {
        $r = ['ok' => false, 'error' => 'OpenAI 输出非 JSON: ' . substr($content, 0, 300), 'http_code' => $httpCode];
        logPassportOcr($pdo, $logContext, $r);
        return $r;
    }

    if (isset($parsed['success']) && $parsed['success'] === false) {
        $r = ['ok' => false, 'error' => 'OpenAI 判定为非护照图片', 'mode' => 'openai', 'raw' => $parsed, 'http_code' => $httpCode];
        logPassportOcr($pdo, $logContext, $r);
        return $r;
    }

    $fields = flattenPassportFields($parsed);
    if (empty($fields['passport_number'])) {
        $r = ['ok' => false, 'error' => '识别成功但未抽出护照号', 'mode' => 'openai', 'raw' => $parsed, 'data' => $fields, 'http_code' => $httpCode];
        logPassportOcr($pdo, $logContext, $r);
        return $r;
    }

    // 严格校验护照号：长度/格式 + MRZ 校验位 + MRZ vs 印刷号交叉对比
    // 任何疑似错误直接拒，让用户人工核对原件
    $validation = validatePassportRecognition($fields);
    if (!$validation['ok']) {
        $r = ['ok' => false, 'mode' => 'openai',
            'error' => '护照号识别质量校验未通过：' . $validation['error'],
            'data' => $fields, 'raw' => $parsed, 'http_code' => $httpCode];
        logPassportOcr($pdo, $logContext, $r);
        return $r;
    }

    $usage = $json['usage'] ?? null;
    $r = [
        'ok'        => true,
        'mode'      => 'openai',
        'model'     => $cfg['model'],
        'usage'     => $usage,
        'data'      => $fields,
        'raw'       => $parsed,
        'http_code' => $httpCode,
    ];
    logPassportOcr($pdo, $logContext, $r);
    return $r;
}

/**
 * 用 OpenAI 把印尼文 KBLI 行业名翻成简洁中文行业名
 *
 * Azure 通用机翻对 KBLI 这种简短的官方行业分类名很弱（例：
 * "Perdagangan Eceran Padi Dan Palawija" 被翻成 "零售贸易与零售贸易"），
 * 这里换成带行业上下文的 LLM 翻译。复用护照 OCR 的 OpenAI 配置。
 *
 * @param array $idTitles 印尼文 title 列表
 * @return array [印尼文 => 中文]，未配置 / 全部失败返回 []
 */
function kbliTranslateViaOpenAI($pdo, array $idTitles): array {
    $idTitles = array_values(array_unique(array_filter(
        array_map(fn($t) => trim((string)$t), $idTitles),
        fn($t) => $t !== ''
    )));
    if (empty($idTitles)) return [];

    $cfg = openaiOcrConfig($pdo);
    if (!$cfg) return [];

    $systemPrompt = "你是印尼 KBLI（Klasifikasi Baku Lapangan Usaha Indonesia，印尼标准行业分类）翻译专家。\n"
        . "用户给你一个 JSON 数组，里面是印尼文的 KBLI 行业分类名称。\n"
        . "把每一条翻译成简洁、专业、符合中文商业习惯的行业名称：\n"
        . "- 不要逐字直译，不要加解释或括注\n"
        . "- 保留行业层级语义：Perdagangan Besar=批发、Perdagangan Eceran=零售、Industri=制造/工业、"
        . "Jasa=服务、Aktivitas=活动/业务、Budidaya=养殖/种植\n"
        . "- 专有名词（Padi=稻谷、Palawija=杂粮、Tekstil=纺织品等）要译准\n"
        . "只输出一个 JSON 对象：key 是原印尼文（与输入完全一致），value 是中文译名。不要 markdown，不要多余文字。";

    $out = [];
    // 一次最多翻 40 条，避免单请求过大
    foreach (array_chunk($idTitles, 40) as $chunk) {
        $body = json_encode([
            'model' => $cfg['model'],
            'messages' => [
                ['role' => 'system', 'content' => $systemPrompt],
                ['role' => 'user', 'content' => json_encode(array_values($chunk), JSON_UNESCAPED_UNICODE)],
            ],
            'response_format' => ['type' => 'json_object'],
            'temperature' => 0,
        ], JSON_UNESCAPED_UNICODE);

        $ch = curl_init($cfg['endpoint']);
        curl_setopt_array($ch, [
            CURLOPT_RETURNTRANSFER => true,
            CURLOPT_POST => true,
            CURLOPT_POSTFIELDS => $body,
            CURLOPT_HTTPHEADER => [
                'Content-Type: application/json',
                'Authorization: Bearer ' . $cfg['api_key'],
            ],
            CURLOPT_TIMEOUT => 60,
            CURLOPT_CONNECTTIMEOUT => 15,
        ]);
        $resp = curl_exec($ch);
        $httpCode = (int)curl_getinfo($ch, CURLINFO_HTTP_CODE);
        curl_close($ch);

        if ($resp === false || $httpCode !== 200) {
            error_log("kbliTranslateViaOpenAI HTTP $httpCode: " . substr((string)$resp, 0, 300));
            continue;
        }
        $json = json_decode($resp, true);
        $content = (string)($json['choices'][0]['message']['content'] ?? '');
        if ($content === '') continue;
        $map = json_decode($content, true);
        if (!is_array($map)) continue;
        foreach ($chunk as $t) {
            $zh = $map[$t] ?? '';
            if (is_string($zh) && trim($zh) !== '' && trim($zh) !== $t) {
                $out[$t] = trim($zh);
            }
        }
    }
    return $out;
}

/**
 * 把用户的中文/英文 KBLI 搜索词转成印尼文检索词，用于喂 OSS autocomplete。
 * OSS autocomplete 只认印尼文/编码，喂中文会返回一堆不相关的码。
 * 例：化妆品 → kosmetik；餐厅 → restoran。失败返回空字符串。
 */
/**
 * 用 OpenAI 把印尼文 KBLI 业务描述（"Kelompok ini mencakup..." 之类的整段文字）
 * 批量翻成中文。比 title 长很多（500-1500 字），所以每批只翻 10 条。
 * 返回 [印尼文原文 => 中文译文]，失败/未配置返回 []
 */
function kbliTranslateDescViaOpenAI($pdo, array $idDescs): array {
    $idDescs = array_values(array_unique(array_filter(
        array_map(fn($t) => trim((string)$t), $idDescs),
        fn($t) => $t !== ''
    )));
    if (empty($idDescs)) return [];

    $cfg = openaiOcrConfig($pdo);
    if (!$cfg) return [];

    $systemPrompt = "你是印尼 KBLI 行业分类翻译专家。\n"
        . "用户给你一个 JSON 数组，里面是印尼文的 KBLI 行业业务描述段（通常以 \"Kelompok/Subgolongan/Golongan/Kegiatan ini mencakup/meliputi...\" 开头）。\n"
        . "把每一段完整、准确地翻译成中文：\n"
        . "- 保持原意完整，不要省略例子或细节\n"
        . "- 行业术语规范：Perdagangan Besar=批发、Perdagangan Eceran=零售、Industri=制造业、Jasa=服务、Aktivitas=活动\n"
        . "- 开头 \"Kelompok ini mencakup...\" 译为 \"本组包括...\"；\"Kelompok ini juga mencakup\" = \"本组还包括\"；\"Kelompok ini tidak mencakup\" = \"本组不包括\"\n"
        . "- 保留括号里的印尼文专有名词（如 \"标准认证书（Sertifikat Standar）\"），让用户能对照原文\n"
        . "- 不要加额外解释或译注\n"
        . "只输出一个 JSON 对象：key 是原印尼文（与输入完全一致），value 是中文译文。不要 markdown。";

    $out = [];
    // 描述很长（~500-1500 字/条 → 中文 ~400-600 tokens/条）。
    // gpt-4.1-mini 输出上限 ~16k tokens，每批 20 条最坏 ~12k，留 4k 余量防长条截断
    foreach (array_chunk($idDescs, 20) as $chunk) {
        $body = json_encode([
            'model' => $cfg['model'],
            'messages' => [
                ['role' => 'system', 'content' => $systemPrompt],
                ['role' => 'user', 'content' => json_encode(array_values($chunk), JSON_UNESCAPED_UNICODE)],
            ],
            'response_format' => ['type' => 'json_object'],
            'temperature' => 0,
        ], JSON_UNESCAPED_UNICODE);

        $ch = curl_init($cfg['endpoint']);
        curl_setopt_array($ch, [
            CURLOPT_RETURNTRANSFER => true,
            CURLOPT_POST => true,
            CURLOPT_POSTFIELDS => $body,
            CURLOPT_HTTPHEADER => [
                'Content-Type: application/json',
                'Authorization: Bearer ' . $cfg['api_key'],
            ],
            CURLOPT_TIMEOUT => 120,
            CURLOPT_CONNECTTIMEOUT => 15,
        ]);
        $resp = curl_exec($ch);
        $httpCode = (int)curl_getinfo($ch, CURLINFO_HTTP_CODE);
        curl_close($ch);

        if ($resp === false || $httpCode !== 200) {
            error_log("kbliTranslateDescViaOpenAI HTTP $httpCode: " . substr((string)$resp, 0, 300));
            continue;
        }
        $json = json_decode($resp, true);
        $content = (string)($json['choices'][0]['message']['content'] ?? '');
        if ($content === '') continue;
        $map = json_decode($content, true);
        if (!is_array($map)) continue;
        foreach ($chunk as $t) {
            $zh = $map[$t] ?? '';
            if (is_string($zh) && trim($zh) !== '' && trim($zh) !== $t) {
                $out[$t] = trim($zh);
            }
        }
    }
    return $out;
}

function kbliQueryToIndonesian($pdo, string $q): string {
    $q = trim($q);
    if ($q === '') return '';
    $cfg = openaiOcrConfig($pdo);
    if (!$cfg) return '';

    $body = json_encode([
        'model' => $cfg['model'],
        'messages' => [
            ['role' => 'system', 'content' =>
                "你是印尼 KBLI 行业分类检索助手。用户给一个行业关键词（中文或英文），"
                . "只回一个最贴切的印尼文检索词（1-3 个词，全小写，不要解释、不要标点、不要引号）。"
                . "例：化妆品→kosmetik；餐厅→restoran；软件开发→pengembangan perangkat lunak；咖啡店→kedai kopi。"],
            ['role' => 'user', 'content' => $q],
        ],
        'temperature' => 0,
    ], JSON_UNESCAPED_UNICODE);

    $ch = curl_init($cfg['endpoint']);
    curl_setopt_array($ch, [
        CURLOPT_RETURNTRANSFER => true,
        CURLOPT_POST => true,
        CURLOPT_POSTFIELDS => $body,
        CURLOPT_HTTPHEADER => [
            'Content-Type: application/json',
            'Authorization: Bearer ' . $cfg['api_key'],
        ],
        CURLOPT_TIMEOUT => 20,
        CURLOPT_CONNECTTIMEOUT => 8,
    ]);
    $resp = curl_exec($ch);
    $httpCode = (int)curl_getinfo($ch, CURLINFO_HTTP_CODE);
    curl_close($ch);
    if ($resp === false || $httpCode !== 200) {
        error_log("kbliQueryToIndonesian HTTP $httpCode");
        return '';
    }
    $json = json_decode($resp, true);
    $out = trim((string)($json['choices'][0]['message']['content'] ?? ''));
    // 清理：去引号/换行，压缩空白，限长
    $out = preg_replace('/\s+/', ' ', trim(str_replace(['"', "'", "\n", "\r"], ' ', $out)));
    return mb_substr($out, 0, 60);
}
