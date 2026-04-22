export default function access(initialState: { currentUser?: API.CurrentUser } | undefined) {
  const { currentUser } = initialState ?? {};
  const modules = currentUser?.modules || [];
  const isAdmin = currentUser?.role === 'admin';

  return {
    canAccessDashboard: isAdmin || modules.includes('dashboard'),
    canAccessCustomers: isAdmin || modules.includes('customers'),
    // 客户资料库：独立模块（中台/交付组需要看已交付资料但不应看客户管理）
    canAccessCustomerLibrary:
      isAdmin ||
      modules.includes('customer_library') ||
      modules.includes('customers') ||
      currentUser?.role === 'dispatcher' ||
      currentUser?.role === 'visa_team' ||
      currentUser?.role === 'legal_team' ||
      currentUser?.role === 'tax_team',
    canAccessOpportunities: isAdmin || modules.includes('opportunities'),
    // Old key kept for backward compat (not used in routes)
    canAccessDelivery: isAdmin || modules.includes('delivery'),
    // 中控管理（中台负责人）
    canAccessDispatch: isAdmin || modules.includes('dispatch'),
    // 交付执行（签证/法务/财税等组成员，以及中控也要能进去编辑任务资料）
    canAccessDeliveryExec: isAdmin || modules.includes('delivery_exec') || currentUser?.role === 'dispatcher',
    canAccessPricing: isAdmin || modules.includes('pricing'),
    canAccessChannels: isAdmin || modules.includes('channels'),
    canAccessSettings: isAdmin || modules.includes('settings'),
    // 内部财务管理：收款确认 / 尾款追踪 / 供应商结算
    canAccessFinance: isAdmin || modules.includes('finance') || currentUser?.role === 'finance_team',
    // 供应商管理（独立模块）
    canAccessVendors: isAdmin || modules.includes('vendors') || currentUser?.role === 'finance_team',
    // 执行绩效管理：admin + finance 全视角；交付执行类角色看自己
    canAccessExecutorCommission:
      isAdmin ||
      modules.includes('finance') ||
      currentUser?.role === 'finance_team' ||
      currentUser?.role === 'visa_team' ||
      currentUser?.role === 'legal_team' ||
      currentUser?.role === 'tax_team' ||
      currentUser?.role === 'dispatcher',
    // 经营分析：admin / 有 analytics 模块 / 销售经理 / 财务
    canAccessAnalytics:
      isAdmin ||
      modules.includes('analytics') ||
      currentUser?.role === 'sales_manager' ||
      currentUser?.role === 'finance_team',
    // 邮件收件箱：admin / 中台 / 签证组
    canAccessMailbox:
      isAdmin ||
      modules.includes('mailbox') ||
      currentUser?.role === 'dispatcher' ||
      currentUser?.role === 'visa_team',
  };
}
