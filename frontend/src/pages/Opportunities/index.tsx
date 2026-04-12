import {
  getOpportunities, saveOpportunity, getQuotationItems, saveQuotationItems,
  getCustomers, getProducts, getOpportunityFiles, deleteOpportunityFile,
  getOpportunityPayments, createOpportunityPayment, getPaymentAccounts,
  updateOpportunityStage,
} from '@/services/api';
import { API_BASE_URL } from '@/services/config';
import type { ActionType, ProColumns } from '@ant-design/pro-components';
import { ProTable, ModalForm, ProFormText, ProFormSelect, ProFormTextArea } from '@ant-design/pro-components';
import { useIntl } from '@umijs/max';
import {
  Button, message, Space, Tag, Drawer, Table, InputNumber, Input, Select,
  Popconfirm, Tabs, Upload, Card, Descriptions, Form, Radio, Divider, List, Typography,
} from 'antd';
import { PlusOutlined, DeleteOutlined, UploadOutlined, InboxOutlined, FileTextOutlined } from '@ant-design/icons';
import React, { useRef, useState, useCallback, useEffect } from 'react';

const { Dragger } = Upload;
const { Text } = Typography;

const statusOptions = [
  { label: '报价中', value: 'quoting', color: 'processing' },
  { label: '已报价', value: 'quoted', color: 'blue' },
  { label: '签约中', value: 'negotiating', color: 'orange' },
  { label: '已成交', value: 'won', color: 'success' },
  { label: '已失败', value: 'lost', color: 'error' },
];

const stageLabels: Record<string, string> = {
  quotation: '报价表',
  contract: '签约',
  invoice: '收款',
  payment: '付款凭证',
  completed: '已完成',
};

const paymentMethodLabels: Record<string, string> = {
  rmb_public: '人民币对公',
  rmb_private: '人民币对私',
  idr_public: '印尼盾对公',
  idr_private: '印尼盾对私',
};

