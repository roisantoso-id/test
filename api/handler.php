<?php
/**
 * BantuCRM REST API Handler
 * JWT-based authentication for Ant Design Pro frontend
 */

// CORS headers
header('Access-Control-Allow-Origin: *');
header('Access-Control-Allow-Methods: GET, POST, OPTIONS, PUT, DELETE');
header('Access-Control-Allow-Headers: Content-Type, Authorization, X-Requested-With');
header('Content-Type: application/json; charset=utf-8');

// Handle preflight
if ($_SERVER['REQUEST_METHOD'] === 'OPTIONS') {
    http_response_code(204);
    exit;
}

require_once __DIR__ . '/../config/database.php';

// Ensure data directory exists
$dataDir = __DIR__ . '/../data';
if (!is_dir($dataDir)) {
    mkdir($dataDir, 0755, true);
}

$db = Database::getInstance();
$db->initialize();
$pdo = $db->getConnection();

$action = $_GET['action'] ?? '';
$method = $_SERVER['REQUEST_METHOD'];

// Read JSON body for POST requests
$input = [];
if ($method === 'POST') {
    $raw = file_get_contents('php://input');
    if ($raw) {
        $input = json_decode($raw, true) ?: [];
    }
}

// ==================== HELPERS ====================

function jsonResponse($data, $code = 200) {
    http_response_code($code);
    echo json_encode($data, JSON_UNESCAPED_UNICODE);
    exit;
}

function generateToken($userId) {
    $payload = [
        'user_id' => $userId,
        'exp' => time() + 86400, // 24 hours
        'iat' => time(),
    ];
    return base64_encode(json_encode($payload));
}

function verifyToken() {
    $header = $_SERVER['HTTP_AUTHORIZATION'] ?? '';
    if (!preg_match('/^Bearer\s+(.+)$/i', $header, $matches)) {
        return null;
    }
    $token = $matches[1];
    $payload = json_decode(base64_decode($token), true);
    if (!$payload || !isset($payload['user_id']) || !isset($payload['exp'])) {
        return null;
    }
    if ($payload['exp'] < time()) {
        return null;
    }
    return $payload['user_id'];
}

function generateNo($prefix, $pdo, $table, $field) {
    $year = date('Y');
    $result = $pdo->query("SELECT MAX($field) as max_no FROM $table WHERE $field LIKE '{$prefix}-{$year}-%'")->fetch();
    if ($result && $result['max_no']) {
        $num = intval(substr($result['max_no'], -3)) + 1;
    } else {
        $num = 1;
    }
    return $prefix . '-' . $year . '-' . str_pad($num, 3, '0', STR_PAD_LEFT);
}

// ==================== AUTH CHECK ====================

// Public endpoints
$publicActions = ['login'];

if (!in_array($action, $publicActions)) {
    $userId = verifyToken();
    if (!$userId) {
        jsonResponse(['success' => false, 'errorMessage' => 'Unauthorized', 'errorCode' => 401], 401);
    }
}

// ==================== ROUTING ====================

try {
    switch ($action) {
        // --- Auth ---
        case 'login':
            handleLogin($pdo, $input);
            break;
        case 'currentUser':
            handleCurrentUser($pdo);
            break;

        // --- Dashboard ---
        case 'getDashboard':
            handleGetDashboard($pdo);
            break;

        // --- Leads ---
        case 'getLeads':
            handleGetLeads($pdo);
            break;
        case 'createLead':
            handleCreateLead($pdo, $input);
            break;
        case 'updateLead':
            handleUpdateLead($pdo, $input);
            break;
        case 'deleteLead':
            handleDeleteLead($pdo, $input);
            break;

        // --- Contracts ---
        case 'getContracts':
            handleGetContracts($pdo);
            break;
        case 'createContract':
            handleCreateContract($pdo, $input);
            break;
        case 'updateContract':
            handleUpdateContract($pdo, $input);
            break;

        // --- Products ---
        case 'getProducts':
            handleGetProducts($pdo);
            break;
        case 'createProduct':
            handleCreateProduct($pdo, $input);
            break;
        case 'updateProduct':
            handleUpdateProduct($pdo, $input);
            break;

        default:
            jsonResponse(['success' => false, 'errorMessage' => 'Invalid action'], 400);
    }
} catch (Exception $e) {
    jsonResponse(['success' => false, 'errorMessage' => $e->getMessage()], 500);
}

