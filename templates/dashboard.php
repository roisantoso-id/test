<?php
// Dashboard - fetch all stats
$totalCustomers = $pdo->query("SELECT COUNT(*) FROM customers")->fetchColumn();
$totalLeads = $pdo->query("SELECT COUNT(*) FROM leads")->fetchColumn();
$activeContracts = $pdo->query("SELECT COUNT(*) FROM contracts WHERE status='executing'")->fetchColumn();
$totalIncome = $pdo->query("SELECT COALESCE(SUM(amount),0) FROM finance WHERE type='income'")->fetchColumn();
$totalExpense = $pdo->query("SELECT COALESCE(SUM(amount),0) FROM finance WHERE type='expense'")->fetchColumn();
$pendingInvoices = $pdo->query("SELECT COUNT(*) FROM invoices WHERE status IN ('unpaid','overdue')")->fetchColumn();
$pendingAmount = $pdo->query("SELECT COALESCE(SUM(amount),0) FROM invoices WHERE status IN ('unpaid','overdue')")->fetchColumn();
$wonLeads = $pdo->query("SELECT COUNT(*) FROM leads WHERE status='won'")->fetchColumn();
$conversionRate = $totalLeads > 0 ? round($wonLeads / $totalLeads * 100) : 0;

// Revenue by service
$revenueByService = $pdo->query("SELECT type, COALESCE(SUM(amount),0) as total FROM contracts WHERE status IN ('executing','completed') GROUP BY type ORDER BY total DESC")->fetchAll();
$maxRevenue = 1;
foreach ($revenueByService as $r) { if ($r['total'] > $maxRevenue) $maxRevenue = $r['total']; }

// Leads by source
$leadsBySource = $pdo->query("SELECT source, COUNT(*) as cnt FROM leads GROUP BY source ORDER BY cnt DESC")->fetchAll();
$maxSource = 1;
foreach ($leadsBySource as $s) { if ($s['cnt'] > $maxSource) $maxSource = $s['cnt']; }

// Pipeline
$pipelineStatuses = ['new','contacted','qualified','proposal','negotiation','won'];
$pipeline = [];
foreach ($pipelineStatuses as $ps) {
    $stmt = $pdo->prepare("SELECT COUNT(*) as cnt, COALESCE(SUM(expected_amount),0) as amt FROM leads WHERE status=?");
    $stmt->execute([$ps]);
    $pipeline[$ps] = $stmt->fetch();
}
$maxPipe = 1;
foreach ($pipeline as $p) { if ($p['cnt'] > $maxPipe) $maxPipe = $p['cnt']; }

// Activities
$activities = $pdo->query("SELECT * FROM activities ORDER BY created_at DESC LIMIT 8")->fetchAll();

$serviceColors = ['companyRegistration'=>'#1a73e8','taxAccounting'=>'#34a853','visaProcessing'=>'#fbbc04','productCertification'=>'#ea4335','bankAccount'=>'#9334e6'];
$sourceColors = ['website'=>'#1a73e8','referral'=>'#34a853','exhibition'=>'#fbbc04','socialMedia'=>'#ea4335','coldCall'=>'#9334e6','other'=>'#666'];
$pipeColors = ['new'=>'#4285f4','contacted'=>'#34a853','qualified'=>'#fbbc04','proposal'=>'#ff6d01','negotiation'=>'#9334e6','won'=>'#1a73e8'];
?>

<div class="page-header">
    <h2><?= $t['dashboard'] ?></h2>
    <div class="header-actions">
        <a href="?page=leads" class="btn btn-primary"><i class="fas fa-plus"></i> <?= $t['newLead'] ?></a>
    </div>
</div>

