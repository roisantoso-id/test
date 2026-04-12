<?php
$activeTab = $_GET['tab'] ?? 'overview';
$totalIncome = $pdo->query("SELECT COALESCE(SUM(amount),0) FROM finance WHERE type='income'")->fetchColumn();
$totalExpense = $pdo->query("SELECT COALESCE(SUM(amount),0) FROM finance WHERE type='expense'")->fetchColumn();
$netProfit = $totalIncome - $totalExpense;

$incomeByCategory = $pdo->query("SELECT category, SUM(amount) as total FROM finance WHERE type='income' GROUP BY category ORDER BY total DESC")->fetchAll();
$expenseByCategory = $pdo->query("SELECT category, SUM(amount) as total FROM finance WHERE type='expense' GROUP BY category ORDER BY total DESC")->fetchAll();

$financeRecords = [];
if ($activeTab === 'income' || $activeTab === 'expense') {
    $stmt = $pdo->prepare("SELECT f.*, c.contract_no FROM finance f LEFT JOIN contracts c ON f.contract_id = c.id WHERE f.type = ? ORDER BY f.record_date DESC");
    $stmt->execute([$activeTab]);
    $financeRecords = $stmt->fetchAll();
}

$contracts = $pdo->query("SELECT id, contract_no, name FROM contracts ORDER BY contract_no DESC")->fetchAll();
$incomeCategories = ['服务收入', '咨询费', '其他收入'];
$expenseCategories = ['办公租金', '员工薪资', '政府费用', '第三方费用', '差旅费', '办公用品', '其他支出'];
?>

<div class="page-header">
    <h2><?= $t['finance'] ?></h2>
    <div class="header-actions">
        <button class="btn btn-success" onclick="openFinanceModal('income')"><i class="fas fa-plus"></i> <?= $t['incomeList'] ?></button>
        <button class="btn btn-danger" onclick="openFinanceModal('expense')"><i class="fas fa-minus"></i> <?= $t['expenseList'] ?></button>
    </div>
</div>

<div class="finance-cards">
    <div class="finance-card"><div class="finance-amt green"><?= formatCurrency($totalIncome) ?></div><div class="finance-label"><?= $t['totalIncome'] ?></div></div>
    <div class="finance-card"><div class="finance-amt red"><?= formatCurrency($totalExpense) ?></div><div class="finance-label"><?= $t['totalExpense'] ?></div></div>
    <div class="finance-card"><div class="finance-amt blue"><?= formatCurrency($netProfit) ?></div><div class="finance-label"><?= $t['netProfit'] ?></div></div>
</div>

<div class="tabs">
    <a class="tab <?= $activeTab==='overview'?'active':'' ?>" href="?page=finance&tab=overview"><?= $t['overview'] ?></a>
    <a class="tab <?= $activeTab==='income'?'active':'' ?>" href="?page=finance&tab=income"><?= $t['incomeList'] ?></a>
    <a class="tab <?= $activeTab==='expense'?'active':'' ?>" href="?page=finance&tab=expense"><?= $t['expenseList'] ?></a>
</div>

<?php if ($activeTab === 'overview'): ?>
<div class="grid-2">
    <div class="chart-card">
        <h3><?= $t['incomeList'] ?></h3>
        <?php $maxInc = max(array_column($incomeByCategory, 'total') ?: [1]); ?>
        <?php foreach ($incomeByCategory as $r): ?>
        <div class="bar-row">
            <div class="bar-label"><?= sanitize($r['category']) ?></div>
            <div class="bar-track"><div class="bar-fill" style="width:<?= round($r['total']/$maxInc*100) ?>%;background:var(--success)"></div></div>
            <div class="bar-value"><?= formatCurrency($r['total']) ?></div>
        </div>
        <?php endforeach; ?>
        <?php if (empty($incomeByCategory)): ?><p style="color:var(--text2);text-align:center;padding:20px"><?= $t['noData'] ?></p><?php endif; ?>
    </div>
    <div class="chart-card">
        <h3><?= $t['expenseList'] ?></h3>
        <?php $maxExp = max(array_column($expenseByCategory, 'total') ?: [1]); ?>
        <?php foreach ($expenseByCategory as $r): ?>
        <div class="bar-row">
            <div class="bar-label"><?= sanitize($r['category']) ?></div>
            <div class="bar-track"><div class="bar-fill" style="width:<?= round($r['total']/$maxExp*100) ?>%;background:var(--danger)"></div></div>
            <div class="bar-value"><?= formatCurrency($r['total']) ?></div>
        </div>
        <?php endforeach; ?>
        <?php if (empty($expenseByCategory)): ?><p style="color:var(--text2);text-align:center;padding:20px"><?= $t['noData'] ?></p><?php endif; ?>
    </div>
