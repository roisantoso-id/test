<?php
/**
 * BantuCRM API Handler
 * Handles all AJAX CRUD operations
 */
session_start();
require_once __DIR__ . '/../config/database.php';
require_once __DIR__ . '/../includes/helpers.php';

$db = Database::getInstance();
$pdo = $db->getConnection();

$action = $_POST['action'] ?? $_GET['action'] ?? '';
$module = $_POST['module'] ?? $_GET['module'] ?? '';

header('Content-Type: application/json; charset=utf-8');

try {
    switch ($module) {
        case 'leads':
            handleLeads($pdo, $action);
            break;
        case 'customers':
            handleCustomers($pdo, $action);
            break;
        case 'contracts':
            handleContracts($pdo, $action);
            break;
        case 'invoices':
            handleInvoices($pdo, $action);
            break;
        case 'finance':
            handleFinance($pdo, $action);
            break;
        case 'products':
            handleProducts($pdo, $action);
            break;
        case 'dashboard':
            handleDashboard($pdo, $action);
            break;
        case 'auth':
            handleAuth($pdo, $action);
            break;
        default:
            jsonResponse(['error' => 'Invalid module'], 400);
    }
} catch (Exception $e) {
    jsonResponse(['error' => $e->getMessage()], 500);
}

// ==================== LEADS ====================
function handleLeads($pdo, $action) {
    switch ($action) {
        case 'list':
            $status = $_GET['status'] ?? '';
            $search = $_GET['search'] ?? '';
            $sql = "SELECT * FROM leads WHERE 1=1";
            $params = [];
            if ($status && $status !== 'all') {
                $sql .= " AND status = ?";
                $params[] = $status;
            }
            if ($search) {
                $sql .= " AND (name LIKE ? OR contact_person LIKE ? OR email LIKE ?)";
                $params[] = "%$search%";
                $params[] = "%$search%";
                $params[] = "%$search%";
            }
            $sql .= " ORDER BY created_at DESC";
            $stmt = $pdo->prepare($sql);
            $stmt->execute($params);
            jsonResponse(['data' => $stmt->fetchAll()]);
            break;

        case 'get':
            $id = $_GET['id'] ?? 0;
            $stmt = $pdo->prepare("SELECT * FROM leads WHERE id = ?");
            $stmt->execute([$id]);
            jsonResponse(['data' => $stmt->fetch()]);
            break;

        case 'create':
            $stmt = $pdo->prepare("INSERT INTO leads (name, contact_person, email, phone, source, status, expected_amount, service_type, owner, notes) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)");
            $stmt->execute([
                $_POST['name'], $_POST['contact_person'], $_POST['email'], $_POST['phone'],
                $_POST['source'], $_POST['status'] ?? 'new', $_POST['expected_amount'] ?? 0,
                $_POST['service_type'], $_POST['owner'], $_POST['notes'] ?? ''
            ]);
            jsonResponse(['success' => true, 'id' => $pdo->lastInsertId()]);
            break;

        case 'update':
            $stmt = $pdo->prepare("UPDATE leads SET name=?, contact_person=?, email=?, phone=?, source=?, status=?, expected_amount=?, service_type=?, owner=?, notes=?, updated_at=CURRENT_TIMESTAMP WHERE id=?");
            $stmt->execute([
                $_POST['name'], $_POST['contact_person'], $_POST['email'], $_POST['phone'],
                $_POST['source'], $_POST['status'], $_POST['expected_amount'] ?? 0,
                $_POST['service_type'], $_POST['owner'], $_POST['notes'] ?? '', $_POST['id']
            ]);
            jsonResponse(['success' => true]);
            break;

        case 'delete':
            $stmt = $pdo->prepare("DELETE FROM leads WHERE id = ?");
            $stmt->execute([$_POST['id']]);
            jsonResponse(['success' => true]);
            break;

        case 'convert':
            // Convert lead to customer
            $id = $_POST['id'];
            $lead = $pdo->prepare("SELECT * FROM leads WHERE id = ?");
            $lead->execute([$id]);
            $l = $lead->fetch();
            if ($l) {
                $stmt = $pdo->prepare("INSERT INTO customers (name, contact_person, email, phone, type, notes) VALUES (?, ?, ?, ?, 'corporate', ?)");
                $stmt->execute([$l['name'], $l['contact_person'], $l['email'], $l['phone'], $l['notes']]);
                $customerId = $pdo->lastInsertId();
                $pdo->prepare("UPDATE leads SET status='won', customer_id=? WHERE id=?")->execute([$customerId, $id]);
                jsonResponse(['success' => true, 'customer_id' => $customerId]);
            }
            break;

        default:
            jsonResponse(['error' => 'Invalid action'], 400);
    }
}

