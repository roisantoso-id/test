import React, { useEffect, useState, useMemo } from 'react';
import { Button, Input, message, Upload, Tag, Spin, Divider, Card, Empty, List, Typography, Segmented } from 'antd';
import { UploadOutlined, LockOutlined, DownloadOutlined, ClockCircleOutlined, CheckCircleOutlined, CloseCircleOutlined, FileTextOutlined, GlobalOutlined } from '@ant-design/icons';
import { API_BASE_URL } from '@/services/config';
import SchemaTaskView from '@/components/SchemaRenderer/SchemaTaskView';

interface CustomerDoc {
  id: number;
  doc_name: string;
  doc_type: string;
  file_name?: string;
  file_path?: string;
  text_value?: string;
}
interface VendorUpload {
  id: number;
  doc_name: string;
  file_name: string;
  file_path: string;
  file_size: number;
  uploader_note: string;
  status: 'pending' | 'approved' | 'rejected';
  uploaded_at: string;
  review_notes: string;
}
interface PortalInfo {
  task: {
    id: number;
    service_name: string;
    service_code: string;
    status: string;
    vendor_instructions: string;
    customer_name: string;
    opportunity_name: string;
  };
  product: {
    code: string;
    name_zh: string;
    name_id: string;
    delivery_documents: string;
  };
  customer_docs: CustomerDoc[];
  uploads: VendorUpload[];
  document_schema_code?: string;
  form_data?: any;
}

type Lang = 'id' | 'zh' | 'en';

// 业务术语字典：DB 里存的中文名 → 印尼文/英文翻译
// 命中规则：逐条 key 做全字匹配；未命中则做包含式子串替换（处理"担保公司最新xxx"这类）
const TERMS: Record<string, { id: string; en: string }> = {
  // 个人资料
  '护照首页照片': { id: 'Halaman depan paspor', en: 'Passport data page' },
  '护照拍摄示例': { id: 'Contoh foto paspor', en: 'Passport photo example' },
  '电子版证件照': { id: 'Pas foto digital', en: 'Digital ID photo' },
  '学历': { id: 'Ijazah / Pendidikan', en: 'Education certificate' },
  '岗位名称': { id: 'Nama jabatan', en: 'Job title' },
  '工作地址': { id: 'Alamat kerja', en: 'Work address' },
  '居住地址': { id: 'Alamat tinggal', en: 'Residential address' },
  '酒店地址': { id: 'Alamat hotel', en: 'Hotel address' },

  // 账户密码类
  'molina账户和密码': { id: 'Akun & kata sandi MOLINA', en: 'MOLINA account & password' },
  'MOLINA账户密码': { id: 'Akun & kata sandi MOLINA', en: 'MOLINA account & password' },
  'WLKP账户密码': { id: 'Akun & kata sandi WLKP', en: 'WLKP account & password' },
  'TKAONLINE账户密码': { id: 'Akun & kata sandi TKA Online', en: 'TKA Online account & password' },

  // 担保公司资料
  '担保公司资料': { id: 'Dokumen perusahaan penjamin', en: 'Guarantor company documents' },
  '担保公司最新akta': { id: 'AKTA terbaru perusahaan penjamin', en: 'Latest AKTA of guarantor company' },
  '担保公司最新sk': { id: 'SK terbaru perusahaan penjamin', en: 'Latest SK of guarantor company' },
  '担保公司最新detail': { id: 'Detail terbaru perusahaan penjamin', en: 'Latest company detail of guarantor' },
  '担保公司最新npwp': { id: 'NPWP terbaru perusahaan penjamin', en: 'Latest NPWP of guarantor company' },
  '担保公司最新nib': { id: 'NIB terbaru perusahaan penjamin', en: 'Latest NIB of guarantor company' },
  '担保公司两个最新kkkpr/pkkpr': { id: 'Dua KKKPR/PKKPR terbaru perusahaan penjamin', en: 'Two latest KKKPR/PKKPR of guarantor company' },
  '担保人': { id: 'Penjamin', en: 'Guarantor' },
  '担保人ktp': { id: 'KTP penjamin', en: 'Guarantor KTP' },
  '公司社保号': { id: 'Nomor BPJS perusahaan', en: 'Company BPJS number' },

  // 交付件
  'eVISA': { id: 'eVISA', en: 'eVISA' },
  'ITK': { id: 'ITK', en: 'ITK' },
  'ITAS': { id: 'ITAS', en: 'ITAS' },
  'KITAP': { id: 'KITAP', en: 'KITAP' },
  '护照': { id: 'Paspor', en: 'Passport' },

  // 常见业务词（用于子串替换）
  '担保公司': { id: 'perusahaan penjamin', en: 'guarantor company' },
  '最新': { id: 'terbaru', en: 'latest' },
  '账户密码': { id: 'akun & kata sandi', en: 'account & password' },
};

