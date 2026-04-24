import { getInvoiceRequests, issueInvoice, voidInvoice } from '@/services/api';
import { API_BASE_URL } from '@/services/config';
import type { ProColumns } from '@ant-design/pro-components';
import { ProTable } from '@ant-design/pro-components';
import { useIntl, useModel } from '@umijs/max';
import {
  Button,
  Drawer,
  Input,
  Modal,
  Space,
  Tabs,
  Tag,
  Tooltip,
  Typography,
  Upload,
  message,
} from 'antd';
import {
  UploadOutlined,
  DeleteOutlined,
  ClockCircleOutlined,
  CheckCircleOutlined,
  AppstoreOutlined,
} from '@ant-design/icons';
import React, { useEffect, useState } from 'react';

const { Text } = Typography;

interface InvoiceFile {
  file_name: string;
  file_path: string;
  url?: string;
  uploaded_at?: string;
}

interface Row {
  id: number;
  opportunity_id: number;
  opportunity_name: string;
  opportunity_owner: string;
  customer_name: string;
  amount: number;
  tax_amount: number;
  untaxed_amount: number;
  quotation_currency: string;
  payment_method: string;
  receipt_customer_name: string;
  billing_company: string;
  billing_tax_number: string;
  billing_address: string;
  billing_phone: string;
  billing_bank_info: string;
  account_id?: number;
  account_company_name?: string;
  account_bank_name?: string;
  account_number?: string;
  account_holder_name?: string;
  account_type?: string;
  created_at: string;
  invoice_status: 'pending' | 'issued' | '';
  invoice_files: InvoiceFile[];
  invoice_issued_at?: string;
  invoice_issued_by_name?: string;
  invoice_notes?: string;
}

