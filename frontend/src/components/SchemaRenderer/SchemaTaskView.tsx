import React, { useEffect, useState } from 'react';
import { Card, Tag, Space, Descriptions, Table, Empty, Spin, Collapse, Typography, Tooltip, message } from 'antd';
import { FileTextOutlined, EyeOutlined, DownOutlined, CopyOutlined } from '@ant-design/icons';
import SchemaRenderer from '@/components/SchemaRenderer';
import AktaExport from '@/components/SchemaRenderer/AktaExport';
import type { Schema, FormData, DocFile, Lang } from '@/components/SchemaRenderer/types';
import { getDocSchema } from '@/services/api';
import { API_BASE_URL } from '@/services/config';

const { Text } = Typography;

interface CustomerDoc {
  id: number;
  doc_name: string;
  file_path?: string;
  file_name?: string;
  status?: string;
}

interface Props {
  schemaCode: string;
  formData: FormData | null;
  customerDocs: CustomerDoc[];
  lang?: Lang;
}

function isSchemaDocName(name: string): boolean {
  return name.startsWith('subject.') || name.startsWith('phase_company.') || name.startsWith('phase_roles.');
}

function buildFiles(docs: CustomerDoc[]): DocFile[] {
  return docs.filter((d) => isSchemaDocName(d.doc_name || '')).map((d) => ({
    id: d.id,
    doc_name: d.doc_name,
    file_path: d.file_path,
    file_name: d.file_name,
    status: d.status,
  }));
}

const TYPE_LABEL: Record<string, Record<Lang, string>> = {
  individual_id:      { zh: '印尼人',     en: 'WNI',          id: 'WNI' },
  individual_foreign: { zh: '外籍',       en: 'WNA',          id: 'WNA' },
  foreign_company:    { zh: '外国公司',   en: 'Foreign Co.',   id: 'PT Asing' },
  local_company:      { zh: '本地公司',   en: 'Local PT',      id: 'PT Lokal' },
};

const FILE_LABEL: Record<string, Record<Lang, string>> = {
  passport_doc:    { zh: '护照',       en: 'Passport',      id: 'Paspor' },
  ktp_doc:         { zh: 'KTP',        en: 'KTP',           id: 'KTP' },
  npwp_doc:        { zh: 'NPWP',       en: 'NPWP',          id: 'NPWP' },
  articles:        { zh: '章程',       en: 'Articles',      id: 'Anggaran Dasar' },
  license:         { zh: '营业执照',   en: 'License',       id: 'Izin Usaha' },
  articles_amended:{ zh: '章程及变更', en: 'Articles+Amend',id: 'AD & Perubahan' },
  sk_doc:          { zh: 'SK 批文',    en: 'SK',            id: 'SK' },
  nib_doc:         { zh: 'NIB',        en: 'NIB',           id: 'NIB' },
  tax_docs:        { zh: '税卡',       en: 'NPWP+Tax',      id: 'NPWP+Pajak' },
  lease_contract:  { zh: '租赁合同',   en: 'Lease',         id: 'Sewa' },
  ownership_cert:  { zh: '所有权证书', en: 'Ownership',     id: 'Sertifikat' },
};

