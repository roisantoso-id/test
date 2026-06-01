import { request } from '@umijs/max';

export async function login(params: API.LoginParams) {
  return request<API.LoginResult>('', {
    method: 'POST',
    params: { action: 'login' },
    data: params,
  });
}

export async function getCurrentUser() {
  return request<{ success: boolean; data: API.CurrentUser }>('', {
    params: { action: 'currentUser' },
  });
}

export async function getLeads(params?: any) {
  return request<{ success: boolean; data: API.Lead[]; total: number }>('', {
    params: { action: 'getLeads', ...params },
  });
}

export async function saveLead(data: Partial<API.Lead>) {
  return request('', {
    method: 'POST',
    params: { action: data.id ? 'updateLead' : 'createLead' },
    data,
  });
}

export async function deleteLead(id: number) {
  return request('', {
    method: 'POST',
    params: { action: 'deleteLead' },
    data: { id },
  });
}

export async function getContracts(params?: any) {
  return request<{ success: boolean; data: API.Contract[]; total: number }>('', {
    params: { action: 'getContracts', ...params },
  });
}

export async function saveContract(data: Partial<API.Contract>) {
  return request('', {
    method: 'POST',
    params: { action: data.id ? 'updateContract' : 'createContract' },
    data,
  });
}

export async function getProducts(params?: any) {
  return request<{ success: boolean; data: API.Product[]; total: number }>('', {
    params: { action: 'getProducts', ...params },
  });
}

export async function saveProduct(data: Partial<API.Product>) {
  return request('', {
    method: 'POST',
    params: { action: data.id ? 'updateProduct' : 'createProduct' },
    data,
  });
}

export async function importProducts(data: { products: any[]; clear?: boolean }) {
  return request('', { method: 'POST', params: { action: 'importProducts' }, data });
}
export async function seedProducts() {
  return request<{ success: boolean; imported?: number; errorMessage?: string }>('', {
    method: 'POST',
    params: { action: 'seedProducts' },
  });
}
export async function deleteProduct(idOrPayload: number | { id: number; archive_instead?: boolean }) {
  const data = typeof idOrPayload === 'number' ? { id: idOrPayload } : idOrPayload;
  return request('', { method: 'POST', params: { action: 'deleteProduct' }, data });
}
export async function renumberProductCodes(dryRun = false) {
  return request('', { method: 'POST', params: { action: 'renumberProductCodes' }, data: { dry_run: dryRun } });
}

// Customer Portal (admin side)
export async function generateCustomerPortal(id: number, regenerate?: boolean) {
  return request('', { method: 'POST', params: { action: 'generateCustomerPortal' }, data: { id, regenerate: !!regenerate } });
}
export async function getDocumentChangeLogs(params: { opportunity_id?: number; delivery_task_id?: number }) {
  return request('', { params: { action: 'getDocumentChangeLogs', ...params } });
}
export async function getCustomerPortal(id: number) {
  return request('', { params: { action: 'getCustomerPortal', id } });
}

// Vendor Portal (admin side)
export async function generateVendorPortal(task_id: number, regenerate?: boolean) {
  return request('', { method: 'POST', params: { action: 'generateVendorPortal' }, data: { task_id, regenerate: !!regenerate } });
}
export async function getVendorPortal(task_id: number) {
  return request('', { params: { action: 'getVendorPortal', task_id } });
}
export async function updateVendorInstructions(task_id: number, instructions: string) {
  return request('', { method: 'POST', params: { action: 'updateVendorInstructions' }, data: { task_id, instructions } });
}
export async function listVendorUploads(task_id: number) {
  return request('', { params: { action: 'listVendorUploads', task_id } });
}
export async function approveVendorUpload(id: number, notes?: string) {
  return request('', { method: 'POST', params: { action: 'approveVendorUpload' }, data: { id, notes } });
}
export async function rejectVendorUpload(id: number, reason: string) {
  return request('', { method: 'POST', params: { action: 'rejectVendorUpload' }, data: { id, reason } });
}

// 多申请人（per_unit 签证）
export async function updateApplicants(task_id: number, applicants: any[]) {
  return request('', { method: 'POST', params: { action: 'updateApplicants' }, data: { task_id, applicants } });
}
export async function deleteApplicantFile(task_id: number, idx: number, kind: string) {
  return request('', { method: 'POST', params: { action: 'deleteApplicantFile' }, data: { task_id, idx, kind } });
}
export async function syncApplicantsFromPassports(task_id: number, force = false) {
  // 内部要逐位申请人 OCR + 读 OSS，全表跑可能 30-60s，单独放宽超时
  return request('', { method: 'POST', params: { action: 'syncApplicantsFromPassports' }, data: { task_id, force }, timeout: 120000 });
}

