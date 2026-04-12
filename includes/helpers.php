<?php
/**
 * BantuCRM Helper Functions
 */

function formatCurrency($amount) {
    return 'Rp ' . number_format($amount, 0, ',', '.');
}

function getStatusClass($status) {
    $map = [
        'new' => 'new', 'contacted' => 'pending', 'qualified' => 'active',
        'proposal' => 'pending', 'negotiation' => 'pending', 'won' => 'paid',
        'lost' => 'closed', 'draft' => 'draft', 'signed' => 'new',
        'executing' => 'executing', 'completed' => 'paid', 'terminated' => 'closed',
        'unpaid' => 'pending', 'paid' => 'paid', 'overdue' => 'overdue',
        'partialPaid' => 'pending', 'active' => 'active', 'inactive' => 'closed',
    ];
    return $map[$status] ?? 'draft';
}

function sanitize($str) {
    return htmlspecialchars($str ?? '', ENT_QUOTES, 'UTF-8');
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

function jsonResponse($data, $code = 200) {
    http_response_code($code);
    header('Content-Type: application/json; charset=utf-8');
    echo json_encode($data, JSON_UNESCAPED_UNICODE);
    exit;
}

function getProductName($product, $lang) {
    $field = 'name_' . $lang;
    return $product[$field] ?? $product['name_zh'] ?? '';
}

function redirect($url) {
    header("Location: $url");
    exit;
}

function isLoggedIn() {
    return isset($_SESSION['user_id']);
}

function requireLogin() {
    if (!isLoggedIn()) {
        redirect('index.php?page=login');
    }
}

function currentLang() {
    return $_SESSION['lang'] ?? 'zh';
}
