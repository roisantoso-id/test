<?php
$viewId = isset($_GET['id']) ? (int)$_GET['id'] : 0;
$statusOptions = ['draft','signed','executing','completed','terminated'];
$serviceOptions = ['companyRegistration','bankAccount','taxAccounting','visaProcessing','productCertification'];
$customers = $pdo->query("SELECT id, name FROM customers ORDER BY name")->fetchAll();

if ($viewId > 0):
    // Detail View
    $stmt = $pdo->prepare("SELECT c.*, cu.name as customer_name FROM contracts c LEFT JOIN customers cu ON c.customer_id = cu.id WHERE c.id = ?");
    $stmt->execute([$viewId]);
    $ct = $stmt->fetch();
    if (!$ct) { echo '<p>Not found</p>'; return; }

    $steps = json_decode($ct['steps'] ?? '[]', true) ?: [];
    $stepCount = count($steps);
    $completedSteps = $stepCount > 0 ? floor($ct['progress'] / (100 / $stepCount)) : 0;

    $ctInvoices = $pdo->prepare("SELECT * FROM invoices WHERE contract_id = ? ORDER BY invoice_date DESC");
    $ctInvoices->execute([$viewId]); $ctInvoices = $ctInvoices->fetchAll();
?>
<div class="page-header">
    <div style="display:flex;align-items:center;gap:12px">
        <a href="?page=contracts" class="btn"><i class="fas fa-arrow-left"></i> <?= $t['back'] ?></a>
        <h2><?= sanitize($ct['contract_no']) ?> - <?= sanitize($ct['name']) ?></h2>
        <span class="badge <?= getStatusClass($ct['status']) ?>"><?= $t[$ct['status']] ?? $ct['status'] ?></span>
    </div>
</div>

<div class="detail">
    <div class="info-grid">
        <div class="info-item"><label><?= $t['customer'] ?></label><span><a class="clickable" href="?page=customers&id=<?= $ct['customer_id'] ?>"><?= sanitize($ct['customer_name']) ?></a></span></div>
        <div class="info-item"><label><?= $t['contractType'] ?></label><span><?= $t[$ct['type']] ?? $ct['type'] ?></span></div>
        <div class="info-item"><label><?= $t['contractAmount'] ?></label><span style="font-size:18px;font-weight:700;color:var(--primary)"><?= formatCurrency($ct['amount']) ?></span></div>
        <div class="info-item"><label><?= $t['signDate'] ?></label><span><?= $ct['sign_date'] ?></span></div>
        <div class="info-item"><label><?= $t['startDate'] ?></label><span><?= $ct['start_date'] ?></span></div>
        <div class="info-item"><label><?= $t['endDate'] ?></label><span><?= $ct['end_date'] ?></span></div>
    </div>
</div>

<?php if (!empty($steps)): ?>
<div class="detail">
    <h3 style="margin-bottom:16px"><?= $t['executionProgress'] ?> - <?= $ct['progress'] ?>%</h3>
    <div class="progress" style="height:10px;margin-bottom:20px">
        <div class="progress-fill" style="width:<?= $ct['progress'] ?>%;background:<?= $ct['progress']>=100?'var(--success)':'var(--primary)' ?>"></div>
    </div>
    <div class="exec-steps">
        <?php foreach ($steps as $i => $step):
            $isDone = $i < $completedSteps;
            $isCurrent = $i == $completedSteps && $ct['progress'] < 100;
        ?>
        <div class="exec-step">
            <div class="step-dot <?= $isDone?'done':($isCurrent?'current':'') ?>">
                <?= $isDone ? '<i class="fas fa-check" style="font-size:11px"></i>' : ($i+1) ?>
            </div>
            <div class="step-label"><?= sanitize($step) ?></div>
        </div>
        <?php endforeach; ?>
    </div>

    <!-- Progress Slider -->
    <div style="margin-top:20px;display:flex;align-items:center;gap:12px">
        <label style="font-size:13px;white-space:nowrap"><?= $t['progress'] ?>:</label>
        <input type="range" id="progressSlider" min="0" max="100" step="5" value="<?= $ct['progress'] ?>" style="flex:1">
        <span id="progressVal" style="font-weight:600;min-width:40px"><?= $ct['progress'] ?>%</span>
        <button class="btn btn-sm btn-primary" onclick="updateProgress()"><?= $t['save'] ?></button>
    </div>
