<?php
/**
 * SQLite 周期维护：每天跑一次 ANALYZE 刷新统计信息（查询规划器靠它选 index），
 * 每 30 天跑一次 VACUUM 回收 INSERT/DELETE 留下的空洞。
 *
 * 用法（宝塔 / crontab）：
 *   0 4 * * * /usr/bin/php /www/wwwroot/os.bantuqifu.com/scripts/cron_db_maintenance.php >> /tmp/bantu_dbmaint.log 2>&1
 *
 * - ANALYZE 在小库上毫秒级；大库到几百 ms，凌晨跑不影响业务
 * - VACUUM 会重写整个 db 文件、独占锁数秒到几十秒，故只 30 天一次（基于 system_settings.db_last_vacuum_at）
 */

if (PHP_SAPI !== 'cli') {
    http_response_code(403);
    exit("Only CLI allowed\n");
}

$root = dirname(__DIR__);
require_once $root . '/config/database.php';

$pdo = Database::getInstance()->getConnection();
Database::getInstance()->initialize();

// ANALYZE：始终跑
$t0 = microtime(true);
try {
    $pdo->exec('ANALYZE');
    echo date('c'), " ANALYZE done in ", round((microtime(true) - $t0) * 1000), " ms\n";
} catch (Throwable $e) {
    fwrite(STDERR, "ANALYZE failed: " . $e->getMessage() . "\n");
}

// VACUUM：节流 30 天一次（独占锁较重，频繁跑得不偿失）
$lastStmt = $pdo->prepare("SELECT setting_value FROM system_settings WHERE setting_key='db_last_vacuum_at'");
$lastStmt->execute();
$lastAt = (string)($lastStmt->fetchColumn() ?: '');
$needVacuum = true;
if ($lastAt !== '') {
    $ageDays = (time() - strtotime($lastAt)) / 86400;
    if ($ageDays < 30) {
        $needVacuum = false;
        echo date('c'), " VACUUM skipped (last run ", round($ageDays, 1), " days ago)\n";
    }
}
if ($needVacuum) {
    $t1 = microtime(true);
    try {
        // VACUUM 不能在事务里跑，且会持有独占锁
        $pdo->exec('VACUUM');
        $upd = $pdo->prepare("INSERT INTO system_settings (setting_key, setting_value) VALUES ('db_last_vacuum_at', ?)
                              ON CONFLICT(setting_key) DO UPDATE SET setting_value=excluded.setting_value");
        $upd->execute([date('Y-m-d H:i:s')]);
        echo date('c'), " VACUUM done in ", round((microtime(true) - $t1) * 1000), " ms\n";
    } catch (Throwable $e) {
        fwrite(STDERR, "VACUUM failed: " . $e->getMessage() . "\n");
    }
}