function translateTerm(text: string, lang: Lang): string {
  if (!text || lang === 'zh') return text;
  const t = text.trim();
  if (!t) return text;
  // 1) 全字匹配
  const hit = TERMS[t];
  if (hit) return hit[lang];
  // 大小写不敏感全字匹配
  const low = t.toLowerCase();
  for (const k of Object.keys(TERMS)) {
    if (k.toLowerCase() === low) return TERMS[k][lang];
  }
  // 2) 子串替换（从长到短以避免短 key 先替掉）
  const keys = Object.keys(TERMS).sort((a, b) => b.length - a.length);
  let out = text;
  for (const k of keys) {
    if (out.includes(k)) {
      out = out.split(k).join(TERMS[k][lang]);
    }
  }
  return out;
}

const DICT: Record<Lang, Record<string, string>> = {
  id: {
    brandName: 'Bantu Business Services',
    brandSlogan: 'Mitra terpercaya untuk ekspansi di Indonesia',
    loginTitle: 'Portal Mitra',
    loginSubtitle: 'Masukkan token & kata sandi yang diberikan tim Bantu',
    tokenPlaceholder: 'Token tautan',
    passwordPlaceholder: 'Kata sandi',
    enter: 'Masuk',
    authError: 'Token atau kata sandi salah',
    loadError: 'Gagal memuat',
    enterTokenPwd: 'Mohon isi token dan kata sandi',
    opportunity: 'Peluang',
    customer: 'Klien',
    taskInfo: 'Informasi Tugas',
    instructionsTitle: 'Instruksi Pengerjaan',
    customerDocsTitle: 'Dokumen dari Klien',
    customerDocsSub: 'Dapat diunduh untuk referensi pengerjaan',
    noCustomerDocs: 'Belum ada dokumen klien',
    download: 'Unduh',
    uploadTitle: 'Unggah Hasil Pengerjaan',
    uploadSub: 'File akan masuk antrian verifikasi oleh operator Bantu',
    docTypeHint: 'Pilih jenis dokumen hasil (opsional):',
    docTypeUnset: 'Tidak ditentukan',
    notePlaceholder: 'Catatan (opsional, untuk petugas operasional)',
    uploadHint1: 'Klik atau seret file ke sini untuk mengunggah',
    uploadHint2: 'Per file ≤ 30MB · mendukung PDF, gambar, dan dokumen Office',
    uploadOk: 'berhasil diunggah, menunggu verifikasi',
    uploadFail: 'gagal diunggah',
    uploadGenericFail: 'Gagal mengunggah',
    mineUploaded: 'Riwayat Unggahan Saya',
    noUploads: 'Belum ada unggahan',
    statusPending: 'Menunggu Verifikasi',
    statusApproved: 'Diterima',
    statusRejected: 'Ditolak',
    noteLabel: 'Catatan',
    rejectReason: 'Alasan penolakan',
    langLabel: 'Bahasa',
    footer: '© Bantu Business Services · Platform Kolaborasi Mitra',
    logout: 'Keluar',
  },
  zh: {
    brandName: '斑兔企服',
    brandSlogan: '让出海印尼更轻松',
    loginTitle: '供应商协作门户',
    loginSubtitle: '请输入斑兔运营提供的访问链接与密码',
    tokenPlaceholder: '链接 token',
    passwordPlaceholder: '密码',
    enter: '进入',
    authError: '链接或密码不正确',
    loadError: '加载失败',
    enterTokenPwd: '请输入链接 token 和密码',
    opportunity: '商机',
    customer: '客户',
    taskInfo: '任务信息',
    instructionsTitle: '办理说明',
    customerDocsTitle: '客户提供资料',
    customerDocsSub: '可下载以供办理参考',
    noCustomerDocs: '暂无客户资料',
    download: '下载',
    uploadTitle: '上传办理结果',
    uploadSub: '提交后进入斑兔运营的审核队列',
    docTypeHint: '选择对应的交付件类型（可留空）：',
    docTypeUnset: '未指定',
    notePlaceholder: '备注（选填，给执行人员看）',
    uploadHint1: '点击或拖拽文件到这里上传',
    uploadHint2: '单文件 ≤ 30MB · 支持 PDF / 图片 / Office 文档等',
    uploadOk: '上传成功，等待审核',
    uploadFail: '上传失败',
    uploadGenericFail: '上传失败',
    mineUploaded: '我的上传记录',
    noUploads: '暂无上传记录',
    statusPending: '待审核',
    statusApproved: '已采纳',
    statusRejected: '已驳回',
    noteLabel: '备注',
    rejectReason: '驳回原因',
    langLabel: '语言',
    footer: '© 斑兔企服 · 供应商协作平台',
    logout: '退出',
  },
  en: {
    brandName: 'Bantu Business Services',
    brandSlogan: 'Your trusted partner for expansion into Indonesia',
    loginTitle: 'Partner Portal',
    loginSubtitle: 'Enter the token and password provided by the Bantu team',
    tokenPlaceholder: 'Link token',
    passwordPlaceholder: 'Password',
    enter: 'Enter',
    authError: 'Invalid link or password',
    loadError: 'Failed to load',
    enterTokenPwd: 'Please enter the token and password',
    opportunity: 'Opportunity',
    customer: 'Customer',
    taskInfo: 'Task Information',
    instructionsTitle: 'Processing Instructions',
    customerDocsTitle: 'Documents from Customer',
    customerDocsSub: 'Downloadable for your reference',
    noCustomerDocs: 'No customer documents yet',
    download: 'Download',
    uploadTitle: 'Upload Deliverables',
    uploadSub: 'Submitted files enter the Bantu operator review queue',
    docTypeHint: 'Select the deliverable type (optional):',
    docTypeUnset: 'Unspecified',
    notePlaceholder: 'Note (optional, visible to the operator)',
    uploadHint1: 'Click or drag files here to upload',
    uploadHint2: 'Per file ≤ 30MB · supports PDF, images, Office documents',
    uploadOk: 'uploaded successfully, awaiting review',
    uploadFail: 'upload failed',
    uploadGenericFail: 'Upload failed',
    mineUploaded: 'My Upload History',
    noUploads: 'No uploads yet',
    statusPending: 'Pending Review',
    statusApproved: 'Approved',
    statusRejected: 'Rejected',
    noteLabel: 'Note',
    rejectReason: 'Reason',
    langLabel: 'Language',
    footer: '© Bantu Business Services · Partner Collaboration Platform',
    logout: 'Log out',
  },
};

