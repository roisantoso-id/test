import React from 'react';
import { Card, Table, Tag, Button, Space, Typography, Empty } from 'antd';
import { DownloadOutlined } from '@ant-design/icons';
import type { FormData, Subject } from './types';
import { getSubjects } from './utils';

const { Title, Text } = Typography;

interface Props {
  data: FormData;
  visible?: boolean;
  onClose?: () => void;
}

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

// 主体类型中文标签
const TYPE_LABELS: Record<string, string> = {
  individual_id: '印尼自然人',
  individual_foreign: '外籍自然人',
  foreign_company: '外国公司',
  local_company: '本地公司',
};

// 把 subjects + roles 合并成 RoleRow[]，按 subject 去重
function computeRoleRows(data: FormData): RoleRow[] {
  const subjects = getSubjects(data);
  const roles = data?.phase_roles || {};
  const map = new Map<string, RoleRow>();

  const ensureRow = (sid: string): RoleRow => {
    let row = map.get(sid);
    if (!row) {
      const subj = subjects.find((s) => s.id === sid);
      row = {
        subject_id: sid,
        name: subj?.name || subj?.passport_no || subj?.ktp_no || '(未填名)',
        type: subj?.type || '',
        roles: [],
        email: subj?.email,
        phone: subj?.phone,
      };
      map.set(sid, row);
    }
    return row;
  };

  // 股东
  ((roles.shareholders as any[]) || []).forEach((sh) => {
    const row = ensureRow(sh.subject_id);
    row.roles.push('股东');
    row.percentage = sh.percentage;
    row.amount = sh.amount;
  });
  // 董事
  ((roles.directors as any[]) || []).forEach((d) => {
    const row = ensureRow(d.subject_id);
    row.roles.push(d.is_chairman ? '董事长' : '董事');
  });
  // 监事
  ((roles.supervisors as any[]) || []).forEach((s) => {
    const row = ensureRow(s.subject_id);
    row.roles.push(s.is_chief ? '监事长' : '监事');
  });
  // 受益人
  ((roles.beneficiary as any[]) || []).forEach((b) => {
    const row = ensureRow(b.subject_id);
    row.roles.push('受益人');
  });

  return Array.from(map.values());
}

// 计算注册资本（用于回算 amount 缺失的）
function getRegisteredCapital(data: FormData): number {
  return Number(data?.phase_company?.company_basic?.registered_capital) || 0;
}

const AktaExport: React.FC<Props> = ({ data }) => {
  const rows = computeRoleRows(data);
  const capital = getRegisteredCapital(data);
  const company = data?.phase_company?.company_basic || {};
  const companyNames: string[] = company.company_names || [];

  if (rows.length === 0) {
    return <Card><Empty description="尚未登记任何主体或分配角色" /></Card>;
  }

  const columns = [
    { title: '#', key: 'idx', width: 40, render: (_: any, __: any, i: number) => i + 1 },
    {
      title: '主体类型', dataIndex: 'type', width: 120,
      render: (t: string) => <Tag color="blue">{TYPE_LABELS[t] || t}</Tag>,
    },
    { title: '姓名 / 公司名', dataIndex: 'name' },
    {
      title: '角色', dataIndex: 'roles', width: 200,
      render: (rs: string[]) => (
        <Space wrap size={[4, 4]}>
          {rs.map((r, i) => (
            <Tag key={i} color={r.includes('长') ? 'gold' : (r === '股东' ? 'green' : 'default')}>{r}</Tag>
          ))}
        </Space>
      ),
    },
    {
      title: '持股比例', dataIndex: 'percentage', width: 120, align: 'right' as const,
      render: (p?: number) => p === undefined || p === null ? '-' : `${(p * 100).toFixed(2)}%`,
    },
    {
      title: '出资金额 (IDR)', dataIndex: 'amount', width: 180, align: 'right' as const,
      render: (a: number, r: RoleRow) => {
        const v = a !== undefined && a !== null ? a : (r.percentage && capital ? r.percentage * capital : undefined);
        return v === undefined ? '-' : v.toLocaleString();
      },
    },
    { title: '邮箱', dataIndex: 'email', ellipsis: true },
    { title: '手机', dataIndex: 'phone', width: 130 },
  ];

  // 计算 footer 合计
  const totalPercent = rows.reduce((sum, r) => sum + (r.roles.includes('股东') ? (r.percentage || 0) : 0), 0);
  const totalAmount = rows.reduce((sum, r) => {
    if (!r.roles.includes('股东')) return sum;
    const v = r.amount !== undefined ? r.amount : (r.percentage ? r.percentage * capital : 0);
    return sum + (v || 0);
  }, 0);

  const exportToCSV = () => {
    const csvRows: string[] = [];
    csvRows.push(['#', '主体类型', '姓名/公司名', '角色', '持股比例', '出资金额(IDR)', '邮箱', '手机'].join(','));
    rows.forEach((r, i) => {
      const amount = r.amount !== undefined ? r.amount : (r.percentage && capital ? r.percentage * capital : '');
      csvRows.push([
        i + 1,
        TYPE_LABELS[r.type] || r.type,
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
    a.download = `AKTA-股份分配总表-${(companyNames[0] || 'company').replace(/\s+/g, '_')}.csv`;
    document.body.appendChild(a);
    a.click();
    setTimeout(() => { URL.revokeObjectURL(url); a.remove(); }, 500);
  };

  return (
    <Card
      title={<span>📋 AKTA 股份分配总表（公证用）</span>}
      extra={<Button icon={<DownloadOutlined />} onClick={exportToCSV} type="primary" size="small">导出 CSV</Button>}
      style={{ marginBottom: 16 }}
    >
      <div style={{ marginBottom: 12, padding: '8px 12px', background: '#fafafa', borderRadius: 4 }}>
        <div><Text strong>公司名称：</Text>{companyNames.join(' / ') || '(未填)'}</div>
        <div><Text strong>公司性质：</Text>{company.company_kind === 'pma' ? 'PT PMA (外资)' : company.company_kind === 'pmdn' ? 'PT PMDN (内资)' : '-'}</div>
        <div><Text strong>注册资本：</Text>{capital ? `${capital.toLocaleString()} IDR` : '-'}</div>
      </div>
      <Table
        columns={columns}
        dataSource={rows}
        rowKey="subject_id"
        pagination={false}
        size="small"
        bordered
        summary={() => (
          <Table.Summary.Row style={{ background: '#fafafa' }}>
            <Table.Summary.Cell index={0} colSpan={4}><b>股东合计</b></Table.Summary.Cell>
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
