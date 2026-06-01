import { history, getLocale, setLocale } from '@umijs/max';
import type { RequestConfig, RunTimeLayoutConfig } from '@umijs/max';
import { message, Dropdown, Avatar, Modal, Form, Input, Tag, Watermark } from 'antd';
import {
  GlobalOutlined,
  LogoutOutlined,
  UserOutlined,
  LockOutlined,
  TeamOutlined,
  CrownOutlined,
} from '@ant-design/icons';
import { API_BASE_URL } from '@/services/config';
import { changeOwnPassword, getServerTime } from '@/services/api';
import { firstAccessiblePath } from '@/utils/firstAccessiblePath';
import NotificationBell from '@/components/NotificationBell';
import WorkPlanButton from '@/components/WorkPlanButton';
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

// 服务器时钟（雅加达 UTC+7）：以服务器返回的 jkt 字符串为锚点，本地 setInterval 推进，5 分钟 resync 一次
// 用 jkt 串而不是 epoch 是为了规避服务器 time() 时区配置异常的可能
const ServerClock: React.FC = () => {
  const [now, setNow] = React.useState<{ date: string; dow: string }>({ date: '', dow: '' });
  // wibAnchorMs = 把 "YYYY-MM-DD HH:MM:SS"(WIB) 当作 UTC 解析得到的 ms，等价于"如果客户端时区是 UTC 的话，此 Date 的 getUTC* 就会返回 WIB 时间"
  const driftRef = React.useRef<number>(0);
  const fmt = React.useCallback((t: number) => {
    const d = new Date(t);
    const pad = (n: number) => String(n).padStart(2, '0');
    const date = `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())} ${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}:${pad(d.getUTCSeconds())}`;
    const loc = (typeof getLocale === 'function' ? getLocale() : '') || 'zh-CN';
    const zhDays = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];
    const enDays = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
    const idDays = ['Min', 'Sen', 'Sel', 'Rab', 'Kam', 'Jum', 'Sab'];
    const arr = loc === 'id-ID' ? idDays : loc === 'en-US' ? enDays : zhDays;
    return { date, dow: arr[d.getUTCDay()] };
  }, []);
  const sync = React.useCallback(async () => {
    try {
      const j: any = await getServerTime();
      const jkt: string = j?.data?.jkt || '';
      if (!jkt) return;
      // 解析为 UTC（加个 Z）；这样 getUTC* 自然就是 WIB 字段
      const wibMs = Date.parse(jkt.replace(' ', 'T') + 'Z');
      if (!isNaN(wibMs)) {
        driftRef.current = wibMs - Date.now();
      }
    } catch (e) { /* ignore */ }
  }, []);
  React.useEffect(() => {
    sync();
    const tick = setInterval(() => setNow(fmt(Date.now() + driftRef.current)), 1000);
    const resync = setInterval(() => sync(), 5 * 60 * 1000);
    return () => { clearInterval(tick); clearInterval(resync); };
  }, [sync, fmt]);
  return (
    <span style={{ padding: '0 12px', fontSize: 13, color: '#666', fontFamily: 'monospace', whiteSpace: 'nowrap' }}>
      {now.date || '--:--:--'} <span style={{ color: '#bbb', fontSize: 11 }}>{now.dow}</span>
    </span>
  );
};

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
      <ServerClock key="clock" />,
      <SelectLang key="lang" />,
      <WorkPlanButton key="workplan" />,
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
    childrenRender: (children: any) => {
      const u: any = initialState?.currentUser;
      const enabled = u && (u.watermark_enabled === undefined ? 1 : u.watermark_enabled) !== 0;
      if (!enabled || !u) return children;
      const name = u.name || u.username || '';
      return (
        <Watermark
          content={[`斑兔企服`, name]}
          font={{ color: 'rgba(0,0,0,0.10)', fontSize: 14 }}
          width={180}
          height={80}
          gap={[60, 60]}
          rotate={-22}
          zIndex={9}
        >
          {children}
        </Watermark>
      );
    },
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

// 防止短时间内多次 401 重复弹消息+多次 history.push
let __sessionExpiredHandled = false;
function handleSessionExpired() {
  if (__sessionExpiredHandled) return;
  __sessionExpiredHandled = true;
  localStorage.removeItem('token');
  message.error('登录已过期，请重新登录');
  // 当前不在登录页才跳
  const path = window.location.pathname || '';
  if (!path.startsWith('/user/login')) {
    history.push('/user/login');
  }
  setTimeout(() => { __sessionExpiredHandled = false; }, 3000);
}

// 客户端预判：token base64 payload 里 exp 已过期 → 立即清并跳登录
// 后端是 base64(JSON({user_id, exp, iat})) 这种简易格式
function isTokenExpiredLocally(): boolean {
  try {
    const t = localStorage.getItem('token');
    if (!t) return false; // 没 token 不在这里处理（页面会自己导到登录）
    const json = JSON.parse(atob(t));
    if (typeof json?.exp !== 'number') return false;
    return json.exp < Math.floor(Date.now() / 1000);
  } catch { return false; }
}

export const request: RequestConfig = {
  baseURL: API_BASE_URL,
  timeout: 10000,
  requestInterceptors: [
    (config: any) => {
      // 发请求前先看本地 token 有没有过期，过了就直接打断 + 跳登录
      if (isTokenExpiredLocally()) {
        handleSessionExpired();
        // 抛错让上层 catch 到，避免还把空响应当数据处理
        throw new Error('Session expired');
      }
      const token = localStorage.getItem('token');
      if (token) {
        config.headers = { ...config.headers, Authorization: `Bearer ${token}` };
      }
      return config;
    },
  ],
  responseInterceptors: [
    (response: any) => {
      const status = response?.status;
      const data = response?.data;
      // HTTP 401 / 业务码 401 / errorCode 401 都触发
      if (status === 401 || data?.code === 401 || data?.errorCode === 401) {
        handleSessionExpired();
      }
      return response;
    },
  ],
  errorConfig: {
    errorHandler(error: any) {
      // axios 在非 2xx 状态码时会进入这里
      const status = error?.response?.status;
      const data = error?.response?.data;
      if (status === 401 || data?.code === 401 || data?.errorCode === 401) {
        handleSessionExpired();
      }
      throw error;
    },
  },
};