// ==================== CUSTOMERS ====================
function handleCustomers($pdo, $action) {
    switch ($action) {
        case 'list':
            $search = $_GET['search'] ?? '';
            $sql = "SELECT * FROM customers WHERE 1=1";
            $params = [];
            if ($search) {
                $sql .= " AND (name LIKE ? OR contact_person LIKE ? OR email LIKE ?)";
                $params[] = "%$search%";
                $params[] = "%$search%";
                $params[] = "%$search%";
            }
            $sql .= " ORDER BY created_at DESC";
            $stmt = $pdo->prepare($sql);
            $stmt->execute($params);
            jsonResponse(['data' => $stmt->fetchAll()]);
            break;

        case 'get':
            $id = $_GET['id'] ?? 0;
            $customer = $pdo->prepare("SELECT * FROM customers WHERE id = ?");
            $customer->execute([$id]);
            $c = $customer->fetch();
            // Get related contracts
            $contracts = $pdo->prepare("SELECT * FROM contracts WHERE customer_id = ? ORDER BY sign_date DESC");
            $contracts->execute([$id]);
            // Get related invoices
            $invoices = $pdo->prepare("SELECT * FROM invoices WHERE customer_id = ? ORDER BY invoice_date DESC");
            $invoices->execute([$id]);
            jsonResponse(['data' => $c, 'contracts' => $contracts->fetchAll(), 'invoices' => $invoices->fetchAll()]);
            break;

        case 'create':
            $stmt = $pdo->prepare("INSERT INTO customers (name, contact_person, email, phone, type, industry, country, address, notes) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)");
            $stmt->execute([
                $_POST['name'], $_POST['contact_person'], $_POST['email'], $_POST['phone'],
                $_POST['type'] ?? 'corporate', $_POST['industry'] ?? '', $_POST['country'] ?? '',
                $_POST['address'] ?? '', $_POST['notes'] ?? ''
            ]);
            jsonResponse(['success' => true, 'id' => $pdo->lastInsertId()]);
            break;

        case 'update':
            $stmt = $pdo->prepare("UPDATE customers SET name=?, contact_person=?, email=?, phone=?, type=?, industry=?, country=?, address=?, notes=?, updated_at=CURRENT_TIMESTAMP WHERE id=?");
            $stmt->execute([
                $_POST['name'], $_POST['contact_person'], $_POST['email'], $_POST['phone'],
                $_POST['type'], $_POST['industry'] ?? '', $_POST['country'] ?? '',
                $_POST['address'] ?? '', $_POST['notes'] ?? '', $_POST['id']
            ]);
            jsonResponse(['success' => true]);
            break;

        case 'delete':
            $stmt = $pdo->prepare("DELETE FROM customers WHERE id = ?");
            $stmt->execute([$_POST['id']]);
            jsonResponse(['success' => true]);
            break;

        default:
            jsonResponse(['error' => 'Invalid action'], 400);
    }
}

