import {
  getCommissions,
  adjustCommission,
  createCommissionSettlement,
  voidCommissionSettlement,
  getCommissionSettlements,
  getCommissionSettlementDetail,
} from '@/services/api';
import { API_BASE_URL } from '@/services/config';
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
  Upload,
  message,
  Drawer,
  Descriptions,
  Popconfirm,
} from 'antd';
import {
  ClockCircleOutlined,
  CheckCircleOutlined,
  UploadOutlined,
  DollarOutlined,
  EyeOutlined,
} from '@ant-design/icons';
import React, { useEffect, useMemo, useState } from 'react';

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
  settlement_batch_id: number;
}

interface BatchRow {
  id: number;
  batch_no: string;
  owner_name: string;
  currency: string;
  total_amount: number;
  item_count: number;
  status: 'pending_proof' | 'settled';
  proof_files: { id: string; name: string; path: string; size?: number; uploaded_at?: string }[];
  notes: string;
  created_at: string;
  created_by_name: string;
  settled_at: string | null;
  settled_by_name: string;
}

const fmt = (c: string, v: number) =>
  `${c || ''} ${Number(v || 0).toLocaleString(undefined, { maximumFractionDigits: 2 })}`;

const fileUrl = (rel: string) =>
  `${API_BASE_URL}?action=serveFile&path=${encodeURIComponent(rel)}`;