</div>
<script>
document.getElementById('progressSlider').addEventListener('input', function() {
    document.getElementById('progressVal').textContent = this.value + '%';
});
function updateProgress() {
    apiCall('contracts', 'updateProgress', {
        id: <?= $ct['id'] ?>,
        progress: document.getElementById('progressSlider').value
    }, function(r) { if (r.success) location.reload(); });
}
</script>
<?php endif; ?>

<?php if (!empty($ctInvoices)): ?>
<div class="table-wrap" style="margin-top:16px">
    <div class="table-toolbar"><h3 style="font-size:16px"><?= $t['relatedInvoices'] ?></h3></div>
    <table><thead><tr><th><?= $t['invoiceNo'] ?></th><th><?= $t['description'] ?></th><th><?= $t['invoiceAmount'] ?></th><th><?= $t['dueDate'] ?></th><th><?= $t['status'] ?></th></tr></thead>
    <tbody><?php foreach($ctInvoices as $inv): ?>
    <tr><td><?= sanitize($inv['invoice_no']) ?></td><td><?= sanitize($inv['description']) ?></td><td><?= formatCurrency($inv['amount']) ?></td><td><?= $inv['due_date'] ?></td><td><span class="badge <?= getStatusClass($inv['status']) ?>"><?= $t[$inv['status']] ?? $inv['status'] ?></span></td></tr>
    <?php endforeach; ?></tbody></table>
</div>
<?php endif; ?>

<?php else:
    // List View
    $statusFilter = $_GET['status'] ?? 'all';
    $sql = "SELECT c.*, cu.name as customer_name FROM contracts c LEFT JOIN customers cu ON c.customer_id = cu.id WHERE 1=1";
    $params = [];
    if ($statusFilter !== 'all') { $sql .= " AND c.status = ?"; $params[] = $statusFilter; }
    $sql .= " ORDER BY c.sign_date DESC";
    $stmt = $pdo->prepare($sql); $stmt->execute($params);
    $contracts = $stmt->fetchAll();
?>
<div class="page-header">
    <h2><?= $t['contracts'] ?></h2>
    <button class="btn btn-primary" onclick="resetContractForm();openModal('ctrModal')"><i class="fas fa-plus"></i> <?= $t['newContract'] ?></button>
</div>

<div class="table-wrap">
    <div class="table-toolbar">
        <div class="table-toolbar-left">
            <select class="filter-select" onchange="location.href='?page=contracts&status='+this.value">
                <option value="all" <?= $statusFilter==='all'?'selected':'' ?>><?= $t['all'] ?></option>
                <?php foreach($statusOptions as $s): ?><option value="<?= $s ?>" <?= $statusFilter===$s?'selected':'' ?>><?= $t[$s] ?? $s ?></option><?php endforeach; ?>
            </select>
        </div>
        <div><?= count($contracts) ?> <?= $t['records'] ?></div>
    </div>
    <table>
        <thead><tr>
            <th><?= $t['contractNo'] ?></th><th><?= $t['contractName'] ?></th><th><?= $t['customer'] ?></th>
            <th><?= $t['contractType'] ?></th><th><?= $t['contractAmount'] ?></th><th><?= $t['signDate'] ?></th>
            <th><?= $t['executionProgress'] ?></th><th><?= $t['status'] ?></th><th><?= $t['actions'] ?></th>
        </tr></thead>
        <tbody>
        <?php foreach ($contracts as $c): ?>
        <tr>
            <td><a class="clickable" href="?page=contracts&id=<?= $c['id'] ?>"><?= sanitize($c['contract_no']) ?></a></td>
            <td><?= sanitize($c['name']) ?></td>
            <td><?= sanitize($c['customer_name'] ?? '-') ?></td>
            <td><?= $t[$c['type']] ?? $c['type'] ?></td>
            <td><?= formatCurrency($c['amount']) ?></td>
            <td><?= $c['sign_date'] ?></td>
            <td>
                <div style="display:flex;align-items:center;gap:8px">
                    <div class="progress" style="flex:1"><div class="progress-fill" style="width:<?= $c['progress'] ?>%;background:<?= $c['progress']>=100?'var(--success)':'var(--primary)' ?>"></div></div>
                    <span style="font-size:12px;white-space:nowrap"><?= $c['progress'] ?>%</span>
                </div>
            </td>
            <td><span class="badge <?= getStatusClass($c['status']) ?>"><?= $t[$c['status']] ?? $c['status'] ?></span></td>
            <td>
                <a class="btn btn-sm" href="?page=contracts&id=<?= $c['id'] ?>"><i class="fas fa-eye"></i></a>
                <button class="btn btn-sm" onclick="editContract(<?= $c['id'] ?>)"><i class="fas fa-edit"></i></button>
            </td>
        </tr>
        <?php endforeach; ?>
        <?php if (empty($contracts)): ?><tr><td colspan="9" style="text-align:center;padding:40px;color:var(--text2)"><?= $t['noData'] ?></td></tr><?php endif; ?>
        </tbody>
    </table>
