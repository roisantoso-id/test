import React, { useEffect, useState } from 'react';
import { Card, Tag, Space, Descriptions, Table, Empty, Spin, Collapse, Typography } from 'antd';
import { FileTextOutlined, EyeOutlined, DownOutlined } from '@ant-design/icons';
import SchemaRenderer from '@/components/SchemaRenderer';
import AktaExport from '@/components/SchemaRenderer/AktaExport';
import type { Schema, FormData, DocFile } from '@/components/SchemaRenderer/types';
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
  customerDocs: CustomerDoc[]; // 直接来自 detail.customer_docs（含 schema 文件）
}

// schema 文件名识别：subject.{id}.{key} / phase_company.{section}.{key}
function isSchemaDocName(name: string): boolean {
  return name.startsWith('subject.') || name.startsWith('phase_company.');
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

const TYPE_LABEL: Record<string, string> = {
  individual_id: '印尼人',
  individual_foreign: '外籍',
  foreign_company: '外国公司',
  local_company: '本地公司',
};

// schema field key → 中文短标签
const FILE_LABEL: Record<string, string> = {
  passport_doc: '护照',
  ktp_doc: 'KTP',
  npwp_doc: 'NPWP',
  articles: '章程',
  license: '营业执照',
  articles_amended: '章程及变更',
  sk_doc: 'SK 批文',
  nib_doc: 'NIB',
  tax_docs: '税卡',
  lease_contract: '租赁合同',
  ownership_cert: '所有权证书',
};

const SchemaTaskView: React.FC<Props> = ({ schemaCode, formData, customerDocs }) => {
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
  if (loading) return <Card><Spin /> 加载 Schema...</Card>;
  if (!schema) return <Card><Empty description="Schema 加载失败" /></Card>;

  const data = formData;
  const files = buildFiles(customerDocs);
  const company = data?.phase_company?.company_basic || {};
  const address = data?.phase_company?.company_address || {};
  const subjects = data?.phase_subjects?.subjects || [];
  const roles = data?.phase_roles || {};
  const kbli = (data?.phase_kbli as any[]) || [];

  // 主体 → 角色聚合
  const subjectRoles = new Map<string, string[]>();
  ((roles.shareholders as any[]) || []).forEach((sh: any) => {
    const arr = subjectRoles.get(sh.subject_id) || [];
    arr.push(sh.percentage ? `股东 ${(sh.percentage * 100).toFixed(0)}%` : '股东');
    subjectRoles.set(sh.subject_id, arr);
  });
  ((roles.directors as any[]) || []).forEach((d: any) => {
    const arr = subjectRoles.get(d.subject_id) || [];
    arr.push(d.is_chairman ? '董事长' : '董事');
    subjectRoles.set(d.subject_id, arr);
  });
  ((roles.supervisors as any[]) || []).forEach((s: any) => {
    const arr = subjectRoles.get(s.subject_id) || [];
    arr.push(s.is_chief ? '监事长' : '监事');
    subjectRoles.set(s.subject_id, arr);
  });
  ((roles.beneficiary as any[]) || []).forEach((b: any) => {
    const arr = subjectRoles.get(b.subject_id) || [];
    arr.push('受益人');
    subjectRoles.set(b.subject_id, arr);
  });

  const fileFor = (subjectId: string) => files.filter((f) => f.doc_name.startsWith(`subject.${subjectId}.`));

  return (
    <div>
      {/* ① 公司基础信息卡片 */}
      <Card size="small" title={<><FileTextOutlined /> 公司基础信息</>} style={{ marginBottom: 12 }}>
        <Descriptions column={2} size="small" bordered>
          <Descriptions.Item label="公司性质">
            <Tag color={company.company_kind === 'pma' ? 'blue' : 'green'}>
              {company.company_kind === 'pma' ? 'PT PMA (外资)' : company.company_kind === 'pmdn' ? 'PT PMDN (内资)' : '-'}
            </Tag>
          </Descriptions.Item>
          <Descriptions.Item label="行业类型">{company.industry_type || '-'}</Descriptions.Item>
          <Descriptions.Item label="公司名称（备选）" span={2}>
            {(company.company_names || []).join('  /  ') || '-'}
          </Descriptions.Item>
          <Descriptions.Item label="注册资本">{company.registered_capital ? `${Number(company.registered_capital).toLocaleString()} IDR` : '-'}</Descriptions.Item>
          <Descriptions.Item label="实缴资本">{company.paid_capital ? `${Number(company.paid_capital).toLocaleString()} IDR` : '-'}</Descriptions.Item>
          <Descriptions.Item label="公司电话">{company.company_phone || '-'}</Descriptions.Item>
          <Descriptions.Item label="公司邮箱">{company.company_email || '-'}</Descriptions.Item>
          <Descriptions.Item label="地址" span={2}>
            <div>
              {address.address_type === 'virtual' ? <Tag>虚拟办公室</Tag> :
               address.address_type === 'rented' ? <Tag color="blue">租赁</Tag> :
               address.address_type === 'owned' ? <Tag color="green">自有</Tag> : null}
              <span style={{ marginLeft: 8 }}>{address.address_text || '-'}</span>
            </div>
            {address.address_type === 'rented' && files.find((f) => f.doc_name === 'phase_company.company_address.lease_contract') ? (
              <div style={{ marginTop: 4 }}>
                <a href={`${API_BASE_URL}?action=serveFile&path=${encodeURIComponent(files.find((f) => f.doc_name === 'phase_company.company_address.lease_contract')!.file_path || '')}`} target="_blank" rel="noreferrer">
                  📎 租赁合同
                </a>
              </div>
            ) : null}
            {address.address_type === 'owned' && files.find((f) => f.doc_name === 'phase_company.company_address.ownership_cert') ? (
              <div style={{ marginTop: 4 }}>
                <a href={`${API_BASE_URL}?action=serveFile&path=${encodeURIComponent(files.find((f) => f.doc_name === 'phase_company.company_address.ownership_cert')!.file_path || '')}`} target="_blank" rel="noreferrer">
                  📎 所有权证书
                </a>
              </div>
            ) : null}
          </Descriptions.Item>
        </Descriptions>
      </Card>

      {/* ② 主体清单 */}
      <Card size="small" title={<><FileTextOutlined /> 主体清单 <Tag>{subjects.length}</Tag></>} style={{ marginBottom: 12 }}>
        {subjects.length === 0 ? <Empty description="尚未登记主体" image={Empty.PRESENTED_IMAGE_SIMPLE} /> : (
          <Table
            size="small"
            pagination={false}
            rowKey="id"
            dataSource={subjects}
            columns={[
              { title: '#', width: 36, render: (_: any, __: any, i: number) => i + 1 },
              { title: '类型', dataIndex: 'type', width: 90, render: (t: string) => <Tag color="blue">{TYPE_LABEL[t] || t}</Tag> },
              { title: '姓名 / 公司名', dataIndex: 'name', ellipsis: true, render: (v: string, r: any) => v || r.passport_no || r.ktp_no || '-' },
              {
                title: '关键证件 / 编号', width: 280, ellipsis: true,
                render: (_: any, r: any) => (
                  <Space wrap size={[4, 2]}>
                    {r.ktp_no ? <Tag>KTP: {r.ktp_no}</Tag> : null}
                    {r.npwp_no ? <Tag>NPWP: {r.npwp_no}</Tag> : null}
                    {r.passport_no ? <Tag>护照: {r.passport_no}</Tag> : null}
                    {r.passport_expiry ? <Tag color={(new Date(r.passport_expiry).getTime() - Date.now()) / 86400000 < 180 ? 'orange' : 'default'}>至 {r.passport_expiry}</Tag> : null}
                    {r.nib ? <Tag>NIB: {r.nib}</Tag> : null}
                    {r.registration_no ? <Tag>注册: {r.registration_no}</Tag> : null}
                  </Space>
                ),
              },
              {
                title: '角色', width: 220,
                render: (_: any, r: any) => (
                  <Space wrap size={[4, 2]}>
                    {(subjectRoles.get(r.id) || []).map((role, i) => (
                      <Tag key={i} color={role.includes('长') ? 'gold' : (role.startsWith('股东') ? 'green' : 'default')}>{role}</Tag>
                    ))}
                  </Space>
                ),
              },
              {
                title: '联系方式', width: 180, ellipsis: true,
                render: (_: any, r: any) => (
                  <div style={{ fontSize: 12 }}>
                    {r.email ? <div>📧 {r.email}</div> : null}
                    {r.phone ? <div>📱 {r.phone}</div> : null}
                  </div>
                ),
              },
              {
                title: '文件', width: 200,
                render: (_: any, r: any) => {
                  const fs = fileFor(r.id);
                  if (fs.length === 0) return <Text type="secondary">-</Text>;
                  return (
                    <Space wrap size={[4, 2]}>
                      {fs.map((f) => {
                        const key = f.doc_name.split('.').pop() || '';
                        const label = FILE_LABEL[key] || key;
                        return (
                          <a key={f.doc_name} href={`${API_BASE_URL}?action=serveFile&path=${encodeURIComponent(f.file_path || '')}`} target="_blank" rel="noreferrer" title={f.file_name || f.doc_name}>
                            <EyeOutlined /> {label}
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
      <Card size="small" title={<><FileTextOutlined /> KBLI 经营范围 <Tag>{kbli.length}</Tag></>} style={{ marginBottom: 12 }}>
        {kbli.length === 0 ? <Empty description="尚未填写 KBLI" image={Empty.PRESENTED_IMAGE_SIMPLE} /> : (
          <Table
            size="small"
            pagination={false}
            rowKey={(r) => r.code}
            dataSource={kbli}
            columns={[
              { title: '编码', dataIndex: 'code', width: 80, render: (c: string) => <Tag color="blue">{c}</Tag> },
              { title: '类型', dataIndex: 'type', width: 80, render: (t: string) => t === 'main' ? <Tag color="red">主</Tag> : <Tag>支持</Tag> },
              { title: '中文', dataIndex: 'title_zh', ellipsis: true },
              { title: '印尼文', dataIndex: 'title', ellipsis: true },
              {
                title: '风险', dataIndex: 'risk_level', width: 100,
                render: (r: string) => r ? (
                  <Tag color={r === 'tinggi' ? 'red' : r === 'menengah_tinggi' ? 'orange' : r === 'menengah' ? 'gold' : 'green'}>{r}</Tag>
                ) : '-',
              },
            ]}
          />
        )}
      </Card>

      {/* ④ AKTA 总表 */}
      <AktaExport data={data} />

      {/* ⑤ 折叠完整表单（只读） */}
      <Collapse
        ghost
        items={[{
          key: 'full',
          label: <span><DownOutlined style={{ marginRight: 6 }} />展开完整表单（只读，4 阶段全部字段）</span>,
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
            />
          ),
        }]}
      />
    </div>
  );
};

export default SchemaTaskView;
