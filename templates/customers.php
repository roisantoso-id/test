<?php
$viewId = isset($_GET['id']) ? (int)$_GET['id'] : 0;

if ($viewId > 0):
    // Detail View
    $stmt = $pdo->prepare("SELECT * FROM customers WHERE id = ?"); $stmt->execute([$viewId]);
    $customer = $stmt->fetch();
    if (!$customer) { echo '<p>Not found</p>'; return; }

    $custContracts = $pdo->prepare("SELECT * FROM contracts WHERE customer_id = ? ORDER BY sign_date DESC"); $custContracts->execute([$viewId]);
    $custContracts = $custContracts->fetchAll();

    $custInvoices = $pdo->prepare("SELECT * FROM invoices WHERE customer_id = ? ORDER BY invoice_date DESC"); $custInvoices->execute([$viewId]);
    $custInvoices = $custInvoices->fetchAll();

    $totalContractAmt = array_sum(array_column($custContracts, 'amount'));
    $paidAmt = 0;
    foreach ($custInvoices as $inv) { if ($inv['status'] === 'paid') $paidAmt += $inv['amount']; }
?>
<div class="page-header">
    <div style="display:flex;align-items:center;gap:12px">
        <a href="?page=customers" class="btn"><i class="fas fa-arrow-left"></i> <?= $t['back'] ?></a>
        <h2><?= sanitize($customer['name']) ?></h2>
    </div>
    <button class="btn" onclick="editCustomerDetail()"><i class="fas fa-edit"></i> <?= $t['edit'] ?></button>
</div>

<div class="detail">
    <div class="info-grid">
        <div class="info-item"><label><?= $t['contactPerson'] ?></label><span><?= sanitize($customer['contact_person']) ?></span></div>
        <div class="info-item"><label><?= $t['email'] ?></label><span><?= sanitize($customer['email']) ?></span></div>
        <div class="info-item"><label><?= $t['phone'] ?></label><span><?= sanitize($customer['phone']) ?></span></div>
        <div class="info-item"><label><?= $t['customerType'] ?></label><span class="badge <?= $customer['type']==='corporate'?'active':'new' ?>"><?= $t[$customer['type']] ?? $customer['type'] ?></span></div>
        <div class="info-item"><label><?= $t['industry'] ?></label><span><?= sanitize($customer['industry']) ?></span></div>
        <div class="info-item"><label><?= $t['country'] ?></label><span><?= sanitize($customer['country']) ?></span></div>
        <div class="info-item"><label><?= $t['address'] ?></label><span><?= sanitize($customer['address']) ?></span></div>
    </div>
</div>

<!-- Stats -->
<div class="stats" style="grid-template-columns:repeat(3,1fr)">
    <div class="stat-card"><div class="stat-val"><?= count($custContracts) ?></div><div class="stat-label"><?= $t['totalContracts'] ?></div></div>
    <div class="stat-card"><div class="stat-val"><?= formatCurrency($totalContractAmt) ?></div><div class="stat-label"><?= $t['totalAmount'] ?></div></div>
    <div class="stat-card"><div class="stat-val"><?= formatCurrency($paidAmt) ?></div><div class="stat-label"><?= $t['paidAmount'] ?></div></div>
</div>

<?php if (!empty($custContracts)): ?>
<div class="table-wrap">
    <div class="table-toolbar"><h3 style="font-size:16px"><?= $t['relatedContracts'] ?></h3></div>
    <table><thead><tr><th><?= $t['contractNo'] ?></th><th><?= $t['contractName'] ?></th><th><?= $t['contractAmount'] ?></th><th><?= $t['status'] ?></th></tr></thead>
    <tbody><?php foreach($custContracts as $c): ?>
    <tr><td><a class="clickable" href="?page=contracts&id=<?= $c['id'] ?>"><?= sanitize($c['contract_no']) ?></a></td><td><?= sanitize($c['name']) ?></td><td><?= formatCurrency($c['amount']) ?></td><td><span class="badge <?= getStatusClass($c['status']) ?>"><?= $t[$c['status']] ?? $c['status'] ?></span></td></tr>
    <?php endforeach; ?></tbody></table>
</div>
<?php endif; ?>

<?php if (!empty($custInvoices)): ?>
<div class="table-wrap" style="margin-top:16px">
    <div class="table-toolbar"><h3 style="font-size:16px"><?= $t['relatedInvoices'] ?></h3></div>
    <table><thead><tr><th><?= $t['invoiceNo'] ?></th><th><?= $t['invoiceAmount'] ?></th><th><?= $t['dueDate'] ?></th><th><?= $t['status'] ?></th></tr></thead>
    <tbody><?php foreach($custInvoices as $inv): ?>
    <tr><td><?= sanitize($inv['invoice_no']) ?></td><td><?= formatCurrency($inv['amount']) ?></td><td><?= $inv['due_date'] ?></td><td><span class="badge <?= getStatusClass($inv['status']) ?>"><?= $t[$inv['status']] ?? $inv['status'] ?></span></td></tr>
    <?php endforeach; ?></tbody></table>
</div>
<?php endif; ?>

<?php else:
    // List View
    $customers = $pdo->query("SELECT * FROM customers ORDER BY created_at DESC")->fetchAll();
?>
<div class="page-header">
    <h2><?= $t['customers'] ?></h2>
    <button class="btn btn-primary" onclick="resetCustForm();openModal('custModal')"><i class="fas fa-plus"></i> <?= $t['newCustomer'] ?></button>
</div>

