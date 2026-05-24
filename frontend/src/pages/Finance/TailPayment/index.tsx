import { getTailPayments, remindTailPayment, getCustomers } from '@/services/api';
import type { ActionType, ProColumns } from '@ant-design/pro-components';
import { ProTable } from '@ant-design/pro-components';
import { useIntl } from '@umijs/max';
import { Tag, Tabs, Tooltip, Typography, Modal, message, Progress, Select, Space, Segmented } from 'antd';
import {
  ClockCircleOutlined,
  ExclamationCircleOutlined,
  CheckCircleOutlined,
  AppstoreOutlined,
} from '@ant-design/icons';
import React, { useEffect, useRef, useState } from 'react';
import TailPaymentManageDrawer from './ManageDrawer';

const { Text } = Typography;

interface TailPaymentRow {
  id: number;
  name: string;
  owner: string;
  currency: string;
  customer_id?: number;
  customer_name: string;
  customer_short_name?: string;
  customer_group_name?: string;
  total_amount: number;
  paid_confirmed: number;
  remaining: number;
  delivery_completed_at: string;
  tail_payment_last_notified_at?: string | null;
  days_since_delivery: number | null;
  is_overdue: boolean;
  is_settled: boolean;
  delivered?: boolean;
  stage_label?: string;
}

const currencySymbol = (c?: string) => {
  if (!c) return '';
  if (c === 'CNY' || c === 'RMB') return '¥';
  if (c === 'IDR') return 'Rp';
  return c + ' ';
};

