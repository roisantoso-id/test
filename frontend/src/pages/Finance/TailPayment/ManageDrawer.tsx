import { API_BASE_URL } from '@/services/config';
import {
  getOpportunityPayments,
  updateOpportunityPayment,
  confirmOpportunityPayment,
  revokeOpportunityPayment,
  issueInvoice,
  deleteOpportunityFile,
} from '@/services/api';
import {
  Drawer,
  Card,
  Tag,
  Space,
  Button,
  Typography,
  Modal,
  Form,
  InputNumber,
  Input,
  Upload,
  message,
  Empty,
  Popconfirm,
  Descriptions,
  Spin,
} from 'antd';
import { UploadOutlined, EditOutlined, FileTextOutlined, CheckCircleOutlined, DownloadOutlined, DeleteOutlined, EyeOutlined } from '@ant-design/icons';
import { history } from '@umijs/max';
import React, { useCallback, useEffect, useState } from 'react';

const { Text } = Typography;

const currencySymbol = (c?: string) => {
  if (!c) return '';
  if (c === 'CNY' || c === 'RMB') return '¥';
  if (c === 'IDR') return 'Rp';
  return c + ' ';
};

const fileUrl = (relPath: string) => `${API_BASE_URL}?action=serveFile&path=${encodeURIComponent(relPath)}`;

interface Props {
  open: boolean;
  oppId: number;
  oppName: string;
  currency: string;
  onClose: () => void;
  onChanged?: () => void;
}

