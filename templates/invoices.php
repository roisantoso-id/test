<?php
// Fetch invoice data
$statusFilter = $_GET['status'] ?? 'all';
$sql = "SELECT i.*, cu.name as customer_name, c.contract_no FROM invoices i LEFT JOIN customers cu ON i.customer_id = cu.id LEFT JOIN contracts c ON i.contract_id = c.id WHERE 1=1";
$params = [];
if ($statusFilter && $statusFilter !== 'all') { $sql .= " AND i.status = ?"; $params[] = $statusFilter; }
$sql .= " ORDER BY i.invoice_date DESC";
$stmt = $pdo->prepare($sql); $stmt->execute($params);
$invoices = $stmt->fetchAll();

$totalPaid = $pdo->query("SELECT COALESCE(SUM(amount),0) FROM invoices WHERE status='paid'")->fetchColumn();
$totalUnpaid = $pdo->query("SELECT COALESCE(SUM(amount),0) FROM invoices WHERE status IN ('unpaid','overdue')")->fetchColumn();
$totalAll = $totalPaid + $totalUnpaid;

$customers = $pdo->query("SELECT id, name FROM customers ORDER BY name")->fetchAll();
$contracts = $pdo->query("SELECT id, contract_no, name FROM contracts ORDER BY contract_no DESC")->fetchAll();
?>

<div class="page-header">
    <h2><?= $t['invoices'] ?></h2>
    <div class="header-actions">
        <button class="btn btn-primary" onclick="openModal('invoiceModal')"><i class="fas fa-plus"></i> <?= $t['newInvoice'] ?></button>
    </div>
</div>

<!-- Stats -->
<div class="finance-cards">
    <div class="finance-card"><div class="finance-amt green"><?= formatCurrency($totalPaid) ?></div><div class="finance-label"><?= $t['paidAmount'] ?></div></div>
    <div class="finance-card"><div class="finance-amt red"><?= formatCurrency($totalUnpaid) ?></div><div class="finance-label"><?= $t['unpaidAmount'] ?></div></div>
    <div class="finance-card"><div class="finance-amt blue"><?= formatCurrency($totalAll) ?></div><div class="finance-label"><?= $t['totalAmount'] ?></div></div>
</div>

<!-- Table -->
<div class="table-wrap">
    <div class="table-toolbar">
        <div class="table-toolbar-left">
            <select class="filter-select" onchange="location.href='?page=invoices&status='+this.value">
                <option value="all" <?= $statusFilter==='all'?'selected':'' ?>><?= $t['all'] ?></option>
                <option value="unpaid" <?= $statusFilter==='unpaid'?'selected':'' ?>><?= $t['unpaid'] ?></option>
                <option value="paid" <?= $statusFilter==='paid'?'selected':'' ?>><?= $t['paid'] ?></option>
                <option value="overdue" <?= $statusFilter==='overdue'?'selected':'' ?>><?= $t['overdue'] ?></option>
                <option value="partialPaid" <?= $statusFilter==='partialPaid'?'selected':'' ?>><?= $t['partialPaid'] ?></option>
            </select>
        </div>
        <div><?= count($invoices) ?> <?= $t['records'] ?></div>
    </div>
    <table>
        <thead><tr>
            <th><?= $t['invoiceNo'] ?></th><th><?= $t['customer'] ?></th><th><?= $t['description'] ?></th>
            <th><?= $t['invoiceAmount'] ?></th><th><?= $t['invoiceDate'] ?></th><th><?= $t['dueDate'] ?></th>
            <th><?= $t['status'] ?></th><th><?= $t['actions'] ?></th>
        </tr></thead>
        <tbody>
        <?php foreach ($invoices as $inv): ?>
        <tr>
            <td><strong><?= sanitize($inv['invoice_no']) ?></strong></td>
            <td><?= sanitize($inv['customer_name'] ?? '-') ?></td>
            <td><?= sanitize($inv['description']) ?></td>
            <td><?= formatCurrency($inv['amount']) ?></td>
            <td><?= $inv['invoice_date'] ?></td>
            <td><?= $inv['due_date'] ?></td>
            <td><span class="badge <?= getStatusClass($inv['status']) ?>"><?= $t[$inv['status']] ?? $inv['status'] ?></span></td>
            <td>
                <button class="btn btn-sm" onclick="editInvoice(<?= $inv['id'] ?>)"><i class="fas fa-edit"></i></button>
                <?php if ($inv['status'] !== 'paid'): ?>
                <button class="btn btn-sm btn-success" onclick="markPaid(<?= $inv['id'] ?>)"><i class="fas fa-check"></i></button>
                <?php endif; ?>
                <button class="btn btn-sm" onclick="confirmDelete('invoices', <?= $inv['id'] ?>)"><i class="fas fa-trash"></i></button>
            </td>
        </tr>
        <?php endforeach; ?>
        <?php if (empty($invoices)): ?><tr><td colspan="8" style="text-align:center;padding:40px;color:var(--text2)"><?= $t['noData'] ?></td></tr><?php endif; ?>
        </tbody>
    </table>