export async function getServerTime() {
  return request<{ success: boolean; data: { jkt: string; epoch: number } }>('', { params: { action: 'getServerTime' } });
}

export async function getDashboardStats(params?: any) {
  return request<{ success: boolean; data: any }>('', {
    params: { action: 'getDashboard', ...(params || {}) },
  });
}

// Customers
// ============== Customer Visits（客户回访） ==============
export async function getCustomerVisits(params?: any) {
  return request('', { params: { action: 'getCustomerVisits', ...(params || {}) } });
}
export async function saveCustomerVisit(data: any) {
  return request('', { method: 'POST', params: { action: 'saveCustomerVisit' }, data });
}
export async function deleteCustomerVisit(id: number) {
  return request('', { method: 'POST', params: { action: 'deleteCustomerVisit' }, data: { id } });
}

export async function getCustomers(params?: any) {
  return request('', { params: { action: 'getCustomers', ...params } });
}
export async function saveCustomer(data: Partial<API.Customer>) {
  return request('', { method: 'POST', params: { action: data.id ? 'updateCustomer' : 'createCustomer' }, data });
}
export async function deleteCustomer(id: number) {
  return request('', { method: 'POST', params: { action: 'deleteCustomer' }, data: { id } });
}
export async function getCustomerLibrary(params?: { keyword?: string; customer_id?: number }) {
  return request('', { params: { action: 'getCustomerLibrary', ...(params || {}) } });
}
export async function backfillGroupIds() {
  return request('', { method: 'POST', params: { action: 'backfillGroupIds' } });
}
export async function changeOwnPassword(data: { old_password: string; new_password: string }) {
  return request('', { method: 'POST', params: { action: 'changeOwnPassword' }, data });
}

// Lead followups
export async function getFollowups(lead_id: number) {
  return request('', { params: { action: 'getFollowups', lead_id } });
}
export async function addFollowup(data: { lead_id: number; content: string }) {
  return request('', { method: 'POST', params: { action: 'addFollowup' }, data });
}
export async function releaseLeadToPublic(id: number) {
  return request('', { method: 'POST', params: { action: 'releaseLeadToPublic' }, data: { id } });
}
export async function claimLead(id: number) {
  return request('', { method: 'POST', params: { action: 'claimLead' }, data: { id } });
}
export async function convertToOpportunity(id: number) {
  return request('', { method: 'POST', params: { action: 'convertToOpportunity' }, data: { id } });
}

// Opportunities
export async function getOpportunities(params?: any) {
  return request('', { params: { action: 'getOpportunities', ...params } });
}
// 商机统计 Popover 专用：复用列表筛选，可叠加 owner_eq=具体销售名
export async function getOpportunitySummary(params?: any) {
  return request('', { params: { action: 'getOpportunitySummary', ...params } });
}
export async function saveOpportunity(data: Partial<API.Opportunity>) {
  return request('', { method: 'POST', params: { action: data.id ? 'updateOpportunity' : 'createOpportunity' }, data });
}
// 防重复录入：查客户名下 10 天内创建的进行中商机
export async function checkCustomerOpenOpportunities(customer_id: number) {
  return request('', { params: { action: 'checkCustomerOpenOpportunities', customer_id } });
}
export async function deleteOpportunity(id: number) {
  return request('', { method: 'POST', params: { action: 'deleteOpportunity' }, data: { id } });
}
// 商机中途终止 + 部分退款
export async function requestTermination(data: { opportunity_id: number; reason: string; requested_refund: number }) {
  return request('', { method: 'POST', params: { action: 'requestTermination' }, data });
}
export async function approveTermination(id: number) {
  return request('', { method: 'POST', params: { action: 'approveTermination' }, data: { id } });
}
export async function rejectTermination(data: { id: number; reason: string }) {
  return request('', { method: 'POST', params: { action: 'rejectTermination' }, data });
}
export async function confirmRefund(data: { id: number; actual_refund: number; files: any[]; notes?: string }) {
  return request('', { method: 'POST', params: { action: 'confirmRefund' }, data });
}
export async function getTerminations(params?: { status?: 'pending' | 'approved' | 'refunded' | 'rejected' | 'all' }) {
  return request('', { params: { action: 'getTerminations', ...(params || {}) } });
}
export async function getTerminationByOpp(opportunity_id: number) {
  return request('', { params: { action: 'getTerminationByOpp', opportunity_id } });
}
export async function claimOpportunity(id: number) {
  return request('', { method: 'POST', params: { action: 'claimOpportunity' }, data: { id } });
}
export async function transferOpportunity(data: { id: number; new_owner?: string; to_pool?: string }) {
  return request('', { method: 'POST', params: { action: 'transferOpportunity' }, data });
}
export async function getTransferLogs(opportunity_id: number) {
  return request('', { params: { action: 'getTransferLogs', opportunity_id } });
}
export async function getSalesUsers() {
  return request('', { params: { action: 'getSalesUsers' } });
}
export async function getQuotationPriceLogs(opportunity_id: number) {
  return request('', { params: { action: 'getQuotationPriceLogs', opportunity_id } });
}
export async function getQuotationItems(opportunity_id: number) {
  return request('', { params: { action: 'getQuotationItems', opportunity_id } });
}
export async function saveQuotationItems(data: { opportunity_id: number; items: API.QuotationItem[] }) {
  return request('', { method: 'POST', params: { action: 'saveQuotationItems' }, data });
}

