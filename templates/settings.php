<?php // Settings Page ?>
<div class="page-header"><h2><?= $t['settings'] ?></h2></div>

<div class="detail">
    <h3 style="margin-bottom:16px">Language / 语言 / Bahasa</h3>
    <div style="display:flex;gap:12px;margin-bottom:24px">
        <a href="?page=settings&lang=zh" class="btn <?= $lang==='zh'?'btn-primary':'' ?>" style="padding:12px 24px;font-size:16px">中文</a>
        <a href="?page=settings&lang=en" class="btn <?= $lang==='en'?'btn-primary':'' ?>" style="padding:12px 24px;font-size:16px">English</a>
        <a href="?page=settings&lang=id" class="btn <?= $lang==='id'?'btn-primary':'' ?>" style="padding:12px 24px;font-size:16px">Bahasa Indonesia</a>
    </div>

    <hr style="margin:24px 0;border:none;border-top:1px solid var(--border)">

    <h3 style="margin-bottom:12px">BantuCRM v1.0</h3>
    <p style="color:var(--text2);margin-bottom:8px">Enterprise Service CRM for Indonesia Business Services</p>
    <p style="color:var(--text2);margin-bottom:8px">Modules: <?= $t['leads'] ?>, <?= $t['customers'] ?>, <?= $t['contracts'] ?>, <?= $t['invoices'] ?>, <?= $t['finance'] ?>, <?= $t['products'] ?></p>

    <hr style="margin:24px 0;border:none;border-top:1px solid var(--border)">

    <h3 style="margin-bottom:12px">System Info</h3>
    <div class="info-grid">
        <div class="info-item"><label>PHP Version</label><span><?= phpversion() ?></span></div>
        <div class="info-item"><label>Database</label><span>SQLite <?= $pdo->query('SELECT sqlite_version()')->fetchColumn() ?></span></div>
        <div class="info-item"><label>Server</label><span><?= php_uname('s') . ' ' . php_uname('r') ?></span></div>
        <div class="info-item"><label>Memory Limit</label><span><?= ini_get('memory_limit') ?></span></div>
    </div>
</div>