const Invoices: React.FC = () => {
  const intl = useIntl();
  const t = (id: string, values?: Record<string, any>) => intl.formatMessage({ id }, values);
  const { initialState } = useModel('@@initialState');
  const token = (initialState as any)?.currentUser?.token || localStorage.getItem('token') || '';

  const [tab, setTab] = useState<'pending' | 'issued' | 'all'>('pending');
  const [rows, setRows] = useState<Row[]>([]);
  const [loading, setLoading] = useState(false);

  const [issueOpen, setIssueOpen] = useState(false);
  const [issueRow, setIssueRow] = useState<Row | null>(null);
  const [issueFiles, setIssueFiles] = useState<InvoiceFile[]>([]);
  const [issueNotes, setIssueNotes] = useState('');

  const [viewOpen, setViewOpen] = useState(false);
  const [viewRow, setViewRow] = useState<Row | null>(null);

  const [infoOpen, setInfoOpen] = useState(false);
  const [infoRow, setInfoRow] = useState<Row | null>(null);

  const [voidOpen, setVoidOpen] = useState(false);
  const [voidRow, setVoidRow] = useState<Row | null>(null);
  const [voidReason, setVoidReason] = useState('');
  const [voidKeep, setVoidKeep] = useState(false);

  const openVoid = (r: Row) => {
    setVoidRow(r);
    setVoidReason('');
    setVoidKeep(false);
    setVoidOpen(true);
  };

  const load = async () => {
    setLoading(true);
    try {
      const res: any = await getInvoiceRequests({ status: tab });
      setRows(res.data || []);
    } finally {
      setLoading(false);
    }
  };
  useEffect(() => {
    load();
  }, [tab]);

  const openIssue = (r: Row) => {
    setIssueRow(r);
    setIssueFiles([]);
    setIssueNotes('');
    setIssueOpen(true);
  };
  const handleIssue = async () => {
    if (!issueRow) return;
    if (issueFiles.length === 0) {
      message.warning('请上传至少一个发票凭证');
      return;
    }
    const res: any = await issueInvoice({
      id: issueRow.id,
      files: issueFiles.map((f) => ({
        file_name: f.file_name,
        file_path: f.file_path,
        uploaded_at: f.uploaded_at,
      })),
      notes: issueNotes,
    });
    if (res.success) {
      message.success('开票已提交，已通知销售');
      setIssueOpen(false);
      load();
    } else {
      message.error(res.errorMessage || '提交失败');
    }
  };

  const openView = (r: Row) => {
    setViewRow(r);
    setViewOpen(true);
  };

  const openInfo = (r: Row) => {
    setInfoRow(r);
    setInfoOpen(true);
  };

  const fmt = (c: string, v: number) =>
    `${c || ''} ${Number(v || 0).toLocaleString(undefined, { maximumFractionDigits: 2 })}`;

  const columns: ProColumns<Row>[] = [
    {
      title: '状态',
      dataIndex: 'invoice_status',
      width: 90,
      render: (_, r) =>
        r.invoice_status === 'issued' ? (
          <Tag color="green">已开票</Tag>
        ) : (
          <Tag color="orange">待开票</Tag>
        ),
    },
    { title: '商机', dataIndex: 'opportunity_name', ellipsis: true, width: 220 },
    { title: '客户', dataIndex: 'customer_name', ellipsis: true, width: 140 },
    { title: '销售', dataIndex: 'opportunity_owner', width: 100 },
    {
      title: '发票抬头',
      dataIndex: 'billing_company',
      ellipsis: true,
      width: 220,
    },
    {
      title: '收款主体',
      dataIndex: 'account_company_name',
      width: 200,
      ellipsis: true,
      render: (_, r) => {
        if (!r.account_company_name) return <span style={{ color: '#bbb' }}>-</span>;
        return (
          <Tooltip title={
            <div style={{ lineHeight: 1.8 }}>
              <div><b>主体：</b>{r.account_company_name}</div>
              <div><b>开户行：</b>{r.account_bank_name || '-'}</div>
              <div><b>账号：</b>{r.account_number || '-'}</div>
              <div><b>户名：</b>{r.account_holder_name || '-'}</div>
            </div>
          }>
            <Tag color="blue">{r.account_company_name}</Tag>
          </Tooltip>
        );
      },
    },
    {
      title: '金额',
      dataIndex: 'amount',
      width: 150,
      align: 'right',
      render: (_, r) => (
        <Text strong>{fmt(r.quotation_currency || 'CNY', r.amount)}</Text>
      ),
    },
    {
      title: '税额 / 不含税',
      dataIndex: 'tax_amount',
      width: 180,
      align: 'right',
      render: (_, r) => (
        <Text style={{ fontSize: 12, color: '#888' }}>
          {fmt(r.quotation_currency || 'CNY', r.tax_amount)} /{' '}
          {fmt(r.quotation_currency || 'CNY', r.untaxed_amount)}
        </Text>
      ),
    },
    { title: '收据时间', dataIndex: 'created_at', width: 150 },
    {
      title: '开票时间',
      dataIndex: 'invoice_issued_at',
      width: 150,
      render: (_, r) =>
        r.invoice_issued_at ? (
          <div style={{ fontSize: 12 }}>
            <div>{r.invoice_issued_at}</div>
            <div style={{ color: '#888' }}>by {r.invoice_issued_by_name || '-'}</div>
          </div>
        ) : (
          <Text type="secondary">-</Text>
        ),
    },
    {
      title: '操作',
      valueType: 'option',
      width: 200,
      fixed: 'right',
      render: (_, r) => {
        const actions: React.ReactNode[] = [
          <a key="info" onClick={() => openInfo(r)}>
            发票信息
          </a>,
        ];
        if (r.invoice_status === 'pending') {
          actions.push(
            <a key="issue" onClick={() => openIssue(r)}>
              开票 / 上传
            </a>,
          );
        } else if (r.invoice_status === 'issued') {
          actions.push(
            <a key="view" onClick={() => openView(r)}>
              查看凭证
            </a>,
            <a key="void" style={{ color: '#ff4d4f' }} onClick={() => openVoid(r)}>
              作废发票
            </a>,
          );
        }
        return actions;
      },
    },
  ];

  const uploadProps = {
    name: 'file',
    action: `${API_BASE_URL}?action=uploadInvoiceFile`,
    headers: { Authorization: `Bearer ${token}` },
    data: { payment_id: issueRow?.id },
    showUploadList: false,
    onChange(info: any) {
      if (info.file.status === 'done') {
        const res = info.file.response;
        if (res?.success) {
          setIssueFiles((prev) => [...prev, res.data]);
          message.success(`${info.file.name} 上传成功`);
        } else {
          message.error(res?.errorMessage || '上传失败');
        }
      } else if (info.file.status === 'error') {
        message.error(`${info.file.name} 上传失败`);
      }
    },
  };

  const isImg = (p: string) => /\.(jpe?g|png|gif|webp|bmp)$/i.test(p || '');
  const fileUrl = (rel: string) =>
    `${API_BASE_URL}?action=serveFile&path=${encodeURIComponent(rel)}`;

  return (
    <>
      <Tabs
        activeKey={tab}
        onChange={(k) => setTab(k as any)}
        items={[
          { key: 'pending', label: <span><ClockCircleOutlined /> 待开票</span> },
          { key: 'issued', label: <span><CheckCircleOutlined /> 已开票</span> },
          { key: 'all', label: <span><AppstoreOutlined /> 全部</span> },
        ]}
      />
      <ProTable<Row>
        headerTitle="发票申请"
        search={false}
        columns={columns}
        dataSource={rows}
        loading={loading}
        rowKey="id"
        pagination={{ pageSize: 20 }}
        scroll={{ x: 1600 }}
        toolBarRender={() => [
          <Button key="refresh" onClick={load}>
            刷新
          </Button>,
        ]}
      />

      <Modal
        title={issueRow ? `开票 - ${issueRow.opportunity_name}` : '开票'}
        open={issueOpen}
        onCancel={() => setIssueOpen(false)}
        onOk={handleIssue}
        okText="提交"
        width={640}
        destroyOnClose
      >
        {issueRow && (
          <div>
            <div style={{ background: '#f5f7fa', padding: 12, borderRadius: 6, marginBottom: 12, fontSize: 13 }}>
              <div>
                <strong>抬头：</strong>
                {issueRow.billing_company}
              </div>
              {issueRow.billing_tax_number && (
                <div>
                  <strong>税号：</strong>
                  {issueRow.billing_tax_number}
                </div>
              )}
              {issueRow.billing_address && (
                <div>
                  <strong>地址：</strong>
                  {issueRow.billing_address}
                </div>
              )}
              {issueRow.billing_phone && (
                <div>
                  <strong>电话：</strong>
                  {issueRow.billing_phone}
                </div>
              )}
              {issueRow.billing_bank_info && (
                <div>
                  <strong>开户行/账号：</strong>
                  {issueRow.billing_bank_info}
                </div>
              )}
              <div style={{ marginTop: 6 }}>
                <strong>金额：</strong>
                {fmt(issueRow.quotation_currency || 'CNY', issueRow.amount)}
                {issueRow.tax_amount > 0 && (
                  <span style={{ color: '#888', marginLeft: 8 }}>
                    （税 {fmt(issueRow.quotation_currency || 'CNY', issueRow.tax_amount)} / 不含税{' '}
                    {fmt(issueRow.quotation_currency || 'CNY', issueRow.untaxed_amount)}）
                  </span>
                )}
              </div>
            </div>

            <div style={{ marginBottom: 8, fontWeight: 500 }}>发票凭证</div>
            <Upload.Dragger
              {...uploadProps}
              multiple
              style={{ padding: '8px 14px', marginBottom: 8 }}
            >
              <Text style={{ fontSize: 12, color: '#1677ff' }}>
                <UploadOutlined /> 点击选择 / 拖拽文件上传（支持 PDF/图片）
              </Text>
            </Upload.Dragger>

            {issueFiles.length > 0 && (
              <div style={{ marginBottom: 8 }}>
                {issueFiles.map((f, idx) => (
                  <div
                    key={idx}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      padding: 6,
                      background: '#fafafa',
                      border: '1px solid #f0f0f0',
                      borderRadius: 4,
                      marginBottom: 4,
                    }}
                  >
                    <span style={{ fontSize: 13 }}>{f.file_name}</span>
                    <Button
                      type="text"
                      size="small"
                      danger
                      icon={<DeleteOutlined />}
                      onClick={() =>
                        setIssueFiles(issueFiles.filter((_, i) => i !== idx))
                      }
                    />
                  </div>
                ))}
              </div>
            )}

            <Input.TextArea
              rows={2}
              placeholder="备注（选填，如：发票代码/发票号等）"
              value={issueNotes}
              onChange={(e) => setIssueNotes(e.target.value)}
            />
          </div>
        )}
      </Modal>

      <Drawer
        title={viewRow ? `发票凭证 - ${viewRow.opportunity_name}` : '发票凭证'}
        open={viewOpen}
        onClose={() => setViewOpen(false)}
        width={720}
      >
        {viewRow && (
          <>
            <div style={{ marginBottom: 12, fontSize: 13, color: '#666' }}>
              <div>
                开票时间：{viewRow.invoice_issued_at || '-'}（by {viewRow.invoice_issued_by_name || '-'}）
              </div>
              {viewRow.invoice_notes && <div>备注：{viewRow.invoice_notes}</div>}
            </div>
            {viewRow.invoice_files.length === 0 ? (
              <Text type="secondary">无凭证</Text>
            ) : (
              <div
                style={{
                  display: 'grid',
                  gridTemplateColumns: 'repeat(auto-fill, minmax(220px, 1fr))',
                  gap: 12,
                }}
              >
                {viewRow.invoice_files.map((f, idx) => (
                  <div
                    key={idx}
                    style={{
                      border: '1px solid #f0f0f0',
                      borderRadius: 6,
                      padding: 8,
                      background: '#fafafa',
                    }}
                  >
                    <div
                      style={{
                        height: 180,
                        background: '#fff',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        overflow: 'hidden',
                        marginBottom: 6,
                      }}
                    >
                      {isImg(f.file_name || f.file_path) ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img
                          src={fileUrl(f.file_path)}
                          alt={f.file_name}
                          style={{ maxHeight: 180, maxWidth: '100%', objectFit: 'contain' }}
                        />
                      ) : (
                        <Text type="secondary" style={{ padding: 8, textAlign: 'center' }}>
                          非图片文件，点下载查看
                        </Text>
                      )}
                    </div>
                    <div style={{ fontSize: 12 }}>
                      <div
                        style={{
                          fontWeight: 500,
                          whiteSpace: 'nowrap',
                          overflow: 'hidden',
                          textOverflow: 'ellipsis',
                        }}
                        title={f.file_name}
                      >
                        {f.file_name}
                      </div>
                      <Space size={4} style={{ marginTop: 4 }}>
                        <a href={fileUrl(f.file_path)} target="_blank" rel="noreferrer">
                          下载
                        </a>
                      </Space>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </>
        )}
      </Drawer>

      <Modal
        title={infoRow ? `发票信息 - ${infoRow.opportunity_name}` : '发票信息'}
        open={infoOpen}
        onCancel={() => setInfoOpen(false)}
        footer={null}
        width={560}
        destroyOnClose
      >
        {infoRow && (
          <div style={{ lineHeight: 2, fontSize: 13 }}>
            <div>
              <strong>客户：</strong>
              {infoRow.customer_name}
            </div>
            <div>
              <strong>销售：</strong>
              {infoRow.opportunity_owner}
            </div>
            <div style={{ padding: '6px 10px', background: '#e6f4ff', border: '1px solid #91caff', borderRadius: 4, margin: '6px 0' }}>
              <div><strong>收款主体：</strong>{infoRow.account_company_name || <span style={{ color: '#999' }}>未记录（老数据）</span>}</div>
              {infoRow.account_bank_name ? <div><strong>开户行：</strong>{infoRow.account_bank_name}</div> : null}
              {infoRow.account_number ? <div><strong>账号：</strong>{infoRow.account_number}</div> : null}
              {infoRow.account_holder_name ? <div><strong>账号户名：</strong>{infoRow.account_holder_name}</div> : null}
            </div>
            <div>
              <strong>抬头：</strong>
              {infoRow.billing_company || '-'}
            </div>
            <div>
              <strong>税号：</strong>
              {infoRow.billing_tax_number || '-'}
            </div>
            <div>
              <strong>地址：</strong>
              {infoRow.billing_address || '-'}
            </div>
            <div>
              <strong>电话：</strong>
              {infoRow.billing_phone || '-'}
            </div>
            <div>
              <strong>开户行 / 账号：</strong>
              {infoRow.billing_bank_info || '-'}
            </div>
            <div style={{ marginTop: 8 }}>
              <strong>金额：</strong>
              {fmt(infoRow.quotation_currency || 'CNY', infoRow.amount)}
              <span style={{ color: '#888', marginLeft: 8 }}>
                （税 {fmt(infoRow.quotation_currency || 'CNY', infoRow.tax_amount)} / 不含税{' '}
                {fmt(infoRow.quotation_currency || 'CNY', infoRow.untaxed_amount)}）
              </span>
            </div>
          </div>
        )}
      </Modal>

      <Modal
        title="作废发票"
        open={voidOpen}
        onCancel={() => setVoidOpen(false)}
        okText="确认作废"
        okButtonProps={{ danger: true }}
        onOk={async () => {
          if (!voidRow) return;
          if (!voidReason.trim()) { message.warning('请填写作废原因'); return; }
          try {
            const res: any = await voidInvoice({ id: voidRow.id, reason: voidReason.trim(), keep_request: voidKeep });
            if (res?.success) {
              message.success('已作废');
              setVoidOpen(false);
              load();
            } else {
              message.error(res?.errorMessage || '作废失败');
            }
          } catch (e: any) {
            message.error(e?.response?.data?.errorMessage || e?.message || '作废失败');
          }
        }}
      >
        {voidRow && (
          <div>
            <div style={{ marginBottom: 8, color: '#666', fontSize: 13 }}>
              商机：<b>{(voidRow as any).opportunity_name || '-'}</b>　抬头：<b>{voidRow.billing_company || '-'}</b>
            </div>
            <div style={{ marginBottom: 12 }}>
              <div style={{ fontSize: 12, color: '#999', marginBottom: 4 }}>作废原因（必填，会记录给销售看）</div>
              <Input.TextArea rows={3} value={voidReason} onChange={(e) => setVoidReason(e.target.value)} placeholder="例：抬头信息错误，需要重新开票" />
            </div>
            <div>
              <label>
                <input
                  type="checkbox"
                  checked={voidKeep}
                  onChange={(e) => setVoidKeep(e.target.checked)}
                  style={{ marginRight: 6 }}
                />
                保留开票申请（收据回到"待开票"状态，方便重开）
              </label>
              <div style={{ fontSize: 12, color: '#888', marginTop: 4 }}>
                不勾：清空开票申请，销售可自行撤销该收据；勾选：收据继续处于待开票列表，等财务重新开具。
              </div>
            </div>
          </div>
        )}
      </Modal>
    </>
  );
};

export default Invoices;
