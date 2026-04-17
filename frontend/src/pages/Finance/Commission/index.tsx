import {
  getCommissions,
  releaseCommission,
  adjustCommission,
} from '@/services/api';
import type { ProColumns } from '@ant-design/pro-components';
import { ProTable } from '@ant-design/pro-components';
import { useIntl } from '@umijs/max';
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
import {
  ClockCircleOutlined,
  CheckCircleOutlined,
  AppstoreOutlined,
} from '@ant-design/icons';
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
  const intl = useIntl();
  const t = (id: string, values?: Record<string, any>) => intl.formatMessage({ id }, values);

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
      message.success(t('pages.commission.msg.released'));
      setReleaseOpen(false);
      load();
    } else {
      message.error(res.errorMessage || t('pages.commission.msg.releaseFailed'));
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
      message.success(t('pages.commission.msg.adjusted'));
      setAdjustOpen(false);
      load();
    } else {
      message.error(res.errorMessage || t('pages.commission.msg.adjustFailed'));
    }
  };

  const columns: ProColumns<CommissionRow>[] = [
    {
      title: t('pages.commission.col.status'),
      dataIndex: 'released_at',
      width: 90,
      render: (_, r) =>
        r.released_at ? (
          <Tag color="green">{t('pages.commission.status.released')}</Tag>
        ) : (
          <Tag color="orange">{t('pages.commission.status.pending')}</Tag>
        ),
    },
    { title: t('pages.commission.col.opportunity'), dataIndex: 'opp_name', ellipsis: true, width: 220 },
    { title: t('pages.commission.col.customer'), dataIndex: 'customer_name', ellipsis: true, width: 140 },
    { title: t('pages.commission.col.sales'), dataIndex: 'owner', width: 100 },
    {
      title: t('pages.commission.col.revenue'),
      dataIndex: 'revenue',
      width: 140,
      align: 'right',
      render: (_, r) => fmt(r.currency, r.revenue),
    },
    {
      title: t('pages.commission.col.vendorCost'),
      dataIndex: 'vendor_cost',
      width: 140,
      align: 'right',
      render: (_, r) => (
        <Text style={{ color: '#fa541c' }}>-{fmt(r.currency, r.vendor_cost)}</Text>
      ),
    },
    {
      title: t('pages.commission.col.channelCost'),
      dataIndex: 'channel_cost',
      width: 120,
      align: 'right',
      render: (_, r) => (
        <Text style={{ color: '#fa541c' }}>-{fmt(r.currency, r.channel_cost)}</Text>
      ),
    },
    {
      title: t('pages.commission.col.grossProfit'),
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
      title: t('pages.commission.col.rate'),
      dataIndex: 'commission_rate',
      width: 70,
      align: 'right',
      render: (_, r) => `${r.commission_rate}%`,
    },
    {
      title: t('pages.commission.col.commission'),
      dataIndex: 'commission',
      width: 150,
      align: 'right',
      render: (_, r) => (
        <Text strong style={{ color: '#52c41a' }}>
          {fmt(r.currency, r.commission)}
        </Text>
      ),
    },
    { title: t('pages.commission.col.lockedAt'), dataIndex: 'locked_at', width: 140 },
    {
      title: t('pages.commission.col.releasedAt'),
      dataIndex: 'released_at',
      width: 140,
      render: (_, r) =>
        r.released_at ? (
          <div style={{ fontSize: 12 }}>
            <div>{r.released_at}</div>
            <div style={{ color: '#888' }}>
              {t('pages.commission.col.releasedBy', { name: r.released_by_name || '-' })}
            </div>
          </div>
        ) : (
          <Text type="secondary">-</Text>
        ),
    },
    {
      title: t('common.actions'),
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
              {t('pages.commission.action.viewOpportunity')}
            </a>,
          ];
        }
        return [
          <a key="release" onClick={() => openRelease(r)}>
            {t('pages.commission.action.release')}
          </a>,
          <a key="adjust" onClick={() => openAdjust(r)}>
            {t('pages.commission.action.adjust')}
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
          { key: 'pending_release', label: <span><ClockCircleOutlined /> {t('pages.commission.tab.pendingRelease')}</span> },
          { key: 'released', label: <span><CheckCircleOutlined /> {t('pages.commission.tab.released')}</span> },
          { key: 'all', label: <span><AppstoreOutlined /> {t('pages.commission.tab.all')}</span> },
        ]}
      />
      <ProTable<CommissionRow>
        headerTitle={t('pages.commission.headerTitle')}
        search={false}
        columns={columns}
        dataSource={rows}
        loading={loading}
        rowKey="id"
        pagination={{ pageSize: 20 }}
        scroll={{ x: 1700 }}
        toolBarRender={() => [
          <Button key="refresh" onClick={load}>
            {t('pages.commission.action.refresh')}
          </Button>,
        ]}
      />

      <Modal
        title={
          releaseRow
            ? t('pages.commission.release.title', { name: releaseRow.opp_name })
            : t('pages.commission.release.defaultTitle')
        }
        open={releaseOpen}
        onCancel={() => setReleaseOpen(false)}
        onOk={handleRelease}
        destroyOnClose
      >
        {releaseRow && (
          <div>
            <p>
              {t('pages.commission.release.salesLabel')}
              <strong>{releaseRow.owner}</strong>
            </p>
            <p>
              {t('pages.commission.release.amountLabel')}
              <strong style={{ color: '#52c41a' }}>
                {fmt(releaseRow.currency, releaseRow.commission)}
              </strong>
              {t('pages.commission.release.formula', {
                gross: fmt(releaseRow.currency, releaseRow.gross_profit),
                rate: releaseRow.commission_rate,
              })}
            </p>
            <Input.TextArea
              rows={3}
              placeholder={t('pages.commission.release.notesPlaceholder')}
              value={releaseNotes}
              onChange={(e) => setReleaseNotes(e.target.value)}
            />
          </div>
        )}
      </Modal>

      <Modal
        title={
          adjustRow
            ? t('pages.commission.adjust.title', { name: adjustRow.opp_name })
            : t('pages.commission.adjust.defaultTitle')
        }
        open={adjustOpen}
        onCancel={() => setAdjustOpen(false)}
        onOk={handleAdjust}
        width={560}
        destroyOnClose
      >
        {adjustRow && (
          <Space direction="vertical" size={12} style={{ width: '100%' }}>
            <div style={{ color: '#888', fontSize: 12 }}>
              {t('pages.commission.adjust.summary', {
                revenue: fmt(adjustRow.currency, adjustRow.revenue),
                cost: fmt(adjustRow.currency, adjustRow.vendor_cost),
              })}
            </div>
            <div>
              <div style={{ marginBottom: 4 }}>{t('pages.commission.adjust.channelCost')}</div>
              <InputNumber
                style={{ width: '100%' }}
                min={0}
                value={adjChannelCost}
                onChange={(v) => setAdjChannelCost(Number(v) || 0)}
                addonAfter={adjustRow.currency}
              />
            </div>
            <div>
              <div style={{ marginBottom: 4 }}>{t('pages.commission.adjust.rate')}</div>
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
              placeholder={t('pages.commission.adjust.notesPlaceholder')}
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
