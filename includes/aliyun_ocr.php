<?php
/**
 * 阿里云 OCR (官方 ocr-api 产品) 调用封装
 *
 * 配置来源 (system_settings)：
 *   ocr.aliyun.endpoint            — 默认 ocr-api.cn-shanghai.aliyuncs.com
 *   ocr.aliyun.access_key_id       — 缺失时回退 oss.access_key_id
 *   ocr.aliyun.access_key_secret   — 缺失时回退 oss.access_key_secret（同样 AES 加密）
 *
 * 实现的是 ACS3-HMAC-SHA256（POP v3）签名，调用 RecognizePassport API
 * （version 2021-07-07），中国 / 国际护照都支持。
 */

require_once __DIR__ . '/oss.php'; // 复用 decryptSecret()

function aliyunOcrConfig($pdo): ?array {
    static $cached = null;
    if ($cached !== null) return $cached === false ? null : $cached;
    try {
        $stmt = $pdo->query("SELECT setting_key, setting_value FROM system_settings WHERE setting_key LIKE 'ocr.aliyun.%' OR setting_key LIKE 'oss.%'");
        $rows = $stmt->fetchAll();
        $map = [];
        foreach ($rows as $r) $map[$r['setting_key']] = (string)$r['setting_value'];

        // 模式 A：阿里云市场 APPCODE（域名 *.market.alicloudapi.com，全球可达）
        $appcode = !empty($map['ocr.aliyun.appcode']) ? $map['ocr.aliyun.appcode'] : '';
        $marketUrl = !empty($map['ocr.aliyun.marketplace_url']) ? $map['ocr.aliyun.marketplace_url'] : '';

        // 模式 B：POP v3 官方 OCR API（仅 cn-shanghai 部署，境外服务器可能 DNS 不通）
        $endpoint = !empty($map['ocr.aliyun.endpoint'])
            ? $map['ocr.aliyun.endpoint']
            : 'ocr-api.cn-shanghai.aliyuncs.com';
        $keyId = !empty($map['ocr.aliyun.access_key_id'])
            ? $map['ocr.aliyun.access_key_id']
            : (!empty($map['oss.access_key_id']) ? $map['oss.access_key_id'] : '');
        $keySecretEnc = !empty($map['ocr.aliyun.access_key_secret'])
            ? $map['ocr.aliyun.access_key_secret']
            : (!empty($map['oss.access_key_secret']) ? $map['oss.access_key_secret'] : '');
        $keySecret = $keySecretEnc ? decryptSecret($keySecretEnc) : '';

        // 优先模式 A：APPCODE + URL 都填了
        if ($appcode && $marketUrl) {
            $cached = [
                'mode' => 'appcode',
                'appcode' => $appcode,
                'marketplace_url' => $marketUrl,
            ];
            return $cached;
        }
        // 退回模式 B：POP v3
        if ($keyId && $keySecret) {
            $cached = [
                'mode' => 'pop',
                'endpoint' => $endpoint,
                'access_key_id' => $keyId,
                'access_key_secret' => $keySecret,
            ];
            return $cached;
        }
        $cached = false;
        return null;
    } catch (Exception $e) {
        error_log('aliyunOcrConfig: ' . $e->getMessage());
        return null;
    }
}

/**
 * ACS3-HMAC-SHA256 签名调用 Aliyun POP v3 API
 *
 * @param string $action       例如 RecognizePassport
 * @param string $version      例如 2021-07-07
 * @param string $body         请求体（octet-stream 时是图片二进制）
 * @param string $contentType  默认 application/octet-stream
 * @param array  $query        URL query 参数（按需）
 * @return array ['ok' => bool, 'raw' => array|null, 'error' => string|null, 'http_code' => int]
 */
