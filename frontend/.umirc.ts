import { defineConfig } from '@umijs/max';

export default defineConfig({
  hash: true,
  antd: {},
  access: {},
  model: {},
  initialState: {},
  request: {},
  layout: {
    title: 'BantuCRM',
    locale: true,
  },
  locale: {
    default: 'zh-CN',
    antd: true,
    title: true,
    baseNavigator: true,
    baseSeparator: '-',
  },
  proxy: {
    '/api': {
      target: 'https://os.bantuqifu.com',
      changeOrigin: true,
      secure: false,
    },
  },
  routes: [
    {
      path: '/user',
      layout: false,
      routes: [
        { path: '/user/login', component: './User/Login' },
      ],
    },
    {
      path: '/customer-portal',
      layout: false,
      component: './CustomerPortal',
    },
    {
      path: '/',
      redirect: '/dashboard',
    },
    {
      name: 'dashboard',
      icon: 'DashboardOutlined',
      path: '/dashboard',
      component: './Dashboard',
      access: 'canAccessDashboard',
    },
    {
      name: 'customers',
      icon: 'UserOutlined',
      path: '/customers',
      access: 'canAccessCustomers',
      routes: [
        { path: '/customers', redirect: '/customers/list' },
        { name: 'list', path: '/customers/list', component: './Customers' },
        { name: 'library', path: '/customers/library', component: './CustomerLibrary' },
      ],
    },
    {
      name: 'opportunities',
      icon: 'FundOutlined',
      path: '/opportunities',
      component: './Opportunities',
      access: 'canAccessOpportunities',
    },
    {
      name: 'dispatch',
      icon: 'DeploymentUnitOutlined',
      path: '/dispatch',
      component: './Dispatch',
      access: 'canAccessDispatch',
    },
    {
      name: 'deliveryExec',
      icon: 'SendOutlined',
      path: '/delivery-exec',
      component: './DeliveryExec',
      access: 'canAccessDeliveryExec',
    },
    {
      name: 'pricing',
      icon: 'DollarOutlined',
      path: '/pricing',
      component: './Pricing',
      access: 'canAccessPricing',
    },
    {
      name: 'channels',
      icon: 'TeamOutlined',
      path: '/channels',
      component: './Channels',
      access: 'canAccessChannels',
    },
    {
      name: 'finance',
      icon: 'AccountBookOutlined',
      path: '/finance',
      access: 'canAccessFinance',
      routes: [
        { path: '/finance', redirect: '/finance/payment-confirm' },
        { name: 'paymentConfirm', path: '/finance/payment-confirm', component: './Finance/PaymentConfirm' },
        { name: 'tailPayment', path: '/finance/tail-payment', component: './Finance/TailPayment' },
        { name: 'invoices', path: '/finance/invoices', component: './Finance/Invoices' },
        { name: 'settlements', path: '/finance/settlements', component: './Finance/Settlements' },
        { name: 'commission', path: '/finance/commission', component: './Finance/Commission' },
        { name: 'executorCommission', path: '/finance/executor-commission', component: './Finance/ExecutorCommission', access: 'canAccessExecutorCommission' },
      ],
    },
    {
      name: 'vendors',
      icon: 'ShopOutlined',
      path: '/vendors',
      component: './Finance/Vendors',
      access: 'canAccessVendors',
    },
    {
      name: 'settings',
      icon: 'SettingOutlined',
      path: '/settings',
      component: './Settings',
      access: 'canAccessSettings',
    },
  ],
  npmClient: 'npm',
});