// UI 文案字典
const UI: Record<string, Record<Lang, string>> = {
  loadingSchema:        { zh: '加载 Schema...',          en: 'Loading schema...',           id: 'Memuat skema...' },
  schemaLoadFail:       { zh: 'Schema 加载失败',         en: 'Schema load failed',          id: 'Gagal memuat skema' },
  companyBasic:         { zh: '公司基础信息',            en: 'Company Basics',              id: 'Info Perusahaan' },
  companyType:          { zh: '公司性质',                en: 'Company Type',                id: 'Jenis Perusahaan' },
  pmaLabel:             { zh: 'PT PMA (外资)',           en: 'PT PMA (Foreign)',            id: 'PT PMA (Asing)' },
  pmdnLabel:            { zh: 'PT PMDN (内资)',          en: 'PT PMDN (Domestic)',          id: 'PT PMDN (Lokal)' },
  industryType:         { zh: '行业类型',                en: 'Industry',                    id: 'Industri' },
  companyNames:         { zh: '公司名称（备选）',        en: 'Company Names (alternatives)',id: 'Nama Perusahaan (alternatif)' },
  registeredCapital:    { zh: '注册资本',                en: 'Registered Capital',          id: 'Modal Dasar' },
  paidCapital:          { zh: '实缴资本',                en: 'Paid-up Capital',             id: 'Modal Ditempatkan' },
  companyPhone:         { zh: '公司电话',                en: 'Phone',                       id: 'Telepon' },
  companyEmail:         { zh: '公司邮箱',                en: 'Email',                       id: 'Email' },
  address:              { zh: '地址',                    en: 'Address',                     id: 'Alamat' },
  virtual:              { zh: '虚拟办公室',              en: 'Virtual',                     id: 'Virtual' },
  rented:               { zh: '租赁',                    en: 'Rented',                      id: 'Sewa' },
  owned:                { zh: '自有',                    en: 'Owned',                       id: 'Milik' },
  leaseContract:        { zh: '租赁合同',                en: 'Lease Contract',              id: 'Kontrak Sewa' },
  ownershipCert:        { zh: '所有权证书',              en: 'Ownership Certificate',       id: 'Sertifikat Kepemilikan' },
  subjectsTitle:        { zh: '主体清单',                en: 'Subjects',                    id: 'Daftar Subjek' },
  noSubjects:           { zh: '尚未登记主体',            en: 'No subjects registered',      id: 'Belum ada subjek terdaftar' },
  colType:              { zh: '类型',                    en: 'Type',                        id: 'Tipe' },
  colName:              { zh: '姓名 / 公司名',           en: 'Name / Company',              id: 'Nama / Perusahaan' },
  colDocs:              { zh: '关键证件 / 编号',         en: 'Key Documents / IDs',         id: 'Dokumen Kunci / ID' },
  colRoles:             { zh: '角色',                    en: 'Roles',                       id: 'Peran' },
  colContact:           { zh: '联系方式',                en: 'Contact',                     id: 'Kontak' },
  colFiles:             { zh: '文件',                    en: 'Files',                       id: 'Berkas' },
  expiresOn:            { zh: '至',                      en: 'until',                       id: 'sampai' },
  registrationNo:       { zh: '注册',                    en: 'Reg.',                        id: 'Reg.' },
  shareholderRole:      { zh: '股东',                    en: 'Shareholder',                 id: 'Pemegang Saham' },
  chairmanRole:         { zh: '董事长',                  en: 'Chairman',                    id: 'Direktur Utama' },
  directorRole:         { zh: '董事',                    en: 'Director',                    id: 'Direksi' },
  chiefRole:            { zh: '监事长',                  en: 'Chief Commissioner',          id: 'Komisaris Utama' },
  supervisorRole:       { zh: '监事',                    en: 'Commissioner',                id: 'Komisaris' },
  beneficiaryRole:      { zh: '受益人',                  en: 'Beneficial Owner',            id: 'Pemilik Manfaat' },
  kbliTitle:            { zh: 'KBLI 经营范围',           en: 'KBLI Business Scope',         id: 'Bidang Usaha KBLI' },
  noKbli:               { zh: '尚未填写 KBLI',           en: 'No KBLI entries',             id: 'Belum ada KBLI' },
  colCode:              { zh: '编码',                    en: 'Code',                        id: 'Kode' },
  mainShort:            { zh: '主',                      en: 'Main',                        id: 'Utama' },
  supportShort:         { zh: '支持',                    en: 'Support',                     id: 'Pendukung' },
  colTitleZh:           { zh: '中文',                    en: 'Chinese',                     id: 'Mandarin' },
  colTitleId:           { zh: '印尼文',                  en: 'Indonesian',                  id: 'B. Indonesia' },
  colRisk:              { zh: '风险',                    en: 'Risk',                        id: 'Risiko' },
  expandFull:           { zh: '展开完整表单（只读，4 阶段全部字段）', en: 'Expand full form (read-only, 4 phases)', id: 'Lihat formulir lengkap (hanya-baca, 4 tahap)' },
};

const tt = (key: string, lang: Lang = 'zh'): string => UI[key]?.[lang] || UI[key]?.zh || key;
const typeLbl = (t: string, lang: Lang) => TYPE_LABEL[t]?.[lang] || TYPE_LABEL[t]?.zh || t;
const fileLbl = (k: string, lang: Lang) => FILE_LABEL[k]?.[lang] || FILE_LABEL[k]?.zh || k;

