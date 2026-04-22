import {
  getVendorSettlementSummary,
  getVendorPendingCosts,
  createVendorSettlement,
  voidVendorSettlement,
  getVendorSettlements,
  getSettlementDetails,
  cancelTaskCost,
  deleteTaskCost,
} from '@/services/api';
import { API_BASE_URL } from '@/services/config';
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
  Upload,
  Descriptions,
  Popconfirm,
  message,
} from 'antd';
import {
  ClockCircleOutlined,
  CheckCircleOutlined,
  DollarOutlined,
  UploadOutlined,
  EyeOutlined,
} from '@ant-design/icons';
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

interface BatchRow {
  id: number;
  batch_no: string;
  vendor_id: number;
  vendor_name: string;
  currency: string;
  total_amount: number;
  cost_count: number;
  status: 'pending_proof' | 'settled';
  proof_files: { id: string; name: string; path: string; size?: number; uploaded_at?: string }[];
  notes: string;
  settled_by_name: string;
  settled_at: string | null;
  created_at: string;
  created_by_name: string;
}

const fileUrl = (rel: string) =>
  `${API_BASE_URL}?action=serveFile&path=${encodeURIComponent(rel)}`;

const Settlements: React.FC = () => {
  const intl = useIntl();
  const t = (id: string, values?: Record<string, any>) => intl.formatMessage({ id }, values);

  const [tab, setTab] = useState<'pending' | 'in_progress' | 'settled'>('pending');

  // ---- 待结算：按供应商汇总 + 明细勾选 ----
  const [summary, setSummary] = useState<SummaryRow[]>([]);
  const [summaryLoading, setSummaryLoading] = useState(false);
  const [detailDrawerOpen, setDetailDrawerOpen] = useState(false);
  const [detailVendor, setDetailVendor] = useState<SummaryRow | null>(null);
  const [pendingCosts, setPendingCosts] = useState<PendingCostRow[]>([]);
  const [pendingLoading, setPendingLoading] = useState(false);
  const [selectedKeys, setSelectedKeys] = useState<React.Key[]>([]);

  const [settleOpen, setSettleOpen] = useState(false);
  const [settleNotes, setSettleNotes] = useState('');

  // ---- 结算中 / 已结算 批次 ----
  const [batches, setBatches] = useState<BatchRow[]>([]);
  const [loadingBatches, setLoadingBatches] = useState(false);

  const [batchDetailOpen, setBatchDetailOpen] = useState(false);
  const [batchDetail, setBatchDetail] = useState<BatchRow | null>(null);
  const [batchItems, setBatchItems] = useState<any[]>([]);

  const [uploadBatchId, setUploadBatchId] = useState<number | null>(null);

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

  const loadBatches = async (status: 'pending_proof' | 'settled') => {
    setLoadingBatches(true);
    try {
      const res: any = await getVendorSettlements({ status });
      setBatches(res.data || []);
    } finally {
      setLoadingBatches(false);
    }
  };

  useEffect(() => {
    if (tab === 'pending') loadSummary();
    else loadBatches(tab === 'in_progress' ? 'pending_proof' : 'settled');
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
          <p>{t('pages.settlements.cancel.body', { submitter: cost.submitted_by_name || cost.assigned_to_name || '-' })}</p>
          <Input.TextArea
            placeholder={t('pages.settlements.cancel.reasonPlaceholder')}
            onChange={(e) => (reason = e.target.value)}
            rows={3}
          />
        </div>
      ),
      okText: t('pages.settlements.cancel.ok'),
      cancelText: t('common.settlement.action.cancel'),
      okType: 'danger',
      onOk: async () => {
        if (!reason.trim()) {
          message.warning(t('pages.settlements.cancel.reasonRequired'));
          return Promise.reject();
        }
        const res: any = await cancelTaskCost({ id: cost.id, reason: reason.trim() });
        if (res.success) {
          message.success(t('pages.settlements.cancel.success'));
          if (detailVendor) await loadPending(detailVendor);
          await loadSummary();
        } else {
          message.error(res.errorMessage || t('pages.settlements.cancel.failed'));
        }
      },
    });
  };

  const openSettle = () => {
    if (selectedKeys.length === 0) {
      message.warning(t('pages.settlements.settle.selectAtLeastOne'));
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
      message.success(t('common.settlement.msg.batchCreated', { batchNo: res.batch_no }));
      setSettleOpen(false);
      setDetailDrawerOpen(false);
      await loadSummary();
      setTab('in_progress');
    } else {
      message.error(res.errorMessage || t('common.settlement.msg.createFailed'));
    }
  };

  const handleVoid = async (batchId: number) => {
    const res: any = await voidVendorSettlement(batchId);
    if (res.success) {
      message.success(t('pages.settlements.settle.batchVoidedToPool'));
      loadBatches('pending_proof');
    } else {
      message.error(res.errorMessage || t('common.settlement.msg.voidFailed'));
    }
  };

  const openBatchDetail = async (row: BatchRow) => {
    setBatchDetail(row);
    setBatchDetailOpen(true);
    try {
      const res: any = await getSettlementDetails(row.id);
      setBatchItems(res.data || []);
    } catch {
      setBatchItems([]);
    }
  };

  const totalSelected = pendingCosts
    .filter((c) => selectedKeys.includes(c.id))
    .reduce((a, b) => a + Number(b.amount || 0), 0);

  // ---- 列定义 ----
  const summaryColumns: ProColumns<SummaryRow>[] = [
    { title: t('pages.settlements.col.vendorName'), dataIndex: 'vendor_name', width: 200 },
    {
      title: t('common.settlement.col.currency'),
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
      title: t('pages.settlements.col.count'),
      dataIndex: 'cost_count',
      width: 90,
      align: 'right',
      render: (_, r) => <Tag>{r.cost_count}</Tag>,
    },
    {
      title: t('common.settlement.col.operation'),
      valueType: 'option',
      width: 140,
      render: (_, r) => [
        <a key="detail" onClick={() => openDetailDrawer(r)}>
          {t('pages.settlements.action.viewCreate')}
        </a>,
      ],
    },
  ];

  const pendingColumns: ProColumns<PendingCostRow>[] = [
    { title: t('pages.settlements.pending.col.opp'), dataIndex: 'opp_name', ellipsis: true, width: 220 },
    { title: t('pages.settlements.pending.col.service'), dataIndex: 'service_name', ellipsis: true, width: 200 },
    { title: t('pages.settlements.pending.col.customer'), dataIndex: 'customer_name', ellipsis: true, width: 140 },
    {
      title: t('pages.settlements.pending.col.amount'),
      dataIndex: 'amount',
      width: 130,
      align: 'right',
      render: (_, r) => (
        <Text strong>
          {r.currency} {Number(r.amount || 0).toLocaleString()}
        </Text>
      ),
    },
    { title: t('pages.settlements.pending.col.submittedBy'), dataIndex: 'submitted_by_name', width: 100 },
    { title: t('pages.settlements.pending.col.submittedAt'), dataIndex: 'submitted_at', width: 140 },
    { title: t('pages.settlements.pending.col.notes'), dataIndex: 'notes', ellipsis: true, width: 180, render: (_, r) => r.notes || <Text type="secondary">-</Text> },
    {
      title: t('common.settlement.col.operation'),
      valueType: 'option',
      width: 140,
      render: (_, r) => [
        <a key="cancel" style={{ color: '#faad14' }} onClick={() => handleCancelCost(r)}>
          {t('pages.settlements.pending.op.cancel')}
        </a>,
        <Popconfirm
          key="del"
          title="直接删除这条成本？"
          description="不通知执行人，也不留撤回原因。用于明显的录入错误。"
          okText="确认删除"
          okButtonProps={{ danger: true }}
          onConfirm={async () => {
            const res: any = await deleteTaskCost(r.id);
            if (res?.success) {
              message.success('已删除');
              if (detailVendor) await loadPending(detailVendor);
              await loadSummary();
            } else {
              message.error(res?.errorMessage || '删除失败');
            }
          }}
        >
          <a style={{ color: '#ff4d4f' }}>删除</a>
        </Popconfirm>,
      ],
    },
  ];

  const batchColumns: ProColumns<BatchRow>[] = [
    { title: t('common.settlement.col.batchNo'), dataIndex: 'batch_no', width: 150, render: (_, r) => <Text code>{r.batch_no || `#${r.id}`}</Text> },
    { title: t('pages.settlements.batch.col.vendor'), dataIndex: 'vendor_name', width: 180 },
    {
      title: t('common.settlement.col.currency'),
      dataIndex: 'currency',
      width: 80,
      render: (_, r) => <Tag color="blue">{r.currency}</Tag>,
    },
    {
      title: t('common.settlement.col.total'),
      dataIndex: 'total_amount',
      width: 160,
      align: 'right',
      render: (_, r) => (
        <Text strong style={{ color: tab === 'in_progress' ? '#fa541c' : '#52c41a' }}>
          {r.currency} {Number(r.total_amount || 0).toLocaleString()}
        </Text>
      ),
    },
    { title: t('common.settlement.col.itemCount'), dataIndex: 'cost_count', width: 70, align: 'right' },
    { title: t('common.settlement.col.notes'), dataIndex: 'notes', ellipsis: true },
    { title: t('common.settlement.col.createdBy'), dataIndex: 'created_by_name', width: 100 },
    { title: t('common.settlement.col.createdAt'), dataIndex: 'created_at', width: 140 },
    ...(tab === 'settled'
      ? ([
          {
            title: t('common.settlement.col.proof'),
            dataIndex: 'proof_files',
            width: 80,
            render: (_: any, r: BatchRow) => t('common.settlement.proofCount', { count: (r.proof_files || []).length }),
          },
          { title: t('common.settlement.col.settledAt'), dataIndex: 'settled_at', width: 140 },
          { title: t('common.settlement.col.settledBy'), dataIndex: 'settled_by_name', width: 100 },
        ] as ProColumns<BatchRow>[])
      : []),
    {
      title: t('common.settlement.col.operation'),
      valueType: 'option',
      width: 220,
      fixed: 'right',
      render: (_, r) => {
        const actions: React.ReactNode[] = [
          <a key="detail" onClick={() => openBatchDetail(r)}>
            <EyeOutlined /> {t('common.settlement.action.detail')}
          </a>,
        ];
        if (r.status === 'pending_proof') {
          actions.push(
            <a key="upload" onClick={() => setUploadBatchId(r.id)}>
              <UploadOutlined /> {t('common.settlement.action.uploadProof')}
            </a>,
          );
          actions.push(
            <Popconfirm
              key="void"
              title={t('common.settlement.voidConfirm.title')}
              description={t('common.settlement.voidConfirm.description')}
              onConfirm={() => handleVoid(r.id)}
              okText={t('common.settlement.action.voidConfirm')}
              cancelText={t('common.settlement.action.cancel')}
            >
              <a style={{ color: '#ff4d4f' }}>{t('common.settlement.action.void')}</a>
            </Popconfirm>,
          );
        }
        return actions;
      },
    },
  ];

  return (
    <>
      <Tabs
        activeKey={tab}
        onChange={(k) => setTab(k as any)}
        items={[
          { key: 'pending', label: <span><ClockCircleOutlined /> {t('common.settlement.tab.pending')}</span> },
          { key: 'in_progress', label: <span><DollarOutlined /> {t('common.settlement.tab.inProgress')}</span> },
          { key: 'settled', label: <span><CheckCircleOutlined /> {t('common.settlement.tab.settled')}</span> },
        ]}
      />

      {tab === 'pending' ? (
        <ProTable<SummaryRow>
          headerTitle={t('pages.settlements.summaryHeaderTitle')}
          search={false}
          columns={summaryColumns}
          dataSource={summary}
          loading={summaryLoading}
          rowKey={(r) => `${r.vendor_id}-${r.currency}`}
          pagination={false}
          toolBarRender={() => [
            <Button key="refresh" onClick={loadSummary}>{t('common.settlement.action.refresh')}</Button>,
          ]}
          options={false}
        />
      ) : (
        <ProTable<BatchRow>
          headerTitle={tab === 'in_progress' ? t('common.settlement.batch.inProgressTitle') : t('common.settlement.batch.settledTitle')}
          search={false}
          columns={batchColumns}
          dataSource={batches}
          loading={loadingBatches}
          rowKey="id"
          pagination={{ pageSize: 20 }}
          scroll={{ x: 1500 }}
          toolBarRender={() => [
            <Button key="refresh" onClick={() => loadBatches(tab === 'in_progress' ? 'pending_proof' : 'settled')}>
              {t('common.settlement.action.refresh')}
            </Button>,
          ]}
          options={false}
        />
      )}

      {/* 待结算：勾选生成批次 Drawer */}
      <Drawer
        title={detailVendor ? t('pages.settlements.drawer.title', { vendor: detailVendor.vendor_name }) : t('pages.settlements.drawer.defaultTitle')}
        open={detailDrawerOpen}
        onClose={() => setDetailDrawerOpen(false)}
        width={1000}
        extra={
          detailVendor ? (
            <Space>
              <Text type="secondary">
                {t('pages.settlements.drawer.selectedLabel', { count: selectedKeys.length, currency: detailVendor.currency, amount: totalSelected.toLocaleString() })}
              </Text>
              <Button type="primary" onClick={openSettle} disabled={selectedKeys.length === 0}>
                {t('common.settlement.action.createBatch')}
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

      {/* 确认生成 Modal */}
      <Modal
        title={t('pages.commission.create.title')}
        open={settleOpen}
        onCancel={() => setSettleOpen(false)}
        onOk={handleConfirmSettle}
        okText={t('common.settlement.action.confirmCreate')}
        cancelText={t('common.settlement.action.cancel')}
        destroyOnClose
      >
        {detailVendor && (
          <Descriptions column={1} bordered size="small" style={{ marginBottom: 12 }}>
            <Descriptions.Item label={t('pages.settlements.settle.labelVendor')}>{detailVendor.vendor_name}</Descriptions.Item>
            <Descriptions.Item label={t('pages.settlements.settle.labelCurrency')}>{detailVendor.currency}</Descriptions.Item>
            <Descriptions.Item label={t('pages.settlements.settle.labelCount')}>{selectedKeys.length}</Descriptions.Item>
            <Descriptions.Item label={t('pages.settlements.settle.labelTotal')}>
              <Text strong style={{ color: '#fa541c' }}>
                {detailVendor.currency} {totalSelected.toLocaleString()}
              </Text>
            </Descriptions.Item>
          </Descriptions>
        )}
        <Input.TextArea
          rows={3}
          placeholder={t('common.settlement.notesOptionalLong')}
          value={settleNotes}
          onChange={(e) => setSettleNotes(e.target.value)}
        />
      </Modal>

      {/* 上传凭证 Modal */}
      <Modal
        title={t('common.settlement.upload.title')}
        open={uploadBatchId !== null}
        onCancel={() => setUploadBatchId(null)}
        footer={null}
        destroyOnClose
      >
        <p style={{ color: '#888', marginBottom: 12 }}>
          {t('common.settlement.upload.hint')}
        </p>
        <Upload.Dragger
          name="files"
          multiple
          action={`${API_BASE_URL}?action=uploadVendorSettlementProof&batch_id=${uploadBatchId}`}
          headers={{ Authorization: `Bearer ${localStorage.getItem('token') || ''}` }}
          onChange={(info) => {
            const { status, response } = info.file;
            if (status === 'done') {
              if (response?.success) {
                message.success(t('common.settlement.upload.successMsg'));
                setUploadBatchId(null);
                loadBatches('pending_proof');
                setTab('settled');
              } else {
                message.error(response?.errorMessage || t('common.settlement.upload.failedMsg'));
              }
            } else if (status === 'error') {
              message.error(t('common.settlement.upload.failedMsg'));
            }
          }}
        >
          <p className="ant-upload-drag-icon"><UploadOutlined /></p>
          <p className="ant-upload-text">{t('common.settlement.upload.dragText')}</p>
          <p className="ant-upload-hint">{t('common.settlement.upload.supportPdf')}</p>
        </Upload.Dragger>
      </Modal>

      {/* 批次明细 Drawer */}
      <Drawer
        title={batchDetail ? t('common.settlement.detail.title', { batchNo: batchDetail.batch_no || '#' + batchDetail.id }) : t('common.settlement.detail.defaultTitle')}
        open={batchDetailOpen}
        onClose={() => setBatchDetailOpen(false)}
        width={900}
      >
        {batchDetail && (
          <>
            <Descriptions column={2} bordered size="small" style={{ marginBottom: 16 }}>
              <Descriptions.Item label={t('pages.settlements.detail.vendorLabel')}>{batchDetail.vendor_name}</Descriptions.Item>
              <Descriptions.Item label={t('common.settlement.col.status')}>
                {batchDetail.status === 'pending_proof' ? (
                  <Tag color="orange">{t('common.settlement.status.inProgress')}</Tag>
                ) : (
                  <Tag color="green">{t('common.settlement.status.settled')}</Tag>
                )}
              </Descriptions.Item>
              <Descriptions.Item label={t('common.settlement.col.currency')}>{batchDetail.currency}</Descriptions.Item>
              <Descriptions.Item label={t('common.settlement.col.total')}>
                <Text strong style={{ color: '#52c41a' }}>
                  {batchDetail.currency} {Number(batchDetail.total_amount || 0).toLocaleString()}
                </Text>
              </Descriptions.Item>
              <Descriptions.Item label={t('common.settlement.detail.createLabel')}>
                {t('common.settlement.detail.creationCell', { time: batchDetail.created_at, name: batchDetail.created_by_name || '-' })}
              </Descriptions.Item>
              <Descriptions.Item label={t('common.settlement.detail.settleLabel')}>
                {batchDetail.settled_at ? t('common.settlement.detail.creationCell', { time: batchDetail.settled_at, name: batchDetail.settled_by_name || '-' }) : '-'}
              </Descriptions.Item>
              <Descriptions.Item label={t('common.settlement.col.notes')} span={2}>{batchDetail.notes || '-'}</Descriptions.Item>
            </Descriptions>

            {batchDetail.proof_files && batchDetail.proof_files.length > 0 && (
              <div style={{ marginBottom: 16 }}>
                <Text strong>{t('common.settlement.detail.proofList')}</Text>
                <div style={{ marginTop: 8 }}>
                  <Space wrap>
                    {batchDetail.proof_files.map((f) => (
                      <a key={f.id} href={fileUrl(f.path)} target="_blank" rel="noreferrer">
                        <UploadOutlined /> {f.name}
                      </a>
                    ))}
                  </Space>
                </div>
              </div>
            )}

            <Text strong>{t('common.settlement.detail.itemsCount', { count: batchItems.length })}</Text>
            <Table
              rowKey="id"
              size="small"
              style={{ marginTop: 8 }}
              columns={[
                { title: t('pages.settlements.detail.col.opp'), dataIndex: 'opp_name', ellipsis: true, width: 220 },
                { title: t('pages.settlements.detail.col.service'), dataIndex: 'service_name', ellipsis: true, width: 200 },
                { title: t('pages.settlements.detail.col.customer'), dataIndex: 'customer_name', ellipsis: true, width: 160 },
                {
                  title: t('pages.settlements.detail.col.amount'),
                  dataIndex: 'amount',
                  align: 'right',
                  width: 140,
                  render: (v: any, r: any) => `${r.currency} ${Number(v || 0).toLocaleString()}`,
                },
                { title: t('pages.settlements.detail.col.executor'), dataIndex: 'assigned_to_name', width: 100 },
              ]}
              dataSource={batchItems}
              pagination={false}
              scroll={{ x: 900 }}
            />
          </>
        )}
      </Drawer>
    </>
  );
};

export default Settlements;