<div class="table-wrap">
    <div class="table-toolbar">
        <input class="table-search" placeholder="<?= $t['search'] ?>" id="custSearch" onkeyup="filterCustTable()">
        <div><?= count($customers) ?> <?= $t['records'] ?></div>
    </div>
    <table>
        <thead><tr>
            <th><?= $t['customerName'] ?></th><th><?= $t['contactPerson'] ?></th><th><?= $t['email'] ?></th>
            <th><?= $t['phone'] ?></th><th><?= $t['customerType'] ?></th><th><?= $t['country'] ?></th><th><?= $t['actions'] ?></th>
        </tr></thead>
        <tbody id="custTableBody">
        <?php foreach ($customers as $c): ?>
        <tr>
            <td><a class="clickable" href="?page=customers&id=<?= $c['id'] ?>"><?= sanitize($c['name']) ?></a></td>
            <td><?= sanitize($c['contact_person']) ?></td>
            <td><?= sanitize($c['email']) ?></td>
            <td><?= sanitize($c['phone']) ?></td>
            <td><span class="badge <?= $c['type']==='corporate'?'active':'new' ?>"><?= $t[$c['type']] ?? $c['type'] ?></span></td>
            <td><?= sanitize($c['country']) ?></td>
            <td>
                <a class="btn btn-sm" href="?page=customers&id=<?= $c['id'] ?>"><i class="fas fa-eye"></i></a>
                <button class="btn btn-sm" onclick="editCust(<?= $c['id'] ?>)"><i class="fas fa-edit"></i></button>
                <button class="btn btn-sm" onclick="confirmDelete('customers',<?= $c['id'] ?>)"><i class="fas fa-trash"></i></button>
            </td>
        </tr>
        <?php endforeach; ?>
        <?php if (empty($customers)): ?><tr><td colspan="7" style="text-align:center;padding:40px;color:var(--text2)"><?= $t['noData'] ?></td></tr><?php endif; ?>
        </tbody>
    </table>
</div>

<!-- Modal -->
<div id="custModal" class="modal-bg" onclick="closeModal('custModal')">
<div class="modal" onclick="event.stopPropagation()">
    <div class="modal-header"><h3 id="custModalTitle"><?= $t['newCustomer'] ?></h3><button class="btn" onclick="closeModal('custModal')"><i class="fas fa-times"></i></button></div>
    <div class="modal-body">
        <input type="hidden" id="cust_id">
        <div class="form-row">
            <div class="form-group"><label><?= $t['customerName'] ?></label><input id="cust_name"></div>
            <div class="form-group"><label><?= $t['contactPerson'] ?></label><input id="cust_contact"></div>
        </div>
        <div class="form-row">
            <div class="form-group"><label><?= $t['email'] ?></label><input type="email" id="cust_email"></div>
            <div class="form-group"><label><?= $t['phone'] ?></label><input id="cust_phone"></div>
        </div>
        <div class="form-row">
            <div class="form-group"><label><?= $t['customerType'] ?></label>
                <select id="cust_type"><option value="corporate"><?= $t['corporate'] ?></option><option value="individual"><?= $t['individual'] ?></option></select>
            </div>
            <div class="form-group"><label><?= $t['industry'] ?></label><input id="cust_industry"></div>
        </div>
        <div class="form-row">
            <div class="form-group"><label><?= $t['country'] ?></label><input id="cust_country"></div>
            <div class="form-group"><label><?= $t['address'] ?></label><input id="cust_address"></div>
        </div>
        <div class="form-group"><label><?= $t['notes'] ?></label><textarea id="cust_notes"></textarea></div>
    </div>
    <div class="modal-footer">
        <button class="btn" onclick="closeModal('custModal')"><?= $t['cancel'] ?></button>
        <button class="btn btn-primary" onclick="saveCust()"><?= $t['save'] ?></button>
    </div>
</div>
</div>

<script>
const customersData = <?= json_encode($customers) ?>;

function resetCustForm() {
    ['cust_id','cust_name','cust_contact','cust_email','cust_phone','cust_industry','cust_country','cust_address','cust_notes'].forEach(id => document.getElementById(id).value = '');
    document.getElementById('cust_type').value = 'corporate';
    document.getElementById('custModalTitle').textContent = '<?= $t['newCustomer'] ?>';
}

function editCust(id) {
    const c = customersData.find(x => x.id == id);
    if (!c) return;
    document.getElementById('cust_id').value = c.id;
    document.getElementById('cust_name').value = c.name;
    document.getElementById('cust_contact').value = c.contact_person || '';
    document.getElementById('cust_email').value = c.email || '';
    document.getElementById('cust_phone').value = c.phone || '';
    document.getElementById('cust_type').value = c.type || 'corporate';
    document.getElementById('cust_industry').value = c.industry || '';
    document.getElementById('cust_country').value = c.country || '';
    document.getElementById('cust_address').value = c.address || '';
    document.getElementById('cust_notes').value = c.notes || '';
    document.getElementById('custModalTitle').textContent = '<?= $t['edit'] ?>';
    openModal('custModal');
}

function saveCust() {
    const id = document.getElementById('cust_id').value;
    const data = {
        name: document.getElementById('cust_name').value,
        contact_person: document.getElementById('cust_contact').value,
        email: document.getElementById('cust_email').value,
        phone: document.getElementById('cust_phone').value,
        type: document.getElementById('cust_type').value,
        industry: document.getElementById('cust_industry').value,
        country: document.getElementById('cust_country').value,
        address: document.getElementById('cust_address').value,
        notes: document.getElementById('cust_notes').value,
    };
    if (id) data.id = id;
    apiCall('customers', id ? 'update' : 'create', data, function(r) { if (r.success) location.reload(); });
}

function filterCustTable() {
    const q = document.getElementById('custSearch').value.toLowerCase();
    document.querySelectorAll('#custTableBody tr').forEach(tr => {
        tr.style.display = tr.textContent.toLowerCase().includes(q) ? '' : 'none';
    });
}
</script>
<?php endif; ?>