const TailPayment: React.FC = () => {
  const intl = useIntl();
  const t = (id: string, values?: Record<string, any>) => intl.formatMessage({ id }, values);
  const actionRef = useRef<ActionType>();
  const [status, setStatus] = useState<'pending' | 'overdue' | 'settled' | 'all'>('pending');
  // 「代收尾款」(pending) 下的子筛选：尾款（已交付）/ 交付中欠款 / 全部
  const [pendingStage, setPendingStage] = useState<'tail' | 'in_delivery' | 'all'>('all');
  // 列表顶部统计：当前过滤后的笔数 + 按币种分别合计应收/已收/未收
  const [summary, setSummary] = useState<{
    count: number;
    cny: { total: number; paid: number; remaining: number };
    idr: { total: number; paid: number; remaining: number };
  }>({ count: 0, cny: { total: 0, paid: 0, remaining: 0 }, idr: { total: 0, paid: 0, remaining: 0 } });

  const [manageRow, setManageRow] = useState<TailPaymentRow | null>(null);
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

  const handleRemind = (r: TailPaymentRow) => {
    Modal.confirm({
      title: t('pages.tailPayment.remindModal.title', { name: r.name }),
      content: (
        <div>
          <p>{t('pages.tailPayment.remindModal.body')}</p>
          <p style={{ color: '#faad14' }}>
            {t('pages.tailPayment.remindModal.currentPrefix')}
            <strong>
              {currencySymbol(r.currency)}
              {Number(r.remaining || 0).toLocaleString()}
            </strong>
            {t('pages.tailPayment.remindModal.deliveredFor', {
              days: r.days_since_delivery ?? '?',
            })}
          </p>
          {r.tail_payment_last_notified_at ? (
            <p style={{ color: '#999', fontSize: 12 }}>
              {t('pages.tailPayment.remindModal.lastAt', {
                at: r.tail_payment_last_notified_at,
              })}
            </p>
          ) : null}
        </div>
      ),
      okText: t('pages.tailPayment.remindModal.ok'),
      onOk: async () => {
        const res: any = await remindTailPayment(r.id);
        if (res.success) {
          message.success(t('pages.tailPayment.msg.sent'));
          actionRef.current?.reload();
        } else {
          message.error(res.errorMessage || t('pages.tailPayment.msg.sendFailed'));
        }
      },
    });
  };

  const columns: ProColumns<TailPaymentRow>[] = [
    {
      title: t('common.status'),
      dataIndex: 'is_settled',
      width: 100,
      search: false,
      render: (_, r) => {
        if (r.is_settled) return <Tag color="green">{t('pages.tailPayment.status.settled')}</Tag>;
        if (r.is_overdue) return <Tag color="red">{t('pages.tailPayment.status.overdue')}</Tag>;
        return <Tag color="orange">{t('pages.tailPayment.status.pending')}</Tag>;
      },
    },
    {
      title: '阶段',
      dataIndex: 'stage_label',
      width: 110,
      search: false,
      render: (_, r: any) => r.delivered
        ? <Tag color="blue">待尾款</Tag>
        : <Tag color="gold">交付中欠款</Tag>,
    },
    { title: t('pages.tailPayment.col.opportunity'), dataIndex: 'name', ellipsis: true, width: 220 },
    {
      title: t('pages.tailPayment.col.customer'),
      // 顶部搜索按 customer_id 精确过滤；列表渲染按 group_name → short_name → name 兜底
      dataIndex: 'customer_id',
      width: 200,
      ellipsis: true,
      renderFormItem: () => (
        <Select
          showSearch
          allowClear
          placeholder={t('pages.tailPayment.col.customer')}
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
    { title: t('pages.tailPayment.col.sales'), dataIndex: 'owner', width: 100, search: false },
    {
      title: t('pages.tailPayment.col.totalAmount'),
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
      title: t('pages.tailPayment.col.paidConfirmed'),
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
      title: t('pages.tailPayment.col.remaining'),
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
      title: t('pages.tailPayment.col.progress'),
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
      title: t('pages.tailPayment.col.deliveryCompleted'),
      dataIndex: 'delivery_completed_at',
      width: 120,
      search: false,
      render: (_, r) =>
        r.delivery_completed_at ? r.delivery_completed_at.split(' ')[0] : '-',
    },
    {
      title: t('pages.tailPayment.col.daysSince'),
      dataIndex: 'days_since_delivery',
      width: 80,
      search: false,
      align: 'right',
      render: (_, r) => {
        if (r.days_since_delivery == null) return '-';
        const label = t('pages.tailPayment.cell.daysSuffix', { days: r.days_since_delivery });
        if (r.is_settled) return <span style={{ color: '#999' }}>{label}</span>;
        if (r.days_since_delivery >= 30) {
          return <span style={{ color: '#ff4d4f', fontWeight: 600 }}>{label}</span>;
        }
        return <span>{label}</span>;
      },
    },
    {
      title: t('pages.tailPayment.col.lastReminder'),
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
          <span style={{ color: '#ccc' }}>{t('pages.tailPayment.cell.notReminded')}</span>
        ),
    },
    {
      title: t('common.actions'),
      valueType: 'option',
      width: 180,
      fixed: 'right',
      render: (_, r) => {
        const manageBtn = (
          <a key="manage" onClick={() => setManageRow(r)} style={{ fontWeight: 600 }}>
            管理
          </a>
        );
        if (r.is_settled) {
          return [manageBtn,
            <a
              key="view"
              href={`/opportunities?oppId=${r.id}&tab=invoice`}
              target="_blank"
              rel="noreferrer"
            >
              {t('pages.tailPayment.action.view')}
            </a>,
          ];
        }
        return [
          manageBtn,
          <a key="remind" onClick={() => handleRemind(r)}>
            {t('pages.tailPayment.action.remind')}
          </a>,
          <a
            key="view"
            href={`/opportunities?oppId=${r.id}&tab=invoice`}
            target="_blank"
            rel="noreferrer"
          >
            {t('pages.tailPayment.action.view')}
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
          { key: 'pending', label: <span><ClockCircleOutlined /> {t('pages.tailPayment.tab.pending')}</span> },
          { key: 'overdue', label: <span><ExclamationCircleOutlined /> {t('pages.tailPayment.tab.overdue')}</span> },
          { key: 'settled', label: <span><CheckCircleOutlined /> {t('pages.tailPayment.tab.settled')}</span> },
          { key: 'all', label: <span><AppstoreOutlined /> {t('pages.tailPayment.tab.all')}</span> },
        ]}
      />
      {status === 'pending' ? (
        <div style={{ marginBottom: 12 }}>
          <Segmented
            value={pendingStage}
            onChange={(v) => {
              setPendingStage(v as any);
              setTimeout(() => actionRef.current?.reload(), 0);
            }}
            options={[
              { label: '尾款', value: 'tail' },
              { label: '交付中欠款', value: 'in_delivery' },
              { label: '全部', value: 'all' },
            ]}
          />
        </div>
      ) : null}
      <ProTable<TailPaymentRow>
        headerTitle={t('pages.tailPayment.headerTitle')}
        actionRef={actionRef}
        rowKey="id"
        columns={columns}
        search={{ labelWidth: 80, defaultCollapsed: false }}
        scroll={{ x: 1800 }}
        params={{ status }}
        toolBarRender={() => [
          <Space key="summary" size={16} style={{ fontSize: 13 }}>
            <span>笔数：<Text strong>{summary.count}</Text></span>
            {(summary.cny.total > 0 || summary.cny.remaining > 0) ? (
              <span>
                ¥ 应收 <Text strong>{summary.cny.total.toLocaleString()}</Text>
                {' · '}已收 <Text strong style={{ color: '#52c41a' }}>{summary.cny.paid.toLocaleString()}</Text>
                {' · '}未收 <Text strong style={{ color: '#fa541c' }}>{summary.cny.remaining.toLocaleString()}</Text>
              </span>
            ) : null}
            {(summary.idr.total > 0 || summary.idr.remaining > 0) ? (
              <span>
                Rp 应收 <Text strong>{summary.idr.total.toLocaleString()}</Text>
                {' · '}已收 <Text strong style={{ color: '#52c41a' }}>{summary.idr.paid.toLocaleString()}</Text>
                {' · '}未收 <Text strong style={{ color: '#fa541c' }}>{summary.idr.remaining.toLocaleString()}</Text>
              </span>
            ) : null}
          </Space>,
        ]}
        request={async (params) => {
          const res: any = await getTailPayments({ status });
          let data: TailPaymentRow[] = res.data || [];
          const p = params as any;
          if (p.name) {
            const q = String(p.name).toLowerCase();
            data = data.filter((x) => (x.name || '').toLowerCase().includes(q));
          }
          if (p.customer_id) {
            const cid = Number(p.customer_id);
            data = data.filter((x) => Number(x.customer_id) === cid);
          }
          // 代收尾款下的子筛选：尾款(已交付完) / 交付中欠款(未交付完) / 全部
          if (status === 'pending' && pendingStage !== 'all') {
            data = pendingStage === 'tail'
              ? data.filter((x) => x.delivered === true)
              : data.filter((x) => x.delivered !== true);
          }
          // 汇总：按币种分别加总（CNY/RMB 算一档，IDR 算一档）
          const cny = { total: 0, paid: 0, remaining: 0 };
          const idr = { total: 0, paid: 0, remaining: 0 };
          for (const r of data) {
            const bucket = (r.currency === 'IDR') ? idr : cny;
            bucket.total += Number(r.total_amount || 0);
            bucket.paid += Number(r.paid_confirmed || 0);
            bucket.remaining += Number(r.remaining || 0);
          }
          setSummary({ count: data.length, cny, idr });
          return { data, total: data.length, success: true };
        }}
        pagination={{ pageSize: 20 }}
      />
      <TailPaymentManageDrawer
        open={!!manageRow}
        oppId={manageRow?.id || 0}
        oppName={manageRow?.name || ''}
        currency={manageRow?.currency || ''}
        onClose={() => setManageRow(null)}
        onChanged={() => actionRef.current?.reload()}
      />
    </>
  );
};

export default TailPayment;
