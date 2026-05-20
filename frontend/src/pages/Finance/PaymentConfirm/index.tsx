import {
  getPendingPaymentsForFinance,
  confirmOpportunityPayment,
  revokeOpportunityPayment,
  getCustomers,
} from '@/services/api';
import type { ActionType, ProColumns } from '@ant-design/pro-components';
import { ProTable } from '@ant-design/pro-components';
import { useIntl } from '@umijs/max';
import { API_BASE_URL } from '@/services/config';
import {
  Tag,
  Modal,
  Form,
  InputNumber,
  Input,
  Select,
  Tabs,
  message,
  Tooltip,
  Typography,
  Image,
  Empty,
  Space,
  Upload,
  Button,
  Popconfirm,
} from 'antd';
import {
  ClockCircleOutlined,
  CheckCircleOutlined,
  AppstoreOutlined,
  UploadOutlined,
} from '@ant-design/icons';
import { deleteOpportunityFile } from '@/services/api';
import React, { useEffect, useRef, useState } from 'react';
import dayjs from 'dayjs';

const { Text } = Typography;

const PAYMENT_METHOD_KEYS: Record<string, string> = {
  rmb_public: 'payment.rmb_public',
  rmb_private: 'payment.rmb_private',
  rmb_public_qr: 'payment.rmb_public_qr',
  rmb_private_qr: 'payment.rmb_private_qr',
  idr_public: 'payment.idr_public',
  idr_private: 'payment.idr_private',
  idr_qr: 'payment.idr_qr',
};