function aliyunPopCall($pdo, string $action, string $version, string $body, string $contentType = 'application/octet-stream', array $query = []): array {
    $cfg = aliyunOcrConfig($pdo);
    if (!$cfg) {
        return ['ok' => false, 'error' => 'OCR 未配置：请在系统设置中配置阿里云 OCR AccessKey（或共用 OSS AK）', 'http_code' => 0];
    }
    $endpoint = $cfg['endpoint'];
    $ak = $cfg['access_key_id'];
    $sk = $cfg['access_key_secret'];
    $method = 'POST';
    $uri = '/';

    // canonical query
    ksort($query);
    $cqParts = [];
    foreach ($query as $k => $v) {
        $cqParts[] = rawurlencode((string)$k) . '=' . rawurlencode((string)$v);
    }
    $canonicalQuery = implode('&', $cqParts);

    $payloadHash = hash('sha256', $body);
    $now = gmdate('Y-m-d\TH:i:s\Z');
    $nonce = bin2hex(random_bytes(16));

    // canonical headers — keys 全小写，按字典序排
    $headers = [
        'host' => $endpoint,
        'x-acs-action' => $action,
        'x-acs-version' => $version,
        'x-acs-date' => $now,
        'x-acs-signature-nonce' => $nonce,
        'x-acs-content-sha256' => $payloadHash,
    ];
    ksort($headers);
    $canonicalHeaders = '';
    $signedNames = [];
    foreach ($headers as $k => $v) {
        $canonicalHeaders .= $k . ':' . trim($v) . "\n";
        $signedNames[] = $k;
    }
    $signedHeaders = implode(';', $signedNames);

    $canonicalRequest = $method . "\n"
        . $uri . "\n"
        . $canonicalQuery . "\n"
        . $canonicalHeaders . "\n"
        . $signedHeaders . "\n"
        . $payloadHash;

    $stringToSign = 'ACS3-HMAC-SHA256' . "\n" . hash('sha256', $canonicalRequest);
    $signature = hash_hmac('sha256', $stringToSign, $sk);
    $auth = 'ACS3-HMAC-SHA256 Credential=' . $ak . ',SignedHeaders=' . $signedHeaders . ',Signature=' . $signature;

    $url = 'https://' . $endpoint . $uri . ($canonicalQuery ? '?' . $canonicalQuery : '');

    $curlHeaders = [
        'Authorization: ' . $auth,
        'Content-Type: ' . $contentType,
        'host: ' . $endpoint,
        'x-acs-action: ' . $action,
        'x-acs-version: ' . $version,
        'x-acs-date: ' . $now,
        'x-acs-signature-nonce: ' . $nonce,
        'x-acs-content-sha256: ' . $payloadHash,
    ];

    $ch = curl_init($url);
    curl_setopt_array($ch, [
        CURLOPT_RETURNTRANSFER => true,
        CURLOPT_POST => true,
        CURLOPT_POSTFIELDS => $body,
        CURLOPT_HTTPHEADER => $curlHeaders,
        CURLOPT_TIMEOUT => 30,
        CURLOPT_CONNECTTIMEOUT => 10,
    ]);
    $resp = curl_exec($ch);
    $httpCode = (int)curl_getinfo($ch, CURLINFO_HTTP_CODE);
    $err = curl_error($ch);
    curl_close($ch);

    if ($resp === false) {
        return ['ok' => false, 'error' => 'OCR 网络错误: ' . $err, 'http_code' => $httpCode];
    }
    $json = json_decode($resp, true);
    if (!is_array($json)) {
        return ['ok' => false, 'error' => 'OCR 响应解析失败 HTTP ' . $httpCode, 'http_code' => $httpCode, 'raw' => substr($resp, 0, 500)];
    }
    if ($httpCode !== 200) {
        $msg = $json['Message'] ?? ('HTTP ' . $httpCode);
        $code = $json['Code'] ?? '';
        return ['ok' => false, 'error' => 'OCR ' . $code . ': ' . $msg, 'http_code' => $httpCode, 'raw' => $json];
    }
    return ['ok' => true, 'raw' => $json, 'http_code' => $httpCode];
}

/**
 * 阿里云市场 APPCODE 调用 —— 域名 *.market.alicloudapi.com 全球可达
 *
 * 主流 vendor 用 form-urlencoded：image=<urlencoded base64>
 * （类似 kzpassocr.market.alicloudapi.com 的中国护照 OCR 示例）
 *
 * 失败时 fallback 尝试 JSON {"image":"<base64>"} 格式以兼容其他 vendor。
 */
function aliyunMarketplacePassportCall(string $url, string $appcode, string $imageBinary): array {
    $base64 = base64_encode($imageBinary);

    // 尝试 1：form-urlencoded（绝大多数阿里云市场 OCR API 要求的格式）
    $r = aliyunMarketplacePassportPost($url, $appcode, 'application/x-www-form-urlencoded; charset=UTF-8',
        'image=' . urlencode($base64));
    if ($r['ok'] && aliyunMarketplaceLooksValid($r['raw'] ?? null)) {
        return $r;
    }

    // 尝试 2：JSON 格式（少数 vendor 用此）
    $r2 = aliyunMarketplacePassportPost($url, $appcode, 'application/json; charset=UTF-8',
        json_encode(['image' => $base64], JSON_UNESCAPED_UNICODE));
    if ($r2['ok']) return $r2;

    // 都失败：返回第一次的错误（更接近真相）
    return $r;
}