</div>

<!-- Modal -->
<div id="ctrModal" class="modal-bg" onclick="closeModal('ctrModal')">
<div class="modal" onclick="event.stopPropagation()">
    <div class="modal-header"><h3 id="ctrModalTitle"><?= $t['newContract'] ?></h3><button class="btn" onclick="closeModal('ctrModal')"><i class="fas fa-times"></i></button></div>
    <div class="modal-body">
        <input type="hidden" id="ctr_id">
        <div class="form-row">
            <div class="form-group"><label><?= $t['contractName'] ?></label><input id="ctr_name"></div>
            <div class="form-group"><label><?= $t['customer'] ?></label>
                <select id="ctr_customer"><?php foreach($customers as $cu): ?><option value="<?= $cu['id'] ?>"><?= sanitize($cu['name']) ?></option><?php endforeach; ?></select>
            </div>
        </div>
        <div class="form-row">
            <div class="form-group"><label><?= $t['contractType'] ?></label>
                <select id="ctr_type"><?php foreach($serviceOptions as $s): ?><option value="<?= $s ?>"><?= $t[$s] ?? $s ?></option><?php endforeach; ?></select>
            </div>
            <div class="form-group"><label><?= $t['contractAmount'] ?> (IDR)</label><input type="number" id="ctr_amount"></div>
        </div>
        <div class="form-row">
            <div class="form-group"><label><?= $t['signDate'] ?></label><input type="date" id="ctr_sign_date"></div>
            <div class="form-group"><label><?= $t['status'] ?></label>
                <select id="ctr_status"><?php foreach($statusOptions as $s): ?><option value="<?= $s ?>"><?= $t[$s] ?? $s ?></option><?php endforeach; ?></select>
            </div>
        </div>
        <div class="form-row">
            <div class="form-group"><label><?= $t['startDate'] ?></label><input type="date" id="ctr_start_date"></div>
            <div class="form-group"><label><?= $t['endDate'] ?></label><input type="date" id="ctr_end_date"></div>
        </div>
    </div>
    <div class="modal-footer">
        <button class="btn" onclick="closeModal('ctrModal')"><?= $t['cancel'] ?></button>
        <button class="btn btn-primary" onclick="saveContract()"><?= $t['save'] ?></button>
    </div>
</div>
</div>

<script>
const contractsData = <?= json_encode($contracts) ?>;

function resetContractForm() {
    ['ctr_id','ctr_name','ctr_amount','ctr_sign_date','ctr_start_date','ctr_end_date'].forEach(id => document.getElementById(id).value = '');
    document.getElementById('ctr_status').value = 'draft';
    document.getElementById('ctrModalTitle').textContent = '<?= $t['newContract'] ?>';
}

function editContract(id) {
    const c = contractsData.find(x => x.id == id);
    if (!c) return;
    document.getElementById('ctr_id').value = c.id;
    document.getElementById('ctr_name').value = c.name;
    document.getElementById('ctr_customer').value = c.customer_id;
    document.getElementById('ctr_type').value = c.type;
    document.getElementById('ctr_amount').value = c.amount;
    document.getElementById('ctr_sign_date').value = c.sign_date;
    document.getElementById('ctr_start_date').value = c.start_date || '';
    document.getElementById('ctr_end_date').value = c.end_date || '';
    document.getElementById('ctr_status').value = c.status;
    document.getElementById('ctrModalTitle').textContent = '<?= $t['edit'] ?>';
    openModal('ctrModal');
}

function saveContract() {
    const id = document.getElementById('ctr_id').value;
    const data = {
        name: document.getElementById('ctr_name').value,
        customer_id: document.getElementById('ctr_customer').value,
        type: document.getElementById('ctr_type').value,
        amount: document.getElementById('ctr_amount').value || 0,
        sign_date: document.getElementById('ctr_sign_date').value,
        start_date: document.getElementById('ctr_start_date').value,
        end_date: document.getElementById('ctr_end_date').value,
        status: document.getElementById('ctr_status').value,
    };
    if (id) { data.id = id; data.progress = 0; data.notes = ''; }
    apiCall('contracts', id ? 'update' : 'create', data, function(r) { if (r.success) location.reload(); });
}
</script>
<?php endif; ?>
