<?php
// Fetch leads
$leads = $pdo->query("SELECT * FROM leads ORDER BY created_at DESC")->fetchAll();

$statuses = [
    'new' => ['color' => '#4285f4', 'label' => $t['new']],
    'contacted' => ['color' => '#34a853', 'label' => $t['contacted']],
    'qualified' => ['color' => '#fbbc04', 'label' => $t['qualified']],
    'proposal' => ['color' => '#ff6d01', 'label' => $t['proposal']],
    'negotiation' => ['color' => '#9334e6', 'label' => $t['negotiation']],
    'won' => ['color' => '#1a73e8', 'label' => $t['won']],
    'lost' => ['color' => '#ea4335', 'label' => $t['lost']],
];
$sourceOptions = ['website','referral','socialMedia','exhibition','coldCall','other'];
$serviceOptions = ['companyRegistration','bankAccount','taxAccounting','visaProcessing','productCertification'];
$statusFilter = $_GET['status'] ?? 'all';
$viewMode = $_GET['view'] ?? 'table';

$filteredLeads = $statusFilter === 'all' ? $leads : array_filter($leads, fn($l) => $l['status'] === $statusFilter);
$filteredLeads = array_values($filteredLeads);
?>

<div class="page-header">
    <h2><?= $t['leads'] ?></h2>
    <div class="header-actions">
        <a href="?page=leads&view=table<?= $statusFilter!=='all'?"&status=$statusFilter":'' ?>" class="btn <?= $viewMode==='table'?'btn-primary':'' ?>"><i class="fas fa-list"></i></a>
        <a href="?page=leads&view=kanban<?= $statusFilter!=='all'?"&status=$statusFilter":'' ?>" class="btn <?= $viewMode==='kanban'?'btn-primary':'' ?>"><i class="fas fa-columns"></i></a>
        <button class="btn btn-primary" onclick="resetLeadForm();openModal('leadModal')"><i class="fas fa-plus"></i> <?= $t['newLead'] ?></button>
    </div>
</div>

<?php if ($viewMode === 'kanban'): ?>
<!-- Kanban View -->
<div class="pipeline">
    <?php foreach ($statuses as $sk => $si): if ($sk === 'lost') continue; $colLeads = array_filter($leads, fn($l) => $l['status'] === $sk); ?>
    <div class="pipe-col">
        <div class="pipe-col-head" style="border-bottom-color:<?= $si['color'] ?>">
            <span><?= $si['label'] ?></span><span class="cnt"><?= count($colLeads) ?></span>
        </div>
        <div class="pipe-cards">
            <?php foreach ($colLeads as $l): ?>
            <div class="pipe-card" onclick="editLead(<?= $l['id'] ?>)">
                <h4><?= sanitize($l['name']) ?></h4>
                <p><?= sanitize($l['contact_person']) ?> · <?= sanitize($l['email']) ?></p>
                <div class="pipe-card-meta">
                    <span><?= sanitize($l['owner']) ?></span>
                    <span class="pipe-card-amt"><?= formatCurrency($l['expected_amount']) ?></span>
                </div>
            </div>
            <?php endforeach; ?>
        </div>
    </div>
    <?php endforeach; ?>
</div>

<?php else: ?>
<!-- Table View -->
<div class="table-wrap">
    <div class="table-toolbar">
        <div class="table-toolbar-left">
            <input class="table-search" placeholder="<?= $t['search'] ?>" id="leadSearch" onkeyup="filterLeadTable()">
            <select class="filter-select" onchange="location.href='?page=leads&view=table&status='+this.value">
                <option value="all" <?= $statusFilter==='all'?'selected':'' ?>><?= $t['all'] ?></option>
                <?php foreach($statuses as $sk=>$si): ?><option value="<?= $sk ?>" <?= $statusFilter===$sk?'selected':'' ?>><?= $si['label'] ?></option><?php endforeach; ?>
            </select>
        </div>
        <div><?= count($filteredLeads) ?> <?= $t['records'] ?></div>
    </div>
    <table>
        <thead><tr>
            <th><?= $t['leadName'] ?></th><th><?= $t['contactPerson'] ?></th><th><?= $t['phone'] ?></th>
            <th><?= $t['leadSource'] ?></th><th><?= $t['serviceType'] ?></th><th><?= $t['expectedAmount'] ?></th>
            <th><?= $t['status'] ?></th><th><?= $t['owner'] ?></th><th><?= $t['actions'] ?></th>
        </tr></thead>
        <tbody id="leadsTableBody">
        <?php foreach ($filteredLeads as $l): ?>
        <tr>
            <td><span class="clickable" onclick="editLead(<?= $l['id'] ?>)"><?= sanitize($l['name']) ?></span></td>
            <td><?= sanitize($l['contact_person']) ?></td>
            <td><?= sanitize($l['phone']) ?></td>
            <td><?= $t[$l['source']] ?? $l['source'] ?></td>
            <td><?= $t[$l['service_type']] ?? $l['service_type'] ?></td>
            <td><?= formatCurrency($l['expected_amount']) ?></td>
            <td><span class="badge <?= getStatusClass($l['status']) ?>"><?= $statuses[$l['status']]['label'] ?? $l['status'] ?></span></td>
            <td><?= sanitize($l['owner']) ?></td>
            <td>
                <button class="btn btn-sm" onclick="editLead(<?= $l['id'] ?>)"><i class="fas fa-edit"></i></button>
                <button class="btn btn-sm" onclick="confirmDelete('leads',<?= $l['id'] ?>)"><i class="fas fa-trash"></i></button>
            </td>
        </tr>
        <?php endforeach; ?>
        <?php if (empty($filteredLeads)): ?><tr><td colspan="9" style="text-align:center;padding:40px;color:var(--text2)"><?= $t['noData'] ?></td></tr><?php endif; ?>
        </tbody>
    </table>
