import { defineConfig } from '@umijs/max';

export default defineConfig({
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
      target: 'http://localhost:8080',
      changeOrigin: true,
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
      path: '/',
      redirect: '/dashboard',
    },
    {
      name: 'dashboard',
      icon: 'DashboardOutlined',
      path: '/dashboard',
      component: './Dashboard',
    },
    {
      name: 'customers',
      icon: 'UserOutlined',
      path: '/customers',
      component: './Customers',
    },
    {
      name: 'leads',
      icon: 'TeamOutlined',
      path: '/leads',
      component: './Leads',
    },
    {
      name: 'opportunities',
      icon: 'FundOutlined',
      path: '/opportunities',
      component: './Opportunities',
    },
    {
      name: 'contracts',
      icon: 'FileTextOutlined',
      path: '/contracts',
      component: './Contracts',
    },
    {
      name: 'pricing',
      icon: 'DollarOutlined',
      path: '/pricing',
      component: './Pricing',
    },
  ],
  npmClient: 'npm',
});