// Payment Accounts (Settings)
export async function getPaymentAccounts(params?: any) {
  return request('', { params: { action: 'getPaymentAccounts', ...params } });
}
export async function savePaymentAccount(data: Partial<API.PaymentAccount>) {
  return request('', { method: 'POST', params: { action: data.id ? 'updatePaymentAccount' : 'createPaymentAccount' }, data });
}
export async function deletePaymentAccount(id: number) {
  return request('', { method: 'POST', params: { action: 'deletePaymentAccount' }, data: { id } });
}

// Bank Transactions（银行明细）
export async function getBankTransactions(params: { account_id: number; start?: string; end?: string }) {
  return request('', { params: { action: 'getBankTransactions', ...params } });
}
export async function createBankTransaction(data: any) {
  return request('', { method: 'POST', params: { action: 'createBankTransaction' }, data });
}
export async function deleteBankTransaction(id: number) {
  return request('', { method: 'POST', params: { action: 'deleteBankTransaction' }, data: { id } });
}
export async function confirmBankImport(data: { account_id: number; bank_code: string; rows: any[] }) {
  return request('', { method: 'POST', params: { action: 'confirmBankImport' }, data });
}
export async function syncWecomBills(data: { days?: number; begin?: string; end?: string }) {
  return request('', { method: 'POST', params: { action: 'syncWecomBills' }, data });
}

// Opportunity Files
export async function getOpportunityFiles(opportunity_id: number, file_type?: string) {
  return request('', { params: { action: 'getOpportunityFiles', opportunity_id, file_type } });
}
export async function deleteOpportunityFile(id: number) {
  return request('', { method: 'POST', params: { action: 'deleteOpportunityFile' }, data: { id } });
}

// Opportunity Payments
export async function getOpportunityPayments(opportunity_id: number) {
  return request('', { params: { action: 'getOpportunityPayments', opportunity_id } });
}
export async function createOpportunityPayment(data: Partial<API.OpportunityPayment>) {
  return request('', { method: 'POST', params: { action: 'createOpportunityPayment' }, data });
}
export async function updateOpportunityPayment(data: Partial<API.OpportunityPayment> & { id: number }) {
  return request('', { method: 'POST', params: { action: 'updateOpportunityPayment' }, data });
}
export async function deleteOpportunityPayment(id: number) {
  return request('', { method: 'POST', params: { action: 'deleteOpportunityPayment' }, data: { id } });
}

// 内部财务：客户收款确认
export async function confirmOpportunityPayment(data: { id: number; actual_amount?: number; confirmation_notes?: string }) {
  return request('', { method: 'POST', params: { action: 'confirmOpportunityPayment' }, data });
}
export async function revokeOpportunityPayment(data: { id: number; reason: string }) {
  return request('', { method: 'POST', params: { action: 'revokeOpportunityPayment' }, data });
}
export async function getPendingPaymentsForFinance(params?: { status?: 'pending' | 'confirmed' | 'all' }) {
  return request('', { params: { action: 'getPendingPaymentsForFinance', ...(params || {}) } });
}

// 内部财务：尾款追踪
export async function getTailPayments(params?: { status?: 'pending' | 'overdue' | 'settled' | 'all' }) {
  return request('', { params: { action: 'getTailPayments', ...(params || {}) } });
}
export async function remindTailPayment(id: number) {
  return request('', { method: 'POST', params: { action: 'remindTailPayment' }, data: { id } });
}

// 内部财务：供应商管理
export async function getVendors(params?: any) {
  return request('', { params: { action: 'getVendors', ...(params || {}) } });
}
export async function getVendor(id: number) {
  return request('', { params: { action: 'getVendor', id } });
}
export async function saveVendor(data: any) {
  return request('', {
    method: 'POST',
    params: { action: data.id ? 'updateVendor' : 'createVendor' },
    data,
  });
}
export async function deleteVendor(id: number) {
  return request('', { method: 'POST', params: { action: 'deleteVendor' }, data: { id } });
}
export async function getProductVendors(product_id: number) {
  return request('', { params: { action: 'getProductVendors', product_id } });
}
export async function getVendorProducts(vendor_id: number) {
  return request('', { params: { action: 'getVendorProducts', vendor_id } });
}
export async function linkProductVendor(data: { product_id: number; vendor_id: number; default_cost?: number; notes?: string }) {
  return request('', { method: 'POST', params: { action: 'linkProductVendor' }, data });
}
export async function unlinkProductVendor(id: number) {
  return request('', { method: 'POST', params: { action: 'unlinkProductVendor' }, data: { id } });
}

