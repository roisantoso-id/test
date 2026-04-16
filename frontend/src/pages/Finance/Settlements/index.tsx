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
      title: `撤回成本 - ${cost.service_name}`,
      content: (
        <div>
          <p>
            撤回后将通知执行人（{cost.submitted_by_name || cost.assigned_to_name || '-'}）重新登记成本。
          </p>
          <Input.TextArea
            placeholder="撤回原因（必填）"
            onChange={(e) => (reason = e.target.value)}
            rows={3}
          />
        </div>
      ),
      okText: '确认撤回',
      okType: 'danger',
      onOk: async () => {
        if (!reason.trim()) {
          message.warning('请填写撤回原因');
          return Promise.reject();
        }
        const res: any = await cancelTaskCost({ id: cost.id, reason: reason.trim() });
        if (res.success) {
          message.success('已撤回，已通知执行人');
          if (detailVendor) await loadPending(detailVendor);
          await loadSummary();
        } else {
          message.error(res.errorMessage || '撤回失败');
        }
      },
    });
  };

  const openSettle = () => {
    if (selectedKeys.length === 0) {
      message.warning('请勾选至少一条成本明细');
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
        `已结算：${detailVendor.currency} ${Number(res.total || 0).toLocaleString()}（共 ${res.count} 条）`,
      );
      setSettleOpen(false);
      setDetailDrawerOpen(false);
      await loadSummary();
    } else {
      message.error(res.errorMessage || '结算失败');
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
    { title: '供应商', dataIndex: 'vendor_name', width: 200 },
    {
      title: '币种',
      dataIndex: 'currency',
      width: 80,
      render: (_, r) => <Tag color="blue">{r.currency}</Tag>,
    },
    {
      title: '待结算金额',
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
      title: '明细数',
      dataIndex: 'cost_count',
      width: 90,
      align: 'right',
      render: (_, r) => <Tag>{r.cost_count}</Tag>,
    },
    {
      title: '操作',
      valueType: 'option',
      width: 120,
      render: (_, r) => [
        <a key="detail" onClick={() => openDetailDrawer(r)}>
          查看 / 结算
        </a>,
      ],
    },
  ];

  const pendingColumns: ProColumns<PendingCostRow>[] = [
    { title: '商机', dataIndex: 'opp_name', ellipsis: true, width: 220 },
    { title: '服务', dataIndex: 'service_name', ellipsis: true, width: 200 },
    { title: '客户', dataIndex: 'customer_name', ellipsis: true, width: 140 },
    {
      title: '金额',
      dataIndex: 'amount',
      width: 130,
      align: 'right',
      render: (_, r) => (
        <Text strong>
          {r.currency} {Number(r.amount || 0).toLocaleString()}
        </Text>
      ),
    },
    { title: '执行人', dataIndex: 'submitted_by_name', width: 100 },
    { title: '登记时间', dataIndex: 'submitted_at', width: 140 },
    {
      title: '备注',
      dataIndex: 'notes',
      ellipsis: true,
      width: 180,
      render: (_, r) => r.notes || <Text type="secondary">-</Text>,
    },
    {
      title: '操作',
      valueType: 'option',
      width: 80,
      render: (_, r) => [
        <a key="cancel" style={{ color: '#ff4d4f' }} onClick={() => handleCancelCost(r)}>
          撤回
        </a>,
      ],
    },
  ];

  const historyColumns: ProColumns<SettlementRow>[] = [
    { title: '结算时间', dataIndex: 'settled_at', width: 140 },
    { title: '供应商', dataIndex: 'vendor_name', width: 180 },
    {
      title: '币种',
      dataIndex: 'currency',
      width: 80,
      render: (_, r) => <Tag color="blue">{r.currency}</Tag>,
    },
    {
      title: '金额',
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
      title: '明细数',
      dataIndex: 'cost_count',
      width: 80,
      align: 'right',
      render: (_, r) => <Tag>{r.cost_count}</Tag>,
    },
    { title: '操作人', dataIndex: 'settled_by_name', width: 100 },
    {
      title: '备注',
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
          明细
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
          { key: 'pending', label: '待结算' },
          { key: 'history', label: '结算历史' },
        ]}
      />

      {tab === 'pending' ? (
        <ProTable<SummaryRow>
          headerTitle="按供应商汇总待结算"
          search={false}
          columns={summaryColumns}
          dataSource={summary}
          loading={summaryLoading}
          rowKey={(r) => `${r.vendor_id}-${r.currency}`}
          pagination={false}
          toolBarRender={() => [
            <Button key="refresh" onClick={loadSummary}>
              刷新
            </Button>,
          ]}
        />
      ) : (
        <ProTable<SettlementRow>
          headerTitle="结算历史"
          search={false}
          columns={historyColumns}
          dataSource={history}
          loading={historyLoading}
          rowKey="id"
          pagination={{ pageSize: 20 }}
          toolBarRender={() => [
            <Button key="refresh" onClick={loadHistory}>
              刷新
            </Button>,
          ]}
        />
      )}

      <Drawer
        title={detailVendor ? `待结算明细 - ${detailVendor.vendor_name}` : '待结算明细'}
        open={detailDrawerOpen}
        onClose={() => setDetailDrawerOpen(false)}
        width={1000}
        extra={
          detailVendor ? (
            <Space>
              <Text type="secondary">
                已选 {selectedKeys.length} 条，合计 {detailVendor.currency}{' '}
                {totalSelected.toLocaleString()}
              </Text>
              <Button type="primary" onClick={openSettle} disabled={selectedKeys.length === 0}>
                标记为已结算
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
        title="确认结算"
        open={settleOpen}
        onCancel={() => setSettleOpen(false)}
        onOk={handleConfirmSettle}
        okText="确认已结算"
        destroyOnClose
      >
        {detailVendor && (
          <div>
            <p>
              供应商：<strong>{detailVendor.vendor_name}</strong>
            </p>
            <p>
              金额：
              <strong style={{ color: '#fa541c' }}>
                {detailVendor.currency} {totalSelected.toLocaleString()}
              </strong>
              （{selectedKeys.length} 条明细）
            </p>
            <Input.TextArea
              rows={3}
              placeholder="备注（选填，如：已通过 XX 银行转账、对方发票号等）"
              value={settleNotes}
              onChange={(e) => setSettleNotes(e.target.value)}
            />
          </div>
        )}
      </Modal>

      <Drawer
        title={historyDetail ? `结算明细 - ${historyDetail.vendor_name}` : '结算明细'}
        open={historyDetailOpen}
        onClose={() => setHistoryDetailOpen(false)}
        width={900}
      >
        {historyDetail && (
          <div style={{ marginBottom: 12 }}>
            <p>
              结算时间：<strong>{historyDetail.settled_at}</strong>
            </p>
            <p>
              金额：
              <strong style={{ color: '#52c41a' }}>
                {historyDetail.currency} {Number(historyDetail.total_amount || 0).toLocaleString()}
              </strong>
              （{historyDetail.cost_count} 条）
            </p>
            {historyDetail.notes ? <p>备注：{historyDetail.notes}</p> : null}
          </div>
        )}
        <Table
          rowKey="id"
          columns={[
            { title: '商机', dataIndex: 'opp_name', ellipsis: true, width: 220 },
            { title: '服务', dataIndex: 'service_name', ellipsis: true, width: 200 },
            { title: '客户', dataIndex: 'customer_name', ellipsis: true, width: 160 },
            {
              title: '金额',
              dataIndex: 'amount',
              align: 'right',
              width: 140,
              render: (v: any, r: any) => `${r.currency} ${Number(v || 0).toLocaleString()}`,
            },
            { title: '执行人', dataIndex: 'assigned_to_name', width: 100 },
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