<!-- Stats Cards -->
<div class="stats">
    <a href="?page=customers" class="stat-card" style="text-decoration:none;color:inherit">
        <div class="stat-head"><div><div class="stat-val"><?= $totalCustomers ?></div><div class="stat-label"><?= $t['totalCustomers'] ?></div></div><div class="stat-icon blue"><i class="fas fa-building"></i></div></div>
    </a>
    <a href="?page=leads" class="stat-card" style="text-decoration:none;color:inherit">
        <div class="stat-head"><div><div class="stat-val"><?= $totalLeads ?></div><div class="stat-label"><?= $t['totalLeads'] ?></div></div><div class="stat-icon orange"><i class="fas fa-funnel-dollar"></i></div></div>
    </a>
    <a href="?page=contracts" class="stat-card" style="text-decoration:none;color:inherit">
        <div class="stat-head"><div><div class="stat-val"><?= $activeContracts ?></div><div class="stat-label"><?= $t['activeContracts'] ?></div></div><div class="stat-icon green"><i class="fas fa-file-contract"></i></div></div>
    </a>
    <a href="?page=finance" class="stat-card" style="text-decoration:none;color:inherit">
        <div class="stat-head"><div><div class="stat-val"><?= formatCurrency($totalIncome) ?></div><div class="stat-label"><?= $t['totalIncome'] ?></div></div><div class="stat-icon green"><i class="fas fa-chart-line"></i></div></div>
    </a>
    <a href="?page=invoices" class="stat-card" style="text-decoration:none;color:inherit">
        <div class="stat-head"><div><div class="stat-val"><?= $pendingInvoices ?></div><div class="stat-label"><?= $t['pendingInvoices'] ?></div></div><div class="stat-icon red"><i class="fas fa-file-invoice-dollar"></i></div></div>
        <div class="stat-change down"><?= formatCurrency($pendingAmount) ?></div>
    </a>
    <div class="stat-card">
        <div class="stat-head"><div><div class="stat-val"><?= $conversionRate ?>%</div><div class="stat-label"><?= $t['conversionRate'] ?></div></div><div class="stat-icon purple"><i class="fas fa-percentage"></i></div></div>
    </div>
</div>

<!-- Charts Row 1 -->
<div class="grid-2">
    <div class="chart-card">
        <h3><?= $t['revenueByService'] ?></h3>
        <?php foreach ($revenueByService as $r): $color = $serviceColors[$r['type']] ?? '#999'; ?>
        <div class="bar-row">
            <div class="bar-label"><?= $t[$r['type']] ?? $r['type'] ?></div>
            <div class="bar-track"><div class="bar-fill" style="width:<?= round($r['total']/$maxRevenue*100) ?>%;background:<?= $color ?>"><?= $r['total']/$maxRevenue > 0.3 ? formatCurrency($r['total']) : '' ?></div></div>
            <div class="bar-value"><?= formatCurrency($r['total']) ?></div>
        </div>
        <?php endforeach; ?>
        <?php if (empty($revenueByService)): ?><p style="color:var(--text2);text-align:center;padding:20px"><?= $t['noData'] ?></p><?php endif; ?>
    </div>
    <div class="chart-card">
        <h3><?= $t['leadsBySource'] ?></h3>
        <?php foreach ($leadsBySource as $s): $color = $sourceColors[$s['source']] ?? '#999'; ?>
        <div class="bar-row">
            <div class="bar-label"><?= $t[$s['source']] ?? $s['source'] ?></div>
            <div class="bar-track"><div class="bar-fill" style="width:<?= round($s['cnt']/$maxSource*100) ?>%;background:<?= $color ?>;min-width:<?= $s['cnt']>0?'30px':'0' ?>"><?= $s['cnt'] ?></div></div>
            <div class="bar-value"><?= $s['cnt'] ?></div>
        </div>
        <?php endforeach; ?>
    </div>
</div>

<!-- Charts Row 2 -->
<div class="grid-2">
    <div class="chart-card">
        <h3><?= $t['recentActivities'] ?></h3>
        <div class="timeline">
            <?php foreach ($activities as $a): $contentKey = 'content_' . $lang; ?>
            <div class="timeline-item">
                <div class="timeline-date"><?= sanitize($a['created_at']) ?></div>
                <div class="timeline-text"><?= sanitize($a[$contentKey] ?? $a['content_zh']) ?></div>
            </div>
            <?php endforeach; ?>
            <?php if (empty($activities)): ?><p style="color:var(--text2);padding:20px"><?= $t['noData'] ?></p><?php endif; ?>
        </div>
    </div>
    <div class="chart-card">
        <h3><?= $t['salesPipeline'] ?></h3>
        <?php foreach ($pipeline as $status => $data): $color = $pipeColors[$status] ?? '#999'; $statusKey = $status === 'new' ? 'new' : $status; ?>
        <div class="bar-row">
            <div class="bar-label"><?= $t[$statusKey] ?? $status ?></div>
            <div class="bar-track"><div class="bar-fill" style="width:<?= $maxPipe>0?round($data['cnt']/$maxPipe*100):0 ?>%;background:<?= $color ?>;min-width:<?= $data['cnt']>0?'30px':'0' ?>"><?= $data['cnt'] ?></div></div>
            <div class="bar-value"><?= formatCurrency($data['amt']) ?></div>
        </div>
        <?php endforeach; ?>
    </div>
</div>