// 内部财务：任务成本登记
export async function getTaskCosts(task_id: number) {
  return request('', { params: { action: 'getTaskCosts', task_id } });
}
export async function submitTaskCosts(data: {
  task_id: number;
  items: Array<{
    vendor_id?: number;
    product_id?: number;
    amount: number;
    currency?: string;
    proof_files?: any[];
    notes?: string;
  }>;
}) {
  return request('', { method: 'POST', params: { action: 'submitTaskCosts' }, data });
}
export async function cancelTaskCost(data: { id: number; reason: string }) {
  return request('', { method: 'POST', params: { action: 'cancelTaskCost' }, data });
}
export async function deleteTaskCost(id: number) {
  return request('', { method: 'POST', params: { action: 'deleteTaskCost' }, data: { id } });
}

// Google Translate 批量翻译（命中本地缓存即返回，否则调 Google API 并缓存）
export async function translateBatch(target_lang: 'en' | 'id' | 'zh', texts: string[]) {
  return request<{ success: boolean; data: Record<string, string>; warning?: string }>(
    '',
    { method: 'POST', params: { action: 'translateBatch' }, data: { target_lang, texts } },
  );
}

// 内部财务：供应商结算
export async function getVendorSettlementSummary() {
  return request('', { params: { action: 'getVendorSettlementSummary' } });
}
export async function getVendorPendingCosts(params: { vendor_id: number; currency?: string }) {
  return request('', { params: { action: 'getVendorPendingCosts', ...params } });
}
export async function createVendorSettlement(data: {
  vendor_id: number;
  cost_ids: number[];
  notes?: string;
}) {
  return request<{
    success: boolean;
    batch_id?: number;
    batch_no?: string;
    total?: number;
    count?: number;
    errorMessage?: string;
  }>('', { method: 'POST', params: { action: 'createVendorSettlement' }, data });
}
export async function voidVendorSettlement(batch_id: number) {
  return request<{ success: boolean; errorMessage?: string }>('', {
    method: 'POST',
    params: { action: 'voidVendorSettlement' },
    data: { batch_id },
  });
}
export async function getVendorSettlements(params?: {
  status?: 'pending_proof' | 'settled' | 'all';
  vendor_id?: number;
}) {
  return request('', { params: { action: 'getVendorSettlements', ...(params || {}) } });
}
export async function getSettlementDetails(batch_id: number) {
  return request('', { params: { action: 'getSettlementDetails', batch_id } });
}

// 内部财务：提成发放
export async function getCommissions(params?: { status?: 'pending_release' | 'released' | 'all' }) {
  return request('', { params: { action: 'getCommissions', ...(params || {}) } });
}
export async function getOpportunityProfit(opportunity_id: number) {
  return request('', { params: { action: 'getOpportunityProfit', opportunity_id } });
}
export async function releaseCommission(data: { id: number; notes?: string }) {
  return request('', { method: 'POST', params: { action: 'releaseCommission' }, data });
}
export async function adjustCommission(data: {
  id: number;
  channel_cost?: number;
  commission_rate?: number;
  notes?: string;
}) {
  return request('', { method: 'POST', params: { action: 'adjustCommission' }, data });
}

// 销售提成：批次化结算
export async function createCommissionSettlement(data: { item_ids: number[]; notes?: string }) {
  return request<{
    success: boolean;
    batch_id?: number;
    batch_no?: string;
    total?: number;
    count?: number;
    errorMessage?: string;
  }>('', { method: 'POST', params: { action: 'createCommissionSettlement' }, data });
}
export async function voidCommissionSettlement(batch_id: number) {
  return request<{ success: boolean; errorMessage?: string }>('', {
    method: 'POST',
    params: { action: 'voidCommissionSettlement' },
    data: { batch_id },
  });
}
export async function getCommissionSettlements(params?: {
  status?: 'pending_proof' | 'settled' | 'all';
  owner_name?: string;
}) {
  return request('', { params: { action: 'getCommissionSettlements', ...(params || {}) } });
}
export async function getCommissionSettlementDetail(batch_id: number) {
  return request('', {
    params: { action: 'getCommissionSettlementDetail', batch_id },
  });
}

