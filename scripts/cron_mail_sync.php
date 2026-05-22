<?php
/**
 * 邮件定时同步脚本（给 crontab 用）
 *
 * 用法（宝塔 / crontab 添加）：
 *   php /www/wwwroot/os.bantuqifu.com/scripts/cron_mail_sync.php
 *
 * 推荐频率：每 10 分钟一次
 *   * /10 * * * * /usr/bin/php /www/wwwroot/os.bantuqifu.com/scripts/cron_mail_sync.php >> /tmp/bantu_mail.log 2>&1
 *
 * 行为：
 *   1. 拉取配置（system_settings.mail.*）；若未启用或配置不全静默退出
 *   2. 若 mail.auto_sync_enabled=1 才继续（否则跳过，保留手动触发）
 *   3. 调 mailsyncRun() 拉邮件 + 存附件，不做 PDF 解析
 *      PDF 内容识别仍需用户在界面点一次「识别所有待处理附件」—
 *      如需完全自动化还要加服务器端 PDF 文本提取（pdftotext 或 PHP 库），
 *      下一阶段再实现。
 */

// 必须在 CLI 运行
if (PHP_SAPI !== 'cli') {
    http_response_code(403);
    exit("Only CLI allowed\n");
}

$root = dirname(__DIR__);
require_once $root . '/config/database.php';
require_once $root . '/includes/mailsync.php';

$pdo = Database::getInstance()->getConnection();
Database::getInstance()->initialize();

// 检查 auto_sync_enabled
$row = $pdo->prepare("SELECT setting_value FROM system_settings WHERE setting_key='mail.auto_sync_enabled'");
$row->execute();
$auto = (string)$row->fetchColumn();
if ($auto !== '1') {
    echo date('c'), " auto_sync_enabled=off, skip\n";
    exit(0);
}

echo date('c'), " sync start\n";
$r = mailsyncRun($pdo, 50);
if (!$r['ok']) {
    fwrite(STDERR, "sync failed: " . ($r['msg'] ?? 'unknown') . "\n");
    exit(1);
}
echo date('c'), " sync done: fetched={$r['fetched']} new={$r['new']} attachments={$r['attachments']}\n";

