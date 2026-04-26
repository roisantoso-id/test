import { history, getLocale, setLocale } from '@umijs/max';
import type { RequestConfig, RunTimeLayoutConfig } from '@umijs/max';
import { message, Dropdown, Avatar, Modal, Form, Input, Tag } from 'antd';
import {
  GlobalOutlined,
  LogoutOutlined,
  UserOutlined,
  LockOutlined,
  TeamOutlined,
  CrownOutlined,
} from '@ant-design/icons';
import { API_BASE_URL } from '@/services/config';
import { changeOwnPassword } from '@/services/api';
import { firstAccessiblePath } from '@/utils/firstAccessiblePath';
import NotificationBell from '@/components/NotificationBell';
import React, { useState } from 'react';

const roleLabels: Record<string, { label: string; color: string }> = {
  admin: { label: '管理员', color: 'red' },
  sales_manager: { label: '销售经理', color: 'blue' },
  sales: { label: '销售', color: 'cyan' },
  dispatcher: { label: '中台负责人', color: 'purple' },
  visa_team: { label: '签证组', color: 'orange' },
  legal_team: { label: '法务组', color: 'geekblue' },
  tax_team: { label: '财税组', color: 'green' },
  finance_team: { label: '内部财务组', color: 'gold' },
};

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
  if (location.pathname !== '/user/login' && !location.pathname.startsWith('/customer-portal') && !location.pathname.startsWith('/supplier-portal')) {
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

// Change Password Modal component
const ChangePasswordModal: React.FC<{ open: boolean; onClose: () => void }> = ({ open, onClose }) => {
  const [form] = Form.useForm();
  const [loading, setLoading] = useState(false);

  const handleOk = async () => {
    try {
      const values = await form.validateFields();
      setLoading(true);
      const res = await changeOwnPassword({
        old_password: values.oldPassword,
        new_password: values.newPassword,
      });
      if (res.success) {
        message.success('密码修改成功');
        form.resetFields();
        onClose();
      } else {
        message.error(res.errorMessage || '修改失败');
      }
    } catch (e: any) {
      if (e?.errorFields) return; // form validation error
      message.error('修改失败');
    } finally {
      setLoading(false);
    }
  };

  return (
    <Modal
      title="修改密码"
      open={open}
      onOk={handleOk}
      onCancel={() => { form.resetFields(); onClose(); }}
      confirmLoading={loading}
      destroyOnClose
      width={400}
    >
      <Form form={form} layout="vertical" style={{ marginTop: 16 }}>
        <Form.Item name="oldPassword" label="当前密码" rules={[{ required: true, message: '请输入当前密码' }]}>
          <Input.Password prefix={<LockOutlined />} placeholder="输入当前密码" />
        </Form.Item>
        <Form.Item name="newPassword" label="新密码" rules={[{ required: true, min: 6, message: '新密码至少6位' }]}>
          <Input.Password prefix={<LockOutlined />} placeholder="输入新密码（至少6位）" />
        </Form.Item>
        <Form.Item
          name="confirmPassword"
          label="确认新密码"
          dependencies={['newPassword']}
          rules={[
            { required: true, message: '请确认新密码' },
            ({ getFieldValue }) => ({
              validator(_, value) {
                if (!value || getFieldValue('newPassword') === value) return Promise.resolve();
                return Promise.reject(new Error('两次密码输入不一致'));
              },
            }),
          ]}
        >
          <Input.Password prefix={<LockOutlined />} placeholder="再次输入新密码" />
        </Form.Item>
      </Form>
    </Modal>
  );
};

// User dropdown with profile info
const UserDropdown: React.FC<{
  currentUser?: API.CurrentUser;
  onLogout: () => void;
}> = ({ currentUser, onLogout }) => {
  const [pwdModalOpen, setPwdModalOpen] = useState(false);

  const role = currentUser?.role || '';
  const roleInfo = roleLabels[role] || { label: role, color: 'default' };
  const showTeam = ['sales', 'sales_manager'].includes(role);

  const items: any[] = [
    {
      key: 'profile',
      disabled: true,
      label: (
        <div style={{ padding: '4px 0', minWidth: 180 }}>
          <div style={{ fontWeight: 600, fontSize: 14, marginBottom: 6 }}>
            <UserOutlined style={{ marginRight: 6 }} />
            {currentUser?.name || 'User'}
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginBottom: showTeam ? 4 : 0 }}>
            <span style={{ color: '#999', fontSize: 12 }}>角色：</span>
            <Tag color={roleInfo.color} style={{ margin: 0, fontSize: 12 }}>{roleInfo.label}</Tag>
          </div>
          {showTeam && (
            <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
              <span style={{ color: '#999', fontSize: 12 }}>分组：</span>
              {currentUser?.team_name ? (
                <Tag icon={<TeamOutlined />} color="purple" style={{ margin: 0, fontSize: 12 }}>{currentUser.team_name}</Tag>
              ) : (
                <span style={{ color: '#ccc', fontSize: 12 }}>未分组</span>
              )}
            </div>
          )}
        </div>
      ),
    },
    { type: 'divider' },
    {
      key: 'changePwd',
      icon: <LockOutlined />,
      label: '修改密码',
      onClick: () => setPwdModalOpen(true),
    },
    {
      key: 'logout',
      icon: <LogoutOutlined />,
      label: '退出登录',
      danger: true,
      onClick: onLogout,
    },
  ];

  return (
    <>
      <Dropdown menu={{ items }} placement="bottomRight" trigger={['click']}>
        <span style={{ cursor: 'pointer', padding: '0 12px', display: 'flex', alignItems: 'center', gap: 8 }}>
          <Avatar
            size="small"
            style={{ backgroundColor: '#0052D9' }}
            icon={<UserOutlined />}
          />
          <span style={{ fontSize: 14 }}>
            {currentUser?.name || 'User'}
          </span>
        </span>
      </Dropdown>
      <ChangePasswordModal open={pwdModalOpen} onClose={() => setPwdModalOpen(false)} />
    </>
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
      <NotificationBell key="notifications" />,
      <UserDropdown
        key="user"
        currentUser={initialState?.currentUser}
        onLogout={() => {
          localStorage.removeItem('token');
          setInitialState({ currentUser: undefined });
          history.push('/user/login');
        }}
      />,
    ],
    avatarProps: false as any,
    onPageChange: () => {
      const { location } = history;
      if (!initialState?.currentUser && location.pathname !== '/user/login' && !location.pathname.startsWith('/customer-portal') && !location.pathname.startsWith('/supplier-portal')) {
        history.push('/user/login');
        return;
      }
      // 已登录但落地在 /dashboard 却没有看板权限 → 自动转到第一个有权限的页面
      const u: any = initialState?.currentUser;
      if (u && location.pathname === '/dashboard') {
        const isAdmin = u.role === 'admin';
        const mods: string[] = u.modules || [];
        if (!isAdmin && !mods.includes('dashboard')) {
          const target = firstAccessiblePath(u);
          if (target && target !== '/dashboard') history.replace(target);
        }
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
