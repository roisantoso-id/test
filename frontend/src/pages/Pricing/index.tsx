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

  const columns: ProColumns<API.Product>[] = [
    { title: intl.formatMessage({ id: 'pricing.code' }), dataIndex: 'code', width: 100 },
    { title: intl.formatMessage({ id: 'pricing.nameZh' }), dataIndex: 'name_zh', ellipsis: true },
    { title: intl.formatMessage({ id: 'pricing.nameId' }), dataIndex: 'name_id', ellipsis: true, search: false },
    {
      title: '服务分类',
      dataIndex: 'category',
      valueEnum: {
        '签证': { text: '签证' },
        '企业服务': { text: '企业服务' },
        '财税服务': { text: '财税服务' },
      },
    },
    {
      title: '服务子类',
      dataIndex: 'type',
      valueEnum: {
        '落地签': { text: '落地签' },
        '商务签': { text: '商务签' },
        '特殊事项': { text: '特殊事项' },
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
          {record.status === 'active' ? '在线' : '停用'}
        </Tag>
      ),
      valueEnum: {
        active: { text: '在线', status: 'Success' },
        inactive: { text: '停用', status: 'Error' },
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
        pagination={{ defaultPageSize: 20 }}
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
        modalProps={{ destroyOnClose: true, width: 700, styles: { body: { paddingTop: 24 } } }}
        grid={true}
        rowProps={{ gutter: [24, 16] }}
        colProps={{ span: 12 }}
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
        <ProFormText name="name_id" label="印尼语名称" />
        <ProFormSelect name="category" label="服务分类" rules={[{ required: true }]} options={[
          { label: '签证', value: '签证' },
          { label: '企业服务', value: '企业服务' },
          { label: '财税服务', value: '财税服务' },
        ]} />
        <ProFormSelect name="type" label="服务子类" options={[
          { label: '落地签', value: '落地签' },
          { label: '商务签', value: '商务签' },
          { label: '特殊事项', value: '特殊事项' },
        ]} />
        <ProFormDigit name="price" label={intl.formatMessage({ id: 'pricing.price' })} />
        <ProFormText name="unit" label={intl.formatMessage({ id: 'pricing.unit' })} initialValue="IDR" />
        <ProFormSelect name="status" label={intl.formatMessage({ id: 'pricing.status' })} initialValue="active" options={[
          { label: '在线', value: 'active' },
          { label: '停用', value: 'inactive' },
        ]} />
        <ProFormTextArea colProps={{ span: 24 }} name="description" label={intl.formatMessage({ id: 'common.notes' })} />
      </ModalForm>
    </>
  );
};

export default Pricing;