// 品牌配色 + 视觉
const BRAND = {
  primary: '#0052D9',
  primaryDark: '#003AA8',
  accent: '#FF7A45',
  bgGradient: 'linear-gradient(160deg, #eef3fc 0%, #f5f7fa 60%, #ffffff 100%)',
  loginGradient: 'linear-gradient(135deg, #0052D9 0%, #2E7BF6 60%, #6AB8FF 100%)',
  cardShadow: '0 10px 30px rgba(0,82,217,0.08)',
  softShadow: '0 4px 14px rgba(0,0,0,0.05)',
};

const LANG_KEY = 'vendor_portal_lang';

const SupplierPortal: React.FC = () => {
  const [lang, setLang] = useState<Lang>(() => {
    const saved = localStorage.getItem(LANG_KEY) as Lang | null;
    return saved === 'zh' || saved === 'en' || saved === 'id' ? saved : 'id';
  });
  useEffect(() => { localStorage.setItem(LANG_KEY, lang); }, [lang]);
  const t = useMemo(() => (k: string) => DICT[lang][k] ?? DICT.id[k] ?? k, [lang]);

  const [token, setToken] = useState(() => new URLSearchParams(window.location.search).get('token') || '');
  const [password, setPassword] = useState(() => new URLSearchParams(window.location.search).get('p') || '');
  const [verified, setVerified] = useState(false);
  // URL 同时带 token + p 时，进入"自动验证中"，避免一瞬间闪现登录表单
  const [autoVerifying, setAutoVerifying] = useState(() => {
    const sp = new URLSearchParams(window.location.search);
    return !!(sp.get('token') && sp.get('p'));
  });
  const [info, setInfo] = useState<PortalInfo | null>(null);
  const [loading, setLoading] = useState(false);
  const [selectedDoc, setSelectedDoc] = useState<string>('');
  const [noteText, setNoteText] = useState<string>('');

  const load = async (tk: string, pw: string) => {
    setLoading(true);
    try {
      const res = await fetch(`${API_BASE_URL}?action=vendorPortalInfo`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token: tk, password: pw }),
      });
      const data = await res.json();
      if (!data?.success) {
        message.error(data?.errorMessage || t('authError'));
        setVerified(false);
        return false;
      }
      setInfo(data);
      setVerified(true);
      return true;
    } catch (e: any) {
      message.error(e?.message || t('loadError'));
      return false;
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (token) {
      const fromUrl = new URLSearchParams(window.location.search).get('p') || '';
      const cached = fromUrl || localStorage.getItem(`vendor_portal_pwd_${token}`);
      if (cached) {
        setPassword(cached);
        load(token, cached).then((ok) => {
          if (ok) localStorage.setItem(`vendor_portal_pwd_${token}`, cached);
          else if (!fromUrl) localStorage.removeItem(`vendor_portal_pwd_${token}`);
          setAutoVerifying(false);
        });
      } else {
        setAutoVerifying(false);
      }
    } else {
      setAutoVerifying(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const onLogin = async () => {
    if (!token || !password) { message.warning(t('enterTokenPwd')); return; }
    const ok = await load(token, password);
    if (ok) localStorage.setItem(`vendor_portal_pwd_${token}`, password);
  };

  const reload = () => token && password && load(token, password);

  const LangSwitcher = (
    <div style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
      <GlobalOutlined style={{ color: '#999' }} />
      <Segmented
        size="small"
        value={lang}
        onChange={(v) => setLang(v as Lang)}
        options={[
          { label: 'ID', value: 'id' },
          { label: '中文', value: 'zh' },
          { label: 'EN', value: 'en' },
        ]}
      />
    </div>
  );

  const Brand = (size: 'lg' | 'sm' = 'sm', color?: string) => {
    const big = size === 'lg';
    return (
      <div style={{ display: 'inline-flex', alignItems: 'center', gap: big ? 14 : 10 }}>
        <img src="/bantu_logo.png" alt="Bantu" style={{ height: big ? 52 : 38, display: 'block' }} />
        <div style={{ lineHeight: 1.15, textAlign: 'left' }}>
          <div style={{ fontSize: big ? 24 : 18, fontWeight: 700, color: color || BRAND.primary, letterSpacing: 0.2 }}>
            {t('brandName')}
          </div>
          <div style={{ fontSize: big ? 12 : 11, color: color ? 'rgba(255,255,255,0.8)' : '#888', marginTop: 3, letterSpacing: 0.3 }}>
            {t('brandSlogan')}
          </div>
        </div>
      </div>
    );
  };

  // URL 自动登录中：渲染全屏 loading，避免登录表单闪现
  if (autoVerifying) {
    return (
      <div style={{ minHeight: '100vh', background: BRAND.bgGradient, display: 'flex', alignItems: 'center', justifyContent: 'center', flexDirection: 'column', gap: 16 }}>
        {Brand('lg')}
        <Spin size="large" />
        <div style={{ color: '#888', fontSize: 13 }}>{lang === 'zh' ? '正在验证免密链接...' : lang === 'en' ? 'Verifying access link...' : 'Memverifikasi tautan akses...'}</div>
      </div>
    );
  }

  if (!verified) {
    return (
      <div style={{
        minHeight: '100vh',
        background: BRAND.bgGradient,
        overflowY: 'auto',
      }}>
        {/* 右上角语言切换（浮动，不占位） */}
        <div style={{ position: 'absolute', top: 20, right: 20, zIndex: 2 }}>
          {LangSwitcher}
        </div>

        <div style={{
          width: 400, maxWidth: '92vw',
          margin: '8vh auto 24px',
        }}>
          <Card
            style={{ borderRadius: 12, boxShadow: BRAND.cardShadow, border: 'none' }}
            bodyStyle={{ padding: '32px 32px 28px' }}
          >
            <div style={{ marginBottom: 28, textAlign: 'center' }}>
              {Brand('sm')}
            </div>
            <div style={{ textAlign: 'center', marginBottom: 20 }}>
              <h2 style={{ margin: 0, fontSize: 18, color: '#222' }}>{t('loginTitle')}</h2>
              <div style={{ color: '#888', fontSize: 13, marginTop: 6 }}>
                {t('loginSubtitle')}
              </div>
            </div>
            <Input
              size="large"
              placeholder={t('tokenPlaceholder')}
              value={token}
              onChange={(e) => setToken(e.target.value)}
              style={{ marginBottom: 12 }}
            />
            <Input.Password
              size="large"
              prefix={<LockOutlined style={{ color: '#bfbfbf' }} />}
              placeholder={t('passwordPlaceholder')}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              onPressEnter={onLogin}
              style={{ marginBottom: 18 }}
            />
            <Button type="primary" size="large" block onClick={onLogin} loading={loading} disabled={!token || !password}>
              {t('enter')}
            </Button>
            <div style={{ textAlign: 'center', marginTop: 24, fontSize: 12, color: '#bbb' }}>
              {t('footer')}
            </div>
          </Card>
        </div>
      </div>
    );
  }

  if (!info) return <div style={{ padding: 40, textAlign: 'center' }}><Spin /></div>;

  const deliveryDocs = String(info.product.delivery_documents || '')
    .split(/\r?\n|,|，/)
    .map((x) => x.trim())
    .filter(Boolean);

  const statusColor: Record<string, string> = {
    pending: 'default',
    approved: 'success',
    rejected: 'error',
  };
  const statusIcon: Record<string, React.ReactNode> = {
    pending: <ClockCircleOutlined />,
    approved: <CheckCircleOutlined />,
    rejected: <CloseCircleOutlined />,
  };
  const statusLabel: Record<string, string> = {
    pending: t('statusPending'),
    approved: t('statusApproved'),
    rejected: t('statusRejected'),
  };

  // 服务显示名：印尼语优先（默认受众），退回中文
  const serviceDisplayName =
    lang === 'zh' ? info.task.service_name
      : lang === 'en' ? (info.product.name_id || info.task.service_name)
      : (info.product.name_id || info.task.service_name);

  const logout = () => {
    localStorage.removeItem(`vendor_portal_pwd_${token}`);
    setVerified(false);
    setInfo(null);
    setPassword('');
  };

  const sectionTitleStyle: React.CSSProperties = { fontSize: 15, fontWeight: 600, color: '#222', margin: 0 };
  const sectionSubStyle: React.CSSProperties = { fontSize: 12, color: '#999', marginTop: 2 };

  return (
    <div style={{ minHeight: '100vh', background: BRAND.bgGradient }}>
      {/* 顶部品牌条 */}
      <div style={{
        background: '#fff',
        borderBottom: '1px solid #edf2f7',
        boxShadow: BRAND.softShadow,
      }}>
        <div style={{ maxWidth: 1240, margin: '0 auto', padding: '14px 24px', display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 16, flexWrap: 'wrap' }}>
          {Brand('sm')}
          <div style={{ display: 'inline-flex', alignItems: 'center', gap: 12 }}>
            {LangSwitcher}
            <Button size="small" onClick={logout}>{t('logout')}</Button>
          </div>
        </div>
      </div>

      <div style={{ maxWidth: 1240, margin: '0 auto', padding: '24px 16px 48px' }}>
        {/* 任务主 Hero 卡 */}
        <Card
          bordered={false}
          style={{
            marginBottom: 20,
            borderRadius: 14,
            boxShadow: BRAND.cardShadow,
            background: `linear-gradient(135deg, ${BRAND.primary} 0%, #2E7BF6 100%)`,
            color: '#fff',
            overflow: 'hidden',
            position: 'relative',
          }}
          bodyStyle={{ padding: '22px 26px' }}
        >
          <div style={{ position: 'absolute', top: -40, right: -40, width: 180, height: 180, borderRadius: '50%', background: 'rgba(255,255,255,0.08)' }} />
          <div style={{ position: 'relative', zIndex: 1 }}>
            <div style={{ fontSize: 12, opacity: 0.85, marginBottom: 6, letterSpacing: 0.5 }}>
              {t('taskInfo').toUpperCase()}
            </div>
            <Typography.Title level={3} style={{ margin: 0, color: '#fff', fontWeight: 600 }}>
              <Tag style={{ background: 'rgba(255,255,255,0.18)', border: 'none', color: '#fff', fontWeight: 500, fontSize: 13 }}>
                {info.product.code || '-'}
              </Tag>
              {serviceDisplayName}
            </Typography.Title>
            {lang !== 'zh' && info.task.service_name !== serviceDisplayName ? (
              <div style={{ color: 'rgba(255,255,255,0.7)', fontSize: 13, marginTop: 6 }}>{info.task.service_name}</div>
            ) : lang === 'zh' && info.product.name_id ? (
              <div style={{ color: 'rgba(255,255,255,0.7)', fontSize: 13, marginTop: 6 }}>{info.product.name_id}</div>
            ) : null}
          </div>
        </Card>

        {/* 办理说明 */}
        {info.task.vendor_instructions ? (
          <Card
            bordered={false}
            style={{ marginBottom: 20, borderRadius: 12, boxShadow: BRAND.softShadow, borderLeft: `4px solid ${BRAND.accent}` }}
            bodyStyle={{ padding: '16px 20px' }}
          >
            <div style={{ fontSize: 12, color: BRAND.accent, fontWeight: 600, marginBottom: 6, letterSpacing: 0.4 }}>
              ⚑ {t('instructionsTitle').toUpperCase()}
            </div>
            <div style={{ whiteSpace: 'pre-wrap', fontSize: 14, lineHeight: 1.6, color: '#333' }}>
              {translateTerm(info.task.vendor_instructions, lang)}
            </div>
          </Card>
        ) : null}

        <Card
          bordered={false}
          style={{ marginBottom: 20, borderRadius: 12, boxShadow: BRAND.softShadow }}
          bodyStyle={{ padding: '20px 24px' }}
          title={
            <div>
              <h3 style={sectionTitleStyle}><FileTextOutlined style={{ color: BRAND.primary, marginRight: 8 }} />{t('customerDocsTitle')}</h3>
              <div style={sectionSubStyle}>{t('customerDocsSub')}</div>
            </div>
          }
        >
          {info.document_schema_code ? (
            <SchemaTaskView
              schemaCode={info.document_schema_code}
              formData={info.form_data || {}}
              customerDocs={info.customer_docs as any}
              lang={lang}
            />
          ) : info.customer_docs.length === 0 ? (
            <Empty description={t('noCustomerDocs')} />
          ) : (
            <List
              size="small"
              dataSource={info.customer_docs}
              renderItem={(d) => (
                <List.Item
                  actions={d.doc_type === 'file' && d.file_path ? [
                    <a key="dl" href={`${API_BASE_URL}?action=serveFile&path=${encodeURIComponent(d.file_path)}`} target="_blank" rel="noreferrer">
                      <DownloadOutlined /> {t('download')}
                    </a>,
                  ] : []}
                >
                  <div>
                    <div style={{ fontWeight: 500 }}>{translateTerm(d.doc_name, lang)}</div>
                    {d.doc_type === 'text' ? (
                      <div style={{ color: '#666', fontSize: 13, whiteSpace: 'pre-wrap' }}>{d.text_value || '-'}</div>
                    ) : (
                      <div style={{ color: '#999', fontSize: 12 }}>{d.file_name || '-'}</div>
                    )}
                  </div>
                </List.Item>
              )}
            />
          )}
        </Card>

        <Card
          bordered={false}
          style={{ marginBottom: 20, borderRadius: 12, boxShadow: BRAND.softShadow }}
          bodyStyle={{ padding: '20px 24px' }}
          title={
            <div>
              <h3 style={sectionTitleStyle}><UploadOutlined style={{ color: BRAND.accent, marginRight: 8 }} />{t('uploadTitle')}</h3>
              <div style={sectionSubStyle}>{t('uploadSub')}</div>
            </div>
          }
        >
          <div style={{ marginBottom: 12 }}>
            <div style={{ fontSize: 13, color: '#666', marginBottom: 6 }}>{t('docTypeHint')}</div>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
              <Tag
                color={selectedDoc === '' ? 'blue' : 'default'}
                style={{ cursor: 'pointer' }}
                onClick={() => setSelectedDoc('')}
              >
                {t('docTypeUnset')}
              </Tag>
              {deliveryDocs.map((d) => (
                <Tag
                  key={d}
                  color={selectedDoc === d ? 'blue' : 'default'}
                  style={{ cursor: 'pointer' }}
                  onClick={() => setSelectedDoc(d)}
                  title={d}
                >
                  {translateTerm(d, lang)}
                </Tag>
              ))}
            </div>
          </div>
          <Input.TextArea
            rows={2}
            placeholder={t('notePlaceholder')}
            value={noteText}
            onChange={(e) => setNoteText(e.target.value)}
            style={{ marginBottom: 12 }}
          />
          <Upload.Dragger
            name="file"
            action={`${API_BASE_URL}?action=vendorPortalUpload`}
            data={{ token, password, doc_name: selectedDoc, uploader_note: noteText }}
            showUploadList={false}
            multiple
            onChange={(info2) => {
              if (info2.file.status === 'done') {
                const res: any = info2.file.response;
                if (res?.success) {
                  message.success(`${info2.file.name} — ${t('uploadOk')}`);
                  reload();
                } else {
                  message.error(res?.errorMessage || t('uploadGenericFail'));
                }
              } else if (info2.file.status === 'error') {
                message.error(`${info2.file.name} — ${t('uploadFail')}`);
              }
            }}
          >
            <p className="ant-upload-drag-icon"><UploadOutlined /></p>
            <p className="ant-upload-text">{t('uploadHint1')}</p>
            <p className="ant-upload-hint">{t('uploadHint2')}</p>
          </Upload.Dragger>
        </Card>

        <Card
          bordered={false}
          style={{ marginBottom: 20, borderRadius: 12, boxShadow: BRAND.softShadow }}
          bodyStyle={{ padding: '20px 24px' }}
          title={
            <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
              <h3 style={sectionTitleStyle}>{t('mineUploaded')}</h3>
              <Tag style={{ marginInlineEnd: 0, background: '#f0f5ff', borderColor: '#adc6ff', color: BRAND.primary, fontWeight: 500 }}>{info.uploads.length}</Tag>
            </div>
          }
        >
          {info.uploads.length === 0 ? (
            <Empty description={t('noUploads')} />
          ) : (
            <List
              size="small"
              dataSource={info.uploads}
              renderItem={(u) => (
                <List.Item
                  actions={[
                    <a key="dl" href={`${API_BASE_URL}?action=serveFile&path=${encodeURIComponent(u.file_path)}`} target="_blank" rel="noreferrer">
                      <DownloadOutlined />
                    </a>,
                  ]}
                >
                  <List.Item.Meta
                    title={
                      <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                        <Tag color={statusColor[u.status]} icon={statusIcon[u.status]}>{statusLabel[u.status]}</Tag>
                        {u.doc_name ? <Tag>{translateTerm(u.doc_name, lang)}</Tag> : null}
                        <span>{u.file_name}</span>
                      </div>
                    }
                    description={
                      <div style={{ fontSize: 12, color: '#999' }}>
                        {u.uploaded_at}
                        {u.uploader_note ? ` · ${t('noteLabel')}：${u.uploader_note}` : ''}
                        {u.status === 'rejected' && u.review_notes ? (
                          <div style={{ color: '#ff4d4f', marginTop: 2 }}>{t('rejectReason')}：{u.review_notes}</div>
                        ) : null}
                      </div>
                    }
                  />
                </List.Item>
              )}
            />
          )}
        </Card>

        <div style={{ textAlign: 'center', color: '#aaa', fontSize: 12, marginTop: 20, padding: '16px 0' }}>
          {t('footer')}
        </div>
      </div>
    </div>
  );
};

export default SupplierPortal;