const TailPaymentManageDrawer: React.FC<Props> = ({ open, oppId, oppName, currency, onClose, onChanged }) => {
  const token = localStorage.getItem('token') || '';
  const [loading, setLoading] = useState(false);
  const [payments, setPayments] = useState<any[]>([]);

  const load = useCallback(async () => {
    if (!oppId) return;
    setLoading(true);
    try {
      const r: any = await getOpportunityPayments(oppId);
      setPayments(r?.data || []);
    } catch (e: any) {
      message.error(e?.message || '加载失败');
    } finally {
      setLoading(false);
    }
  }, [oppId]);

  useEffect(() => { if (open) load(); }, [open, load]);

  // ---------- 编辑 invoice modal ----------
  const [editOpen, setEditOpen] = useState(false);
  const [editForm] = Form.useForm();
  const [editPayment, setEditPayment] = useState<any>(null);
  const openEdit = (p: any) => {
    setEditPayment(p);
    editForm.resetFields();
    editForm.setFieldsValue({
      amount: Number(p.amount) || 0,
      receipt_customer_name: p.receipt_customer_name,
      billing_company: p.billing_company,
      billing_tax_number: p.billing_tax_number,
      billing_address: p.billing_address,
      billing_phone: p.billing_phone,
      billing_bank_info: p.billing_bank_info,
      notes: p.notes,
    });
    setEditOpen(true);
  };
  const submitEdit = async () => {
    try {
      const v = await editForm.validateFields();
      const r: any = await updateOpportunityPayment({ id: editPayment.id, ...v });
      if (r?.success !== false) {
        message.success('已保存');
        setEditOpen(false);
        await load();
        onChanged?.();
      } else message.error(r?.errorMessage || '保存失败');
    } catch (e: any) {
      if (e?.errorFields) return; // form validation
      message.error(e?.message || '保存失败');
    }
  };

  // ---------- 上传发票 modal ----------
  const [invoiceUploadOpen, setInvoiceUploadOpen] = useState(false);
  const [invoiceUploadPayment, setInvoiceUploadPayment] = useState<any>(null);
  const [invoiceStaged, setInvoiceStaged] = useState<any[]>([]); // 已上传未提交的发票文件
  const [invoiceNotes, setInvoiceNotes] = useState('');
  const openInvoiceUpload = (p: any) => {
    setInvoiceUploadPayment(p);
    // 已开过的话沿用现有 files，新上传 append
    const existing = parseFiles(p.invoice_files);
    setInvoiceStaged(existing);
    setInvoiceNotes(p.invoice_notes || '');
    setInvoiceUploadOpen(true);
  };
  const submitIssueInvoice = async () => {
    if (invoiceStaged.length === 0) {
      message.warning('至少上传一份发票文件');
      return;
    }
    try {
      const r: any = await issueInvoice({ id: invoiceUploadPayment.id, files: invoiceStaged, notes: invoiceNotes });
      if (r?.success !== false) {
        message.success('已标记发出');
        setInvoiceUploadOpen(false);
        await load();
        onChanged?.();
      } else message.error(r?.errorMessage || '提交失败');
    } catch (e: any) {
      message.error(e?.message || '提交失败');
    }
  };

  // ---------- 确认到账 modal ----------
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [confirmForm] = Form.useForm();
  const [confirmPayment, setConfirmPayment] = useState<any>(null);
  const openConfirm = (p: any) => {
    setConfirmPayment(p);
    confirmForm.resetFields();
    confirmForm.setFieldsValue({ actual_amount: Number(p.amount) || 0, confirmation_notes: '' });
    setConfirmOpen(true);
  };
  const submitConfirm = async () => {
    try {
      const v = await confirmForm.validateFields();
      const r: any = await confirmOpportunityPayment({ id: confirmPayment.id, actual_amount: Number(v.actual_amount) || undefined, confirmation_notes: v.confirmation_notes || '' });
      if (r?.success !== false) {
        message.success('已确认到账');
        setConfirmOpen(false);
        await load();
        onChanged?.();
      } else message.error(r?.errorMessage || '确认失败');
    } catch (e: any) {
      if (e?.errorFields) return;
      message.error(e?.message || '确认失败');
    }
  };

  const handleRevoke = (p: any) => {
    Modal.confirm({
      title: '撤销确认',
      content: '撤销后该笔收款回到待确认，是否继续？',
      okType: 'danger',
      onOk: async () => {
        const r: any = await revokeOpportunityPayment({ id: p.id, reason: '财务在尾款追踪页面撤销' });
        if (r?.success !== false) {
          message.success('已撤销');
          await load();
          onChanged?.();
        } else message.error(r?.errorMessage || '撤销失败');
      },
    });
  };

  return (
    <Drawer
      title={`尾款管理 · ${oppName}`}
      open={open}
      onClose={onClose}
      width={780}
      destroyOnClose
    >
      {loading ? <Spin /> : (
        <>
          {payments.length === 0 ? (
            <Empty description="该商机暂无收款记录" />
          ) : (
            payments.map((p) => {
              const proofs: any[] = p.proofs || [];
              const invoiceFiles = parseFiles(p.invoice_files);
              const invStatus = (p.invoice_status || '').toLowerCase();
              const isConfirmed = p.status === 'confirmed';
              const ccy = currencySymbol(p.quotation_currency || currency);
              return (
                <Card
                  key={p.id}
                  size="small"
                  style={{ marginBottom: 16 }}
                  title={
                    <Space>
                      <Text strong>{p.payment_ratio} 收款 · {ccy}{Number(p.amount || 0).toLocaleString()}</Text>
                      {isConfirmed ? <Tag color="green">已确认到账</Tag> : <Tag color="orange">待到账</Tag>}
                      {invStatus === 'issued' ? <Tag color="green">收据已发</Tag> : invStatus === 'pending' ? <Tag color="orange">收据待发</Tag> : null}
                    </Space>
                  }
                  extra={
                    <Space>
                      <Button size="small" icon={<EyeOutlined />} onClick={() => {
                        // 跳到商机详情 invoice tab 并自动滚到 / 预览本条 payment
                        history.push(`/opportunities?oppId=${oppId}&tab=invoice&previewPaymentId=${p.id}`);
                      }}>预览收据</Button>
                      {!isConfirmed ? (
                        <Button size="small" icon={<EditOutlined />} onClick={() => openEdit(p)}>修改</Button>
                      ) : null}
                    </Space>
                  }
                >
                  <BillingInfo payment={p} />

                  {/* 发票区块 */}
                  <div style={{ marginBottom: 12, padding: 10, background: '#f6ffed', borderRadius: 4 }}>
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 6 }}>
                      <Text strong>📄 收据/发票文件 ({invoiceFiles.length})</Text>
                      {!isConfirmed ? (
                        <Button size="small" type="primary" icon={<UploadOutlined />} onClick={() => openInvoiceUpload(p)}>
                          {invStatus === 'issued' ? '补传 / 重发' : '上传 + 发送'}
                        </Button>
                      ) : null}
                    </div>
                    {invoiceFiles.length === 0 ? (
                      <Text type="secondary" style={{ fontSize: 12 }}>尚未上传发票文件</Text>
                    ) : (
                      <Space direction="vertical" size={4} style={{ width: '100%' }}>
                        {invoiceFiles.map((f, i) => {
                          const path = f.file_path || f.path || '';
                          const name = f.file_name || f.name || path.split('/').pop();
                          return (
                            <div key={i} style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 12 }}>
                              <FileTextOutlined style={{ color: '#1677ff' }} />
                              <a href={fileUrl(path)} target="_blank" rel="noreferrer" style={{ flex: 1, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{name}</a>
                              <a href={fileUrl(path)} download={name} style={{ color: '#1677ff' }}><DownloadOutlined /> 下载</a>
                            </div>
                          );
                        })}
                      </Space>
                    )}
                    {invStatus === 'issued' && p.invoice_issued_at ? (
                      <div style={{ marginTop: 6, fontSize: 11, color: '#888' }}>发出时间：{p.invoice_issued_at}{p.invoice_issued_by_name ? ` · 经办人：${p.invoice_issued_by_name}` : ''}</div>
                    ) : null}
                  </div>

                  {/* 凭证区块 */}
                  <div style={{ marginBottom: 12, padding: 10, background: '#fffbe6', borderRadius: 4 }}>
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 6 }}>
                      <Text strong>💸 客户付款凭证 ({proofs.length})</Text>
                      {!isConfirmed ? (
                        <Upload
                          name="file"
                          action={`${API_BASE_URL}?action=uploadFile`}
                          headers={{ Authorization: `Bearer ${token}` }}
                          data={{ opportunity_id: oppId, file_type: 'payment_proof', payment_id: p.id }}
                          showUploadList={false}
                          onChange={(info: any) => {
                            if (info.file.status === 'done') {
                              if (info.file.response?.success !== false) {
                                message.success('凭证已上传');
                                load();
                              } else message.error(info.file.response?.errorMessage || '上传失败');
                            } else if (info.file.status === 'error') {
                              message.error('上传失败');
                            }
                          }}
                        >
                          <Button size="small" icon={<UploadOutlined />}>上传凭证</Button>
                        </Upload>
                      ) : null}
                    </div>
                    {proofs.length === 0 ? (
                      <Text type="secondary" style={{ fontSize: 12 }}>尚未上传付款凭证</Text>
                    ) : (
                      <Space direction="vertical" size={4} style={{ width: '100%' }}>
                        {proofs.map((pf: any) => (
                          <div key={pf.id} style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 12 }}>
                            <FileTextOutlined style={{ color: '#fa8c16' }} />
                            <a href={fileUrl(pf.file_path)} target="_blank" rel="noreferrer" style={{ flex: 1, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{pf.file_name}</a>
                            <Text type="secondary" style={{ fontSize: 11 }}>{(pf.created_at || '').slice(0, 16)}</Text>
                            {!isConfirmed ? (
                              <Popconfirm title="删除该凭证？" onConfirm={async () => {
                                await deleteOpportunityFile(pf.id);
                                message.success('已删除');
                                load();
                              }}>
                                <a style={{ color: '#ff4d4f' }}><DeleteOutlined /></a>
                              </Popconfirm>
                            ) : null}
                          </div>
                        ))}
                      </Space>
                    )}
                  </div>

                  {/* 确认操作 */}
                  <div style={{ textAlign: 'right' }}>
                    {isConfirmed ? (
                      <Space>
                        {p.confirmed_at ? <Text type="secondary" style={{ fontSize: 12 }}>确认时间：{p.confirmed_at}{p.confirmed_by_name ? ` · ${p.confirmed_by_name}` : ''}</Text> : null}
                        <Button size="small" danger onClick={() => handleRevoke(p)}>撤销确认</Button>
                      </Space>
                    ) : (
                      <Button size="small" type="primary" icon={<CheckCircleOutlined />} disabled={proofs.length === 0} onClick={() => openConfirm(p)}>
                        {proofs.length === 0 ? '凭证空 · 无法确认' : '确认到账'}
                      </Button>
                    )}
                  </div>
                </Card>
              );
            })
          )}
        </>
      )}

      {/* 编辑 invoice modal */}
      <Modal
        title="修改收据 / 发票信息"
        open={editOpen}
        onCancel={() => setEditOpen(false)}
        onOk={submitEdit}
        okText="保存"
        destroyOnClose
        width={620}
      >
        <Form form={editForm} layout="vertical">
          <Form.Item name="amount" label="金额" rules={[{ required: true, message: '请填金额' }]}>
            <InputNumber style={{ width: '100%' }} min={0} />
          </Form.Item>
          <Form.Item name="receipt_customer_name" label="收据抬头（客户名）">
            <Input />
          </Form.Item>
          <Form.Item name="billing_company" label="发票抬头公司">
            <Input />
          </Form.Item>
          <Form.Item name="billing_tax_number" label="税号">
            <Input />
          </Form.Item>
          <Form.Item name="billing_address" label="地址">
            <Input />
          </Form.Item>
          <Form.Item name="billing_phone" label="电话">
            <Input />
          </Form.Item>
          <Form.Item name="billing_bank_info" label="开户行">
            <Input />
          </Form.Item>
          <Form.Item name="notes" label="备注">
            <Input.TextArea rows={2} />
          </Form.Item>
        </Form>
      </Modal>

      {/* 上传 invoice modal */}
      <Modal
        title="上传发票文件 + 标记发出"
        open={invoiceUploadOpen}
        onCancel={() => setInvoiceUploadOpen(false)}
        onOk={submitIssueInvoice}
        okText="保存并标记发出"
        destroyOnClose
        width={620}
      >
        <div style={{ marginBottom: 12 }}>
          <Upload
            name="file"
            action={`${API_BASE_URL}?action=uploadInvoiceFile`}
            headers={{ Authorization: `Bearer ${token}` }}
            data={{ payment_id: invoiceUploadPayment?.id }}
            showUploadList={false}
            onChange={(info: any) => {
              if (info.file.status === 'done') {
                const res = info.file.response;
                if (res?.success !== false && res?.data) {
                  setInvoiceStaged((prev) => [...prev, { file_path: res.data.file_path, file_name: res.data.file_name || info.file.name }]);
                  message.success('已添加');
                } else {
                  message.error(res?.errorMessage || '上传失败');
                }
              } else if (info.file.status === 'error') {
                message.error('上传失败');
              }
            }}
          >
            <Button type="primary" icon={<UploadOutlined />}>添加发票文件</Button>
          </Upload>
        </div>
        {invoiceStaged.length === 0 ? (
          <Empty description="尚未添加文件" />
        ) : (
          <Space direction="vertical" style={{ width: '100%' }}>
            {invoiceStaged.map((f, i) => (
              <div key={i} style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <FileTextOutlined />
                <span style={{ flex: 1, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{f.file_name}</span>
                <a style={{ color: '#ff4d4f' }} onClick={() => setInvoiceStaged((prev) => prev.filter((_, idx) => idx !== i))}>移除</a>
              </div>
            ))}
          </Space>
        )}
        <Form layout="vertical" style={{ marginTop: 12 }}>
          <Form.Item label="备注（可选）">
            <Input.TextArea rows={2} value={invoiceNotes} onChange={(e) => setInvoiceNotes(e.target.value)} />
          </Form.Item>
        </Form>
      </Modal>

      {/* 确认到账 modal */}
      <Modal
        title="确认到账"
        open={confirmOpen}
        onCancel={() => setConfirmOpen(false)}
        onOk={submitConfirm}
        okText="确认"
        destroyOnClose
      >
        <Form form={confirmForm} layout="vertical">
          <Form.Item name="actual_amount" label="实际到账金额" rules={[{ required: true }]}>
            <InputNumber style={{ width: '100%' }} min={0} />
          </Form.Item>
          <Form.Item name="confirmation_notes" label="备注（可选）">
            <Input.TextArea rows={3} placeholder="如：转账号 / 实际到账日期等" />
          </Form.Item>
        </Form>
      </Modal>
    </Drawer>
  );
};

