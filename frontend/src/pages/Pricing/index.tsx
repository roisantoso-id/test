import { getProducts, saveProduct } from '@/services/api';
import type { ActionType, ProColumns } from '@ant-design/pro-components';
import { ProTable, ModalForm, ProFormText, ProFormSelect, ProFormDigit, ProFormTextArea } from '@ant-design/pro-components';
import { useIntl } from '@umijs/max';
import { Button, message, Tag } from 'antd';
import { PlusOutlined } from '@ant-design/icons';
import React, { useRef, useState } from 'react';

const Pricing: React.FC = () => {
  const intl = useIntl();
  const actionRef = useRef<ActionType>();
  const [modalOpen, setModalOpen] = useState(false);
  const [currentRow, setCurrentRow] = useState<API.Product | undefined>();

  const categoryLabels: Record<string, string> = {
    visa: '签证服务',
    enterprise: '企业服务',
    qualification: '资质办理',
    tax: '财税服务',
  };

  const columns: ProColumns<API.Product>[] = [
    { title: intl.formatMessage({ id: 'pricing.code' }), dataIndex: 'code', width: 120 },
    { title: intl.formatMessage({ id: 'pricing.nameZh' }), dataIndex: 'name_zh', ellipsis: true },
    { title: intl.formatMessage({ id: 'pricing.nameEn' }), dataIndex: 'name_en', ellipsis: true, search: false },
    { title: intl.formatMessage({ id: 'pricing.nameId' }), dataIndex: 'name_id', ellipsis: true, search: false },
    {
      title: intl.formatMessage({ id: 'pricing.category' }),
      dataIndex: 'category',
      valueEnum: {
        visa: { text: '签证服务' },
        enterprise: { text: '企业服务' },
        qualification: { text: '资质办理' },
        tax: { text: '财税服务' },
      },
    },
    {
      title: intl.formatMessage({ id: 'pricing.price' }),
      dataIndex: 'price',
      search: false,
      render: (_, record) => `${record.unit} ${(record.price || 0).toLocaleString()}`,
    },
    {
      title: intl.formatMessage({ id: 'pricing.status' }),
      dataIndex: 'status',
      render: (_, record) => (
        <Tag color={record.status === 'active' ? 'green' : 'red'}>
          {record.status === 'active' ? intl.formatMessage({ id: 'pricing.active' }) : intl.formatMessage({ id: 'pricing.inactive' })}
        </Tag>
      ),
      valueEnum: {
        active: { text: 'Active', status: 'Success' },
        inactive: { text: 'Inactive', status: 'Error' },
      },
    },
    {
      title: intl.formatMessage({ id: 'common.actions' }),
      valueType: 'option',
      render: (_, record) => (
        <a onClick={() => { setCurrentRow(record); setModalOpen(true); }}>
          {intl.formatMessage({ id: 'common.edit' })}
        </a>
      ),
    },
  ];

  return (
    <>
      <ProTable<API.Product>
        headerTitle={intl.formatMessage({ id: 'menu.pricing' })}
        actionRef={actionRef}
        rowKey="id"
        columns={columns}
        request={async (params) => {
          const res = await getProducts(params);
          return { data: res.data, total: res.total, success: res.success };
        }}
        toolBarRender={() => [
          <Button key="add" type="primary" icon={<PlusOutlined />}
            onClick={() => { setCurrentRow(undefined); setModalOpen(true); }}>
            {intl.formatMessage({ id: 'common.add' })}
          </Button>,
        ]}
      />
      <ModalForm
        title={currentRow ? intl.formatMessage({ id: 'common.edit' }) : intl.formatMessage({ id: 'common.add' })}
        open={modalOpen}
        onOpenChange={setModalOpen}
        initialValues={currentRow}
        modalProps={{ destroyOnClose: true, styles: { body: { paddingTop: 24 } } }}
        onFinish={async (values) => {
          await saveProduct({ ...values, id: currentRow?.id });
          message.success(intl.formatMessage({ id: 'common.saveSuccess' }));
          setModalOpen(false);
          actionRef.current?.reload();
          return true;
        }}
      >
        <ProFormText name="code" label={intl.formatMessage({ id: 'pricing.code' })} rules={[{ required: true }]} />
        <ProFormText name="name_zh" label={intl.formatMessage({ id: 'pricing.nameZh' })} rules={[{ required: true }]} />
        <ProFormText name="name_en" label={intl.formatMessage({ id: 'pricing.nameEn' })} rules={[{ required: true }]} />
        <ProFormText name="name_id" label={intl.formatMessage({ id: 'pricing.nameId' })} rules={[{ required: true }]} />
        <ProFormSelect name="category" label={intl.formatMessage({ id: 'pricing.category' })} rules={[{ required: true }]} options={[
          { label: '签证服务', value: 'visa' },
          { label: '企业服务', value: 'enterprise' },
          { label: '资质办理', value: 'qualification' },
          { label: '财税服务', value: 'tax' },
        ]} />
        <ProFormDigit name="price" label={intl.formatMessage({ id: 'pricing.price' })} />
        <ProFormText name="unit" label={intl.formatMessage({ id: 'pricing.unit' })} initialValue="IDR" />
        <ProFormSelect name="status" label={intl.formatMessage({ id: 'pricing.status' })} initialValue="active" options={[
          { label: 'Active', value: 'active' },
          { label: 'Inactive', value: 'inactive' },
        ]} />
        <ProFormTextArea name="description" label={intl.formatMessage({ id: 'common.notes' })} />
      </ModalForm>
    </>
  );
};

export default Pricing;
