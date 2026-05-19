import { getTerminations, approveTermination, rejectTermination, confirmRefund } from '@/services/api';
import { API_BASE_URL } from '@/services/config';
import { useModel } from '@umijs/max';
import {
  Tabs, Table, Tag, Button, Modal, Form, Input, InputNumber, message, Space, Typography, Upload, Popconfirm, Empty, Descriptions,
} from 'antd';
import { ClockCircleOutlined, CheckCircleOutlined, CloseCircleOutlined, AppstoreOutlined, UploadOutlined, DollarOutlined, FileTextOutlined, DownloadOutlined } from '@ant-design/icons';
import React, { useCallback, useEffect, useState } from 'react';

const { Text } = Typography;

const STATUS_META: Record<string, { color: string; label: string }> = {
  pending: { color: 'orange', label: '待审批' },
  approved: { color: 'blue', label: '待退款' },
  refunded: { color: 'green', label: '已退款' },
  rejected: { color: 'red', label: '已驳回' },
};

const fmt = (v: number) => Number(v || 0).toLocaleString();
const fileUrl = (p: string) => `${API_BASE_URL}?action=serveFile&path=${encodeURIComponent(p)}`;

const Refunds: React.FC = () => {
  const { initialState } = useModel('@@initialState');
  const role = (initialState as any)?.currentUser?.role || '';
  const isManager = role === 'admin' || role === 'sales_manager';
  const isFinance = role === 'admin' || role === 'finance_team';

  const [status, setStatus] = useState<'pending' | 'approved' | 'refunded' | 'rejected' | 'all'>(isManager ? 'pending' : 'approved');
  const [rows, setRows] = useState<any[]>([]);
  const [loading, setLoading] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res: any = await getTerminations({ status });
      setRows(res?.data || []);
    } catch (e: any) {
      message.error(e?.message || '加载失败');
    } finally {
      setLoading(false);
    }
  }, [status]);
  useEffect(() => { load(); }, [load]);

  // 驳回 modal
  const [rejectOpen, setRejectOpen] = useState(false);
  const [rejectId, setRejectId] = useState<number | null>(null);
  const [rejectForm] = Form.useForm();

  // 退款 modal
  const [refundOpen, setRefundOpen] = useState(false);
  const [refundRow, setRefundRow] = useState<any>(null);
  const [refundForm] = Form.useForm();
  const [refundFiles, setRefundFiles] = useState<any[]>([]);

  const openRefund = (r: any) => {
    setRefundRow(r);
    setRefundFiles([]);
    refundForm.resetFields();
    refundForm.setFieldsValue({ actual_refund: r.requested_refund || 0 });
    setRefundOpen(true);
  };

  const submitRefund = async () => {
    try {
      const v = await refundForm.validateFields();
      if (refundFiles.length === 0) {
        message.warning('请至少上传一张退款凭证');
        return;
      }
      const r: any = await confirmRefund({
        id: refundRow.id,
        actual_refund: Number(v.actual_refund) || 0,
        files: refundFiles,
        notes: v.notes || '',
      });
      if (r?.success !== false) {
        message.success('退款已确认，商机已终止');
        setRefundOpen(false);
        load();
      } else {
        message.error(r?.errorMessage || '退款失败');
      }
    } catch (e: any) {
      if (e?.errorFields) return;
      message.error(e?.message || '退款失败');
    }
  };

  const columns = [
    { title: '#', dataIndex: 'id', width: 60 },
    {
      title: '商机',
      dataIndex: 'opportunity_name',
      ellipsis: true,
      render: (v: string, r: any) => (
        <a onClick={() => window.open(`/opportunities?oppId=${r.opportunity_id}`, '_blank')}>{v}</a>
      ),
    },
    { title: '客户群', dataIndex: 'customer_group_name', width: 160, ellipsis: true, render: (v: string) => v || '-' },
    { title: '销售', dataIndex: 'owner', width: 100, render: (v: string) => v || '-' },
    {
      title: '状态', dataIndex: 'status', width: 90,
      render: (s: string) => {
        const m = STATUS_META[s] || { color: 'default', label: s };
        return <Tag color={m.color}>{m.label}</Tag>;
      },
    },
    {
      title: '已收款（净）', dataIndex: 'net_confirmed_receipts', width: 130, align: 'right' as const,
      render: (v: number, r: any) => {
        const sym = (r.currency === 'CNY') ? '¥' : 'Rp';
        return <Text>{sym} {fmt(v || 0)}</Text>;
      },
    },
    {
      title: '期望退款', dataIndex: 'requested_refund', width: 130, align: 'right' as const,
      render: (v: number, r: any) => {
        const sym = (r.currency === 'CNY') ? '¥' : 'Rp';
        return <Text style={{ color: '#fa8c16' }}>{sym} {fmt(v || 0)}</Text>;
      },
    },
    {
      title: '实际退款', dataIndex: 'actual_refund', width: 130, align: 'right' as const,
      render: (v: number, r: any) => {
        if (r.status !== 'refunded') return <Text type="secondary">-</Text>;
        const sym = (r.currency === 'CNY') ? '¥' : 'Rp';
        return <Text strong style={{ color: '#52c41a' }}>{sym} {fmt(v || 0)}</Text>;
      },
    },
    { title: '原因', dataIndex: 'reason', ellipsis: true, render: (v: string) => <Text style={{ fontSize: 12 }}>{v}</Text> },
    { title: '发起人', dataIndex: 'requested_by_name', width: 100 },
    { title: '发起时间', dataIndex: 'requested_at', width: 130, render: (v: string) => (v || '').slice(0, 16) },
    {
      title: '操作', width: 200, fixed: 'right' as const,
      render: (_: any, r: any) => {
        const actions: React.ReactNode[] = [];
        if (r.status === 'pending' && isManager) {
          actions.push(
            <Popconfirm key="approve" title="批准终止？同意后系统会自动取消该商机进行中的所有任务" onConfirm={async () => {
              const res: any = await approveTermination(r.id);
              if (res?.success !== false) { message.success('已批准'); load(); }
              else message.error(res?.errorMessage || '批准失败');
            }}>
              <a>批准</a>
            </Popconfirm>,
            <a key="reject" style={{ color: '#ff4d4f' }} onClick={() => { setRejectId(r.id); rejectForm.resetFields(); setRejectOpen(true); }}>驳回</a>,
          );
        }
        if (r.status === 'approved' && isFinance) {
          actions.push(
            <a key="refund" onClick={() => openRefund(r)}><DollarOutlined /> 录入退款</a>,
          );
        }
        if (r.status === 'refunded') {
          const files: any[] = (() => {
            try { const x = JSON.parse(r.refund_proof_files || '[]'); return Array.isArray(x) ? x : []; } catch { return []; }
          })();
          if (files.length > 0) {
            actions.push(
              <a key="proof" onClick={() => {
                Modal.info({
                  title: '退款凭证',
                  width: 600,
                  content: (
                    <div>
                      {files.map((f: any, i: number) => (
                        <div key={i} style={{ marginBottom: 6 }}>
                          <FileTextOutlined style={{ marginRight: 6 }} />
                          <a href={fileUrl(f.file_path || f.path || '')} target="_blank" rel="noreferrer">{f.file_name || f.name || `凭证 ${i+1}`}</a>
                        </div>
                      ))}
                    </div>
                  ),
                });
              }}>查看凭证</a>,
            );
          }
        }
        return <Space>{actions}</Space>;
      },
    },
  ];

  return (
    <>
      <Tabs
        activeKey={status}
        onChange={(k) => setStatus(k as any)}
        items={[
          { key: 'pending', label: <span><ClockCircleOutlined /> 待审批</span> },
          { key: 'approved', label: <span><DollarOutlined /> 待退款</span> },
          { key: 'refunded', label: <span><CheckCircleOutlined /> 已退款</span> },
          { key: 'rejected', label: <span><CloseCircleOutlined /> 已驳回</span> },
          { key: 'all', label: <span><AppstoreOutlined /> 全部</span> },
        ]}
      />
      <Table
        rowKey="id"
        loading={loading}
        dataSource={rows}
        columns={columns as any}
        scroll={{ x: 1500 }}
        pagination={{ pageSize: 30 }}
      />

      {/* 驳回 modal */}
      <Modal
        title="驳回终止申请"
        open={rejectOpen}
        onCancel={() => setRejectOpen(false)}
        onOk={async () => {
          try {
            const v = await rejectForm.validateFields();
            const r: any = await rejectTermination({ id: rejectId!, reason: v.reason });
            if (r?.success !== false) { message.success('已驳回'); setRejectOpen(false); load(); }
            else message.error(r?.errorMessage || '驳回失败');
          } catch {}
        }}
        okText="确认驳回"
        destroyOnClose
      >
        <Form form={rejectForm} layout="vertical">
          <Form.Item name="reason" label="驳回原因" rules={[{ required: true, message: '请写驳回原因' }]}>
            <Input.TextArea rows={3} />
          </Form.Item>
        </Form>
      </Modal>

      {/* 退款录入 modal */}
      <Modal
        title={refundRow ? `录入退款 — ${refundRow.opportunity_name}` : '录入退款'}
        open={refundOpen}
        onCancel={() => setRefundOpen(false)}
        onOk={submitRefund}
        okText="确认退款"
        destroyOnClose
        width={640}
      >
        {refundRow && (
          <>
            <Descriptions size="small" column={2} bordered style={{ marginBottom: 12 }}>
              <Descriptions.Item label="已收款（净）">
                {(refundRow.currency === 'CNY' ? '¥' : 'Rp')} {fmt(refundRow.net_confirmed_receipts || 0)}
              </Descriptions.Item>
              <Descriptions.Item label="80% 上限">
                <Text type="warning">
                  {(refundRow.currency === 'CNY' ? '¥' : 'Rp')} {fmt((refundRow.net_confirmed_receipts || 0) * 0.8)}
                </Text>
              </Descriptions.Item>
              <Descriptions.Item label="销售期望">
                {(refundRow.currency === 'CNY' ? '¥' : 'Rp')} {fmt(refundRow.requested_refund || 0)}
              </Descriptions.Item>
              <Descriptions.Item label="终止原因">{refundRow.reason}</Descriptions.Item>
            </Descriptions>
            <Form form={refundForm} layout="vertical">
              <Form.Item name="actual_refund" label="实际退款金额" rules={[{ required: true, message: '请填实际退款金额' }]} extra={`不可超过 80% 上限：${fmt((refundRow.net_confirmed_receipts || 0) * 0.8)}`}>
                <InputNumber style={{ width: '100%' }} min={0} max={(refundRow.net_confirmed_receipts || 0) * 0.8} />
              </Form.Item>
              <Form.Item label="退款凭证（银行转账截图等）" required>
                <Upload
                  name="file"
                  action={`${API_BASE_URL}?action=uploadInvoiceFile`}
                  headers={{ Authorization: `Bearer ${localStorage.getItem('token') || ''}` }}
                  data={{ termination_id: refundRow?.id || 0 }}
                  showUploadList={false}
                  onChange={(info: any) => {
                    if (info.file.status === 'done') {
                      const res = info.file.response;
                      if (res?.success !== false && res?.data) {
                        setRefundFiles((prev) => [...prev, { file_path: res.data.file_path, file_name: res.data.file_name || info.file.name }]);
                        message.success('已添加');
                      } else message.error(res?.errorMessage || '上传失败');
                    } else if (info.file.status === 'error') {
                      message.error('上传失败');
                    }
                  }}
                >
                  <Button icon={<UploadOutlined />}>添加凭证</Button>
                </Upload>
                {refundFiles.length > 0 && (
                  <div style={{ marginTop: 8 }}>
                    {refundFiles.map((f, i) => (
                      <div key={i} style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 4 }}>
                        <FileTextOutlined />
                        <span style={{ flex: 1 }}>{f.file_name}</span>
                        <a style={{ color: '#ff4d4f' }} onClick={() => setRefundFiles((prev) => prev.filter((_, idx) => idx !== i))}>移除</a>
                      </div>
                    ))}
                  </div>
                )}
              </Form.Item>
              <Form.Item name="notes" label="备注（可选）">
                <Input.TextArea rows={2} placeholder="转账时间、流水号等" />
              </Form.Item>
            </Form>
          </>
        )}
      </Modal>
    </>
  );
};

export default Refunds;
