import { getCustomers, saveCustomer, deleteCustomer } from '@/services/api';
import type { ActionType, ProColumns } from '@ant-design/pro-components';
import { ProTable, ModalForm, ProFormText, ProFormSelect, ProFormTextArea, ProForm } from '@ant-design/pro-components';
import { useIntl } from '@umijs/max';
import { Button, message, Popconfirm, Space } from 'antd';
import { PlusOutlined } from '@ant-design/icons';
import React, { useRef, useState } from 'react';

const industryOptions = [
  { label: '跨境电商', value: '跨境电商' },
  { label: '国内电商', value: '国内电商' },
  { label: '物流/货代', value: '物流/货代' },
  { label: '外贸/进出口', value: '外贸/进出口' },
  { label: '生产制造', value: '生产制造' },
  { label: '零售批发', value: '零售批发' },
  { label: 'IT/科技', value: 'IT/科技' },
  { label: '金融投资', value: '金融投资' },
  { label: '房地产', value: '房地产' },
  { label: '咨询服务', value: '咨询服务' },
  { label: '教育培训', value: '教育培训' },
  { label: '医疗健康', value: '医疗健康' },
  { label: '餐饮食品', value: '餐饮食品' },
  { label: '旅游酒店', value: '旅游酒店' },
  { label: '媒体/广告', value: '媒体/广告' },
  { label: '其他', value: '其他' },
];

const levelOptions = [
  { label: 'L2 - 央企总部和龙头企业', value: 'L2' },
  { label: 'L3 - 国有企业和上市公司', value: 'L3' },
  { label: 'L4 - 非上市品牌公司', value: 'L4' },
  { label: 'L5 - 中小型企业', value: 'L5' },
  { label: 'L6 - 个人创业小公司', value: 'L6' },
];

const Customers: React.FC = () => {
  const intl = useIntl();
  const actionRef = useRef<ActionType>();
  const [modalOpen, setModalOpen] = useState(false);
  const [currentRow, setCurrentRow] = useState<API.Customer | undefined>();

  const columns: ProColumns<API.Customer>[] = [
    {
      title: intl.formatMessage({ id: 'customers.groupName' }),
      dataIndex: 'group_name',
      ellipsis: true,
      render: (_, record) => (
        <span style={{ color: '#1677ff', fontWeight: 'bold' }}>{record.group_name}</span>
      ),
    },
    { title: intl.formatMessage({ id: 'customers.shortName' }), dataIndex: 'short_name', ellipsis: true },
    { title: intl.formatMessage({ id: 'customers.companyName' }), dataIndex: 'name', ellipsis: true },
    { title: intl.formatMessage({ id: 'customers.wechat' }), dataIndex: 'wechat', search: false },
    { title: 'Email', dataIndex: 'email', search: false },
    {
      title: intl.formatMessage({ id: 'customers.industry' }),
      dataIndex: 'industry',
      valueEnum: Object.fromEntries(industryOptions.map((o) => [o.value, { text: o.label }])),
    },
    {
      title: intl.formatMessage({ id: 'customers.level' }),
      dataIndex: 'level',
      valueEnum: Object.fromEntries(levelOptions.map((o) => [o.value, { text: o.label }])),
    },
    { title: intl.formatMessage({ id: 'leads.contact' }), dataIndex: 'contact_person', search: false },
    { title: intl.formatMessage({ id: 'leads.phone' }), dataIndex: 'phone', search: false },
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
          <Popconfirm
            title={intl.formatMessage({ id: 'common.confirmDelete' })}
            onConfirm={async () => {
              await deleteCustomer(record.id);
              message.success(intl.formatMessage({ id: 'common.deleteSuccess' }));
              actionRef.current?.reload();
            }}
          >
            <a style={{ color: '#ff4d4f' }}>{intl.formatMessage({ id: 'common.delete' })}</a>
          </Popconfirm>
        </Space>
      ),
    },
  ];

  return (
    <>
      <ProTable<API.Customer>
        headerTitle={intl.formatMessage({ id: 'menu.customers' })}
        actionRef={actionRef}
        rowKey="id"
        columns={columns}
        request={async (params) => {
          const res = await getCustomers(params);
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
        modalProps={{ destroyOnClose: true, width: 700 }}
        onFinish={async (values) => {
          await saveCustomer({ ...values, id: currentRow?.id });
          message.success(intl.formatMessage({ id: 'common.saveSuccess' }));
          setModalOpen(false);
          actionRef.current?.reload();
          return true;
        }}
      >
        <ProForm.Group>
          <ProFormText width="sm" name="short_name" label={intl.formatMessage({ id: 'customers.shortName' })} rules={[{ required: true }]} />
          <ProFormText width="sm" name="name" label={intl.formatMessage({ id: 'customers.companyName' })} rules={[{ required: true }]} />
        </ProForm.Group>
        <ProForm.Group>
          <ProFormText width="sm" name="contact_person" label={intl.formatMessage({ id: 'leads.contact' })} />
          <ProFormText width="sm" name="phone" label={intl.formatMessage({ id: 'leads.phone' })} />
        </ProForm.Group>
        <ProForm.Group>
          <ProFormText width="sm" name="wechat" label={intl.formatMessage({ id: 'customers.wechat' })} />
          <ProFormText width="sm" name="email" label="Email" />
        </ProForm.Group>
        <ProForm.Group>
          <ProFormSelect width="sm" name="industry" label={intl.formatMessage({ id: 'customers.industry' })} options={industryOptions} />
          <ProFormSelect width="sm" name="level" label={intl.formatMessage({ id: 'customers.level' })} options={levelOptions} />
        </ProForm.Group>
        <ProForm.Group>
          <ProFormText width="sm" name="country" label="Country" />
          <ProFormText width="sm" name="address" label="Address" />
        </ProForm.Group>
        <ProFormTextArea name="notes" label={intl.formatMessage({ id: 'common.notes' })} />
      </ModalForm>
    </>
  );
};

export default Customers;