// ==================== CONTRACTS ====================
function handleContracts($pdo, $action) {
    switch ($action) {
        case 'list':
            $status = $_GET['status'] ?? '';
            $sql = "SELECT c.*, cu.name as customer_name FROM contracts c LEFT JOIN customers cu ON c.customer_id = cu.id WHERE 1=1";
            $params = [];
            if ($status && $status !== 'all') {
                $sql .= " AND c.status = ?";
                $params[] = $status;
            }
            $sql .= " ORDER BY c.sign_date DESC";
            $stmt = $pdo->prepare($sql);
            $stmt->execute($params);
            jsonResponse(['data' => $stmt->fetchAll()]);
            break;

        case 'get':
            $id = $_GET['id'] ?? 0;
            $stmt = $pdo->prepare("SELECT c.*, cu.name as customer_name FROM contracts c LEFT JOIN customers cu ON c.customer_id = cu.id WHERE c.id = ?");
            $stmt->execute([$id]);
            $contract = $stmt->fetch();
            $invoices = $pdo->prepare("SELECT * FROM invoices WHERE contract_id = ? ORDER BY invoice_date DESC");
            $invoices->execute([$id]);
            jsonResponse(['data' => $contract, 'invoices' => $invoices->fetchAll()]);
            break;

        case 'create':
            $no = generateNo('CTR', $pdo, 'contracts', 'contract_no');
            $type = $_POST['type'];
            $stepsMap = [
                'companyRegistration' => '["资料收集","公证文件","政府审批","NIB注册","完成交付"]',
                'bankAccount' => '["公司文件准备","银行预约","开户申请","账户激活"]',
                'taxAccounting' => '["系统对接","月度记账","季度报税","年度审计"]',
                'visaProcessing' => '["RPTKA申请","IMTA审批","Telex Visa","KITAS办理","完成"]',
                'productCertification' => '["样品送检","文件审查","现场审核","证书颁发"]',
            ];
            $steps = $stepsMap[$type] ?? '["开始","进行中","完成"]';
            $stmt = $pdo->prepare("INSERT INTO contracts (contract_no, name, customer_id, type, amount, sign_date, start_date, end_date, status, progress, steps) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?)");
            $stmt->execute([
                $no, $_POST['name'], $_POST['customer_id'], $type,
                $_POST['amount'] ?? 0, $_POST['sign_date'], $_POST['start_date'] ?? '',
                $_POST['end_date'] ?? '', $_POST['status'] ?? 'draft', $steps
            ]);
            jsonResponse(['success' => true, 'id' => $pdo->lastInsertId(), 'contract_no' => $no]);
            break;

        case 'update':
            $stmt = $pdo->prepare("UPDATE contracts SET name=?, customer_id=?, type=?, amount=?, sign_date=?, start_date=?, end_date=?, status=?, progress=?, notes=?, updated_at=CURRENT_TIMESTAMP WHERE id=?");
            $stmt->execute([
                $_POST['name'], $_POST['customer_id'], $_POST['type'],
                $_POST['amount'] ?? 0, $_POST['sign_date'], $_POST['start_date'] ?? '',
                $_POST['end_date'] ?? '', $_POST['status'], $_POST['progress'] ?? 0,
                $_POST['notes'] ?? '', $_POST['id']
            ]);
            jsonResponse(['success' => true]);
            break;

        case 'updateProgress':
            $stmt = $pdo->prepare("UPDATE contracts SET progress=?, updated_at=CURRENT_TIMESTAMP WHERE id=?");
            $stmt->execute([$_POST['progress'], $_POST['id']]);
            // Auto-update status based on progress
            $progress = (int)$_POST['progress'];
            if ($progress >= 100) {
                $pdo->prepare("UPDATE contracts SET status='completed' WHERE id=?")->execute([$_POST['id']]);
            } elseif ($progress > 0) {
                $pdo->prepare("UPDATE contracts SET status='executing' WHERE id=? AND status='signed'")->execute([$_POST['id']]);
            }
            jsonResponse(['success' => true]);
            break;

        case 'delete':
            $stmt = $pdo->prepare("DELETE FROM contracts WHERE id = ?");
            $stmt->execute([$_POST['id']]);
            jsonResponse(['success' => true]);
            break;

        default:
            jsonResponse(['error' => 'Invalid action'], 400);
    }
}