function aliyunMarketplacePassportPost(string $url, string $appcode, string $contentType, string $body): array {
    $ch = curl_init($url);
    curl_setopt_array($ch, [
        CURLOPT_RETURNTRANSFER => true,
        CURLOPT_POST => true,
        CURLOPT_POSTFIELDS => $body,
        CURLOPT_HTTPHEADER => [
            'Authorization: APPCODE ' . $appcode,
            'Content-Type: ' . $contentType,
        ],
        CURLOPT_TIMEOUT => 30,
        CURLOPT_CONNECTTIMEOUT => 10,
    ]);
    $resp = curl_exec($ch);
    $httpCode = (int)curl_getinfo($ch, CURLINFO_HTTP_CODE);
    $err = curl_error($ch);
    curl_close($ch);

    if ($resp === false) return ['ok' => false, 'error' => '市场 OCR 网络错误: ' . $err, 'http_code' => $httpCode];
    if ($httpCode !== 200) {
        return ['ok' => false, 'error' => '市场 OCR HTTP ' . $httpCode . ': ' . substr($resp, 0, 300), 'http_code' => $httpCode];
    }
    $json = json_decode($resp, true);
    if (!is_array($json)) {
        return ['ok' => false, 'error' => '市场 OCR 响应解析失败', 'http_code' => $httpCode, 'raw' => substr($resp, 0, 300)];
    }
    return ['ok' => true, 'raw' => $json, 'http_code' => $httpCode];
}

// vendor 常见返回 {"success": true/false, "code": 200, "data": {...}}；判断是否真的拿到识别结果
function aliyunMarketplaceLooksValid($raw): bool {
    if (!is_array($raw)) return false;
    // 1) 业务 code != 200 视为失败
    if (isset($raw['code']) && (int)$raw['code'] !== 200) return false;
    // 2) success 字段为 false 也是失败
    if (array_key_exists('success', $raw) && $raw['success'] === false) return false;
    // 3) 至少能在嵌套里找到一个看起来像护照号的字段
    $fields = flattenPassportFields($raw);
    return !empty($fields['passport_number']);
}

/**
 * 把 vendor 的随机字段名扁平化抽取为统一格式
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
    // 显式中文名 / 拼音字段
    $explicitZh = $get(['ChineseName', 'NameInChinese', 'cn_name', 'name_cn', 'chinese_name', 'chineseName']);
    // 含 vendor 常见 'namePY' / 'name_py' / 'NamePinYin'
    $explicitPinyin = $get(['NameInPinyin', 'EnglishName', 'NameEn', 'name_en', 'pinyin', 'name_pinyin', 'englishName', 'namePY', 'name_py', 'NamePY', 'NamePinYin', 'pinyinName']);
    // 兜底通用 name 字段：可能是 Latin（拼音）也可能是中文 — 启发式分流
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
        'name'            => $nameZh !== '' ? $nameZh : $namePinyin, // 后向兼容：单一 name 字段
        'name_zh'         => $nameZh,
        'name_pinyin'     => $namePinyin,
        // 含 vendor 常见 camelCase: passportNumber
        'passport_number' => $get(['PassportNo', 'PassportNumber', 'passportNumber', 'passport_no', 'passportno', 'passport_number', 'number', 'idnumber']),
        // countryNumber 是 ISO 三字符（如 CHN），优先；country 多为中文「中国」
        'nationality'     => $get(['countryNumber', 'CountryNumber', 'country_number', 'IssuingCountry', 'Nationality', 'nationality']) ?: ($get(['Country', 'country']) ?: 'CHN'),
        // brith 是某些 vendor 的拼写错误（用户验证过的接口正是这样）
        'birth_date'      => $get(['BirthDate', 'DateOfBirth', 'birth_date', 'birthday', 'dob', 'brith', 'birthDate']),
        // validDate / valid_date 是常见 camelCase 表达
        'expiry_date'     => $get(['ExpiryDate', 'DateOfExpiry', 'expiry_date', 'expiry', 'date_of_expiry', 'validuntil', 'valid_until', 'expiration', 'validDate', 'valid_date', 'expiryDate']),
        'issue_date'      => $get(['IssueDate', 'DateOfIssue', 'issue_date', 'date_of_issue', 'issueDate']),
        'gender'          => $get(['Sex', 'Gender', 'sex', 'gender']),
        'birth_place'     => $get(['BirthPlace', 'PlaceOfBirth', 'birth_place', 'place_of_birth', 'birthPlace']),
    ];
}

/**
 * 读取文件二进制 - 兼容本地路径和 OSS 路径
 */
