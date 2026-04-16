import {
  getPendingPaymentsForFinance,
  confirmOpportunityPayment,
  revokeOpportunityPayment,
} from '@/services/api';
import type { ActionType, ProColumns } from '@ant-design/pro-components';
import { ProTable } from '@ant-design/pro-components';
import {
  Tag,
  Button,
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

const paymentMethodLabels: Record<string, string> = {
  rmb_public: '人民币对公',
  rmb_private: '人民币对私',
  rmb_public_qr: '人民币对公二维码',
  rmb_private_qr: '人民币对私二维码',
  idr_public: '印尼盾对公',
  idr_private: '印尼盾对私',
  idr_qr: '印尼盾二维码',
};

const PaymentConfirm: React.FC = () => {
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
        message.success('已确认到账');
        setConfirmOpen(false);
        actionRef.current?.reload();
      } else {
        message.error(res.errorMessage || '确认失败');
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
        message.success('已撤销确认');
        setRevokeOpen(false);
        actionRef.current?.reload();
      } else {
        message.error(res.errorMessage || '撤销失败');
      }
    } catch {}
  };

  const columns: ProColumns[] = [
    {
      title: '状态',
      dataIndex: 'status',
      width: 90,
      search: false,
      render: (_, r) =>
        r.status === 'confirmed' ? (
          <Tag color="green">已确认</Tag>
        ) : (
          <Tag color="orange">待确认</Tag>
        ),
    },
    { title: '商机', dataIndex: 'opportunity_name', ellipsis: true, width: 200 },
    { title: '客户', dataIndex: 'customer_name', width: 160, ellipsis: true },
    { title: '销售', dataIndex: 'opportunity_owner', width: 100, search: false },
    {
      title: '付款比例',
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
      title: '应收金额',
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
      title: '实际到账',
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
              <Tooltip title="实际到账与录入金额不一致">
                <span style={{ marginLeft: 4 }}>⚠</span>
              </Tooltip>
            ) : null}
          </Text>
        );
      },
    },
    {
      title: '付款方式',
      dataIndex: 'payment_method',
      width: 130,
      search: false,
      render: (_, r) => paymentMethodLabels[r.payment_method] || r.payment_method || '-',
    },
    {
      title: '收款账户',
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
    { title: '提交时间', dataIndex: 'created_at', width: 160, search: false },
    {
      title: '确认人',
      dataIndex: 'confirmed_by_name',
      width: 110,
      search: false,
      render: (_, r) => r.confirmed_by_name || <span style={{ color: '#ccc' }}>-</span>,
    },
    {
      title: '确认时间',
      dataIndex: 'confirmed_at',
      width: 160,
      search: false,
      render: (_, r) => r.confirmed_at || <span style={{ color: '#ccc' }}>-</span>,
    },
    {
      title: '确认备注',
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
      title: '操作',
      valueType: 'option',
      width: 140,
      fixed: 'right',
      render: (_, r) => {
        if (r.status === 'pending') {
          return [
            <a key="confirm" onClick={() => openConfirm(r)}>
              确认到账
            </a>,
          ];
        }
        return [
          <a key="revoke" onClick={() => openRevoke(r)} style={{ color: '#ff4d4f' }}>
            撤销确认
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
          { key: 'pending', label: '待确认' },
          { key: 'confirmed', label: '已确认' },
          { key: 'all', label: '全部' },
        ]}
      />
      <ProTable
        headerTitle="客户收款确认"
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
        title={current ? `确认到账 - ${current.opportunity_name}` : '确认到账'}
        open={confirmOpen}
        onCancel={() => setConfirmOpen(false)}
        onOk={handleConfirm}
        okText="确认到账"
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
              <span>销售：{current.opportunity_owner || '-'}</span>
              <span style={{ marginLeft: 16 }}>
                应收：
                <strong>
                  {current.payment_method?.startsWith('idr') ? 'Rp' : '¥'}{' '}
                  {Number(current.amount || 0).toLocaleString()}
                </strong>
              </span>
              <span style={{ marginLeft: 16 }}>
                付款方式：{paymentMethodLabels[current.payment_method] || '-'}
              </span>
            </div>
            {current.account_company && (
              <div style={{ marginTop: 4, color: '#666' }}>
                收款账户：{current.account_company}
                {current.account_bank ? ` - ${current.account_bank}` : ''}
                {current.account_number ? ` (${current.account_number})` : ''}
              </div>
            )}
          </div>
        )}
        <Form form={confirmForm} layout="vertical">
          <Form.Item
            label="实际到账金额"
            name="actual_amount"
            extra="如与应收金额一致可直接确认；不一致请填入实际到账金额，系统会通知对应销售。"
          >
            <InputNumber
              style={{ width: '100%' }}
              min={0}
              precision={2}
              placeholder="默认等于应收金额"
            />
          </Form.Item>
          <Form.Item label="备注" name="confirmation_notes">
            <Input.TextArea rows={3} placeholder="可留空。差额原因/凭证编号等" />
          </Form.Item>
        </Form>
      </Modal>

      <Modal
        title={current ? `撤销确认 - ${current.opportunity_name}` : '撤销确认'}
        open={revokeOpen}
        onCancel={() => setRevokeOpen(false)}
        onOk={handleRevoke}
        okText="撤销确认"
        okButtonProps={{ danger: true }}
        destroyOnClose
      >
        <div style={{ marginBottom: 12, color: '#faad14' }}>
          撤销后该笔收款会回到「待确认」，并通知商机销售。
        </div>
        <Form form={revokeForm} layout="vertical">
          <Form.Item
            label="撤销原因"
            name="reason"
            rules={[{ required: true, message: '请填写撤销原因' }]}
          >
            <Input.TextArea rows={3} placeholder="例如：凭证核对有误 / 实际未到账 等" />
          </Form.Item>
        </Form>
      </Modal>
    </>
  );
};

export default PaymentConfirm;
