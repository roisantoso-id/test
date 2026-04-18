import {
  getVendorSettlementSummary,
  getVendorPendingCosts,
  createVendorSettlement,
  voidVendorSettlement,
  getVendorSettlements,
  getSettlementDetails,
  cancelTaskCost,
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
      title: `撤销成本记录：${cost.service_name}`,
      content: (
        <div>
          <p>该成本由 {cost.submitted_by_name || cost.assigned_to_name || '-'} 登记，撤销后将从此池移除。</p>
          <Input.TextArea
            placeholder="撤销原因"
            onChange={(e) => (reason = e.target.value)}
            rows={3}
          />
        </div>
      ),
      okText: '确认撤销',
      okType: 'danger',
      onOk: async () => {
        if (!reason.trim()) {
          message.warning('请填写撤销原因');
          return Promise.reject();
        }
        const res: any = await cancelTaskCost({ id: cost.id, reason: reason.trim() });
        if (res.success) {
          message.success('已撤销');
          if (detailVendor) await loadPending(detailVendor);
          await loadSummary();
        } else {
          message.error(res.errorMessage || '撤销失败');
        }
      },
    });
  };

  const openSettle = () => {
    if (selectedKeys.length === 0) {
      message.warning('请选择至少一条成本明细');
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
      message.success(`批次 ${res.batch_no} 已生成，请在「结算中」上传转账凭证`);
      setSettleOpen(false);
      setDetailDrawerOpen(false);
      await loadSummary();
      setTab('in_progress');
    } else {
      message.error(res.errorMessage || '生成失败');
    }
  };

  const handleVoid = async (batchId: number) => {
    const res: any = await voidVendorSettlement(batchId);
    if (res.success) {
      message.success('批次已撤销，成本明细回到待结算池');
      loadBatches('pending_proof');
    } else {
      message.error(res.errorMessage || '撤销失败');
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
      title: '笔数',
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
          查看/生成批次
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
    { title: '登记人', dataIndex: 'submitted_by_name', width: 100 },
    { title: '登记时间', dataIndex: 'submitted_at', width: 140 },
    { title: '备注', dataIndex: 'notes', ellipsis: true, width: 180, render: (_, r) => r.notes || <Text type="secondary">-</Text> },
    {
      title: '操作',
      valueType: 'option',
      width: 80,
      render: (_, r) => [
        <a key="cancel" style={{ color: '#ff4d4f' }} onClick={() => handleCancelCost(r)}>
          撤销
        </a>,
      ],
    },
  ];

  const batchColumns: ProColumns<BatchRow>[] = [
    { title: '批次号', dataIndex: 'batch_no', width: 150, render: (_, r) => <Text code>{r.batch_no || `#${r.id}`}</Text> },
    { title: '供应商', dataIndex: 'vendor_name', width: 180 },
    {
      title: '币种',
      dataIndex: 'currency',
      width: 80,
      render: (_, r) => <Tag color="blue">{r.currency}</Tag>,
    },
    {
      title: '合计',
      dataIndex: 'total_amount',
      width: 160,
      align: 'right',
      render: (_, r) => (
        <Text strong style={{ color: tab === 'in_progress' ? '#fa541c' : '#52c41a' }}>
          {r.currency} {Number(r.total_amount || 0).toLocaleString()}
        </Text>
      ),
    },
    { title: '笔数', dataIndex: 'cost_count', width: 70, align: 'right' },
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
          <a key="detail" onClick={() => openBatchDetail(r)}>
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
              description="撤销后成本明细将回到待结算池"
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

      {tab === 'pending' ? (
        <ProTable<SummaryRow>
          headerTitle="按供应商汇总"
          search={false}
          columns={summaryColumns}
          dataSource={summary}
          loading={summaryLoading}
          rowKey={(r) => `${r.vendor_id}-${r.currency}`}
          pagination={false}
          toolBarRender={() => [
            <Button key="refresh" onClick={loadSummary}>刷新</Button>,
          ]}
          options={false}
        />
      ) : (
        <ProTable<BatchRow>
          headerTitle={tab === 'in_progress' ? '结算中批次' : '已结算批次'}
          search={false}
          columns={batchColumns}
          dataSource={batches}
          loading={loadingBatches}
          rowKey="id"
          pagination={{ pageSize: 20 }}
          scroll={{ x: 1500 }}
          toolBarRender={() => [
            <Button key="refresh" onClick={() => loadBatches(tab === 'in_progress' ? 'pending_proof' : 'settled')}>
              刷新
            </Button>,
          ]}
          options={false}
        />
      )}

      {/* 待结算：勾选生成批次 Drawer */}
      <Drawer
        title={detailVendor ? `生成结算批次 · ${detailVendor.vendor_name}` : '生成结算批次'}
        open={detailDrawerOpen}
        onClose={() => setDetailDrawerOpen(false)}
        width={1000}
        extra={
          detailVendor ? (
            <Space>
              <Text type="secondary">
                已选 {selectedKeys.length} 条 · {detailVendor.currency} {totalSelected.toLocaleString()}
              </Text>
              <Button type="primary" onClick={openSettle} disabled={selectedKeys.length === 0}>
                生成结算单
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
        title="生成结算单"
        open={settleOpen}
        onCancel={() => setSettleOpen(false)}
        onOk={handleConfirmSettle}
        okText="确认生成"
        destroyOnClose
      >
        {detailVendor && (
          <Descriptions column={1} bordered size="small" style={{ marginBottom: 12 }}>
            <Descriptions.Item label="供应商">{detailVendor.vendor_name}</Descriptions.Item>
            <Descriptions.Item label="币种">{detailVendor.currency}</Descriptions.Item>
            <Descriptions.Item label="笔数">{selectedKeys.length}</Descriptions.Item>
            <Descriptions.Item label="合计">
              <Text strong style={{ color: '#fa541c' }}>
                {detailVendor.currency} {totalSelected.toLocaleString()}
              </Text>
            </Descriptions.Item>
          </Descriptions>
        )}
        <Input.TextArea
          rows={3}
          placeholder="备注（可选，如转账批次备注、银行信息）"
          value={settleNotes}
          onChange={(e) => setSettleNotes(e.target.value)}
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
          action={`${API_BASE_URL}?action=uploadVendorSettlementProof&batch_id=${uploadBatchId}`}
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

      {/* 批次明细 Drawer */}
      <Drawer
        title={batchDetail ? `批次明细 · ${batchDetail.batch_no || '#' + batchDetail.id}` : '批次明细'}
        open={batchDetailOpen}
        onClose={() => setBatchDetailOpen(false)}
        width={900}
      >
        {batchDetail && (
          <>
            <Descriptions column={2} bordered size="small" style={{ marginBottom: 16 }}>
              <Descriptions.Item label="供应商">{batchDetail.vendor_name}</Descriptions.Item>
              <Descriptions.Item label="状态">
                {batchDetail.status === 'pending_proof' ? (
                  <Tag color="orange">结算中</Tag>
                ) : (
                  <Tag color="green">已结算</Tag>
                )}
              </Descriptions.Item>
              <Descriptions.Item label="币种">{batchDetail.currency}</Descriptions.Item>
              <Descriptions.Item label="合计">
                <Text strong style={{ color: '#52c41a' }}>
                  {batchDetail.currency} {Number(batchDetail.total_amount || 0).toLocaleString()}
                </Text>
              </Descriptions.Item>
              <Descriptions.Item label="创建">
                {batchDetail.created_at}（{batchDetail.created_by_name || '-'}）
              </Descriptions.Item>
              <Descriptions.Item label="结算">
                {batchDetail.settled_at ? `${batchDetail.settled_at}（${batchDetail.settled_by_name || '-'}）` : '-'}
              </Descriptions.Item>
              <Descriptions.Item label="备注" span={2}>{batchDetail.notes || '-'}</Descriptions.Item>
            </Descriptions>

            {batchDetail.proof_files && batchDetail.proof_files.length > 0 && (
              <div style={{ marginBottom: 16 }}>
                <Text strong>转账凭证</Text>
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

            <Text strong>明细（{batchItems.length} 条）</Text>
            <Table
              rowKey="id"
              size="small"
              style={{ marginTop: 8 }}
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
