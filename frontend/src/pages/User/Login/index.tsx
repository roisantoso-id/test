import { login, getCurrentUser } from '@/services/api';
import { firstAccessiblePath } from '@/utils/firstAccessiblePath';
import { LockOutlined, UserOutlined } from '@ant-design/icons';
import { LoginForm, ProFormText } from '@ant-design/pro-components';
import { useModel, useIntl, history } from '@umijs/max';
import { message } from 'antd';
import SliderCaptcha from '@/components/SliderCaptcha';
import type { FormInstance } from 'antd';
import React, { useEffect, useRef, useState } from 'react';

/** Animated tech background using Canvas */
const TechBackground: React.FC = () => {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let animId = 0;
    let w = 0;
    let h = 0;

    // Particles
    interface Particle {
      x: number; y: number; vx: number; vy: number; r: number; opacity: number;
    }
    const particles: Particle[] = [];
    const PARTICLE_COUNT = 60;

    const resize = () => {
      w = canvas.width = canvas.offsetWidth * (window.devicePixelRatio || 1);
      h = canvas.height = canvas.offsetHeight * (window.devicePixelRatio || 1);
      ctx.scale(window.devicePixelRatio || 1, window.devicePixelRatio || 1);
    };

    const init = () => {
      resize();
      const cw = canvas.offsetWidth;
      const ch = canvas.offsetHeight;
      particles.length = 0;
      for (let i = 0; i < PARTICLE_COUNT; i++) {
        particles.push({
          x: Math.random() * cw,
          y: Math.random() * ch,
          vx: (Math.random() - 0.5) * 0.5,
          vy: (Math.random() - 0.5) * 0.5,
          r: Math.random() * 2 + 1,
          opacity: Math.random() * 0.4 + 0.1,
        });
      }
    };

    const draw = () => {
      const cw = canvas.offsetWidth;
      const ch = canvas.offsetHeight;
      ctx.clearRect(0, 0, cw, ch);

      // Draw connecting lines
      for (let i = 0; i < particles.length; i++) {
        for (let j = i + 1; j < particles.length; j++) {
          const dx = particles[i].x - particles[j].x;
          const dy = particles[i].y - particles[j].y;
          const dist = Math.sqrt(dx * dx + dy * dy);
          if (dist < 150) {
            const alpha = (1 - dist / 150) * 0.15;
            ctx.strokeStyle = `rgba(255,255,255,${alpha})`;
            ctx.lineWidth = 0.5;
            ctx.beginPath();
            ctx.moveTo(particles[i].x, particles[i].y);
            ctx.lineTo(particles[j].x, particles[j].y);
            ctx.stroke();
          }
        }
      }

      // Draw particles
      for (const p of particles) {
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
        ctx.fillStyle = `rgba(255,255,255,${p.opacity})`;
        ctx.fill();

        // Move
        p.x += p.vx;
        p.y += p.vy;

        // Bounce
        if (p.x < 0 || p.x > cw) p.vx *= -1;
        if (p.y < 0 || p.y > ch) p.vy *= -1;
      }

      animId = requestAnimationFrame(draw);
    };

    init();
    draw();
    window.addEventListener('resize', () => { resize(); });

    return () => {
      cancelAnimationFrame(animId);
      window.removeEventListener('resize', resize);
    };
  }, []);

  return (
    <canvas
      ref={canvasRef}
      style={{ position: 'absolute', top: 0, left: 0, width: '100%', height: '100%' }}
    />
  );
};