</div>
<?php else: ?>
<div class="table-wrap">
    <table>
        <thead><tr><th><?= $t['date'] ?></th><th><?= $t['category'] ?></th><th><?= $t['description'] ?></th><th><?= $t['contract'] ?></th><th><?= $t['amount'] ?></th><th><?= $t['actions'] ?></th></tr></thead>
        <tbody>
        <?php foreach ($financeRecords as $f): ?>
        <tr>
            <td><?= $f['record_date'] ?></td>
            <td><?= sanitize($f['category']) ?></td>
            <td><?= sanitize($f['description']) ?></td>
            <td><?= $f['contract_no'] ? sanitize($f['contract_no']) : '-' ?></td>
            <td style="font-weight:600;color:<?= $f['type']==='income'?'var(--success)':'var(--danger)' ?>">
                <?= $f['type']==='income'?'+':'-' ?><?= formatCurrency($f['amount']) ?>
            </td>
            <td><button class="btn btn-sm" onclick="confirmDelete('finance',<?= $f['id'] ?>)"><i class="fas fa-trash"></i></button></td>
        </tr>
        <?php endforeach; ?>
        <?php if (empty($financeRecords)): ?><tr><td colspan="6" style="text-align:center;padding:40px;color:var(--text2)"><?= $t['noData'] ?></td></tr><?php endif; ?>
        </tbody>
    </table>
</div>
<?php endif; ?>

<!-- Modal -->
<div id="financeModal" class="modal-bg" onclick="closeModal('financeModal')">
<div class="modal" onclick="event.stopPropagation()">
    <div class="modal-header"><h3 id="financeModalTitle"></h3><button class="btn" onclick="closeModal('financeModal')"><i class="fas fa-times"></i></button></div>
    <div class="modal-body">
        <input type="hidden" id="fin_type" value="income">
        <div class="form-row">
            <div class="form-group"><label><?= $t['category'] ?></label><select id="fin_category"></select></div>
            <div class="form-group"><label><?= $t['amount'] ?> (IDR)</label><input type="number" id="fin_amount"></div>
        </div>
        <div class="form-row">
            <div class="form-group"><label><?= $t['date'] ?></label><input type="date" id="fin_date" value="<?= date('Y-m-d') ?>"></div>
            <div class="form-group"><label><?= $t['contract'] ?></label>
                <select id="fin_contract"><option value="">--</option><?php foreach($contracts as $c): ?><option value="<?= $c['id'] ?>"><?= sanitize($c['contract_no']) ?></option><?php endforeach; ?></select>
            </div>
        </div>
        <div class="form-group"><label><?= $t['description'] ?></label><textarea id="fin_desc"></textarea></div>
    </div>
    <div class="modal-footer">
        <button class="btn" onclick="closeModal('financeModal')"><?= $t['cancel'] ?></button>
        <button class="btn btn-primary" onclick="saveFinance()"><?= $t['save'] ?></button>
    </div>
</div>
</div>

<script>
const incomeCategories = <?= json_encode($incomeCategories) ?>;
const expenseCategories = <?= json_encode($expenseCategories) ?>;

function openFinanceModal(type) {
    document.getElementById('fin_type').value = type;
    document.getElementById('financeModalTitle').textContent = type === 'income' ? '<?= $t['incomeList'] ?>' : '<?= $t['expenseList'] ?>';
    const sel = document.getElementById('fin_category');
    sel.innerHTML = '';
    (type === 'income' ? incomeCategories : expenseCategories).forEach(c => {
        const o = document.createElement('option'); o.value = c; o.textContent = c; sel.appendChild(o);
    });
    openModal('financeModal');
}

function saveFinance() {
    apiCall('finance', 'create', {
        type: document.getElementById('fin_type').value,
        category: document.getElementById('fin_category').value,
        amount: document.getElementById('fin_amount').value,
        record_date: document.getElementById('fin_date').value,
        description: document.getElementById('fin_desc').value,
        contract_id: document.getElementById('fin_contract').value,
    }, function(r) { if (r.success) location.reload(); });
}
</script>
