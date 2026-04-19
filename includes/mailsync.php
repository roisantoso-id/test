<?php
/**
 * IMAP 邮件同步 helper：从 Gmail 等 IMAP 服务器拉取移民局
 * eVISA / ITK/ITAS 邮件，抽 PDF 附件保存并入库。
 *
 * 依赖：PHP ext-imap（yum install php-imap 或 apt install php8.2-imap）
 */

require_once __DIR__ . '/oss.php';

function mailsyncGetConfig($pdo): ?array {
    $rows = $pdo->query("SELECT setting_key, setting_value FROM system_settings WHERE setting_key LIKE 'mail.%'")->fetchAll();
    $map = [];
    foreach ($rows as $r) $map[$r['setting_key']] = (string)$r['setting_value'];
    if (empty($map['mail.enabled']) || $map['mail.enabled'] !== '1') return null;
    $pass = decryptSecret($map['mail.password'] ?? '');
    if (!$pass || empty($map['mail.imap_host']) || empty($map['mail.username'])) return null;
    return [
        'host' => $map['mail.imap_host'],
        'port' => (int)($map['mail.imap_port'] ?? 993),
        'ssl' => !empty($map['mail.imap_ssl']) && $map['mail.imap_ssl'] === '1',
        'user' => $map['mail.username'],
        'pass' => $pass,
        'folder' => $map['mail.folder'] ?: 'INBOX',
        'sender_filter' => $map['mail.sender_filter'] ?? '',
    ];
}

function mailsyncOpen(array $cfg) {
    if (!function_exists('imap_open')) return ['ok' => false, 'msg' => 'php-imap 扩展未安装'];
    $host = '{' . $cfg['host'] . ':' . $cfg['port'] . ($cfg['ssl'] ? '/imap/ssl' : '/imap') . '}' . $cfg['folder'];
    $conn = @imap_open($host, $cfg['user'], $cfg['pass']);
    if (!$conn) return ['ok' => false, 'msg' => 'IMAP 连接失败：' . imap_last_error()];
    return ['ok' => true, 'conn' => $conn];
}

// 按主题过滤：移民局邮件主题以 "Indonesia Immigration One Platform System" 开头
function mailsyncSearchKeys(string $senderFilter = ''): string {
    // Gmail IMAP 要求 imap_search，不支持丰富过滤；我们按主题
    // 搜索语法：SUBJECT "xxx" 返回 UID；用 ALL 再在 PHP 层过滤主题
    return 'ALL';
}

function mailsyncDetectKind(string $subject, string $pdfText = ''): string {
    $s = strtoupper($subject);
    if (strpos($s, 'EVISA') !== false || strpos($s, 'E-VISA') !== false) return 'evisa';
    // ITK/ITAS 的主题没有 EVISA，且正文/PDF 提到 "Limited Stay Permit"
    if (stripos($subject, 'Indonesia Immigration One Platform System') !== false) {
        // 用 PDF 内容判定
        if ($pdfText) {
            if (preg_match('/STAY\s*PERMIT\s*EXPIRY/i', $pdfText)) return 'itk';
            if (preg_match('/\bEVISA\b|Must be used before/i', $pdfText)) return 'evisa';
        }
        return 'itk'; // 无 EVISA 后缀默认 ITK
    }
    return 'other';
}

// 解析 MIME 附件（递归找 PDF）
function mailsyncWalkParts($conn, int $uid, $structure, string $prefix = ''): array {
    $atts = [];
    if (!empty($structure->parts)) {
        foreach ($structure->parts as $i => $part) {
            $partNum = $prefix === '' ? (string)($i + 1) : $prefix . '.' . ($i + 1);
            $atts = array_merge($atts, mailsyncWalkParts($conn, $uid, $part, $partNum));
        }
        return $atts;
    }
    // 叶子节点
    $filename = '';
    if (!empty($structure->dparameters)) {
        foreach ($structure->dparameters as $p) {
            if (strtolower($p->attribute) === 'filename') { $filename = $p->value; break; }
        }
    }
    if (!$filename && !empty($structure->parameters)) {
        foreach ($structure->parameters as $p) {
            if (strtolower($p->attribute) === 'name') { $filename = $p->value; break; }
        }
    }
    if (!$filename) return $atts;
    // 仅处理 PDF
    if (!preg_match('/\.pdf$/i', $filename)) return $atts;

    // 获取二进制
    $body = imap_fetchbody($conn, $uid, $prefix ?: '1', FT_UID);
    // Transfer encoding
    if (isset($structure->encoding)) {
        if ($structure->encoding === 3) $body = base64_decode($body);
        elseif ($structure->encoding === 4) $body = quoted_printable_decode($body);
    }
    $atts[] = ['filename' => $filename, 'data' => $body];
    return $atts;
}