// ==================== INVOICES ====================
function handleInvoices($pdo, $action) {
    switch ($action) {
        case 'list':
            $status = $_GET['status'] ?? '';
            $sql = "SELECT i.*, cu.name as customer_name, c.contract_no FROM invoices i LEFT JOIN customers cu ON i.customer_id = cu.id LEFT JOIN contracts c ON i.contract_id = c.id WHERE 1=1";
            $params = [];
            if ($status && $status !== 'all') {
                $sql .= " AND i.status = ?";
                $params[] = $status;
            }
            $sql .= " ORDER BY i.invoice_date DESC";
            $stmt = $pdo->prepare($sql);
            $stmt->execute($params);
            jsonResponse(['data' => $stmt->fetchAll()]);
            break;

        case 'create':
            $no = generateNo('INV', $pdo, 'invoices', 'invoice_no');
            $stmt = $pdo->prepare("INSERT INTO invoices (invoice_no, contract_id, customer_id, amount, invoice_date, due_date, status, description) VALUES (?, ?, ?, ?, ?, ?, ?, ?)");
            $stmt->execute([
                $no, $_POST['contract_id'] ?: null, $_POST['customer_id'],
                $_POST['amount'] ?? 0, $_POST['invoice_date'], $_POST['due_date'],
                $_POST['status'] ?? 'unpaid', $_POST['description'] ?? ''
            ]);
            jsonResponse(['success' => true, 'id' => $pdo->lastInsertId(), 'invoice_no' => $no]);
            break;

        case 'update':
            $stmt = $pdo->prepare("UPDATE invoices SET contract_id=?, customer_id=?, amount=?, invoice_date=?, due_date=?, status=?, description=?, updated_at=CURRENT_TIMESTAMP WHERE id=?");
            $stmt->execute([
                $_POST['contract_id'] ?: null, $_POST['customer_id'],
                $_POST['amount'] ?? 0, $_POST['invoice_date'], $_POST['due_date'],
                $_POST['status'], $_POST['description'] ?? '', $_POST['id']
            ]);
            jsonResponse(['success' => true]);
            break;

        case 'markPaid':
            $stmt = $pdo->prepare("UPDATE invoices SET status='paid', updated_at=CURRENT_TIMESTAMP WHERE id=?");
            $stmt->execute([$_POST['id']]);
            // Also add finance record
            $inv = $pdo->prepare("SELECT * FROM invoices WHERE id=?")->fetch(PDO::FETCH_ASSOC);
            if ($inv) {
                // Fetch the invoice again with the correct method
                $invStmt = $pdo->prepare("SELECT * FROM invoices WHERE id=?");
                $invStmt->execute([$_POST['id']]);
                $inv = $invStmt->fetch();
                $pdo->prepare("INSERT INTO finance (type, category, amount, record_date, description, contract_id) VALUES ('income', '服务收入', ?, ?, ?, ?)")
                    ->execute([$inv['amount'], date('Y-m-d'), '发票收款: ' . $inv['invoice_no'], $inv['contract_id']]);
            }
            jsonResponse(['success' => true]);
            break;

        case 'delete':
            $stmt = $pdo->prepare("DELETE FROM invoices WHERE id = ?");
            $stmt->execute([$_POST['id']]);
            jsonResponse(['success' => true]);
            break;

        default:
            jsonResponse(['error' => 'Invalid action'], 400);
    }
}