const PaymentConfirm: React.FC = () => {
  const intl = useIntl();
  const t = (id: string, values?: Record<string, any>) => intl.formatMessage({ id }, values);
  const paymentMethodLabel = (method?: string) => {
    if (!method) return '-';
    const key = PAYMENT_METHOD_KEYS[method];
    return key ? t(key) : method;
  };

  const actionRef = useRef<ActionType>();
  const [status, setStatus] = useState<'pending' | 'confirmed' | 'all'>('pending');
  // 列表右上角统计：当前过滤后的笔数 + 按币种汇总金额
  const [summary, setSummary] = useState<{ count: number; cny: number; idr: number }>({ count: 0, cny: 0, idr: 0 });

  // 客户联想搜索 options（label 已把 [群编号] 显示名 + 别名拼好）
  const [customerOptions, setCustomerOptions] = useState<{ label: string; value: number }[]>([]);
  useEffect(() => {
    getCustomers({ pageSize: 2000 }).then((res: any) => {
      const opts = (res?.data || []).map((c: any) => {
        const gid = c.group_id ? `[${c.group_id}] ` : '';
        const short = c.short_name || '';
        const name = c.name || '';
        const group = c.group_name || '';
        const display = group || short || name;
        const aliases = [short, name, group].filter((x) => x && x !== display).join(' ');
        return { label: `${gid}${display}${aliases ? ' ' + aliases : ''}`, value: c.id };
      });
      setCustomerOptions(opts);
    }).catch(() => setCustomerOptions([]));
  }, []);

  const [confirmOpen, setConfirmOpen] = useState(false);
  const [revokeOpen, setRevokeOpen] = useState(false);
  const [current, setCurrent] = useState<any>(null);
  const [confirmForm] = Form.useForm();
  const [revokeForm] = Form.useForm();

  const [proofOpen, setProofOpen] = useState(false);
  const [proofRow, setProofRow] = useState<any>(null);
  const openProof = (row: any) => {
    setProofRow(row);
    setProofOpen(true);
  };
  const [invoiceOpen, setInvoiceOpen] = useState(false);
  const [invoiceRow, setInvoiceRow] = useState<any>(null);
  const openInvoice = (row: any) => { setInvoiceRow(row); setInvoiceOpen(true); };
  const parseInvoiceFiles = (raw: any): any[] => {
    if (Array.isArray(raw)) return raw;
    if (typeof raw === 'string' && raw.trim()) {
      try { const j = JSON.parse(raw); return Array.isArray(j) ? j : []; } catch { return []; }
    }
    return [];
  };
  const isImagePath = (p: string) => /\.(jpe?g|png|gif|webp|bmp|svg)$/i.test(p || '');
  const fileUrl = (relPath: string) =>
    `${API_BASE_URL}?action=serveFile&path=${encodeURIComponent(relPath)}`;

  const openConfirm = (row: any) => {
    setCurrent(row);
    confirmForm.resetFields();
    confirmForm.setFieldsValue({ actual_amount: row.amount });
    setConfirmOpen(true);
  };

  const openRevoke = (row: any) => {
    setCurrent(row);
    revokeForm.resetFields();
    setRevokeOpen(true);
  };

  const handleConfirm = async () => {
    try {
      const v = await confirmForm.validateFields();
      const res: any = await confirmOpportunityPayment({
        id: current.id,
        actual_amount: Number(v.actual_amount) || undefined,
        confirmation_notes: v.confirmation_notes || '',
      });
      if (res.success) {
        message.success(t('pages.paymentConfirm.msg.confirmSuccess'));
        setConfirmOpen(false);
        actionRef.current?.reload();
      } else {
        message.error(res.errorMessage || t('pages.paymentConfirm.msg.confirmFailed'));
      }
    } catch {}
  };

  const handleRevoke = async () => {
    try {
      const v = await revokeForm.validateFields();
      const res: any = await revokeOpportunityPayment({
        id: current.id,
        reason: v.reason,
      });
      if (res.success) {
        message.success(t('pages.paymentConfirm.msg.revokeSuccess'));
        setRevokeOpen(false);
        actionRef.current?.reload();
      } else {
        message.error(res.errorMessage || t('pages.paymentConfirm.msg.revokeFailed'));
      }
    } catch {}
  };

  const columns: ProColumns[] = [
    {
      title: t('common.status'),
      dataIndex: 'status',
      width: 90,
      search: false,
      render: (_, r) =>
        r.status === 'confirmed' ? (
          <Tag color="green">{t('pages.paymentConfirm.status.confirmed')}</Tag>
        ) : (
          <Tag color="orange">{t('pages.paymentConfirm.status.pending')}</Tag>
        ),
    },
    {
      title: t('pages.paymentConfirm.col.submittedAt'),
      dataIndex: 'submitted_range',
      valueType: 'dateRange',
      hideInTable: true,
      search: {
        transform: (value: any) => ({ submitted_range: value }),
      },
    },
    {
      title: t('pages.paymentConfirm.col.confirmedAt'),
      dataIndex: 'confirmed_range',
      valueType: 'dateRange',
      hideInTable: true,
      search: {
        transform: (value: any) => ({ confirmed_range: value }),
      },
    },
    { title: t('pages.paymentConfirm.col.opportunity'), dataIndex: 'opportunity_name', ellipsis: true, width: 200 },
    {
      title: t('pages.paymentConfirm.col.customer'),
      dataIndex: 'opp_customer_id', // 顶部搜索按 customer_id 精确过滤
      width: 200,
      ellipsis: true,
      renderFormItem: () => (
        <Select
          showSearch
          allowClear
          placeholder={t('pages.paymentConfirm.col.customer')}
          optionFilterProp="label"
          filterOption={(input, option: any) => {
            const kw = (input || '').toLowerCase().trim();
            if (!kw) return true;
            return String(option?.label || '').toLowerCase().includes(kw);
          }}
          popupMatchSelectWidth={false as any}
          dropdownStyle={{ maxWidth: 360 }}
          optionRender={(opt) => (
            <span style={{ display: 'inline-block', maxWidth: 320, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
              {opt.label}
            </span>
          )}
          options={customerOptions}
          loading={customerOptions.length === 0}
        />
      ),
      render: (_, r: any) => r.customer_group_name || r.customer_short_name || r.customer_name || '-',
    },
    { title: t('pages.paymentConfirm.col.sales'), dataIndex: 'opportunity_owner', width: 100, search: false },
    {
      title: t('pages.paymentConfirm.col.paymentRatio'),
      dataIndex: 'payment_ratio',
      width: 90,
      search: false,
      render: (_, r) => (
        <Tag color={r.payment_ratio === '100%' ? 'green' : 'blue'}>
          {r.payment_ratio || '100%'}
        </Tag>
      ),
    },
    {
      title: t('pages.paymentConfirm.col.amount'),
      dataIndex: 'amount',
      width: 130,
      search: false,
      align: 'right',
      render: (_, r) => {
        const cs = r.payment_method?.startsWith('idr') ? 'Rp' : '¥';
        return (
          <Text strong>
            {cs} {Number(r.amount || 0).toLocaleString()}
          </Text>
        );
      },
    },
    {
      title: t('pages.paymentConfirm.col.actualAmount'),
      dataIndex: 'actual_amount',
      width: 130,
      search: false,
      align: 'right',
      render: (_, r) => {
        if (r.status !== 'confirmed') return <span style={{ color: '#ccc' }}>-</span>;
        const cs = r.payment_method?.startsWith('idr') ? 'Rp' : '¥';
        const diff = Math.abs(Number(r.actual_amount || 0) - Number(r.amount || 0)) > 0.001;
        return (
          <Text strong style={{ color: diff ? '#fa8c16' : undefined }}>
            {cs} {Number(r.actual_amount || 0).toLocaleString()}
            {diff ? (
              <Tooltip title={t('pages.paymentConfirm.tip.amountMismatch')}>
                <span style={{ marginLeft: 4 }}>⚠</span>
              </Tooltip>
            ) : null}
          </Text>
        );
      },
    },
    {
      title: t('pages.paymentConfirm.col.paymentMethod'),
      dataIndex: 'payment_method',
      width: 130,
      search: false,
      render: (_, r) => paymentMethodLabel(r.payment_method),
    },
    {
      title: t('pages.paymentConfirm.col.paymentAccount'),
      dataIndex: 'account_company',
      width: 220,
      search: false,
      ellipsis: true,
      render: (_, r) => {
        if (!r.account_company) return '-';
        return (
          <span>
            {r.account_company}
            {r.account_bank ? ` - ${r.account_bank}` : ''}
            {r.account_number ? ` (${r.account_number})` : ''}
          </span>
        );
      },
    },
    {
      title: '凭证',
      dataIndex: 'proofs',
      width: 80,
      search: false,
      align: 'center',
      render: (_, r: any) => {
        const n = (r.proofs || []).length;
        return (
          <a onClick={() => openProof(r)}>
            <Tag color={n > 0 ? 'blue' : 'red'} style={{ cursor: 'pointer' }}>{n} 张</Tag>
          </a>
        );
      },
    },
    {
      title: '收据',
      dataIndex: 'invoice_status',
      width: 90,
      search: false,
      align: 'center',
      render: (_, r: any) => {
        const st = (r.invoice_status || '').toLowerCase();
        const files = parseInvoiceFiles(r.invoice_files);
        if (!st) return <Tag>无</Tag>;
        const color = st === 'issued' ? 'green' : 'orange';
        const text = st === 'issued' ? `已发 (${files.length})` : '待发';
        return <a onClick={() => openInvoice(r)}><Tag color={color} style={{ cursor: 'pointer' }}>{text}</Tag></a>;
      },
    },
    { title: t('pages.paymentConfirm.col.submittedAt'), dataIndex: 'created_at', width: 160, search: false },
    {
      title: t('pages.paymentConfirm.col.confirmedBy'),
      dataIndex: 'confirmed_by_name',
      width: 110,
      search: false,
      render: (_, r) => r.confirmed_by_name || <span style={{ color: '#ccc' }}>-</span>,
    },
    {
      title: t('pages.paymentConfirm.col.confirmedAt'),
      dataIndex: 'confirmed_at',
      width: 160,
      search: false,
      render: (_, r) => r.confirmed_at || <span style={{ color: '#ccc' }}>-</span>,
    },
    {
      title: t('pages.paymentConfirm.col.confirmationNotes'),
      dataIndex: 'confirmation_notes',
      ellipsis: true,
      search: false,
      render: (_, r) =>
        r.confirmation_notes ? (
          <Tooltip title={<span style={{ whiteSpace: 'pre-wrap' }}>{r.confirmation_notes}</span>}>
            <span>{r.confirmation_notes}</span>
          </Tooltip>
        ) : (
          <span style={{ color: '#ccc' }}>-</span>
        ),
    },
    {
      title: t('common.actions'),
      valueType: 'option',
      width: 180,
      fixed: 'right',
      render: (_, r) => {
        const actions: React.ReactNode[] = [
          <a key="proof" onClick={() => openProof(r)}>
            {t('pages.paymentConfirm.action.viewProof')}
          </a>,
        ];
        if (r.status === 'pending') {
          actions.push(
            <a key="confirm" onClick={() => openConfirm(r)}>
              {t('pages.paymentConfirm.action.confirm')}
            </a>,
          );
        } else {
          actions.push(
            <a key="revoke" onClick={() => openRevoke(r)} style={{ color: '#ff4d4f' }}>
              {t('pages.paymentConfirm.action.revoke')}
            </a>,
          );
        }
        return actions;
      },
    },
  ];

  return (
    <>
      <Tabs
        activeKey={status}
        onChange={(k) => {
          setStatus(k as any);
          setTimeout(() => actionRef.current?.reload(), 0);
        }}
        items={[
          { key: 'pending', label: <span><ClockCircleOutlined /> {t('pages.paymentConfirm.tab.pending')}</span> },
          { key: 'confirmed', label: <span><CheckCircleOutlined /> {t('pages.paymentConfirm.tab.confirmed')}</span> },
          { key: 'all', label: <span><AppstoreOutlined /> {t('pages.paymentConfirm.tab.all')}</span> },
        ]}
      />
      <ProTable
        headerTitle={t('pages.paymentConfirm.headerTitle')}
        actionRef={actionRef}
        rowKey="id"
        columns={columns}
        search={{ labelWidth: 80, defaultCollapsed: false }}
        scroll={{ x: 1600 }}
        params={{ status }}
        toolBarRender={() => [
          <Space key="summary" size={16} style={{ fontSize: 13 }}>
            <span>笔数：<Text strong>{summary.count}</Text></span>
            {summary.cny > 0 ? (
              <span>合计 ¥：<Text strong style={{ color: '#1677ff' }}>{summary.cny.toLocaleString()}</Text></span>
            ) : null}
            {summary.idr > 0 ? (
              <span>合计 Rp：<Text strong style={{ color: '#fa8c16' }}>{summary.idr.toLocaleString()}</Text></span>
            ) : null}
          </Space>,
        ]}
        request={async (params) => {
          const res: any = await getPendingPaymentsForFinance({ status });
          let data = res.data || [];
          const p = params as any;
          if (p.opportunity_name) {
            const q = String(p.opportunity_name).toLowerCase();
            data = data.filter((x: any) =>
              (x.opportunity_name || '').toLowerCase().includes(q),
            );
          }
          // 客户：按 customer_id 精确过滤（联想 Select 提交的就是 id）
          if (p.opp_customer_id) {
            const cid = Number(p.opp_customer_id);
            data = data.filter((x: any) => Number(x.opp_customer_id) === cid);
          }
          // 时间区间过滤（提交时间 / 确认时间 两个锚点都支持，分别取 created_at / confirmed_at）
          const filterByRange = (field: string, range: any) => {
            if (!Array.isArray(range) || range.length !== 2 || !range[0] || !range[1]) return;
            const start = dayjs(range[0]).startOf('day');
            const end = dayjs(range[1]).endOf('day');
            data = data.filter((x: any) => {
              const v = x[field];
              if (!v) return false;
              const t = dayjs(v);
              return t.isValid() && t.isAfter(start.subtract(1, 'ms')) && t.isBefore(end.add(1, 'ms'));
            });
          };
          filterByRange('created_at', p.submitted_range);
          filterByRange('confirmed_at', p.confirmed_range);
          // 统计：按币种汇总（已确认 → actual_amount 实际到账；待确认 → amount 应收；all → 用 actual_amount 兜底 amount）
          let cny = 0;
          let idr = 0;
          for (const r of data) {
            const useActual = r.status === 'confirmed';
            const amt = Number((useActual ? r.actual_amount : r.amount) || r.amount || 0);
            if (String(r.payment_method || '').startsWith('idr')) idr += amt;
            else cny += amt;
          }
          setSummary({ count: data.length, cny, idr });
          return { data, total: data.length, success: true };
        }}
        pagination={{ pageSize: 20 }}
      />

      <Modal
        title={
          current
            ? t('pages.paymentConfirm.confirmModal.title', { name: current.opportunity_name })
            : t('pages.paymentConfirm.action.confirm')
        }
        open={confirmOpen}
        onCancel={() => setConfirmOpen(false)}
        onOk={handleConfirm}
        okText={t('pages.paymentConfirm.action.confirm')}
        destroyOnClose
      >
        {current && (
          <div
            style={{
              marginBottom: 16,
              padding: 12,
              background: '#f5f7fa',
              borderRadius: 6,
              fontSize: 13,
            }}
          >
            <div>
              <strong>{current.opportunity_name}</strong>
              <span style={{ marginLeft: 12, color: '#666' }}>{current.customer_name}</span>
            </div>
            <div style={{ marginTop: 4, color: '#666' }}>
              <span>
                {t('pages.paymentConfirm.label.sales')}
                {current.opportunity_owner || '-'}
              </span>
              <span style={{ marginLeft: 16 }}>
                {t('pages.paymentConfirm.label.receivable')}
                <strong>
                  {current.payment_method?.startsWith('idr') ? 'Rp' : '¥'}{' '}
                  {Number(current.amount || 0).toLocaleString()}
                </strong>
              </span>
              <span style={{ marginLeft: 16 }}>
                {t('pages.paymentConfirm.label.paymentMethod')}
                {paymentMethodLabel(current.payment_method)}
              </span>
            </div>
            {current.account_company && (
              <div style={{ marginTop: 4, color: '#666' }}>
                {t('pages.paymentConfirm.label.paymentAccount')}
                {current.account_company}
                {current.account_bank ? ` - ${current.account_bank}` : ''}
                {current.account_number ? ` (${current.account_number})` : ''}
              </div>
            )}
          </div>
        )}
        <Form form={confirmForm} layout="vertical">
          <Form.Item
            label={t('pages.paymentConfirm.form.actualAmount')}
            name="actual_amount"
            extra={t('pages.paymentConfirm.form.actualAmountHint')}
          >
            <InputNumber
              style={{ width: '100%' }}
              min={0}
              precision={2}
              placeholder={t('pages.paymentConfirm.form.actualAmountPlaceholder')}
            />
          </Form.Item>
          <Form.Item shouldUpdate noStyle>
            {() => {
              const actual = Number(confirmForm.getFieldValue('actual_amount') || 0);
              const receivable = Number(current?.amount || 0);
              if (!current || actual <= 0 || actual >= receivable - 0.001) return null;
              const cs = current.payment_method?.startsWith('idr') ? 'Rp' : '¥';
              const shortfall = receivable - actual;
              return (
                <div style={{ marginBottom: 12, padding: 10, background: '#fff1f0', border: '1px solid #ffa39e', borderRadius: 4, fontSize: 13, color: '#cf1322' }}>
                  ⚠️ 实收 <b>{cs} {actual.toLocaleString()}</b> 少于应收 <b>{cs} {receivable.toLocaleString()}</b>，
                  差额 <b>{cs} {shortfall.toLocaleString()}</b> 将记为尾款，进入「尾款追踪」可催收。
                </div>
              );
            }}
          </Form.Item>
          <Form.Item label={t('pages.paymentConfirm.form.notes')} name="confirmation_notes">
            <Input.TextArea
              rows={3}
              placeholder={t('pages.paymentConfirm.form.notesPlaceholder')}
            />
          </Form.Item>
        </Form>
      </Modal>

      <Modal
        title={
          proofRow
            ? t('pages.paymentConfirm.proofModal.title', { name: proofRow.opportunity_name })
            : t('pages.paymentConfirm.proofModal.defaultTitle')
        }
        open={proofOpen}
        onCancel={() => setProofOpen(false)}
        footer={null}
        width={820}
        destroyOnClose
      >
        {/* 财务也能在此直接上传客户付款凭证（销售/财务两端都能上传） */}
        {proofRow && (
          <div style={{ marginBottom: 12, padding: 10, background: '#f6ffed', border: '1px solid #b7eb8f', borderRadius: 4 }}>
            <Space>
              <Upload
                name="file"
                action={`${API_BASE_URL}?action=uploadFile`}
                headers={{ Authorization: `Bearer ${localStorage.getItem('token') || ''}` }}
                data={{ opportunity_id: proofRow.opportunity_id, file_type: 'payment_proof', payment_id: proofRow.id }}
                showUploadList={false}
                onChange={(info: any) => {
                  if (info.file.status === 'done') {
                    if (info.file.response?.success !== false) {
                      message.success('上传成功');
                      actionRef.current?.reload();
                      // 刷新当前 modal 数据：从 reload 后的 row 拉
                      setTimeout(() => setProofOpen(false), 300);
                    } else {
                      message.error(info.file.response?.errorMessage || '上传失败');
                    }
                  } else if (info.file.status === 'error') {
                    message.error('上传失败');
                  }
                }}
              >
                <Button type="primary" size="small" icon={<UploadOutlined />}>上传凭证</Button>
              </Upload>
              <Text type="secondary" style={{ fontSize: 12 }}>财务/销售收到客户转账截图后在此上传，自动关联到本笔收款</Text>
            </Space>
          </div>
        )}
        {(() => {
          const proofs: any[] = proofRow?.proofs || [];
          if (proofs.length === 0) {
            return <Empty description={t('pages.paymentConfirm.proofModal.empty')} />;
          }
          const symbol = proofRow?.payment_method?.startsWith('idr') ? 'Rp' : '¥';
          return (
            <Image.PreviewGroup>
              <div
                style={{
                  display: 'grid',
                  gridTemplateColumns: 'repeat(auto-fill, minmax(220px, 1fr))',
                  gap: 12,
                }}
              >
                {proofs.map((p) => {
                  const url = fileUrl(p.file_path);
                  const isImg = isImagePath(p.file_path || p.file_name);
                  return (
                    <div
                      key={p.id}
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
                        {isImg ? (
                          <Image
                            src={url}
                            style={{ maxHeight: 180, maxWidth: '100%', objectFit: 'contain' }}
                          />
                        ) : (
                          <Text type="secondary" style={{ padding: 8, textAlign: 'center' }}>
                            {t('pages.paymentConfirm.proofModal.nonImageHint')}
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
                          title={p.file_name}
                        >
                          {p.file_name}
                        </div>
                        {p.amount > 0 ? (
                          <div style={{ color: '#666' }}>
                            {t('pages.paymentConfirm.proofModal.amount', {
                              amount: `${symbol} ${Number(p.amount).toLocaleString()}`,
                            })}
                          </div>
                        ) : null}
                        <div style={{ color: '#888' }}>
                          {t('pages.paymentConfirm.proofModal.uploadedAt', { at: p.created_at })}
                        </div>
                        <Space size={8} style={{ marginTop: 4 }}>
                          <a href={url} target="_blank" rel="noreferrer">
                            {t('pages.paymentConfirm.proofModal.download')}
                          </a>
                          <Popconfirm title="删除该凭证？" onConfirm={async () => {
                            try {
                              await deleteOpportunityFile(p.id);
                              message.success('已删除');
                              actionRef.current?.reload();
                              setProofOpen(false);
                            } catch (e: any) { message.error(e?.message || '删除失败'); }
                          }}>
                            <a style={{ color: '#ff4d4f' }}>删除</a>
                          </Popconfirm>
                        </Space>
                      </div>
                    </div>
                  );
                })}
              </div>
            </Image.PreviewGroup>
          );
        })()}
      </Modal>

      <Modal
        title={
          current
            ? t('pages.paymentConfirm.revokeModal.title', { name: current.opportunity_name })
            : t('pages.paymentConfirm.action.revoke')
        }
        open={revokeOpen}
        onCancel={() => setRevokeOpen(false)}
        onOk={handleRevoke}
        okText={t('pages.paymentConfirm.action.revoke')}
        okButtonProps={{ danger: true }}
        destroyOnClose
      >
        <div style={{ marginBottom: 12, color: '#faad14' }}>
          {t('pages.paymentConfirm.revokeModal.hint')}
        </div>
        <Form form={revokeForm} layout="vertical">
          <Form.Item
            label={t('pages.paymentConfirm.form.reason')}
            name="reason"
            rules={[
              { required: true, message: t('pages.paymentConfirm.form.reasonRequired') },
            ]}
          >
            <Input.TextArea
              rows={3}
              placeholder={t('pages.paymentConfirm.form.reasonPlaceholder')}
            />
          </Form.Item>
        </Form>
      </Modal>

      <Modal
        title={invoiceRow ? `收据详情：${invoiceRow.opportunity_name}` : '收据详情'}
        open={invoiceOpen}
        onCancel={() => setInvoiceOpen(false)}
        footer={null}
        width={720}
        destroyOnClose
      >
        {invoiceRow && (() => {
          const files = parseInvoiceFiles(invoiceRow.invoice_files);
          const st = (invoiceRow.invoice_status || '').toLowerCase();
          return (
            <div>
              <div style={{ marginBottom: 12 }}>
                <Space size={12}>
                  <span>状态：{st === 'issued' ? <Tag color="green">已发</Tag> : <Tag color="orange">待发</Tag>}</span>
                  {invoiceRow.invoice_issued_at ? <span>发出时间：{invoiceRow.invoice_issued_at}</span> : null}
                  {invoiceRow.invoice_issued_by_name ? <span>经办人：{invoiceRow.invoice_issued_by_name}</span> : null}
                </Space>
              </div>
              <div style={{ marginBottom: 12, padding: 10, background: '#fafafa', borderRadius: 4 }}>
                <div style={{ marginBottom: 4 }}><Text type="secondary">抬头</Text>：{invoiceRow.billing_company || '-'}</div>
                {invoiceRow.billing_tax_number ? <div style={{ marginBottom: 4 }}><Text type="secondary">税号</Text>：{invoiceRow.billing_tax_number}</div> : null}
                {invoiceRow.billing_address ? <div style={{ marginBottom: 4 }}><Text type="secondary">地址</Text>：{invoiceRow.billing_address}</div> : null}
                {invoiceRow.billing_phone ? <div style={{ marginBottom: 4 }}><Text type="secondary">电话</Text>：{invoiceRow.billing_phone}</div> : null}
                {invoiceRow.billing_bank_info ? <div style={{ marginBottom: 4 }}><Text type="secondary">开户行</Text>：{invoiceRow.billing_bank_info}</div> : null}
              </div>
              {files.length === 0 ? (
                <Empty description={st === 'issued' ? '已标记发出但未上传文件' : '尚未发出'} />
              ) : (
                <Image.PreviewGroup>
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(220px, 1fr))', gap: 12 }}>
                    {files.map((f: any, i: number) => {
                      const path = f.file_path || f.path || '';
                      const name = f.file_name || f.name || path.split('/').pop();
                      const url = fileUrl(path);
                      const isImg = isImagePath(path || name);
                      return (
                        <div key={i} style={{ border: '1px solid #f0f0f0', borderRadius: 6, padding: 8, background: '#fafafa' }}>
                          <div style={{ height: 180, background: '#fff', display: 'flex', alignItems: 'center', justifyContent: 'center', overflow: 'hidden', marginBottom: 6 }}>
                            {isImg ? <Image src={url} style={{ maxHeight: 180, maxWidth: '100%', objectFit: 'contain' }} /> : <Text type="secondary" style={{ padding: 8, textAlign: 'center' }}>非图片文件，请下载查看</Text>}
                          </div>
                          <div style={{ fontSize: 12 }}>
                            <div style={{ fontWeight: 500, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }} title={name}>{name}</div>
                            <a href={url} target="_blank" rel="noreferrer">下载</a>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </Image.PreviewGroup>
              )}
            </div>
          );
        })()}
      </Modal>
    </>
  );
};

export default PaymentConfirm;
