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
      message.warning('所选记录包含多个渠道或币种，请分批操作');
      return;
    }
    const res: any = await createChannelSettlement({ item_ids: selectedIds, notes: createNotes });
    if (res.success) {
      message.success(`批次 ${res.batch_no} 已生成，请在「结算中」上传转账凭证`);
      setCreateOpen(false);
      setCreateNotes('');
      loadRows();
      setTab('in_progress');
    } else {
      message.error(res.errorMessage || '生成失败');
    }
  };

  const handleVoid = async (batchId: number) => {
    const res: any = await voidChannelSettlement(batchId);
    if (res.success) {
      message.success('批次已撤销');
      loadBatches('pending_proof');
    } else {
      message.error(res.errorMessage || '撤销失败');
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
    { title: '渠道', dataIndex: 'channel_name', width: 130 },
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
      title: '净利润',
      dataIndex: 'net_profit',
      width: 140,
      align: 'right',
      render: (_, r) => (
        <Text style={{ color: '#1677ff' }}>{fmt(r.currency, r.net_profit)}</Text>
      ),
    },
    {
      title: '比例',
      dataIndex: 'ratio',
      width: 70,
      align: 'right',
      render: (_, r) => `${r.ratio}%`,
    },
    {
      title: '应付渠道',
      dataIndex: 'commission',
      width: 140,
      align: 'right',
      render: (_, r) => (
        <Text strong style={{ color: '#52c41a' }}>{fmt(r.currency, r.commission)}</Text>
      ),
    },
    { title: '锁定时间', dataIndex: 'locked_at', width: 140 },
  ];

  // 批次列
  const batchColumns: ProColumns<BatchRow>[] = [
    { title: '批次号', dataIndex: 'batch_no', width: 150, render: (_, r) => <Text code>{r.batch_no}</Text> },
    { title: '渠道', dataIndex: 'channel_name', width: 130 },
    { title: '笔数', dataIndex: 'item_count', width: 70, align: 'right' },
    {
      title: '合计',
      dataIndex: 'total_amount',
      width: 160,
      align: 'right',
      render: (_, r) => (
        <Text strong style={{ color: '#52c41a' }}>{fmt(r.currency, r.total_amount)}</Text>
      ),
    },
    { title: '备注', dataIndex: 'notes', ellipsis: true },
    { title: '创建人', dataIndex: 'created_by_name', width: 100 },
    { title: '创建时间', dataIndex: 'created_at', width: 140 },
    ...(tab === 'settled'
      ? ([
          {
            title: '凭证',
            dataIndex: 'proof_files',
            width: 80,
            render: (_: any, r: BatchRow) => `${(r.proof_files || []).length} 张`,
          },
          { title: '结算时间', dataIndex: 'settled_at', width: 140 },
          { title: '结算人', dataIndex: 'settled_by_name', width: 100 },
        ] as ProColumns<BatchRow>[])
      : []),
    {
      title: '操作',
      valueType: 'option',
      width: 220,
      fixed: 'right',
      render: (_, r) => {
        const actions: React.ReactNode[] = [
          <a key="detail" onClick={() => openDetail(r)}><EyeOutlined /> 明细</a>,
        ];
        if (r.status === 'pending_proof') {
          actions.push(
            <a key="upload" onClick={() => setUploadBatchId(r.id)}><UploadOutlined /> 上传凭证</a>,
          );
          actions.push(
            <Popconfirm
              key="void"
              title="撤销此批次？"
              description="撤销后所选渠道佣金将回到「待结算」池"
              onConfirm={() => handleVoid(r.id)}
              okText="确认撤销"
              cancelText="取消"
            >
              <a style={{ color: '#ff4d4f' }}>撤销</a>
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
          { key: 'pending', label: <span><ClockCircleOutlined /> 待结算</span> },
          { key: 'in_progress', label: <span><DollarOutlined /> 结算中</span> },
          { key: 'settled', label: <span><CheckCircleOutlined /> 已结算</span> },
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
                已选 <Text strong>{selectedSummary.count}</Text> 条 ·
                渠道：<Text strong>{selectedSummary.channelName || '混合 ⚠️'}</Text> ·
                币种：<Text strong>{selectedSummary.currency || '混合 ⚠️'}</Text> ·
                合计：<Text strong style={{ color: '#52c41a' }}>
                  {selectedSummary.currency ? fmt(selectedSummary.currency, selectedSummary.total) : '-'}
                </Text>
              </div>
              <Space>
                <Button onClick={() => setSelectedIds([])}>清空</Button>
                <Button
                  type="primary"
                  disabled={selectedSummary.mixed}
                  onClick={() => setCreateOpen(true)}
                >
                  生成结算单
                </Button>
              </Space>
            </div>
          )}
          <ProTable<CommissionRow>
            headerTitle="待结算渠道佣金"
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
            toolBarRender={() => [<Button key="refresh" onClick={loadRows}>刷新</Button>]}
            options={false}
          />
        </>
      )}

      {tab !== 'pending' && (
        <ProTable<BatchRow>
          headerTitle={tab === 'in_progress' ? '结算中批次' : '已结算批次'}
          search={false}
          columns={batchColumns}
          dataSource={batches}
          loading={loadingBatches}
          rowKey="id"
          pagination={{ pageSize: 20 }}
          scroll={{ x: 1400 }}
          toolBarRender={() => [
            <Button key="refresh" onClick={() => loadBatches(tab === 'in_progress' ? 'pending_proof' : 'settled')}>
              刷新
            </Button>,
          ]}
          options={false}
        />
      )}

      <Modal
        title="生成结算单"
        open={createOpen}
        onCancel={() => setCreateOpen(false)}
        onOk={handleCreate}
        okText="确认生成"
        destroyOnClose
      >
        <Descriptions column={1} bordered size="small" style={{ marginBottom: 12 }}>
          <Descriptions.Item label="渠道">{selectedSummary.channelName}</Descriptions.Item>
          <Descriptions.Item label="币种">{selectedSummary.currency}</Descriptions.Item>
          <Descriptions.Item label="笔数">{selectedSummary.count}</Descriptions.Item>
          <Descriptions.Item label="合计">
            <Text strong style={{ color: '#52c41a' }}>
              {selectedSummary.currency ? fmt(selectedSummary.currency, selectedSummary.total) : '-'}
            </Text>
          </Descriptions.Item>
        </Descriptions>
        <Input.TextArea
          rows={3}
          placeholder="备注（可选）"
          value={createNotes}
          onChange={(e) => setCreateNotes(e.target.value)}
        />
      </Modal>

      <Modal
        title="上传转账凭证"
        open={uploadBatchId !== null}
        onCancel={() => setUploadBatchId(null)}
        footer={null}
        destroyOnClose
      >
        <p style={{ color: '#888', marginBottom: 12 }}>
          上传转账截图/银行回单后，批次自动标记为「已结算」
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
                message.success('凭证已上传，批次已结算');
                setUploadBatchId(null);
                loadBatches('pending_proof');
                setTab('settled');
              } else {
                message.error(response?.errorMessage || '上传失败');
              }
            } else if (status === 'error') {
              message.error('上传失败');
            }
          }}
        >
          <p className="ant-upload-drag-icon"><UploadOutlined /></p>
          <p className="ant-upload-text">点击或拖拽文件到此处</p>
          <p className="ant-upload-hint">支持多张图片/PDF</p>
        </Upload.Dragger>
      </Modal>

      <Drawer
        title={detailBatch ? `批次明细 · ${detailBatch.batch_no}` : '批次明细'}
        open={detailOpen}
        onClose={() => setDetailOpen(false)}
        width={960}
      >
        {detailBatch && (
          <>
            <Descriptions column={2} bordered size="small" style={{ marginBottom: 16 }}>
              <Descriptions.Item label="渠道">{detailBatch.channel_name}</Descriptions.Item>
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
              <Descriptions.Item label="创建">{detailBatch.created_at}（{detailBatch.created_by_name}）</Descriptions.Item>
              <Descriptions.Item label="结算">
                {detailBatch.settled_at ? `${detailBatch.settled_at}（${detailBatch.settled_by_name || '-'}）` : '-'}
              </Descriptions.Item>
              <Descriptions.Item label="备注" span={2}>{detailBatch.notes || '-'}</Descriptions.Item>
            </Descriptions>

            {detailBatch.proof_files && detailBatch.proof_files.length > 0 && (
              <div style={{ marginBottom: 16 }}>
                <Text strong>转账凭证</Text>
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

            <Text strong>明细（{detailItems.length} 条）</Text>
            <ProTable<CommissionRow>
              search={false}
              options={false}
              pagination={false}
              columns={[
                { title: '商机', dataIndex: 'opp_name', ellipsis: true },
                { title: '客户', dataIndex: 'customer_name', width: 130 },
                {
                  title: '净利润',
                  dataIndex: 'net_profit',
                  width: 130,
                  align: 'right',
                  render: (_, r) => fmt(r.currency, r.net_profit),
                },
                { title: '比例', dataIndex: 'ratio', width: 70, render: (_, r) => `${r.ratio}%` },
                {
                  title: '应付渠道',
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
