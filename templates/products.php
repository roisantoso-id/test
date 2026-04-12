<?php
$typeFilter = $_GET['type'] ?? 'all';
$sql = "SELECT * FROM products WHERE 1=1";
$params = [];
if ($typeFilter && $typeFilter !== 'all') { $sql .= " AND type = ?"; $params[] = $typeFilter; }
$sql .= " ORDER BY code ASC";
$stmt = $pdo->prepare($sql); $stmt->execute($params);
$products = $stmt->fetchAll();

$serviceTypes = ['companyRegistration', 'bankAccount', 'taxAccounting', 'visaProcessing', 'productCertification'];
$typeCounts = [];
foreach ($serviceTypes as $st) {
    $typeCounts[$st] = $pdo->prepare("SELECT COUNT(*) FROM products WHERE type = ?");
    $typeCounts[$st]->execute([$st]);
    $typeCounts[$st] = $typeCounts[$st]->fetchColumn();
}
$nameField = 'name_' . $lang;
?>

<div class="page-header">
    <h2><?= $t['products'] ?></h2>
    <div class="header-actions">
        <button class="btn btn-primary" onclick="openModal('productModal')"><i class="fas fa-plus"></i> <?= $t['newProduct'] ?></button>
    </div>
</div>

<!-- Type Filter Cards -->
<div class="stats" style="grid-template-columns:repeat(5,1fr)">
    <?php foreach ($serviceTypes as $st): ?>
    <a href="?page=products&type=<?= $typeFilter===$st?'all':$st ?>" class="stat-card" style="text-decoration:none;color:inherit;cursor:pointer;<?= $typeFilter===$st?'border:2px solid var(--primary)':'' ?>">
        <div class="stat-val" style="font-size:20px"><?= $typeCounts[$st] ?></div>
        <div class="stat-label"><?= $t[$st] ?? $st ?></div>
    </a>
    <?php endforeach; ?>
</div>

<!-- Table -->
<div class="table-wrap">
    <div class="table-toolbar">
        <div class="table-toolbar-left">
            <select class="filter-select" onchange="location.href='?page=products&type='+this.value">
                <option value="all" <?= $typeFilter==='all'?'selected':'' ?>><?= $t['all'] ?></option>
                <?php foreach($serviceTypes as $st): ?><option value="<?= $st ?>" <?= $typeFilter===$st?'selected':'' ?>><?= $t[$st] ?></option><?php endforeach; ?>
            </select>
        </div>
        <div><?= count($products) ?> <?= $t['records'] ?></div>
    </div>
    <table>
        <thead><tr>
            <th><?= $t['productCode'] ?></th><th><?= $t['productName'] ?></th><th><?= $t['serviceType'] ?></th>
            <th><?= $t['price'] ?></th><th><?= $t['unit'] ?></th><th><?= $t['status'] ?></th><th><?= $t['actions'] ?></th>
        </tr></thead>
        <tbody>
        <?php foreach ($products as $p): ?>
        <tr>
            <td><strong><?= sanitize($p['code']) ?></strong></td>
            <td><?= sanitize($p[$nameField] ?? $p['name_zh']) ?></td>
            <td><?= $t[$p['type']] ?? $p['type'] ?></td>
            <td><?= formatCurrency($p['price']) ?></td>
            <td><?= sanitize($p['unit']) ?></td>
            <td><span class="badge <?= getStatusClass($p['status']) ?>"><?= $t[$p['status']] ?? $p['status'] ?></span></td>
            <td>
                <button class="btn btn-sm" onclick="editProduct(<?= $p['id'] ?>)"><i class="fas fa-edit"></i></button>
                <button class="btn btn-sm" onclick="confirmDelete('products',<?= $p['id'] ?>)"><i class="fas fa-trash"></i></button>
            </td>
        </tr>
        <?php endforeach; ?>
        <?php if (empty($products)): ?><tr><td colspan="7" style="text-align:center;padding:40px;color:var(--text2)"><?= $t['noData'] ?></td></tr><?php endif; ?>
        </tbody>
    </table>
</div>

<!-- Modal -->
<div id="productModal" class="modal-bg" onclick="closeModal('productModal')">
<div class="modal" onclick="event.stopPropagation()">
    <div class="modal-header"><h3 id="productModalTitle"><?= $t['newProduct'] ?></h3><button class="btn" onclick="closeModal('productModal')"><i class="fas fa-times"></i></button></div>
    <div class="modal-body">
        <input type="hidden" id="prod_id">
        <div class="form-group"><label><?= $t['productName'] ?> (中文)</label><input id="prod_name_zh"></div>
        <div class="form-group"><label><?= $t['productName'] ?> (English)</label><input id="prod_name_en"></div>
        <div class="form-group"><label><?= $t['productName'] ?> (Bahasa)</label><input id="prod_name_id"></div>
        <div class="form-row">
            <div class="form-group"><label><?= $t['productCode'] ?></label><input id="prod_code"></div>
            <div class="form-group"><label><?= $t['serviceType'] ?></label>
                <select id="prod_type"><?php foreach($serviceTypes as $st): ?><option value="<?= $st ?>"><?= $t[$st] ?></option><?php endforeach; ?></select>
            </div>
        </div>
        <div class="form-row">
            <div class="form-group"><label><?= $t['price'] ?> (IDR)</label><input type="number" id="prod_price"></div>
            <div class="form-group"><label><?= $t['unit'] ?></label><input id="prod_unit" value="IDR"></div>
        </div>
        <div class="form-group"><label><?= $t['status'] ?></label>
            <select id="prod_status"><option value="active"><?= $t['active'] ?></option><option value="inactive"><?= $t['inactive'] ?></option></select>
        </div>
        <div class="form-group"><label><?= $t['description'] ?></label><textarea id="prod_desc"></textarea></div>
    </div>
    <div class="modal-footer">
        <button class="btn" onclick="closeModal('productModal')"><?= $t['cancel'] ?></button>
        <button class="btn btn-primary" onclick="saveProduct()"><?= $t['save'] ?></button>
    </div>
</div>
</div>

<script>
const productsData = <?= json_encode($products) ?>;

function saveProduct() {
    const id = document.getElementById('prod_id').value;
    const data = {
        name_zh: document.getElementById('prod_name_zh').value,
        name_en: document.getElementById('prod_name_en').value,
        name_id: document.getElementById('prod_name_id').value,
        code: document.getElementById('prod_code').value,
        type: document.getElementById('prod_type').value,
        price: document.getElementById('prod_price').value,
        unit: document.getElementById('prod_unit').value,
        status: document.getElementById('prod_status').value,
        description: document.getElementById('prod_desc').value,
    };
    if (id) data.id = id;
    apiCall('products', id ? 'update' : 'create', data, function(r) { if (r.success) location.reload(); });
}

function editProduct(id) {
    const p = productsData.find(x => x.id == id);
    if (!p) return;
    document.getElementById('prod_id').value = p.id;
    document.getElementById('prod_name_zh').value = p.name_zh;
    document.getElementById('prod_name_en').value = p.name_en;
    document.getElementById('prod_name_id').value = p.name_id;
    document.getElementById('prod_code').value = p.code;
    document.getElementById('prod_type').value = p.type;
    document.getElementById('prod_price').value = p.price;
    document.getElementById('prod_unit').value = p.unit;
    document.getElementById('prod_status').value = p.status;
    document.getElementById('prod_desc').value = p.description || '';
    document.getElementById('productModalTitle').textContent = '<?= $t['edit'] ?>';
    openModal('productModal');
}
</script>
