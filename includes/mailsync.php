<?php
/**
 * 纯 PHP socket 实现的 IMAP 客户端 + MIME 解析
 *
 * 用途：从 Gmail / Outlook / 163 等 IMAP 服务器拉取移民局
 * eVISA / ITK/ITAS 邮件，抽 PDF 附件保存入库。
 *
 * 不依赖 ext-imap（宝塔/RHEL 编译坑太多），使用 stream_socket_client
 * 直连 TLS 端口，手写协议 + MIME 解析。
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

// =========================================================
// 基础 IMAP 客户端（支持 TLS）
// =========================================================
class ImapClient {
    private $sock;
    private $tag = 0;
    public $lastError = '';

    public function connect(string $host, int $port, bool $ssl, int $timeout = 20): bool {
        $errno = 0; $errstr = '';
        $uri = ($ssl ? 'tls://' : 'tcp://') . $host . ':' . $port;
        $ctx = stream_context_create([
            'ssl' => [
                'verify_peer' => true,
                'verify_peer_name' => true,
                'SNI_enabled' => true,
            ],
        ]);
        $this->sock = @stream_socket_client($uri, $errno, $errstr, $timeout, STREAM_CLIENT_CONNECT, $ctx);
        if (!$this->sock) {
            $this->lastError = "connect fail: $errstr ($errno)";
            return false;
        }
        stream_set_timeout($this->sock, $timeout);
        // 读欢迎行：* OK Gimap ready for requests
        $greet = fgets($this->sock, 4096);
        if (!$greet || strpos($greet, '* OK') !== 0) {
            $this->lastError = 'bad greeting: ' . trim((string)$greet);
            return false;
        }
        return true;
    }

    public function close(): void {
        if ($this->sock) {
            @fwrite($this->sock, 'a999 LOGOUT' . "\r\n");
            @fclose($this->sock);
            $this->sock = null;
        }
    }

    private function nextTag(): string {
        return 'a' . str_pad((string)(++$this->tag), 4, '0', STR_PAD_LEFT);
    }

    // 发送带 tag 的命令并读完整响应；返回 ['ok', 'tag', 'lines' => [...], 'literals' => [...]]
    // 每条响应行原始保留；遇到 {N} 字面量时读 N 字节原始数据作为 literal，并继续下一行
    public function cmd(string $command): array {
        $tag = $this->nextTag();
        $line = $tag . ' ' . $command . "\r\n";
        fwrite($this->sock, $line);
        $lines = [];
        $literals = [];
        while (true) {
            $l = fgets($this->sock, 32768);
            if ($l === false) {
                $this->lastError = 'read timeout';
                return ['ok' => false, 'tag' => $tag, 'lines' => $lines, 'literals' => $literals];
            }
            $l = rtrim($l, "\r\n");
            // 检测 {N}
            if (preg_match('/\{(\d+)\}$/', $l, $m)) {
                $size = (int)$m[1];
                $buf = '';
                while (strlen($buf) < $size) {
                    $chunk = fread($this->sock, $size - strlen($buf));
                    if ($chunk === false || $chunk === '') break;
                    $buf .= $chunk;
                }
                $literals[] = $buf;
                // 读掉本行后续：通常再读一行（右括号或续行）
                $lines[] = $l; // 先存行头
                continue;
            }
            $lines[] = $l;
            // 终止条件：以 tag 开头的行
            if (strpos($l, $tag . ' ') === 0) {
                $ok = (strpos($l, $tag . ' OK') === 0);
                if (!$ok) $this->lastError = $l;
                return ['ok' => $ok, 'tag' => $tag, 'lines' => $lines, 'literals' => $literals];
            }
        }
    }

    public function login(string $user, string $pass): bool {
        $u = addslashes($user);
        $p = addslashes($pass);
        $r = $this->cmd("LOGIN \"$u\" \"$p\"");
        return $r['ok'];
    }

    public function select(string $folder): bool {
        $r = $this->cmd('SELECT "' . addslashes($folder) . '"');
        return $r['ok'];
    }

    /** 返回匹配的 UID 数组 */
    public function uidSearch(string $criteria): array {
        $r = $this->cmd('UID SEARCH ' . $criteria);
        if (!$r['ok']) return [];
        $uids = [];
        foreach ($r['lines'] as $l) {
            if (preg_match('/^\* SEARCH (.*)$/', $l, $m)) {
                $parts = preg_split('/\s+/', trim($m[1]));
                foreach ($parts as $p) if ($p !== '' && ctype_digit($p)) $uids[] = (int)$p;
            }
        }
        return $uids;
    }

    /** 抓完整原文 RFC822 */
    public function uidFetchRaw(int $uid): ?string {
        $r = $this->cmd("UID FETCH $uid BODY.PEEK[]");
        if (!$r['ok']) return null;
        if (empty($r['literals'])) return null;
        return $r['literals'][0];
    }
}

