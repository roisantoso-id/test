import { getChannels, saveChannel, deleteChannel } from '@/services/api';
import type { ActionType, ProColumns } from '@ant-design/pro-components';
import { ProTable, ModalForm, ProFormText, ProFormSelect, ProFormDigit, ProFormTextArea } from '@ant-design/pro-components';
import { Button, message, Popconfirm, Tag } from 'antd';
import { PlusOutlined } from '@ant-design/icons';
import React, { useRef, useState } from 'react';

const settlementCycleOptions = [
  { label: '月结', value: 'monthly' },
  { label: '季结', value: 'quarterly' },
  { label: '半年结', value: 'semi_annual' },
  { label: '年结', value: 'annual' },
  { label: '单次结算', value: 'one_time' },
];

const Channels: React.FC = () => {
  const actionRef = useRef<ActionType>();
  const [modalOpen, setModalOpen] = useState(false);
  const [currentRow, setCurrentRow] = useState<API.Channel | undefined>();

  const columns: ProColumns<API.Channel>[] = [
    { title: '渠道名称', dataIndex: 'name', ellipsis: true },
    {
      title: '结算周期',
      dataIndex: 'settlement_cycle',
      width: 100,
      search: false,
      valueEnum: {
        monthly: { text: '月结' },
        quarterly: { text: '季结' },
        semi_annual: { text: '半年结' },
        annual: { text: '年结' },
        one_time: { text: '单次结算' },
      },
    },
    { title: '联系人', dataIndex: 'contact_person', width: 100, search: false },
    { title: '联系电话', dataIndex: 'contact_phone', width: 130, search: false },
    { title: '联系邮箱', dataIndex: 'contact_email', width: 160, search: false, ellipsis: true },
    {
      title: '状态',
      dataIndex: 'status',
      width: 80,
      valueEnum: {
        active: { text: '启用', status: 'Success' },
        inactive: { text: '停用', status: 'Default' },
      },
    },
    { title: '备注', dataIndex: 'notes', width: 150, search: false, ellipsis: true },
    { title: '创建时间', dataIndex: 'created_at', width: 160, search: false, sorter: true },
    {
      title: '操作',
      valueType: 'option',
      width: 120,
      render: (_, record) => [
        <a key="edit" onClick={() => { setCurrentRow(record); setModalOpen(true); }}>编辑</a>,
        <Popconfirm key="del" title="确认删除该渠道?" onConfirm={async () => {
          await deleteChannel(record.id);
          message.success('已删除');
          actionRef.current?.reload();
        }}>
          <a style={{ color: 'red' }}>删除</a>
        </Popconfirm>,
      ],
    },
  ];

  return (
    <>
      <ProTable<API.Channel>
        headerTitle="渠道管理"
        actionRef={actionRef}
        rowKey="id"
        columns={columns}
        request={async (params) => {
          const res = await getChannels(params);
          return { data: res.data || [], total: res.total || 0, success: true };
        }}
        pagination={{ defaultPageSize: 20 }}
        toolBarRender={() => [
          <Button key="add" type="primary" icon={<PlusOutlined />} onClick={() => { setCurrentRow(undefined); setModalOpen(true); }}>
            新增渠道
          </Button>,
        ]}
      />
      <ModalForm
        title={currentRow ? '编辑渠道' : '新增渠道'}
        open={modalOpen}
        onOpenChange={(open) => { if (!open) { setCurrentRow(undefined); } setModalOpen(open); }}
        initialValues={currentRow || { status: 'active', settlement_cycle: 'monthly', profit_ratio: 0 }}
        modalProps={{ destroyOnClose: true, styles: { body: { paddingTop: 24 } } }}
        grid={true}
        onFinish={async (values) => {
          await saveChannel({ ...values, id: currentRow?.id });
          message.success(currentRow ? '更新成功' : '创建成功');
          setModalOpen(false);
          actionRef.current?.reload();
          return true;
        }}
      >
        <ProFormText name="name" label="渠道名称" colProps={{ span: 12 }} rules={[{ required: true, message: '请输入渠道名称' }]} />
        <ProFormSelect name="settlement_cycle" label="结算周期" colProps={{ span: 12 }} options={settlementCycleOptions} rules={[{ required: true }]} />
        <ProFormText name="contact_person" label="联系人" colProps={{ span: 12 }} />
        <ProFormText name="contact_phone" label="联系电话" colProps={{ span: 12 }} />
        <ProFormText name="contact_email" label="联系邮箱" colProps={{ span: 12 }} />
        <ProFormSelect name="status" label="状态" colProps={{ span: 12 }} options={[{ label: '启用', value: 'active' }, { label: '停用', value: 'inactive' }]} />
        {/* 渠道佣金已改用新口径：佣金 = Σ(成交价 - 渠道价)，不再需要 ratio 字段。
            保留 commission_ratio 在 DB 以兼容老记录，但表单不暴露。 */}
        <ProFormTextArea
          name="notes"
          label="备注"
          colProps={{ span: 24 }}
          tooltip="新口径：渠道佣金 = 逐项(实际成交金额 - 服务定价.渠道价 × 数量) 累加，不再乘 ratio"
        />
      </ModalForm>
    </>
  );
};

export default Channels;