// 内部财务：执行人员绩效提成
export async function getExecutorCommissions(params?: {
  status?: 'pending_release' | 'released' | 'all';
  executor_id?: number;
}) {
  return request('', { params: { action: 'getExecutorCommissions', ...(params || {}) } });
}
export async function releaseExecutorCommission(data: { id: number; notes?: string }) {
  return request('', { method: 'POST', params: { action: 'releaseExecutorCommission' }, data });
}

// 执行绩效：批次化结算
export async function createExecutorCommissionSettlement(data: { item_ids: number[]; notes?: string }) {
  return request<{
    success: boolean;
    batch_id?: number;
    batch_no?: string;
    total?: number;
    count?: number;
    errorMessage?: string;
  }>('', { method: 'POST', params: { action: 'createExecutorCommissionSettlement' }, data });
}
export async function voidExecutorCommissionSettlement(batch_id: number) {
  return request<{ success: boolean; errorMessage?: string }>('', {
    method: 'POST',
    params: { action: 'voidExecutorCommissionSettlement' },
    data: { batch_id },
  });
}
export async function getExecutorCommissionSettlements(params?: {
  status?: 'pending_proof' | 'settled' | 'all';
  executor_id?: number;
}) {
  return request('', { params: { action: 'getExecutorCommissionSettlements', ...(params || {}) } });
}
export async function getExecutorCommissionSettlementDetail(batch_id: number) {
  return request('', {
    params: { action: 'getExecutorCommissionSettlementDetail', batch_id },
  });
}

// 渠道佣金 / 结算
export async function getChannelCommissions(params?: {
  status?: 'pending_release' | 'released' | 'all';
  channel_id?: number;
}) {
  return request('', { params: { action: 'getChannelCommissions', ...(params || {}) } });
}
export async function createChannelSettlement(data: { item_ids: number[]; notes?: string }) {
  return request<{
    success: boolean;
    batch_id?: number;
    batch_no?: string;
    total?: number;
    count?: number;
    errorMessage?: string;
  }>('', { method: 'POST', params: { action: 'createChannelSettlement' }, data });
}
export async function voidChannelSettlement(batch_id: number) {
  return request<{ success: boolean; errorMessage?: string }>('', {
    method: 'POST',
    params: { action: 'voidChannelSettlement' },
    data: { batch_id },
  });
}
export async function getChannelSettlements(params?: {
  status?: 'pending_proof' | 'settled' | 'all';
  channel_id?: number;
}) {
  return request('', { params: { action: 'getChannelSettlements', ...(params || {}) } });
}
export async function getChannelSettlementDetail(batch_id: number) {
  return request('', { params: { action: 'getChannelSettlementDetail', batch_id } });
}

// 经营分析
export async function getAnalytics(params: { start: string; end: string }) {
  return request<{ success: boolean; data: any; errorMessage?: string }>('', {
    params: { action: 'getAnalytics', ...params },
  });
}

// 邮件收件箱
export async function syncMailbox() {
  return request<{ success: boolean; summary?: any; errorMessage?: string }>('', {
    method: 'POST',
    params: { action: 'syncMailbox' },
  });
}
export async function getMailboxMessages(params?: { status?: 'pending' | 'done' | 'all' }) {
  return request<{ success: boolean; data: any[] }>('', {
    params: { action: 'getMailboxMessages', ...(params || {}) },
  });
}
export async function updateMailboxAttachment(data: {
  id: number;
  passport_number?: string;
  permit_number?: string;
  stay_expiry?: string;
  kind?: string;
}) {
  return request<{ success: boolean; matched_customer_id: number; matched_opportunity_id: number }>('', {
    method: 'POST',
    params: { action: 'updateMailboxAttachment' },
    data,
  });
}
export async function linkMailboxAttachment(data: { id: number; opportunity_id: number; file_type?: string }) {
  return request<{ success: boolean; file_id?: number; errorMessage?: string }>('', {
    method: 'POST',
    params: { action: 'linkMailboxAttachment' },
    data,
  });
}
export async function ignoreMailboxAttachment(id: number) {
  return request<{ success: boolean }>('', {
    method: 'POST',
    params: { action: 'ignoreMailboxAttachment' },
    data: { id },
  });
}
export async function getItkExpiryReminders() {
  return request<{ success: boolean; data: any[] }>('', { params: { action: 'getItkExpiryReminders' } });
}
export async function markItkExpiryHandled(id: number, handled = true) {
  return request<{ success: boolean }>('', {
    method: 'POST',
    params: { action: 'markItkExpiryHandled' },
    data: { id, handled },
  });
}

