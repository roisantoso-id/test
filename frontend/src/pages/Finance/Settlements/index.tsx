import {
  getVendorSettlementSummary,
  getVendorPendingCosts,
  createVendorSettlement,
  getVendorSettlements,
  getSettlementDetails,
  cancelTaskCost,
} from '@/services/api';
import type { ProColumns } from '@ant-design/pro-components';
import { ProTable } from '@ant-design/pro-components';
import { useIntl } from '@umijs/max';
import {
  Button,
  Drawer,
  Input,
  Modal,
  Space,
  Table,
  Tabs,
  Tag,
  Typography,
  message,
} from 'antd';
import { ClockCircleOutlined, CheckCircleOutlined } from '@ant-design/icons';
import React, { useEffect, useState } from 'react';

const { Text } = Typography;

interface SummaryRow {
  vendor_id: number;
  vendor_name: string;
  currency: string;
  cost_count: number;
  total_amount: number;
}

interface PendingCostRow {
  id: number;
  vendor_id: number;
  amount: number;
  currency: string;
  notes: string;
  service_name: string;
  opportunity_name: string;
  opp_name: string;
  customer_name: string;
  submitted_by_name: string;
  submitted_at: string;
  assigned_to_name: string;
}

interface SettlementRow {
  id: number;
  vendor_id: number;
  vendor_name: string;
  currency: string;
  total_amount: number;
  cost_count: number;
  notes: string;
  settled_by_name: string;
  settled_at: string;
  created_at: string;
}

