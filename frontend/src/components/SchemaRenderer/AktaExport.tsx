import React from 'react';
import { Card, Table, Tag, Button, Space, Typography, Empty, Tooltip, message } from 'antd';
import { DownloadOutlined, CopyOutlined } from '@ant-design/icons';
import type { FormData, Subject } from './types';
import { getSubjects } from './utils';

const { Title, Text } = Typography;

interface Props {
  data: FormData;
  lang?: 'zh' | 'en' | 'id';
}

const UI: Record<string, Record<'zh' | 'en' | 'id', string>> = {
  noSubject:        { zh: '尚未登记任何主体或分配角色', en: 'No subjects registered or roles assigned', id: 'Belum ada subjek terdaftar atau peran ditugaskan' },
  title:            { zh: '📋 AKTA 股份分配总表（公证用）', en: '📋 AKTA Shareholding Summary (for notary)', id: '📋 Ringkasan Saham AKTA (untuk notaris)' },
  exportCsv:        { zh: '导出 CSV', en: 'Export CSV', id: 'Ekspor CSV' },
  companyName:      { zh: '公司名称', en: 'Company Name', id: 'Nama Perusahaan' },
  companyType:      { zh: '公司性质', en: 'Company Type', id: 'Jenis Perusahaan' },
  pma:              { zh: 'PT PMA (外资)', en: 'PT PMA (Foreign)', id: 'PT PMA (Asing)' },
  pmdn:             { zh: 'PT PMDN (内资)', en: 'PT PMDN (Domestic)', id: 'PT PMDN (Lokal)' },
  registeredCapital:{ zh: '注册资本', en: 'Registered Capital', id: 'Modal Dasar' },
  paidCapital:      { zh: '实缴资本', en: 'Paid-up Capital', id: 'Modal Disetor' },
  amountBasis:      { zh: '出资金额按实缴资本 × 持股比例计算', en: 'Investment amount = Paid-up capital × share %', id: 'Jumlah investasi = Modal disetor × persentase' },
  colNo:            { zh: '#', en: '#', id: '#' },
  colType:          { zh: '主体类型', en: 'Subject Type', id: 'Jenis Subjek' },
  colName:          { zh: '姓名 / 公司名', en: 'Name / Company', id: 'Nama / Perusahaan' },
  colRoles:         { zh: '角色', en: 'Roles', id: 'Peran' },
  colPercent:       { zh: '持股比例', en: 'Share %', id: 'Persentase Saham' },
  colAmount:        { zh: '出资金额 (IDR)', en: 'Amount (IDR)', id: 'Jumlah (IDR)' },
  colEmail:         { zh: '邮箱', en: 'Email', id: 'Email' },
  colPhone:         { zh: '手机', en: 'Phone', id: 'Telepon' },
  shareholderTotal: { zh: '股东合计', en: 'Shareholder Total', id: 'Total Pemegang Saham' },
};
const tt = (key: string, lang: 'zh' | 'en' | 'id' = 'zh'): string => UI[key]?.[lang] || UI[key]?.zh || key;

interface RoleRow {
  subject_id: string;
  name: string;
  type: string;
  roles: string[];     // ['股东', '董事', '董事长'] 等
  percentage?: number;
  amount?: number;
  email?: string;
  phone?: string;
}

// 主体类型多语言标签
const TYPE_LABELS: Record<string, Record<'zh' | 'en' | 'id', string>> = {
  individual_id:      { zh: '印尼自然人',   en: 'Indonesian individual', id: 'WNI' },
  individual_foreign: { zh: '外籍自然人',   en: 'Foreign individual',    id: 'WNA' },
  foreign_company:    { zh: '外国公司',     en: 'Foreign company',       id: 'Perusahaan Asing' },
  local_company:      { zh: '本地公司',     en: 'Local company',         id: 'Perusahaan Lokal' },
};

const ROLE_LABELS: Record<string, Record<'zh' | 'en' | 'id', string>> = {
  shareholder: { zh: '股东',   en: 'Shareholder',  id: 'Pemegang Saham' },
  chairman:    { zh: '董事长', en: 'Chairman',     id: 'Direktur Utama' },
  director:    { zh: '董事',   en: 'Director',     id: 'Direksi' },
  chief:       { zh: '监事长', en: 'Chief Comm.',  id: 'Komisaris Utama' },
  supervisor:  { zh: '监事',   en: 'Commissioner', id: 'Komisaris' },
  beneficiary: { zh: '受益人', en: 'Beneficial Owner', id: 'Pemilik Manfaat' },
};
const roleL = (key: string, lang: 'zh' | 'en' | 'id') => ROLE_LABELS[key]?.[lang] || ROLE_LABELS[key]?.zh || key;

