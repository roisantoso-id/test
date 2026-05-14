import React from 'react';
import { Card } from 'antd';
import { SafetyOutlined } from '@ant-design/icons';
import { getLocale } from '@umijs/max';
import KbliLookup from '@/components/KbliLookup';

const styles: Record<string, React.CSSProperties> = {
  bgLayer: {
    position: 'fixed',
    inset: 0,
    background: 'linear-gradient(160deg, #eef3fc 0%, #f5f7fa 60%, #fff 100%)',
    overflowY: 'auto',
  },
  mainWrap: {
    maxWidth: 720,
    margin: '0 auto',
    padding: '32px 16px 48px',
  },
  header: {
    marginBottom: 20,
    padding: '16px 20px',
    background: '#fff',
    borderRadius: 12,
    boxShadow: '0 4px 12px rgba(0,0,0,0.04)',
  },
};

const rawLang = (getLocale() || 'zh-CN').slice(0, 2);
const L: 'zh' | 'en' | 'id' = rawLang === 'en' || rawLang === 'id' ? rawLang : 'zh';
const txt = {
  title: { zh: 'KBLI 行业分类查询', en: 'KBLI Business Classification Lookup', id: 'Pencarian Klasifikasi Usaha KBLI' }[L],
  subtitle: {
    zh: '查询印尼标准行业分类（KBLI）编码、风险等级与准入许可要求',
    en: 'Look up Indonesia Standard Business Classification (KBLI) codes, risk levels and licensing requirements',
    id: 'Cari kode KBLI, tingkat risiko, dan perizinan berusaha di Indonesia',
  }[L],
  footerNote: { zh: '本工具由 斑兔企服 提供，数据来源 OSS（oss.go.id）', en: 'Provided by Bantu — data sourced from OSS (oss.go.id)', id: 'Disediakan oleh Bantu — data dari OSS (oss.go.id)' }[L],
};

export default () => (
  <div style={styles.bgLayer}>
    <div style={styles.mainWrap}>
      <div style={styles.header}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <img src="/bantu_logo.png" alt="Bantu" style={{ height: 36, display: 'block' }} />
          <div style={{ lineHeight: 1.15 }}>
            <div style={{ fontSize: 19, fontWeight: 700, color: '#0052D9' }}>斑兔企服</div>
            <div style={{ fontSize: 10.5, color: '#888', letterSpacing: 0.5, marginTop: 2 }}>BANTU · 让出海印尼更轻松</div>
          </div>
        </div>
        <div style={{ marginTop: 14 }}>
          <h2 style={{ margin: 0, fontSize: 18 }}>{txt.title}</h2>
          <div style={{ color: '#888', fontSize: 13, marginTop: 4 }}>{txt.subtitle}</div>
        </div>
      </div>

      <Card style={{ borderRadius: 12 }}>
        <KbliLookup />
      </Card>

      <div style={{ textAlign: 'center', marginTop: 24, color: '#aaa', fontSize: 12 }}>
        <SafetyOutlined /> {txt.footerNote}
        <div style={{ marginTop: 4 }}>© {new Date().getFullYear()} 斑兔企服 BANTUQIFU · www.bantuqifu.com</div>
      </div>
    </div>
  </div>
);