// ==================== AUTH ====================

function handleLogin($pdo, $input) {
    $username = $input['username'] ?? '';
    $password = $input['password'] ?? '';

    if (!$username || !$password) {
        jsonResponse(['success' => false, 'errorMessage' => 'Username and password are required'], 400);
    }

    $stmt = $pdo->prepare("SELECT * FROM users WHERE username = ?");
    $stmt->execute([$username]);
    $user = $stmt->fetch();

    if ($user && password_verify($password, $user['password'])) {
        $token = generateToken($user['id']);
        jsonResponse([
            'success' => true,
            'token' => $token,
            'user' => [
                'id' => (int)$user['id'],
                'username' => $user['username'],
                'name' => $user['name'],
                'role' => $user['role'],
                'email' => $user['email'],
            ],
        ]);
    } else {
        jsonResponse(['success' => false, 'errorMessage' => 'Invalid username or password'], 401);
    }
}

function handleCurrentUser($pdo) {
    $userId = verifyToken();
    $stmt = $pdo->prepare("SELECT id, username, name, role, email, lang FROM users WHERE id = ?");
    $stmt->execute([$userId]);
    $user = $stmt->fetch();

    if ($user) {
        $user['id'] = (int)$user['id'];
        jsonResponse(['success' => true, 'data' => $user]);
    } else {
        jsonResponse(['success' => false, 'errorMessage' => 'User not found'], 404);
    }
}

// ==================== DASHBOARD ====================

function handleGetDashboard($pdo) {
    $leadCount = (int)$pdo->query("SELECT COUNT(*) FROM leads")->fetchColumn();
    $contractCount = (int)$pdo->query("SELECT COUNT(*) FROM contracts")->fetchColumn();
    $customerCount = (int)$pdo->query("SELECT COUNT(*) FROM customers")->fetchColumn();
    $totalRevenue = (float)$pdo->query("SELECT COALESCE(SUM(amount), 0) FROM finance WHERE type='income'")->fetchColumn();

    // Recent leads (last 5)
    $recentLeads = $pdo->query("SELECT * FROM leads ORDER BY created_at DESC LIMIT 5")->fetchAll();

    // Recent activities (last 10)
    $recentActivities = $pdo->query("SELECT * FROM activities ORDER BY created_at DESC LIMIT 10")->fetchAll();

    jsonResponse([
        'success' => true,
        'data' => [
            'leadCount' => $leadCount,
            'contractCount' => $contractCount,
            'customerCount' => $customerCount,
            'totalRevenue' => $totalRevenue,
            'recentLeads' => $recentLeads,
            'recentActivities' => $recentActivities,
        ],
    ]);
}

// ==================== LEADS ====================

function handleGetLeads($pdo) {
    $current = max(1, (int)($_GET['current'] ?? 1));
    $pageSize = max(1, min(100, (int)($_GET['pageSize'] ?? 10)));
    $offset = ($current - 1) * $pageSize;

    $where = "WHERE 1=1";
    $params = [];

    if (!empty($_GET['name'])) {
        $where .= " AND (name LIKE ? OR contact_person LIKE ?)";
        $params[] = '%' . $_GET['name'] . '%';
        $params[] = '%' . $_GET['name'] . '%';
    }
    if (!empty($_GET['status'])) {
        $where .= " AND status = ?";
        $params[] = $_GET['status'];
    }
    if (!empty($_GET['source'])) {
        $where .= " AND source = ?";
        $params[] = $_GET['source'];
    }

    // Count total
    $countStmt = $pdo->prepare("SELECT COUNT(*) FROM leads $where");
    $countStmt->execute($params);
    $total = (int)$countStmt->fetchColumn();

    // Fetch page
    $sql = "SELECT * FROM leads $where ORDER BY created_at DESC LIMIT $pageSize OFFSET $offset";
    $stmt = $pdo->prepare($sql);
    $stmt->execute($params);
    $data = $stmt->fetchAll();

    jsonResponse(['success' => true, 'data' => $data, 'total' => $total]);
}