const Login: React.FC = () => {
  const { setInitialState } = useModel('@@initialState');
  const intl = useIntl();
  const [captchaVerified, setCaptchaVerified] = useState(false);
  const captchaVerifiedRef = useRef(false);
  const [captchaResetKey, setCaptchaResetKey] = useState(0);
  const formRef = useRef<FormInstance>();

  const resetCaptcha = () => {
    setCaptchaVerified(false);
    captchaVerifiedRef.current = false;
    setCaptchaResetKey((k) => k + 1);
  };

  const handleCaptchaSuccess = () => {
    setCaptchaVerified(true);
    captchaVerifiedRef.current = true;
    // Auto-submit form after captcha verification
    setTimeout(() => {
      formRef.current?.submit();
    }, 300);
  };

  const handleSubmit = async (values: API.LoginParams) => {
    if (!captchaVerifiedRef.current) {
      message.warning('请先完成滑块验证');
      return;
    }
    try {
      const res = await login(values);
      if (res.success && res.token) {
        localStorage.setItem('token', res.token);
        message.success(intl.formatMessage({ id: 'pages.login.success' }));
        const urlParams = new URL(window.location.href).searchParams;
        const redirectParam = urlParams.get('redirect');
        let target = redirectParam || '';
        if (!target) {
          // 根据用户权限选第一个能进的页面，而不是写死 /dashboard
          try {
            const uRes: any = await getCurrentUser();
            const u = uRes?.data || uRes;
            target = firstAccessiblePath(u);
          } catch {
            target = '/dashboard';
          }
        }
        window.location.href = target;
        return;
      }
      message.error(res.message || intl.formatMessage({ id: 'pages.login.failure' }));
      resetCaptcha();
    } catch (error) {
      message.error(intl.formatMessage({ id: 'pages.login.failure' }));
      resetCaptcha();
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
        {/* Animated tech background */}
        <TechBackground />

        {/* Floating gradient orbs */}
        <div style={{
          position: 'absolute', top: -80, left: -80,
          width: 350, height: 350, borderRadius: '50%',
          background: 'radial-gradient(circle, rgba(100,180,255,0.12) 0%, transparent 70%)',
          animation: 'floatOrb1 12s ease-in-out infinite',
        }} />
        <div style={{
          position: 'absolute', bottom: -120, right: -100,
          width: 450, height: 450, borderRadius: '50%',
          background: 'radial-gradient(circle, rgba(0,200,255,0.08) 0%, transparent 70%)',
          animation: 'floatOrb2 15s ease-in-out infinite',
        }} />
        <div style={{
          position: 'absolute', top: '40%', right: -30,
          width: 200, height: 200, borderRadius: '50%',
          background: 'radial-gradient(circle, rgba(120,140,255,0.1) 0%, transparent 70%)',
          animation: 'floatOrb3 10s ease-in-out infinite',
        }} />

        <style>{`
          @keyframes floatOrb1 {
            0%, 100% { transform: translate(0, 0) scale(1); }
            50% { transform: translate(30px, 40px) scale(1.1); }
          }
          @keyframes floatOrb2 {
            0%, 100% { transform: translate(0, 0) scale(1); }
            50% { transform: translate(-40px, -30px) scale(1.08); }
          }
          @keyframes floatOrb3 {
            0%, 100% { transform: translate(0, 0) scale(1); }
            50% { transform: translate(-20px, 30px) scale(1.15); }
          }
          @keyframes fadeInUp {
            from { opacity: 0; transform: translateY(20px); }
            to { opacity: 1; transform: translateY(0); }
          }
        `}</style>

        <div style={{ textAlign: 'center', zIndex: 1, padding: '0 40px', animation: 'fadeInUp 0.8s ease-out' }}>
          <img
            src="/bantu_logo.png"
            alt="Bantu Logo"
            style={{
              width: 88,
              height: 88,
              marginBottom: 16,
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
            <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginBottom: 8 }}>
              <img src="/bantu_logo.png" alt="Logo" style={{ width: 32, height: 32 }} />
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
            formRef={formRef}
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
            <div style={{ marginTop: 8, display: 'flex', justifyContent: 'center' }}>
              <SliderCaptcha
                onSuccess={handleCaptchaSuccess}
                onReset={() => setCaptchaVerified(false)}
                resetKey={captchaResetKey}
              />
            </div>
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
