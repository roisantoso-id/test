import {
  getCommissions,
  getCommissionSettlements,
  getCommissionSettlementDetail,
  getExecutorCommissions,
  getExecutorCommissionSettlements,
  getExecutorCommissionSettlementDetail,
} from '@/services/api';
import { API_BASE_URL } from '@/services/config';
import { useIntl, useModel } from '@umijs/max';
import type { ProColumns } from '@ant-design/pro-components';
import { ProTable } from '@ant-design/pro-components';
import {
  Tabs,
  Tag,
  Typography,
  Empty,
  Statistic,
  Row,
  Col,
  Card,
  Drawer,
  Descriptions,
  Space,
  Button,
} from 'antd';
import {
  ClockCircleOutlined,
  DollarOutlined,
  CheckCircleOutlined,
  UploadOutlined,
  EyeOutlined,
  WalletOutlined,
  ToolOutlined,
} from '@ant-design/icons';
import React, { useEffect, useMemo, useState } from 'react';

const { Text } = Typography;

const fmt = (c: string, v: number) =>
  `${c || ''} ${Number(v || 0).toLocaleString(undefined, { maximumFractionDigits: 2 })}`;

const fileUrl = (rel: string) =>
  `${API_BASE_URL}?action=serveFile&path=${encodeURIComponent(rel)}`;

interface AnyRow {
  id: number;
  currency: string;
  commission?: number;
  total_amount?: number;
  [k: string]: any;
}

/**
 * 通用「某类结算」Panel（销售提成 / 执行提成 同结构）
 * kind 用来切换 API 和标签文案
 */