const SchemaTaskView: React.FC<Props> = ({ schemaCode, formData, customerDocs, lang = 'zh' }) => {
  const [schema, setSchema] = useState<Schema | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!schemaCode) return;
    let cancelled = false;
    (async () => {
      setLoading(true);
      try {
        const r: any = await getDocSchema(schemaCode);
        if (!cancelled && r?.success) setSchema(r.data);
      } finally { if (!cancelled) setLoading(false); }
    })();
    return () => { cancelled = true; };
  }, [schemaCode]);

  if (!schemaCode || !formData) return null;
  if (loading) return <Card><Spin /> {tt('loadingSchema', lang)}</Card>;
  if (!schema) return <Card><Empty description={tt('schemaLoadFail', lang)} /></Card>;

  const data = formData;
  const files = buildFiles(customerDocs);
  const company = data?.phase_company?.company_basic || {};
  const address = data?.phase_company?.company_address || {};
  const subjects = data?.phase_subjects?.subjects || [];
  const roles = data?.phase_roles || {};
  const kbli = (data?.phase_kbli as any[]) || [];

  // 主体 → 角色聚合（按 lang 翻译角色名）
  const subjectRoles = new Map<string, string[]>();
  ((roles.shareholders as any[]) || []).forEach((sh: any) => {
    const arr = subjectRoles.get(sh.subject_id) || [];
    arr.push(sh.percentage ? `${tt('shareholderRole', lang)} ${(sh.percentage * 100).toFixed(0)}%` : tt('shareholderRole', lang));
    subjectRoles.set(sh.subject_id, arr);
  });
  ((roles.directors as any[]) || []).forEach((d: any) => {
    const arr = subjectRoles.get(d.subject_id) || [];
    arr.push(d.is_chairman ? tt('chairmanRole', lang) : tt('directorRole', lang));
    subjectRoles.set(d.subject_id, arr);
  });
  ((roles.supervisors as any[]) || []).forEach((s: any) => {
    const arr = subjectRoles.get(s.subject_id) || [];
    arr.push(s.is_chief ? tt('chiefRole', lang) : tt('supervisorRole', lang));
    subjectRoles.set(s.subject_id, arr);
  });
  ((roles.beneficiary as any[]) || []).forEach((b: any) => {
    const arr = subjectRoles.get(b.subject_id) || [];
    arr.push(tt('beneficiaryRole', lang));
    subjectRoles.set(b.subject_id, arr);
  });

  const fileFor = (subjectId: string) => files.filter((f) => f.doc_name.startsWith(`subject.${subjectId}.`));

  return (
    <div>
      {/* ① 公司基础信息卡片 */}
      <Card size="small" title={<><FileTextOutlined /> {tt('companyBasic', lang)}</>} style={{ marginBottom: 12 }}>
        <Descriptions column={2} size="small" bordered>
          <Descriptions.Item label={tt('companyType', lang)}>
            <Tag color={company.company_kind === 'pma' ? 'blue' : 'green'}>
              {company.company_kind === 'pma' ? tt('pmaLabel', lang) : company.company_kind === 'pmdn' ? tt('pmdnLabel', lang) : '-'}
            </Tag>
          </Descriptions.Item>
          <Descriptions.Item label={tt('industryType', lang)}>{company.industry_type || '-'}</Descriptions.Item>
          <Descriptions.Item label={tt('companyNames', lang)} span={2}>
            {(company.company_names || []).join('  /  ') || '-'}
          </Descriptions.Item>
          <Descriptions.Item label={tt('registeredCapital', lang)}>{company.registered_capital ? `${Number(company.registered_capital).toLocaleString()} IDR` : '-'}</Descriptions.Item>
          <Descriptions.Item label={tt('paidCapital', lang)}>{company.paid_capital ? `${Number(company.paid_capital).toLocaleString()} IDR` : '-'}</Descriptions.Item>
          <Descriptions.Item label={tt('companyPhone', lang)}>{company.company_phone || '-'}</Descriptions.Item>
          <Descriptions.Item label={tt('companyEmail', lang)}>{company.company_email || '-'}</Descriptions.Item>
          <Descriptions.Item label={tt('address', lang)} span={2}>
            <div>
              {address.address_type === 'virtual' ? <Tag>{tt('virtual', lang)}</Tag> :
               address.address_type === 'rented' ? <Tag color="blue">{tt('rented', lang)}</Tag> :
               address.address_type === 'owned' ? <Tag color="green">{tt('owned', lang)}</Tag> : null}
              <span style={{ marginLeft: 8 }}>{address.address_text || '-'}</span>
            </div>
            {address.address_type === 'rented' && files.find((f) => f.doc_name === 'phase_company.company_address.lease_contract') ? (
              <div style={{ marginTop: 4 }}>
                <a href={`${API_BASE_URL}?action=serveFile&path=${encodeURIComponent(files.find((f) => f.doc_name === 'phase_company.company_address.lease_contract')!.file_path || '')}`} target="_blank" rel="noreferrer">
                  📎 {tt('leaseContract', lang)}
                </a>
              </div>
            ) : null}
            {address.address_type === 'owned' && files.find((f) => f.doc_name === 'phase_company.company_address.ownership_cert') ? (
              <div style={{ marginTop: 4 }}>
                <a href={`${API_BASE_URL}?action=serveFile&path=${encodeURIComponent(files.find((f) => f.doc_name === 'phase_company.company_address.ownership_cert')!.file_path || '')}`} target="_blank" rel="noreferrer">
                  📎 {tt('ownershipCert', lang)}
                </a>
              </div>
            ) : null}
          </Descriptions.Item>
        </Descriptions>
      </Card>

      {/* ② 主体清单 */}
      <Card size="small" title={<><FileTextOutlined /> {tt('subjectsTitle', lang)} <Tag>{subjects.length}</Tag></>} style={{ marginBottom: 12 }}>
        {subjects.length === 0 ? <Empty description={tt('noSubjects', lang)} image={Empty.PRESENTED_IMAGE_SIMPLE} /> : (
          <Table
            size="small"
            pagination={false}
            rowKey="id"
            dataSource={subjects}
            scroll={{ x: 1200 }}
            columns={[
              { title: '#', width: 36, render: (_: any, __: any, i: number) => i + 1 },
              { title: tt('colType', lang), dataIndex: 'type', width: 90, render: (t: string) => <Tag color="blue">{typeLbl(t, lang)}</Tag> },
              { title: tt('colName', lang), dataIndex: 'name', ellipsis: true, render: (v: string, r: any) => v || r.passport_no || r.ktp_no || '-' },
              {
                title: tt('colDocs', lang), width: 280, ellipsis: true,
                render: (_: any, r: any) => (
                  <Space wrap size={[4, 2]}>
                    {r.ktp_no ? <Tag>KTP: {r.ktp_no}</Tag> : null}
                    {r.npwp_no ? <Tag>NPWP: {r.npwp_no}</Tag> : null}
                    {r.passport_no ? <Tag>{lang === 'zh' ? '护照' : 'Passport'}: {r.passport_no}</Tag> : null}
                    {r.passport_expiry ? <Tag color={(new Date(r.passport_expiry).getTime() - Date.now()) / 86400000 < 180 ? 'orange' : 'default'}>{tt('expiresOn', lang)} {r.passport_expiry}</Tag> : null}
                    {r.nib ? <Tag>NIB: {r.nib}</Tag> : null}
                    {r.registration_no ? <Tag>{tt('registrationNo', lang)}: {r.registration_no}</Tag> : null}
                  </Space>
                ),
              },
              {
                title: tt('colRoles', lang), width: 220,
                render: (_: any, r: any) => (
                  <Space wrap size={[4, 2]}>
                    {(subjectRoles.get(r.id) || []).map((role, i) => {
                      // 颜色判定：含 long-form 角色名（董事长/监事长/Chairman/Chief...）→ gold；股东/Shareholder → green
                      const isChief = role.includes(tt('chairmanRole', lang)) || role.includes(tt('chiefRole', lang));
                      const isShareholder = role.startsWith(tt('shareholderRole', lang));
                      return <Tag key={i} color={isChief ? 'gold' : isShareholder ? 'green' : 'default'}>{role}</Tag>;
                    })}
                  </Space>
                ),
              },
              {
                title: tt('colContact', lang), width: 260,
                render: (_: any, r: any) => {
                  const copy = (s: string) => {
                    if (!s) return;
                    try { navigator.clipboard.writeText(s); message.success('已复制'); } catch {}
                  };
                  return (
                    <div style={{ fontSize: 12, wordBreak: 'break-all' }}>
                      {r.email ? (
                        <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
                          <span>📧</span>
                          <Tooltip title={r.email} placement="topLeft">
                            <span style={{ userSelect: 'all', flex: 1 }}>{r.email}</span>
                          </Tooltip>
                          <CopyOutlined
                            style={{ color: '#1677ff', cursor: 'pointer' }}
                            title="复制邮箱"
                            onClick={() => copy(r.email)}
                          />
                        </div>
                      ) : null}
                      {r.phone ? (
                        <div style={{ display: 'flex', alignItems: 'center', gap: 4, marginTop: 2 }}>
                          <span>📱</span>
                          <Tooltip title={r.phone} placement="topLeft">
                            <span style={{ userSelect: 'all', flex: 1 }}>{r.phone}</span>
                          </Tooltip>
                          <CopyOutlined
                            style={{ color: '#1677ff', cursor: 'pointer' }}
                            title="复制手机号"
                            onClick={() => copy(r.phone)}
                          />
                        </div>
                      ) : null}
                    </div>
                  );
                },
              },
              {
                title: tt('colFiles', lang), width: 200,
                render: (_: any, r: any) => {
                  const fs = fileFor(r.id);
                  if (fs.length === 0) return <Text type="secondary">-</Text>;
                  return (
                    <Space wrap size={[4, 2]}>
                      {fs.map((f) => {
                        const key = f.doc_name.split('.').pop() || '';
                        return (
                          <a key={f.doc_name} href={`${API_BASE_URL}?action=serveFile&path=${encodeURIComponent(f.file_path || '')}`} target="_blank" rel="noreferrer" title={f.file_name || f.doc_name}>
                            <EyeOutlined /> {fileLbl(key, lang)}
                          </a>
                        );
                      })}
                    </Space>
                  );
                },
              },
            ]}
          />
        )}
      </Card>

      {/* ③ KBLI */}
      <Card size="small" title={<><FileTextOutlined /> {tt('kbliTitle', lang)} <Tag>{kbli.length}</Tag></>} style={{ marginBottom: 12 }}>
        {kbli.length === 0 ? <Empty description={tt('noKbli', lang)} image={Empty.PRESENTED_IMAGE_SIMPLE} /> : (
          <Table
            size="small"
            pagination={false}
            rowKey={(r) => r.code}
            dataSource={kbli}
            scroll={{ x: 700 }}
            columns={[
              { title: tt('colCode', lang), dataIndex: 'code', width: 80, render: (c: string) => <Tag color="blue">{c}</Tag> },
              { title: tt('colType', lang), dataIndex: 'type', width: 80, render: (t: string) => t === 'main' ? <Tag color="red">{tt('mainShort', lang)}</Tag> : <Tag>{tt('supportShort', lang)}</Tag> },
              { title: tt('colTitleZh', lang), dataIndex: 'title_zh', ellipsis: true },
              { title: tt('colTitleId', lang), dataIndex: 'title', ellipsis: true },
              {
                title: tt('colRisk', lang), dataIndex: 'risk_level', width: 100,
                render: (r: string) => r ? (
                  <Tag color={r === 'tinggi' ? 'red' : r === 'menengah_tinggi' ? 'orange' : r === 'menengah' ? 'gold' : 'green'}>{r}</Tag>
                ) : '-',
              },
            ]}
          />
        )}
      </Card>

      {/* ④ AKTA 总表 */}
      <AktaExport data={data} lang={lang} />

      {/* ⑤ 折叠完整表单（只读） */}
      <Collapse
        ghost
        items={[{
          key: 'full',
          label: <span><DownOutlined style={{ marginRight: 6 }} />{tt('expandFull', lang)}</span>,
          children: (
            <SchemaRenderer
              schema={schema}
              data={data}
              files={files}
              onChange={() => { /* readonly */ }}
              onUpload={async () => null}
              onDeleteFile={async () => { /* readonly */ }}
              readOnly
              mode="internal"
              lang={lang}
            />
          ),
        }]}
      />
    </div>
  );
};

export default SchemaTaskView;