// ============ ITK/ITAS 到期前 7 天推送企微群（自包含，不依赖 handler.php）============
try {
    $whRow = $pdo->prepare("SELECT setting_value FROM system_settings WHERE setting_key='itk_expiry_webhook_url'");
    $whRow->execute();
    $webhook = trim((string)($whRow->fetchColumn() ?:
        'https://qyapi.weixin.qq.com/cgi-bin/webhook/send?key=cf110d6f-6a4b-4bb3-8583-1acf824f5c9c'));

    // 按签证类型分提前量：商务签 [15,7]；工作/投资签 [60,30]；识别不到默认按商务
    // 分类码来源：优先 visa_index，没有就用 ITK/ITAS 上的 permit number 开头（如 C22B1400... → C22）
    $itkMilestones = function (string $visaIndex, string $permitNumber, string $serviceName): array {
        if (preg_match('/工作|投资/u', $serviceName)) return [60, 30];
        if (preg_match('/商务/u', $serviceName)) return [15, 7];
        $code = strtoupper(trim($visaIndex !== '' ? $visaIndex : $permitNumber));
        // 工作/投资类：E23(工作) E28(投资) E31(家属-投资)；C系工作类 C11/C12/C18/C22/C31（注意先于 C1/C2 判断）
        if (preg_match('/^E(23|28|31)/', $code)) return [60, 30];
        if (preg_match('/^C(11|12|18|22|31)/', $code)) return [60, 30];
        if (preg_match('/^(B|C1|C2|D)/', $code)) return [15, 7];
        return [15, 7];
    };
    // 窗口放宽到 60 天（最长提前量），具体哪天推由每行的里程碑决定
    $sql = "SELECT a.id, a.file_path, a.stay_expiry, a.permit_number, a.visa_index, a.applicant_name, a.passport_number,
                   a.matched_applicant_idx, a.expiry_reminded_milestones,
                   c.group_name as cust_group, c.name as cust_name, c.short_name as cust_short,
                   o.name as opp_name, dt.service_name as task_service, dt.applicants as task_applicants
            FROM mailbox_attachments a
            LEFT JOIN opportunities o ON a.matched_opportunity_id = o.id
            LEFT JOIN customers c ON o.customer_id = c.id
            LEFT JOIN delivery_tasks dt ON a.matched_task_id = dt.id
            WHERE a.stay_expiry IS NOT NULL AND a.stay_expiry != ''
              AND date(a.stay_expiry) >= date('now','+7 hours')
              AND date(a.stay_expiry) <= date('now','+7 hours','+60 days')
              AND a.status != 'ignored'
            LIMIT 200";
    $rows = $pdo->query($sql)->fetchAll(PDO::FETCH_ASSOC);
    $sent = 0;
    foreach ($rows as $row) {
        $expiry0 = substr((string)$row['stay_expiry'], 0, 10);
        $daysLeft0 = (int)floor((strtotime($expiry0) - strtotime(date('Y-m-d'))) / 86400);
        $doneSet = array_filter(array_map('intval', explode(',', (string)($row['expiry_reminded_milestones'] ?? ''))));
        // 本行的里程碑（按签证类型）
        $MILESTONES = $itkMilestones((string)($row['visa_index'] ?? ''), (string)($row['permit_number'] ?? ''), (string)($row['task_service'] ?? ''));
        $asc = $MILESTONES; sort($asc); // 升序，先看最紧迫
        $target = null;
        foreach ($asc as $m) {
            if ($daysLeft0 <= $m && !in_array($m, $doneSet, true)) { $target = $m; break; }
        }
        if ($target === null) continue; // 该档已推过 / 还没到窗口
        // 推 target 时，把所有 >= target 的里程碑都标记掉（避免补推过期的更早档位）
        $newDone = $doneSet;
        foreach ($MILESTONES as $m) if ($m >= $target && !in_array($m, $newDone, true)) $newDone[] = $m;

        $applicantName = (string)($row['applicant_name'] ?? '');
        if ($applicantName === '' && !empty($row['matched_applicant_idx']) && !empty($row['task_applicants'])) {
            $aps = json_decode((string)$row['task_applicants'], true);
            if (is_array($aps)) foreach ($aps as $ap) {
                if ((int)($ap['idx'] ?? 0) === (int)$row['matched_applicant_idx']) {
                    $applicantName = (string)($ap['name'] ?? ($ap['name_zh'] ?? $ap['name_pinyin'] ?? ''));
                    break;
                }
            }
        }
        $custGroup = (string)($row['cust_group'] ?: $row['cust_short'] ?: $row['cust_name'] ?: ($row['opp_name'] ?? '未关联客户'));
        $visaType = (string)($row['visa_index'] ?? '');
        if ($visaType === '' && !empty($row['task_service']) && preg_match('/\b([B-E]\d{1,3}[A-Z]?)\b/', (string)$row['task_service'], $mm)) $visaType = $mm[1];
        if ($visaType === '') $visaType = (string)($row['permit_number'] ?? '-');
        $fileUrl = 'https://os.bantuqifu.com/api/handler.php?action=serveFile&path=' . urlencode((string)$row['file_path']);
        $passportNo = (string)($row['passport_number'] ?? '');
        $content = "🔔 **ITK/ITAS 到期提醒（剩 {$daysLeft0} 天）**\n"
            . "> 客户群：{$custGroup}\n"
            . "> 申请人：" . ($applicantName ?: '-') . "\n"
            . "> 护照号：" . ($passportNo ?: '-') . "\n"
            . "> 签证类型：{$visaType}\n"
            . "> 到期日：<font color=\"warning\">{$expiry0}</font>\n"
            . "> [查看 ITK/ITAS 文件]({$fileUrl})";
        $payload = json_encode(['msgtype' => 'markdown', 'markdown' => ['content' => $content]], JSON_UNESCAPED_UNICODE);
        $ch = curl_init($webhook);
        curl_setopt_array($ch, [CURLOPT_RETURNTRANSFER => true, CURLOPT_POST => true, CURLOPT_POSTFIELDS => $payload,
            CURLOPT_HTTPHEADER => ['Content-Type: application/json'], CURLOPT_TIMEOUT => 8]);
        $resp = curl_exec($ch);
        curl_close($ch);
        $j = json_decode((string)$resp, true);
        if (is_array($j) && ($j['errcode'] ?? -1) === 0) {
            sort($newDone);
            $pdo->prepare("UPDATE mailbox_attachments SET expiry_reminded_milestones=?, expiry_reminded_at=(datetime('now','+7 hours')) WHERE id=?")
                ->execute([implode(',', $newDone), (int)$row['id']]);
            $sent++;
        }
    }
    echo date('c'), " itk expiry reminders sent: {$sent}\n";
} catch (Exception $e) {
    fwrite(STDERR, "itk expiry scan failed: " . $e->getMessage() . "\n");
}