function readFileBinaryByPath($pdo, string $filePath): ?string {
    if ($filePath === '') return null;
    if (preg_match('#^oss://#', $filePath)) {
        require_once __DIR__ . '/oss.php';
        $client = function_exists('ossPublicClient') ? ossPublicClient($pdo) : null;
        if (!$client) return null;
        [$bucket, $key] = parseOssPath($filePath);
        if (!$bucket || !$key) return null;
        try {
            return $client->getObject($bucket, $key);
        } catch (Exception $e) {
            error_log('readFileBinaryByPath OSS get failed: ' . $e->getMessage());
            return null;
        }
    }
    // 本地相对路径
    $abs = __DIR__ . '/../' . ltrim($filePath, '/');
    if (is_file($abs)) {
        return @file_get_contents($abs);
    }
    return null;
}

/**
 * 写一条 OCR 调用日志到 operation_logs（admin 可在系统设置→OCR 识别日志查看）
 * @param array $context  ['doc_id'=>?, 'task_id'=>?, 'opp_id'=>?, 'doc_name'=>?, 'file_path'=>?, 'trigger'=>'sync'|'oneshot']
 */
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
            'trigger' => $context['trigger'] ?? '',
            'doc_id' => $context['doc_id'] ?? 0,
            'doc_name' => $context['doc_name'] ?? '',
            'file_path' => $context['file_path'] ?? '',
            'task_id' => $context['task_id'] ?? 0,
            'opp_id' => $context['opp_id'] ?? 0,
            'ok' => !empty($result['ok']),
            'mode' => $result['mode'] ?? '',
            'http_code' => $result['http_code'] ?? 0,
            'error' => $result['error'] ?? '',
            'data' => $result['data'] ?? null,
        ];
        $stmt = $pdo->prepare("INSERT INTO operation_logs (user_id, username, action, target_type, target_id, detail, ip) VALUES (?, ?, 'passport_ocr', ?, ?, ?, ?)");
        $stmt->execute([
            $userId,
            $username,
            (int)($context['doc_id'] ?? 0) > 0 ? 'opportunity_document' : ($context['task_id'] ? 'delivery_task' : ''),
            (int)($context['doc_id'] ?? $context['task_id'] ?? 0),
            json_encode($detail, JSON_UNESCAPED_UNICODE),
            $_SERVER['REMOTE_ADDR'] ?? '',
        ]);
    } catch (Exception $e) {
        error_log('logPassportOcr failed: ' . $e->getMessage());
    }
}

/**
 * 二次识别中国/国际护照
 * @param string $imageBinary 图片二进制（≤ 8MB）
 * @param array  $logContext  日志上下文（可选）：doc_id / task_id / opp_id / doc_name / file_path / trigger
 * @return array  ['ok' => bool, 'data' => [normalized fields], 'raw' => array, 'error' => string|null]
 */
function aliyunRecognizePassport($pdo, string $imageBinary, array $logContext = []): array {
    $cfg = aliyunOcrConfig($pdo);
    if (!$cfg) {
        $r = ['ok' => false, 'error' => 'OCR 未配置：请在系统设置中配置 APPCODE（推荐境外服务器）或阿里云 OCR AccessKey'];
        if (!empty($logContext)) logPassportOcr($pdo, $logContext, $r);
        return $r;
    }
    $mode = $cfg['mode'] ?? '';
    if ($mode === 'appcode') {
        $r = aliyunMarketplacePassportCall($cfg['marketplace_url'], $cfg['appcode'], $imageBinary);
        if (!$r['ok']) {
            $r['mode'] = $mode;
            if (!empty($logContext)) logPassportOcr($pdo, $logContext, $r);
            return $r;
        }
        $raw = $r['raw'] ?? [];
        $out = ['ok' => true, 'data' => flattenPassportFields($raw), 'raw' => $raw, 'mode' => $mode, 'http_code' => $r['http_code'] ?? 200];
        if (!empty($logContext)) logPassportOcr($pdo, $logContext, $out);
        return $out;
    }
    // POP v3
    $r = aliyunPopCall($pdo, 'RecognizePassport', '2021-07-07', $imageBinary, 'application/octet-stream');
    if (!$r['ok']) {
        $r['mode'] = $mode;
        if (!empty($logContext)) logPassportOcr($pdo, $logContext, $r);
        return $r;
    }
    $raw = $r['raw'] ?? [];
    $data = $raw['Data'] ?? $raw['data'] ?? $raw;
    if (is_string($data)) {
        $decoded = json_decode($data, true);
        if (is_array($decoded)) $data = $decoded;
    }
    if (!is_array($data)) $data = $raw;
    $out = ['ok' => true, 'data' => flattenPassportFields($data), 'raw' => $raw, 'mode' => $mode, 'http_code' => $r['http_code'] ?? 200];
    if (!empty($logContext)) logPassportOcr($pdo, $logContext, $out);
    return $out;
}