</div>
<?php endif; ?>

<!-- Modal -->
<div id="leadModal" class="modal-bg" onclick="closeModal('leadModal')">
<div class="modal" onclick="event.stopPropagation()">
    <div class="modal-header"><h3 id="leadModalTitle"><?= $t['newLead'] ?></h3><button class="btn" onclick="closeModal('leadModal')"><i class="fas fa-times"></i></button></div>
    <div class="modal-body">
        <input type="hidden" id="lead_id">
        <div class="form-row">
            <div class="form-group"><label><?= $t['leadName'] ?></label><input id="lead_name"></div>
            <div class="form-group"><label><?= $t['contactPerson'] ?></label><input id="lead_contact"></div>
        </div>
        <div class="form-row">
            <div class="form-group"><label><?= $t['email'] ?></label><input type="email" id="lead_email"></div>
            <div class="form-group"><label><?= $t['phone'] ?></label><input id="lead_phone"></div>
        </div>
        <div class="form-row">
            <div class="form-group"><label><?= $t['leadSource'] ?></label>
                <select id="lead_source"><?php foreach($sourceOptions as $s): ?><option value="<?= $s ?>"><?= $t[$s] ?? $s ?></option><?php endforeach; ?></select>
            </div>
            <div class="form-group"><label><?= $t['serviceType'] ?></label>
                <select id="lead_service"><?php foreach($serviceOptions as $s): ?><option value="<?= $s ?>"><?= $t[$s] ?? $s ?></option><?php endforeach; ?></select>
            </div>
        </div>
        <div class="form-row">
            <div class="form-group"><label><?= $t['expectedAmount'] ?> (IDR)</label><input type="number" id="lead_amount"></div>
            <div class="form-group"><label><?= $t['status'] ?></label>
                <select id="lead_status"><?php foreach($statuses as $sk=>$si): ?><option value="<?= $sk ?>"><?= $si['label'] ?></option><?php endforeach; ?></select>
            </div>
        </div>
        <div class="form-group"><label><?= $t['owner'] ?></label>
            <select id="lead_owner"><option>Alice</option><option>Bob</option><option>Carol</option><option>David</option></select>
        </div>
        <div class="form-group"><label><?= $t['notes'] ?></label><textarea id="lead_notes"></textarea></div>
    </div>
    <div class="modal-footer">
        <button class="btn" onclick="closeModal('leadModal')"><?= $t['cancel'] ?></button>
        <button class="btn btn-primary" onclick="saveLead()"><?= $t['save'] ?></button>
    </div>
</div>
</div>

<script>
const leadsData = <?= json_encode($leads) ?>;

function resetLeadForm() {
    ['lead_id','lead_name','lead_contact','lead_email','lead_phone','lead_amount','lead_notes'].forEach(id => document.getElementById(id).value = '');
    document.getElementById('lead_source').value = 'website';
    document.getElementById('lead_service').value = 'companyRegistration';
    document.getElementById('lead_status').value = 'new';
    document.getElementById('lead_owner').value = 'Alice';
    document.getElementById('leadModalTitle').textContent = '<?= $t['newLead'] ?>';
}

function editLead(id) {
    const l = leadsData.find(x => x.id == id);
    if (!l) return;
    document.getElementById('lead_id').value = l.id;
    document.getElementById('lead_name').value = l.name;
    document.getElementById('lead_contact').value = l.contact_person;
    document.getElementById('lead_email').value = l.email;
    document.getElementById('lead_phone').value = l.phone;
    document.getElementById('lead_source').value = l.source;
    document.getElementById('lead_service').value = l.service_type;
    document.getElementById('lead_amount').value = l.expected_amount;
    document.getElementById('lead_status').value = l.status;
    document.getElementById('lead_owner').value = l.owner;
    document.getElementById('lead_notes').value = l.notes || '';
    document.getElementById('leadModalTitle').textContent = '<?= $t['edit'] ?>';
    openModal('leadModal');
}

function saveLead() {
    const id = document.getElementById('lead_id').value;
    const data = {
        name: document.getElementById('lead_name').value,
        contact_person: document.getElementById('lead_contact').value,
        email: document.getElementById('lead_email').value,
        phone: document.getElementById('lead_phone').value,
        source: document.getElementById('lead_source').value,
        service_type: document.getElementById('lead_service').value,
        expected_amount: document.getElementById('lead_amount').value || 0,
        status: document.getElementById('lead_status').value,
        owner: document.getElementById('lead_owner').value,
        notes: document.getElementById('lead_notes').value,
    };
    if (id) data.id = id;
    apiCall('leads', id ? 'update' : 'create', data, function(r) { if (r.success) location.reload(); });
}

function filterLeadTable() {
    const q = document.getElementById('leadSearch').value.toLowerCase();
    document.querySelectorAll('#leadsTableBody tr').forEach(tr => {
        tr.style.display = tr.textContent.toLowerCase().includes(q) ? '' : 'none';
    });
}
</script>