// =========================================================
// MIME 解析 — 抽 header + PDF 附件
// =========================================================
function parseMimeHeaders(string $raw): array {
    $headers = [];
    $lines = preg_split('/\r?\n/', $raw);
    $cur = null;
    foreach ($lines as $l) {
        if ($l === '') break;
        if (preg_match('/^\s+/', $l) && $cur !== null) {
            // continuation
            $headers[$cur][count($headers[$cur]) - 1] .= ' ' . trim($l);
        } else if (preg_match('/^([A-Za-z0-9\-]+):\s*(.*)$/', $l, $m)) {
            $cur = strtolower($m[1]);
            if (!isset($headers[$cur])) $headers[$cur] = [];
            $headers[$cur][] = $m[2];
        }
    }
    $out = [];
    foreach ($headers as $k => $vs) $out[$k] = $vs[0] ?? '';
    return $out;
}

function splitHeadersAndBody(string $raw): array {
    // 查找 \r\n\r\n 或 \n\n
    $idx = strpos($raw, "\r\n\r\n");
    $gap = 4;
    if ($idx === false) {
        $idx = strpos($raw, "\n\n");
        $gap = 2;
    }
    if ($idx === false) return [$raw, ''];
    return [substr($raw, 0, $idx), substr($raw, $idx + $gap)];
}

function parseContentType(string $v): array {
    // e.g. "multipart/mixed; boundary=\"===boundary===\""
    $parts = preg_split('/;\s*/', $v);
    $mime = strtolower(trim(array_shift($parts) ?: ''));
    $params = [];
    foreach ($parts as $p) {
        if (preg_match('/([A-Za-z0-9_-]+)\s*=\s*"?([^";]+)"?/', $p, $m)) {
            $params[strtolower($m[1])] = $m[2];
        }
    }
    return [$mime, $params];
}

function decodeMimeHeader(string $s): string {
    // 支持 =?UTF-8?B?..?= 和 =?UTF-8?Q?..?= 简单解码
    if (strpos($s, '=?') === false) return $s;
    $out = preg_replace_callback('/=\?([A-Za-z0-9\-_]+)\?([BbQq])\?([^?]+)\?=/', function ($m) {
        $cs = $m[1]; $enc = strtoupper($m[2]); $txt = $m[3];
        if ($enc === 'B') {
            return base64_decode($txt);
        } else {
            $txt = str_replace('_', ' ', $txt);
            return quoted_printable_decode($txt);
        }
    }, $s);
    return (string)$out;
}

function decodeBody(string $body, string $encoding): string {
    $enc = strtolower(trim($encoding));
    if ($enc === 'base64') return base64_decode(preg_replace('/\s+/', '', $body));
    if ($enc === 'quoted-printable') return quoted_printable_decode($body);
    return $body;
}

/**
 * 遍历 MIME 提取 text/plain 与 text/html 正文（首个非附件叶子）
 * 返回 ['text' => string, 'html' => string]
 */
function extractTextBodies(string $raw): array {
    [$headerBlock, $body] = splitHeadersAndBody($raw);
    $H = parseMimeHeaders($headerBlock);
    [$mime, $params] = parseContentType($H['content-type'] ?? 'text/plain');
    $text = ''; $html = '';
    $walk = function ($mime, $params, $body, $headers) use (&$walk, &$text, &$html) {
        if (strpos($mime, 'multipart/') === 0) {
            $boundary = $params['boundary'] ?? '';
            if (!$boundary) return;
            $parts = preg_split('/\r?\n--' . preg_quote($boundary, '/') . '(?:--)?\r?\n/', "\r\n" . $body);
            foreach ($parts as $p) {
                if (trim($p) === '') continue;
                [$ph, $pb] = splitHeadersAndBody($p);
                $subH = parseMimeHeaders($ph);
                [$sm, $sp] = parseContentType($subH['content-type'] ?? 'text/plain');
                $walk($sm, $sp, $pb, $subH);
            }
            return;
        }
        // 叶子：附件跳过
        if (!empty($headers['content-disposition'])) {
            [$disp, $dparams] = parseContentType($headers['content-disposition']);
            if (stripos($disp, 'attachment') !== false || !empty($dparams['filename']) || !empty($dparams['filename*'])) return;
        }
        $encoding = $headers['content-transfer-encoding'] ?? '7bit';
        $data = decodeBody($body, $encoding);
        $charset = $params['charset'] ?? '';
        if ($charset && stripos($charset, 'utf-8') === false && stripos($charset, 'utf8') === false) {
            $conv = @iconv($charset, 'UTF-8//IGNORE', $data);
            if ($conv !== false) $data = $conv;
        }
        if (stripos($mime, 'text/html') === 0) {
            if ($html === '') $html = $data;
        } elseif (stripos($mime, 'text/plain') === 0) {
            if ($text === '') $text = $data;
        }
    };
    $walk($mime, $params, $body, $H);
    return ['text' => $text, 'html' => $html];
}