// ==================== FINANCE ====================
function handleFinance($pdo, $action) {
    switch ($action) {
        case 'list':
            $type = $_GET['type'] ?? '';
            $sql = "SELECT f.*, c.contract_no FROM finance f LEFT JOIN contracts c ON f.contract_id = c.id WHERE 1=1";
            $params = [];
            if ($type && $type !== 'all') {
                $sql .= " AND f.type = ?";
                $params[] = $type;
            }
            $sql .= " ORDER BY f.record_date DESC";
            $stmt = $pdo->prepare($sql);
            $stmt->execute($params);
            jsonResponse(['data' => $stmt->fetchAll()]);
            break;

        case 'summary':
            $income = $pdo->query("SELECT COALESCE(SUM(amount),0) FROM finance WHERE type='income'")->fetchColumn();
            $expense = $pdo->query("SELECT COALESCE(SUM(amount),0) FROM finance WHERE type='expense'")->fetchColumn();
            $incomeByCategory = $pdo->query("SELECT category, SUM(amount) as total FROM finance WHERE type='income' GROUP BY category ORDER BY total DESC")->fetchAll();
            $expenseByCategory = $pdo->query("SELECT category, SUM(amount) as total FROM finance WHERE type='expense' GROUP BY category ORDER BY total DESC")->fetchAll();
            jsonResponse([
                'income' => $income,
                'expense' => $expense,
                'net_profit' => $income - $expense,
                'income_by_category' => $incomeByCategory,
                'expense_by_category' => $expenseByCategory,
            ]);
            break;

        case 'create':
            $stmt = $pdo->prepare("INSERT INTO finance (type, category, amount, record_date, description, contract_id) VALUES (?, ?, ?, ?, ?, ?)");
            $stmt->execute([
                $_POST['type'], $_POST['category'], $_POST['amount'] ?? 0,
                $_POST['record_date'], $_POST['description'] ?? '', $_POST['contract_id'] ?: null
            ]);
            jsonResponse(['success' => true, 'id' => $pdo->lastInsertId()]);
            break;

        case 'delete':
            $stmt = $pdo->prepare("DELETE FROM finance WHERE id = ?");
            $stmt->execute([$_POST['id']]);
            jsonResponse(['success' => true]);
            break;

        default:
            jsonResponse(['error' => 'Invalid action'], 400);
    }
}

// ==================== PRODUCTS ====================
function handleProducts($pdo, $action) {
    switch ($action) {
        case 'list':
            $type = $_GET['type'] ?? '';
            $sql = "SELECT * FROM products WHERE 1=1";
            $params = [];
            if ($type && $type !== 'all') {
                $sql .= " AND type = ?";
                $params[] = $type;
            }
            $sql .= " ORDER BY code ASC";
            $stmt = $pdo->prepare($sql);
            $stmt->execute($params);
            jsonResponse(['data' => $stmt->fetchAll()]);
            break;

        case 'create':
            $stmt = $pdo->prepare("INSERT INTO products (code, name_zh, name_en, name_id, type, price, unit, status, description) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)");
            $stmt->execute([
                $_POST['code'], $_POST['name_zh'], $_POST['name_en'], $_POST['name_id'],
                $_POST['type'], $_POST['price'] ?? 0, $_POST['unit'] ?? 'IDR',
                $_POST['status'] ?? 'active', $_POST['description'] ?? ''
            ]);
            jsonResponse(['success' => true, 'id' => $pdo->lastInsertId()]);
            break;

        case 'update':
            $stmt = $pdo->prepare("UPDATE products SET code=?, name_zh=?, name_en=?, name_id=?, type=?, price=?, unit=?, status=?, description=?, updated_at=CURRENT_TIMESTAMP WHERE id=?");
            $stmt->execute([
                $_POST['code'], $_POST['name_zh'], $_POST['name_en'], $_POST['name_id'],
                $_POST['type'], $_POST['price'] ?? 0, $_POST['unit'] ?? 'IDR',
                $_POST['status'], $_POST['description'] ?? '', $_POST['id']
            ]);
            jsonResponse(['success' => true]);
            break;

        case 'delete':
            $stmt = $pdo->prepare("DELETE FROM products WHERE id = ?");
            $stmt->execute([$_POST['id']]);
            jsonResponse(['success' => true]);
            break;

        default:
            jsonResponse(['error' => 'Invalid action'], 400);
    }
}