const Opportunities: React.FC = () => {
  const intl = useIntl();
  const actionRef = useRef<ActionType>();
  const [modalOpen, setModalOpen] = useState(false);
  const [currentRow, setCurrentRow] = useState<API.Opportunity | undefined>();

  // Detail drawer state
  const [detailOpen, setDetailOpen] = useState(false);
  const [detailOpp, setDetailOpp] = useState<API.Opportunity | undefined>();
  const [activeTab, setActiveTab] = useState('quotation');

  // Quotation state
  const [quotationItems, setQuotationItems] = useState<API.QuotationItem[]>([]);
  const [quotationLoading, setQuotationLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [products, setProducts] = useState<API.Product[]>([]);

  // Contract files state
  const [contractFiles, setContractFiles] = useState<API.OpportunityFile[]>([]);

  // Payment state
  const [paymentAccounts, setPaymentAccounts] = useState<API.PaymentAccount[]>([]);
  const [payments, setPayments] = useState<API.OpportunityPayment[]>([]);
  const [paymentForm] = Form.useForm();
  const [selectedMethod, setSelectedMethod] = useState<string>('');

  // Payment proof state
  const [proofFiles, setProofFiles] = useState<API.OpportunityFile[]>([]);

  // Load products on mount
  useEffect(() => {
    getProducts({ pageSize: 999, status: 'active' }).then((res) => {
      setProducts(res.data || []);
    });
  }, []);

  const openDetail = useCallback(async (record: API.Opportunity) => {
    setDetailOpp(record);
    setActiveTab('quotation');
    setDetailOpen(true);
    // Load quotation items
    setQuotationLoading(true);
    try {
      const res = await getQuotationItems(record.id);
      setQuotationItems(res.data || []);
    } catch {
      setQuotationItems([]);
    } finally {
      setQuotationLoading(false);
    }
  }, []);

  const loadTabData = useCallback(async (tab: string) => {
    if (!detailOpp) return;
    if (tab === 'contract') {
      const res = await getOpportunityFiles(detailOpp.id, 'contract');
      setContractFiles(res.data || []);
    } else if (tab === 'invoice') {
      const [accRes, payRes] = await Promise.all([
        getPaymentAccounts(),
        getOpportunityPayments(detailOpp.id),
      ]);
      setPaymentAccounts(accRes.data || []);
      setPayments(payRes.data || []);
    } else if (tab === 'payment') {
      const res = await getOpportunityFiles(detailOpp.id, 'payment_proof');
      setProofFiles(res.data || []);
    }
  }, [detailOpp]);

  const handleTabChange = useCallback((tab: string) => {
    setActiveTab(tab);
    loadTabData(tab);
  }, [loadTabData]);

  // ==================== Quotation ====================
  const handleAddItem = useCallback(() => {
    setQuotationItems((prev) => [
      ...prev,
      { service_name: '', quantity: 1, unit_price: 0, amount: 0, notes: '' },
    ]);
  }, []);

  const handleRemoveItem = useCallback((index: number) => {
    setQuotationItems((prev) => prev.filter((_, i) => i !== index));
  }, []);

  const handleItemChange = useCallback((index: number, field: string, value: any) => {
    setQuotationItems((prev) => {
      const updated = [...prev];
      const item = { ...updated[index], [field]: value };
      if (field === 'quantity' || field === 'unit_price') {
        item.amount = (item.quantity || 0) * (item.unit_price || 0);
      }
      updated[index] = item;
      return updated;
    });
  }, []);

  const handleSelectProduct = useCallback((index: number, productId: number) => {
    const product = products.find((p) => p.id === productId);
    if (!product) return;
    setQuotationItems((prev) => {
      const updated = [...prev];
      updated[index] = {
        ...updated[index],
        product_id: productId,
        service_name: product.name_zh,
        unit_price: product.price_cny || product.price_idr || 0,
        amount: (updated[index].quantity || 1) * (product.price_cny || product.price_idr || 0),
      };
      return updated;
    });
  }, [products]);

  const totalAmount = quotationItems.reduce((sum, item) => sum + (item.amount || 0), 0);

  const handleSaveQuotation = useCallback(async () => {
    if (!detailOpp) return;
    setSaving(true);
    try {
      await saveQuotationItems({ opportunity_id: detailOpp.id, items: quotationItems });
      message.success('保存成功');
      actionRef.current?.reload();
    } finally {
      setSaving(false);
    }
  }, [detailOpp, quotationItems]);

  const quotationColumns = [
    {
      title: '序号',
      width: 50,
      render: (_: any, __: any, index: number) => index + 1,
    },
    {
      title: '服务内容',
      dataIndex: 'service_name',
      width: 250,
      render: (_: any, __: any, index: number) => (
        <Select
          showSearch
          style={{ width: '100%' }}
          value={quotationItems[index]?.product_id || undefined}
          placeholder="选择服务项目"
          optionFilterProp="label"
          onChange={(v) => handleSelectProduct(index, v)}
          options={products.map((p) => ({ label: `${p.code} ${p.name_zh}`, value: p.id }))}
          allowClear
          onClear={() => handleItemChange(index, 'service_name', '')}
        />
      ),
    },
    {
      title: '自定义名称',
      dataIndex: 'service_name',
      width: 180,
      render: (_: any, __: any, index: number) => (
        <Input
          value={quotationItems[index]?.service_name}
          onChange={(e) => handleItemChange(index, 'service_name', e.target.value)}
          placeholder="可修改名称"
        />
      ),
    },
    {
      title: '数量',
      dataIndex: 'quantity',
      width: 80,
      render: (_: any, __: any, index: number) => (
        <InputNumber
          min={1}
          value={quotationItems[index]?.quantity}
          onChange={(v) => handleItemChange(index, 'quantity', v || 1)}
          style={{ width: '100%' }}
        />
      ),
    },
    {
      title: '单价(CNY)',
      dataIndex: 'unit_price',
      width: 120,
      render: (_: any, __: any, index: number) => (
        <InputNumber
          min={0}
          value={quotationItems[index]?.unit_price}
          onChange={(v) => handleItemChange(index, 'unit_price', v || 0)}
          style={{ width: '100%' }}
          formatter={(v) => `${v}`.replace(/\B(?=(\d{3})+(?!\d))/g, ',')}
        />
      ),
    },
    {
      title: '小计(CNY)',
      dataIndex: 'amount',
      width: 100,
      render: (_: any, __: any, index: number) => (
        <Text strong>¥ {(quotationItems[index]?.amount || 0).toLocaleString()}</Text>
      ),
    },
    {
      title: '备注',
      dataIndex: 'notes',
      render: (_: any, __: any, index: number) => (
        <Input
          value={quotationItems[index]?.notes}
          onChange={(e) => handleItemChange(index, 'notes', e.target.value)}
        />
      ),
    },
    {
      title: '',
      width: 40,
      render: (_: any, __: any, index: number) => (
        <Popconfirm title="确认删除?" onConfirm={() => handleRemoveItem(index)}>
          <Button type="text" danger icon={<DeleteOutlined />} size="small" />
        </Popconfirm>
      ),
    },
  ];

  // ==================== Contract Upload ====================
  const getUploadProps = (fileType: string) => ({
    name: 'file',
    action: `${API_BASE_URL}?action=uploadFile`,
    headers: {
      Authorization: `Bearer ${localStorage.getItem('token') || ''}`,
    },
    data: {
      opportunity_id: detailOpp?.id,
      file_type: fileType,
    },
    onChange(info: any) {
      if (info.file.status === 'done') {
        message.success(`${info.file.name} 上传成功`);
        loadTabData(fileType === 'contract' ? 'contract' : 'payment');
      } else if (info.file.status === 'error') {
        message.error(`${info.file.name} 上传失败`);
      }
    },
    showUploadList: false,
  });

  // ==================== Payment/Invoice ====================
  const handleCreatePayment = useCallback(async () => {
    if (!detailOpp) return;
    try {
      const values = await paymentForm.validateFields();
      await createOpportunityPayment({
        ...values,
        opportunity_id: detailOpp.id,
      });
      message.success('收款记录已创建');
      paymentForm.resetFields();
      setSelectedMethod('');
      loadTabData('invoice');
    } catch (e) {
      // validation error
    }
  }, [detailOpp, paymentForm, loadTabData]);

  const filteredAccounts = paymentAccounts.filter((a) => a.type === selectedMethod && a.status === 'active');

  // ==================== Columns ====================
  const columns: ProColumns<API.Opportunity>[] = [
    { title: '商机名称', dataIndex: 'name', ellipsis: true },
    { title: '客户', dataIndex: 'customer_name', ellipsis: true },
    {
      title: '阶段',
      dataIndex: 'stage',
      search: false,
      width: 80,
      render: (_, record) => {
        const s = (record as any).stage || 'quotation';
        return <Tag>{stageLabels[s] || s}</Tag>;
      },
    },
    {
      title: '状态',
      dataIndex: 'status',
      render: (_, record) => {
        const opt = statusOptions.find((o) => o.value === record.status);
        return <Tag color={opt?.color || 'default'}>{opt?.label || record.status}</Tag>;
      },
      valueEnum: Object.fromEntries(statusOptions.map((o) => [o.value, { text: o.label }])),
    },
    { title: '负责人', dataIndex: 'owner' },
    {
      title: '时间',
      dataIndex: 'created_at',
      valueType: 'dateTime',
      search: false,
    },
    {
      title: '操作',
      valueType: 'option',
      width: 120,
      render: (_, record) => (
        <Space>
          <a onClick={() => { setCurrentRow(record); setModalOpen(true); }}>编辑</a>
          <a onClick={() => openDetail(record)}>详情</a>
        </Space>
      ),
    },
  ];

  // ==================== Render ====================
  return (
    <>
      <ProTable<API.Opportunity>
        headerTitle="商机管理"
        actionRef={actionRef}
        rowKey="id"
        columns={columns}
        request={async (params) => {
          const res = await getOpportunities(params);
          return { data: res.data, total: res.total, success: res.success };
        }}
        toolBarRender={() => [
          <Button key="add" type="primary" icon={<PlusOutlined />}
            onClick={() => { setCurrentRow(undefined); setModalOpen(true); }}>
            新增
          </Button>,
        ]}
      />

      {/* Create/Edit Modal */}
      <ModalForm
        title={currentRow ? '编辑商机' : '新增商机'}
        open={modalOpen}
        onOpenChange={setModalOpen}
        initialValues={currentRow}
        modalProps={{ destroyOnClose: true, width: 700, styles: { body: { paddingTop: 24 } } }}
        grid={true}
        rowProps={{ gutter: [24, 16] }}
        colProps={{ span: 12 }}
        onFinish={async (values) => {
          await saveOpportunity({ ...values, id: currentRow?.id });
          message.success('保存成功');
          setModalOpen(false);
          actionRef.current?.reload();
          return true;
        }}
      >
        <ProFormText name="name" label="商机名称" rules={[{ required: true }]} />
        <ProFormSelect
          name="customer_id"
          label="客户"
          showSearch
          request={async () => {
            const res = await getCustomers({ pageSize: 999 });
            return (res.data || []).map((c: API.Customer) => ({
              label: c.group_name || c.short_name || c.name,
              value: c.id,
            }));
          }}
        />
        <ProFormText name="contact_person" label="联系人" />
        <ProFormTextArea colProps={{ span: 24 }} name="requirement" label="需求描述" />
        <ProFormSelect name="status" label="状态" options={statusOptions.map((o) => ({ label: o.label, value: o.value }))} />
        <ProFormText name="owner" label="负责人" />
      </ModalForm>

      {/* Detail Drawer with Stage Tabs */}
      <Drawer
        title={detailOpp ? `商机详情 - ${detailOpp.name}` : '商机详情'}
        width={1000}
        open={detailOpen}
        onClose={() => { setDetailOpen(false); setDetailOpp(undefined); }}
        destroyOnClose
      >
        {detailOpp && (
          <Tabs activeKey={activeTab} onChange={handleTabChange} items={[
            {
              key: 'quotation',
              label: '① 报价表',
              children: (
                <div>
                  <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 16 }}>
                    <Text strong style={{ fontSize: 16 }}>斑兔企服 服务报价表</Text>
                    <Space>
                      <Button type="primary" loading={saving} onClick={handleSaveQuotation}>保存报价</Button>
                    </Space>
                  </div>
                  <Table
                    dataSource={quotationItems}
                    columns={quotationColumns}
                    rowKey={(_, index) => String(index)}
                    pagination={false}
                    loading={quotationLoading}
                    size="small"
                    scroll={{ x: 900 }}
                    footer={() => (
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                        <Button type="dashed" icon={<PlusOutlined />} onClick={handleAddItem}>
                          添加服务项目
                        </Button>
                        <div>
                          <Text style={{ fontSize: 16 }}>合计: </Text>
                          <Text strong style={{ fontSize: 18, color: '#1677ff' }}>
                            ¥ {totalAmount.toLocaleString()}
                          </Text>
                        </div>
                      </div>
                    )}
                  />
                </div>
              ),
            },
            {
              key: 'contract',
              label: '② 签约',
              children: (
                <div>
                  <Card title="合同文件" style={{ marginBottom: 16 }}>
                    <Upload {...getUploadProps('contract')}>
                      <Button icon={<UploadOutlined />}>上传合同文件</Button>
                    </Upload>
                    <Divider />
                    <List
                      dataSource={contractFiles}
                      locale={{ emptyText: '暂无合同文件' }}
                      renderItem={(file) => (
                        <List.Item
                          actions={[
                            <a key="download" href={`${API_BASE_URL}?action=downloadFile&id=${file.id}`} target="_blank" rel="noreferrer">下载</a>,
                            <Popconfirm key="del" title="确认删除?" onConfirm={async () => {
                              await deleteOpportunityFile(file.id);
                              message.success('已删除');
                              loadTabData('contract');
                            }}>
                              <a style={{ color: 'red' }}>删除</a>
                            </Popconfirm>,
                          ]}
                        >
                          <List.Item.Meta
                            avatar={<FileTextOutlined style={{ fontSize: 24 }} />}
                            title={file.file_name}
                            description={`上传时间: ${file.created_at}`}
                          />
                        </List.Item>
                      )}
                    />
                  </Card>
                </div>
              ),
            },
            {
              key: 'invoice',
              label: '③ 收款',
              children: (
                <div>
                  <Card title="新建收款记录" style={{ marginBottom: 16 }}>
                    <Form form={paymentForm} layout="vertical">
                      <Form.Item name="payment_method" label="付款方式" rules={[{ required: true }]}>
                        <Radio.Group onChange={(e) => setSelectedMethod(e.target.value)}>
                          <Radio.Button value="rmb_public">人民币对公</Radio.Button>
                          <Radio.Button value="rmb_private">人民币对私</Radio.Button>
                          <Radio.Button value="idr_public">印尼盾对公</Radio.Button>
                          <Radio.Button value="idr_private">印尼盾对私</Radio.Button>
                        </Radio.Group>
                      </Form.Item>
                      <Form.Item name="payment_ratio" label="付款比例" rules={[{ required: true }]}>
                        <Radio.Group>
                          <Radio value="100%">全款 100%</Radio>
                          <Radio value="70%">70%</Radio>
                        </Radio.Group>
                      </Form.Item>
                      {filteredAccounts.length > 0 && (
                        <Form.Item name="account_id" label="收款账户" rules={[{ required: true }]}>
                          <Select placeholder="选择收款账户">
                            {filteredAccounts.map((a) => (
                              <Select.Option key={a.id} value={a.id}>
                                {a.company_name} - {a.bank_name} ({a.account_number})
                              </Select.Option>
                            ))}
                          </Select>
                        </Form.Item>
                      )}
                      <Form.Item name="amount" label="收款金额" rules={[{ required: true }]}>
                        <InputNumber style={{ width: '100%' }} min={0} precision={2}
                          formatter={(v) => `${v}`.replace(/\B(?=(\d{3})+(?!\d))/g, ',')} />
                      </Form.Item>
                      {selectedMethod === 'rmb_public' && (
                        <>
                          <Divider>客户开票信息</Divider>
                          <Form.Item name="billing_company" label="公司抬头">
                            <Input />
                          </Form.Item>
                          <Form.Item name="billing_tax_number" label="税号">
                            <Input />
                          </Form.Item>
                          <Form.Item name="billing_address" label="公司地址">
                            <Input />
                          </Form.Item>
                          <Form.Item name="billing_phone" label="公司电话">
                            <Input />
                          </Form.Item>
                          <Form.Item name="billing_bank_info" label="开户行及账号">
                            <Input />
                          </Form.Item>
                        </>
                      )}
                      <Form.Item>
                        <Button type="primary" onClick={handleCreatePayment}>创建收款记录</Button>
                      </Form.Item>
                    </Form>
                  </Card>
                  {payments.length > 0 && (
                    <Card title="收款记录">
                      <List
                        dataSource={payments}
                        renderItem={(p) => (
                          <List.Item>
                            <Descriptions column={2} size="small" style={{ width: '100%' }}>
                              <Descriptions.Item label="付款方式">{paymentMethodLabels[p.payment_method]}</Descriptions.Item>
                              <Descriptions.Item label="比例">{p.payment_ratio}</Descriptions.Item>
                              <Descriptions.Item label="金额">{p.amount?.toLocaleString()}</Descriptions.Item>
                              <Descriptions.Item label="状态">
                                <Tag color={p.status === 'confirmed' ? 'green' : 'orange'}>
                                  {p.status === 'confirmed' ? '已确认' : '待确认'}
                                </Tag>
                              </Descriptions.Item>
                              {p.billing_company && (
                                <Descriptions.Item label="开票抬头" span={2}>{p.billing_company}</Descriptions.Item>
                              )}
                            </Descriptions>
                          </List.Item>
                        )}
                      />
                    </Card>
                  )}
                </div>
              ),
            },
            {
              key: 'payment',
              label: '④ 付款凭证',
              children: (
                <div>
                  <Card title="上传付款凭证">
                    <Dragger {...getUploadProps('payment_proof')}>
                      <p className="ant-upload-drag-icon"><InboxOutlined /></p>
                      <p className="ant-upload-text">点击或拖拽上传付款凭证</p>
                      <p className="ant-upload-hint">支持图片、PDF等格式</p>
                    </Dragger>
                    <Divider />
                    <List
                      dataSource={proofFiles}
                      locale={{ emptyText: '暂无付款凭证' }}
                      renderItem={(file) => (
                        <List.Item
                          actions={[
                            <a key="download" href={`${API_BASE_URL}?action=downloadFile&id=${file.id}`} target="_blank" rel="noreferrer">下载</a>,
                            <Popconfirm key="del" title="确认删除?" onConfirm={async () => {
                              await deleteOpportunityFile(file.id);
                              message.success('已删除');
                              loadTabData('payment');
                            }}>
                              <a style={{ color: 'red' }}>删除</a>
                            </Popconfirm>,
                          ]}
                        >
                          <List.Item.Meta
                            avatar={<FileTextOutlined style={{ fontSize: 24 }} />}
                            title={file.file_name}
                            description={`上传时间: ${file.created_at}${file.amount ? ` | 金额: ${file.amount.toLocaleString()}` : ''}`}
                          />
                        </List.Item>
                      )}
                    />
                  </Card>
                </div>
              ),
            },
          ]} />
        )}
      </Drawer>
    </>
  );
};

export default Opportunities;
