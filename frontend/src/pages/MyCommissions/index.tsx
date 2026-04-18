import {
  getCommissions,
  getCommissionSettlements,
  getCommissionSettlementDetail,
  getExecutorCommissions,
  getExecutorCommissionSettlements,
  getExecutorCommissionSettlementDetail,
} from '@/services/api';
import { API_BASE_URL } from '@/services/config';
import { useModel } from '@umijs/max';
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

  // ---- 列 ----
  const pendingColumns: ProColumns<AnyRow>[] =
    kind === 'sales'
      ? [
          { title: '商机', dataIndex: 'opp_name', ellipsis: true, width: 200 },
          { title: '客户', dataIndex: 'customer_name', ellipsis: true, width: 130 },
          {
            title: '收入',
            dataIndex: 'revenue',
            width: 120,
            align: 'right',
            render: (_, r) => fmt(r.currency, r.revenue),
          },
          {
            title: '毛利',
            dataIndex: 'gross_profit',
            width: 130,
            align: 'right',
            render: (_, r) => (
              <Text style={{ color: '#1677ff' }}>{fmt(r.currency, r.gross_profit)}</Text>
            ),
          },
          {
            title: '比例',
            dataIndex: 'commission_rate',
            width: 70,
            align: 'right',
            render: (_, r) => `${r.commission_rate}%`,
          },
          {
            title: '应发提成',
            dataIndex: 'commission',
            width: 140,
            align: 'right',
            render: (_, r) => (
              <Text strong style={{ color: '#52c41a' }}>
                {fmt(r.currency, r.commission)}
              </Text>
            ),
          },
          { title: '锁定时间', dataIndex: 'locked_at', width: 140 },
        ]
      : [
          { title: '商机', dataIndex: 'opp_name', ellipsis: true, width: 200 },
          { title: '服务项目', dataIndex: 'service_name', ellipsis: true, width: 180 },
          {
            title: '毛利分摊',
            dataIndex: 'gross_profit_share',
            width: 140,
            align: 'right',
            render: (_, r) => (
              <Text style={{ color: '#1677ff' }}>{fmt(r.currency, r.gross_profit_share)}</Text>
            ),
          },
          {
            title: '比例',
            dataIndex: 'commission_rate',
            width: 70,
            align: 'right',
            render: (_, r) => `${r.commission_rate}%`,
          },
          {
            title: '应发提成',
            dataIndex: 'commission',
            width: 140,
            align: 'right',
            render: (_, r) => (
              <Text strong style={{ color: '#52c41a' }}>
                {fmt(r.currency, r.commission)}
              </Text>
            ),
          },
          { title: '锁定时间', dataIndex: 'locked_at', width: 140 },
        ];

  const batchColumns: ProColumns<AnyRow>[] = [
    {
      title: '批次号',
      dataIndex: 'batch_no',
      width: 150,
      render: (_, r) => <Text code>{r.batch_no || `#${r.id}`}</Text>,
    },
    { title: '笔数', dataIndex: 'item_count', width: 70, align: 'right' },
    {
      title: '合计',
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
      title: '状态',
      dataIndex: 'status',
      width: 90,
      render: (_, r) =>
        r.status === 'pending_proof' ? (
          <Tag color="orange">结算中</Tag>
        ) : (
          <Tag color="green">已结算</Tag>
        ),
    },
    { title: '备注', dataIndex: 'notes', ellipsis: true },
    { title: '创建时间', dataIndex: 'created_at', width: 140 },
    ...(sub === 'settled'
      ? ([
          {
            title: '凭证',
            dataIndex: 'proof_files',
            width: 80,
            render: (_: any, r: any) => `${(r.proof_files || []).length} 张`,
          },
          { title: '结算时间', dataIndex: 'settled_at', width: 140 },
        ] as ProColumns<AnyRow>[])
      : []),
    {
      title: '操作',
      valueType: 'option',
      width: 110,
      fixed: 'right',
      render: (_, r) => [
        <a key="detail" onClick={() => openDetail(r)}>
          <EyeOutlined /> 明细
        </a>,
      ],
    },
  ];

  const subTabs = [
    { key: 'pending', label: <span><ClockCircleOutlined /> 待结算</span> },
    { key: 'in_progress', label: <span><DollarOutlined /> 结算中</span> },
    { key: 'settled', label: <span><CheckCircleOutlined /> 已结算</span> },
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
                  title={`${sub === 'pending' ? '待结算' : sub === 'in_progress' ? '结算中' : '已结算'} 合计 (${ccy})`}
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
              <Statistic title="合计" value={0} valueStyle={{ color: '#ccc' }} />
            </Card>
          </Col>
        )}
      </Row>

      <Tabs activeKey={sub} onChange={(k) => setSub(k as any)} items={subTabs} />

      {sub === 'pending' ? (
        items.length === 0 && !loading ? (
          <Empty description="暂无待结算记录" style={{ padding: 40 }} />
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
            toolBarRender={() => [<Button key="refresh" onClick={loadItems}>刷新</Button>]}
          />
        )
      ) : batches.length === 0 && !loading ? (
        <Empty
          description={sub === 'in_progress' ? '暂无结算中批次' : '暂无已结算批次'}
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
              刷新
            </Button>,
          ]}
        />
      )}

      <Drawer
        title={detailBatch ? `批次明细 · ${detailBatch.batch_no || '#' + detailBatch.id}` : '批次明细'}
        open={detailOpen}
        onClose={() => setDetailOpen(false)}
        width={880}
      >
        {detailBatch && (
          <>
            <Descriptions column={2} bordered size="small" style={{ marginBottom: 16 }}>
              <Descriptions.Item label="状态">
                {detailBatch.status === 'pending_proof' ? (
                  <Tag color="orange">结算中</Tag>
                ) : (
                  <Tag color="green">已结算</Tag>
                )}
              </Descriptions.Item>
              <Descriptions.Item label="币种">{detailBatch.currency}</Descriptions.Item>
              <Descriptions.Item label="合计">
                <Text strong style={{ color: '#52c41a' }}>
                  {fmt(detailBatch.currency, detailBatch.total_amount)}
                </Text>
              </Descriptions.Item>
              <Descriptions.Item label="笔数">{detailBatch.item_count}</Descriptions.Item>
              <Descriptions.Item label="创建">{detailBatch.created_at}</Descriptions.Item>
              <Descriptions.Item label="结算">
                {detailBatch.settled_at || '-'}
              </Descriptions.Item>
              <Descriptions.Item label="备注" span={2}>
                {detailBatch.notes || '-'}
              </Descriptions.Item>
            </Descriptions>

            {detailBatch.proof_files && detailBatch.proof_files.length > 0 && (
              <div style={{ marginBottom: 16 }}>
                <Text strong>转账凭证</Text>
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

            <Text strong>明细（{detailItems.length} 条）</Text>
            <ProTable<AnyRow>
              search={false}
              options={false}
              pagination={false}
              columns={
                kind === 'sales'
                  ? [
                      { title: '商机', dataIndex: 'opp_name', ellipsis: true },
                      { title: '客户', dataIndex: 'customer_name', width: 130 },
                      {
                        title: '毛利',
                        dataIndex: 'gross_profit',
                        width: 130,
                        align: 'right',
                        render: (_, r) => fmt(r.currency, r.gross_profit),
                      },
                      {
                        title: '比例',
                        dataIndex: 'commission_rate',
                        width: 70,
                        render: (_, r) => `${r.commission_rate}%`,
                      },
                      {
                        title: '提成',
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
                      { title: '商机', dataIndex: 'opp_name', ellipsis: true },
                      { title: '服务', dataIndex: 'service_name', ellipsis: true, width: 180 },
                      {
                        title: '毛利分摊',
                        dataIndex: 'gross_profit_share',
                        width: 140,
                        align: 'right',
                        render: (_, r) => fmt(r.currency, r.gross_profit_share),
                      },
                      {
                        title: '比例',
                        dataIndex: 'commission_rate',
                        width: 70,
                        render: (_, r) => `${r.commission_rate}%`,
                      },
                      {
                        title: '提成',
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
          这里展示你名下的提成 / 绩效结算记录，财务生成结算批次后你可在这里查看进度和转账凭证。
        </Text>
      </div>
      <Tabs
        activeKey={tab}
        onChange={(k) => setTab(k as any)}
        items={[
          { key: 'sales', label: <span><WalletOutlined /> 销售提成</span> },
          { key: 'executor', label: <span><ToolOutlined /> 执行提成</span> },
        ]}
      />
      {tab === 'sales' ? <SettlementPanel kind="sales" /> : <SettlementPanel kind="executor" />}
    </div>
  );
};

export default MyCommissions;
