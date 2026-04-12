import { login } from '@/services/api';
import { LockOutlined, UserOutlined } from '@ant-design/icons';
import { LoginForm, ProFormText } from '@ant-design/pro-components';
import { history, useModel, useIntl } from '@umijs/max';
import { message } from 'antd';
import React from 'react';

const Login: React.FC = () => {
  const { setInitialState } = useModel('@@initialState');
  const intl = useIntl();

  const handleSubmit = async (values: API.LoginParams) => {
    try {
      const res = await login(values);
      if (res.success && res.token) {
        localStorage.setItem('token', res.token);
        message.success(intl.formatMessage({ id: 'pages.login.success' }));
        await setInitialState((s: any) => ({ ...s, currentUser: res.user }));
        const urlParams = new URL(window.location.href).searchParams;
        history.push(urlParams.get('redirect') || '/');
        return;
      }
      message.error(res.message || intl.formatMessage({ id: 'pages.login.failure' }));
    } catch (error) {
      message.error(intl.formatMessage({ id: 'pages.login.failure' }));
    }
  };

  return (
    <div style={{
      display: 'flex',
      flexDirection: 'column',
      height: '100vh',
      overflow: 'auto',
      background: 'linear-gradient(135deg, #667eea 0%, #764ba2 100%)',
      alignItems: 'center',
      justifyContent: 'center',
    }}>
      <div style={{ marginBottom: 40, textAlign: 'center' }}>
        <h1 style={{ color: '#fff', fontSize: 36, fontWeight: 700, margin: 0 }}>
          BantuCRM
        </h1>
        <p style={{ color: 'rgba(255,255,255,0.8)', fontSize: 16, marginTop: 8 }}>
          斑兔企服工作台 | Bantu Enterprise Workstation
        </p>
      </div>
      <div style={{
        width: 400,
        padding: '32px 40px',
        background: '#fff',
        borderRadius: 12,
        boxShadow: '0 8px 40px rgba(0,0,0,0.12)',
      }}>
        <LoginForm
          title=""
          subTitle=""
          onFinish={handleSubmit}
          submitter={{
            searchConfig: {
              submitText: intl.formatMessage({ id: 'pages.login.submit' }),
            },
          }}
        >
          <ProFormText
            name="username"
            fieldProps={{
              size: 'large',
              prefix: <UserOutlined />,
            }}
            placeholder={intl.formatMessage({ id: 'pages.login.username.placeholder' })}
            rules={[
              {
                required: true,
                message: intl.formatMessage({ id: 'pages.login.username.required' }),
              },
            ]}
          />
          <ProFormText.Password
            name="password"
            fieldProps={{
              size: 'large',
              prefix: <LockOutlined />,
            }}
            placeholder={intl.formatMessage({ id: 'pages.login.password.placeholder' })}
            rules={[
              {
                required: true,
                message: intl.formatMessage({ id: 'pages.login.password.required' }),
              },
            ]}
          />
        </LoginForm>
      </div>
    </div>
  );
};

export default Login;
