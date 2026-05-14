<?php
/**
 * KBLI 共享 helper —— api/handler.php 和 scripts/sync_kbli.php 都要用。
 * 单独成文件，避免两边各定义一份导致 require 时 Cannot redeclare 致命错误。
 */

// 把 OSS / 各种来源的风险等级原始字符串归一成 rendah / menengah / menengah_tinggi / tinggi
function normalizeRiskLevel(string $raw): string {
    $s = mb_strtolower(trim($raw));
    if ($s === '') return '';
    if (strpos($s, 'rendah') !== false) return 'rendah';
    if (strpos($s, 'menengah tinggi') !== false || strpos($s, 'menengah_tinggi') !== false) return 'menengah_tinggi';
    if (strpos($s, 'menengah') !== false) return 'menengah';
    if (strpos($s, 'tinggi') !== false) return 'tinggi';
    return $s;
}