// 抬头/税号/地址 默认折叠，点"展开抬头信息"展开
const BillingInfo: React.FC<{ payment: any }> = ({ payment }) => {
  const [open, setOpen] = useState(false);
  const has = payment.billing_company || payment.billing_tax_number || payment.billing_address || payment.billing_phone || payment.billing_bank_info;
  if (!has) return null;
  if (!open) {
    return (
      <div style={{ marginBottom: 8 }}>
        <a style={{ fontSize: 12, color: '#888' }} onClick={() => setOpen(true)}>查看抬头/税号/地址 ▾</a>
      </div>
    );
  }
  return (
    <div style={{ marginBottom: 12 }}>
      <div style={{ marginBottom: 4, textAlign: 'right' }}>
        <a style={{ fontSize: 12, color: '#888' }} onClick={() => setOpen(false)}>收起 ▴</a>
      </div>
      <Descriptions size="small" column={2} bordered>
        <Descriptions.Item label="抬头">{payment.billing_company || '-'}</Descriptions.Item>
        <Descriptions.Item label="税号">{payment.billing_tax_number || '-'}</Descriptions.Item>
        <Descriptions.Item label="地址" span={2}>{payment.billing_address || '-'}</Descriptions.Item>
        <Descriptions.Item label="电话">{payment.billing_phone || '-'}</Descriptions.Item>
        <Descriptions.Item label="开户行">{payment.billing_bank_info || '-'}</Descriptions.Item>
      </Descriptions>
    </div>
  );
};

function parseFiles(raw: any): any[] {
  if (Array.isArray(raw)) return raw;
  if (typeof raw === 'string' && raw.trim()) {
    try { const j = JSON.parse(raw); return Array.isArray(j) ? j : []; } catch { return []; }
  }
  return [];
}

export default TailPaymentManageDrawer;
