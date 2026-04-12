import { getPaymentAccounts, savePaymentAccount, deletePaymentAccount } from '@/services/api';
import type { ActionType, ProColumns } from '@ant-design/pro-components';
import { ProTable, ModalForm, ProFormText, ProFormSelect, ProFormTextArea } from '@ant-design/pro-components';
import { Button, message, Popconfirm, Tag, Card } from 'antd';
import { PlusOutlined } from '@ant-design/icons';
import React, { useRef, useState } from 'react';

const typeOptions = [
  { label: '人民币对公', value: 'rmb_public', color: 'blue' },
  { label: '人民币对私', value: 'rmb_private', color: 'cyan' },
  { label: '印尼盾对公', value: 'idr_public', color: 'green' },
  { label: '印尼盾对私', value: 'idr_private', color: 'lime' },
];

const Settings: React.FC = () => {
  const actionRef = useRef<ActionType>();
  const [modalOpen, setModalOpen] = useState(false);
  const [currentRow, setCurrentRow] = useState<API.PaymentAccount | undefined>();

  const columns: ProColumns<API.PaymentAccount>[] = [
    {
      title: '收款方式',
      dataIndex: 'type',
      width: 120,
      render: (_, record) => {
        const opt = typeOptions.find((o) => o.value === record.type);
        return <Tag color={opt?.color || 'default'}>{opt?.label || record.type}</Tag>;
      },
      valueEnum: Object.fromEntries(typeOptions.map((o) => [o.value, { text: o.label }])),
    },
    { title: '公司主体', dataIndex: 'company_name', ellipsis: true },
    { title: '开户行', dataIndex: 'bank_name', ellipsis: true },
    { title: '账户名称', dataIndex: 'account_name', ellipsis: true, search: false },
    { title: '账号', dataIndex: 'account_number', ellipsis: true, search: false },
    { title: '支行', dataIndex: 'branch', ellipsis: true, search: false },
    {
      title: '状态',
      dataIndex: 'status',
      width: 80,
      render: (_, record) => (
        <Tag color={record.status === 'active' ? 'green' : 'red'}>
          {record.status === 'active' ? '启用' : '停用'}
        </Tag>
      ),
      valueEnum: {
        active: { text: '启用', status: 'Success' },
        inactive: { text: '停用', status: 'Error' },
      },
    },
    { title: '备注', dataIndex: 'notes', ellipsis: true, search: false },
    {
      title: '操作',
      valueType: 'option',
      width: 120,
      render: (_, record) => [
        <a key="edit" onClick={() => { setCurrentRow(record); setModalOpen(true); }}>编辑</a>,
        <Popconfirm key="del" title="确认删除该账户?" onConfirm={async () => {
          await deletePaymentAccount(record.id);
          message.success('已删除');
          actionRef.current?.reload();
        }}>
          <a style={{ color: 'red' }}>删除</a>
        </Popconfirm>,
      ],
    },
  ];

  return (
    <Card title="收款账户设置" bordered={false}>
      <ProTable<API.PaymentAccount>
        actionRef={actionRef}
        rowKey="id"
        columns={columns}
        search={{ labelWidth: 100 }}
        request={async (params) => {
          const res = await getPaymentAccounts(params);
          return { data: res.data || [], total: (res.data || []).length, success: true };
        }}
        toolBarRender={() => [
          <Button key="add" type="primary" icon={<PlusOutlined />}
            onClick={() => { setCurrentRow(undefined); setModalOpen(true); }}>
            新增账户
          </Button>,
        ]}
        pagination={false}
      />
      <ModalForm
        title={currentRow ? '编辑收款账户' : '新增收款账户'}
        open={modalOpen}
        onOpenChange={setModalOpen}
        initialValues={currentRow}
        modalProps={{ destroyOnClose: true, width: 600, styles: { body: { paddingTop: 24 } } }}
        grid={true}
        rowProps={{ gutter: [24, 16] }}
        colProps={{ span: 12 }}
        onFinish={async (values) => {
          await savePaymentAccount({ ...values, id: currentRow?.id });
          message.success('保存成功');
          setModalOpen(false);
          actionRef.current?.reload();
          return true;
        }}
      >
        <ProFormSelect name="type" label="收款方式" rules={[{ required: true }]}
          options={typeOptions.map((o) => ({ label: o.label, value: o.value }))} />
        <ProFormSelect name="status" label="状态" initialValue="active"
          options={[{ label: '启用', value: 'active' }, { label: '停用', value: 'inactive' }]} />
        <ProFormText name="company_name" label="公司主体" rules={[{ required: true }]} />
        <ProFormText name="bank_name" label="开户行" rules={[{ required: true }]} />
        <ProFormText name="account_name" label="账户名称" rules={[{ required: true }]} />
        <ProFormText name="account_number" label="账号" rules={[{ required: true }]} />
        <ProFormText name="branch" label="支行" />
        <ProFormTextArea colProps={{ span: 24 }} name="notes" label="备注" />
      </ModalForm>
    </Card>
  );
};

export default Settings;
