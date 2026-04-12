import { history } from '@umijs/max';
import type { RequestConfig, RunTimeLayoutConfig } from '@umijs/max';
import { message } from 'antd';

// Get current user info
async function fetchUserInfo(): Promise<API.CurrentUser | undefined> {
  try {
    const token = localStorage.getItem('token');
    if (!token) return undefined;
    const res = await fetch('/api/handler.php?action=currentUser', {
      headers: { Authorization: `Bearer ${token}` },
    });
    const data = await res.json();
    if (data.success) return data.data;
    return undefined;
  } catch {
    return undefined;
  }
}

export async function getInitialState(): Promise<{
  currentUser?: API.CurrentUser;
}> {
  const { location } = history;
  if (location.pathname !== '/user/login') {
    const currentUser = await fetchUserInfo();
    if (!currentUser) {
      history.push('/user/login');
      return {};
    }
    return { currentUser };
  }
  return {};
}

export const layout: RunTimeLayoutConfig = ({ initialState }) => {
  return {
    title: '斑兔企服工作台',
    logo: '/logo.svg',
    menu: {
      locale: true,
    },
    avatarProps: {
      title: initialState?.currentUser?.name || 'User',
      render: (_, dom) => dom,
    },
    onPageChange: () => {
      const { location } = history;
      if (!initialState?.currentUser && location.pathname !== '/user/login') {
        history.push('/user/login');
      }
    },
    logout: () => {
      localStorage.removeItem('token');
      history.push('/user/login');
    },
  };
};

export const request: RequestConfig = {
  baseURL: '/api/handler.php',
  timeout: 10000,
  requestInterceptors: [
    (config: any) => {
      const token = localStorage.getItem('token');
      if (token) {
        config.headers = { ...config.headers, Authorization: `Bearer ${token}` };
      }
      return config;
    },
  ],
  responseInterceptors: [
    (response: any) => {
      const { data } = response;
      if (data?.code === 401) {
        localStorage.removeItem('token');
        history.push('/user/login');
        message.error('登录已过期，请重新登录');
      }
      return response;
    },
  ],
};