// 把 subjects + roles 合并成 RoleRow[]，按 subject 去重
function computeRoleRows(data: FormData, lang: 'zh' | 'en' | 'id' = 'zh'): RoleRow[] {
  const subjects = getSubjects(data);
  const roles = data?.phase_roles || {};
  const map = new Map<string, RoleRow>();

  const ensureRow = (sid: string): RoleRow => {
    let row = map.get(sid);
    if (!row) {
      const subj = subjects.find((s) => s.id === sid);
      row = {
        subject_id: sid,
        name: subj?.name || subj?.passport_no || subj?.ktp_no || '-',
        type: subj?.type || '',
        roles: [],
        email: subj?.email,
        phone: subj?.phone,
      };
      map.set(sid, row);
    }
    return row;
  };

  ((roles.shareholders as any[]) || []).forEach((sh) => {
    const row = ensureRow(sh.subject_id);
    row.roles.push(roleL('shareholder', lang));
    row.percentage = sh.percentage;
    row.amount = sh.amount;
  });
  ((roles.directors as any[]) || []).forEach((d) => {
    const row = ensureRow(d.subject_id);
    row.roles.push(d.is_chairman ? roleL('chairman', lang) : roleL('director', lang));
  });
  ((roles.supervisors as any[]) || []).forEach((s) => {
    const row = ensureRow(s.subject_id);
    row.roles.push(s.is_chief ? roleL('chief', lang) : roleL('supervisor', lang));
  });
  ((roles.beneficiary as any[]) || []).forEach((b) => {
    const row = ensureRow(b.subject_id);
    row.roles.push(roleL('beneficiary', lang));
  });

  return Array.from(map.values());
}

// 注册资本 / 实缴资本（实缴用于回算出资金额）
function getRegisteredCapital(data: FormData): number {
  return Number(data?.phase_company?.company_basic?.registered_capital) || 0;
}
function getPaidCapital(data: FormData): number {
  return Number(data?.phase_company?.company_basic?.paid_capital) || 0;
}

