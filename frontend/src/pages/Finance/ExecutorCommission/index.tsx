import { getExecutorCommissions, releaseExecutorCommission } from '@/services/api';
import type { ProColumns } from '@ant-design/pro-components';
import { ProTable } from '@ant-design/pro-components';
import { useIntl, useModel } from '@umijs/max';
import {
  Button,
  Input,
  Modal,
  Space,
  Statistic,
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

interface Row {
  id: number;
  opportunity_id: number;
  task_id: number;
  executor_id: number;
  executor_name: string;
  currency: string;
  gross_profit_share: number;
  commission_rate: number;
  commission: number;
  notes: string;
  locked_at: string;
  released_at: string | null;
  released_by_name: string;
  released_notes: string;
  service_name: string;
  opportunity_name: string;
  opp_name: string;
  customer_name: string;
  opp_owner: string;
}

const fmt = (c: string, v: number) =>
  `${c || ''} ${Number(v || 0).toLocaleString(undefined, { maximumFractionDigits: 2 })}`;

const ExecutorCommission: React.FC = () => {
  const intl = useIntl();
  const t = (id: string, values?: Record<string, any>) => intl.formatMessage({ id }, values);

  const { initialState } = useModel('@@initialState');
  const currentUser = (initialState as any)?.currentUser;
  const role = currentUser?.role;
  const canRelease = role === 'admin' || role === 'finance_team';

  const [tab, setTab] = useState<'pending_release' | 'released' | 'all'>('pending_release');
  const [rows, setRows] = useState<Row[]>([]);
  const [loading, setLoading] = useState(false);

  const [releaseOpen, setReleaseOpen] = useState(false);
  const [releaseRow, setReleaseRow] = useState<Row | null>(null);
  const [releaseNotes, setReleaseNotes] = useState('');

  const load = async () => {
    setLoading(true);
    try {
      const res: any = await getExecutorCommissions({ status: tab });
      setRows(res.data || []);
    } finally {
      setLoading(false);
    }
  };
  useEffect(() => {
    load();
  }, [tab]);

  const openRelease = (r: Row) => {
    setReleaseRow(r);
    setReleaseNotes('');
    setReleaseOpen(true);
  };
  const handleRelease = async () => {
    if (!releaseRow) return;
    const res: any = await releaseExecutorCommission({
      id: releaseRow.id,
      notes: releaseNotes,
    });
    if (res.success) {
      message.success(t('pages.executorCommission.msg.released'));
      setReleaseOpen(false);
      load();
    } else {
      message.error(res.errorMessage || t('pages.executorCommission.msg.releaseFailed'));
    }
  };

  // 汇总（仅当前列表）
  const totals: Record<string, number> = {};
  rows.forEach((r) => {
    const key = r.currency || 'IDR';
    totals[key] = (totals[key] || 0) + Number(r.commission || 0);
  });

  const columns: ProColumns<Row>[] = [
    {
      title: t('pages.executorCommission.col.status'),
      dataIndex: 'released_at',
      width: 90,
      render: (_, r) =>
        r.released_at ? (
          <Tag color="green">{t('pages.executorCommission.status.released')}</Tag>
        ) : (
          <Tag color="orange">{t('pages.executorCommission.status.pending')}</Tag>
        ),
    },
    { title: t('pages.executorCommission.col.executor'), dataIndex: 'executor_name', width: 110 },
    { title: t('pages.executorCommission.col.opportunity'), dataIndex: 'opp_name', ellipsis: true, width: 220 },
    { title: t('pages.executorCommission.col.service'), dataIndex: 'service_name', ellipsis: true, width: 200 },
    { title: t('pages.executorCommission.col.sales'), dataIndex: 'opp_owner', width: 100 },
    {
      title: t('pages.executorCommission.col.grossShare'),
      dataIndex: 'gross_profit_share',
      width: 150,
      align: 'right',
      render: (_, r) => (
        <Text style={{ color: '#1677ff' }}>{fmt(r.currency, r.gross_profit_share)}</Text>
      ),
    },
    {
      title: t('pages.executorCommission.col.rate'),
      dataIndex: 'commission_rate',
      width: 70,
      align: 'right',
      render: (_, r) => `${r.commission_rate}%`,
    },
    {
      title: t('pages.executorCommission.col.commission'),
      dataIndex: 'commission',
      width: 150,
      align: 'right',
      render: (_, r) => (
        <Text strong style={{ color: '#52c41a' }}>
          {fmt(r.currency, r.commission)}
        </Text>
      ),
    },
    { title: t('pages.executorCommission.col.lockedAt'), dataIndex: 'locked_at', width: 140 },
    {
      title: t('pages.executorCommission.col.releasedAt'),
      dataIndex: 'released_at',
      width: 140,
      render: (_, r) =>
        r.released_at ? (
          <div style={{ fontSize: 12 }}>
            <div>{r.released_at}</div>
            <div style={{ color: '#888' }}>
              {t('pages.executorCommission.col.releasedBy', { name: r.released_by_name || '-' })}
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
        const actions: React.ReactNode[] = [
          <a
            key="view"
            href={`/opportunities?oppId=${r.opportunity_id}`}
            target="_blank"
            rel="noreferrer"
          >
            {t('pages.executorCommission.action.viewOpportunity')}
          </a>,
        ];
        if (!r.released_at && canRelease) {
          actions.unshift(
            <a key="release" onClick={() => openRelease(r)}>
              {t('pages.executorCommission.action.release')}
            </a>,
          );
        }
        return actions;
      },
    },
  ];

  return (
    <>
      <div style={{ marginBottom: 16, display: 'flex', gap: 16 }}>
        {Object.entries(totals).map(([ccy, v]) => (
          <Statistic
            key={ccy}
            title={t('pages.executorCommission.totalTitle', { currency: ccy })}
            value={v}
            precision={2}
            valueStyle={{ color: '#52c41a' }}
          />
        ))}
        {!canRelease && (
          <Text type="secondary" style={{ alignSelf: 'center' }}>
            {t('pages.executorCommission.personalHint')}
          </Text>
        )}
      </div>
      <Tabs
        activeKey={tab}
        onChange={(k) => setTab(k as any)}
        items={[
          { key: 'pending_release', label: <span><ClockCircleOutlined /> {t('pages.executorCommission.tab.pendingRelease')}</span> },
          { key: 'released', label: <span><CheckCircleOutlined /> {t('pages.executorCommission.tab.released')}</span> },
          { key: 'all', label: <span><AppstoreOutlined /> {t('pages.executorCommission.tab.all')}</span> },
        ]}
      />
      <ProTable<Row>
        headerTitle={t('pages.executorCommission.headerTitle')}
        search={false}
        columns={columns}
        dataSource={rows}
        loading={loading}
        rowKey="id"
        pagination={{ pageSize: 20 }}
        scroll={{ x: 1500 }}
        toolBarRender={() => [
          <Button key="refresh" onClick={load}>
            {t('pages.executorCommission.action.refresh')}
          </Button>,
        ]}
      />

      <Modal
        title={
          releaseRow
            ? t('pages.executorCommission.release.title', { service: releaseRow.service_name })
            : t('pages.executorCommission.release.defaultTitle')
        }
        open={releaseOpen}
        onCancel={() => setReleaseOpen(false)}
        onOk={handleRelease}
        destroyOnClose
      >
        {releaseRow && (
          <Space direction="vertical" size={12} style={{ width: '100%' }}>
            <div>
              {t('pages.executorCommission.release.executorLabel')}
              <strong>{releaseRow.executor_name}</strong>
            </div>
            <div>
              {t('pages.executorCommission.release.amountLabel')}
              <strong style={{ color: '#52c41a' }}>
                {fmt(releaseRow.currency, releaseRow.commission)}
              </strong>
              {t('pages.executorCommission.release.formula', {
                share: fmt(releaseRow.currency, releaseRow.gross_profit_share),
                rate: releaseRow.commission_rate,
              })}
            </div>
            <Input.TextArea
              rows={3}
              placeholder={t('pages.executorCommission.release.notesPlaceholder')}
              value={releaseNotes}
              onChange={(e) => setReleaseNotes(e.target.value)}
            />
          </Space>
        )}
      </Modal>
    </>
  );
};

export default ExecutorCommission;
