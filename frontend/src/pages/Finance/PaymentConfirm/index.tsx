import {
  getPendingPaymentsForFinance,
  confirmOpportunityPayment,
  revokeOpportunityPayment,
} from '@/services/api';
import type { ActionType, ProColumns } from '@ant-design/pro-components';
import { ProTable } from '@ant-design/pro-components';
import { useIntl } from '@umijs/max';
import {
  Tag,
  Modal,
  Form,
  InputNumber,
  Input,
  Tabs,
  message,
  Tooltip,
  Typography,
} from 'antd';
import React, { useRef, useState } from 'react';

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

  const [confirmOpen, setConfirmOpen] = useState(false);
  const [revokeOpen, setRevokeOpen] = useState(false);
  const [current, setCurrent] = useState<any>(null);
  const [confirmForm] = Form.useForm();
  const [revokeForm] = Form.useForm();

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
    { title: t('pages.paymentConfirm.col.opportunity'), dataIndex: 'opportunity_name', ellipsis: true, width: 200 },
    { title: t('pages.paymentConfirm.col.customer'), dataIndex: 'customer_name', width: 160, ellipsis: true },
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
      width: 140,
      fixed: 'right',
      render: (_, r) => {
        if (r.status === 'pending') {
          return [
            <a key="confirm" onClick={() => openConfirm(r)}>
              {t('pages.paymentConfirm.action.confirm')}
            </a>,
          ];
        }
        return [
          <a key="revoke" onClick={() => openRevoke(r)} style={{ color: '#ff4d4f' }}>
            {t('pages.paymentConfirm.action.revoke')}
          </a>,
        ];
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
          { key: 'pending', label: t('pages.paymentConfirm.tab.pending') },
          { key: 'confirmed', label: t('pages.paymentConfirm.tab.confirmed') },
          { key: 'all', label: t('pages.paymentConfirm.tab.all') },
        ]}
      />
      <ProTable
        headerTitle={t('pages.paymentConfirm.headerTitle')}
        actionRef={actionRef}
        rowKey="id"
        columns={columns}
        search={{ labelWidth: 80 }}
        scroll={{ x: 1600 }}
        params={{ status }}
        request={async (params) => {
          const res: any = await getPendingPaymentsForFinance({ status });
          let data = res.data || [];
          // Client-side filter by opportunity / customer name if provided
          const p = params as any;
          if (p.opportunity_name) {
            const q = String(p.opportunity_name).toLowerCase();
            data = data.filter((x: any) =>
              (x.opportunity_name || '').toLowerCase().includes(q),
            );
          }
          if (p.customer_name) {
            const q = String(p.customer_name).toLowerCase();
            data = data.filter((x: any) => (x.customer_name || '').toLowerCase().includes(q));
          }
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
    </>
  );
};

export default PaymentConfirm;
