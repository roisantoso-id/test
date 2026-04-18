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
  AppstoreOutlined,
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
      message.warning('所选记录包含多个销售或币种，请分批操作');
      return;
    }
    const res: any = await createCommissionSettlement({ item_ids: selectedIds, notes: createNotes });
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
    const res: any = await voidCommissionSettlement(batchId);
    if (res.success) {
      message.success('批次已撤销，相关明细回到待结算');
      loadBatches('pending_proof');
    } else {
      message.error(res.errorMessage || '撤销失败');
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
      message.success('已调整');
      setAdjustOpen(false);
      loadRows();
    } else {
      message.error(res.errorMessage || '调整失败');
    }
  };

  // ---- 待结算 列 ----
  const pendingColumns: ProColumns<CommissionRow>[] = [
    { title: '商机', dataIndex: 'opp_name', ellipsis: true, width: 200 },
    { title: '客户', dataIndex: 'customer_name', ellipsis: true, width: 130 },
    { title: '销售', dataIndex: 'owner', width: 90 },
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
        <Text strong style={{ color: r.gross_profit >= 0 ? '#1677ff' : '#ff4d4f' }}>
          {fmt(r.currency, r.gross_profit)}
        </Text>
      ),
    },
    { title: '比例', dataIndex: 'commission_rate', width: 70, align: 'right', render: (_, r) => `${r.commission_rate}%` },
    {
      title: '应付提成',
      dataIndex: 'commission',
      width: 140,
      align: 'right',
      render: (_, r) => <Text strong style={{ color: '#52c41a' }}>{fmt(r.currency, r.commission)}</Text>,
    },
    { title: '锁定时间', dataIndex: 'locked_at', width: 140 },
    {
      title: '操作',
      valueType: 'option',
      width: 90,
      fixed: 'right',
      render: (_, r) => [
        <a key="adjust" onClick={() => openAdjust(r)}>调整</a>,
      ],
    },
  ];

  // ---- 批次 列（结算中/已结算共用）----
  const batchColumns: ProColumns<BatchRow>[] = [
    { title: '批次号', dataIndex: 'batch_no', width: 150, render: (_, r) => <Text code>{r.batch_no}</Text> },
    { title: '销售', dataIndex: 'owner_name', width: 110 },
    { title: '笔数', dataIndex: 'item_count', width: 70, align: 'right' },
    {
      title: '合计',
      dataIndex: 'total_amount',
      width: 160,
      align: 'right',
      render: (_, r) => <Text strong style={{ color: '#52c41a' }}>{fmt(r.currency, r.total_amount)}</Text>,
    },
    { title: '备注', dataIndex: 'notes', ellipsis: true },
    { title: '创建人', dataIndex: 'created_by_name', width: 100 },
    { title: '创建时间', dataIndex: 'created_at', width: 140 },
    ...(tab === 'settled'
      ? ([
          {
            title: '凭证',
            dataIndex: 'proof_files',
            width: 100,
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
          <a key="detail" onClick={() => openDetail(r)}>
            <EyeOutlined /> 明细
          </a>,
        ];
        if (r.status === 'pending_proof') {
          actions.push(
            <a key="upload" onClick={() => setUploadBatchId(r.id)}>
              <UploadOutlined /> 上传凭证
            </a>,
          );
          actions.push(
            <Popconfirm
              key="void"
              title="撤销此批次？"
              description="撤销后所选提成明细将回到「待结算」池"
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
                销售：<Text strong>{selectedSummary.owner || '混合 ⚠️'}</Text> ·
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
            headerTitle="待结算提成"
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

      {/* 生成结算单 Modal */}
      <Modal
        title="生成结算单"
        open={createOpen}
        onCancel={() => setCreateOpen(false)}
        onOk={handleCreate}
        okText="确认生成"
        destroyOnClose
      >
        <Descriptions column={1} bordered size="small" style={{ marginBottom: 12 }}>
          <Descriptions.Item label="销售">{selectedSummary.owner}</Descriptions.Item>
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
          placeholder="备注（可选，如转账批次备注、银行信息等）"
          value={createNotes}
          onChange={(e) => setCreateNotes(e.target.value)}
        />
      </Modal>

      {/* 上传凭证 Modal */}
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
          action={`${API_BASE_URL}?action=uploadCommissionSettlementProof&batch_id=${uploadBatchId}`}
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
          <p className="ant-upload-hint">支持多张图片/PDF（一次传多张也可以）</p>
        </Upload.Dragger>
      </Modal>

      {/* 批次明细 Drawer */}
      <Drawer
        title={detailBatch ? `批次明细 · ${detailBatch.batch_no}` : '批次明细'}
        open={detailOpen}
        onClose={() => setDetailOpen(false)}
        width={880}
      >
        {detailBatch && (
          <>
            <Descriptions column={2} bordered size="small" style={{ marginBottom: 16 }}>
              <Descriptions.Item label="销售">{detailBatch.owner_name}</Descriptions.Item>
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
                  title: '毛利',
                  dataIndex: 'gross_profit',
                  width: 130,
                  align: 'right',
                  render: (_, r) => fmt(r.currency, r.gross_profit),
                },
                { title: '比例', dataIndex: 'commission_rate', width: 70, render: (_, r) => `${r.commission_rate}%` },
                {
                  title: '提成',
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
        title={adjustRow ? `调整提成 · ${adjustRow.opp_name}` : '调整提成'}
        open={adjustOpen}
        onCancel={() => setAdjustOpen(false)}
        onOk={handleAdjust}
        width={560}
        destroyOnClose
      >
        {adjustRow && (
          <Space direction="vertical" size={12} style={{ width: '100%' }}>
            <div style={{ color: '#888', fontSize: 12 }}>
              收入 {fmt(adjustRow.currency, adjustRow.revenue)} · 供应商成本 {fmt(adjustRow.currency, adjustRow.vendor_cost)}
            </div>
            <div>
              <div style={{ marginBottom: 4 }}>渠道成本</div>
              <InputNumber
                style={{ width: '100%' }}
                min={0}
                value={adjChannelCost}
                onChange={(v) => setAdjChannelCost(Number(v) || 0)}
                addonAfter={adjustRow.currency}
              />
            </div>
            <div>
              <div style={{ marginBottom: 4 }}>提成比例 (%)</div>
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
              placeholder="备注"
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