const Settlements: React.FC = () => {
  const intl = useIntl();
  const t = (id: string, values?: Record<string, any>) => intl.formatMessage({ id }, values);

  const [tab, setTab] = useState<'pending' | 'history'>('pending');

  // pending state
  const [summary, setSummary] = useState<SummaryRow[]>([]);
  const [summaryLoading, setSummaryLoading] = useState(false);
  const [detailDrawerOpen, setDetailDrawerOpen] = useState(false);
  const [detailVendor, setDetailVendor] = useState<SummaryRow | null>(null);
  const [pendingCosts, setPendingCosts] = useState<PendingCostRow[]>([]);
  const [pendingLoading, setPendingLoading] = useState(false);
  const [selectedKeys, setSelectedKeys] = useState<React.Key[]>([]);

  const [settleOpen, setSettleOpen] = useState(false);
  const [settleNotes, setSettleNotes] = useState('');

  // history state
  const [history, setHistory] = useState<SettlementRow[]>([]);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [historyDetailOpen, setHistoryDetailOpen] = useState(false);
  const [historyDetail, setHistoryDetail] = useState<any>(null);
  const [historyDetailItems, setHistoryDetailItems] = useState<any[]>([]);

  const loadSummary = async () => {
    setSummaryLoading(true);
    try {
      const res: any = await getVendorSettlementSummary();
      setSummary(res.data || []);
    } finally {
      setSummaryLoading(false);
    }
  };

  const loadPending = async (row: SummaryRow) => {
    setPendingLoading(true);
    setSelectedKeys([]);
    try {
      const res: any = await getVendorPendingCosts({
        vendor_id: row.vendor_id,
        currency: row.currency,
      });
      setPendingCosts(res.data || []);
    } finally {
      setPendingLoading(false);
    }
  };

  const loadHistory = async () => {
    setHistoryLoading(true);
    try {
      const res: any = await getVendorSettlements();
      setHistory(res.data || []);
    } finally {
      setHistoryLoading(false);
    }
  };

  useEffect(() => {
    if (tab === 'pending') loadSummary();
    else loadHistory();
  }, [tab]);

  const openDetailDrawer = async (row: SummaryRow) => {
    setDetailVendor(row);
    setDetailDrawerOpen(true);
    await loadPending(row);
  };

  const handleCancelCost = (cost: PendingCostRow) => {
    let reason = '';
    Modal.confirm({
      title: t('pages.settlements.cancel.title', { service: cost.service_name }),
      content: (
        <div>
          <p>
            {t('pages.settlements.cancel.body', {
              executor: cost.submitted_by_name || cost.assigned_to_name || '-',
            })}
          </p>
          <Input.TextArea
            placeholder={t('pages.settlements.cancel.reasonPlaceholder')}
            onChange={(e) => (reason = e.target.value)}
            rows={3}
          />
        </div>
      ),
      okText: t('pages.settlements.cancel.ok'),
      okType: 'danger',
      onOk: async () => {
        if (!reason.trim()) {
          message.warning(t('pages.settlements.msg.reasonRequired'));
          return Promise.reject();
        }
        const res: any = await cancelTaskCost({ id: cost.id, reason: reason.trim() });
        if (res.success) {
          message.success(t('pages.settlements.msg.cancelSuccess'));
          if (detailVendor) await loadPending(detailVendor);
          await loadSummary();
        } else {
          message.error(res.errorMessage || t('pages.settlements.msg.cancelFailed'));
        }
      },
    });
  };

  const openSettle = () => {
    if (selectedKeys.length === 0) {
      message.warning(t('pages.settlements.msg.selectAtLeastOne'));
      return;
    }
    setSettleNotes('');
    setSettleOpen(true);
  };

  const handleConfirmSettle = async () => {
    if (!detailVendor) return;
    const res: any = await createVendorSettlement({
      vendor_id: detailVendor.vendor_id,
      cost_ids: selectedKeys.map((k) => Number(k)),
      notes: settleNotes,
    });
    if (res.success) {
      message.success(
        t('pages.settlements.msg.settleSuccess', {
          currency: detailVendor.currency,
          amount: Number(res.total || 0).toLocaleString(),
          count: res.count,
        }),
      );
      setSettleOpen(false);
      setDetailDrawerOpen(false);
      await loadSummary();
    } else {
      message.error(res.errorMessage || t('pages.settlements.msg.settleFailed'));
    }
  };

  const openHistoryDetail = async (row: SettlementRow) => {
    setHistoryDetail(row);
    setHistoryDetailOpen(true);
    try {
      const res: any = await getSettlementDetails(row.id);
      setHistoryDetailItems(res.data || []);
    } catch {
      setHistoryDetailItems([]);
    }
  };

  const summaryColumns: ProColumns<SummaryRow>[] = [
    { title: t('pages.settlements.col.vendor'), dataIndex: 'vendor_name', width: 200 },
    {
      title: t('pages.settlements.col.currency'),
      dataIndex: 'currency',
      width: 80,
      render: (_, r) => <Tag color="blue">{r.currency}</Tag>,
    },
    {
      title: t('pages.settlements.col.pendingAmount'),
      dataIndex: 'total_amount',
      width: 180,
      align: 'right',
      render: (_, r) => (
        <Text strong style={{ color: '#fa541c', fontSize: 15 }}>
          {r.currency} {Number(r.total_amount || 0).toLocaleString()}
        </Text>
      ),
    },
    {
      title: t('pages.settlements.col.costCount'),
      dataIndex: 'cost_count',
      width: 90,
      align: 'right',
      render: (_, r) => <Tag>{r.cost_count}</Tag>,
    },
    {
      title: t('common.actions'),
      valueType: 'option',
      width: 120,
      render: (_, r) => [
        <a key="detail" onClick={() => openDetailDrawer(r)}>
          {t('pages.settlements.action.viewSettle')}
        </a>,
      ],
    },
  ];

  const pendingColumns: ProColumns<PendingCostRow>[] = [
    { title: t('pages.settlements.col.opportunity'), dataIndex: 'opp_name', ellipsis: true, width: 220 },
    { title: t('pages.settlements.col.service'), dataIndex: 'service_name', ellipsis: true, width: 200 },
    { title: t('pages.settlements.col.customer'), dataIndex: 'customer_name', ellipsis: true, width: 140 },
    {
      title: t('pages.settlements.col.amount'),
      dataIndex: 'amount',
      width: 130,
      align: 'right',
      render: (_, r) => (
        <Text strong>
          {r.currency} {Number(r.amount || 0).toLocaleString()}
        </Text>
      ),
    },
    { title: t('pages.settlements.col.executor'), dataIndex: 'submitted_by_name', width: 100 },
    { title: t('pages.settlements.col.submittedAt'), dataIndex: 'submitted_at', width: 140 },
    {
      title: t('pages.settlements.col.notes'),
      dataIndex: 'notes',
      ellipsis: true,
      width: 180,
      render: (_, r) => r.notes || <Text type="secondary">-</Text>,
    },
    {
      title: t('common.actions'),
      valueType: 'option',
      width: 80,
      render: (_, r) => [
        <a key="cancel" style={{ color: '#ff4d4f' }} onClick={() => handleCancelCost(r)}>
          {t('pages.settlements.action.cancel')}
        </a>,
      ],
    },
  ];

  const historyColumns: ProColumns<SettlementRow>[] = [
    { title: t('pages.settlements.col.settledAt'), dataIndex: 'settled_at', width: 140 },
    { title: t('pages.settlements.col.vendor'), dataIndex: 'vendor_name', width: 180 },
    {
      title: t('pages.settlements.col.currency'),
      dataIndex: 'currency',
      width: 80,
      render: (_, r) => <Tag color="blue">{r.currency}</Tag>,
    },
    {
      title: t('pages.settlements.col.amount'),
      dataIndex: 'total_amount',
      width: 160,
      align: 'right',
      render: (_, r) => (
        <Text strong style={{ color: '#52c41a' }}>
          {r.currency} {Number(r.total_amount || 0).toLocaleString()}
        </Text>
      ),
    },
    {
      title: t('pages.settlements.col.costCount'),
      dataIndex: 'cost_count',
      width: 80,
      align: 'right',
      render: (_, r) => <Tag>{r.cost_count}</Tag>,
    },
    { title: t('pages.settlements.col.operator'), dataIndex: 'settled_by_name', width: 100 },
    {
      title: t('pages.settlements.col.notes'),
      dataIndex: 'notes',
      ellipsis: true,
      width: 200,
      render: (_, r) => r.notes || <Text type="secondary">-</Text>,
    },
    {
      title: '',
      valueType: 'option',
      width: 80,
      render: (_, r) => [
        <a key="detail" onClick={() => openHistoryDetail(r)}>
          {t('pages.settlements.action.detail')}
        </a>,
      ],
    },
  ];

  const totalSelected = pendingCosts
    .filter((c) => selectedKeys.includes(c.id))
    .reduce((a, b) => a + Number(b.amount || 0), 0);

  return (
    <>
      <Tabs
        activeKey={tab}
        onChange={(k) => setTab(k as any)}
        items={[
          { key: 'pending', label: <span><ClockCircleOutlined /> {t('pages.settlements.tab.pending')}</span> },
          { key: 'history', label: <span><CheckCircleOutlined /> {t('pages.settlements.tab.history')}</span> },
        ]}
      />

      {tab === 'pending' ? (
        <ProTable<SummaryRow>
          headerTitle={t('pages.settlements.summary.headerTitle')}
          search={false}
          columns={summaryColumns}
          dataSource={summary}
          loading={summaryLoading}
          rowKey={(r) => `${r.vendor_id}-${r.currency}`}
          pagination={false}
          toolBarRender={() => [
            <Button key="refresh" onClick={loadSummary}>
              {t('pages.settlements.action.refresh')}
            </Button>,
          ]}
        />
      ) : (
        <ProTable<SettlementRow>
          headerTitle={t('pages.settlements.history.headerTitle')}
          search={false}
          columns={historyColumns}
          dataSource={history}
          loading={historyLoading}
          rowKey="id"
          pagination={{ pageSize: 20 }}
          toolBarRender={() => [
            <Button key="refresh" onClick={loadHistory}>
              {t('pages.settlements.action.refresh')}
            </Button>,
          ]}
        />
      )}

      <Drawer
        title={
          detailVendor
            ? t('pages.settlements.drawer.pendingTitle', { vendor: detailVendor.vendor_name })
            : t('pages.settlements.drawer.pendingDefaultTitle')
        }
        open={detailDrawerOpen}
        onClose={() => setDetailDrawerOpen(false)}
        width={1000}
        extra={
          detailVendor ? (
            <Space>
              <Text type="secondary">
                {t('pages.settlements.drawer.selectedSummary', {
                  count: selectedKeys.length,
                  currency: detailVendor.currency,
                  amount: totalSelected.toLocaleString(),
                })}
              </Text>
              <Button type="primary" onClick={openSettle} disabled={selectedKeys.length === 0}>
                {t('pages.settlements.action.markSettled')}
              </Button>
            </Space>
          ) : null
        }
      >
        <Table<PendingCostRow>
          rowKey="id"
          columns={pendingColumns as any}
          dataSource={pendingCosts}
          loading={pendingLoading}
          rowSelection={{
            selectedRowKeys: selectedKeys,
            onChange: (keys) => setSelectedKeys(keys),
          }}
          pagination={{ pageSize: 20 }}
          scroll={{ x: 1200 }}
        />
      </Drawer>

      <Modal
        title={t('pages.settlements.settle.title')}
        open={settleOpen}
        onCancel={() => setSettleOpen(false)}
        onOk={handleConfirmSettle}
        okText={t('pages.settlements.settle.okText')}
        destroyOnClose
      >
        {detailVendor && (
          <div>
            <p>
              {t('pages.settlements.settle.vendorLabel')}
              <strong>{detailVendor.vendor_name}</strong>
            </p>
            <p>
              {t('pages.settlements.settle.amountLabel')}
              <strong style={{ color: '#fa541c' }}>
                {detailVendor.currency} {totalSelected.toLocaleString()}
              </strong>
              {t('pages.settlements.settle.itemsCount', { count: selectedKeys.length })}
            </p>
            <Input.TextArea
              rows={3}
              placeholder={t('pages.settlements.settle.notesPlaceholder')}
              value={settleNotes}
              onChange={(e) => setSettleNotes(e.target.value)}
            />
          </div>
        )}
      </Modal>

      <Drawer
        title={
          historyDetail
            ? t('pages.settlements.drawer.historyTitle', { vendor: historyDetail.vendor_name })
            : t('pages.settlements.drawer.historyDefaultTitle')
        }
        open={historyDetailOpen}
        onClose={() => setHistoryDetailOpen(false)}
        width={900}
      >
        {historyDetail && (
          <div style={{ marginBottom: 12 }}>
            <p>
              {t('pages.settlements.drawer.settledAt')}
              <strong>{historyDetail.settled_at}</strong>
            </p>
            <p>
              {t('pages.settlements.drawer.amountLabel')}
              <strong style={{ color: '#52c41a' }}>
                {historyDetail.currency} {Number(historyDetail.total_amount || 0).toLocaleString()}
              </strong>
              {t('pages.settlements.drawer.itemsCount', { count: historyDetail.cost_count })}
            </p>
            {historyDetail.notes ? (
              <p>
                {t('pages.settlements.drawer.notesLabel')}
                {historyDetail.notes}
              </p>
            ) : null}
          </div>
        )}
        <Table
          rowKey="id"
          columns={[
            { title: t('pages.settlements.col.opportunity'), dataIndex: 'opp_name', ellipsis: true, width: 220 },
            { title: t('pages.settlements.col.service'), dataIndex: 'service_name', ellipsis: true, width: 200 },
            { title: t('pages.settlements.col.customer'), dataIndex: 'customer_name', ellipsis: true, width: 160 },
            {
              title: t('pages.settlements.col.amount'),
              dataIndex: 'amount',
              align: 'right',
              width: 140,
              render: (v: any, r: any) => `${r.currency} ${Number(v || 0).toLocaleString()}`,
            },
            { title: t('pages.settlements.col.executor'), dataIndex: 'assigned_to_name', width: 100 },
          ]}
          dataSource={historyDetailItems}
          pagination={false}
          scroll={{ x: 900 }}
        />
      </Drawer>
    </>
  );
};

export default Settlements;