/**
 * 遍历 MIME：返回所有 PDF 附件 [{filename, data}]
 * 并在外层解析 header 便于调用者取 subject/from/date
 */
function extractPdfAttachments(string $raw): array {
    [$headerBlock, $body] = splitHeadersAndBody($raw);
    $H = parseMimeHeaders($headerBlock);
    [$mime, $params] = parseContentType($H['content-type'] ?? 'text/plain');

    $collected = [];

    $walk = function ($mime, $params, $body) use (&$walk, &$collected, $H) {
        if (strpos($mime, 'multipart/') === 0) {
            $boundary = $params['boundary'] ?? '';
            if (!$boundary) return;
            // 用 --boundary 拆
            $parts = preg_split('/\r?\n--' . preg_quote($boundary, '/') . '(?:--)?\r?\n/', "\r\n" . $body);
            // 跳过首尾空/epilogue
            foreach ($parts as $p) {
                if (trim($p) === '') continue;
                [$ph, $pb] = splitHeadersAndBody($p);
                $subH = parseMimeHeaders($ph);
                [$sm, $sp] = parseContentType($subH['content-type'] ?? 'text/plain');
                $walk($sm, $sp, $pb);
            }
            return;
        }
        // 叶子节点
        // 看 Content-Disposition 是否有 filename
        $disp = '';
        $filename = '';
        if (!empty($GLOBALS['__mime_local_H']['content-disposition'])) {
            // not used; we only have $subH in inner scope
        }
    };

    // 更直接的实现（递归 walkNode）
    $walkNode = function ($mime, $params, $body, $headers) use (&$walkNode, &$collected) {
        if (strpos($mime, 'multipart/') === 0) {
            $boundary = $params['boundary'] ?? '';
            if (!$boundary) return;
            $parts = preg_split('/\r?\n--' . preg_quote($boundary, '/') . '(?:--)?\r?\n/', "\r\n" . $body);
            foreach ($parts as $p) {
                if (trim($p) === '') continue;
                [$ph, $pb] = splitHeadersAndBody($p);
                $subH = parseMimeHeaders($ph);
                [$sm, $sp] = parseContentType($subH['content-type'] ?? 'text/plain');
                $walkNode($sm, $sp, $pb, $subH);
            }
            return;
        }
        // 叶子
        $filename = '';
        if (!empty($headers['content-disposition'])) {
            [, $dparams] = parseContentType($headers['content-disposition']);
            if (!empty($dparams['filename'])) $filename = $dparams['filename'];
            else if (!empty($dparams['filename*'])) $filename = $dparams['filename*'];
        }
        if (!$filename && !empty($params['name'])) $filename = $params['name'];
        if (!$filename) return;
        $filename = decodeMimeHeader($filename);
        if (!preg_match('/\.pdf$/i', $filename)) return;

        $encoding = $headers['content-transfer-encoding'] ?? '7bit';
        $data = decodeBody($body, $encoding);
        $collected[] = ['filename' => basename($filename), 'data' => $data];
    };

    $walkNode($mime, $params, $body, $H);
    return $collected;
}

// =========================================================
// 对外：测试连接 + 同步
// =========================================================
function mailsyncTest(array $cfg): array {
    $c = new ImapClient();
    if (!$c->connect($cfg['host'], $cfg['port'], $cfg['ssl'])) {
        return ['ok' => false, 'msg' => 'IMAP 连接失败：' . $c->lastError];
    }
    if (!$c->login($cfg['user'], $cfg['pass'])) {
        $err = $c->lastError;
        $c->close();
        return ['ok' => false, 'msg' => 'IMAP 登录失败：' . $err];
    }
    if (!$c->select($cfg['folder'])) {
        $err = $c->lastError;
        $c->close();
        return ['ok' => false, 'msg' => 'SELECT 失败：' . $err];
    }
    $uids = $c->uidSearch('ALL');
    $count = count($uids);
    $c->close();
    return ['ok' => true, 'msg' => "连接成功，$cfg[folder] 共 $count 封邮件"];
}

