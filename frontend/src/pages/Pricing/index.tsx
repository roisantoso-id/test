import { getProducts, saveProduct } from '@/services/api';
import type { ActionType, ProColumns } from '@ant-design/pro-components';
import { ProTable, ModalForm, ProFormText, ProFormSelect, ProFormDigit, ProFormTextArea } from '@ant-design/pro-components';
import { useIntl } from '@umijs/max';
import { Button, message, Tag } from 'antd';
import { PlusOutlined } from '@ant-design/icons';
import React, { useRef, useState } from 'react';

const fmtPrice = (v: number) => v ? `Rp ${v.toLocaleString()}` : '-';
const fmtCny = (v: number) => v ? `¥ ${v.toLocaleString()}` : '-';

const Pricing: React.FC = () => {
  const intl = useIntl();
  const actionRef = useRef<ActionType>();
  const [modalOpen, setModalOpen] = useState(false);
  const [currentRow, setCurrentRow] = useState<API.Product | undefined>();

  const columns: ProColumns<API.Product>[] = [
    { title: '编号', dataIndex: 'code', width: 90 },
    { title: '服务项目', dataIndex: 'name_zh', ellipsis: true, width: 220 },
    { title: '印尼语', dataIndex: 'name_id', ellipsis: true, search: false, hideInTable: true },
    {
      title: '分类',
      dataIndex: 'category',
      width: 80,
      valueEnum: {
        '签证': { text: '签证' },
        '企业服务': { text: '企业服务' },
        '财税服务': { text: '财税服务' },
      },
    },
    {
      title: '子类',
      dataIndex: 'type',
      width: 80,
      valueEnum: {
        '落地签': { text: '落地签' },
        '商务签': { text: '商务签' },
        '特殊事项': { text: '特殊事项' },
      },
    },
    {
      title: '成本价(IDR)',
      dataIndex: 'cost_price',
      search: false,
      width: 120,
      render: (_, r) => fmtPrice(r.cost_price),
    },
    {
      title: '渠道价(IDR)',
      dataIndex: 'channel_price_idr',
      search: false,
      width: 120,
      render: (_, r) => fmtPrice(r.channel_price_idr),
    },
    {
      title: '渠道价(CNY)',
      dataIndex: 'channel_price_cny',
      search: false,
      width: 110,
      render: (_, r) => fmtCny(r.channel_price_cny),
    },
    {
      title: '直客价(IDR)',
      dataIndex: 'price_idr',
      search: false,
      width: 120,
      render: (_, r) => fmtPrice(r.price_idr),
    },
    {
      title: '直客价(CNY)',
      dataIndex: 'price_cny',
      search: false,
      width: 110,
      render: (_, r) => fmtCny(r.price_cny),
    },
    {
      title: '状态',
      dataIndex: 'status',
      width: 70,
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
      width: 60,
      render: (_, record) => (
        <a onClick={() => { setCurrentRow(record); setModalOpen(true); }}>
          编辑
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
        scroll={{ x: 1200 }}
        request={async (params) => {
          const res = await getProducts(params);
          return { data: res.data, total: res.total, success: res.success };
        }}
        pagination={{ defaultPageSize: 20 }}
        toolBarRender={() => [
          <Button key="add" type="primary" icon={<PlusOutlined />}
            onClick={() => { setCurrentRow(undefined); setModalOpen(true); }}>
            新增
          </Button>,
        ]}
      />
      <ModalForm
        title={currentRow ? '编辑服务' : '新增服务'}
        open={modalOpen}
        onOpenChange={setModalOpen}
        initialValues={currentRow}
        modalProps={{ destroyOnClose: true, width: 700, styles: { body: { paddingTop: 24 } } }}
        grid={true}
        rowProps={{ gutter: [24, 16] }}
        colProps={{ span: 12 }}
        onFinish={async (values) => {
          await saveProduct({ ...values, id: currentRow?.id });
          message.success('保存成功');
          setModalOpen(false);
          actionRef.current?.reload();
          return true;
        }}
      >
        <ProFormText name="code" label="编号" rules={[{ required: true }]} />
        <ProFormText name="name_zh" label="服务项目" rules={[{ required: true }]} />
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
        <ProFormSelect name="status" label="状态" initialValue="active" options={[
          { label: '在线', value: 'active' },
          { label: '停用', value: 'inactive' },
        ]} />
        <ProFormDigit name="cost_price" label="成本价(IDR)" fieldProps={{ precision: 0 }} />
        <ProFormDigit name="channel_price_idr" label="渠道价(IDR)" fieldProps={{ precision: 0 }} />
        <ProFormDigit name="channel_price_cny" label="渠道价(CNY)" fieldProps={{ precision: 0 }} />
        <ProFormDigit name="price_idr" label="直客价(IDR)" fieldProps={{ precision: 0 }} />
        <ProFormDigit name="price_cny" label="直客价(CNY)" fieldProps={{ precision: 0 }} />
        <ProFormTextArea colProps={{ span: 24 }} name="description" label="备注" />
      </ModalForm>
    </>
  );
};

export default Pricing;
