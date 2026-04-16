import { getTailPayments, remindTailPayment } from '@/services/api';
import type { ActionType, ProColumns } from '@ant-design/pro-components';
import { ProTable } from '@ant-design/pro-components';
import { Tag, Tabs, Tooltip, Typography, Modal, message, Progress } from 'antd';
import React, { useRef, useState } from 'react';

const { Text } = Typography;

interface TailPaymentRow {
  id: number;
  name: string;
  owner: string;
  currency: string;
  customer_name: string;
  total_amount: number;
  paid_confirmed: number;
  remaining: number;
  delivery_completed_at: string;
  tail_payment_last_notified_at?: string | null;
  days_since_delivery: number | null;
  is_overdue: boolean;
  is_settled: boolean;
}

const currencySymbol = (c?: string) => {
  if (!c) return '';
  if (c === 'CNY' || c === 'RMB') return '¥';
  if (c === 'IDR') return 'Rp';
  return c + ' ';
};

const TailPayment: React.FC = () => {
  const actionRef = useRef<ActionType>();
  const [status, setStatus] = useState<'pending' | 'overdue' | 'settled' | 'all'>('pending');

  const handleRemind = (r: TailPaymentRow) => {
    Modal.confirm({
      title: `手动提醒 - ${r.name}`,
      content: (
        <div>
          <p>将向商机销售、销售经理、财务 发送站内信 + 企微消息，提醒跟进尾款。</p>
          <p style={{ color: '#faad14' }}>
            当前尾款：
            <strong>
              {currencySymbol(r.currency)}
              {Number(r.remaining || 0).toLocaleString()}
            </strong>
            （已交付 {r.days_since_delivery ?? '?'} 天）
          </p>
          {r.tail_payment_last_notified_at ? (
            <p style={{ color: '#999', fontSize: 12 }}>
              上次提醒：{r.tail_payment_last_notified_at}
            </p>
          ) : null}
        </div>
      ),
      okText: '发送提醒',
      onOk: async () => {
        const res: any = await remindTailPayment(r.id);
        if (res.success) {
          message.success('已发送提醒');
          actionRef.current?.reload();
        } else {
          message.error(res.errorMessage || '发送失败');
        }
      },
    });
  };

  const columns: ProColumns<TailPaymentRow>[] = [
    {
      title: '状态',
      dataIndex: 'is_settled',
      width: 100,
      search: false,
      render: (_, r) => {
        if (r.is_settled) return <Tag color="green">已结清</Tag>;
        if (r.is_overdue) return <Tag color="red">逾期</Tag>;
        return <Tag color="orange">待收</Tag>;
      },
    },
    { title: '商机', dataIndex: 'name', ellipsis: true, width: 220 },
    { title: '客户', dataIndex: 'customer_name', width: 160, ellipsis: true },
    { title: '销售', dataIndex: 'owner', width: 100, search: false },
    {
      title: '应收',
      dataIndex: 'total_amount',
      width: 140,
      search: false,
      align: 'right',
      render: (_, r) => (
        <Text>
          {currencySymbol(r.currency)}
          {Number(r.total_amount || 0).toLocaleString()}
        </Text>
      ),
    },
    {
      title: '已收',
      dataIndex: 'paid_confirmed',
      width: 140,
      search: false,
      align: 'right',
      render: (_, r) => (
        <Text style={{ color: '#52c41a' }}>
          {currencySymbol(r.currency)}
          {Number(r.paid_confirmed || 0).toLocaleString()}
        </Text>
      ),
    },
    {
      title: '尾款',
      dataIndex: 'remaining',
      width: 140,
      search: false,
      align: 'right',
      render: (_, r) => (
        <Text strong style={{ color: r.remaining > 0.001 ? '#fa541c' : '#999' }}>
          {currencySymbol(r.currency)}
          {Number(r.remaining || 0).toLocaleString()}
        </Text>
      ),
    },
    {
      title: '回款进度',
      dataIndex: 'progress',
      width: 160,
      search: false,
      render: (_, r) => {
        const pct = r.total_amount > 0 ? Math.min(100, Math.round((r.paid_confirmed / r.total_amount) * 100)) : 0;
        const color = r.is_settled ? '#52c41a' : r.is_overdue ? '#ff4d4f' : '#faad14';
        return <Progress percent={pct} strokeColor={color} size="small" />;
      },
    },
    {
      title: '交付完成',
      dataIndex: 'delivery_completed_at',
      width: 120,
      search: false,
      render: (_, r) =>
        r.delivery_completed_at ? r.delivery_completed_at.split(' ')[0] : '-',
    },
    {
      title: '距今',
      dataIndex: 'days_since_delivery',
      width: 80,
      search: false,
      align: 'right',
      render: (_, r) => {
        if (r.days_since_delivery == null) return '-';
        if (r.is_settled) return <span style={{ color: '#999' }}>{r.days_since_delivery} 天</span>;
        if (r.days_since_delivery >= 30) {
          return <span style={{ color: '#ff4d4f', fontWeight: 600 }}>{r.days_since_delivery} 天</span>;
        }
        return <span>{r.days_since_delivery} 天</span>;
      },
    },
    {
      title: '上次提醒',
      dataIndex: 'tail_payment_last_notified_at',
      width: 140,
      search: false,
      render: (_, r) =>
        r.tail_payment_last_notified_at ? (
          <Tooltip title={r.tail_payment_last_notified_at}>
            <span style={{ color: '#666', fontSize: 12 }}>
              {r.tail_payment_last_notified_at.split(' ')[0]}
            </span>
          </Tooltip>
        ) : (
          <span style={{ color: '#ccc' }}>未提醒</span>
        ),
    },
    {
      title: '操作',
      valueType: 'option',
      width: 140,
      fixed: 'right',
      render: (_, r) => {
        if (r.is_settled) {
          return [
            <a
              key="view"
              href={`/opportunities?oppId=${r.id}&tab=invoice`}
              target="_blank"
              rel="noreferrer"
            >
              查看
            </a>,
          ];
        }
        return [
          <a key="remind" onClick={() => handleRemind(r)}>
            提醒
          </a>,
          <a
            key="view"
            href={`/opportunities?oppId=${r.id}&tab=invoice`}
            target="_blank"
            rel="noreferrer"
          >
            查看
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
          { key: 'pending', label: '待收尾款' },
          { key: 'overdue', label: '逾期 30 天+' },
          { key: 'settled', label: '已结清' },
          { key: 'all', label: '全部' },
        ]}
      />
      <ProTable<TailPaymentRow>
        headerTitle="尾款追踪"
        actionRef={actionRef}
        rowKey="id"
        columns={columns}
        search={{ labelWidth: 80 }}
        scroll={{ x: 1800 }}
        params={{ status }}
        request={async (params) => {
          const res: any = await getTailPayments({ status });
          let data: TailPaymentRow[] = res.data || [];
          const p = params as any;
          if (p.name) {
            const q = String(p.name).toLowerCase();
            data = data.filter((x) => (x.name || '').toLowerCase().includes(q));
          }
          if (p.customer_name) {
            const q = String(p.customer_name).toLowerCase();
            data = data.filter((x) => (x.customer_name || '').toLowerCase().includes(q));
          }
          return { data, total: data.length, success: true };
        }}
        pagination={{ pageSize: 20 }}
      />
    </>
  );
};

export default TailPayment;