// ==================== DASHBOARD ====================
function handleDashboard($pdo, $action) {
    $totalCustomers = $pdo->query("SELECT COUNT(*) FROM customers")->fetchColumn();
    $totalLeads = $pdo->query("SELECT COUNT(*) FROM leads")->fetchColumn();
    $activeContracts = $pdo->query("SELECT COUNT(*) FROM contracts WHERE status='executing'")->fetchColumn();
    $totalIncome = $pdo->query("SELECT COALESCE(SUM(amount),0) FROM finance WHERE type='income'")->fetchColumn();
    $pendingInvoices = $pdo->query("SELECT COUNT(*) FROM invoices WHERE status IN ('unpaid','overdue')")->fetchColumn();
    $pendingAmount = $pdo->query("SELECT COALESCE(SUM(amount),0) FROM invoices WHERE status IN ('unpaid','overdue')")->fetchColumn();
    $wonLeads = $pdo->query("SELECT COUNT(*) FROM leads WHERE status='won'")->fetchColumn();
    $conversionRate = $totalLeads > 0 ? round($wonLeads / $totalLeads * 100) : 0;

    // Lead pipeline
    $pipeline = $pdo->query("SELECT status, COUNT(*) as count, COALESCE(SUM(expected_amount),0) as amount FROM leads GROUP BY status")->fetchAll();

    // Leads by source
    $leadsBySource = $pdo->query("SELECT source, COUNT(*) as count FROM leads GROUP BY source")->fetchAll();

    // Recent activities
    $activities = $pdo->query("SELECT * FROM activities ORDER BY created_at DESC LIMIT 8")->fetchAll();

    // Revenue by service type
    $revenueByService = $pdo->query("SELECT c.type, COALESCE(SUM(c.amount),0) as total FROM contracts c WHERE c.status IN ('executing','completed') GROUP BY c.type")->fetchAll();

    jsonResponse([
        'totalCustomers' => $totalCustomers,
        'totalLeads' => $totalLeads,
        'activeContracts' => $activeContracts,
        'totalIncome' => $totalIncome,
        'pendingInvoices' => $pendingInvoices,
        'pendingAmount' => $pendingAmount,
        'conversionRate' => $conversionRate,
        'pipeline' => $pipeline,
        'leadsBySource' => $leadsBySource,
        'activities' => $activities,
        'revenueByService' => $revenueByService,
    ]);
}

// ==================== AUTH ====================
function handleAuth($pdo, $action) {
    switch ($action) {
        case 'login':
            $username = $_POST['username'] ?? '';
            $password = $_POST['password'] ?? '';
            $stmt = $pdo->prepare("SELECT * FROM users WHERE username = ?");
            $stmt->execute([$username]);
            $user = $stmt->fetch();
            if ($user && password_verify($password, $user['password'])) {
                $_SESSION['user_id'] = $user['id'];
                $_SESSION['user_name'] = $user['name'];
                $_SESSION['user_role'] = $user['role'];
                jsonResponse(['success' => true, 'user' => ['name' => $user['name'], 'role' => $user['role']]]);
            } else {
                jsonResponse(['success' => false, 'error' => 'Invalid credentials'], 401);
            }
            break;

        case 'logout':
            session_destroy();
            jsonResponse(['success' => true]);
            break;

        case 'setLang':
            $_SESSION['lang'] = $_POST['lang'] ?? 'zh';
            jsonResponse(['success' => true]);
            break;

        default:
            jsonResponse(['error' => 'Invalid action'], 400);
    }
}