const Commission: React.FC = () => {
  const intl = useIntl();
  const t = (id: string, values?: Record<string, any>) => intl.formatMessage({ id }, values);

  const [tab, setTab] = useState<'pending' | 'in_progress' | 'settled'>('pending');

  // ---- 待结算明细 ----
  const [rows, setRows] = useState<CommissionRow[]>([]);
  const [loadingRows, setLoadingRows] = useState(false);
  const [selectedIds, setSelectedIds] = useState<number[]>([]);

  // ---- 结算中/已结算批次 ----
  const [batches, setBatches] = useState<BatchRow[]>([]);
  const [loadingBatches, setLoadingBatches] = useState(false);

  // ---- 生成结算单 ----
  const [createOpen, setCreateOpen] = useState(false);
  const [createNotes, setCreateNotes] = useState('');

  // ---- 批次明细 Drawer ----
  const [detailOpen, setDetailOpen] = useState(false);
  const [detailBatch, setDetailBatch] = useState<BatchRow | null>(null);
  const [detailItems, setDetailItems] = useState<CommissionRow[]>([]);

  // ---- 调整 ----
  const [adjustOpen, setAdjustOpen] = useState(false);
  const [adjustRow, setAdjustRow] = useState<CommissionRow | null>(null);
  const [adjChannelCost, setAdjChannelCost] = useState<number | undefined>();
  const [adjRate, setAdjRate] = useState<number | undefined>();
  const [adjNotes, setAdjNotes] = useState('');

  // ---- 上传凭证 ----
  const [uploadBatchId, setUploadBatchId] = useState<number | null>(null);

  const loadRows = async () => {
    setLoadingRows(true);
    try {
      const res: any = await getCommissions({ status: 'pending_release' });
      // 过滤已被批次占用的
      const all: CommissionRow[] = res.data || [];
      setRows(all.filter((r) => !r.released_at && (!r.settlement_batch_id || r.settlement_batch_id === 0)));
      setSelectedIds([]);
    } finally {
      setLoadingRows(false);
    }
  };

  const loadBatches = async (status: 'pending_proof' | 'settled') => {
    setLoadingBatches(true);
    try {
      const res: any = await getCommissionSettlements({ status });
      setBatches(res.data || []);
    } finally {
      setLoadingBatches(false);
    }
  };

  useEffect(() => {
    if (tab === 'pending') loadRows();
    else if (tab === 'in_progress') loadBatches('pending_proof');
    else loadBatches('settled');
  }, [tab]);

  // ---- 勾选汇总 ----
  const selectedSummary = useMemo(() => {
    const picked = rows.filter((r) => selectedIds.includes(r.id));
    const owners = new Set(picked.map((r) => r.owner));
    const currencies = new Set(picked.map((r) => r.currency || 'IDR'));
    const total = picked.reduce((sum, r) => sum + Number(r.commission || 0), 0);
    return {
      count: picked.length,
      owners: Array.from(owners),
      currencies: Array.from(currencies),
      total,
      owner: owners.size === 1 ? Array.from(owners)[0] : '',
      currency: currencies.size === 1 ? Array.from(currencies)[0] : '',
      mixed: owners.size > 1 || currencies.size > 1,
    };
  }, [rows, selectedIds]);

  const handleCreate = async () => {
    if (selectedIds.length === 0) return;
    if (selectedSummary.mixed) {
      message.warning(t('pages.commission.batch.mixedWarn'));
      return;
    }
    const res: any = await createCommissionSettlement({ item_ids: selectedIds, notes: createNotes });
    if (res.success) {
      message.success(t('common.settlement.msg.batchCreated', { batchNo: res.batch_no }));
      setCreateOpen(false);
      setCreateNotes('');
      loadRows();
      setTab('in_progress');
    } else {
      message.error(res.errorMessage || t('common.settlement.msg.createFailed'));
    }
  };

  const handleVoid = async (batchId: number) => {
    const res: any = await voidCommissionSettlement(batchId);
    if (res.success) {
      message.success(t('common.settlement.msg.batchVoidedToPool'));
      loadBatches('pending_proof');
    } else {
      message.error(res.errorMessage || t('common.settlement.msg.voidFailed'));
    }
  };

  const openDetail = async (b: BatchRow) => {
    setDetailBatch(b);
    setDetailOpen(true);
    try {
      const res: any = await getCommissionSettlementDetail(b.id);
      setDetailItems(res.items || []);
    } catch {
      setDetailItems([]);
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
      message.success(t('pages.commission.adjust.success'));
      setAdjustOpen(false);
      loadRows();
    } else {
      message.error(res.errorMessage || t('pages.commission.adjust.failed'));
    }
  };

  // ---- 待结算 列 ----
  const pendingColumns: ProColumns<CommissionRow>[] = [
    { title: t('pages.commission.pending.col.opp'), dataIndex: 'opp_name', ellipsis: true, width: 200 },
    { title: t('pages.commission.pending.col.customer'), dataIndex: 'customer_name', ellipsis: true, width: 130 },
    { title: t('pages.commission.pending.col.sales'), dataIndex: 'owner', width: 90 },
    {
      title: t('pages.commission.pending.col.revenue'),
      dataIndex: 'revenue',
      width: 120,
      align: 'right',
      render: (_, r) => fmt(r.currency, r.revenue),
    },
    {
      title: t('pages.commission.pending.col.grossProfit'),
      dataIndex: 'gross_profit',
      width: 130,
      align: 'right',
      render: (_, r) => (
        <Text strong style={{ color: r.gross_profit >= 0 ? '#1677ff' : '#ff4d4f' }}>
          {fmt(r.currency, r.gross_profit)}
        </Text>
      ),
    },
    { title: t('pages.commission.pending.col.rate'), dataIndex: 'commission_rate', width: 70, align: 'right', render: (_, r) => `${r.commission_rate}%` },
    {
      title: t('pages.commission.pending.col.commission'),
      dataIndex: 'commission',
      width: 140,
      align: 'right',
      render: (_, r) => <Text strong style={{ color: '#52c41a' }}>{fmt(r.currency, r.commission)}</Text>,
    },
    { title: t('pages.commission.pending.col.lockedAt'), dataIndex: 'locked_at', width: 140 },
    {
      title: t('pages.commission.pending.col.op'),
      valueType: 'option',
      width: 90,
      fixed: 'right',
      render: (_, r) => [
        <a key="adjust" onClick={() => openAdjust(r)}>{t('pages.commission.pending.op.adjust')}</a>,
      ],
    },
  ];

  // ---- 批次 列（结算中/已结算共用）----
  const batchColumns: ProColumns<BatchRow>[] = [
    { title: t('common.settlement.col.batchNo'), dataIndex: 'batch_no', width: 150, render: (_, r) => <Text code>{r.batch_no}</Text> },
    { title: t('pages.commission.batchCol.sales'), dataIndex: 'owner_name', width: 110 },
    { title: t('common.settlement.col.itemCount'), dataIndex: 'item_count', width: 70, align: 'right' },
    {
      title: t('common.settlement.col.total'),
      dataIndex: 'total_amount',
      width: 160,
      align: 'right',
      render: (_, r) => <Text strong style={{ color: '#52c41a' }}>{fmt(r.currency, r.total_amount)}</Text>,
    },
    { title: t('common.settlement.col.notes'), dataIndex: 'notes', ellipsis: true },
    { title: t('common.settlement.col.createdBy'), dataIndex: 'created_by_name', width: 100 },
    { title: t('common.settlement.col.createdAt'), dataIndex: 'created_at', width: 140 },
    ...(tab === 'settled'
      ? ([
          {
            title: t('common.settlement.col.proof'),
            dataIndex: 'proof_files',
            width: 100,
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
          <a key="detail" onClick={() => openDetail(r)}>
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

      {tab === 'pending' && (
        <>
          {selectedIds.length > 0 && (
            <div
              style={{
                marginBottom: 12,
                padding: '10px 16px',
                background: '#e6f4ff',
                border: '1px solid #91caff',
                borderRadius: 6,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
              }}
            >
              <div>
                {t('pages.commission.selected.summary', {
                  count: selectedSummary.count,
                  owner: selectedSummary.owner || t('pages.commission.selected.mixed'),
                  currency: selectedSummary.currency || t('pages.commission.selected.mixed'),
                  total: selectedSummary.currency ? fmt(selectedSummary.currency, selectedSummary.total) : '-',
                })}
              </div>
              <Space>
                <Button onClick={() => setSelectedIds([])}>{t('common.settlement.action.clear')}</Button>
                <Button
                  type="primary"
                  disabled={selectedSummary.mixed}
                  onClick={() => setCreateOpen(true)}
                >
                  {t('common.settlement.action.createBatch')}
                </Button>
              </Space>
            </div>
          )}
          <ProTable<CommissionRow>
            headerTitle={t('pages.commission.pendingHeader')}
            search={false}
            columns={pendingColumns}
            dataSource={rows}
            loading={loadingRows}
            rowKey="id"
            rowSelection={{
              selectedRowKeys: selectedIds,
              onChange: (keys) => setSelectedIds(keys.map((k) => Number(k))),
            }}
            pagination={{ pageSize: 20 }}
            scroll={{ x: 1200 }}
            toolBarRender={() => [<Button key="refresh" onClick={loadRows}>{t('common.settlement.action.refresh')}</Button>]}
            options={false}
          />
        </>
      )}

      {tab !== 'pending' && (
        <ProTable<BatchRow>
          headerTitle={tab === 'in_progress' ? t('common.settlement.batch.inProgressTitle') : t('common.settlement.batch.settledTitle')}
          search={false}
          columns={batchColumns}
          dataSource={batches}
          loading={loadingBatches}
          rowKey="id"
          pagination={{ pageSize: 20 }}
          scroll={{ x: 1400 }}
          toolBarRender={() => [
            <Button key="refresh" onClick={() => loadBatches(tab === 'in_progress' ? 'pending_proof' : 'settled')}>
              {t('common.settlement.action.refresh')}
            </Button>,
          ]}
          options={false}
        />
      )}

      {/* 生成结算单 Modal */}
      <Modal
        title={t('pages.commission.create.title')}
        open={createOpen}
        onCancel={() => setCreateOpen(false)}
        onOk={handleCreate}
        okText={t('common.settlement.action.confirmCreate')}
        cancelText={t('common.settlement.action.cancel')}
        destroyOnClose
      >
        <Descriptions column={1} bordered size="small" style={{ marginBottom: 12 }}>
          <Descriptions.Item label={t('pages.commission.create.labelOwner')}>{selectedSummary.owner}</Descriptions.Item>
          <Descriptions.Item label={t('pages.commission.create.labelCurrency')}>{selectedSummary.currency}</Descriptions.Item>
          <Descriptions.Item label={t('pages.commission.create.labelCount')}>{selectedSummary.count}</Descriptions.Item>
          <Descriptions.Item label={t('pages.commission.create.labelTotal')}>
            <Text strong style={{ color: '#52c41a' }}>
              {selectedSummary.currency ? fmt(selectedSummary.currency, selectedSummary.total) : '-'}
            </Text>
          </Descriptions.Item>
        </Descriptions>
        <Input.TextArea
          rows={3}
          placeholder={t('common.settlement.notesOptionalLong')}
          value={createNotes}
          onChange={(e) => setCreateNotes(e.target.value)}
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
          action={`${API_BASE_URL}?action=uploadCommissionSettlementProof&batch_id=${uploadBatchId}`}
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
          <p className="ant-upload-hint">{t('common.settlement.upload.supportPdfMulti')}</p>
        </Upload.Dragger>
      </Modal>

      {/* 批次明细 Drawer */}
      <Drawer
        title={detailBatch ? t('common.settlement.detail.title', { batchNo: detailBatch.batch_no }) : t('common.settlement.detail.defaultTitle')}
        open={detailOpen}
        onClose={() => setDetailOpen(false)}
        width={880}
      >
        {detailBatch && (
          <>
            <Descriptions column={2} bordered size="small" style={{ marginBottom: 16 }}>
              <Descriptions.Item label={t('pages.commission.detail.salesLabel')}>{detailBatch.owner_name}</Descriptions.Item>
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
              <Descriptions.Item label={t('common.settlement.detail.createLabel')}>
                {t('common.settlement.detail.creationCell', { time: detailBatch.created_at, name: detailBatch.created_by_name })}
              </Descriptions.Item>
              <Descriptions.Item label={t('common.settlement.detail.settleLabel')}>
                {detailBatch.settled_at ? t('common.settlement.detail.creationCell', { time: detailBatch.settled_at, name: detailBatch.settled_by_name || '-' }) : '-'}
              </Descriptions.Item>
              <Descriptions.Item label={t('common.settlement.col.notes')} span={2}>{detailBatch.notes || '-'}</Descriptions.Item>
            </Descriptions>

            {detailBatch.proof_files && detailBatch.proof_files.length > 0 && (
              <div style={{ marginBottom: 16 }}>
                <Text strong>{t('common.settlement.detail.proofList')}</Text>
                <div style={{ marginTop: 8 }}>
                  <Space wrap>
                    {detailBatch.proof_files.map((f) => (
                      <a key={f.id} href={fileUrl(f.path)} target="_blank" rel="noreferrer">
                        <UploadOutlined /> {f.name}
                      </a>
                    ))}
                  </Space>
                </div>
              </div>
            )}

            <Text strong>{t('common.settlement.detail.itemsCount', { count: detailItems.length })}</Text>
            <ProTable<CommissionRow>
              search={false}
              options={false}
              pagination={false}
              columns={[
                { title: t('pages.commission.detail.col.opp'), dataIndex: 'opp_name', ellipsis: true },
                { title: t('pages.commission.detail.col.customer'), dataIndex: 'customer_name', width: 130 },
                {
                  title: t('pages.commission.detail.col.grossProfit'),
                  dataIndex: 'gross_profit',
                  width: 130,
                  align: 'right',
                  render: (_, r) => fmt(r.currency, r.gross_profit),
                },
                { title: t('pages.commission.detail.col.rate'), dataIndex: 'commission_rate', width: 70, render: (_, r) => `${r.commission_rate}%` },
                {
                  title: t('pages.commission.detail.col.commission'),
                  dataIndex: 'commission',
                  width: 130,
                  align: 'right',
                  render: (_, r) => <Text strong style={{ color: '#52c41a' }}>{fmt(r.currency, r.commission)}</Text>,
                },
              ]}
              dataSource={detailItems}
              rowKey="id"
              size="small"
              style={{ marginTop: 8 }}
            />
          </>
        )}
      </Drawer>

      {/* 调整 Modal */}
      <Modal
        title={adjustRow ? t('pages.commission.adjust.title', { opp: adjustRow.opp_name }) : t('pages.commission.adjust.defaultTitle')}
        open={adjustOpen}
        onCancel={() => setAdjustOpen(false)}
        onOk={handleAdjust}
        okText={t('common.settlement.action.confirm')}
        cancelText={t('common.settlement.action.cancel')}
        width={560}
        destroyOnClose
      >
        {adjustRow && (
          <Space direction="vertical" size={12} style={{ width: '100%' }}>
            <div style={{ color: '#888', fontSize: 12 }}>
              {t('pages.commission.adjust.revenueCost', { revenue: fmt(adjustRow.currency, adjustRow.revenue), cost: fmt(adjustRow.currency, adjustRow.vendor_cost) })}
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
              placeholder={t('pages.commission.adjust.notes')}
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