function handleCreateLead($pdo, $input) {
    $stmt = $pdo->prepare("INSERT INTO leads (name, contact_person, email, phone, source, status, expected_amount, service_type, owner, notes) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)");
    $stmt->execute([
        $input['name'] ?? '',
        $input['contact_person'] ?? '',
        $input['email'] ?? '',
        $input['phone'] ?? '',
        $input['source'] ?? 'website',
        $input['status'] ?? 'new',
        $input['expected_amount'] ?? 0,
        $input['service_type'] ?? '',
        $input['owner'] ?? '',
        $input['notes'] ?? '',
    ]);
    jsonResponse(['success' => true, 'id' => (int)$pdo->lastInsertId()]);
}

function handleUpdateLead($pdo, $input) {
    $id = $input['id'] ?? 0;
    if (!$id) {
        jsonResponse(['success' => false, 'errorMessage' => 'ID is required'], 400);
    }
    $stmt = $pdo->prepare("UPDATE leads SET name=?, contact_person=?, email=?, phone=?, source=?, status=?, expected_amount=?, service_type=?, owner=?, notes=?, updated_at=CURRENT_TIMESTAMP WHERE id=?");
    $stmt->execute([
        $input['name'] ?? '',
        $input['contact_person'] ?? '',
        $input['email'] ?? '',
        $input['phone'] ?? '',
        $input['source'] ?? '',
        $input['status'] ?? '',
        $input['expected_amount'] ?? 0,
        $input['service_type'] ?? '',
        $input['owner'] ?? '',
        $input['notes'] ?? '',
        $id,
    ]);
    jsonResponse(['success' => true]);
}

function handleDeleteLead($pdo, $input) {
    $id = $input['id'] ?? 0;
    if (!$id) {
        jsonResponse(['success' => false, 'errorMessage' => 'ID is required'], 400);
    }
    $stmt = $pdo->prepare("DELETE FROM leads WHERE id = ?");
    $stmt->execute([$id]);
    jsonResponse(['success' => true]);
}

// ==================== CONTRACTS ====================

function handleGetContracts($pdo) {
    $current = max(1, (int)($_GET['current'] ?? 1));
    $pageSize = max(1, min(100, (int)($_GET['pageSize'] ?? 10)));
    $offset = ($current - 1) * $pageSize;

    $where = "WHERE 1=1";
    $params = [];

    if (!empty($_GET['name'])) {
        $where .= " AND (c.name LIKE ? OR c.contract_no LIKE ?)";
        $params[] = '%' . $_GET['name'] . '%';
        $params[] = '%' . $_GET['name'] . '%';
    }
    if (!empty($_GET['status'])) {
        $where .= " AND c.status = ?";
        $params[] = $_GET['status'];
    }
    if (!empty($_GET['type'])) {
        $where .= " AND c.type = ?";
        $params[] = $_GET['type'];
    }

    // Count total
    $countStmt = $pdo->prepare("SELECT COUNT(*) FROM contracts c LEFT JOIN customers cu ON c.customer_id = cu.id $where");
    $countStmt->execute($params);
    $total = (int)$countStmt->fetchColumn();

    // Fetch page
    $sql = "SELECT c.*, cu.name as customer_name FROM contracts c LEFT JOIN customers cu ON c.customer_id = cu.id $where ORDER BY c.sign_date DESC LIMIT $pageSize OFFSET $offset";
    $stmt = $pdo->prepare($sql);
    $stmt->execute($params);
    $data = $stmt->fetchAll();

    jsonResponse(['success' => true, 'data' => $data, 'total' => $total]);
}

function handleCreateContract($pdo, $input) {
    $no = generateNo('CTR', $pdo, 'contracts', 'contract_no');
    $type = $input['type'] ?? '';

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
        $no,
        $input['name'] ?? '',
        $input['customer_id'] ?? 0,
        $type,
        $input['amount'] ?? 0,
        $input['sign_date'] ?? '',
        $input['start_date'] ?? '',
        $input['end_date'] ?? '',
        $input['status'] ?? 'draft',
        $steps,
    ]);
    jsonResponse(['success' => true, 'id' => (int)$pdo->lastInsertId(), 'contract_no' => $no]);
}