const AktaExport: React.FC<Props> = ({ data, lang = 'zh' }) => {
  const rows = computeRoleRows(data, lang);
  const capital = getRegisteredCapital(data);
  const paidCapital = getPaidCapital(data);
  // amount 回算基准改为实缴资本（按 AKTA 公证表口径）
  const basis = paidCapital || capital;
  const company = data?.phase_company?.company_basic || {};
  const companyNames: string[] = company.company_names || [];

  if (rows.length === 0) {
    return <Card><Empty description={tt('noSubject', lang)} /></Card>;
  }

  // 角色 Tag 颜色：含 "Chairman"/"Chief"/"董事长"/"监事长"/"Direktur Utama"/"Komisaris Utama" → gold
  const isChiefRole = (r: string): boolean => {
    const chief = [ROLE_LABELS.chairman, ROLE_LABELS.chief].map((m) => m[lang]);
    return chief.some((x) => r.includes(x));
  };
  const isShareholderRole = (r: string): boolean => r === ROLE_LABELS.shareholder[lang];

  const columns = [
    { title: '#', key: 'idx', width: 40, render: (_: any, __: any, i: number) => i + 1 },
    {
      title: tt('colType', lang), dataIndex: 'type', width: 130,
      render: (t: string) => <Tag color="blue">{TYPE_LABELS[t]?.[lang] || t}</Tag>,
    },
    { title: tt('colName', lang), dataIndex: 'name' },
    {
      title: tt('colRoles', lang), dataIndex: 'roles', width: 220,
      render: (rs: string[]) => (
        <Space wrap size={[4, 4]}>
          {rs.map((r, i) => (
            <Tag key={i} color={isChiefRole(r) ? 'gold' : (isShareholderRole(r) ? 'green' : 'default')}>{r}</Tag>
          ))}
        </Space>
      ),
    },
    {
      title: tt('colPercent', lang), dataIndex: 'percentage', width: 120, align: 'right' as const,
      render: (p?: number) => p === undefined || p === null ? '-' : `${(p * 100).toFixed(2)}%`,
    },
    {
      title: tt('colAmount', lang), dataIndex: 'amount', width: 180, align: 'right' as const,
      render: (a: number, r: RoleRow) => {
        const v = a !== undefined && a !== null ? a : (r.percentage && basis ? r.percentage * basis : undefined);
        return v === undefined ? '-' : v.toLocaleString();
      },
    },
    {
      title: '邮箱',
      dataIndex: 'email',
      width: 260,
      render: (v?: string) => {
        const s = v || '';
        if (!s) return '-';
        return (
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, maxWidth: '100%' }}>
            <Tooltip title={s} placement="topLeft">
              <span style={{ userSelect: 'all', wordBreak: 'break-all', flex: 1 }}>{s}</span>
            </Tooltip>
            <Button
              type="text"
              size="small"
              icon={<CopyOutlined />}
              title="复制邮箱"
              onClick={() => {
                try { navigator.clipboard.writeText(s); message.success('已复制邮箱'); } catch {}
              }}
            />
          </span>
        );
      },
    },
    { title: '手机', dataIndex: 'phone', width: 140, render: (v?: string) => (v || '-') },
  ];

  // 计算 footer 合计
  const totalPercent = rows.reduce((sum, r) => sum + (r.roles.includes('股东') ? (r.percentage || 0) : 0), 0);
  const totalAmount = rows.reduce((sum, r) => {
    if (!r.roles.includes('股东')) return sum;
    const v = r.amount !== undefined ? r.amount : (r.percentage ? r.percentage * basis : 0);
    return sum + (v || 0);
  }, 0);

  const exportToCSV = () => {
    const csvRows: string[] = [];
    csvRows.push([
      tt('colNo', lang),
      tt('colType', lang),
      tt('colName', lang),
      tt('colRoles', lang),
      tt('colPercent', lang),
      tt('colAmount', lang),
      tt('colEmail', lang),
      tt('colPhone', lang),
    ].join(','));
    rows.forEach((r, i) => {
      const amount = r.amount !== undefined ? r.amount : (r.percentage && basis ? r.percentage * basis : '');
      csvRows.push([
        i + 1,
        TYPE_LABELS[r.type]?.[lang] || r.type,
        `"${r.name}"`,
        `"${r.roles.join(' / ')}"`,
        r.percentage !== undefined ? `${(r.percentage * 100).toFixed(2)}%` : '',
        amount,
        `"${r.email || ''}"`,
        `"${r.phone || ''}"`,
      ].join(','));
    });
    const blob = new Blob(['\ufeff' + csvRows.join('\n')], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    const baseName = lang === 'zh' ? 'AKTA-股份分配总表' : lang === 'en' ? 'AKTA-Shareholding-Summary' : 'AKTA-Ringkasan-Saham';
    a.download = `${baseName}-${(companyNames[0] || 'company').replace(/\s+/g, '_')}.csv`;
    document.body.appendChild(a);
    a.click();
    setTimeout(() => { URL.revokeObjectURL(url); a.remove(); }, 500);
  };

  return (
    <Card
      title={<span>{tt('title', lang)}</span>}
      extra={<Button icon={<DownloadOutlined />} onClick={exportToCSV} type="primary" size="small">{tt('exportCsv', lang)}</Button>}
      style={{ marginBottom: 16 }}
    >
      <div style={{ marginBottom: 12, padding: '8px 12px', background: '#fafafa', borderRadius: 4 }}>
        <div><Text strong>{tt('companyName', lang)}：</Text>{companyNames.join(' / ') || '-'}</div>
        <div><Text strong>{tt('companyType', lang)}：</Text>{company.company_kind === 'pma' ? tt('pma', lang) : company.company_kind === 'pmdn' ? tt('pmdn', lang) : '-'}</div>
        <div><Text strong>{tt('registeredCapital', lang)}：</Text>{capital ? `${capital.toLocaleString()} IDR` : '-'}</div>
        <div><Text strong>{tt('paidCapital', lang)}：</Text>{paidCapital ? `${paidCapital.toLocaleString()} IDR` : '-'}</div>
        <div style={{ color: '#888', fontSize: 12, marginTop: 4 }}>{tt('amountBasis', lang)}</div>
      </div>
      <Table
        columns={columns}
        dataSource={rows}
        rowKey="subject_id"
        pagination={false}
        size="small"
        bordered
        scroll={{ x: 1100 }}
        summary={() => (
          <Table.Summary.Row style={{ background: '#fafafa' }}>
            <Table.Summary.Cell index={0} colSpan={4}><b>{tt('shareholderTotal', lang)}</b></Table.Summary.Cell>
            <Table.Summary.Cell index={1} align="right"><b>{(totalPercent * 100).toFixed(2)}%</b></Table.Summary.Cell>
            <Table.Summary.Cell index={2} align="right"><b>{totalAmount.toLocaleString()}</b></Table.Summary.Cell>
            <Table.Summary.Cell index={3} colSpan={2}></Table.Summary.Cell>
          </Table.Summary.Row>
        )}
      />
    </Card>
  );
};

export default AktaExport;