// 内部财务：发票申请
export async function getInvoiceRequests(params?: { status?: 'pending' | 'issued' | 'all' }) {
  return request('', { params: { action: 'getInvoiceRequests', ...(params || {}) } });
}
export async function issueInvoice(data: { id: number; files: any[]; notes?: string }) {
  return request('', { method: 'POST', params: { action: 'issueInvoice' }, data });
}
export async function voidInvoice(data: { id: number; reason: string; keep_request?: boolean }) {
  return request('', { method: 'POST', params: { action: 'voidInvoice' }, data });
}

// 商机跟进记录
export async function getOpportunityFollowups(opportunity_id: number) {
  return request('', { params: { action: 'getOpportunityFollowups', opportunity_id } });
}
export async function addOpportunityFollowup(data: { opportunity_id: number; content: string }) {
  return request('', { method: 'POST', params: { action: 'addOpportunityFollowup' }, data });
}
export async function deleteOpportunityFollowup(id: number) {
  return request('', { method: 'POST', params: { action: 'deleteOpportunityFollowup' }, data: { id } });
}

// Opportunity Documents
export async function getOpportunityDocuments(opportunity_id: number) {
  return request('', { params: { action: 'getOpportunityDocuments', opportunity_id } });
}
export async function saveOpportunityDocument(data: Partial<API.OpportunityDocument>) {
  return request('', { method: 'POST', params: { action: 'saveOpportunityDocument' }, data });
}
export async function deleteOpportunityDocument(id: number) {
  return request('', { method: 'POST', params: { action: 'deleteOpportunityDocument' }, data: { id } });
}
export async function updateProductDocuments(data: { id: number; required_documents: string }) {
  return request('', { method: 'POST', params: { action: 'updateProductDocuments' }, data });
}

// Document Schema (PT 公司注册等结构化表单)
export async function getDocSchema(code: string) {
  return request('', { params: { action: 'getDocSchema', code } });
}
// KBLI 字典
export async function getKbliEntry(code: string) {
  return request('', { params: { action: 'getKbliEntry', code } });
}
export async function searchKbli(q: string) {
  return request('', { params: { action: 'searchKbli', q } });
}
export async function getOpportunityFormData(opportunity_id: number, quotation_item_id: number, unit_key: string = '') {
  return request('', { params: { action: 'getOpportunityFormData', opportunity_id, quotation_item_id, unit_key } });
}
export async function saveOpportunityFormData(data: {
  opportunity_id: number;
  quotation_item_id: number;
  unit_key?: string;
  schema_code: string;
  schema_version?: string;
  data: any;
}) {
  return request('', { method: 'POST', params: { action: 'saveOpportunityFormData' }, data });
}
// Portal token-based 表单读写（客户端用）
export async function portalGetFormData(params: { token: string; password: string; quotation_item_id: number; unit_key?: string }) {
  return request('', { params: { action: 'portalGetFormData', ...params } });
}
export async function portalSaveFormData(data: {
  token: string;
  password: string;
  quotation_item_id: number;
  unit_key?: string;
  schema_code: string;
  schema_version?: string;
  data: any;
}) {
  return request('', { method: 'POST', params: { action: 'portalSaveFormData' }, data });
}

// Customer Sources
export async function getCustomerSources() {
  return request('', { params: { action: 'getCustomerSources' } });
}
export async function saveCustomerSource(data: any) {
  return request('', { method: 'POST', params: { action: 'saveCustomerSource' }, data });
}
export async function deleteCustomerSource(id: number) {
  return request('', { method: 'POST', params: { action: 'deleteCustomerSource' }, data: { id } });
}

// Channels
export async function getChannels(params?: any) {
  return request('', { params: { action: 'getChannels', ...params } });
}
export async function saveChannel(data: Partial<API.Channel>) {
  return request('', { method: 'POST', params: { action: data.id ? 'updateChannel' : 'createChannel' }, data });
}
export async function deleteChannel(id: number) {
  return request('', { method: 'POST', params: { action: 'deleteChannel' }, data: { id } });
}
export async function getChannelCustomers(channel_id: number) {
  return request('', { params: { action: 'getChannelCustomers', channel_id } });
}

// Users
export async function getUsers(params?: any) {
  return request('', { params: { action: 'getUsers', ...params } });
}
export async function saveUser(data: any) {
  return request('', { method: 'POST', params: { action: data.id ? 'updateUser' : 'createUser' }, data });
}
export async function deleteUser(id: number) {
  return request('', { method: 'POST', params: { action: 'deleteUser' }, data: { id } });
}
export async function resetUserPassword(data: { id: number; password: string }) {
  return request('', { method: 'POST', params: { action: 'resetPassword' }, data });
}

