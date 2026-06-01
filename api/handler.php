<?php
/**
 * BantuCRM REST API Handler
 * JWT-based authentication for Ant Design Pro frontend
 */

// 全系统统一时区 UTC+7（Asia/Jakarta）
// - PHP date()/DateTime/strtotime() 输出 Jakarta 时间
// - SQLite datetime() 全部带 '+7 hours' 修饰符（硬编码偏移，不依赖 TZ env，
//   因为生产 PHP 通常 disable_functions 禁用 putenv 直接调会 Fatal）
// - DB 里所有 created_at / updated_at 等都是 Jakarta，前端拿到字符串直接渲染即正确
@date_default_timezone_set('Asia/Jakarta');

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
require_once __DIR__ . '/../includes/kbli_helpers.php';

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

// Read JSON body for POST requests (skip for multipart file uploads)
$input = [];
if ($method === 'POST') {
    if (!empty($_FILES)) {
        // Multipart form data (file upload) - use $_POST for fields
        $input = $_POST;
    } else {
        $raw = file_get_contents('php://input');
        if ($raw) {
            $input = json_decode($raw, true) ?: [];
        }
    }
}

// ==================== HELPERS ====================

function jsonResponse($data, $code = 200) {
    http_response_code($code);
    // 先把响应吐出去，避免日志/每日扫描堵塞前端（PHP-FPM 用 fastcgi_finish_request；其他 SAPI 用 flush）
    $payload = json_encode($data, JSON_UNESCAPED_UNICODE);
    if (!headers_sent()) {
        header('Content-Length: ' . strlen($payload));
        header('Connection: close');
    }
    echo $payload;
    if (function_exists('fastcgi_finish_request')) {
        @fastcgi_finish_request();
    } else {
        while (ob_get_level() > 0) { @ob_end_flush(); }
        @flush();
    }
    // 响应已发出，下面这些在后台跑（不影响前端）
    if (!empty($GLOBALS['operation_log_ctx']) && is_array($data) && !empty($data['success']) && $code < 400) {
        try { finalizeOperationLog($data); } catch (Throwable $e) { /* 日志失败不影响主流程 */ }
    }
    exit;
}

// 行为→[日志标签, 目标类型] 映射。仅登记具有审计价值的变更类动作；
// 只读/公开/客户侧/心跳类动作不在此列表。
function getActionLogMap() {
    return [
        // 用户 / 角色 / 分组
        'createUser' => ['新建用户', 'user'],
        'updateUser' => ['编辑用户', 'user'],
        'deleteUser' => ['删除用户', 'user'],
        'resetPassword' => ['重置密码', 'user'],
        'changeOwnPassword' => ['修改自己密码', 'user'],
        'createSalesTeam' => ['新建销售分组', 'team'],
        'updateSalesTeam' => ['编辑销售分组', 'team'],
        'deleteSalesTeam' => ['删除销售分组', 'team'],
        'saveRolePermissions' => ['修改角色权限', 'role_permission'],
        'saveSystemSettings' => ['修改系统设置', 'system_settings'],
        // 客户
        'createCustomer' => ['新建客户', 'customer'],
        'updateCustomer' => ['编辑客户', 'customer'],
        'deleteCustomer' => ['删除客户', 'customer'],
        'importCustomers' => ['导入客户', 'customer'],
        // 线索
        'createLead' => ['新建线索', 'lead'],
        'updateLead' => ['编辑线索', 'lead'],
        'deleteLead' => ['删除线索', 'lead'],
        'releaseLeadToPublic' => ['线索退回公海', 'lead'],
        'claimLead' => ['认领线索', 'lead'],
        'addFollowup' => ['添加跟进', 'followup'],
        'convertToOpportunity' => ['线索转商机', 'lead'],
        // 商机
        'createOpportunity' => ['新建商机', 'opportunity'],
        'updateOpportunity' => ['编辑商机', 'opportunity'],
        'deleteOpportunity' => ['删除商机（级联）', 'opportunity'],
        'claimOpportunity' => ['认领商机', 'opportunity'],
        'transferOpportunity' => ['转让商机', 'opportunity'],
        'autoRecycleOpportunities' => ['自动回收商机', 'opportunity'],
        'saveQuotationItems' => ['修改报价项', 'opportunity'],
        'updateOpportunityStage' => ['更新商机阶段', 'opportunity'],
        'deleteOpportunityFile' => ['删除商机文件', 'opportunity'],
        'saveOpportunityDocument' => ['保存商机文档', 'opportunity'],
        'uploadOpportunityDocument' => ['代客户上传商机资料', 'opportunity'],
        'deleteOpportunityDocument' => ['删除商机文档', 'opportunity'],
        'updateProductDocuments' => ['修改商品所需资料', 'opportunity'],
        'createOpportunityPayment' => ['登记收款', 'opportunity'],
        'deleteOpportunityPayment' => ['删除收款', 'opportunity'],
        'updateOpportunityPayment' => ['编辑收款', 'opportunity'],
        'generateCustomerPortal' => ['生成客户门户链接', 'opportunity'],
        'confirmStartDelivery' => ['确认开始交付', 'opportunity'],
        'backfillDeliveryTasks' => ['补建缺失交付任务', 'opportunity'],
        'markOpportunityLost' => ['标记为已流失', 'opportunity'],
        'saveWorkPlan' => ['保存工作计划', 'work_plan'],
        'deleteWorkPlan' => ['删除工作计划', 'work_plan'],
        'toggleWorkPlanDone' => ['更新工作计划状态', 'work_plan'],
        'incrementWorkPlanPomodoro' => ['完成一个番茄钟', 'work_plan'],
        'assignWorkPlan' => ['分配待办任务', 'work_plan'],
        'revertOpportunityToDeveloping' => ['退回开发中', 'opportunity'],
        // 客户来源 / 渠道
        'saveCustomerSource' => ['保存客户来源', 'source'],
        'deleteCustomerSource' => ['删除客户来源', 'source'],
        'createChannel' => ['新建渠道', 'channel'],
        'updateChannel' => ['编辑渠道', 'channel'],
        'deleteChannel' => ['删除渠道', 'channel'],
        // 交付任务（中控 / 执行）
        'createDeliveryTasks' => ['拆单创建交付任务', 'delivery_task'],
        'updateDeliveryTask' => ['编辑交付任务', 'delivery_task'],
        'deleteDeliveryTask' => ['删除交付任务', 'delivery_task'],
        'assignDeliveryTask' => ['分配交付任务', 'delivery_task'],
        'startDeliveryTask' => ['开始交付任务', 'delivery_task'],
        'updateDeliveryStep' => ['更新交付步骤', 'delivery_task'],
        'uploadDeliveryFile' => ['上传交付文件', 'delivery_task'],
        'deleteDeliveryFile' => ['删除交付文件', 'delivery_task'],
        'completeDeliveryTask' => ['完成交付任务', 'delivery_task'],
        'rejectDeliveryTask' => ['打回交付任务', 'delivery_task'],
        'submitDailyReport' => ['提交日报', 'delivery_task'],
        'deleteDailyReport' => ['删除日报', 'delivery_task'],
        // 收款账户 / 合同 / 产品
        'createPaymentAccount' => ['新建收款账户', 'payment_account'],
        'updatePaymentAccount' => ['编辑收款账户', 'payment_account'],
        'deletePaymentAccount' => ['删除收款账户', 'payment_account'],
        'createBankTransaction' => ['新增银行流水', 'bank_transaction'],
        'deleteBankTransaction' => ['删除银行流水', 'bank_transaction'],
        'importBankStatement' => ['AI 解析银行对账单', 'bank_transaction'],
        'confirmBankImport' => ['确认导入银行对账单', 'bank_transaction'],
        'createContract' => ['新建合同', 'contract'],
        'updateContract' => ['编辑合同', 'contract'],
        'createProduct' => ['新建产品', 'product'],
        'renumberProductCodes' => ['产品编号规范化（避讳 4）', 'product'],
        'updateProduct' => ['编辑产品', 'product'],
        'deleteProduct' => ['删除产品', 'product'],
        'importProducts' => ['导入产品', 'product'],
        'updateProductDeliverySteps' => ['修改产品交付步骤', 'product'],
        'saveCategoryCollectionModes' => ['修改分类提交模式', 'category'],
        // 系统
        'testWecomSend' => ['测试企微推送', 'system'],
        // 内部财务
        'confirmOpportunityPayment' => ['确认收款到账', 'payment'],
        'revokeOpportunityPayment' => ['撤销收款确认', 'payment'],
        'remindTailPayment' => ['手动提醒尾款', 'opportunity'],
        'createVendor' => ['新建供应商', 'vendor'],
        'updateVendor' => ['更新供应商', 'vendor'],
        'deleteVendor' => ['删除供应商', 'vendor'],
        'linkProductVendor' => ['关联服务与供应商', 'vendor'],
        'unlinkProductVendor' => ['解除服务供应商关联', 'vendor'],
        'submitTaskCosts' => ['登记任务成本', 'delivery_task'],
        'deleteTaskCost' => ['撤销单条任务成本', 'task_cost'],
        'cancelTaskCost' => ['撤回任务成本', 'task_cost'],
        'createVendorSettlement' => ['供应商结算', 'vendor_settlement'],
        'addOpportunityFollowup' => ['新增商机跟进', 'opportunity'],
        'deleteOpportunityFollowup' => ['删除商机跟进', 'opportunity'],
        'releaseCommission' => ['发放销售提成', 'commission'],
        'adjustCommission' => ['调整提成快照', 'commission'],
        'releaseExecutorCommission' => ['发放执行提成', 'commission'],
        'issueInvoice' => ['开具发票', 'opportunity_payment'],
        'voidInvoice' => ['作废发票', 'opportunity_payment'],
        'uploadInvoiceFile' => ['上传发票凭证', 'opportunity_payment'],
        'bulkImportWecomUsers' => ['从企微批量导入账户', 'user'],
        'recomputeSuspensions' => ['重算组合单挂起', 'delivery_task'],
        'unsuspendDeliveryTask' => ['手动解除任务挂起', 'delivery_task'],
        // 结算批次
        'createCommissionSettlement' => ['创建销售提成结算批次', 'commission_batch'],
        'uploadCommissionSettlementProof' => ['上传销售提成凭证', 'commission_batch'],
        'voidCommissionSettlement' => ['撤销销售提成批次', 'commission_batch'],
        'createExecutorCommissionSettlement' => ['创建执行绩效结算批次', 'executor_commission_batch'],
        'uploadExecutorCommissionSettlementProof' => ['上传执行绩效凭证', 'executor_commission_batch'],
        'voidExecutorCommissionSettlement' => ['撤销执行绩效批次', 'executor_commission_batch'],
        'uploadVendorSettlementProof' => ['上传供应商结算凭证', 'vendor_settlement'],
        'voidVendorSettlement' => ['撤销供应商结算批次', 'vendor_settlement'],
        'saveOssSettings' => ['修改 OSS 存储配置', 'oss_settings'],
        'saveMailSettings' => ['修改邮件同步配置', 'mail_settings'],
        'syncMailbox' => ['手动同步邮箱', 'mailbox'],
        'linkMailboxAttachment' => ['归档邮件附件到商机', 'mailbox'],
        'ignoreMailboxAttachment' => ['忽略邮件附件', 'mailbox'],
        'createChannelSettlement' => ['创建渠道结算批次', 'channel_settlement'],
        'uploadChannelSettlementProof' => ['上传渠道结算凭证', 'channel_settlement'],
        'voidChannelSettlement' => ['撤销渠道结算批次', 'channel_settlement'],
    ];
}

// 不记录操作日志的 action 集合（只读查询 / 心跳 / 通知拉取 / 客户端门户）
function getOperationLogSkipActions() {
    return [
        // auth / heartbeat
        'currentUser', 'login',
        // file serving
        'serveFile',
        // customer portal (外部)
        'portalInfo', 'portalUpload', 'portalSubmitText',
        // vendor portal (外部)
        'vendorPortalInfo', 'vendorPortalUpload',
        // 通知拉取（高频、非审计价值）
        'getNotifications', 'getUnreadNotificationCount',
        // 各模块的 GET 查询
        'getUsers', 'getCustomers', 'getLeads', 'getOpportunities', 'getContracts',
        'getProducts', 'getChannels', 'getSalesTeams', 'getSalesUsers',
        'getCustomerSources', 'getRolePermissions', 'getSystemSettings',
        'getOperationLogs', 'getLoginLogs', 'getNotificationLogs', 'getQuotationPriceLogs', 'getDashboard', 'getDashboardStats',
        'getPaymentAccounts', 'getBankTransactions', 'getOpportunityFiles', 'getOpportunityPayments',
        'getOpportunityDocuments', 'getOpportunityFollowups', 'getFollowups',
        'getDeliveryTasks', 'getDispatchTasks', 'getMyDeliveryTasks',
        'getDeliveryTaskDetail', 'getTeamMembers', 'getQuotationItems',
        'getTransferLogs', 'getCustomerPortal', 'getCategoryCollectionModes',
        'getTailPayments', 'getPendingPaymentsForFinance',
        'getVendors', 'getVendor', 'getVendorProducts', 'getProductVendors',
        'getTaskCosts', 'getVendorSettlementSummary', 'getVendorPendingCosts',
        'getVendorSettlements', 'getSettlementDetails',
        'getCommissions', 'getOpportunityProfit', 'getExecutorCommissions',
        'getCommissionSettlements', 'getCommissionSettlementDetail',
        'getExecutorCommissionSettlements', 'getExecutorCommissionSettlementDetail',
        'getChannelCommissions', 'getChannelSettlements', 'getChannelSettlementDetail',
        'getAnalytics',
        'getOssSettings', 'testOssConnection',
        'getMailSettings', 'testMailConnection', 'getMailboxMessages', 'getItkExpiryReminders',
        // 邮件附件 OCR 回写：高频自动写入，非审计价值
        'updateMailboxAttachment',
        // 资料变更日志查询：高频，且本身就是日志，再记一遍是噪音
        'getDocumentChangeLogs',
        // header 时钟：高频心跳，无审计价值
        'getServerTime',
        'getCustomerLibrary',
        'getInvoiceRequests',
        'getWecomUsers',
        'getCustomerVisits',
    ];
}

// 路由阶段调用：记录上下文（含用户、标签、初步 target_id、detail）
// 策略：黑名单跳过（只读/心跳），其他一律记录；有映射则用映射标签，否则兜底用 action 名
function prepareOperationLog($pdo, $action, $input, $userId) {
    if (in_array($action, getOperationLogSkipActions(), true)) return;

    $map = getActionLogMap();
    if (isset($map[$action])) {
        list($label, $targetType) = $map[$action];
    } else {
        $label = $action; // 兜底：直接记录 action 名
        $targetType = '';
    }

    // 获取用户名（用于日志展示）
    $uname = '';
    try {
        $s = $pdo->prepare("SELECT name, username FROM users WHERE id = ?");
        $s->execute([$userId]);
        $u = $s->fetch();
        if ($u) $uname = $u['name'] ?: $u['username'] ?: '';
    } catch (PDOException $e) {}

    // 初步 target_id: 优先 input['id']，再看 input 内的 *_id 字段
    $targetId = (int)($input['id'] ?? 0);
    if (!$targetId) {
        foreach (['opportunity_id', 'customer_id', 'lead_id', 'task_id', 'vendor_id', 'product_id', 'contract_id', 'user_id'] as $k) {
            if (!empty($input[$k]) && is_numeric($input[$k])) { $targetId = (int)$input[$k]; break; }
        }
    }

    // detail: 从 input 常见字段里选一个
    $detail = '';
    foreach (['name', 'title', 'service_name', 'product_name', 'code', 'username', 'contact_person', 'setting_key', 'reason', 'content', 'notes'] as $k) {
        if (!empty($input[$k]) && is_scalar($input[$k])) {
            $detail = (string)$input[$k];
            if (mb_strlen($detail) > 200) $detail = mb_substr($detail, 0, 200) . '…';
            break;
        }
    }
    // 部分场景带数值类 detail
    if ($detail === '' && isset($input['amount'])) $detail = 'amount=' . $input['amount'];
    if ($detail === '' && isset($input['status'])) $detail = 'status=' . $input['status'];

    $GLOBALS['operation_log_ctx'] = [
        'user_id' => $userId,
        'username' => $uname,
        'action' => $label,
        'target_type' => $targetType,
        'target_id' => $targetId,
        'detail' => $detail,
    ];
}

// jsonResponse 成功返回前调用：补齐 target_id（创建场景从响应里拿），然后写入日志
function finalizeOperationLog($response) {
    $ctx = $GLOBALS['operation_log_ctx'];
    unset($GLOBALS['operation_log_ctx']); // 防止重入
    if (!$ctx['user_id']) return;
    // 创建类：若 ctx 里没 id，从响应里拿
    if (!$ctx['target_id']) {
        if (!empty($response['id'])) $ctx['target_id'] = (int)$response['id'];
        elseif (!empty($response['data']['id'])) $ctx['target_id'] = (int)$response['data']['id'];
    }
    try {
        global $pdo;
        $db = $GLOBALS['pdo'] ?? null;
        if (!$db) { $db = Database::getInstance()->getConnection(); }
        $ip = $_SERVER['REMOTE_ADDR'] ?? 'unknown';
        $stmt = $db->prepare("INSERT INTO operation_logs (user_id, username, action, target_type, target_id, detail, ip, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, (datetime('now','+7 hours')))");
        $stmt->execute([$ctx['user_id'], $ctx['username'], $ctx['action'], $ctx['target_type'], $ctx['target_id'], $ctx['detail'], $ip]);
        // 保留 30 天：每天最多清理一次，避免每次写入都扫全表；同时顺带扫一次尾款逾期
        try {
            $lastPrune = (int)($db->query("SELECT setting_value FROM system_settings WHERE setting_key='operation_logs_last_prune'")->fetchColumn() ?: 0);
            if (time() - $lastPrune > 86400) {
                $db->exec("DELETE FROM operation_logs WHERE created_at < datetime('now','+7 hours','-30 days')");
                $db->exec("DELETE FROM login_logs WHERE created_at < datetime('now','+7 hours','-30 days')");
                $up = $db->prepare("INSERT INTO system_settings (setting_key, setting_value, updated_at) VALUES ('operation_logs_last_prune', ?, (datetime('now','+7 hours'))) ON CONFLICT(setting_key) DO UPDATE SET setting_value=excluded.setting_value, updated_at=(datetime('now','+7 hours'))");
                $up->execute([(string)time()]);
                // 尾款逾期自动提醒（每日一次）
                if (function_exists('autoScanTailPaymentReminders')) {
                    autoScanTailPaymentReminders($db);
                }
                // 付款凭证未上传（收据生成 2+ 天）
                if (function_exists('autoScanPaymentProofReminders')) {
                    autoScanPaymentProofReminders($db);
                }
                // 办理资料未齐（付款凭证已传 & 未进入交付）
                if (function_exists('autoScanDocsReminders')) {
                    autoScanDocsReminders($db);
                }
                // ITK/ITAS 到期提醒已改为收件箱「到期提醒」Tab 展示，不再推群
            }
        } catch (Exception $e) { /* 忽略清理失败 */ }
    } catch (Exception $e) {
        // 日志失败不影响主流程
        error_log('finalizeOperationLog failed: ' . $e->getMessage());
    }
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

/**
 * 商机进入交付（status != 'developing'）后限制可写人：
 *   - 登录态：默认仅 admin / dispatcher 允许
 *   - 客户门户（$isPortal=true）：禁止
 *   - 办理资料类接口 ($allowExecutors=true)：额外放行 visa_team / tax_team / legal_team
 *     （交付执行组需要在交付阶段维护客户资料 / schema 表单）
 * 不通过则直接 403 返回（不再继续执行调用方逻辑）。
 *
 * 注意：handleConfirm/RevokeOpportunityPayment、合同/付款的 admin 端确认操作走自己的流程，
 *       不进入此守卫；这里只锁销售/销售经理的"业务侧编辑"。
 */
function enforceOpportunityEditable($pdo, $oppId, $isPortal = false, $allowExecutors = false) {
    $oppId = (int)$oppId;
    if (!$oppId) return;
    $st = $pdo->prepare("SELECT status FROM opportunities WHERE id = ? LIMIT 1");
    $st->execute([$oppId]);
    $status = (string)($st->fetchColumn() ?: '');
    if ($status === '' || $status === 'developing') return;
    if ($isPortal) {
        jsonResponse(['success' => false, 'errorMessage' => '商机已进入交付阶段，无法修改'], 403);
    }
    $userId = verifyToken();
    if (!$userId) {
        jsonResponse(['success' => false, 'errorMessage' => 'Unauthorized'], 401);
    }
    $rs = $pdo->prepare("SELECT role FROM users WHERE id = ? LIMIT 1");
    $rs->execute([$userId]);
    $role = (string)($rs->fetchColumn() ?: '');
    $allowed = ['admin', 'dispatcher'];
    if ($allowExecutors) {
        // 办理资料类接口：交付执行组 + 销售/销售经理也放行（客户门户由 $isPortal 单独锁，不会进到这里）
        $allowed = array_merge($allowed, ['visa_team', 'tax_team', 'legal_team', 'sales', 'sales_manager']);
    }
    if (!in_array($role, $allowed, true)) {
        $msg = $allowExecutors
            ? '商机已进入交付阶段，仅管理员/中台/交付执行组/销售可修改办理资料'
            : '商机已进入交付阶段，仅管理员/中台可修改';
        jsonResponse(['success' => false, 'errorMessage' => $msg], 403);
    }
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

function generateNextGroupId($pdo) {
    $result = $pdo->query("SELECT MAX(CAST(group_id AS INTEGER)) as max_id FROM customers WHERE group_id != ''")->fetch();
    $nextId = ($result && $result['max_id']) ? intval($result['max_id']) + 1 : 12001;
    while (strpos(strval($nextId), '4') !== false) {
        $nextId++;
    }
    return strval($nextId);
}

/**
 * Generate group_id based on team's group_number_prefix.
 * Rules:
 *   - Numbers start with the prefix, default 5 digits total
 *   - Skip any number containing digit "4"
 *   - When 5-digit range exhausted, overflow to 6 digits, etc.
 * Example: prefix "200" → 20001, 20002, 20003, 20005, ..., 20999, 200001, ...
 */
function generateGroupIdForTeam($pdo, $prefix) {
    if (!$prefix) return generateNextGroupId($pdo);

    $prefixStr = strval($prefix);
    $prefixLen = strlen($prefixStr);

    // Find max existing group_id starting with this prefix
    $stmt = $pdo->prepare("SELECT group_id FROM customers WHERE group_id LIKE ? AND group_id != '' ORDER BY CAST(group_id AS INTEGER) DESC LIMIT 1");
    $stmt->execute([$prefixStr . '%']);
    $row = $stmt->fetch();

    if ($row) {
        $nextId = intval($row['group_id']) + 1;
    } else {
        // First number: prefix + padded to 5 digits minimum, ending with 1
        // e.g. prefix "200" → "20001", prefix "30" → "30001", prefix "5" → "50001"
        $totalDigits = max(5, $prefixLen + 1);
        $nextId = intval($prefixStr . str_repeat('0', $totalDigits - $prefixLen - 1) . '1');
    }

    // Skip numbers containing '4'
    while (strpos(strval($nextId), '4') !== false) {
        $nextId++;
    }

    // If nextId no longer starts with prefix (overflowed the digit range), jump to next digit count
    // e.g. prefix "200", nextId became 21000 → jump to 200001
    $nextStr = strval($nextId);
    if (strpos($nextStr, $prefixStr) !== 0) {
        $newDigits = strlen($nextStr) + 1;
        $nextId = intval($prefixStr . str_repeat('0', $newDigits - $prefixLen - 1) . '1');
        while (strpos(strval($nextId), '4') !== false) {
            $nextId++;
        }
    }

    return strval($nextId);
}

function getCurrentUserName($pdo) {
    $userId = verifyToken();
    if (!$userId) return '';
    $stmt = $pdo->prepare("SELECT name FROM users WHERE id = ?");
    $stmt->execute([$userId]);
    $user = $stmt->fetch();
    return $user ? $user['name'] : '';
}

function getCurrentUserRole($pdo) {
    $userId = verifyToken();
    if (!$userId) return 'staff';
    $stmt = $pdo->prepare("SELECT role FROM users WHERE id = ?");
    $stmt->execute([$userId]);
    $user = $stmt->fetch();
    return $user ? $user['role'] : 'staff';
}

// 交付任务编辑权限：任务执行人 / admin / dispatcher 都能改任务资料（申请人、交付件、步骤、日报）
function canEditDeliveryTask($pdo, $userId, $assignedTo): bool {
    if ((int)$assignedTo === (int)$userId) return true;
    if (isUserAdmin($pdo, $userId)) return true;
    $role = getUserRole($pdo, $userId);
    return $role === 'dispatcher';
}

// 按 userId 查 role；被多处老代码调用但历史上未定义，这里补齐。
function getUserRole($pdo, $userId) {
    $userId = (int)$userId;
    if ($userId <= 0) return 'staff';
    $stmt = $pdo->prepare("SELECT role FROM users WHERE id = ?");
    $stmt->execute([$userId]);
    $user = $stmt->fetch();
    return $user ? $user['role'] : 'staff';
}

// ==================== AUTH CHECK ====================

// Public endpoints
$publicActions = ['login', 'serveFile', 'portalInfo', 'portalUpload', 'portalSubmitText', 'vendorPortalInfo', 'vendorPortalUpload', 'getDocSchema', 'portalGetFormData', 'portalSaveFormData', 'getKbliEntry', 'searchKbli', 'cronSyncWecomBills', 'cronItkExpiryReminder', 'cronWorkPlanReport'];

if (!in_array($action, $publicActions)) {
    $userId = verifyToken();
    if (!$userId) {
        jsonResponse(['success' => false, 'errorMessage' => 'Unauthorized', 'errorCode' => 401], 401);
    }
    // 准备操作日志上下文（映射表命中才记录，jsonResponse 成功时落库）
    prepareOperationLog($pdo, $action, $input, $userId);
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

        // --- Users ---
        case 'getUsers':
            handleGetUsers($pdo);
            break;
        case 'createUser':
            handleCreateUser($pdo, $input);
            break;
        case 'updateUser':
            handleUpdateUser($pdo, $input);
            break;
        case 'deleteUser':
            handleDeleteUser($pdo, $input);
            break;
        case 'resetPassword':
            handleResetPassword($pdo, $input);
            break;
        case 'changeOwnPassword':
            handleChangeOwnPassword($pdo, $input);
            break;

        // --- Sales Teams ---
        case 'getSalesTeams':
            handleGetSalesTeams($pdo);
            break;
        case 'createSalesTeam':
            handleCreateSalesTeam($pdo, $input);
            break;
        case 'updateSalesTeam':
            handleUpdateSalesTeam($pdo, $input);
            break;
        case 'deleteSalesTeam':
            handleDeleteSalesTeam($pdo, $input);
            break;

        // --- Role Permissions ---
        case 'getRolePermissions':
            handleGetRolePermissions($pdo);
            break;
        case 'saveRolePermissions':
            handleSaveRolePermissions($pdo, $input);
            break;

        // --- System Settings ---
        case 'getSystemSettings':
            handleGetSystemSettings($pdo);
            break;
        case 'saveSystemSettings':
            handleSaveSystemSettings($pdo, $input);
            break;

        // --- System Logs ---
        case 'getLoginLogs':
            handleGetLoginLogs($pdo);
            break;
        case 'getOperationLogs':
            handleGetOperationLogs($pdo);
            break;
        case 'getNotificationLogs':
            handleGetNotificationLogs($pdo);
            break;

        // --- Dashboard ---
        case 'getDashboard':
            handleGetDashboard($pdo);
            break;
        case 'getServerTime':
            // 服务器时间（雅加达 UTC+7），用于 header 时钟，无需鉴权
            $jkt = (new DateTime('now', new DateTimeZone('Asia/Jakarta')))->format('Y-m-d H:i:s');
            jsonResponse(['success' => true, 'data' => ['jkt' => $jkt, 'epoch' => time()]]);
            break;
        case 'getAnalytics':
            handleGetAnalytics($pdo);
            break;
        case 'debugAnalytics':
            handleDebugAnalytics($pdo);
            break;

        // --- OSS 附件存储配置 ---
        case 'getOssSettings':
            handleGetOssSettings($pdo);
            break;
        case 'saveOssSettings':
            handleSaveOssSettings($pdo, $input);
            break;
        case 'testOssConnection':
            handleTestOssConnection($pdo);
            break;

        // --- 阿里云 OCR 配置 ---
        case 'getOcrSettings':
            handleGetOcrSettings($pdo);
            break;
        case 'saveOcrSettings':
            handleSaveOcrSettings($pdo, $input);
            break;

        // --- 邮件同步配置 (IMAP) ---
        case 'getMailSettings':
            handleGetMailSettings($pdo);
            break;
        case 'saveMailSettings':
            handleSaveMailSettings($pdo, $input);
            break;
        case 'testMailConnection':
            handleTestMailConnection($pdo);
            break;
        case 'syncMailbox':
            handleSyncMailbox($pdo);
            break;
        case 'getMailboxMessages':
            handleGetMailboxMessages($pdo);
            break;
        case 'updateMailboxAttachment':
            handleUpdateMailboxAttachment($pdo, $input);
            break;
        case 'linkMailboxAttachment':
            handleLinkMailboxAttachment($pdo, $input);
            break;
        case 'ignoreMailboxAttachment':
            handleIgnoreMailboxAttachment($pdo, $input);
            break;

        // --- Customers ---
        case 'getCustomers':
            handleGetCustomers($pdo);
            break;
        case 'createCustomer':
            handleCreateCustomer($pdo, $input);
            break;
        case 'updateCustomer':
            handleUpdateCustomer($pdo, $input);
            break;
        case 'deleteCustomer':
            handleDeleteCustomer($pdo, $input);
            break;
        case 'importCustomers':
            handleImportCustomers($pdo, $input);
            break;
        case 'backfillGroupIds':
            handleBackfillGroupIds($pdo);
            break;
        case 'getCustomerVisits':
            handleGetCustomerVisits($pdo);
            break;
        case 'saveCustomerVisit':
            handleSaveCustomerVisit($pdo, $input);
            break;
        case 'deleteCustomerVisit':
            handleDeleteCustomerVisit($pdo, $input);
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
        case 'releaseLeadToPublic':
            handleReleaseLeadToPublic($pdo, $input);
            break;
        case 'claimLead':
            handleClaimLead($pdo, $input);
            break;
        case 'addFollowup':
            handleAddFollowup($pdo, $input);
            break;
        case 'getFollowups':
            handleGetFollowups($pdo);
            break;
        case 'convertToOpportunity':
            handleConvertToOpportunity($pdo, $input);
            break;

        // --- Opportunities ---
        case 'getOpportunities':
            handleGetOpportunities($pdo);
            break;
        case 'getOpportunitySummary':
            handleGetOpportunitySummary($pdo);
            break;
        case 'createOpportunity':
            handleCreateOpportunity($pdo, $input);
            break;
        case 'checkCustomerOpenOpportunities':
            handleCheckCustomerOpenOpportunities($pdo);
            break;
        case 'updateOpportunity':
            handleUpdateOpportunity($pdo, $input);
            break;
        case 'deleteOpportunity':
            handleDeleteOpportunity($pdo, $input);
            break;
        case 'claimOpportunity':
            handleClaimOpportunity($pdo, $input);
            break;
        case 'transferOpportunity':
            handleTransferOpportunity($pdo, $input);
            break;
        case 'getSalesUsers':
            handleGetSalesUsers($pdo);
            break;
        case 'getTransferLogs':
            handleGetTransferLogs($pdo);
            break;
        case 'autoRecycleOpportunities':
            handleAutoRecycleOpportunities($pdo);
            break;
        case 'getQuotationItems':
            handleGetQuotationItems($pdo);
            break;
        case 'getQuotationPriceLogs':
            handleGetQuotationPriceLogs($pdo);
            break;
        case 'saveQuotationItems':
            handleSaveQuotationItems($pdo, $input);
            break;
        case 'getQuotationPdf':
            handleGetQuotationPdf($pdo);
            break;

        // --- Opportunity Stage ---
        case 'updateOpportunityStage':
            handleUpdateOpportunityStage($pdo, $input);
            break;

        // --- Opportunity Files ---
        case 'uploadFile':
            handleUploadFile($pdo, $input);
            break;
        case 'uploadQrCode':
            handleUploadQrCode($pdo);
            break;
        case 'serveFile':
            handleServeFile($pdo);
            break;
        case 'getOpportunityFiles':
            handleGetOpportunityFiles($pdo);
            break;
        case 'deleteOpportunityFile':
            handleDeleteOpportunityFile($pdo, $input);
            break;

        // --- Opportunity Documents ---
        case 'getOpportunityDocuments':
            handleGetOpportunityDocuments($pdo);
            break;
        case 'getDocSchema':
            handleGetDocSchema($pdo, $input);
            break;
        case 'getKbliEntry':
            handleGetKbliEntry($pdo, $input);
            break;
        case 'searchKbli':
            handleSearchKbli($pdo, $input);
            break;
        case 'getOpportunityFormData':
            handleGetOpportunityFormData($pdo);
            break;
        case 'saveOpportunityFormData':
            handleSaveOpportunityFormData($pdo, $input);
            break;
        case 'saveOpportunityDocument':
            handleSaveOpportunityDocument($pdo, $input);
            break;
        case 'uploadOpportunityDocument':
            handleUploadOpportunityDocument($pdo);
            break;
        case 'deleteOpportunityDocument':
            handleDeleteOpportunityDocument($pdo, $input);
            break;
        case 'aliyunPassportOcr':
            handleAliyunPassportOcr($pdo);
            break;
        case 'getPassportOcrLogs':
            handleGetPassportOcrLogs($pdo);
            break;
        case 'updateProductDocuments':
            handleUpdateProductDocuments($pdo, $input);
            break;

        // --- Opportunity Payments ---
        case 'createOpportunityPayment':
            handleCreateOpportunityPayment($pdo, $input);
            break;
        case 'getOpportunityPayments':
            handleGetOpportunityPayments($pdo);
            break;
        case 'deleteOpportunityPayment':
            handleDeleteOpportunityPayment($pdo, $input);
            break;
        case 'updateOpportunityPayment':
            handleUpdateOpportunityPayment($pdo, $input);
            break;
        case 'getDocumentChangeLogs':
            handleGetDocumentChangeLogs($pdo);
            break;

        // --- 商机中途终止 + 部分退款 ---
        case 'requestTermination':
            handleRequestTermination($pdo, $input);
            break;
        case 'approveTermination':
            handleApproveTermination($pdo, $input);
            break;
        case 'rejectTermination':
            handleRejectTermination($pdo, $input);
            break;
        case 'confirmRefund':
            handleConfirmRefund($pdo, $input);
            break;
        case 'getTerminations':
            handleGetTerminations($pdo);
            break;
        case 'getTerminationByOpp':
            handleGetTerminationByOpp($pdo);
            break;

        // 尾款门户已下线（2026-05），财务/销售直接在内部上传客户付款凭证

        // --- Customer Sources ---
        case 'getCustomerSources':
            handleGetCustomerSources($pdo);
            break;
        case 'saveCustomerSource':
            handleSaveCustomerSource($pdo, $input);
            break;
        case 'deleteCustomerSource':
            handleDeleteCustomerSource($pdo, $input);
            break;

        // --- Channels ---
        case 'getChannels':
            handleGetChannels($pdo);
            break;
        case 'createChannel':
            handleCreateChannel($pdo, $input);
            break;
        case 'updateChannel':
            handleUpdateChannel($pdo, $input);
            break;
        case 'deleteChannel':
            handleDeleteChannel($pdo, $input);
            break;
        case 'getChannelCustomers':
            handleGetChannelCustomers($pdo);
            break;

        // --- Delivery Tasks ---
        case 'getDeliveryTasks':
            handleGetDeliveryTasks($pdo);
            break;
        case 'createDeliveryTasks':
            handleCreateDeliveryTasks($pdo, $input);
            break;
        case 'updateDeliveryTask':
            handleUpdateDeliveryTask($pdo, $input);
            break;
        case 'deleteDeliveryTask':
            handleDeleteDeliveryTask($pdo, $input);
            break;

        // --- Payment Accounts ---
        case 'getPaymentAccounts':
            handleGetPaymentAccounts($pdo);
            break;
        case 'createPaymentAccount':
            handleCreatePaymentAccount($pdo, $input);
            break;
        case 'updatePaymentAccount':
            handleUpdatePaymentAccount($pdo, $input);
            break;
        case 'deletePaymentAccount':
            handleDeletePaymentAccount($pdo, $input);
            break;

        // --- Bank Transactions (银行明细) ---
        case 'getBankTransactions':
            handleGetBankTransactions($pdo);
            break;
        case 'createBankTransaction':
            handleCreateBankTransaction($pdo, $input);
            break;
        case 'deleteBankTransaction':
            handleDeleteBankTransaction($pdo, $input);
            break;
        case 'importBankStatement':
            handleImportBankStatement($pdo);
            break;
        case 'getBankImportJob':
            handleGetBankImportJob($pdo);
            break;
        case 'confirmBankImport':
            handleConfirmBankImport($pdo, $input);
            break;
        case 'syncWecomBills':
            handleSyncWecomBills($pdo, $input);
            break;
        case 'cronSyncWecomBills':
            handleCronSyncWecomBills($pdo);
            break;
        case 'cronWorkPlanReport':
            handleCronWorkPlanReport($pdo);
            break;
        // ITK 到期提醒已改为收件箱 Tab，cronItkExpiryReminder 群推送入口已下线
        case 'getItkExpiryReminders':
            handleGetItkExpiryReminders($pdo);
            break;
        case 'markItkExpiryHandled':
            handleMarkItkExpiryHandled($pdo, $input);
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
        case 'importProducts':
            handleImportProducts($pdo, $input);
            break;
        case 'seedProducts':
            handleSeedProducts($pdo, $input);
            break;
        case 'renumberProductCodes':
            handleRenumberProductCodes($pdo, $input);
            break;

        // --- Customer Portal (public, no auth) ---
        case 'generateCustomerPortal':
            handleGenerateCustomerPortal($pdo, $input);
            break;
        case 'getCustomerPortal':
            handleGetCustomerPortal($pdo, $input);
            break;
        case 'portalInfo':
            handlePortalInfo($pdo);
            break;
        case 'portalUpload':
            handlePortalUpload($pdo);
            break;
        case 'portalSubmitText':
            handlePortalSubmitText($pdo, $input);
            break;
        case 'portalGetFormData':
            handlePortalGetFormData($pdo, $input);
            break;
        case 'portalSaveFormData':
            handlePortalSaveFormData($pdo, $input);
            break;
        // --- Vendor Portal (public, no auth except the token+password) ---
        case 'vendorPortalInfo':
            handleVendorPortalInfo($pdo);
            break;
        case 'vendorPortalUpload':
            handleVendorPortalUpload($pdo);
            break;
        case 'generateVendorPortal':
            handleGenerateVendorPortal($pdo, $input);
            break;
        case 'getVendorPortal':
            handleGetVendorPortal($pdo, $input);
            break;
        case 'listVendorUploads':
            handleListVendorUploads($pdo);
            break;
        case 'approveVendorUpload':
            handleApproveVendorUpload($pdo, $input);
            break;
        case 'rejectVendorUpload':
            handleRejectVendorUpload($pdo, $input);
            break;
        case 'updateVendorInstructions':
            handleUpdateVendorInstructions($pdo, $input);
            break;
        case 'translateBatch':
            handleTranslateBatch($pdo, $input);
            break;
        // --- 多申请人（per_unit）支持 ---
        case 'updateApplicants':
            handleUpdateApplicants($pdo, $input);
            break;
        case 'uploadApplicantFile':
            handleUploadApplicantFile($pdo);
            break;
        case 'deleteApplicantFile':
            handleDeleteApplicantFile($pdo, $input);
            break;
        case 'syncApplicantsFromPassports':
            handleSyncApplicantsFromPassports($pdo, $input);
            break;
        case 'deleteProduct':
            handleDeleteProduct($pdo, $input);
            break;

        // --- Delivery workflow (new) ---
        case 'updateProductDeliverySteps':
            handleUpdateProductDeliverySteps($pdo, $input);
            break;
        case 'confirmStartDelivery':
            handleConfirmStartDelivery($pdo, $input);
            break;
        case 'backfillDeliveryTasks':
            handleBackfillDeliveryTasks($pdo, $input);
            break;
        case 'markOpportunityLost':
            handleMarkOpportunityLost($pdo, $input);
            break;
        case 'getHolidays':
            handleGetHolidays($pdo);
            break;
        case 'getWorkPlans':
            handleGetWorkPlans($pdo);
            break;
        case 'getTeamWorkPlans':
            handleGetTeamWorkPlans($pdo);
            break;
        case 'assignWorkPlan':
            handleAssignWorkPlan($pdo, $input);
            break;
        case 'getAssignedWorkPlans':
            handleGetAssignedWorkPlans($pdo);
            break;
        case 'saveWorkPlan':
            handleSaveWorkPlan($pdo, $input);
            break;
        case 'deleteWorkPlan':
            handleDeleteWorkPlan($pdo, $input);
            break;
        case 'toggleWorkPlanDone':
            handleToggleWorkPlanDone($pdo, $input);
            break;
        case 'incrementWorkPlanPomodoro':
            handleIncrementWorkPlanPomodoro($pdo, $input);
            break;
        case 'revertOpportunityToDeveloping':
            handleRevertOpportunityToDeveloping($pdo, $input);
            break;
        case 'getDispatchTasks':
            handleGetDispatchTasks($pdo);
            break;
        case 'getMyDeliveryTasks':
            handleGetMyDeliveryTasks($pdo);
            break;
        case 'getDeliveryTaskDetail':
            handleGetDeliveryTaskDetail($pdo);
            break;
        case 'assignDeliveryTask':
            handleAssignDeliveryTask($pdo, $input);
            break;
        case 'startDeliveryTask':
            handleStartDeliveryTask($pdo, $input);
            break;
        case 'updateDeliveryStep':
            handleUpdateDeliveryStep($pdo, $input);
            break;
        case 'uploadDeliveryFile':
            handleUploadDeliveryFile($pdo);
            break;
        case 'deleteDeliveryFile':
            handleDeleteDeliveryFile($pdo, $input);
            break;
        case 'completeDeliveryTask':
            handleCompleteDeliveryTask($pdo, $input);
            break;
        case 'rejectDeliveryTask':
            handleRejectDeliveryTask($pdo, $input);
            break;
        case 'submitDailyReport':
            handleSubmitDailyReport($pdo, $input);
            break;
        case 'deleteDailyReport':
            handleDeleteDailyReport($pdo, $input);
            break;
        case 'getTeamMembers':
            handleGetTeamMembers($pdo);
            break;
        case 'getCategoryCollectionModes':
            handleGetCategoryCollectionModes($pdo);
            break;
        case 'saveCategoryCollectionModes':
            handleSaveCategoryCollectionModes($pdo, $input);
            break;
        case 'getCategoryTeamMap':
            handleGetCategoryTeamMap($pdo);
            break;
        case 'saveCategoryTeamMap':
            handleSaveCategoryTeamMap($pdo, $input);
            break;

        case 'getNotifications':
            handleGetNotifications($pdo);
            break;
        case 'getUnreadNotificationCount':
            handleGetUnreadNotificationCount($pdo);
            break;
        case 'markNotificationRead':
            handleMarkNotificationRead($pdo, $input);
            break;
        case 'markAllNotificationsRead':
            handleMarkAllNotificationsRead($pdo);
            break;
        case 'testWecomSend':
            handleTestWecomSend($pdo);
            break;
        case 'getWecomUsers':
            handleGetWecomUsers($pdo);
            break;
        case 'bulkImportWecomUsers':
            handleBulkImportWecomUsers($pdo, $input);
            break;
        case 'recomputeSuspensions':
            handleRecomputeSuspensions($pdo, $input);
            break;
        case 'unsuspendDeliveryTask':
            handleUnsuspendDeliveryTask($pdo, $input);
            break;
        // --- 结算批次：销售提成 ---
        case 'createCommissionSettlement':
            handleCreateCommissionSettlement($pdo, $input);
            break;
        case 'uploadCommissionSettlementProof':
            handleUploadCommissionSettlementProof($pdo);
            break;
        case 'voidCommissionSettlement':
            handleVoidCommissionSettlement($pdo, $input);
            break;
        case 'getCommissionSettlements':
            handleGetCommissionSettlements($pdo);
            break;
        case 'getCommissionSettlementDetail':
            handleGetCommissionSettlementDetail($pdo);
            break;
        // --- 结算批次：执行绩效 ---
        case 'createExecutorCommissionSettlement':
            handleCreateExecutorCommissionSettlement($pdo, $input);
            break;
        case 'uploadExecutorCommissionSettlementProof':
            handleUploadExecutorCommissionSettlementProof($pdo);
            break;
        case 'voidExecutorCommissionSettlement':
            handleVoidExecutorCommissionSettlement($pdo, $input);
            break;
        case 'getExecutorCommissionSettlements':
            handleGetExecutorCommissionSettlements($pdo);
            break;
        case 'getExecutorCommissionSettlementDetail':
            handleGetExecutorCommissionSettlementDetail($pdo);
            break;
        // --- 渠道佣金 / 结算批次 ---
        case 'getChannelCommissions':
            handleGetChannelCommissions($pdo);
            break;
        case 'createChannelSettlement':
            handleCreateChannelSettlement($pdo, $input);
            break;
        case 'uploadChannelSettlementProof':
            handleUploadChannelSettlementProof($pdo);
            break;
        case 'voidChannelSettlement':
            handleVoidChannelSettlement($pdo, $input);
            break;
        case 'getChannelSettlements':
            handleGetChannelSettlements($pdo);
            break;
        case 'getChannelSettlementDetail':
            handleGetChannelSettlementDetail($pdo);
            break;

        // --- 内部财务：客户收款确认 ---
        case 'confirmOpportunityPayment':
            handleConfirmOpportunityPayment($pdo, $input);
            break;
        case 'revokeOpportunityPayment':
            handleRevokeOpportunityPayment($pdo, $input);
            break;
        case 'getPendingPaymentsForFinance':
            handleGetPendingPaymentsForFinance($pdo);
            break;

        // --- 内部财务：尾款追踪 ---
        case 'getTailPayments':
            handleGetTailPayments($pdo);
            break;
        case 'remindTailPayment':
            handleRemindTailPayment($pdo, $input);
            break;

        // --- 供应商管理 ---
        case 'getVendors':
            handleGetVendors($pdo);
            break;
        case 'getVendor':
            handleGetVendor($pdo);
            break;
        case 'createVendor':
        case 'updateVendor':
            handleSaveVendor($pdo, $input);
            break;
        case 'deleteVendor':
            handleDeleteVendor($pdo, $input);
            break;
        case 'getProductVendors':
            handleGetProductVendors($pdo);
            break;
        case 'getVendorProducts':
            handleGetVendorProducts($pdo);
            break;
        case 'getTaskCosts':
            handleGetTaskCosts($pdo);
            break;
        case 'deleteTaskCost':
            handleDeleteTaskCost($pdo, $input);
            break;
        case 'submitTaskCosts':
            handleSubmitTaskCosts($pdo, $input);
            break;
        case 'cancelTaskCost':
            handleCancelTaskCost($pdo, $input);
            break;
        case 'getVendorSettlementSummary':
            handleGetVendorSettlementSummary($pdo);
            break;
        case 'getVendorPendingCosts':
            handleGetVendorPendingCosts($pdo);
            break;
        case 'createVendorSettlement':
            handleCreateVendorSettlement($pdo, $input);
            break;
        case 'uploadVendorSettlementProof':
            handleUploadVendorSettlementProof($pdo);
            break;
        case 'voidVendorSettlement':
            handleVoidVendorSettlement($pdo, $input);
            break;
        case 'getVendorSettlements':
            handleGetVendorSettlements($pdo);
            break;
        case 'getSettlementDetails':
            handleGetSettlementDetails($pdo);
            break;

        case 'getOpportunityFollowups':
            handleGetOpportunityFollowups($pdo);
            break;
        case 'addOpportunityFollowup':
            handleAddOpportunityFollowup($pdo, $input);
            break;
        case 'deleteOpportunityFollowup':
            handleDeleteOpportunityFollowup($pdo, $input);
            break;

        case 'getCustomerLibrary':
            handleGetCustomerLibrary($pdo);
            break;
        case 'getCommissions':
            handleGetCommissions($pdo);
            break;
        case 'getOpportunityProfit':
            handleGetOpportunityProfit($pdo);
            break;
        case 'releaseCommission':
            handleReleaseCommission($pdo, $input);
            break;
        case 'adjustCommission':
            handleAdjustCommission($pdo, $input);
            break;
        case 'getExecutorCommissions':
            handleGetExecutorCommissions($pdo);
            break;
        case 'releaseExecutorCommission':
            handleReleaseExecutorCommission($pdo, $input);
            break;
        case 'getInvoiceRequests':
            handleGetInvoiceRequests($pdo);
            break;
        case 'issueInvoice':
            handleIssueInvoice($pdo, $input);
            break;
        case 'voidInvoice':
            handleVoidInvoice($pdo, $input);
            break;
        case 'uploadInvoiceFile':
            handleUploadInvoiceFile($pdo, $input);
            break;
        case 'linkProductVendor':
            handleLinkProductVendor($pdo, $input);
            break;
        case 'unlinkProductVendor':
            handleUnlinkProductVendor($pdo, $input);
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

    // Rate limiting: max 5 attempts per IP per 5 minutes
    $ip = $_SERVER['REMOTE_ADDR'] ?? 'unknown';
    $rateLimitFile = __DIR__ . '/../data/login_attempts.json';
    $attempts = [];
    if (file_exists($rateLimitFile)) {
        $attempts = json_decode(file_get_contents($rateLimitFile), true) ?: [];
    }
    $now = time();
    // Clean old entries (older than 5 min)
    $attempts = array_filter($attempts, function($a) use ($now) { return ($now - $a['time']) < 300; });
    // Count this IP's attempts
    $ipAttempts = array_filter($attempts, function($a) use ($ip) { return $a['ip'] === $ip; });
    if (count($ipAttempts) >= 5) {
        $oldest = min(array_column($ipAttempts, 'time'));
        $waitSec = 300 - ($now - $oldest);
        jsonResponse(['success' => false, 'errorMessage' => "登录尝试过于频繁，请 {$waitSec} 秒后再试"], 429);
    }

    $stmt = $pdo->prepare("SELECT * FROM users WHERE username = ?");
    $stmt->execute([$username]);
    $user = $stmt->fetch();

    if ($user && password_verify($password, $user['password'])) {
        // Clear this IP's attempts on success
        $attempts = array_values(array_filter($attempts, function($a) use ($ip) { return $a['ip'] !== $ip; }));
        file_put_contents($rateLimitFile, json_encode($attempts));

        $token = generateToken($user['id']);
        logLoginAttempt($pdo, (int)$user['id'], $username, 'success', '登录成功');

        // 登录成功 → 仅企微提醒（不发站内信），提示"你的账户在 X 时间 X IP 登录"
        if (isNotifEnabled($pdo, 'login_alert')) {
            try {
                $loginTime = date('Y-m-d H:i:s');
                $title = '登录提醒';
                $content = "你的账户于 {$loginTime} 登录（IP {$ip}）。若非本人操作，请立即修改密码。";
                sendWecomMessage($pdo, (int)$user['id'], $title, $content, '');
            } catch (Exception $e) { error_log('wecom login notify failed: ' . $e->getMessage()); }
        }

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
        // Record failed attempt
        $attempts[] = ['ip' => $ip, 'time' => $now];
        file_put_contents($rateLimitFile, json_encode(array_values($attempts)));

        logLoginAttempt($pdo, 0, $username, 'fail', '用户名或密码错误');
        jsonResponse(['success' => false, 'errorMessage' => 'Invalid username or password'], 401);
    }
}

function handleCurrentUser($pdo) {
    $userId = verifyToken();
    $stmt = $pdo->prepare("SELECT u.id, u.username, u.name, u.role, u.email, u.lang, u.team_id, COALESCE(t.name, '') as team_name FROM users u LEFT JOIN sales_teams t ON u.team_id = t.id WHERE u.id = ?");
    $stmt->execute([$userId]);
    $user = $stmt->fetch();

    if ($user) {
        $user['id'] = (int)$user['id'];
        $user['team_id'] = (int)($user['team_id'] ?? 0);
        // 加载该角色的模块权限
        try {
            $permStmt = $pdo->prepare("SELECT modules FROM role_permissions WHERE role = ?");
            $permStmt->execute([$user['role']]);
            $permRow = $permStmt->fetch();
            if ($permRow) {
                $user['modules'] = json_decode($permRow['modules'], true) ?: [];
            } else {
                $user['modules'] = ['dashboard'];
            }
        } catch (PDOException $e) {
            $user['modules'] = ['dashboard', 'analytics', 'customers', 'opportunities', 'dispatch', 'delivery_exec', 'mailbox', 'delivery', 'pricing', 'channels', 'finance', 'vendors', 'settings'];
        }
        // 顺便带回系统水印开关（前端用于决定是否渲染水印），默认开
        try {
            $ws = $pdo->prepare("SELECT setting_value FROM system_settings WHERE setting_key='system_watermark_enabled' LIMIT 1");
            $ws->execute();
            $v = $ws->fetchColumn();
            $user['watermark_enabled'] = ($v === false || $v === null || $v === '') ? 1 : ((string)$v === '0' ? 0 : 1);
        } catch (Throwable $e) {
            $user['watermark_enabled'] = 1;
        }
        jsonResponse(['success' => true, 'data' => $user]);
    } else {
        jsonResponse(['success' => false, 'errorMessage' => 'User not found'], 404);
    }
}

// ==================== ROLE PERMISSIONS ====================

function handleGetRolePermissions($pdo) {
    $stmt = $pdo->query("SELECT * FROM role_permissions ORDER BY role");
    $data = $stmt->fetchAll();
    foreach ($data as &$row) {
        $row['modules'] = json_decode($row['modules'], true) ?: [];
    }
    jsonResponse(['success' => true, 'data' => $data]);
}

function handleSaveRolePermissions($pdo, $input) {
    $role = $input['role'] ?? '';
    $modules = $input['modules'] ?? [];
    if (!$role) {
        jsonResponse(['success' => false, 'errorMessage' => 'role is required'], 400);
    }
    // admin 角色始终拥有全部权限，不允许修改
    if ($role === 'admin') {
        $modules = ['dashboard', 'analytics', 'customers', 'opportunities', 'dispatch', 'delivery_exec', 'mailbox', 'delivery', 'pricing', 'channels', 'finance', 'vendors', 'settings'];
    }
    $modulesJson = json_encode(array_values($modules));

    // Upsert
    $existing = $pdo->prepare("SELECT id FROM role_permissions WHERE role = ?");
    $existing->execute([$role]);
    if ($existing->fetch()) {
        $stmt = $pdo->prepare("UPDATE role_permissions SET modules = ?, updated_at = (datetime('now','+7 hours')) WHERE role = ?");
        $stmt->execute([$modulesJson, $role]);
    } else {
        $stmt = $pdo->prepare("INSERT INTO role_permissions (role, modules) VALUES (?, ?)");
        $stmt->execute([$role, $modulesJson]);
    }
    jsonResponse(['success' => true]);
}

// ==================== SYSTEM SETTINGS ====================

function handleGetSystemSettings($pdo) {
    try {
        $stmt = $pdo->query("SELECT * FROM system_settings ORDER BY setting_key");
        $data = $stmt->fetchAll();
        jsonResponse(['success' => true, 'data' => $data]);
    } catch (PDOException $e) {
        // 表可能不存在，尝试初始化
        jsonResponse(['success' => true, 'data' => []]);
    }
}

function handleSaveSystemSettings($pdo, $input) {
    $settings = $input['settings'] ?? [];
    if (empty($settings)) {
        jsonResponse(['success' => false, 'errorMessage' => 'settings is required'], 400);
    }

    // 确保表存在
    $pdo->exec("CREATE TABLE IF NOT EXISTS system_settings (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        setting_key TEXT NOT NULL UNIQUE,
        setting_value TEXT DEFAULT '',
        description TEXT DEFAULT '',
        updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
    )");

    foreach ($settings as $item) {
        $key = $item['setting_key'] ?? '';
        $value = $item['setting_value'] ?? '';
        if (!$key) continue;
        $existing = $pdo->prepare("SELECT id FROM system_settings WHERE setting_key = ?");
        $existing->execute([$key]);
        if ($existing->fetch()) {
            $stmt = $pdo->prepare("UPDATE system_settings SET setting_value = ?, updated_at = (datetime('now','+7 hours')) WHERE setting_key = ?");
            $stmt->execute([$value, $key]);
        } else {
            $stmt = $pdo->prepare("INSERT INTO system_settings (setting_key, setting_value) VALUES (?, ?)");
            $stmt->execute([$key, $value]);
        }
    }
    jsonResponse(['success' => true]);
}

// ==================== SYSTEM LOGS ====================

function handleGetLoginLogs($pdo) {
    verifyToken();
    $page = max(1, intval($_GET['current'] ?? 1));
    $pageSize = max(1, min(100, intval($_GET['pageSize'] ?? 20)));
    $offset = ($page - 1) * $pageSize;

    $where = "1=1";
    $params = [];

    if (!empty($_GET['username'])) {
        $where .= " AND username LIKE ?";
        $params[] = '%' . $_GET['username'] . '%';
    }
    if (!empty($_GET['status'])) {
        $where .= " AND status = ?";
        $params[] = $_GET['status'];
    }
    if (!empty($_GET['ip'])) {
        $where .= " AND ip LIKE ?";
        $params[] = '%' . $_GET['ip'] . '%';
    }
    if (!empty($_GET['startDate'])) {
        $where .= " AND created_at >= ?";
        $params[] = $_GET['startDate'];
    }
    if (!empty($_GET['endDate'])) {
        $where .= " AND created_at <= ?";
        $params[] = $_GET['endDate'] . ' 23:59:59';
    }

    try {
        $countStmt = $pdo->prepare("SELECT COUNT(*) FROM login_logs WHERE $where");
        $countStmt->execute($params);
        $total = (int)$countStmt->fetchColumn();

        $dataStmt = $pdo->prepare("SELECT * FROM login_logs WHERE $where ORDER BY created_at DESC LIMIT ? OFFSET ?");
        $allParams = array_merge($params, [$pageSize, $offset]);
        $dataStmt->execute($allParams);
        $data = $dataStmt->fetchAll();

        jsonResponse(['success' => true, 'data' => $data, 'total' => $total]);
    } catch (PDOException $e) {
        jsonResponse(['success' => true, 'data' => [], 'total' => 0]);
    }
}

function handleGetOperationLogs($pdo) {
    verifyToken();
    $page = max(1, intval($_GET['current'] ?? 1));
    $pageSize = max(1, min(100, intval($_GET['pageSize'] ?? 20)));
    $offset = ($page - 1) * $pageSize;

    $where = "1=1";
    $params = [];

    if (!empty($_GET['username'])) {
        $where .= " AND username LIKE ?";
        $params[] = '%' . $_GET['username'] . '%';
    }
    // 注意：URL 的 action 参数是路由名（'getOperationLogs'），这里用 action_like 避免撞名
    $actionFilter = $_GET['action_like'] ?? $_GET['action_filter'] ?? '';
    if ($actionFilter !== '') {
        $where .= " AND action LIKE ?";
        $params[] = '%' . $actionFilter . '%';
    }
    if (!empty($_GET['target_type'])) {
        $where .= " AND target_type = ?";
        $params[] = $_GET['target_type'];
    }
    if (!empty($_GET['startDate'])) {
        $where .= " AND created_at >= ?";
        $params[] = $_GET['startDate'];
    }
    if (!empty($_GET['endDate'])) {
        $where .= " AND created_at <= ?";
        $params[] = $_GET['endDate'] . ' 23:59:59';
    }

    try {
        $countStmt = $pdo->prepare("SELECT COUNT(*) FROM operation_logs WHERE $where");
        $countStmt->execute($params);
        $total = (int)$countStmt->fetchColumn();

        $dataStmt = $pdo->prepare("SELECT * FROM operation_logs WHERE $where ORDER BY created_at DESC LIMIT ? OFFSET ?");
        $allParams = array_merge($params, [$pageSize, $offset]);
        $dataStmt->execute($allParams);
        $data = $dataStmt->fetchAll();

        jsonResponse(['success' => true, 'data' => $data, 'total' => $total]);
    } catch (PDOException $e) {
        jsonResponse(['success' => true, 'data' => [], 'total' => 0]);
    }
}

// 站内信日志（管理员审计全站通知发送记录）
function handleGetNotificationLogs($pdo) {
    $userId = verifyToken();
    // 仅管理员可查
    $r = $pdo->prepare("SELECT role FROM users WHERE id=?");
    $r->execute([$userId]);
    $role = (string)($r->fetchColumn() ?: '');
    if ($role !== 'admin') {
        jsonResponse(['success' => false, 'errorMessage' => '仅管理员可查看'], 403);
    }
    $page = max(1, (int)($_GET['current'] ?? 1));
    $pageSize = min(200, max(1, (int)($_GET['pageSize'] ?? 20)));
    $offset = ($page - 1) * $pageSize;

    $where = '1=1';
    $params = [];
    if (!empty($_GET['username'])) {
        $where .= " AND u.username LIKE ?";
        $params[] = '%' . $_GET['username'] . '%';
    }
    if (!empty($_GET['type_like'])) {
        $where .= " AND n.type LIKE ?";
        $params[] = '%' . $_GET['type_like'] . '%';
    }
    if (!empty($_GET['title_like'])) {
        $where .= " AND n.title LIKE ?";
        $params[] = '%' . $_GET['title_like'] . '%';
    }
    if (!empty($_GET['is_read']) && $_GET['is_read'] !== 'all') {
        $where .= " AND n.is_read = ?";
        $params[] = ((string)$_GET['is_read'] === '1') ? 1 : 0;
    }
    if (!empty($_GET['startDate'])) {
        $where .= " AND n.created_at >= ?";
        $params[] = $_GET['startDate'];
    }
    if (!empty($_GET['endDate'])) {
        $where .= " AND n.created_at <= ?";
        $params[] = $_GET['endDate'] . ' 23:59:59';
    }

    try {
        $countStmt = $pdo->prepare("SELECT COUNT(*) FROM notifications n LEFT JOIN users u ON u.id=n.user_id WHERE $where");
        $countStmt->execute($params);
        $total = (int)$countStmt->fetchColumn();

        $sql = "SELECT n.*, u.username, u.name AS user_name, u.role AS user_role
                FROM notifications n LEFT JOIN users u ON u.id=n.user_id
                WHERE $where ORDER BY n.created_at DESC LIMIT ? OFFSET ?";
        $dataStmt = $pdo->prepare($sql);
        $dataStmt->execute(array_merge($params, [$pageSize, $offset]));
        $data = $dataStmt->fetchAll();

        jsonResponse(['success' => true, 'data' => $data, 'total' => $total]);
    } catch (PDOException $e) {
        error_log('getNotificationLogs failed: ' . $e->getMessage());
        jsonResponse(['success' => true, 'data' => [], 'total' => 0]);
    }
}

// ==================== DASHBOARD ====================

function handleGetDashboard($pdo) {
    $userId = verifyToken();
    $meStmt = $pdo->prepare("SELECT name, role FROM users WHERE id=?");
    $meStmt->execute([$userId]);
    $me = $meStmt->fetch();
    $myName = $me ? $me['name'] : '';

    $contractCount = (int)$pdo->query("SELECT COUNT(*) FROM contracts")->fetchColumn();
    $customerCount = (int)$pdo->query("SELECT COUNT(*) FROM customers")->fetchColumn();
    // 累计营收 = 已确认收款总额（按"实收币种"分桶；payment_method 前缀 idr_ → IDR，rmb_ → CNY，回退 quotation_currency）
    $actualCcySql = "CASE WHEN LOWER(op.payment_method) LIKE 'idr%' THEN 'IDR'
                          WHEN LOWER(op.payment_method) LIKE 'rmb%' THEN 'CNY'
                          ELSE UPPER(COALESCE(op.quotation_currency, o.currency, 'IDR')) END";
    $totalRevenue = 0;
    $totalRevenueCNY = 0;
    try {
        $trStmt = $pdo->query("SELECT $actualCcySql ccy, COALESCE(SUM(COALESCE(op.actual_amount, op.amount, 0)),0) amt
                               FROM opportunity_payments op
                               LEFT JOIN opportunities o ON op.opportunity_id = o.id
                               WHERE op.status='confirmed'
                               GROUP BY $actualCcySql");
        foreach ($trStmt as $row) {
            if ($row['ccy'] === 'CNY') $totalRevenueCNY = (float)$row['amt'];
            else $totalRevenue += (float)$row['amt'];
        }
    } catch (PDOException $e) {
        $totalRevenue = (float)$pdo->query("SELECT COALESCE(SUM(COALESCE(actual_amount, amount, 0)), 0) FROM opportunity_payments WHERE status='confirmed'")->fetchColumn();
    }

    // Recent opportunities (last 8)
    $recentOpportunities = $pdo->query("
        SELECT o.id, o.name, o.status, o.total_amount, COALESCE(o.currency,'IDR') as currency, o.owner, o.created_at,
               c.group_name as customer_group_name
        FROM opportunities o
        LEFT JOIN customers c ON o.customer_id = c.id
        ORDER BY o.created_at DESC LIMIT 8
    ")->fetchAll();

    // Recent customers (last 8)
    $recentCustomers = $pdo->query("
        SELECT id, group_name, short_name, industry, level, created_at
        FROM customers ORDER BY created_at DESC LIMIT 8
    ")->fetchAll();

    // Recent activities (last 10)
    $recentActivities = $pdo->query("SELECT * FROM activities ORDER BY created_at DESC LIMIT 10")->fetchAll();

    // --- Enhanced stats ---

    // Opportunity counts by status —— 金额按币种分桶
    // 把 developing 里 signed_at 非空的拆出来归到虚拟 status='signed'，前端可直接读 oppByStatus.signed
    $oppByStatus = $pdo->query("SELECT
        CASE WHEN status='developing' AND signed_at IS NOT NULL AND signed_at != '' THEN 'signed' ELSE status END AS status,
        UPPER(COALESCE(currency,'IDR')) ccy,
        COUNT(*) as count,
        COALESCE(SUM(total_amount),0) as amount
        FROM opportunities
        GROUP BY CASE WHEN status='developing' AND signed_at IS NOT NULL AND signed_at != '' THEN 'signed' ELSE status END, UPPER(COALESCE(currency,'IDR'))")->fetchAll();
    $oppStatusMap = [];
    $oppValueByStatus = [];
    $oppValueByStatusCNY = [];
    $oppTotal = 0;
    $pipelineValue = 0;
    $pipelineValueCNY = 0;
    foreach ($oppByStatus as $row) {
        $st = $row['status'];
        $oppStatusMap[$st] = ($oppStatusMap[$st] ?? 0) + (int)$row['count'];
        if ($row['ccy'] === 'CNY') {
            $oppValueByStatusCNY[$st] = ($oppValueByStatusCNY[$st] ?? 0) + (float)$row['amount'];
        } else {
            $oppValueByStatus[$st] = ($oppValueByStatus[$st] ?? 0) + (float)$row['amount'];
        }
        $oppTotal += (int)$row['count'];
        if (in_array($st, ['developing', 'signed', 'delivering', 'pending_payment'])) {
            if ($row['ccy'] === 'CNY') $pipelineValueCNY += (float)$row['amount'];
            else $pipelineValue += (float)$row['amount'];
        }
    }

    // Opportunity counts by pool
    $oppByPool = $pdo->query("SELECT pool, COUNT(*) as count FROM opportunities GROUP BY pool")->fetchAll();
    $oppPoolMap = [];
    foreach ($oppByPool as $row) { $oppPoolMap[$row['pool']] = (int)$row['count']; }

    // 月度营收（近 6 个月）— 按币种分桶
    $monthlyRevenue = [];
    for ($i = 5; $i >= 0; $i--) {
        $monthStart = date('Y-m-01 00:00:00', strtotime("-{$i} months"));
        $monthEnd = date('Y-m-t 23:59:59', strtotime("-{$i} months"));
        $label = date('Y-m', strtotime("-{$i} months"));
        $idr = 0; $cny = 0;
        try {
            $stmt = $pdo->prepare("SELECT $actualCcySql ccy, COALESCE(SUM(COALESCE(op.actual_amount, op.amount, 0)),0) amt
                                   FROM opportunity_payments op
                                   LEFT JOIN opportunities o ON op.opportunity_id = o.id
                                   WHERE op.status='confirmed' AND op.confirmed_at BETWEEN ? AND ?
                                   GROUP BY $actualCcySql");
            $stmt->execute([$monthStart, $monthEnd]);
            foreach ($stmt as $r) {
                if ($r['ccy'] === 'CNY') $cny = (float)$r['amt'];
                else $idr += (float)$r['amt'];
            }
        } catch (PDOException $e) {
            $stmtFb = $pdo->prepare("SELECT COALESCE(SUM(COALESCE(actual_amount, amount, 0)), 0) FROM opportunity_payments WHERE status='confirmed' AND confirmed_at BETWEEN ? AND ?");
            $stmtFb->execute([$monthStart, $monthEnd]);
            $idr = (float)$stmtFb->fetchColumn();
        }
        $monthlyRevenue[] = ['month' => $label, 'amount' => $idr, 'amount_cny' => $cny];
    }

    // This month stats — 修原有奇怪的 prepare->execute->三元 写法
    $thisMonthStart = date('Y-m-01');
    $thisMonthEnd = date('Y-m-t');
    $ncStmt = $pdo->prepare("SELECT COUNT(*) FROM customers WHERE created_at >= ?");
    $ncStmt->execute([$thisMonthStart]);
    $newCustomersThisMonth = (int)$ncStmt->fetchColumn();
    $noStmt = $pdo->prepare("SELECT COUNT(*) FROM opportunities WHERE created_at >= ?");
    $noStmt->execute([$thisMonthStart]);
    $newOppsThisMonth = (int)$noStmt->fetchColumn();

    // Delivery tasks summary
    $deliveryByStatus = $pdo->query("SELECT status, COUNT(*) as count FROM delivery_tasks GROUP BY status")->fetchAll();
    $deliveryMap = [];
    $deliveryTotal = 0;
    foreach ($deliveryByStatus as $row) {
        $deliveryMap[$row['status']] = (int)$row['count'];
        $deliveryTotal += (int)$row['count'];
    }
    $deliveryCompletionRate = $deliveryTotal > 0 ? round(($deliveryMap['completed'] ?? 0) / $deliveryTotal * 100, 1) : 0;

    // Overdue delivery tasks (past due_date, not completed/awaiting_assignment)
    $today = date('Y-m-d');
    // 仅统计商机仍处于 delivering 阶段的任务（pending_payment/completed 的商机其任务即使没标完成，业务上也不算逾期）
    // ID080/ID081 这两个产品跟随主签证一起交付，自身 1-2 天的 SLA 不准，从逾期统计里排除
    $overdueExcludeCodes = "('ID080','ID081')";
    $overdueStmt = $pdo->prepare("
        SELECT dt.id, dt.service_name, dt.due_date, dt.assigned_to_name, dt.priority,
               o.name as opportunity_name, c.group_name as customer_group_name
        FROM delivery_tasks dt
        INNER JOIN opportunities o ON dt.opportunity_id = o.id
        LEFT JOIN customers c ON o.customer_id = c.id
        LEFT JOIN products p ON dt.product_id = p.id
        WHERE dt.due_date != '' AND dt.due_date < ?
          AND dt.status NOT IN ('completed', 'cancelled', 'awaiting_assignment', 'suspended', 'pending')
          AND o.status = 'delivering'
          AND (p.code IS NULL OR p.code NOT IN $overdueExcludeCodes)
        ORDER BY dt.due_date ASC LIMIT 500
    ");
    $overdueStmt->execute([$today]);
    $overdueTasks = $overdueStmt->fetchAll();
    $overdueCountStmt = $pdo->prepare("SELECT COUNT(*) FROM delivery_tasks dt INNER JOIN opportunities o ON dt.opportunity_id=o.id LEFT JOIN products p ON dt.product_id=p.id WHERE dt.due_date != '' AND dt.due_date < ? AND dt.status NOT IN ('completed', 'cancelled', 'awaiting_assignment', 'suspended', 'pending') AND o.status = 'delivering' AND (p.code IS NULL OR p.code NOT IN $overdueExcludeCodes)");
    $overdueCountStmt->execute([$today]);
    $overdueCount = (int)$overdueCountStmt->fetchColumn();

    // 本月成交：商机本月转入 pending_payment / completed —— 用 status_changed_at（更准），
    // 老数据 status_changed_at 缺失时回退 updated_at
    $wonThisMonth = ['c' => 0, 'a' => 0, 'a_cny' => 0];
    // 本月成交：pending_payment（已交付未结清）+ completed（已结清）都算成交；以 status_changed_at 为准
    $wtmStmt = $pdo->prepare("SELECT UPPER(COALESCE(currency,'IDR')) ccy, COUNT(*) c, COALESCE(SUM(total_amount),0) a FROM opportunities WHERE status IN ('pending_payment','completed') AND status_changed_at >= ? GROUP BY UPPER(COALESCE(currency,'IDR'))");
    $wtmStmt->execute([$thisMonthStart]);
    foreach ($wtmStmt as $r) {
        $wonThisMonth['c'] += (int)$r['c'];
        if ($r['ccy'] === 'CNY') $wonThisMonth['a_cny'] += (float)$r['a'];
        else $wonThisMonth['a'] += (float)$r['a'];
    }

    // Revenue this month vs last month
    $revenueThisMonth = (float)$monthlyRevenue[count($monthlyRevenue) - 1]['amount'];
    $revenueThisMonthCNY = (float)($monthlyRevenue[count($monthlyRevenue) - 1]['amount_cny'] ?? 0);
    $revenueLastMonth = count($monthlyRevenue) >= 2 ? (float)$monthlyRevenue[count($monthlyRevenue) - 2]['amount'] : 0;
    $revenueLastMonthCNY = count($monthlyRevenue) >= 2 ? (float)($monthlyRevenue[count($monthlyRevenue) - 2]['amount_cny'] ?? 0) : 0;
    $revenueGrowth = $revenueLastMonth > 0 ? round(($revenueThisMonth - $revenueLastMonth) / $revenueLastMonth * 100, 1) : 0;

    // Top sales (by opportunity count, private pool)
    $topSales = $pdo->query("SELECT owner, COUNT(*) as opp_count, SUM(total_amount) as total_amount FROM opportunities WHERE owner != '' AND pool='private' GROUP BY owner ORDER BY opp_count DESC LIMIT 5")->fetchAll();

    // Top sales by won revenue (pending_payment + completed)
    // 月份过滤：?topSalesMonth=YYYY-MM；默认本月；'all' 表示全部累计
    $tsMonth = trim((string)($_GET['topSalesMonth'] ?? date('Y-m')));
    $tsExtra = '';
    $tsParams = [];
    if ($tsMonth !== '' && $tsMonth !== 'all') {
        $mStart = $tsMonth . '-01 00:00:00';
        $mEnd = date('Y-m-t 23:59:59', strtotime($mStart));
        $tsExtra = " AND fp.first_paid_at BETWEEN ? AND ?";
        $tsParams = [$mStart, $mEnd];
    }
    // 成交口径与「经营分析」一致：本期内拿到首笔确认到账的商机（含部分收款）
    // 成交时间 = 首笔 confirmed 收款的确认时间；成交金额 = 商机报价总额
    $tsSql = "SELECT o.owner, UPPER(COALESCE(o.currency,'IDR')) ccy,
                     COUNT(*) as won_count, COALESCE(SUM(o.total_amount),0) as won_amount
              FROM opportunities o
              JOIN (
                  SELECT opportunity_id, MIN(confirmed_at) AS first_paid_at
                  FROM opportunity_payments
                  WHERE status='confirmed' AND confirmed_at IS NOT NULL AND confirmed_at != ''
                  GROUP BY opportunity_id
              ) fp ON fp.opportunity_id = o.id
              WHERE o.owner != '' $tsExtra
              GROUP BY o.owner, UPPER(COALESCE(o.currency,'IDR'))";
    $tsStmt = $pdo->prepare($tsSql);
    $tsStmt->execute($tsParams);
    $tsAgg = []; // owner => { won_count, won_amount, won_amount_cny }
    foreach ($tsStmt as $row) {
        $owner = $row['owner'];
        if (!isset($tsAgg[$owner])) $tsAgg[$owner] = ['owner' => $owner, 'won_count' => 0, 'won_amount' => 0.0, 'won_amount_cny' => 0.0];
        $tsAgg[$owner]['won_count'] += (int)$row['won_count'];
        if ($row['ccy'] === 'CNY') $tsAgg[$owner]['won_amount_cny'] += (float)$row['won_amount'];
        else $tsAgg[$owner]['won_amount'] += (float)$row['won_amount'];
    }
    $topSalesByRevenue = array_values($tsAgg);
    usort($topSalesByRevenue, function($a, $b) {
        // 排序键：IDR + CNY*汇率近似（用 2300 粗略对齐显示，仅排序用，不展示）
        $av = $a['won_amount'] + $a['won_amount_cny'] * 2300;
        $bv = $b['won_amount'] + $b['won_amount_cny'] * 2300;
        return $bv <=> $av;
    });
    $topSalesByRevenue = array_slice($topSalesByRevenue, 0, 5);

    // 执行排行榜（按完成任务数）：execRankingMonth=YYYY-MM 默认本月；execRankingTeam=visa_team/legal_team/tax_team/finance_team/'' 全部
    $execMonth = trim((string)($_GET['execRankingMonth'] ?? date('Y-m')));
    $execTeam = trim((string)($_GET['execRankingTeam'] ?? ''));
    $execExtra = '';
    $execParams = [];
    if ($execMonth !== '' && $execMonth !== 'all') {
        $em1 = $execMonth . '-01 00:00:00';
        $em2 = date('Y-m-t 23:59:59', strtotime($em1));
        $execExtra = " AND dt.completed_at BETWEEN ? AND ?";
        $execParams = [$em1, $em2];
    }
    if ($execTeam !== '' && $execTeam !== 'all') {
        $execExtra .= " AND dt.assigned_team = ?";
        $execParams[] = $execTeam;
    }
    $execSql = "SELECT dt.assigned_to, dt.assigned_to_name, dt.assigned_team, COUNT(*) as completed_count
                FROM delivery_tasks dt
                WHERE dt.status='completed' AND dt.assigned_to > 0 $execExtra
                GROUP BY dt.assigned_to, dt.assigned_team
                ORDER BY completed_count DESC
                LIMIT 10";
    $execStmt = $pdo->prepare($execSql);
    $execStmt->execute($execParams);
    $execRanking = $execStmt->fetchAll() ?: [];

    // Recent daily reports (flatten from delivery_tasks.daily_reports JSON)
    $recentDailyReports = [];
    $drStmt = $pdo->query("SELECT dt.id, dt.service_name, dt.daily_reports, dt.opportunity_id, o.name as opportunity_name, c.group_name as customer_group_name FROM delivery_tasks dt LEFT JOIN opportunities o ON dt.opportunity_id=o.id LEFT JOIN customers c ON c.id=o.customer_id WHERE dt.daily_reports != '' AND dt.daily_reports != '[]'");
    while ($row = $drStmt->fetch()) {
        $reports = json_decode($row['daily_reports'] ?: '[]', true) ?: [];
        foreach ($reports as $r) {
            // 兼容新字段（author_name / date）与历史字段（author / report_date）
            $author = $r['author_name'] ?? $r['author'] ?? '';
            $date = $r['date'] ?? $r['report_date'] ?? '';
            $recentDailyReports[] = [
                'task_id' => $row['id'],
                'opportunity_id' => (int)$row['opportunity_id'],
                'service_name' => $row['service_name'],
                'opportunity_name' => $row['opportunity_name'],
                'customer_group_name' => $row['customer_group_name'] ?? '',
                'author' => $author,
                'report_date' => $date,
                'content' => $r['content'] ?? '',
                'created_at' => $r['created_at'] ?? $date,
            ];
        }
    }
    usort($recentDailyReports, function($a, $b) { return strcmp($b['created_at'] ?? '', $a['created_at'] ?? ''); });
    $recentDailyReports = array_slice($recentDailyReports, 0, 200);

    // 最新商机跟进记录
    $recentOppFollowupsStmt = $pdo->query("
        SELECT f.id, f.opportunity_id, f.content, f.author_name, f.created_at,
               o.name as opportunity_name, o.owner,
               c.group_name as customer_group_name
        FROM opportunity_followups f
        LEFT JOIN opportunities o ON f.opportunity_id = o.id
        LEFT JOIN customers c ON o.customer_id = c.id
        ORDER BY f.id DESC LIMIT 200
    ");
    $recentOppFollowups = $recentOppFollowupsStmt ? $recentOppFollowupsStmt->fetchAll() : [];

    // 累计成交 / 已完成 / 待回款 —— 与"尾款追踪"同口径：以"已交付 (delivery_completed_at IS NOT NULL)"为准
    $dvCnt = $pdo->query("
        SELECT
            SUM(CASE WHEN paid >= total AND total > 0 THEN 1 ELSE 0 END) as completed_cnt,
            SUM(CASE WHEN paid < total THEN 1 ELSE 0 END) as awaiting_cnt
        FROM (
            SELECT o.total_amount as total,
                   COALESCE((SELECT SUM(actual_amount) FROM opportunity_payments WHERE opportunity_id=o.id AND status='confirmed'), 0) as paid
            FROM opportunities o
            WHERE o.delivery_completed_at IS NOT NULL
              AND o.status IN ('pending_payment', 'completed')
        )
    ")->fetch();
    $deliveredCompletedCount = (int)($dvCnt['completed_cnt'] ?? 0);
    $deliveredAwaitingCount = (int)($dvCnt['awaiting_cnt'] ?? 0);

    // 转化漏斗（按时间窗）：funnelPeriod = this_month / last_month / this_year / all（默认 this_year）
    $funnelPeriod = (string)($_GET['funnelPeriod'] ?? 'this_year');
    $funnelStart = ''; $funnelEnd = '';
    if ($funnelPeriod === 'this_month') {
        $funnelStart = date('Y-m-01 00:00:00');
        $funnelEnd = date('Y-m-t 23:59:59');
    } elseif ($funnelPeriod === 'last_month') {
        $funnelStart = date('Y-m-01 00:00:00', strtotime('first day of last month'));
        $funnelEnd = date('Y-m-t 23:59:59', strtotime('first day of last month'));
    } elseif ($funnelPeriod === 'this_year') {
        $funnelStart = date('Y-01-01 00:00:00');
        $funnelEnd = date('Y-12-31 23:59:59');
    }
    $funnelCondCust = $funnelStart ? "WHERE created_at BETWEEN ? AND ?" : '';
    $funnelCondOpp = $funnelStart ? "WHERE created_at BETWEEN ? AND ?" : '';
    $funnelArgs = $funnelStart ? [$funnelStart, $funnelEnd] : [];

    $fc = $pdo->prepare("SELECT COUNT(*) FROM customers $funnelCondCust");
    $fc->execute($funnelArgs);
    $funnelCustomerCount = (int)$fc->fetchColumn();

    $fo = $pdo->prepare("SELECT COUNT(*) FROM opportunities $funnelCondOpp");
    $fo->execute($funnelArgs);
    $funnelOppCount = (int)$fo->fetchColumn();

    $fwon = $pdo->prepare("SELECT COUNT(*) FROM opportunities $funnelCondOpp" . ($funnelCondOpp ? ' AND ' : 'WHERE ') . "status IN ('pending_payment','completed','delivering') AND delivery_completed_at IS NOT NULL");
    $fwon->execute($funnelArgs);
    $funnelWonCount = (int)$fwon->fetchColumn();

    // 唯一客户数：仅同窗口内创建的客户（避免窗口内商机服务老客户导致比率穿顶）
    // 即"同期客群转化"：本月新客户里产生商机的、成交的占比
    $cohortFilter = $funnelStart
        ? "customer_id IN (SELECT id FROM customers WHERE created_at BETWEEN ? AND ?)"
        : "customer_id > 0";
    $cohortArgs = $funnelStart ? array_merge($funnelArgs, [$funnelStart, $funnelEnd]) : [];

    $foCust = $pdo->prepare("SELECT COUNT(DISTINCT customer_id) FROM opportunities $funnelCondOpp" . ($funnelCondOpp ? ' AND ' : 'WHERE ') . $cohortFilter);
    $foCust->execute($cohortArgs);
    $funnelOppCustCount = (int)$foCust->fetchColumn();

    $fwCust = $pdo->prepare("SELECT COUNT(DISTINCT customer_id) FROM opportunities $funnelCondOpp" . ($funnelCondOpp ? ' AND ' : 'WHERE ') . $cohortFilter . " AND status IN ('pending_payment','completed','delivering') AND delivery_completed_at IS NOT NULL");
    $fwCust->execute($cohortArgs);
    $funnelWonCustCount = (int)$fwCust->fetchColumn();

    // 商机阶段细分（按时间窗内创建）
    // developing 里 signed_at 非空 → 归到 'signed' 桶
    $fbs = $pdo->prepare("SELECT
        CASE WHEN status='developing' AND signed_at IS NOT NULL AND signed_at != '' THEN 'signed' ELSE status END AS status,
        COUNT(*) c
        FROM opportunities $funnelCondOpp
        GROUP BY CASE WHEN status='developing' AND signed_at IS NOT NULL AND signed_at != '' THEN 'signed' ELSE status END");
    $fbs->execute($funnelArgs);
    $funnelByStatus = ['developing' => 0, 'signed' => 0, 'delivering' => 0, 'pending_payment' => 0, 'completed' => 0];
    foreach ($fbs as $r) { if (isset($funnelByStatus[$r['status']])) $funnelByStatus[$r['status']] = (int)$r['c']; }

    // 已交付桶的金额（按币种分桶）
    $deliveredCompletedAmount = 0; $deliveredCompletedAmountCNY = 0;
    $deliveredAwaitingAmount = 0; $deliveredAwaitingAmountCNY = 0;
    $dvAmt = $pdo->query("
        SELECT bucket, ccy, SUM(total) amt FROM (
            SELECT CASE WHEN paid >= total AND total > 0 THEN 'completed' ELSE 'awaiting' END as bucket,
                   ccy, total
            FROM (
                SELECT o.total_amount as total,
                       UPPER(COALESCE(o.currency,'IDR')) as ccy,
                       COALESCE((SELECT SUM(actual_amount) FROM opportunity_payments WHERE opportunity_id=o.id AND status='confirmed'), 0) as paid
                FROM opportunities o
                WHERE o.delivery_completed_at IS NOT NULL
                  AND o.status IN ('pending_payment', 'completed')
            )
        )
        GROUP BY bucket, ccy
    ");
    foreach ($dvAmt as $row) {
        $isCny = $row['ccy'] === 'CNY';
        if ($row['bucket'] === 'completed') {
            if ($isCny) $deliveredCompletedAmountCNY += (float)$row['amt'];
            else $deliveredCompletedAmount += (float)$row['amt'];
        } else {
            if ($isCny) $deliveredAwaitingAmountCNY += (float)$row['amt'];
            else $deliveredAwaitingAmount += (float)$row['amt'];
        }
    }

    // Pending payments —— 与"尾款追踪"同口径：已交付且未结清
    $pendingPayments = $pdo->query("
        SELECT o.id, o.name, o.total_amount, COALESCE(o.currency,'IDR') as currency, o.owner, c.name as customer_name
        FROM opportunities o
        LEFT JOIN customers c ON o.customer_id = c.id
        WHERE o.delivery_completed_at IS NOT NULL
          AND o.status IN ('pending_payment', 'completed')
          AND COALESCE((SELECT SUM(actual_amount) FROM opportunity_payments WHERE opportunity_id=o.id AND status='confirmed'), 0) < o.total_amount
        ORDER BY o.delivery_completed_at DESC
        LIMIT 5
    ")->fetchAll();

    // Pending FINAL payments —— 全员视角，与"尾款追踪"对齐：
    // 已交付（delivery_completed_at IS NOT NULL）且 已确认实收 < 应收 才算未结清
    $pfpStmt = $pdo->prepare("
        SELECT o.id, o.name, o.total_amount, COALESCE(o.currency,'IDR') as currency, o.owner,
               c.name as customer_name, c.short_name as customer_short_name, c.group_name as customer_group_name, o.delivery_completed_at,
               COALESCE((SELECT SUM(actual_amount) FROM opportunity_payments WHERE opportunity_id=o.id AND status='confirmed'), 0) as paid_amount
        FROM opportunities o
        LEFT JOIN customers c ON o.customer_id = c.id
        WHERE o.delivery_completed_at IS NOT NULL
          AND o.status IN ('pending_payment', 'completed')
          AND COALESCE((SELECT SUM(actual_amount) FROM opportunity_payments WHERE opportunity_id=o.id AND status='confirmed'), 0) < o.total_amount
        ORDER BY o.delivery_completed_at DESC
        LIMIT 100
    ");
    $pfpStmt->execute();
    $pendingFinalPayments = $pfpStmt->fetchAll();

    // 未产生商机客户提醒：录入超过 7 天、不超过 30 天且尚未关联任何商机的客户
    $sevenDaysAgo = date('Y-m-d H:i:s', strtotime('-7 days'));
    $thirtyDaysAgo = date('Y-m-d H:i:s', strtotime('-30 days'));
    $cwoStmt = $pdo->prepare("
        SELECT c.id, c.name, c.short_name, c.group_name, c.created_at, c.created_by_name
        FROM customers c
        WHERE c.created_at < ?
          AND c.created_at >= ?
          AND NOT EXISTS (SELECT 1 FROM opportunities o WHERE o.customer_id = c.id)
        ORDER BY c.created_at DESC
        LIMIT 50
    ");
    $cwoStmt->execute([$sevenDaysAgo, $thirtyDaysAgo]);
    $customersWithoutOpp = $cwoStmt->fetchAll();

    // 未转化商机提醒：创建超过 7 天但仍处于 developing（未转交付）的商机
    $uoStmt = $pdo->prepare("
        SELECT o.id, o.name, o.owner, o.created_at,
               c.short_name as customer_short, c.name as customer_name, c.group_name as customer_group_name
        FROM opportunities o
        LEFT JOIN customers c ON o.customer_id = c.id
        WHERE o.status = 'developing'
          AND o.created_at < ?
        ORDER BY o.created_at DESC
        LIMIT 50
    ");
    $uoStmt->execute([$sevenDaysAgo]);
    $unconvertedOpportunities = $uoStmt->fetchAll();

    // 我作为销售经理：待我审批的 0% 首款（销售组成员的商机）
    $myZeroAdvancePending = [];
    try {
        $sql = "SELECT op.id as payment_id, op.payment_ratio, op.amount, op.created_at,
                       o.id as opportunity_id, o.name as opp_name, o.owner as opp_owner,
                       c.name as customer_name
                FROM opportunity_payments op
                JOIN opportunities o ON op.opportunity_id = o.id
                LEFT JOIN customers c ON o.customer_id = c.id
                JOIN users u ON u.name = o.owner
                JOIN sales_teams st ON st.id = u.team_id
                WHERE st.manager_id = ?
                  AND op.status = 'pending'
                  AND (op.payment_ratio LIKE '0%' OR op.amount <= 0)
                ORDER BY op.created_at DESC
                LIMIT 20";
        $st = $pdo->prepare($sql);
        $st->execute([$userId]);
        $myZeroAdvancePending = $st->fetchAll() ?: [];
    } catch (PDOException $e) {
        error_log('myZeroAdvancePending query failed: ' . $e->getMessage());
    }

    jsonResponse([
        'success' => true,
        'data' => [
            'contractCount' => $contractCount,
            'customerCount' => $customerCount,
            'totalRevenue' => $totalRevenue,
            'totalRevenueCNY' => $totalRevenueCNY,
            'recentOpportunities' => $recentOpportunities,
            'recentCustomers' => $recentCustomers,
            'recentActivities' => $recentActivities,
            // Enhanced
            'oppTotal' => $oppTotal,
            'oppByStatus' => $oppStatusMap,
            'oppValueByStatus' => $oppValueByStatus,
            'oppValueByStatusCNY' => $oppValueByStatusCNY,
            'pipelineValue' => $pipelineValue,
            'pipelineValueCNY' => $pipelineValueCNY,
            'oppByPool' => $oppPoolMap,
            'monthlyRevenue' => $monthlyRevenue,
            'revenueThisMonth' => $revenueThisMonth,
            'revenueThisMonthCNY' => $revenueThisMonthCNY,
            'revenueLastMonth' => $revenueLastMonth,
            'revenueLastMonthCNY' => $revenueLastMonthCNY,
            'revenueGrowth' => $revenueGrowth,
            'topSalesMonth' => $tsMonth,
            'execRanking' => $execRanking,
            'execRankingMonth' => $execMonth,
            'execRankingTeam' => $execTeam,
            'newCustomersThisMonth' => (int)$newCustomersThisMonth,
            'newOppsThisMonth' => (int)$newOppsThisMonth,
            'wonThisMonthCount' => (int)($wonThisMonth['c'] ?? 0),
            'wonThisMonthAmount' => (float)($wonThisMonth['a'] ?? 0),
            'wonThisMonthAmountCNY' => (float)($wonThisMonth['a_cny'] ?? 0),
            'deliveryByStatus' => $deliveryMap,
            'deliveryTotal' => $deliveryTotal,
            'deliveryCompletionRate' => $deliveryCompletionRate,
            'overdueTasks' => $overdueTasks,
            'overdueCount' => $overdueCount,
            'topSales' => $topSales,
            'topSalesByRevenue' => $topSalesByRevenue,
            'pendingPayments' => $pendingPayments,
            'pendingFinalPayments' => $pendingFinalPayments,
            'deliveredCompletedCount' => $deliveredCompletedCount,
            'deliveredAwaitingCount' => $deliveredAwaitingCount,
            'funnelPeriod' => $funnelPeriod,
            'funnelCustomerCount' => $funnelCustomerCount,
            'funnelOppCount' => $funnelOppCount,
            'funnelOppCustCount' => $funnelOppCustCount,
            'funnelWonCount' => $funnelWonCount,
            'funnelWonCustCount' => $funnelWonCustCount,
            'funnelByStatus' => $funnelByStatus,
            'deliveredCompletedAmount' => $deliveredCompletedAmount,
            'deliveredCompletedAmountCNY' => $deliveredCompletedAmountCNY,
            'deliveredAwaitingAmount' => $deliveredAwaitingAmount,
            'deliveredAwaitingAmountCNY' => $deliveredAwaitingAmountCNY,
            'customersWithoutOpp' => $customersWithoutOpp,
            'unconvertedOpportunities' => $unconvertedOpportunities,
            'myZeroAdvancePending' => $myZeroAdvancePending,
            'recentDailyReports' => $recentDailyReports,
            'recentOppFollowups' => $recentOppFollowups,
            'myName' => $myName,
        ],
    ]);
}

// ==================== BUSINESS ANALYTICS (经营分析) ====================
// 说明：
// 1. 所有金额仅统计 currency='IDR' 的记录，简化多币种问题；计数不区分币种。
// 2. 排除「代缴美金单」类订单（products.subcategory='代缴'），因这类是纯代付
//    政府费用、无利润、金额巨大会严重扭曲业务分析。注意保留「代缴员工社保」
//    （subcategory='代缴员工社保'）——那是月费型服务属正常业务。

// 子查询片段：该 opportunity_id 是否含任何「代缴美金单」报价项。
// 用在 WHERE 中：opp_id_column NOT IN (analyticsExcludedOppSubquery())
function analyticsExcludedOppSubquery(): string {
    return "SELECT DISTINCT qi.opportunity_id
            FROM quotation_items qi
            JOIN products p ON qi.product_id = p.id
            WHERE p.subcategory = '代缴'";
}

// 诊断：返回底层数据分布，帮排查为什么经营数据显示 0
function handleDebugAnalytics($pdo) {
    verifyToken();

    $start = (string)($_GET['start'] ?? date('Y-m-d', strtotime('monday this week')));
    $end = (string)($_GET['end'] ?? date('Y-m-d', strtotime('sunday this week')));
    $startFull = jktLocalToUtc($start . ' 00:00:00');
    $endPlus = jktLocalToUtc($end . ' 23:59:59');

    $result = [
        'server_time' => [
            'server_now_iso' => date('c'),
            'server_tz' => date_default_timezone_get(),
            'jkt_now' => (new DateTime('now', new DateTimeZone('Asia/Jakarta')))->format('Y-m-d H:i:s'),
            'requested_range_jkt' => ['start' => $start, 'end' => $end],
            'translated_utc_range' => ['start' => $startFull, 'end' => $endPlus],
        ],
        'totals' => [
            'opportunities_total' => (int)$pdo->query("SELECT COUNT(*) FROM opportunities")->fetchColumn(),
            'opportunities_in_range' => (int)(function() use ($pdo, $startFull, $endPlus) {
                $s = $pdo->prepare("SELECT COUNT(*) FROM opportunities WHERE created_at BETWEEN ? AND ?");
                $s->execute([$startFull, $endPlus]);
                return $s->fetchColumn();
            })(),
            'excluded_by_daijiao' => (int)(function() use ($pdo) {
                $sql = "SELECT COUNT(*) FROM (" . analyticsExcludedOppSubquery() . ")";
                return $pdo->query($sql)->fetchColumn();
            })(),
            'opp_count_in_range_after_exclude' => (int)(function() use ($pdo, $startFull, $endPlus) {
                $excl = analyticsExcludedOppSubquery();
                $s = $pdo->prepare("SELECT COUNT(*) FROM opportunities WHERE created_at BETWEEN ? AND ? AND id NOT IN ($excl)");
                $s->execute([$startFull, $endPlus]);
                return $s->fetchColumn();
            })(),
        ],
        'samples' => [
            'latest_5_opps' => $pdo->query("SELECT id, name, owner, currency, total_amount, status, created_at FROM opportunities ORDER BY id DESC LIMIT 5")->fetchAll(),
        ],
    ];
    jsonResponse(['success' => true, 'data' => $result]);
}

// 把本地日期（默认 JKT, UTC+7）转成 UTC 字符串，与 SQLite (datetime('now','+7 hours'))（UTC）直接比较
function jktLocalToUtc(string $localDT): string {
    try {
        $d = new DateTime($localDT, new DateTimeZone('Asia/Jakarta'));
        $d->setTimezone(new DateTimeZone('UTC'));
        return $d->format('Y-m-d H:i:s');
    } catch (Exception $e) {
        return $localDT;
    }
}

// 核心概要聚合（给定时间区间），返回 summary 结构；用于本期 / 环比 / 同比 三套
function computeAnalyticsSummary($pdo, string $start, string $end): array {
    $startFull = jktLocalToUtc($start . ' 00:00:00');
    $endPlus = jktLocalToUtc($end . ' 23:59:59');

    // 回款字段探测：confirmed_at 优先，无则 paid_at
    static $dateCol = null;
    if ($dateCol === null) {
        $dateCol = 'paid_at';
        try {
            $col = $pdo->query("PRAGMA table_info(opportunity_payments)")->fetchAll();
            foreach ($col as $c) if ($c['name'] === 'confirmed_at') { $dateCol = 'confirmed_at'; break; }
        } catch (PDOException $e) {}
    }

    $exclOpp = analyticsExcludedOppSubquery();

    // 按币种分桶（IDR / CNY），同时保留原 c/amt 作 IDR 兼容字段
    $s1 = $pdo->prepare("SELECT UPPER(COALESCE(currency,'IDR')) ccy, COUNT(*) c, COALESCE(SUM(total_amount),0) amt
                          FROM opportunities WHERE created_at BETWEEN ? AND ?
                            AND id NOT IN ($exclOpp)
                          GROUP BY UPPER(COALESCE(currency,'IDR'))");
    $s1->execute([$startFull, $endPlus]);
    $new = ['c' => 0, 'amt' => 0, 'amt_cny' => 0];
    foreach ($s1 as $r) {
        $new['c'] += (int)$r['c'];
        if ($r['ccy'] === 'CNY') $new['amt_cny'] += (float)$r['amt'];
        else $new['amt'] += (float)$r['amt'];
    }

    // 成交商机：本期内拿到首笔确认到账的商机（与个人/团队排行同口径）
    $s2 = $pdo->prepare("SELECT UPPER(COALESCE(o.currency,'IDR')) ccy, COUNT(*) c, COALESCE(SUM(o.total_amount),0) amt
                          FROM opportunities o
                          JOIN (
                              SELECT opportunity_id, MIN($dateCol) AS first_paid_at
                              FROM opportunity_payments
                              WHERE status='confirmed' AND $dateCol IS NOT NULL AND $dateCol != ''
                              GROUP BY opportunity_id
                          ) fp ON fp.opportunity_id = o.id
                          WHERE fp.first_paid_at BETWEEN ? AND ?
                            AND o.id NOT IN ($exclOpp)
                          GROUP BY UPPER(COALESCE(o.currency,'IDR'))");
    $s2->execute([$startFull, $endPlus]);
    $won = ['c' => 0, 'amt' => 0, 'amt_cny' => 0];
    foreach ($s2 as $r) {
        $won['c'] += (int)$r['c'];
        if ($r['ccy'] === 'CNY') $won['amt_cny'] += (float)$r['amt'];
        else $won['amt'] += (float)$r['amt'];
    }

    // 营收按"实收币种"分桶（payment_method 推断），不用 quotation_currency
    $actualCcySql = "CASE WHEN LOWER(op.payment_method) LIKE 'idr%' THEN 'IDR'
                          WHEN LOWER(op.payment_method) LIKE 'rmb%' THEN 'CNY'
                          ELSE UPPER(COALESCE(op.quotation_currency, o.currency, 'IDR')) END";
    $s3 = $pdo->prepare("SELECT $actualCcySql ccy, COALESCE(SUM(COALESCE(op.actual_amount, op.amount, 0)),0) amt
                          FROM opportunity_payments op
                          LEFT JOIN opportunities o ON op.opportunity_id = o.id
                          WHERE op.$dateCol BETWEEN ? AND ?
                            AND op.opportunity_id NOT IN ($exclOpp)
                          GROUP BY $actualCcySql");
    $s3->execute([$startFull, $endPlus]);
    $rev = 0; $revCny = 0;
    foreach ($s3 as $r) {
        if ($r['ccy'] === 'CNY') $revCny += (float)$r['amt'];
        else $rev += (float)$r['amt'];
    }

    $s4 = $pdo->prepare("SELECT COALESCE(SUM(commission),0)
                          FROM opportunity_profits WHERE locked_at BETWEEN ? AND ?
                            AND opportunity_id NOT IN ($exclOpp)");
    $s4->execute([$startFull, $endPlus]);
    $commL = (float)$s4->fetchColumn();

    $s5 = $pdo->prepare("SELECT COALESCE(SUM(commission),0)
                          FROM opportunity_profits WHERE released_at BETWEEN ? AND ?
                            AND opportunity_id NOT IN ($exclOpp)");
    $s5->execute([$startFull, $endPlus]);
    $commR = (float)$s5->fetchColumn();

    $s6 = $pdo->prepare("SELECT COALESCE(SUM(commission),0)
                          FROM executor_commissions WHERE locked_at BETWEEN ? AND ?
                            AND opportunity_id NOT IN ($exclOpp)");
    $s6->execute([$startFull, $endPlus]);
    $ecL = (float)$s6->fetchColumn();

    $s7 = $pdo->prepare("SELECT COALESCE(SUM(commission),0)
                          FROM executor_commissions WHERE released_at BETWEEN ? AND ?
                            AND opportunity_id NOT IN ($exclOpp)");
    $s7->execute([$startFull, $endPlus]);
    $ecR = (float)$s7->fetchColumn();

    $s8 = $pdo->prepare("SELECT COUNT(*) FROM delivery_tasks
                          WHERE status='completed' AND completed_at BETWEEN ? AND ?
                            AND opportunity_id NOT IN ($exclOpp)");
    $s8->execute([$startFull, $endPlus]);
    $doneTasks = (int)$s8->fetchColumn();

    return [
        'new_opps_count' => (int)$new['c'],
        'new_opps_amount' => (float)$new['amt'],
        'new_opps_amount_cny' => (float)$new['amt_cny'],
        'won_opps_count' => (int)$won['c'],
        'won_opps_amount' => (float)$won['amt'],
        'won_opps_amount_cny' => (float)$won['amt_cny'],
        'revenue' => $rev,
        'revenue_cny' => $revCny,
        'sales_commission_locked' => $commL,
        'sales_commission_released' => $commR,
        'executor_commission_locked' => $ecL,
        'executor_commission_released' => $ecR,
        'completed_tasks' => $doneTasks,
    ];
}

// 日度趋势（按 DATE(...) 分组）：返回 [{date, new_opps_count, new_opps_amount, revenue, won_opps_count, completed_tasks}]
function computeAnalyticsTrend($pdo, string $start, string $end): array {
    $startFull = jktLocalToUtc($start . ' 00:00:00');
    $endPlus = jktLocalToUtc($end . ' 23:59:59');

    // 生成日期序列（SQLite 无 generate_series，用 PHP 先预填，再按 date 填数）
    $out = [];
    $d = strtotime($start);
    $endT = strtotime($end);
    while ($d <= $endT) {
        $key = date('Y-m-d', $d);
        $out[$key] = [
            'date' => $key,
            'new_opps_count' => 0,
            'new_opps_amount' => 0,
            'new_opps_amount_cny' => 0,
            'won_opps_count' => 0,
            'won_opps_amount' => 0,
            'won_opps_amount_cny' => 0,
            'revenue' => 0,
            'revenue_cny' => 0,
            'completed_tasks' => 0,
        ];
        $d = strtotime('+1 day', $d);
    }

    $exclOpp = analyticsExcludedOppSubquery();

    // 新增商机（按 currency 分桶）
    $a = $pdo->prepare("SELECT DATE(created_at, '+7 hours') d, UPPER(COALESCE(currency,'IDR')) ccy,
                               COUNT(*) c, COALESCE(SUM(total_amount),0) amt
                        FROM opportunities WHERE created_at BETWEEN ? AND ?
                          AND id NOT IN ($exclOpp)
                        GROUP BY DATE(created_at, '+7 hours'), UPPER(COALESCE(currency,'IDR'))");
    $a->execute([$startFull, $endPlus]);
    foreach ($a->fetchAll() as $r) {
        if (!isset($out[$r['d']])) continue;
        $out[$r['d']]['new_opps_count'] += (int)$r['c'];
        if ($r['ccy'] === 'CNY') $out[$r['d']]['new_opps_amount_cny'] += (float)$r['amt'];
        else $out[$r['d']]['new_opps_amount'] += (float)$r['amt'];
    }
    // 回款字段探测：confirmed_at 优先，无则 paid_at
    $dateCol = 'paid_at';
    try {
        $col = $pdo->query("PRAGMA table_info(opportunity_payments)")->fetchAll();
        foreach ($col as $c) if ($c['name'] === 'confirmed_at') { $dateCol = 'confirmed_at'; break; }
    } catch (PDOException $e) {}

    // 成交（按 currency 分桶）—— 与个人/团队排行同口径：按"首笔确认到账"日期归集
    $b = $pdo->prepare("SELECT DATE(fp.first_paid_at, '+7 hours') d, UPPER(COALESCE(o.currency,'IDR')) ccy,
                               COUNT(*) c, COALESCE(SUM(o.total_amount),0) amt
                        FROM opportunities o
                        JOIN (
                            SELECT opportunity_id, MIN($dateCol) AS first_paid_at
                            FROM opportunity_payments
                            WHERE status='confirmed' AND $dateCol IS NOT NULL AND $dateCol != ''
                            GROUP BY opportunity_id
                        ) fp ON fp.opportunity_id = o.id
                        WHERE fp.first_paid_at BETWEEN ? AND ?
                          AND o.id NOT IN ($exclOpp)
                        GROUP BY DATE(fp.first_paid_at, '+7 hours'), UPPER(COALESCE(o.currency,'IDR'))");
    $b->execute([$startFull, $endPlus]);
    foreach ($b->fetchAll() as $r) {
        if (!isset($out[$r['d']])) continue;
        $out[$r['d']]['won_opps_count'] += (int)$r['c'];
        if ($r['ccy'] === 'CNY') $out[$r['d']]['won_opps_amount_cny'] += (float)$r['amt'];
        else $out[$r['d']]['won_opps_amount'] += (float)$r['amt'];
    }
    // 回款（按"实收币种"分桶：payment_method 推断）
    $actualCcySql = "CASE WHEN LOWER(op.payment_method) LIKE 'idr%' THEN 'IDR'
                          WHEN LOWER(op.payment_method) LIKE 'rmb%' THEN 'CNY'
                          ELSE UPPER(COALESCE(op.quotation_currency, o.currency, 'IDR')) END";
    $c = $pdo->prepare("SELECT DATE(op.$dateCol, '+7 hours') d, $actualCcySql ccy,
                               COALESCE(SUM(COALESCE(op.actual_amount, op.amount, 0)),0) amt
                        FROM opportunity_payments op
                        LEFT JOIN opportunities o ON op.opportunity_id = o.id
                        WHERE op.$dateCol BETWEEN ? AND ?
                          AND op.opportunity_id NOT IN ($exclOpp)
                        GROUP BY DATE(op.$dateCol, '+7 hours'), $actualCcySql");
    $c->execute([$startFull, $endPlus]);
    foreach ($c->fetchAll() as $r) {
        if (!isset($out[$r['d']])) continue;
        if ($r['ccy'] === 'CNY') $out[$r['d']]['revenue_cny'] += (float)$r['amt'];
        else $out[$r['d']]['revenue'] += (float)$r['amt'];
    }
    // 完成任务
    $dd = $pdo->prepare("SELECT DATE(completed_at, '+7 hours') d, COUNT(*) c
                         FROM delivery_tasks WHERE status='completed' AND completed_at BETWEEN ? AND ?
                           AND opportunity_id NOT IN ($exclOpp)
                         GROUP BY DATE(completed_at, '+7 hours')");
    $dd->execute([$startFull, $endPlus]);
    foreach ($dd->fetchAll() as $r) {
        if (isset($out[$r['d']])) $out[$r['d']]['completed_tasks'] = (int)$r['c'];
    }

    return array_values($out);
}

function handleGetAnalytics($pdo) {
    $userId = verifyToken();
    $role = getUserRole($pdo, $userId);
    $isManager = in_array($role, ['admin', 'finance_team', 'sales_manager']);
    // 非管理角色只能看自己
    $onlySelf = !$isManager;

    $start = (string)($_GET['start'] ?? '');
    $end = (string)($_GET['end'] ?? '');
    if ($start === '' || $end === '') {
        jsonResponse(['success' => false, 'errorMessage' => 'start/end required (YYYY-MM-DD)'], 400);
    }
    // 保证 end 包含全天；雅加达本地时间转 UTC 与 SQLite (datetime('now','+7 hours')) 比较
    $startFull = jktLocalToUtc($start . ' 00:00:00');
    $endPlus = jktLocalToUtc($end . ' 23:59:59');

    // 获取所有销售 / 执行人（含团队信息），便于"无数据也占位"
    $salesUsers = $pdo->query("SELECT u.id, u.name, u.username, u.role, u.team_id, t.name as team_name
                               FROM users u LEFT JOIN sales_teams t ON u.team_id=t.id
                               WHERE u.role IN ('sales','sales_manager')
                               ORDER BY t.name, u.name")->fetchAll();
    $execRoles = ['visa_team', 'legal_team', 'tax_team', 'dispatcher'];
    $execInPH = implode(',', array_fill(0, count($execRoles), '?'));
    $exs = $pdo->prepare("SELECT id, name, username, role FROM users WHERE role IN ($execInPH) ORDER BY role, name");
    $exs->execute($execRoles);
    $execUsers = $exs->fetchAll();

    $myName = getCurrentUserName($pdo);

    $exclOpp = analyticsExcludedOppSubquery();

    // ---- 按销售聚合（全部排除代缴美金单商机）----
    // 所有金额按 currency 分桶：map[owner][CNY|IDR] = amount；数量 map[owner] = count（不分币种）
    $newOpp = $pdo->prepare("SELECT owner, UPPER(COALESCE(currency,'IDR')) ccy, COUNT(*) c, SUM(total_amount) amt
                             FROM opportunities WHERE created_at BETWEEN ? AND ?
                               AND id NOT IN ($exclOpp)
                             GROUP BY owner, UPPER(COALESCE(currency,'IDR'))");
    $newOpp->execute([$startFull, $endPlus]);
    $mapNewCount = []; $mapNewAmt = [];
    foreach ($newOpp->fetchAll() as $r) {
        $o = (string)$r['owner']; $c = (string)$r['ccy'];
        $mapNewCount[$o] = ($mapNewCount[$o] ?? 0) + (int)$r['c'];
        $mapNewAmt[$o][$c] = (float)$r['amt'];
    }

    // confirmed_at 列检测（成交口径 + 回款口径都用到，提前到这里）
    $hasConfirmedAt = false;
    try {
        $col = $pdo->query("PRAGMA table_info(opportunity_payments)")->fetchAll();
        foreach ($col as $c) if ($c['name'] === 'confirmed_at') { $hasConfirmedAt = true; break; }
    } catch (PDOException $e) {}
    $dateCol = $hasConfirmedAt ? 'confirmed_at' : 'paid_at';

    // 成交商机：本期内拿到「首笔确认到账」的商机（哪怕只是部分收款）
    // 成交时间 = 该商机首笔 confirmed 收款的确认时间；成交金额 = 商机报价总额
    $wonOpp = $pdo->prepare("SELECT o.owner, UPPER(COALESCE(o.currency,'IDR')) ccy, COUNT(*) c, SUM(o.total_amount) amt
                             FROM opportunities o
                             JOIN (
                                 SELECT opportunity_id, MIN($dateCol) AS first_paid_at
                                 FROM opportunity_payments
                                 WHERE status='confirmed' AND $dateCol IS NOT NULL AND $dateCol != ''
                                 GROUP BY opportunity_id
                             ) fp ON fp.opportunity_id = o.id
                             WHERE fp.first_paid_at BETWEEN ? AND ?
                               AND o.id NOT IN ($exclOpp)
                             GROUP BY o.owner, UPPER(COALESCE(o.currency,'IDR'))");
    $wonOpp->execute([$startFull, $endPlus]);
    $mapWonCount = []; $mapWonAmt = [];
    foreach ($wonOpp->fetchAll() as $r) {
        $o = (string)$r['owner']; $c = (string)$r['ccy'];
        $mapWonCount[$o] = ($mapWonCount[$o] ?? 0) + (int)$r['c'];
        $mapWonAmt[$o][$c] = (float)$r['amt'];
    }

    // 明细列表（供前端 hover 弹卡片）：每个 owner 的新增 / 成交 / 执行中商机名称 + 客户群名 + 金额
    $newList = $pdo->prepare("SELECT o.owner, o.id, o.name, o.total_amount, UPPER(COALESCE(o.currency,'IDR')) ccy,
                                     c.group_name AS customer_group_name
                              FROM opportunities o LEFT JOIN customers c ON o.customer_id = c.id
                              WHERE o.created_at BETWEEN ? AND ?
                                AND o.id NOT IN ($exclOpp)
                              ORDER BY o.created_at DESC");
    $newList->execute([$startFull, $endPlus]);
    $mapNewList = [];
    foreach ($newList->fetchAll() as $r) {
        $mapNewList[(string)$r['owner']][] = [
            'id' => (int)$r['id'], 'name' => (string)$r['name'],
            'amount' => (float)$r['total_amount'], 'currency' => (string)$r['ccy'],
            'customer_group_name' => (string)($r['customer_group_name'] ?? ''),
        ];
    }
    $wonListStmt = $pdo->prepare("SELECT o.owner, o.id, o.name, o.total_amount, UPPER(COALESCE(o.currency,'IDR')) ccy,
                                         c.group_name AS customer_group_name, fp.first_paid_at
                                  FROM opportunities o
                                  LEFT JOIN customers c ON o.customer_id = c.id
                                  JOIN (
                                      SELECT opportunity_id, MIN($dateCol) AS first_paid_at
                                      FROM opportunity_payments
                                      WHERE status='confirmed' AND $dateCol IS NOT NULL AND $dateCol != ''
                                      GROUP BY opportunity_id
                                  ) fp ON fp.opportunity_id = o.id
                                  WHERE fp.first_paid_at BETWEEN ? AND ?
                                    AND o.id NOT IN ($exclOpp)
                                  ORDER BY fp.first_paid_at DESC");
    $wonListStmt->execute([$startFull, $endPlus]);
    $mapWonList = [];
    foreach ($wonListStmt->fetchAll() as $r) {
        $mapWonList[(string)$r['owner']][] = [
            'id' => (int)$r['id'], 'name' => (string)$r['name'],
            'amount' => (float)$r['total_amount'], 'currency' => (string)$r['ccy'],
            'customer_group_name' => (string)($r['customer_group_name'] ?? ''),
        ];
    }

    // 执行中商机（当前快照，status='delivering'，不按时间窗过滤）
    $inProgStmt = $pdo->prepare("SELECT o.owner, o.id, o.name, o.total_amount, UPPER(COALESCE(o.currency,'IDR')) ccy,
                                        c.group_name AS customer_group_name
                                 FROM opportunities o LEFT JOIN customers c ON o.customer_id = c.id
                                 WHERE o.status='delivering' AND o.id NOT IN ($exclOpp)
                                 ORDER BY o.status_changed_at DESC");
    $inProgStmt->execute();
    $mapInProgList = []; $mapInProgCount = [];
    foreach ($inProgStmt->fetchAll() as $r) {
        $o = (string)$r['owner'];
        $mapInProgCount[$o] = ($mapInProgCount[$o] ?? 0) + 1;
        $mapInProgList[$o][] = [
            'id' => (int)$r['id'], 'name' => (string)$r['name'],
            'amount' => (float)$r['total_amount'], 'currency' => (string)$r['ccy'],
            'customer_group_name' => (string)($r['customer_group_name'] ?? ''),
        ];
    }

    // $dateCol 已在上方成交口径处检测
    $rev = $pdo->prepare("SELECT o.owner, UPPER(COALESCE(op.quotation_currency, o.currency, 'IDR')) ccy, SUM(op.amount) amt
                          FROM opportunity_payments op JOIN opportunities o ON op.opportunity_id=o.id
                          WHERE op.$dateCol BETWEEN ? AND ?
                            AND o.id NOT IN ($exclOpp)
                          GROUP BY o.owner, UPPER(COALESCE(op.quotation_currency, o.currency, 'IDR'))");
    $rev->execute([$startFull, $endPlus]);
    $mapRev = [];
    foreach ($rev->fetchAll() as $r) $mapRev[(string)$r['owner']][(string)$r['ccy']] = (float)$r['amt'];

    $commLocked = $pdo->prepare("SELECT owner, UPPER(COALESCE(currency,'IDR')) ccy, SUM(commission) amt
                                 FROM opportunity_profits WHERE locked_at BETWEEN ? AND ?
                                   AND opportunity_id NOT IN ($exclOpp)
                                 GROUP BY owner, UPPER(COALESCE(currency,'IDR'))");
    $commLocked->execute([$startFull, $endPlus]);
    $mapCommLocked = [];
    foreach ($commLocked->fetchAll() as $r) $mapCommLocked[(string)$r['owner']][(string)$r['ccy']] = (float)$r['amt'];

    $commReleased = $pdo->prepare("SELECT owner, UPPER(COALESCE(currency,'IDR')) ccy, SUM(commission) amt
                                   FROM opportunity_profits WHERE released_at BETWEEN ? AND ?
                                     AND opportunity_id NOT IN ($exclOpp)
                                   GROUP BY owner, UPPER(COALESCE(currency,'IDR'))");
    $commReleased->execute([$startFull, $endPlus]);
    $mapCommReleased = [];
    foreach ($commReleased->fetchAll() as $r) $mapCommReleased[(string)$r['owner']][(string)$r['ccy']] = (float)$r['amt'];

    // 合成 by_sales + by_sales_team：金额字段拆成 _cny / _idr 两份
    $bySales = [];
    $teamAgg = [];
    $amtKeys = ['new_opps_amount', 'won_opps_amount', 'revenue', 'commission_locked', 'commission_released'];
    foreach ($salesUsers as $u) {
        if ($onlySelf && (string)$u['name'] !== $myName) continue;
        $n = (string)$u['name'];
        $row = [
            'user_id' => (int)$u['id'],
            'name' => $n,
            'role' => (string)$u['role'],
            'team_id' => (int)$u['team_id'],
            'team_name' => (string)($u['team_name'] ?? ''),
            'new_opps_count' => $mapNewCount[$n] ?? 0,
            'new_opps_amount_cny' => $mapNewAmt[$n]['CNY'] ?? 0,
            'new_opps_amount_idr' => $mapNewAmt[$n]['IDR'] ?? 0,
            'new_opps_list' => $mapNewList[$n] ?? [],
            'won_opps_count' => $mapWonCount[$n] ?? 0,
            'won_opps_amount_cny' => $mapWonAmt[$n]['CNY'] ?? 0,
            'won_opps_amount_idr' => $mapWonAmt[$n]['IDR'] ?? 0,
            'won_opps_list' => $mapWonList[$n] ?? [],
            'in_progress_count' => $mapInProgCount[$n] ?? 0,
            'in_progress_list' => $mapInProgList[$n] ?? [],
            'revenue_cny' => $mapRev[$n]['CNY'] ?? 0,
            'revenue_idr' => $mapRev[$n]['IDR'] ?? 0,
            'commission_locked_cny' => $mapCommLocked[$n]['CNY'] ?? 0,
            'commission_locked_idr' => $mapCommLocked[$n]['IDR'] ?? 0,
            'commission_released_cny' => $mapCommReleased[$n]['CNY'] ?? 0,
            'commission_released_idr' => $mapCommReleased[$n]['IDR'] ?? 0,
        ];
        // 向后兼容（旧前端仍读 *_amount / revenue）：用 cny + idr 合计
        foreach ($amtKeys as $k) $row[$k] = ($row[$k . '_cny'] ?? 0) + ($row[$k . '_idr'] ?? 0);
        $bySales[] = $row;
        $tkey = $row['team_id'] ?: 0;
        if (!isset($teamAgg[$tkey])) {
            $teamAgg[$tkey] = [
                'team_id' => $tkey,
                'team_name' => $row['team_name'] ?: '（未分组）',
                'manager_name' => '',
                'members' => 0,
                'new_opps_count' => 0, 'won_opps_count' => 0,
            ];
            foreach ($amtKeys as $k) {
                $teamAgg[$tkey][$k.'_cny'] = 0;
                $teamAgg[$tkey][$k.'_idr'] = 0;
                $teamAgg[$tkey][$k] = 0;
            }
        }
        $teamAgg[$tkey]['members']++;
        $teamAgg[$tkey]['new_opps_count'] += $row['new_opps_count'];
        $teamAgg[$tkey]['won_opps_count'] += $row['won_opps_count'];
        foreach ($amtKeys as $k) {
            $teamAgg[$tkey][$k.'_cny'] += $row[$k.'_cny'];
            $teamAgg[$tkey][$k.'_idr'] += $row[$k.'_idr'];
            $teamAgg[$tkey][$k] += $row[$k];
        }
    }
    // 补 team 的 manager_name
    foreach ($teamAgg as &$t) {
        if ($t['team_id'] <= 0) continue;
        try {
            $m = $pdo->prepare("SELECT u.name FROM sales_teams st LEFT JOIN users u ON st.manager_id=u.id WHERE st.id=?");
            $m->execute([$t['team_id']]);
            $t['manager_name'] = (string)($m->fetchColumn() ?: '');
        } catch (PDOException $e) {}
    }
    unset($t);
    $bySalesTeam = array_values($teamAgg);

    // ---- 按执行人聚合（排除代缴美金单商机下的任务与绩效）----
    $doneTask = $pdo->prepare("SELECT assigned_to, assigned_to_name, COUNT(*) c
                               FROM delivery_tasks
                               WHERE status='completed' AND completed_at BETWEEN ? AND ?
                                 AND assigned_to > 0
                                 AND opportunity_id NOT IN ($exclOpp)
                               GROUP BY assigned_to");
    $doneTask->execute([$startFull, $endPlus]);
    $mapDone = [];
    foreach ($doneTask->fetchAll() as $r) $mapDone[(int)$r['assigned_to']] = ['count' => (int)$r['c'], 'name' => (string)$r['assigned_to_name']];

    // 在处理（快照，与区间无关，但仍排除代缴）
    $inProg = $pdo->query("SELECT assigned_to, COUNT(*) c FROM delivery_tasks
                           WHERE status IN ('assigned','in_progress') AND assigned_to > 0
                             AND opportunity_id NOT IN ($exclOpp)
                           GROUP BY assigned_to")->fetchAll();
    $mapInProg = [];
    foreach ($inProg as $r) $mapInProg[(int)$r['assigned_to']] = (int)$r['c'];

    $avgDays = $pdo->prepare("SELECT assigned_to,
                                     AVG(julianday(completed_at) - julianday(assigned_at)) d
                              FROM delivery_tasks
                              WHERE status='completed' AND completed_at BETWEEN ? AND ?
                                AND assigned_at IS NOT NULL AND assigned_to > 0
                                AND opportunity_id NOT IN ($exclOpp)
                              GROUP BY assigned_to");
    $avgDays->execute([$startFull, $endPlus]);
    $mapAvg = [];
    foreach ($avgDays->fetchAll() as $r) $mapAvg[(int)$r['assigned_to']] = round((float)$r['d'], 1);

    $ecLocked = $pdo->prepare("SELECT executor_id, SUM(commission) amt
                               FROM executor_commissions WHERE locked_at BETWEEN ? AND ?
                                 AND opportunity_id NOT IN ($exclOpp)
                               GROUP BY executor_id");
    $ecLocked->execute([$startFull, $endPlus]);
    $mapEcLocked = [];
    foreach ($ecLocked->fetchAll() as $r) $mapEcLocked[(int)$r['executor_id']] = (float)$r['amt'];

    $ecReleased = $pdo->prepare("SELECT executor_id, SUM(commission) amt
                                 FROM executor_commissions WHERE released_at BETWEEN ? AND ?
                                   AND opportunity_id NOT IN ($exclOpp)
                                 GROUP BY executor_id");
    $ecReleased->execute([$startFull, $endPlus]);
    $mapEcReleased = [];
    foreach ($ecReleased->fetchAll() as $r) $mapEcReleased[(int)$r['executor_id']] = (float)$r['amt'];

    $roleLabel = [
        'visa_team' => '签证组', 'legal_team' => '法务组', 'tax_team' => '财税组',
        'dispatcher' => '中台',
    ];
    $byExecutor = [];
    $execTeamAgg = [];
    foreach ($execUsers as $u) {
        if ($onlySelf && (string)$u['name'] !== $myName) continue;
        $uid = (int)$u['id'];
        $row = [
            'user_id' => $uid,
            'name' => (string)$u['name'],
            'role' => (string)$u['role'],
            'team_label' => $roleLabel[$u['role']] ?? (string)$u['role'],
            'completed_count' => $mapDone[$uid]['count'] ?? 0,
            'in_progress_count' => $mapInProg[$uid] ?? 0,
            'avg_days' => $mapAvg[$uid] ?? null,
            'commission_locked' => $mapEcLocked[$uid] ?? 0,
            'commission_released' => $mapEcReleased[$uid] ?? 0,
        ];
        $byExecutor[] = $row;
        $tkey = $row['team_label'];
        if (!isset($execTeamAgg[$tkey])) {
            $execTeamAgg[$tkey] = [
                'team_label' => $tkey, 'members' => 0,
                'completed_count' => 0, 'in_progress_count' => 0,
                'commission_locked' => 0, 'commission_released' => 0,
            ];
        }
        $execTeamAgg[$tkey]['members']++;
        foreach (['completed_count','in_progress_count','commission_locked','commission_released'] as $k) {
            $execTeamAgg[$tkey][$k] += $row[$k];
        }
    }
    $byExecutorTeam = array_values($execTeamAgg);

    // ---- 总览 ----
    $sumNew = 0; $sumNewAmt = 0;
    $sumWon = 0; $sumWonAmt = 0;
    $sumRev = 0; $sumCommL = 0; $sumCommR = 0;
    foreach ($bySales as $s) {
        $sumNew += $s['new_opps_count'];
        $sumNewAmt += $s['new_opps_amount'];
        $sumWon += $s['won_opps_count'];
        $sumWonAmt += $s['won_opps_amount'];
        $sumRev += $s['revenue'];
        $sumCommL += $s['commission_locked'];
        $sumCommR += $s['commission_released'];
    }
    $sumDone = 0; $sumInProg = 0; $sumEcL = 0; $sumEcR = 0;
    foreach ($byExecutor as $e) {
        $sumDone += $e['completed_count'];
        $sumInProg += $e['in_progress_count'];
        $sumEcL += $e['commission_locked'];
        $sumEcR += $e['commission_released'];
    }

    // 使用统一聚合保持 summary 与下面 compare 同一口径
    $summary = computeAnalyticsSummary($pdo, $start, $end);
    $summary['in_progress_tasks'] = $sumInProg; // 快照（不随区间变化）

    // 环比：紧邻前一段（同长度）
    $lenDays = max(1, (strtotime($end) - strtotime($start)) / 86400 + 1);
    $prevEnd = date('Y-m-d', strtotime($start . ' -1 day'));
    $prevStart = date('Y-m-d', strtotime($prevEnd . ' -' . ($lenDays - 1) . ' day'));
    $summaryPrev = computeAnalyticsSummary($pdo, $prevStart, $prevEnd);

    // 同比：去年同期
    $yoyStart = date('Y-m-d', strtotime($start . ' -1 year'));
    $yoyEnd = date('Y-m-d', strtotime($end . ' -1 year'));
    $summaryYoy = computeAnalyticsSummary($pdo, $yoyStart, $yoyEnd);

    // 趋势
    $trend = computeAnalyticsTrend($pdo, $start, $end);

    // 诊断数据（仅帮助排查数据为什么是 0）
    $debug = [
        'server_tz' => date_default_timezone_get(),
        'server_now_iso' => date('c'),
        'jkt_now' => (new DateTime('now', new DateTimeZone('Asia/Jakarta')))->format('Y-m-d H:i:s'),
        'requested_range_jkt' => ['start' => $start, 'end' => $end],
        'translated_utc_range' => ['start' => $startFull, 'end' => $endPlus],
        'opportunities_total' => (int)$pdo->query("SELECT COUNT(*) FROM opportunities")->fetchColumn(),
    ];
    try {
        $s = $pdo->prepare("SELECT COUNT(*) FROM opportunities WHERE created_at BETWEEN ? AND ?");
        $s->execute([$startFull, $endPlus]);
        $debug['opps_in_range_no_exclude'] = (int)$s->fetchColumn();
    } catch (Exception $e) {}
    try {
        $debug['excluded_count'] = (int)$pdo->query("SELECT COUNT(*) FROM (" . analyticsExcludedOppSubquery() . ")")->fetchColumn();
    } catch (Exception $e) {}
    try {
        $debug['latest_5_opps'] = $pdo->query("SELECT id, name, owner, currency, total_amount, status, created_at FROM opportunities ORDER BY id DESC LIMIT 5")->fetchAll();
    } catch (Exception $e) {}

    // 推断主币种（窗口内涉及的商机，按总额大的币种作 primary；数据稀少时回退 IDR）
    $primaryCcy = 'IDR';
    try {
        $stmt = $pdo->prepare("SELECT currency, SUM(total_amount) amt FROM opportunities
                               WHERE created_at BETWEEN ? AND ? AND id NOT IN (" . analyticsExcludedOppSubquery() . ")
                               GROUP BY currency ORDER BY amt DESC LIMIT 1");
        $stmt->execute([$startFull, $endPlus]);
        $r = $stmt->fetch();
        if ($r && !empty($r['currency'])) $primaryCcy = strtoupper((string)$r['currency']);
    } catch (PDOException $e) {}

    jsonResponse([
        'success' => true,
        'data' => [
            'range' => ['start' => $start, 'end' => $end],
            'prev_range' => ['start' => $prevStart, 'end' => $prevEnd],
            'yoy_range' => ['start' => $yoyStart, 'end' => $yoyEnd],
            'primary_currency' => $primaryCcy,
            'currency_note' => '金额为时间窗口内所有商机的合计（按其录入币种 ' . $primaryCcy . ' 显示，如有多币种数据混在一起请先统一 opp.currency）；已排除「代缴美金单」类商机以避免利润失真',
            'summary' => $summary,
            'summary_prev' => $summaryPrev,
            'summary_yoy' => $summaryYoy,
            'trend' => $trend,
            'by_sales' => $bySales,
            'by_sales_team' => $bySalesTeam,
            'by_executor' => $byExecutor,
            'by_executor_team' => $byExecutorTeam,
            '_debug' => $debug,
        ],
    ]);
}

// ==================== OSS SETTINGS ====================

function handleGetOssSettings($pdo) {
    $userId = verifyToken();
    if (!isUserAdmin($pdo, $userId)) {
        jsonResponse(['success' => false, 'errorMessage' => '仅管理员可查看'], 403);
    }
    require_once __DIR__ . '/../includes/oss.php';
    $stmt = $pdo->query("SELECT setting_key, setting_value FROM system_settings WHERE setting_key LIKE 'oss.%'");
    $rows = $stmt->fetchAll();
    $map = [];
    foreach ($rows as $r) $map[$r['setting_key']] = (string)$r['setting_value'];
    // 返回给前端时 access_key_secret 不回显原文，只返回是否已配置
    $hasSecret = !empty($map['oss.access_key_secret']);
    jsonResponse(['success' => true, 'data' => [
        'enabled' => !empty($map['oss.enabled']) && $map['oss.enabled'] === '1',
        'endpoint' => $map['oss.endpoint'] ?? '',
        'public_endpoint' => $map['oss.public_endpoint'] ?? '',
        'region' => $map['oss.region'] ?? '',
        'bucket' => $map['oss.bucket'] ?? '',
        'access_key_id' => $map['oss.access_key_id'] ?? '',
        'has_access_key_secret' => $hasSecret,
        'path_prefix' => $map['oss.path_prefix'] ?? '',
    ]]);
}

function handleSaveOssSettings($pdo, $input) {
    $userId = verifyToken();
    if (!isUserAdmin($pdo, $userId)) {
        jsonResponse(['success' => false, 'errorMessage' => '仅管理员可修改'], 403);
    }
    require_once __DIR__ . '/../includes/oss.php';
    $enabled = !empty($input['enabled']) ? '1' : '0';
    $endpoint = trim((string)($input['endpoint'] ?? ''));
    $publicEndpoint = trim((string)($input['public_endpoint'] ?? ''));
    $region = trim((string)($input['region'] ?? ''));
    $bucket = trim((string)($input['bucket'] ?? ''));
    $keyId = trim((string)($input['access_key_id'] ?? ''));
    $keySecret = (string)($input['access_key_secret'] ?? ''); // 空串表示不修改
    $prefix = trim((string)($input['path_prefix'] ?? ''), '/');

    $kv = [
        'oss.enabled' => $enabled,
        'oss.endpoint' => $endpoint,
        'oss.public_endpoint' => $publicEndpoint,
        'oss.region' => $region,
        'oss.bucket' => $bucket,
        'oss.access_key_id' => $keyId,
        'oss.path_prefix' => $prefix,
    ];
    if ($keySecret !== '') {
        $kv['oss.access_key_secret'] = encryptSecret($keySecret);
    }
    $up = $pdo->prepare("INSERT INTO system_settings (setting_key, setting_value) VALUES (?, ?)
                         ON CONFLICT(setting_key) DO UPDATE SET setting_value=excluded.setting_value, updated_at=(datetime('now','+7 hours'))");
    foreach ($kv as $k => $v) $up->execute([$k, $v]);
    jsonResponse(['success' => true]);
}

// ==================== ALIYUN OCR SETTINGS ====================
function handleGetOcrSettings($pdo) {
    $userId = verifyToken();
    if (!isUserAdmin($pdo, $userId)) {
        jsonResponse(['success' => false, 'errorMessage' => '仅管理员可查看'], 403);
    }
    $stmt = $pdo->query("SELECT setting_key, setting_value FROM system_settings WHERE setting_key LIKE 'ocr.openai.%'");
    $rows = $stmt->fetchAll();
    $map = [];
    foreach ($rows as $r) $map[$r['setting_key']] = (string)$r['setting_value'];
    $hasApiKey = !empty($map['ocr.openai.api_key']);
    jsonResponse(['success' => true, 'data' => [
        'has_api_key' => $hasApiKey,
        'model' => $map['ocr.openai.model'] ?? 'gpt-4.1-mini',
        'endpoint' => $map['ocr.openai.endpoint'] ?? 'https://api.openai.com/v1/chat/completions',
    ]]);
}

function handleSaveOcrSettings($pdo, $input) {
    $userId = verifyToken();
    if (!isUserAdmin($pdo, $userId)) {
        jsonResponse(['success' => false, 'errorMessage' => '仅管理员可修改'], 403);
    }
    require_once __DIR__ . '/../includes/oss.php'; // 复用 encryptSecret
    $apiKey = (string)($input['api_key'] ?? ''); // 空串表示不修改
    $model = trim((string)($input['model'] ?? '')) ?: 'gpt-4.1-mini';
    $endpoint = trim((string)($input['endpoint'] ?? '')) ?: 'https://api.openai.com/v1/chat/completions';
    $kv = [
        'ocr.openai.model' => $model,
        'ocr.openai.endpoint' => $endpoint,
    ];
    if ($apiKey !== '') {
        $kv['ocr.openai.api_key'] = encryptSecret($apiKey);
    }
    $up = $pdo->prepare("INSERT INTO system_settings (setting_key, setting_value) VALUES (?, ?)
                         ON CONFLICT(setting_key) DO UPDATE SET setting_value=excluded.setting_value, updated_at=(datetime('now','+7 hours'))");
    foreach ($kv as $k => $v) $up->execute([$k, $v]);
    jsonResponse(['success' => true]);
}

// ==================== MAIL (IMAP) SETTINGS ====================
// 用于统一拉取移民局 eVISA / ITK/ITAS 邮件，抽附件识别护照号自动归档
function handleGetMailSettings($pdo) {
    $userId = verifyToken();
    if (!isUserAdmin($pdo, $userId)) {
        jsonResponse(['success' => false, 'errorMessage' => '仅管理员可查看'], 403);
    }
    require_once __DIR__ . '/../includes/oss.php'; // 复用 decryptSecret
    $stmt = $pdo->query("SELECT setting_key, setting_value FROM system_settings WHERE setting_key LIKE 'mail.%'");
    $rows = $stmt->fetchAll();
    $map = [];
    foreach ($rows as $r) $map[$r['setting_key']] = (string)$r['setting_value'];
    jsonResponse(['success' => true, 'data' => [
        'enabled' => !empty($map['mail.enabled']) && $map['mail.enabled'] === '1',
        'imap_host' => $map['mail.imap_host'] ?? 'imap.gmail.com',
        'imap_port' => (int)($map['mail.imap_port'] ?? 993),
        'imap_ssl' => !empty($map['mail.imap_ssl']) ? $map['mail.imap_ssl'] === '1' : true,
        'username' => $map['mail.username'] ?? '',
        'has_password' => !empty($map['mail.password']),
        'folder' => $map['mail.folder'] ?? 'INBOX',
        'sender_filter' => $map['mail.sender_filter'] ?? '',
        'auto_sync_enabled' => !empty($map['mail.auto_sync_enabled']) && $map['mail.auto_sync_enabled'] === '1',
    ]]);
}

function handleSaveMailSettings($pdo, $input) {
    $userId = verifyToken();
    if (!isUserAdmin($pdo, $userId)) {
        jsonResponse(['success' => false, 'errorMessage' => '仅管理员可修改'], 403);
    }
    require_once __DIR__ . '/../includes/oss.php';
    $enabled = !empty($input['enabled']) ? '1' : '0';
    $host = trim((string)($input['imap_host'] ?? ''));
    $port = (int)($input['imap_port'] ?? 993);
    $ssl = !empty($input['imap_ssl']) ? '1' : '0';
    $user = trim((string)($input['username'] ?? ''));
    $pass = (string)($input['password'] ?? '');
    $folder = trim((string)($input['folder'] ?? 'INBOX'));
    $senderFilter = trim((string)($input['sender_filter'] ?? ''));
    $autoSync = !empty($input['auto_sync_enabled']) ? '1' : '0';

    $kv = [
        'mail.enabled' => $enabled,
        'mail.imap_host' => $host,
        'mail.imap_port' => (string)$port,
        'mail.imap_ssl' => $ssl,
        'mail.username' => $user,
        'mail.folder' => $folder ?: 'INBOX',
        'mail.sender_filter' => $senderFilter,
        'mail.auto_sync_enabled' => $autoSync,
    ];
    if ($pass !== '') {
        $kv['mail.password'] = encryptSecret($pass);
    }
    $up = $pdo->prepare("INSERT INTO system_settings (setting_key, setting_value) VALUES (?, ?)
                         ON CONFLICT(setting_key) DO UPDATE SET setting_value=excluded.setting_value, updated_at=(datetime('now','+7 hours'))");
    foreach ($kv as $k => $v) $up->execute([$k, $v]);
    jsonResponse(['success' => true]);
}

function handleTestMailConnection($pdo) {
    $userId = verifyToken();
    if (!isUserAdmin($pdo, $userId)) {
        jsonResponse(['success' => false, 'errorMessage' => '仅管理员可测试'], 403);
    }
    require_once __DIR__ . '/../includes/mailsync.php';
    $cfg = mailsyncGetConfig($pdo);
    if (!$cfg) {
        jsonResponse(['success' => false, 'message' => '请先填写完整的 IMAP 主机 / 账号 / 密码']);
    }
    $r = mailsyncTest($cfg);
    jsonResponse(['success' => $r['ok'], 'message' => $r['msg']]);
}

// ==================== MAILBOX SYNC =========================
function handleSyncMailbox($pdo) {
    $userId = verifyToken();
    if (!userHasModule($pdo, $userId, 'mailbox')) {
        jsonResponse(['success' => false, 'errorMessage' => '没有邮件收件箱权限，请联系管理员在「角色权限」勾选 mailbox 模块'], 403);
    }
    require_once __DIR__ . '/../includes/mailsync.php';
    $r = mailsyncRun($pdo, 50);
    if (!$r['ok']) jsonResponse(['success' => false, 'errorMessage' => $r['msg']], 500);
    jsonResponse(['success' => true, 'summary' => [
        'fetched' => $r['fetched'], 'new' => $r['new'], 'attachments' => $r['attachments'],
    ]]);
}

function handleGetMailboxMessages($pdo) {
    $userId = verifyToken();
    if (!userHasModule($pdo, $userId, 'mailbox')) {
        jsonResponse(['success' => false, 'errorMessage' => 'forbidden'], 403);
    }
    $status = $_GET['status'] ?? '';
    $where = "1=1"; $args = [];
    if ($status === 'pending') {
        // pending = 至少还有一个附件未归档
        $where = "EXISTS (SELECT 1 FROM mailbox_attachments a WHERE a.message_id=m.id AND a.status IN ('pending','recognized'))";
    } elseif ($status === 'done') {
        $where = "NOT EXISTS (SELECT 1 FROM mailbox_attachments a WHERE a.message_id=m.id AND a.status IN ('pending','recognized'))";
    }
    $msgs = $pdo->prepare("SELECT m.* FROM mailbox_messages m WHERE $where ORDER BY m.received_at DESC LIMIT 200");
    $msgs->execute($args);
    $rows = $msgs->fetchAll();
    if (!$rows) jsonResponse(['success' => true, 'data' => []]);
    $ids = array_map(fn($r) => (int)$r['id'], $rows);
    $ph = implode(',', array_fill(0, count($ids), '?'));
    $attStmt = $pdo->prepare("SELECT a.*, c.name as customer_name, c.group_name as customer_group,
                                    o.name as opp_name,
                                    dt.service_name as matched_task_service,
                                    dt.applicants as matched_task_applicants
                              FROM mailbox_attachments a
                              LEFT JOIN customers c ON a.matched_customer_id = c.id
                              LEFT JOIN opportunities o ON a.matched_opportunity_id = o.id
                              LEFT JOIN delivery_tasks dt ON a.matched_task_id = dt.id
                              WHERE a.message_id IN ($ph)
                              ORDER BY a.id");
    $attStmt->execute($ids);
    $attByMsg = [];
    foreach ($attStmt->fetchAll() as $a) {
        // 从任务的 applicants JSON 取出匹配申请人的姓名，便于前端展示
        $aName = '';
        if (!empty($a['matched_applicant_idx']) && !empty($a['matched_task_applicants'])) {
            $aps = json_decode((string)$a['matched_task_applicants'], true);
            if (is_array($aps)) {
                foreach ($aps as $ap) {
                    if ((int)($ap['idx'] ?? 0) === (int)$a['matched_applicant_idx']) {
                        $aName = (string)($ap['name'] ?? '');
                        break;
                    }
                }
            }
        }
        $a['matched_applicant_name'] = $aName;
        unset($a['matched_task_applicants']); // 不需要回到前端
        $attByMsg[(int)$a['message_id']][] = $a;
    }
    foreach ($rows as &$r) {
        $r['attachments'] = $attByMsg[(int)$r['id']] ?? [];
    }
    unset($r);
    jsonResponse(['success' => true, 'data' => $rows]);
}

// 前端客户端识别完 PDF 后，把 passport / expiry / kind 写回服务器
function handleUpdateMailboxAttachment($pdo, $input) {
    $userId = verifyToken();
    if (!userHasModule($pdo, $userId, 'mailbox')) {
        jsonResponse(['success' => false, 'errorMessage' => 'forbidden'], 403);
    }
    $id = (int)($input['id'] ?? 0);
    if (!$id) jsonResponse(['success' => false, 'errorMessage' => 'id required'], 400);
    require_once __DIR__ . '/../includes/mailsync.php';
    $r = mailboxApplyParsedFields($pdo, $id, $input);
    jsonResponse(['success' => true] + $r);
}

// 把附件归档：
// - 如果带 task_id + applicant_idx + kind，落到该任务申请人 applicants[idx].files[kind]
// - 否则按老逻辑落到 opportunity_files
function handleLinkMailboxAttachment($pdo, $input) {
    $userId = verifyToken();
    if (!userHasModule($pdo, $userId, 'mailbox')) {
        jsonResponse(['success' => false, 'errorMessage' => 'forbidden'], 403);
    }
    $id = (int)($input['id'] ?? 0);
    $oppId = (int)($input['opportunity_id'] ?? 0);
    $taskId = (int)($input['task_id'] ?? 0);
    $applicantIdx = (int)($input['applicant_idx'] ?? 0);
    $kind = trim((string)($input['kind'] ?? ''));
    $fileType = (string)($input['file_type'] ?? 'document');
    if (!$id) jsonResponse(['success' => false, 'errorMessage' => 'id required'], 400);

    $att = $pdo->prepare("SELECT * FROM mailbox_attachments WHERE id=?");
    $att->execute([$id]);
    $a = $att->fetch();
    if (!$a) jsonResponse(['success' => false, 'errorMessage' => 'attachment not found'], 404);

    $fileId = 0;

    if ($taskId && $applicantIdx && $kind !== '') {
        // 路径 1：挂到具体申请人
        $ts = $pdo->prepare("SELECT opportunity_id, applicants FROM delivery_tasks WHERE id=?");
        $ts->execute([$taskId]);
        $trow = $ts->fetch();
        if (!$trow) jsonResponse(['success' => false, 'errorMessage' => 'task not found'], 404);
        $oppId = (int)$trow['opportunity_id'];
        $applicants = normalizeApplicants(json_decode($trow['applicants'] ?: '[]', true) ?: []);
        $hit = false;
        foreach ($applicants as &$ap) {
            if ((int)$ap['idx'] === $applicantIdx) {
                $ap['files'][$kind] = [
                    'path' => $a['file_path'],
                    'name' => $a['filename'],
                    'size' => (int)($a['size'] ?? 0),
                    'uploaded_at' => date('Y-m-d H:i:s'),
                    'uploaded_by' => $userId,
                    'source' => 'mailbox',
                    'mailbox_att_id' => (int)$a['id'],
                ];
                if ((string)($ap['passport'] ?? '') === '' && !empty($a['passport_number'])) {
                    $ap['passport'] = $a['passport_number'];
                }
                $hit = true; break;
            }
        }
        unset($ap);
        if (!$hit) jsonResponse(['success' => false, 'errorMessage' => '申请人 idx 不存在'], 404);
        $pdo->prepare("UPDATE delivery_tasks SET applicants=?, updated_at=(datetime('now','+7 hours')) WHERE id=?")
            ->execute([json_encode($applicants, JSON_UNESCAPED_UNICODE), $taskId]);
    } else {
        // 路径 2：兼容老路径，落到 opportunity_files
        if (!$oppId) jsonResponse(['success' => false, 'errorMessage' => 'opportunity_id required (or provide task_id + applicant_idx + kind)'], 400);
        $stmt = $pdo->prepare("INSERT INTO opportunity_files (opportunity_id, file_type, file_name, file_path, notes, created_at) VALUES (?, ?, ?, ?, ?, (datetime('now','+7 hours')))");
        $stmt->execute([
            $oppId,
            $fileType,
            $a['filename'],
            $a['file_path'],
            "邮件归档：" . ($a['kind'] ?: 'document') . ($a['passport_number'] ? ' · 护照 ' . $a['passport_number'] : ''),
        ]);
        $fileId = (int)$pdo->lastInsertId();
    }

    $pdo->prepare("UPDATE mailbox_attachments SET status='linked', matched_opportunity_id=?, linked_doc_id=?, updated_at=(datetime('now','+7 hours')) WHERE id=?")
        ->execute([$oppId, $fileId, $id]);

    // 如果消息的所有附件都处理完了，标记 processed_at
    $pending = $pdo->prepare("SELECT COUNT(*) FROM mailbox_attachments WHERE message_id=? AND status IN ('pending','recognized')");
    $pending->execute([(int)$a['message_id']]);
    if ((int)$pending->fetchColumn() === 0) {
        $pdo->prepare("UPDATE mailbox_messages SET processed_at=(datetime('now','+7 hours')) WHERE id=?")
            ->execute([(int)$a['message_id']]);
    }

    jsonResponse(['success' => true, 'file_id' => $fileId]);
}

function handleIgnoreMailboxAttachment($pdo, $input) {
    $userId = verifyToken();
    if (!userHasModule($pdo, $userId, 'mailbox')) {
        jsonResponse(['success' => false, 'errorMessage' => 'forbidden'], 403);
    }
    $id = (int)($input['id'] ?? 0);
    if (!$id) jsonResponse(['success' => false, 'errorMessage' => 'id required'], 400);
    $pdo->prepare("UPDATE mailbox_attachments SET status='ignored', updated_at=(datetime('now','+7 hours')) WHERE id=?")
        ->execute([$id]);
    jsonResponse(['success' => true]);
}

function handleTestOssConnection($pdo) {
    $userId = verifyToken();
    if (!isUserAdmin($pdo, $userId)) {
        jsonResponse(['success' => false, 'errorMessage' => '仅管理员可测试'], 403);
    }
    require_once __DIR__ . '/../includes/oss.php';
    $r = ossTest($pdo);
    jsonResponse(['success' => $r['ok'], 'message' => $r['msg']]);
}

// ==================== CUSTOMERS ====================

function handleGetCustomers($pdo) {
    ensureCustomerVisitsTable($pdo); // 子查询会读 customer_visits，确保表存在
    $current = max(1, (int)($_GET['current'] ?? 1));
    // 上限拉到 2000，方便商机新增等下拉一次性把客户加载完
    $pageSize = max(1, min(2000, (int)($_GET['pageSize'] ?? 10)));
    $offset = ($current - 1) * $pageSize;

    $where = "WHERE 1=1";
    $params = [];

    if (!empty($_GET['id'])) {
        $where .= " AND id = ?";
        $params[] = (int)$_GET['id'];
    }
    if (!empty($_GET['name'])) {
        // 同时模糊匹配 name / short_name / group_id / group_name，方便用客户编号搜索
        $where .= " AND (name LIKE ? OR short_name LIKE ? OR group_id LIKE ? OR group_name LIKE ?)";
        $kw = '%' . $_GET['name'] . '%';
        $params[] = $kw;
        $params[] = $kw;
        $params[] = $kw;
        $params[] = $kw;
    }
    if (!empty($_GET['industry'])) {
        $where .= " AND industry LIKE ?";
        $params[] = '%' . $_GET['industry'] . '%';
    }
    if (!empty($_GET['level'])) {
        $where .= " AND level = ?";
        $params[] = $_GET['level'];
    }
    if (!empty($_GET['created_by'])) {
        $where .= " AND created_by = ?";
        $params[] = (int)$_GET['created_by'];
    }

    // Count total
    $countStmt = $pdo->prepare("SELECT COUNT(*) FROM customers $where");
    $countStmt->execute($params);
    $total = (int)$countStmt->fetchColumn();

    // Fetch page（带上最近一次回访摘要，避免前端再调一次）
    $sql = "SELECT customers.*,
                   (SELECT COUNT(*) FROM customer_visits WHERE customer_id = customers.id) AS visit_count,
                   (SELECT visit_at FROM customer_visits WHERE customer_id = customers.id ORDER BY visit_at DESC LIMIT 1) AS last_visit_at,
                   (SELECT channel  FROM customer_visits WHERE customer_id = customers.id ORDER BY visit_at DESC LIMIT 1) AS last_visit_channel,
                   (SELECT content  FROM customer_visits WHERE customer_id = customers.id ORDER BY visit_at DESC LIMIT 1) AS last_visit_content,
                   (SELECT COUNT(*) FROM opportunities WHERE customer_id = customers.id) AS opp_count,
                   (SELECT COUNT(*) FROM opportunities WHERE customer_id = customers.id AND status='developing' AND (signed_at IS NULL OR signed_at='')) AS opp_developing,
                   (SELECT COUNT(*) FROM opportunities WHERE customer_id = customers.id AND status='developing' AND signed_at IS NOT NULL AND signed_at!='') AS opp_signed,
                   (SELECT COUNT(*) FROM opportunities WHERE customer_id = customers.id AND status='delivering') AS opp_delivering,
                   (SELECT COUNT(*) FROM opportunities WHERE customer_id = customers.id AND status='pending_payment') AS opp_pending_payment,
                   (SELECT COUNT(*) FROM opportunities WHERE customer_id = customers.id AND status='completed') AS opp_completed
            FROM customers $where ORDER BY created_at DESC LIMIT $pageSize OFFSET $offset";
    $stmt = $pdo->prepare($sql);
    $stmt->execute($params);
    $data = $stmt->fetchAll();

    jsonResponse(['success' => true, 'data' => $data, 'total' => $total]);
}

// 客户资料库：列出客户已办服务 + 关联的交付件文件
function handleGetCustomerLibrary($pdo) {
    verifyToken();
    $keyword = trim((string)($_GET['keyword'] ?? ''));
    $customerId = (int)($_GET['customer_id'] ?? 0);

    $where = "1=1";
    $args = [];
    if ($customerId > 0) { $where .= " AND c.id=?"; $args[] = $customerId; }
    if ($keyword !== '') {
        $kw = '%' . $keyword . '%';
        $where .= " AND (c.name LIKE ? OR c.short_name LIKE ? OR c.group_name LIKE ? OR dt.service_name LIKE ?)";
        $args[] = $kw; $args[] = $kw; $args[] = $kw; $args[] = $kw;
    }

    // 只取已经产生交付数据的任务（有交付文件 或 已完成）
    $sql = "SELECT dt.id as task_id, dt.opportunity_id, dt.product_id, dt.service_name,
                   dt.status, dt.completed_at, dt.delivery_files, dt.assigned_to_name,
                   o.name as opportunity_name,
                   c.id as customer_id, c.name as customer_name, c.short_name as customer_short, c.group_name as customer_group,
                   p.category as product_category, p.subcategory as product_subcategory, p.name_zh as product_name_zh, p.name_en as product_name_en, p.name_id as product_name_id,
                   p.document_schema_code
            FROM delivery_tasks dt
            JOIN opportunities o ON dt.opportunity_id = o.id
            LEFT JOIN customers c ON o.customer_id = c.id
            LEFT JOIN products p ON dt.product_id = p.id
            WHERE $where
            ORDER BY c.id DESC, dt.completed_at DESC, dt.created_at DESC
            LIMIT 500";
    $stmt = $pdo->prepare($sql);
    $stmt->execute($args);
    $rows = $stmt->fetchAll();
    // 预取每个(商机,产品)的客户提交资料，避免 N+1
    $pairKeys = [];
    foreach ($rows as $r) {
        $k = (int)$r['opportunity_id'] . ':' . (int)$r['product_id'];
        $pairKeys[$k] = true;
    }
    $customerDocsByPair = [];
    if (!empty($pairKeys)) {
        // 按 (opportunity_id, product_id) 抓一次全部客户资料行
        $oppIds = array_values(array_unique(array_map(fn($r) => (int)$r['opportunity_id'], $rows)));
        if (!empty($oppIds)) {
            $ph = implode(',', array_fill(0, count($oppIds), '?'));
            $ds = $pdo->prepare("SELECT id, opportunity_id, product_id, doc_name, doc_type, file_path, file_name, text_value, status FROM opportunity_documents WHERE opportunity_id IN ($ph) ORDER BY id");
            $ds->execute($oppIds);
            foreach ($ds->fetchAll() as $d) {
                $k = (int)$d['opportunity_id'] . ':' . (int)$d['product_id'];
                $customerDocsByPair[$k][] = $d;
            }
        }
    }

    // 解析 delivery_files 为数组 + URL；并附加客户提交资料
    foreach ($rows as &$r) {
        $files = [];
        try { $files = json_decode((string)($r['delivery_files'] ?? '[]'), true) ?: []; } catch (Exception $e) {}
        foreach ($files as &$f) {
            if (!empty($f['path']) && empty($f['url'])) {
                $f['url'] = '/api/handler.php?action=serveFile&path=' . urlencode((string)$f['path']);
            }
        }
        unset($f);
        $r['files'] = $files;
        unset($r['delivery_files']);

        // 客户资料（文件/文本）
        $k = (int)$r['opportunity_id'] . ':' . (int)$r['product_id'];
        $cdocs = $customerDocsByPair[$k] ?? [];
        foreach ($cdocs as &$d) {
            if (!empty($d['file_path']) && empty($d['url'])) {
                $d['url'] = '/api/handler.php?action=serveFile&path=' . urlencode((string)$d['file_path']);
            }
        }
        unset($d);
        $r['customer_docs'] = $cdocs;

        // Schema 模式下补充 form_data（结构化字段值），客户资料库只读展示
        $schemaCode = (string)($r['document_schema_code'] ?? '');
        $r['document_schema_code'] = $schemaCode;
        $r['form_data'] = null;
        if ($schemaCode !== '') {
            try {
                // 按 (opportunity_id, product_id) 找对应 quotation_item，再读 form_data
                $qStmt = $pdo->prepare("SELECT id FROM quotation_items WHERE opportunity_id=? AND product_id=? LIMIT 1");
                $qStmt->execute([(int)$r['opportunity_id'], (int)$r['product_id']]);
                $qiId = (int)($qStmt->fetchColumn() ?: 0);
                if ($qiId) {
                    $fStmt = $pdo->prepare("SELECT data_json FROM opportunity_form_data WHERE opportunity_id=? AND quotation_item_id=? AND unit_key='' LIMIT 1");
                    $fStmt->execute([(int)$r['opportunity_id'], $qiId]);
                    $fRow = $fStmt->fetch();
                    if ($fRow) {
                        $fd = json_decode((string)($fRow['data_json'] ?? '{}'), true) ?: [];
                        // 客户资料库 → 通用浏览，secret 一律 mask 不解密
                        if (is_array($fd)) {
                            $secrets = findSecretFieldPaths($schemaCode);
                            if (!empty($secrets)) $fd = maskSchemaSecrets($fd, $secrets);
                        }
                        $r['form_data'] = $fd;
                    }
                }
            } catch (PDOException $e) {}
        }
    }
    unset($r);
    jsonResponse(['success' => true, 'data' => $rows]);
}

function handleCreateCustomer($pdo, $input) {
    $name = trim((string)($input['name'] ?? ''));
    if ($name === '') jsonResponse(['success' => false, 'errorMessage' => '公司名称必填'], 400);

    // 重名查重：忽略大小写 + 首尾空格；命中即阻断并返回已有客户信息
    try {
        $dup = $pdo->prepare("SELECT id, name, short_name, group_id, group_name, contact_person, phone
                              FROM customers
                              WHERE LOWER(TRIM(name)) = LOWER(?) LIMIT 1");
        $dup->execute([$name]);
        $existing = $dup->fetch();
        if ($existing) {
            jsonResponse([
                'success' => false,
                'errorCode' => 'duplicate_customer',
                'errorMessage' => "客户「{$existing['name']}」已存在（{$existing['group_name']}），请直接在客户列表里查找或继续使用该记录。",
                'existing' => $existing,
            ], 409);
        }
    } catch (PDOException $e) {}

    // Determine group_id prefix based on current user's team
    $userId = verifyToken();
    $teamPrefix = '';
    if ($userId) {
        $tStmt = $pdo->prepare("SELECT t.group_number_prefix FROM users u JOIN sales_teams t ON u.team_id = t.id WHERE u.id = ? AND t.group_number_prefix != ''");
        $tStmt->execute([$userId]);
        $tRow = $tStmt->fetch();
        if ($tRow) {
            $teamPrefix = $tRow['group_number_prefix'];
        }
    }
    // admin / 无团队用户走专属前缀 "9"，固定 5 位（90001..99999）；与销售团队的号段不冲突
    $groupId = generateGroupIdForTeam($pdo, $teamPrefix ?: '9');
    $shortName = $input['short_name'] ?? '';
    $groupName = '[斑兔企服' . $groupId . '] ' . $shortName;

    $creatorName = getCurrentUserName($pdo);

    // 渠道归属自动回填：source_detail 是渠道 id 时，当作 channel_id
    $autoChannelId = (int)($input['channel_id'] ?? 0);
    if ($autoChannelId <= 0) {
        $sd = trim((string)($input['source_detail'] ?? ''));
        if (ctype_digit($sd)) $autoChannelId = (int)$sd;
    }

    // 显式 +7 hours：SQLite 默认 CURRENT_TIMESTAMP 是 UTC，会比其他业务表少 7h
    $stmt = $pdo->prepare("INSERT INTO customers (name, short_name, contact_person, email, phone, wechat, type, industry, country, address, level, group_id, group_name, source, source_detail, notes, created_by, created_by_name, channel_id, passport_number, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, (datetime('now','+7 hours')), (datetime('now','+7 hours')))");
    $stmt->execute([
        $name,
        $shortName,
        $input['contact_person'] ?? '',
        $input['email'] ?? '',
        $input['phone'] ?? '',
        $input['wechat'] ?? '',
        $input['type'] ?? 'corporate',
        $input['industry'] ?? '',
        $input['country'] ?? '',
        $input['address'] ?? '',
        $input['level'] ?? 'L5',
        $groupId,
        $groupName,
        $input['source'] ?? '',
        $input['source_detail'] ?? '',
        $input['notes'] ?? '',
        (int)($userId ?: 0),
        $creatorName ?: '',
        $autoChannelId,
        trim((string)($input['passport_number'] ?? '')),
    ]);

    $id = (int)$pdo->lastInsertId();

    // Return the created customer
    $stmt = $pdo->prepare("SELECT * FROM customers WHERE id = ?");
    $stmt->execute([$id]);
    $customer = $stmt->fetch();

    jsonResponse(['success' => true, 'id' => $id, 'data' => $customer]);
}

function handleImportCustomers($pdo, $input) {
    $customers = $input['customers'] ?? [];
    if (empty($customers)) {
        jsonResponse(['success' => false, 'errorMessage' => 'No customers to import'], 400);
    }

    $imported = 0;
    $skipped = 0;
    $stmt = $pdo->prepare("INSERT INTO customers (name, short_name, contact_person, email, phone, wechat, type, industry, country, address, level, group_id, group_name, notes, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)");

    foreach ($customers as $c) {
        $groupId = $c['group_id'] ?? '';
        $shortName = $c['short_name'] ?? '';

        // 如果导入数据没有群编号，自动生成一个
        if (empty($groupId)) {
            $groupId = generateNextGroupId($pdo);
        }
        $groupName = '[斑兔企服' . $groupId . '] ' . $shortName;

        try {
            $stmt->execute([
                $c['name'] ?? '',
                $shortName,
                $c['contact_person'] ?? '',
                $c['email'] ?? '',
                $c['phone'] ?? '',
                $c['wechat'] ?? '',
                $c['type'] ?? 'corporate',
                $c['industry'] ?? '',
                $c['country'] ?? '',
                $c['address'] ?? '',
                $c['level'] ?? 'L5',
                $groupId,
                $groupName,
                $c['notes'] ?? '',
                $c['created_at'] ?? date('Y-m-d H:i:s'),
            ]);
            $imported++;
        } catch (PDOException $e) {
            $skipped++;
        }
    }

    jsonResponse(['success' => true, 'imported' => $imported, 'skipped' => $skipped, 'total' => count($customers)]);
}

// 为所有空群编号的客户补齐编号
// ==================== CUSTOMER VISITS（客户回访） ====================
function ensureCustomerVisitsTable($pdo) {
    static $ensured = false;
    if ($ensured) return;
    try {
        $pdo->exec("CREATE TABLE IF NOT EXISTS customer_visits (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            customer_id INTEGER NOT NULL,
            visit_at DATETIME NOT NULL,
            channel TEXT DEFAULT '',
            content TEXT DEFAULT '',
            next_follow_up_at DATETIME,
            created_by INTEGER DEFAULT 0,
            created_by_name TEXT DEFAULT '',
            created_at DATETIME DEFAULT CURRENT_TIMESTAMP
        )");
        $pdo->exec("CREATE INDEX IF NOT EXISTS idx_customer_visits_customer ON customer_visits (customer_id)");
        $pdo->exec("CREATE INDEX IF NOT EXISTS idx_customer_visits_visit_at ON customer_visits (visit_at DESC)");
    } catch (PDOException $e) {}
    $ensured = true;
}

function handleGetCustomerVisits($pdo) {
    verifyToken();
    ensureCustomerVisitsTable($pdo);
    $current = max(1, (int)($_GET['current'] ?? 1));
    $pageSize = max(1, min(500, (int)($_GET['pageSize'] ?? 50)));
    $offset = ($current - 1) * $pageSize;
    $where = 'WHERE 1=1';
    $params = [];
    if (!empty($_GET['customer_id'])) { $where .= ' AND v.customer_id = ?'; $params[] = (int)$_GET['customer_id']; }
    if (!empty($_GET['channel']))     { $where .= ' AND v.channel = ?';     $params[] = (string)$_GET['channel']; }
    if (!empty($_GET['keyword']))     {
        $kw = '%' . $_GET['keyword'] . '%';
        $where .= ' AND (v.content LIKE ? OR c.name LIKE ? OR c.short_name LIKE ? OR c.group_name LIKE ?)';
        $params[] = $kw; $params[] = $kw; $params[] = $kw; $params[] = $kw;
    }
    $totalStmt = $pdo->prepare("SELECT COUNT(*) FROM customer_visits v LEFT JOIN customers c ON c.id = v.customer_id $where");
    $totalStmt->execute($params);
    $total = (int)$totalStmt->fetchColumn();

    $sql = "SELECT v.*,
                   c.name AS customer_name,
                   c.short_name AS customer_short,
                   c.group_name AS customer_group_name
            FROM customer_visits v
            LEFT JOIN customers c ON c.id = v.customer_id
            $where
            ORDER BY v.visit_at DESC, v.id DESC
            LIMIT $pageSize OFFSET $offset";
    $stmt = $pdo->prepare($sql);
    $stmt->execute($params);
    $rows = $stmt->fetchAll();
    jsonResponse(['success' => true, 'data' => $rows, 'total' => $total]);
}

function handleSaveCustomerVisit($pdo, $input) {
    $userId = (int)verifyToken();
    if (!$userId) jsonResponse(['success' => false, 'errorMessage' => 'Unauthorized'], 401);
    ensureCustomerVisitsTable($pdo);

    $customerId = (int)($input['customer_id'] ?? 0);
    $visitAt    = trim((string)($input['visit_at'] ?? ''));
    $channel    = trim((string)($input['channel'] ?? ''));
    $content    = trim((string)($input['content'] ?? ''));
    $nextFollow = trim((string)($input['next_follow_up_at'] ?? ''));
    if ($customerId <= 0) jsonResponse(['success' => false, 'errorMessage' => '客户必填'], 400);
    if ($content === '')  jsonResponse(['success' => false, 'errorMessage' => '回访内容必填'], 400);
    if ($visitAt === '')  $visitAt = date('Y-m-d H:i:s');

    $myName = (string)getCurrentUserName($pdo);

    $id = (int)($input['id'] ?? 0);
    if ($id > 0) {
        // 编辑：仅创建人 / admin 可改
        $row = $pdo->prepare("SELECT created_by FROM customer_visits WHERE id = ?");
        $row->execute([$id]);
        $cb = (int)$row->fetchColumn();
        if ($cb !== $userId) {
            $rs = $pdo->prepare("SELECT role FROM users WHERE id=?");
            $rs->execute([$userId]);
            if ((string)$rs->fetchColumn() !== 'admin') {
                jsonResponse(['success' => false, 'errorMessage' => '仅创建人或管理员可编辑该回访'], 403);
            }
        }
        $upd = $pdo->prepare("UPDATE customer_visits SET customer_id=?, visit_at=?, channel=?, content=?, next_follow_up_at=? WHERE id=?");
        $upd->execute([$customerId, $visitAt, $channel, $content, ($nextFollow !== '' ? $nextFollow : null), $id]);
    } else {
        // 显式 +7 hours（customer_visits 表没有 updated_at 列）
        $ins = $pdo->prepare("INSERT INTO customer_visits (customer_id, visit_at, channel, content, next_follow_up_at, created_by, created_by_name, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, (datetime('now','+7 hours')))");
        $ins->execute([$customerId, $visitAt, $channel, $content, ($nextFollow !== '' ? $nextFollow : null), $userId, $myName]);
        $id = (int)$pdo->lastInsertId();
    }
    jsonResponse(['success' => true, 'id' => $id]);
}

function handleDeleteCustomerVisit($pdo, $input) {
    $userId = (int)verifyToken();
    if (!$userId) jsonResponse(['success' => false, 'errorMessage' => 'Unauthorized'], 401);
    ensureCustomerVisitsTable($pdo);
    $id = (int)($input['id'] ?? 0);
    if ($id <= 0) jsonResponse(['success' => false, 'errorMessage' => 'id required'], 400);
    $row = $pdo->prepare("SELECT created_by FROM customer_visits WHERE id = ?");
    $row->execute([$id]);
    $cb = (int)$row->fetchColumn();
    if ($cb !== $userId) {
        $rs = $pdo->prepare("SELECT role FROM users WHERE id=?");
        $rs->execute([$userId]);
        if ((string)$rs->fetchColumn() !== 'admin') {
            jsonResponse(['success' => false, 'errorMessage' => '仅创建人或管理员可删除该回访'], 403);
        }
    }
    $del = $pdo->prepare("DELETE FROM customer_visits WHERE id = ?");
    $del->execute([$id]);
    jsonResponse(['success' => true]);
}

function handleBackfillGroupIds($pdo) {
    $stmt = $pdo->query("SELECT id, short_name FROM customers WHERE group_id IS NULL OR group_id = '' ORDER BY id ASC");
    $updated = 0;
    while ($row = $stmt->fetch()) {
        $groupId = generateNextGroupId($pdo);
        $groupName = '[斑兔企服' . $groupId . '] ' . ($row['short_name'] ?? '');
        $upd = $pdo->prepare("UPDATE customers SET group_id = ?, group_name = ? WHERE id = ?");
        $upd->execute([$groupId, $groupName, $row['id']]);
        $updated++;
    }
    jsonResponse(['success' => true, 'updated' => $updated]);
}

function handleUpdateCustomer($pdo, $input) {
    $id = (int)($input['id'] ?? 0);
    if (!$id) {
        jsonResponse(['success' => false, 'errorMessage' => 'ID is required'], 400);
    }

    $shortName = $input['short_name'] ?? '';
    $inputGroupId = trim((string)($input['group_id'] ?? ''));

    // 读现有客户的 group_id 作为基准
    $existStmt = $pdo->prepare("SELECT group_id FROM customers WHERE id = ?");
    $existStmt->execute([$id]);
    $existRow = $existStmt->fetch();
    $currentGroupId = (string)($existRow['group_id'] ?? '');
    $groupId = $currentGroupId;

    // 如果前端显式传了 group_id 且与现值不同 → 认为是销售要改群编号，做格式 + 查重校验
    if ($inputGroupId !== '' && $inputGroupId !== $currentGroupId) {
        // 格式：纯数字，且不能包含数字 4（内部规范）
        if (!ctype_digit($inputGroupId)) {
            jsonResponse(['success' => false, 'errorCode' => 'invalid_group_id', 'errorMessage' => '群编号必须是纯数字'], 400);
        }
        // 含 4 校验：仅对"新输入的、不含 4 的可选号段"生效；
        // 历史遗留含 4 的老客户编辑时即使 group_id 字符串被前端归一化导致与 DB 略有差异，也放行
        $currentHas4 = strpos($currentGroupId, '4') !== false;
        if (strpos($inputGroupId, '4') !== false && !$currentHas4) {
            jsonResponse(['success' => false, 'errorCode' => 'invalid_group_id', 'errorMessage' => '群编号不能包含数字 4'], 400);
        }
        // 查重：同 group_id 但不是当前客户
        $dup = $pdo->prepare("SELECT id, name, short_name, group_name FROM customers WHERE group_id = ? AND id <> ? LIMIT 1");
        $dup->execute([$inputGroupId, $id]);
        $dupRow = $dup->fetch();
        if ($dupRow) {
            jsonResponse([
                'success' => false,
                'errorCode' => 'duplicate_group_id',
                'errorMessage' => "群编号 {$inputGroupId} 已被客户「{$dupRow['name']}」占用",
                'existing' => $dupRow,
            ], 409);
        }
        $groupId = $inputGroupId;
    }

    // group_name 总是用最新 short_name + 最新 group_id 重建（保持一致性）
    $groupName = '[斑兔企服' . $groupId . '] ' . $shortName;

    // 渠道归属自动回填（同创建）
    $autoChannelId = (int)($input['channel_id'] ?? 0);
    if ($autoChannelId <= 0) {
        $sd = trim((string)($input['source_detail'] ?? ''));
        if (ctype_digit($sd)) $autoChannelId = (int)$sd;
    }

    $stmt = $pdo->prepare("UPDATE customers SET name=?, short_name=?, contact_person=?, email=?, phone=?, wechat=?, type=?, industry=?, country=?, address=?, level=?, group_id=?, group_name=?, source=?, source_detail=?, notes=?, channel_id=?, passport_number=?, updated_at=(datetime('now','+7 hours')) WHERE id=?");
    $stmt->execute([
        $input['name'] ?? '',
        $shortName,
        $input['contact_person'] ?? '',
        $input['email'] ?? '',
        $input['phone'] ?? '',
        $input['wechat'] ?? '',
        $input['type'] ?? 'corporate',
        $input['industry'] ?? '',
        $input['country'] ?? '',
        $input['address'] ?? '',
        $input['level'] ?? 'L5',
        $groupId,
        $groupName,
        $input['source'] ?? '',
        $input['source_detail'] ?? '',
        $input['notes'] ?? '',
        $autoChannelId,
        trim((string)($input['passport_number'] ?? '')),
        $id,
    ]);
    jsonResponse(['success' => true]);
}

function handleDeleteCustomer($pdo, $input) {
    $userId = verifyToken();
    if (!$userId) {
        jsonResponse(['success' => false, 'errorMessage' => 'Unauthorized'], 401);
    }
    $rs = $pdo->prepare("SELECT role FROM users WHERE id = ? LIMIT 1");
    $rs->execute([$userId]);
    if ((string)($rs->fetchColumn() ?: '') !== 'admin') {
        jsonResponse(['success' => false, 'errorMessage' => '仅管理员可删除客户'], 403);
    }
    $id = $input['id'] ?? 0;
    if (!$id) {
        jsonResponse(['success' => false, 'errorMessage' => 'ID is required'], 400);
    }
    // Get name before deleting
    $nameStmt = $pdo->prepare("SELECT name FROM customers WHERE id = ?");
    $nameStmt->execute([$id]);
    $nameRow = $nameStmt->fetch();
    $pdo->exec("PRAGMA foreign_keys = OFF");
    $stmt = $pdo->prepare("DELETE FROM customers WHERE id = ?");
    $stmt->execute([$id]);
    $pdo->exec("PRAGMA foreign_keys = ON");
    jsonResponse(['success' => true]);
}

// ==================== LEADS ====================

function handleGetLeads($pdo) {
    // Auto-release leads older than 7 days in private pool with status='new'
    $pdo->exec("UPDATE leads SET pool_type='public', released_at=datetime('now','+7 hours') WHERE pool_type='private' AND status='new' AND created_at < datetime('now','+7 hours','-7 days')");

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

    // Pool type filter
    if (!empty($_GET['pool_type'])) {
        $poolType = $_GET['pool_type'];
        if ($poolType === 'private') {
            $where .= " AND pool_type = 'private' AND owner = ?";
            $currentUserName = getCurrentUserName($pdo);
            $params[] = $currentUserName;
        } elseif ($poolType === 'public') {
            $where .= " AND pool_type = 'public'";
        }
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
    $currentUserName = getCurrentUserName($pdo);

    $stmt = $pdo->prepare("INSERT INTO leads (name, contact_person, email, phone, source, status, expected_amount, service_type, owner, notes, requirement, pool_type, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'private', (datetime('now','+7 hours')), (datetime('now','+7 hours')))");
    $stmt->execute([
        $input['name'] ?? '',
        $input['contact_person'] ?? '',
        $input['email'] ?? '',
        $input['phone'] ?? '',
        $input['source'] ?? 'website',
        $input['status'] ?? 'new',
        $input['expected_amount'] ?? 0,
        $input['service_type'] ?? '',
        $currentUserName,
        $input['notes'] ?? '',
        $input['requirement'] ?? '',
    ]);
    $newLeadId = (int)$pdo->lastInsertId();
    jsonResponse(['success' => true, 'id' => $newLeadId]);
}

function handleUpdateLead($pdo, $input) {
    $id = $input['id'] ?? 0;
    if (!$id) {
        jsonResponse(['success' => false, 'errorMessage' => 'ID is required'], 400);
    }
    $stmt = $pdo->prepare("UPDATE leads SET name=?, contact_person=?, email=?, phone=?, source=?, status=?, expected_amount=?, service_type=?, owner=?, notes=?, requirement=?, updated_at=(datetime('now','+7 hours')) WHERE id=?");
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
        $input['requirement'] ?? '',
        $id,
    ]);
    jsonResponse(['success' => true]);
}

function handleDeleteLead($pdo, $input) {
    $id = $input['id'] ?? 0;
    if (!$id) {
        jsonResponse(['success' => false, 'errorMessage' => 'ID is required'], 400);
    }
    $nameStmt = $pdo->prepare("SELECT name FROM leads WHERE id = ?");
    $nameStmt->execute([$id]);
    $nameRow = $nameStmt->fetch();
    $stmt = $pdo->prepare("DELETE FROM leads WHERE id = ?");
    $stmt->execute([$id]);
    jsonResponse(['success' => true]);
}

function handleReleaseLeadToPublic($pdo, $input) {
    $id = $input['id'] ?? 0;
    if (!$id) {
        jsonResponse(['success' => false, 'errorMessage' => 'ID is required'], 400);
    }
    $stmt = $pdo->prepare("UPDATE leads SET pool_type='public', released_at=datetime('now','+7 hours'), updated_at=(datetime('now','+7 hours')) WHERE id=?");
    $stmt->execute([$id]);
    jsonResponse(['success' => true]);
}

function handleClaimLead($pdo, $input) {
    $id = $input['id'] ?? 0;
    if (!$id) {
        jsonResponse(['success' => false, 'errorMessage' => 'ID is required'], 400);
    }
    $currentUserName = getCurrentUserName($pdo);
    $stmt = $pdo->prepare("UPDATE leads SET pool_type='private', owner=?, updated_at=(datetime('now','+7 hours')) WHERE id=? AND pool_type='public'");
    $stmt->execute([$currentUserName, $id]);
    if ($stmt->rowCount() === 0) {
        jsonResponse(['success' => false, 'errorMessage' => 'Lead is not in public pool or does not exist'], 400);
    }
    jsonResponse(['success' => true]);
}

function handleAddFollowup($pdo, $input) {
    $leadId = $input['lead_id'] ?? 0;
    $content = $input['content'] ?? '';
    if (!$leadId || !$content) {
        jsonResponse(['success' => false, 'errorMessage' => 'lead_id and content are required'], 400);
    }
    $userId = verifyToken();
    $userName = getCurrentUserName($pdo);

    $stmt = $pdo->prepare("INSERT INTO lead_followups (lead_id, user_id, user_name, content, created_at) VALUES (?, ?, ?, ?, (datetime('now','+7 hours')))");
    $stmt->execute([$leadId, $userId, $userName, $content]);
    jsonResponse(['success' => true, 'id' => (int)$pdo->lastInsertId()]);
}

function handleGetFollowups($pdo) {
    $leadId = $_GET['lead_id'] ?? 0;
    if (!$leadId) {
        jsonResponse(['success' => false, 'errorMessage' => 'lead_id is required'], 400);
    }
    $stmt = $pdo->prepare("SELECT * FROM lead_followups WHERE lead_id = ? ORDER BY created_at DESC");
    $stmt->execute([$leadId]);
    $data = $stmt->fetchAll();
    jsonResponse(['success' => true, 'data' => $data]);
}

function handleConvertToOpportunity($pdo, $input) {
    $leadId = $input['lead_id'] ?? 0;
    if (!$leadId) {
        jsonResponse(['success' => false, 'errorMessage' => 'lead_id is required'], 400);
    }

    // Get lead data
    $stmt = $pdo->prepare("SELECT * FROM leads WHERE id = ?");
    $stmt->execute([$leadId]);
    $lead = $stmt->fetch();
    if (!$lead) {
        jsonResponse(['success' => false, 'errorMessage' => 'Lead not found'], 404);
    }

    // Create opportunity from lead — 显式写 created_at/updated_at 用 +7 hours
    $stmt = $pdo->prepare("INSERT INTO opportunities (lead_id, customer_id, name, contact_person, phone, requirement, status, owner, notes, pool, status_changed_at, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, 'developing', ?, ?, 'private', (datetime('now','+7 hours')), (datetime('now','+7 hours')), (datetime('now','+7 hours')))");
    $stmt->execute([
        $leadId,
        $lead['customer_id'] ?? null,
        $lead['name'],
        $lead['contact_person'] ?? '',
        $lead['phone'] ?? '',
        $lead['requirement'] ?? $lead['notes'] ?? '',
        $lead['owner'] ?? '',
        $lead['notes'] ?? '',
    ]);
    $opportunityId = (int)$pdo->lastInsertId();

    // Update lead status to 'won'
    $stmt = $pdo->prepare("UPDATE leads SET status='won', updated_at=(datetime('now','+7 hours')) WHERE id=?");
    $stmt->execute([$leadId]);

    jsonResponse(['success' => true, 'id' => $opportunityId]);
}

// ==================== OPPORTUNITIES ====================

function getSystemSetting($pdo, $key, $default = '') {
    try {
        $stmt = $pdo->prepare("SELECT setting_value FROM system_settings WHERE setting_key = ?");
        $stmt->execute([$key]);
        $row = $stmt->fetch();
        return $row ? $row['setting_value'] : $default;
    } catch (PDOException $e) {
        return $default;
    }
}

// ==================== LOGGING HELPERS ====================

function logLoginAttempt($pdo, $userId, $username, $status, $detail = '') {
    try {
        $ip = $_SERVER['REMOTE_ADDR'] ?? 'unknown';
        $ua = $_SERVER['HTTP_USER_AGENT'] ?? '';
        // 明确写 WIB（雅加达 UTC+7），与 operation_logs/opportunities 等其他表对齐；
        // 默认列 CURRENT_TIMESTAMP 是 UTC，会比其他时间戳少 7h
        $stmt = $pdo->prepare("INSERT INTO login_logs (user_id, username, ip, user_agent, status, detail, created_at) VALUES (?, ?, ?, ?, ?, ?, (datetime('now','+7 hours')))");
        $stmt->execute([$userId, $username, $ip, $ua, $status, $detail]);
    } catch (PDOException $e) {
        // Silently fail - logging should not break the main flow
    }
}

// 资料变更统一日志：扫描入口在 saveOpportunityDocument / deleteOpportunityDocument /
// uploadApplicantFile / deleteApplicantFile / 交付件上传/删除 / 客户portal 各自调用
function logDocChange($pdo, array $row): void {
    try {
        // 解析服务名 + 单位号，用于日志「资料名」前展示「服务内容 #序号」
        // 优先级：显式 service_name > quotation_item_id > delivery_task_id > (opp + product_id)
        $serviceName = (string)($row['service_name'] ?? '');
        $unitKey = (string)($row['unit_key'] ?? '');
        $oppId = (int)($row['opportunity_id'] ?? 0);
        $taskId = (int)($row['delivery_task_id'] ?? 0);
        $qiId = (int)($row['quotation_item_id'] ?? 0);
        $productId = (int)($row['product_id'] ?? 0);
        $applicantIdx = (int)($row['applicant_idx'] ?? 0);
        if ($serviceName === '') {
            try {
                if ($qiId > 0) {
                    $q = $pdo->prepare("SELECT service_name FROM quotation_items WHERE id=?");
                    $q->execute([$qiId]);
                    $serviceName = (string)($q->fetchColumn() ?: '');
                }
                if ($serviceName === '' && $taskId > 0) {
                    $q = $pdo->prepare("SELECT service_name, unit_key FROM delivery_tasks WHERE id=?");
                    $q->execute([$taskId]);
                    $tr = $q->fetch();
                    if ($tr) {
                        $serviceName = (string)($tr['service_name'] ?? '');
                        if ($unitKey === '') $unitKey = (string)($tr['unit_key'] ?? '');
                    }
                }
                if ($serviceName === '' && $productId > 0 && $oppId > 0) {
                    $q = $pdo->prepare("SELECT service_name FROM quotation_items WHERE opportunity_id=? AND product_id=? LIMIT 1");
                    $q->execute([$oppId, $productId]);
                    $serviceName = (string)($q->fetchColumn() ?: '');
                }
            } catch (Throwable $e) {}
        }
        // 单位号：unit_key 优先，没有就用 applicant_idx
        if ($unitKey === '' && $applicantIdx > 0) $unitKey = (string)$applicantIdx;
        // 服务名里可能已自带 " · 姓名#N" 后缀（交付任务的 service_name），去掉避免重复
        $serviceName = preg_replace('/\s*·.*$/u', '', $serviceName);

        $stmt = $pdo->prepare("INSERT INTO document_change_logs
            (opportunity_id, delivery_task_id, applicant_idx, scope, doc_name, action, file_name, file_path, user_id, user_name, service_name, unit_key, created_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, (datetime('now','+7 hours')))");
        $stmt->execute([
            $oppId,
            $taskId,
            $applicantIdx,
            (string)($row['scope'] ?? ''),
            (string)($row['doc_name'] ?? ''),
            (string)($row['action'] ?? ''),
            (string)($row['file_name'] ?? ''),
            (string)($row['file_path'] ?? ''),
            (int)($row['user_id'] ?? 0),
            (string)($row['user_name'] ?? ''),
            $serviceName,
            $unitKey,
        ]);
    } catch (PDOException $e) { /* 日志失败不阻断主流程 */ }
}

function logOperation($pdo, $userId, $username, $action, $targetType = '', $targetId = 0, $detail = '') {
    try {
        $ip = $_SERVER['REMOTE_ADDR'] ?? 'unknown';
        $stmt = $pdo->prepare("INSERT INTO operation_logs (user_id, username, action, target_type, target_id, detail, ip, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, (datetime('now','+7 hours')))");
        $stmt->execute([$userId, $username, $action, $targetType, $targetId, $detail, $ip]);
    } catch (PDOException $e) {
        // Silently fail
    }
}

function getCurrentUserInfo($pdo) {
    $userId = verifyToken();
    if (!$userId) return null;
    try {
        $stmt = $pdo->prepare("SELECT id, username, name FROM users WHERE id = ?");
        $stmt->execute([$userId]);
        return $stmt->fetch();
    } catch (PDOException $e) {
        return null;
    }
}

function autoRecycleOpportunities($pdo) {
    try {
        // 确保 status_changed_at 列存在
        try { $pdo->exec("ALTER TABLE opportunities ADD COLUMN status_changed_at DATETIME DEFAULT CURRENT_TIMESTAMP"); } catch (PDOException $e) {}

        // 检查是否启用自动流转
        $enabled = getSystemSetting($pdo, 'opp_auto_recycle_enabled', '1');
        if ($enabled !== '1') return [];

        // 读取配置的天数
        $days = intval(getSystemSetting($pdo, 'opp_auto_recycle_days', '7'));
        if ($days <= 0) $days = 7;

        // 自动流转回公海规则：
        // 1. 仅限私海中 真·开发中（status='developing' 且未签约 signed_at 为空）的商机；
        //    已签约（signed_at 非空，DB 上仍是 developing）及其他状态都不再自动流转
        // 2. 「无跟进记录 N 天」：MAX(opportunity_followups.created_at) 早于 N 天；
        //    若从未有跟进记录，则退化为按 status_changed_at 判断
        // 3. 流转后记录日志
        $sql = "SELECT o.id, o.name, o.owner, o.pool, o.status,
                       COALESCE((SELECT MAX(created_at) FROM opportunity_followups WHERE opportunity_id=o.id), o.status_changed_at) AS last_activity
                FROM opportunities o
                WHERE o.pool='private' AND o.status='developing' AND (o.signed_at IS NULL OR o.signed_at='')";
        $rows = $pdo->query($sql)->fetchAll();
        $recycled = [];
        foreach ($rows as $opp) {
            $la = $opp['last_activity'];
            if (!$la) continue;
            // 比较：last_activity 距今 ≥ $days 天才触发
            $chk = $pdo->prepare("SELECT CASE WHEN datetime(?) <= datetime('now','+7 hours','-' || ? || ' days') THEN 1 ELSE 0 END");
            $chk->execute([$la, $days]);
            if ((int)$chk->fetchColumn() !== 1) continue;

            $upd = $pdo->prepare("UPDATE opportunities SET pool='public', owner='', updated_at=(datetime('now','+7 hours')), status_changed_at=(datetime('now','+7 hours')) WHERE id=?");
            $upd->execute([$opp['id']]);
            logTransfer($pdo, $opp['id'], 'auto_recycle', $opp['owner'], '', 'private', 'public', 'system',
                "{$days} 天无跟进记录，系统自动流转回公海");
            $actStmt = $pdo->prepare("INSERT INTO activities (content_zh, content_en, content_id, created_at) VALUES (?, ?, ?, (datetime('now','+7 hours')))");
            $actStmt->execute([
                "商机【{$opp['name']}】超过 {$days} 天无跟进记录，已自动流转回公海（原负责人: {$opp['owner']}）",
                "Opportunity [{$opp['name']}] auto-recycled to public pool after {$days} days without follow-up (previous owner: {$opp['owner']})",
                "Peluang [{$opp['name']}] otomatis dikembalikan ke kolam publik setelah {$days} hari tanpa tindak lanjut (pemilik sebelumnya: {$opp['owner']})"
            ]);
            $recycled[] = ['id' => $opp['id'], 'name' => $opp['name'], 'previous_owner' => $opp['owner'], 'days' => $days];
            // 通知原负责人
            $prevOwnerId = findUserIdByName($pdo, $opp['owner'] ?? '');
            if ($prevOwnerId) {
                createNotification($pdo, $prevOwnerId, 'opportunity_auto_recycled',
                    '', '', '/opportunities?pool=public&oppId=' . (int)$opp['id'],
                    'opportunity', (int)$opp['id'],
                    'opportunity_auto_recycled', ['oppName' => $opp['name'], 'days' => $days]);
            }
            // 通知所有销售/销售经理：公海新增
            notifyByRoles($pdo, ['sales', 'sales_manager'], 'opportunity_in_public_pool',
                '', '', '/opportunities?pool=public&oppId=' . (int)$opp['id'],
                'opportunity', (int)$opp['id'], $prevOwnerId,
                'opportunity_in_public_pool_recycled', ['oppName' => $opp['name']]);
        }
        return $recycled;
    } catch (PDOException $e) {
        // 如果出错（如列不存在），静默失败，不影响正常查询
        return [];
    }
}

function handleAutoRecycleOpportunities($pdo) {
    // 可以通过 cron 调用: curl https://os.bantuqifu.com/api/handler.php?action=autoRecycleOpportunities
    $recycled = autoRecycleOpportunities($pdo);
    jsonResponse(['success' => true, 'recycled_count' => count($recycled), 'recycled' => $recycled]);
}

// 构造商机列表 WHERE（含基本字段过滤 + 角色可见性）。
// $extra 可以追加额外条件，例如 popover 内"按销售筛选"时叠加 o.owner=?。
function buildOpportunityListFilter(PDO $pdo, array $extra = []): array {
    $where = "WHERE 1=1";
    $params = [];

    if (!empty($_GET['id']))         { $where .= " AND o.id = ?";        $params[] = (int)$_GET['id']; }
    if (!empty($_GET['name']))       {
        // 同时匹配商机名 / 关联客户名 / 客户简称 / 群编号 / 群名称（方便用群编号搜商机）
        $where .= " AND (o.name LIKE ? OR c.name LIKE ? OR c.short_name LIKE ? OR c.group_id LIKE ? OR c.group_name LIKE ?)";
        $kw = '%' . $_GET['name'] . '%';
        $params[] = $kw; $params[] = $kw; $params[] = $kw; $params[] = $kw; $params[] = $kw;
    }
    if (!empty($_GET['status'])) {
        $st = (string)$_GET['status'];
        if ($st === 'signed') {
            $where .= " AND o.status='developing' AND o.signed_at IS NOT NULL AND o.signed_at != ''";
        } elseif ($st === 'developing') {
            $where .= " AND o.status='developing' AND (o.signed_at IS NULL OR o.signed_at='')";
        } elseif ($st === 'closed') {
            // 已成交：已签约 + 交付中 + 待收尾款 + 已完结。
            // 排除"真·开发中"(status=developing 且 signed_at 空) 和 终止/流失/取消。
            // 已签约在 DB 上 status='developing' + signed_at 非空，需特别保留。
            $where .= " AND (
                o.status IN ('delivering','pending_payment','completed')
                OR (o.status='developing' AND o.signed_at IS NOT NULL AND o.signed_at != '')
            )";
        } else {
            $where .= " AND o.status = ?"; $params[] = $st;
        }
    }
    if (!empty($_GET['owner']))       { $where .= " AND o.owner LIKE ?";   $params[] = '%' . $_GET['owner'] . '%'; }
    if (!empty($_GET['customer_id'])) { $where .= " AND o.customer_id = ?"; $params[] = (int)$_GET['customer_id']; }
    if (isset($_GET['pool']) && $_GET['pool'] !== '') { $where .= " AND o.pool = ?"; $params[] = $_GET['pool']; }
    // 已流失：单独的 Tab（lost=1）只看 status='lost'；私海/公海默认不显示已流失
    if (!empty($_GET['lost'])) {
        $where .= " AND o.status = 'lost'";
    } else {
        $where .= " AND o.status != 'lost'";
    }
    if (!empty($_GET['created_from'])) { $where .= " AND o.created_at >= ?"; $params[] = $_GET['created_from']; }
    if (!empty($_GET['created_to']))   { $where .= " AND o.created_at <= ?"; $params[] = $_GET['created_to']; }

    // 额外过滤（popover 等场景叠加）
    if (!empty($extra['owner_eq'])) {
        $where .= " AND o.owner = ?"; $params[] = (string)$extra['owner_eq'];
    }

    // 角色可见性
    $userId = verifyToken();
    $roleStmt = $pdo->prepare("SELECT role, name, team_id FROM users WHERE id = ?");
    $roleStmt->execute([$userId]);
    $me = $roleStmt->fetch();
    $myRole = $me['role'] ?? 'staff';
    $myName = $me['name'] ?? '';
    $myTeamId = (int)($me['team_id'] ?? 0);

    if ($myRole === 'admin' || $myRole === 'dispatcher' || $myRole === 'finance_team') {
        // 看全部
    } elseif ($myRole === 'sales_manager') {
        $teamNames = [];
        if ($myTeamId > 0) {
            $tmStmt = $pdo->prepare("SELECT name FROM users WHERE team_id = ?");
            $tmStmt->execute([$myTeamId]);
            foreach ($tmStmt->fetchAll() as $row) { $teamNames[] = $row['name']; }
        }
        if ($myName && !in_array($myName, $teamNames)) $teamNames[] = $myName;
        if (empty($teamNames)) {
            $where .= " AND o.pool = 'public'";
        } else {
            $placeholders = implode(',', array_fill(0, count($teamNames), '?'));
            $where .= " AND (o.pool = 'public' OR (o.pool = 'private' AND o.owner IN ($placeholders)))";
            foreach ($teamNames as $n) { $params[] = $n; }
        }
    } elseif ($myRole === 'sales') {
        $where .= " AND (o.pool = 'public' OR (o.pool = 'private' AND o.owner = ?))";
        $params[] = $myName;
    } else {
        $where .= " AND o.pool = 'public'";
    }

    return ['where' => $where, 'params' => $params, 'user_id' => $userId, 'role' => $myRole];
}

function handleGetOpportunities($pdo) {
    autoRecycleOpportunities($pdo);

    $current = max(1, (int)($_GET['current'] ?? 1));
    $pageSize = max(1, min(100, (int)($_GET['pageSize'] ?? 10)));
    $offset = ($current - 1) * $pageSize;

    $f = buildOpportunityListFilter($pdo);
    $where = $f['where']; $params = $f['params'];

    // Count total
    $countStmt = $pdo->prepare("SELECT COUNT(*) FROM opportunities o LEFT JOIN customers c ON o.customer_id = c.id $where");
    $countStmt->execute($params);
    $total = (int)$countStmt->fetchColumn();

    // 顶部汇总：按币种分桶汇总过滤后全部商机的总金额（不是当前页），
    // 并按状态进一步拆分（developing+signed_at 视为虚拟 'signed' 状态）
    $sumStmt = $pdo->prepare("SELECT
            CASE WHEN o.status='developing' AND o.signed_at IS NOT NULL AND o.signed_at!='' THEN 'signed' ELSE o.status END as st,
            UPPER(COALESCE(o.currency,'IDR')) ccy,
            COUNT(*) c,
            COALESCE(SUM(o.total_amount),0) amt
        FROM opportunities o LEFT JOIN customers c ON o.customer_id = c.id $where
        GROUP BY st, ccy");
    $sumStmt->execute($params);
    $summary = ['cny' => 0.0, 'idr' => 0.0, 'paid_cny' => 0.0, 'paid_idr' => 0.0];
    $byStatusMap = [];
    foreach ($sumStmt->fetchAll() as $r) {
        $st = (string)$r['st'];
        $isCny = ($r['ccy'] === 'CNY' || $r['ccy'] === 'RMB');
        if ($isCny) $summary['cny'] += (float)$r['amt']; else $summary['idr'] += (float)$r['amt'];
        if (!isset($byStatusMap[$st])) $byStatusMap[$st] = ['status' => $st, 'count' => 0, 'cny' => 0.0, 'idr' => 0.0, 'paid_cny' => 0.0, 'paid_idr' => 0.0];
        $byStatusMap[$st]['count'] += (int)$r['c'];
        if ($isCny) $byStatusMap[$st]['cny'] += (float)$r['amt']; else $byStatusMap[$st]['idr'] += (float)$r['amt'];
    }
    // 已确认收款（按 payment_method 前缀分桶；idr_*/rmb_* 决定币种，回退 quotation_currency/currency）
    $paidStmt = $pdo->prepare("SELECT
            CASE WHEN o.status='developing' AND o.signed_at IS NOT NULL AND o.signed_at!='' THEN 'signed' ELSE o.status END as st,
            CASE WHEN op.payment_method LIKE 'idr%' THEN 'IDR'
                 WHEN op.payment_method LIKE 'rmb%' THEN 'CNY'
                 ELSE UPPER(COALESCE(op.quotation_currency, o.currency, 'IDR')) END as ccy,
            COALESCE(SUM(op.actual_amount),0) as paid
        FROM opportunities o LEFT JOIN customers c ON o.customer_id = c.id
        INNER JOIN opportunity_payments op ON op.opportunity_id = o.id AND op.status='confirmed'
        $where
        GROUP BY st, ccy");
    $paidStmt->execute($params);
    foreach ($paidStmt->fetchAll() as $r) {
        $st = (string)$r['st'];
        $isCny = ($r['ccy'] === 'CNY' || $r['ccy'] === 'RMB');
        if ($isCny) $summary['paid_cny'] += (float)$r['paid']; else $summary['paid_idr'] += (float)$r['paid'];
        // 极小概率：有收款但该 status 没在总额聚合里出现（理论上不会），兜底创建一条
        if (!isset($byStatusMap[$st])) $byStatusMap[$st] = ['status' => $st, 'count' => 0, 'cny' => 0.0, 'idr' => 0.0, 'paid_cny' => 0.0, 'paid_idr' => 0.0];
        if ($isCny) $byStatusMap[$st]['paid_cny'] += (float)$r['paid']; else $byStatusMap[$st]['paid_idr'] += (float)$r['paid'];
    }
    // 固定显示顺序，未列出的状态追加末尾
    $stOrder = ['developing','signed','delivering','pending_payment','completed','terminated','lost','cancelled'];
    $byStatus = [];
    foreach ($stOrder as $s) if (isset($byStatusMap[$s])) { $byStatus[] = $byStatusMap[$s]; unset($byStatusMap[$s]); }
    foreach ($byStatusMap as $row) $byStatus[] = $row;
    $summary['by_status'] = $byStatus;

    // Fetch page
    $sql = "SELECT o.*, COALESCE(c.short_name, c.name) as customer_name, c.name as customer_full_name, c.group_name as customer_group_name, c.group_id as customer_group_id,
                   (SELECT COUNT(*) FROM quotation_items WHERE opportunity_id = o.id) as quotation_item_count,
                   (SELECT GROUP_CONCAT(COALESCE(quantity,1), ',') FROM quotation_items WHERE opportunity_id = o.id) as quotation_item_quantities,
                   (SELECT payment_ratio FROM opportunity_payments WHERE opportunity_id = o.id ORDER BY id ASC LIMIT 1) as first_payment_ratio,
                   (SELECT COUNT(*) FROM opportunities o2 WHERE o2.customer_id = o.customer_id AND o2.status IN ('developing','delivering','pending_payment')) as customer_open_opp_count,
                   (SELECT COUNT(*) FROM delivery_tasks WHERE opportunity_id = o.id AND status IN ('assigned','in_progress','completed')) as dispatched_task_count
            FROM opportunities o LEFT JOIN customers c ON o.customer_id = c.id $where ORDER BY o.created_at DESC LIMIT $pageSize OFFSET $offset";
    $stmt = $pdo->prepare($sql);
    $stmt->execute($params);
    $data = $stmt->fetchAll();

    // 返回自动流转配置给前端
    $recycleDays = intval(getSystemSetting($pdo, 'opp_auto_recycle_days', '7'));
    $recycleEnabled = getSystemSetting($pdo, 'opp_auto_recycle_enabled', '1') === '1';

    jsonResponse(['success' => true, 'data' => $data, 'total' => $total, 'summary' => $summary, 'recycle_days' => $recycleDays, 'recycle_enabled' => $recycleEnabled]);
}

/**
 * 商机统计 Popover 专用：复用列表筛选 + 可叠加 owner_eq=具体销售名 单独看某人数据。
 * 返回：count + 分币种总额 + 已收 + by_status + by_category（4 大产品分类）。
 * by_category：通过 quotation_items LEFT JOIN products 按 product.category 分桶。
 */
function handleGetOpportunitySummary($pdo): void {
    $ownerEq = trim((string)($_GET['owner_eq'] ?? ''));
    $f = buildOpportunityListFilter($pdo, $ownerEq !== '' ? ['owner_eq' => $ownerEq] : []);
    $where = $f['where']; $params = $f['params'];
    // 默认排除「代缴美金单」类商机（subcategory='代缴'，纯代付政府费用、金额巨大会扭曲分析）
    // 前端可通过 include_proxy_pay=1 取消排除，把它纳入统计
    // 注意：保留「代缴员工社保」（subcategory='代缴员工社保'），那是月费型正常业务
    if (empty($_GET['include_proxy_pay'])) {
        $where .= " AND o.id NOT IN (" . analyticsExcludedOppSubquery() . ")";
    }

    // 1) 按状态+币种聚合（口径与列表 summary 一致）
    $sumStmt = $pdo->prepare("SELECT
            CASE WHEN o.status='developing' AND o.signed_at IS NOT NULL AND o.signed_at!='' THEN 'signed' ELSE o.status END as st,
            UPPER(COALESCE(o.currency,'IDR')) ccy,
            COUNT(*) c,
            COALESCE(SUM(o.total_amount),0) amt
        FROM opportunities o LEFT JOIN customers c ON o.customer_id = c.id $where
        GROUP BY st, ccy");
    $sumStmt->execute($params);
    $summary = ['cny' => 0.0, 'idr' => 0.0, 'paid_cny' => 0.0, 'paid_idr' => 0.0, 'count' => 0];
    $byStatusMap = [];
    foreach ($sumStmt->fetchAll() as $r) {
        $st = (string)$r['st'];
        $isCny = ($r['ccy'] === 'CNY' || $r['ccy'] === 'RMB');
        if ($isCny) $summary['cny'] += (float)$r['amt']; else $summary['idr'] += (float)$r['amt'];
        $summary['count'] += (int)$r['c'];
        if (!isset($byStatusMap[$st])) $byStatusMap[$st] = ['status' => $st, 'count' => 0, 'cny' => 0.0, 'idr' => 0.0, 'paid_cny' => 0.0, 'paid_idr' => 0.0];
        $byStatusMap[$st]['count'] += (int)$r['c'];
        if ($isCny) $byStatusMap[$st]['cny'] += (float)$r['amt']; else $byStatusMap[$st]['idr'] += (float)$r['amt'];
    }
    // 已收
    $paidStmt = $pdo->prepare("SELECT
            CASE WHEN o.status='developing' AND o.signed_at IS NOT NULL AND o.signed_at!='' THEN 'signed' ELSE o.status END as st,
            CASE WHEN op.payment_method LIKE 'idr%' THEN 'IDR'
                 WHEN op.payment_method LIKE 'rmb%' THEN 'CNY'
                 ELSE UPPER(COALESCE(op.quotation_currency, o.currency, 'IDR')) END as ccy,
            COALESCE(SUM(op.actual_amount),0) as paid
        FROM opportunities o LEFT JOIN customers c ON o.customer_id = c.id
        INNER JOIN opportunity_payments op ON op.opportunity_id = o.id AND op.status='confirmed'
        $where GROUP BY st, ccy");
    $paidStmt->execute($params);
    foreach ($paidStmt->fetchAll() as $r) {
        $st = (string)$r['st'];
        $isCny = ($r['ccy'] === 'CNY' || $r['ccy'] === 'RMB');
        if ($isCny) $summary['paid_cny'] += (float)$r['paid']; else $summary['paid_idr'] += (float)$r['paid'];
        if (!isset($byStatusMap[$st])) $byStatusMap[$st] = ['status' => $st, 'count' => 0, 'cny' => 0.0, 'idr' => 0.0, 'paid_cny' => 0.0, 'paid_idr' => 0.0];
        if ($isCny) $byStatusMap[$st]['paid_cny'] += (float)$r['paid']; else $byStatusMap[$st]['paid_idr'] += (float)$r['paid'];
    }
    $stOrder = ['developing','signed','delivering','pending_payment','completed','terminated','lost','cancelled'];
    $byStatus = [];
    foreach ($stOrder as $s) if (isset($byStatusMap[$s])) { $byStatus[] = $byStatusMap[$s]; unset($byStatusMap[$s]); }
    foreach ($byStatusMap as $row) $byStatus[] = $row;

    // 按服务分类视图独立的 WHERE：可选排除"开发中"（status=developing 且 signed_at 为空，
    // 真正还在前期跟进、未签约的商机），适合销售管理者只看已签约+在交付的项目分布
    $whereCat = $where;
    if (!empty($_GET['exclude_developing'])) {
        $whereCat .= " AND NOT (o.status='developing' AND (o.signed_at IS NULL OR o.signed_at=''))";
    }
    // 2) 按产品大分类（products.category）聚合：金额从 quotation_items.amount 按行归类，
    //    count 用 DISTINCT 商机 id（一个商机带跨类目服务时各类目都 +1）
    $catStmt = $pdo->prepare("SELECT
            COALESCE(NULLIF(TRIM(p.category), ''), '未分类') as cat,
            UPPER(COALESCE(o.currency,'IDR')) ccy,
            COUNT(DISTINCT o.id) c,
            COALESCE(SUM(qi.amount),0) amt
        FROM opportunities o
        LEFT JOIN customers c ON o.customer_id = c.id
        INNER JOIN quotation_items qi ON qi.opportunity_id = o.id
        LEFT JOIN products p ON qi.product_id = p.id
        $whereCat
        GROUP BY cat, ccy");
    $catStmt->execute($params);
    $byCatMap = [];
    foreach ($catStmt->fetchAll() as $r) {
        $cat = (string)$r['cat'];
        $isCny = ($r['ccy'] === 'CNY' || $r['ccy'] === 'RMB');
        if (!isset($byCatMap[$cat])) $byCatMap[$cat] = ['category' => $cat, 'count' => 0, 'cny' => 0.0, 'idr' => 0.0];
        $byCatMap[$cat]['count'] += (int)$r['c'];
        if ($isCny) $byCatMap[$cat]['cny'] += (float)$r['amt']; else $byCatMap[$cat]['idr'] += (float)$r['amt'];
    }
    $catOrder = ['签证','企业服务','财税服务','资质办理','未分类'];
    $byCategory = [];
    foreach ($catOrder as $c) if (isset($byCatMap[$c])) { $byCategory[] = $byCatMap[$c]; unset($byCatMap[$c]); }
    foreach ($byCatMap as $row) $byCategory[] = $row;

    // 3) 同口径再下钻到具体产品（用于"按服务分类"展开行）
    $prodStmt = $pdo->prepare("SELECT
            COALESCE(NULLIF(TRIM(p.category), ''), '未分类') as cat,
            COALESCE(p.id, 0) as pid,
            COALESCE(NULLIF(TRIM(p.name_zh), ''), NULLIF(TRIM(qi.service_name), ''), '未关联产品') as product_name,
            UPPER(COALESCE(o.currency,'IDR')) ccy,
            COUNT(DISTINCT o.id) c,
            COALESCE(SUM(qi.amount),0) amt
        FROM opportunities o
        LEFT JOIN customers c ON o.customer_id = c.id
        INNER JOIN quotation_items qi ON qi.opportunity_id = o.id
        LEFT JOIN products p ON qi.product_id = p.id
        $whereCat
        GROUP BY cat, pid, product_name, ccy");
    $prodStmt->execute($params);
    $prodMap = [];
    foreach ($prodStmt->fetchAll() as $r) {
        $cat = (string)$r['cat'];
        $key = $cat . '|' . (int)$r['pid'] . '|' . (string)$r['product_name'];
        $isCny = ($r['ccy'] === 'CNY' || $r['ccy'] === 'RMB');
        if (!isset($prodMap[$key])) $prodMap[$key] = [
            'category' => $cat,
            'product_id' => (int)$r['pid'],
            'product_name' => (string)$r['product_name'],
            'count' => 0, 'cny' => 0.0, 'idr' => 0.0,
        ];
        $prodMap[$key]['count'] += (int)$r['c'];
        if ($isCny) $prodMap[$key]['cny'] += (float)$r['amt']; else $prodMap[$key]['idr'] += (float)$r['amt'];
    }
    $byProduct = array_values($prodMap);

    // 分类视图专属合计（应用 $whereCat：可能排除开发中商机；INNER JOIN qi 排除没报价的商机）
    $catSumStmt = $pdo->prepare("SELECT
            COUNT(DISTINCT o.id) c,
            COALESCE(SUM(CASE WHEN UPPER(COALESCE(o.currency,'IDR'))='IDR' THEN qi.amount ELSE 0 END),0) idr,
            COALESCE(SUM(CASE WHEN UPPER(COALESCE(o.currency,'IDR')) IN ('CNY','RMB') THEN qi.amount ELSE 0 END),0) cny
        FROM opportunities o
        LEFT JOIN customers c ON o.customer_id = c.id
        INNER JOIN quotation_items qi ON qi.opportunity_id = o.id
        $whereCat");
    $catSumStmt->execute($params);
    $cs = $catSumStmt->fetch() ?: [];

    $summary['by_status'] = $byStatus;
    $summary['by_category'] = $byCategory;
    $summary['by_product'] = $byProduct;
    $summary['cat_total'] = [
        'count' => (int)($cs['c'] ?? 0),
        'cny'   => (float)($cs['cny'] ?? 0),
        'idr'   => (float)($cs['idr'] ?? 0),
    ];

    jsonResponse(['success' => true, 'summary' => $summary]);
}

/**
 * 防重复录入：查某客户名下"可疑"商机
 * 判定：进行中（developing/delivering/pending_payment）+ 10 天内创建
 */
function handleCheckCustomerOpenOpportunities($pdo) {
    verifyToken();
    $customerId = (int)($_GET['customer_id'] ?? 0);
    if ($customerId <= 0) jsonResponse(['success' => true, 'data' => []]);
    $stmt = $pdo->prepare("
        SELECT id, name, status, owner, created_at
        FROM opportunities
        WHERE customer_id = ?
          AND status IN ('developing', 'delivering', 'pending_payment')
          AND created_at >= datetime('now','+7 hours','-10 days')
        ORDER BY created_at DESC
        LIMIT 20
    ");
    $stmt->execute([$customerId]);
    jsonResponse(['success' => true, 'data' => $stmt->fetchAll()]);
}

function handleCreateOpportunity($pdo, $input) {
    // 必填校验：客户
    $customerId = (int)($input['customer_id'] ?? 0);
    if ($customerId <= 0) {
        jsonResponse(['success' => false, 'errorMessage' => '请选择客户'], 400);
    }
    // 确保 status_changed_at 列存在
    try { $pdo->exec("ALTER TABLE opportunities ADD COLUMN status_changed_at DATETIME DEFAULT CURRENT_TIMESTAMP"); } catch (PDOException $e) {}
    // 默认公海/私海: 只有 admin 默认创建到公海（方便分配）；sales_manager / sales 都默认放到自己的私海
    $role = getCurrentUserRole($pdo);
    $pool = ($role === 'admin') ? 'public' : 'private';
    // 允许前端指定 pool
    if (isset($input['pool']) && $input['pool'] !== '') {
        $pool = $input['pool'];
    }

    // owner 不再由前端表单传入：默认取当前用户姓名
    $owner = $input['owner'] ?? '';
    if ($owner === '') {
        $me = getCurrentUserInfo($pdo);
        $owner = $me ? ($me['name'] ?? '') : '';
    }

    $insertParams = [
        $input['lead_id'] ?? null,
        $input['customer_id'] ?? null,
        $input['name'] ?? '',
        $input['contact_person'] ?? '',
        $input['phone'] ?? '',
        $input['requirement'] ?? '',
        $input['status'] ?? 'developing',
        $input['currency'] ?? 'IDR',
        $input['total_amount'] ?? 0,
        $owner,
        $input['notes'] ?? '',
        $pool,
    ];
    // 显式写 created_at / updated_at 用 +7 hours，避免依赖 DEFAULT CURRENT_TIMESTAMP（SQLite 默认是 UTC）
    try {
        $stmt = $pdo->prepare("INSERT INTO opportunities (lead_id, customer_id, name, contact_person, phone, requirement, status, currency, total_amount, owner, notes, pool, status_changed_at, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, (datetime('now','+7 hours')), (datetime('now','+7 hours')), (datetime('now','+7 hours')))");
        $stmt->execute($insertParams);
    } catch (PDOException $e) {
        // 回退：缺少 status_changed_at / updated_at 列时
        try {
            $stmt = $pdo->prepare("INSERT INTO opportunities (lead_id, customer_id, name, contact_person, phone, requirement, status, currency, total_amount, owner, notes, pool, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, (datetime('now','+7 hours')))");
            $stmt->execute($insertParams);
        } catch (PDOException $e2) {
            $stmt = $pdo->prepare("INSERT INTO opportunities (lead_id, customer_id, name, contact_person, phone, requirement, status, currency, total_amount, owner, notes, pool) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)");
            $stmt->execute($insertParams);
        }
    }
    $newId = (int)$pdo->lastInsertId();

    // 公海新增商机：通知所有销售和销售经理
    if ($pool === 'public') {
        $oppName = $input['name'] ?? '';
        notifyByRoles($pdo, ['sales', 'sales_manager'], 'opportunity_in_public_pool',
            '', '', '/opportunities?pool=public&oppId=' . $newId,
            'opportunity', $newId, currentUserIdSafe(),
            'opportunity_in_public_pool_new', ['oppName' => $oppName]);
    }

    jsonResponse(['success' => true, 'id' => $newId]);
}

/**
 * 级联删除商机：把商机本体 + 关联的交付执行 + 财务数据 + 文档 全部清除。
 * 仅 admin 可调用。OSS 对象和 uploads 本地文件不回收（孤儿，可另行清理）。
 */
function handleDeleteOpportunity($pdo, $input) {
    $userId = verifyToken();
    if (!isUserAdmin($pdo, $userId)) {
        jsonResponse(['success' => false, 'errorMessage' => '仅管理员可删除商机'], 403);
    }
    $id = (int)($input['id'] ?? 0);
    if (!$id) jsonResponse(['success' => false, 'errorMessage' => 'id required'], 400);

    // 预检：商机是否存在
    $chk = $pdo->prepare("SELECT id, name FROM opportunities WHERE id=?");
    $chk->execute([$id]);
    $opp = $chk->fetch();
    if (!$opp) jsonResponse(['success' => false, 'errorMessage' => '商机不存在'], 404);

    // 先查出要删的交付任务 id，后面同步清 task_costs / vendor_portal_uploads
    $taskIds = [];
    try {
        $ts = $pdo->prepare("SELECT id FROM delivery_tasks WHERE opportunity_id=?");
        $ts->execute([$id]);
        $taskIds = array_map('intval', $ts->fetchAll(PDO::FETCH_COLUMN));
    } catch (PDOException $e) {}

    // 级联删除（表不存在时 try/catch 吞掉）
    $cascadeTables = [
        // 交付侧
        'delivery_tasks',
        // 商机子表
        'opportunity_payments',
        'opportunity_profits',
        'opportunity_transfers',
        'opportunity_followups',
        'opportunity_documents',
        'opportunity_files',
        'quotation_items',
        // 财务相关（按 opportunity_id 直接关联的）
        'contracts',
        'invoices',
        'opportunity_tax_snapshots',
        'channel_commissions',
    ];
    $summary = ['opportunity_id' => $id];
    $pdo->beginTransaction();
    try {
        // 按 task_id 清理任务成本、供应商门户上传、执行提成（这些挂在任务上，不是直接挂商机）
        if (!empty($taskIds)) {
            $ph = implode(',', array_fill(0, count($taskIds), '?'));
            foreach (['task_costs', 'vendor_portal_uploads', 'executor_commissions', 'vendor_settlements'] as $tbl) {
                try {
                    $s = $pdo->prepare("DELETE FROM $tbl WHERE task_id IN ($ph)");
                    $s->execute($taskIds);
                    $summary[$tbl] = $s->rowCount();
                } catch (PDOException $e) { $summary[$tbl] = 'skipped (' . $e->getMessage() . ')'; }
            }
        }
        foreach ($cascadeTables as $tbl) {
            try {
                $s = $pdo->prepare("DELETE FROM $tbl WHERE opportunity_id=?");
                $s->execute([$id]);
                $summary[$tbl] = $s->rowCount();
            } catch (PDOException $e) { $summary[$tbl] = 'skipped (' . $e->getMessage() . ')'; }
        }
        // 主表
        $pdo->prepare("DELETE FROM opportunities WHERE id=?")->execute([$id]);
        $summary['opportunities'] = 1;
        $pdo->commit();
    } catch (Exception $e) {
        $pdo->rollBack();
        jsonResponse(['success' => false, 'errorMessage' => '删除失败：' . $e->getMessage()], 500);
    }

    jsonResponse(['success' => true, 'deleted' => $summary, 'opp_name' => $opp['name'] ?? '']);
}

function handleUpdateOpportunity($pdo, $input) {
    $id = $input['id'] ?? 0;
    if (!$id) {
        jsonResponse(['success' => false, 'errorMessage' => 'ID is required'], 400);
    }
    // 确保 status_changed_at 列存在
    try { $pdo->exec("ALTER TABLE opportunities ADD COLUMN status_changed_at DATETIME DEFAULT CURRENT_TIMESTAMP"); } catch (PDOException $e) {}

    // 先读取现有数据，只覆盖传入的字段
    $existing = $pdo->prepare("SELECT * FROM opportunities WHERE id = ?");
    $existing->execute([$id]);
    $old = $existing->fetch();
    if (!$old) {
        jsonResponse(['success' => false, 'errorMessage' => 'Opportunity not found'], 404);
    }

    // 合并: 传入的字段覆盖旧值，未传入的保持不变
    $merged = [];
    $fields = ['lead_id', 'customer_id', 'name', 'contact_person', 'phone', 'requirement', 'status', 'currency', 'owner', 'notes', 'pool'];
    foreach ($fields as $f) {
        $merged[$f] = array_key_exists($f, $input) ? $input[$f] : $old[$f];
    }

    // Recalculate total_amount from quotation_items
    $totalStmt = $pdo->prepare("SELECT COALESCE(SUM(amount), 0) FROM quotation_items WHERE opportunity_id = ?");
    $totalStmt->execute([$id]);
    $totalAmount = (float)$totalStmt->fetchColumn();
    if ($totalAmount == 0) {
        $totalAmount = array_key_exists('total_amount', $input) ? $input['total_amount'] : $old['total_amount'];
    }

    // 检查状态是否发生变化，如果变化则更新 status_changed_at
    $statusChanged = ($merged['status'] !== $old['status']);
    $updateParams = [
        $merged['lead_id'],
        $merged['customer_id'],
        $merged['name'],
        $merged['contact_person'],
        $merged['phone'],
        $merged['requirement'],
        $merged['status'],
        $merged['currency'],
        $totalAmount,
        $merged['owner'],
        $merged['notes'],
        $merged['pool'],
        $id,
    ];
    $baseSql = "UPDATE opportunities SET lead_id=?, customer_id=?, name=?, contact_person=?, phone=?, requirement=?, status=?, currency=?, total_amount=?, owner=?, notes=?, pool=?, updated_at=(datetime('now','+7 hours'))";
    try {
        $sql = $statusChanged ? ($baseSql . ", status_changed_at=(datetime('now','+7 hours')) WHERE id=?") : ($baseSql . " WHERE id=?");
        $stmt = $pdo->prepare($sql);
        $stmt->execute($updateParams);
    } catch (PDOException $e) {
        $stmt = $pdo->prepare($baseSql . " WHERE id=?");
        $stmt->execute($updateParams);
    }
    jsonResponse(['success' => true]);
}

function logTransfer($pdo, $oppId, $action, $fromOwner, $toOwner, $fromPool, $toPool, $operator, $notes = '') {
    $stmt = $pdo->prepare("INSERT INTO opportunity_transfers (opportunity_id, action, from_owner, to_owner, from_pool, to_pool, operator, notes) VALUES (?, ?, ?, ?, ?, ?, ?, ?)");
    $stmt->execute([$oppId, $action, $fromOwner, $toOwner, $fromPool, $toPool, $operator, $notes]);
}

function handleClaimOpportunity($pdo, $input) {
    $id = $input['id'] ?? 0;
    if (!$id) {
        jsonResponse(['success' => false, 'errorMessage' => 'ID is required'], 400);
    }
    // 确保 status_changed_at 列存在（安全迁移）
    try { $pdo->exec("ALTER TABLE opportunities ADD COLUMN status_changed_at DATETIME DEFAULT CURRENT_TIMESTAMP"); } catch (PDOException $e) {}
    $role = getCurrentUserRole($pdo);
    if (!in_array($role, ['sales', 'sales_manager'])) {
        jsonResponse(['success' => false, 'errorMessage' => '只有销售和销售经理可以认领商机'], 403);
    }
    $currentUserName = getCurrentUserName($pdo);
    if (!$currentUserName) {
        jsonResponse(['success' => false, 'errorMessage' => 'Unauthorized'], 401);
    }
    $stmt = $pdo->prepare("SELECT pool, owner, status FROM opportunities WHERE id = ?");
    $stmt->execute([$id]);
    $opp = $stmt->fetch();
    if (!$opp || $opp['pool'] !== 'public') {
        jsonResponse(['success' => false, 'errorMessage' => '只能认领公海商机'], 400);
    }
    if ($opp['status'] !== 'developing') {
        jsonResponse(['success' => false, 'errorMessage' => '只有开发中的商机可以认领'], 400);
    }
    try {
        $stmt = $pdo->prepare("UPDATE opportunities SET pool='private', owner=?, updated_at=(datetime('now','+7 hours')), status_changed_at=(datetime('now','+7 hours')) WHERE id=?");
        $stmt->execute([$currentUserName, $id]);
    } catch (PDOException $e) {
        // 回退：如果 status_changed_at 列确实不存在，先加列再重试；若仍失败则不更新该列
        try { $pdo->exec("ALTER TABLE opportunities ADD COLUMN status_changed_at DATETIME DEFAULT CURRENT_TIMESTAMP"); } catch (PDOException $e2) {}
        try {
            $stmt = $pdo->prepare("UPDATE opportunities SET pool='private', owner=?, updated_at=(datetime('now','+7 hours')), status_changed_at=(datetime('now','+7 hours')) WHERE id=?");
            $stmt->execute([$currentUserName, $id]);
        } catch (PDOException $e3) {
            $stmt = $pdo->prepare("UPDATE opportunities SET pool='private', owner=?, updated_at=(datetime('now','+7 hours')) WHERE id=?");
            $stmt->execute([$currentUserName, $id]);
        }
    }
    logTransfer($pdo, $id, 'claim', $opp['owner'] ?? '', $currentUserName, 'public', 'private', $currentUserName, '从公海认领');
    jsonResponse(['success' => true]);
}

function handleTransferOpportunity($pdo, $input) {
    $id = $input['id'] ?? 0;
    $newOwner = $input['new_owner'] ?? '';
    $toPool = $input['to_pool'] ?? ''; // 可选: 'public' 表示退回公海
    if (!$id) {
        jsonResponse(['success' => false, 'errorMessage' => 'ID is required'], 400);
    }
    // 确保 status_changed_at 列存在
    try { $pdo->exec("ALTER TABLE opportunities ADD COLUMN status_changed_at DATETIME DEFAULT CURRENT_TIMESTAMP"); } catch (PDOException $e) {}
    $currentUserName = getCurrentUserName($pdo);
    $stmt = $pdo->prepare("SELECT pool, owner, status FROM opportunities WHERE id = ?");
    $stmt->execute([$id]);
    $opp = $stmt->fetch();
    if (!$opp) {
        jsonResponse(['success' => false, 'errorMessage' => 'Opportunity not found'], 404);
    }
    if ($opp['status'] !== 'developing') {
        // 管理员可在交付/收尾阶段强制转移；其他角色仍限开发中
        $opUid = verifyToken();
        $opRole = '';
        if ($opUid) {
            $rs = $pdo->prepare("SELECT role FROM users WHERE id = ? LIMIT 1");
            $rs->execute([$opUid]);
            $opRole = (string)($rs->fetchColumn() ?: '');
        }
        if ($opRole !== 'admin') {
            jsonResponse(['success' => false, 'errorMessage' => '只有开发中的商机可以转移（管理员可强制转移）'], 400);
        }
    }

    if ($toPool === 'public') {
        // 退回公海
        try {
            $stmt = $pdo->prepare("UPDATE opportunities SET pool='public', owner='', updated_at=(datetime('now','+7 hours')), status_changed_at=(datetime('now','+7 hours')) WHERE id=?");
            $stmt->execute([$id]);
        } catch (PDOException $e) {
            $stmt = $pdo->prepare("UPDATE opportunities SET pool='public', owner='', updated_at=(datetime('now','+7 hours')) WHERE id=?");
            $stmt->execute([$id]);
        }
        logTransfer($pdo, $id, 'release', $opp['owner'] ?? '', '', $opp['pool'] ?? 'private', 'public', $currentUserName, '退回公海');
        // 通知原 owner + 所有销售/销售经理
        $prevOwnerId = findUserIdByName($pdo, $opp['owner'] ?? '');
        $oppNameRow = $pdo->prepare("SELECT name FROM opportunities WHERE id=?");
        $oppNameRow->execute([$id]);
        $oppName = $oppNameRow->fetchColumn() ?: '';
        if ($prevOwnerId) {
            createNotification($pdo, $prevOwnerId, 'opportunity_released',
                '', '', '/opportunities?pool=public&oppId=' . (int)$id,
                'opportunity', (int)$id,
                'opportunity_released', ['oppName' => $oppName, 'uname' => $currentUserName]);
        }
        notifyByRoles($pdo, ['sales', 'sales_manager'], 'opportunity_in_public_pool',
            '', '', '/opportunities?pool=public&oppId=' . (int)$id,
            'opportunity', (int)$id, currentUserIdSafe(),
            'opportunity_in_public_pool_returned', ['oppName' => $oppName]);
    } else {
        // 转移给指定人 — 重置7天计时器
        if (!$newOwner) {
            jsonResponse(['success' => false, 'errorMessage' => '请选择转移目标'], 400);
        }
        try {
            $stmt = $pdo->prepare("UPDATE opportunities SET owner=?, pool='private', updated_at=(datetime('now','+7 hours')), status_changed_at=(datetime('now','+7 hours')) WHERE id=?");
            $stmt->execute([$newOwner, $id]);
        } catch (PDOException $e) {
            $stmt = $pdo->prepare("UPDATE opportunities SET owner=?, pool='private', updated_at=(datetime('now','+7 hours')) WHERE id=?");
            $stmt->execute([$newOwner, $id]);
        }
        logTransfer($pdo, $id, 'transfer', $opp['owner'] ?? '', $newOwner, $opp['pool'] ?? 'private', 'private', $currentUserName, "转移给{$newOwner}");
        // 通知新 owner
        $newOwnerId = findUserIdByName($pdo, $newOwner);
        if ($newOwnerId) {
            $oppNameRow = $pdo->prepare("SELECT name FROM opportunities WHERE id=?");
            $oppNameRow->execute([$id]);
            $oppName = $oppNameRow->fetchColumn() ?: '';
            $fromOwner = $opp['owner'] ?? '';
            $tplK = $fromOwner === '' ? 'opportunity_transferred_from_pool' : 'opportunity_transferred';
            createNotification($pdo, $newOwnerId, 'opportunity_transferred',
                '', '', '/opportunities?oppId=' . (int)$id,
                'opportunity', (int)$id,
                $tplK, ['oppName' => $oppName, 'uname' => $currentUserName, 'fromOwner' => $fromOwner]);
        }
    }
    jsonResponse(['success' => true]);
}

function handleGetTransferLogs($pdo) {
    $oppId = $_GET['opportunity_id'] ?? 0;
    if (!$oppId) {
        jsonResponse(['success' => false, 'errorMessage' => 'opportunity_id is required'], 400);
    }
    $stmt = $pdo->prepare("SELECT * FROM opportunity_transfers WHERE opportunity_id = ? ORDER BY created_at DESC");
    $stmt->execute([$oppId]);
    $data = $stmt->fetchAll();
    jsonResponse(['success' => true, 'data' => $data]);
}

function handleGetSalesUsers($pdo) {
    $stmt = $pdo->query("SELECT u.id, u.name, u.role, u.team_id, t.name as team_name FROM users u LEFT JOIN sales_teams t ON u.team_id = t.id WHERE u.status='active' AND u.role IN ('sales','sales_manager') ORDER BY u.name");
    $data = $stmt->fetchAll();
    jsonResponse(['success' => true, 'data' => $data]);
}

function handleGetQuotationPriceLogs($pdo) {
    verifyToken();
    $oppId = (int)($_GET['opportunity_id'] ?? 0);
    if (!$oppId) jsonResponse(['success' => false, 'errorMessage' => 'opportunity_id required'], 400);
    try {
        $stmt = $pdo->prepare("SELECT * FROM quotation_price_logs WHERE opportunity_id=? ORDER BY changed_at DESC, id DESC LIMIT 200");
        $stmt->execute([$oppId]);
        jsonResponse(['success' => true, 'data' => $stmt->fetchAll()]);
    } catch (PDOException $e) {
        jsonResponse(['success' => true, 'data' => []]);
    }
}

function handleGetQuotationItems($pdo) {
    $opportunityId = $_GET['opportunity_id'] ?? 0;
    if (!$opportunityId) {
        jsonResponse(['success' => false, 'errorMessage' => 'opportunity_id is required'], 400);
    }
    // 同时带 product 的 required_documents / schema / 分类等，
    // 避免前端 getProducts(status=active) 没拿到 archived 商品时整张办理资料卡片不渲染
    $stmt = $pdo->prepare("SELECT qi.*, p.name_zh as product_name,
                                  p.required_documents as product_required_documents,
                                  p.document_schema_code as product_document_schema_code,
                                  p.category as product_category,
                                  p.subcategory as product_subcategory
                           FROM quotation_items qi LEFT JOIN products p ON qi.product_id = p.id
                           WHERE qi.opportunity_id = ? ORDER BY qi.id ASC");
    $stmt->execute([$opportunityId]);
    $data = $stmt->fetchAll();
    jsonResponse(['success' => true, 'data' => $data]);
}

function handleSaveQuotationItems($pdo, $input) {
    $userId = (int)(function_exists('currentUserIdSafe') ? currentUserIdSafe() : 0);
    $userName = (string)(function_exists('getCurrentUserName') ? (getCurrentUserName($pdo) ?: '') : '');
    $opportunityId = $input['opportunity_id'] ?? 0;
    $items = $input['items'] ?? [];
    if (!$opportunityId) {
        jsonResponse(['success' => false, 'errorMessage' => 'opportunity_id is required'], 400);
    }
    enforceOpportunityEditable($pdo, $opportunityId);

    // 先读旧 quotation_items，用于价格变更对比
    $oldStmt = $pdo->prepare("SELECT product_id, service_name, quantity, unit_price FROM quotation_items WHERE opportunity_id = ? ORDER BY id ASC");
    $oldStmt->execute([$opportunityId]);
    $oldItems = $oldStmt->fetchAll();

    // Delete existing items
    $stmt = $pdo->prepare("DELETE FROM quotation_items WHERE opportunity_id = ?");
    $stmt->execute([$opportunityId]);

    // 提前读商机币种，用来决定用 price_cny 还是 price_idr 做直客价基准
    $oppInfo = null;
    try {
        $s = $pdo->prepare("SELECT name, currency, owner FROM opportunities WHERE id=?");
        $s->execute([$opportunityId]);
        $oppInfo = $s->fetch();
    } catch (PDOException $e) {}
    $oppCurrency = strtoupper((string)($oppInfo['currency'] ?? 'IDR'));
    $priceCol = ($oppCurrency === 'CNY') ? 'price_cny' : 'price_idr';

    // Insert new items
    $totalAmount = 0;
    $overpriced = []; // 超出直客价 20% 的行
    $insertStmt = $pdo->prepare("INSERT INTO quotation_items (opportunity_id, product_id, service_name, quantity, unit_price, amount, notes, unit_config, category_count) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)");
    foreach ($items as $item) {
        $qty = $item['quantity'] ?? 1;
        $price = $item['unit_price'] ?? 0;
        $catCnt = max(1, (int)($item['category_count'] ?? 1));
        // 商标类：amount = qty × unit_price × category_count；其它产品 catCnt=1 时退化为 qty × price
        $amount = $qty * $price * $catCnt;
        $pid = $item['product_id'] ?? null;
        // unit_config: 财税服务 = 服务周期 {start_date, end_date}; 签证 = applicants 名单
        $unitConfig = '';
        if (isset($item['unit_config'])) {
            $uc = $item['unit_config'];
            $unitConfig = is_string($uc) ? $uc : json_encode($uc, JSON_UNESCAPED_UNICODE);
        }
        $insertStmt->execute([
            $opportunityId,
            $pid,
            $item['service_name'] ?? '',
            $qty,
            $price,
            $amount,
            $item['notes'] ?? '',
            $unitConfig,
            $catCnt,
        ]);
        $totalAmount += $amount;

        // 检查是否超出直客价 20%
        if ($pid && (float)$price > 0) {
            try {
                $ps = $pdo->prepare("SELECT name_zh, $priceCol as direct_price FROM products WHERE id=?");
                $ps->execute([$pid]);
                $prod = $ps->fetch();
                if ($prod && (float)($prod['direct_price'] ?? 0) > 0) {
                    $directPrice = (float)$prod['direct_price'];
                    $ratio = (float)$price / $directPrice;
                    if ($ratio > 1.2) {
                        $overpriced[] = [
                            'name' => $prod['name_zh'] ?? ($item['service_name'] ?? ''),
                            'price' => (float)$price,
                            'direct_price' => $directPrice,
                            'ratio_percent' => round(($ratio - 1) * 100, 1),
                        ];
                    }
                }
            } catch (PDOException $e) {}
        }
    }

    // 有超出 → 通知销售经理
    if (!empty($overpriced) && $oppInfo) {
        $oppName = $oppInfo['name'] ?? '';
        $owner = $oppInfo['owner'] ?? '';
        $lines = [];
        foreach ($overpriced as $o) {
            $lines[] = "「{$o['name']}」报价 {$o['price']}，直客价 {$o['direct_price']}，高出 {$o['ratio_percent']}%";
        }
        $linesStr = "\n" . implode("\n", $lines);
        $link = '/opportunities?oppId=' . (int)$opportunityId . '&tab=quotation';
        try {
            $mgrStmt = $pdo->prepare("SELECT st.manager_id FROM users u JOIN sales_teams st ON st.id = u.team_id WHERE u.name = ? LIMIT 1");
            $mgrStmt->execute([$owner]);
            $mgrId = (int)($mgrStmt->fetchColumn() ?: 0);
            if ($mgrId > 0) {
                createNotification($pdo, $mgrId, 'quotation_overpriced',
                    '', '', $link, 'opportunity', (int)$opportunityId,
                    'quotation_overpriced', ['oppName' => $oppName, 'owner' => $owner, 'lines' => $linesStr]);
            }
        } catch (Exception $e) { error_log('notify quotation_overpriced failed: ' . $e->getMessage()); }
    }

    // Compute discounted total
    $discountType = $input['discount_type'] ?? '';
    $discountValue = (float)($input['discount_value'] ?? 0);
    $finalAmount = $totalAmount;
    if ($discountType === 'percent' && $discountValue > 0) {
        $finalAmount = max(0, $totalAmount * (1 - min(100, $discountValue) / 100));
    } elseif ($discountType === 'amount' && $discountValue > 0) {
        $finalAmount = max(0, $totalAmount - $discountValue);
    }

    // 把前端报价币种（CNY/IDR）回写到 opportunities.currency，保证经营分析币种标签正确
    $ccyIn = strtoupper(trim((string)($input['currency'] ?? '')));
    if ($ccyIn === 'CNY' || $ccyIn === 'IDR') {
        try { $pdo->prepare("UPDATE opportunities SET currency=? WHERE id=?")->execute([$ccyIn, $opportunityId]); }
        catch (PDOException $e) {}
    }

    // 客户属性持久化（direct / channel）
    $custType = (string)($input['customer_type'] ?? '');
    if ($custType === 'direct' || $custType === 'channel') {
        try { $pdo->prepare("UPDATE opportunities SET customer_type=? WHERE id=?")->execute([$custType, $opportunityId]); }
        catch (PDOException $e) {
            try { $pdo->exec("ALTER TABLE opportunities ADD COLUMN customer_type TEXT DEFAULT 'direct'"); } catch (PDOException $e2) {}
            try { $pdo->prepare("UPDATE opportunities SET customer_type=? WHERE id=?")->execute([$custType, $opportunityId]); } catch (PDOException $e2) {}
        }
    }

    // 价格变更日志：对比 oldItems vs items（按 product_id 配对，没 product_id 的按 service_name）
    try {
        $oldByKey = [];
        foreach ($oldItems as $oi) {
            $key = ((int)($oi['product_id'] ?? 0)) ?: ('name:' . (string)($oi['service_name'] ?? ''));
            $oldByKey[$key] = $oi;
        }
        $newByKey = [];
        foreach ($items as $ni) {
            $key = ((int)($ni['product_id'] ?? 0)) ?: ('name:' . (string)($ni['service_name'] ?? ''));
            $newByKey[$key] = $ni;
        }
        $logIns = $pdo->prepare("INSERT INTO quotation_price_logs
            (opportunity_id, product_id, service_name, old_price, new_price, old_quantity, new_quantity, currency, customer_type, change_kind, changed_by_user_id, changed_by_name)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)");
        $allKeys = array_unique(array_merge(array_keys($oldByKey), array_keys($newByKey)));
        foreach ($allKeys as $k) {
            $o = $oldByKey[$k] ?? null;
            $n = $newByKey[$k] ?? null;
            $oldP = $o ? (float)($o['unit_price'] ?? 0) : 0;
            $newP = $n ? (float)($n['unit_price'] ?? 0) : 0;
            $oldQ = $o ? (int)($o['quantity'] ?? 0) : 0;
            $newQ = $n ? (int)($n['quantity'] ?? 0) : 0;
            $sname = (string)($n['service_name'] ?? ($o['service_name'] ?? ''));
            $pid = (int)(($n['product_id'] ?? 0) ?: ($o['product_id'] ?? 0));
            $kind = '';
            if ($o && !$n) $kind = 'remove';
            elseif (!$o && $n) $kind = 'add';
            elseif ($oldP !== $newP || $oldQ !== $newQ) $kind = 'update';
            // 价格 / 数量未变化的不记
            if ($kind === '') continue;
            $logIns->execute([
                (int)$opportunityId, $pid, $sname,
                $oldP, $newP, $oldQ, $newQ,
                $ccyIn ?: $oppCurrency,
                $custType ?: 'direct',
                $kind, $userId, $userName,
            ]);
        }
    } catch (Exception $e) { error_log('quotation_price_log failed: ' . $e->getMessage()); }

    // Update opportunity total_amount + discount (fallback if columns missing)
    try {
        $stmt = $pdo->prepare("UPDATE opportunities SET total_amount=?, quotation_discount_type=?, quotation_discount_value=?, updated_at=(datetime('now','+7 hours')) WHERE id=?");
        $stmt->execute([$finalAmount, $discountType, $discountValue, $opportunityId]);
    } catch (PDOException $e) {
        try { $pdo->exec("ALTER TABLE opportunities ADD COLUMN quotation_discount_type TEXT DEFAULT ''"); } catch (PDOException $e2) {}
        try { $pdo->exec("ALTER TABLE opportunities ADD COLUMN quotation_discount_value REAL DEFAULT 0"); } catch (PDOException $e2) {}
        try {
            $stmt = $pdo->prepare("UPDATE opportunities SET total_amount=?, quotation_discount_type=?, quotation_discount_value=?, updated_at=(datetime('now','+7 hours')) WHERE id=?");
            $stmt->execute([$finalAmount, $discountType, $discountValue, $opportunityId]);
        } catch (PDOException $e3) {
            $stmt = $pdo->prepare("UPDATE opportunities SET total_amount=?, updated_at=(datetime('now','+7 hours')) WHERE id=?");
            $stmt->execute([$finalAmount, $opportunityId]);
        }
    }

    jsonResponse(['success' => true, 'total_amount' => $finalAmount, 'subtotal' => $totalAmount]);
}

function handleGetQuotationPdf($pdo) {
    $opportunityId = $_GET['opportunity_id'] ?? 0;
    if (!$opportunityId) {
        jsonResponse(['success' => false, 'errorMessage' => 'opportunity_id is required'], 400);
    }

    // Get opportunity
    $stmt = $pdo->prepare("SELECT o.*, c.name as customer_name, c.address as customer_address, c.contact_person as customer_contact, c.phone as customer_phone FROM opportunities o LEFT JOIN customers c ON o.customer_id = c.id WHERE o.id = ?");
    $stmt->execute([$opportunityId]);
    $opp = $stmt->fetch();
    if (!$opp) {
        jsonResponse(['success' => false, 'errorMessage' => 'Opportunity not found'], 404);
    }

    // Get items
    $stmt = $pdo->prepare("SELECT * FROM quotation_items WHERE opportunity_id = ? ORDER BY id ASC");
    $stmt->execute([$opportunityId]);
    $items = $stmt->fetchAll();

    $currency = $opp['currency'] ?? 'IDR';
    $totalAmount = number_format((float)($opp['total_amount'] ?? 0), 0, '.', ',');
    $date = date('Y-m-d');

    $itemsHtml = '';
    $index = 1;
    foreach ($items as $item) {
        $amount = number_format((float)($item['amount'] ?? 0), 0, '.', ',');
        $unitPrice = number_format((float)($item['unit_price'] ?? 0), 0, '.', ',');
        $itemsHtml .= "<tr>
            <td style='padding:8px;border:1px solid #ddd;text-align:center;'>{$index}</td>
            <td style='padding:8px;border:1px solid #ddd;'>" . htmlspecialchars($item['service_name'] ?? '') . "</td>
            <td style='padding:8px;border:1px solid #ddd;text-align:center;'>" . (int)($item['quantity'] ?? 1) . "</td>
            <td style='padding:8px;border:1px solid #ddd;text-align:right;'>{$currency} {$unitPrice}</td>
            <td style='padding:8px;border:1px solid #ddd;text-align:right;'>{$currency} {$amount}</td>
        </tr>";
        $index++;
    }

    $html = "<!DOCTYPE html>
<html>
<head>
<meta charset='utf-8'>
<title>Quotation - " . htmlspecialchars($opp['name'] ?? '') . "</title>
<style>
    @page { size: A4; margin: 20mm; }
    body { font-family: 'Microsoft YaHei', Arial, sans-serif; font-size: 14px; color: #333; margin: 0; padding: 20px; }
    .header { text-align: center; border-bottom: 3px solid #1890ff; padding-bottom: 15px; margin-bottom: 30px; }
    .header h1 { margin: 0; font-size: 28px; color: #1890ff; }
    .header p { margin: 5px 0 0; font-size: 14px; color: #666; }
    .info-section { display: flex; justify-content: space-between; margin-bottom: 25px; }
    .info-block { width: 48%; }
    .info-block h3 { margin: 0 0 10px; font-size: 16px; color: #1890ff; border-bottom: 1px solid #eee; padding-bottom: 5px; }
    .info-block p { margin: 4px 0; font-size: 13px; }
    table { width: 100%; border-collapse: collapse; margin-bottom: 20px; }
    th { background: #1890ff; color: #fff; padding: 10px 8px; border: 1px solid #1890ff; font-size: 13px; }
    .total-row td { font-weight: bold; font-size: 15px; background: #f0f5ff; }
    .footer { margin-top: 40px; padding-top: 15px; border-top: 1px solid #ddd; text-align: center; font-size: 12px; color: #999; }
    .notes { margin-top: 20px; padding: 10px; background: #fafafa; border-radius: 4px; font-size: 13px; }
    @media print { body { padding: 0; } }
</style>
</head>
<body>
<div class='header'>
    <h1>斑兔企服 BANTUQIFU</h1>
    <p>专业印尼商务服务 | Professional Indonesia Business Services</p>
</div>

<div style='text-align:center;margin-bottom:25px;'>
    <h2 style='margin:0;font-size:22px;'>报价单 QUOTATION</h2>
    <p style='margin:5px 0;color:#666;'>日期 Date: {$date}</p>
</div>

<div class='info-section'>
    <div class='info-block'>
        <h3>客户信息 Customer</h3>
        <p><strong>公司:</strong> " . htmlspecialchars($opp['customer_name'] ?? $opp['name'] ?? '') . "</p>
        <p><strong>联系人:</strong> " . htmlspecialchars($opp['contact_person'] ?? '') . "</p>
        <p><strong>电话:</strong> " . htmlspecialchars($opp['phone'] ?? '') . "</p>
    </div>
    <div class='info-block'>
        <h3>项目信息 Project</h3>
        <p><strong>项目名称:</strong> " . htmlspecialchars($opp['name'] ?? '') . "</p>
        <p><strong>负责人:</strong> " . htmlspecialchars($opp['owner'] ?? '') . "</p>
        <p><strong>状态:</strong> " . htmlspecialchars($opp['status'] ?? '') . "</p>
    </div>
</div>

<table>
    <thead>
        <tr>
            <th style='width:50px;'>序号</th>
            <th>服务项目 Service</th>
            <th style='width:70px;'>数量</th>
            <th style='width:130px;'>单价 Unit Price</th>
            <th style='width:130px;'>金额 Amount</th>
        </tr>
    </thead>
    <tbody>
        {$itemsHtml}
        <tr class='total-row'>
            <td colspan='4' style='padding:10px 8px;border:1px solid #ddd;text-align:right;'>合计 Total:</td>
            <td style='padding:10px 8px;border:1px solid #ddd;text-align:right;'>{$currency} {$totalAmount}</td>
        </tr>
    </tbody>
</table>";

    if (!empty($opp['requirement'])) {
        $html .= "<div class='notes'><strong>需求说明 Requirement:</strong><br>" . nl2br(htmlspecialchars($opp['requirement'])) . "</div>";
    }
    if (!empty($opp['notes'])) {
        $html .= "<div class='notes'><strong>备注 Notes:</strong><br>" . nl2br(htmlspecialchars($opp['notes'])) . "</div>";
    }

    $html .= "
<div class='footer'>
    <p>斑兔企服 BANTUQIFU | 印尼专业商务服务</p>
    <p>本报价单有效期30天 | This quotation is valid for 30 days</p>
</div>
</body>
</html>";

    jsonResponse(['success' => true, 'html' => $html]);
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

    $stmt = $pdo->prepare("INSERT INTO contracts (contract_no, name, customer_id, type, amount, sign_date, start_date, end_date, status, progress, steps, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, (datetime('now','+7 hours')), (datetime('now','+7 hours')))");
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
    $stmt = $pdo->prepare("UPDATE contracts SET name=?, customer_id=?, type=?, amount=?, sign_date=?, start_date=?, end_date=?, status=?, progress=?, notes=?, updated_at=(datetime('now','+7 hours')) WHERE id=?");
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
    $pageSize = max(1, min(2000, (int)($_GET['pageSize'] ?? 10)));
    $offset = ($current - 1) * $pageSize;

    $where = "WHERE 1=1";
    $params = [];

    // 关键字搜索：兼容 ?name= 和 ?name_zh=（前端 ProTable 的列 dataIndex='name_zh' 会以 name_zh 提交）
    $kw = trim((string)($_GET['name'] ?? $_GET['name_zh'] ?? ''));
    if ($kw !== '') {
        $where .= " AND (name_zh LIKE ? OR name_en LIKE ? OR name_id LIKE ? OR code LIKE ?)";
        $kwLike = '%' . $kw . '%';
        $params[] = $kwLike;
        $params[] = $kwLike;
        $params[] = $kwLike;
        $params[] = $kwLike;
    }
    // 编号列搜索：ProTable 列 dataIndex='code' 会以 code 参数提交
    $codeKw = trim((string)($_GET['code'] ?? ''));
    if ($codeKw !== '') {
        $where .= " AND code LIKE ?";
        $params[] = '%' . $codeKw . '%';
    }
    if (!empty($_GET['category'])) {
        $where .= " AND category = ?";
        $params[] = $_GET['category'];
    }
    if (!empty($_GET['type'])) {
        $where .= " AND type = ?";
        $params[] = $_GET['type'];
    }
    if (!empty($_GET['subcategory'])) {
        $where .= " AND subcategory = ?";
        $params[] = $_GET['subcategory'];
    }
    if (!empty($_GET['status'])) {
        $where .= " AND status = ?";
        $params[] = $_GET['status'];
    }

    // Count total
    $countStmt = $pdo->prepare("SELECT COUNT(*) FROM products $where");
    $countStmt->execute($params);
    $total = (int)$countStmt->fetchColumn();

    // Fetch page：sort_order 大的排前面（0 排末尾），同值按 code 字典序
    $sql = "SELECT * FROM products $where ORDER BY COALESCE(sort_order,0) DESC, code ASC LIMIT $pageSize OFFSET $offset";
    $stmt = $pdo->prepare($sql);
    $stmt->execute($params);
    $data = $stmt->fetchAll();

    jsonResponse(['success' => true, 'data' => $data, 'total' => $total]);
}

// 生成下一个可用的产品编号 IDNNN：跳过所有含"4"的序号（业务避讳）
function nextProductCodeSkippingFour($pdo): string {
    try {
        $rows = $pdo->query("SELECT code FROM products WHERE code LIKE 'ID%'")->fetchAll(PDO::FETCH_COLUMN);
    } catch (PDOException $e) { $rows = []; }
    $used = [];
    foreach ($rows as $c) {
        $n = (int)preg_replace('/\D/', '', substr((string)$c, 2));
        if ($n > 0) $used[$n] = true;
    }
    for ($n = 1; $n <= 9999; $n++) {
        $padded = str_pad((string)$n, 3, '0', STR_PAD_LEFT);
        if (strpos($padded, '4') !== false) continue; // 跳过含 4
        if (!isset($used[$n])) return 'ID' . $padded;
    }
    return 'ID' . str_pad((string)(count($used) + 1), 3, '0', STR_PAD_LEFT);
}

// 校验用户传入的 code 是否合规（不含 4）
function validateProductCode(string $code): ?string {
    $code = trim($code);
    if ($code === '') return null; // 空值允许（调用方可用 nextProductCodeSkippingFour 自动分配）
    if (strpos($code, '4') !== false) {
        return '产品编号不能含数字 4（业务避讳），可留空让系统自动分配';
    }
    return null;
}

function handleCreateProduct($pdo, $input) {
    $hasExec = isset($input['has_executor_commission']) ? (int)(bool)$input['has_executor_commission'] : 1;
    // 产品编号：空值自动分配，非空校验不含 4
    $incomingCode = trim((string)($input['code'] ?? ''));
    if ($incomingCode === '') {
        $input['code'] = nextProductCodeSkippingFour($pdo);
    } else {
        $err = validateProductCode($incomingCode);
        if ($err) jsonResponse(['success' => false, 'errorMessage' => $err], 400);
    }
    try {
        $stmt = $pdo->prepare("INSERT INTO products (code, name_zh, name_en, name_id, type, category, subcategory, delivery_time, channel_delivery_time, required_documents, delivery_documents, sla, commission_rate, has_executor_commission, cost_price, channel_price_idr, channel_price_cny, price_idr, price_cny, price, unit, status, description, sort_order, document_schema_code, period_unit, allow_backfill, period_window_hint) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)");
        $stmt->execute([
            $input['code'] ?? '', $input['name_zh'] ?? '', $input['name_en'] ?? '', $input['name_id'] ?? '',
            $input['type'] ?? '', $input['category'] ?? '',
            $input['subcategory'] ?? '', $input['delivery_time'] ?? '', $input['channel_delivery_time'] ?? '',
            $input['required_documents'] ?? '', $input['delivery_documents'] ?? '',
            $input['sla'] ?? '', $input['commission_rate'] ?? 0,
            $hasExec,
            $input['cost_price'] ?? 0, $input['channel_price_idr'] ?? 0, $input['channel_price_cny'] ?? 0,
            $input['price_idr'] ?? 0, $input['price_cny'] ?? 0, $input['price_idr'] ?? 0,
            'IDR', $input['status'] ?? 'active', $input['description'] ?? '',
            (int)($input['sort_order'] ?? 0),
            trim((string)($input['document_schema_code'] ?? '')),
            trim((string)($input['period_unit'] ?? '')),
            isset($input['allow_backfill']) ? (int)(bool)$input['allow_backfill'] : 1,
            trim((string)($input['period_window_hint'] ?? '')),
        ]);
    } catch (PDOException $e) {
        $stmt = $pdo->prepare("INSERT INTO products (code, name_zh, name_en, name_id, type, category, cost_price, channel_price_idr, channel_price_cny, price_idr, price_cny, price, unit, status, description) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)");
        $stmt->execute([
            $input['code'] ?? '', $input['name_zh'] ?? '', $input['name_en'] ?? '', $input['name_id'] ?? '',
            $input['type'] ?? '', $input['category'] ?? '',
            $input['cost_price'] ?? 0, $input['channel_price_idr'] ?? 0, $input['channel_price_cny'] ?? 0,
            $input['price_idr'] ?? 0, $input['price_cny'] ?? 0, $input['price_idr'] ?? 0,
            'IDR', $input['status'] ?? 'active', $input['description'] ?? '',
        ]);
    }
    jsonResponse(['success' => true, 'id' => (int)$pdo->lastInsertId()]);
}

function handleUpdateProduct($pdo, $input) {
    $id = $input['id'] ?? 0;
    if (!$id) {
        jsonResponse(['success' => false, 'errorMessage' => 'ID is required'], 400);
    }
    $hasExec = isset($input['has_executor_commission']) ? (int)(bool)$input['has_executor_commission'] : 1;
    // code 校验：若传入非空则必须不含 4
    if (isset($input['code'])) {
        $err = validateProductCode((string)$input['code']);
        if ($err) jsonResponse(['success' => false, 'errorMessage' => $err], 400);
    }
    try {
        $stmt = $pdo->prepare("UPDATE products SET code=?, name_zh=?, name_en=?, name_id=?, type=?, category=?, subcategory=?, delivery_time=?, channel_delivery_time=?, required_documents=?, delivery_documents=?, sla=?, commission_rate=?, has_executor_commission=?, cost_price=?, channel_price_idr=?, channel_price_cny=?, price_idr=?, price_cny=?, price=?, status=?, description=?, sort_order=?, document_schema_code=?, period_unit=?, allow_backfill=?, period_window_hint=?, updated_at=(datetime('now','+7 hours')) WHERE id=?");
        $stmt->execute([
            $input['code'] ?? '', $input['name_zh'] ?? '', $input['name_en'] ?? '', $input['name_id'] ?? '',
            $input['type'] ?? '', $input['category'] ?? '',
            $input['subcategory'] ?? '', $input['delivery_time'] ?? '', $input['channel_delivery_time'] ?? '',
            $input['required_documents'] ?? '', $input['delivery_documents'] ?? '',
            $input['sla'] ?? '', $input['commission_rate'] ?? 0,
            $hasExec,
            $input['cost_price'] ?? 0, $input['channel_price_idr'] ?? 0, $input['channel_price_cny'] ?? 0,
            $input['price_idr'] ?? 0, $input['price_cny'] ?? 0, $input['price_idr'] ?? 0,
            $input['status'] ?? '', $input['description'] ?? '',
            (int)($input['sort_order'] ?? 0),
            trim((string)($input['document_schema_code'] ?? '')),
            trim((string)($input['period_unit'] ?? '')),
            isset($input['allow_backfill']) ? (int)(bool)$input['allow_backfill'] : 1,
            trim((string)($input['period_window_hint'] ?? '')),
            $id,
        ]);
    } catch (PDOException $e) {
        $stmt = $pdo->prepare("UPDATE products SET code=?, name_zh=?, name_en=?, name_id=?, type=?, category=?, cost_price=?, channel_price_idr=?, channel_price_cny=?, price_idr=?, price_cny=?, price=?, status=?, description=?, updated_at=(datetime('now','+7 hours')) WHERE id=?");
        $stmt->execute([
            $input['code'] ?? '', $input['name_zh'] ?? '', $input['name_en'] ?? '', $input['name_id'] ?? '',
            $input['type'] ?? '', $input['category'] ?? '',
            $input['cost_price'] ?? 0, $input['channel_price_idr'] ?? 0, $input['channel_price_cny'] ?? 0,
            $input['price_idr'] ?? 0, $input['price_cny'] ?? 0, $input['price_idr'] ?? 0,
            $input['status'] ?? '', $input['description'] ?? '', $id,
        ]);
    }
    jsonResponse(['success' => true]);
}

function handleImportProducts($pdo, $input) {
    $products = $input['products'] ?? [];
    if (empty($products)) {
        jsonResponse(['success' => false, 'errorMessage' => 'No products to import'], 400);
    }
    if (!empty($input['clear'])) {
        try { $pdo->exec("PRAGMA foreign_keys = OFF"); } catch (PDOException $e) {}
        $pdo->exec("DELETE FROM products");
        try { $pdo->exec("PRAGMA foreign_keys = ON"); } catch (PDOException $e) {}
    }
    $imported = insertProducts($pdo, $products);
    jsonResponse(['success' => true, 'imported' => $imported]);
}

// 重新编号所有产品：把含 4 的 code 改为下一个不含 4 的 ID###
// 仅改 products.code 字符串，不动 products.id（外键安全）。幂等。
function handleRenumberProductCodes($pdo, $input) {
    $userId = verifyToken();
    if (!isUserAdmin($pdo, $userId)) jsonResponse(['success' => false, 'errorMessage' => '仅管理员可操作'], 403);
    $dryRun = !empty($input['dry_run']);
    try {
        $rows = $pdo->query("SELECT id, code, name_zh FROM products ORDER BY id ASC")->fetchAll();
    } catch (PDOException $e) {
        jsonResponse(['success' => false, 'errorMessage' => 'DB error: ' . $e->getMessage()], 500);
    }
    // 已用过的 code（合规的）
    $used = [];
    foreach ($rows as $r) {
        $c = (string)($r['code'] ?? '');
        if ($c !== '' && strpos($c, '4') === false) $used[$c] = true;
    }
    $nextSeq = 1;
    $pickNext = function () use (&$nextSeq, &$used) {
        while ($nextSeq <= 9999) {
            $padded = str_pad((string)$nextSeq, 3, '0', STR_PAD_LEFT);
            $nextSeq++;
            if (strpos($padded, '4') !== false) continue;
            $code = 'ID' . $padded;
            if (!isset($used[$code])) { $used[$code] = true; return $code; }
        }
        return '';
    };
    $changes = [];
    foreach ($rows as $r) {
        $oldCode = (string)($r['code'] ?? '');
        if ($oldCode === '' || strpos($oldCode, '4') !== false) {
            $newCode = $pickNext();
            if ($newCode === '') continue;
            $changes[] = ['id' => (int)$r['id'], 'old' => $oldCode, 'new' => $newCode, 'name' => $r['name_zh'] ?? ''];
        }
    }
    if (!$dryRun) {
        $u = $pdo->prepare("UPDATE products SET code=? WHERE id=?");
        foreach ($changes as $c) $u->execute([$c['new'], $c['id']]);
    }
    jsonResponse(['success' => true, 'dry_run' => $dryRun, 'changed' => count($changes), 'changes' => $changes]);
}

function handleSeedProducts($pdo, $input) {
    $seedFile = __DIR__ . '/../data/products_seed.json';
    if (!file_exists($seedFile)) {
        jsonResponse(['success' => false, 'errorMessage' => 'Seed file not found'], 404);
    }
    $json = file_get_contents($seedFile);
    $products = json_decode($json, true);
    if (!is_array($products)) {
        jsonResponse(['success' => false, 'errorMessage' => 'Invalid seed file'], 500);
    }
    try { $pdo->exec("PRAGMA foreign_keys = OFF"); } catch (PDOException $e) {}
    $pdo->exec("DELETE FROM products");
    $imported = insertProducts($pdo, $products);
    try { $pdo->exec("PRAGMA foreign_keys = ON"); } catch (PDOException $e) {}
    jsonResponse(['success' => true, 'imported' => $imported]);
}

function handleDeleteProduct($pdo, $input) {
    $id = (int)($input['id'] ?? 0);
    if (!$id) jsonResponse(['success' => false, 'errorMessage' => 'ID is required'], 400);

    // 检测引用：曾在商机/交付里用过的产品不允许硬删（保留历史），改为下架（status=archived）
    $refs = [];
    foreach ([
        ['quotation_items',       '报价项'],
        ['delivery_tasks',        '交付任务'],
        ['opportunity_documents', '客户资料行'],
        ['vendor_products',       '供应商对应关系'],
    ] as [$tbl, $label]) {
        try {
            $c = $pdo->prepare("SELECT COUNT(*) FROM $tbl WHERE product_id = ?");
            $c->execute([$id]);
            $n = (int)$c->fetchColumn();
            if ($n > 0) $refs[] = "$label × $n";
        } catch (PDOException $e) { /* 表不存在则跳过 */ }
    }

    if (!empty($refs)) {
        // 一键下架：把 status 改为 archived，列表里默认看不到，但历史商机仍能正常显示
        $force = !empty($input['archive_instead']);
        if ($force) {
            try {
                $pdo->prepare("UPDATE products SET status='archived', updated_at=(datetime('now','+7 hours')) WHERE id=?")->execute([$id]);
                jsonResponse(['success' => true, 'archived' => true]);
            } catch (PDOException $e) {
                jsonResponse(['success' => false, 'errorMessage' => '下架失败：' . $e->getMessage()], 500);
            }
        }
        jsonResponse([
            'success' => false,
            'errorCode' => 'product_in_use',
            'errorMessage' => '该产品已被使用（' . implode('、', $refs) . '），无法直接删除。可改为「下架」保留历史数据。',
            'refs' => $refs,
        ], 409);
    }

    try {
        $stmt = $pdo->prepare("DELETE FROM products WHERE id=?");
        $stmt->execute([$id]);
        jsonResponse(['success' => true]);
    } catch (PDOException $e) {
        jsonResponse([
            'success' => false,
            'errorMessage' => '删除失败：' . $e->getMessage() . '。如该产品已被业务记录引用，请改用下架。',
        ], 500);
    }
}

function insertProducts($pdo, $products) {
    $sql = "INSERT INTO products (code, name_zh, name_en, name_id, type, category, subcategory, delivery_time, required_documents, delivery_documents, delivery_steps, sla, commission_rate, has_executor_commission, cost_price, channel_price_idr, channel_price_cny, price_idr, price_cny, price, unit, status, description) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)";
    try {
        $stmt = $pdo->prepare($sql);
    } catch (PDOException $e) {
        // Fallback to original columns
        $stmt = $pdo->prepare("INSERT INTO products (code, name_zh, name_en, name_id, type, category, cost_price, channel_price_idr, channel_price_cny, price_idr, price_cny, price, unit, status, description) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)");
        $imported = 0;
        foreach ($products as $p) {
            $stmt->execute([
                $p['code'] ?? '', $p['name_zh'] ?? '', $p['name_en'] ?? '', $p['name_id'] ?? '',
                $p['type'] ?? '', $p['category'] ?? '',
                $p['cost_price'] ?? 0, $p['channel_price_idr'] ?? 0, $p['channel_price_cny'] ?? 0,
                $p['price_idr'] ?? 0, $p['price_cny'] ?? 0, $p['price_idr'] ?? 0,
                'IDR', $p['status'] ?? 'active', $p['description'] ?? '',
            ]);
            $imported++;
        }
        return $imported;
    }
    $imported = 0;
    foreach ($products as $p) {
        $hasExec = isset($p['has_executor_commission'])
            ? (int)(bool)$p['has_executor_commission']
            : 1;
        $stmt->execute([
            $p['code'] ?? '', $p['name_zh'] ?? '', $p['name_en'] ?? '', $p['name_id'] ?? '',
            $p['type'] ?? '', $p['category'] ?? '',
            $p['subcategory'] ?? '', $p['delivery_time'] ?? '',
            $p['required_documents'] ?? '', $p['delivery_documents'] ?? '',
            $p['delivery_steps'] ?? '',
            $p['sla'] ?? '', $p['commission_rate'] ?? 0,
            $hasExec,
            $p['cost_price'] ?? 0, $p['channel_price_idr'] ?? 0, $p['channel_price_cny'] ?? 0,
            $p['price_idr'] ?? 0, $p['price_cny'] ?? 0, $p['price_idr'] ?? 0,
            'IDR', $p['status'] ?? 'active', $p['description'] ?? '',
        ]);
        $imported++;
    }
    return $imported;
}

// ==================== CUSTOMER PORTAL ====================

function portalRandomToken($len = 24) {
    $bytes = random_bytes($len);
    return substr(rtrim(strtr(base64_encode($bytes), '+/', '-_'), '='), 0, $len);
}

function portalRandomPassword() {
    // 8 chars, letters+digits excluding ambiguous (0/O/1/l)
    $alphabet = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
    $out = '';
    for ($i = 0; $i < 8; $i++) {
        $out .= $alphabet[random_int(0, strlen($alphabet) - 1)];
    }
    return $out;
}

function handleGenerateCustomerPortal($pdo, $input) {
    verifyToken();
    $id = $input['id'] ?? 0;
    $regenerate = !empty($input['regenerate']);
    if (!$id) jsonResponse(['success' => false, 'errorMessage' => 'id required'], 400);

    $stmt = $pdo->prepare("SELECT customer_portal_token, customer_portal_password FROM opportunities WHERE id = ?");
    $stmt->execute([$id]);
    $row = $stmt->fetch();
    if (!$row) jsonResponse(['success' => false, 'errorMessage' => 'Opportunity not found'], 404);

    $token = $row['customer_portal_token'];
    $password = $row['customer_portal_password'];
    if (!$token || !$password || $regenerate) {
        $token = portalRandomToken(24);
        $password = portalRandomPassword();
    }
    $upd = $pdo->prepare("UPDATE opportunities SET customer_portal_token=?, customer_portal_password=?, customer_portal_enabled=1, updated_at=(datetime('now','+7 hours')) WHERE id=?");
    $upd->execute([$token, $password, $id]);

    jsonResponse(['success' => true, 'token' => $token, 'password' => $password, 'enabled' => 1]);
}

function handleGetCustomerPortal($pdo, $input) {
    verifyToken();
    $id = $_GET['id'] ?? $input['id'] ?? 0;
    if (!$id) jsonResponse(['success' => false, 'errorMessage' => 'id required'], 400);
    $stmt = $pdo->prepare("SELECT customer_portal_token, customer_portal_password, customer_portal_enabled FROM opportunities WHERE id = ?");
    $stmt->execute([$id]);
    $row = $stmt->fetch();
    if (!$row) jsonResponse(['success' => false, 'errorMessage' => 'Opportunity not found'], 404);
    jsonResponse(['success' => true, 'token' => $row['customer_portal_token'] ?: '', 'password' => $row['customer_portal_password'] ?: '', 'enabled' => (int)($row['customer_portal_enabled'] ?? 0)]);
}

function portalAuth($pdo) {
    $token = $_GET['token'] ?? $_POST['token'] ?? '';
    $password = $_GET['password'] ?? $_POST['password'] ?? '';
    if (!$token || !$password) {
        $raw = file_get_contents('php://input');
        if ($raw) {
            $j = json_decode($raw, true);
            if (is_array($j)) {
                $token = $token ?: ($j['token'] ?? '');
                $password = $password ?: ($j['password'] ?? '');
            }
        }
    }
    if (!$token || !$password) {
        jsonResponse(['success' => false, 'errorMessage' => '链接或密码不正确'], 401);
    }
    $stmt = $pdo->prepare("SELECT * FROM opportunities WHERE customer_portal_token = ? AND customer_portal_enabled = 1 LIMIT 1");
    $stmt->execute([$token]);
    $opp = $stmt->fetch();
    if (!$opp || $opp['customer_portal_password'] !== $password) {
        jsonResponse(['success' => false, 'errorMessage' => '链接或密码不正确'], 401);
    }
    return $opp;
}

function handlePortalInfo($pdo) {
    $opp = portalAuth($pdo);

    // Fetch customer
    $cName = '';
    if (!empty($opp['customer_id'])) {
        $cs = $pdo->prepare("SELECT name FROM customers WHERE id = ?");
        $cs->execute([$opp['customer_id']]);
        $c = $cs->fetch();
        if ($c) $cName = $c['name'];
    }

    // Fetch quotation items + products；每条报价项独立暴露（同产品被选多次也是多条）
    $qs = $pdo->prepare("SELECT qi.id as quotation_item_id, qi.product_id, qi.service_name, qi.quantity,
                                p.name_zh, p.category, p.subcategory, p.required_documents, p.document_schema_code
                         FROM quotation_items qi
                         LEFT JOIN products p ON qi.product_id = p.id
                         WHERE qi.opportunity_id = ?
                         ORDER BY qi.id ASC");
    $qs->execute([$opp['id']]);
    $items = $qs->fetchAll();
    // 补上 collection_mode，让前端知道是否是 per_unit
    foreach ($items as &$it) {
        $it['collection_mode'] = categoryToCollectionMode((string)($it['category'] ?? ''), $pdo, (string)($it['subcategory'] ?? ''));
    }
    unset($it);

    // Fetch existing submissions
    $docsStmt = $pdo->prepare("SELECT * FROM opportunity_documents WHERE opportunity_id = ?");
    $docsStmt->execute([$opp['id']]);
    $existingDocs = $docsStmt->fetchAll();

    // Fetch delivery files per product (only show files from completed tasks to customer)
    // 同时带上 applicants（per_unit 任务）让客户按申请人分组查看 eVISA/ITK/ITAS
    $dtStmt = $pdo->prepare("SELECT product_id, service_name, status, delivery_files, applicants FROM delivery_tasks WHERE opportunity_id = ?");
    $dtStmt->execute([$opp['id']]);
    $deliveries = [];
    while ($row = $dtStmt->fetch()) {
        $files = json_decode($row['delivery_files'] ?: '[]', true) ?: [];
        // Only expose non-internal fields (drop uploader user_id)
        $publicFiles = array_map(function ($f) {
            return [
                'id' => $f['id'] ?? '',
                'name' => $f['name'] ?? '',
                'path' => $f['path'] ?? '',
                'size' => (int)($f['size'] ?? 0),
                'uploaded_at' => $f['uploaded_at'] ?? '',
                'tag' => $f['tag'] ?? '',
            ];
        }, $files);
        // applicants: 只暴露公开字段（name + files path/name/kind），不回传 uploader_id 等
        $applicantsPublic = [];
        $apRaw = json_decode($row['applicants'] ?: '[]', true);
        if (is_array($apRaw)) {
            foreach ($apRaw as $ap) {
                $filesMap = [];
                if (isset($ap['files']) && is_array($ap['files'])) {
                    foreach ($ap['files'] as $k => $v) {
                        if (is_array($v)) {
                            $filesMap[$k] = [
                                'name' => $v['name'] ?? '',
                                'path' => $v['path'] ?? '',
                                'uploaded_at' => $v['uploaded_at'] ?? '',
                            ];
                        }
                    }
                }
                $applicantsPublic[] = [
                    'idx' => (int)($ap['idx'] ?? 0),
                    'name' => (string)($ap['name'] ?? ''),
                    'files' => $filesMap,
                ];
            }
        }
        $deliveries[] = [
            'product_id' => (int)$row['product_id'],
            'service_name' => $row['service_name'],
            'status' => $row['status'],
            'completed' => $row['status'] === 'completed',
            'files' => $publicFiles,
            'applicants' => $applicantsPublic,
        ];
    }

    jsonResponse([
        'success' => true,
        'opportunity' => [
            'id' => (int)$opp['id'],
            'opp_no' => $opp['opp_no'] ?? '',
            'customer_name' => $cName,
            'status' => (string)($opp['status'] ?? ''),
        ],
        'items' => $items,
        'documents' => $existingDocs,
        'deliveries' => $deliveries,
    ]);
}

function handlePortalUpload($pdo) {
    $opp = portalAuth($pdo);
    enforceOpportunityEditable($pdo, (int)$opp['id'], true);
    if (empty($_FILES['file'])) {
        jsonResponse(['success' => false, 'errorMessage' => '未收到文件'], 400);
    }
    $productId = (int)($_POST['product_id'] ?? 0);
    $docName = trim($_POST['doc_name'] ?? '');
    if (!$productId || !$docName) {
        jsonResponse(['success' => false, 'errorMessage' => '参数缺失'], 400);
    }
    $file = $_FILES['file'];
    if ($file['error'] !== UPLOAD_ERR_OK) {
        jsonResponse(['success' => false, 'errorMessage' => '上传错误: ' . $file['error']], 400);
    }
    // Size limit 20MB
    if ($file['size'] > 20 * 1024 * 1024) {
        jsonResponse(['success' => false, 'errorMessage' => '文件超过 20MB'], 400);
    }
    // Restrict extensions
    $origName = basename($file['name']);
    $ext = strtolower(pathinfo($origName, PATHINFO_EXTENSION));
    $allowed = ['jpg','jpeg','png','gif','bmp','webp','pdf','doc','docx','xls','xlsx','heic'];
    if (!in_array($ext, $allowed)) {
        jsonResponse(['success' => false, 'errorMessage' => '不支持的文件类型'], 400);
    }

    require_once __DIR__ . '/../includes/oss.php';
    try {
        $up = uploadAttachment($pdo, $file['tmp_name'], $origName, 'opportunities/portal', (string)(int)$opp['id']);
        $relative = $up['path'];
    } catch (Exception $e) {
        jsonResponse(['success' => false, 'errorMessage' => '保存失败：' . $e->getMessage()], 500);
    }

    // Upsert into opportunity_documents（按 quotation_item_id + unit_key 精确命中）
    $quotationItemId = (int)($_POST['quotation_item_id'] ?? 0);
    $unitKey = (string)($_POST['unit_key'] ?? '');
    $sel = $pdo->prepare("SELECT id FROM opportunity_documents
                           WHERE opportunity_id=? AND product_id=? AND doc_name=?
                             AND COALESCE(quotation_item_id,0)=? AND COALESCE(unit_key,'')=?
                           LIMIT 1");
    $sel->execute([$opp['id'], $productId, $docName, $quotationItemId, $unitKey]);
    $ex = $sel->fetch();
    $isNew = !$ex;
    if ($ex) {
        $up = $pdo->prepare("UPDATE opportunity_documents SET doc_type='file', file_path=?, file_name=?, status='submitted', quotation_item_id=?, unit_key=? WHERE id=?");
        $up->execute([$relative, $origName, $quotationItemId, $unitKey, $ex['id']]);
        $docId = (int)$ex['id'];
    } else {
        $ins = $pdo->prepare("INSERT INTO opportunity_documents (opportunity_id, product_id, quotation_item_id, unit_key, doc_name, doc_type, file_path, file_name, status, created_at) VALUES (?, ?, ?, ?, ?, 'file', ?, ?, 'submitted', (datetime('now','+7 hours')))");
        $ins->execute([$opp['id'], $productId, $quotationItemId, $unitKey, $docName, $relative, $origName]);
        $docId = (int)$pdo->lastInsertId();
    }
    // 通知商机负责人：客户提交/更新了一份资料
    $ownerUserId = findUserIdByName($pdo, $opp['owner'] ?? '');
    if ($ownerUserId) {
        $tplK = $isNew ? 'portal_document_submitted_new' : 'portal_document_submitted_update';
        createNotification($pdo, $ownerUserId, 'portal_document_submitted',
            '', '', '/opportunities?oppId=' . (int)$opp['id'] . '&tab=documents',
            'opportunity', (int)$opp['id'],
            $tplK, ['oppName' => $opp['name'] ?? '', 'docName' => $docName]);
    }

    // 资料变更日志（客户上传）
    try {
        logDocChange($pdo, [
            'opportunity_id' => (int)$opp['id'],
            'product_id' => $productId,
            'quotation_item_id' => $quotationItemId,
            'unit_key' => $unitKey,
            'scope' => 'opportunity_doc',
            'doc_name' => $docName,
            'action' => $isNew ? 'upload' : 'replace',
            'file_name' => $origName,
            'file_path' => $relative,
            'user_id' => 0,
            'user_name' => 'customer',
        ]);
    } catch (Throwable $e) {}

    jsonResponse(['success' => true, 'id' => $docId, 'file_name' => $origName, 'file_path' => $relative]);
}

function handlePortalSubmitText($pdo, $input) {
    $opp = portalAuth($pdo);
    enforceOpportunityEditable($pdo, (int)$opp['id'], true);
    $productId = (int)($input['product_id'] ?? 0);
    $docName = trim($input['doc_name'] ?? '');
    $textValue = trim($input['text_value'] ?? '');
    if (!$productId || !$docName) {
        jsonResponse(['success' => false, 'errorMessage' => '参数缺失'], 400);
    }
    $quotationItemId = (int)($input['quotation_item_id'] ?? 0);
    $unitKey = (string)($input['unit_key'] ?? '');
    $sel = $pdo->prepare("SELECT id FROM opportunity_documents
                           WHERE opportunity_id=? AND product_id=? AND doc_name=?
                             AND COALESCE(quotation_item_id,0)=? AND COALESCE(unit_key,'')=?
                           LIMIT 1");
    $sel->execute([$opp['id'], $productId, $docName, $quotationItemId, $unitKey]);
    $ex = $sel->fetch();
    $isNew = !$ex;
    if ($ex) {
        $up = $pdo->prepare("UPDATE opportunity_documents SET doc_type='text', text_value=?, status='submitted', quotation_item_id=?, unit_key=? WHERE id=?");
        $up->execute([$textValue, $quotationItemId, $unitKey, $ex['id']]);
        $docId = (int)$ex['id'];
    } else {
        $ins = $pdo->prepare("INSERT INTO opportunity_documents (opportunity_id, product_id, quotation_item_id, unit_key, doc_name, doc_type, text_value, status, created_at) VALUES (?, ?, ?, ?, ?, 'text', ?, 'submitted', (datetime('now','+7 hours')))");
        $ins->execute([$opp['id'], $productId, $quotationItemId, $unitKey, $docName, $textValue]);
        $docId = (int)$pdo->lastInsertId();
    }
    // 通知商机负责人：客户提交/更新了一份资料
    $ownerUserId = findUserIdByName($pdo, $opp['owner'] ?? '');
    if ($ownerUserId) {
        $tplK = $isNew ? 'portal_document_submitted_new' : 'portal_document_submitted_update';
        createNotification($pdo, $ownerUserId, 'portal_document_submitted',
            '', '', '/opportunities?oppId=' . (int)$opp['id'] . '&tab=documents',
            'opportunity', (int)$opp['id'],
            $tplK, ['oppName' => $opp['name'] ?? '', 'docName' => $docName]);
    }
    jsonResponse(['success' => true, 'id' => $docId]);
}

// ==================== PORTAL: schema 表单数据读写 ====================
// 复用 portalAuth 鉴权，让客户能通过专属链接读写结构化表单
function handlePortalGetFormData($pdo, $input) {
    $opp = portalAuth($pdo);
    $qiId  = (int)($_GET['quotation_item_id'] ?? $input['quotation_item_id'] ?? 0);
    $unitKey = (string)($_GET['unit_key'] ?? $input['unit_key'] ?? '');
    if (!$qiId) {
        jsonResponse(['success' => false, 'errorMessage' => 'quotation_item_id required'], 400);
    }
    $s = $pdo->prepare("SELECT * FROM opportunity_form_data WHERE opportunity_id=? AND quotation_item_id=? AND unit_key=? LIMIT 1");
    $s->execute([(int)$opp['id'], $qiId, $unitKey]);
    $row = $s->fetch();
    if (!$row) jsonResponse(['success' => true, 'data' => null]);
    $data = json_decode((string)($row['data_json'] ?? '{}'), true) ?: [];
    if (is_array($data)) {
        // 客户门户：secret 字段一律 mask 为占位符，不回传明文
        $secrets = findSecretFieldPaths((string)($row['schema_code'] ?? ''));
        if (!empty($secrets)) $data = maskSchemaSecrets($data, $secrets);
    }
    $row['data'] = is_array($data) ? $data : new stdClass();
    unset($row['data_json']);
    jsonResponse(['success' => true, 'data' => $row]);
}

function handlePortalSaveFormData($pdo, $input) {
    $opp = portalAuth($pdo);
    enforceOpportunityEditable($pdo, (int)$opp['id'], true);
    $qiId  = (int)($input['quotation_item_id'] ?? 0);
    $unitKey = (string)($input['unit_key'] ?? '');
    $schemaCode = trim((string)($input['schema_code'] ?? ''));
    $schemaVersion = trim((string)($input['schema_version'] ?? ''));
    $data = $input['data'] ?? null;
    if (!$qiId || $schemaCode === '') {
        jsonResponse(['success' => false, 'errorMessage' => 'quotation_item_id / schema_code required'], 400);
    }
    if (!is_array($data) && !is_object($data)) $data = [];
    if (is_object($data)) $data = json_decode(json_encode($data), true);

    // secret 字段加密
    $secrets = findSecretFieldPaths($schemaCode);
    if (!empty($secrets)) {
        $data = encryptSchemaSecretsKeepIfPlaceholder($data, $secrets);
    }
    $dataJson = json_encode($data, JSON_UNESCAPED_UNICODE);

    $exists = $pdo->prepare("SELECT id, data_json FROM opportunity_form_data WHERE opportunity_id=? AND quotation_item_id=? AND unit_key=? LIMIT 1");
    $exists->execute([(int)$opp['id'], $qiId, $unitKey]);
    $row = $exists->fetch();
    if ($row) {
        if (!empty($secrets)) {
            $oldData = json_decode((string)($row['data_json'] ?? '{}'), true) ?: [];
            $data = mergeSecretsFromOld($data, $oldData, $secrets);
            $dataJson = json_encode($data, JSON_UNESCAPED_UNICODE);
        }
        $pdo->prepare("UPDATE opportunity_form_data SET schema_code=?, schema_version=?, data_json=?, updated_at=(datetime('now','+7 hours')) WHERE id=?")
            ->execute([$schemaCode, $schemaVersion, $dataJson, (int)$row['id']]);
        $newId = (int)$row['id'];
    } else {
        $pdo->prepare("INSERT INTO opportunity_form_data (opportunity_id, quotation_item_id, unit_key, schema_code, schema_version, data_json) VALUES (?, ?, ?, ?, ?, ?)")
            ->execute([(int)$opp['id'], $qiId, $unitKey, $schemaCode, $schemaVersion, $dataJson]);
        $newId = (int)$pdo->lastInsertId();
    }

    // 通知销售：客户更新了 schema 表单
    try {
        $ownerUserId = findUserIdByName($pdo, $opp['owner'] ?? '');
        if ($ownerUserId) {
            createNotification($pdo, $ownerUserId, 'portal_document_submitted',
                '', '', '/opportunities?oppId=' . (int)$opp['id'] . '&tab=documents',
                'opportunity', (int)$opp['id'],
                'portal_document_submitted_form', ['oppName' => $opp['name'] ?? '']);
        }
    } catch (Exception $e) {}

    jsonResponse(['success' => true, 'data' => ['id' => $newId]]);
}

// ==================== VENDOR PORTAL ====================

function vendorPortalAuth($pdo): array {
    $token = $_GET['token'] ?? $_POST['token'] ?? '';
    $password = $_GET['password'] ?? $_POST['password'] ?? '';
    if (!$token || !$password) {
        $raw = file_get_contents('php://input');
        if ($raw) {
            $j = json_decode($raw, true);
            if (is_array($j)) {
                $token = $token ?: ($j['token'] ?? '');
                $password = $password ?: ($j['password'] ?? '');
            }
        }
    }
    if (!$token || !$password) {
        jsonResponse(['success' => false, 'errorMessage' => '链接或密码不正确'], 401);
    }
    $stmt = $pdo->prepare("SELECT * FROM delivery_tasks WHERE vendor_portal_token = ? AND vendor_portal_enabled = 1 LIMIT 1");
    $stmt->execute([$token]);
    $task = $stmt->fetch();
    if (!$task || $task['vendor_portal_password'] !== $password) {
        jsonResponse(['success' => false, 'errorMessage' => '链接或密码不正确'], 401);
    }
    return $task;
}

function handleGenerateVendorPortal($pdo, $input) {
    verifyToken();
    $taskId = (int)($input['task_id'] ?? $input['id'] ?? 0);
    $regenerate = !empty($input['regenerate']);
    if (!$taskId) jsonResponse(['success' => false, 'errorMessage' => 'task_id required'], 400);

    $stmt = $pdo->prepare("SELECT vendor_portal_token, vendor_portal_password FROM delivery_tasks WHERE id = ?");
    $stmt->execute([$taskId]);
    $row = $stmt->fetch();
    if (!$row) jsonResponse(['success' => false, 'errorMessage' => 'Task not found'], 404);

    $token = $row['vendor_portal_token'];
    $password = $row['vendor_portal_password'];
    if (!$token || !$password || $regenerate) {
        $token = portalRandomToken(24);
        $password = portalRandomPassword();
    }
    $upd = $pdo->prepare("UPDATE delivery_tasks SET vendor_portal_token=?, vendor_portal_password=?, vendor_portal_enabled=1, updated_at=(datetime('now','+7 hours')) WHERE id=?");
    $upd->execute([$token, $password, $taskId]);

    jsonResponse(['success' => true, 'token' => $token, 'password' => $password, 'enabled' => 1]);
}

function handleGetVendorPortal($pdo, $input) {
    verifyToken();
    $taskId = (int)($_GET['task_id'] ?? $input['task_id'] ?? 0);
    if (!$taskId) jsonResponse(['success' => false, 'errorMessage' => 'task_id required'], 400);
    $stmt = $pdo->prepare("SELECT vendor_portal_token, vendor_portal_password, vendor_portal_enabled FROM delivery_tasks WHERE id = ?");
    $stmt->execute([$taskId]);
    $row = $stmt->fetch();
    if (!$row) jsonResponse(['success' => false, 'errorMessage' => 'Task not found'], 404);
    jsonResponse([
        'success' => true,
        'token' => $row['vendor_portal_token'] ?: '',
        'password' => $row['vendor_portal_password'] ?: '',
        'enabled' => (int)($row['vendor_portal_enabled'] ?? 0),
    ]);
}

function handleUpdateVendorInstructions($pdo, $input) {
    verifyToken();
    $taskId = (int)($input['task_id'] ?? $input['id'] ?? 0);
    $instructions = (string)($input['instructions'] ?? '');
    if (!$taskId) jsonResponse(['success' => false, 'errorMessage' => 'task_id required'], 400);
    $pdo->prepare("UPDATE delivery_tasks SET vendor_instructions=?, updated_at=(datetime('now','+7 hours')) WHERE id=?")
        ->execute([$instructions, $taskId]);
    jsonResponse(['success' => true]);
}

function handleVendorPortalInfo($pdo) {
    $task = vendorPortalAuth($pdo);

    // 产品信息 + schema 标识
    $p = $pdo->prepare("SELECT name_zh, name_id, code, delivery_documents, required_documents, document_schema_code FROM products WHERE id=?");
    $p->execute([$task['product_id']]);
    $prod = $p->fetch() ?: [];

    // 客户资料（供应商只读下载）—— 按当前模板过滤：
    // 旧版模板里的孤儿 doc_name 不再返回；schema 风格文件名（subject.* / phase_company.*）始终放行
    $d = $pdo->prepare("SELECT id, doc_name, doc_type, file_path, file_name, text_value FROM opportunity_documents WHERE opportunity_id=? AND product_id=? ORDER BY id");
    $d->execute([$task['opportunity_id'], $task['product_id']]);
    $allDocs = $d->fetchAll();

    $tpl = parseRequiredDocsString($prod['required_documents'] ?? '');
    $allowedNames = [];
    foreach ($tpl as $tDoc) { if (!empty($tDoc['name'])) $allowedNames[$tDoc['name']] = true; }
    $customerDocs = empty($allowedNames) ? $allDocs : array_values(array_filter($allDocs, function($row) use ($allowedNames) {
        $n = (string)($row['doc_name'] ?? '');
        if (strpos($n, 'subject.') === 0 || strpos($n, 'phase_company.') === 0) return true;
        return isset($allowedNames[$n]);
    }));

    // Schema 模式：从 opportunity_form_data 读结构化数据 + quotation_item_id
    $schemaCode = (string)($prod['document_schema_code'] ?? '');
    $formData = null;
    if ($schemaCode !== '') {
        try {
            $q = $pdo->prepare("SELECT id FROM quotation_items WHERE opportunity_id=? AND product_id=? LIMIT 1");
            $q->execute([$task['opportunity_id'], $task['product_id']]);
            $qiId = (int)($q->fetchColumn() ?: 0);
            if ($qiId) {
                $f = $pdo->prepare("SELECT data_json FROM opportunity_form_data WHERE opportunity_id=? AND quotation_item_id=? AND unit_key='' LIMIT 1");
                $f->execute([$task['opportunity_id'], $qiId]);
                $row = $f->fetch();
                if ($row) {
                    $formData = json_decode((string)($row['data_json'] ?? '{}'), true) ?: [];
                    // 供应商门户：secret 一律 mask，不让外包看到客户密码
                    if (is_array($formData)) {
                        $secrets = findSecretFieldPaths($schemaCode);
                        if (!empty($secrets)) $formData = maskSchemaSecrets($formData, $secrets);
                    }
                }
            }
        } catch (PDOException $e) {}
    }

    // 已上传（该供应商看自己上传的记录）
    $u = $pdo->prepare("SELECT id, doc_name, file_name, file_path, file_size, uploader_note, status, uploaded_at, review_notes FROM vendor_portal_uploads WHERE task_id=? ORDER BY id DESC");
    $u->execute([$task['id']]);
    $uploads = $u->fetchAll();

    jsonResponse([
        'success' => true,
        'task' => [
            'id' => $task['id'],
            'service_name' => $task['service_name'],
            'service_code' => $task['service_code'] ?? '',
            'status' => $task['status'],
            'vendor_instructions' => $task['vendor_instructions'] ?? '',
            'customer_name' => $task['customer_name'] ?? '',
            'opportunity_name' => $task['opportunity_name'] ?? '',
        ],
        'product' => [
            'code' => $prod['code'] ?? '',
            'name_zh' => $prod['name_zh'] ?? '',
            'name_id' => $prod['name_id'] ?? '',
            'delivery_documents' => $prod['delivery_documents'] ?? '',
        ],
        'customer_docs' => $customerDocs,
        'uploads' => $uploads,
        'document_schema_code' => $schemaCode,
        'form_data' => $formData,
    ]);
}

function handleVendorPortalUpload($pdo) {
    $task = vendorPortalAuth($pdo);
    if (empty($_FILES['file'])) jsonResponse(['success' => false, 'errorMessage' => 'No file'], 400);
    $file = $_FILES['file'];
    if ($file['error'] !== UPLOAD_ERR_OK) jsonResponse(['success' => false, 'errorMessage' => 'Upload error'], 400);
    $maxSize = 30 * 1024 * 1024;
    if ($file['size'] > $maxSize) jsonResponse(['success' => false, 'errorMessage' => '文件超过 30MB'], 400);
    $ext = strtolower(pathinfo($file['name'], PATHINFO_EXTENSION));
    $allowed = ['jpg','jpeg','png','gif','webp','pdf','doc','docx','xls','xlsx','zip','rar','heic'];
    if (!in_array($ext, $allowed, true)) jsonResponse(['success' => false, 'errorMessage' => '不支持的文件类型'], 400);

    $docName = trim((string)($_POST['doc_name'] ?? ''));
    $note = trim((string)($_POST['uploader_note'] ?? ''));

    require_once __DIR__ . '/../includes/oss.php';
    try {
        $up = uploadAttachment($pdo, $file['tmp_name'], basename($file['name']), 'vendor_pending', (string)(int)$task['id']);
        $path = $up['path'];
    } catch (Exception $e) {
        jsonResponse(['success' => false, 'errorMessage' => 'Failed to save: ' . $e->getMessage()], 500);
    }

    $ins = $pdo->prepare("INSERT INTO vendor_portal_uploads (task_id, doc_name, file_name, file_path, file_size, uploader_note, status) VALUES (?, ?, ?, ?, ?, ?, 'pending')");
    $ins->execute([(int)$task['id'], $docName, basename($file['name']), $path, (int)$file['size'], $note]);
    $uploadId = (int)$pdo->lastInsertId();

    // 通知执行人和管理员
    try {
        $assigned = (int)($task['assigned_to'] ?? 0);
        if ($assigned) {
            createNotification($pdo, $assigned, 'vendor_portal_upload',
                '', '', '/delivery-exec?taskId=' . (int)$task['id'],
                'delivery_task', (int)$task['id'],
                'vendor_portal_upload', ['svc' => $task['service_name'], 'fileName' => basename($file['name'])]);
        }
    } catch (Exception $e) { error_log('vendor upload notify failed: ' . $e->getMessage()); }

    jsonResponse(['success' => true, 'id' => $uploadId]);
}

function handleListVendorUploads($pdo) {
    verifyToken();
    $taskId = (int)($_GET['task_id'] ?? 0);
    if (!$taskId) jsonResponse(['success' => false, 'errorMessage' => 'task_id required'], 400);
    $stmt = $pdo->prepare("SELECT vpu.*, u.name as reviewer_name FROM vendor_portal_uploads vpu LEFT JOIN users u ON vpu.reviewed_by=u.id WHERE vpu.task_id=? ORDER BY vpu.id DESC");
    $stmt->execute([$taskId]);
    jsonResponse(['success' => true, 'data' => $stmt->fetchAll()]);
}

function handleApproveVendorUpload($pdo, $input) {
    $userId = verifyToken();
    $id = (int)($input['id'] ?? 0);
    if (!$id) jsonResponse(['success' => false, 'errorMessage' => 'id required'], 400);
    $sel = $pdo->prepare("SELECT * FROM vendor_portal_uploads WHERE id=?");
    $sel->execute([$id]);
    $u = $sel->fetch();
    if (!$u) jsonResponse(['success' => false, 'errorMessage' => 'Upload not found'], 404);
    if ($u['status'] !== 'pending') jsonResponse(['success' => false, 'errorMessage' => '该上传已处理'], 400);

    // 把该文件追加到 delivery_tasks.delivery_files，tag = doc_name
    $t = $pdo->prepare("SELECT delivery_files FROM delivery_tasks WHERE id=?");
    $t->execute([$u['task_id']]);
    $task = $t->fetch();
    if (!$task) jsonResponse(['success' => false, 'errorMessage' => 'Task not found'], 404);

    $list = json_decode($task['delivery_files'] ?: '[]', true) ?: [];
    $list[] = [
        'id' => uniqid('df_'),
        'name' => $u['file_name'],
        'path' => $u['file_path'],
        'size' => (int)$u['file_size'],
        'tag' => (string)($u['doc_name'] ?? ''),
        'uploaded_at' => date('Y-m-d H:i:s'),
        'uploaded_by' => $userId,
        'source' => 'vendor_portal',
        'vendor_upload_id' => (int)$u['id'],
    ];
    $pdo->prepare("UPDATE delivery_tasks SET delivery_files=?, updated_at=(datetime('now','+7 hours')) WHERE id=?")
        ->execute([json_encode($list, JSON_UNESCAPED_UNICODE), $u['task_id']]);

    $pdo->prepare("UPDATE vendor_portal_uploads SET status='approved', reviewed_by=?, reviewed_at=(datetime('now','+7 hours')), review_notes=? WHERE id=?")
        ->execute([$userId, (string)($input['notes'] ?? ''), $id]);

    jsonResponse(['success' => true]);
}

function handleRejectVendorUpload($pdo, $input) {
    $userId = verifyToken();
    $id = (int)($input['id'] ?? 0);
    $reason = trim((string)($input['reason'] ?? ''));
    if (!$id || !$reason) jsonResponse(['success' => false, 'errorMessage' => 'id and reason required'], 400);
    $pdo->prepare("UPDATE vendor_portal_uploads SET status='rejected', reviewed_by=?, reviewed_at=(datetime('now','+7 hours')), review_notes=? WHERE id=?")
        ->execute([$userId, $reason, $id]);
    jsonResponse(['success' => true]);
}

// ==================== TRANSLATE (Azure / Microsoft Translator + 本地缓存) ====================
function callAzureTranslator(array $texts, string $target, string $apiKey, string $region = '', string $from = 'zh-Hans'): array {
    if (empty($texts) || !$apiKey) return [];
    // Azure language codes: 'en', 'id', 'zh-Hans'
    $tgt = $target === 'zh' ? 'zh-Hans' : $target;
    $src = $from === 'zh' ? 'zh-Hans' : $from;
    $url = 'https://api.cognitive.microsofttranslator.com/translate?api-version=3.0&from=' . urlencode($src) . '&to=' . urlencode($tgt);
    $payload = array_map(fn($t) => ['Text' => (string)$t], array_values($texts));
    $headers = [
        'Content-Type: application/json; charset=utf-8',
        'Ocp-Apim-Subscription-Key: ' . $apiKey,
        'X-ClientTraceId: ' . bin2hex(random_bytes(8)),
    ];
    if ($region !== '') $headers[] = 'Ocp-Apim-Subscription-Region: ' . $region;
    $ch = curl_init($url);
    curl_setopt_array($ch, [
        CURLOPT_RETURNTRANSFER => true,
        CURLOPT_TIMEOUT => 15,
        CURLOPT_POST => true,
        CURLOPT_POSTFIELDS => json_encode($payload, JSON_UNESCAPED_UNICODE),
        CURLOPT_HTTPHEADER => $headers,
    ]);
    $body = curl_exec($ch);
    $code = curl_getinfo($ch, CURLINFO_RESPONSE_CODE);
    curl_close($ch);
    if ($code !== 200 || !$body) {
        error_log("Azure Translator HTTP $code: " . substr((string)$body, 0, 300));
        return [];
    }
    $data = json_decode($body, true);
    if (!is_array($data)) return [];
    $out = [];
    $sources = array_values($texts);
    foreach ($data as $i => $row) {
        $src = $sources[$i] ?? null;
        $translated = $row['translations'][0]['text'] ?? null;
        if ($src !== null && $translated !== null) $out[$src] = $translated;
    }
    return $out;
}

function handleTranslateBatch($pdo, $input) {
    verifyToken();
    $target = strtolower(trim((string)($input['target_lang'] ?? 'en')));
    if (!in_array($target, ['en', 'id', 'zh'], true)) {
        jsonResponse(['success' => false, 'errorMessage' => 'target_lang must be en / id / zh'], 400);
    }
    $texts = $input['texts'] ?? [];
    if (!is_array($texts)) $texts = [];
    // 去重 + 过滤空
    $unique = [];
    foreach ($texts as $t) {
        $t = (string)$t;
        if ($t === '' || $target === 'zh') continue;
        $unique[$t] = true;
    }
    $unique = array_keys($unique);

    $result = [];
    if (empty($unique)) jsonResponse(['success' => true, 'data' => $result]);

    // 先查缓存
    $uncached = [];
    try {
        $ph = implode(',', array_fill(0, count($unique), '?'));
        $sel = $pdo->prepare("SELECT source_text, translated FROM translations WHERE target_lang=? AND source_text IN ($ph)");
        $sel->execute(array_merge([$target], $unique));
        foreach ($sel->fetchAll() as $r) {
            $result[(string)$r['source_text']] = (string)$r['translated'];
        }
    } catch (PDOException $e) { error_log('translations cache read failed: ' . $e->getMessage()); }
    foreach ($unique as $u) {
        if (!isset($result[$u])) $uncached[] = $u;
    }

    // 未命中部分调 Azure API
    if (!empty($uncached)) {
        // 从 system_settings 读 API Key + Region（支持加密存储）
        $apiKey = '';
        $region = '';
        try {
            $s = $pdo->prepare("SELECT setting_key, setting_value FROM system_settings WHERE setting_key IN ('azure_translator_key','azure_translator_region')");
            $s->execute();
            $rows = $s->fetchAll();
            require_once __DIR__ . '/../includes/oss.php';
            foreach ($rows as $r) {
                $k = (string)$r['setting_key'];
                $raw = (string)($r['setting_value'] ?? '');
                if ($raw === '') continue;
                if ($k === 'azure_translator_key') {
                    if (function_exists('decryptSecret')) {
                        $dec = @decryptSecret($raw);
                        $apiKey = $dec !== false && $dec !== '' ? $dec : $raw;
                    } else {
                        $apiKey = $raw;
                    }
                } elseif ($k === 'azure_translator_region') {
                    $region = trim($raw);
                }
            }
        } catch (Exception $e) {}

        if ($apiKey === '') {
            // 没配 key：只返回命中缓存 + 未命中字段为原文
            foreach ($uncached as $u) $result[$u] = $u;
            jsonResponse(['success' => true, 'data' => $result, 'warning' => '未配置 azure_translator_key，未命中条目返回原文']);
        }

        // Azure Translator v3 支持批量（最多 1000 条/100k 字符），保守分批
        $chunks = array_chunk($uncached, 50);
        foreach ($chunks as $chunk) {
            $translated = callAzureTranslator($chunk, $target, $apiKey, $region);
            foreach ($translated as $src => $tgt) {
                $result[$src] = $tgt;
                try {
                    $pdo->prepare("INSERT OR REPLACE INTO translations (source_text, target_lang, translated, updated_at) VALUES (?, ?, ?, (datetime('now','+7 hours')))")
                        ->execute([$src, $target, $tgt]);
                } catch (PDOException $e) { error_log('translations cache write failed: ' . $e->getMessage()); }
            }
            foreach ($chunk as $src) {
                if (!isset($result[$src])) $result[$src] = $src; // API 失败时兜底原文
            }
        }
    }

    jsonResponse(['success' => true, 'data' => $result]);
}

// ==================== APPLICANTS (per_unit) ====================

/**
 * 规范化申请人数组：保留 idx/name/passport/status/files/notes，files 一律为对象。
 */
/**
 * 拼出"基础服务名 · 王智立(WANG ZHILI)#N"形式的任务标题
 * 仅中文 → "· 王智立#N"，仅拼音 → "· WANG ZHILI#N"，都缺 → "· 申请人#N"
 */
function taskServiceNameWithApplicant(string $base, $unitKey, array $applicant): string {
    $idx = (int)$unitKey ?: (int)($applicant['idx'] ?? 1);
    $zh = trim((string)($applicant['name_zh'] ?? ''));
    $py = trim((string)($applicant['name_pinyin'] ?? ''));
    if ($zh && $py) {
        return $base . ' · ' . $zh . '(' . $py . ')#' . $idx;
    }
    if ($zh) return $base . ' · ' . $zh . '#' . $idx;
    if ($py) return $base . ' · ' . $py . '#' . $idx;
    return $base . ' · 申请人#' . $idx;
}

/**
 * 剥离 "·" 之后的申请人后缀，兼容三种形式：
 *   "· 申请人#N"
 *   "· #N 姓名"          (旧版格式)
 *   "· 姓名(拼音)#N"     (当前格式)
 *   "· 姓名#N" / "· 拼音#N"
 * 判定方式：" · " 之后包含 # + 数字
 */
function stripTaskApplicantSuffix(string $serviceName): string {
    return preg_replace('/\s*·\s*[^·]*#\d+\s*$/u', '', $serviceName) ?? $serviceName;
}

function normalizeApplicants($arr): array {
    if (!is_array($arr)) return [];
    $out = [];
    foreach ($arr as $i => $a) {
        $files = $a['files'] ?? null;
        if (!is_array($files)) $files = [];
        // 确保 files 是键值对
        $filesClean = [];
        foreach ($files as $k => $v) {
            if (is_string($v) && $v !== '') $filesClean[(string)$k] = $v;
            elseif (is_array($v)) $filesClean[(string)$k] = $v;
        }
        $name = trim((string)($a['name'] ?? ''));
        $nameZh = trim((string)($a['name_zh'] ?? ''));
        $namePinyin = trim((string)($a['name_pinyin'] ?? ''));
        // 旧数据回填：如果只有 name，没有 zh/pinyin，按字符判断
        if ($name !== '' && $nameZh === '' && $namePinyin === '') {
            if (preg_match('/^[A-Za-z\s\.\-<,]+$/u', $name)) {
                $namePinyin = $name;
            } else {
                $nameZh = $name;
            }
        }
        // 同步 name 显示字段
        if ($name === '') {
            $name = $nameZh !== '' ? $nameZh : $namePinyin;
        }
        $out[] = [
            'idx' => (int)($a['idx'] ?? ($i + 1)),
            'name' => $name,
            'name_zh' => $nameZh,
            'name_pinyin' => $namePinyin,
            'passport' => trim((string)($a['passport'] ?? '')),
            'status' => (string)($a['status'] ?? 'pending'),
            'files' => $filesClean,
            'notes' => (string)($a['notes'] ?? ''),
        ];
    }
    return $out;
}

function handleUpdateApplicants($pdo, $input) {
    $userId = verifyToken();
    $taskId = (int)($input['task_id'] ?? $input['id'] ?? 0);
    $list = $input['applicants'] ?? [];
    if (!$taskId) jsonResponse(['success' => false, 'errorMessage' => 'task_id required'], 400);
    $t = $pdo->prepare("SELECT assigned_to, service_name, unit_key FROM delivery_tasks WHERE id = ?");
    $t->execute([$taskId]);
    $row = $t->fetch();
    if (!$row) jsonResponse(['success' => false, 'errorMessage' => 'Task not found'], 404);
    if (!canEditDeliveryTask($pdo, $userId, (int)$row['assigned_to'])) jsonResponse(['success' => false, 'errorMessage' => 'forbidden'], 403);
    $clean = normalizeApplicants($list);

    // 拆单任务 + 申请人 #1 有姓名 → 同步刷新 service_name
    $taskUnitKey = (string)($row['unit_key'] ?? '');
    $isSplit = $taskUnitKey !== '';
    if ($isSplit && !empty($clean[0]) && (!empty($clean[0]['name_zh']) || !empty($clean[0]['name_pinyin']))) {
        $base = stripTaskApplicantSuffix((string)($row['service_name'] ?? ''));
        $newName = taskServiceNameWithApplicant($base, $taskUnitKey, $clean[0]);
        $pdo->prepare("UPDATE delivery_tasks SET applicants=?, service_name=?, updated_at=(datetime('now','+7 hours')) WHERE id=?")
            ->execute([json_encode($clean, JSON_UNESCAPED_UNICODE), $newName, $taskId]);
    } else {
        $pdo->prepare("UPDATE delivery_tasks SET applicants=?, updated_at=(datetime('now','+7 hours')) WHERE id=?")
            ->execute([json_encode($clean, JSON_UNESCAPED_UNICODE), $taskId]);
    }
    jsonResponse(['success' => true, 'applicants' => $clean]);
}

/**
 * 从已上传的护照文件 OCR 同步申请人姓名 / 拼音 / 护照号
 * 触发条件：当前任务为 per_unit（applicants 非空），客户已通过门户/销售上传过护照原件
 */
function handleSyncApplicantsFromPassports($pdo, $input) {
    $userId = verifyToken();
    $taskId = (int)($input['task_id'] ?? 0);
    $force = !empty($input['force']); // 重传场景：强制覆盖已填好的申请人字段
    if (!$taskId) jsonResponse(['success' => false, 'errorMessage' => 'task_id required'], 400);
    $t = $pdo->prepare("SELECT opportunity_id, product_id, applicants, assigned_to, unit_key FROM delivery_tasks WHERE id = ?");
    $t->execute([$taskId]);
    $row = $t->fetch();
    if (!$row) jsonResponse(['success' => false, 'errorMessage' => 'Task not found'], 404);
    if (!canEditDeliveryTask($pdo, $userId, (int)$row['assigned_to'])) jsonResponse(['success' => false, 'errorMessage' => 'forbidden'], 403);

    $applicants = normalizeApplicants(json_decode($row['applicants'] ?: '[]', true) ?: []);
    if (empty($applicants)) jsonResponse(['success' => false, 'errorMessage' => '此任务非多申请人模式'], 400);

    // 拆单后任务：applicants 只有 1 条（占位 idx=1），但 task.unit_key 可能 = '2'/'3'，
    // 表示该任务"对应客户资料里 unit_key=N 那一位"。
    // 老多申请人未拆任务：task.unit_key='', applicants 有 N 条，按 doc.unit_key=idx 匹配 applicants[idx-1]。
    $taskUnitKey = (string)($row['unit_key'] ?? '');
    $isSplitMode = $taskUnitKey !== '';

    // 找该商机+产品下的报价项。同产品有多个报价行时才需要严格按 qi 区分；
    // 只有一个时，qi mismatch 多半是历史数据漂移（删过/重建过报价行），放宽匹配。
    $qiStmt = $pdo->prepare("SELECT id FROM quotation_items WHERE opportunity_id = ? AND product_id = ? ORDER BY id");
    $qiStmt->execute([(int)$row['opportunity_id'], (int)$row['product_id']]);
    $qiAll = $qiStmt->fetchAll(PDO::FETCH_COLUMN) ?: [];
    $quotationItemId = (int)($qiAll[0] ?? 0);
    $sameProductQiCount = count($qiAll);

    // 找已提交的客户资料（doc_name 含 "护照" 或 "passport" 或 "itas"/"itap"）
    $docStmt = $pdo->prepare("SELECT id, doc_name, file_path, unit_key, quotation_item_id
                              FROM opportunity_documents
                              WHERE opportunity_id = ?
                                AND product_id = ?
                                AND status = 'submitted'
                                AND doc_type = 'file'
                                AND file_path != ''");
    $docStmt->execute([(int)$row['opportunity_id'], (int)$row['product_id']]);
    $docs = $docStmt->fetchAll();

    require_once __DIR__ . '/../includes/openai_vision.php';

    $updated = 0;
    $errors = [];
    $stats = [
        'scanned'       => count($docs),
        'passport_docs' => 0,
        'qi_mismatch'   => 0,
        'no_unit_key'   => 0,
        'idx_overflow'  => 0,
        'unit_mismatch' => 0,
        'already_filled' => 0, // 同一申请人已填则跳过后续 doc
    ];
    $hint = [];

    // 只 OCR 真正的护照原件扫描 —— 排除：
    //   - ITAS / ITK 卡片格式（识别不准）
    //   - 手持护照照片 / passport in hand 类（角度差，OCR 易出错号）
    $isPassportName = function (string $n): bool {
        if (preg_match('/手持|手举|holding|in[\s_-]*hand|self[\s_-]*ie|selfie/iu', $n)) return false;
        return (bool)preg_match('/护照|passport/iu', $n);
    };
    // 按 id 降序：同一申请人有多份护照（客户重传修正版）时，取最新那份当事实来源
    usort($docs, fn($a, $b) => (int)$b['id'] - (int)$a['id']);
    $filledApplicantIdx = []; // 已写入 applicant 的索引 (ai)，避免重复 OCR 浪费费
    $perApplicantErrors = []; // 按 applicant 索引收集的错误，最终成功填的 applicant 错误会被丢弃（避免 ITAS 失败但护照成功也报红）

    foreach ($docs as $d) {
        $docName = (string)($d['doc_name'] ?? '');
        if (!$isPassportName($docName)) continue;
        $stats['passport_docs']++;

        // 报价项不一致跳过（兼容老数据 quotation_item_id=0）；
        // 只在同产品有≥2 个报价行时严格区分 qi，单一报价行时放宽（兼容历史 qi 漂移）
        $dQi = (int)($d['quotation_item_id'] ?? 0);
        if ($sameProductQiCount > 1 && $dQi !== 0 && $quotationItemId > 0 && $dQi !== $quotationItemId) {
            $stats['qi_mismatch']++;
            continue;
        }

        $docUnitKey = (string)($d['unit_key'] ?? '');

        if ($isSplitMode) {
            // 拆单任务：接受 unit_key 完全等于 task.unit_key 的 doc；
            // 兼容老数据：task.unit_key='1' 时也接受 doc.unit_key=''（拆单前上传的单一申请人资料），
            // 其他 unit_key（'2'/'3'...）保持严格匹配，多余的 unit_key='' 老数据交给下面的 fallback。
            $isLegacyForUnit1 = ($docUnitKey === '' && $taskUnitKey === '1');
            if ($docUnitKey !== $taskUnitKey && !$isLegacyForUnit1) {
                $stats['unit_mismatch']++;
                $hint[] = "doc #{$d['id']} 「{$docName}」unit_key='{$docUnitKey}' ≠ 当前任务 unit_key='{$taskUnitKey}'";
                continue;
            }
            $ai = 0;
            $idx = (int)$taskUnitKey;
        } else {
            // 非拆单任务（单任务多申请人，或 qty=1 单申请人）
            $idx = (int)$docUnitKey;
            if ($idx < 1) {
                // 单申请人任务：unit_key='' 的 doc 直接归到 applicants[0]
                if (count($applicants) === 1) {
                    $ai = 0;
                    $idx = 1;
                } else {
                    $stats['no_unit_key']++;
                    $hint[] = "doc #{$d['id']} 「{$docName}」unit_key='{$docUnitKey}'，无法定位到具体申请人";
                    continue;
                }
            } else {
                $ai = $idx - 1;
                if (!isset($applicants[$ai])) {
                    $stats['idx_overflow']++;
                    $hint[] = "doc #{$d['id']} 「{$docName}」unit_key={$idx} 超出申请人列表 (共 " . count($applicants) . " 位)";
                    continue;
                }
            }
        }

        // 同一 applicant 已填好，跳过后续护照 OCR 节省费用（force=true 时不跳，重传场景需要覆盖）
        if (!$force && isset($filledApplicantIdx[$ai])) {
            $stats['already_filled']++;
            continue;
        }

        $bin = readFileBinaryByPath($pdo, (string)$d['file_path']);
        if (!$bin) {
            // 文件读取失败先攒着，最终若该申请人仍未填上才暴露
            $perApplicantErrors[$ai][] = "doc «{$docName}»：文件读取失败 (path={$d['file_path']})";
            continue;
        }
        $ocrCtx = [
            'doc_id' => (int)$d['id'],
            'doc_name' => $docName,
            'file_path' => (string)$d['file_path'],
            'task_id' => $taskId,
            'opp_id' => (int)$row['opportunity_id'],
            'trigger' => 'sync',
        ];
        $ocr = openaiRecognizePassport($pdo, $bin, $ocrCtx);
        if (!$ocr['ok']) {
            $perApplicantErrors[$ai][] = "doc «{$docName}»：" . ($ocr['error'] ?? 'OCR 失败');
            continue;
        }
        $data = $ocr['data'] ?? [];
        if (empty($data['passport_number'])) {
            $perApplicantErrors[$ai][] = "doc «{$docName}»：未抽出护照号";
            continue;
        }
        $applicants[$ai]['name_zh'] = (string)($data['name_zh'] ?? ($applicants[$ai]['name_zh'] ?? ''));
        $applicants[$ai]['name_pinyin'] = (string)($data['name_pinyin'] ?? ($applicants[$ai]['name_pinyin'] ?? ''));
        $applicants[$ai]['passport'] = (string)$data['passport_number'];
        $applicants[$ai]['name'] = $applicants[$ai]['name_zh'] !== ''
            ? $applicants[$ai]['name_zh']
            : $applicants[$ai]['name_pinyin'];
        $updated++;
        $filledApplicantIdx[$ai] = true;

        // 拆单兼容：刚刚把 doc.unit_key='' 的老数据归到 task.unit_key='1' 时，写回 unit_key 让下次精确命中
        if ($isSplitMode && (string)$d['unit_key'] === '' && $taskUnitKey === '1') {
            try {
                $pdo->prepare("UPDATE opportunity_documents SET unit_key=? WHERE id=?")
                    ->execute([$taskUnitKey, (int)$d['id']]);
            } catch (PDOException $e) {}
        }
    }

    // 把"最终未填上"的申请人的错误吐出来；已成功的 applicant 即便 ITAS 失败也不计为错误
    foreach ($perApplicantErrors as $ai => $errs) {
        if (isset($filledApplicantIdx[$ai])) continue;
        $idx = $isSplitMode ? (int)$taskUnitKey : ($ai + 1);
        foreach ($errs as $msg) {
            $errors[] = "申请人 #{$idx}：{$msg}";
        }
    }

    // 兜底：拆单任务 + 精确匹配 0 命中 + 有 unit_key='' 的孤儿护照
    // 策略：把所有"护照"类客户资料按 id 升序排列；第 N 份归到 unit_key='N' 那个任务
    // OCR 成功后顺便把 doc.unit_key 写回 'N'，下次直接精确命中
    $autoClaimed = 0;
    if ($isSplitMode && $updated === 0 && $stats['unit_mismatch'] > 0) {
        $allPassports = [];
        foreach ($docs as $d) {
            $n = (string)($d['doc_name'] ?? '');
            if (!$isPassportName($n)) continue;
            $dQi = (int)($d['quotation_item_id'] ?? 0);
            if ($sameProductQiCount > 1 && $dQi !== 0 && $quotationItemId > 0 && $dQi !== $quotationItemId) continue;
            $allPassports[] = $d;
        }
        usort($allPassports, fn($a, $b) => (int)$a['id'] - (int)$b['id']);
        $idx = (int)$taskUnitKey;
        $candidate = $allPassports[$idx - 1] ?? null;
        if ($candidate) {
            $hint[] = "兜底：按 ITAS/护照 + id 顺序把第 {$idx} 份资料（doc #{$candidate['id']} 「{$candidate['doc_name']}」 unit_key='" . ($candidate['unit_key'] ?? '') . "'）归到本任务";
            $bin = readFileBinaryByPath($pdo, (string)$candidate['file_path']);
            if (!$bin) {
                $errors[] = "兜底失败：doc #{$candidate['id']} 文件读取失败";
            } else {
                $fallbackCtx = [
                    'doc_id' => (int)$candidate['id'],
                    'doc_name' => (string)$candidate['doc_name'],
                    'file_path' => (string)$candidate['file_path'],
                    'task_id' => $taskId,
                    'opp_id' => (int)$row['opportunity_id'],
                    'trigger' => 'sync_fallback',
                ];
                $ocr = openaiRecognizePassport($pdo, $bin, $fallbackCtx);
                if (!$ocr['ok']) {
                    $errors[] = '兜底 OCR 失败：' . ($ocr['error'] ?? '未知');
                } else {
                    $data = $ocr['data'] ?? [];
                    if (!empty($data['passport_number'])) {
                        $applicants[0]['name_zh'] = (string)($data['name_zh'] ?? '');
                        $applicants[0]['name_pinyin'] = (string)($data['name_pinyin'] ?? '');
                        $applicants[0]['passport'] = (string)$data['passport_number'];
                        $applicants[0]['name'] = $applicants[0]['name_zh'] !== ''
                            ? $applicants[0]['name_zh']
                            : $applicants[0]['name_pinyin'];
                        $updated++;
                        $autoClaimed = 1;
                        // 把 doc.unit_key 写回，下次精确命中无需走兜底
                        try {
                            $pdo->prepare("UPDATE opportunity_documents SET unit_key = ? WHERE id = ?")
                                ->execute([$taskUnitKey, (int)$candidate['id']]);
                        } catch (PDOException $e) {
                            $errors[] = '兜底 unit_key 回写失败: ' . $e->getMessage();
                        }
                    } else {
                        $errors[] = '兜底 OCR 未抽出护照号';
                    }
                }
            }
        } else {
            $hint[] = "兜底：商机内护照文件总数 " . count($allPassports) . "，不足 {$idx} 份，无法分配给申请人 #{$idx}";
        }
    }
    $stats['auto_claimed'] = $autoClaimed;

    // 拆单任务（unit_key 设了）+ 申请人 #1 有姓名信息 → 同步把任务标题刷成含姓名格式
    $serviceName = null;
    if ($isSplitMode && !empty($applicants[0]) && (
        !empty($applicants[0]['name_zh']) || !empty($applicants[0]['name_pinyin'])
    )) {
        $cur = $pdo->prepare("SELECT service_name FROM delivery_tasks WHERE id=?");
        $cur->execute([$taskId]);
        $base = stripTaskApplicantSuffix((string)($cur->fetchColumn() ?: ''));
        $serviceName = taskServiceNameWithApplicant($base, $taskUnitKey, $applicants[0]);
    }
    if ($serviceName !== null) {
        $pdo->prepare("UPDATE delivery_tasks SET applicants = ?, service_name = ?, updated_at = (datetime('now','+7 hours')) WHERE id = ?")
            ->execute([json_encode($applicants, JSON_UNESCAPED_UNICODE), $serviceName, $taskId]);
    } else {
        $pdo->prepare("UPDATE delivery_tasks SET applicants = ?, updated_at = (datetime('now','+7 hours')) WHERE id = ?")
            ->execute([json_encode($applicants, JSON_UNESCAPED_UNICODE), $taskId]);
    }

    jsonResponse([
        'success'  => true,
        'updated'  => $updated,
        'total'    => count($applicants),
        'errors'   => $errors,
        'stats'    => $stats,
        'hint'     => $hint,
        'applicants' => $applicants,
    ]);
}

function handleUploadApplicantFile($pdo) {
    $userId = verifyToken();
    $taskId = (int)($_POST['task_id'] ?? 0);
    $idx = (int)($_POST['idx'] ?? 0);
    $kind = trim((string)($_POST['kind'] ?? ''));
    if (!$taskId || $idx <= 0 || $kind === '') jsonResponse(['success' => false, 'errorMessage' => 'task_id / idx / kind required'], 400);
    if (empty($_FILES['file'])) jsonResponse(['success' => false, 'errorMessage' => 'No file'], 400);

    $t = $pdo->prepare("SELECT assigned_to, applicants, delivery_files, opportunity_id FROM delivery_tasks WHERE id = ?");
    $t->execute([$taskId]);
    $row = $t->fetch();
    if (!$row) jsonResponse(['success' => false, 'errorMessage' => 'Task not found'], 404);
    if (!canEditDeliveryTask($pdo, $userId, (int)$row['assigned_to'])) jsonResponse(['success' => false, 'errorMessage' => 'forbidden'], 403);

    $file = $_FILES['file'];
    if ($file['error'] !== UPLOAD_ERR_OK) jsonResponse(['success' => false, 'errorMessage' => 'Upload error'], 400);
    $maxSize = 30 * 1024 * 1024;
    if ($file['size'] > $maxSize) jsonResponse(['success' => false, 'errorMessage' => '文件超过 30MB'], 400);
    $ext = strtolower(pathinfo($file['name'], PATHINFO_EXTENSION));
    $allowed = ['jpg','jpeg','png','gif','webp','pdf','doc','docx','xls','xlsx','zip','rar','heic'];
    if (!in_array($ext, $allowed, true)) jsonResponse(['success' => false, 'errorMessage' => '不支持的文件类型'], 400);

    require_once __DIR__ . '/../includes/oss.php';
    try {
        $up = uploadAttachment($pdo, $file['tmp_name'], basename($file['name']), 'delivery', (string)(int)$row['opportunity_id']);
        $relative = $up['path'];
    } catch (Exception $e) {
        jsonResponse(['success' => false, 'errorMessage' => 'Failed: ' . $e->getMessage()], 500);
    }

    // 更新对应申请人的 files[kind]
    $applicants = normalizeApplicants(json_decode($row['applicants'] ?: '[]', true) ?: []);
    $hit = false;
    foreach ($applicants as &$a) {
        if ((int)$a['idx'] === $idx) {
            $a['files'][$kind] = [
                'path' => $relative,
                'name' => basename($file['name']),
                'size' => (int)$file['size'],
                'uploaded_at' => date('Y-m-d H:i:s'),
                'uploaded_by' => $userId,
            ];
            $hit = true;
            break;
        }
    }
    unset($a);
    if (!$hit) jsonResponse(['success' => false, 'errorMessage' => '申请人 idx 不存在'], 404);

    $pdo->prepare("UPDATE delivery_tasks SET applicants=?, updated_at=(datetime('now','+7 hours')) WHERE id=?")
        ->execute([json_encode($applicants, JSON_UNESCAPED_UNICODE), $taskId]);

    // 资料变更日志
    try {
        logDocChange($pdo, [
            'opportunity_id' => (int)$row['opportunity_id'],
            'delivery_task_id' => $taskId,
            'applicant_idx' => $idx,
            'scope' => 'applicant_file',
            'doc_name' => $kind,
            'action' => 'upload',
            'file_name' => basename($file['name']),
            'file_path' => $relative,
            'user_id' => $userId,
            'user_name' => (string)getCurrentUserName($pdo),
        ]);
    } catch (Throwable $e) {}

    jsonResponse(['success' => true, 'applicants' => $applicants]);
}

function handleDeleteApplicantFile($pdo, $input) {
    $userId = verifyToken();
    $taskId = (int)($input['task_id'] ?? 0);
    $idx = (int)($input['idx'] ?? 0);
    $kind = trim((string)($input['kind'] ?? ''));
    if (!$taskId || $idx <= 0 || $kind === '') jsonResponse(['success' => false, 'errorMessage' => 'task_id / idx / kind required'], 400);

    $t = $pdo->prepare("SELECT assigned_to, applicants, opportunity_id FROM delivery_tasks WHERE id = ?");
    $t->execute([$taskId]);
    $row = $t->fetch();
    if (!$row) jsonResponse(['success' => false, 'errorMessage' => 'Task not found'], 404);
    if (!canEditDeliveryTask($pdo, $userId, (int)$row['assigned_to'])) jsonResponse(['success' => false, 'errorMessage' => 'forbidden'], 403);

    $applicants = normalizeApplicants(json_decode($row['applicants'] ?: '[]', true) ?: []);
    $deletedMeta = null;
    foreach ($applicants as &$a) {
        if ((int)$a['idx'] === $idx) {
            $deletedMeta = $a['files'][$kind] ?? null;
            unset($a['files'][$kind]);
            break;
        }
    }
    unset($a);
    $pdo->prepare("UPDATE delivery_tasks SET applicants=?, updated_at=(datetime('now','+7 hours')) WHERE id=?")
        ->execute([json_encode($applicants, JSON_UNESCAPED_UNICODE), $taskId]);

    if ($deletedMeta) {
        try {
            logDocChange($pdo, [
                'opportunity_id' => (int)$row['opportunity_id'],
                'delivery_task_id' => $taskId,
                'applicant_idx' => $idx,
                'scope' => 'applicant_file',
                'doc_name' => $kind,
                'action' => 'delete',
                'file_name' => (string)($deletedMeta['name'] ?? ''),
                'file_path' => (string)($deletedMeta['path'] ?? ''),
                'user_id' => $userId,
                'user_name' => (string)getCurrentUserName($pdo),
            ]);
        } catch (Throwable $e) {}
    }
    jsonResponse(['success' => true, 'applicants' => $applicants]);
}

// ==================== OPPORTUNITY STAGE ====================

function handleUpdateOpportunityStage($pdo, $input) {
    $id = $input['id'] ?? 0;
    $stage = $input['stage'] ?? '';
    if (!$id) {
        jsonResponse(['success' => false, 'errorMessage' => 'ID is required'], 400);
    }
    $validStages = ['quotation', 'contract', 'invoice', 'payment', 'completed'];
    if (!in_array($stage, $validStages)) {
        jsonResponse(['success' => false, 'errorMessage' => 'Invalid stage. Must be one of: ' . implode(', ', $validStages)], 400);
    }
    // 读取旧 stage 用于判断是否真的推进到关键阶段
    $oldRow = $pdo->prepare("SELECT stage, name, owner FROM opportunities WHERE id=?");
    $oldRow->execute([$id]);
    $oldOpp = $oldRow->fetch();
    $stmt = $pdo->prepare("UPDATE opportunities SET stage=?, updated_at=(datetime('now','+7 hours')) WHERE id=?");
    $stmt->execute([$stage, $id]);

    // 关键阶段推进：通知交付中控 + 商机所有者销售
    if ($oldOpp && $oldOpp['stage'] !== $stage && in_array($stage, ['contract', 'payment'], true)) {
        $oppName = $oldOpp['name'] ?? '';
        $ownerName = $oldOpp['owner'] ?? '';
        $tplK = $stage === 'contract' ? 'opportunity_stage_advanced_contract' : 'opportunity_stage_advanced_payment';
        $params = ['oppName' => $oppName, 'owner' => $ownerName];
        $link = '/opportunities?oppId=' . (int)$id;
        notifyByRoles($pdo, ['dispatcher'], 'opportunity_stage_advanced',
            '', '', $link, 'opportunity', (int)$id, 0, $tplK, $params);
        try {
            $ownerUid = 0;
            $oid = $pdo->prepare("SELECT owner_id FROM opportunities WHERE id=?");
            $oid->execute([(int)$id]);
            $ownerUid = (int)($oid->fetchColumn() ?: 0);
            if ($ownerUid <= 0 && $ownerName !== '') {
                $u = $pdo->prepare("SELECT id FROM users WHERE name=? AND status='active' LIMIT 1");
                $u->execute([$ownerName]);
                $ownerUid = (int)($u->fetchColumn() ?: 0);
            }
            if ($ownerUid > 0) {
                createNotification($pdo, $ownerUid, 'opportunity_stage_advanced',
                    '', '', $link, 'opportunity', (int)$id, $tplK, $params);
            }
        } catch (Exception $e) { error_log('owner notify failed: ' . $e->getMessage()); }
    }

    jsonResponse(['success' => true]);
}

// ==================== OPPORTUNITY FILES ====================

function handleUploadFile($pdo, $input) {
    if (empty($_FILES['file'])) {
        jsonResponse(['success' => false, 'errorMessage' => 'No file uploaded'], 400);
    }

    $opportunityId = $input['opportunity_id'] ?? 0;
    $fileType = $input['file_type'] ?? 'contract'; // contract, payment_proof
    $amount = $input['amount'] ?? 0;
    $notes = $input['notes'] ?? '';
    // 付款凭证可以绑定到具体 pending payment 行，0/NULL 表示未绑定（兼容历史散凭证）
    $paymentId = (int)($input['payment_id'] ?? 0);

    // [DEBUG] 进入 handleUploadFile 必写一条日志，记录 file_type 与请求参数，用于验证生产是否拉到新代码
    try {
        $uploader = (int)(function_exists('currentUserIdSafe') ? currentUserIdSafe() : 0);
        $ls = $pdo->prepare("INSERT INTO operation_logs (user_id, username, action, target_type, target_id, detail, ip, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, (datetime('now','+7 hours')))");
        $ls->execute([$uploader, '', 'uploadFile_debug', 'opportunity', (int)$opportunityId,
            json_encode([
                'file_type' => $fileType,
                'post_keys' => array_keys($_POST ?: []),
                'input_keys' => array_keys(is_array($input) ? $input : []),
                'file_name' => $_FILES['file']['name'] ?? '',
            ], JSON_UNESCAPED_UNICODE),
            $_SERVER['REMOTE_ADDR'] ?? '']);
    } catch (Exception $e) {}

    if (!$opportunityId) {
        jsonResponse(['success' => false, 'errorMessage' => 'opportunity_id is required'], 400);
    }

    // 合同 / 签约文件：交付后销售也可补传/换签，财务/销售/admin/dispatcher 都允许
    if ($fileType === 'contract') {
        $ctUid = verifyToken();
        if (!$ctUid) jsonResponse(['success' => false, 'errorMessage' => 'Unauthorized'], 401);
        $rs = $pdo->prepare("SELECT role FROM users WHERE id = ? LIMIT 1");
        $rs->execute([$ctUid]);
        $ctRole = (string)($rs->fetchColumn() ?: '');
        if (!in_array($ctRole, ['admin', 'dispatcher', 'finance_team', 'sales', 'sales_manager'], true)) {
            jsonResponse(['success' => false, 'errorMessage' => '仅财务 / 销售 / 管理员 / 中台可上传签约/合同文件'], 403);
        }
    }
    // 付款凭证：交付后业务上仍需补传（尾款门户下线后改为内部上传），
    // 财务 / 销售 / admin / dispatcher 都允许；其它角色拒
    elseif ($fileType === 'payment_proof') {
        $payUid = verifyToken();
        if (!$payUid) jsonResponse(['success' => false, 'errorMessage' => 'Unauthorized'], 401);
        $rs = $pdo->prepare("SELECT role FROM users WHERE id = ? LIMIT 1");
        $rs->execute([$payUid]);
        $payRole = (string)($rs->fetchColumn() ?: '');
        if (!in_array($payRole, ['admin', 'dispatcher', 'finance_team', 'sales', 'sales_manager'], true)) {
            jsonResponse(['success' => false, 'errorMessage' => '仅财务 / 销售 / 管理员 / 中台可上传付款凭证'], 403);
        }
    }

    $file = $_FILES['file'];
    if ($file['error'] !== UPLOAD_ERR_OK) {
        jsonResponse(['success' => false, 'errorMessage' => 'File upload error: ' . $file['error']], 400);
    }

    require_once __DIR__ . '/../includes/oss.php';
    $originalName = basename($file['name']);
    try {
        $up = uploadAttachment($pdo, $file['tmp_name'], $originalName, 'opportunities', (string)(int)$opportunityId);
        $relativePath = $up['path'];
    } catch (Exception $e) {
        jsonResponse(['success' => false, 'errorMessage' => 'Failed to save file: ' . $e->getMessage()], 500);
    }

    $uploader = (int)(function_exists('currentUserIdSafe') ? currentUserIdSafe() : 0);
    $stmt = $pdo->prepare("INSERT INTO opportunity_files (opportunity_id, file_type, file_name, file_path, amount, notes, payment_id, uploaded_by, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, (datetime('now','+7 hours')))");
    $stmt->execute([$opportunityId, $fileType, $originalName, $relativePath, $amount, $notes, $paymentId, $uploader]);

    $fileId = (int)$pdo->lastInsertId();

    // 资料变更日志（付款凭证）
    if ($fileType === 'payment_proof') {
        try {
            logDocChange($pdo, [
                'opportunity_id' => (int)$opportunityId,
                'scope' => 'payment_proof',
                'doc_name' => $paymentId ? ('收款 #' . $paymentId . ' 凭证') : '付款凭证',
                'action' => 'upload',
                'file_name' => $originalName,
                'file_path' => $relativePath,
                'user_id' => $uploader,
                'user_name' => (string)getCurrentUserName($pdo),
            ]);
        } catch (Throwable $e) {}
    }

    // 付款凭证上传：即时通知财务 + 该商机负责人的销售经理（由当前上传用户排除）
    if ($fileType === 'payment_proof') {
        $uploader = (int)(function_exists('currentUserIdSafe') ? currentUserIdSafe() : 0);

        // ★ 先无条件写一条"已进入 payment_proof 分支"的日志
        try {
            $ls = $pdo->prepare("INSERT INTO operation_logs (user_id, username, action, target_type, target_id, detail, ip, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, (datetime('now','+7 hours')))");
            $ls->execute([$uploader, '', 'payment_proof_branch_entered', 'opportunity', (int)$opportunityId,
                json_encode(['opp_id' => (int)$opportunityId, 'uploader' => $uploader], JSON_UNESCAPED_UNICODE),
                $_SERVER['REMOTE_ADDR'] ?? '']);
        } catch (Exception $e) { error_log('branch_entered log failed: ' . $e->getMessage()); }

        // 查候选收件人（每一段独立 try，避免一错全崩）
        $candidates = [];
        try {
            $cs = $pdo->prepare("SELECT id, username, role FROM users WHERE status='active' AND role='finance_team'");
            $cs->execute();
            $candidates = $cs->fetchAll() ?: [];
        } catch (Exception $e) { error_log('candidates scan failed: ' . $e->getMessage()); }

        // 查商机/客户/负责人（容忍查不到）
        $cust = ''; $ownerId = 0;
        try {
            $row = $pdo->prepare("SELECT o.owner_id, c.name AS customer_name FROM opportunities o LEFT JOIN customers c ON o.customer_id=c.id WHERE o.id=?");
            $row->execute([(int)$opportunityId]);
            $info = $row->fetch();
            if (is_array($info)) {
                $cust = (string)($info['customer_name'] ?? '');
                $ownerId = (int)($info['owner_id'] ?? 0);
            }
        } catch (Exception $e) { error_log('opportunity lookup failed: ' . $e->getMessage()); }

        try {
            $ls = $pdo->prepare("INSERT INTO operation_logs (user_id, username, action, target_type, target_id, detail, ip, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, (datetime('now','+7 hours')))");
            $ls->execute([$uploader, '', 'payment_proof_notify_start', 'opportunity', (int)$opportunityId,
                json_encode([
                    'opp_id' => (int)$opportunityId,
                    'customer' => $cust,
                    'owner_id' => $ownerId,
                    'candidates' => $candidates,
                ], JSON_UNESCAPED_UNICODE),
                $_SERVER['REMOTE_ADDR'] ?? '']);
        } catch (Exception $e) { error_log('notify_start log failed: ' . $e->getMessage()); }

        $hasAmt = ((float)$amount > 0);
        $hasCust = ($cust !== '');
        $tplK = $hasCust
            ? ($hasAmt ? 'payment_proof_uploaded_with_amount' : 'payment_proof_uploaded')
            : ($hasAmt ? 'payment_proof_uploaded_no_customer_with_amount' : 'payment_proof_uploaded_no_customer');
        $tplParams = ['customer' => $cust, 'amount' => $hasAmt ? number_format((float)$amount, 2) : ''];
        $link = '/opportunities?opportunity_id=' . (int)$opportunityId;

        $sent = 0;
        try {
            $sent = notifyByRoles($pdo, ['finance_team'], 'payment_proof_uploaded',
                '', '', $link, 'opportunity', (int)$opportunityId, $uploader, $tplK, $tplParams);
        } catch (Exception $e) { error_log('notifyByRoles failed: ' . $e->getMessage()); }
        error_log('[payment_proof] opp=' . (int)$opportunityId . ' uploader=' . $uploader . ' notified=' . $sent);

        try {
            $ls = $pdo->prepare("INSERT INTO operation_logs (user_id, username, action, target_type, target_id, detail, ip, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, (datetime('now','+7 hours')))");
            $ls->execute([$uploader, '', 'payment_proof_notify_done', 'opportunity', (int)$opportunityId,
                json_encode(['sent' => $sent, 'candidates_count' => count($candidates)], JSON_UNESCAPED_UNICODE),
                $_SERVER['REMOTE_ADDR'] ?? '']);
        } catch (Exception $e) { error_log('notify_done log failed: ' . $e->getMessage()); }

        // 2) 该商机所属销售团队的经理
        if ($ownerId > 0) {
            try {
                $mgr = $pdo->prepare("SELECT u2.id FROM users u1 JOIN sales_teams st ON st.id=u1.team_id JOIN users u2 ON u2.id=st.manager_id WHERE u1.id=? AND u2.status='active'");
                $mgr->execute([$ownerId]);
                $mid = (int)($mgr->fetchColumn() ?: 0);
                if ($mid && $mid !== $uploader) {
                    createNotification($pdo, $mid, 'payment_proof_uploaded',
                        '', '', $link, 'opportunity', (int)$opportunityId, $tplK, $tplParams);
                }
            } catch (Exception $e) { error_log('mgr notify failed: ' . $e->getMessage()); }
        }
    }

    jsonResponse([
        'success' => true,
        'data' => [
            'id' => $fileId,
            'opportunity_id' => (int)$opportunityId,
            'file_type' => $fileType,
            'file_name' => $originalName,
            'file_path' => $relativePath,
            'amount' => (float)$amount,
            'notes' => $notes,
        ],
    ]);
}

function handleUploadQrCode($pdo) {
    if (empty($_FILES['file'])) {
        jsonResponse(['success' => false, 'errorMessage' => 'No file uploaded'], 400);
    }

    $file = $_FILES['file'];
    if ($file['error'] !== UPLOAD_ERR_OK) {
        jsonResponse(['success' => false, 'errorMessage' => 'File upload error: ' . $file['error']], 400);
    }

    // Validate image type
    $allowedTypes = ['image/png', 'image/jpeg', 'image/gif', 'image/webp'];
    if (!in_array($file['type'], $allowedTypes)) {
        jsonResponse(['success' => false, 'errorMessage' => '仅支持 PNG/JPG/GIF/WEBP 图片格式'], 400);
    }

    require_once __DIR__ . '/../includes/oss.php';
    try {
        $up = uploadAttachment($pdo, $file['tmp_name'], basename($file['name']), 'qrcode', '');
        $relativePath = $up['path'];
    } catch (Exception $e) {
        jsonResponse(['success' => false, 'errorMessage' => 'Failed to save file: ' . $e->getMessage()], 500);
    }

    $url = '/api/handler.php?action=serveFile&path=' . urlencode($relativePath);

    jsonResponse([
        'success' => true,
        'data' => [
            'url' => $url,
            'path' => $relativePath,
        ],
    ]);
}

function handleServeFile($pdo) {
    $path = $_GET['path'] ?? '';
    if (!$path) {
        http_response_code(400);
        echo 'Missing path';
        exit;
    }

    // OSS 路径：走签名 URL 302 跳转
    if (strpos($path, 'oss://') === 0) {
        require_once __DIR__ . '/../includes/oss.php';
        ossStreamToClient($pdo, $path);
        exit;
    }

    // 本地文件：保持原逻辑
    $path = str_replace('..', '', $path);
    $fullPath = __DIR__ . '/../' . $path;

    if (!file_exists($fullPath)) {
        http_response_code(404);
        echo 'File not found';
        exit;
    }

    $extMap = [
        'png' => 'image/png', 'jpg' => 'image/jpeg', 'jpeg' => 'image/jpeg',
        'gif' => 'image/gif', 'webp' => 'image/webp', 'bmp' => 'image/bmp', 'svg' => 'image/svg+xml',
        'pdf' => 'application/pdf',
        'xls' => 'application/vnd.ms-excel',
        'xlsx' => 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        'doc' => 'application/msword',
        'docx' => 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
        'ppt' => 'application/vnd.ms-powerpoint',
        'pptx' => 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
        'csv' => 'text/csv', 'txt' => 'text/plain',
        'zip' => 'application/zip',
    ];
    $ext = strtolower(pathinfo($fullPath, PATHINFO_EXTENSION));
    $mime = $extMap[$ext] ?? 'application/octet-stream';
    $fname = basename($fullPath);
    // 图片/PDF 直接内联；其他类型触发下载，保留原始文件名
    $disp = in_array($ext, ['png','jpg','jpeg','gif','webp','bmp','svg','pdf'], true) ? 'inline' : 'attachment';
    header('Content-Type: ' . $mime);
    header('Content-Length: ' . filesize($fullPath));
    header('Content-Disposition: ' . $disp . '; filename="' . addslashes($fname) . '"; filename*=UTF-8\'\'' . rawurlencode($fname));
    header('Cache-Control: public, max-age=86400');
    readfile($fullPath);
    exit;
}

function handleGetOpportunityFiles($pdo) {
    $opportunityId = $_GET['opportunity_id'] ?? 0;
    if (!$opportunityId) {
        jsonResponse(['success' => false, 'errorMessage' => 'opportunity_id is required'], 400);
    }

    $where = "WHERE opportunity_id = ?";
    $params = [$opportunityId];

    if (!empty($_GET['file_type'])) {
        $where .= " AND file_type = ?";
        $params[] = $_GET['file_type'];
    }

    $stmt = $pdo->prepare("SELECT * FROM opportunity_files $where ORDER BY created_at DESC");
    $stmt->execute($params);
    $data = $stmt->fetchAll();

    jsonResponse(['success' => true, 'data' => $data]);
}

function handleDeleteOpportunityFile($pdo, $input) {
    $id = $input['id'] ?? 0;
    if (!$id) {
        jsonResponse(['success' => false, 'errorMessage' => 'ID is required'], 400);
    }

    // Get file info first
    $stmt = $pdo->prepare("SELECT * FROM opportunity_files WHERE id = ?");
    $stmt->execute([$id]);
    $file = $stmt->fetch();

    if (!$file) {
        jsonResponse(['success' => false, 'errorMessage' => 'File not found'], 404);
    }

    // 仅 contract / payment_proof 受交付锁；其他类型（schema 用的 portal 上传等）不在此守卫范围
    $fileType = (string)($file['file_type'] ?? '');
    if (in_array($fileType, ['contract', 'payment_proof'], true)) {
        // payment_proof 财务也能改（错传凭证后要更正，是正常工作流）
        if ($fileType === 'payment_proof') {
            $oppId2 = (int)$file['opportunity_id'];
            $statusChk = $pdo->prepare("SELECT status FROM opportunities WHERE id=? LIMIT 1");
            $statusChk->execute([$oppId2]);
            $oppStatus = (string)($statusChk->fetchColumn() ?: '');
            if ($oppStatus !== '' && $oppStatus !== 'developing') {
                $uid = verifyToken();
                $rs = $pdo->prepare("SELECT role FROM users WHERE id=? LIMIT 1");
                $rs->execute([$uid]);
                $role = (string)($rs->fetchColumn() ?: '');
                if (!in_array($role, ['admin', 'dispatcher', 'finance_team'], true)) {
                    jsonResponse(['success' => false, 'errorMessage' => '商机已进入交付阶段，仅管理员/中台/财务可修改付款凭证'], 403);
                }
            }
        } else {
            enforceOpportunityEditable($pdo, (int)$file['opportunity_id']);
        }
    }

    // Delete the actual file
    $filePath = __DIR__ . '/../' . $file['file_path'];
    if (file_exists($filePath)) {
        unlink($filePath);
    }

    // Delete the DB record
    $stmt = $pdo->prepare("DELETE FROM opportunity_files WHERE id = ?");
    $stmt->execute([$id]);

    // 资料变更日志（付款凭证删除）
    if ((string)($file['file_type'] ?? '') === 'payment_proof') {
        try {
            $uid = (int)(function_exists('currentUserIdSafe') ? currentUserIdSafe() : 0);
            $pid = (int)($file['payment_id'] ?? 0);
            logDocChange($pdo, [
                'opportunity_id' => (int)$file['opportunity_id'],
                'scope' => 'payment_proof',
                'doc_name' => $pid ? ('收款 #' . $pid . ' 凭证') : '付款凭证',
                'action' => 'delete',
                'file_name' => (string)($file['file_name'] ?? ''),
                'file_path' => (string)($file['file_path'] ?? ''),
                'user_id' => $uid,
                'user_name' => (string)getCurrentUserName($pdo),
            ]);
        } catch (Throwable $e) {}
    }

    jsonResponse(['success' => true]);
}

// ==================== CUSTOMER SOURCES ====================

function handleGetCustomerSources($pdo) {
    $stmt = $pdo->query("SELECT * FROM customer_sources ORDER BY sort_order ASC, id ASC");
    jsonResponse(['success' => true, 'data' => $stmt->fetchAll()]);
}

function handleSaveCustomerSource($pdo, $input) {
    $id = $input['id'] ?? 0;
    $inputType = $input['input_type'] ?? '';
    if ($inputType === 'none') $inputType = '';
    if ($id) {
        $stmt = $pdo->prepare("UPDATE customer_sources SET name = ?, code = ?, input_type = ?, sort_order = ?, status = ? WHERE id = ?");
        $stmt->execute([$input['name'] ?? '', $input['code'] ?? '', $inputType, $input['sort_order'] ?? 0, $input['status'] ?? 'active', $id]);
    } else {
        $stmt = $pdo->prepare("INSERT INTO customer_sources (name, code, input_type, sort_order, status) VALUES (?, ?, ?, ?, ?)");
        $stmt->execute([$input['name'] ?? '', $input['code'] ?? '', $inputType, $input['sort_order'] ?? 0, $input['status'] ?? 'active']);
        $id = (int)$pdo->lastInsertId();
    }
    jsonResponse(['success' => true, 'id' => $id]);
}

function handleDeleteCustomerSource($pdo, $input) {
    $id = $input['id'] ?? 0;
    if (!$id) { jsonResponse(['success' => false, 'errorMessage' => 'id is required'], 400); }
    $stmt = $pdo->prepare("DELETE FROM customer_sources WHERE id = ?");
    $stmt->execute([$id]);
    jsonResponse(['success' => true]);
}

// ==================== CHANNELS ====================

function handleGetChannels($pdo) {
    $current = max(1, (int)($_GET['current'] ?? 1));
    $pageSize = max(1, min(100, (int)($_GET['pageSize'] ?? 20)));
    $offset = ($current - 1) * $pageSize;

    $where = "WHERE 1=1";
    $params = [];

    if (!empty($_GET['name'])) {
        $where .= " AND (name LIKE ? OR channel_no LIKE ?)";
        $params[] = '%' . $_GET['name'] . '%';
        $params[] = '%' . $_GET['name'] . '%';
    }
    if (!empty($_GET['status'])) {
        $where .= " AND status = ?";
        $params[] = $_GET['status'];
    }

    $countStmt = $pdo->prepare("SELECT COUNT(*) FROM channels $where");
    $countStmt->execute($params);
    $total = (int)$countStmt->fetchColumn();

    $stmt = $pdo->prepare("SELECT * FROM channels $where ORDER BY id DESC LIMIT $pageSize OFFSET $offset");
    $stmt->execute($params);
    $data = $stmt->fetchAll();

    jsonResponse(['success' => true, 'data' => $data, 'total' => $total]);
}

function handleCreateChannel($pdo, $input) {
    $channelNo = 'CH-' . time();
    $stmt = $pdo->prepare("INSERT INTO channels (channel_no, name, settlement_cycle, contact_person, contact_phone, contact_email, status, notes, commission_ratio) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)");
    $stmt->execute([
        $channelNo,
        $input['name'] ?? '',
        $input['settlement_cycle'] ?? 'monthly',
        $input['contact_person'] ?? '',
        $input['contact_phone'] ?? '',
        $input['contact_email'] ?? '',
        $input['status'] ?? 'active',
        $input['notes'] ?? '',
        (float)($input['commission_ratio'] ?? 0),
    ]);
    jsonResponse(['success' => true, 'id' => (int)$pdo->lastInsertId()]);
}

function handleUpdateChannel($pdo, $input) {
    $id = $input['id'] ?? 0;
    if (!$id) {
        jsonResponse(['success' => false, 'errorMessage' => 'id is required'], 400);
    }
    $stmt = $pdo->prepare("UPDATE channels SET name = ?, settlement_cycle = ?, contact_person = ?, contact_phone = ?, contact_email = ?, status = ?, notes = ?, commission_ratio = ?, updated_at = (datetime('now','+7 hours')) WHERE id = ?");
    $stmt->execute([
        $input['name'] ?? '',
        $input['settlement_cycle'] ?? 'monthly',
        $input['contact_person'] ?? '',
        $input['contact_phone'] ?? '',
        $input['contact_email'] ?? '',
        $input['status'] ?? 'active',
        $input['notes'] ?? '',
        (float)($input['commission_ratio'] ?? 0),
        $id,
    ]);
    jsonResponse(['success' => true]);
}

function handleDeleteChannel($pdo, $input) {
    $id = $input['id'] ?? 0;
    if (!$id) {
        jsonResponse(['success' => false, 'errorMessage' => 'id is required'], 400);
    }
    $stmt = $pdo->prepare("DELETE FROM channels WHERE id = ?");
    $stmt->execute([$id]);
    jsonResponse(['success' => true]);
}

// 渠道下的所有客户 + 每个客户名下的商机数 + 商机列表
function handleGetChannelCustomers($pdo) {
    verifyToken();
    $channelId = (int)($_GET['channel_id'] ?? 0);
    if ($channelId <= 0) jsonResponse(['success' => false, 'errorMessage' => 'channel_id required'], 400);
    // 客户列表 + 商机数
    $sql = "SELECT c.id, c.name, c.short_name, c.group_name, c.contact_person, c.phone, c.created_at,
                   (SELECT COUNT(*) FROM opportunities o WHERE o.customer_id = c.id) AS opp_count
            FROM customers c
            WHERE c.channel_id = ?
            ORDER BY c.created_at DESC";
    $st = $pdo->prepare($sql);
    $st->execute([$channelId]);
    $customers = $st->fetchAll();
    // 一次性拉取所有商机，按 customer_id 分组
    $opps = [];
    if (!empty($customers)) {
        $ids = array_values(array_unique(array_map(fn($r) => (int)$r['id'], $customers)));
        $ph = implode(',', array_fill(0, count($ids), '?'));
        $os = $pdo->prepare("SELECT id, customer_id, name, status, total_amount, currency, owner, created_at
                             FROM opportunities WHERE customer_id IN ($ph) ORDER BY created_at DESC");
        $os->execute($ids);
        foreach ($os->fetchAll() as $o) {
            $opps[(int)$o['customer_id']][] = [
                'id' => (int)$o['id'], 'name' => (string)$o['name'], 'status' => (string)$o['status'],
                'total_amount' => (float)$o['total_amount'], 'currency' => (string)$o['currency'],
                'owner' => (string)$o['owner'], 'created_at' => (string)$o['created_at'],
            ];
        }
        foreach ($customers as &$c) {
            $c['opps'] = $opps[(int)$c['id']] ?? [];
        }
        unset($c);
    }
    jsonResponse(['success' => true, 'data' => $customers]);
}

// ==================== OPPORTUNITY DOCUMENTS ====================

function handleGetOpportunityDocuments($pdo) {
    $opportunityId = $_GET['opportunity_id'] ?? 0;
    if (!$opportunityId) {
        jsonResponse(['success' => false, 'errorMessage' => 'opportunity_id is required'], 400);
    }
    $stmt = $pdo->prepare("SELECT * FROM opportunity_documents WHERE opportunity_id = ? ORDER BY product_id, id");
    $stmt->execute([$opportunityId]);
    $docs = $stmt->fetchAll();

    // 附带：本商机所有交付任务的申请人文件（只读 mirror，供 办理资料 tab 展示 per_unit 签证类护照/eVISA/ITK/ITAS）
    $applicantTasks = [];
    try {
        $t = $pdo->prepare("SELECT id as task_id, product_id, unit_key, applicants FROM delivery_tasks WHERE opportunity_id = ? AND applicants IS NOT NULL AND applicants != '' AND applicants != '[]'");
        $t->execute([$opportunityId]);
        foreach ($t->fetchAll() as $r) {
            $list = normalizeApplicants(json_decode((string)($r['applicants'] ?? '[]'), true) ?: []);
            if (empty($list)) continue;
            $applicantTasks[] = [
                'task_id' => (int)$r['task_id'],
                'product_id' => (int)$r['product_id'],
                'unit_key' => (string)($r['unit_key'] ?? ''),
                'applicants' => $list,
            ];
        }
    } catch (Throwable $e) {}

    jsonResponse(['success' => true, 'data' => $docs, 'applicant_tasks' => $applicantTasks]);
}

// ==================== KBLI 字典 ====================
// 数据源优先级：本地 SQLite kbli_cache → OSS / 第三方 API → 兜底 config/kbli/kbli.json
// 缓存 TTL 7 天，命中即返回。中文翻译优先用缓存里的 title_zh，没有则按需翻译

function loadKbliJsonFallback(): array {
    static $cache = null;
    if ($cache !== null) return $cache;
    $path = __DIR__ . '/../config/kbli/kbli.json';
    if (!is_file($path)) { $cache = []; return $cache; }
    $raw = file_get_contents($path);
    $arr = json_decode($raw, true);
    $cache = is_array($arr) ? $arr : [];
    return $cache;
}

// 从 OSS autocomplete 拉单条 + 顺便返回响应里所有 5 条相邻码
// 失败返回 [null, []]；成功返回 [target_row, all_5_rows]
function fetchKbliFromOSSWithNeighbors(string $code): array {
    if (!preg_match('/^\d{5}$/', $code)) return [null, []];

    $url = 'https://gw.oss.go.id/v2/portal/autocomplete?' . http_build_query([
        'kategori' => 'kbli', 'search' => $code, 'lang' => 'id', 'localization' => 'id',
    ]);
    $ch = curl_init($url);
    curl_setopt_array($ch, [
        CURLOPT_RETURNTRANSFER => true,
        CURLOPT_TIMEOUT => 6,
        CURLOPT_CONNECTTIMEOUT => 3,
        CURLOPT_FOLLOWLOCATION => true,
        CURLOPT_HTTPHEADER => [
            'Accept: application/json',
            'User-Agent: Mozilla/5.0 (BantuCRM KBLI lookup)',
        ],
    ]);
    $body = curl_exec($ch);
    $httpCode = curl_getinfo($ch, CURLINFO_HTTP_CODE);
    curl_close($ch);
    if (!$body || $httpCode >= 400) return [null, []];
    $json = json_decode($body, true);
    if (!is_array($json)) return [null, []];

    $allRows = parseAllOssKbliRows($json);
    $target = null;
    foreach ($allRows as $r) {
        if ($r['code'] === $code) { $target = $r; break; }
    }
    return [$target, $allRows];
}

// 单条 wrapper，保留向后兼容
function fetchKbliFromOSS(string $code): ?array {
    [$target] = fetchKbliFromOSSWithNeighbors($code);
    return $target;
}

// 把 OSS 一次响应里的所有相邻码全部解出（用于批量缓存）
function parseAllOssKbliRows(array $json): array {
    $list = $json['data'] ?? $json['result'] ?? $json['hits'] ?? $json;
    if (!is_array($list)) return [];
    $out = [];
    foreach ($list as $row) {
        $code = ''; $title = ''; $description = ''; $riskRaw = '';
        if (is_string($row)) {
            if (preg_match('/^(\d{2,5})\b\s*[-–]\s*(.+)$/u', $row, $m)) { $code = $m[1]; $title = trim($m[2]); }
        } elseif (is_array($row)) {
            $code = (string)($row['kbli'] ?? $row['code'] ?? $row['kode'] ?? $row['value'] ?? '');
            $title = (string)($row['judul'] ?? $row['title'] ?? $row['nama'] ?? $row['name'] ?? '');
            if (($code === '' || $title === '') && isset($row['label'])) {
                if (preg_match('/^(\d{2,5})\b\s*[-–]\s*(.+)$/u', (string)$row['label'], $m)) {
                    if ($code === '') $code = $m[1];
                    if ($title === '') $title = trim($m[2]);
                }
            }
            $description = (string)($row['deskripsi'] ?? $row['description'] ?? '');
            $riskRaw = (string)($row['skala_resiko'] ?? $row['risk_level'] ?? $row['tingkat_resiko'] ?? '');
        }
        // 接受 2-5 位（OSS 会返回类别 / 子类别码作为提示，5 位才是 leaf 详细码）
        if (!preg_match('/^\d{2,5}$/', $code)) continue;
        $out[] = [
            'code' => $code, 'title' => $title, 'description' => $description,
            'risk_level' => normalizeRiskLevel($riskRaw), 'source' => 'oss',
            'is_category' => strlen($code) < 5,
        ];
    }
    return $out;
}

// 把 OSS 各种响应结构里抽出指定 code 的字段
// 兼容三种格式：
//   1. autocomplete 字符串数组：data=["46442 - Title...", "46642 - ..."]
//   2. autocomplete 对象数组：data=[{value, label}, ...]
//   3. 完整记录数组：data=[{kbli, judul, deskripsi, skala_resiko}, ...]
function parseOssKbliRow(array $json, string $wantCode): ?array {
    $list = $json['data'] ?? $json['result'] ?? $json['hits'] ?? $json;
    if (!is_array($list)) return null;
    foreach ($list as $row) {
        $rowCode = '';
        $title = '';
        $description = '';
        $riskRaw = '';

        // 字符串形态："46442 - Title..."
        if (is_string($row)) {
            if (preg_match('/^(\d{2,5})\b\s*[-–]\s*(.+)$/u', $row, $m)) {
                $rowCode = $m[1];
                $title = trim($m[2]);
            }
        }
        // 对象形态
        elseif (is_array($row)) {
            $rowCode = (string)($row['kbli'] ?? $row['code'] ?? $row['kode'] ?? $row['value'] ?? '');
            $title = (string)($row['judul'] ?? $row['title'] ?? $row['nama'] ?? $row['name'] ?? '');
            // label 兜底
            if (($rowCode === '' || $title === '') && isset($row['label'])) {
                if (preg_match('/^(\d{2,5})\b\s*[-–]\s*(.+)$/u', (string)$row['label'], $m)) {
                    if ($rowCode === '') $rowCode = $m[1];
                    if ($title === '') $title = trim($m[2]);
                }
            }
            $description = (string)($row['deskripsi'] ?? $row['description'] ?? '');
            $riskRaw = (string)($row['skala_resiko'] ?? $row['risk_level'] ?? $row['tingkat_resiko'] ?? '');
        }

        if ($rowCode !== $wantCode) continue;

        return [
            'code' => $wantCode,
            'title' => $title,
            'description' => $description,
            'risk_level' => normalizeRiskLevel($riskRaw),
            'source' => 'oss',
        ];
    }
    return null;
}

// normalizeRiskLevel 已移到 includes/kbli_helpers.php（与 sync_kbli.php 共用）

// Azure Translator 凭据（KBLI title 翻译的兜底渠道）
function kbliAzureCreds($pdo): array {
    $apiKey = ''; $region = '';
    try {
        $s = $pdo->prepare("SELECT setting_key, setting_value FROM system_settings WHERE setting_key IN ('azure_translator_key','azure_translator_region')");
        $s->execute();
        require_once __DIR__ . '/../includes/oss.php';
        foreach ($s->fetchAll() as $r) {
            $k = $r['setting_key']; $v = (string)($r['setting_value'] ?? '');
            if ($v === '') continue;
            if ($k === 'azure_translator_key') {
                $apiKey = function_exists('decryptSecret') ? (@decryptSecret($v) ?: $v) : $v;
            } elseif ($k === 'azure_translator_region') {
                $region = trim($v);
            }
        }
    } catch (Exception $e) {}
    return [$apiKey, $region];
}

// 批量把印尼文 KBLI title 翻成中文：translations 缓存 → OpenAI（带行业上下文，质量好）→ Azure 兜底
// 返回 [印尼文 => 中文]；新翻译会写入 translations 缓存
function kbliTranslateBatch($pdo, array $titles): array {
    $titles = array_values(array_unique(array_filter(
        array_map(fn($t) => trim((string)$t), $titles),
        fn($t) => $t !== ''
    )));
    if (empty($titles)) return [];

    $out = [];
    // ① translations 缓存
    try {
        $ph = implode(',', array_fill(0, count($titles), '?'));
        $sel = $pdo->prepare("SELECT source_text, translated FROM translations WHERE target_lang='zh' AND source_text IN ($ph)");
        $sel->execute($titles);
        foreach ($sel->fetchAll() as $r) {
            if ((string)$r['translated'] !== '') $out[(string)$r['source_text']] = (string)$r['translated'];
        }
    } catch (PDOException $e) {}

    $todo = array_values(array_filter($titles, fn($t) => !isset($out[$t])));
    if (empty($todo)) return $out;

    // ② OpenAI 优先
    $fresh = [];
    require_once __DIR__ . '/../includes/openai_vision.php';
    if (function_exists('kbliTranslateViaOpenAI')) {
        $fresh = kbliTranslateViaOpenAI($pdo, $todo);
    }

    // ③ OpenAI 没覆盖到的，Azure 兜底
    $stillTodo = array_values(array_filter($todo, fn($t) => empty($fresh[$t])));
    if (!empty($stillTodo) && function_exists('callAzureTranslator')) {
        [$apiKey, $region] = kbliAzureCreds($pdo);
        if ($apiKey !== '') {
            try {
                // KBLI title 是印尼文，from='id' to='zh-Hans'
                $az = callAzureTranslator($stillTodo, 'zh', $apiKey, $region, 'id');
                foreach ($az as $src => $tgt) {
                    if ($tgt !== '' && $tgt !== $src) $fresh[$src] = $tgt;
                }
            } catch (Exception $e) {}
        }
    }

    // ④ 写 translations 缓存
    foreach ($fresh as $src => $tgt) {
        try {
            $pdo->prepare("INSERT OR REPLACE INTO translations (source_text, target_lang, translated, updated_at) VALUES (?, 'zh', ?, (datetime('now','+7 hours')))")
                ->execute([$src, $tgt]);
        } catch (PDOException $e) {}
        $out[$src] = $tgt;
    }
    return $out;
}

function translateKbliTitleToZh($pdo, string $title): string {
    if ($title === '') return '';
    $r = kbliTranslateBatch($pdo, [$title]);
    return $r[$title] ?? '';
}

// 写一条记录到 kbli_cache（若已存在则更新）
// upsertKbliCache 已移到 includes/kbli_helpers.php（与 sync_kbli.php / import_kbli_pdf.php 共用）

// 给一条 KBLI row 补 risk_detail + oss_detail_id（按需抓 OSS 详情页）。
// risk_level 同步成「默认规模」(Usaha Besar) 的值。返回补好的 row。
// 两个字段任一为空都会触发抓取，确保历史数据能渐进补全。
function ensureKbliRiskDetail($pdo, array $row): array {
    // 三项任一为空都触发抓取：risk_detail / oss_detail_id / description（OSS-only 老码常常缺描述）
    $needDesc = empty($row['description']);
    if (!empty($row['risk_detail']) && !empty($row['oss_detail_id']) && !$needDesc) return $row;
    $code = (string)($row['code'] ?? '');
    if (!preg_match('/^\d{5}$/', $code)) return $row;
    $result = fetchKbliRiskFromOSS($code);
    if (empty($result)) return $row;
    $scales = $result['scales'] ?? [];
    $ossId = (string)($result['oss_id'] ?? '');
    $ossDesc = (string)($result['description'] ?? '');
    if (!empty($scales)) {
        $row['risk_detail'] = json_encode($scales, JSON_UNESCAPED_UNICODE);
        $def = kbliPickDefaultScale($scales);
        if ($def && !empty($def['risk'])) $row['risk_level'] = $def['risk'];
    }
    if ($ossId !== '') $row['oss_detail_id'] = $ossId;
    // 描述只在原本为空时填，避免覆盖 2025 PDF 已写入的描述
    if ($needDesc && $ossDesc !== '') $row['description'] = $ossDesc;
    upsertKbliCache($pdo, $row);
    return $row;
}

// 查一条 KBLI：cache → OSS → JSON 兜底；返回时 title_zh 缺失则按需翻译
function lookupKbli($pdo, string $code): ?array {
    if (!preg_match('/^\d{5}$/', $code)) return null;
    $ttl = 7 * 86400; // kbli_cache 缓存 7 天
    // 1) cache
    try {
        $s = $pdo->prepare("SELECT * FROM kbli_cache WHERE code=? LIMIT 1");
        $s->execute([$code]);
        $row = $s->fetch();
        if ($row) {
            $age = time() - strtotime($row['fetched_at']);
            // 缺 risk_detail → 按需抓 OSS 详情页补（按经营规模分的风险等级+许可）
            $row = ensureKbliRiskDetail($pdo, (array)$row);
            // 已有中文 + 未过期 → 直接返回
            if ($row['title_zh'] !== '' && $age < $ttl) {
                return $row;
            }
            // 缺中文 → 翻译并写回，返回最新
            if ($row['title_zh'] === '' && $row['title'] !== '') {
                $zh = translateKbliTitleToZh($pdo, (string)$row['title']);
                if ($zh !== '') {
                    $row['title_zh'] = $zh;
                    upsertKbliCache($pdo, (array)$row);
                }
            }
            // TTL 过期但有数据 → 返回旧值，异步可考虑刷新（这里同步简化）
            if ($age >= $ttl) {
                $fresh = fetchKbliFromOSS($code);
                if ($fresh) {
                    $fresh['title_zh'] = $row['title_zh'] ?: translateKbliTitleToZh($pdo, $fresh['title']);
                    upsertKbliCache($pdo, $fresh);
                    return $fresh;
                }
            }
            return $row;
        }
    } catch (PDOException $e) {}

    // 2) OSS 实拉（一次请求拿目标码 + 4 个相邻码一起入库，不重复 curl）
    [$target, $allRows] = fetchKbliFromOSSWithNeighbors($code);
    if ($target) {
        // 目标码立即翻译并入库（用户当下要看的）
        $target['title_zh'] = translateKbliTitleToZh($pdo, $target['title']);
        upsertKbliCache($pdo, $target);
        // 相邻码先入库不翻译（避免连续 4 次 Azure 调用拖慢响应；下次用户搜到时按需翻）
        foreach ($allRows as $r) {
            if ($r['code'] === $code) continue;
            try {
                $exists = $pdo->prepare("SELECT 1 FROM kbli_cache WHERE code=?");
                $exists->execute([$r['code']]);
                if (!$exists->fetchColumn()) {
                    $r['title_zh'] = '';
                    upsertKbliCache($pdo, $r);
                }
            } catch (Exception $e) {}
        }
        $target = ensureKbliRiskDetail($pdo, $target);
        return $target;
    }

    // 3) JSON 兜底
    foreach (loadKbliJsonFallback() as $row) {
        if (($row['code'] ?? '') === $code) {
            $row['source'] = 'json_fallback';
            // 顺便写入 cache 以后免重读 JSON
            upsertKbliCache($pdo, $row);
            $row = ensureKbliRiskDetail($pdo, $row);
            return $row;
        }
    }

    return null;
}

function handleGetKbliEntry($pdo, $input) {
    $code = trim((string)($_GET['code'] ?? $input['code'] ?? ''));
    if (!preg_match('/^\d{5}$/', $code)) {
        jsonResponse(['success' => false, 'errorMessage' => 'code must be 5 digits'], 400);
    }
    $row = lookupKbli($pdo, $code);
    jsonResponse(['success' => true, 'data' => $row]);
}

function handleSearchKbli($pdo, $input) {
    $q = trim((string)($_GET['q'] ?? $input['q'] ?? ''));
    if ($q === '') jsonResponse(['success' => true, 'data' => []]);

    $hits = [];

    // ① 任意搜索都先查本地 cache + JSON（不需要联网，立刻返回）
    if (preg_match('/^\d{1,5}$/', $q)) {
        // 数字前缀
        try {
            $s = $pdo->prepare("SELECT * FROM kbli_cache WHERE code LIKE ? ORDER BY code LIMIT 30");
            $s->execute([$q . '%']);
            foreach ($s->fetchAll() as $r) {
                if (!findInList($hits, $r['code'])) $hits[] = $r;
            }
        } catch (PDOException $e) {}
        foreach (loadKbliJsonFallback() as $r) {
            $code = (string)($r['code'] ?? '');
            if (strpos($code, $q) === 0 && !findInList($hits, $code)) $hits[] = $r;
            if (count($hits) >= 30) break;
        }
    } else {
        // 文本搜索（中/印尼/英文）
        $needle = '%' . $q . '%';
        try {
            $s = $pdo->prepare("SELECT * FROM kbli_cache WHERE title LIKE ? OR title_zh LIKE ? OR description LIKE ? OR description_zh LIKE ? LIMIT 30");
            $s->execute([$needle, $needle, $needle, $needle]);
            foreach ($s->fetchAll() as $r) {
                if (!findInList($hits, $r['code'])) $hits[] = $r;
            }
        } catch (PDOException $e) {}
        $needleLower = mb_strtolower($q);
        foreach (loadKbliJsonFallback() as $r) {
            $title = mb_strtolower((string)($r['title'] ?? ''));
            $titleZh = mb_strtolower((string)($r['title_zh'] ?? ''));
            if (mb_strpos($title, $needleLower) !== false || mb_strpos($titleZh, $needleLower) !== false) {
                if (!findInList($hits, $r['code'] ?? '')) $hits[] = $r;
                if (count($hits) >= 30) break;
            }
        }
    }

    // ② 本地结果 < 5 条 → 调 OSS autocomplete 补充
    // OSS autocomplete 只认印尼文/编码：中文查询词必须先转成印尼文，否则会返回一堆不相关的码
    if (count($hits) < 5) {
        $ossTerm = $q;
        if (preg_match('/\p{Han}/u', $q)) {
            // 中文 → 印尼文检索词：先查 translations 缓存，没有再调 OpenAI 并缓存
            $ossTerm = '';
            try {
                $c = $pdo->prepare("SELECT translated FROM translations WHERE source_text=? AND target_lang='id' LIMIT 1");
                $c->execute([$q]);
                $ossTerm = (string)($c->fetchColumn() ?: '');
            } catch (PDOException $e) {}
            if ($ossTerm === '') {
                require_once __DIR__ . '/../includes/openai_vision.php';
                if (function_exists('kbliQueryToIndonesian')) {
                    $ossTerm = kbliQueryToIndonesian($pdo, $q);
                    if ($ossTerm !== '') {
                        try {
                            $pdo->prepare("INSERT OR REPLACE INTO translations (source_text, target_lang, translated, updated_at) VALUES (?, 'id', ?, (datetime('now','+7 hours')))")
                                ->execute([$q, $ossTerm]);
                        } catch (PDOException $e) {}
                    }
                }
            }
        }
        // 转不出印尼文检索词就不调 OSS（宁可结果少，也别返回脏数据）
        if ($ossTerm !== '') {
            $allRows = fetchKbliSearchOSS($ossTerm);
            foreach ($allRows as $r) {
                if (findInList($hits, $r['code'])) continue;
                // 只把 5 位 leaf 码入库；类别码只作为搜索提示返回给前端
                if (strlen($r['code']) === 5) {
                    try {
                        $r['title_zh'] = '';
                        upsertKbliCache($pdo, $r);
                    } catch (Exception $e) {}
                }
                $hits[] = $r;
            }
        }
    }

    // ③ 没中文的批量补翻译（OpenAI 一次请求翻完，不再逐条调 API）
    $needZh = [];
    foreach ($hits as $h) {
        if (empty($h['title_zh']) && !empty($h['title'])) $needZh[] = (string)$h['title'];
    }
    if (!empty($needZh)) {
        $zhMap = kbliTranslateBatch($pdo, $needZh);
        foreach ($hits as &$h) {
            if (empty($h['title_zh']) && !empty($zhMap[$h['title']])) {
                $h['title_zh'] = $zhMap[$h['title']];
                upsertKbliCache($pdo, (array)$h);
            }
        }
        unset($h);
    }

    // ④ 排序：KBLI 2020 优先（OSS 实际注册仍按 2020 校验），2025 排在后面
    // 同版本内保持原有相关性顺序（PHP 8 的 usort 稳定排序）
    usort($hits, function ($a, $b) {
        $a2025 = (($a['source'] ?? '') === 'bps_2025') ? 1 : 0;
        $b2025 = (($b['source'] ?? '') === 'bps_2025') ? 1 : 0;
        return $a2025 - $b2025;
    });

    jsonResponse(['success' => true, 'data' => $hits]);
}

// 用任意搜索词调 OSS autocomplete，返回解析后的所有码（最多 5 条）
function fetchKbliSearchOSS(string $q): array {
    if ($q === '') return [];
    $url = 'https://gw.oss.go.id/v2/portal/autocomplete?' . http_build_query([
        'kategori' => 'kbli', 'search' => $q, 'lang' => 'id', 'localization' => 'id',
    ]);
    $ch = curl_init($url);
    curl_setopt_array($ch, [
        CURLOPT_RETURNTRANSFER => true,
        CURLOPT_TIMEOUT => 5,
        CURLOPT_CONNECTTIMEOUT => 3,
        CURLOPT_FOLLOWLOCATION => true,
        CURLOPT_HTTPHEADER => [
            'Accept: application/json',
            'User-Agent: Mozilla/5.0 (BantuCRM KBLI search)',
        ],
    ]);
    $body = curl_exec($ch);
    $httpCode = curl_getinfo($ch, CURLINFO_HTTP_CODE);
    curl_close($ch);
    if (!$body || $httpCode >= 400) return [];
    $json = json_decode($body, true);
    if (!is_array($json)) return [];
    return parseAllOssKbliRows($json);
}

function findInList(array $list, string $code): bool {
    foreach ($list as $r) {
        if ((string)($r['code'] ?? '') === $code) return true;
    }
    return false;
}

// ==================== Document Schema (PT 公司注册等结构化表单) ====================

/**
 * 读 config/doc_schemas/{code}.json，code 由产品 document_schema_code 字段配
 * 不需要鉴权（schema 本身没有敏感数据），但 code 必须是合法标识符防路径穿透
 */
function handleGetDocSchema($pdo, $input) {
    $code = trim((string)($_GET['code'] ?? $input['code'] ?? ''));
    if ($code === '') jsonResponse(['success' => false, 'errorMessage' => 'code required'], 400);
    if (!preg_match('/^[a-z0-9_]+$/', $code)) {
        jsonResponse(['success' => false, 'errorMessage' => 'invalid code'], 400);
    }
    $path = __DIR__ . '/../config/doc_schemas/' . $code . '.json';
    if (!is_file($path)) {
        jsonResponse(['success' => false, 'errorMessage' => 'schema not found'], 404);
    }
    $raw = file_get_contents($path);
    $json = json_decode($raw, true);
    if (!is_array($json)) {
        jsonResponse(['success' => false, 'errorMessage' => 'schema json invalid'], 500);
    }
    jsonResponse(['success' => true, 'data' => $json]);
}

/**
 * 读取某商机+服务条目+申请单位的结构化表单数据
 * 入参：opportunity_id, quotation_item_id, unit_key (默认空串)
 */
// ========== Schema secret 字段加密 / 解密辅助 ==========
// 加载 schema 文件，遍历找到所有 type='secret' 字段路径
// 路径格式：[ ['phase_main', 'oss_account', 'password'], ... ]
// 注意：不支持嵌套在 list / subjects 内的 secret（业务上没需要）
function findSecretFieldPaths(string $schemaCode): array {
    if (!preg_match('/^[a-z0-9_]+$/', $schemaCode)) return [];
    $path = __DIR__ . '/../config/doc_schemas/' . $schemaCode . '.json';
    if (!is_file($path)) return [];
    $schema = json_decode((string)file_get_contents($path), true);
    if (!is_array($schema)) return [];
    $paths = [];
    foreach (($schema['phases'] ?? []) as $phase) {
        $phaseId = (string)($phase['id'] ?? '');
        if (!$phaseId) continue;
        foreach (($phase['sections'] ?? []) as $sec) {
            $secId = (string)($sec['id'] ?? '');
            if (!$secId) continue;
            foreach (($sec['fields'] ?? []) as $f) {
                if (($f['type'] ?? '') === 'secret') {
                    $paths[] = [$phaseId, $secId, (string)($f['key'] ?? '')];
                }
            }
        }
    }
    return $paths;
}

// 在 data 上按 paths 加密所有 secret 字段
function encryptSchemaSecrets(array $data, array $paths): array {
    require_once __DIR__ . '/../includes/oss.php';
    if (!function_exists('encryptSecret')) return $data;
    foreach ($paths as $p) {
        $cur = &$data;
        for ($i = 0; $i < count($p) - 1; $i++) {
            if (!isset($cur[$p[$i]]) || !is_array($cur[$p[$i]])) { $cur = null; break; }
            $cur = &$cur[$p[$i]];
        }
        if ($cur === null) continue;
        $key = $p[count($p) - 1];
        $val = $cur[$key] ?? '';
        if ($val === '' || $val === null) continue;
        // 已经加密过的（enc: 前缀）跳过；客户端传 '__SECRET_KEEP__' 表示不变
        if ($val === '__SECRET_KEEP__') {
            unset($cur[$key]);
            continue;
        }
        if (is_string($val) && strpos($val, 'enc:') === 0) continue;
        $cur[$key] = encryptSecret((string)$val);
    }
    return $data;
}

// 在 data 上按 paths 解密所有 secret 字段
function decryptSchemaSecrets(array $data, array $paths): array {
    require_once __DIR__ . '/../includes/oss.php';
    if (!function_exists('decryptSecret')) return $data;
    foreach ($paths as $p) {
        $cur = &$data;
        for ($i = 0; $i < count($p) - 1; $i++) {
            if (!isset($cur[$p[$i]]) || !is_array($cur[$p[$i]])) { $cur = null; break; }
            $cur = &$cur[$p[$i]];
        }
        if ($cur === null) continue;
        $key = $p[count($p) - 1];
        $val = $cur[$key] ?? '';
        if ($val === '' || !is_string($val)) continue;
        if (strpos($val, 'enc:') === 0) {
            $dec = @decryptSecret($val);
            if ($dec !== false) $cur[$key] = $dec;
        }
    }
    return $data;
}

// 把 data 上的 secret 字段替换为占位符（客户门户回读时用，避免泄露明文）
function maskSchemaSecrets(array $data, array $paths): array {
    foreach ($paths as $p) {
        $cur = &$data;
        for ($i = 0; $i < count($p) - 1; $i++) {
            if (!isset($cur[$p[$i]]) || !is_array($cur[$p[$i]])) { $cur = null; break; }
            $cur = &$cur[$p[$i]];
        }
        if ($cur === null) continue;
        $key = $p[count($p) - 1];
        $val = $cur[$key] ?? '';
        if ($val !== '' && $val !== null) $cur[$key] = '__SECRET_SET__';
    }
    return $data;
}

// 内部接口（商机/中控/交付）：可解密哪些角色看？admin/dispatcher/sales_manager/sales/finance_team/executor 都允许
function canSeeSecret(string $role): bool {
    return in_array($role, ['admin', 'dispatcher', 'sales_manager', 'sales', 'finance_team', 'executor', 'visa_executor', 'company_executor', 'tax_executor'], true);
}

function handleGetOpportunityFormData($pdo) {
    $userId = verifyToken();
    $oppId = (int)($_GET['opportunity_id'] ?? 0);
    $qiId  = (int)($_GET['quotation_item_id'] ?? 0);
    $unitKey = (string)($_GET['unit_key'] ?? '');
    if (!$oppId || !$qiId) {
        jsonResponse(['success' => false, 'errorMessage' => 'opportunity_id and quotation_item_id required'], 400);
    }
    $s = $pdo->prepare("SELECT * FROM opportunity_form_data WHERE opportunity_id=? AND quotation_item_id=? AND unit_key=? LIMIT 1");
    $s->execute([$oppId, $qiId, $unitKey]);
    $row = $s->fetch();
    if (!$row) {
        jsonResponse(['success' => true, 'data' => null]);
    }
    $data = json_decode((string)($row['data_json'] ?? '{}'), true) ?: [];
    if (is_array($data)) {
        // 内部用户按角色决定是否解密 secret
        $r = $pdo->prepare("SELECT role FROM users WHERE id=?");
        $r->execute([$userId]);
        $role = (string)($r->fetchColumn() ?: '');
        $secrets = findSecretFieldPaths((string)($row['schema_code'] ?? ''));
        if (!empty($secrets)) {
            $data = canSeeSecret($role) ? decryptSchemaSecrets($data, $secrets) : maskSchemaSecrets($data, $secrets);
        }
    }
    $row['data'] = is_array($data) ? $data : new stdClass();
    unset($row['data_json']);
    jsonResponse(['success' => true, 'data' => $row]);
}

/**
 * 保存结构化表单数据 (upsert)
 * 入参：opportunity_id, quotation_item_id, unit_key, schema_code, schema_version, data (object)
 */
function handleSaveOpportunityFormData($pdo, $input) {
    verifyToken();
    $oppId = (int)($input['opportunity_id'] ?? 0);
    enforceOpportunityEditable($pdo, $oppId, false, true);
    $qiId  = (int)($input['quotation_item_id'] ?? 0);
    $unitKey = (string)($input['unit_key'] ?? '');
    $schemaCode = trim((string)($input['schema_code'] ?? ''));
    $schemaVersion = trim((string)($input['schema_version'] ?? ''));
    $data = $input['data'] ?? null;
    if (!$oppId || !$qiId || $schemaCode === '') {
        jsonResponse(['success' => false, 'errorMessage' => 'opportunity_id / quotation_item_id / schema_code required'], 400);
    }
    if (!is_array($data) && !is_object($data)) $data = [];
    if (is_object($data)) $data = json_decode(json_encode($data), true);

    // secret 字段加密
    $secrets = findSecretFieldPaths($schemaCode);
    if (!empty($secrets)) {
        // 客户端如果传 '__SECRET_SET__' 占位符（之前 mask 给客户的），表示不变 → 从 data 移除避免覆盖
        // 客户端如果传明文新值 → 加密
        // 客户端如果传 '__SECRET_KEEP__'（同 SET 语义）→ 移除
        $data = encryptSchemaSecretsKeepIfPlaceholder($data, $secrets);
    }
    $dataJson = json_encode($data, JSON_UNESCAPED_UNICODE);

    try {
        $exists = $pdo->prepare("SELECT id, data_json FROM opportunity_form_data WHERE opportunity_id=? AND quotation_item_id=? AND unit_key=? LIMIT 1");
        $exists->execute([$oppId, $qiId, $unitKey]);
        $row = $exists->fetch();
        if ($row) {
            // 如果某些 secret 在新 data 里被故意删除（前端送了占位符），合并旧值不丢
            if (!empty($secrets)) {
                $oldData = json_decode((string)($row['data_json'] ?? '{}'), true) ?: [];
                $data = mergeSecretsFromOld($data, $oldData, $secrets);
                $dataJson = json_encode($data, JSON_UNESCAPED_UNICODE);
            }
            $pdo->prepare("UPDATE opportunity_form_data SET schema_code=?, schema_version=?, data_json=?, updated_at=(datetime('now','+7 hours')) WHERE id=?")
                ->execute([$schemaCode, $schemaVersion, $dataJson, (int)$row['id']]);
            jsonResponse(['success' => true, 'data' => ['id' => (int)$row['id']]]);
        } else {
            $pdo->prepare("INSERT INTO opportunity_form_data (opportunity_id, quotation_item_id, unit_key, schema_code, schema_version, data_json) VALUES (?, ?, ?, ?, ?, ?)")
                ->execute([$oppId, $qiId, $unitKey, $schemaCode, $schemaVersion, $dataJson]);
            jsonResponse(['success' => true, 'data' => ['id' => (int)$pdo->lastInsertId()]]);
        }
    } catch (PDOException $e) {
        jsonResponse(['success' => false, 'errorMessage' => 'save failed: ' . $e->getMessage()], 500);
    }
}

// 加密但占位符 '__SECRET_SET__' / '__SECRET_KEEP__' 表示不变 → 删除该字段，让 mergeSecretsFromOld 用旧值
function encryptSchemaSecretsKeepIfPlaceholder(array $data, array $paths): array {
    require_once __DIR__ . '/../includes/oss.php';
    foreach ($paths as $p) {
        $cur = &$data;
        for ($i = 0; $i < count($p) - 1; $i++) {
            if (!isset($cur[$p[$i]]) || !is_array($cur[$p[$i]])) { $cur = null; break; }
            $cur = &$cur[$p[$i]];
        }
        if ($cur === null) continue;
        $key = $p[count($p) - 1];
        $val = $cur[$key] ?? null;
        if ($val === null) continue;
        // 占位符 / 空串 → 删除该字段，等 mergeSecretsFromOld 用旧值（避免误清空）
        if ($val === '' || in_array($val, ['__SECRET_SET__', '__SECRET_KEEP__'], true)) {
            unset($cur[$key]);
            continue;
        }
        if (is_string($val) && strpos($val, 'enc:') === 0) continue;
        if (function_exists('encryptSecret')) {
            $cur[$key] = encryptSecret((string)$val);
        }
    }
    return $data;
}

// 把 oldData 里的 secret 字段补回 newData（仅当 newData 里没有该字段）
function mergeSecretsFromOld(array $newData, array $oldData, array $paths): array {
    foreach ($paths as $p) {
        $newCur = &$newData;
        $oldCur = $oldData;
        $oldVal = null;
        $exists = true;
        foreach ($p as $k) {
            if (is_array($oldCur) && isset($oldCur[$k])) {
                $oldCur = $oldCur[$k];
            } else { $exists = false; break; }
        }
        if ($exists) $oldVal = $oldCur;
        // 走到 newData 末尾前一级
        for ($i = 0; $i < count($p) - 1; $i++) {
            if (!isset($newCur[$p[$i]]) || !is_array($newCur[$p[$i]])) {
                $newCur[$p[$i]] = [];
            }
            $newCur = &$newCur[$p[$i]];
        }
        $key = $p[count($p) - 1];
        if (!array_key_exists($key, $newCur) && $oldVal !== null) {
            $newCur[$key] = $oldVal;
        }
    }
    return $newData;
}

function handleSaveOpportunityDocument($pdo, $input) {
    $callerUserId = function_exists('currentUserIdSafe') ? (int)currentUserIdSafe() : 0;
    $callerUserName = $callerUserId ? (string)getCurrentUserName($pdo) : '';
    $id = $input['id'] ?? 0;
    // 取 oppId 用于交付锁守卫
    $guardOppId = (int)($input['opportunity_id'] ?? 0);
    if (!$guardOppId && $id) {
        $s = $pdo->prepare("SELECT opportunity_id FROM opportunity_documents WHERE id=? LIMIT 1");
        $s->execute([$id]);
        $guardOppId = (int)($s->fetchColumn() ?: 0);
    }
    if ($guardOppId) enforceOpportunityEditable($pdo, $guardOppId, false, true);
    if ($id) {
        $stmt = $pdo->prepare("UPDATE opportunity_documents SET text_value = ?, file_path = ?, file_name = ?, status = ?, notes = ? WHERE id = ?");
        $stmt->execute([
            $input['text_value'] ?? '',
            $input['file_path'] ?? '',
            $input['file_name'] ?? '',
            $input['status'] ?? 'pending',
            $input['notes'] ?? '',
            $id,
        ]);
    } else {
        // 先按 (opp, product, doc_name, quotation_item_id, unit_key) 精准 upsert，避免
        // 同一产品多份或同报价多次选中时互相覆盖
        $oppId = (int)($input['opportunity_id'] ?? 0);
        $productId = (int)($input['product_id'] ?? 0);
        $docName = (string)($input['doc_name'] ?? '');
        $quotationItemId = (int)($input['quotation_item_id'] ?? 0);
        $unitKey = (string)($input['unit_key'] ?? '');
        $sel = $pdo->prepare("SELECT id FROM opportunity_documents
                               WHERE opportunity_id=? AND product_id=? AND doc_name=?
                                 AND COALESCE(quotation_item_id,0)=? AND COALESCE(unit_key,'')=?
                               LIMIT 1");
        $sel->execute([$oppId, $productId, $docName, $quotationItemId, $unitKey]);
        $ex = $sel->fetch();
        if ($ex) {
            $GLOBALS['__doc_upsert_hit'] = true;
            $pdo->prepare("UPDATE opportunity_documents SET doc_type=?, file_path=?, file_name=?, text_value=?, status=?, notes=? WHERE id=?")
                ->execute([
                    $input['doc_type'] ?? 'file',
                    $input['file_path'] ?? '',
                    $input['file_name'] ?? '',
                    $input['text_value'] ?? '',
                    $input['status'] ?? 'pending',
                    $input['notes'] ?? '',
                    (int)$ex['id'],
                ]);
            $id = (int)$ex['id'];
        } else {
            $stmt = $pdo->prepare("INSERT INTO opportunity_documents (opportunity_id, product_id, quotation_item_id, unit_key, doc_name, doc_type, file_path, file_name, text_value, status, notes, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, (datetime('now','+7 hours')))");
            $stmt->execute([
                $oppId,
                $productId,
                $quotationItemId,
                $unitKey,
                $docName,
                $input['doc_type'] ?? 'file',
                $input['file_path'] ?? '',
                $input['file_name'] ?? '',
                $input['text_value'] ?? '',
                $input['status'] ?? 'pending',
                $input['notes'] ?? '',
            ]);
            $id = (int)$pdo->lastInsertId();
        }
    }
    // 资料变更日志（仅文件类型记，文本/草稿不记噪音）
    try {
        if ((string)($input['doc_type'] ?? 'file') === 'file' && !empty($input['file_path'])) {
            // 重传判断：UPDATE 路径或 upsert 命中 = replace；INSERT 新增 = upload
            $isReplace = !empty($input['id']) || !empty($GLOBALS['__doc_upsert_hit']);
            // 取 doc 行的 oppId/docName/product/qi/unit，避免依赖 input
            $row = $pdo->prepare("SELECT opportunity_id, doc_name, product_id, quotation_item_id, unit_key FROM opportunity_documents WHERE id=? LIMIT 1");
            $row->execute([$id]);
            $r = $row->fetch();
            logDocChange($pdo, [
                'opportunity_id' => (int)($r['opportunity_id'] ?? $guardOppId),
                'product_id' => (int)($r['product_id'] ?? 0),
                'quotation_item_id' => (int)($r['quotation_item_id'] ?? 0),
                'unit_key' => (string)($r['unit_key'] ?? ''),
                'scope' => 'opportunity_doc',
                'doc_name' => (string)($r['doc_name'] ?? ($input['doc_name'] ?? '')),
                'action' => $isReplace ? 'replace' : 'upload',
                'file_name' => (string)($input['file_name'] ?? ''),
                'file_path' => (string)($input['file_path'] ?? ''),
                'user_id' => $callerUserId,
                'user_name' => $callerUserName,
            ]);
        }
    } catch (Throwable $e) { /* 日志失败不阻断 */ }
    jsonResponse(['success' => true, 'id' => $id]);
}

// 内部上传：admin / dispatcher / 销售 / 执行人 代客户上传客户资料到 opportunity_documents
// multipart body: opportunity_id, product_id, doc_name, file
function handleUploadOpportunityDocument($pdo) {
    $userId = verifyToken();
    if (empty($_FILES['file'])) jsonResponse(['success' => false, 'errorMessage' => '未收到文件'], 400);
    $oppId = (int)($_POST['opportunity_id'] ?? 0);
    $productId = (int)($_POST['product_id'] ?? 0);
    $docName = trim((string)($_POST['doc_name'] ?? ''));
    if (!$oppId || !$productId || $docName === '') jsonResponse(['success' => false, 'errorMessage' => 'opportunity_id / product_id / doc_name required'], 400);
    enforceOpportunityEditable($pdo, $oppId, false, true);

    $file = $_FILES['file'];
    if ($file['error'] !== UPLOAD_ERR_OK) jsonResponse(['success' => false, 'errorMessage' => 'Upload error: ' . $file['error']], 400);
    if ($file['size'] > 30 * 1024 * 1024) jsonResponse(['success' => false, 'errorMessage' => '文件超过 30MB'], 400);
    $origName = basename($file['name']);
    $ext = strtolower(pathinfo($origName, PATHINFO_EXTENSION));
    $allowed = ['jpg','jpeg','png','gif','bmp','webp','pdf','doc','docx','xls','xlsx','heic'];
    if (!in_array($ext, $allowed)) jsonResponse(['success' => false, 'errorMessage' => '不支持的文件类型'], 400);

    require_once __DIR__ . '/../includes/oss.php';
    try {
        $up = uploadAttachment($pdo, $file['tmp_name'], $origName, 'opportunities/portal', (string)$oppId);
        $relative = $up['path'];
    } catch (Exception $e) {
        jsonResponse(['success' => false, 'errorMessage' => '保存失败：' . $e->getMessage()], 500);
    }

    $quotationItemId = (int)($_POST['quotation_item_id'] ?? 0);
    $unitKey = (string)($_POST['unit_key'] ?? '');
    $sel = $pdo->prepare("SELECT id FROM opportunity_documents
                           WHERE opportunity_id=? AND product_id=? AND doc_name=?
                             AND COALESCE(quotation_item_id,0)=? AND COALESCE(unit_key,'')=?
                           LIMIT 1");
    $sel->execute([$oppId, $productId, $docName, $quotationItemId, $unitKey]);
    $ex = $sel->fetch();
    if ($ex) {
        $u = $pdo->prepare("UPDATE opportunity_documents SET doc_type='file', file_path=?, file_name=?, status='submitted', quotation_item_id=?, unit_key=? WHERE id=?");
        $u->execute([$relative, $origName, $quotationItemId, $unitKey, $ex['id']]);
        $docId = (int)$ex['id'];
    } else {
        $i = $pdo->prepare("INSERT INTO opportunity_documents (opportunity_id, product_id, quotation_item_id, unit_key, doc_name, doc_type, file_path, file_name, status) VALUES (?, ?, ?, ?, ?, 'file', ?, ?, 'submitted')");
        $i->execute([$oppId, $productId, $quotationItemId, $unitKey, $docName, $relative, $origName]);
        $docId = (int)$pdo->lastInsertId();
    }
    jsonResponse(['success' => true, 'id' => $docId, 'file_name' => $origName, 'file_path' => $relative]);
}

function handleDeleteOpportunityDocument($pdo, $input) {
    $callerUserId = function_exists('currentUserIdSafe') ? (int)currentUserIdSafe() : 0;
    $callerUserName = $callerUserId ? (string)getCurrentUserName($pdo) : '';
    $id = $input['id'] ?? 0;
    if (!$id) {
        jsonResponse(['success' => false, 'errorMessage' => 'id is required'], 400);
    }
    $s = $pdo->prepare("SELECT opportunity_id, doc_name, file_name, file_path, product_id, quotation_item_id, unit_key FROM opportunity_documents WHERE id=? LIMIT 1");
    $s->execute([$id]);
    $r = $s->fetch();
    $guardOppId = (int)($r['opportunity_id'] ?? 0);
    if ($guardOppId) enforceOpportunityEditable($pdo, $guardOppId, false, true);
    $stmt = $pdo->prepare("DELETE FROM opportunity_documents WHERE id = ?");
    $stmt->execute([$id]);
    if ($r && !empty($r['file_path'])) {
        try {
            logDocChange($pdo, [
                'opportunity_id' => $guardOppId,
                'product_id' => (int)($r['product_id'] ?? 0),
                'quotation_item_id' => (int)($r['quotation_item_id'] ?? 0),
                'unit_key' => (string)($r['unit_key'] ?? ''),
                'scope' => 'opportunity_doc',
                'doc_name' => (string)($r['doc_name'] ?? ''),
                'action' => 'delete',
                'file_name' => (string)($r['file_name'] ?? ''),
                'file_path' => (string)($r['file_path'] ?? ''),
                'user_id' => $callerUserId,
                'user_name' => $callerUserName,
            ]);
        } catch (Throwable $e) {}
    }
    jsonResponse(['success' => true]);
}

/**
 * 二次识别护照 (Aliyun OCR Fallback)
 * 前端本地 Tesseract MRZ 识别失败时调用，返回标准化的护照字段。
 * multipart body: file
 */
function handleAliyunPassportOcr($pdo) {
    verifyToken();
    if (empty($_FILES['file'])) {
        jsonResponse(['success' => false, 'errorMessage' => '未收到文件'], 400);
    }
    $f = $_FILES['file'];
    if ($f['error'] !== UPLOAD_ERR_OK) {
        jsonResponse(['success' => false, 'errorMessage' => 'Upload error: ' . $f['error']], 400);
    }
    if ($f['size'] > 8 * 1024 * 1024) {
        jsonResponse(['success' => false, 'errorMessage' => '图片超过 8MB'], 400);
    }
    $bin = @file_get_contents($f['tmp_name']);
    if ($bin === false) {
        jsonResponse(['success' => false, 'errorMessage' => '读取临时文件失败'], 500);
    }
    require_once __DIR__ . '/../includes/openai_vision.php';
    $r = openaiRecognizePassport($pdo, $bin, [
        'doc_name' => $f['name'] ?? '',
        'trigger' => 'oneshot',
    ]);
    if (!$r['ok']) {
        jsonResponse(['success' => false, 'errorMessage' => $r['error'] ?? 'OCR 调用失败'], 502);
    }
    $data = $r['data'] ?? [];
    if (empty($data['passport_number'])) {
        // 接口返回 200 但抽不到护照号 — 把原始 payload 带回前端，便于 vendor 字段对齐排查
        jsonResponse([
            'success' => false,
            'errorMessage' => 'OCR 接口返回成功但未抽出护照号；vendor 字段名可能不在已知列表里',
            'raw_response' => $r['raw'] ?? null,
            'parsed' => $data,
        ], 502);
    }
    jsonResponse(['success' => true, 'data' => $data]);
}

function handleGetPassportOcrLogs($pdo) {
    $userId = verifyToken();
    if (!isUserAdmin($pdo, $userId)) {
        jsonResponse(['success' => false, 'errorMessage' => '仅管理员可查看'], 403);
    }
    $limit = max(1, min(500, (int)($_GET['limit'] ?? 100)));
    $stmt = $pdo->prepare("SELECT id, user_id, username, target_type, target_id, detail, created_at
                            FROM operation_logs
                            WHERE action = 'passport_ocr'
                            ORDER BY id DESC
                            LIMIT ?");
    $stmt->execute([$limit]);
    $rows = $stmt->fetchAll(PDO::FETCH_ASSOC);
    foreach ($rows as &$r) {
        $r['detail_json'] = json_decode($r['detail'] ?: '{}', true);
        unset($r['detail']);
    }
    unset($r);
    jsonResponse(['success' => true, 'data' => $rows, 'count' => count($rows)]);
}

function handleUpdateProductDocuments($pdo, $input) {
    $id = $input['id'] ?? 0;
    $requiredDocuments = $input['required_documents'] ?? '[]';
    if (!$id) {
        jsonResponse(['success' => false, 'errorMessage' => 'id is required'], 400);
    }
    $stmt = $pdo->prepare("UPDATE products SET required_documents = ? WHERE id = ?");
    $stmt->execute([$requiredDocuments, $id]);
    jsonResponse(['success' => true]);
}

// ==================== OPPORTUNITY PAYMENTS ====================

// 校验 payment_method 与 account 同币种（rmb_* vs idr_*），不匹配抛错。
// 调用方：handleCreate/UpdateOpportunityPayment，防止 DB 出现脏数据
// （列表显示的"账户"直接 LEFT JOIN payment_accounts，方法对不上账户就会出现牛头不对马嘴）。
function assertPaymentAccountCurrencyMatch($pdo, string $paymentMethod, $accountId): void {
    if ($paymentMethod === '' || empty($accountId)) return;
    $pm3 = strtolower(substr($paymentMethod, 0, 3));
    if ($pm3 !== 'idr' && $pm3 !== 'rmb') return; // 未知 prefix 不强校验
    $aStmt = $pdo->prepare("SELECT type, company_name FROM payment_accounts WHERE id=?");
    $aStmt->execute([(int)$accountId]);
    $a = $aStmt->fetch();
    if (!$a) jsonResponse(['success' => false, 'errorMessage' => '所选账户不存在'], 400);
    $at3 = strtolower(substr((string)$a['type'], 0, 3));
    if ($at3 !== $pm3) {
        $pmLabel = $pm3 === 'idr' ? '印尼盾' : '人民币';
        $acLabel = $at3 === 'idr' ? '印尼盾' : ($at3 === 'rmb' ? '人民币' : $a['type']);
        jsonResponse(['success' => false, 'errorMessage' =>
            "付款方式（{$pmLabel}）与所选收款账户（{$acLabel}：{$a['company_name']}）币种不一致，请重新选择账户"], 400);
    }
}

function handleCreateOpportunityPayment($pdo, $input) {
    $opportunityId = $input['opportunity_id'] ?? 0;
    if (!$opportunityId) {
        jsonResponse(['success' => false, 'errorMessage' => 'opportunity_id is required'], 400);
    }
    // allowExecutors=true：sales/sales_manager 也可在交付阶段新增付款（跟 update 行为一致）
    enforceOpportunityEditable($pdo, (int)$opportunityId, false, true);

    $paymentMethod = (string)($input['payment_method'] ?? '');
    assertPaymentAccountCurrencyMatch($pdo, $paymentMethod, $input['account_id'] ?? null);
    $billingCompany = trim((string)($input['billing_company'] ?? ''));
    // 对公人民币 + 填了发票抬头 → 自动置为发票申请 pending
    $invoiceStatus = ($paymentMethod === 'rmb_public' && $billingCompany !== '') ? 'pending' : '';

    // 0% 首款 / 0 金额：业务上不存在"客户付款待确认"环节，直接置 confirmed
    // 销售点开始交付时 Gate 2 立即通过，无需审批、无需上传付款凭证
    $ratioPct = (int)preg_replace('/[^0-9]/', '', (string)($input['payment_ratio'] ?? '100%'));
    $isZeroAdvance = ($ratioPct === 0) || ((float)($input['amount'] ?? 0) <= 0);
    $initialStatus = $input['status'] ?? 'pending';
    if ($isZeroAdvance) $initialStatus = 'confirmed';

    $stmt = $pdo->prepare("INSERT INTO opportunity_payments (opportunity_id, payment_method, payment_ratio, account_id, amount, tax_type, tax_rate, tax_amount, untaxed_amount, exchange_rate, quotation_currency, receipt_customer_name, billing_company, billing_tax_number, billing_address, billing_phone, billing_bank_info, status, notes, invoice_status, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, (datetime('now','+7 hours')))");
    $stmt->execute([
        $opportunityId,
        $paymentMethod,
        $input['payment_ratio'] ?? '100%',
        $input['account_id'] ?? null,
        $input['amount'] ?? 0,
        $input['tax_type'] ?? '',
        $input['tax_rate'] ?? 0,
        $input['tax_amount'] ?? 0,
        $input['untaxed_amount'] ?? 0,
        $input['exchange_rate'] ?? 0,
        $input['quotation_currency'] ?? '',
        $input['receipt_customer_name'] ?? '',
        $billingCompany,
        $input['billing_tax_number'] ?? '',
        $input['billing_address'] ?? '',
        $input['billing_phone'] ?? '',
        $input['billing_bank_info'] ?? '',
        $initialStatus,
        $input['notes'] ?? '',
        $invoiceStatus,
    ]);

    $newPaymentId = (int)$pdo->lastInsertId();

    // 首张收据 → 给商机盖戳 signed_at（UI 在 developing 阶段会显示"已签约"子状态）
    try {
        $pdo->prepare("UPDATE opportunities SET signed_at = (datetime('now','+7 hours')) WHERE id=? AND signed_at IS NULL")
            ->execute([$opportunityId]);
    } catch (PDOException $e) {}

    // 0% 首款 → 写一笔自动确认元数据（confirmed_by/at + 备注），方便后续审计
    if ($isZeroAdvance) {
        try {
            $myUid = (int)currentUserIdSafe();
            $u = $pdo->prepare("UPDATE opportunity_payments SET confirmed_by=?, confirmed_at=(datetime('now','+7 hours')), actual_amount=0, confirmation_notes=? WHERE id=?");
            $u->execute([$myUid, '[0% 首款 自动确认 ' . date('Y-m-d H:i') . ']', $newPaymentId]);
        } catch (PDOException $e) {}
    }

    // 如果产生了发票申请，通知财务组
    if ($invoiceStatus === 'pending') {
        try {
            $oppNameStmt = $pdo->prepare("SELECT name FROM opportunities WHERE id=?");
            $oppNameStmt->execute([$opportunityId]);
            $oppNameForInv = (string)($oppNameStmt->fetchColumn() ?: '');
            $ccyInv = $input['quotation_currency'] ?? 'CNY';
            $amtInv = $input['amount'] ?? 0;
            notifyByRoles($pdo, ['finance_team'], 'invoice_request_created',
                '', '', '/finance/invoices', 'opportunity_payment', $newPaymentId, 0,
                'invoice_request_created_normal', [
                    'oppName' => $oppNameForInv, 'currency' => $ccyInv,
                    'amount' => number_format((float)$amtInv), 'billingCompany' => $billingCompany,
                ]);
        } catch (Exception $e) { error_log('notify invoice_request_created failed: ' . $e->getMessage()); }
    }

    // 通知商机负责人（中控不需要）
    $oppRow = $pdo->prepare("SELECT name, owner, currency FROM opportunities WHERE id=?");
    $oppRow->execute([$opportunityId]);
    $oppInfo = $oppRow->fetch();
    $oppName = $oppInfo['name'] ?? '';
    $myId = (int)currentUserIdSafe();
    if ($oppInfo) {
        $amt = $input['amount'] ?? 0;
        $ccy = $input['quotation_currency'] ?: ($oppInfo['currency'] ?? '');
        $creator = getCurrentUserName($pdo);
        $ownerUserId = findUserIdByName($pdo, $oppInfo['owner'] ?? '');
        if ($ownerUserId && $ownerUserId !== $myId) {
            createNotification($pdo, $ownerUserId, 'payment_created',
                '', '', '/opportunities?oppId=' . (int)$opportunityId . '&tab=payment',
                'opportunity', (int)$opportunityId,
                'payment_created', ['oppName' => $oppName, 'creator' => $creator, 'amount' => (string)$amt, 'currency' => $ccy]);
        }
    }

    // 0% 首款：自动确认 → 顺手触发自动开始交付（销售点开始交付时也会通过 Gate 2）
    if ($isZeroAdvance) {
        tryAutoStartDeliveryAfterPayment($pdo, (int)$opportunityId, (int)currentUserIdSafe());
    }

    jsonResponse(['success' => true, 'id' => $newPaymentId]);
}

function handleGetOpportunityPayments($pdo) {
    $opportunityId = $_GET['opportunity_id'] ?? 0;
    if (!$opportunityId) {
        jsonResponse(['success' => false, 'errorMessage' => 'opportunity_id is required'], 400);
    }

    $stmt = $pdo->prepare("SELECT op.*, pa.company_name as account_company, pa.bank_name as account_bank, pa.account_number as account_number, pa.account_name as account_name, pa.qr_code_url as account_qr_code_url, u.name as confirmed_by_name FROM opportunity_payments op LEFT JOIN payment_accounts pa ON op.account_id = pa.id LEFT JOIN users u ON op.confirmed_by = u.id WHERE op.opportunity_id = ? ORDER BY op.created_at DESC");
    $stmt->execute([$opportunityId]);
    $data = $stmt->fetchAll();

    // 给每条 payment 挂上凭证：payment_id 精确绑定，老散凭证（payment_id=0）兜底归到第一笔
    if (!empty($data)) {
        $fStmt = $pdo->prepare("SELECT id, payment_id, file_name, file_path, amount, notes, created_at FROM opportunity_files WHERE file_type='payment_proof' AND opportunity_id=? ORDER BY created_at DESC");
        $fStmt->execute([(int)$opportunityId]);
        $byPay = []; $loose = [];
        while ($f = $fStmt->fetch()) {
            $item = [
                'id' => (int)$f['id'],
                'file_name' => $f['file_name'],
                'file_path' => $f['file_path'],
                'amount' => (float)$f['amount'],
                'notes' => $f['notes'],
                'created_at' => $f['created_at'],
                'payment_id' => (int)$f['payment_id'],
                'url' => '/api/handler.php?action=serveFile&path=' . urlencode((string)$f['file_path']),
            ];
            if ((int)$f['payment_id'] > 0) {
                $byPay[(int)$f['payment_id']][] = $item;
            } else {
                $loose[] = $item;
            }
        }
        $firstPid = (int)($data[0]['id'] ?? 0);
        foreach ($data as &$p) {
            $pid = (int)$p['id'];
            $p['proofs'] = $byPay[$pid] ?? [];
            // 老散凭证挂到第一笔（按 created_at DESC 排序，最近的一笔通常是尾款）
            if ($pid === $firstPid && !empty($loose)) {
                $p['proofs'] = array_merge($p['proofs'], $loose);
            }
        }
    }

    jsonResponse(['success' => true, 'data' => $data]);
}

/**
 * 编辑 pending 状态的尾款/任意未确认收款记录。
 * 销售（owner）/销售经理/财务/admin 都可改；status='confirmed' 拒绝（让财务先撤销）。
 * 允许字段：amount, tax 系列, payment_method, account_id, payment_ratio, billing 系列, notes
 */
function handleUpdateOpportunityPayment($pdo, $input): void {
    $userId = verifyToken();
    $id = (int)($input['id'] ?? 0);
    if (!$id) jsonResponse(['success' => false, 'errorMessage' => 'id required'], 400);
    $row = $pdo->prepare("SELECT op.*, o.owner FROM opportunity_payments op LEFT JOIN opportunities o ON o.id = op.opportunity_id WHERE op.id=?");
    $row->execute([$id]);
    $r = $row->fetch();
    if (!$r) jsonResponse(['success' => false, 'errorMessage' => '收款记录不存在'], 404);
    if (($r['status'] ?? '') === 'confirmed') {
        jsonResponse(['success' => false, 'errorMessage' => '该收款已确认，无法编辑。如需修改请先撤销确认'], 400);
    }
    enforceOpportunityEditable($pdo, (int)$r['opportunity_id'], false, true);
    if (($r['invoice_status'] ?? '') === 'issued') {
        jsonResponse(['success' => false, 'errorMessage' => '已开具发票的收据无法直接编辑，请先在「发票申请」作废发票'], 400);
    }
    // 校验 payment_method ↔ account 币种一致（用入参，若未传则回退到 DB 现值）
    $effMethod = isset($input['payment_method']) ? (string)$input['payment_method'] : (string)($r['payment_method'] ?? '');
    $effAccountId = array_key_exists('account_id', $input) ? $input['account_id'] : ($r['account_id'] ?? null);
    assertPaymentAccountCurrencyMatch($pdo, $effMethod, $effAccountId);

    $upd = $pdo->prepare("UPDATE opportunity_payments SET
        payment_method = COALESCE(?, payment_method),
        payment_ratio  = COALESCE(?, payment_ratio),
        account_id     = COALESCE(?, account_id),
        amount         = COALESCE(?, amount),
        tax_type       = COALESCE(?, tax_type),
        tax_rate       = COALESCE(?, tax_rate),
        tax_amount     = COALESCE(?, tax_amount),
        untaxed_amount = COALESCE(?, untaxed_amount),
        exchange_rate  = COALESCE(?, exchange_rate),
        quotation_currency = COALESCE(?, quotation_currency),
        receipt_customer_name = COALESCE(?, receipt_customer_name),
        billing_company    = COALESCE(?, billing_company),
        billing_tax_number = COALESCE(?, billing_tax_number),
        billing_address    = COALESCE(?, billing_address),
        billing_phone      = COALESCE(?, billing_phone),
        billing_bank_info  = COALESCE(?, billing_bank_info),
        notes              = COALESCE(?, notes)
      WHERE id=?");
    $upd->execute([
        isset($input['payment_method']) ? (string)$input['payment_method'] : null,
        isset($input['payment_ratio']) ? (string)$input['payment_ratio'] : null,
        isset($input['account_id']) ? (int)$input['account_id'] : null,
        isset($input['amount']) ? (float)$input['amount'] : null,
        isset($input['tax_type']) ? (string)$input['tax_type'] : null,
        isset($input['tax_rate']) ? (float)$input['tax_rate'] : null,
        isset($input['tax_amount']) ? (float)$input['tax_amount'] : null,
        isset($input['untaxed_amount']) ? (float)$input['untaxed_amount'] : null,
        isset($input['exchange_rate']) ? (float)$input['exchange_rate'] : null,
        isset($input['quotation_currency']) ? (string)$input['quotation_currency'] : null,
        isset($input['receipt_customer_name']) ? (string)$input['receipt_customer_name'] : null,
        isset($input['billing_company']) ? (string)$input['billing_company'] : null,
        isset($input['billing_tax_number']) ? (string)$input['billing_tax_number'] : null,
        isset($input['billing_address']) ? (string)$input['billing_address'] : null,
        isset($input['billing_phone']) ? (string)$input['billing_phone'] : null,
        isset($input['billing_bank_info']) ? (string)$input['billing_bank_info'] : null,
        isset($input['notes']) ? (string)$input['notes'] : null,
        $id,
    ]);
    jsonResponse(['success' => true]);
}

// ==================== 资料变更日志 ====================
function handleGetDocumentChangeLogs($pdo): void {
    verifyToken();
    $oppId = (int)($_GET['opportunity_id'] ?? 0);
    $taskId = (int)($_GET['delivery_task_id'] ?? 0);
    if (!$oppId && !$taskId) jsonResponse(['success' => false, 'errorMessage' => '需指定 opportunity_id 或 delivery_task_id'], 400);
    $where = '1=1'; $args = [];
    if ($oppId) { $where .= ' AND opportunity_id = ?'; $args[] = $oppId; }
    if ($taskId) { $where .= ' AND delivery_task_id = ?'; $args[] = $taskId; }
    $stmt = $pdo->prepare("SELECT * FROM document_change_logs WHERE $where ORDER BY id DESC LIMIT 500");
    $stmt->execute($args);
    $rows = $stmt->fetchAll();
    // 历史日志没存 service_name 的，读时尽量回填：
    //   - delivery_task_id > 0 → 查 delivery_tasks.service_name + unit_key
    //   - opportunity_doc → 按 (opportunity_id, doc_name) 反查 opportunity_documents 取 qi/product → 报价行服务名
    $taskNameCache = [];
    foreach ($rows as &$r) {
        if (!empty($r['service_name'])) continue;
        $tid = (int)($r['delivery_task_id'] ?? 0);
        if ($tid > 0) {
            if (!isset($taskNameCache[$tid])) {
                try {
                    $q = $pdo->prepare("SELECT service_name, unit_key FROM delivery_tasks WHERE id=?");
                    $q->execute([$tid]);
                    $taskNameCache[$tid] = $q->fetch() ?: ['service_name' => '', 'unit_key' => ''];
                } catch (Throwable $e) { $taskNameCache[$tid] = ['service_name' => '', 'unit_key' => '']; }
            }
            $svc = preg_replace('/\s*·.*$/u', '', (string)($taskNameCache[$tid]['service_name'] ?? ''));
            $r['service_name'] = $svc;
            if (empty($r['unit_key'])) $r['unit_key'] = (string)($taskNameCache[$tid]['unit_key'] ?? '');
        } elseif (($r['scope'] ?? '') === 'opportunity_doc' && !empty($r['doc_name'])) {
            try {
                $q = $pdo->prepare("SELECT od.unit_key, qi.service_name
                                    FROM opportunity_documents od
                                    LEFT JOIN quotation_items qi ON qi.id = od.quotation_item_id
                                    WHERE od.opportunity_id=? AND od.doc_name=? LIMIT 1");
                $q->execute([(int)$r['opportunity_id'], (string)$r['doc_name']]);
                $hit = $q->fetch();
                if ($hit) {
                    $r['service_name'] = (string)($hit['service_name'] ?? '');
                    if (empty($r['unit_key'])) $r['unit_key'] = (string)($hit['unit_key'] ?? '');
                }
            } catch (Throwable $e) {}
        }
    }
    unset($r);
    jsonResponse(['success' => true, 'data' => $rows]);
}

// ==================== 商机中途终止 + 部分退款 ====================
// 上限：退款不超过已收款的 80%（直接内联使用 0.8，避免 OPcache 缓存旧字节码导致 "Undefined constant" 报错）

// 已 confirmed 净收款总额（退款行以负数 amount 写入，SUM 自动抵扣）
function getConfirmedReceiptsTotal(PDO $pdo, int $oppId): float {
    $st = $pdo->prepare("SELECT COALESCE(SUM(amount), 0)
                         FROM opportunity_payments
                         WHERE opportunity_id=? AND status='confirmed'");
    $st->execute([$oppId]);
    return (float)$st->fetchColumn();
}

// 销售发起终止申请
function handleRequestTermination($pdo, $input): void {
    $userId = verifyToken();
    $oppId = (int)($input['opportunity_id'] ?? 0);
    $reason = trim((string)($input['reason'] ?? ''));
    $reqRefund = (float)($input['requested_refund'] ?? 0);
    if ($oppId <= 0 || $reason === '') jsonResponse(['success' => false, 'errorMessage' => '请填写终止原因与商机 ID'], 400);

    $opp = $pdo->prepare("SELECT id, name, owner, status, currency FROM opportunities WHERE id=?");
    $opp->execute([$oppId]);
    $oppRow = $opp->fetch();
    if (!$oppRow) jsonResponse(['success' => false, 'errorMessage' => '商机不存在'], 404);
    if (!in_array($oppRow['status'], ['delivering', 'pending_payment'], true)) {
        jsonResponse(['success' => false, 'errorMessage' => '仅交付中 / 待回款阶段的商机可发起终止'], 400);
    }
    // 单个商机同时只能有一条进行中的终止
    $existing = $pdo->prepare("SELECT id FROM opportunity_terminations WHERE opportunity_id=? AND status IN ('pending','approved') LIMIT 1");
    $existing->execute([$oppId]);
    if ($existing->fetchColumn()) jsonResponse(['success' => false, 'errorMessage' => '该商机已有进行中的终止申请'], 400);

    $netConfirmed = getConfirmedReceiptsTotal($pdo, $oppId);
    $cap = $netConfirmed * 0.8;
    if ($reqRefund < 0 || $reqRefund > $cap + 0.001) {
        jsonResponse(['success' => false, 'errorMessage' => sprintf('期望退款超过上限：当前已收款 %s，最多可退 80%% = %s', number_format($netConfirmed), number_format($cap))], 400);
    }

    $uname = getCurrentUserName($pdo);
    $ins = $pdo->prepare("INSERT INTO opportunity_terminations
        (opportunity_id, status, reason, requested_refund, currency, requested_by, requested_by_name, requested_at, created_at, updated_at)
        VALUES (?, 'pending', ?, ?, ?, ?, ?, (datetime('now','+7 hours')), (datetime('now','+7 hours')), (datetime('now','+7 hours')))");
    $ins->execute([$oppId, $reason, $reqRefund, $oppRow['currency'] ?? 'IDR', $userId, $uname]);
    $tid = (int)$pdo->lastInsertId();

    // 通知财务 + admin（不再走销售经理审批，让财务跟销售经理口头确认后直接处理退款）
    try {
        // 查商机 owner 所属团队的销售经理姓名，作为"请口头确认"的对象
        $managerName = '—';
        try {
            $mgrStmt = $pdo->prepare("SELECT m.name FROM users s
                                      LEFT JOIN sales_teams t ON s.team_id = t.id
                                      LEFT JOIN users m ON t.manager_id = m.id
                                      WHERE s.id = ? LIMIT 1");
            $mgrStmt->execute([(int)($oppRow['owner'] ?? 0)]);
            $managerName = (string)($mgrStmt->fetchColumn() ?: '—');
        } catch (Throwable $e) {}
        $tplParams = [
            'oppName'     => $oppRow['name'],
            'uname'       => $uname,
            'amount'      => number_format($reqRefund),
            'managerName' => $managerName,
        ];
        notifyByRoles($pdo, ['finance_team', 'admin'], 'termination_requested',
            '', '', '/finance/refunds?id=' . $tid,
            'opportunity', $oppId, 0,
            'termination_requested_finance', $tplParams);
    } catch (Throwable $e) {}

    // 通知该商机所有未完成交付任务的执行人（审批通过后他们的任务会被自动取消，提前知会）
    try {
        $execIds = getActiveDeliveryAssignees($pdo, $oppId);
        $tplParams = ['oppName' => $oppRow['name'], 'uname' => $uname];
        foreach ($execIds as $execId) {
            createNotification($pdo, (int)$execId, 'termination_requested',
                '', '', '/delivery?oppId=' . $oppId, 'opportunity', $oppId,
                'termination_requested_executor', $tplParams);
        }
    } catch (Throwable $e) {}

    jsonResponse(['success' => true, 'id' => $tid]);
}

// 取出某商机所有未完成交付任务的去重 assignee 用户 id
function getActiveDeliveryAssignees(PDO $pdo, int $oppId): array {
    try {
        $st = $pdo->prepare("SELECT DISTINCT assigned_to FROM delivery_tasks
                             WHERE opportunity_id=? AND assigned_to IS NOT NULL AND assigned_to > 0
                             AND status IN ('pending','assigned','in_progress','awaiting_assignment','suspended')");
        $st->execute([$oppId]);
        return array_values(array_filter(array_map('intval', $st->fetchAll(PDO::FETCH_COLUMN) ?: [])));
    } catch (Throwable $e) {
        return [];
    }
}

// 财务 / 销售经理 / admin 审批通过（财务跟销售经理口头确认后操作）
function handleApproveTermination($pdo, $input): void {
    $userId = verifyToken();
    $role = getUserRole($pdo, $userId);
    if (!in_array($role, ['admin', 'finance_team', 'sales_manager'], true)) {
        jsonResponse(['success' => false, 'errorMessage' => '仅管理员 / 财务 / 销售经理可审批'], 403);
    }
    $tid = (int)($input['id'] ?? 0);
    if ($tid <= 0) jsonResponse(['success' => false, 'errorMessage' => 'id required'], 400);
    $tr = $pdo->prepare("SELECT * FROM opportunity_terminations WHERE id=?");
    $tr->execute([$tid]);
    $row = $tr->fetch();
    if (!$row) jsonResponse(['success' => false, 'errorMessage' => '终止单不存在'], 404);
    if ($row['status'] !== 'pending') jsonResponse(['success' => false, 'errorMessage' => '该终止单当前状态不可审批'], 400);

    $uname = getCurrentUserName($pdo);
    $oppId = (int)$row['opportunity_id'];

    // 取消前先记下执行人，用于稍后通知
    $execIds = getActiveDeliveryAssignees($pdo, $oppId);

    $pdo->beginTransaction();
    try {
        $pdo->prepare("UPDATE opportunity_terminations SET status='approved', approved_by=?, approved_by_name=?, approved_at=(datetime('now','+7 hours')), updated_at=(datetime('now','+7 hours')) WHERE id=?")
            ->execute([$userId, $uname, $tid]);
        // 自动取消该商机所有 pending / in_progress / assigned 状态任务（已完成保留）
        $pdo->prepare("UPDATE delivery_tasks SET status='cancelled', updated_at=(datetime('now','+7 hours')) WHERE opportunity_id=? AND status IN ('pending','assigned','in_progress','awaiting_assignment','suspended')")
            ->execute([$oppId]);
        // 未结算的 task_costs 也标 cancelled
        try {
            $pdo->prepare("UPDATE task_costs SET status='cancelled', cancelled_reason=?, cancelled_by=?, cancelled_at=(datetime('now','+7 hours')), updated_at=(datetime('now','+7 hours')) WHERE opportunity_id=? AND status NOT IN ('settled','cancelled')")
                ->execute(['商机终止', $userId, $oppId]);
        } catch (PDOException $e) {}
        $pdo->commit();
    } catch (Throwable $e) {
        $pdo->rollBack();
        jsonResponse(['success' => false, 'errorMessage' => '审批失败：' . $e->getMessage()], 500);
    }

    // 通知财务 + 销售经理 + 发起销售 + 执行人员
    try {
        $oppName = (string)$pdo->query("SELECT name FROM opportunities WHERE id={$oppId}")->fetchColumn();
        $amountStr = number_format((float)$row['requested_refund']);
        notifyByRoles($pdo, ['finance_team', 'admin'], 'termination_approved',
            '', '', '/finance/refunds?id=' . $tid, 'opportunity', $oppId, 0,
            'termination_approved_finance', ['oppName' => $oppName, 'uname' => $uname, 'amount' => $amountStr]);
        notifyByRoles($pdo, ['sales_manager'], 'termination_approved',
            '', '', '/dispatch?tab=terminations&id=' . $tid, 'opportunity', $oppId, $userId,
            'termination_approved_manager', ['oppName' => $oppName, 'uname' => $uname]);
        $reqUid = (int)$row['requested_by'];
        if ($reqUid) {
            createNotification($pdo, $reqUid, 'termination_approved',
                '', '', '/opportunities?oppId=' . $oppId, 'opportunity', $oppId,
                'termination_approved_requester', ['oppName' => $oppName, 'uname' => $uname]);
        }
        foreach ($execIds as $execId) {
            createNotification($pdo, (int)$execId, 'termination_approved',
                '', '', '/delivery?oppId=' . $oppId, 'opportunity', $oppId,
                'termination_approved_executor', ['oppName' => $oppName, 'uname' => $uname]);
        }
    } catch (Throwable $e) {}

    jsonResponse(['success' => true]);
}

// 财务 / 销售经理 / admin 驳回
function handleRejectTermination($pdo, $input): void {
    $userId = verifyToken();
    $role = getUserRole($pdo, $userId);
    if (!in_array($role, ['admin', 'finance_team', 'sales_manager'], true)) {
        jsonResponse(['success' => false, 'errorMessage' => '仅管理员 / 财务 / 销售经理可审批'], 403);
    }
    $tid = (int)($input['id'] ?? 0);
    $reason = trim((string)($input['reason'] ?? ''));
    if ($tid <= 0 || $reason === '') jsonResponse(['success' => false, 'errorMessage' => '请填写驳回原因'], 400);
    $row = $pdo->prepare("SELECT * FROM opportunity_terminations WHERE id=?");
    $row->execute([$tid]);
    $r = $row->fetch();
    if (!$r) jsonResponse(['success' => false, 'errorMessage' => '终止单不存在'], 404);
    if ($r['status'] !== 'pending') jsonResponse(['success' => false, 'errorMessage' => '当前状态不可驳回'], 400);
    $uname = getCurrentUserName($pdo);
    $pdo->prepare("UPDATE opportunity_terminations SET status='rejected', rejected_reason=?, approved_by=?, approved_by_name=?, approved_at=(datetime('now','+7 hours')), updated_at=(datetime('now','+7 hours')) WHERE id=?")
        ->execute([$reason, $userId, $uname, $tid]);
    // 通知发起销售 + 销售经理 + 执行人员（让收过①通知的人知道任务继续）
    try {
        $oppIdR = (int)$r['opportunity_id'];
        $oppName = (string)$pdo->query("SELECT name FROM opportunities WHERE id={$oppIdR}")->fetchColumn();
        $reqUid = (int)$r['requested_by'];
        if ($reqUid) {
            createNotification($pdo, $reqUid, 'termination_rejected',
                '', '', '/opportunities?oppId=' . $oppIdR, 'opportunity', $oppIdR,
                'termination_rejected_requester', ['oppName' => $oppName, 'reason' => $reason]);
        }
        notifyByRoles($pdo, ['sales_manager'], 'termination_rejected',
            '', '', '/dispatch?tab=terminations&id=' . $tid, 'opportunity', $oppIdR, $userId,
            'termination_rejected_manager', ['oppName' => $oppName, 'uname' => $uname, 'reason' => $reason]);
        foreach (getActiveDeliveryAssignees($pdo, $oppIdR) as $execId) {
            createNotification($pdo, (int)$execId, 'termination_rejected',
                '', '', '/delivery?oppId=' . $oppIdR, 'opportunity', $oppIdR,
                'termination_rejected_executor', ['oppName' => $oppName]);
        }
    } catch (Throwable $e) {}
    jsonResponse(['success' => true]);
}

// 财务确认退款：录入实际退款金额 + 上传凭证 → 写负向 payment + 终止单 refunded + 商机 terminated + 重算利润提成
function handleConfirmRefund($pdo, $input): void {
    ensureFinanceRole($pdo);
    $userId = verifyToken();
    $tid = (int)($input['id'] ?? 0);
    $actual = (float)($input['actual_refund'] ?? 0);
    $files = is_array($input['files'] ?? null) ? $input['files'] : [];
    $notes = (string)($input['notes'] ?? '');
    if ($tid <= 0 || $actual < 0) jsonResponse(['success' => false, 'errorMessage' => '参数错误'], 400);

    $tr = $pdo->prepare("SELECT * FROM opportunity_terminations WHERE id=?");
    $tr->execute([$tid]);
    $row = $tr->fetch();
    if (!$row) jsonResponse(['success' => false, 'errorMessage' => '终止单不存在'], 404);
    if ($row['status'] !== 'approved') jsonResponse(['success' => false, 'errorMessage' => '终止单未审批通过，无法退款'], 400);

    $oppId = (int)$row['opportunity_id'];
    $netConfirmed = getConfirmedReceiptsTotal($pdo, $oppId);
    $cap = $netConfirmed * 0.8;
    if ($actual > $cap + 0.001) {
        jsonResponse(['success' => false, 'errorMessage' => sprintf('实际退款超过 80%% 上限：最多可退 %s', number_format($cap))], 400);
    }

    $uname = getCurrentUserName($pdo);
    $currency = (string)($row['currency'] ?? 'IDR');

    $pdo->beginTransaction();
    try {
        // 写一条负向 opportunity_payments 表示退款（amount/actual_amount 为负，全站 SUM 自动抵扣）
        $negAmt = -1 * $actual;
        $payIns = $pdo->prepare("INSERT INTO opportunity_payments
            (opportunity_id, payment_method, payment_ratio, amount, actual_amount, status,
             confirmed_by, confirmed_at, confirmation_notes, payment_type, termination_id,
             quotation_currency, notes, created_at)
            VALUES (?, 'refund', '退款', ?, ?, 'confirmed',
                    ?, (datetime('now','+7 hours')), ?, 'refund', ?,
                    ?, ?, (datetime('now','+7 hours')))");
        $payIns->execute([
            $oppId, $negAmt, $negAmt, $userId,
            '商机终止退款（终止单 #' . $tid . '）' . ($notes ? ' · ' . $notes : ''),
            $tid, $currency, $notes,
        ]);

        // 终止单 → refunded
        $pdo->prepare("UPDATE opportunity_terminations
                       SET status='refunded', actual_refund=?, refund_proof_files=?, refunded_by=?, refunded_by_name=?, refunded_at=(datetime('now','+7 hours')), notes=?, updated_at=(datetime('now','+7 hours'))
                       WHERE id=?")
            ->execute([$actual, json_encode($files, JSON_UNESCAPED_UNICODE), $userId, $uname, $notes, $tid]);

        // 商机 → terminated + 关联终止单
        $pdo->prepare("UPDATE opportunities SET status='terminated', terminated_at=(datetime('now','+7 hours')), termination_id=?, status_changed_at=(datetime('now','+7 hours')), updated_at=(datetime('now','+7 hours')) WHERE id=?")
            ->execute([$tid, $oppId]);

        // 重算 opportunity_profits（按新算的来，已发部分不退；多发的差额由 commission_adjustment 反向 / 挂账）
        recomputeOpportunityProfit($pdo, $oppId, $userId, $uname);

        $pdo->commit();
    } catch (Throwable $e) {
        $pdo->rollBack();
        jsonResponse(['success' => false, 'errorMessage' => '退款失败：' . $e->getMessage()], 500);
    }

    // 通知发起销售 + 销售经理
    try {
        $oppName = (string)$pdo->query("SELECT name FROM opportunities WHERE id={$oppId}")->fetchColumn();
        $reqUid = (int)$row['requested_by'];
        $amountStr = number_format($actual);
        if ($reqUid) {
            createNotification($pdo, $reqUid, 'termination_refunded',
                '', '', '/opportunities?oppId=' . $oppId, 'opportunity', $oppId,
                'termination_refunded_requester', ['oppName' => $oppName, 'amount' => $amountStr]);
        }
        notifyByRoles($pdo, ['sales_manager'], 'termination_refunded',
            '', '', '/opportunities?oppId=' . $oppId, 'opportunity', $oppId, $userId,
            'termination_refunded_manager', ['oppName' => $oppName, 'amount' => $amountStr]);
    } catch (Throwable $e) {}

    jsonResponse(['success' => true]);
}

// 重算商机利润 + 调整提成
function recomputeOpportunityProfit(PDO $pdo, int $oppId, int $actorUid, string $actorName): void {
    // 新的 revenue = 已 confirmed 正向收款 - 已 confirmed 退款
    $revenue = getConfirmedReceiptsTotal($pdo, $oppId);
    // vendor_cost = 已 settled 的 task_costs
    $vcStmt = $pdo->prepare("SELECT COALESCE(SUM(amount),0) FROM task_costs WHERE opportunity_id=? AND status='settled'");
    $vcStmt->execute([$oppId]);
    $vendorCost = (float)$vcStmt->fetchColumn();
    $gross = $revenue - $vendorCost;
    $rate = (float)getSystemSetting($pdo, 'commission_rate_percent', '20');
    $newComm = $gross * $rate / 100.0;

    // 取现有 opportunity_profits 快照
    $cur = $pdo->prepare("SELECT * FROM opportunity_profits WHERE opportunity_id=?");
    $cur->execute([$oppId]);
    $exist = $cur->fetch();

    if ($exist) {
        $oldComm = (float)$exist['commission'];
        $delta = $newComm - $oldComm; // 可能负（应回退）
        $pdo->prepare("UPDATE opportunity_profits SET revenue=?, vendor_cost=?, gross_profit=?, commission=?, updated_at=(datetime('now','+7 hours')) WHERE opportunity_id=?")
            ->execute([$revenue, $vendorCost, $gross, $newComm, $oppId]);
        // 调整记录可放 operation_logs
        try {
            $pdo->prepare("INSERT INTO operation_logs (user_id, username, action, target_type, target_id, detail, ip, created_at) VALUES (?, ?, 'commission_adjusted', 'opportunity', ?, ?, '', (datetime('now','+7 hours')))")
                ->execute([$actorUid, $actorName, $oppId, json_encode(['old' => $oldComm, 'new' => $newComm, 'delta' => $delta], JSON_UNESCAPED_UNICODE)]);
        } catch (PDOException $e) {}
    } else {
        // 第一次落账（商机原本没结算）
        $oppRow = $pdo->prepare("SELECT owner, currency FROM opportunities WHERE id=?");
        $oppRow->execute([$oppId]);
        $o = $oppRow->fetch() ?: [];
        $pdo->prepare("INSERT INTO opportunity_profits (opportunity_id, owner, currency, revenue, vendor_cost, channel_cost, gross_profit, commission_rate, commission) VALUES (?, ?, ?, ?, ?, 0, ?, ?, ?)")
            ->execute([$oppId, $o['owner'] ?? '', $o['currency'] ?? 'IDR', $revenue, $vendorCost, $gross, $rate, $newComm]);
    }
}

// 列表：按角色过滤
function handleGetTerminations($pdo): void {
    $userId = verifyToken();
    $role = getUserRole($pdo, $userId);
    $status = (string)($_GET['status'] ?? '');
    $where = '1=1'; $args = [];
    if ($status !== '' && $status !== 'all') { $where .= ' AND t.status=?'; $args[] = $status; }
    // 财务可看全部（pending 只读知晓即将到来的工作；approved/refunded 才能动作）；
    // 经理看全部（销售经理通常需要审批 + 查历史）；销售看自己发起的；admin 全部
    if ($role === 'finance_team') {
        // 不再限制 status，让财务能看到 pending 单（前端按钮已按角色控制）
    } elseif ($role === 'sales_manager') {
        // 看全部（销售经理通常需要审批 + 查历史）
    } elseif ($role === 'sales') {
        $where .= ' AND t.requested_by=?'; $args[] = $userId;
    } elseif ($role !== 'admin') {
        jsonResponse(['success' => false, 'errorMessage' => '无权访问'], 403);
    }
    $sql = "SELECT t.*, o.name as opportunity_name, o.owner, c.group_name as customer_group_name,
                   COALESCE((SELECT SUM(CASE WHEN COALESCE(payment_type,'receipt')='refund' THEN -amount ELSE amount END) FROM opportunity_payments WHERE opportunity_id=t.opportunity_id AND status='confirmed'), 0) as net_confirmed_receipts
            FROM opportunity_terminations t
            LEFT JOIN opportunities o ON t.opportunity_id=o.id
            LEFT JOIN customers c ON o.customer_id=c.id
            WHERE $where
            ORDER BY t.id DESC
            LIMIT 200";
    $st = $pdo->prepare($sql);
    $st->execute($args);
    jsonResponse(['success' => true, 'data' => $st->fetchAll()]);
}

// 单个商机的当前终止单（用于商机详情显示状态）
function handleGetTerminationByOpp($pdo): void {
    verifyToken();
    $oppId = (int)($_GET['opportunity_id'] ?? 0);
    if ($oppId <= 0) jsonResponse(['success' => true, 'data' => null]);
    $st = $pdo->prepare("SELECT * FROM opportunity_terminations WHERE opportunity_id=? ORDER BY id DESC LIMIT 1");
    $st->execute([$oppId]);
    jsonResponse(['success' => true, 'data' => $st->fetch() ?: null]);
}

// ==================== 客户尾款门户（公开 token） ====================
// 生成或返回 opp 的 tail_payment_token；regenerate=1 重置
function handleGenerateTailPaymentPortal($pdo, $input): void {
    verifyToken();
    $id = (int)($input['id'] ?? 0);
    $regenerate = !empty($input['regenerate']);
    if (!$id) jsonResponse(['success' => false, 'errorMessage' => 'id required'], 400);
    $row = $pdo->prepare("SELECT tail_payment_token FROM opportunities WHERE id=?");
    $row->execute([$id]);
    $r = $row->fetch();
    if (!$r) jsonResponse(['success' => false, 'errorMessage' => 'Opportunity not found'], 404);
    $token = $r['tail_payment_token'];
    if (!$token || $regenerate) {
        $token = portalRandomToken(24);
        $pdo->prepare("UPDATE opportunities SET tail_payment_token=?, updated_at=(datetime('now','+7 hours')) WHERE id=?")->execute([$token, $id]);
    }
    jsonResponse(['success' => true, 'token' => $token]);
}

// 公开接口：客户凭 token 看尾款信息（剩余应付、收款账户、付款记录列表）
function handleTailPortalInfo($pdo): void {
    $token = $_GET['token'] ?? '';
    if (!$token) jsonResponse(['success' => false, 'errorMessage' => 'token required'], 400);
    $os = $pdo->prepare("SELECT o.id, o.name, o.total_amount, o.currency, o.delivery_completed_at, o.status,
                                c.name as customer_name, c.short_name as customer_short
                         FROM opportunities o LEFT JOIN customers c ON o.customer_id=c.id
                         WHERE o.tail_payment_token=? LIMIT 1");
    $os->execute([$token]);
    $opp = $os->fetch();
    if (!$opp) jsonResponse(['success' => false, 'errorMessage' => '链接无效或已被重置'], 404);
    // 收款记录
    $ps = $pdo->prepare("SELECT id, payment_method, payment_ratio, amount, actual_amount, status, invoice_status, notes, created_at, confirmed_at, account_id, quotation_currency
                         FROM opportunity_payments WHERE opportunity_id=? ORDER BY id ASC");
    $ps->execute([$opp['id']]);
    $payments = $ps->fetchAll();
    $totalPaid = 0;
    foreach ($payments as $p) if ($p['status'] === 'confirmed') $totalPaid += (float)($p['actual_amount'] ?: $p['amount']);
    $remaining = max(0, (float)$opp['total_amount'] - $totalPaid);
    // 付款账户（按当前 pending 收款的 account_id 取，没有则按 payment_method 找匹配账户）
    $accounts = [];
    foreach ($payments as $p) {
        if ($p['status'] === 'pending' && $p['account_id']) {
            $a = $pdo->prepare("SELECT id, type, account_name, account_number AS account_no, bank_name, qr_code_url FROM payment_accounts WHERE id=? LIMIT 1");
            $a->execute([(int)$p['account_id']]);
            $row = $a->fetch();
            if ($row) $accounts[(int)$p['id']] = $row;
        }
    }
    jsonResponse(['success' => true, 'data' => [
        'opportunity' => [
            'id' => (int)$opp['id'],
            'name' => $opp['name'],
            'total_amount' => (float)$opp['total_amount'],
            'currency' => $opp['currency'],
            'customer_name' => $opp['customer_short'] ?: $opp['customer_name'],
            'delivery_completed_at' => $opp['delivery_completed_at'],
            'status' => $opp['status'],
        ],
        'payments' => $payments,
        'accounts' => $accounts,
        'total_paid' => $totalPaid,
        'remaining' => $remaining,
    ]]);
}

// 公开接口：客户上传转账截图 → 挂到指定 pending payment 的 payment_proof 附件，并通知财务
function handleTailPortalUpload($pdo): void {
    $token = $_POST['token'] ?? $_GET['token'] ?? '';
    $paymentId = (int)($_POST['payment_id'] ?? 0);
    if (!$token || !$paymentId) jsonResponse(['success' => false, 'errorMessage' => 'token & payment_id required'], 400);
    if (empty($_FILES['file']['name'])) jsonResponse(['success' => false, 'errorMessage' => '请上传文件'], 400);
    // 校验 token 与 payment 关系
    $chk = $pdo->prepare("SELECT op.id, op.opportunity_id, o.name as opp_name, o.owner
                          FROM opportunity_payments op JOIN opportunities o ON o.id=op.opportunity_id
                          WHERE op.id=? AND o.tail_payment_token=? LIMIT 1");
    $chk->execute([$paymentId, $token]);
    $rec = $chk->fetch();
    if (!$rec) jsonResponse(['success' => false, 'errorMessage' => '链接无效或付款记录不匹配'], 404);
    // 上传到 OSS（复用 uploadAttachment）
    $tmp = $_FILES['file']['tmp_name'];
    $fname = $_FILES['file']['name'];
    require_once __DIR__ . '/../includes/oss.php';
    $up = uploadAttachment($pdo, $tmp, $fname, 'opportunities/portal/' . (int)$rec['opportunity_id'], (string)$paymentId);
    // 写一条 opportunity_files: type=payment_proof
    try {
        $pdo->prepare("INSERT INTO opportunity_files (opportunity_id, file_path, file_name, file_type, uploaded_by, created_at) VALUES (?, ?, ?, 'payment_proof', 0, (datetime('now','+7 hours')))")
            ->execute([(int)$rec['opportunity_id'], $up['path'], $fname]);
    } catch (PDOException $e) {}
    // 通知财务全组 + 销售
    $link = '/opportunities?oppId=' . (int)$rec['opportunity_id'] . '&tab=invoice';
    $tplParams = ['oppName' => $rec['opp_name'], 'fileName' => $fname];
    notifyByRoles($pdo, ['finance_team'], 'tail_payment_uploaded',
        '', '', $link, 'opportunity_payment', $paymentId, 0, 'tail_payment_uploaded', $tplParams);
    $ownerUserId = findUserIdByName($pdo, $rec['owner'] ?? '');
    if ($ownerUserId) {
        createNotification($pdo, $ownerUserId, 'tail_payment_uploaded',
            '', '', $link, 'opportunity_payment', $paymentId, 'tail_payment_uploaded', $tplParams);
    }
    jsonResponse(['success' => true]);
}

/**
 * 交付全部完成后，自动生成尾款收款记录（含发票申请）。
 * 幂等：若 payments 的 payment_ratio 合计已 >= 100% 则跳过。
 * 以首笔收款为模板复制付款方式/税类/开票抬头/账户等。
 */
function maybeGenerateBalanceInvoice(PDO $pdo, int $oppId): void {
    $ps = $pdo->prepare("SELECT * FROM opportunity_payments WHERE opportunity_id=? ORDER BY id ASC");
    $ps->execute([$oppId]);
    $payments = $ps->fetchAll();
    if (empty($payments)) return; // 没有首款作模板，跳过

    $sumRatio = 0;
    foreach ($payments as $p) {
        $r = (int)preg_replace('/[^0-9]/', '', (string)($p['payment_ratio'] ?? ''));
        if ($r > 0 && $r <= 100) $sumRatio += $r;
    }
    if ($sumRatio >= 100) return; // 已全额计划，无需尾款
    $remainingRatio = 100 - $sumRatio;

    $oStmt = $pdo->prepare("SELECT id, name, total_amount, currency, owner FROM opportunities WHERE id=?");
    $oStmt->execute([$oppId]);
    $opp = $oStmt->fetch();
    if (!$opp) return;
    $total = (float)$opp['total_amount'];
    if ($total <= 0) return;

    $tpl = $payments[0];
    $paymentMethod = (string)($tpl['payment_method'] ?? '');
    $billingCompany = (string)($tpl['billing_company'] ?? '');
    $taxType = (string)($tpl['tax_type'] ?? '');
    $exchangeRate = (float)($tpl['exchange_rate'] ?? 0);
    $quotationCurrency = (string)($tpl['quotation_currency'] ?? ($opp['currency'] ?? ''));

    // 计算尾款金额（跟前端口径一致）
    $baseQuot = $total * $remainingRatio / 100; // 报价币种下的原价 × 剩余比例
    $baseAmount = $exchangeRate > 0
        ? (float)round($baseQuot * $exchangeRate)
        : (float)round($baseQuot);

    $untaxedAmount = $baseAmount;
    $taxAmount = 0;
    $taxRate = 0;
    $amount = $baseAmount; // 客户付款

    if ($taxType === 'idr_customer_tax') {
        // 客户承担 PPh23：DPP=base/0.98, tax=DPP*0.02, 客户付=DPP-tax
        $dpp = (int)round($baseAmount / 0.98);
        $taxAmount = (int)round($dpp * 0.02);
        $untaxedAmount = $dpp;
        $amount = $dpp - $taxAmount;
        $taxRate = 0.02;
    } elseif ($taxType === 'rmb_1pct') {
        // 客户承担 1% 增值税：客户付 = 原价 × 1.01
        $taxAmount = (int)round($baseAmount * 0.01);
        $untaxedAmount = $baseAmount;
        $amount = $baseAmount + $taxAmount;
        $taxRate = 0.01;
    } elseif ($taxType === 'idr_company_tax') {
        // 斑兔承担 PPh23：客户付 = 原价 × 0.98
        $taxAmount = (int)round($baseAmount * 0.02);
        $untaxedAmount = $baseAmount;
        $amount = $baseAmount - $taxAmount;
        $taxRate = 0.02;
    }

    // 对公人民币 + 有抬头 → 自动开票申请
    $invoiceStatus = ($paymentMethod === 'rmb_public' && $billingCompany !== '') ? 'pending' : '';

    $ins = $pdo->prepare("INSERT INTO opportunity_payments
        (opportunity_id, payment_method, payment_ratio, account_id, amount,
         tax_type, tax_rate, tax_amount, untaxed_amount,
         exchange_rate, quotation_currency,
         receipt_customer_name, billing_company, billing_tax_number, billing_address, billing_phone, billing_bank_info,
         status, notes, invoice_status)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending', ?, ?)");
    $ins->execute([
        $oppId, $paymentMethod, $remainingRatio . '%', $tpl['account_id'] ?? null, $amount,
        $taxType, $taxRate, $taxAmount, $untaxedAmount,
        $exchangeRate, $quotationCurrency,
        $tpl['receipt_customer_name'] ?? '', $billingCompany,
        $tpl['billing_tax_number'] ?? '', $tpl['billing_address'] ?? '',
        $tpl['billing_phone'] ?? '', $tpl['billing_bank_info'] ?? '',
        '系统自动生成：交付完成后尾款（' . $remainingRatio . '%）',
        $invoiceStatus,
    ]);
    $newId = (int)$pdo->lastInsertId();

    // 通知财务：有新的开票申请
    if ($invoiceStatus === 'pending') {
        try {
            notifyByRoles($pdo, ['finance_team'], 'invoice_request_created',
                '', '', '/finance/invoices', 'opportunity_payment', $newId, 0,
                'invoice_request_created_balance', [
                    'oppName' => $opp['name'], 'currency' => $quotationCurrency,
                    'amount' => number_format((float)$amount), 'billingCompany' => $billingCompany,
                ]);
        } catch (Exception $e) { error_log('notify balance invoice_request_created failed: ' . $e->getMessage()); }
    }

    // 通知销售：尾款收款已生成
    try {
        $ownerUserId = findUserIdByName($pdo, (string)($opp['owner'] ?? ''));
        if ($ownerUserId) {
            $tplK = $invoiceStatus === 'pending' ? 'balance_invoice_created_with_invoice' : 'balance_invoice_created_no_invoice';
            createNotification($pdo, $ownerUserId, 'balance_invoice_created',
                '', '', '/opportunities?oppId=' . $oppId . '&tab=invoice',
                'opportunity', $oppId,
                $tplK, [
                    'oppName' => $opp['name'], 'ratio' => $remainingRatio,
                    'currency' => $quotationCurrency, 'amount' => number_format((float)$amount),
                ]);
        }
    } catch (Exception $e) { error_log('notify balance_invoice_created failed: ' . $e->getMessage()); }
}

function handleDeleteOpportunityPayment($pdo, $input) {
    $userId = verifyToken();
    $id = $input['id'] ?? 0;
    if (!$id) {
        jsonResponse(['success' => false, 'errorMessage' => 'id is required'], 400);
    }
    // 需连带撤销开票申请、通知相关角色
    $row = $pdo->prepare("SELECT op.id, op.status, op.invoice_status, op.billing_company, op.amount,
                                 op.quotation_currency, op.opportunity_id, o.name as opp_name, o.owner
                          FROM opportunity_payments op
                          LEFT JOIN opportunities o ON o.id = op.opportunity_id
                          WHERE op.id=?");
    $row->execute([$id]);
    $r = $row->fetch();
    if (!$r) jsonResponse(['success' => false, 'errorMessage' => '收款记录不存在'], 404);
    enforceOpportunityEditable($pdo, (int)$r['opportunity_id']);

    // 已确认的收款（客户已付款）不允许销售删除，需先由财务撤销确认
    if (($r['status'] ?? '') === 'confirmed') {
        jsonResponse(['success' => false, 'errorMessage' => '该收款已由财务确认，无法删除。如需修改请先让财务撤销确认'], 400);
    }
    // 已开具发票的不允许直接删除，需先由财务作废发票
    if (($r['invoice_status'] ?? '') === 'issued') {
        jsonResponse(['success' => false, 'errorMessage' => '该收据已开具发票，请先由财务在「发票申请」处作废发票再删除'], 400);
    }

    // 删除前：如果存在 pending 开票申请，通知财务已撤销
    $hadPendingInvoice = (($r['invoice_status'] ?? '') === 'pending');

    $stmt = $pdo->prepare("DELETE FROM opportunity_payments WHERE id = ?");
    $stmt->execute([$id]);

    // 通知财务：开票申请已撤销
    if ($hadPendingInvoice) {
        try {
            $ccy = (string)($r['quotation_currency'] ?? '');
            $amt = number_format((float)($r['amount'] ?? 0));
            $bc = (string)($r['billing_company'] ?? '');
            notifyByRoles($pdo, ['finance_team'], 'invoice_request_cancelled',
                '', '', '/finance/invoices', 'opportunity', (int)$r['opportunity_id'], 0,
                'invoice_request_cancelled', [
                    'oppName' => $r['opp_name'], 'currency' => $ccy,
                    'amount' => (string)$amt, 'billingCompany' => $bc,
                ]);
        } catch (Exception $e) { error_log('notify invoice_request_cancelled failed: ' . $e->getMessage()); }
    }

    // 该商机所有收据都被删干净后，已签约状态回退到开发中：清掉 signed_at
    try {
        $left = $pdo->prepare("SELECT COUNT(*) FROM opportunity_payments WHERE opportunity_id=?");
        $left->execute([(int)$r['opportunity_id']]);
        if ((int)$left->fetchColumn() === 0) {
            $pdo->prepare("UPDATE opportunities SET signed_at=NULL WHERE id=? AND status='developing'")
                ->execute([(int)$r['opportunity_id']]);
        }
    } catch (PDOException $e) {}

    jsonResponse(['success' => true]);
}

/**
 * 财务作废已开发票：把 invoice_status 从 issued 回退到 pending（或清空），
 * 清除 invoice_files，通知销售。
 */
function handleVoidInvoice($pdo, $input) {
    ensureFinanceRole($pdo);
    $id = (int)($input['id'] ?? 0);
    $reason = trim((string)($input['reason'] ?? ''));
    $keepRequest = !empty($input['keep_request']); // true: 回到待开票, false: 彻底取消开票申请
    if (!$id) jsonResponse(['success' => false, 'errorMessage' => 'id required'], 400);
    if ($reason === '') jsonResponse(['success' => false, 'errorMessage' => '请填写作废原因'], 400);

    $row = $pdo->prepare("SELECT op.*, o.name as opp_name, o.owner FROM opportunity_payments op
                          LEFT JOIN opportunities o ON o.id = op.opportunity_id WHERE op.id=?");
    $row->execute([$id]);
    $r = $row->fetch();
    if (!$r) jsonResponse(['success' => false, 'errorMessage' => '记录不存在'], 404);
    if (($r['invoice_status'] ?? '') !== 'issued') {
        jsonResponse(['success' => false, 'errorMessage' => '该收据尚未开具发票，无需作废'], 400);
    }

    $newStatus = $keepRequest ? 'pending' : '';
    $pdo->prepare("UPDATE opportunity_payments
                   SET invoice_status=?, invoice_files='[]', invoice_notes=?, invoice_issued_at=NULL,
                       invoice_issued_by=0, invoice_issued_by_name=''
                   WHERE id=?")
        ->execute([$newStatus, '【作废】' . $reason, $id]);

    try {
        $ownerUserId = findUserIdByName($pdo, (string)($r['owner'] ?? ''));
        if ($ownerUserId) {
            createNotification($pdo, $ownerUserId, 'invoice_voided',
                '', '', '/opportunities?oppId=' . (int)$r['opportunity_id'] . '&tab=invoice',
                'opportunity', (int)$r['opportunity_id'],
                ($keepRequest ? 'invoice_voided_keep' : 'invoice_voided_drop'),
                ['oppName' => $r['opp_name'], 'reason' => $reason]);
        }
    } catch (Exception $e) {}

    jsonResponse(['success' => true]);
}

// ==================== 内部财务：客户收款确认 ====================

// 仅 admin 和 finance_team 可操作
function ensureFinanceRole($pdo) {
    $userId = verifyToken();
    $r = $pdo->prepare("SELECT role FROM users WHERE id=?");
    $r->execute([$userId]);
    $role = (string)$r->fetchColumn();
    // admin / finance_team 默认放行
    if (in_array($role, ['admin', 'finance_team'], true)) return $userId;
    // 其它角色看 role_permissions.modules 是否分配了 'finance'（admin 在「角色权限」开启财务模块即可）
    try {
        $p = $pdo->prepare("SELECT modules FROM role_permissions WHERE role=?");
        $p->execute([$role]);
        $mods = json_decode((string)$p->fetchColumn(), true);
        if (is_array($mods) && in_array('finance', $mods, true)) return $userId;
    } catch (Throwable $e) {}
    jsonResponse(['success' => false, 'errorMessage' => '无权访问财务模块（请联系管理员在「角色权限」分配 finance）'], 403);
}

function handleConfirmOpportunityPayment($pdo, $input) {
    $userId = ensureFinanceRole($pdo);
    $id = (int)($input['id'] ?? 0);
    if (!$id) jsonResponse(['success' => false, 'errorMessage' => 'id required'], 400);
    $actualAmount = isset($input['actual_amount']) ? (float)$input['actual_amount'] : 0.0;
    $notes = trim((string)($input['confirmation_notes'] ?? ''));

    $row = $pdo->prepare("SELECT op.*, o.name as opp_name, o.owner as opp_owner FROM opportunity_payments op JOIN opportunities o ON op.opportunity_id=o.id WHERE op.id=?");
    $row->execute([$id]);
    $p = $row->fetch();
    if (!$p) jsonResponse(['success' => false, 'errorMessage' => '收款记录不存在'], 404);
    if ($p['status'] === 'confirmed') jsonResponse(['success' => false, 'errorMessage' => '该收款已确认'], 400);

    if ($actualAmount <= 0) $actualAmount = (float)$p['amount'];

    $upd = $pdo->prepare("UPDATE opportunity_payments SET status='confirmed', confirmed_by=?, confirmed_at=(datetime('now','+7 hours')), actual_amount=?, confirmation_notes=? WHERE id=?");
    $upd->execute([$userId, $actualAmount, $notes, $id]);

    // 通知商机 owner
    $ownerUserId = findUserIdByName($pdo, $p['opp_owner'] ?? '');
    if ($ownerUserId) {
        $confirmerName = getCurrentUserName($pdo);
        // 实际收款币种由 payment_method 推断（idr_* → IDR, rmb_* → CNY），
        // quotation_currency 是报价币种，跨币种收款时不能直接拿来当到账币种
        $method = strtolower((string)($p['payment_method'] ?? ''));
        $payCcy = strpos($method, 'idr') === 0 ? 'IDR'
            : (strpos($method, 'rmb') === 0 ? 'CNY' : (string)($p['quotation_currency'] ?: ''));
        $amountStr = number_format((float)$actualAmount, 0, '.', ',');
        $recordedStr = number_format((float)$p['amount'], 0, '.', ',');
        $diffTip = '';
        if (abs($actualAmount - (float)$p['amount']) > 0.001) {
            $diffTip = "（录入 {$recordedStr} / 实际到账 {$amountStr}）";
        }
        createNotification($pdo, $ownerUserId, 'payment_confirmed',
            '', '', '/opportunities?oppId=' . (int)$p['opportunity_id'] . '&tab=invoice',
            'opportunity', (int)$p['opportunity_id'],
            'payment_confirmed', [
                'oppName' => $p['opp_name'], 'confirmer' => $confirmerName,
                'currency' => $payCcy, 'amount' => $amountStr, 'diffTip' => $diffTip,
            ]);
    }

    // 尝试锁定商机毛利快照（若所有条件已就绪）
    maybeLockOpportunityProfit($pdo, (int)$p['opportunity_id']);

    // 全部付款已确认 → 自动开始交付（销售不再需要手动点"确认开始交付"）
    tryAutoStartDeliveryAfterPayment($pdo, (int)$p['opportunity_id'], $userId);

    // 已交付且全额结清 → 自动 pending_payment → completed，并停止后续催收
    try {
        $oid = (int)$p['opportunity_id'];
        $sumStmt = $pdo->prepare("SELECT COALESCE(SUM(actual_amount),0) FROM opportunity_payments WHERE opportunity_id=? AND status='confirmed'");
        $sumStmt->execute([$oid]);
        $paidSum = (float)$sumStmt->fetchColumn();
        $oRow = $pdo->prepare("SELECT total_amount, status, delivery_completed_at FROM opportunities WHERE id=?");
        $oRow->execute([$oid]);
        $oo = $oRow->fetch();
        if ($oo && (float)$oo['total_amount'] > 0 && $paidSum >= (float)$oo['total_amount']
            && !empty($oo['delivery_completed_at']) && $oo['status'] === 'pending_payment') {
            $pdo->prepare("UPDATE opportunities SET status='completed', status_changed_at=(datetime('now','+7 hours')), updated_at=(datetime('now','+7 hours')) WHERE id=?")->execute([$oid]);
            // 通知销售：尾款收齐，商机已完成
            if ($ownerUserId) {
                createNotification($pdo, $ownerUserId, 'opportunity_completed',
                    '', '', '/opportunities?oppId=' . $oid, 'opportunity', $oid,
                    'opportunity_completed', ['oppName' => $p['opp_name']]);
            }
        }
    } catch (Exception $e) { error_log('auto-complete-on-paid failed: ' . $e->getMessage()); }

    jsonResponse(['success' => true]);
}

function handleRevokeOpportunityPayment($pdo, $input) {
    $userId = ensureFinanceRole($pdo);
    $id = (int)($input['id'] ?? 0);
    $reason = trim((string)($input['reason'] ?? ''));
    if (!$id || $reason === '') jsonResponse(['success' => false, 'errorMessage' => 'id 和 reason 都必填'], 400);

    $row = $pdo->prepare("SELECT op.*, o.name as opp_name, o.owner as opp_owner FROM opportunity_payments op JOIN opportunities o ON op.opportunity_id=o.id WHERE op.id=?");
    $row->execute([$id]);
    $p = $row->fetch();
    if (!$p) jsonResponse(['success' => false, 'errorMessage' => '收款记录不存在'], 404);
    if ($p['status'] !== 'confirmed') jsonResponse(['success' => false, 'errorMessage' => '该收款当前不是已确认状态'], 400);

    $newNotes = trim(($p['confirmation_notes'] ?? '') . "\n[撤销 " . date('Y-m-d H:i') . "] " . $reason);
    $upd = $pdo->prepare("UPDATE opportunity_payments SET status='pending', confirmed_by=0, confirmed_at=NULL, actual_amount=0, confirmation_notes=? WHERE id=?");
    $upd->execute([$newNotes, $id]);

    // 通知商机 owner
    $ownerUserId = findUserIdByName($pdo, $p['opp_owner'] ?? '');
    if ($ownerUserId) {
        $operator = getCurrentUserName($pdo);
        createNotification($pdo, $ownerUserId, 'payment_revoked',
            '', '', '/opportunities?oppId=' . (int)$p['opportunity_id'] . '&tab=invoice',
            'opportunity', (int)$p['opportunity_id'],
            'payment_revoked', ['oppName' => $p['opp_name'], 'operator' => $operator, 'reason' => $reason]);
    }

    jsonResponse(['success' => true]);
}

// 内部财务看板：所有待确认收款
function handleGetPendingPaymentsForFinance($pdo) {
    ensureFinanceRole($pdo);
    $status = $_GET['status'] ?? 'pending'; // pending | confirmed | all
    $where = "1=1";
    $args = [];
    if ($status === 'pending') { $where .= " AND op.status='pending'"; }
    elseif ($status === 'confirmed') { $where .= " AND op.status='confirmed'"; }

    // 0% 首款（amount=0 或 payment_ratio='0%'）走销售经理审批，不进财务审核——排除
    $where .= " AND COALESCE(op.amount, 0) > 0 AND COALESCE(op.payment_ratio, '') NOT IN ('0%', '0')";
    // 商机终止退款记录不进收款确认列表
    $where .= " AND COALESCE(op.payment_type, 'receipt') <> 'refund'";

    // 仅显示已有付款凭证的行——上传走商机详情 invoice tab，财务这里专心审核
    // 优先按 payment_id 精确绑定；老数据 payment_id=0 的散凭证按 opportunity_id 兜底
    $where .= " AND EXISTS (SELECT 1 FROM opportunity_files f
                            WHERE f.file_type='payment_proof'
                              AND (f.payment_id = op.id OR (COALESCE(f.payment_id,0)=0 AND f.opportunity_id=op.opportunity_id)))";
    $sql = "SELECT op.*,
                   o.name as opportunity_name, o.owner as opportunity_owner,
                   o.customer_id as opp_customer_id,
                   c.name as customer_name,
                   c.short_name as customer_short_name,
                   c.group_name as customer_group_name,
                   pa.company_name as account_company, pa.bank_name as account_bank, pa.account_number, pa.account_name,
                   u.name as confirmed_by_name
            FROM opportunity_payments op
            JOIN opportunities o ON op.opportunity_id = o.id
            LEFT JOIN customers c ON o.customer_id = c.id
            LEFT JOIN payment_accounts pa ON op.account_id = pa.id
            LEFT JOIN users u ON op.confirmed_by = u.id
            WHERE $where
            ORDER BY op.created_at DESC
            LIMIT 500";
    $stmt = $pdo->prepare($sql);
    $stmt->execute($args);
    $rows = $stmt->fetchAll();

    // 按 payment_id 精确取凭证，散凭证（payment_id=0）按 opportunity_id 兜底
    if (!empty($rows)) {
        $oppIds = array_values(array_unique(array_map(fn($r) => (int)$r['opportunity_id'], $rows)));
        $payIds = array_values(array_unique(array_map(fn($r) => (int)$r['id'], $rows)));
        $byPay = []; $byOpp = [];
        if (!empty($oppIds)) {
            $ph = implode(',', array_fill(0, count($oppIds), '?'));
            $pStmt = $pdo->prepare("SELECT id, opportunity_id, payment_id, file_name, file_path, amount, notes, created_at
                                    FROM opportunity_files
                                    WHERE file_type='payment_proof' AND opportunity_id IN ($ph)
                                    ORDER BY created_at DESC");
            $pStmt->execute($oppIds);
            while ($f = $pStmt->fetch()) {
                $item = [
                    'id' => (int)$f['id'],
                    'file_name' => $f['file_name'],
                    'file_path' => $f['file_path'],
                    'amount' => (float)$f['amount'],
                    'notes' => $f['notes'],
                    'created_at' => $f['created_at'],
                    'payment_id' => (int)$f['payment_id'],
                    'url' => '/api/handler.php?action=serveFile&path=' . urlencode((string)$f['file_path']),
                ];
                if ((int)$f['payment_id'] > 0) {
                    $byPay[(int)$f['payment_id']][] = $item;
                } else {
                    $byOpp[(int)$f['opportunity_id']][] = $item;
                }
            }
            foreach ($rows as &$r) {
                $pid = (int)$r['id'];
                $r['proofs'] = $byPay[$pid] ?? ($byOpp[(int)$r['opportunity_id']] ?? []);
            }
        }
    }

    jsonResponse(['success' => true, 'data' => $rows]);
}

// ==================== 内部财务：发票申请 ====================

// 列表：待开 / 已开 / 全部
function handleGetInvoiceRequests($pdo) {
    ensureFinanceRole($pdo);
    $status = $_GET['status'] ?? 'pending'; // pending | issued | all
    $where = "op.invoice_status != ''";
    $args = [];
    if ($status === 'pending') { $where .= " AND op.invoice_status='pending'"; }
    elseif ($status === 'issued') { $where .= " AND op.invoice_status='issued'"; }

    $sql = "SELECT op.id, op.opportunity_id, op.amount, op.tax_amount, op.untaxed_amount,
                   op.quotation_currency, op.payment_method, op.receipt_customer_name,
                   op.billing_company, op.billing_tax_number, op.billing_address,
                   op.billing_phone, op.billing_bank_info, op.created_at,
                   op.invoice_status, op.invoice_files, op.invoice_issued_at,
                   op.invoice_issued_by_name, op.invoice_notes,
                   op.account_id,
                   pa.company_name as account_company_name,
                   pa.bank_name as account_bank_name,
                   pa.account_number as account_number,
                   pa.account_name as account_holder_name,
                   pa.type as account_type,
                   o.name as opportunity_name, o.owner as opportunity_owner,
                   c.name as customer_name
            FROM opportunity_payments op
            JOIN opportunities o ON op.opportunity_id=o.id
            LEFT JOIN customers c ON o.customer_id=c.id
            LEFT JOIN payment_accounts pa ON op.account_id=pa.id
            WHERE $where
            ORDER BY op.created_at DESC LIMIT 500";
    $stmt = $pdo->prepare($sql);
    $stmt->execute($args);
    $rows = $stmt->fetchAll();
    foreach ($rows as &$r) {
        $files = [];
        try { $files = json_decode((string)($r['invoice_files'] ?? '[]'), true) ?: []; } catch (Exception $e) {}
        foreach ($files as &$f) {
            if (!empty($f['file_path']) && empty($f['url'])) {
                $f['url'] = '/api/handler.php?action=serveFile&path=' . urlencode((string)$f['file_path']);
            }
        }
        $r['invoice_files'] = $files;
    }
    jsonResponse(['success' => true, 'data' => $rows]);
}

// 开票完成：上传凭证 + 标记 issued + 通知销售
function handleIssueInvoice($pdo, $input) {
    ensureFinanceRole($pdo);
    $id = (int)($input['id'] ?? 0);
    $notes = (string)($input['notes'] ?? '');
    $files = is_array($input['files'] ?? null) ? $input['files'] : [];
    if (!$id) jsonResponse(['success' => false, 'errorMessage' => 'id required'], 400);
    if (empty($files)) jsonResponse(['success' => false, 'errorMessage' => '请先上传发票凭证'], 400);

    $rowStmt = $pdo->prepare("SELECT op.*, o.name as opportunity_name, o.owner as opportunity_owner, o.id as opp_id
                              FROM opportunity_payments op
                              JOIN opportunities o ON op.opportunity_id=o.id
                              WHERE op.id=?");
    $rowStmt->execute([$id]);
    $row = $rowStmt->fetch();
    if (!$row) jsonResponse(['success' => false, 'errorMessage' => '记录不存在'], 404);
    if ($row['invoice_status'] === 'issued') jsonResponse(['success' => false, 'errorMessage' => '已开票，不可重复提交'], 400);
    if ($row['invoice_status'] === '') jsonResponse(['success' => false, 'errorMessage' => '该收据无发票申请'], 400);

    $userId = verifyToken();
    $uname = getCurrentUserName($pdo);

    $pdo->prepare("UPDATE opportunity_payments
                   SET invoice_status='issued', invoice_files=?, invoice_notes=?,
                       invoice_issued_at=(datetime('now','+7 hours')), invoice_issued_by=?, invoice_issued_by_name=?
                   WHERE id=?")
        ->execute([json_encode($files), $notes, $userId, $uname, $id]);

    // 通知商机销售
    try {
        $ownerId = findUserIdByName($pdo, $row['opportunity_owner'] ?? '');
        if ($ownerId) {
            $amt = number_format((float)$row['amount']);
            $ccy = $row['quotation_currency'] ?: '';
            createNotification($pdo, $ownerId, 'invoice_issued',
                '', '', '/opportunities?oppId=' . (int)$row['opp_id'] . '&tab=invoice',
                'opportunity', (int)$row['opp_id'],
                'invoice_issued', [
                    'oppName' => $row['opportunity_name'], 'currency' => $ccy,
                    'amount' => $amt, 'billingCompany' => $row['billing_company'],
                ]);
        }
    } catch (Exception $e) { error_log('notify invoice_issued failed: ' . $e->getMessage()); }

    jsonResponse(['success' => true]);
}

// 上传发票文件（普通 uploadFile 复用 opportunity_files 存，不在 invoice_files 里；本函数专为发票场景）
function handleUploadInvoiceFile($pdo, $input) {
    ensureFinanceRole($pdo);
    if (empty($_FILES['file'])) jsonResponse(['success' => false, 'errorMessage' => 'No file uploaded'], 400);
    $paymentId = (int)($_POST['payment_id'] ?? $input['payment_id'] ?? 0);
    $terminationId = (int)($_POST['termination_id'] ?? $input['termination_id'] ?? 0);
    // 退款凭证场景：还没有 payment 行（退款 confirmRefund 才生成负向 payment），所以 payment_id 允许为 0；
    // 此时按 termination_id 关联到商机，文件入 refunds/ 目录
    $oppId = 0;
    $folder = 'invoices';
    if ($paymentId > 0) {
        $row = $pdo->prepare("SELECT opportunity_id FROM opportunity_payments WHERE id=?");
        $row->execute([$paymentId]);
        $oppId = (int)($row->fetchColumn() ?: 0);
        if (!$oppId) jsonResponse(['success' => false, 'errorMessage' => '付款记录不存在'], 404);
    } elseif ($terminationId > 0) {
        $row = $pdo->prepare("SELECT opportunity_id FROM opportunity_terminations WHERE id=?");
        $row->execute([$terminationId]);
        $oppId = (int)($row->fetchColumn() ?: 0);
        if (!$oppId) jsonResponse(['success' => false, 'errorMessage' => '终止单不存在'], 404);
        $folder = 'refunds';
    } else {
        // 都没传：退款凭证临时场景（Modal 里还没拿到 termination_id 也允许，按 user 目录隔离）
        $folder = 'refunds/tmp';
        $oppId = (int)verifyToken();
    }

    $file = $_FILES['file'];
    if ($file['error'] !== UPLOAD_ERR_OK) jsonResponse(['success' => false, 'errorMessage' => 'File upload error: ' . $file['error']], 400);

    require_once __DIR__ . '/../includes/oss.php';
    $originalName = basename($file['name']);
    try {
        $up = uploadAttachment($pdo, $file['tmp_name'], $originalName, $folder, (string)$oppId);
        $relativePath = $up['path'];
    } catch (Exception $e) {
        jsonResponse(['success' => false, 'errorMessage' => 'Failed to save file: ' . $e->getMessage()], 500);
    }
    jsonResponse([
        'success' => true,
        'data' => [
            'file_name' => $originalName,
            'file_path' => $relativePath,
            'url' => '/api/handler.php?action=serveFile&path=' . urlencode($relativePath),
            'uploaded_at' => date('Y-m-d H:i:s'),
        ],
    ]);
}

// ==================== 内部财务：尾款追踪 ====================

// 聚合某商机的 应收 / 已确认到账 / 尾款
function computeTailPaymentRow(array $o) {
    $total = (float)($o['total_amount'] ?? 0);
    $paid = (float)($o['paid_confirmed'] ?? 0);
    $remaining = max(0.0, $total - $paid);
    $daysSinceDelivery = null;
    if (!empty($o['delivery_completed_at'])) {
        $ts = strtotime($o['delivery_completed_at']);
        if ($ts) $daysSinceDelivery = (int)floor((time() - $ts) / 86400);
    }
    // 是否还在交付中（未交付完成但已少收）：用签约时间作为"欠款天数"锚点
    $delivered = !empty($o['delivery_completed_at']);
    $daysSinceSigned = null;
    if (!$delivered && !empty($o['signed_at'])) {
        $ts2 = strtotime($o['signed_at']);
        if ($ts2) $daysSinceSigned = (int)floor((time() - $ts2) / 86400);
    }
    return [
        'total_amount' => $total,
        'paid_confirmed' => $paid,
        'remaining' => $remaining,
        'delivered' => $delivered,                       // true=交付完成待尾款，false=交付中已少收
        'stage_label' => $delivered ? '待尾款' : '交付中欠款',
        'days_since_delivery' => $daysSinceDelivery,
        'days_since_signed' => $daysSinceSigned,
        // 逾期：交付完成≥30天 未结清；或交付中欠款已签约≥30天未结清
        'is_overdue' => ($remaining > 0.001 && (
            ($daysSinceDelivery !== null && $daysSinceDelivery >= 30) ||
            ($daysSinceSigned !== null && $daysSinceSigned >= 30)
        )),
        'is_settled' => ($total > 0 && $remaining < 0.001),
    ];
}

// 列表：已交付完成的商机，展示应收/已收/尾款
function handleGetTailPayments($pdo) {
    ensureFinanceRole($pdo);
    $status = $_GET['status'] ?? 'pending'; // pending | overdue | settled | all

    // 纳入两类：① 交付完成待尾款（pending_payment/completed）② 交付中已少收（delivering，paid<total）
    $sql = "SELECT o.id, o.name, o.owner, o.currency, o.total_amount, o.status,
                   o.delivery_completed_at, o.signed_at, o.tail_payment_last_notified_at,
                   o.customer_id,
                   c.name as customer_name,
                   c.short_name as customer_short_name,
                   c.group_name as customer_group_name,
                   COALESCE((SELECT SUM(actual_amount) FROM opportunity_payments
                             WHERE opportunity_id=o.id AND status='confirmed'), 0) as paid_confirmed
            FROM opportunities o
            LEFT JOIN customers c ON o.customer_id = c.id
            WHERE (
                    (o.delivery_completed_at IS NOT NULL AND o.status IN ('pending_payment', 'completed'))
                    OR o.status = 'delivering'
                  )
            ORDER BY COALESCE(o.delivery_completed_at, o.signed_at) DESC
            LIMIT 1000";
    $rows = $pdo->query($sql)->fetchAll();

    $out = [];
    foreach ($rows as $r) {
        $agg = computeTailPaymentRow($r);
        $row = array_merge($r, $agg);
        // 交付中（未交付完成）的，只有真的少收（remaining>0）才纳入，避免把正常进行中的商机刷进来
        if (!$row['delivered'] && $row['remaining'] < 0.001) continue;
        if ($status === 'pending' && ($row['is_settled'] || $row['remaining'] < 0.001)) continue;
        if ($status === 'overdue' && !$row['is_overdue']) continue;
        if ($status === 'settled' && !$row['is_settled']) continue;
        $out[] = $row;
    }
    jsonResponse(['success' => true, 'data' => $out]);
}

// 手动触发对某商机的尾款提醒（财务点「提醒」按钮）
function handleRemindTailPayment($pdo, $input) {
    $userId = ensureFinanceRole($pdo);
    $oppId = (int)($input['id'] ?? 0);
    if (!$oppId) jsonResponse(['success' => false, 'errorMessage' => 'id required'], 400);
    $row = $pdo->prepare("SELECT o.*, c.name as customer_name,
                                 COALESCE((SELECT SUM(actual_amount) FROM opportunity_payments WHERE opportunity_id=o.id AND status='confirmed'), 0) as paid_confirmed
                          FROM opportunities o LEFT JOIN customers c ON o.customer_id=c.id WHERE o.id=?");
    $row->execute([$oppId]);
    $o = $row->fetch();
    if (!$o) jsonResponse(['success' => false, 'errorMessage' => '商机不存在'], 404);
    // 交付完成的（待尾款）和交付中已少收的，都允许催；只要还有欠款即可
    $agg = computeTailPaymentRow($o);
    if ($agg['remaining'] < 0.001) jsonResponse(['success' => false, 'errorMessage' => '该商机已结清'], 400);

    sendTailPaymentReminder($pdo, $o, $agg, false);
    jsonResponse(['success' => true]);
}

// 真正发送提醒：通知商机销售 + 销售经理 + 财务，并记录上次提醒时间
function sendTailPaymentReminder($pdo, array $o, array $agg, $isAuto) {
    $oppId = (int)$o['id'];
    $ccy = $o['currency'] ?: '';
    $remaining = $agg['remaining'];
    $days = $agg['days_since_delivery'];
    $tplK = $isAuto ? 'tail_payment_overdue_auto' : 'tail_payment_overdue_manual';
    $tplParams = [
        'oppName' => $o['name'],
        'customer' => $o['customer_name'] ?? '-',
        'days' => $days === null ? '?' : (string)$days,
        'remaining' => number_format($remaining, 2),
        'currency' => $ccy,
        'total' => number_format((float)$o['total_amount'], 2),
        'paid' => number_format((float)$o['paid_confirmed'], 2),
    ];
    $link = '/opportunities?oppId=' . $oppId . '&tab=invoice';

    $ownerUserId = findUserIdByName($pdo, $o['owner'] ?? '');
    if ($ownerUserId) {
        createNotification($pdo, $ownerUserId, 'tail_payment_overdue',
            '', '', $link, 'opportunity', $oppId, $tplK, $tplParams);
    }
    if ($ownerUserId > 0) {
        try {
            $mgrStmt = $pdo->prepare("SELECT st.manager_id FROM users u JOIN sales_teams st ON st.id = u.team_id WHERE u.id = ? LIMIT 1");
            $mgrStmt->execute([$ownerUserId]);
            $mgrId = (int)($mgrStmt->fetchColumn() ?: 0);
            if ($mgrId > 0 && $mgrId !== $ownerUserId) {
                createNotification($pdo, $mgrId, 'tail_payment_overdue',
                    '', '', $link, 'opportunity', $oppId, $tplK, $tplParams);
            }
        } catch (PDOException $e) {}
    }
    notifyByRoles($pdo, ['finance_team'], 'tail_payment_overdue',
        '', '', $link, 'opportunity', $oppId, $ownerUserId ?: 0, $tplK, $tplParams);

    try {
        $pdo->prepare("UPDATE opportunities SET tail_payment_last_notified_at=(datetime('now','+7 hours')) WHERE id=?")->execute([$oppId]);
    } catch (PDOException $e) {}
}

// 某商机是否已上传任一付款凭证
function opportunityHasPaymentProof($pdo, $oppId) {
    try {
        $stmt = $pdo->prepare("SELECT proof_files FROM opportunity_payments WHERE opportunity_id=?");
        $stmt->execute([$oppId]);
        while ($row = $stmt->fetch()) {
            $p = $row['proof_files'] ?? '';
            if ($p === '' || $p === '[]' || $p === null) continue;
            $arr = json_decode($p, true);
            if (is_array($arr) && count($arr) > 0) return true;
        }
        return false;
    } catch (PDOException $e) { return false; }
}

// 计算某商机办理资料「需提交/已提交」数
function computeOpportunityDocsStatus($pdo, $oppId) {
    $required = 0;
    $submitted = 0;
    try {
        $qs = $pdo->prepare("SELECT p.required_documents, qi.quantity FROM quotation_items qi LEFT JOIN products p ON qi.product_id=p.id WHERE qi.opportunity_id=?");
        $qs->execute([$oppId]);
        while ($r = $qs->fetch()) {
            $req = trim((string)($r['required_documents'] ?? ''));
            if ($req === '') continue;
            $parts = preg_split('/[;；\r\n]+/', $req);
            $parts = array_filter(array_map('trim', $parts));
            $required += count($parts);
        }
        $sc = $pdo->prepare("SELECT COUNT(*) FROM opportunity_documents WHERE opportunity_id=? AND status='submitted'");
        $sc->execute([$oppId]);
        $submitted = (int)$sc->fetchColumn();
    } catch (PDOException $e) {}
    return ['required' => $required, 'submitted' => $submitted];
}

// 每日 lazy 扫描：收据生成 ≥ 2 天 且 未上传付款凭证 且 距上次提醒 ≥ 1 天
function autoScanPaymentProofReminders($pdo) {
    try {
        // 扫描尚无凭证的付款记录 (create ≥ 2 days, last reminder null OR ≥ 1 天前)
        // "尚无凭证" 判定：opportunity_files 没有 file_type='payment_proof' 且对应商机的记录
        // （旧代码用 op.proof_files 列判断，但该列从未被实际写入；改用真正的文件表）
        $sql = "SELECT op.id, op.opportunity_id, op.amount, op.quotation_currency as currency, op.created_at,
                       o.name as opp_name, o.owner as opp_owner
                FROM opportunity_payments op
                JOIN opportunities o ON op.opportunity_id=o.id
                WHERE NOT EXISTS (
                    SELECT 1 FROM opportunity_files of
                    WHERE of.opportunity_id = op.opportunity_id AND of.file_type = 'payment_proof'
                )
                  AND op.amount > 0
                  AND op.created_at <= datetime('now','+7 hours','-2 days')
                  AND (op.last_proof_reminder_at IS NULL OR op.last_proof_reminder_at <= datetime('now','+7 hours','-1 day'))
                LIMIT 200";
        $rows = $pdo->query($sql)->fetchAll();
        foreach ($rows as $r) {
            $ownerId = findUserIdByName($pdo, $r['opp_owner'] ?? '');
            $amt = number_format((float)$r['amount']);
            $cur = $r['currency'] ?: 'IDR';
            $tplParams = ['oppName' => $r['opp_name'], 'currency' => $cur, 'amount' => $amt];
            $link = '/opportunities?oppId=' . (int)$r['opportunity_id'] . '&tab=payment';
            if ($ownerId) {
                createNotification($pdo, $ownerId, 'payment_proof_pending',
                    '', '', $link, 'opportunity', (int)$r['opportunity_id'], 'payment_proof_pending', $tplParams);
                try {
                    $mgr = $pdo->prepare("SELECT u.id FROM users u JOIN sales_teams st ON st.manager_id=u.id WHERE st.id IN (SELECT team_id FROM users WHERE id=?)");
                    $mgr->execute([$ownerId]);
                    $mid = (int)($mgr->fetchColumn() ?: 0);
                    if ($mid && $mid !== $ownerId) {
                        createNotification($pdo, $mid, 'payment_proof_pending',
                            '', '', $link, 'opportunity', (int)$r['opportunity_id'], 'payment_proof_pending', $tplParams);
                    }
                } catch (PDOException $e) {}
            }
            notifyByRoles($pdo, ['finance_team'], 'payment_proof_pending',
                '', '', $link, 'opportunity', (int)$r['opportunity_id'], $ownerId ?: 0, 'payment_proof_pending', $tplParams);
            // createNotification 已内置企微推送（双通道）
            try {
                $pdo->prepare("UPDATE opportunity_payments SET last_proof_reminder_at=(datetime('now','+7 hours')) WHERE id=?")->execute([$r['id']]);
            } catch (PDOException $e) {}
        }
    } catch (Exception $e) {
        error_log('autoScanPaymentProofReminders failed: ' . $e->getMessage());
    }
}

// ITK/ITAS 到期提醒：列表（收件箱「到期提醒」Tab）。按签证类型算应提醒提前量，
// E 开头 60 天内、B/C/D 开头 10 天内 视为"需关注"；已处理的排除。
function handleGetItkExpiryReminders($pdo) {
    verifyToken();
    $itkLead = function (string $visaIndex, string $permitNumber): int {
        $code = strtoupper(trim($visaIndex !== '' ? $visaIndex : $permitNumber));
        $first = $code !== '' ? $code[0] : '';
        return $first === 'E' ? 60 : 10;
    };
    // 签证类型归类（用于到期提醒的分类 Tab），按 index/permit 开头字母：
    //   voa 落地签        B 开头
    //   business 商务签   C 开头
    //   multi 多次往返签  D 开头
    //   work 工作签       E23
    //   investment 投资签 E28 / E31（含家属-投资）
    //   other            识别不到，只进「全部」
    $itkCategory = function (string $visaIndex, string $permitNumber): string {
        $code = strtoupper(trim($visaIndex !== '' ? $visaIndex : $permitNumber));
        if ($code === '') return 'other';
        $first = $code[0];
        if ($first === 'B') return 'voa';
        if ($first === 'C') return 'business';
        if ($first === 'D') return 'multi';
        if (strpos($code, 'E23') === 0) return 'work';
        if (preg_match('/^E(28|31)/', $code)) return 'investment';
        return 'other';
    };
    $sql = "SELECT a.id, a.file_path, a.filename, a.stay_expiry, a.permit_number, a.visa_index,
                   a.applicant_name, a.passport_number, a.expiry_handled_at, a.expiry_handled_by,
                   a.matched_applicant_idx,
                   o.name as opp_name,
                   c.group_name as cust_group, c.name as cust_name, c.short_name as cust_short,
                   dt.service_name as task_service, dt.applicants as task_applicants
            FROM mailbox_attachments a
            LEFT JOIN opportunities o ON a.matched_opportunity_id = o.id
            LEFT JOIN customers c ON o.customer_id = c.id
            LEFT JOIN delivery_tasks dt ON a.matched_task_id = dt.id
            WHERE a.stay_expiry IS NOT NULL AND a.stay_expiry != ''
              AND a.status != 'ignored'
              AND a.kind != 'evisa'
              AND a.expiry_handled_at IS NULL
            ORDER BY date(a.stay_expiry) ASC
            LIMIT 500";
    $rows = $pdo->query($sql)->fetchAll();
    $out = [];
    foreach ($rows as $r) {
        $expiry = substr((string)$r['stay_expiry'], 0, 10);
        $daysLeft = (int)floor((strtotime($expiry) - strtotime(date('Y-m-d'))) / 86400);
        $applicantName = (string)($r['applicant_name'] ?? '');
        if ($applicantName === '' && !empty($r['matched_applicant_idx']) && !empty($r['task_applicants'])) {
            $aps = json_decode((string)$r['task_applicants'], true);
            if (is_array($aps)) foreach ($aps as $ap) {
                if ((int)($ap['idx'] ?? 0) === (int)$r['matched_applicant_idx']) {
                    $applicantName = (string)($ap['name'] ?? ($ap['name_zh'] ?? $ap['name_pinyin'] ?? ''));
                    break;
                }
            }
        }
        $custGroup = (string)($r['cust_group'] ?: $r['cust_short'] ?: $r['cust_name'] ?: ($r['opp_name'] ?? '未关联客户'));
        $visaType = (string)($r['visa_index'] ?? '');
        if ($visaType === '' && !empty($r['task_service']) && preg_match('/\b([B-E]\d{1,3}[A-Z]?)\b/', (string)$r['task_service'], $mm)) $visaType = $mm[1];
        if ($visaType === '') $visaType = (string)($r['permit_number'] ?? '-');
        $lead = $itkLead((string)($r['visa_index'] ?? ''), (string)($r['permit_number'] ?? ''));
        $out[] = [
            'id' => (int)$r['id'],
            'customer_group' => $custGroup,
            'applicant_name' => $applicantName ?: '-',
            'passport_number' => (string)($r['passport_number'] ?? ''),
            'visa_type' => $visaType,
            'category' => $itkCategory((string)($r['visa_index'] ?? ''), (string)($r['permit_number'] ?? '')),
            'permit_number' => (string)($r['permit_number'] ?? ''),
            'stay_expiry' => $expiry,
            'days_left' => $daysLeft,
            'lead_days' => $lead,
            'due' => ($daysLeft <= $lead),         // 已进入需提醒窗口
            'expired' => ($daysLeft < 0),
            'file_url' => '/api/handler.php?action=serveFile&path=' . urlencode((string)$r['file_path']),
            'filename' => (string)($r['filename'] ?? ''),
        ];
    }
    jsonResponse(['success' => true, 'data' => $out]);
}

// 标记某条 ITK 到期提醒为已处理（不再出现在列表）
function handleMarkItkExpiryHandled($pdo, $input) {
    $userId = verifyToken();
    $id = (int)($input['id'] ?? 0);
    if (!$id) jsonResponse(['success' => false, 'errorMessage' => 'id required'], 400);
    $handled = !isset($input['handled']) || !empty($input['handled']); // 默认置为已处理；传 handled=false 可撤销
    $uname = getCurrentUserName($pdo);
    if ($handled) {
        $pdo->prepare("UPDATE mailbox_attachments SET expiry_handled_at=(datetime('now','+7 hours')), expiry_handled_by=? WHERE id=?")
            ->execute([$uname, $id]);
    } else {
        $pdo->prepare("UPDATE mailbox_attachments SET expiry_handled_at=NULL, expiry_handled_by='' WHERE id=?")
            ->execute([$id]);
    }
    jsonResponse(['success' => true]);
}

function autoScanDocsReminders($pdo) {
    try {
        $sql = "SELECT o.id, o.name, o.owner
                FROM opportunities o
                WHERE o.status NOT IN ('delivering', 'pending_payment', 'completed', 'lost', 'cancelled')
                  AND (o.docs_reminder_last_at IS NULL OR o.docs_reminder_last_at <= datetime('now','+7 hours','-1 day'))
                LIMIT 200";
        $rows = $pdo->query($sql)->fetchAll();
        foreach ($rows as $o) {
            if (!opportunityHasPaymentProof($pdo, (int)$o['id'])) continue;
            $ds = computeOpportunityDocsStatus($pdo, (int)$o['id']);
            if ($ds['required'] === 0) continue; // 未配置要求，跳过
            if ($ds['submitted'] >= $ds['required']) continue;
            $ownerId = findUserIdByName($pdo, $o['owner'] ?? '');
            if (!$ownerId) continue;
            $remain = $ds['required'] - $ds['submitted'];
            if (!isNotifEnabled($pdo, 'docs_pending')) continue;
            // 仅站内信（不推送企微），避免每日打扰
            try {
                $ins = $pdo->prepare("INSERT INTO notifications (user_id, type, title, content, link_url, ref_type, ref_id) VALUES (?, ?, ?, ?, ?, ?, ?)");
                $ins->execute([
                    (int)$ownerId,
                    'docs_pending',
                    "办理资料未齐：{$o['name']}",
                    "尚有 {$remain} 项客户资料未提交，付款已完成，请尽快推进客户补齐资料以进入交付。",
                    '/opportunities?oppId=' . (int)$o['id'] . '&tab=documents',
                    'opportunity',
                    (int)$o['id'],
                ]);
            } catch (PDOException $e) {}
            try {
                $pdo->prepare("UPDATE opportunities SET docs_reminder_last_at=(datetime('now','+7 hours')) WHERE id=?")->execute([(int)$o['id']]);
            } catch (PDOException $e) {}
        }
    } catch (Exception $e) {
        error_log('autoScanDocsReminders failed: ' . $e->getMessage());
    }
}

// ==================== OPPORTUNITY FOLLOWUPS ====================

function handleGetOpportunityFollowups($pdo) {
    $oppId = (int)($_GET['opportunity_id'] ?? 0);
    if (!$oppId) jsonResponse(['success' => false, 'errorMessage' => 'opportunity_id required'], 400);
    $stmt = $pdo->prepare("SELECT * FROM opportunity_followups WHERE opportunity_id=? ORDER BY created_at DESC LIMIT 500");
    $stmt->execute([$oppId]);
    jsonResponse(['success' => true, 'data' => $stmt->fetchAll()]);
}

function handleAddOpportunityFollowup($pdo, $input) {
    $userId = verifyToken();
    $oppId = (int)($input['opportunity_id'] ?? 0);
    $content = trim((string)($input['content'] ?? ''));
    if (!$oppId) jsonResponse(['success' => false, 'errorMessage' => 'opportunity_id required'], 400);
    if ($content === '') jsonResponse(['success' => false, 'errorMessage' => '跟进内容不能为空'], 400);
    $uname = getCurrentUserName($pdo);
    $pdo->prepare("INSERT INTO opportunity_followups (opportunity_id, content, author_id, author_name, created_at) VALUES (?, ?, ?, ?, (datetime('now','+7 hours')))")
        ->execute([$oppId, $content, $userId, $uname]);
    jsonResponse(['success' => true, 'id' => (int)$pdo->lastInsertId()]);
}

function handleDeleteOpportunityFollowup($pdo, $input) {
    $userId = verifyToken();
    $id = (int)($input['id'] ?? 0);
    if (!$id) jsonResponse(['success' => false, 'errorMessage' => 'id required'], 400);
    // 仅作者或管理员可删
    $owner = $pdo->prepare("SELECT author_id FROM opportunity_followups WHERE id=?");
    $owner->execute([$id]);
    $authorId = (int)$owner->fetchColumn();
    if (!isUserAdmin($pdo, $userId) && $authorId !== $userId) {
        jsonResponse(['success' => false, 'errorMessage' => 'forbidden'], 403);
    }
    $pdo->prepare("DELETE FROM opportunity_followups WHERE id=?")->execute([$id]);
    jsonResponse(['success' => true]);
}

// 每日 lazy 扫描：交付完成 ≥ 30 天 且 未结清 且 距上次提醒 ≥ 7 天 → 自动提醒
// 在 finalizeOperationLog 的 prune 同一个节流窗口里顺带调一次，避免再单开 cron
function autoScanTailPaymentReminders($pdo) {
    try {
        // 阶梯催收阈值（单位：天，从 delivery_completed_at 起算），可在系统设置改
        $firstDays = (int)(getSystemSetting($pdo, 'tail_payment_first_days', '7') ?: 7);
        $managerDays = (int)(getSystemSetting($pdo, 'tail_payment_escalate_manager_days', '14') ?: 14);
        $financeDays = (int)(getSystemSetting($pdo, 'tail_payment_escalate_finance_days', '21') ?: 21);
        // 候选：交付完成 ≥ 第一档天数；距上次提醒 ≥ 7 天（避免刷屏）
        $sql = "SELECT o.*, c.name as customer_name,
                       COALESCE((SELECT SUM(actual_amount) FROM opportunity_payments WHERE opportunity_id=o.id AND status='confirmed'), 0) as paid_confirmed
                FROM opportunities o
                LEFT JOIN customers c ON o.customer_id = c.id
                WHERE o.delivery_completed_at IS NOT NULL
                  AND o.delivery_completed_at <= datetime('now','+7 hours','-' || ? || ' days')
                  AND (o.tail_payment_last_notified_at IS NULL
                       OR o.tail_payment_last_notified_at <= datetime('now','+7 hours','-7 days'))
                LIMIT 200";
        $st = $pdo->prepare($sql);
        $st->execute([$firstDays]);
        $rows = $st->fetchAll();
        foreach ($rows as $o) {
            $agg = computeTailPaymentRow($o);
            if ($agg['remaining'] < 0.001) continue; // 已结清
            $days = $agg['days_since_delivery'] ?? 0;
            // 决定通知谁：D+first..manager-1 仅销售；manager..finance-1 销售+经理；finance+ 销售+经理+财务
            $stage = $days >= $financeDays ? 'finance' : ($days >= $managerDays ? 'manager' : 'sales');
            sendTailPaymentReminderStaged($pdo, $o, $agg, $stage);
        }
    } catch (Exception $e) {
        error_log('autoScanTailPaymentReminders failed: ' . $e->getMessage());
    }
}

// 阶梯催收：sales / manager / finance 三档分别决定通知谁
function sendTailPaymentReminderStaged($pdo, array $o, array $agg, string $stage): void {
    $oppId = (int)$o['id'];
    $ccy = $o['currency'] ?: '';
    $remaining = $agg['remaining'];
    $days = $agg['days_since_delivery'];
    $tplK = $stage === 'finance' ? 'tail_payment_overdue_stage_3' : ($stage === 'manager' ? 'tail_payment_overdue_stage_2' : 'tail_payment_overdue_stage_1');
    $tplParams = [
        'oppName' => $o['name'],
        'customer' => $o['customer_name'] ?? '-',
        'days' => $days === null ? '?' : (string)$days,
        'remaining' => number_format($remaining, 2),
        'currency' => $ccy,
        'total' => number_format((float)$o['total_amount'], 2),
        'paid' => number_format((float)$o['paid_confirmed'], 2),
    ];
    $link = '/opportunities?oppId=' . $oppId . '&tab=invoice';

    $ownerUserId = findUserIdByName($pdo, $o['owner'] ?? '');
    if ($ownerUserId) {
        createNotification($pdo, $ownerUserId, 'tail_payment_overdue',
            '', '', $link, 'opportunity', $oppId, $tplK, $tplParams);
    }
    if ($stage === 'manager' || $stage === 'finance') {
        if ($ownerUserId > 0) {
            try {
                $mgr = $pdo->prepare("SELECT st.manager_id FROM users u JOIN sales_teams st ON st.id = u.team_id WHERE u.id = ? LIMIT 1");
                $mgr->execute([$ownerUserId]);
                $mgrId = (int)($mgr->fetchColumn() ?: 0);
                if ($mgrId > 0 && $mgrId !== $ownerUserId) {
                    createNotification($pdo, $mgrId, 'tail_payment_overdue',
                        '', '', $link, 'opportunity', $oppId, $tplK, $tplParams);
                }
            } catch (PDOException $e) {}
        }
    }
    if ($stage === 'finance') {
        notifyByRoles($pdo, ['finance_team'], 'tail_payment_overdue',
            '', '', $link, 'opportunity', $oppId, $ownerUserId ?: 0, $tplK, $tplParams);
    }
    try {
        $pdo->prepare("UPDATE opportunities SET tail_payment_last_notified_at=(datetime('now','+7 hours')) WHERE id=?")->execute([$oppId]);
    } catch (PDOException $e) {}
}

// ==================== 供应商管理 ====================

function handleGetVendors($pdo) {
    $where = "1=1";
    $args = [];
    if (!empty($_GET['status'])) { $where .= " AND status=?"; $args[] = $_GET['status']; }
    if (!empty($_GET['currency'])) { $where .= " AND currency=?"; $args[] = $_GET['currency']; }
    if (!empty($_GET['keyword'])) {
        $where .= " AND (name LIKE ? OR code LIKE ? OR contact_person LIKE ? OR phone LIKE ?)";
        $kw = '%' . $_GET['keyword'] . '%';
        $args[] = $kw; $args[] = $kw; $args[] = $kw; $args[] = $kw;
    }
    $stmt = $pdo->prepare("SELECT v.*,
                                  (SELECT COUNT(*) FROM vendor_categories vc WHERE vc.vendor_id=v.id) as category_count,
                                  (SELECT GROUP_CONCAT(category, ',') FROM vendor_categories vc WHERE vc.vendor_id=v.id) as categories_csv
                           FROM vendors v WHERE $where ORDER BY v.created_at DESC LIMIT 500");
    $stmt->execute($args);
    $rows = $stmt->fetchAll();
    foreach ($rows as &$r) {
        $r['categories'] = $r['categories_csv'] ? array_values(array_filter(explode(',', $r['categories_csv']))) : [];
        unset($r['categories_csv']);
    }
    jsonResponse(['success' => true, 'data' => $rows]);
}

function handleGetVendor($pdo) {
    $id = (int)($_GET['id'] ?? 0);
    if (!$id) jsonResponse(['success' => false, 'errorMessage' => 'id required'], 400);
    $stmt = $pdo->prepare("SELECT * FROM vendors WHERE id=?");
    $stmt->execute([$id]);
    $v = $stmt->fetch();
    if (!$v) jsonResponse(['success' => false, 'errorMessage' => '供应商不存在'], 404);
    $cs = $pdo->prepare("SELECT category FROM vendor_categories WHERE vendor_id=? ORDER BY category");
    $cs->execute([$id]);
    $v['categories'] = array_column($cs->fetchAll(), 'category');
    jsonResponse(['success' => true, 'data' => $v]);
}

function handleSaveVendor($pdo, $input) {
    ensureFinanceRole($pdo);
    $id = (int)($input['id'] ?? 0);
    $name = trim((string)($input['name'] ?? ''));
    if ($name === '') jsonResponse(['success' => false, 'errorMessage' => '名称必填'], 400);
    $fields = [
        'name' => $name,
        'code' => (string)($input['code'] ?? ''),
        'contact_person' => (string)($input['contact_person'] ?? ''),
        'phone' => (string)($input['phone'] ?? ''),
        'email' => (string)($input['email'] ?? ''),
        'address' => (string)($input['address'] ?? ''),
        'currency' => (string)($input['currency'] ?? 'IDR'),
        'settlement_bank_name' => (string)($input['settlement_bank_name'] ?? ''),
        'settlement_account_name' => (string)($input['settlement_account_name'] ?? ''),
        'settlement_account_number' => (string)($input['settlement_account_number'] ?? ''),
        'settlement_bank_branch' => (string)($input['settlement_bank_branch'] ?? ''),
        'notes' => (string)($input['notes'] ?? ''),
        'status' => (string)($input['status'] ?? 'active'),
    ];
    $categories = $input['categories'] ?? null; // 可选，若传则全量重写
    if ($id > 0) {
        $sets = [];
        $vals = [];
        foreach ($fields as $k => $v) { $sets[] = "$k=?"; $vals[] = $v; }
        $vals[] = $id;
        $sql = "UPDATE vendors SET " . implode(',', $sets) . ", updated_at=(datetime('now','+7 hours')) WHERE id=?";
        $pdo->prepare($sql)->execute($vals);
        if (is_array($categories)) syncVendorCategories($pdo, $id, $categories);
        jsonResponse(['success' => true, 'id' => $id]);
    } else {
        $cols = array_keys($fields);
        $place = implode(',', array_fill(0, count($cols), '?'));
        $sql = "INSERT INTO vendors (" . implode(',', $cols) . ") VALUES ($place)";
        $pdo->prepare($sql)->execute(array_values($fields));
        $newId = (int)$pdo->lastInsertId();
        if (is_array($categories)) syncVendorCategories($pdo, $newId, $categories);
        jsonResponse(['success' => true, 'id' => $newId]);
    }
}

// 全量重写某供应商的覆盖分类
function syncVendorCategories($pdo, $vendorId, array $categories) {
    try {
        $pdo->prepare("DELETE FROM vendor_categories WHERE vendor_id=?")->execute([$vendorId]);
        $ins = $pdo->prepare("INSERT OR IGNORE INTO vendor_categories (vendor_id, category) VALUES (?, ?)");
        foreach ($categories as $c) {
            $c = trim((string)$c);
            if ($c === '') continue;
            $ins->execute([(int)$vendorId, $c]);
        }
    } catch (PDOException $e) { error_log('syncVendorCategories failed: ' . $e->getMessage()); }
}

function handleDeleteVendor($pdo, $input) {
    ensureFinanceRole($pdo);
    $id = (int)($input['id'] ?? 0);
    if (!$id) jsonResponse(['success' => false, 'errorMessage' => 'id required'], 400);
    // 有已发生的成本 / 结算 → 软删除（保留历史可查）
    $used = 0;
    try {
        $c1 = $pdo->prepare("SELECT COUNT(*) FROM task_costs WHERE vendor_id=?");
        $c1->execute([$id]);
        $used += (int)$c1->fetchColumn();
        $c2 = $pdo->prepare("SELECT COUNT(*) FROM vendor_settlements WHERE vendor_id=?");
        $c2->execute([$id]);
        $used += (int)$c2->fetchColumn();
    } catch (PDOException $e) {}
    if ($used > 0) {
        $pdo->prepare("UPDATE vendors SET status='inactive', updated_at=(datetime('now','+7 hours')) WHERE id=?")->execute([$id]);
        jsonResponse(['success' => true, 'message' => '已停用（存在历史成本/结算记录，不能硬删除）']);
    } else {
        // 清掉分类映射 + 删主记录
        try { $pdo->prepare("DELETE FROM vendor_categories WHERE vendor_id=?")->execute([$id]); } catch (PDOException $e) {}
        try { $pdo->prepare("DELETE FROM product_vendors WHERE vendor_id=?")->execute([$id]); } catch (PDOException $e) {}
        $pdo->prepare("DELETE FROM vendors WHERE id=?")->execute([$id]);
        jsonResponse(['success' => true]);
    }
}

// 某服务可选的供应商：通过 products.category 映射到 vendor_categories
// 返回结构保持与旧 product_vendors 风格一致（vendor_id / vendor_name / vendor_currency / default_cost），
// 便于前端 cost modal 直接消费
function handleGetProductVendors($pdo) {
    $pid = (int)($_GET['product_id'] ?? 0);
    if (!$pid) jsonResponse(['success' => false, 'errorMessage' => 'product_id required'], 400);
    $ps = $pdo->prepare("SELECT category, cost_price FROM products WHERE id=?");
    $ps->execute([$pid]);
    $p = $ps->fetch();
    if (!$p) jsonResponse(['success' => true, 'data' => []]);
    $category = trim((string)($p['category'] ?? ''));
    $costPrice = (float)($p['cost_price'] ?? 0);
    if ($category === '') jsonResponse(['success' => true, 'data' => []]);
    $stmt = $pdo->prepare("SELECT v.id as vendor_id, v.name as vendor_name, v.currency as vendor_currency, v.status as vendor_status
                           FROM vendor_categories vc
                           JOIN vendors v ON vc.vendor_id=v.id
                           WHERE vc.category=? AND v.status='active'
                           ORDER BY v.name ASC");
    $stmt->execute([$category]);
    $rows = $stmt->fetchAll();
    foreach ($rows as &$r) {
        // 默认成本统一来自 products.cost_price；前端可覆盖
        $r['default_cost'] = $costPrice;
        $r['notes'] = '';
    }
    jsonResponse(['success' => true, 'data' => $rows]);
}

// 某供应商覆盖的所有服务（按 category 聚合）
function handleGetVendorProducts($pdo) {
    $vid = (int)($_GET['vendor_id'] ?? 0);
    if (!$vid) jsonResponse(['success' => false, 'errorMessage' => 'vendor_id required'], 400);
    $cats = $pdo->prepare("SELECT category FROM vendor_categories WHERE vendor_id=?");
    $cats->execute([$vid]);
    $catList = array_column($cats->fetchAll(), 'category');
    if (empty($catList)) jsonResponse(['success' => true, 'data' => []]);
    $place = implode(',', array_fill(0, count($catList), '?'));
    $stmt = $pdo->prepare("SELECT id as product_id, name_zh as product_name, code as product_code, category, subcategory, cost_price as default_cost
                           FROM products
                           WHERE status='active' AND category IN ($place)
                           ORDER BY category, name_zh");
    $stmt->execute($catList);
    jsonResponse(['success' => true, 'data' => $stmt->fetchAll()]);
}

function handleLinkProductVendor($pdo, $input) {
    ensureFinanceRole($pdo);
    $pid = (int)($input['product_id'] ?? 0);
    $vid = (int)($input['vendor_id'] ?? 0);
    if (!$pid || !$vid) jsonResponse(['success' => false, 'errorMessage' => 'product_id 和 vendor_id 必填'], 400);
    $cost = (float)($input['default_cost'] ?? 0);
    $notes = (string)($input['notes'] ?? '');
    // upsert
    $existing = $pdo->prepare("SELECT id FROM product_vendors WHERE product_id=? AND vendor_id=?");
    $existing->execute([$pid, $vid]);
    $eid = (int)$existing->fetchColumn();
    if ($eid > 0) {
        $pdo->prepare("UPDATE product_vendors SET default_cost=?, notes=? WHERE id=?")
            ->execute([$cost, $notes, $eid]);
        jsonResponse(['success' => true, 'id' => $eid, 'updated' => true]);
    } else {
        $pdo->prepare("INSERT INTO product_vendors (product_id, vendor_id, default_cost, notes) VALUES (?, ?, ?, ?)")
            ->execute([$pid, $vid, $cost, $notes]);
        jsonResponse(['success' => true, 'id' => (int)$pdo->lastInsertId()]);
    }
}

function handleUnlinkProductVendor($pdo, $input) {
    ensureFinanceRole($pdo);
    $id = (int)($input['id'] ?? 0);
    if (!$id) jsonResponse(['success' => false, 'errorMessage' => 'id required'], 400);
    $pdo->prepare("DELETE FROM product_vendors WHERE id=?")->execute([$id]);
    jsonResponse(['success' => true]);
}

// ==================== TASK COSTS (交付任务成本) ====================

// 查询某任务已登记的成本明细
function handleGetTaskCosts($pdo) {
    $taskId = (int)($_GET['task_id'] ?? 0);
    if (!$taskId) jsonResponse(['success' => false, 'errorMessage' => 'task_id required'], 400);
    $stmt = $pdo->prepare("SELECT tc.*, v.name as vendor_name, v.currency as vendor_currency
                           FROM task_costs tc
                           LEFT JOIN vendors v ON tc.vendor_id=v.id
                           WHERE tc.task_id=?
                           ORDER BY tc.status='pending' DESC, tc.created_at DESC");
    $stmt->execute([$taskId]);
    jsonResponse(['success' => true, 'data' => $stmt->fetchAll()]);
}

// 执行人提交该任务的成本明细（可多条；支持替换已有 pending 记录）
function handleSubmitTaskCosts($pdo, $input) {
    $userId = verifyToken();
    $taskId = (int)($input['task_id'] ?? 0);
    $items = $input['items'] ?? [];
    if (!$taskId) jsonResponse(['success' => false, 'errorMessage' => 'task_id required'], 400);
    if (!is_array($items)) $items = [];

    $t = $pdo->prepare("SELECT * FROM delivery_tasks WHERE id=?");
    $t->execute([$taskId]);
    $task = $t->fetch();
    if (!$task) jsonResponse(['success' => false, 'errorMessage' => 'Task not found'], 404);
    if ((int)$task['assigned_to'] !== $userId && !isUserAdmin($pdo, $userId)) {
        jsonResponse(['success' => false, 'errorMessage' => 'forbidden'], 403);
    }

    $uname = getCurrentUserName($pdo);
    // 删除此任务下尚未结算的记录（允许重新提交）；已加入结算批次的保留
    $pdo->prepare("DELETE FROM task_costs WHERE task_id=? AND status='pending' AND (settlement_batch_id=0 OR settlement_batch_id IS NULL)")
        ->execute([$taskId]);

    $ins = $pdo->prepare("INSERT INTO task_costs
        (task_id, opportunity_id, product_id, vendor_id, amount, currency, status, proof_files, notes, submitted_by, submitted_by_name)
        VALUES (?, ?, ?, ?, ?, ?, 'pending', ?, ?, ?, ?)");

    $count = 0;
    foreach ($items as $it) {
        $amount = (float)($it['amount'] ?? 0);
        $vendorId = (int)($it['vendor_id'] ?? 0);
        $productId = (int)($it['product_id'] ?? ($task['product_id'] ?? 0));
        $currency = (string)($it['currency'] ?? 'IDR');
        // 金额为 0 时允许不选供应商（自营/无外部成本）
        if ($amount > 0 && !$vendorId) continue;
        $proof = is_array($it['proof_files'] ?? null) ? json_encode($it['proof_files']) : '[]';
        $notes = (string)($it['notes'] ?? '');
        $ins->execute([
            $taskId, (int)$task['opportunity_id'], $productId, $vendorId,
            $amount, $currency, $proof, $notes, $userId, $uname,
        ]);
        $count++;
    }

    jsonResponse(['success' => true, 'saved' => $count]);
}

// 财务撤回某条成本（仅 pending 且未加入结算批次）
function handleCancelTaskCost($pdo, $input) {
    ensureFinanceRole($pdo);
    $id = (int)($input['id'] ?? 0);
    $reason = trim((string)($input['reason'] ?? ''));
    if (!$id) jsonResponse(['success' => false, 'errorMessage' => 'id required'], 400);
    if ($reason === '') jsonResponse(['success' => false, 'errorMessage' => '请填写撤回原因'], 400);

    $row = $pdo->prepare("SELECT tc.*, dt.service_name, dt.opportunity_name, dt.assigned_to, dt.assigned_to_name,
                                 o.owner as opp_owner
                          FROM task_costs tc
                          JOIN delivery_tasks dt ON tc.task_id=dt.id
                          LEFT JOIN opportunities o ON tc.opportunity_id=o.id
                          WHERE tc.id=?");
    $row->execute([$id]);
    $cost = $row->fetch();
    if (!$cost) jsonResponse(['success' => false, 'errorMessage' => '成本记录不存在'], 404);
    if ($cost['status'] !== 'pending' || (int)$cost['settlement_batch_id'] > 0) {
        jsonResponse(['success' => false, 'errorMessage' => '该记录已结算，不能撤回'], 400);
    }

    $userId = verifyToken();
    $pdo->prepare("UPDATE task_costs SET status='cancelled', cancelled_reason=?, cancelled_by=?, cancelled_at=(datetime('now','+7 hours')), updated_at=(datetime('now','+7 hours')) WHERE id=?")
        ->execute([$reason, $userId, $id]);

    // 通知原执行人 + 该商机销售 + 财务组
    try {
        $svc = $cost['service_name'] ?: '交付任务';
        $opn = $cost['opportunity_name'] ?: '';
        $amt = number_format((float)$cost['amount']);
        $cur = $cost['currency'] ?: 'IDR';
        $link = '/delivery-exec';
        if ((int)$cost['assigned_to'] > 0) {
            createNotification($pdo, (int)$cost['assigned_to'], 'task_cost_cancelled',
                '', '', $link, 'delivery_task', (int)$cost['task_id'],
                'task_cost_cancelled_executor', ['svc' => $svc, 'oppName' => $opn, 'currency' => $cur, 'amount' => $amt, 'reason' => $reason]);
        }
        $ownerUserId = findUserIdByName($pdo, $cost['opp_owner'] ?? '');
        if ($ownerUserId) {
            createNotification($pdo, $ownerUserId, 'task_cost_cancelled',
                '', '', '/opportunities?oppId=' . (int)$cost['opportunity_id'] . '&tab=delivery',
                'opportunity', (int)$cost['opportunity_id'],
                'task_cost_cancelled_sales', ['svc' => $svc, 'oppName' => $opn, 'reason' => $reason]);
        }
        notifyByRoles($pdo, ['finance_team'], 'task_cost_cancelled',
            '', '', '/finance/settlements', 'delivery_task', (int)$cost['task_id'], $userId,
            'task_cost_cancelled_finance', ['svc' => $svc, 'oppName' => $opn, 'reason' => $reason]);
    } catch (Exception $e) { error_log('notify task_cost_cancelled failed: ' . $e->getMessage()); }

    jsonResponse(['success' => true]);
}

// ==================== VENDOR SETTLEMENTS (供应商结算) ====================

// 按供应商汇总待结算金额
/**
 * 撤销单条 pending 任务成本（未进结算批次前可撤销）。
 * 权限：admin / finance_team / 成本的提交人（执行人）。
 */
function handleDeleteTaskCost($pdo, $input) {
    $userId = verifyToken();
    $id = (int)($input['id'] ?? 0);
    if (!$id) jsonResponse(['success' => false, 'errorMessage' => 'id required'], 400);
    $s = $pdo->prepare("SELECT id, status, settlement_batch_id, submitted_by FROM task_costs WHERE id=?");
    $s->execute([$id]);
    $row = $s->fetch();
    if (!$row) jsonResponse(['success' => false, 'errorMessage' => '记录不存在'], 404);
    // 已在结算批次或已落账的不可撤销
    if ((string)$row['status'] !== 'pending' || (int)($row['settlement_batch_id'] ?? 0) > 0) {
        jsonResponse(['success' => false, 'errorMessage' => '该成本已进入结算批次或已落账，不可撤销；如需修改请先由财务撤销批次'], 400);
    }
    // 权限：admin / finance_team / 提交人
    $role = getUserRole($pdo, $userId);
    $isPriv = $role === 'admin' || $role === 'finance_team';
    if (!$isPriv && (int)$row['submitted_by'] !== $userId) {
        jsonResponse(['success' => false, 'errorMessage' => '只能撤销自己登记的成本'], 403);
    }
    $pdo->prepare("DELETE FROM task_costs WHERE id=?")->execute([$id]);
    jsonResponse(['success' => true]);
}

function handleGetVendorSettlementSummary($pdo) {
    ensureFinanceRole($pdo);
    $stmt = $pdo->query("SELECT tc.vendor_id, v.name as vendor_name, tc.currency,
                                COUNT(*) as cost_count,
                                SUM(tc.amount) as total_amount
                         FROM task_costs tc
                         JOIN vendors v ON tc.vendor_id=v.id
                         WHERE tc.status='pending' AND (tc.settlement_batch_id=0 OR tc.settlement_batch_id IS NULL)
                           AND tc.vendor_id>0 AND tc.amount>0
                         GROUP BY tc.vendor_id, v.name, tc.currency
                         ORDER BY total_amount DESC");
    jsonResponse(['success' => true, 'data' => $stmt->fetchAll()]);
}

// 某供应商的待结算明细
function handleGetVendorPendingCosts($pdo) {
    ensureFinanceRole($pdo);
    $vid = (int)($_GET['vendor_id'] ?? 0);
    $currency = (string)($_GET['currency'] ?? '');
    if (!$vid) jsonResponse(['success' => false, 'errorMessage' => 'vendor_id required'], 400);
    $where = "tc.vendor_id=? AND tc.status='pending' AND (tc.settlement_batch_id=0 OR tc.settlement_batch_id IS NULL) AND tc.amount>0";
    $args = [$vid];
    if ($currency !== '') { $where .= " AND tc.currency=?"; $args[] = $currency; }
    // LEFT JOIN delivery_tasks：任务已被级联删除时 task_costs 会变孤儿，
    // 也要让明细显示出来，方便财务在此删除清理
    // customer_name 在 opportunities 表里没有，从 delivery_tasks 快照或 customers 表取
    $stmt = $pdo->prepare("SELECT tc.*,
                                  COALESCE(dt.service_name, '（任务已删除）') as service_name,
                                  COALESCE(dt.opportunity_name, o.name, '') as opportunity_name,
                                  dt.assigned_to_name,
                                  o.name as opp_name,
                                  COALESCE(dt.customer_name, c.name, '') as customer_name,
                                  p.name_zh as product_name
                           FROM task_costs tc
                           LEFT JOIN delivery_tasks dt ON tc.task_id=dt.id
                           LEFT JOIN opportunities o ON tc.opportunity_id=o.id
                           LEFT JOIN customers c ON o.customer_id=c.id
                           LEFT JOIN products p ON tc.product_id=p.id
                           WHERE $where
                           ORDER BY tc.submitted_at ASC");
    $stmt->execute($args);
    jsonResponse(['success' => true, 'data' => $stmt->fetchAll()]);
}

// 创建结算批次：status=pending_proof，task_costs 标记占用但尚未落账
function handleCreateVendorSettlement($pdo, $input) {
    ensureFinanceRole($pdo);
    $vendorId = (int)($input['vendor_id'] ?? 0);
    $costIds = $input['cost_ids'] ?? [];
    $notes = (string)($input['notes'] ?? '');
    if (!$vendorId) jsonResponse(['success' => false, 'errorMessage' => 'vendor_id required'], 400);
    if (!is_array($costIds) || empty($costIds)) jsonResponse(['success' => false, 'errorMessage' => '请选择至少一条成本明细'], 400);

    $placeholders = implode(',', array_fill(0, count($costIds), '?'));
    $args = array_merge([$vendorId], array_map('intval', $costIds));
    $rows = $pdo->prepare("SELECT id, amount, currency FROM task_costs
                           WHERE vendor_id=? AND id IN ($placeholders)
                             AND status='pending' AND (settlement_batch_id=0 OR settlement_batch_id IS NULL)");
    $rows->execute($args);
    $valid = $rows->fetchAll();
    if (empty($valid)) jsonResponse(['success' => false, 'errorMessage' => '所选记录无效或已在其他批次'], 400);

    $currencies = array_unique(array_map(fn($r) => $r['currency'], $valid));
    if (count($currencies) > 1) jsonResponse(['success' => false, 'errorMessage' => '所选记录币种不一致，请分批结算'], 400);

    $total = array_sum(array_map(fn($r) => (float)$r['amount'], $valid));
    $currency = $currencies[0];

    $userId = verifyToken();
    $uname = getCurrentUserName($pdo);

    $pdo->beginTransaction();
    try {
        $batchNo = genBatchNo('V');
        // 注：status='pending_proof'，settled_at 暂为 NULL
        $ins = $pdo->prepare("INSERT INTO vendor_settlements
            (batch_no, vendor_id, currency, total_amount, cost_count, proof_files, notes, status, created_by, created_by_name, settled_at, settled_by, settled_by_name)
            VALUES (?, ?, ?, ?, ?, '[]', ?, 'pending_proof', ?, ?, NULL, 0, '')");
        $ins->execute([$batchNo, $vendorId, $currency, $total, count($valid), $notes, $userId, $uname]);
        $batchId = (int)$pdo->lastInsertId();

        $validIds = array_map(fn($r) => (int)$r['id'], $valid);
        $upPH = implode(',', array_fill(0, count($validIds), '?'));
        // task_costs 状态保持 pending，仅记录 settlement_batch_id 占位，防止重复勾选
        $pdo->prepare("UPDATE task_costs SET settlement_batch_id=?, updated_at=(datetime('now','+7 hours')) WHERE id IN ($upPH)")
            ->execute(array_merge([$batchId], $validIds));

        $pdo->commit();
    } catch (Exception $e) {
        $pdo->rollBack();
        jsonResponse(['success' => false, 'errorMessage' => '结算失败：' . $e->getMessage()], 500);
    }
    jsonResponse(['success' => true, 'batch_id' => $batchId, 'batch_no' => $batchNo, 'total' => $total, 'count' => count($valid)]);
}

// 上传转账凭证并把批次标记为 settled
function handleUploadVendorSettlementProof($pdo) {
    ensureFinanceRole($pdo);
    $userId = verifyToken();
    $uname = getCurrentUserName($pdo);
    $batchId = (int)($_POST['batch_id'] ?? $_GET['batch_id'] ?? 0);
    if (!$batchId) jsonResponse(['success' => false, 'errorMessage' => 'batch_id required'], 400);
    $s = $pdo->prepare("SELECT id, status, vendor_id, proof_files FROM vendor_settlements WHERE id=?");
    $s->execute([$batchId]);
    $b = $s->fetch();
    if (!$b) jsonResponse(['success' => false, 'errorMessage' => '批次不存在'], 404);
    if ($b['status'] === 'settled') jsonResponse(['success' => false, 'errorMessage' => '该批次已结算'], 400);

    $saved = saveSettlementProofs('vendor', $batchId, $pdo);
    if (empty($saved)) jsonResponse(['success' => false, 'errorMessage' => '凭证上传失败'], 400);
    $existing = json_decode((string)$b['proof_files'] ?: '[]', true) ?: [];
    $all = array_merge($existing, $saved);

    $pdo->beginTransaction();
    try {
        $pdo->prepare("UPDATE vendor_settlements SET proof_files=?, status='settled', settled_at=(datetime('now','+7 hours')), settled_by=?, settled_by_name=? WHERE id=?")
            ->execute([json_encode($all, JSON_UNESCAPED_UNICODE), $userId, $uname, $batchId]);
        // 此时才把 task_costs 正式标为 settled
        $pdo->prepare("UPDATE task_costs SET status='settled', updated_at=(datetime('now','+7 hours')) WHERE settlement_batch_id=?")
            ->execute([$batchId]);
        $pdo->commit();
    } catch (Exception $e) {
        $pdo->rollBack();
        jsonResponse(['success' => false, 'errorMessage' => '结算失败：' . $e->getMessage()], 500);
    }

    // 锁定相关商机毛利快照
    try {
        $oppStmt = $pdo->prepare("SELECT DISTINCT opportunity_id FROM task_costs WHERE settlement_batch_id=?");
        $oppStmt->execute([$batchId]);
        while ($op = $oppStmt->fetch()) {
            if (!empty($op['opportunity_id'])) {
                maybeLockOpportunityProfit($pdo, (int)$op['opportunity_id']);
            }
        }
    } catch (Exception $e) {}

    jsonResponse(['success' => true, 'proof_files' => $all]);
}

// 撤销未结算的供应商批次
function handleVoidVendorSettlement($pdo, $input) {
    ensureFinanceRole($pdo);
    $batchId = (int)($input['batch_id'] ?? 0);
    if (!$batchId) jsonResponse(['success' => false, 'errorMessage' => 'batch_id required'], 400);
    $s = $pdo->prepare("SELECT status FROM vendor_settlements WHERE id=?");
    $s->execute([$batchId]);
    $st = $s->fetchColumn();
    if ($st === false) jsonResponse(['success' => false, 'errorMessage' => '批次不存在'], 404);
    if ($st === 'settled') jsonResponse(['success' => false, 'errorMessage' => '已结算批次不能撤销'], 400);
    $pdo->beginTransaction();
    try {
        $pdo->prepare("UPDATE task_costs SET settlement_batch_id=0 WHERE settlement_batch_id=?")->execute([$batchId]);
        $pdo->prepare("DELETE FROM vendor_settlements WHERE id=?")->execute([$batchId]);
        $pdo->commit();
    } catch (Exception $e) {
        $pdo->rollBack();
        jsonResponse(['success' => false, 'errorMessage' => '撤销失败：' . $e->getMessage()], 500);
    }
    jsonResponse(['success' => true]);
}

// 结算历史（支持 status=pending_proof / settled / all）
function handleGetVendorSettlements($pdo) {
    ensureFinanceRole($pdo);
    $where = "1=1"; $args = [];
    $status = $_GET['status'] ?? '';
    if ($status && $status !== 'all') { $where .= " AND vs.status=?"; $args[] = $status; }
    if (!empty($_GET['vendor_id'])) { $where .= " AND vs.vendor_id=?"; $args[] = (int)$_GET['vendor_id']; }
    $stmt = $pdo->prepare("SELECT vs.*, v.name as vendor_name
                           FROM vendor_settlements vs
                           JOIN vendors v ON vs.vendor_id=v.id
                           WHERE $where
                           ORDER BY vs.created_at DESC LIMIT 500");
    $stmt->execute($args);
    $rows = $stmt->fetchAll();
    foreach ($rows as &$r) {
        $r['proof_files'] = json_decode((string)($r['proof_files'] ?: '[]'), true) ?: [];
    }
    jsonResponse(['success' => true, 'data' => $rows]);
}

// 结算批次包含的成本明细
function handleGetSettlementDetails($pdo) {
    ensureFinanceRole($pdo);
    $bid = (int)($_GET['batch_id'] ?? 0);
    if (!$bid) jsonResponse(['success' => false, 'errorMessage' => 'batch_id required'], 400);
    $stmt = $pdo->prepare("SELECT tc.*, dt.service_name, dt.opportunity_name, dt.assigned_to_name,
                                  o.name as opp_name, o.customer_name
                           FROM task_costs tc
                           JOIN delivery_tasks dt ON tc.task_id=dt.id
                           LEFT JOIN opportunities o ON tc.opportunity_id=o.id
                           WHERE tc.settlement_batch_id=?
                           ORDER BY tc.submitted_at ASC");
    $stmt->execute([$bid]);
    jsonResponse(['success' => true, 'data' => $stmt->fetchAll()]);
}

// ==================== 毛利 & 提成 ====================

// 实时计算某商机的毛利（未锁定时）
function computeOpportunityProfit($pdo, $oppId) {
    $opp = null;
    try {
        $s = $pdo->prepare("SELECT id, owner, currency FROM opportunities WHERE id=?");
        $s->execute([$oppId]);
        $opp = $s->fetch();
    } catch (PDOException $e) {}
    if (!$opp) return null;

    $revenue = 0.0;
    try {
        $r = $pdo->prepare("SELECT COALESCE(SUM(COALESCE(actual_amount, amount)), 0) FROM opportunity_payments WHERE opportunity_id=? AND status='confirmed'");
        $r->execute([$oppId]);
        $revenue = (float)$r->fetchColumn();
    } catch (PDOException $e) {}

    $vendorCost = 0.0;
    try {
        $vc = $pdo->prepare("SELECT COALESCE(SUM(amount), 0) FROM task_costs WHERE opportunity_id=? AND status='settled'");
        $vc->execute([$oppId]);
        $vendorCost = (float)$vc->fetchColumn();
    } catch (PDOException $e) {}

    // 渠道成本：当前未在 opportunities 建立 channel 关联，预留字段，默认 0（财务可在快照中手工调整）
    $channelCost = 0.0;

    $gross = $revenue - $vendorCost - $channelCost;
    $rateStr = getSystemSetting($pdo, 'commission_rate_percent', '20');
    $rate = (float)$rateStr; // 百分比，如 20 表示 20%
    $commission = $gross * $rate / 100.0;

    return [
        'opportunity_id' => (int)$oppId,
        'owner' => $opp['owner'] ?? '',
        'currency' => $opp['currency'] ?? 'IDR',
        'revenue' => round($revenue, 2),
        'vendor_cost' => round($vendorCost, 2),
        'channel_cost' => round($channelCost, 2),
        'gross_profit' => round($gross, 2),
        'commission_rate' => round($rate, 4),
        'commission' => round($commission, 2),
    ];
}

// 判断商机是否可结清（所有收款 confirmed + 任务完成 + 所有 task_costs 已结算/取消）
// 管理员一键：根据最新判定规则，把所有商机的「组合单挂起」状态重算
// 仅修改 status 在 {awaiting_assignment, suspended} 之间的任务；已分配/已完成不动
function handleRecomputeSuspensions($pdo, $input) {
    $userId = verifyToken();
    if (!isUserAdmin($pdo, $userId)) {
        jsonResponse(['success' => false, 'errorMessage' => '仅管理员可操作'], 403);
    }
    $stmt = $pdo->query("SELECT DISTINCT opportunity_id FROM delivery_tasks");
    $oppIds = array_map('intval', array_column($stmt->fetchAll(), 'opportunity_id'));

    $summary = ['suspended' => 0, 'released' => 0, 'checked_opps' => count($oppIds)];
    foreach ($oppIds as $oppId) {
        // 取商机的 quotation_items + products 判断是否组合单
        $qs = $pdo->prepare("SELECT qi.product_id, p.category, p.subcategory, p.name_zh as product_name_zh
                             FROM quotation_items qi LEFT JOIN products p ON qi.product_id=p.id
                             WHERE qi.opportunity_id=?");
        $qs->execute([$oppId]);
        $items = $qs->fetchAll();

        [$isCombo, ] = detectComboSuspension($items);

        // 检查该商机是否已完成公司注册（若已完成，所有挂起都应释放）
        $regCompleted = false;
        $tc = $pdo->prepare("SELECT dt.id, dt.product_id, dt.status, p.category, p.subcategory, p.name_zh
                             FROM delivery_tasks dt LEFT JOIN products p ON dt.product_id=p.id
                             WHERE dt.opportunity_id=? AND (dt.status IN ('awaiting_assignment','suspended','completed'))");
        $tc->execute([$oppId]);
        $tasks = $tc->fetchAll();
        foreach ($tasks as $t) {
            if ($t['status'] === 'completed' && isCompanyRegProduct($t)) {
                $regCompleted = true;
                break;
            }
        }

        foreach ($tasks as $t) {
            $curStatus = $t['status'];
            if ($curStatus === 'completed') continue;
            $shouldSuspend = $isCombo && !$regCompleted && !isCompanyRegProduct($t);
            if ($shouldSuspend && $curStatus === 'awaiting_assignment') {
                $pdo->prepare("UPDATE delivery_tasks SET status='suspended', updated_at=(datetime('now','+7 hours')) WHERE id=?")
                    ->execute([(int)$t['id']]);
                $summary['suspended']++;
            } elseif (!$shouldSuspend && $curStatus === 'suspended') {
                $pdo->prepare("UPDATE delivery_tasks SET status='awaiting_assignment', updated_at=(datetime('now','+7 hours')) WHERE id=?")
                    ->execute([(int)$t['id']]);
                $summary['released']++;
            }
        }
    }
    jsonResponse(['success' => true, 'summary' => $summary]);
}

// 中台手动把一个挂起中的任务释放到待分配（组合单前置未完成时也可强制放行）
function handleUnsuspendDeliveryTask($pdo, $input) {
    $userId = verifyToken();
    if (!isUserAdmin($pdo, $userId)) {
        // dispatcher 也允许
        $u = $pdo->prepare("SELECT role FROM users WHERE id=?");
        $u->execute([$userId]);
        $role = (string)$u->fetchColumn();
        if ($role !== 'dispatcher') {
            jsonResponse(['success' => false, 'errorMessage' => '仅管理员/中台负责人可操作'], 403);
        }
    }
    $id = (int)($input['id'] ?? 0);
    if (!$id) jsonResponse(['success' => false, 'errorMessage' => 'id required'], 400);

    $t = $pdo->prepare("SELECT id, status, opportunity_id, opportunity_name, service_name FROM delivery_tasks WHERE id=?");
    $t->execute([$id]);
    $task = $t->fetch();
    if (!$task) jsonResponse(['success' => false, 'errorMessage' => 'Task not found'], 404);
    if ($task['status'] !== 'suspended') {
        jsonResponse(['success' => false, 'errorMessage' => '该任务当前状态不是挂起'], 400);
    }

    $pdo->prepare("UPDATE delivery_tasks SET status='awaiting_assignment', updated_at=(datetime('now','+7 hours')) WHERE id=?")
        ->execute([$id]);

    // 通知销售负责人
    try {
        $op = $pdo->prepare("SELECT owner FROM opportunities WHERE id=?");
        $op->execute([(int)$task['opportunity_id']]);
        $owner = (string)$op->fetchColumn();
        $ownerUserId = findUserIdByName($pdo, $owner);
        $svc = $task['service_name'] ?: '交付任务';
        $oppName = $task['opportunity_name'] ?: '商机';
        if ($ownerUserId) {
            createNotification($pdo, $ownerUserId, 'task_unsuspended',
                '', '', '/opportunities?oppId=' . (int)$task['opportunity_id'] . '&tab=documents',
                'opportunity', (int)$task['opportunity_id'],
                'task_unsuspended_manual', ['oppName' => $oppName, 'svc' => $svc]);
        }
        notifyByRoles($pdo, ['dispatcher'], 'delivery_ready_for_dispatch',
            '', '', '/dispatch?oppId=' . (int)$task['opportunity_id'],
            'opportunity', (int)$task['opportunity_id'], $userId,
            'delivery_ready_for_dispatch_release', ['oppName' => $oppName, 'svc' => $svc]);
    } catch (Exception $e) { error_log('notify unsuspend failed: ' . $e->getMessage()); }

    jsonResponse(['success' => true]);
}

function isOpportunityFullyClosed($pdo, $oppId) {
    try {
        // 至少有一条确认收款（避免 0 元商机误判）
        $pc = $pdo->prepare("SELECT COUNT(*) FROM opportunity_payments WHERE opportunity_id=?");
        $pc->execute([$oppId]);
        if ((int)$pc->fetchColumn() === 0) return false;

        $pp = $pdo->prepare("SELECT COUNT(*) FROM opportunity_payments WHERE opportunity_id=? AND status != 'confirmed'");
        $pp->execute([$oppId]);
        if ((int)$pp->fetchColumn() > 0) return false;

        // 至少有一条任务
        $tc = $pdo->prepare("SELECT COUNT(*) FROM delivery_tasks WHERE opportunity_id=?");
        $tc->execute([$oppId]);
        if ((int)$tc->fetchColumn() === 0) return false;

        $tp = $pdo->prepare("SELECT COUNT(*) FROM delivery_tasks WHERE opportunity_id=? AND status != 'completed'");
        $tp->execute([$oppId]);
        if ((int)$tp->fetchColumn() > 0) return false;

        // task_costs 中不能有 pending（但 0 元/无供应商的自营占位记录视为无需结算，不阻塞结清）
        $cp = $pdo->prepare("SELECT COUNT(*) FROM task_costs WHERE opportunity_id=? AND status='pending' AND amount>0 AND vendor_id>0");
        $cp->execute([$oppId]);
        if ((int)$cp->fetchColumn() > 0) return false;
    } catch (PDOException $e) { return false; }
    return true;
}

// 结清时快照到 opportunity_profits（幂等：已锁定则忽略）
function maybeLockOpportunityProfit($pdo, $oppId) {
    try {
        $chk = $pdo->prepare("SELECT id FROM opportunity_profits WHERE opportunity_id=?");
        $chk->execute([$oppId]);
        if ($chk->fetch()) return; // 已锁定
        if (!isOpportunityFullyClosed($pdo, $oppId)) return;
        $p = computeOpportunityProfit($pdo, $oppId);
        if (!$p) return;
        $pdo->prepare("INSERT INTO opportunity_profits
            (opportunity_id, owner, currency, revenue, vendor_cost, channel_cost, gross_profit, commission_rate, commission)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)")->execute([
            $p['opportunity_id'], $p['owner'], $p['currency'],
            $p['revenue'], $p['vendor_cost'], $p['channel_cost'],
            $p['gross_profit'], $p['commission_rate'], $p['commission'],
        ]);

        // 同步锁定执行人员提成：按商机毛利 × 系数，均分到每个 completed 任务的 assigned_to
        try {
            $execRate = (float)getSystemSetting($pdo, 'executor_commission_rate_percent', '5');
            if ($execRate > 0 && $p['gross_profit'] > 0) {
                // 仅对 product.has_executor_commission=1 的任务生成执行绩效；
                // 代缴 等无利润产品在服务管理里标记为否，避免分摊被拉低
                $ts = $pdo->prepare("SELECT dt.id, dt.assigned_to, dt.assigned_to_name
                                     FROM delivery_tasks dt
                                     LEFT JOIN products p ON dt.product_id = p.id
                                     WHERE dt.opportunity_id=? AND dt.status='completed' AND dt.assigned_to > 0
                                       AND COALESCE(p.has_executor_commission, 1) = 1");
                $ts->execute([$oppId]);
                $tasks = $ts->fetchAll();
                $cnt = count($tasks);
                if ($cnt > 0) {
                    $pool = $p['gross_profit'] * $execRate / 100.0;
                    $perTask = $pool / $cnt;
                    $shareGross = $p['gross_profit'] / $cnt;
                    $ins = $pdo->prepare("INSERT OR IGNORE INTO executor_commissions
                        (opportunity_id, task_id, executor_id, executor_name, currency, gross_profit_share, commission_rate, commission)
                        VALUES (?, ?, ?, ?, ?, ?, ?, ?)");
                    foreach ($tasks as $t) {
                        $ins->execute([
                            $oppId, (int)$t['id'], (int)$t['assigned_to'],
                            (string)($t['assigned_to_name'] ?? ''),
                            $p['currency'],
                            round($shareGross, 2),
                            round($execRate, 4),
                            round($perTask, 2),
                        ]);
                    }
                }
            }
        } catch (Exception $e) { error_log('lock executor commissions failed: ' . $e->getMessage()); }

        // 同步锁定渠道佣金：若客户绑定了渠道 且渠道有 commission_ratio
        try { maybeLockChannelCommission($pdo, $oppId); } catch (Exception $e) { error_log('lock channel commission failed: ' . $e->getMessage()); }
    } catch (Exception $e) { error_log('maybeLockOpportunityProfit failed: ' . $e->getMessage()); }
}

// 渠道佣金锁定：基于净利润（毛利 - 销售提成 - 执行提成）× 渠道比例
// 渠道佣金新口径：渠道佣金 = Σ(每条报价项的实际成交金额 - 该产品渠道价 × 数量)
// 只要 > 0 就生成一条应付记录；不再依赖 channels.commission_ratio
function maybeLockChannelCommission($pdo, $oppId) {
    // 已有则跳过（幂等）
    $chk = $pdo->prepare("SELECT id FROM channel_commissions WHERE opportunity_id=?");
    $chk->execute([$oppId]);
    if ($chk->fetch()) return;

    // 商机 + 客户 → 渠道
    $s = $pdo->prepare("SELECT o.currency, o.customer_id, c.channel_id
                        FROM opportunities o
                        LEFT JOIN customers c ON o.customer_id=c.id
                        WHERE o.id=?");
    $s->execute([$oppId]);
    $r = $s->fetch();
    if (!$r || empty($r['channel_id'])) return;

    $ccy = strtoupper((string)($r['currency'] ?? 'IDR'));
    $cs = $pdo->prepare("SELECT id, name FROM channels WHERE id=?");
    $cs->execute([(int)$r['channel_id']]);
    $ch = $cs->fetch();
    if (!$ch) return;

    // 报价项 + 产品渠道价（按商机币种取对应列）
    $priceCol = ($ccy === 'CNY') ? 'channel_price_cny' : 'channel_price_idr';
    $qi = $pdo->prepare("SELECT qi.quantity, qi.unit_price, qi.amount, qi.service_name,
                               p.name_zh, p.$priceCol as ch_price
                        FROM quotation_items qi
                        LEFT JOIN products p ON p.id = qi.product_id
                        WHERE qi.opportunity_id = ?");
    $qi->execute([$oppId]);
    $items = $qi->fetchAll();
    if (!$items) return;

    // 整单折扣（opportunities 有 quotation_discount_type / value）：等比例缩放每条成交金额
    $dStmt = $pdo->prepare("SELECT quotation_discount_type, quotation_discount_value, total_amount FROM opportunities WHERE id=?");
    $dStmt->execute([$oppId]);
    $oppRow = $dStmt->fetch() ?: [];
    $discountType = (string)($oppRow['quotation_discount_type'] ?? '');
    $discountValue = (float)($oppRow['quotation_discount_value'] ?? 0);
    $grossSum = 0.0; // items 折扣前合计
    foreach ($items as $it) $grossSum += (float)$it['amount'];
    $discountFactor = 1.0;
    if ($discountType === 'percent' && $discountValue > 0) {
        $discountFactor = max(0.0, 1.0 - min(100.0, $discountValue) / 100.0);
    } elseif ($discountType === 'amount' && $discountValue > 0 && $grossSum > 0) {
        $discountFactor = max(0.0, 1.0 - $discountValue / $grossSum);
    }

    $revenueEffective = 0.0;
    $channelCost = 0.0;
    $breakdown = [];
    foreach ($items as $it) {
        $qty = max(1, (int)$it['quantity']);
        $sold = (float)$it['amount'] * $discountFactor;
        $chPer = (float)($it['ch_price'] ?? 0);
        $chTotal = $chPer * $qty;
        $delta = $sold - $chTotal;
        $revenueEffective += $sold;
        $channelCost += $chTotal;
        $breakdown[] = [
            'service_name' => (string)($it['service_name'] ?? ($it['name_zh'] ?? '')),
            'qty' => $qty,
            'sold_amount' => round($sold, 2),
            'channel_price' => round($chPer, 2),
            'channel_subtotal' => round($chTotal, 2),
            'delta' => round($delta, 2),
        ];
    }
    $commission = round($revenueEffective - $channelCost, 2);
    if ($commission <= 0) return; // 成交价 ≤ 渠道价 不产生应付

    $notes = '渠道佣金 = 成交价 - 渠道价 逐项合计。' . json_encode($breakdown, JSON_UNESCAPED_UNICODE);

    $pdo->prepare("INSERT INTO channel_commissions
        (opportunity_id, channel_id, channel_name, currency, revenue, vendor_cost, channel_cost,
         sales_commission, executor_commission, net_profit, ratio, commission, notes)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)")->execute([
        $oppId, (int)$ch['id'], (string)$ch['name'], $ccy,
        round($revenueEffective, 2), 0, round($channelCost, 2),
        0, 0, round($commission, 2),
        0, $commission, $notes,
    ]);
}

// 执行人员提成列表：admin/finance 看全部；其他用户只看自己
function handleGetExecutorCommissions($pdo) {
    $userId = verifyToken();
    $role = getUserRole($pdo, $userId);
    $status = $_GET['status'] ?? 'pending_release';
    $where = "1=1"; $args = [];
    if ($status === 'pending_release') {
        $where .= " AND ec.released_at IS NULL AND (ec.settlement_batch_id=0 OR ec.settlement_batch_id IS NULL)";
    } elseif ($status === 'released') {
        $where .= " AND ec.released_at IS NOT NULL";
    }
    // 非 admin/finance 限定只看自己
    if ($role !== 'admin' && $role !== 'finance_team') {
        $where .= " AND ec.executor_id=?";
        $args[] = $userId;
    } else if (!empty($_GET['executor_id'])) {
        $where .= " AND ec.executor_id=?";
        $args[] = (int)$_GET['executor_id'];
    }
    $stmt = $pdo->prepare("SELECT ec.*, dt.service_name, dt.opportunity_name,
                                  o.name as opp_name, o.customer_name, o.owner as opp_owner
                           FROM executor_commissions ec
                           LEFT JOIN delivery_tasks dt ON ec.task_id=dt.id
                           LEFT JOIN opportunities o ON ec.opportunity_id=o.id
                           WHERE $where
                           ORDER BY ec.locked_at DESC LIMIT 500");
    $stmt->execute($args);
    jsonResponse(['success' => true, 'data' => $stmt->fetchAll()]);
}

// 发放执行提成
function handleReleaseExecutorCommission($pdo, $input) {
    ensureFinanceRole($pdo);
    $id = (int)($input['id'] ?? 0);
    $notes = (string)($input['notes'] ?? '');
    if (!$id) jsonResponse(['success' => false, 'errorMessage' => 'id required'], 400);
    $userId = verifyToken();
    $uname = getCurrentUserName($pdo);
    $s = $pdo->prepare("SELECT released_at FROM executor_commissions WHERE id=?");
    $s->execute([$id]);
    $row = $s->fetch();
    if (!$row) jsonResponse(['success' => false, 'errorMessage' => '记录不存在'], 404);
    if (!empty($row['released_at'])) jsonResponse(['success' => false, 'errorMessage' => '已发放，不能重复'], 400);
    $pdo->prepare("UPDATE executor_commissions SET released_at=(datetime('now','+7 hours')), released_by=?, released_by_name=?, released_notes=? WHERE id=?")
        ->execute([$userId, $uname, $notes, $id]);
    jsonResponse(['success' => true]);
}

// 列表：按状态（pending_release/released/all）
// pending_release：未发放 + 未进入任何结算批次（可用于新建批次）
function handleGetCommissions($pdo) {
    ensureFinanceRole($pdo);
    $status = $_GET['status'] ?? 'pending_release';
    $where = "1=1"; $args = [];
    if ($status === 'pending_release') {
        $where .= " AND op.released_at IS NULL AND (op.settlement_batch_id=0 OR op.settlement_batch_id IS NULL)";
    } elseif ($status === 'released') {
        $where .= " AND op.released_at IS NOT NULL";
    }
    $stmt = $pdo->prepare("SELECT op.*, o.name as opp_name, o.customer_name
                           FROM opportunity_profits op
                           LEFT JOIN opportunities o ON op.opportunity_id=o.id
                           WHERE $where
                           ORDER BY op.locked_at DESC LIMIT 500");
    $stmt->execute($args);
    jsonResponse(['success' => true, 'data' => $stmt->fetchAll()]);
}

// 实时查看某商机的毛利（未结清时展示）
function handleGetOpportunityProfit($pdo) {
    $oppId = (int)($_GET['opportunity_id'] ?? 0);
    if (!$oppId) jsonResponse(['success' => false, 'errorMessage' => 'opportunity_id required'], 400);
    $locked = null;
    try {
        $s = $pdo->prepare("SELECT * FROM opportunity_profits WHERE opportunity_id=?");
        $s->execute([$oppId]);
        $locked = $s->fetch();
    } catch (PDOException $e) {}
    $live = computeOpportunityProfit($pdo, $oppId);
    $closed = isOpportunityFullyClosed($pdo, $oppId);
    jsonResponse([
        'success' => true,
        'locked' => $locked ?: null,
        'live' => $live,
        'closed' => $closed,
    ]);
}

// 发放提成（标记 released_at + by）
function handleReleaseCommission($pdo, $input) {
    ensureFinanceRole($pdo);
    $id = (int)($input['id'] ?? 0);
    $notes = (string)($input['notes'] ?? '');
    if (!$id) jsonResponse(['success' => false, 'errorMessage' => 'id required'], 400);
    $userId = verifyToken();
    $uname = getCurrentUserName($pdo);
    // 校验未发放
    $s = $pdo->prepare("SELECT released_at FROM opportunity_profits WHERE id=?");
    $s->execute([$id]);
    $row = $s->fetch();
    if (!$row) jsonResponse(['success' => false, 'errorMessage' => '记录不存在'], 404);
    if (!empty($row['released_at'])) jsonResponse(['success' => false, 'errorMessage' => '已发放，不能重复'], 400);
    $pdo->prepare("UPDATE opportunity_profits SET released_at=(datetime('now','+7 hours')), released_by=?, released_by_name=?, released_notes=? WHERE id=?")
        ->execute([$userId, $uname, $notes, $id]);
    jsonResponse(['success' => true]);
}

// 财务调整锁定快照里的字段（如渠道成本、提成系数），未发放前可改
function handleAdjustCommission($pdo, $input) {
    ensureFinanceRole($pdo);
    $id = (int)($input['id'] ?? 0);
    if (!$id) jsonResponse(['success' => false, 'errorMessage' => 'id required'], 400);
    $s = $pdo->prepare("SELECT * FROM opportunity_profits WHERE id=?");
    $s->execute([$id]);
    $row = $s->fetch();
    if (!$row) jsonResponse(['success' => false, 'errorMessage' => '记录不存在'], 404);
    if (!empty($row['released_at'])) jsonResponse(['success' => false, 'errorMessage' => '已发放，不能调整'], 400);

    $channelCost = isset($input['channel_cost']) ? (float)$input['channel_cost'] : (float)$row['channel_cost'];
    $rate = isset($input['commission_rate']) ? (float)$input['commission_rate'] : (float)$row['commission_rate'];
    $notes = isset($input['notes']) ? (string)$input['notes'] : (string)$row['notes'];
    $gross = (float)$row['revenue'] - (float)$row['vendor_cost'] - $channelCost;
    $commission = $gross * $rate / 100.0;
    $pdo->prepare("UPDATE opportunity_profits SET channel_cost=?, commission_rate=?, gross_profit=?, commission=?, notes=? WHERE id=?")
        ->execute([round($channelCost, 2), round($rate, 4), round($gross, 2), round($commission, 2), $notes, $id]);
    jsonResponse(['success' => true]);
}

// ==================== 结算批次（销售提成 / 执行绩效 / 供应商）====================

// 生成批次号：类型前缀 + 年月日 + 短 hash
function genBatchNo(string $prefix): string {
    return $prefix . date('ymd') . substr(bin2hex(random_bytes(3)), 0, 6);
}

// 凭证存储目录：data/settlements/{type}_{batch_id}/
function settlementProofDir(string $type, int $batchId): string {
    $dir = __DIR__ . '/../data/settlements/' . $type . '_' . $batchId;
    if (!is_dir($dir)) mkdir($dir, 0755, true);
    return $dir;
}

// 保存上传的凭证文件：优先 OSS，未启用时落本地。返回 JSON 数组。
function saveSettlementProofs(string $type, int $batchId, $pdo = null): array {
    if ($pdo === null) { global $pdo; }
    require_once __DIR__ . '/../includes/oss.php';
    if (empty($_FILES['files']) && empty($_FILES['file'])) {
        jsonResponse(['success' => false, 'errorMessage' => '请上传凭证'], 400);
    }
    $entries = [];
    $files = $_FILES['files'] ?? $_FILES['file'];
    $isMulti = is_array($files['name']);
    $count = $isMulti ? count($files['name']) : 1;
    $category = 'settlements/' . $type;
    $scope = (string)$batchId;
    for ($i = 0; $i < $count; $i++) {
        $err = $isMulti ? $files['error'][$i] : $files['error'];
        $tmp = $isMulti ? $files['tmp_name'][$i] : $files['tmp_name'];
        $orig = basename($isMulti ? $files['name'][$i] : $files['name']);
        $size = $isMulti ? $files['size'][$i] : $files['size'];
        if ($err !== UPLOAD_ERR_OK) continue;
        try {
            $r = uploadAttachment($pdo, $tmp, $orig, $category, $scope);
        } catch (Exception $e) {
            error_log('saveSettlementProofs upload failed: ' . $e->getMessage());
            continue;
        }
        $entries[] = [
            'id' => uniqid('proof_', true),
            'name' => $r['name'],
            'path' => $r['path'],
            'size' => (int)$size,
            'uploaded_at' => date('Y-m-d H:i:s'),
        ];
    }
    return $entries;
}

// -------- 销售提成：创建结算批次 --------
function handleCreateCommissionSettlement($pdo, $input) {
    ensureFinanceRole($pdo);
    $userId = verifyToken();
    $uname = getCurrentUserName($pdo);
    $itemIds = $input['item_ids'] ?? [];
    $notes = (string)($input['notes'] ?? '');
    if (!is_array($itemIds) || empty($itemIds)) {
        jsonResponse(['success' => false, 'errorMessage' => '请选择至少一条提成记录'], 400);
    }
    $ph = implode(',', array_fill(0, count($itemIds), '?'));
    $args = array_map('intval', $itemIds);
    $rows = $pdo->prepare("SELECT id, owner, currency, commission FROM opportunity_profits
                           WHERE id IN ($ph)
                             AND released_at IS NULL
                             AND (settlement_batch_id=0 OR settlement_batch_id IS NULL)");
    $rows->execute($args);
    $valid = $rows->fetchAll();
    if (empty($valid)) jsonResponse(['success' => false, 'errorMessage' => '所选记录无效或已在其他批次'], 400);

    // 单一销售 + 单一币种
    $owners = array_unique(array_map(fn($r) => (string)$r['owner'], $valid));
    if (count($owners) > 1) jsonResponse(['success' => false, 'errorMessage' => '所选记录销售不一致，请分批结算'], 400);
    $currencies = array_unique(array_map(fn($r) => $r['currency'] ?: 'IDR', $valid));
    if (count($currencies) > 1) jsonResponse(['success' => false, 'errorMessage' => '所选记录币种不一致，请分批结算'], 400);

    $total = array_sum(array_map(fn($r) => (float)$r['commission'], $valid));
    $currency = $currencies[0];
    $owner = $owners[0] ?: '';

    $pdo->beginTransaction();
    try {
        $batchNo = genBatchNo('C');
        $ins = $pdo->prepare("INSERT INTO commission_settlements
            (batch_no, owner_name, currency, total_amount, item_count, status, notes, created_by, created_by_name)
            VALUES (?, ?, ?, ?, ?, 'pending_proof', ?, ?, ?)");
        $ins->execute([$batchNo, $owner, $currency, round($total, 2), count($valid), $notes, $userId, $uname]);
        $batchId = (int)$pdo->lastInsertId();

        $validIds = array_map(fn($r) => (int)$r['id'], $valid);
        $upPH = implode(',', array_fill(0, count($validIds), '?'));
        $pdo->prepare("UPDATE opportunity_profits SET settlement_batch_id=? WHERE id IN ($upPH)")
            ->execute(array_merge([$batchId], $validIds));
        $pdo->commit();
    } catch (Exception $e) {
        $pdo->rollBack();
        jsonResponse(['success' => false, 'errorMessage' => '生成失败：' . $e->getMessage()], 500);
    }
    jsonResponse(['success' => true, 'batch_id' => $batchId, 'batch_no' => $batchNo, 'total' => $total, 'count' => count($valid)]);
}

// -------- 销售提成：上传凭证并标记已结算（multipart POST）--------
function handleUploadCommissionSettlementProof($pdo) {
    ensureFinanceRole($pdo);
    $userId = verifyToken();
    $uname = getCurrentUserName($pdo);
    $batchId = (int)($_POST['batch_id'] ?? $_GET['batch_id'] ?? 0);
    if (!$batchId) jsonResponse(['success' => false, 'errorMessage' => 'batch_id required'], 400);

    $s = $pdo->prepare("SELECT id, status, owner_name, proof_files FROM commission_settlements WHERE id=?");
    $s->execute([$batchId]);
    $b = $s->fetch();
    if (!$b) jsonResponse(['success' => false, 'errorMessage' => '批次不存在'], 404);
    if ($b['status'] === 'settled') jsonResponse(['success' => false, 'errorMessage' => '该批次已结算'], 400);

    $saved = saveSettlementProofs('commission', $batchId, $pdo);
    if (empty($saved)) jsonResponse(['success' => false, 'errorMessage' => '凭证上传失败'], 400);
    $existing = json_decode((string)$b['proof_files'] ?: '[]', true) ?: [];
    $all = array_merge($existing, $saved);

    $pdo->prepare("UPDATE commission_settlements SET proof_files=?, status='settled', settled_at=(datetime('now','+7 hours')), settled_by=?, settled_by_name=? WHERE id=?")
        ->execute([json_encode($all, JSON_UNESCAPED_UNICODE), $userId, $uname, $batchId]);
    // 同步明细的 released_at（方便被打款方 & 兼容旧逻辑）
    $pdo->prepare("UPDATE opportunity_profits SET released_at=(datetime('now','+7 hours')), released_by=?, released_by_name=? WHERE settlement_batch_id=?")
        ->execute([$userId, $uname, $batchId]);

    // 通知销售
    try {
        $ownerUid = findUserIdByName($pdo, (string)$b['owner_name']);
        if ($ownerUid) {
            createNotification($pdo, $ownerUid, 'commission_released',
                '', '', '/finance/commission', 'commission_batch', $batchId,
                'commission_released', ['batch' => $b['owner_name']]);
        }
    } catch (Exception $e) {}

    jsonResponse(['success' => true, 'proof_files' => $all]);
}

// -------- 销售提成：撤销未结算的批次 --------
function handleVoidCommissionSettlement($pdo, $input) {
    ensureFinanceRole($pdo);
    $batchId = (int)($input['batch_id'] ?? 0);
    if (!$batchId) jsonResponse(['success' => false, 'errorMessage' => 'batch_id required'], 400);
    $s = $pdo->prepare("SELECT status FROM commission_settlements WHERE id=?");
    $s->execute([$batchId]);
    $st = $s->fetchColumn();
    if ($st === false) jsonResponse(['success' => false, 'errorMessage' => '批次不存在'], 404);
    if ($st === 'settled') jsonResponse(['success' => false, 'errorMessage' => '已结算批次不能撤销'], 400);
    $pdo->beginTransaction();
    try {
        $pdo->prepare("UPDATE opportunity_profits SET settlement_batch_id=0 WHERE settlement_batch_id=?")->execute([$batchId]);
        $pdo->prepare("DELETE FROM commission_settlements WHERE id=?")->execute([$batchId]);
        $pdo->commit();
    } catch (Exception $e) {
        $pdo->rollBack();
        jsonResponse(['success' => false, 'errorMessage' => '撤销失败：' . $e->getMessage()], 500);
    }
    jsonResponse(['success' => true]);
}

// -------- 销售提成：批次列表 --------
function handleGetCommissionSettlements($pdo) {
    $userId = verifyToken();
    $role = getUserRole($pdo, $userId);
    $status = $_GET['status'] ?? ''; // pending_proof | settled | all
    $where = "1=1"; $args = [];
    if ($status && $status !== 'all') { $where .= " AND status=?"; $args[] = $status; }
    // 非财务/admin：只看自己（按 owner_name 匹配登录用户）
    if ($role !== 'admin' && $role !== 'finance_team') {
        $uname = getCurrentUserName($pdo);
        $where .= " AND owner_name=?";
        $args[] = $uname;
    } elseif (!empty($_GET['owner_name'])) {
        $where .= " AND owner_name=?";
        $args[] = (string)$_GET['owner_name'];
    }
    $stmt = $pdo->prepare("SELECT * FROM commission_settlements WHERE $where ORDER BY created_at DESC LIMIT 500");
    $stmt->execute($args);
    $rows = $stmt->fetchAll();
    foreach ($rows as &$r) {
        $r['proof_files'] = json_decode((string)$r['proof_files'] ?: '[]', true) ?: [];
    }
    jsonResponse(['success' => true, 'data' => $rows]);
}

// -------- 销售提成：单批次明细 --------
function handleGetCommissionSettlementDetail($pdo) {
    $userId = verifyToken();
    $role = getUserRole($pdo, $userId);
    $batchId = (int)($_GET['batch_id'] ?? 0);
    if (!$batchId) jsonResponse(['success' => false, 'errorMessage' => 'batch_id required'], 400);
    $s = $pdo->prepare("SELECT * FROM commission_settlements WHERE id=?");
    $s->execute([$batchId]);
    $batch = $s->fetch();
    if (!$batch) jsonResponse(['success' => false, 'errorMessage' => '批次不存在'], 404);
    $batch['proof_files'] = json_decode((string)$batch['proof_files'] ?: '[]', true) ?: [];

    // 权限：非财务/admin 只能看自己的
    if ($role !== 'admin' && $role !== 'finance_team') {
        $uname = getCurrentUserName($pdo);
        if ((string)$batch['owner_name'] !== $uname) jsonResponse(['success' => false, 'errorMessage' => 'forbidden'], 403);
    }
    $itm = $pdo->prepare("SELECT op.*, o.name as opp_name, o.customer_name
                          FROM opportunity_profits op
                          LEFT JOIN opportunities o ON op.opportunity_id=o.id
                          WHERE op.settlement_batch_id=?
                          ORDER BY op.locked_at DESC");
    $itm->execute([$batchId]);
    jsonResponse(['success' => true, 'batch' => $batch, 'items' => $itm->fetchAll()]);
}

// -------- 执行绩效：创建批次 --------
function handleCreateExecutorCommissionSettlement($pdo, $input) {
    ensureFinanceRole($pdo);
    $userId = verifyToken();
    $uname = getCurrentUserName($pdo);
    $itemIds = $input['item_ids'] ?? [];
    $notes = (string)($input['notes'] ?? '');
    if (!is_array($itemIds) || empty($itemIds)) {
        jsonResponse(['success' => false, 'errorMessage' => '请选择至少一条提成记录'], 400);
    }
    $ph = implode(',', array_fill(0, count($itemIds), '?'));
    $args = array_map('intval', $itemIds);
    $rows = $pdo->prepare("SELECT id, executor_id, executor_name, currency, commission FROM executor_commissions
                           WHERE id IN ($ph)
                             AND released_at IS NULL
                             AND (settlement_batch_id=0 OR settlement_batch_id IS NULL)");
    $rows->execute($args);
    $valid = $rows->fetchAll();
    if (empty($valid)) jsonResponse(['success' => false, 'errorMessage' => '所选记录无效或已在其他批次'], 400);

    $execIds = array_unique(array_map(fn($r) => (int)$r['executor_id'], $valid));
    if (count($execIds) > 1) jsonResponse(['success' => false, 'errorMessage' => '所选记录执行人不一致，请分批结算'], 400);
    $currencies = array_unique(array_map(fn($r) => $r['currency'] ?: 'IDR', $valid));
    if (count($currencies) > 1) jsonResponse(['success' => false, 'errorMessage' => '币种不一致，请分批结算'], 400);
    $total = array_sum(array_map(fn($r) => (float)$r['commission'], $valid));
    $currency = $currencies[0];
    $execId = $execIds[0];
    $execName = (string)$valid[0]['executor_name'];

    $pdo->beginTransaction();
    try {
        $batchNo = genBatchNo('E');
        $ins = $pdo->prepare("INSERT INTO executor_commission_settlements
            (batch_no, executor_id, executor_name, currency, total_amount, item_count, status, notes, created_by, created_by_name)
            VALUES (?, ?, ?, ?, ?, ?, 'pending_proof', ?, ?, ?)");
        $ins->execute([$batchNo, $execId, $execName, $currency, round($total, 2), count($valid), $notes, $userId, $uname]);
        $batchId = (int)$pdo->lastInsertId();

        $validIds = array_map(fn($r) => (int)$r['id'], $valid);
        $upPH = implode(',', array_fill(0, count($validIds), '?'));
        $pdo->prepare("UPDATE executor_commissions SET settlement_batch_id=? WHERE id IN ($upPH)")
            ->execute(array_merge([$batchId], $validIds));
        $pdo->commit();
    } catch (Exception $e) {
        $pdo->rollBack();
        jsonResponse(['success' => false, 'errorMessage' => '生成失败：' . $e->getMessage()], 500);
    }
    jsonResponse(['success' => true, 'batch_id' => $batchId, 'batch_no' => $batchNo, 'total' => $total, 'count' => count($valid)]);
}

// -------- 执行绩效：上传凭证 --------
function handleUploadExecutorCommissionSettlementProof($pdo) {
    ensureFinanceRole($pdo);
    $userId = verifyToken();
    $uname = getCurrentUserName($pdo);
    $batchId = (int)($_POST['batch_id'] ?? $_GET['batch_id'] ?? 0);
    if (!$batchId) jsonResponse(['success' => false, 'errorMessage' => 'batch_id required'], 400);
    $s = $pdo->prepare("SELECT id, status, executor_id, proof_files FROM executor_commission_settlements WHERE id=?");
    $s->execute([$batchId]);
    $b = $s->fetch();
    if (!$b) jsonResponse(['success' => false, 'errorMessage' => '批次不存在'], 404);
    if ($b['status'] === 'settled') jsonResponse(['success' => false, 'errorMessage' => '该批次已结算'], 400);

    $saved = saveSettlementProofs('executor', $batchId, $pdo);
    if (empty($saved)) jsonResponse(['success' => false, 'errorMessage' => '凭证上传失败'], 400);
    $existing = json_decode((string)$b['proof_files'] ?: '[]', true) ?: [];
    $all = array_merge($existing, $saved);

    $pdo->prepare("UPDATE executor_commission_settlements SET proof_files=?, status='settled', settled_at=(datetime('now','+7 hours')), settled_by=?, settled_by_name=? WHERE id=?")
        ->execute([json_encode($all, JSON_UNESCAPED_UNICODE), $userId, $uname, $batchId]);
    $pdo->prepare("UPDATE executor_commissions SET released_at=(datetime('now','+7 hours')), released_by=?, released_by_name=? WHERE settlement_batch_id=?")
        ->execute([$userId, $uname, $batchId]);
    try {
        createNotification($pdo, (int)$b['executor_id'], 'executor_commission_released',
            '', '', '/finance/executor-commission', 'executor_commission_batch', $batchId,
            'executor_commission_released', []);
    } catch (Exception $e) {}
    jsonResponse(['success' => true, 'proof_files' => $all]);
}

// -------- 执行绩效：撤销批次 --------
function handleVoidExecutorCommissionSettlement($pdo, $input) {
    ensureFinanceRole($pdo);
    $batchId = (int)($input['batch_id'] ?? 0);
    if (!$batchId) jsonResponse(['success' => false, 'errorMessage' => 'batch_id required'], 400);
    $s = $pdo->prepare("SELECT status FROM executor_commission_settlements WHERE id=?");
    $s->execute([$batchId]);
    $st = $s->fetchColumn();
    if ($st === false) jsonResponse(['success' => false, 'errorMessage' => '批次不存在'], 404);
    if ($st === 'settled') jsonResponse(['success' => false, 'errorMessage' => '已结算不能撤销'], 400);
    $pdo->beginTransaction();
    try {
        $pdo->prepare("UPDATE executor_commissions SET settlement_batch_id=0 WHERE settlement_batch_id=?")->execute([$batchId]);
        $pdo->prepare("DELETE FROM executor_commission_settlements WHERE id=?")->execute([$batchId]);
        $pdo->commit();
    } catch (Exception $e) {
        $pdo->rollBack();
        jsonResponse(['success' => false, 'errorMessage' => '撤销失败：' . $e->getMessage()], 500);
    }
    jsonResponse(['success' => true]);
}

// -------- 执行绩效：批次列表 --------
function handleGetExecutorCommissionSettlements($pdo) {
    $userId = verifyToken();
    $role = getUserRole($pdo, $userId);
    $status = $_GET['status'] ?? '';
    $where = "1=1"; $args = [];
    if ($status && $status !== 'all') { $where .= " AND status=?"; $args[] = $status; }
    if ($role !== 'admin' && $role !== 'finance_team') {
        $where .= " AND executor_id=?";
        $args[] = $userId;
    } elseif (!empty($_GET['executor_id'])) {
        $where .= " AND executor_id=?";
        $args[] = (int)$_GET['executor_id'];
    }
    $stmt = $pdo->prepare("SELECT * FROM executor_commission_settlements WHERE $where ORDER BY created_at DESC LIMIT 500");
    $stmt->execute($args);
    $rows = $stmt->fetchAll();
    foreach ($rows as &$r) { $r['proof_files'] = json_decode((string)$r['proof_files'] ?: '[]', true) ?: []; }
    jsonResponse(['success' => true, 'data' => $rows]);
}

// ==================== 渠道佣金 & 结算批次 ====================

// 渠道佣金明细列表（财务/admin 看全部；普通用户看自己为渠道对接人的 —— 暂无角色，先全部可查）
function handleGetChannelCommissions($pdo) {
    ensureFinanceRole($pdo);
    $status = $_GET['status'] ?? 'pending_release';
    $where = "1=1"; $args = [];
    if ($status === 'pending_release') {
        $where .= " AND cc.released_at IS NULL AND (cc.settlement_batch_id=0 OR cc.settlement_batch_id IS NULL)";
    } elseif ($status === 'released') {
        $where .= " AND cc.released_at IS NOT NULL";
    }
    if (!empty($_GET['channel_id'])) {
        $where .= " AND cc.channel_id=?"; $args[] = (int)$_GET['channel_id'];
    }
    $stmt = $pdo->prepare("SELECT cc.*, o.name as opp_name, o.customer_name
                           FROM channel_commissions cc
                           LEFT JOIN opportunities o ON cc.opportunity_id=o.id
                           WHERE $where
                           ORDER BY cc.locked_at DESC LIMIT 500");
    $stmt->execute($args);
    jsonResponse(['success' => true, 'data' => $stmt->fetchAll()]);
}

// 创建渠道结算批次
function handleCreateChannelSettlement($pdo, $input) {
    ensureFinanceRole($pdo);
    $userId = verifyToken();
    $uname = getCurrentUserName($pdo);
    $itemIds = $input['item_ids'] ?? [];
    $notes = (string)($input['notes'] ?? '');
    if (!is_array($itemIds) || empty($itemIds)) {
        jsonResponse(['success' => false, 'errorMessage' => '请选择至少一条渠道佣金记录'], 400);
    }
    $ph = implode(',', array_fill(0, count($itemIds), '?'));
    $args = array_map('intval', $itemIds);
    $rows = $pdo->prepare("SELECT id, channel_id, channel_name, currency, commission FROM channel_commissions
                           WHERE id IN ($ph)
                             AND released_at IS NULL
                             AND (settlement_batch_id=0 OR settlement_batch_id IS NULL)");
    $rows->execute($args);
    $valid = $rows->fetchAll();
    if (empty($valid)) jsonResponse(['success' => false, 'errorMessage' => '所选记录无效或已在其他批次'], 400);

    $chIds = array_unique(array_map(fn($r) => (int)$r['channel_id'], $valid));
    if (count($chIds) > 1) jsonResponse(['success' => false, 'errorMessage' => '所选记录渠道不一致，请分批结算'], 400);
    $currencies = array_unique(array_map(fn($r) => $r['currency'] ?: 'IDR', $valid));
    if (count($currencies) > 1) jsonResponse(['success' => false, 'errorMessage' => '币种不一致，请分批结算'], 400);

    $total = array_sum(array_map(fn($r) => (float)$r['commission'], $valid));
    $currency = $currencies[0];
    $chId = $chIds[0];
    $chName = (string)$valid[0]['channel_name'];

    $pdo->beginTransaction();
    try {
        $batchNo = genBatchNo('CH');
        $ins = $pdo->prepare("INSERT INTO channel_settlements
            (batch_no, channel_id, channel_name, currency, total_amount, item_count, status, notes, created_by, created_by_name)
            VALUES (?, ?, ?, ?, ?, ?, 'pending_proof', ?, ?, ?)");
        $ins->execute([$batchNo, $chId, $chName, $currency, round($total, 2), count($valid), $notes, $userId, $uname]);
        $batchId = (int)$pdo->lastInsertId();

        $validIds = array_map(fn($r) => (int)$r['id'], $valid);
        $upPH = implode(',', array_fill(0, count($validIds), '?'));
        $pdo->prepare("UPDATE channel_commissions SET settlement_batch_id=? WHERE id IN ($upPH)")
            ->execute(array_merge([$batchId], $validIds));
        $pdo->commit();
    } catch (Exception $e) {
        $pdo->rollBack();
        jsonResponse(['success' => false, 'errorMessage' => '生成失败：' . $e->getMessage()], 500);
    }
    jsonResponse(['success' => true, 'batch_id' => $batchId, 'batch_no' => $batchNo, 'total' => $total, 'count' => count($valid)]);
}

// 上传凭证并结算
function handleUploadChannelSettlementProof($pdo) {
    ensureFinanceRole($pdo);
    $userId = verifyToken();
    $uname = getCurrentUserName($pdo);
    $batchId = (int)($_POST['batch_id'] ?? $_GET['batch_id'] ?? 0);
    if (!$batchId) jsonResponse(['success' => false, 'errorMessage' => 'batch_id required'], 400);
    $s = $pdo->prepare("SELECT id, status, channel_id, proof_files FROM channel_settlements WHERE id=?");
    $s->execute([$batchId]);
    $b = $s->fetch();
    if (!$b) jsonResponse(['success' => false, 'errorMessage' => '批次不存在'], 404);
    if ($b['status'] === 'settled') jsonResponse(['success' => false, 'errorMessage' => '该批次已结算'], 400);

    $saved = saveSettlementProofs('channel', $batchId, $pdo);
    if (empty($saved)) jsonResponse(['success' => false, 'errorMessage' => '凭证上传失败'], 400);
    $existing = json_decode((string)$b['proof_files'] ?: '[]', true) ?: [];
    $all = array_merge($existing, $saved);

    $pdo->prepare("UPDATE channel_settlements SET proof_files=?, status='settled', settled_at=(datetime('now','+7 hours')), settled_by=?, settled_by_name=? WHERE id=?")
        ->execute([json_encode($all, JSON_UNESCAPED_UNICODE), $userId, $uname, $batchId]);
    $pdo->prepare("UPDATE channel_commissions SET released_at=(datetime('now','+7 hours')), released_by=?, released_by_name=? WHERE settlement_batch_id=?")
        ->execute([$userId, $uname, $batchId]);
    jsonResponse(['success' => true, 'proof_files' => $all]);
}

// 撤销批次
function handleVoidChannelSettlement($pdo, $input) {
    ensureFinanceRole($pdo);
    $batchId = (int)($input['batch_id'] ?? 0);
    if (!$batchId) jsonResponse(['success' => false, 'errorMessage' => 'batch_id required'], 400);
    $s = $pdo->prepare("SELECT status FROM channel_settlements WHERE id=?");
    $s->execute([$batchId]);
    $st = $s->fetchColumn();
    if ($st === false) jsonResponse(['success' => false, 'errorMessage' => '批次不存在'], 404);
    if ($st === 'settled') jsonResponse(['success' => false, 'errorMessage' => '已结算不能撤销'], 400);
    $pdo->beginTransaction();
    try {
        $pdo->prepare("UPDATE channel_commissions SET settlement_batch_id=0 WHERE settlement_batch_id=?")->execute([$batchId]);
        $pdo->prepare("DELETE FROM channel_settlements WHERE id=?")->execute([$batchId]);
        $pdo->commit();
    } catch (Exception $e) {
        $pdo->rollBack();
        jsonResponse(['success' => false, 'errorMessage' => '撤销失败：' . $e->getMessage()], 500);
    }
    jsonResponse(['success' => true]);
}

// 批次列表
function handleGetChannelSettlements($pdo) {
    ensureFinanceRole($pdo);
    $status = $_GET['status'] ?? '';
    $where = "1=1"; $args = [];
    if ($status && $status !== 'all') { $where .= " AND status=?"; $args[] = $status; }
    if (!empty($_GET['channel_id'])) { $where .= " AND channel_id=?"; $args[] = (int)$_GET['channel_id']; }
    $stmt = $pdo->prepare("SELECT * FROM channel_settlements WHERE $where ORDER BY created_at DESC LIMIT 500");
    $stmt->execute($args);
    $rows = $stmt->fetchAll();
    foreach ($rows as &$r) { $r['proof_files'] = json_decode((string)$r['proof_files'] ?: '[]', true) ?: []; }
    jsonResponse(['success' => true, 'data' => $rows]);
}

// 单批次明细
function handleGetChannelSettlementDetail($pdo) {
    ensureFinanceRole($pdo);
    $batchId = (int)($_GET['batch_id'] ?? 0);
    if (!$batchId) jsonResponse(['success' => false, 'errorMessage' => 'batch_id required'], 400);
    $s = $pdo->prepare("SELECT * FROM channel_settlements WHERE id=?");
    $s->execute([$batchId]);
    $batch = $s->fetch();
    if (!$batch) jsonResponse(['success' => false, 'errorMessage' => '批次不存在'], 404);
    $batch['proof_files'] = json_decode((string)$batch['proof_files'] ?: '[]', true) ?: [];
    $itm = $pdo->prepare("SELECT cc.*, o.name as opp_name, o.customer_name
                          FROM channel_commissions cc
                          LEFT JOIN opportunities o ON cc.opportunity_id=o.id
                          WHERE cc.settlement_batch_id=?
                          ORDER BY cc.locked_at DESC");
    $itm->execute([$batchId]);
    jsonResponse(['success' => true, 'batch' => $batch, 'items' => $itm->fetchAll()]);
}

// -------- 执行绩效：单批次明细 --------
function handleGetExecutorCommissionSettlementDetail($pdo) {
    $userId = verifyToken();
    $role = getUserRole($pdo, $userId);
    $batchId = (int)($_GET['batch_id'] ?? 0);
    if (!$batchId) jsonResponse(['success' => false, 'errorMessage' => 'batch_id required'], 400);
    $s = $pdo->prepare("SELECT * FROM executor_commission_settlements WHERE id=?");
    $s->execute([$batchId]);
    $batch = $s->fetch();
    if (!$batch) jsonResponse(['success' => false, 'errorMessage' => '批次不存在'], 404);
    $batch['proof_files'] = json_decode((string)$batch['proof_files'] ?: '[]', true) ?: [];
    if ($role !== 'admin' && $role !== 'finance_team') {
        if ((int)$batch['executor_id'] !== $userId) jsonResponse(['success' => false, 'errorMessage' => 'forbidden'], 403);
    }
    $itm = $pdo->prepare("SELECT ec.*, dt.service_name, dt.opportunity_name, o.name as opp_name
                          FROM executor_commissions ec
                          LEFT JOIN delivery_tasks dt ON ec.task_id=dt.id
                          LEFT JOIN opportunities o ON ec.opportunity_id=o.id
                          WHERE ec.settlement_batch_id=?
                          ORDER BY ec.locked_at DESC");
    $itm->execute([$batchId]);
    jsonResponse(['success' => true, 'batch' => $batch, 'items' => $itm->fetchAll()]);
}

// ==================== PAYMENT ACCOUNTS ====================

function handleGetPaymentAccounts($pdo) {
    $where = "WHERE 1=1";
    $params = [];

    if (!empty($_GET['type'])) {
        $where .= " AND type = ?";
        $params[] = $_GET['type'];
    }
    if (!empty($_GET['status'])) {
        $where .= " AND status = ?";
        $params[] = $_GET['status'];
    }

    $stmt = $pdo->prepare("SELECT * FROM payment_accounts $where ORDER BY created_at DESC");
    $stmt->execute($params);
    $data = $stmt->fetchAll();

    jsonResponse(['success' => true, 'data' => $data]);
}

function handleCreatePaymentAccount($pdo, $input) {
    $stmt = $pdo->prepare("INSERT INTO payment_accounts (type, company_name, bank_name, account_number, account_name, branch, qr_code_url, notes, status) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)");
    $stmt->execute([
        $input['type'] ?? '',
        $input['company_name'] ?? '',
        $input['bank_name'] ?? '',
        $input['account_number'] ?? '',
        $input['account_name'] ?? '',
        $input['branch'] ?? '',
        $input['qr_code_url'] ?? '',
        $input['notes'] ?? '',
        $input['status'] ?? 'active',
    ]);

    jsonResponse(['success' => true, 'id' => (int)$pdo->lastInsertId()]);
}

function handleUpdatePaymentAccount($pdo, $input) {
    $id = $input['id'] ?? 0;
    if (!$id) {
        jsonResponse(['success' => false, 'errorMessage' => 'ID is required'], 400);
    }

    $stmt = $pdo->prepare("UPDATE payment_accounts SET type=?, company_name=?, bank_name=?, account_number=?, account_name=?, branch=?, qr_code_url=?, notes=?, status=? WHERE id=?");
    $stmt->execute([
        $input['type'] ?? '',
        $input['company_name'] ?? '',
        $input['bank_name'] ?? '',
        $input['account_number'] ?? '',
        $input['account_name'] ?? '',
        $input['branch'] ?? '',
        $input['qr_code_url'] ?? '',
        $input['notes'] ?? '',
        $input['status'] ?? 'active',
        $id,
    ]);

    jsonResponse(['success' => true]);
}

function handleDeletePaymentAccount($pdo, $input) {
    $id = $input['id'] ?? 0;
    if (!$id) {
        jsonResponse(['success' => false, 'errorMessage' => 'ID is required'], 400);
    }

    $stmt = $pdo->prepare("DELETE FROM payment_accounts WHERE id = ?");
    $stmt->execute([$id]);

    jsonResponse(['success' => true]);
}

// ==================== BANK TRANSACTIONS（银行明细） ====================

function handleGetBankTransactions($pdo) {
    ensureFinanceRole($pdo);
    $accountId = (int)($_GET['account_id'] ?? 0);
    $start = (string)($_GET['start'] ?? '');
    $end = (string)($_GET['end'] ?? '');
    $sql = "SELECT bt.*, u.name as imported_user_name
            FROM bank_transactions bt LEFT JOIN users u ON bt.imported_by=u.id
            WHERE 1=1";
    $args = [];
    if ($accountId > 0) { $sql .= ' AND bt.account_id=?'; $args[] = $accountId; }
    if ($start !== '') { $sql .= ' AND bt.txn_date >= ?'; $args[] = $start; }
    if ($end !== '') { $sql .= ' AND bt.txn_date <= ?'; $args[] = $end . ' 23:59:59'; }
    $sql .= ' ORDER BY bt.txn_date DESC, bt.id DESC LIMIT 1000';
    $st = $pdo->prepare($sql);
    $st->execute($args);
    jsonResponse(['success' => true, 'data' => $st->fetchAll()]);
}

function handleCreateBankTransaction($pdo, $input) {
    $uid = ensureFinanceRole($pdo);
    require_once __DIR__ . '/../includes/openai_bank.php';
    $accountId = (int)($input['account_id'] ?? 0);
    if (!$accountId) jsonResponse(['success' => false, 'errorMessage' => 'account_id 必填'], 400);
    $row = [
        'txn_date' => trim((string)($input['txn_date'] ?? '')),
        'amount' => (float)($input['amount'] ?? 0),
        'currency' => trim((string)($input['currency'] ?? 'CNY')),
        'counterparty' => trim((string)($input['counterparty'] ?? '')),
        'reference' => trim((string)($input['reference'] ?? '')),
        'bank_ref' => trim((string)($input['bank_ref'] ?? '')),
        'notes' => trim((string)($input['notes'] ?? '')),
    ];
    if ($row['txn_date'] === '') jsonResponse(['success' => false, 'errorMessage' => 'txn_date 必填'], 400);
    if (abs($row['amount']) < 0.001) jsonResponse(['success' => false, 'errorMessage' => '金额不能为 0'], 400);

    $hash = bankTxnDedupHash($accountId, $row);
    $uname = getCurrentUserName($pdo);
    try {
        $st = $pdo->prepare("INSERT INTO bank_transactions
            (account_id, txn_date, amount, currency, counterparty, reference, bank_ref, dedup_hash,
             source, notes, imported_by, imported_by_name)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'manual', ?, ?, ?)");
        $st->execute([
            $accountId, $row['txn_date'], $row['amount'], $row['currency'],
            $row['counterparty'], $row['reference'], $row['bank_ref'], $hash,
            $row['notes'], $uid, $uname,
        ]);
        jsonResponse(['success' => true, 'id' => (int)$pdo->lastInsertId()]);
    } catch (PDOException $e) {
        if (strpos($e->getMessage(), 'UNIQUE') !== false) {
            jsonResponse(['success' => false, 'errorMessage' => '重复流水（已存在金额、日期、对方、流水号完全相同的记录）'], 409);
        }
        jsonResponse(['success' => false, 'errorMessage' => '保存失败：' . $e->getMessage()], 500);
    }
}

function handleDeleteBankTransaction($pdo, $input) {
    ensureFinanceRole($pdo);
    $id = (int)($input['id'] ?? 0);
    if (!$id) jsonResponse(['success' => false, 'errorMessage' => 'id 必填'], 400);
    $pdo->prepare("DELETE FROM bank_transactions WHERE id=?")->execute([$id]);
    jsonResponse(['success' => true]);
}

// 上传银行对账单 → OpenAI 解析 → 返回 preview 行（不直接落库，由 confirmBankImport 落库）
// 异步：上传立刻建 job，给前端返回 job_id，断开 nginx，后续 PHP-FPM 后台跑 OpenAI；
// 前端轮询 getBankImportJob 拿结果。彻底规避 nginx/PHP 30~60s 同步超时
function handleImportBankStatement($pdo) {
    ensureFinanceRole($pdo);
    require_once __DIR__ . '/../includes/openai_bank.php';
    @set_time_limit(360);
    @ini_set('default_socket_timeout', '320');

    // 任务表（懒建）
    try {
        $pdo->exec("CREATE TABLE IF NOT EXISTS bank_import_jobs (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            account_id INTEGER NOT NULL,
            bank_code TEXT NOT NULL,
            file_name TEXT DEFAULT '',
            file_size INTEGER DEFAULT 0,
            status TEXT DEFAULT 'processing',
            result_json TEXT DEFAULT '',
            error TEXT DEFAULT '',
            created_by INTEGER DEFAULT 0,
            created_at DATETIME DEFAULT (datetime('now','+7 hours')),
            completed_at DATETIME
        )");
    } catch (PDOException $e) {}

    $accountId = (int)($_POST['account_id'] ?? 0);
    $bankCode = trim((string)($_POST['bank_code'] ?? ''));
    if (!$accountId || $bankCode === '') jsonResponse(['success' => false, 'errorMessage' => 'account_id + bank_code 必填'], 400);
    if (empty($_FILES['file'])) jsonResponse(['success' => false, 'errorMessage' => '未收到文件'], 400);
    $file = $_FILES['file'];
    if ($file['error'] !== UPLOAD_ERR_OK) jsonResponse(['success' => false, 'errorMessage' => '上传错误'], 400);
    if ($file['size'] > 20 * 1024 * 1024) jsonResponse(['success' => false, 'errorMessage' => '文件超过 20MB'], 400);

    // 必须在 fastcgi_finish_request 之前读出来：连接断开后 $_FILES tmp 会被清理
    $bin = file_get_contents($file['tmp_name']);
    if ($bin === false) jsonResponse(['success' => false, 'errorMessage' => '读取文件失败'], 500);

    $uid = (int)(function_exists('currentUserIdSafe') ? currentUserIdSafe() : 0);
    $uname = (string)getCurrentUserName($pdo);
    $ins = $pdo->prepare("INSERT INTO bank_import_jobs (account_id, bank_code, file_name, file_size, status, created_by) VALUES (?, ?, ?, ?, 'processing', ?)");
    $ins->execute([$accountId, $bankCode, $file['name'], (int)$file['size'], $uid]);
    $jobId = (int)$pdo->lastInsertId();

    // 立刻给前端响应 job_id，关闭连接（PHP-FPM 进程继续干）
    header('Content-Type: application/json; charset=utf-8');
    echo json_encode(['success' => true, 'job_id' => $jobId], JSON_UNESCAPED_UNICODE);
    if (function_exists('fastcgi_finish_request')) { fastcgi_finish_request(); }
    @ignore_user_abort(true);

    // ===== 异步段：跑 OpenAI → 直接落 bank_transactions（dedup_hash UNIQUE 兜底） =====
    $source = 'import_' . preg_replace('/[^a-z]/', '', strtolower($bankCode));
    try {
        $result = openaiParseBankStatement($pdo, $bankCode, $bin, $file['name']);
        if (!$result['ok']) {
            $errStmt = $pdo->prepare("UPDATE bank_import_jobs SET status='failed', error=?, completed_at=(datetime('now','+7 hours')) WHERE id=?");
            $errStmt->execute([substr((string)$result['error'], 0, 500), $jobId]);
            return;
        }
        $rows = $result['rows'];
        $inserted = 0; $skipped = 0;
        foreach ($rows as $r) {
            if (!is_array($r)) continue;
            $clean = [
                'txn_date' => trim((string)($r['txn_date'] ?? '')),
                'amount' => (float)($r['amount'] ?? 0),
                'currency' => trim((string)($r['currency'] ?? '')),
                'counterparty' => trim((string)($r['counterparty'] ?? '')),
                'reference' => trim((string)($r['reference'] ?? '')),
                'bank_ref' => trim((string)($r['bank_ref'] ?? '')),
            ];
            if ($clean['txn_date'] === '' || abs($clean['amount']) < 0.001) { $skipped++; continue; }
            $hash = bankTxnDedupHash($accountId, $clean);
            try {
                $st = $pdo->prepare("INSERT INTO bank_transactions
                    (account_id, txn_date, amount, currency, counterparty, reference, bank_ref, dedup_hash,
                     source, raw_json, imported_by, imported_by_name)
                    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)");
                $st->execute([
                    $accountId, $clean['txn_date'], $clean['amount'], $clean['currency'],
                    $clean['counterparty'], $clean['reference'], $clean['bank_ref'], $hash,
                    $source, json_encode($clean, JSON_UNESCAPED_UNICODE), $uid, $uname,
                ]);
                $inserted++;
            } catch (PDOException $e) {
                if (strpos($e->getMessage(), 'UNIQUE') !== false) { $skipped++; continue; }
                error_log('bank_import insert fail job=' . $jobId . ': ' . $e->getMessage());
                $skipped++;
            }
        }
        $summary = ['inserted' => $inserted, 'skipped' => $skipped, 'total' => count($rows)];
        $upd = $pdo->prepare("UPDATE bank_import_jobs SET status='completed', result_json=?, completed_at=(datetime('now','+7 hours')) WHERE id=?");
        $upd->execute([json_encode($summary, JSON_UNESCAPED_UNICODE), $jobId]);
    } catch (Throwable $e) {
        error_log('handleImportBankStatement async fail job=' . $jobId . ': ' . $e->getMessage());
        try {
            $errStmt = $pdo->prepare("UPDATE bank_import_jobs SET status='failed', error=?, completed_at=(datetime('now','+7 hours')) WHERE id=?");
            $errStmt->execute([substr($e->getMessage(), 0, 500), $jobId]);
        } catch (Throwable $e2) {}
    }
}

// 查询银行对账单 AI 解析任务状态/结果
function handleGetBankImportJob($pdo): void {
    verifyToken();
    $id = (int)($_GET['id'] ?? 0);
    if (!$id) jsonResponse(['success' => false, 'errorMessage' => 'id required'], 400);
    $stmt = $pdo->prepare("SELECT id, account_id, bank_code, file_name, status, result_json, error, created_at, completed_at FROM bank_import_jobs WHERE id=?");
    $stmt->execute([$id]);
    $job = $stmt->fetch();
    if (!$job) jsonResponse(['success' => false, 'errorMessage' => 'job not found'], 404);
    $resp = [
        'success' => true,
        'status' => (string)$job['status'],
        'file_name' => (string)$job['file_name'],
        'created_at' => (string)$job['created_at'],
        'completed_at' => (string)($job['completed_at'] ?? ''),
    ];
    if ($job['status'] === 'completed') {
        $resp['data'] = json_decode((string)$job['result_json'], true) ?: [];
    } elseif ($job['status'] === 'failed') {
        $resp['errorMessage'] = (string)$job['error'];
    }
    jsonResponse($resp);
}

// 把 preview 行批量落库（按 dedup_hash 去重；冲突的跳过不报错）
function handleConfirmBankImport($pdo, $input) {
    $uid = ensureFinanceRole($pdo);
    $accountId = (int)($input['account_id'] ?? 0);
    $bankCode = trim((string)($input['bank_code'] ?? ''));
    $rows = $input['rows'] ?? [];
    if (!$accountId || !is_array($rows) || empty($rows)) jsonResponse(['success' => false, 'errorMessage' => '参数错误'], 400);
    $uname = getCurrentUserName($pdo);
    $source = 'import_' . preg_replace('/[^a-z]/', '', strtolower($bankCode));
    $inserted = 0;
    $skipped = 0;
    foreach ($rows as $r) {
        if (!is_array($r)) continue;
        $clean = [
            'txn_date' => trim((string)($r['txn_date'] ?? '')),
            'amount' => (float)($r['amount'] ?? 0),
            'currency' => trim((string)($r['currency'] ?? '')),
            'counterparty' => trim((string)($r['counterparty'] ?? '')),
            'reference' => trim((string)($r['reference'] ?? '')),
            'bank_ref' => trim((string)($r['bank_ref'] ?? '')),
        ];
        if ($clean['txn_date'] === '' || abs($clean['amount']) < 0.001) { $skipped++; continue; }
        require_once __DIR__ . '/../includes/openai_bank.php';
        $hash = bankTxnDedupHash($accountId, $clean);
        try {
            $st = $pdo->prepare("INSERT INTO bank_transactions
                (account_id, txn_date, amount, currency, counterparty, reference, bank_ref, dedup_hash,
                 source, raw_json, imported_by, imported_by_name)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)");
            $st->execute([
                $accountId, $clean['txn_date'], $clean['amount'], $clean['currency'],
                $clean['counterparty'], $clean['reference'], $clean['bank_ref'], $hash,
                $source, json_encode($clean, JSON_UNESCAPED_UNICODE), $uid, $uname,
            ]);
            $inserted++;
        } catch (PDOException $e) {
            if (strpos($e->getMessage(), 'UNIQUE') !== false) { $skipped++; continue; }
            // 其它错误抛出
            jsonResponse(['success' => false, 'errorMessage' => '保存失败：' . $e->getMessage(), 'inserted' => $inserted, 'skipped' => $skipped], 500);
        }
    }
    jsonResponse(['success' => true, 'inserted' => $inserted, 'skipped' => $skipped]);
}

// ==================== USERS ====================

function handleGetUsers($pdo) {
    $role = $_GET['role'] ?? '';
    $status = $_GET['status'] ?? '';
    $keyword = $_GET['keyword'] ?? '';

    $sql = "SELECT u.id, u.username, u.name, u.role, u.email, u.phone, u.status, u.lang, u.team_id, u.wecom_userid, u.created_at,
            t.name as team_name
            FROM users u LEFT JOIN sales_teams t ON u.team_id = t.id WHERE 1=1";
    $params = [];

    if ($role) {
        $sql .= " AND u.role = ?";
        $params[] = $role;
    }
    if ($status) {
        $sql .= " AND u.status = ?";
        $params[] = $status;
    }
    if ($keyword) {
        $sql .= " AND (u.name LIKE ? OR u.username LIKE ? OR u.email LIKE ?)";
        $params[] = "%$keyword%";
        $params[] = "%$keyword%";
        $params[] = "%$keyword%";
    }

    $sql .= " ORDER BY u.id ASC";

    $stmt = $pdo->prepare($sql);
    $stmt->execute($params);
    $data = $stmt->fetchAll();

    jsonResponse(['success' => true, 'data' => $data]);
}

function handleCreateUser($pdo, $input) {
    $username = $input['username'] ?? '';
    $password = $input['password'] ?? '';
    $name = $input['name'] ?? '';
    $role = $input['role'] ?? 'sales';

    if (!$username || !$password || !$name) {
        jsonResponse(['success' => false, 'errorMessage' => '用户名、密码和姓名必填'], 400);
    }

    // Check duplicate username
    $check = $pdo->prepare("SELECT id FROM users WHERE username = ?");
    $check->execute([$username]);
    if ($check->fetch()) {
        jsonResponse(['success' => false, 'errorMessage' => '用户名已存在'], 400);
    }

    $hashedPassword = password_hash($password, PASSWORD_DEFAULT);

    $stmt = $pdo->prepare("INSERT INTO users (username, password, name, role, email, phone, status, lang, team_id, wecom_userid) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)");
    $stmt->execute([
        $username,
        $hashedPassword,
        $name,
        $role,
        $input['email'] ?? '',
        $input['phone'] ?? '',
        $input['status'] ?? 'active',
        $input['lang'] ?? 'zh',
        intval($input['team_id'] ?? 0),
        trim((string)($input['wecom_userid'] ?? '')),
    ]);

    $newUserId = (int)$pdo->lastInsertId();
    jsonResponse(['success' => true, 'id' => $newUserId]);
}

function handleUpdateUser($pdo, $input) {
    $id = $input['id'] ?? 0;
    if (!$id) {
        jsonResponse(['success' => false, 'errorMessage' => 'ID is required'], 400);
    }

    // Check duplicate username
    $username = $input['username'] ?? '';
    if ($username) {
        $check = $pdo->prepare("SELECT id FROM users WHERE username = ? AND id != ?");
        $check->execute([$username, $id]);
        if ($check->fetch()) {
            jsonResponse(['success' => false, 'errorMessage' => '用户名已存在'], 400);
        }
    }

    // 取改名前的旧 name，用于把冗余存了用户姓名的表（opportunities.owner / delivery_tasks.assigned_to_name）一并同步
    $oldNameStmt = $pdo->prepare("SELECT name FROM users WHERE id=?");
    $oldNameStmt->execute([$id]);
    $oldName = (string)($oldNameStmt->fetchColumn() ?: '');
    $newName = (string)($input['name'] ?? '');

    $stmt = $pdo->prepare("UPDATE users SET username=?, name=?, role=?, email=?, phone=?, status=?, lang=?, team_id=?, wecom_userid=? WHERE id=?");
    $stmt->execute([
        $username,
        $newName,
        $input['role'] ?? 'sales',
        $input['email'] ?? '',
        $input['phone'] ?? '',
        $input['status'] ?? 'active',
        $input['lang'] ?? 'zh',
        intval($input['team_id'] ?? 0),
        trim((string)($input['wecom_userid'] ?? '')),
        $id,
    ]);

    // 改名级联：项目里到处冗余存了用户姓名字符串，必须一并同步
    if ($newName !== '') {
        // (a) 有 user_id FK 的表：按 id 兜底重写（最稳，不依赖 oldName）
        $byId = [
            // [table, name_col, fk_col]
            ['delivery_tasks',        'assigned_to_name', 'assigned_to'],
            ['customers',             'created_by_name',  'created_by'],
            ['vendor_settlements',    'created_by_name',  'created_by'],
            ['vendor_settlements',    'settled_by_name',  'settled_by'],
            ['executor_commissions',  'executor_name',    'executor_id'],
            ['executor_commissions',  'created_by_name',  'created_by'],
            ['channel_settlements',   'created_by_name',  'created_by'],
        ];
        foreach ($byId as [$tbl, $col, $fk]) {
            try {
                $pdo->prepare("UPDATE $tbl SET $col=? WHERE $fk=?")->execute([$newName, $id]);
            } catch (PDOException $e) { /* 表/列缺失则跳过 */ }
        }
        // (b) 无 user_id 只能按"老名匹配"的表
        if ($oldName !== '' && $oldName !== $newName) {
            try {
                $pdo->prepare("UPDATE opportunities SET owner=? WHERE owner=?")->execute([$newName, $oldName]);
            } catch (PDOException $e) {}
        }
    }

    jsonResponse(['success' => true]);
}

function handleDeleteUser($pdo, $input) {
    $id = $input['id'] ?? 0;
    if (!$id) {
        jsonResponse(['success' => false, 'errorMessage' => 'ID is required'], 400);
    }

    // Prevent deleting self
    $userId = verifyToken();
    if ($id == $userId) {
        jsonResponse(['success' => false, 'errorMessage' => '不能删除自己的账户'], 400);
    }

    // Get name before deleting
    $nameStmt = $pdo->prepare("SELECT name, username FROM users WHERE id = ?");
    $nameStmt->execute([$id]);
    $nameRow = $nameStmt->fetch();

    $stmt = $pdo->prepare("DELETE FROM users WHERE id = ?");
    $stmt->execute([$id]);

    jsonResponse(['success' => true]);
}

function handleResetPassword($pdo, $input) {
    $id = $input['id'] ?? 0;
    $password = $input['password'] ?? '';

    if (!$id || !$password) {
        jsonResponse(['success' => false, 'errorMessage' => 'ID和新密码必填'], 400);
    }

    $hashedPassword = password_hash($password, PASSWORD_DEFAULT);
    $stmt = $pdo->prepare("UPDATE users SET password = ? WHERE id = ?");
    $stmt->execute([$hashedPassword, $id]);

    jsonResponse(['success' => true]);
}

function handleChangeOwnPassword($pdo, $input) {
    $userId = verifyToken();
    if (!$userId) {
        jsonResponse(['success' => false, 'errorMessage' => 'Unauthorized'], 401);
    }
    $oldPassword = $input['old_password'] ?? '';
    $newPassword = $input['new_password'] ?? '';
    if (!$oldPassword || !$newPassword) {
        jsonResponse(['success' => false, 'errorMessage' => '请输入旧密码和新密码'], 400);
    }
    if (strlen($newPassword) < 6) {
        jsonResponse(['success' => false, 'errorMessage' => '新密码至少6位'], 400);
    }
    // 验证旧密码
    $stmt = $pdo->prepare("SELECT password FROM users WHERE id = ?");
    $stmt->execute([$userId]);
    $user = $stmt->fetch();
    if (!$user || !password_verify($oldPassword, $user['password'])) {
        jsonResponse(['success' => false, 'errorMessage' => '旧密码不正确'], 400);
    }
    // 更新密码
    $hashedPassword = password_hash($newPassword, PASSWORD_DEFAULT);
    $stmt = $pdo->prepare("UPDATE users SET password = ? WHERE id = ?");
    $stmt->execute([$hashedPassword, $userId]);
    jsonResponse(['success' => true]);
}

// ==================== DELIVERY TASKS ====================

function handleGetDeliveryTasks($pdo) {
    $status = $_GET['status'] ?? '';
    $assigned_team = $_GET['assigned_team'] ?? '';
    $assigned_to = $_GET['assigned_to'] ?? '';
    $keyword = $_GET['keyword'] ?? '';
    $opportunity_id = $_GET['opportunity_id'] ?? '';

    $sql = "SELECT dt.*, p.name_id as product_name_id, p.code as product_code
            FROM delivery_tasks dt
            LEFT JOIN products p ON dt.product_id = p.id
            WHERE 1=1";
    $params = [];

    if ($opportunity_id) {
        $sql .= " AND dt.opportunity_id = ?";
        $params[] = $opportunity_id;
    }
    if ($status) {
        $sql .= " AND dt.status = ?";
        $params[] = $status;
    }
    if ($assigned_team) {
        $sql .= " AND dt.assigned_team = ?";
        $params[] = $assigned_team;
    }
    if ($assigned_to) {
        $sql .= " AND dt.assigned_to = ?";
        $params[] = $assigned_to;
    }
    if ($keyword) {
        $sql .= " AND (dt.service_name LIKE ? OR dt.opportunity_name LIKE ? OR dt.customer_name LIKE ?)";
        $params[] = "%$keyword%";
        $params[] = "%$keyword%";
        $params[] = "%$keyword%";
    }

    $sql .= " ORDER BY CASE dt.status WHEN 'pending' THEN 1 WHEN 'assigned' THEN 2 WHEN 'in_progress' THEN 3 WHEN 'completed' THEN 4 END, dt.created_at DESC";

    $stmt = $pdo->prepare($sql);
    $stmt->execute($params);
    $data = $stmt->fetchAll();

    jsonResponse(['success' => true, 'data' => $data]);
}

function handleCreateDeliveryTasks($pdo, $input) {
    $opportunityId = $input['opportunity_id'] ?? 0;
    $opportunityName = $input['opportunity_name'] ?? '';
    $customerName = $input['customer_name'] ?? '';
    $items = $input['items'] ?? [];

    if (!$opportunityId || empty($items)) {
        jsonResponse(['success' => false, 'errorMessage' => '商机ID和服务项目不能为空'], 400);
    }

    $userId = verifyToken();
    $count = 0;

    foreach ($items as $item) {
        // Check if task already exists for this opportunity + product
        $check = $pdo->prepare("SELECT id FROM delivery_tasks WHERE opportunity_id = ? AND product_id = ?");
        $check->execute([$opportunityId, $item['product_id'] ?? 0]);
        if ($check->fetch()) continue; // skip duplicates

        $stmt = $pdo->prepare("INSERT INTO delivery_tasks (opportunity_id, opportunity_name, customer_name, product_id, service_name, service_code, status, created_by, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, 'pending', ?, (datetime('now','+7 hours')), (datetime('now','+7 hours')))");
        $stmt->execute([
            $opportunityId,
            $opportunityName,
            $customerName,
            $item['product_id'] ?? 0,
            $item['service_name'] ?? '',
            $item['service_code'] ?? '',
            $userId,
        ]);
        $count++;
    }

    jsonResponse(['success' => true, 'created' => $count]);
}

function handleUpdateDeliveryTask($pdo, $input) {
    $id = $input['id'] ?? 0;
    if (!$id) {
        jsonResponse(['success' => false, 'errorMessage' => 'ID is required'], 400);
    }

    $stmt = $pdo->prepare("UPDATE delivery_tasks SET assigned_team=?, assigned_to=?, assigned_to_name=?, status=?, priority=?, due_date=?, notes=?, updated_at=(datetime('now','+7 hours')) WHERE id=?");
    $stmt->execute([
        $input['assigned_team'] ?? '',
        $input['assigned_to'] ?? 0,
        $input['assigned_to_name'] ?? '',
        $input['status'] ?? 'pending',
        $input['priority'] ?? 'normal',
        $input['due_date'] ?? '',
        $input['notes'] ?? '',
        $id,
    ]);

    jsonResponse(['success' => true]);
}

function handleDeleteDeliveryTask($pdo, $input) {
    $id = $input['id'] ?? 0;
    if (!$id) {
        jsonResponse(['success' => false, 'errorMessage' => 'ID is required'], 400);
    }

    $stmt = $pdo->prepare("DELETE FROM delivery_tasks WHERE id = ?");
    $stmt->execute([$id]);

    jsonResponse(['success' => true]);
}

// ==================== Sales Teams ====================

function handleGetSalesTeams($pdo) {
    $sql = "SELECT t.*, m.name as manager_name, d.name as dispatcher_name,
            (SELECT COUNT(*) FROM users u WHERE u.team_id = t.id AND u.status = 'active') as member_count
            FROM sales_teams t
            LEFT JOIN users m ON t.manager_id = m.id
            LEFT JOIN users d ON t.dispatcher_id = d.id
            ORDER BY t.id ASC";
    $stmt = $pdo->query($sql);
    $teams = $stmt->fetchAll();

    // For each team, get members
    foreach ($teams as &$team) {
        $mStmt = $pdo->prepare("SELECT id, name, role, username FROM users WHERE team_id = ? AND status = 'active' ORDER BY role DESC, name ASC");
        $mStmt->execute([$team['id']]);
        $team['members'] = $mStmt->fetchAll();
    }

    jsonResponse(['success' => true, 'data' => $teams]);
}

function handleCreateSalesTeam($pdo, $input) {
    $name = $input['name'] ?? '';
    if (!$name) {
        jsonResponse(['success' => false, 'errorMessage' => '分组名称必填'], 400);
    }

    $managerId = intval($input['manager_id'] ?? 0);
    $dispatcherId = intval($input['dispatcher_id'] ?? 0);
    $notes = $input['notes'] ?? '';
    $status = $input['status'] ?? 'active';

    $groupPrefix = $input['group_number_prefix'] ?? '';

    try {
        $stmt = $pdo->prepare("INSERT INTO sales_teams (name, manager_id, dispatcher_id, notes, status, group_number_prefix) VALUES (?, ?, ?, ?, ?, ?)");
        $stmt->execute([$name, $managerId, $dispatcherId, $notes, $status, $groupPrefix]);
        $teamId = (int)$pdo->lastInsertId();
        jsonResponse(['success' => true, 'id' => $teamId]);
    } catch (PDOException $e) {
        jsonResponse(['success' => false, 'errorMessage' => 'DB error: ' . $e->getMessage()], 500);
    }
}

function handleUpdateSalesTeam($pdo, $input) {
    $id = $input['id'] ?? 0;
    if (!$id) {
        jsonResponse(['success' => false, 'errorMessage' => 'ID is required'], 400);
    }

    $name = $input['name'] ?? '';
    if (!$name) {
        jsonResponse(['success' => false, 'errorMessage' => '分组名称必填'], 400);
    }

    $managerId = intval($input['manager_id'] ?? 0);
    $dispatcherId = intval($input['dispatcher_id'] ?? 0);
    $notes = $input['notes'] ?? '';
    $status = $input['status'] ?? 'active';

    $groupPrefix = $input['group_number_prefix'] ?? '';

    $stmt = $pdo->prepare("UPDATE sales_teams SET name=?, manager_id=?, dispatcher_id=?, notes=?, status=?, group_number_prefix=?, updated_at=(datetime('now','+7 hours')) WHERE id=?");
    $stmt->execute([$name, $managerId, $dispatcherId, $notes, $status, $groupPrefix, $id]);

    jsonResponse(['success' => true]);
}

function handleDeleteSalesTeam($pdo, $input) {
    $id = $input['id'] ?? 0;
    if (!$id) {
        jsonResponse(['success' => false, 'errorMessage' => 'ID is required'], 400);
    }

    // Clear team_id for all members of this team
    $pdo->prepare("UPDATE users SET team_id = 0 WHERE team_id = ?")->execute([$id]);

    $stmt = $pdo->prepare("DELETE FROM sales_teams WHERE id = ?");
    $stmt->execute([$id]);

    jsonResponse(['success' => true]);
}

// ==================== DELIVERY WORKFLOW ====================

/**
 * Category → responsible team mapping
 * 默认值（admin 可在系统中通过 system_settings.category_team_map 覆盖）
 */
function defaultCategoryTeamMap() {
    return [
        '签证' => 'visa_team',
        '签证办理' => 'visa_team',  // 老 category 别名
        '企业服务' => 'legal_team',
        '工商服务' => 'legal_team',  // 老 category 别名
        '资质办理' => 'legal_team',
        '认证服务' => 'legal_team',
        '财税服务' => 'tax_team',
    ];
}

function getCategoryTeamMap($pdo = null) {
    $defaults = defaultCategoryTeamMap();
    if ($pdo) {
        $raw = getSystemSetting($pdo, 'category_team_map', '');
        if ($raw) {
            $parsed = json_decode($raw, true);
            if (is_array($parsed)) {
                $allowed = ['visa_team', 'legal_team', 'tax_team', 'finance_team', 'dispatcher'];
                foreach ($parsed as $cat => $team) {
                    if (in_array($team, $allowed, true)) $defaults[$cat] = $team;
                }
            }
        }
    }
    return $defaults;
}

function categoryToTeam($category, $pdo = null) {
    $map = getCategoryTeamMap($pdo);
    return $map[trim((string)$category)] ?? 'legal_team';
}

function handleGetCategoryTeamMap($pdo) {
    verifyToken();
    jsonResponse(['success' => true, 'data' => getCategoryTeamMap($pdo)]);
}

function handleSaveCategoryTeamMap($pdo, $input) {
    $userId = verifyToken();
    if (!isUserAdmin($pdo, $userId)) {
        jsonResponse(['success' => false, 'errorMessage' => '仅管理员可修改'], 403);
    }
    $map = $input['map'] ?? [];
    if (!is_array($map)) jsonResponse(['success' => false, 'errorMessage' => 'map must be an object'], 400);
    $allowed = ['visa_team', 'legal_team', 'tax_team', 'finance_team', 'dispatcher'];
    $clean = [];
    foreach ($map as $cat => $team) {
        if (!in_array($team, $allowed, true)) continue;
        $cat = trim((string)$cat);
        if ($cat === '') continue;
        $clean[$cat] = $team;
    }
    $json = json_encode($clean, JSON_UNESCAPED_UNICODE);
    $exists = $pdo->prepare("SELECT id FROM system_settings WHERE setting_key='category_team_map'");
    $exists->execute();
    if ($exists->fetch()) {
        $pdo->prepare("UPDATE system_settings SET setting_value=?, updated_at=(datetime('now','+7 hours')) WHERE setting_key='category_team_map'")
            ->execute([$json]);
    } else {
        $pdo->prepare("INSERT INTO system_settings (setting_key, setting_value) VALUES (?, ?)")
            ->execute(['category_team_map', $json]);
    }
    jsonResponse(['success' => true, 'data' => $clean]);
}

/**
 * Default category → collection mode mapping. Can be overridden via system_settings
 * key `category_collection_modes` (JSON: {category: mode}).
 * - 签证: per_unit (applicants-based; qty = applicant count; separate docs per applicant)
 * - 财税服务: periodic (monthly; qty = period count; one set of customer docs, N delivery cycles)
 * - others: single
 */
function defaultCategoryCollectionModes() {
    // 包含历史 / 别名 category 写法。新数据用左列规范名，但老数据里
    // 的 "签证办理" / "工商服务" 等仍能命中。
    // 也支持 "category/subcategory" 复合 key（更精细，按子类覆盖）
    return [
        '签证' => 'per_unit',
        '签证办理' => 'per_unit',
        '企业服务' => 'single',
        '工商服务' => 'single',
        '资质办理' => 'single',
        '认证服务' => 'single',
        '财税服务' => 'periodic',
        // 子类覆盖：每位申请人单独一份
        '企业服务/税卡服务' => 'per_unit',
    ];
}

function getCategoryCollectionModeMap($pdo) {
    $defaults = defaultCategoryCollectionModes();
    $raw = getSystemSetting($pdo, 'category_collection_modes', '');
    if ($raw) {
        $parsed = json_decode($raw, true);
        if (is_array($parsed)) {
            foreach ($parsed as $k => $v) {
                if (in_array($v, ['single', 'per_unit', 'periodic'], true)) {
                    $defaults[$k] = $v;
                }
            }
        }
    }
    return $defaults;
}

function categoryToCollectionMode($category, $pdo = null, $subcategory = '') {
    $c = trim((string)$category);
    $sc = trim((string)$subcategory);
    $map = $pdo ? getCategoryCollectionModeMap($pdo) : defaultCategoryCollectionModes();
    // 子类复合 key 优先：如 "企业服务/税卡服务"
    if ($c !== '' && $sc !== '' && isset($map["$c/$sc"])) return $map["$c/$sc"];
    if (isset($map[$c])) return $map[$c];
    return 'single';
}

function handleGetCategoryCollectionModes($pdo) {
    verifyToken();
    jsonResponse(['success' => true, 'data' => getCategoryCollectionModeMap($pdo)]);
}

function handleSaveCategoryCollectionModes($pdo, $input) {
    verifyToken();
    $map = $input['modes'] ?? [];
    if (!is_array($map)) jsonResponse(['success' => false, 'errorMessage' => 'modes must be an object'], 400);
    $clean = [];
    foreach ($map as $cat => $mode) {
        if (!in_array($mode, ['single', 'per_unit', 'periodic'], true)) continue;
        $clean[$cat] = $mode;
    }
    $json = json_encode($clean, JSON_UNESCAPED_UNICODE);
    try {
        $exists = $pdo->prepare("SELECT id FROM system_settings WHERE setting_key = ?");
        $exists->execute(['category_collection_modes']);
        if ($exists->fetch()) {
            $pdo->prepare("UPDATE system_settings SET setting_value=?, updated_at=(datetime('now','+7 hours')) WHERE setting_key=?")
                ->execute([$json, 'category_collection_modes']);
        } else {
            $pdo->prepare("INSERT INTO system_settings (setting_key, setting_value) VALUES (?, ?)")
                ->execute(['category_collection_modes', $json]);
        }
    } catch (PDOException $e) {
        jsonResponse(['success' => false, 'errorMessage' => $e->getMessage()], 500);
    }
    jsonResponse(['success' => true]);
}

/**
 * Parse required docs string (JSON or name|type per line) into array
 */
function parseRequiredDocsString($raw) {
    // upstream 机制已废弃：所有资料一律按 customer 提交。
    // 历史 raw 里第三段 `|upstream` 仍能正常解析，被忽略。
    $raw = trim((string)$raw);
    if (!$raw) return [];
    $parsed = json_decode($raw, true);
    if (is_array($parsed)) {
        $out = [];
        foreach ($parsed as $d) {
            if (!is_array($d)) continue;
            $name = trim((string)($d['name'] ?? ''));
            if (!$name) continue;
            $type = ($d['type'] ?? 'file') === 'text' ? 'text' : 'file';
            $out[] = ['name' => $name, 'type' => $type, 'source' => 'customer'];
        }
        return $out;
    }
    $lines = preg_split('/\r?\n/', $raw);
    $out = [];
    foreach ($lines as $line) {
        $parts = explode('|', $line);
        $name = trim($parts[0] ?? '');
        if (!$name) continue;
        $t = strtolower(trim($parts[1] ?? ''));
        $type = ($t === 'text' || $t === '文本') ? 'text' : 'file';
        $out[] = ['name' => $name, 'type' => $type, 'source' => 'customer'];
    }
    return $out;
}

/**
 * Check if all required_documents for an opportunity are submitted.
 */
function allDocsSubmitted($pdo, $opportunityId) {
    // Get all quotation items with products（带 quotation_item_id + quantity + category）
    $stmt = $pdo->prepare("SELECT qi.id as quotation_item_id, qi.product_id, qi.quantity, qi.service_name,
                                  p.required_documents, p.category, p.subcategory, p.name_zh
                           FROM quotation_items qi
                           LEFT JOIN products p ON qi.product_id = p.id
                           WHERE qi.opportunity_id = ?");
    $stmt->execute([$opportunityId]);
    $items = $stmt->fetchAll();

    if (empty($items)) return ['ok' => false, 'missing' => []];

    // Existing opp docs
    $dstmt = $pdo->prepare("SELECT * FROM opportunity_documents WHERE opportunity_id = ?");
    $dstmt->execute([$opportunityId]);
    $docs = $dstmt->fetchAll();

    $missing = [];
    foreach ($items as $it) {
        $pid = (int)$it['product_id'];
        $qiId = (int)$it['quotation_item_id'];
        if (!$pid) continue;
        $required = parseRequiredDocsString($it['required_documents'] ?? '');
        // 判定 collection_mode
        $mode = categoryToCollectionMode((string)($it['category'] ?? ''), $pdo, (string)($it['subcategory'] ?? ''));
        $units = ['']; // 默认单实例：unit_key=''
        if ($mode === 'per_unit' && (int)$it['quantity'] > 1) {
            $units = [];
            for ($u = 1; $u <= (int)$it['quantity']; $u++) $units[] = (string)$u;
        }
        foreach ($units as $unitKey) {
            foreach ($required as $r) {
                $found = false;
                foreach ($docs as $d) {
                    if ((int)$d['product_id'] !== $pid) continue;
                    if ($d['doc_name'] !== $r['name']) continue;
                    if (($d['status'] ?? '') !== 'submitted') continue;
                    // 命中当前报价项（或老数据 quotation_item_id=0 时兜底按 product_id 命中）
                    $dQi = (int)($d['quotation_item_id'] ?? 0);
                    if ($dQi !== 0 && $dQi !== $qiId) continue;
                    $dUnit = (string)($d['unit_key'] ?? '');
                    if ($dUnit !== $unitKey) continue;
                    if ($r['type'] === 'file' && empty($d['file_path'])) continue;
                    if ($r['type'] === 'text' && trim((string)($d['text_value'] ?? '')) === '') continue;
                    $found = true;
                    break;
                }
                if (!$found) {
                    $missing[] = [
                        'product_id' => $pid,
                        'quotation_item_id' => $qiId,
                        'unit_key' => $unitKey,
                        'doc_name' => $r['name'],
                        'type' => $r['type'],
                        'service_name' => (string)($it['service_name'] ?? ($it['name_zh'] ?? '')),
                    ];
                }
            }
        }
    }
    return ['ok' => empty($missing), 'missing' => $missing];
}

function handleUpdateProductDeliverySteps($pdo, $input) {
    verifyToken();
    $id = (int)($input['id'] ?? 0);
    $steps = $input['delivery_steps'] ?? '';
    if (!$id) jsonResponse(['success' => false, 'errorMessage' => 'id required'], 400);
    if (is_array($steps)) $steps = json_encode($steps, JSON_UNESCAPED_UNICODE);
    $stmt = $pdo->prepare("UPDATE products SET delivery_steps=? WHERE id=?");
    $stmt->execute([$steps, $id]);
    jsonResponse(['success' => true]);
}

/**
 * Called from sales to dispatch delivery tasks. Requires all customer docs submitted.
 */
// 判定某产品是否「公司注册」
function isCompanyRegProduct(array $prod): bool {
    $sub = (string)($prod['subcategory'] ?? '');
    $name = (string)($prod['name_zh'] ?? $prod['product_name_zh'] ?? '');
    if (mb_strpos($sub, '公司注册') !== false) return true;
    if (mb_strpos($name, '公司注册') !== false) return true;
    return false;
}

// 判定某产品是否「长期签证」（签证类别下的长期签种）
// 按业务约定：仅 工作签 / 投资签 视为长期签证
// 子类值形如 "[E28]投资签" / "工作签-初办" 等带前后缀，用子串匹配兜底
function isLongTermVisaProduct(array $prod): bool {
    $cat = (string)($prod['category'] ?? '');
    if ($cat !== '签证' && $cat !== '签证办理') return false;
    $sub = (string)($prod['subcategory'] ?? '');
    $name = (string)($prod['name_zh'] ?? $prod['product_name_zh'] ?? '');
    static $longSubs = ['工作签', '投资签'];
    foreach ($longSubs as $target) {
        if (mb_strpos($sub, $target) !== false) return true;
        if (mb_strpos($name, $target) !== false) return true;
    }
    return false;
}

// 判定某产品是否「财税服务」（整个类别视为需要前置公司注册的场景）
function isTaxServiceProduct(array $prod): bool {
    $cat = (string)($prod['category'] ?? '');
    return $cat === '财税服务';
}

// 组合单判定：只要包含「公司注册」且还有其他任意非公司注册的服务，
// 就把其他服务挂起，等公司注册完成后释放。
// （之前只对长期签证 / 财税服务生效，现在扩展到所有服务——因为几乎所有
//   后续服务都需要拿到营业执照、税号、公司资料才能办理。）
// 返回 [$isCombo, $hasReg]
function detectComboSuspension(array $items): array {
    $hasReg = false; $hasOther = false;
    foreach ($items as $it) {
        if (isCompanyRegProduct($it)) {
            $hasReg = true;
        } else {
            $hasOther = true;
        }
    }
    return [$hasReg && $hasOther, $hasReg];
}

/**
 * 检查商机是否满足开始交付的付款门禁
 * 规则：合同总额 = 0 直接通过；> 0 时要求至少 1 笔付款 + 全部 confirmed。
 * @return string '' 表示通过，否则返回拒绝原因（中文，给 jsonResponse 用）
 */
function checkOpportunityPaymentGate($pdo, $oppId) {
    $stmt = $pdo->prepare("SELECT COALESCE(total_amount, 0) FROM opportunities WHERE id = ?");
    $stmt->execute([$oppId]);
    $total = (float)$stmt->fetchColumn();
    if ($total <= 0) return '';
    $pays = $pdo->prepare("SELECT status FROM opportunity_payments WHERE opportunity_id = ?");
    $pays->execute([$oppId]);
    $rows = $pays->fetchAll();
    if (empty($rows)) return '尚未创建收款记录，无法开始交付';
    $pending = 0;
    foreach ($rows as $p) if (($p['status'] ?? '') !== 'confirmed') $pending++;
    if ($pending > 0) return '尚有 ' . $pending . ' 笔收款未确认，无法开始交付';
    return '';
}

function handleConfirmStartDelivery($pdo, $input) {
    $userId = verifyToken();
    $oppId = (int)($input['opportunity_id'] ?? 0);
    if (!$oppId) jsonResponse(['success' => false, 'errorMessage' => 'opportunity_id required'], 400);

    // Gate 1: 客户资料齐全 —— 已废除
    // 业务共识：启动交付只卡付款状态（见 Gate 2），资料齐全由交付执行环节自己把关。
    // 保留 allDocsSubmitted 函数以便前端/报表需要时引用。

    // Gate 2: 付款已完成
    $reject = checkOpportunityPaymentGate($pdo, $oppId);
    if ($reject !== '') jsonResponse(['success' => false, 'errorMessage' => $reject], 400);

    $r = executeStartDelivery($pdo, $oppId, $userId);
    jsonResponse(['success' => true, 'created' => $r['created'], 'suspended' => $r['suspended'], 'is_combo' => $r['is_combo']]);
}

/**
 * 管理员补单：为「已交付中」的商机补建缺失的交付任务（幂等，只建报价项里还没有对应任务的）。
 * 不走付款门禁——补单是修正历史分单遗漏，不应被未结尾款拦住。仅 admin / dispatcher 可用。
 */
function handleBackfillDeliveryTasks($pdo, $input) {
    $userId = verifyToken();
    $role = getUserRole($pdo, $userId);
    if (!in_array($role, ['admin', 'dispatcher'], true)) {
        jsonResponse(['success' => false, 'errorMessage' => '无权限'], 403);
    }
    $oppId = (int)($input['opportunity_id'] ?? 0);
    if (!$oppId) jsonResponse(['success' => false, 'errorMessage' => 'opportunity_id required'], 400);

    $st = $pdo->prepare("SELECT status FROM opportunities WHERE id=?");
    $st->execute([$oppId]);
    $status = (string)$st->fetchColumn();
    if (!in_array($status, ['delivering', 'pending_payment', 'completed'], true)) {
        jsonResponse(['success' => false, 'errorMessage' => '仅交付中/待收尾款/已完结的商机可补建任务（当前：' . ($status ?: '未知') . '）'], 400);
    }

    $r = executeStartDelivery($pdo, $oppId, $userId);
    jsonResponse(['success' => true, 'created' => $r['created'], 'suspended' => $r['suspended'], 'is_combo' => $r['is_combo']]);
}

/**
 * 退回开发中：用于「商机有问题、中台还没分配执行」的场景，把 confirmStartDelivery 这步回滚。
 * 前置条件：opp.status='delivering'，且尚未有任何交付任务进入 assigned/in_progress/completed。
 * 行为：
 *   - 取消所有未启动的 delivery_tasks（pending/awaiting_assignment/suspended → cancelled）
 *   - opp.status='developing'，清 delivery_completed_at；保留 signed_at（页面仍显示「已签约」）
 *   - opportunity_followups 记一条审计
 * 权限：admin / dispatcher / 商机负责人
 */
function handleRevertOpportunityToDeveloping($pdo, $input) {
    $userId = verifyToken();
    $oppId = (int)($input['id'] ?? 0);
    if (!$oppId) jsonResponse(['success' => false, 'errorMessage' => 'id required'], 400);

    $oppStmt = $pdo->prepare("SELECT id, status, owner FROM opportunities WHERE id=?");
    $oppStmt->execute([$oppId]);
    $opp = $oppStmt->fetch();
    if (!$opp) jsonResponse(['success' => false, 'errorMessage' => '商机不存在'], 404);
    if ($opp['status'] !== 'delivering') {
        jsonResponse(['success' => false, 'errorMessage' => '仅交付中商机可退回开发中']);
    }

    // 权限：admin / dispatcher / 商机负责人
    $uname = getCurrentUserName($pdo);
    $rStmt = $pdo->prepare("SELECT role FROM users WHERE id=?");
    $rStmt->execute([$userId]);
    $myRole = (string)$rStmt->fetchColumn();
    $isAdmin = ($myRole === 'admin');
    $isDispatcher = ($myRole === 'dispatcher');
    $isOwner = ($uname !== '' && $uname === (string)($opp['owner'] ?? ''));
    if (!$isAdmin && !$isDispatcher && !$isOwner) {
        jsonResponse(['success' => false, 'errorMessage' => 'forbidden'], 403);
    }

    // 校验：任何任务已被中台分配或开始/完成，不允许退回
    $chk = $pdo->prepare("SELECT COUNT(*) FROM delivery_tasks WHERE opportunity_id=? AND status IN ('assigned','in_progress','completed')");
    $chk->execute([$oppId]);
    if ((int)$chk->fetchColumn() > 0) {
        jsonResponse(['success' => false, 'errorMessage' => '已有交付任务被分配或开始执行，无法退回。请先让中台撤回分配。']);
    }

    // 执行回滚
    $pdo->prepare("UPDATE delivery_tasks SET status='cancelled', updated_at=(datetime('now','+7 hours'))
                   WHERE opportunity_id=? AND status IN ('pending','awaiting_assignment','suspended')")
        ->execute([$oppId]);
    try {
        $pdo->prepare("UPDATE opportunities SET status='developing', delivery_completed_at=NULL,
                       status_changed_at=(datetime('now','+7 hours')), updated_at=(datetime('now','+7 hours'))
                       WHERE id=?")
            ->execute([$oppId]);
    } catch (PDOException $e) {
        // 老库可能无 status_changed_at
        $pdo->prepare("UPDATE opportunities SET status='developing', delivery_completed_at=NULL, updated_at=(datetime('now','+7 hours')) WHERE id=?")
            ->execute([$oppId]);
    }
    // 审计：写一条跟进
    $reason = trim((string)($input['reason'] ?? ''));
    $note = '退回开发中' . ($reason !== '' ? "：{$reason}" : '') . "（操作人：{$uname}）";
    try {
        $pdo->prepare("INSERT INTO opportunity_followups (opportunity_id, content, author_id, author_name, created_at) VALUES (?, ?, ?, ?, (datetime('now','+7 hours')))")
            ->execute([$oppId, $note, $userId, $uname]);
    } catch (PDOException $e) {}

    jsonResponse(['success' => true]);
}

/**
 * 标记商机为已流失：仅开发中/已签约（未进入交付）的商机可标记，必须填流失原因。
 * 不涉及退款、不走财务审批（区别于「终止商机」）。权限：admin / dispatcher / sales_manager / 负责人。
 */
function handleMarkOpportunityLost($pdo, $input) {
    $userId = verifyToken();
    $oppId = (int)($input['id'] ?? 0);
    $reason = trim((string)($input['reason'] ?? ''));
    if (!$oppId) jsonResponse(['success' => false, 'errorMessage' => 'id required'], 400);
    if ($reason === '') jsonResponse(['success' => false, 'errorMessage' => '请填写流失原因'], 400);

    $oppStmt = $pdo->prepare("SELECT id, status, owner, signed_at FROM opportunities WHERE id=?");
    $oppStmt->execute([$oppId]);
    $opp = $oppStmt->fetch();
    if (!$opp) jsonResponse(['success' => false, 'errorMessage' => '商机不存在'], 404);
    if ($opp['status'] !== 'developing' || !empty($opp['signed_at'])) {
        jsonResponse(['success' => false, 'errorMessage' => '仅开发中商机可标记为流失；已签约商机请走「终止商机」']);
    }

    // 权限：admin / dispatcher / sales_manager / 商机负责人
    $uname = getCurrentUserName($pdo);
    $rStmt = $pdo->prepare("SELECT role FROM users WHERE id=?");
    $rStmt->execute([$userId]);
    $myRole = (string)$rStmt->fetchColumn();
    $isOwner = ($uname !== '' && $uname === (string)($opp['owner'] ?? ''));
    if (!in_array($myRole, ['admin', 'dispatcher', 'sales_manager'], true) && !$isOwner) {
        jsonResponse(['success' => false, 'errorMessage' => 'forbidden'], 403);
    }

    try {
        $pdo->prepare("UPDATE opportunities SET status='lost', lost_reason=?, lost_at=(datetime('now','+7 hours')),
                       status_changed_at=(datetime('now','+7 hours')), updated_at=(datetime('now','+7 hours')) WHERE id=?")
            ->execute([$reason, $oppId]);
    } catch (PDOException $e) {
        // 老库无 lost_reason / status_changed_at 列时退化
        $pdo->prepare("UPDATE opportunities SET status='lost', updated_at=(datetime('now','+7 hours')) WHERE id=?")
            ->execute([$oppId]);
    }

    // 审计：写一条跟进
    $note = '标记为已流失：' . $reason . "（操作人：{$uname}）";
    try {
        $pdo->prepare("INSERT INTO opportunity_followups (opportunity_id, content, author_id, author_name, created_at) VALUES (?, ?, ?, ?, (datetime('now','+7 hours')))")
            ->execute([$oppId, $note, $userId, $uname]);
    } catch (PDOException $e) {}

    jsonResponse(['success' => true]);
}

// ==================== 节假日 ====================
// 从公开数据源拉取中国/印尼节假日，落 holiday_cache 缓存（>30天或无缓存才回源，失败沿用旧缓存）

function holidayHttpGet($url) {
    $ch = curl_init($url);
    curl_setopt_array($ch, [
        CURLOPT_RETURNTRANSFER => true,
        CURLOPT_TIMEOUT => 12,
        CURLOPT_CONNECTTIMEOUT => 8,
        CURLOPT_FOLLOWLOCATION => true,
        CURLOPT_SSL_VERIFYPEER => false,
        CURLOPT_USERAGENT => 'BantuCRM/1.0',
    ]);
    $body = curl_exec($ch);
    $code = (int)curl_getinfo($ch, CURLINFO_HTTP_CODE);
    curl_close($ch);
    if ($body === false || $code < 200 || $code >= 300) return null;
    $j = json_decode($body, true);
    return is_array($j) ? $j : null;
}

// 中国：NateScarlet/holiday-cn（依据国务院公告，含调休补班 isOffDay），主源失败回退 jsDelivr 镜像
function fetchChinaHolidays($year) {
    $urls = [
        "https://raw.githubusercontent.com/NateScarlet/holiday-cn/master/{$year}.json",
        "https://cdn.jsdelivr.net/gh/NateScarlet/holiday-cn@master/{$year}.json",
    ];
    foreach ($urls as $u) {
        $j = holidayHttpGet($u);
        if ($j && !empty($j['days']) && is_array($j['days'])) {
            $out = [];
            foreach ($j['days'] as $d) {
                if (empty($d['date'])) continue;
                $out[] = [
                    'date' => (string)$d['date'],
                    'name' => (string)($d['name'] ?? ''),
                    'type' => empty($d['isOffDay']) ? 'workday' : 'holiday', // isOffDay=false 即调休补班
                ];
            }
            if ($out) return $out;
        }
    }
    return null;
}

// 印尼：date.nager.at 公共假日 API
function fetchIndonesiaHolidays($year) {
    $j = holidayHttpGet("https://date.nager.at/api/v3/PublicHolidays/{$year}/ID");
    if (!is_array($j)) return null;
    $out = [];
    foreach ($j as $d) {
        if (empty($d['date'])) continue;
        $name = (string)($d['localName'] ?? ($d['name'] ?? ''));
        $out[] = ['date' => (string)$d['date'], 'name' => $name, 'type' => 'holiday'];
    }
    return $out ?: null;
}

function handleGetHolidays($pdo) {
    $year = (int)($_GET['year'] ?? date('Y'));
    if ($year < 2020 || $year > 2100) $year = (int)date('Y');

    foreach (['CN' => 'fetchChinaHolidays', 'ID' => 'fetchIndonesiaHolidays'] as $country => $fetcher) {
        $chk = $pdo->prepare("SELECT COUNT(*) AS c, MAX(fetched_at) AS m FROM holiday_cache WHERE year=? AND country=?");
        $chk->execute([$year, $country]);
        $row = $chk->fetch();
        $hasCache = ((int)$row['c']) > 0;
        $stale = !$hasCache || (strtotime((string)$row['m']) < strtotime('-30 days'));
        if (!$stale) continue;

        $fetched = $fetcher($year);
        if (is_array($fetched) && count($fetched) > 0) {
            try {
                $pdo->beginTransaction();
                $pdo->prepare("DELETE FROM holiday_cache WHERE year=? AND country=?")->execute([$year, $country]);
                $ins = $pdo->prepare("INSERT INTO holiday_cache (year, country, holiday_date, name, type, fetched_at) VALUES (?,?,?,?,?,CURRENT_TIMESTAMP)");
                foreach ($fetched as $f) {
                    $ins->execute([$year, $country, $f['date'], $f['name'], $f['type']]);
                }
                $pdo->commit();
            } catch (Throwable $e) {
                if ($pdo->inTransaction()) $pdo->rollBack();
                // 写入失败：沿用旧缓存
            }
        }
        // 回源失败（null/空）：不动旧缓存
    }

    $stmt = $pdo->prepare("SELECT holiday_date AS date, name, country, type FROM holiday_cache WHERE year=? ORDER BY holiday_date ASC, country ASC");
    $stmt->execute([$year]);
    jsonResponse(['success' => true, 'data' => $stmt->fetchAll(), 'year' => $year]);
}

// ==================== 工作计划 ====================
// quadrant: 1=重要紧急 2=重要不紧急 3=不重要紧急 4=不重要不紧急

// 取某用户某月每天的计划条数（用于日历角标）
function workPlanMonthCounts($pdo, $userId, $month) {
    if (!preg_match('/^\d{4}-\d{2}$/', (string)$month)) return [];
    $stmt = $pdo->prepare("SELECT plan_date, COUNT(*) AS cnt FROM work_plans WHERE user_id=? AND plan_date LIKE ? GROUP BY plan_date");
    $stmt->execute([$userId, $month . '-%']);
    $out = [];
    foreach ($stmt->fetchAll() as $r) { $out[$r['plan_date']] = (int)$r['cnt']; }
    return $out;
}

// 读某用户某天的计划（带关联商机/客户名）
function workPlanListForDate($pdo, $userId, $date) {
    $stmt = $pdo->prepare("SELECT wp.*, o.name AS opportunity_name,
            oc.name AS opportunity_customer_name, oc.group_id AS opportunity_group_id, oc.group_name AS opportunity_group_name,
            c.name AS customer_name, c.group_id AS customer_group_id, c.group_name AS customer_group_name
        FROM work_plans wp
        LEFT JOIN opportunities o ON wp.opportunity_id = o.id
        LEFT JOIN customers oc ON o.customer_id = oc.id
        LEFT JOIN customers c ON wp.customer_id = c.id
        WHERE wp.user_id=? AND wp.plan_date=?
        ORDER BY wp.quadrant ASC, wp.status ASC, wp.id ASC");
    $stmt->execute([$userId, $date]);
    return $stmt->fetchAll();
}

function handleGetWorkPlans($pdo) {
    $userId = verifyToken();
    $date = trim((string)($_GET['plan_date'] ?? ''));
    if (!preg_match('/^\d{4}-\d{2}-\d{2}$/', $date)) {
        jsonResponse(['success' => false, 'errorMessage' => 'plan_date required (YYYY-MM-DD)'], 400);
    }
    // 仅 admin 可指定查看他人；其余强制本人
    $targetId = $userId;
    $wantId = (int)($_GET['user_id'] ?? 0);
    if ($wantId && $wantId !== (int)$userId) {
        if (getCurrentUserRole($pdo) === 'admin') { $targetId = $wantId; }
    }
    $month = substr($date, 0, 7);
    jsonResponse([
        'success' => true,
        'data' => workPlanListForDate($pdo, $targetId, $date),
        'monthCounts' => workPlanMonthCounts($pdo, $targetId, $month),
    ]);
}

// 团队某月每天的计划汇总（总数 / 完成数），用于团队看板日历角标
function teamWorkPlanMonthCounts($pdo, $month) {
    if (!preg_match('/^\d{4}-\d{2}$/', (string)$month)) return new stdClass();
    $stmt = $pdo->prepare("SELECT plan_date, COUNT(*) AS total, SUM(CASE WHEN status='done' THEN 1 ELSE 0 END) AS done
        FROM work_plans WHERE plan_date LIKE ? GROUP BY plan_date");
    $stmt->execute([$month . '-%']);
    $out = [];
    foreach ($stmt->fetchAll() as $r) {
        $out[$r['plan_date']] = ['total' => (int)$r['total'], 'done' => (int)$r['done']];
    }
    return $out ?: new stdClass();
}

// admin 团队看板：某天全员的工作计划，按用户分组
function handleGetTeamWorkPlans($pdo) {
    if (getCurrentUserRole($pdo) !== 'admin') {
        jsonResponse(['success' => false, 'errorMessage' => 'forbidden'], 403);
    }
    $date = trim((string)($_GET['plan_date'] ?? ''));
    if (!preg_match('/^\d{4}-\d{2}-\d{2}$/', $date)) {
        jsonResponse(['success' => false, 'errorMessage' => 'plan_date required (YYYY-MM-DD)'], 400);
    }
    $stmt = $pdo->prepare("SELECT wp.*, o.name AS opportunity_name,
            oc.name AS opportunity_customer_name, oc.group_id AS opportunity_group_id, oc.group_name AS opportunity_group_name,
            c.name AS customer_name, c.group_id AS customer_group_id, c.group_name AS customer_group_name,
            u.name AS user_name, u.role AS user_role
        FROM work_plans wp
        LEFT JOIN opportunities o ON wp.opportunity_id = o.id
        LEFT JOIN customers oc ON o.customer_id = oc.id
        LEFT JOIN customers c ON wp.customer_id = c.id
        LEFT JOIN users u ON wp.user_id = u.id
        WHERE wp.plan_date=?
        ORDER BY wp.user_id ASC, wp.quadrant ASC, wp.id ASC");
    $stmt->execute([$date]);
    $rows = $stmt->fetchAll();
    $groups = [];
    foreach ($rows as $r) {
        $uid = (int)$r['user_id'];
        if (!isset($groups[$uid])) {
            $groups[$uid] = [
                'user_id' => $uid,
                'user_name' => $r['user_name'] ?: ('#' . $uid),
                'user_role' => $r['user_role'] ?: '',
                'plans' => [],
            ];
        }
        $groups[$uid]['plans'][] = $r;
    }
    jsonResponse([
        'success' => true,
        'data' => array_values($groups),
        'monthCounts' => teamWorkPlanMonthCounts($pdo, substr($date, 0, 7)),
    ]);
}

function handleSaveWorkPlan($pdo, $input) {
    $userId = verifyToken();
    $id = (int)($input['id'] ?? 0);
    $title = trim((string)($input['title'] ?? ''));
    $date = trim((string)($input['plan_date'] ?? ''));
    $quadrant = (int)($input['quadrant'] ?? 2);
    if ($quadrant < 1 || $quadrant > 4) $quadrant = 2;
    $oppId = (int)($input['opportunity_id'] ?? 0);
    $cusId = (int)($input['customer_id'] ?? 0);
    $remark = trim((string)($input['remark'] ?? ''));
    if ($title === '') jsonResponse(['success' => false, 'errorMessage' => '请填写计划内容'], 400);
    if (!preg_match('/^\d{4}-\d{2}-\d{2}$/', $date)) jsonResponse(['success' => false, 'errorMessage' => 'plan_date required'], 400);

    if ($id > 0) {
        // 仅本人（或 admin）可改
        $own = $pdo->prepare("SELECT user_id FROM work_plans WHERE id=?");
        $own->execute([$id]);
        $row = $own->fetch();
        if (!$row) jsonResponse(['success' => false, 'errorMessage' => '计划不存在'], 404);
        if ((int)$row['user_id'] !== (int)$userId && getCurrentUserRole($pdo) !== 'admin') {
            jsonResponse(['success' => false, 'errorMessage' => 'forbidden'], 403);
        }
        $pdo->prepare("UPDATE work_plans SET title=?, plan_date=?, quadrant=?, opportunity_id=?, customer_id=?, remark=?, updated_at=CURRENT_TIMESTAMP WHERE id=?")
            ->execute([$title, $date, $quadrant, $oppId, $cusId, $remark, $id]);
        jsonResponse(['success' => true, 'id' => $id]);
    } else {
        $pdo->prepare("INSERT INTO work_plans (user_id, title, plan_date, quadrant, opportunity_id, customer_id, remark) VALUES (?,?,?,?,?,?,?)")
            ->execute([$userId, $title, $date, $quadrant, $oppId, $cusId, $remark]);
        jsonResponse(['success' => true, 'id' => $pdo->lastInsertId()]);
    }
}

function handleDeleteWorkPlan($pdo, $input) {
    $userId = verifyToken();
    $id = (int)($input['id'] ?? 0);
    if (!$id) jsonResponse(['success' => false, 'errorMessage' => 'id required'], 400);
    $own = $pdo->prepare("SELECT user_id FROM work_plans WHERE id=?");
    $own->execute([$id]);
    $row = $own->fetch();
    if (!$row) jsonResponse(['success' => true]); // 已不存在，幂等
    if ((int)$row['user_id'] !== (int)$userId && getCurrentUserRole($pdo) !== 'admin') {
        jsonResponse(['success' => false, 'errorMessage' => 'forbidden'], 403);
    }
    $pdo->prepare("DELETE FROM work_plans WHERE id=?")->execute([$id]);
    jsonResponse(['success' => true]);
}

function handleToggleWorkPlanDone($pdo, $input) {
    $userId = verifyToken();
    $id = (int)($input['id'] ?? 0);
    $status = ((string)($input['status'] ?? '')) === 'done' ? 'done' : 'pending';
    if (!$id) jsonResponse(['success' => false, 'errorMessage' => 'id required'], 400);
    $own = $pdo->prepare("SELECT * FROM work_plans WHERE id=?");
    $own->execute([$id]);
    $row = $own->fetch();
    if (!$row) jsonResponse(['success' => false, 'errorMessage' => '计划不存在'], 404);
    if ((int)$row['user_id'] !== (int)$userId && getCurrentUserRole($pdo) !== 'admin') {
        jsonResponse(['success' => false, 'errorMessage' => 'forbidden'], 403);
    }
    $wasDone = ((string)($row['status'] ?? '')) === 'done';
    $pdo->prepare("UPDATE work_plans SET status=?, updated_at=CURRENT_TIMESTAMP WHERE id=?")->execute([$status, $id]);

    // 委派任务：被指派人首次完成 → 通知安排任务的人
    $assignedBy = (int)($row['assigned_by'] ?? 0);
    if ($status === 'done' && !$wasDone && $assignedBy > 0 && $assignedBy !== (int)$userId) {
        $an = $pdo->prepare("SELECT name FROM users WHERE id=?");
        $an->execute([(int)$userId]);
        $assigneeName = (string)($an->fetchColumn() ?: '');
        createNotification($pdo, $assignedBy, 'work_plan_assignee_done', '', '', '', 'work_plan', $id,
            'work_plan_assignee_done', ['assigneeName' => $assigneeName, 'title' => (string)$row['title']]);
    }
    jsonResponse(['success' => true]);
}

function handleIncrementWorkPlanPomodoro($pdo, $input) {
    $userId = verifyToken();
    $id = (int)($input['id'] ?? 0);
    if (!$id) jsonResponse(['success' => false, 'errorMessage' => 'id required'], 400);
    $own = $pdo->prepare("SELECT user_id FROM work_plans WHERE id=?");
    $own->execute([$id]);
    $row = $own->fetch();
    if (!$row) jsonResponse(['success' => false, 'errorMessage' => '计划不存在'], 404);
    if ((int)$row['user_id'] !== (int)$userId && getCurrentUserRole($pdo) !== 'admin') {
        jsonResponse(['success' => false, 'errorMessage' => 'forbidden'], 403);
    }
    $pdo->prepare("UPDATE work_plans SET pomodoro_count = COALESCE(pomodoro_count,0)+1, updated_at=CURRENT_TIMESTAMP WHERE id=?")->execute([$id]);
    $cnt = $pdo->prepare("SELECT pomodoro_count FROM work_plans WHERE id=?");
    $cnt->execute([$id]);
    jsonResponse(['success' => true, 'pomodoro_count' => (int)$cnt->fetchColumn()]);
}

// 委派任务用到的增量列，缺失则补（幂等，存在会抛错被吞）
function ensureWorkPlanAssignColumns($pdo) {
    foreach ([
        "ALTER TABLE work_plans ADD COLUMN assigned_by INTEGER DEFAULT 0",
        "ALTER TABLE work_plans ADD COLUMN assigned_by_name TEXT DEFAULT ''",
        "ALTER TABLE work_plans ADD COLUMN images TEXT DEFAULT ''",
    ] as $sql) {
        try { $pdo->exec($sql); } catch (PDOException $e) { /* 列已存在 */ }
    }
}

// 新增待办：把任务直接插入被指派人的工作计划，并站内信提醒。任何登录用户均可分配。
function handleAssignWorkPlan($pdo, $input) {
    $me = verifyToken();
    ensureWorkPlanAssignColumns($pdo);
    // 负责人：支持多人（user_ids 数组），兼容旧的单个 user_id
    $assigneeIds = $input['user_ids'] ?? null;
    if (!is_array($assigneeIds)) $assigneeIds = [];
    if (!$assigneeIds && (int)($input['user_id'] ?? 0) > 0) $assigneeIds = [(int)$input['user_id']];
    $assigneeIds = array_values(array_unique(array_filter(array_map('intval', $assigneeIds), function ($i) { return $i > 0; })));
    $title = trim((string)($input['title'] ?? ''));
    $date = trim((string)($input['plan_date'] ?? ''));
    $quadrant = (int)($input['quadrant'] ?? 2);
    if ($quadrant < 1 || $quadrant > 4) $quadrant = 2;
    $oppId = (int)($input['opportunity_id'] ?? 0);
    $cusId = (int)($input['customer_id'] ?? 0);
    $remark = trim((string)($input['remark'] ?? ''));
    // 待办图片：前端传相对 path 数组，统一存 JSON 字符串
    $imagesIn = $input['images'] ?? [];
    if (!is_array($imagesIn)) $imagesIn = [];
    $images = array_values(array_filter(array_map(function ($p) { return trim((string)$p); }, $imagesIn), function ($p) { return $p !== ''; }));
    $imagesJson = $images ? json_encode($images, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES) : '';
    if (!$assigneeIds) jsonResponse(['success' => false, 'errorMessage' => '请选择负责人'], 400);
    if ($title === '') jsonResponse(['success' => false, 'errorMessage' => '请填写任务内容'], 400);
    if (!preg_match('/^\d{4}-\d{2}-\d{2}$/', $date)) jsonResponse(['success' => false, 'errorMessage' => 'plan_date required'], 400);

    $mn = $pdo->prepare("SELECT name FROM users WHERE id=?");
    $mn->execute([$me]);
    $myName = (string)($mn->fetchColumn() ?: '');

    $au = $pdo->prepare("SELECT name FROM users WHERE id=? AND status='active'");
    $ins = $pdo->prepare("INSERT INTO work_plans (user_id, title, plan_date, quadrant, opportunity_id, customer_id, remark, assigned_by, assigned_by_name, images)
        VALUES (?,?,?,?,?,?,?,?,?,?)");

    $createdIds = [];
    foreach ($assigneeIds as $assignee) {
        $au->execute([$assignee]);
        if ($au->fetchColumn() === false) continue; // 不存在或已停用则跳过
        $ins->execute([$assignee, $title, $date, $quadrant, $oppId, $cusId, $remark, $me, $myName, $imagesJson]);
        $planId = (int)$pdo->lastInsertId();
        $createdIds[] = $planId;
        // 提醒被指派人（自己分配给自己则不提醒）
        if ($assignee !== (int)$me) {
            createNotification($pdo, $assignee, 'work_plan_assigned', '', '', '', 'work_plan', $planId,
                'work_plan_assigned', ['assignerName' => $myName, 'title' => $title, 'date' => $date]);
        }
    }
    if (!$createdIds) jsonResponse(['success' => false, 'errorMessage' => '负责人不存在或已停用'], 400);
    jsonResponse(['success' => true, 'ids' => $createdIds, 'id' => $createdIds[0]]);
}

// 我分配出去的待办（含被指派人 + 完成状态），用于「我的计划」底部展示
function handleGetAssignedWorkPlans($pdo) {
    $me = verifyToken();
    ensureWorkPlanAssignColumns($pdo);
    $stmt = $pdo->prepare("SELECT wp.id, wp.title, wp.plan_date, wp.quadrant, wp.status, wp.remark, wp.images,
            wp.opportunity_id, wp.customer_id,
            u.name AS assignee_name, u.role AS assignee_role,
            o.name AS opportunity_name, oc.name AS opportunity_customer_name, oc.group_name AS opportunity_group_name,
            c.name AS customer_name, c.group_name AS customer_group_name
        FROM work_plans wp
        LEFT JOIN users u ON wp.user_id = u.id
        LEFT JOIN opportunities o ON wp.opportunity_id = o.id
        LEFT JOIN customers oc ON o.customer_id = oc.id
        LEFT JOIN customers c ON wp.customer_id = c.id
        WHERE wp.assigned_by = ? AND wp.user_id <> wp.assigned_by
        ORDER BY wp.status ASC, wp.plan_date DESC, wp.id DESC
        LIMIT 100");
    $stmt->execute([$me]);
    jsonResponse(['success' => true, 'data' => $stmt->fetchAll()]);
}

/**
 * 真正生成交付任务的核心逻辑（供 handleConfirmStartDelivery 与 tryAutoStartDeliveryAfterPayment 复用）
 * 调用方需自行确认付款 Gate 已通过。幂等：已存在 (opportunity_id, product_id) 任务的报价项跳过。
 */
function executeStartDelivery($pdo, $oppId, $userId) {
    // Fetch opp + quotation items + products
    $oppStmt = $pdo->prepare("SELECT o.*, c.name as customer_name FROM opportunities o LEFT JOIN customers c ON o.customer_id = c.id WHERE o.id = ?");
    $oppStmt->execute([$oppId]);
    $opp = $oppStmt->fetch();
    if (!$opp) jsonResponse(['success' => false, 'errorMessage' => 'Opportunity not found'], 404);

    $itemsStmt = $pdo->prepare("SELECT qi.*, p.category, p.subcategory, p.delivery_steps, p.delivery_documents, p.name_zh as product_name_zh, p.period_unit, p.allow_backfill, p.period_window_hint FROM quotation_items qi LEFT JOIN products p ON qi.product_id = p.id WHERE qi.opportunity_id = ?");
    $itemsStmt->execute([$oppId]);
    $items = $itemsStmt->fetchAll();

    // 检查是否为需要挂起的组合单：「公司注册 + 长期签证」或「公司注册 + 财税服务」
    [$isCombo, $hasCompanyReg] = detectComboSuspension($items);

    $created = 0;
    $suspendedTasks = []; // 记录被挂起的任务用于后续通知
    foreach ($items as $it) {
        if (empty($it['product_id'])) continue;
        // 幂等去重：按报价项 id（同一商机里同一产品可重复下单给不同人办，各报价项独立成任务）
        $dup = $pdo->prepare("SELECT id FROM delivery_tasks WHERE opportunity_id=? AND quotation_item_id=?");
        $dup->execute([$oppId, $it['id']]);
        if ($dup->fetch()) continue;

        $team = categoryToTeam($it['category'] ?? '', $pdo);
        $steps = $it['delivery_steps'] ?? '';
        if (!$steps) {
            $steps = json_encode([
                ['title' => '审核客户资料', 'description' => ''],
                ['title' => '提交办理', 'description' => ''],
                ['title' => '领取交付件', 'description' => ''],
            ], JSON_UNESCAPED_UNICODE);
        } elseif (is_array($steps)) {
            $steps = json_encode($steps, JSON_UNESCAPED_UNICODE);
        }
        // init empty step_progress with same size
        $stepsDecoded = json_decode($steps, true) ?: [];
        $progress = [];
        foreach ($stepsDecoded as $i => $s) {
            $progress[] = ['index' => $i, 'status' => 'pending', 'notes' => '', 'completed_at' => '', 'completed_by' => ''];
        }

        // 组合单：非公司注册的任务全部挂起，等公司注册完成后自动释放
        $initialStatus = 'awaiting_assignment';
        if ($isCombo && !isCompanyRegProduct($it)) {
            $initialStatus = 'suspended';
        }

        // 决定本报价项要拆几个任务：
        //   per_unit 且 qty>1 → 拆 N 个任务，每个任务 1 位申请人，service_name 加 " · 申请人#N"，unit_key=N
        //   periodic / single / per_unit qty=1 → 1 个任务（periodic 后续按月自动生成下一周期）
        $mode = categoryToCollectionMode($it['category'] ?? '', $pdo, (string)($it['subcategory'] ?? ''));
        $baseServiceName = $it['service_name'] ?? ($it['product_name_zh'] ?? '');

        // 财税服务（periodic）：从 unit_config 取服务周期，附加到 service_name 上让交付执行可见
        // 周期单位由 product.period_unit 决定（month/quarter/year），缺省按月
        $servicePeriodLabel = '';
        if ($mode === 'periodic') {
            try {
                $ucRaw = $it['unit_config'] ?? '';
                $uc = is_string($ucRaw) ? json_decode($ucRaw, true) : (is_array($ucRaw) ? $ucRaw : []);
                $sp = $uc['service_period'] ?? null;
                if (!empty($sp['start_date'])) {
                    $start = new DateTime((string)$sp['start_date']);
                    $qtyM = max(1, (int)($it['quantity'] ?? 1));
                    $unit = strtolower((string)($it['period_unit'] ?? 'month'));
                    $monthsPerUnit = $unit === 'year' ? 12 : ($unit === 'quarter' ? 3 : 1);
                    $totalMonths = $qtyM * $monthsPerUnit;
                    $end = (clone $start)->modify("+{$totalMonths} months")->modify('-1 day');
                    $servicePeriodLabel = '【服务周期 ' . $start->format('Y-m-d') . ' ~ ' . $end->format('Y-m-d') . '】';
                    $baseServiceName = $servicePeriodLabel . ' ' . $baseServiceName;
                }
            } catch (Exception $e) { /* ignore parse errors */ }
        }
        $tasksToCreate = []; // [['service_name'=>..., 'applicants_json'=>..., 'unit_key'=>...], ...]

        if ($mode === 'per_unit' && (int)($it['quantity'] ?? 1) > 1) {
            $qty = (int)$it['quantity'];
            // 若 unit_config 里已有申请人名单，优先用它
            $seed = [];
            $uc = $it['unit_config'] ?? '';
            if (is_string($uc) && $uc !== '') {
                $ucArr = json_decode($uc, true);
                if (is_array($ucArr) && !empty($ucArr['applicants']) && is_array($ucArr['applicants'])) {
                    foreach ($ucArr['applicants'] as $ap) {
                        $seed[] = [
                            'name' => trim((string)($ap['name'] ?? '')),
                            'passport' => trim((string)($ap['passport'] ?? '')),
                        ];
                    }
                }
            }
            for ($i = 0; $i < $qty; $i++) {
                $idx = $i + 1;
                $seedName = (string)($seed[$i]['name'] ?? '');
                // 启发式分流到中/拼音字段
                $seedZh = '';
                $seedPy = '';
                if ($seedName !== '') {
                    if (preg_match('/^[A-Za-z\s\.\-<,]+$/u', $seedName)) {
                        $seedPy = $seedName;
                    } else {
                        $seedZh = $seedName;
                    }
                }
                $applicant = [
                    'idx' => $idx,
                    'name' => $seedName,
                    'name_zh' => $seedZh,
                    'name_pinyin' => $seedPy,
                    'passport' => $seed[$i]['passport'] ?? '',
                    'status' => 'pending',
                    'files' => new stdClass(),
                    'notes' => '',
                ];
                $tasksToCreate[] = [
                    'service_name' => taskServiceNameWithApplicant($baseServiceName, (string)$idx, $applicant),
                    'applicants_json' => json_encode([$applicant], JSON_UNESCAPED_UNICODE),
                    'unit_key' => (string)$idx,
                ];
            }
        } else {
            // 单实例 / periodic / per_unit qty=1 — 1 个任务
            $applicantsJson = '[]';
            $unitKey = '';
            if ($mode === 'per_unit') {
                // qty=1 也建一条 applicant 占位，方便后续护照同步逻辑统一
                $applicantsJson = json_encode([[
                    'idx' => 1, 'name' => '', 'name_zh' => '', 'name_pinyin' => '',
                    'passport' => '', 'status' => 'pending', 'files' => new stdClass(), 'notes' => '',
                ]], JSON_UNESCAPED_UNICODE);
                $unitKey = '1';
            }
            $tasksToCreate[] = [
                'service_name' => $baseServiceName,
                'applicants_json' => $applicantsJson,
                'unit_key' => $unitKey,
            ];
        }

        // 按销售 owner → 所属 sales_team → dispatcher_id 打派单默认中台负责人
        $assignedDispatcherId = 0;
        try {
            $dq = $pdo->prepare("SELECT t.dispatcher_id FROM users u
                                 LEFT JOIN sales_teams t ON t.id = u.team_id
                                 WHERE u.name = ? LIMIT 1");
            $dq->execute([(string)($opp['owner'] ?? '')]);
            $assignedDispatcherId = (int)($dq->fetchColumn() ?: 0);
        } catch (PDOException $e) {}

        foreach ($tasksToCreate as $tdef) {
            try {
                $stmt = $pdo->prepare("INSERT INTO delivery_tasks (opportunity_id, opportunity_name, customer_name, product_id, quotation_item_id, service_name, service_code, assigned_team, assigned_dispatcher_id, status, delivery_steps, step_progress, required_delivery_documents, created_by, assigned_at, applicants, unit_key, collection_mode, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, ?, ?, ?, (datetime('now','+7 hours')), (datetime('now','+7 hours')))");
                $stmt->execute([
                    $oppId,
                    $opp['name'] ?? '',
                    $opp['customer_name'] ?? '',
                    $it['product_id'],
                    (int)($it['id'] ?? 0),
                    $tdef['service_name'],
                    $it['service_code'] ?? '',
                    $team,
                    $assignedDispatcherId,
                    $initialStatus,
                    $steps,
                    json_encode($progress, JSON_UNESCAPED_UNICODE),
                    $it['delivery_documents'] ?? '',
                    $userId,
                    $tdef['applicants_json'],
                    $tdef['unit_key'],
                    $mode,
                ]);
            } catch (PDOException $e) {
                // 老库回退：没有 assigned_dispatcher_id / unit_key / collection_mode 列时
                $stmt = $pdo->prepare("INSERT INTO delivery_tasks (opportunity_id, opportunity_name, customer_name, product_id, service_name, service_code, assigned_team, status, delivery_steps, step_progress, required_delivery_documents, created_by, assigned_at, applicants, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, ?, (datetime('now','+7 hours')), (datetime('now','+7 hours')))");
                $stmt->execute([
                    $oppId,
                    $opp['name'] ?? '',
                    $opp['customer_name'] ?? '',
                    $it['product_id'],
                    $tdef['service_name'],
                    $it['service_code'] ?? '',
                    $team,
                    $initialStatus,
                    $steps,
                    json_encode($progress, JSON_UNESCAPED_UNICODE),
                    $it['delivery_documents'] ?? '',
                    $userId,
                    $tdef['applicants_json'],
                ]);
            }
            $newTaskId = (int)$pdo->lastInsertId();
            // 周期任务：写入 period_start / period_end / period_label 三个独立字段，列表/详情可直接读
            if ($mode === 'periodic' && $servicePeriodLabel !== '' && $newTaskId > 0) {
                try {
                    if (preg_match('/【服务周期\s*(\d{4}-\d{2}-\d{2})\s*~\s*(\d{4}-\d{2}-\d{2})】/u', $servicePeriodLabel, $mm)) {
                        $pdo->prepare("UPDATE delivery_tasks SET period_start=?, period_end=?, period_label=? WHERE id=?")
                            ->execute([$mm[1], $mm[2], $mm[1] . ' ~ ' . $mm[2], $newTaskId]);
                    }
                } catch (PDOException $e) {}
            }
            $created++;
            if ($initialStatus === 'suspended') {
                $suspendedTasks[] = $tdef['service_name'];
            }
        }
    }

    // Advance opp stage → delivering
    try { $pdo->prepare("UPDATE opportunities SET status='delivering', updated_at=(datetime('now','+7 hours')) WHERE id=?")->execute([$oppId]); } catch (PDOException $e) {}

    // 通知交付中控：销售已确认开始交付，可派单
    if ($created > 0) {
        $dispatchableCount = $created - count($suspendedTasks);
        $suffix = empty($suspendedTasks) ? '' : "（其中 " . count($suspendedTasks) . " 个因「公司注册+长期签证」组合单规则已挂起，待公司注册完成后自动释放）";
        $hasSus = !empty($suspendedTasks);
        $tplK = $hasSus ? 'delivery_ready_for_dispatch_start_with_suspended' : 'delivery_ready_for_dispatch_start';
        notifyByRoles($pdo, ['dispatcher'], 'delivery_ready_for_dispatch',
            '', '', '/dispatch?oppId=' . (int)$oppId, 'opportunity', (int)$oppId, 0,
            $tplK, [
                'oppName' => $opp['name'], 'owner' => $opp['owner'] ?? '',
                'count' => (string)$dispatchableCount,
                'suspendedCount' => (string)count($suspendedTasks),
            ]);
    }

    // 挂起通知销售
    if (!empty($suspendedTasks)) {
        try {
            $ownerId = findUserIdByName($pdo, $opp['owner'] ?? '');
            if ($ownerId) {
                $names = implode('、', $suspendedTasks);
                createNotification($pdo, $ownerId, 'task_suspended',
                    '', '', '/opportunities?oppId=' . (int)$oppId . '&tab=documents',
                    'opportunity', (int)$oppId,
                    'task_suspended', ['oppName' => $opp['name'], 'names' => $names]);
            }
        } catch (Exception $e) { error_log('notify task_suspended failed: ' . $e->getMessage()); }
    }

    return ['created' => $created, 'suspended' => count($suspendedTasks), 'is_combo' => $isCombo];
}

/**
 * 财务确认收款后调用：若该商机付款 Gate 已全部通过，自动触发开始交付。
 * 静默失败（已 delivering / 还没全部确认 等），不影响主流程。
 */
function tryAutoStartDeliveryAfterPayment($pdo, $oppId, $userId) {
    if (!$oppId) return;
    try {
        // 跳过已经 delivering / completed 的商机，避免重复创建
        $st = $pdo->prepare("SELECT status FROM opportunities WHERE id=?");
        $st->execute([$oppId]);
        $status = (string)$st->fetchColumn();
        if (in_array($status, ['delivering', 'completed'], true)) return;
        // 检查付款 Gate
        if (checkOpportunityPaymentGate($pdo, $oppId) !== '') return;
        // 通过 → 自动生成交付任务
        executeStartDelivery($pdo, $oppId, $userId);
    } catch (Exception $e) {
        error_log('tryAutoStartDeliveryAfterPayment failed for opp ' . $oppId . ': ' . $e->getMessage());
    }
}

function handleGetDispatchTasks($pdo) {
    $userId = verifyToken();
    $role = getUserRole($pdo, $userId);
    $status = $_GET['status'] ?? '';
    $sql = "SELECT dt.*, u.name as assigned_user_name,
                   p.delivery_time as product_delivery_time,
                   p.category as product_category,
                   p.subcategory as product_subcategory,
                   p.name_id as product_name_id,
                   p.code as product_code,
                   o.customer_id as customer_id,
                   o.owner as opportunity_owner,
                   c.group_name as customer_group_name,
                   c.short_name as customer_short_name,
                   d.name as assigned_dispatcher_name
            FROM delivery_tasks dt
            LEFT JOIN users u ON dt.assigned_to = u.id
            LEFT JOIN products p ON dt.product_id = p.id
            LEFT JOIN opportunities o ON dt.opportunity_id = o.id
            LEFT JOIN customers c ON o.customer_id = c.id
            LEFT JOIN users d ON dt.assigned_dispatcher_id = d.id
            WHERE 1=1";
    $params = [];
    // dispatcher 只看分给自己的；admin 看全部；其他角色走兜底 admin 逻辑
    if ($role === 'dispatcher') {
        $sql .= " AND (dt.assigned_dispatcher_id = ? OR dt.assigned_dispatcher_id = 0)";
        $params[] = $userId;
    }
    if ($status) { $sql .= " AND dt.status = ?"; $params[] = $status; }
    if (!empty($_GET['customer_id'])) {
        $sql .= " AND o.customer_id = ?";
        $params[] = (int)$_GET['customer_id'];
    }
    // 服务分类（顶级）：兼容历史别名
    if (!empty($_GET['product_category'])) {
        $cat = $_GET['product_category'];
        if ($cat === '签证') {
            $sql .= " AND (p.category = '签证' OR p.category = '签证办理')";
        } elseif ($cat === '企业服务') {
            $sql .= " AND (p.category = '企业服务' OR p.category = '工商服务')";
        } else {
            $sql .= " AND p.category = ?";
            $params[] = $cat;
        }
    }
    // 申请人搜索：姓名（中文/拼音）或护照号（applicants 字段是 JSON 字符串，LIKE 即可）
    $applicantKw = trim((string)($_GET['applicant_search'] ?? ''));
    if ($applicantKw !== '') {
        $sql .= " AND dt.applicants LIKE ?";
        $params[] = '%' . $applicantKw . '%';
    }
    $sql .= " ORDER BY CASE dt.status WHEN 'awaiting_assignment' THEN 1 WHEN 'assigned' THEN 2 WHEN 'in_progress' THEN 3 WHEN 'suspended' THEN 4 WHEN 'completed' THEN 5 ELSE 9 END, dt.created_at DESC";
    $stmt = $pdo->prepare($sql);
    $stmt->execute($params);
    jsonResponse(['success' => true, 'data' => $stmt->fetchAll()]);
}

function handleGetMyDeliveryTasks($pdo) {
    $userId = verifyToken();
    $status = $_GET['status'] ?? '';
    // Admin sees ALL delivery tasks across teams/assignees
    $rStmt = $pdo->prepare("SELECT role FROM users WHERE id = ?");
    $rStmt->execute([$userId]);
    $role = $rStmt->fetchColumn() ?: '';
    $isPrivileged = in_array($role, ['admin', 'dispatcher'], true);
    // 注意：o.opp_no 在部分老库里可能不存在，不要直接 SELECT，前端用 opportunity_id 拼接 # 即可
    $baseSelect = "SELECT dt.*, u.name as assigned_user_name, p.name_zh as product_name_zh, p.name_en as product_name_en, p.name_id as product_name_id, p.code as product_code, p.category as product_category, c.group_name as customer_group_name, o.customer_id as customer_id, o.owner as opportunity_owner, o.status as opportunity_status FROM delivery_tasks dt LEFT JOIN users u ON dt.assigned_to=u.id LEFT JOIN products p ON dt.product_id=p.id LEFT JOIN opportunities o ON dt.opportunity_id=o.id LEFT JOIN customers c ON o.customer_id=c.id";
    if ($isPrivileged) {
        $sql = $baseSelect . " WHERE 1=1";
        $params = [];
    } else if ($role === 'sales_manager') {
        // sales_manager sees:
        //   (a) delivery tasks assigned directly to them, OR
        //   (b) tasks whose opportunity owner is themselves or a member of any team they manage
        $sql = $baseSelect . " WHERE (dt.assigned_to = ? OR o.owner IN (
            SELECT name FROM users WHERE id = ?
            UNION
            SELECT u2.name FROM users u2 WHERE u2.team_id IN (SELECT id FROM sales_teams WHERE manager_id = ?)
        ))";
        $params = [$userId, $userId, $userId];
    } else if ($role === 'sales') {
        // sales sees:
        //   (a) delivery tasks assigned directly to them, OR
        //   (b) tasks generated from opportunities they own (read-only)
        $sql = $baseSelect . " WHERE (dt.assigned_to = ? OR o.owner = (SELECT name FROM users WHERE id = ?))";
        $params = [$userId, $userId];
    } else {
        // 执行组成员（visa_team / legal_team / tax_team / finance_team / executor）
        // scope=team：看本组所有人的任务（仅查看，不能改非己任务，前端控制）
        // 默认（scope=mine）：仅看自己被分到的
        $scope = $_GET['scope'] ?? 'mine';
        if ($scope === 'team' && in_array($role, ['visa_team', 'legal_team', 'tax_team', 'finance_team'], true)) {
            $sql = $baseSelect . " WHERE dt.assigned_team = ?";
            $params = [$role];
        } else {
            $sql = $baseSelect . " WHERE dt.assigned_to = ?";
            $params = [$userId];
        }
    }
    if ($status) { $sql .= " AND dt.status = ?"; $params[] = $status; }
    // 非 admin/dispatcher：隐藏已终止商机下的所有任务（含已完成、已取消），减少执行端干扰；
    // admin/dispatcher 仍能看全部，便于审计
    if (!$isPrivileged) {
        $sql .= " AND (o.status IS NULL OR o.status != 'terminated')";
    }
    $applicantKw = trim((string)($_GET['applicant_search'] ?? ''));
    if ($applicantKw !== '') {
        $sql .= " AND dt.applicants LIKE ?";
        $params[] = '%' . $applicantKw . '%';
    }
    $sql .= " ORDER BY CASE dt.status WHEN 'assigned' THEN 1 WHEN 'in_progress' THEN 2 WHEN 'completed' THEN 3 ELSE 9 END, dt.assigned_at DESC";
    $stmt = $pdo->prepare($sql);
    $stmt->execute($params);
    jsonResponse(['success' => true, 'data' => $stmt->fetchAll()]);
}

// Helper: returns true if the given user is admin.
function isUserAdmin($pdo, $userId) {
    $s = $pdo->prepare("SELECT role FROM users WHERE id = ?");
    $s->execute([$userId]);
    return (string)$s->fetchColumn() === 'admin';
}

// Helper: returns true if user is admin or their role has the given module key in role_permissions
function userHasModule($pdo, $userId, string $moduleKey): bool {
    $s = $pdo->prepare("SELECT role FROM users WHERE id = ?");
    $s->execute([$userId]);
    $role = (string)($s->fetchColumn() ?: '');
    if ($role === 'admin') return true;
    if ($role === '') return false;
    try {
        $p = $pdo->prepare("SELECT modules FROM role_permissions WHERE role = ?");
        $p->execute([$role]);
        $modulesJson = (string)($p->fetchColumn() ?: '[]');
        $modules = json_decode($modulesJson, true) ?: [];
        return is_array($modules) && in_array($moduleKey, $modules, true);
    } catch (Exception $e) {
        return false;
    }
}

// ===== 站内信 / Notifications =====

// GET 最近 N 条通知（默认 20）
function handleGetNotifications($pdo) {
    $userId = verifyToken();
    $limit = max(1, min(100, (int)($_GET['limit'] ?? 20)));
    $onlyUnread = (int)($_GET['unread'] ?? 0) === 1;
    $sql = "SELECT id, type, title, content, link_url, ref_type, ref_id, is_read, created_at, template_key, template_params FROM notifications WHERE user_id = ?";
    if ($onlyUnread) $sql .= " AND is_read = 0";
    $sql .= " ORDER BY id DESC LIMIT " . $limit;
    $s = $pdo->prepare($sql);
    $s->execute([$userId]);
    $rows = $s->fetchAll();
    // unread count
    $c = $pdo->prepare("SELECT COUNT(*) FROM notifications WHERE user_id = ? AND is_read = 0");
    $c->execute([$userId]);
    jsonResponse(['success' => true, 'data' => $rows, 'unreadCount' => (int)$c->fetchColumn()]);
}

function handleGetUnreadNotificationCount($pdo) {
    $userId = verifyToken();
    $c = $pdo->prepare("SELECT COUNT(*) FROM notifications WHERE user_id = ? AND is_read = 0");
    $c->execute([$userId]);
    jsonResponse(['success' => true, 'count' => (int)$c->fetchColumn()]);
}

function handleMarkNotificationRead($pdo, $input) {
    $userId = verifyToken();
    $id = (int)($input['id'] ?? 0);
    if (!$id) jsonResponse(['success' => false, 'errorMessage' => 'id required'], 400);
    $s = $pdo->prepare("UPDATE notifications SET is_read = 1, read_at = (datetime('now','+7 hours')) WHERE id = ? AND user_id = ?");
    $s->execute([$id, $userId]);
    jsonResponse(['success' => true]);
}

function handleMarkAllNotificationsRead($pdo) {
    $userId = verifyToken();
    $s = $pdo->prepare("UPDATE notifications SET is_read = 1, read_at = (datetime('now','+7 hours')) WHERE user_id = ? AND is_read = 0");
    $s->execute([$userId]);
    jsonResponse(['success' => true]);
}

// 通知触发节点总开关：按 notification type 关闭/启用
// 管理员可在「系统设置 → 站内信」里按节点开关
function isNotifEnabled($pdo, $type) {
    static $cache = null;
    if ($cache === null) {
        $cache = [];
        try {
            $rows = $pdo->query("SELECT setting_key, setting_value FROM system_settings WHERE setting_key LIKE 'notif_enabled_%'")->fetchAll();
            foreach ($rows as $r) { $cache[$r['setting_key']] = $r['setting_value']; }
        } catch (PDOException $e) {}
    }
    $key = 'notif_enabled_' . $type;
    // 默认开；显式 '0' 才关
    return (($cache[$key] ?? '1') !== '0');
}

// createNotification: 写入一条站内信。$userId 必填；若找不到用户则静默忽略（不影响主流程）。
// 如果启用了企业微信，会异步（同进程内静默调用，失败不影响主流程）同时推送到企微。
// 查客户群名（商机/任务 → 客户 → group_name），带静态缓存避免同请求内重复查询
function resolveCustomerGroupName($pdo, string $refType, int $refId): string {
    if ($refId <= 0) return '';
    static $cache = [];
    $key = $refType . ':' . $refId;
    if (array_key_exists($key, $cache)) return $cache[$key];
    $name = '';
    try {
        if ($refType === 'opportunity') {
            $s = $pdo->prepare("SELECT c.group_name FROM opportunities o LEFT JOIN customers c ON c.id=o.customer_id WHERE o.id=?");
            $s->execute([$refId]);
            $name = (string)($s->fetchColumn() ?: '');
        } elseif ($refType === 'delivery_task') {
            $s = $pdo->prepare("SELECT c.group_name FROM delivery_tasks dt LEFT JOIN opportunities o ON o.id=dt.opportunity_id LEFT JOIN customers c ON c.id=o.customer_id WHERE dt.id=?");
            $s->execute([$refId]);
            $name = (string)($s->fetchColumn() ?: '');
        }
    } catch (PDOException $e) { /* ignore */ }
    $cache[$key] = $name;
    return $name;
}

function createNotification($pdo, $userId, $type, $title, $content = '', $linkUrl = '', $refType = '', $refId = 0, $tplKey = '', $tplParams = []) {
    if (!$userId) {
        // 记录无用户 ID 的丢弃日志，方便排查
        try {
            $ls = $pdo->prepare("INSERT INTO operation_logs (user_id, username, action, target_type, target_id, detail, ip, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, (datetime('now','+7 hours')))");
            $ls->execute([0, '', 'notification_skipped', $refType ?: 'notification', (int)$refId,
                json_encode(['reason' => 'no_user_id', 'type' => $type, 'title' => $title], JSON_UNESCAPED_UNICODE),
                $_SERVER['REMOTE_ADDR'] ?? '']);
        } catch (Exception $e) {}
        return false;
    }
    // 类型被禁用 → 跳过但记日志
    if (!isNotifEnabled($pdo, $type)) {
        try {
            $ls = $pdo->prepare("INSERT INTO operation_logs (user_id, username, action, target_type, target_id, detail, ip, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, (datetime('now','+7 hours')))");
            $ls->execute([(int)$userId, '', 'notification_skipped', $refType ?: 'notification', (int)$refId,
                json_encode(['reason' => 'type_disabled', 'type' => $type, 'title' => $title], JSON_UNESCAPED_UNICODE),
                $_SERVER['REMOTE_ADDR'] ?? '']);
        } catch (Exception $e) {}
        return false;
    }

    // i18n: 若传入模板 key，按收件人语言渲染标题/正文快照（DB 同时存 tplKey+params，前端按当前语言重渲染）
    if ($tplKey !== '') {
        require_once __DIR__ . '/notif_templates.php';
        $userLang = 'zh-CN';
        try {
            $ls = $pdo->prepare("SELECT lang FROM users WHERE id=?");
            $ls->execute([(int)$userId]);
            $userLang = (string)($ls->fetchColumn() ?: 'zh-CN');
        } catch (Exception $e) {}
        $rendered = notif_render($tplKey, $tplParams, $userLang);
        $title = $rendered['title'];
        $content = $rendered['content'];
    }

    // 商机/任务类通知：自动在标题前加【群名】前缀（避免商机同名难区分）
    if (in_array($refType, ['opportunity', 'delivery_task'], true) && $refId > 0) {
        $group = resolveCustomerGroupName($pdo, $refType, (int)$refId);
        if ($group !== '' && mb_strpos($title, $group) === false) {
            $title = '【' . $group . '】' . $title;
        }
    }

    $newId = false;
    try {
        $stmt = $pdo->prepare("INSERT INTO notifications (user_id, type, title, content, link_url, ref_type, ref_id, template_key, template_params) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)");
        $stmt->execute([(int)$userId, $type, $title, $content, $linkUrl, $refType, (int)$refId,
            $tplKey, $tplKey !== '' ? json_encode($tplParams, JSON_UNESCAPED_UNICODE) : '']);
        $newId = (int)$pdo->lastInsertId();
    } catch (PDOException $e) {
        error_log('createNotification failed: ' . $e->getMessage());
        return false;
    }
    // 写入系统日志（operation_logs），方便在「系统日志」里审计所有通知
    try {
        $uname = '';
        try {
            $us = $pdo->prepare("SELECT username FROM users WHERE id=?");
            $us->execute([(int)$userId]);
            $uname = (string)($us->fetchColumn() ?: '');
        } catch (Exception $e) {}
        $detail = json_encode([
            'type' => $type,
            'title' => $title,
            'content' => mb_substr((string)$content, 0, 500),
            'link' => $linkUrl,
            'ref' => $refType,
            'ref_id' => (int)$refId,
            'notif_id' => $newId,
        ], JSON_UNESCAPED_UNICODE);
        $ip = $_SERVER['REMOTE_ADDR'] ?? '';
        $ls = $pdo->prepare("INSERT INTO operation_logs (user_id, username, action, target_type, target_id, detail, ip, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, (datetime('now','+7 hours')))");
        $ls->execute([(int)$userId, $uname, 'notification_sent', $refType ?: 'notification', (int)$refId, $detail, $ip]);
    } catch (PDOException $e) { error_log('notification log failed: ' . $e->getMessage()); }
    // 同时推送到企业微信（失败不影响主流程）
    try { sendWecomMessage($pdo, (int)$userId, $title, $content, $linkUrl); } catch (Exception $e) {
        error_log('sendWecomMessage failed: ' . $e->getMessage());
    }
    return $newId;
}

// notifyByRoles: 给指定角色的所有启用用户批量发站内信。返回实际发出条数。
function notifyByRoles($pdo, array $roles, $type, $title, $content, $linkUrl = '', $refType = '', $refId = 0, $excludeUserId = 0, $tplKey = '', $tplParams = []) {
    if (empty($roles)) return 0;
    $roles = array_values($roles);
    $place = implode(',', array_fill(0, count($roles), '?'));
    $sql = "SELECT id FROM users WHERE status='active' AND role IN ($place)";
    $args = $roles;
    if ($excludeUserId) { $sql .= " AND id <> ?"; $args[] = (int)$excludeUserId; }
    try {
        $s = $pdo->prepare($sql);
        $s->execute($args);
    } catch (PDOException $e) { return 0; }
    $n = 0;
    while ($uid = $s->fetchColumn()) {
        if (createNotification($pdo, (int)$uid, $type, $title, $content, $linkUrl, $refType, $refId, $tplKey, $tplParams)) $n++;
    }
    return $n;
}

// currentUserIdSafe: 不抛错地读当前登录用户 ID，适合在 handler 已完成校验后触发通知排除自身
function currentUserIdSafe() {
    try { return verifyToken(); } catch (Exception $e) { return 0; }
}

// ===== 企业微信推送 =====
// 读取系统设置为 key=>value map
function getSystemSettingsMap($pdo) {
    static $cache = null;
    if ($cache !== null) return $cache;
    $cache = [];
    try {
        $rows = $pdo->query("SELECT setting_key, setting_value FROM system_settings")->fetchAll();
        foreach ($rows as $r) { $cache[$r['setting_key']] = $r['setting_value']; }
    } catch (PDOException $e) {}
    return $cache;
}

function setSystemSetting($pdo, $key, $value) {
    try {
        $s = $pdo->prepare("INSERT INTO system_settings (setting_key, setting_value, updated_at) VALUES (?, ?, (datetime('now','+7 hours')))
                           ON CONFLICT(setting_key) DO UPDATE SET setting_value=excluded.setting_value, updated_at=(datetime('now','+7 hours'))");
        $s->execute([$key, (string)$value]);
    } catch (PDOException $e) { error_log('setSystemSetting failed: ' . $e->getMessage()); }
}

// 获取企微 access_token（缓存在 system_settings，7200 秒）
function getWecomAccessToken($pdo, $corpid, $secret) {
    $settings = getSystemSettingsMap($pdo);
    $token = $settings['wecom_access_token'] ?? '';
    $expireAt = (int)($settings['wecom_access_token_expire'] ?? 0);
    if ($token && $expireAt > time() + 60) return $token;

    $url = 'https://qyapi.weixin.qq.com/cgi-bin/gettoken?corpid=' . urlencode($corpid) . '&corpsecret=' . urlencode($secret);
    $resp = wecomHttpGet($url);
    if (!$resp || ($resp['errcode'] ?? -1) !== 0) {
        throw new Exception('获取企微 access_token 失败: ' . ($resp['errmsg'] ?? 'unknown'));
    }
    $token = $resp['access_token'];
    $expiresIn = (int)($resp['expires_in'] ?? 7200);
    setSystemSetting($pdo, 'wecom_access_token', $token);
    setSystemSetting($pdo, 'wecom_access_token_expire', (string)(time() + $expiresIn));
    // 清缓存以便下次读到新值
    // （cache 是函数 static，这里简单忽略；下一次进程会重读）
    return $token;
}

function wecomHttpGet($url) {
    $ch = curl_init($url);
    curl_setopt_array($ch, [CURLOPT_RETURNTRANSFER => true, CURLOPT_TIMEOUT => 8]);
    $body = curl_exec($ch);
    curl_close($ch);
    if (!$body) return null;
    return json_decode($body, true);
}

function wecomHttpPost($url, $payload) {
    $ch = curl_init($url);
    curl_setopt_array($ch, [
        CURLOPT_RETURNTRANSFER => true,
        CURLOPT_TIMEOUT => 8,
        CURLOPT_POST => true,
        CURLOPT_POSTFIELDS => json_encode($payload, JSON_UNESCAPED_UNICODE),
        CURLOPT_HTTPHEADER => ['Content-Type: application/json'],
    ]);
    $body = curl_exec($ch);
    curl_close($ch);
    if (!$body) return null;
    return json_decode($body, true);
}

// ==================== 企微对外收款 同步 ====================

// 获取 externalpay 用的 access_token。如果对外收款绑定的应用 = 通知用的同一个应用
// （斑兔小助手等场景），secret 完全相同，复用通知缓存的 token，避免重复 gettoken 调用
// 触发企微频率限制。否则单独缓存。
function getWecomExternalPayToken($pdo, string $corpid, string $secret): string {
    $settings = getSystemSettingsMap($pdo);
    $notifyCorpid = trim((string)($settings['wecom_corpid'] ?? ''));
    $notifySecret = trim((string)($settings['wecom_secret'] ?? ''));
    $sameApp = ($corpid === $notifyCorpid) && ($secret === $notifySecret) && $secret !== '';

    if ($sameApp) {
        // 复用通知用的 token（缓存 key: wecom_access_token）
        $token = $settings['wecom_access_token'] ?? '';
        $expireAt = (int)($settings['wecom_access_token_expire'] ?? 0);
        if ($token && $expireAt > time() + 60) return $token;
        return getWecomAccessToken($pdo, $corpid, $secret); // 已存在，自带缓存
    }

    // 不同应用：单独缓存
    $token = $settings['wecom_externalpay_access_token'] ?? '';
    $expireAt = (int)($settings['wecom_externalpay_token_expire'] ?? 0);
    if ($token && $expireAt > time() + 60) return $token;
    $url = 'https://qyapi.weixin.qq.com/cgi-bin/gettoken?corpid=' . urlencode($corpid) . '&corpsecret=' . urlencode($secret);
    $resp = wecomHttpGet($url);
    if (!$resp || ($resp['errcode'] ?? -1) !== 0) {
        throw new Exception('获取企微对外收款 access_token 失败: ' . ($resp['errmsg'] ?? 'unknown'));
    }
    $token = (string)$resp['access_token'];
    $expiresIn = (int)($resp['expires_in'] ?? 7200);
    setSystemSetting($pdo, 'wecom_externalpay_access_token', $token);
    setSystemSetting($pdo, 'wecom_externalpay_token_expire', (string)(time() + $expiresIn));
    return $token;
}

// 查企微外部联系人（客户）名称，带缓存表，避免重复调 API
// 返回 [external_userid => name]
function resolveWecomExternalContactNames(PDO $pdo, array $userids, string $token): array {
    $userids = array_values(array_unique(array_filter($userids)));
    if (empty($userids)) return [];

    $result = [];
    // 先查缓存
    $place = implode(',', array_fill(0, count($userids), '?'));
    try {
        $st = $pdo->prepare("SELECT external_userid, name FROM wecom_contact_cache WHERE external_userid IN ($place)");
        $st->execute($userids);
        foreach ($st->fetchAll() as $r) {
            if (!empty($r['name'])) $result[$r['external_userid']] = $r['name'];
        }
    } catch (PDOException $e) {}

    // 找出未命中的，调 API
    $miss = array_diff($userids, array_keys($result));
    foreach ($miss as $eid) {
        $url = 'https://qyapi.weixin.qq.com/cgi-bin/externalcontact/get?access_token=' . urlencode($token) . '&external_userid=' . urlencode($eid);
        $resp = wecomHttpGet($url);
        if (!$resp || ($resp['errcode'] ?? -1) !== 0) {
            // 没权限 / 不是客户 → 缓存空名，避免重复请求
            try {
                $pdo->prepare("INSERT OR REPLACE INTO wecom_contact_cache (external_userid, name, fetched_at) VALUES (?, '', (datetime('now','+7 hours')))")
                    ->execute([$eid]);
            } catch (PDOException $e) {}
            continue;
        }
        $ec = $resp['external_contact'] ?? [];
        $name = (string)($ec['name'] ?? '');
        $corp = (string)($ec['corp_name'] ?? '');
        $avatar = (string)($ec['avatar'] ?? '');
        $type = (int)($ec['type'] ?? 0);
        try {
            $pdo->prepare("INSERT OR REPLACE INTO wecom_contact_cache (external_userid, name, corp_name, avatar, type, fetched_at)
                           VALUES (?, ?, ?, ?, ?, (datetime('now','+7 hours')))")
                ->execute([$eid, $name, $corp, $avatar, $type]);
        } catch (PDOException $e) {}
        if ($name !== '') $result[$eid] = $name;
    }
    return $result;
}

// 把企微员工 userid（如 LiAnPeng）映射到系统内部员工姓名（通过 users.wecom_userid 关联）
function resolveWecomMemberNames(PDO $pdo, array $userids): array {
    $userids = array_values(array_unique(array_filter($userids)));
    if (empty($userids)) return [];
    $place = implode(',', array_fill(0, count($userids), '?'));
    $result = [];
    try {
        $st = $pdo->prepare("SELECT wecom_userid, name FROM users WHERE wecom_userid IN ($place)");
        $st->execute($userids);
        foreach ($st->fetchAll() as $r) {
            if (!empty($r['name'])) $result[$r['wecom_userid']] = $r['name'];
        }
    } catch (PDOException $e) {}
    return $result;
}

// 拉一段时间范围内的所有 bill，自动分页，返回 ['inserted' => N, 'skipped' => N, 'fetched' => N, 'error' => '']
function syncWecomExternalPayBills(PDO $pdo, int $beginTs, int $endTs, int $importedBy = 0, string $importedByName = 'cron'): array {
    $settings = getSystemSettingsMap($pdo);
    // corpid + secret 都自动回退到通知用的（绑定同一应用如斑兔小助手时，免配置直接用）
    $corpid = trim((string)($settings['wecom_externalpay_corpid'] ?? '')) ?: trim((string)($settings['wecom_corpid'] ?? ''));
    $secret = trim((string)($settings['wecom_externalpay_secret'] ?? '')) ?: trim((string)($settings['wecom_secret'] ?? ''));
    $accountId = (int)($settings['wecom_externalpay_account_id'] ?? 0);
    $missing = [];
    if (!$corpid) $missing[] = 'CorpID（通知设置里也是空的）';
    if (!$secret) $missing[] = 'Secret（通知设置里也是空的）';
    if (!$accountId) $missing[] = '关联收款账户';
    if (!empty($missing)) {
        return ['fetched' => 0, 'inserted' => 0, 'skipped' => 0, 'error' => '企微对外收款未配置：' . implode('、', $missing)];
    }

    require_once __DIR__ . '/../includes/openai_bank.php';
    $token = getWecomExternalPayToken($pdo, $corpid, $secret);

    $fetched = 0; $inserted = 0; $skipped = 0;
    $skipReasons = [];
    $sampleBill = null;
    // 先收集所有 bills，最后批量解析名字（外部联系人 + 内部员工）
    $allBills = [];
    $cursor = '';
    $url = 'https://qyapi.weixin.qq.com/cgi-bin/externalpay/get_bill_list?access_token=' . urlencode($token);
    $loop = 0;
    while ($loop++ < 50) {
        $body = ['begin_time' => $beginTs, 'end_time' => $endTs, 'limit' => 100];
        if ($cursor !== '') $body['cursor'] = $cursor;
        $resp = wecomHttpPost($url, $body);
        if (!$resp) return ['fetched' => $fetched, 'inserted' => $inserted, 'skipped' => $skipped, 'error' => '企微 API 无响应'];
        if (($resp['errcode'] ?? -1) !== 0) {
            return ['fetched' => $fetched, 'inserted' => $inserted, 'skipped' => $skipped, 'error' => '企微 API 错误：' . ($resp['errmsg'] ?? 'unknown') . ' (errcode=' . ($resp['errcode'] ?? '?') . ')'];
        }
        $bills = $resp['bill_list'] ?? [];
        foreach ($bills as $b) $allBills[] = $b;
        $cursor = (string)($resp['next_cursor'] ?? '');
        if ($cursor === '') break;
    }

    // 批量收集 external_userid 和 payee_userid 解析名字（一次性，减少 API 调用）
    $extIds = []; $payeeIds = [];
    foreach ($allBills as $b) {
        if (!empty($b['external_userid'])) $extIds[] = $b['external_userid'];
        if (!empty($b['payee_userid'])) $payeeIds[] = $b['payee_userid'];
    }
    $extNames = [];
    try { $extNames = resolveWecomExternalContactNames($pdo, $extIds, $token); } catch (Throwable $e) {}
    $payeeNames = resolveWecomMemberNames($pdo, $payeeIds);

    foreach ($allBills as $b) {
        $fetched++;
        if ($sampleBill === null) $sampleBill = $b;
        // 下面是原逻辑（处理单条 bill）：
        {
            // 状态：企微对外收款返回的是整数（1=成功、2=部分退款、3=全额退款、4=已撤销...）
            // 兼容旧版字符串 "SUCCESS"/"PAID" 和整数 1
            $stateRaw = $b['trade_state'] ?? $b['status'] ?? '';
            $isSuccess = ($stateRaw === 1 || $stateRaw === '1'
                || strtoupper((string)$stateRaw) === 'SUCCESS'
                || strtoupper((string)$stateRaw) === 'PAID'
                || strtoupper((string)$stateRaw) === 'OK');
            // 部分退款（state=2）仍按原始收款入账，退款单独追加另一行（后续可扩展）
            // 全额退款（state=3）、已撤销（state=4）等跳过
            if (!$isSuccess && $stateRaw !== 2 && $stateRaw !== '2') {
                $skipped++;
                $skipReasons['not_success'] = ($skipReasons['not_success'] ?? 0) + 1;
                continue;
            }
            $txId = (string)($b['transaction_id'] ?? $b['trans_id'] ?? $b['out_trade_no'] ?? '');
            // 时间：pay_time / paid_time / create_time，秒级时间戳
            $payTime = (int)($b['pay_time'] ?? $b['paid_time'] ?? $b['create_time'] ?? 0);
            // 金额：兼容 amount.total（v2 风格）/ total_fee（v3 风格），单位均为分
            $totalCents = 0;
            if (isset($b['amount']['total'])) $totalCents = (int)$b['amount']['total'];
            elseif (isset($b['total_fee'])) $totalCents = (int)$b['total_fee'];
            elseif (isset($b['amount']) && is_numeric($b['amount'])) $totalCents = (int)$b['amount'];
            $currency = (string)($b['amount']['currency'] ?? $b['fee_type'] ?? 'CNY');
            // 对方：优先用企微解析出来的微信昵称，回退到 external_userid
            $extId = (string)($b['external_userid'] ?? '');
            $cp = (string)($b['payer_name'] ?? '');
            if ($cp === '' && $extId !== '' && isset($extNames[$extId])) {
                $cp = $extNames[$extId];
            }
            if ($cp === '') $cp = $extId ?: (string)($b['ppayer_userid'] ?? '');
            // 收款员工：把 payee_userid 也带上（追加到 reference 末尾）
            $payeeId = (string)($b['payee_userid'] ?? '');
            $payeeName = $payeeId !== '' ? ($payeeNames[$payeeId] ?? $payeeId) : '';
            // 备注 / 商品
            $ref = (string)($b['remark'] ?? '');
            if ($ref === '' && !empty($b['commodity_list']) && is_array($b['commodity_list'])) {
                $names = [];
                foreach ($b['commodity_list'] as $c) {
                    if (is_array($c) && !empty($c['description'])) $names[] = $c['description'];
                }
                $ref = implode(' / ', $names);
            }
            if ($ref === '' && !empty($b['commodity'])) $ref = (string)$b['commodity'];
            // 把收款员工拼到备注末尾，方便对账："手机解锁 · 收款员工：李按朋"
            if ($payeeName !== '') {
                $ref = ($ref !== '' ? $ref . ' · ' : '') . '收款员工：' . $payeeName;
            }

            $row = [
                'txn_date' => $payTime ? date('Y-m-d H:i:s', $payTime) : '',
                'amount' => $totalCents / 100.0,
                'currency' => $currency,
                'counterparty' => $cp,
                'reference' => $ref,
                'bank_ref' => $txId,
            ];
            if ($row['txn_date'] === '') { $skipped++; $skipReasons['no_date'] = ($skipReasons['no_date'] ?? 0) + 1; continue; }
            if (abs($row['amount']) < 0.001) { $skipped++; $skipReasons['zero_amount'] = ($skipReasons['zero_amount'] ?? 0) + 1; continue; }
            $hash = bankTxnDedupHash($accountId, $row);
            try {
                $st = $pdo->prepare("INSERT INTO bank_transactions
                    (account_id, txn_date, amount, currency, counterparty, reference, bank_ref, dedup_hash,
                     source, raw_json, imported_by, imported_by_name)
                    VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'wecom_api', ?, ?, ?)");
                $st->execute([
                    $accountId, $row['txn_date'], $row['amount'], $row['currency'],
                    $row['counterparty'], $row['reference'], $row['bank_ref'], $hash,
                    json_encode($b, JSON_UNESCAPED_UNICODE), $importedBy, $importedByName,
                ]);
                $inserted++;
            } catch (PDOException $e) {
                if (strpos($e->getMessage(), 'UNIQUE') !== false) { $skipped++; $skipReasons['duplicate'] = ($skipReasons['duplicate'] ?? 0) + 1; continue; }
                return ['fetched' => $fetched, 'inserted' => $inserted, 'skipped' => $skipped, 'error' => '落库失败：' . $e->getMessage()];
            }
        }
    }

    setSystemSetting($pdo, 'wecom_externalpay_last_sync_at', date('Y-m-d H:i:s'));
    return [
        'fetched' => $fetched,
        'inserted' => $inserted,
        'skipped' => $skipped,
        'skip_reasons' => $skipReasons,
        'sample_bill' => $sampleBill, // 取一条原始 bill 给前端展示，方便调试字段映射
        'error' => '',
    ];
}

// 手动触发：财务点击「同步企微收款」按钮
// 支持两种入参方式：
//   ① days：拉最近 N 天（默认 7）
//   ② begin / end：明确起止日期 YYYY-MM-DD（优先级高于 days）
// 注意企微 API 限制 begin_time 与 end_time 跨度不能超过 1 个月，跨大于 31 天时会自动按 30 天分段循环拉
function handleSyncWecomBills($pdo, $input) {
    $uid = ensureFinanceRole($pdo);
    $uname = getCurrentUserName($pdo);
    $begin = trim((string)($input['begin'] ?? ''));
    $end = trim((string)($input['end'] ?? ''));
    if ($begin !== '' && $end !== '') {
        $beginTs = strtotime($begin . ' 00:00:00');
        $endTs = strtotime($end . ' 23:59:59');
        if (!$beginTs || !$endTs || $beginTs >= $endTs) jsonResponse(['success' => false, 'errorMessage' => '日期范围无效'], 400);
    } else {
        $days = max(1, min(365, (int)($input['days'] ?? 7)));
        $endTs = time();
        $beginTs = $endTs - $days * 86400;
    }
    // 按 30 天分段循环（企微限制 ≤ 1 个月）
    $totalFetched = 0; $totalInserted = 0; $totalSkipped = 0; $allSkipReasons = [];
    $segStart = $beginTs;
    $sample = null;
    while ($segStart < $endTs) {
        $segEnd = min($segStart + 30 * 86400, $endTs);
        $r = syncWecomExternalPayBills($pdo, $segStart, $segEnd, $uid, $uname);
        if ($r['error']) jsonResponse(['success' => false, 'errorMessage' => $r['error'], 'data' => [
            'fetched' => $totalFetched + $r['fetched'],
            'inserted' => $totalInserted + $r['inserted'],
            'skipped' => $totalSkipped + $r['skipped'],
        ]], 500);
        $totalFetched += $r['fetched'];
        $totalInserted += $r['inserted'];
        $totalSkipped += $r['skipped'];
        foreach (($r['skip_reasons'] ?? []) as $k => $v) $allSkipReasons[$k] = ($allSkipReasons[$k] ?? 0) + $v;
        if ($sample === null && !empty($r['sample_bill'])) $sample = $r['sample_bill'];
        $segStart = $segEnd + 1;
    }
    jsonResponse(['success' => true, 'data' => [
        'fetched' => $totalFetched,
        'inserted' => $totalInserted,
        'skipped' => $totalSkipped,
        'skip_reasons' => $allSkipReasons,
        'sample_bill' => $sample,
        'range' => date('Y-m-d', $beginTs) . ' ~ ' . date('Y-m-d', $endTs),
    ]]);
}

// 定时任务触发：宝塔/crontab 调用，免登录但需 ?cron_key= 校验
function handleCronSyncWecomBills($pdo) {
    $key = $_GET['cron_key'] ?? '';
    $settings = getSystemSettingsMap($pdo);
    $expect = trim((string)($settings['cron_secret'] ?? ''));
    if ($expect === '' || $key !== $expect) jsonResponse(['success' => false, 'errorMessage' => '无效 cron_key'], 403);
    $days = max(1, min(90, (int)($_GET['days'] ?? 2)));
    $endTs = time();
    $beginTs = $endTs - $days * 86400;
    $result = syncWecomExternalPayBills($pdo, $beginTs, $endTs, 0, 'cron');
    jsonResponse(['success' => true, 'data' => $result, 'error' => $result['error'] ?: null]);
}

// 每个工作日 10:00 把当天团队工作计划通报到企业微信工作群（群机器人 webhook）
// 宝塔计划任务（周一~周五 10:00）：curl "https://os.bantuqifu.com/api/handler.php?action=cronWorkPlanReport&cron_key=XXX"
// webhook 复用签证(ITK)到期提醒的群机器人：system_settings.itk_expiry_webhook_url
function handleCronWorkPlanReport($pdo) {
    $key = $_GET['cron_key'] ?? '';
    $settings = getSystemSettingsMap($pdo);
    $expect = trim((string)($settings['cron_secret'] ?? ''));
    if ($expect === '' || $key !== $expect) jsonResponse(['success' => false, 'errorMessage' => '无效 cron_key'], 403);

    // 复用 ITK 提醒的群机器人 webhook（没配则用默认群机器人）
    $webhook = trim((string)(getSystemSetting($pdo, 'itk_expiry_webhook_url',
        'https://qyapi.weixin.qq.com/cgi-bin/webhook/send?key=cf110d6f-6a4b-4bb3-8583-1acf824f5c9c')));
    if ($webhook === '') jsonResponse(['success' => false, 'errorMessage' => '未配置群机器人 webhook'], 400);

    // UTC+7 当天日期；非工作日不推送（周末 + 印尼公共假日）
    $today = (new DateTime('now', new DateTimeZone('Asia/Jakarta')))->format('Y-m-d');
    $dow = (int)(new DateTime($today))->format('N'); // 1=周一 .. 7=周日
    if ($dow >= 6) jsonResponse(['success' => true, 'data' => ['skipped' => 'weekend', 'date' => $today]]);
    // 印尼公共假日（缓存有数据才判定；没缓存则照常推送）
    $hStmt = $pdo->prepare("SELECT 1 FROM holiday_cache WHERE holiday_date=? AND country='ID' AND type='holiday' LIMIT 1");
    $hStmt->execute([$today]);
    if ($hStmt->fetchColumn()) jsonResponse(['success' => true, 'data' => ['skipped' => 'holiday', 'date' => $today]]);

    // 当天已填写计划的用户名集合
    $stmt = $pdo->prepare("SELECT DISTINCT u.name AS user_name
        FROM work_plans wp LEFT JOIN users u ON wp.user_id = u.id
        WHERE wp.plan_date=? AND u.name IS NOT NULL AND u.name != ''");
    $stmt->execute([$today]);
    $filled = [];
    foreach ($stmt->fetchAll() as $r) $filled[(string)$r['user_name']] = true;

    // 未填写的活跃成员（排除管理员）
    $au = $pdo->query("SELECT name FROM users WHERE status='active' AND role != 'admin' ORDER BY name");
    $notFilled = [];
    foreach ($au->fetchAll() as $u) {
        $n = (string)$u['name'];
        if ($n !== '' && !isset($filled[$n])) $notFilled[] = $n;
    }

    $weekday = ['', '周一', '周二', '周三', '周四', '周五', '周六', '周日'][$dow];
    $lines = [];
    $lines[] = "# 📋 今日工作计划填写情况（{$today} {$weekday}）";
    $lines[] = "";
    $lines[] = "**✅ 已填写（" . count($filled) . "人）**：" . (count($filled) ? implode('、', array_keys($filled)) : '无');
    $lines[] = "";
    $lines[] = "**❌ 未填写（" . count($notFilled) . "人）**：" . (count($notFilled) ? implode('、', $notFilled) : '无');

    $content = implode("\n", $lines);

    $resp = wecomHttpPost($webhook, ['msgtype' => 'markdown', 'markdown' => ['content' => $content]]);
    $ok = is_array($resp) && (int)($resp['errcode'] ?? -1) === 0;
    jsonResponse([
        'success' => $ok,
        'data' => ['date' => $today, 'filled' => count($filled), 'notFilled' => count($notFilled)],
        'error' => $ok ? null : ('企微群机器人发送失败: ' . json_encode($resp, JSON_UNESCAPED_UNICODE)),
    ]);
}

// 发送企业微信消息（textcard）。返回 true 表示已发送或无需发送；false 表示失败。
function sendWecomMessage($pdo, $userId, $title, $content, $linkUrl = '') {
    $settings = getSystemSettingsMap($pdo);
    if (($settings['wecom_enabled'] ?? '0') !== '1') return true; // 未开启，跳过
    $corpid = trim($settings['wecom_corpid'] ?? '');
    $agentid = trim($settings['wecom_agentid'] ?? '');
    $secret = trim($settings['wecom_secret'] ?? '');
    if (!$corpid || !$agentid || !$secret) return false;

    // 查询 wecom_userid
    $s = $pdo->prepare("SELECT wecom_userid, username, name FROM users WHERE id = ?");
    $s->execute([$userId]);
    $u = $s->fetch();
    if (!$u) return false;
    $wxUserId = trim((string)($u['wecom_userid'] ?? ''));
    if (!$wxUserId) {
        // 没配置企微 UserID 则跳过（不算失败）
        return true;
    }

    $token = getWecomAccessToken($pdo, $corpid, $secret);
    if (!$token) return false;

    // 构造 textcard（标题 + 描述 + 点击链接）
    $description = mb_substr((string)$content, 0, 200);
    // 企微 textcard 必须有 url 且需为完整 https 链接，相对路径跳不出去
    // 自动把 "/xxx" 这类相对路径补全成 "https://os.bantuqifu.com/xxx"
    $baseUrl = trim((string)($settings['app_base_url'] ?? '')) ?: 'https://os.bantuqifu.com';
    $baseUrl = rtrim($baseUrl, '/');
    $url = trim((string)$linkUrl);
    if ($url === '') {
        $url = $baseUrl . '/';
    } elseif (!preg_match('#^https?://#i', $url)) {
        // 不带 scheme 的一律认为是站内路径
        if ($url[0] !== '/') $url = '/' . $url;
        $url = $baseUrl . $url;
    }
    $payload = [
        'touser' => $wxUserId,
        'agentid' => (int)$agentid,
        'safe' => 0,
    ];
    if ($url) {
        $payload['msgtype'] = 'textcard';
        $payload['textcard'] = [
            'title' => mb_substr((string)$title, 0, 128),
            'description' => '<div class="gray">' . date('Y-m-d H:i') . '</div><div class="normal">' . htmlspecialchars($description, ENT_QUOTES, 'UTF-8') . '</div>',
            'url' => $url,
            'btntxt' => '查看详情',
        ];
    } else {
        $payload['msgtype'] = 'text';
        $payload['text'] = ['content' => $title . "\n" . $description];
    }

    $endpoint = 'https://qyapi.weixin.qq.com/cgi-bin/message/send?access_token=' . urlencode($token);
    $resp = wecomHttpPost($endpoint, $payload);
    if (!$resp) return false;
    if (($resp['errcode'] ?? -1) === 42001 || ($resp['errcode'] ?? -1) === 40014) {
        // token 失效：清掉缓存让下次重取
        setSystemSetting($pdo, 'wecom_access_token_expire', '0');
        return false;
    }
    return ($resp['errcode'] ?? -1) === 0;
}

// 测试推送：给当前登录用户发一条
function handleTestWecomSend($pdo) {
    $userId = verifyToken();
    if (!isUserAdmin($pdo, $userId)) jsonResponse(['success' => false, 'errorMessage' => '仅管理员可操作'], 403);
    $me = $pdo->prepare("SELECT wecom_userid, name FROM users WHERE id = ?");
    $me->execute([$userId]);
    $u = $me->fetch();
    if (!$u || !$u['wecom_userid']) {
        jsonResponse(['success' => false, 'errorMessage' => '当前管理员未配置企微 UserID，无法测试（请先在账户管理里填写）']);
    }
    try {
        $ok = sendWecomMessage($pdo, $userId, '【测试】BantuCRM 企业微信推送', '如果你看到这条消息，说明企业微信推送已配置成功。', '');
        if ($ok) jsonResponse(['success' => true, 'message' => '已发送，请查收企业微信']);
        jsonResponse(['success' => false, 'errorMessage' => '推送失败，请检查 corpid/agentid/secret 及 UserID']);
    } catch (Exception $e) {
        jsonResponse(['success' => false, 'errorMessage' => $e->getMessage()]);
    }
}

// 拉取企微通讯录用户列表（缓存在 system_settings；支持 refresh=1 强制刷新）
function handleGetWecomUsers($pdo) {
    $userId = verifyToken();
    if (!isUserAdmin($pdo, $userId)) jsonResponse(['success' => false, 'errorMessage' => '仅管理员可操作'], 403);
    $force = !empty($_GET['refresh']);
    $settings = getSystemSettingsMap($pdo);
    if (($settings['wecom_enabled'] ?? '0') !== '1') {
        jsonResponse(['success' => false, 'errorMessage' => '请先开启企业微信推送并填写 CorpID/AgentID/Secret']);
    }
    $corpid = trim($settings['wecom_corpid'] ?? '');
    $secret = trim($settings['wecom_secret'] ?? '');
    if (!$corpid || !$secret) {
        jsonResponse(['success' => false, 'errorMessage' => 'CorpID 或 Secret 未配置']);
    }

    $cachedAt = (int)($settings['wecom_users_cache_time'] ?? 0);
    $cachedJson = $settings['wecom_users_cache'] ?? '';
    if (!$force && $cachedJson && $cachedAt > 0) {
        $list = json_decode($cachedJson, true);
        if (is_array($list)) {
            jsonResponse(['success' => true, 'data' => $list, 'cached_at' => $cachedAt, 'from_cache' => true]);
        }
    }

    try {
        $token = getWecomAccessToken($pdo, $corpid, $secret);
    } catch (Exception $e) {
        jsonResponse(['success' => false, 'errorMessage' => $e->getMessage()]);
    }

    // 1) 拉部门
    $deptResp = wecomHttpGet('https://qyapi.weixin.qq.com/cgi-bin/department/simplelist?access_token=' . urlencode($token));
    if (!$deptResp || ($deptResp['errcode'] ?? -1) !== 0) {
        // 兼容：老版用 /cgi-bin/department/list
        $deptResp = wecomHttpGet('https://qyapi.weixin.qq.com/cgi-bin/department/list?access_token=' . urlencode($token));
    }
    if (!$deptResp || ($deptResp['errcode'] ?? -1) !== 0) {
        jsonResponse(['success' => false, 'errorMessage' => '拉取部门失败: ' . ($deptResp['errmsg'] ?? 'unknown')]);
    }
    $depts = $deptResp['department_id'] ?? $deptResp['department'] ?? [];

    // 2) 逐部门拉用户
    $byUserid = [];
    foreach ($depts as $d) {
        $did = is_array($d) ? ($d['id'] ?? 0) : (int)$d;
        if (!$did) continue;
        $uResp = wecomHttpGet('https://qyapi.weixin.qq.com/cgi-bin/user/simplelist?access_token=' . urlencode($token) . '&department_id=' . $did);
        if (!$uResp || ($uResp['errcode'] ?? -1) !== 0) continue;
        foreach (($uResp['userlist'] ?? []) as $u) {
            $uid = $u['userid'] ?? '';
            if (!$uid) continue;
            if (!isset($byUserid[$uid])) {
                $byUserid[$uid] = ['userid' => $uid, 'name' => $u['name'] ?? $uid];
            }
        }
    }
    $list = array_values($byUserid);
    usort($list, function($a, $b) { return strcmp($a['name'], $b['name']); });

    $now = time();
    setSystemSetting($pdo, 'wecom_users_cache', json_encode($list, JSON_UNESCAPED_UNICODE));
    setSystemSetting($pdo, 'wecom_users_cache_time', (string)$now);

    jsonResponse(['success' => true, 'data' => $list, 'cached_at' => $now, 'from_cache' => false]);
}

// 从企微用户缓存批量导入 CRM 账户
// 规则：
//   - 已有账户（按 wecom_userid 或 name 匹配）跳过创建，但如果缺 wecom_userid 会自动补上
//   - 特殊映射：「雷云响」对应已有的 Leion，不新建；自动补 wecom_userid
//   - 新账户默认密码 bantu2023, role=staff, username=wecom_userid
function handleBulkImportWecomUsers($pdo, $input) {
    $adminId = verifyToken();
    if (!isUserAdmin($pdo, $adminId)) {
        jsonResponse(['success' => false, 'errorMessage' => '仅管理员可操作'], 403);
    }

    $cachedJson = getSystemSetting($pdo, 'wecom_users_cache', '');
    $list = [];
    if ($cachedJson) {
        $decoded = json_decode($cachedJson, true);
        if (is_array($decoded)) $list = $decoded;
    }
    if (empty($list)) {
        jsonResponse(['success' => false, 'errorMessage' => '企微用户缓存为空，请先到「账户管理 → 企微用户」刷新一次'], 400);
    }

    // 别名映射：WeCom 里的中文名 → CRM 已有账户的 username
    $aliasMap = [
        '雷云响' => 'Leion',
    ];

    $created = [];
    $linked = [];   // 已有账户自动补 wecom_userid
    $skipped = [];  // 已完整（name + wecom_userid 都在）的账户

    $defaultHash = password_hash('bantu2023', PASSWORD_DEFAULT);

    foreach ($list as $m) {
        $wxUserId = trim((string)($m['userid'] ?? ''));
        $wxName = trim((string)($m['name'] ?? ''));
        if ($wxUserId === '') continue;

        // 1) 先按 wecom_userid 查已有账户
        $hit = $pdo->prepare("SELECT id, username, name, wecom_userid FROM users WHERE wecom_userid=? LIMIT 1");
        $hit->execute([$wxUserId]);
        $u = $hit->fetch();
        if ($u) {
            $skipped[] = ['wecom_userid' => $wxUserId, 'name' => $wxName, 'system_user' => $u['username'], 'reason' => 'already_linked'];
            continue;
        }

        // 2) 映射的别名（如 雷云响 → Leion）
        $targetUsername = $aliasMap[$wxName] ?? null;
        if ($targetUsername) {
            $hit = $pdo->prepare("SELECT id, username, wecom_userid FROM users WHERE username=? LIMIT 1");
            $hit->execute([$targetUsername]);
            $u = $hit->fetch();
            if ($u) {
                if (empty($u['wecom_userid'])) {
                    $pdo->prepare("UPDATE users SET wecom_userid=? WHERE id=?")->execute([$wxUserId, (int)$u['id']]);
                    $linked[] = ['wecom_userid' => $wxUserId, 'name' => $wxName, 'system_user' => $u['username']];
                } else {
                    $skipped[] = ['wecom_userid' => $wxUserId, 'name' => $wxName, 'system_user' => $u['username'], 'reason' => 'alias_already_linked'];
                }
                continue;
            }
        }

        // 3) 按 name 精确匹配已有账户
        $hit = $pdo->prepare("SELECT id, username, wecom_userid FROM users WHERE name=? LIMIT 1");
        $hit->execute([$wxName]);
        $u = $hit->fetch();
        if ($u) {
            if (empty($u['wecom_userid'])) {
                $pdo->prepare("UPDATE users SET wecom_userid=? WHERE id=?")->execute([$wxUserId, (int)$u['id']]);
                $linked[] = ['wecom_userid' => $wxUserId, 'name' => $wxName, 'system_user' => $u['username']];
            } else {
                $skipped[] = ['wecom_userid' => $wxUserId, 'name' => $wxName, 'system_user' => $u['username'], 'reason' => 'name_match_already_linked'];
            }
            continue;
        }

        // 4) username 冲突检查 — 用 wecom_userid 作为 username
        $desiredUsername = $wxUserId;
        $hit = $pdo->prepare("SELECT id FROM users WHERE username=? LIMIT 1");
        $hit->execute([$desiredUsername]);
        if ($hit->fetch()) {
            $skipped[] = ['wecom_userid' => $wxUserId, 'name' => $wxName, 'system_user' => $desiredUsername, 'reason' => 'username_collision'];
            continue;
        }

        // 5) 真的要新建了
        try {
            $ins = $pdo->prepare("INSERT INTO users (username, password, name, role, wecom_userid) VALUES (?, ?, ?, 'staff', ?)");
            $ins->execute([$desiredUsername, $defaultHash, $wxName ?: $wxUserId, $wxUserId]);
            $newId = (int)$pdo->lastInsertId();
            $created[] = ['id' => $newId, 'username' => $desiredUsername, 'name' => $wxName, 'wecom_userid' => $wxUserId];
        } catch (PDOException $e) {
            $skipped[] = ['wecom_userid' => $wxUserId, 'name' => $wxName, 'reason' => 'db_error: ' . $e->getMessage()];
        }
    }

    jsonResponse([
        'success' => true,
        'created' => $created,
        'linked' => $linked,
        'skipped' => $skipped,
        'summary' => [
            'total_in_cache' => count($list),
            'created' => count($created),
            'linked' => count($linked),
            'skipped' => count($skipped),
        ],
    ]);
}

// 根据 opportunities.owner (姓名字符串) 查找对应的 user_id
function findUserIdByName($pdo, $name) {
    if (!$name) return 0;
    $s = $pdo->prepare("SELECT id FROM users WHERE name = ? LIMIT 1");
    $s->execute([$name]);
    return (int)$s->fetchColumn();
}

// Helper: returns true if the user can view/operate ANY delivery task
// (admin + dispatcher = 中控). Team-ops still restricted to the assignee.
function isDeliveryPrivileged($pdo, $userId) {
    $s = $pdo->prepare("SELECT role FROM users WHERE id = ?");
    $s->execute([$userId]);
    return in_array((string)$s->fetchColumn(), ['admin', 'dispatcher'], true);
}

function handleGetDeliveryTaskDetail($pdo) {
    $userId = verifyToken();
    $id = (int)($_GET['id'] ?? 0);
    if (!$id) jsonResponse(['success' => false, 'errorMessage' => 'id required'], 400);
    $stmt = $pdo->prepare("SELECT dt.*, u.name as assigned_user_name, o.requirement as opp_requirement, o.owner as opp_owner,
        p.name_id as product_name_id, p.code as product_code,
        c.name as cust_name, c.short_name as cust_short_name, c.group_id as cust_group_id, c.group_name as customer_group_name,
        c.phone as cust_phone, c.wechat as cust_wechat, c.email as cust_email, c.address as cust_address, c.notes as cust_notes
        FROM delivery_tasks dt
        LEFT JOIN users u ON dt.assigned_to=u.id
        LEFT JOIN products p ON dt.product_id=p.id
        LEFT JOIN opportunities o ON dt.opportunity_id=o.id
        LEFT JOIN customers c ON o.customer_id=c.id
        WHERE dt.id = ?");
    $stmt->execute([$id]);
    $task = $stmt->fetch();
    if (!$task) jsonResponse(['success' => false, 'errorMessage' => 'Task not found'], 404);

    // Product required docs template + schema 标识
    $p = $pdo->prepare("SELECT required_documents, delivery_documents, document_schema_code FROM products WHERE id = ?");
    $p->execute([$task['product_id']]);
    $prod = $p->fetch() ?: [];

    // Attach customer-submitted docs (opp + product + unit_key)
    // 按当前模板过滤：旧版模板里的孤儿 doc_name 不再返回（产品改版后旧名字不再出现）
    // Schema 模式下，schema 风格的文件名（subject.* / phase_company.*）始终保留
    // 拆单后任务有 unit_key 时，仅取 unit_key 命中（或 unit_key='' 老数据兜底）的 docs
    $taskUnitKey = (string)($task['unit_key'] ?? '');
    if ($taskUnitKey !== '') {
        $d = $pdo->prepare("SELECT od.*, p.required_documents FROM opportunity_documents od
                             LEFT JOIN products p ON od.product_id = p.id
                             WHERE od.opportunity_id = ? AND od.product_id = ?
                               AND (od.unit_key = ? OR COALESCE(od.unit_key, '') = '')
                             ORDER BY od.id");
        $d->execute([$task['opportunity_id'], $task['product_id'], $taskUnitKey]);
    } else {
        $d = $pdo->prepare("SELECT od.*, p.required_documents FROM opportunity_documents od
                             LEFT JOIN products p ON od.product_id = p.id
                             WHERE od.opportunity_id = ? AND od.product_id = ?
                             ORDER BY od.id");
        $d->execute([$task['opportunity_id'], $task['product_id']]);
    }
    $allDocs = $d->fetchAll();
    $tpl = parseRequiredDocsString($prod['required_documents'] ?? '');
    $allowedNames = [];
    foreach ($tpl as $tDoc) { if (!empty($tDoc['name'])) $allowedNames[$tDoc['name']] = true; }
    $customerDocs = empty($allowedNames) ? $allDocs : array_values(array_filter($allDocs, function($row) use ($allowedNames) {
        $n = (string)($row['doc_name'] ?? '');
        // schema 风格文件名直接放行
        if (strpos($n, 'subject.') === 0 || strpos($n, 'phase_company.') === 0) return true;
        return isset($allowedNames[$n]);
    }));

    // Quotation row for this product (service-specific notes / qty)
    $q = $pdo->prepare("SELECT * FROM quotation_items WHERE opportunity_id=? AND product_id=? LIMIT 1");
    $q->execute([$task['opportunity_id'], $task['product_id']]);
    $quoteItem = $q->fetch() ?: null;

    // 系统邮箱（只读 username，不吐密码）给执行人员在签证类任务里参考使用
    $mailUser = '';
    try {
        $s = $pdo->prepare("SELECT setting_value FROM system_settings WHERE setting_key='mail.username'");
        $s->execute();
        $mailUser = (string)($s->fetchColumn() ?: '');
    } catch (PDOException $e) {}

    // Schema 模式下连同 form_data 一并返回（DeliveryExec 直接渲染只读视图，无需多次请求）
    $schemaCode = (string)($prod['document_schema_code'] ?? '');
    $formData = null;
    if ($schemaCode !== '' && $quoteItem) {
        try {
            $f = $pdo->prepare("SELECT data_json FROM opportunity_form_data WHERE opportunity_id=? AND quotation_item_id=? AND unit_key='' LIMIT 1");
            $f->execute([$task['opportunity_id'], $quoteItem['id']]);
            $row = $f->fetch();
            if ($row) {
                $formData = json_decode((string)($row['data_json'] ?? '{}'), true) ?: [];
                // 内部用户按角色解密 secret
                if (is_array($formData)) {
                    $secrets = findSecretFieldPaths($schemaCode);
                    if (!empty($secrets)) {
                        $r = $pdo->prepare("SELECT role FROM users WHERE id=?");
                        $r->execute([$userId]);
                        $role = (string)($r->fetchColumn() ?: '');
                        $formData = canSeeSecret($role)
                            ? decryptSchemaSecrets($formData, $secrets)
                            : maskSchemaSecrets($formData, $secrets);
                    }
                }
            }
        } catch (PDOException $e) {}
    }

    jsonResponse([
        'success' => true,
        'data' => $task,
        'customer_docs' => $customerDocs,
        'quotation_item' => $quoteItem,
        'required_customer_documents' => $prod['required_documents'] ?? '',
        'required_delivery_documents' => $prod['delivery_documents'] ?? ($task['required_delivery_documents'] ?? ''),
        'document_schema_code' => $schemaCode,
        'form_data' => $formData,
        'system_mail_username' => $mailUser,
    ]);
}

function handleAssignDeliveryTask($pdo, $input) {
    $userId = verifyToken();
    $id = (int)($input['id'] ?? 0);
    $assignTo = (int)($input['assigned_to'] ?? 0);
    if (!$id || !$assignTo) jsonResponse(['success' => false, 'errorMessage' => 'id and assigned_to required'], 400);

    // Verify user exists and role matches team
    $userRow = $pdo->prepare("SELECT id, name, role FROM users WHERE id = ? AND status='active'");
    $userRow->execute([$assignTo]);
    $user = $userRow->fetch();
    if (!$user) jsonResponse(['success' => false, 'errorMessage' => '指派用户无效'], 400);

    $dueDate = $input['due_date'] ?? '';
    $priority = $input['priority'] ?? 'normal';
    $stmt = $pdo->prepare("UPDATE delivery_tasks SET assigned_to=?, assigned_to_name=?, status='assigned', assigned_at=(datetime('now','+7 hours')), due_date=?, priority=?, rejection_reason='', updated_at=(datetime('now','+7 hours')) WHERE id=?");
    $stmt->execute([$assignTo, $user['name'], $dueDate, $priority, $id]);

    // 通知被派单人
    $taskInfo = $pdo->prepare("SELECT opportunity_id, opportunity_name, service_name FROM delivery_tasks WHERE id=?");
    $taskInfo->execute([$id]);
    $ti = $taskInfo->fetch();
    if ($ti) {
        $svc = $ti['service_name'] ?: '交付任务';
        $opn = $ti['opportunity_name'] ?: '';
        $tplK = $dueDate ? 'delivery_task_assigned_with_due' : 'delivery_task_assigned';
        createNotification($pdo, (int)$assignTo, 'delivery_task_assigned',
            '', '', '/delivery/my?taskId=' . (int)$id, 'delivery_task', (int)$id,
            $tplK, ['svc' => $svc, 'oppName' => $opn, 'priority' => (string)$priority, 'dueDate' => $dueDate ?: '']);
    }

    jsonResponse(['success' => true]);
}

function handleStartDeliveryTask($pdo, $input) {
    $userId = verifyToken();
    $id = (int)($input['id'] ?? 0);
    if (!$id) jsonResponse(['success' => false, 'errorMessage' => 'id required'], 400);
    if (isUserAdmin($pdo, $userId)) {
        $stmt = $pdo->prepare("UPDATE delivery_tasks SET status='in_progress', started_at=COALESCE(started_at, (datetime('now','+7 hours'))), updated_at=(datetime('now','+7 hours')) WHERE id=?");
        $stmt->execute([$id]);
    } else {
        $stmt = $pdo->prepare("UPDATE delivery_tasks SET status='in_progress', started_at=COALESCE(started_at, (datetime('now','+7 hours'))), updated_at=(datetime('now','+7 hours')) WHERE id=? AND assigned_to=?");
        $stmt->execute([$id, $userId]);
    }
    jsonResponse(['success' => true]);
}

function handleUpdateDeliveryStep($pdo, $input) {
    $userId = verifyToken();
    $id = (int)($input['id'] ?? 0);
    $index = (int)($input['index'] ?? -1);
    $status = $input['status'] ?? 'pending';
    $notes = $input['notes'] ?? '';
    if (!$id || $index < 0) jsonResponse(['success' => false, 'errorMessage' => 'id and index required'], 400);

    $t = $pdo->prepare("SELECT step_progress, assigned_to, status as task_status, delivery_steps, delivery_files, applicants FROM delivery_tasks WHERE id = ?");
    $t->execute([$id]);
    $row = $t->fetch();
    if (!$row) jsonResponse(['success' => false, 'errorMessage' => 'Task not found'], 404);
    if (!canEditDeliveryTask($pdo, $userId, (int)$row['assigned_to'])) jsonResponse(['success' => false, 'errorMessage' => '没有权限编辑该任务'], 403);

    // 步骤完成校验：若该步骤定义了 required_docs：
    //  - 单任务：交付件 delivery_files 中必须有同名 tag
    //  - per_unit 多申请人任务：所有申请人都必须有 files[<key>]，否则列出缺失的申请人
    if ($status === 'done') {
        $stepsDef = json_decode($row['delivery_steps'] ?: '[]', true) ?: [];
        $thisStep = $stepsDef[$index] ?? null;
        if (is_array($thisStep)) {
            $required = [];
            if (!empty($thisStep['required_docs']) && is_array($thisStep['required_docs'])) {
                foreach ($thisStep['required_docs'] as $d) {
                    $d = trim((string)$d);
                    if ($d !== '') $required[] = $d;
                }
            }
            if (!empty($required)) {
                $applicants = normalizeApplicants(json_decode($row['applicants'] ?: '[]', true) ?: []);
                $hasApplicants = !empty($applicants);

                $missing = [];
                if ($hasApplicants) {
                    // 映射 required_doc 名称 → applicants.files 键（evisa/itk/itas）
                    $inferKey = function ($docName) {
                        $low = mb_strtolower(trim($docName));
                        if ($low === '') return null;
                        if (mb_strpos($low, 'itas') !== false) return 'itas';
                        if (mb_strpos($low, 'itk') !== false) return 'itk';
                        if (mb_strpos($low, 'evisa') !== false || mb_strpos($low, 'e-visa') !== false || mb_strpos($low, '电子签证') !== false) return 'evisa';
                        return null;
                    };
                    foreach ($required as $d) {
                        $key = $inferKey($d);
                        if (!$key) {
                            // 无法映射到 applicant files 的 → 回退到 delivery_files tag 匹配
                            $files = json_decode($row['delivery_files'] ?: '[]', true) ?: [];
                            $hit = false;
                            foreach ($files as $f) if (trim((string)($f['tag'] ?? '')) === $d) { $hit = true; break; }
                            if (!$hit) $missing[] = $d;
                            continue;
                        }
                        $missingNames = [];
                        foreach ($applicants as $ap) {
                            $files = isset($ap['files']) && is_array($ap['files']) ? $ap['files'] : [];
                            if (empty($files[$key])) {
                                $missingNames[] = $ap['name'] ?: ('#' . $ap['idx']);
                            }
                        }
                        if (!empty($missingNames)) {
                            $missing[] = $d . '（缺：' . implode('、', array_slice($missingNames, 0, 5)) . (count($missingNames) > 5 ? ' 等 ' . count($missingNames) . ' 人' : '') . '）';
                        }
                    }
                } else {
                    $files = json_decode($row['delivery_files'] ?: '[]', true) ?: [];
                    $uploadedTags = [];
                    foreach ($files as $f) {
                        $tag = trim((string)($f['tag'] ?? ''));
                        if ($tag !== '') $uploadedTags[$tag] = true;
                    }
                    foreach ($required as $d) {
                        if (!isset($uploadedTags[$d])) $missing[] = $d;
                    }
                }
                if (!empty($missing)) {
                    jsonResponse([
                        'success' => false,
                        'errorMessage' => '本步骤需先上传交付件：' . implode('；', $missing),
                        'missing_docs' => $missing,
                    ], 400);
                }
            }
        }
    }

    $progress = json_decode($row['step_progress'] ?: '[]', true) ?: [];
    // Get current user name
    $un = $pdo->prepare("SELECT name FROM users WHERE id = ?");
    $un->execute([$userId]);
    $uRow = $un->fetch();
    $userName = $uRow['name'] ?? '';

    $progress[$index] = [
        'index' => $index,
        'status' => $status,
        'notes' => $notes,
        'completed_at' => $status === 'done' ? date('Y-m-d H:i:s') : ($progress[$index]['completed_at'] ?? ''),
        'completed_by' => $status === 'done' ? $userName : ($progress[$index]['completed_by'] ?? ''),
    ];

    // If task still 'assigned', mark as in_progress on first step update
    $updateStatus = '';
    if ($row['task_status'] === 'assigned') {
        $updateStatus = ", status='in_progress', started_at=COALESCE(started_at, (datetime('now','+7 hours')))";
    }
    $upd = $pdo->prepare("UPDATE delivery_tasks SET step_progress=? $updateStatus, updated_at=(datetime('now','+7 hours')) WHERE id=?");
    $upd->execute([json_encode($progress, JSON_UNESCAPED_UNICODE), $id]);
    jsonResponse(['success' => true]);
}

function handleUploadDeliveryFile($pdo) {
    $userId = verifyToken();
    $id = (int)($_POST['id'] ?? 0);
    if (!$id) jsonResponse(['success' => false, 'errorMessage' => 'id required'], 400);
    if (empty($_FILES['file'])) jsonResponse(['success' => false, 'errorMessage' => 'No file'], 400);

    $t = $pdo->prepare("SELECT assigned_to, delivery_files, opportunity_id FROM delivery_tasks WHERE id = ?");
    $t->execute([$id]);
    $row = $t->fetch();
    if (!$row) jsonResponse(['success' => false, 'errorMessage' => 'Task not found'], 404);
    if (!canEditDeliveryTask($pdo, $userId, (int)$row['assigned_to'])) jsonResponse(['success' => false, 'errorMessage' => '没有权限上传该任务的文件'], 403);

    $file = $_FILES['file'];
    if ($file['error'] !== UPLOAD_ERR_OK) jsonResponse(['success' => false, 'errorMessage' => 'Upload error'], 400);
    $maxSize = 30 * 1024 * 1024;
    if ($file['size'] > $maxSize) jsonResponse(['success' => false, 'errorMessage' => '文件超过 30MB'], 400);

    $ext = strtolower(pathinfo($file['name'], PATHINFO_EXTENSION));
    $allowed = ['jpg','jpeg','png','gif','webp','pdf','doc','docx','xls','xlsx','zip','rar','heic'];
    if (!in_array($ext, $allowed, true)) jsonResponse(['success' => false, 'errorMessage' => '不支持的文件类型'], 400);

    require_once __DIR__ . '/../includes/oss.php';
    try {
        $up = uploadAttachment($pdo, $file['tmp_name'], basename($file['name']), 'delivery', (string)(int)$row['opportunity_id']);
        $relative = $up['path'];
    } catch (Exception $e) {
        jsonResponse(['success' => false, 'errorMessage' => 'Failed to save: ' . $e->getMessage()], 500);
    }
    $tag = $_POST['tag'] ?? '';
    $list = json_decode($row['delivery_files'] ?: '[]', true) ?: [];
    $list[] = [
        'id' => uniqid('df_'),
        'name' => basename($file['name']),
        'path' => $relative,
        'size' => (int)$file['size'],
        'tag' => $tag,
        'uploaded_at' => date('Y-m-d H:i:s'),
        'uploaded_by' => $userId,
    ];
    $upd = $pdo->prepare("UPDATE delivery_tasks SET delivery_files=?, updated_at=(datetime('now','+7 hours')) WHERE id=?");
    $upd->execute([json_encode($list, JSON_UNESCAPED_UNICODE), $id]);

    try {
        logDocChange($pdo, [
            'opportunity_id' => (int)$row['opportunity_id'],
            'delivery_task_id' => $id,
            'scope' => 'delivery_file',
            'doc_name' => (string)$tag,
            'action' => 'upload',
            'file_name' => basename($file['name']),
            'file_path' => $relative,
            'user_id' => $userId,
            'user_name' => (string)getCurrentUserName($pdo),
        ]);
    } catch (Throwable $e) {}

    jsonResponse(['success' => true, 'files' => $list]);
}

function handleDeleteDeliveryFile($pdo, $input) {
    $userId = verifyToken();
    $id = (int)($input['id'] ?? 0);
    $fileId = $input['file_id'] ?? '';
    if (!$id || !$fileId) jsonResponse(['success' => false, 'errorMessage' => 'id and file_id required'], 400);
    $t = $pdo->prepare("SELECT assigned_to, delivery_files, opportunity_id FROM delivery_tasks WHERE id = ?");
    $t->execute([$id]);
    $row = $t->fetch();
    if (!$row) jsonResponse(['success' => false, 'errorMessage' => 'Task not found'], 404);
    if (!canEditDeliveryTask($pdo, $userId, (int)$row['assigned_to'])) jsonResponse(['success' => false, 'errorMessage' => '没有权限编辑该任务'], 403);

    $list = json_decode($row['delivery_files'] ?: '[]', true) ?: [];
    $newList = [];
    $deleted = null;
    foreach ($list as $f) {
        if (($f['id'] ?? '') === $fileId) {
            $deleted = $f;
            $full = __DIR__ . '/../' . ($f['path'] ?? '');
            if (is_file($full)) @unlink($full);
            continue;
        }
        $newList[] = $f;
    }
    $upd = $pdo->prepare("UPDATE delivery_tasks SET delivery_files=?, updated_at=(datetime('now','+7 hours')) WHERE id=?");
    $upd->execute([json_encode($newList, JSON_UNESCAPED_UNICODE), $id]);

    if ($deleted) {
        try {
            logDocChange($pdo, [
                'opportunity_id' => (int)$row['opportunity_id'],
                'delivery_task_id' => $id,
                'scope' => 'delivery_file',
                'doc_name' => (string)($deleted['tag'] ?? ''),
                'action' => 'delete',
                'file_name' => (string)($deleted['name'] ?? ''),
                'file_path' => (string)($deleted['path'] ?? ''),
                'user_id' => $userId,
                'user_name' => (string)getCurrentUserName($pdo),
            ]);
        } catch (Throwable $e) {}
    }
    jsonResponse(['success' => true, 'files' => $newList]);
}

function handleCompleteDeliveryTask($pdo, $input) {
    $userId = verifyToken();
    $id = (int)($input['id'] ?? 0);
    if (!$id) jsonResponse(['success' => false, 'errorMessage' => 'id required'], 400);
    $t = $pdo->prepare("SELECT * FROM delivery_tasks WHERE id = ?");
    $t->execute([$id]);
    $row = $t->fetch();
    if (!$row) jsonResponse(['success' => false, 'errorMessage' => 'Task not found'], 404);
    if ((int)$row['assigned_to'] !== $userId && !isUserAdmin($pdo, $userId)) jsonResponse(['success' => false, 'errorMessage' => 'forbidden'], 403);

    // validate all steps done
    $progress = json_decode($row['step_progress'] ?: '[]', true) ?: [];
    foreach ($progress as $p) {
        if (($p['status'] ?? '') !== 'done') {
            jsonResponse(['success' => false, 'errorMessage' => '还有步骤未标记完成'], 400);
        }
    }

    // 必须先登记成本（至少一条未撤销的 task_costs 记录，金额可为 0 表示自营无成本）
    $costCnt = $pdo->prepare("SELECT COUNT(*) FROM task_costs WHERE task_id=? AND status != 'cancelled'");
    $costCnt->execute([$id]);
    if ((int)$costCnt->fetchColumn() === 0) {
        jsonResponse(['success' => false, 'errorMessage' => '请先登记交付成本再完成任务', 'error_code' => 'costs_required'], 400);
    }

    $upd = $pdo->prepare("UPDATE delivery_tasks SET status='completed', completed_at=(datetime('now','+7 hours')), updated_at=(datetime('now','+7 hours')) WHERE id=?");
    $upd->execute([$id]);

    // 发送站内信：通知该商机的销售负责人
    try {
        $oppStmt = $pdo->prepare("SELECT id, name, owner FROM opportunities WHERE id = ?");
        $oppStmt->execute([$row['opportunity_id']]);
        $opp = $oppStmt->fetch();
        if ($opp) {
            $ownerUserId = findUserIdByName($pdo, $opp['owner'] ?? '');
            if ($ownerUserId) {
                $svc = $row['service_name'] ?: '交付任务';
                createNotification(
                    $pdo, $ownerUserId, 'delivery_task_completed',
                    '', '', '/opportunities?oppId=' . (int)$opp['id'] . '&tab=delivery',
                    'opportunity', (int)$opp['id'],
                    'delivery_task_completed', ['svc' => $svc, 'oppName' => $opp['name']]
                );
            }

            // 组合单：如果完成的是「公司注册」任务，自动释放同商机的 suspended 任务
            try {
                $prodStmt = $pdo->prepare("SELECT category, subcategory, name_zh FROM products WHERE id=?");
                $prodStmt->execute([(int)$row['product_id']]);
                $prod = $prodStmt->fetch() ?: [];
                if (isCompanyRegProduct($prod)) {
                    $rel = $pdo->prepare("SELECT id, service_name FROM delivery_tasks WHERE opportunity_id=? AND status='suspended'");
                    $rel->execute([$row['opportunity_id']]);
                    $releaseList = $rel->fetchAll();
                    if (!empty($releaseList)) {
                        $pdo->prepare("UPDATE delivery_tasks SET status='awaiting_assignment', updated_at=(datetime('now','+7 hours')) WHERE opportunity_id=? AND status='suspended'")
                            ->execute([$row['opportunity_id']]);
                        // 通知销售
                        if ($ownerUserId) {
                            $names = implode('、', array_map(fn($t) => $t['service_name'] ?: '交付任务', $releaseList));
                            createNotification($pdo, $ownerUserId, 'task_unsuspended',
                                '', '', '/opportunities?oppId=' . (int)$opp['id'] . '&tab=documents',
                                'opportunity', (int)$opp['id'],
                                'task_unsuspended_auto', ['oppName' => $opp['name'], 'names' => $names]);
                        }
                        // 通知中控新的可派单
                        notifyByRoles($pdo, ['admin', 'dispatcher'], 'delivery_ready_for_dispatch',
                            '', '', '/dispatch?oppId=' . (int)$opp['id'],
                            'opportunity', (int)$opp['id'], 0,
                            'delivery_ready_for_dispatch_auto_release',
                            ['oppName' => $opp['name'], 'count' => (string)count($releaseList)]);
                    }
                }
            } catch (Exception $e) { error_log('release suspended tasks failed: ' . $e->getMessage()); }
        }
    } catch (Exception $e) { error_log('notify on complete delivery failed: ' . $e->getMessage()); }

    // If all tasks of this opportunity completed, advance opp status based on payment ratio
    $pend = $pdo->prepare("SELECT COUNT(*) FROM delivery_tasks WHERE opportunity_id=? AND status != 'completed'");
    $pend->execute([$row['opportunity_id']]);
    if ((int)$pend->fetchColumn() === 0) {
        $oppId = $row['opportunity_id'];

        // 交付全部完成：自动生成尾款发票（若 ratio 合计不足 100%）
        try { maybeGenerateBalanceInvoice($pdo, (int)$oppId); }
        catch (Exception $e) { error_log('balance invoice gen failed: ' . $e->getMessage()); }

        // Compute paid amount vs total (已确认付款才算"已收"，不含 pending 尾款)
        $paidStmt = $pdo->prepare("SELECT COALESCE(SUM(amount), 0) FROM opportunity_payments WHERE opportunity_id=? AND status='confirmed'");
        $paidStmt->execute([$oppId]);
        $paid = (float)$paidStmt->fetchColumn();
        $totStmt = $pdo->prepare("SELECT total_amount FROM opportunities WHERE id=?");
        $totStmt->execute([$oppId]);
        $total = (float)$totStmt->fetchColumn();
        // If fully paid → completed, else awaiting final payment (待收尾款)
        $newStatus = ($total > 0 && $paid >= $total) ? 'completed' : 'pending_payment';
        // 记录交付完成时间（只在首次全部完成时写入，避免任务反复完成覆盖掉）
        try {
            $pdo->prepare("UPDATE opportunities SET status=?, delivery_completed_at=COALESCE(delivery_completed_at, (datetime('now','+7 hours'))), updated_at=(datetime('now','+7 hours')) WHERE id=?")
                ->execute([$newStatus, $oppId]);
        } catch (PDOException $e) {}
    }
    // 尝试锁定商机毛利快照
    maybeLockOpportunityProfit($pdo, (int)$row['opportunity_id']);
    jsonResponse(['success' => true]);
}

function handleRejectDeliveryTask($pdo, $input) {
    $userId = verifyToken();
    $id = (int)($input['id'] ?? 0);
    $reason = trim((string)($input['reason'] ?? ''));
    if (!$id || !$reason) jsonResponse(['success' => false, 'errorMessage' => '需要打回原因'], 400);
    $t = $pdo->prepare("SELECT assigned_to FROM delivery_tasks WHERE id=?");
    $t->execute([$id]);
    $row = $t->fetch();
    if (!$row) jsonResponse(['success' => false, 'errorMessage' => 'Task not found'], 404);
    if ((int)$row['assigned_to'] !== $userId && !isUserAdmin($pdo, $userId)) jsonResponse(['success' => false, 'errorMessage' => 'forbidden'], 403);

    $upd = $pdo->prepare("UPDATE delivery_tasks SET status='awaiting_assignment', assigned_to=0, assigned_to_name='', rejection_reason=?, updated_at=(datetime('now','+7 hours')) WHERE id=?");
    $upd->execute([$reason, $id]);

    // 通知交付中控：任务被打回
    $taskInfo = $pdo->prepare("SELECT opportunity_id, opportunity_name, service_name FROM delivery_tasks WHERE id=?");
    $taskInfo->execute([$id]);
    $ti = $taskInfo->fetch();
    $rejectorName = getCurrentUserName($pdo);
    if ($ti) {
        $svc = $ti['service_name'] ?: '交付任务';
        $opn = $ti['opportunity_name'] ?: '';
        notifyByRoles($pdo, ['admin', 'dispatcher'], 'delivery_task_rejected',
            '', '', '/delivery/dispatch?taskId=' . (int)$id,
            'delivery_task', (int)$id, 0,
            'delivery_task_rejected', ['svc' => $svc, 'oppName' => $opn, 'rejector' => $rejectorName, 'reason' => $reason]);
    }

    jsonResponse(['success' => true]);
}

function handleSubmitDailyReport($pdo, $input) {
    $userId = verifyToken();
    $id = (int)($input['id'] ?? 0);
    $content = trim((string)($input['content'] ?? ''));
    $reportDate = trim((string)($input['report_date'] ?? date('Y-m-d')));
    if (!$id || $content === '') jsonResponse(['success' => false, 'errorMessage' => '内容不能为空'], 400);
    $t = $pdo->prepare("SELECT assigned_to, daily_reports, opportunity_id, opportunity_name, service_name FROM delivery_tasks WHERE id=?");
    $t->execute([$id]);
    $row = $t->fetch();
    if (!$row) jsonResponse(['success' => false, 'errorMessage' => 'Task not found'], 404);
    if (!canEditDeliveryTask($pdo, $userId, (int)$row['assigned_to'])) jsonResponse(['success' => false, 'errorMessage' => '没有权限编辑该任务'], 403);
    $me = getCurrentUserInfo($pdo);
    $authorName = $me ? ($me['name'] ?? $me['username'] ?? '') : '';
    $list = json_decode($row['daily_reports'] ?: '[]', true) ?: [];
    $list[] = [
        'id' => uniqid('dr_'),
        'date' => $reportDate,
        'content' => $content,
        'author_id' => $userId,
        'author_name' => $authorName,
        'created_at' => date('Y-m-d H:i:s'),
    ];
    $upd = $pdo->prepare("UPDATE delivery_tasks SET daily_reports=?, updated_at=(datetime('now','+7 hours')) WHERE id=?");
    $upd->execute([json_encode($list, JSON_UNESCAPED_UNICODE), $id]);

    // 通知该商机的销售负责人
    if (!empty($row['opportunity_id'])) {
        $oppRow = $pdo->prepare("SELECT owner FROM opportunities WHERE id=?");
        $oppRow->execute([$row['opportunity_id']]);
        $ownerName = $oppRow->fetchColumn() ?: '';
        $ownerUserId = findUserIdByName($pdo, $ownerName);
        if ($ownerUserId && $ownerUserId !== $userId) {
            $svc = $row['service_name'] ?: '交付任务';
            $opn = $row['opportunity_name'] ?: '';
            $excerpt = mb_substr($content, 0, 80);
            createNotification($pdo, $ownerUserId, 'delivery_daily_report',
                '', '', '/opportunities?oppId=' . (int)$row['opportunity_id'] . '&tab=delivery',
                'delivery_task', (int)$id,
                'delivery_daily_report', ['svc' => $svc, 'oppName' => $opn, 'author' => $authorName, 'reportDate' => $reportDate, 'excerpt' => $excerpt]);
        }
    }

    jsonResponse(['success' => true, 'reports' => $list]);
}

function handleDeleteDailyReport($pdo, $input) {
    $userId = verifyToken();
    $id = (int)($input['id'] ?? 0);
    $reportId = (string)($input['report_id'] ?? '');
    if (!$id || !$reportId) jsonResponse(['success' => false, 'errorMessage' => 'id and report_id required'], 400);
    $t = $pdo->prepare("SELECT assigned_to, daily_reports FROM delivery_tasks WHERE id=?");
    $t->execute([$id]);
    $row = $t->fetch();
    if (!$row) jsonResponse(['success' => false, 'errorMessage' => 'Task not found'], 404);
    $isAdmin = isUserAdmin($pdo, $userId);
    $list = json_decode($row['daily_reports'] ?: '[]', true) ?: [];
    $newList = [];
    foreach ($list as $r) {
        if (($r['id'] ?? '') === $reportId) {
            if ((int)($r['author_id'] ?? 0) !== $userId && !$isAdmin) {
                jsonResponse(['success' => false, 'errorMessage' => '只能删除自己的日报'], 403);
            }
            continue;
        }
        $newList[] = $r;
    }
    $upd = $pdo->prepare("UPDATE delivery_tasks SET daily_reports=?, updated_at=(datetime('now','+7 hours')) WHERE id=?");
    $upd->execute([json_encode($newList, JSON_UNESCAPED_UNICODE), $id]);
    jsonResponse(['success' => true, 'reports' => $newList]);
}

function handleGetTeamMembers($pdo) {
    verifyToken();
    $team = $_GET['team'] ?? '';
    if (!$team) jsonResponse(['success' => true, 'data' => []]);
    $stmt = $pdo->prepare("SELECT id, name, username, role FROM users WHERE role = ? AND status='active' ORDER BY name ASC");
    $stmt->execute([$team]);
    jsonResponse(['success' => true, 'data' => $stmt->fetchAll()]);
}
