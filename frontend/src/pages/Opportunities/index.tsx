import { getOpportunities, saveOpportunity, getQuotationItems, saveQuotationItems, getCustomers } from '@/services/api';
import type { ActionType, ProColumns } from '@ant-design/pro-components';
import { ProTable, ModalForm, ProFormText, ProFormSelect, ProFormTextArea, ProFormDigit } from '@ant-design/pro-components';
import { useIntl } from '@umijs/max';
import { Button, message, Space, Tag, Drawer, Table, InputNumber, Input, Select, Popconfirm } from 'antd';
import { PlusOutlined, DeleteOutlined } from '@ant-design/icons';
import React, { useRef, useState, useCallback } from 'react';

const statusOptions = [
  { label: '报价中', value: 'quoting', color: 'processing' },
  { label: '已报价', value: 'quoted', color: 'blue' },
  { label: '谈判中', value: 'negotiating', color: 'orange' },
  { label: '已成交', value: 'won', color: 'success' },
  { label: '已失败', value: 'lost', color: 'error' },
];

const currencyOptions = [
  { label: 'IDR', value: 'IDR' },
  { label: 'USD', value: 'USD' },
  { label: 'CNY', value: 'CNY' },
];

const Opportunities: React.FC = () => {
  const intl = useIntl();
  const actionRef = useRef<ActionType>();
  const [modalOpen, setModalOpen] = useState(false);
  const [currentRow, setCurrentRow] = useState<API.Opportunity | undefined>();

  // Quotation drawer state
  const [quotationDrawerOpen, setQuotationDrawerOpen] = useState(false);
  const [quotationOpp, setQuotationOpp] = useState<API.Opportunity | undefined>();
  const [quotationItems, setQuotationItems] = useState<API.QuotationItem[]>([]);
  const [quotationCurrency, setQuotationCurrency] = useState<string>('IDR');
  const [quotationLoading, setQuotationLoading] = useState(false);
  const [saving, setSaving] = useState(false);

  const statusColorMap: Record<string, string> = Object.fromEntries(
    statusOptions.map((s) => [s.value, s.color]),
  );

  const openQuotationDrawer = useCallback(async (record: API.Opportunity) => {
    setQuotationOpp(record);
    setQuotationCurrency(record.currency || 'IDR');
    setQuotationDrawerOpen(true);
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

  const totalAmount = quotationItems.reduce((sum, item) => sum + (item.amount || 0), 0);

  const handleSaveQuotation = useCallback(async () => {
    if (!quotationOpp) return;
    setSaving(true);
    try {
      await saveQuotationItems({ opportunity_id: quotationOpp.id, items: quotationItems });
      message.success(intl.formatMessage({ id: 'common.saveSuccess' }));
      actionRef.current?.reload();
    } finally {
      setSaving(false);
    }
  }, [quotationOpp, quotationItems, intl]);

  const handleDownloadPdf = useCallback(() => {
    if (!quotationOpp) return;
    window.open(`/api/handler.php?action=getQuotationPdf&opportunity_id=${quotationOpp.id}`, '_blank');
  }, [quotationOpp]);

  const quotationColumns = [
    {
      title: intl.formatMessage({ id: 'opportunities.serviceName' }),
      dataIndex: 'service_name',
      render: (_: any, __: any, index: number) => (
        <Input
          value={quotationItems[index]?.service_name}
          onChange={(e) => handleItemChange(index, 'service_name', e.target.value)}
        />
      ),
    },
    {
      title: intl.formatMessage({ id: 'opportunities.quantity' }),
      dataIndex: 'quantity',
      width: 100,
      render: (_: any, __: any, index: number) => (
        <InputNumber
          min={0}
          value={quotationItems[index]?.quantity}
          onChange={(v) => handleItemChange(index, 'quantity', v || 0)}
        />
      ),
    },
    {
      title: intl.formatMessage({ id: 'opportunities.unitPrice' }),
      dataIndex: 'unit_price',
      width: 140,
      render: (_: any, __: any, index: number) => (
        <InputNumber
          min={0}
          value={quotationItems[index]?.unit_price}
          onChange={(v) => handleItemChange(index, 'unit_price', v || 0)}
        />
      ),
    },
    {
      title: intl.formatMessage({ id: 'opportunities.amount' }),
      dataIndex: 'amount',
      width: 140,
      render: (_: any, __: any, index: number) => (
        <span>{(quotationItems[index]?.amount || 0).toLocaleString()}</span>
      ),
    },
    {
      title: intl.formatMessage({ id: 'common.notes' }),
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
      width: 50,
      render: (_: any, __: any, index: number) => (
        <Popconfirm
          title={intl.formatMessage({ id: 'common.confirmDelete' })}
          onConfirm={() => handleRemoveItem(index)}
        >
          <Button type="text" danger icon={<DeleteOutlined />} />
        </Popconfirm>
      ),
    },
  ];

  const columns: ProColumns<API.Opportunity>[] = [
    { title: intl.formatMessage({ id: 'opportunities.name' }), dataIndex: 'name', ellipsis: true },
    { title: intl.formatMessage({ id: 'contracts.customer' }), dataIndex: 'customer_name', ellipsis: true },
    { title: intl.formatMessage({ id: 'leads.contact' }), dataIndex: 'contact_person', search: false },
    { title: intl.formatMessage({ id: 'leads.phone' }), dataIndex: 'phone', search: false },
    { title: intl.formatMessage({ id: 'opportunities.requirement' }), dataIndex: 'requirement', ellipsis: true, search: false },
    {
      title: intl.formatMessage({ id: 'opportunities.status' }),
      dataIndex: 'status',
      render: (_, record) => {
        const opt = statusOptions.find((o) => o.value === record.status);
        return <Tag color={opt?.color || 'default'}>{opt?.label || record.status}</Tag>;
      },
      valueEnum: Object.fromEntries(statusOptions.map((o) => [o.value, { text: o.label }])),
    },
    {
      title: intl.formatMessage({ id: 'opportunities.currency' }),
      dataIndex: 'currency',
      search: false,
    },
    {
      title: intl.formatMessage({ id: 'opportunities.totalAmount' }),
      dataIndex: 'total_amount',
      search: false,
      render: (v: any) => (v || 0).toLocaleString(),
    },
    { title: intl.formatMessage({ id: 'opportunities.owner' }), dataIndex: 'owner' },
    {
      title: intl.formatMessage({ id: 'common.time' }),
      dataIndex: 'created_at',
      valueType: 'dateTime',
      search: false,
    },
    {
      title: intl.formatMessage({ id: 'common.actions' }),
      valueType: 'option',
      render: (_, record) => (
        <Space>
          <a onClick={() => { setCurrentRow(record); setModalOpen(true); }}>
            {intl.formatMessage({ id: 'common.edit' })}
          </a>
          <a onClick={() => openQuotationDrawer(record)}>
            {intl.formatMessage({ id: 'opportunities.editQuotation' })}
          </a>
        </Space>
      ),
    },
  ];

  return (
    <>
      <ProTable<API.Opportunity>
        headerTitle={intl.formatMessage({ id: 'menu.opportunities' })}
        actionRef={actionRef}
        rowKey="id"
        columns={columns}
        request={async (params) => {
          const res = await getOpportunities(params);
          return { data: res.data, total: res.total, success: res.success };
        }}
        toolBarRender={() => [
          <Button
            key="add"
            type="primary"
            icon={<PlusOutlined />}
            onClick={() => { setCurrentRow(undefined); setModalOpen(true); }}
          >
            {intl.formatMessage({ id: 'common.add' })}
          </Button>,
        ]}
      />
      <ModalForm
        title={currentRow ? intl.formatMessage({ id: 'common.edit' }) : intl.formatMessage({ id: 'common.add' })}
        open={modalOpen}
        onOpenChange={setModalOpen}
        initialValues={currentRow}
        modalProps={{ destroyOnClose: true, width: 700, styles: { body: { paddingTop: 24 } } }}
        grid={true}
        rowProps={{ gutter: [24, 16] }}
        colProps={{ span: 12 }}
        onFinish={async (values) => {
          await saveOpportunity({ ...values, id: currentRow?.id });
          message.success(intl.formatMessage({ id: 'common.saveSuccess' }));
          setModalOpen(false);
          actionRef.current?.reload();
          return true;
        }}
      >
        <ProFormText name="name" label={intl.formatMessage({ id: 'opportunities.name' })} rules={[{ required: true }]} />
        <ProFormSelect
          name="customer_id"
          label={intl.formatMessage({ id: 'contracts.customer' })}
          showSearch
          request={async () => {
            const res = await getCustomers({ pageSize: 999 });
            return (res.data || []).map((c: API.Customer) => ({
              label: c.short_name || c.name,
              value: c.id,
            }));
          }}
        />
        <ProFormText name="contact_person" label={intl.formatMessage({ id: 'leads.contact' })} />
        <ProFormText name="phone" label={intl.formatMessage({ id: 'leads.phone' })} />
        <ProFormTextArea colProps={{ span: 24 }} name="requirement" label={intl.formatMessage({ id: 'opportunities.requirement' })} />
        <ProFormSelect name="status" label={intl.formatMessage({ id: 'opportunities.status' })} options={statusOptions.map((o) => ({ label: o.label, value: o.value }))} />
        <ProFormSelect name="currency" label={intl.formatMessage({ id: 'opportunities.currency' })} options={currencyOptions} />
        <ProFormDigit name="total_amount" label={intl.formatMessage({ id: 'opportunities.totalAmount' })} />
        <ProFormText name="owner" label={intl.formatMessage({ id: 'opportunities.owner' })} />
        <ProFormTextArea colProps={{ span: 24 }} name="notes" label={intl.formatMessage({ id: 'common.notes' })} />
      </ModalForm>

      <Drawer
        title={intl.formatMessage({ id: 'opportunities.editQuotation' })}
        width={900}
        open={quotationDrawerOpen}
        onClose={() => { setQuotationDrawerOpen(false); setQuotationOpp(undefined); setQuotationItems([]); }}
        destroyOnClose
        extra={
          <Space>
            <Button onClick={handleDownloadPdf}>
              {intl.formatMessage({ id: 'opportunities.downloadPdf' })}
            </Button>
            <Button type="primary" loading={saving} onClick={handleSaveQuotation}>
              {intl.formatMessage({ id: 'opportunities.saveQuotation' })}
            </Button>
          </Space>
        }
      >
        {quotationOpp && (
          <>
            <div style={{ marginBottom: 16 }}>
              <span style={{ marginRight: 8 }}>{intl.formatMessage({ id: 'opportunities.currency' })}:</span>
              <Select
                value={quotationCurrency}
                onChange={setQuotationCurrency}
                options={currencyOptions}
                style={{ width: 100 }}
              />
            </div>
            <Table
              dataSource={quotationItems}
              columns={quotationColumns}
              rowKey={(_, index) => String(index)}
              pagination={false}
              loading={quotationLoading}
              footer={() => (
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <Button type="dashed" icon={<PlusOutlined />} onClick={handleAddItem}>
                    {intl.formatMessage({ id: 'opportunities.addService' })}
                  </Button>
                  <span style={{ fontWeight: 'bold', fontSize: 16 }}>
                    {intl.formatMessage({ id: 'opportunities.total' })}: {quotationCurrency} {totalAmount.toLocaleString()}
                  </span>
                </div>
              )}
            />
          </>
        )}
      </Drawer>
    </>
  );
};

export default Opportunities;