// Delivery Tasks (legacy + new workflow)
export async function getDeliveryTasks(params?: any) {
  return request('', { params: { action: 'getDeliveryTasks', ...params } });
}
export async function createDeliveryTasks(data: any) {
  return request('', { method: 'POST', params: { action: 'createDeliveryTasks' }, data });
}
export async function updateDeliveryTask(data: any) {
  return request('', { method: 'POST', params: { action: 'updateDeliveryTask' }, data });
}
export async function deleteDeliveryTask(id: number) {
  return request('', { method: 'POST', params: { action: 'deleteDeliveryTask' }, data: { id } });
}

// Delivery Workflow (new)
export async function updateProductDeliverySteps(data: { id: number; delivery_steps: any }) {
  return request('', { method: 'POST', params: { action: 'updateProductDeliverySteps' }, data });
}
export async function confirmStartDelivery(opportunity_id: number) {
  return request('', { method: 'POST', params: { action: 'confirmStartDelivery' }, data: { opportunity_id } });
}
export async function revertOpportunityToDeveloping(id: number, reason?: string) {
  return request('', { method: 'POST', params: { action: 'revertOpportunityToDeveloping' }, data: { id, reason } });
}
export async function markOpportunityLost(id: number, reason: string) {
  return request('', { method: 'POST', params: { action: 'markOpportunityLost' }, data: { id, reason } });
}
export async function getDispatchTasks(params?: any) {
  return request('', { params: { action: 'getDispatchTasks', ...params } });
}

// ==================== 节假日 ====================
export async function getHolidays(year: number) {
  return request('', { params: { action: 'getHolidays', year } });
}

// ==================== 工作计划 ====================
export async function getWorkPlans(params: { plan_date: string; user_id?: number }) {
  return request('', { params: { action: 'getWorkPlans', ...params } });
}
export async function getTeamWorkPlans(plan_date: string) {
  return request('', { params: { action: 'getTeamWorkPlans', plan_date } });
}
export async function saveWorkPlan(data: {
  id?: number;
  title: string;
  plan_date: string;
  quadrant: number;
  opportunity_id?: number;
  customer_id?: number;
  remark?: string;
}) {
  return request('', { method: 'POST', params: { action: 'saveWorkPlan' }, data });
}
export async function deleteWorkPlan(id: number) {
  return request('', { method: 'POST', params: { action: 'deleteWorkPlan' }, data: { id } });
}
export async function toggleWorkPlanDone(id: number, status: 'pending' | 'done') {
  return request('', { method: 'POST', params: { action: 'toggleWorkPlanDone' }, data: { id, status } });
}
export async function incrementWorkPlanPomodoro(id: number) {
  return request('', { method: 'POST', params: { action: 'incrementWorkPlanPomodoro' }, data: { id } });
}
export async function assignWorkPlan(data: {
  user_ids: number[];
  title: string;
  plan_date: string;
  quadrant: number;
  opportunity_id?: number;
  customer_id?: number;
  remark?: string;
  images?: string[];
}) {
  return request('', { method: 'POST', params: { action: 'assignWorkPlan' }, data });
}
export async function getAssignedWorkPlans() {
  return request('', { params: { action: 'getAssignedWorkPlans' } });
}
export async function getMyDeliveryTasks(params?: any) {
  return request('', { params: { action: 'getMyDeliveryTasks', ...params } });
}
export async function getDeliveryTaskDetail(id: number) {
  return request('', { params: { action: 'getDeliveryTaskDetail', id } });
}
export async function assignDeliveryTask(data: { id: number; assigned_to: number; due_date?: string; priority?: string }) {
  return request('', { method: 'POST', params: { action: 'assignDeliveryTask' }, data });
}
export async function startDeliveryTask(id: number) {
  return request('', { method: 'POST', params: { action: 'startDeliveryTask' }, data: { id } });
}
export async function updateDeliveryStep(data: { id: number; index: number; status: string; notes?: string }) {
  return request('', { method: 'POST', params: { action: 'updateDeliveryStep' }, data });
}
export async function deleteDeliveryFile(data: { id: number; file_id: string }) {
  return request('', { method: 'POST', params: { action: 'deleteDeliveryFile' }, data });
}
export async function completeDeliveryTask(id: number) {
  return request('', { method: 'POST', params: { action: 'completeDeliveryTask' }, data: { id } });
}
export async function rejectDeliveryTask(data: { id: number; reason: string }) {
  return request('', { method: 'POST', params: { action: 'rejectDeliveryTask' }, data });
}
export async function submitDailyReport(data: { id: number; report_date?: string; content: string }) {
  return request('', { method: 'POST', params: { action: 'submitDailyReport' }, data });
}
export async function deleteDailyReport(data: { id: number; report_id: string }) {
  return request('', { method: 'POST', params: { action: 'deleteDailyReport' }, data });
}
export async function getTeamMembers(team: string) {
  return request('', { params: { action: 'getTeamMembers', team } });
}