const SettlementPanel: React.FC<{
  kind: 'sales' | 'executor';
}> = ({ kind }) => {
  const intl = useIntl();
  const t = (id: string, values?: Record<string, any>) => intl.formatMessage({ id }, values);

  const [sub, setSub] = useState<'pending' | 'in_progress' | 'settled'>('pending');

  const [items, setItems] = useState<AnyRow[]>([]);
  const [batches, setBatches] = useState<AnyRow[]>([]);
  const [loading, setLoading] = useState(false);

  const [detailOpen, setDetailOpen] = useState(false);
  const [detailBatch, setDetailBatch] = useState<any>(null);
  const [detailItems, setDetailItems] = useState<AnyRow[]>([]);

  const loadItems = async () => {
    setLoading(true);
    try {
      const res: any =
        kind === 'sales'
          ? await getCommissions({ status: 'pending_release' })
          : await getExecutorCommissions({ status: 'pending_release' });
      const all: any[] = res.data || [];
      // 排除已进入批次的
      setItems(
        all.filter(
          (r) => !r.released_at && (!r.settlement_batch_id || r.settlement_batch_id === 0),
        ),
      );
    } finally {
      setLoading(false);
    }
  };

  const loadBatches = async (status: 'pending_proof' | 'settled') => {
    setLoading(true);
    try {
      const res: any =
        kind === 'sales'
          ? await getCommissionSettlements({ status })
          : await getExecutorCommissionSettlements({ status });
      setBatches(res.data || []);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (sub === 'pending') loadItems();
    else loadBatches(sub === 'in_progress' ? 'pending_proof' : 'settled');
  }, [sub]);

  const openDetail = async (b: any) => {
    setDetailBatch(b);
    setDetailOpen(true);
    try {
      const res: any =
        kind === 'sales'
          ? await getCommissionSettlementDetail(b.id)
          : await getExecutorCommissionSettlementDetail(b.id);
      setDetailItems(res.items || []);
    } catch {
      setDetailItems([]);
    }
  };

  // ---- 顶部合计 ----
  const totals = useMemo(() => {
    const out: Record<string, number> = {};
    if (sub === 'pending') {
      items.forEach((r) => {
        const key = r.currency || 'IDR';
        out[key] = (out[key] || 0) + Number(r.commission || 0);
      });
    } else {
      batches.forEach((b) => {
        const key = b.currency || 'IDR';
        out[key] = (out[key] || 0) + Number(b.total_amount || 0);
      });
    }
    return out;
  }, [sub, items, batches]);

  const totalsTitle = (ccy: string) => {
    if (sub === 'pending') return t('pages.myCommissions.totals.pending', { currency: ccy });
    if (sub === 'in_progress') return t('pages.myCommissions.totals.inProgress', { currency: ccy });
    return t('pages.myCommissions.totals.settled', { currency: ccy });
  };

  // ---- 列 ----
  const pendingColumns: ProColumns<AnyRow>[] =
    kind === 'sales'
      ? [
          { title: t('pages.myCommissions.sales.col.opp'), dataIndex: 'opp_name', ellipsis: true, width: 200 },
          { title: t('pages.myCommissions.sales.col.customer'), dataIndex: 'customer_name', ellipsis: true, width: 130 },
          {
            title: t('pages.myCommissions.sales.col.revenue'),
            dataIndex: 'revenue',
            width: 120,
            align: 'right',
            render: (_, r) => fmt(r.currency, r.revenue),
          },
          {
            title: t('pages.myCommissions.sales.col.grossProfit'),
            dataIndex: 'gross_profit',
            width: 130,
            align: 'right',
            render: (_, r) => (
              <Text style={{ color: '#1677ff' }}>{fmt(r.currency, r.gross_profit)}</Text>
            ),
          },
          {
            title: t('pages.myCommissions.sales.col.rate'),
            dataIndex: 'commission_rate',
            width: 70,
            align: 'right',
            render: (_, r) => `${r.commission_rate}%`,
          },
          {
            title: t('pages.myCommissions.sales.col.commission'),
            dataIndex: 'commission',
            width: 140,
            align: 'right',
            render: (_, r) => (
              <Text strong style={{ color: '#52c41a' }}>
                {fmt(r.currency, r.commission)}
              </Text>
            ),
          },
          { title: t('pages.myCommissions.sales.col.lockedAt'), dataIndex: 'locked_at', width: 140 },
        ]
      : [
          { title: t('pages.myCommissions.exec.col.opp'), dataIndex: 'opp_name', ellipsis: true, width: 200 },
          { title: t('pages.myCommissions.exec.col.service'), dataIndex: 'service_name', ellipsis: true, width: 180 },
          {
            title: t('pages.myCommissions.exec.col.grossShare'),
            dataIndex: 'gross_profit_share',
            width: 140,
            align: 'right',
            render: (_, r) => (
              <Text style={{ color: '#1677ff' }}>{fmt(r.currency, r.gross_profit_share)}</Text>
            ),
          },
          {
            title: t('pages.myCommissions.exec.col.rate'),
            dataIndex: 'commission_rate',
            width: 70,
            align: 'right',
            render: (_, r) => `${r.commission_rate}%`,
          },
          {
            title: t('pages.myCommissions.exec.col.commission'),
            dataIndex: 'commission',
            width: 140,
            align: 'right',
            render: (_, r) => (
              <Text strong style={{ color: '#52c41a' }}>
                {fmt(r.currency, r.commission)}
              </Text>
            ),
          },
          { title: t('pages.myCommissions.exec.col.lockedAt'), dataIndex: 'locked_at', width: 140 },
        ];

  const batchColumns: ProColumns<AnyRow>[] = [
    {
      title: t('common.settlement.col.batchNo'),
      dataIndex: 'batch_no',
      width: 150,
      render: (_, r) => <Text code>{r.batch_no || `#${r.id}`}</Text>,
    },
    { title: t('common.settlement.col.itemCount'), dataIndex: 'item_count', width: 70, align: 'right' },
    {
      title: t('common.settlement.col.total'),
      dataIndex: 'total_amount',
      width: 160,
      align: 'right',
      render: (_, r) => (
        <Text strong style={{ color: '#52c41a' }}>
          {fmt(r.currency, r.total_amount)}
        </Text>
      ),
    },
    {
      title: t('common.settlement.col.status'),
      dataIndex: 'status',
      width: 110,
      render: (_, r) =>
        r.status === 'pending_proof' ? (
          <Tag color="orange">{t('common.settlement.status.inProgress')}</Tag>
        ) : (
          <Tag color="green">{t('common.settlement.status.settled')}</Tag>
        ),
    },
    { title: t('common.settlement.col.notes'), dataIndex: 'notes', ellipsis: true },
    { title: t('common.settlement.col.createdAt'), dataIndex: 'created_at', width: 140 },
    ...(sub === 'settled'
      ? ([
          {
            title: t('common.settlement.col.proof'),
            dataIndex: 'proof_files',
            width: 80,
            render: (_: any, r: any) => t('common.settlement.proofCount', { count: (r.proof_files || []).length }),
          },
          { title: t('common.settlement.col.settledAt'), dataIndex: 'settled_at', width: 140 },
        ] as ProColumns<AnyRow>[])
      : []),
    {
      title: t('common.settlement.col.operation'),
      valueType: 'option',
      width: 110,
      fixed: 'right',
      render: (_, r) => [
        <a key="detail" onClick={() => openDetail(r)}>
          <EyeOutlined /> {t('common.settlement.action.detail')}
        </a>,
      ],
    },
  ];

  const subTabs = [
    { key: 'pending', label: <span><ClockCircleOutlined /> {t('common.settlement.tab.pending')}</span> },
    { key: 'in_progress', label: <span><DollarOutlined /> {t('common.settlement.tab.inProgress')}</span> },
    { key: 'settled', label: <span><CheckCircleOutlined /> {t('common.settlement.tab.settled')}</span> },
  ];

  return (
    <>
      {/* 顶部合计卡片 */}
      <Row gutter={16} style={{ marginBottom: 16 }}>
        {Object.entries(totals).length > 0 ? (
          Object.entries(totals).map(([ccy, v]) => (
            <Col key={ccy}>
              <Card size="small" style={{ minWidth: 180 }}>
                <Statistic
                  title={totalsTitle(ccy)}
                  value={v}
                  precision={2}
                  valueStyle={{ color: '#52c41a' }}
                />
              </Card>
            </Col>
          ))
        ) : (
          <Col>
            <Card size="small" style={{ minWidth: 180 }}>
              <Statistic title={t('pages.myCommissions.totals.zero')} value={0} valueStyle={{ color: '#ccc' }} />
            </Card>
          </Col>
        )}
      </Row>

      <Tabs activeKey={sub} onChange={(k) => setSub(k as any)} items={subTabs} />

      {sub === 'pending' ? (
        items.length === 0 && !loading ? (
          <Empty description={t('pages.myCommissions.empty.pending')} style={{ padding: 40 }} />
        ) : (
          <ProTable<AnyRow>
            search={false}
            options={false}
            columns={pendingColumns}
            dataSource={items}
            loading={loading}
            rowKey="id"
            pagination={{ pageSize: 20 }}
            scroll={{ x: 1200 }}
            toolBarRender={() => [<Button key="refresh" onClick={loadItems}>{t('common.settlement.action.refresh')}</Button>]}
          />
        )
      ) : batches.length === 0 && !loading ? (
        <Empty
          description={sub === 'in_progress' ? t('pages.myCommissions.empty.inProgress') : t('pages.myCommissions.empty.settled')}
          style={{ padding: 40 }}
        />
      ) : (
        <ProTable<AnyRow>
          search={false}
          options={false}
          columns={batchColumns}
          dataSource={batches}
          loading={loading}
          rowKey="id"
          pagination={{ pageSize: 20 }}
          scroll={{ x: 1200 }}
          toolBarRender={() => [
            <Button
              key="refresh"
              onClick={() => loadBatches(sub === 'in_progress' ? 'pending_proof' : 'settled')}
            >
              {t('common.settlement.action.refresh')}
            </Button>,
          ]}
        />
      )}

      <Drawer
        title={detailBatch ? t('common.settlement.detail.title', { batchNo: detailBatch.batch_no || '#' + detailBatch.id }) : t('common.settlement.detail.defaultTitle')}
        open={detailOpen}
        onClose={() => setDetailOpen(false)}
        width={880}
      >
        {detailBatch && (
          <>
            <Descriptions column={2} bordered size="small" style={{ marginBottom: 16 }}>
              <Descriptions.Item label={t('common.settlement.col.status')}>
                {detailBatch.status === 'pending_proof' ? (
                  <Tag color="orange">{t('common.settlement.status.inProgress')}</Tag>
                ) : (
                  <Tag color="green">{t('common.settlement.status.settled')}</Tag>
                )}
              </Descriptions.Item>
              <Descriptions.Item label={t('common.settlement.col.currency')}>{detailBatch.currency}</Descriptions.Item>
              <Descriptions.Item label={t('common.settlement.col.total')}>
                <Text strong style={{ color: '#52c41a' }}>
                  {fmt(detailBatch.currency, detailBatch.total_amount)}
                </Text>
              </Descriptions.Item>
              <Descriptions.Item label={t('common.settlement.col.itemCount')}>{detailBatch.item_count}</Descriptions.Item>
              <Descriptions.Item label={t('common.settlement.detail.createLabel')}>{detailBatch.created_at}</Descriptions.Item>
              <Descriptions.Item label={t('common.settlement.detail.settleLabel')}>
                {detailBatch.settled_at || '-'}
              </Descriptions.Item>
              <Descriptions.Item label={t('common.settlement.col.notes')} span={2}>
                {detailBatch.notes || '-'}
              </Descriptions.Item>
            </Descriptions>

            {detailBatch.proof_files && detailBatch.proof_files.length > 0 && (
              <div style={{ marginBottom: 16 }}>
                <Text strong>{t('common.settlement.detail.proofList')}</Text>
                <div style={{ marginTop: 8 }}>
                  <Space wrap>
                    {detailBatch.proof_files.map((f: any) => (
                      <a key={f.id} href={fileUrl(f.path)} target="_blank" rel="noreferrer">
                        <UploadOutlined /> {f.name}
                      </a>
                    ))}
                  </Space>
                </div>
              </div>
            )}

            <Text strong>{t('common.settlement.detail.itemsCount', { count: detailItems.length })}</Text>
            <ProTable<AnyRow>
              search={false}
              options={false}
              pagination={false}
              columns={
                kind === 'sales'
                  ? [
                      { title: t('pages.myCommissions.detail.col.opp'), dataIndex: 'opp_name', ellipsis: true },
                      { title: t('pages.myCommissions.detail.col.customer'), dataIndex: 'customer_name', width: 130 },
                      {
                        title: t('pages.myCommissions.detail.col.grossProfit'),
                        dataIndex: 'gross_profit',
                        width: 130,
                        align: 'right',
                        render: (_, r) => fmt(r.currency, r.gross_profit),
                      },
                      {
                        title: t('pages.myCommissions.detail.col.rate'),
                        dataIndex: 'commission_rate',
                        width: 70,
                        render: (_, r) => `${r.commission_rate}%`,
                      },
                      {
                        title: t('pages.myCommissions.detail.col.commission'),
                        dataIndex: 'commission',
                        width: 130,
                        align: 'right',
                        render: (_, r) => (
                          <Text strong style={{ color: '#52c41a' }}>
                            {fmt(r.currency, r.commission)}
                          </Text>
                        ),
                      },
                    ]
                  : [
                      { title: t('pages.myCommissions.detail.col.opp'), dataIndex: 'opp_name', ellipsis: true },
                      { title: t('pages.myCommissions.detail.col.service'), dataIndex: 'service_name', ellipsis: true, width: 180 },
                      {
                        title: t('pages.myCommissions.detail.col.grossShare'),
                        dataIndex: 'gross_profit_share',
                        width: 140,
                        align: 'right',
                        render: (_, r) => fmt(r.currency, r.gross_profit_share),
                      },
                      {
                        title: t('pages.myCommissions.detail.col.rate'),
                        dataIndex: 'commission_rate',
                        width: 70,
                        render: (_, r) => `${r.commission_rate}%`,
                      },
                      {
                        title: t('pages.myCommissions.detail.col.commission'),
                        dataIndex: 'commission',
                        width: 130,
                        align: 'right',
                        render: (_, r) => (
                          <Text strong style={{ color: '#52c41a' }}>
                            {fmt(r.currency, r.commission)}
                          </Text>
                        ),
                      },
                    ]
              }
              dataSource={detailItems}
              rowKey="id"
              size="small"
              style={{ marginTop: 8 }}
            />
          </>
        )}
      </Drawer>
    </>
  );
};

