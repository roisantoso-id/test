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

        $endpoint = !empty($map['ocr.aliyun.endpoint'])
            ? $map['ocr.aliyun.endpoint']
            : 'ocr-api.cn-shanghai.aliyuncs.com';
        // 注意：保存空 AK 时落库的是空字符串而非 null，不能用 ?? 兜底，要 !empty 才能触发 OSS fallback
        $keyId = !empty($map['ocr.aliyun.access_key_id'])
            ? $map['ocr.aliyun.access_key_id']
            : (!empty($map['oss.access_key_id']) ? $map['oss.access_key_id'] : '');
        $keySecretEnc = !empty($map['ocr.aliyun.access_key_secret'])
            ? $map['ocr.aliyun.access_key_secret']
            : (!empty($map['oss.access_key_secret']) ? $map['oss.access_key_secret'] : '');
        $keySecret = $keySecretEnc ? decryptSecret($keySecretEnc) : '';
        if (!$keyId || !$keySecret) {
            $cached = false;
            return null;
        }
        $cached = [
            'endpoint' => $endpoint,
            'access_key_id' => $keyId,
            'access_key_secret' => $keySecret,
        ];
        return $cached;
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
 * 二次识别中国/国际护照
 * @param string $imageBinary 图片二进制（≤ 8MB）
 * @return array  ['ok' => bool, 'data' => [normalized fields], 'raw' => array, 'error' => string|null]
 */
function aliyunRecognizePassport($pdo, string $imageBinary): array {
    $r = aliyunPopCall($pdo, 'RecognizePassport', '2021-07-07', $imageBinary, 'application/octet-stream');
    if (!$r['ok']) return $r;
    $raw = $r['raw'] ?? [];
    // OCR API v3 一般把识别结果嵌套在 Data 里，Data 可能是 string(JSON) 或 object
    $data = $raw['Data'] ?? $raw['data'] ?? null;
    if (is_string($data)) {
        $decoded = json_decode($data, true);
        if (is_array($decoded)) $data = $decoded;
    }
    $data = is_array($data) ? $data : [];

    // 阿里云 RecognizePassport 字段命名在不同版本下可能不同，做兜底取值
    $get = function ($keys) use ($data) {
        foreach ($keys as $k) {
            if (isset($data[$k]) && $data[$k] !== '' && $data[$k] !== null) return (string)$data[$k];
            // 嵌套 prism_keyValueInfo / data 形式兜底
        }
        return '';
    };
    $out = [
        'name'            => $get(['Name', 'name', 'ChineseName', 'NameInChinese']),
        'name_pinyin'     => $get(['NameInPinyin', 'EnglishName', 'NameEn', 'name_en']),
        'passport_number' => $get(['PassportNo', 'PassportNumber', 'passport_no']),
        'nationality'     => $get(['Country', 'Nationality', 'IssuingCountry']) ?: 'CHN',
        'birth_date'      => $get(['BirthDate', 'DateOfBirth', 'birth_date']),
        'expiry_date'     => $get(['ExpiryDate', 'DateOfExpiry', 'expiry_date']),
        'issue_date'      => $get(['IssueDate', 'DateOfIssue']),
        'gender'          => $get(['Sex', 'Gender']),
        'birth_place'     => $get(['BirthPlace', 'PlaceOfBirth']),
    ];

    return ['ok' => true, 'data' => $out, 'raw' => $raw];
}