// Opportunity Stage
export async function updateOpportunityStage(data: { id: number; stage: string }) {
  return request('', { method: 'POST', params: { action: 'updateOpportunityStage' }, data });
}

// Sales Teams
export async function getSalesTeams() {
  return request('', { params: { action: 'getSalesTeams' } });
}
export async function saveSalesTeam(data: any) {
  return request('', { method: 'POST', params: { action: data.id ? 'updateSalesTeam' : 'createSalesTeam' }, data });
}
export async function deleteSalesTeam(id: number) {
  return request('', { method: 'POST', params: { action: 'deleteSalesTeam' }, data: { id } });
}

// Role Permissions
export async function getRolePermissions() {
  return request('', { params: { action: 'getRolePermissions' } });
}
export async function saveRolePermissions(data: { role: string; modules: string[] }) {
  return request('', { method: 'POST', params: { action: 'saveRolePermissions' }, data });
}

// Category Collection Mode
export async function getCategoryCollectionModes() {
  return request<{ success: boolean; data: Record<string, string> }>('', {
    params: { action: 'getCategoryCollectionModes' },
  });
}
export async function saveCategoryCollectionModes(modes: Record<string, string>) {
  return request('', { method: 'POST', params: { action: 'saveCategoryCollectionModes' }, data: { modes } });
}

// Category → 执行团队 mapping
export async function getCategoryTeamMap() {
  return request<{ success: boolean; data: Record<string, string> }>('', {
    params: { action: 'getCategoryTeamMap' },
  });
}
export async function saveCategoryTeamMap(map: Record<string, string>) {
  return request('', { method: 'POST', params: { action: 'saveCategoryTeamMap' }, data: { map } });
}

// System Settings
export async function getSystemSettings() {
  return request('', { params: { action: 'getSystemSettings' } });
}
export async function saveSystemSettings(settings: { setting_key: string; setting_value: string }[]) {
  return request('', { method: 'POST', params: { action: 'saveSystemSettings' }, data: { settings } });
}

// System Logs
export async function getLoginLogs(params?: any) {
  return request('', { params: { action: 'getLoginLogs', ...params } });
}
export async function getOperationLogs(params?: any) {
  return request('', { params: { action: 'getOperationLogs', ...params } });
}
export async function getNotificationLogs(params?: any) {
  return request('', { params: { action: 'getNotificationLogs', ...params } });
}

// Notifications (站内信)
export interface NotificationItem {
  id: number;
  type: string;
  title: string;
  content: string;
  link_url: string;
  ref_type: string;
  ref_id: number;
  is_read: number;
  created_at: string;
  template_key?: string;
  template_params?: string; // JSON string
}
export async function getNotifications(params?: { limit?: number; unread?: 0 | 1 }) {
  return request<{ success: boolean; data: NotificationItem[]; unreadCount: number }>('', {
    params: { action: 'getNotifications', ...(params || {}) },
  });
}
export async function getUnreadNotificationCount() {
  return request<{ success: boolean; count: number }>('', {
    params: { action: 'getUnreadNotificationCount' },
  });
}
export async function markNotificationRead(id: number) {
  return request('', { method: 'POST', params: { action: 'markNotificationRead' }, data: { id } });
}
export async function markAllNotificationsRead() {
  return request('', { method: 'POST', params: { action: 'markAllNotificationsRead' } });
}
export async function testWecomSend() {
  return request<{ success: boolean; message?: string; errorMessage?: string }>('', {
    method: 'POST',
    params: { action: 'testWecomSend' },
  });
}
export async function getWecomUsers(refresh?: boolean) {
  return request<{ success: boolean; data: { userid: string; name: string }[]; cached_at?: number; from_cache?: boolean; errorMessage?: string }>('', {
    params: { action: 'getWecomUsers', ...(refresh ? { refresh: 1 } : {}) },
  });
}
export async function recomputeSuspensions() {
  return request<{
    success: boolean;
    summary: { suspended: number; released: number; checked_opps: number };
    errorMessage?: string;
  }>('', { method: 'POST', params: { action: 'recomputeSuspensions' } });
}
export async function unsuspendDeliveryTask(id: number) {
  return request<{ success: boolean; errorMessage?: string }>('', {
    method: 'POST',
    params: { action: 'unsuspendDeliveryTask' },
    data: { id },
  });
}
export async function bulkImportWecomUsers() {
  return request<{
    success: boolean;
    created: any[];
    linked: any[];
    skipped: any[];
    summary: { total_in_cache: number; created: number; linked: number; skipped: number };
    errorMessage?: string;
  }>('', { method: 'POST', params: { action: 'bulkImportWecomUsers' } });
}
