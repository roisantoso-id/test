import { history, getLocale, setLocale } from '@umijs/max';
import type { RequestConfig, RunTimeLayoutConfig } from '@umijs/max';
import { message, Dropdown, Space, Avatar } from 'antd';
import {
  GlobalOutlined,
  LogoutOutlined,
  UserOutlined,
} from '@ant-design/icons';
import { API_BASE_URL } from '@/services/config';
import React from 'react';

// Get current user info
async function fetchUserInfo(): Promise<API.CurrentUser | undefined> {
  try {
    const token = localStorage.getItem('token');
    if (!token) return undefined;
    const res = await fetch(`${API_BASE_URL}?action=currentUser`, {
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

// Language switcher component
const SelectLang: React.FC = () => {
  const currentLocale = getLocale();
  const localeMap: Record<string, { label: string; icon: string }> = {
    'zh-CN': { label: '简体中文', icon: '🇨🇳' },
    'en-US': { label: 'English', icon: '🇺🇸' },
    'id-ID': { label: 'Bahasa Indonesia', icon: '🇮🇩' },
  };

  const items = Object.keys(localeMap).map((key) => ({
    key,
    label: (
      <span>
        {localeMap[key].icon} {localeMap[key].label}
      </span>
    ),
  }));

  return (
    <Dropdown
      menu={{
        items,
        selectedKeys: [currentLocale],
        onClick: ({ key }) => setLocale(key, false),
      }}
      placement="bottomRight"
    >
      <span style={{ cursor: 'pointer', padding: '0 12px', fontSize: 16 }}>
        <GlobalOutlined />
      </span>
    </Dropdown>
  );
};

export const layout: RunTimeLayoutConfig = ({ initialState, setInitialState }) => {
  return {
    title: '斑兔企服',
    logo: '/bantu_logo.png',
    layout: 'mix',
    fixedHeader: true,
    splitMenus: false,
    menu: {
      locale: true,
    },
    token: {
      header: {
        colorBgHeader: '#fff',
        heightLayoutHeader: 48,
      },
      sider: {
        colorMenuBackground: '#fff',
      },
    },
    actionsRender: () => [
      <SelectLang key="lang" />,
      <Dropdown
        key="user"
        menu={{
          items: [
            {
              key: 'userinfo',
              icon: <UserOutlined />,
              label: initialState?.currentUser?.name || 'User',
              disabled: true,
            },
            { type: 'divider' },
            {
              key: 'logout',
              icon: <LogoutOutlined />,
              label: '退出登录',
              onClick: () => {
                localStorage.removeItem('token');
                setInitialState({ currentUser: undefined });
                history.push('/user/login');
              },
            },
          ],
        }}
        placement="bottomRight"
      >
        <span style={{ cursor: 'pointer', padding: '0 12px', display: 'flex', alignItems: 'center', gap: 8 }}>
          <Avatar
            size="small"
            style={{ backgroundColor: '#0052D9' }}
            icon={<UserOutlined />}
          />
          <span style={{ fontSize: 14 }}>
            {initialState?.currentUser?.name || 'User'}
          </span>
        </span>
      </Dropdown>,
    ],
    avatarProps: false as any,
    onPageChange: () => {
      const { location } = history;
      if (!initialState?.currentUser && location.pathname !== '/user/login') {
        history.push('/user/login');
      }
    },
  };
};

export const request: RequestConfig = {
  baseURL: API_BASE_URL,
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