function handleUpdateContract($pdo, $input) {
    $id = $input['id'] ?? 0;
    if (!$id) {
        jsonResponse(['success' => false, 'errorMessage' => 'ID is required'], 400);
    }
    $stmt = $pdo->prepare("UPDATE contracts SET name=?, customer_id=?, type=?, amount=?, sign_date=?, start_date=?, end_date=?, status=?, progress=?, notes=?, updated_at=CURRENT_TIMESTAMP WHERE id=?");
    $stmt->execute([
        $input['name'] ?? '',
        $input['customer_id'] ?? 0,
        $input['type'] ?? '',
        $input['amount'] ?? 0,
        $input['sign_date'] ?? '',
        $input['start_date'] ?? '',
        $input['end_date'] ?? '',
        $input['status'] ?? '',
        $input['progress'] ?? 0,
        $input['notes'] ?? '',
        $id,
    ]);
    jsonResponse(['success' => true]);
}

// ==================== PRODUCTS ====================

function handleGetProducts($pdo) {
    $current = max(1, (int)($_GET['current'] ?? 1));
    $pageSize = max(1, min(100, (int)($_GET['pageSize'] ?? 10)));
    $offset = ($current - 1) * $pageSize;

    $where = "WHERE 1=1";
    $params = [];

    if (!empty($_GET['name'])) {
        $where .= " AND (name_zh LIKE ? OR name_en LIKE ? OR name_id LIKE ? OR code LIKE ?)";
        $params[] = '%' . $_GET['name'] . '%';
        $params[] = '%' . $_GET['name'] . '%';
        $params[] = '%' . $_GET['name'] . '%';
        $params[] = '%' . $_GET['name'] . '%';
    }
    if (!empty($_GET['category'])) {
        $where .= " AND category = ?";
        $params[] = $_GET['category'];
    }
    if (!empty($_GET['type'])) {
        $where .= " AND type = ?";
        $params[] = $_GET['type'];
    }

    // Count total
    $countStmt = $pdo->prepare("SELECT COUNT(*) FROM products $where");
    $countStmt->execute($params);
    $total = (int)$countStmt->fetchColumn();

    // Fetch page
    $sql = "SELECT * FROM products $where ORDER BY code ASC LIMIT $pageSize OFFSET $offset";
    $stmt = $pdo->prepare($sql);
    $stmt->execute($params);
    $data = $stmt->fetchAll();

    jsonResponse(['success' => true, 'data' => $data, 'total' => $total]);
}

function handleCreateProduct($pdo, $input) {
    $stmt = $pdo->prepare("INSERT INTO products (code, name_zh, name_en, name_id, type, category, price, unit, status, description) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)");
    $stmt->execute([
        $input['code'] ?? '',
        $input['name_zh'] ?? '',
        $input['name_en'] ?? '',
        $input['name_id'] ?? '',
        $input['type'] ?? '',
        $input['category'] ?? '',
        $input['price'] ?? 0,
        $input['unit'] ?? 'IDR',
        $input['status'] ?? 'active',
        $input['description'] ?? '',
    ]);
    jsonResponse(['success' => true, 'id' => (int)$pdo->lastInsertId()]);
}

function handleUpdateProduct($pdo, $input) {
    $id = $input['id'] ?? 0;
    if (!$id) {
        jsonResponse(['success' => false, 'errorMessage' => 'ID is required'], 400);
    }
    $stmt = $pdo->prepare("UPDATE products SET code=?, name_zh=?, name_en=?, name_id=?, type=?, category=?, price=?, unit=?, status=?, description=?, updated_at=CURRENT_TIMESTAMP WHERE id=?");
    $stmt->execute([
        $input['code'] ?? '',
        $input['name_zh'] ?? '',
        $input['name_en'] ?? '',
        $input['name_id'] ?? '',
        $input['type'] ?? '',
        $input['category'] ?? '',
        $input['price'] ?? 0,
        $input['unit'] ?? 'IDR',
        $input['status'] ?? '',
        $input['description'] ?? '',
        $id,
    ]);
    jsonResponse(['success' => true]);
}
