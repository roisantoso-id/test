import { login } from '@/services/api';
import { LockOutlined, UserOutlined } from '@ant-design/icons';
import { LoginForm, ProFormText } from '@ant-design/pro-components';
import { useModel, useIntl, history } from '@umijs/max';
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
        const urlParams = new URL(window.location.href).searchParams;
        const redirect = urlParams.get('redirect') || '/dashboard';
        window.location.href = redirect;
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
      height: '100vh',
      overflow: 'hidden',
    }}>
      {/* Left Panel - Branding */}
      <div style={{
        flex: 1,
        background: 'linear-gradient(160deg, #0052D9 0%, #0034B5 50%, #001F7A 100%)',
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        justifyContent: 'center',
        position: 'relative',
        overflow: 'hidden',
      }}>
        {/* Decorative circles */}
        <div style={{
          position: 'absolute',
          top: -100,
          left: -100,
          width: 400,
          height: 400,
          borderRadius: '50%',
          background: 'rgba(255,255,255,0.03)',
        }} />
        <div style={{
          position: 'absolute',
          bottom: -150,
          right: -150,
          width: 500,
          height: 500,
          borderRadius: '50%',
          background: 'rgba(255,255,255,0.03)',
        }} />
        <div style={{
          position: 'absolute',
          top: '30%',
          right: -50,
          width: 200,
          height: 200,
          borderRadius: '50%',
          background: 'rgba(255,255,255,0.02)',
        }} />

        <div style={{ textAlign: 'center', zIndex: 1, padding: '0 40px' }}>
          <img
            src="/bantu_logo.png"
            alt="Bantu Logo"
            style={{
              width: 88,
              height: 88,
              marginBottom: 28,
              filter: 'brightness(0) invert(1)',
            }}
          />
          <h1 style={{
            color: '#fff',
            fontSize: 34,
            fontWeight: 700,
            margin: 0,
            letterSpacing: 3,
            lineHeight: 1.3,
          }}>
            斑兔企服内部协同系统
          </h1>
          <p style={{
            color: 'rgba(255,255,255,0.55)',
            fontSize: 15,
            marginTop: 10,
            fontWeight: 400,
            letterSpacing: 2,
            fontFamily: "'Segoe UI', Arial, sans-serif",
          }}>
            Bantu Team Group System
          </p>
          <div style={{
            width: 40,
            height: 3,
            background: 'rgba(255,255,255,0.25)',
            borderRadius: 2,
            margin: '28px auto 0',
          }} />
          <div style={{
            marginTop: 44,
            display: 'flex',
            gap: 48,
            justifyContent: 'center',
          }}>
            <div style={{ textAlign: 'center' }}>
              <div style={{ color: '#fff', fontSize: 26, fontWeight: 700, fontFamily: "'Segoe UI', Arial, sans-serif" }}>1000+</div>
              <div style={{ color: 'rgba(255,255,255,0.45)', fontSize: 12, marginTop: 6, letterSpacing: 1 }}>
                {intl.formatMessage({ id: 'pages.login.stat.customers', defaultMessage: '服务客户' })}
              </div>
            </div>
            <div style={{ textAlign: 'center' }}>
              <div style={{ color: '#fff', fontSize: 26, fontWeight: 700, fontFamily: "'Segoe UI', Arial, sans-serif" }}>50+</div>
              <div style={{ color: 'rgba(255,255,255,0.45)', fontSize: 12, marginTop: 6, letterSpacing: 1 }}>
                {intl.formatMessage({ id: 'pages.login.stat.services', defaultMessage: '服务项目' })}
              </div>
            </div>
            <div style={{ textAlign: 'center' }}>
              <div style={{ color: '#fff', fontSize: 26, fontWeight: 700, fontFamily: "'Segoe UI', Arial, sans-serif" }}>5+</div>
              <div style={{ color: 'rgba(255,255,255,0.45)', fontSize: 12, marginTop: 6, letterSpacing: 1 }}>
                {intl.formatMessage({ id: 'pages.login.stat.years', defaultMessage: '年行业经验' })}
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Right Panel - Login Form */}
      <div style={{
        width: 480,
        minWidth: 420,
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        justifyContent: 'center',
        background: '#fff',
        padding: '0 50px',
      }}>
        <div style={{ width: '100%', maxWidth: 360 }}>
          <div style={{ marginBottom: 40 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginBottom: 8 }}>
              <img src="/bantu_logo.png" alt="Logo" style={{ width: 36, height: 36 }} />
              <span style={{ fontSize: 20, fontWeight: 700, color: '#1a1a1a', letterSpacing: 1 }}>
                {intl.formatMessage({ id: 'pages.login.title', defaultMessage: '斑兔企服' })}
              </span>
            </div>
            <h2 style={{
              fontSize: 28,
              fontWeight: 700,
              color: '#1a1a1a',
              margin: '28px 0 8px',
              letterSpacing: 1,
            }}>
              {intl.formatMessage({ id: 'pages.login.welcome', defaultMessage: '欢迎回来' })}
            </h2>
            <p style={{
              color: '#aaa',
              fontSize: 14,
              margin: 0,
              letterSpacing: 0.5,
            }}>
              {intl.formatMessage({ id: 'pages.login.subtitle', defaultMessage: '请登录您的账户以继续' })}
            </p>
          </div>

          <LoginForm
            title=""
            subTitle=""
            onFinish={handleSubmit}
            submitter={{
              searchConfig: {
                submitText: intl.formatMessage({ id: 'pages.login.submit' }),
              },
              submitButtonProps: {
                size: 'large',
                style: {
                  width: '100%',
                  height: 48,
                  borderRadius: 8,
                  fontSize: 16,
                  fontWeight: 600,
                  background: '#0052D9',
                  letterSpacing: 2,
                },
              },
            }}
          >
            <div style={{ marginBottom: 8 }}>
              <label style={{ fontSize: 14, color: '#333', fontWeight: 500 }}>
                {intl.formatMessage({ id: 'pages.login.username.label', defaultMessage: '用户名' })}
              </label>
            </div>
            <ProFormText
              name="username"
              fieldProps={{
                size: 'large',
                prefix: <UserOutlined style={{ color: '#bbb' }} />,
                style: { borderRadius: 8, height: 48 },
              }}
              placeholder={intl.formatMessage({ id: 'pages.login.username.placeholder' })}
              rules={[
                {
                  required: true,
                  message: intl.formatMessage({ id: 'pages.login.username.required' }),
                },
              ]}
            />
            <div style={{ marginBottom: 8 }}>
              <label style={{ fontSize: 14, color: '#333', fontWeight: 500 }}>
                {intl.formatMessage({ id: 'pages.login.password.label', defaultMessage: '密码' })}
              </label>
            </div>
            <ProFormText.Password
              name="password"
              fieldProps={{
                size: 'large',
                prefix: <LockOutlined style={{ color: '#bbb' }} />,
                style: { borderRadius: 8, height: 48 },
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

          <div style={{
            textAlign: 'center',
            marginTop: 40,
            color: '#d0d0d0',
            fontSize: 11,
            letterSpacing: 0.5,
          }}>
            &copy; {new Date().getFullYear()} BANTUQIFU. All rights reserved.
          </div>
        </div>
      </div>
    </div>
  );
};

export default Login;