</div>

<!-- Modal -->
<div id="invoiceModal" class="modal-bg" onclick="closeModal('invoiceModal')">
<div class="modal" onclick="event.stopPropagation()">
    <div class="modal-header"><h3 id="invoiceModalTitle"><?= $t['newInvoice'] ?></h3><button class="btn" onclick="closeModal('invoiceModal')"><i class="fas fa-times"></i></button></div>
    <div class="modal-body">
        <input type="hidden" id="inv_id">
        <div class="form-row">
            <div class="form-group"><label><?= $t['customer'] ?></label>
                <select id="inv_customer_id"><?php foreach($customers as $c): ?><option value="<?= $c['id'] ?>"><?= sanitize($c['name']) ?></option><?php endforeach; ?></select>
            </div>
            <div class="form-group"><label><?= $t['contract'] ?></label>
                <select id="inv_contract_id"><option value="">--</option><?php foreach($contracts as $c): ?><option value="<?= $c['id'] ?>"><?= sanitize($c['contract_no']) ?> - <?= sanitize($c['name']) ?></option><?php endforeach; ?></select>
            </div>
        </div>
        <div class="form-row">
            <div class="form-group"><label><?= $t['invoiceAmount'] ?> (IDR)</label><input type="number" id="inv_amount"></div>
            <div class="form-group"><label><?= $t['status'] ?></label>
                <select id="inv_status"><option value="unpaid"><?= $t['unpaid'] ?></option><option value="paid"><?= $t['paid'] ?></option><option value="overdue"><?= $t['overdue'] ?></option><option value="partialPaid"><?= $t['partialPaid'] ?></option></select>
            </div>
        </div>
        <div class="form-row">
            <div class="form-group"><label><?= $t['invoiceDate'] ?></label><input type="date" id="inv_date"></div>
            <div class="form-group"><label><?= $t['dueDate'] ?></label><input type="date" id="inv_due_date"></div>
        </div>
        <div class="form-group"><label><?= $t['description'] ?></label><textarea id="inv_desc"></textarea></div>
    </div>
    <div class="modal-footer">
        <button class="btn" onclick="closeModal('invoiceModal')"><?= $t['cancel'] ?></button>
        <button class="btn btn-primary" onclick="saveInvoice()"><?= $t['save'] ?></button>
    </div>
</div>
</div>

<script>
function saveInvoice() {
    const id = document.getElementById('inv_id').value;
    const data = {
        customer_id: document.getElementById('inv_customer_id').value,
        contract_id: document.getElementById('inv_contract_id').value,
        amount: document.getElementById('inv_amount').value,
        invoice_date: document.getElementById('inv_date').value,
        due_date: document.getElementById('inv_due_date').value,
        status: document.getElementById('inv_status').value,
        description: document.getElementById('inv_desc').value,
    };
    if (id) data.id = id;
    apiCall('invoices', id ? 'update' : 'create', data, function(r) {
        if (r.success) location.reload();
    });
}

function editInvoice(id) {
    // Simple: populate from table row data, or fetch via API
    fetch('api/handler.php?module=invoices&action=list').then(r=>r.json()).then(d => {
        const inv = d.data.find(i => i.id == id);
        if (inv) {
            document.getElementById('inv_id').value = inv.id;
            document.getElementById('inv_customer_id').value = inv.customer_id;
            document.getElementById('inv_contract_id').value = inv.contract_id || '';
            document.getElementById('inv_amount').value = inv.amount;
            document.getElementById('inv_date').value = inv.invoice_date;
            document.getElementById('inv_due_date').value = inv.due_date;
            document.getElementById('inv_status').value = inv.status;
            document.getElementById('inv_desc').value = inv.description || '';
            document.getElementById('invoiceModalTitle').textContent = '<?= $t['edit'] ?>';
            openModal('invoiceModal');
        }
    });
}

function markPaid(id) {
    apiCall('invoices', 'markPaid', {id: id}, function(r) { if (r.success) location.reload(); });
}
</script>