function mailsyncDetectKind(string $subject, string $bodyHintText = ''): string {
    $s = strtoupper($subject);
    if (strpos($s, 'EVISA') !== false || strpos($s, 'E-VISA') !== false) return 'evisa';
    if (stripos($subject, 'Indonesia Immigration One Platform System') !== false) return 'itk';
    return 'other';
}

// 临时文件保存 + 走 uploadAttachment（OSS 或本地）
function mailsyncSaveAttachment($pdo, int $msgId, string $filename, string $binary): array {
    $tmp = tempnam(sys_get_temp_dir(), 'mbox_');
    file_put_contents($tmp, $binary);
    try {
        $up = uploadAttachment($pdo, $tmp, $filename, 'mailbox', (string)$msgId);
    } finally {
        if (file_exists($tmp)) @unlink($tmp);
    }
    return $up;
}

function mailsyncRun($pdo, int $maxMessages = 50): array {
    $cfg = mailsyncGetConfig($pdo);
    if (!$cfg) return ['ok' => false, 'msg' => '邮件同步未启用或配置不完整'];

    // 自动加列：body_text / body_html（用于在收件箱里展示原邮件正文）
    try { $pdo->exec("ALTER TABLE mailbox_messages ADD COLUMN body_text TEXT DEFAULT ''"); } catch (PDOException $e) {}
    try { $pdo->exec("ALTER TABLE mailbox_messages ADD COLUMN body_html TEXT DEFAULT ''"); } catch (PDOException $e) {}

    $c = new ImapClient();
    if (!$c->connect($cfg['host'], $cfg['port'], $cfg['ssl'])) {
        return ['ok' => false, 'msg' => 'IMAP 连接失败：' . $c->lastError];
    }
    try {
        if (!$c->login($cfg['user'], $cfg['pass'])) {
            return ['ok' => false, 'msg' => 'IMAP 登录失败：' . $c->lastError];
        }
        if (!$c->select($cfg['folder'])) {
            return ['ok' => false, 'msg' => 'SELECT 失败：' . $c->lastError];
        }
        // 用 SUBJECT 过滤
        $uids = $c->uidSearch('SUBJECT "Indonesia Immigration One Platform System"');
        rsort($uids);
        $uids = array_slice($uids, 0, $maxMessages);

        $senderFilter = trim($cfg['sender_filter'] ?? '');
        $senderList = $senderFilter ? array_map('trim', explode(',', $senderFilter)) : [];

        $fetched = 0; $new = 0; $attCount = 0;
        foreach ($uids as $uid) {
            $fetched++;
            // 已入库去重
            $q = $pdo->prepare("SELECT id FROM mailbox_messages WHERE imap_uid=?");
            $q->execute([(int)$uid]);
            if ($q->fetch()) continue;

            $raw = $c->uidFetchRaw((int)$uid);
            if (!$raw) continue;
            [$headerBlock, $body] = splitHeadersAndBody($raw);
            $H = parseMimeHeaders($headerBlock);
            $subject = decodeMimeHeader($H['subject'] ?? '');
            $from = decodeMimeHeader($H['from'] ?? '');
            $date = !empty($H['date']) ? date('Y-m-d H:i:s', strtotime($H['date'])) : null;
            $messageId = trim($H['message-id'] ?? '', " <>");

            if ($senderList) {
                $ok = false;
                foreach ($senderList as $s) if (stripos($from, $s) !== false) { $ok = true; break; }
                if (!$ok) continue;
            }
            $kind = mailsyncDetectKind($subject);
            $bodies = extractTextBodies($raw);

            $ins = $pdo->prepare("INSERT INTO mailbox_messages (imap_uid, message_id, subject, from_addr, received_at, kind, body_text, body_html) VALUES (?, ?, ?, ?, ?, ?, ?, ?)");
            $ins->execute([(int)$uid, $messageId, $subject, $from, $date, $kind, $bodies['text'], $bodies['html']]);
            $msgRowId = (int)$pdo->lastInsertId();
            $new++;

            $atts = extractPdfAttachments($raw);
            foreach ($atts as $a) {
                $saved = mailsyncSaveAttachment($pdo, $msgRowId, $a['filename'], $a['data']);
                $pdo->prepare("INSERT INTO mailbox_attachments (message_id, filename, file_path, size, kind) VALUES (?, ?, ?, ?, ?)")
                    ->execute([$msgRowId, $saved['name'], $saved['path'], strlen($a['data']), $kind]);
                $attCount++;
            }
        }
        return ['ok' => true, 'fetched' => $fetched, 'new' => $new, 'attachments' => $attCount];
    } finally {
        $c->close();
    }
}
