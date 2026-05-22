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
 *   3. 调 mailsyncRun() 拉邮件 + 存附件，并对 ITK/ITAS 文本型 PDF 用
 *      pdftotext 自动抽取到期日/护照号等字段直接入库（无需用户手点「识别」）。
 *      pdftotext 不可用时静默降级为附件入库 pending，仍可手动识别。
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
echo date('c'), " sync done: fetched={$r['fetched']} new={$r['new']} attachments={$r['attachments']} parsed=" . ($r['parsed'] ?? 0) . "\n";