// 写本地临时文件并走 uploadAttachment（OSS/本地 fallback）
function mailsyncSaveAttachment($pdo, int $msgId, string $filename, string $binary): array {
    $tmp = tempnam(sys_get_temp_dir(), 'mbox_');
    file_put_contents($tmp, $binary);
    try {
        $up = uploadAttachment($pdo, $tmp, $filename, 'mailbox', (string)$msgId);
    } finally {
        if (file_exists($tmp)) @unlink($tmp);
    }
    return $up; // ['path', 'name']
}

// 核心：同步邮件 — 返回 summary
function mailsyncRun($pdo, int $maxMessages = 50): array {
    $cfg = mailsyncGetConfig($pdo);
    if (!$cfg) return ['ok' => false, 'msg' => '邮件同步未启用或配置不完整'];
    $o = mailsyncOpen($cfg);
    if (!$o['ok']) return ['ok' => false, 'msg' => $o['msg']];
    $conn = $o['conn'];

    $fetched = 0; $new = 0; $attCount = 0;
    try {
        // 搜索所有邮件，按 UID 倒序，只处理最近 N 封
        $criteria = 'SUBJECT "Indonesia Immigration One Platform System"';
        $uids = imap_search($conn, $criteria, SE_UID);
        if (!$uids) $uids = [];
        rsort($uids);
        $uids = array_slice($uids, 0, $maxMessages);

        // 发件人过滤（可选）
        $senderFilter = trim($cfg['sender_filter'] ?? '');
        $senderList = $senderFilter ? array_map('trim', explode(',', $senderFilter)) : [];

        foreach ($uids as $uid) {
            $fetched++;
            // 已入库则跳过（按 imap_uid 唯一）
            $exists = $pdo->prepare("SELECT id FROM mailbox_messages WHERE imap_uid=?");
            $exists->execute([(int)$uid]);
            if ($exists->fetch()) continue;

            $headers = imap_rfc822_parse_headers(imap_fetchheader($conn, $uid, FT_UID));
            $subject = '';
            if (!empty($headers->subject)) {
                $elements = imap_mime_header_decode($headers->subject);
                foreach ($elements as $el) $subject .= $el->text;
            }
            $from = '';
            if (!empty($headers->from[0])) {
                $f = $headers->from[0];
                $from = ($f->mailbox ?? '') . '@' . ($f->host ?? '');
            }
            if ($senderList) {
                $ok = false;
                foreach ($senderList as $s) if (stripos($from, $s) !== false) { $ok = true; break; }
                if (!$ok) continue;
            }
            $messageId = $headers->message_id ?? '';
            $date = !empty($headers->date) ? date('Y-m-d H:i:s', strtotime($headers->date)) : null;
            $kind = mailsyncDetectKind($subject);

            // 插消息
            $ins = $pdo->prepare("INSERT INTO mailbox_messages (imap_uid, message_id, subject, from_addr, received_at, kind) VALUES (?, ?, ?, ?, ?, ?)");
            $ins->execute([(int)$uid, $messageId, $subject, $from, $date, $kind]);
            $msgRowId = (int)$pdo->lastInsertId();
            $new++;

            // 附件
            $structure = imap_fetchstructure($conn, $uid, FT_UID);
            $atts = mailsyncWalkParts($conn, $uid, $structure);
            foreach ($atts as $a) {
                $saved = mailsyncSaveAttachment($pdo, $msgRowId, $a['filename'], $a['data']);
                $pdo->prepare("INSERT INTO mailbox_attachments (message_id, filename, file_path, size, kind) VALUES (?, ?, ?, ?, ?)")
                    ->execute([$msgRowId, $saved['name'], $saved['path'], strlen($a['data']), $kind]);
                $attCount++;
            }
        }
    } finally {
        imap_close($conn);
    }
    return ['ok' => true, 'fetched' => $fetched, 'new' => $new, 'attachments' => $attCount];
}
