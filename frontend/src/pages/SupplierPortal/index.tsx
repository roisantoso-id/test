import React, { useEffect, useState, useMemo } from 'react';
import { Button, Input, message, Upload, Tag, Spin, Divider, Card, Empty, List, Typography, Segmented } from 'antd';
import { UploadOutlined, LockOutlined, DownloadOutlined, ClockCircleOutlined, CheckCircleOutlined, CloseCircleOutlined, FileTextOutlined, GlobalOutlined } from '@ant-design/icons';
import { API_BASE_URL } from '@/services/config';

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
    loginTitle: 'Portal Mitra / Vendor',
    tokenPlaceholder: 'Token tautan',
    passwordPlaceholder: 'Kata sandi',
    enter: 'Masuk',
    authError: 'Token atau kata sandi salah',
    loadError: 'Gagal memuat',
    enterTokenPwd: 'Mohon isi token dan kata sandi',
    opportunity: 'Peluang',
    customer: 'Klien',
    instructionsTitle: 'Instruksi Pengerjaan',
    customerDocsTitle: 'Dokumen yang Sudah Dikirim Klien (bisa diunduh)',
    noCustomerDocs: 'Belum ada dokumen klien',
    download: 'Unduh',
    uploadTitle: 'Unggah Hasil Pengerjaan',
    docTypeHint: 'Pilih jenis dokumen hasil (opsional):',
    docTypeUnset: 'Tidak ditentukan',
    notePlaceholder: 'Catatan (opsional, untuk petugas operasional)',
    uploadHint1: 'Klik atau seret file ke sini untuk mengunggah',
    uploadHint2: 'Per file ≤ 30MB. Mendukung PDF, gambar, dan dokumen Office.',
    uploadOk: 'berhasil diunggah, menunggu verifikasi',
    uploadFail: 'gagal diunggah',
    uploadGenericFail: 'Gagal mengunggah',
    mineUploaded: 'Yang Sudah Saya Unggah',
    noUploads: 'Belum ada unggahan',
    statusPending: 'Menunggu Verifikasi',
    statusApproved: 'Diterima',
    statusRejected: 'Ditolak',
    noteLabel: 'Catatan',
    rejectReason: 'Alasan penolakan',
    langLabel: 'Bahasa',
  },
  zh: {
    loginTitle: '供应商门户',
    tokenPlaceholder: '链接 token',
    passwordPlaceholder: '密码',
    enter: '进入',
    authError: '链接或密码不正确',
    loadError: '加载失败',
    enterTokenPwd: '请输入链接 token 和密码',
    opportunity: '商机',
    customer: '客户',
    instructionsTitle: '办理说明',
    customerDocsTitle: '客户已提交资料（可下载）',
    noCustomerDocs: '暂无客户资料',
    download: '下载',
    uploadTitle: '上传办理结果',
    docTypeHint: '选择对应的交付件类型（可留空）：',
    docTypeUnset: '未指定',
    notePlaceholder: '备注（选填，给执行人员看）',
    uploadHint1: '点击或拖拽文件到这里上传',
    uploadHint2: '单文件 ≤ 30MB，支持 PDF / 图片 / Office 文档等',
    uploadOk: '上传成功，等待审核',
    uploadFail: '上传失败',
    uploadGenericFail: '上传失败',
    mineUploaded: '我已上传',
    noUploads: '暂无上传记录',
    statusPending: '待审核',
    statusApproved: '已采纳',
    statusRejected: '已驳回',
    noteLabel: '备注',
    rejectReason: '驳回原因',
    langLabel: '语言',
  },
  en: {
    loginTitle: 'Vendor Portal',
    tokenPlaceholder: 'Link token',
    passwordPlaceholder: 'Password',
    enter: 'Enter',
    authError: 'Invalid link or password',
    loadError: 'Failed to load',
    enterTokenPwd: 'Please enter the token and password',
    opportunity: 'Opportunity',
    customer: 'Customer',
    instructionsTitle: 'Processing Instructions',
    customerDocsTitle: 'Documents submitted by customer (downloadable)',
    noCustomerDocs: 'No customer documents yet',
    download: 'Download',
    uploadTitle: 'Upload Deliverables',
    docTypeHint: 'Select the deliverable type (optional):',
    docTypeUnset: 'Unspecified',
    notePlaceholder: 'Note (optional, visible to the operator)',
    uploadHint1: 'Click or drag files here to upload',
    uploadHint2: 'Per file ≤ 30MB. Supports PDF / images / Office documents.',
    uploadOk: 'uploaded successfully, awaiting review',
    uploadFail: 'upload failed',
    uploadGenericFail: 'Upload failed',
    mineUploaded: 'My Uploads',
    noUploads: 'No uploads yet',
    statusPending: 'Pending Review',
    statusApproved: 'Approved',
    statusRejected: 'Rejected',
    noteLabel: 'Note',
    rejectReason: 'Reason',
    langLabel: 'Language',
  },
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
  const [password, setPassword] = useState('');
  const [verified, setVerified] = useState(false);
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
      const cached = localStorage.getItem(`vendor_portal_pwd_${token}`);
      if (cached) {
        setPassword(cached);
        load(token, cached).then((ok) => { if (!ok) localStorage.removeItem(`vendor_portal_pwd_${token}`); });
      }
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

  if (!verified) {
    return (
      <div style={{ minHeight: '100vh', display: 'flex', alignItems: 'center', justifyContent: 'center', background: '#f0f2f5' }}>
        <Card
          style={{ width: 420 }}
          title={<span><LockOutlined /> {t('loginTitle')}</span>}
          extra={LangSwitcher}
        >
          <Input
            placeholder={t('tokenPlaceholder')}
            value={token}
            onChange={(e) => setToken(e.target.value)}
            style={{ marginBottom: 12 }}
          />
          <Input.Password
            placeholder={t('passwordPlaceholder')}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            onPressEnter={onLogin}
            style={{ marginBottom: 12 }}
          />
          <Button type="primary" block onClick={onLogin} loading={loading}>{t('enter')}</Button>
        </Card>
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

  return (
    <div style={{ minHeight: '100vh', background: '#f0f2f5', padding: 16 }}>
      <div style={{ maxWidth: 960, margin: '0 auto' }}>
        <div style={{ display: 'flex', justifyContent: 'flex-end', marginBottom: 8 }}>
          {LangSwitcher}
        </div>

        <Card bordered={false} style={{ marginBottom: 16 }}>
          <Typography.Title level={4} style={{ margin: 0 }}>
            <Tag color="blue">{info.product.code || '-'}</Tag>
            {serviceDisplayName}
          </Typography.Title>
          {lang !== 'zh' && info.task.service_name !== serviceDisplayName ? (
            <div style={{ color: '#999', fontSize: 12, marginTop: 4 }}>{info.task.service_name}</div>
          ) : lang === 'zh' && info.product.name_id ? (
            <div style={{ color: '#999', fontSize: 12, marginTop: 4 }}>{info.product.name_id}</div>
          ) : null}
          {info.task.vendor_instructions ? (
            <div style={{ marginTop: 12, padding: 12, background: '#fff7e6', border: '1px solid #ffe7ba', borderRadius: 4 }}>
              <div style={{ fontSize: 12, color: '#d46b08', marginBottom: 4, fontWeight: 500 }}>{t('instructionsTitle')}</div>
              <div style={{ whiteSpace: 'pre-wrap' }}>{translateTerm(info.task.vendor_instructions, lang)}</div>
            </div>
          ) : null}
        </Card>

        <Card title={<span><FileTextOutlined /> {t('customerDocsTitle')}</span>} bordered={false} style={{ marginBottom: 16 }}>
          {info.customer_docs.length === 0 ? (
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

        <Card title={t('uploadTitle')} bordered={false} style={{ marginBottom: 16 }}>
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

        <Card title={`${t('mineUploaded')}（${info.uploads.length}）`} bordered={false}>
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
      </div>
    </div>
  );
};

export default SupplierPortal;