const MyCommissions: React.FC = () => {
  const intl = useIntl();
  const t = (id: string, values?: Record<string, any>) => intl.formatMessage({ id }, values);

  const { initialState } = useModel('@@initialState');
  const currentUser = (initialState as any)?.currentUser;
  const role = currentUser?.role || '';

  // 推断默认 Tab：销售类角色进去先看销售提成；执行类角色先看执行提成
  const executorRoles = ['visa_team', 'legal_team', 'tax_team', 'dispatcher'];
  const defaultTab: 'sales' | 'executor' = executorRoles.includes(role) ? 'executor' : 'sales';
  const [tab, setTab] = useState<'sales' | 'executor'>(defaultTab);

  return (
    <div>
      <div style={{ marginBottom: 16 }}>
        <Text type="secondary">
          {t('pages.myCommissions.intro')}
        </Text>
      </div>
      <Tabs
        activeKey={tab}
        onChange={(k) => setTab(k as any)}
        items={[
          { key: 'sales', label: <span><WalletOutlined /> {t('pages.myCommissions.tab.sales')}</span> },
          { key: 'executor', label: <span><ToolOutlined /> {t('pages.myCommissions.tab.executor')}</span> },
        ]}
      />
      {tab === 'sales' ? <SettlementPanel kind="sales" /> : <SettlementPanel kind="executor" />}
    </div>
  );
};

export default MyCommissions;
