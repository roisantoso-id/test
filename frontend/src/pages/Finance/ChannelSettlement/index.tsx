import {
  getChannelCommissions,
  createChannelSettlement,
  voidChannelSettlement,
  getChannelSettlements,
  getChannelSettlementDetail,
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
import React, { useEffect, useMemo, useState } from 'react';

const { Text } = Typography;

interface CommissionRow {
  id: number;
  opportunity_id: number;
  channel_id: number;
  channel_name: string;
  currency: string;
  revenue: number;
  vendor_cost: number;
  channel_cost: number;
  sales_commission: number;
  executor_commission: number;
  net_profit: number;
  ratio: number;
  commission: number;
  notes: string;
  locked_at: string;
  settlement_batch_id: number;
  released_at: string | null;
  opp_name: string;
  customer_name: string;
}

interface BatchRow {
  id: number;
  batch_no: string;
  channel_id: number;
  channel_name: string;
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

const ChannelSettlement: React.FC = () => {
  const intl = useIntl();
  const t = (id: string, values?: Record<string, any>) => intl.formatMessage({ id }, values);

  const [tab, setTab] = useState<'pending' | 'in_progress' | 'settled'>('pending');

  const [rows, setRows] = useState<CommissionRow[]>([]);
  const [loadingRows, setLoadingRows] = useState(false);
  const [selectedIds, setSelectedIds] = useState<number[]>([]);

  const [batches, setBatches] = useState<BatchRow[]>([]);
  const [loadingBatches, setLoadingBatches] = useState(false);

  const [createOpen, setCreateOpen] = useState(false);
  const [createNotes, setCreateNotes] = useState('');

  const [detailOpen, setDetailOpen] = useState(false);
  const [detailBatch, setDetailBatch] = useState<BatchRow | null>(null);
  const [detailItems, setDetailItems] = useState<CommissionRow[]>([]);

  const [uploadBatchId, setUploadBatchId] = useState<number | null>(null);

  const loadRows = async () => {
    setLoadingRows(true);
    try {
      const res: any = await getChannelCommissions({ status: 'pending_release' });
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
      const res: any = await getChannelSettlements({ status });
      setBatches(res.data || []);
    } finally {
      setLoadingBatches(false);
    }
  };

  useEffect(() => {
    if (tab === 'pending') loadRows();
    else loadBatches(tab === 'in_progress' ? 'pending_proof' : 'settled');
  }, [tab]);

  const selectedSummary = useMemo(() => {
    const picked = rows.filter((r) => selectedIds.includes(r.id));
    const chs = new Set(picked.map((r) => r.channel_id));
    const currencies = new Set(picked.map((r) => r.currency || 'IDR'));
    const total = picked.reduce((sum, r) => sum + Number(r.commission || 0), 0);
    return {
      count: picked.length,
      channelName: chs.size === 1 ? picked[0]?.channel_name || '' : '',
      currency: currencies.size === 1 ? Array.from(currencies)[0] : '',
      total,
      mixed: chs.size > 1 || currencies.size > 1,
    };
  }, [rows, selectedIds]);

  const handleCreate = async () => {
    if (selectedIds.length === 0) return;
    if (selectedSummary.mixed) {
      message.warning(t('pages.channelSettlement.mixedWarn'));
      return;
    }
    const res: any = await createChannelSettlement({ item_ids: selectedIds, notes: createNotes });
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
    const res: any = await voidChannelSettlement(batchId);
    if (res.success) {
      message.success(t('pages.channelSettlement.voided'));
      loadBatches('pending_proof');
    } else {
      message.error(res.errorMessage || t('common.settlement.msg.voidFailed'));
    }
  };

  const openDetail = async (b: BatchRow) => {
    setDetailBatch(b);
    setDetailOpen(true);
    try {
      const res: any = await getChannelSettlementDetail(b.id);
      setDetailItems(res.items || []);
    } catch {
      setDetailItems([]);
    }
  };

  // 待结算列
  const pendingColumns: ProColumns<CommissionRow>[] = [
    { title: t('pages.channelSettlement.pending.col.channel'), dataIndex: 'channel_name', width: 130 },
    { title: t('pages.channelSettlement.pending.col.opp'), dataIndex: 'opp_name', ellipsis: true, width: 200 },
    { title: t('pages.channelSettlement.pending.col.customer'), dataIndex: 'customer_name', ellipsis: true, width: 130 },
    {
      title: t('pages.channelSettlement.pending.col.revenue'),
      dataIndex: 'revenue',
      width: 120,
      align: 'right',
      render: (_, r) => fmt(r.currency, r.revenue),
    },
    {
      title: t('pages.channelSettlement.pending.col.netProfit'),
      dataIndex: 'net_profit',
      width: 140,
      align: 'right',
      render: (_, r) => (
        <Text style={{ color: '#1677ff' }}>{fmt(r.currency, r.net_profit)}</Text>
      ),
    },
    {
      title: t('pages.channelSettlement.pending.col.ratio'),
      dataIndex: 'ratio',
      width: 70,
      align: 'right',
      render: (_, r) => `${r.ratio}%`,
    },
    {
      title: t('pages.channelSettlement.pending.col.commission'),
      dataIndex: 'commission',
      width: 140,
      align: 'right',
      render: (_, r) => (
        <Text strong style={{ color: '#52c41a' }}>{fmt(r.currency, r.commission)}</Text>
      ),
    },
    { title: t('common.settlement.col.lockedAt'), dataIndex: 'locked_at', width: 140 },
  ];

  // 批次列
  const batchColumns: ProColumns<BatchRow>[] = [
    { title: t('common.settlement.col.batchNo'), dataIndex: 'batch_no', width: 150, render: (_, r) => <Text code>{r.batch_no}</Text> },
    { title: t('pages.channelSettlement.batchCol.channel'), dataIndex: 'channel_name', width: 130 },
    { title: t('common.settlement.col.itemCount'), dataIndex: 'item_count', width: 70, align: 'right' },
    {
      title: t('common.settlement.col.total'),
      dataIndex: 'total_amount',
      width: 160,
      align: 'right',
      render: (_, r) => (
        <Text strong style={{ color: '#52c41a' }}>{fmt(r.currency, r.total_amount)}</Text>
      ),
    },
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
          <a key="detail" onClick={() => openDetail(r)}><EyeOutlined /> {t('common.settlement.action.detail')}</a>,
        ];
        if (r.status === 'pending_proof') {
          actions.push(
            <a key="upload" onClick={() => setUploadBatchId(r.id)}><UploadOutlined /> {t('common.settlement.action.uploadProof')}</a>,
          );
          actions.push(
            <Popconfirm
              key="void"
              title={t('common.settlement.voidConfirm.title')}
              description={t('pages.channelSettlement.voidDescription')}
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
                {t('pages.channelSettlement.selected.summary', {
                  count: selectedSummary.count,
                  channel: selectedSummary.channelName || t('pages.commission.selected.mixed'),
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
            headerTitle={t('pages.channelSettlement.pendingHeader')}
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
            scroll={{ x: 1300 }}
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
          <Descriptions.Item label={t('pages.channelSettlement.create.labelChannel')}>{selectedSummary.channelName}</Descriptions.Item>
          <Descriptions.Item label={t('pages.channelSettlement.create.labelCurrency')}>{selectedSummary.currency}</Descriptions.Item>
          <Descriptions.Item label={t('pages.channelSettlement.create.labelCount')}>{selectedSummary.count}</Descriptions.Item>
          <Descriptions.Item label={t('pages.channelSettlement.create.labelTotal')}>
            <Text strong style={{ color: '#52c41a' }}>
              {selectedSummary.currency ? fmt(selectedSummary.currency, selectedSummary.total) : '-'}
            </Text>
          </Descriptions.Item>
        </Descriptions>
        <Input.TextArea
          rows={3}
          placeholder={t('common.settlement.notesOptional')}
          value={createNotes}
          onChange={(e) => setCreateNotes(e.target.value)}
        />
      </Modal>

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
          action={`${API_BASE_URL}?action=uploadChannelSettlementProof&batch_id=${uploadBatchId}`}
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

      <Drawer
        title={detailBatch ? t('common.settlement.detail.title', { batchNo: detailBatch.batch_no }) : t('common.settlement.detail.defaultTitle')}
        open={detailOpen}
        onClose={() => setDetailOpen(false)}
        width={960}
      >
        {detailBatch && (
          <>
            <Descriptions column={2} bordered size="small" style={{ marginBottom: 16 }}>
              <Descriptions.Item label={t('pages.channelSettlement.detail.channelLabel')}>{detailBatch.channel_name}</Descriptions.Item>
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
                { title: t('pages.channelSettlement.detail.col.opp'), dataIndex: 'opp_name', ellipsis: true },
                { title: t('pages.channelSettlement.detail.col.customer'), dataIndex: 'customer_name', width: 130 },
                {
                  title: t('pages.channelSettlement.detail.col.netProfit'),
                  dataIndex: 'net_profit',
                  width: 130,
                  align: 'right',
                  render: (_, r) => fmt(r.currency, r.net_profit),
                },
                { title: t('pages.channelSettlement.detail.col.ratio'), dataIndex: 'ratio', width: 70, render: (_, r) => `${r.ratio}%` },
                {
                  title: t('pages.channelSettlement.detail.col.commission'),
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
    </>
  );
};

export default ChannelSettlement;
