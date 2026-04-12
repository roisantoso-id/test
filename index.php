<?php
/**
 * BantuCRM - Enterprise Service CRM
 * Main entry point
 */
session_start();

require_once __DIR__ . '/config/database.php';
require_once __DIR__ . '/includes/helpers.php';
require_once __DIR__ . '/includes/i18n.php';

// Initialize database
$db = Database::getInstance();
$db->initialize();

// Language
$lang = $_SESSION['lang'] ?? 'zh';
if (isset($_GET['lang']) && in_array($_GET['lang'], ['zh', 'en', 'id'])) {
    $lang = $_GET['lang'];
    $_SESSION['lang'] = $lang;
}
$t = getTranslations($lang);

// Page routing
$page = $_GET['page'] ?? 'dashboard';
$id = $_GET['id'] ?? null;

$pdo = $db->getConnection();
?>
<!DOCTYPE html>
<html lang="<?= $lang ?>">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>BantuCRM - <?= $t[$page] ?? 'CRM' ?></title>
<link href="https://cdnjs.cloudflare.com/ajax/libs/font-awesome/6.5.1/css/all.min.css" rel="stylesheet">
<style>
*{margin:0;padding:0;box-sizing:border-box}
:root{--primary:#1a73e8;--primary-dark:#1557b0;--primary-light:#e8f0fe;--sidebar-bg:#1a1d23;--sidebar-hover:#2d3239;--bg:#f5f7fa;--card:#fff;--text:#202124;--text2:#5f6368;--border:#e0e0e0;--success:#34a853;--warning:#fbbc04;--danger:#ea4335;--info:#4285f4;--purple:#9334e6}
body{font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;background:var(--bg);color:var(--text)}
.app{display:flex;min-height:100vh}
/* Sidebar */
.sidebar{width:240px;background:var(--sidebar-bg);color:#fff;position:fixed;top:0;left:0;bottom:0;z-index:100;display:flex;flex-direction:column}
.sidebar-logo{padding:20px;display:flex;align-items:center;gap:12px;border-bottom:1px solid rgba(255,255,255,.1)}
.logo-icon{width:36px;height:36px;border-radius:8px;background:var(--primary);display:flex;align-items:center;justify-content:center;font-weight:700;font-size:18px}
.sidebar-logo h1{font-size:18px;font-weight:600}
.sidebar-nav{flex:1;padding:12px 0;overflow-y:auto}
.nav-section{padding:8px 16px;font-size:11px;text-transform:uppercase;color:rgba(255,255,255,.4);letter-spacing:1px;margin-top:8px}
.nav-item{display:flex;align-items:center;gap:12px;padding:10px 20px;text-decoration:none;color:rgba(255,255,255,.7);transition:all .2s;font-size:14px;border-left:3px solid transparent}
.nav-item:hover{background:var(--sidebar-hover);color:#fff}
.nav-item.active{background:rgba(26,115,232,.15);color:#fff;border-left-color:var(--primary)}
.nav-item i{width:20px;text-align:center;font-size:15px}
.nav-badge{background:var(--danger);color:#fff;font-size:11px;padding:2px 6px;border-radius:10px;margin-left:auto}
/* Main */
.main{margin-left:240px;flex:1;min-height:100vh}
.topbar{height:56px;background:var(--card);border-bottom:1px solid var(--border);display:flex;align-items:center;justify-content:space-between;padding:0 24px;position:sticky;top:0;z-index:50}
.topbar-left{display:flex;align-items:center;gap:16px}
.topbar-search{position:relative}
.topbar-search input{width:320px;padding:8px 12px 8px 36px;border:1px solid var(--border);border-radius:8px;font-size:14px;background:var(--bg)}
.topbar-search i{position:absolute;left:12px;top:50%;transform:translateY(-50%);color:var(--text2)}
.topbar-right{display:flex;align-items:center;gap:12px}
.lang-sw{display:flex;gap:4px}
.lang-btn{padding:4px 10px;border:1px solid var(--border);background:#fff;border-radius:4px;cursor:pointer;font-size:12px;font-weight:500;text-decoration:none;color:var(--text)}
.lang-btn.active{background:var(--primary);color:#fff;border-color:var(--primary)}
.topbar-avatar{width:32px;height:32px;border-radius:50%;background:var(--primary);color:#fff;display:flex;align-items:center;justify-content:center;font-weight:600;font-size:14px}
.topbar-icon{width:36px;height:36px;display:flex;align-items:center;justify-content:center;border-radius:8px;cursor:pointer;color:var(--text2);position:relative}
.topbar-icon:hover{background:var(--bg)}
.notif-dot{position:absolute;top:6px;right:6px;width:8px;height:8px;background:var(--danger);border-radius:50%}
/* Content */
.content{padding:24px}
.page-header{display:flex;justify-content:space-between;align-items:center;margin-bottom:24px}
.page-header h2{font-size:24px;font-weight:600}
.header-actions{display:flex;gap:8px}
/* Buttons */
.btn{padding:8px 16px;border-radius:6px;border:1px solid var(--border);background:#fff;cursor:pointer;font-size:14px;display:inline-flex;align-items:center;gap:6px;transition:all .2s;text-decoration:none;color:var(--text)}
.btn:hover{background:var(--bg)}
.btn-primary{background:var(--primary);color:#fff;border-color:var(--primary)}
.btn-primary:hover{background:var(--primary-dark)}
.btn-success{background:var(--success);color:#fff;border-color:var(--success)}
.btn-danger{background:var(--danger);color:#fff;border-color:var(--danger)}
.btn-sm{padding:4px 10px;font-size:12px}
/* Stats */
.stats{display:grid;grid-template-columns:repeat(auto-fit,minmax(200px,1fr));gap:16px;margin-bottom:24px}
.stat-card{background:var(--card);border-radius:12px;padding:20px;border:1px solid var(--border)}
.stat-head{display:flex;justify-content:space-between;align-items:center;margin-bottom:12px}
.stat-icon{width:40px;height:40px;border-radius:10px;display:flex;align-items:center;justify-content:center;font-size:18px}
.stat-icon.blue{background:#e8f0fe;color:var(--primary)}
.stat-icon.green{background:#e6f4ea;color:var(--success)}
.stat-icon.orange{background:#fef7e0;color:#f9ab00}
.stat-icon.red{background:#fce8e6;color:var(--danger)}
.stat-icon.purple{background:#f3e8fd;color:var(--purple)}
.stat-val{font-size:28px;font-weight:700}
.stat-label{font-size:13px;color:var(--text2)}
.stat-change{font-size:12px;margin-top:8px}
.stat-change.up{color:var(--success)}
.stat-change.down{color:var(--danger)}
/* Table */
.table-wrap{background:var(--card);border-radius:12px;border:1px solid var(--border);overflow:hidden;margin-bottom:16px}
.table-toolbar{display:flex;justify-content:space-between;align-items:center;padding:16px;border-bottom:1px solid var(--border);flex-wrap:wrap;gap:8px}
.table-toolbar-left{display:flex;gap:8px;align-items:center}
.filter-select,.table-search{padding:6px 12px;border:1px solid var(--border);border-radius:6px;font-size:13px;background:#fff}
.table-search{width:200px}
table{width:100%;border-collapse:collapse}
thead th{padding:12px 16px;text-align:left;font-size:12px;font-weight:600;color:var(--text2);text-transform:uppercase;background:#fafbfc;border-bottom:1px solid var(--border);white-space:nowrap}
tbody td{padding:12px 16px;font-size:14px;border-bottom:1px solid #f0f0f0}
tbody tr:hover{background:#f8f9fa}
tbody tr:last-child td{border-bottom:none}
/* Badge */
.badge{display:inline-flex;align-items:center;padding:3px 10px;border-radius:12px;font-size:12px;font-weight:500}
.badge.new{background:#e8f0fe;color:var(--primary)}
.badge.active,.badge.paid{background:#e6f4ea;color:var(--success)}
.badge.pending{background:#fef7e0;color:#f9ab00}
.badge.closed,.badge.overdue{background:#fce8e6;color:var(--danger)}
.badge.draft{background:#f0f0f0;color:var(--text2)}
.badge.executing{background:#f3e8fd;color:var(--purple)}
/* Charts */
.grid-2{display:grid;grid-template-columns:1fr 1fr;gap:16px;margin-bottom:24px}
.chart-card{background:var(--card);border-radius:12px;padding:20px;border:1px solid var(--border)}
.chart-card h3{font-size:16px;font-weight:600;margin-bottom:16px}
.bar-row{display:flex;align-items:center;gap:12px;margin-bottom:10px}
.bar-label{width:100px;font-size:13px;color:var(--text2);text-align:right;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.bar-track{flex:1;height:24px;background:var(--bg);border-radius:4px;overflow:hidden}
.bar-fill{height:100%;border-radius:4px;display:flex;align-items:center;padding-left:8px;font-size:11px;color:#fff;font-weight:500;transition:width .6s}
.bar-value{width:80px;font-size:13px;font-weight:600;text-align:right}
/* Timeline */
.timeline{padding:0 0 0 20px;border-left:2px solid var(--border)}
.timeline-item{position:relative;padding:0 0 20px 20px}
.timeline-item::before{content:'';position:absolute;left:-7px;top:4px;width:12px;height:12px;border-radius:50%;background:var(--primary);border:2px solid #fff}
.timeline-date{font-size:12px;color:var(--text2);margin-bottom:4px}
.timeline-text{font-size:14px}
/* Progress */
.progress{width:100%;height:6px;background:#e0e0e0;border-radius:3px;overflow:hidden}
.progress-fill{height:100%;border-radius:3px;transition:width .3s}
/* Tabs */
.tabs{display:flex;border-bottom:2px solid var(--border);margin-bottom:20px}
.tab{padding:10px 20px;cursor:pointer;font-size:14px;color:var(--text2);border-bottom:2px solid transparent;margin-bottom:-2px;text-decoration:none}
.tab:hover{color:var(--text)}
.tab.active{color:var(--primary);border-bottom-color:var(--primary);font-weight:500}
/* Modal */
.modal-bg{display:none;position:fixed;top:0;left:0;right:0;bottom:0;background:rgba(0,0,0,.5);z-index:200;align-items:center;justify-content:center}
.modal-bg.show{display:flex}
.modal{background:#fff;border-radius:12px;width:600px;max-width:90vw;max-height:90vh;overflow-y:auto}
.modal-header{display:flex;justify-content:space-between;align-items:center;padding:20px 24px;border-bottom:1px solid var(--border)}
.modal-header h3{font-size:18px;font-weight:600}
.modal-body{padding:24px}
.modal-footer{padding:16px 24px;border-top:1px solid var(--border);display:flex;justify-content:flex-end;gap:8px}
/* Forms */
.form-group{margin-bottom:16px}
.form-group label{display:block;font-size:13px;font-weight:500;color:var(--text2);margin-bottom:6px}
.form-group input,.form-group select,.form-group textarea{width:100%;padding:8px 12px;border:1px solid var(--border);border-radius:6px;font-size:14px}
.form-group textarea{min-height:80px;resize:vertical}
.form-row{display:grid;grid-template-columns:1fr 1fr;gap:16px}
/* Detail */
.detail{background:var(--card);border-radius:12px;border:1px solid var(--border);padding:24px;margin-bottom:16px}
.info-grid{display:grid;grid-template-columns:1fr 1fr;gap:16px}
.info-item label{font-size:12px;color:var(--text2);display:block;margin-bottom:4px}
.info-item span{font-size:14px;font-weight:500}
/* Finance */
.finance-cards{display:grid;grid-template-columns:repeat(3,1fr);gap:16px;margin-bottom:24px}
.finance-card{background:var(--card);border-radius:12px;padding:20px;border:1px solid var(--border);text-align:center}
.finance-amt{font-size:28px;font-weight:700}
.finance-amt.green{color:var(--success)}
.finance-amt.red{color:var(--danger)}
.finance-amt.blue{color:var(--primary)}
.finance-label{font-size:14px;color:var(--text2);margin-top:4px}
/* Exec Steps */
.exec-steps{display:flex;gap:4px;margin:16px 0}
.exec-step{flex:1;text-align:center;position:relative}
.step-dot{width:28px;height:28px;border-radius:50%;background:var(--border);color:#fff;display:flex;align-items:center;justify-content:center;margin:0 auto 6px;font-size:12px;font-weight:600}
.step-dot.done{background:var(--success)}
.step-dot.current{background:var(--primary)}
.step-label{font-size:11px;color:var(--text2)}
/* Clickable */
.clickable{color:var(--primary);cursor:pointer;font-weight:500;text-decoration:none}
.clickable:hover{text-decoration:underline}
/* Pipeline */
.pipeline{display:flex;gap:16px;overflow-x:auto;padding-bottom:16px}
.pipe-col{min-width:260px;max-width:280px;background:var(--bg);border-radius:10px;flex-shrink:0}
.pipe-col-head{padding:12px 16px;font-weight:600;font-size:14px;display:flex;justify-content:space-between;align-items:center;border-bottom:2px solid}
.pipe-col-head .cnt{background:rgba(0,0,0,.1);padding:2px 8px;border-radius:10px;font-size:12px}
.pipe-cards{padding:8px;min-height:100px}
.pipe-card{background:#fff;border-radius:8px;padding:12px;margin-bottom:8px;border:1px solid var(--border);cursor:pointer;transition:box-shadow .2s}
.pipe-card:hover{box-shadow:0 2px 8px rgba(0,0,0,.1)}
.pipe-card h4{font-size:14px;margin-bottom:6px}
.pipe-card p{font-size:12px;color:var(--text2)}
.pipe-card-meta{display:flex;justify-content:space-between;align-items:center;margin-top:8px;font-size:12px}
.pipe-card-amt{font-weight:600;color:var(--primary)}
/* Responsive */
@media(max-width:1024px){.grid-2{grid-template-columns:1fr}.form-row{grid-template-columns:1fr}}
@media(max-width:768px){.sidebar{width:60px}.sidebar-logo h1,.nav-item span,.nav-section,.nav-badge{display:none}.main{margin-left:60px}.stats{grid-template-columns:1fr 1fr}}
</style>
</head>
<body>
<div class="app">
<!-- Sidebar -->
<aside class="sidebar">
    <div class="sidebar-logo">
        <div class="logo-icon">B</div>
        <h1>BantuCRM</h1>
    </div>
    <nav class="sidebar-nav">
        <a class="nav-item <?= $page === 'dashboard' ? 'active' : '' ?>" href="?page=dashboard"><i class="fas fa-th-large"></i><span><?= $t['dashboard'] ?></span></a>
        <div class="nav-section"><?= $t['leads'] ?></div>
        <?php
        $newLeads = $pdo->query("SELECT COUNT(*) FROM leads WHERE status='new'")->fetchColumn();
        $overdueInv = $pdo->query("SELECT COUNT(*) FROM invoices WHERE status='overdue'")->fetchColumn();
        $execCtr = $pdo->query("SELECT COUNT(*) FROM contracts WHERE status='executing'")->fetchColumn();
        ?>
        <a class="nav-item <?= $page === 'leads' ? 'active' : '' ?>" href="?page=leads"><i class="fas fa-funnel-dollar"></i><span><?= $t['leads'] ?></span><?php if($newLeads > 0): ?><span class="nav-badge"><?= $newLeads ?></span><?php endif; ?></a>
        <a class="nav-item <?= $page === 'customers' ? 'active' : '' ?>" href="?page=customers"><i class="fas fa-building"></i><span><?= $t['customers'] ?></span></a>
        <a class="nav-item <?= $page === 'contracts' ? 'active' : '' ?>" href="?page=contracts"><i class="fas fa-file-contract"></i><span><?= $t['contracts'] ?></span><?php if($execCtr > 0): ?><span class="nav-badge"><?= $execCtr ?></span><?php endif; ?></a>
        <a class="nav-item <?= $page === 'invoices' ? 'active' : '' ?>" href="?page=invoices"><i class="fas fa-file-invoice-dollar"></i><span><?= $t['invoices'] ?></span><?php if($overdueInv > 0): ?><span class="nav-badge"><?= $overdueInv ?></span><?php endif; ?></a>
        <a class="nav-item <?= $page === 'finance' ? 'active' : '' ?>" href="?page=finance"><i class="fas fa-chart-pie"></i><span><?= $t['finance'] ?></span></a>
        <a class="nav-item <?= $page === 'products' ? 'active' : '' ?>" href="?page=products"><i class="fas fa-boxes"></i><span><?= $t['products'] ?></span></a>
        <div class="nav-section"></div>
        <a class="nav-item <?= $page === 'settings' ? 'active' : '' ?>" href="?page=settings"><i class="fas fa-cog"></i><span><?= $t['settings'] ?></span></a>
    </nav>
</aside>

<!-- Main Content -->
<main class="main">
    <header class="topbar">
        <div class="topbar-left">
            <div class="topbar-search">
                <i class="fas fa-search"></i>
                <input placeholder="<?= $t['search'] ?>">
            </div>
        </div>
        <div class="topbar-right">
            <div class="lang-sw">
                <a class="lang-btn <?= $lang==='zh'?'active':'' ?>" href="?page=<?= $page ?>&lang=zh">中文</a>
                <a class="lang-btn <?= $lang==='en'?'active':'' ?>" href="?page=<?= $page ?>&lang=en">EN</a>
                <a class="lang-btn <?= $lang==='id'?'active':'' ?>" href="?page=<?= $page ?>&lang=id">ID</a>
            </div>
            <div class="topbar-icon"><i class="fas fa-bell"></i><span class="notif-dot"></span></div>
            <div class="topbar-avatar">L</div>
        </div>
    </header>

    <div class="content">
    <?php
    // Route to the right page
    switch ($page) {
        case 'dashboard': include __DIR__ . '/templates/dashboard.php'; break;
        case 'leads': include __DIR__ . '/templates/leads.php'; break;
        case 'customers': include __DIR__ . '/templates/customers.php'; break;
        case 'contracts': include __DIR__ . '/templates/contracts.php'; break;
        case 'invoices': include __DIR__ . '/templates/invoices.php'; break;
        case 'finance': include __DIR__ . '/templates/finance.php'; break;
        case 'products': include __DIR__ . '/templates/products.php'; break;
        case 'settings': include __DIR__ . '/templates/settings.php'; break;
        default: include __DIR__ . '/templates/dashboard.php';
    }
    ?>
    </div>
</main>
</div>

<script>
// Global JS helpers
function formatCurrency(n) { return 'Rp ' + Number(n||0).toLocaleString('id-ID'); }

function openModal(id) { document.getElementById(id).classList.add('show'); }
function closeModal(id) { document.getElementById(id).classList.remove('show'); }

function apiCall(module, action, data, callback) {
    const formData = new FormData();
    formData.append('module', module);
    formData.append('action', action);
    if (data) {
        for (const [k, v] of Object.entries(data)) {
            formData.append(k, v);
        }
    }
    fetch('api/handler.php', { method: 'POST', body: formData })
        .then(r => r.json())
        .then(d => { if (callback) callback(d); })
        .catch(e => console.error(e));
}

function confirmDelete(module, id) {
    if (confirm('<?= $t['confirm'] ?>?')) {
        apiCall(module, 'delete', {id: id}, () => location.reload());
    }
}
</script>
</body>
</html>
