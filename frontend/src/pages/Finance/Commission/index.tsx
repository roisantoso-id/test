import {
  getCommissions,
  releaseCommission,
  adjustCommission,
} from '@/services/api';
import type { ProColumns } from '@ant-design/pro-components';
import { ProTable } from '@ant-design/pro-components';
import {
  Button,
  Input,
  InputNumber,
  Modal,
  Space,
  Tabs,
  Tag,
  Typography,
  message,
} from 'antd';
import React, { useEffect, useState } from 'react';

const { Text } = Typography;

interface CommissionRow {
  id: number;
  opportunity_id: number;
  opp_name: string;
  customer_name: string;
  owner: string;
  currency: string;
  revenue: number;
  vendor_cost: number;
  channel_cost: number;
  gross_profit: number;
  commission_rate: number;
  commission: number;
  notes: string;
  locked_at: string;
  released_at: string | null;
  released_by_name: string;
  released_notes: string;
}

const fmt = (c: string, v: number) =>
  `${c || ''} ${Number(v || 0).toLocaleString(undefined, { maximumFractionDigits: 2 })}`;

const Commission: React.FC = () => {
  const [tab, setTab] = useState<'pending_release' | 'released' | 'all'>('pending_release');
  const [rows, setRows] = useState<CommissionRow[]>([]);
  const [loading, setLoading] = useState(false);

  const [releaseOpen, setReleaseOpen] = useState(false);
  const [releaseRow, setReleaseRow] = useState<CommissionRow | null>(null);
  const [releaseNotes, setReleaseNotes] = useState('');

  const [adjustOpen, setAdjustOpen] = useState(false);
  const [adjustRow, setAdjustRow] = useState<CommissionRow | null>(null);
  const [adjChannelCost, setAdjChannelCost] = useState<number | undefined>();
  const [adjRate, setAdjRate] = useState<number | undefined>();
  const [adjNotes, setAdjNotes] = useState('');

  const load = async () => {
    setLoading(true);
    try {
      const res: any = await getCommissions({ status: tab });
      setRows(res.data || []);
    } finally {
      setLoading(false);
    }
  };
  useEffect(() => {
    load();
  }, [tab]);

  const openRelease = (r: CommissionRow) => {
    setReleaseRow(r);
    setReleaseNotes('');
    setReleaseOpen(true);
  };
  const handleRelease = async () => {
    if (!releaseRow) return;
    const res: any = await releaseCommission({ id: releaseRow.id, notes: releaseNotes });
    if (res.success) {
      message.success('已标记发放');
      setReleaseOpen(false);
      load();
    } else {
      message.error(res.errorMessage || '发放失败');
    }
  };

  const openAdjust = (r: CommissionRow) => {
    setAdjustRow(r);
    setAdjChannelCost(Number(r.channel_cost) || 0);
    setAdjRate(Number(r.commission_rate) || 0);
    setAdjNotes(r.notes || '');
    setAdjustOpen(true);
  };
  const handleAdjust = async () => {
    if (!adjustRow) return;
    const res: any = await adjustCommission({
      id: adjustRow.id,
      channel_cost: Number(adjChannelCost) || 0,
      commission_rate: Number(adjRate) || 0,
      notes: adjNotes,
    });
    if (res.success) {
      message.success('已调整');
      setAdjustOpen(false);
      load();
    } else {
      message.error(res.errorMessage || '调整失败');
    }
  };

  const columns: ProColumns<CommissionRow>[] = [
    {
      title: '状态',
      dataIndex: 'released_at',
      width: 90,
      render: (_, r) =>
        r.released_at ? <Tag color="green">已发放</Tag> : <Tag color="orange">待发放</Tag>,
    },
    { title: '商机', dataIndex: 'opp_name', ellipsis: true, width: 220 },
    { title: '客户', dataIndex: 'customer_name', ellipsis: true, width: 140 },
    { title: '销售', dataIndex: 'owner', width: 100 },
    {
      title: '实际收款',
      dataIndex: 'revenue',
      width: 140,
      align: 'right',
      render: (_, r) => fmt(r.currency, r.revenue),
    },
    {
      title: '供应商成本',
      dataIndex: 'vendor_cost',
      width: 140,
      align: 'right',
      render: (_, r) => (
        <Text style={{ color: '#fa541c' }}>-{fmt(r.currency, r.vendor_cost)}</Text>
      ),
    },
    {
      title: '渠道分成',
      dataIndex: 'channel_cost',
      width: 120,
      align: 'right',
      render: (_, r) => (
        <Text style={{ color: '#fa541c' }}>-{fmt(r.currency, r.channel_cost)}</Text>
      ),
    },
    {
      title: '毛利',
      dataIndex: 'gross_profit',
      width: 150,
      align: 'right',
      render: (_, r) => (
        <Text strong style={{ color: r.gross_profit >= 0 ? '#1677ff' : '#ff4d4f' }}>
          {fmt(r.currency, r.gross_profit)}
        </Text>
      ),
    },
    {
      title: '系数',
      dataIndex: 'commission_rate',
      width: 70,
      align: 'right',
      render: (_, r) => `${r.commission_rate}%`,
    },
    {
      title: '提成',
      dataIndex: 'commission',
      width: 150,
      align: 'right',
      render: (_, r) => (
        <Text strong style={{ color: '#52c41a' }}>
          {fmt(r.currency, r.commission)}
        </Text>
      ),
    },
    { title: '锁定时间', dataIndex: 'locked_at', width: 140 },
    {
      title: '发放',
      dataIndex: 'released_at',
      width: 140,
      render: (_, r) =>
        r.released_at ? (
          <div style={{ fontSize: 12 }}>
            <div>{r.released_at}</div>
            <div style={{ color: '#888' }}>by {r.released_by_name || '-'}</div>
          </div>
        ) : (
          <Text type="secondary">-</Text>
        ),
    },
    {
      title: '操作',
      valueType: 'option',
      width: 140,
      fixed: 'right',
      render: (_, r) => {
        if (r.released_at) {
          return [
            <a
              key="view"
              href={`/opportunities?oppId=${r.opportunity_id}`}
              target="_blank"
              rel="noreferrer"
            >
              查看商机
            </a>,
          ];
        }
        return [
          <a key="release" onClick={() => openRelease(r)}>
            发放
          </a>,
          <a key="adjust" onClick={() => openAdjust(r)}>
            调整
          </a>,
        ];
      },
    },
  ];

  return (
    <>
      <Tabs
        activeKey={tab}
        onChange={(k) => setTab(k as any)}
        items={[
          { key: 'pending_release', label: '待发放' },
          { key: 'released', label: '已发放' },
          { key: 'all', label: '全部' },
        ]}
      />
      <ProTable<CommissionRow>
        headerTitle="商机毛利 & 销售提成"
        search={false}
        columns={columns}
        dataSource={rows}
        loading={loading}
        rowKey="id"
        pagination={{ pageSize: 20 }}
        scroll={{ x: 1700 }}
        toolBarRender={() => [
          <Button key="refresh" onClick={load}>
            刷新
          </Button>,
        ]}
      />

      <Modal
        title={releaseRow ? `发放提成 - ${releaseRow.opp_name}` : '发放提成'}
        open={releaseOpen}
        onCancel={() => setReleaseOpen(false)}
        onOk={handleRelease}
        destroyOnClose
      >
        {releaseRow && (
          <div>
            <p>
              销售：<strong>{releaseRow.owner}</strong>
            </p>
            <p>
              提成金额：
              <strong style={{ color: '#52c41a' }}>
                {fmt(releaseRow.currency, releaseRow.commission)}
              </strong>
              （毛利 {fmt(releaseRow.currency, releaseRow.gross_profit)} × {releaseRow.commission_rate}%）
            </p>
            <Input.TextArea
              rows={3}
              placeholder="备注（选填，如：已通过 XX 日的工资条发放、转账流水号等）"
              value={releaseNotes}
              onChange={(e) => setReleaseNotes(e.target.value)}
            />
          </div>
        )}
      </Modal>

      <Modal
        title={adjustRow ? `调整快照 - ${adjustRow.opp_name}` : '调整'}
        open={adjustOpen}
        onCancel={() => setAdjustOpen(false)}
        onOk={handleAdjust}
        width={560}
        destroyOnClose
      >
        {adjustRow && (
          <Space direction="vertical" size={12} style={{ width: '100%' }}>
            <div style={{ color: '#888', fontSize: 12 }}>
              收款 {fmt(adjustRow.currency, adjustRow.revenue)} / 供应商成本{' '}
              {fmt(adjustRow.currency, adjustRow.vendor_cost)}（不可修改）
            </div>
            <div>
              <div style={{ marginBottom: 4 }}>渠道分成金额</div>
              <InputNumber
                style={{ width: '100%' }}
                min={0}
                value={adjChannelCost}
                onChange={(v) => setAdjChannelCost(Number(v) || 0)}
                addonAfter={adjustRow.currency}
              />
            </div>
            <div>
              <div style={{ marginBottom: 4 }}>提成系数 (%)</div>
              <InputNumber
                style={{ width: '100%' }}
                min={0}
                max={100}
                step={0.5}
                value={adjRate}
                onChange={(v) => setAdjRate(Number(v) || 0)}
              />
            </div>
            <Input.TextArea
              rows={2}
              placeholder="备注（选填）"
              value={adjNotes}
              onChange={(e) => setAdjNotes(e.target.value)}
            />
          </Space>
        )}
      </Modal>
    </>
  );
};

export default Commission;
