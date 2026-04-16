import { getCustomers, saveCustomer, deleteCustomer, saveOpportunity, getCustomerSources, getChannels, backfillGroupIds } from '@/services/api';
import type { ActionType, ProColumns } from '@ant-design/pro-components';
import { ProTable, ModalForm, ProFormText, ProFormSelect, ProFormTextArea, ProFormDigit, ProFormDependency } from '@ant-design/pro-components';
import { useIntl } from '@umijs/max';
import { Button, message, Modal, Popconfirm, Space, Tooltip } from 'antd';
import { PlusOutlined, ToolOutlined } from '@ant-design/icons';
import React, { useRef, useState, useEffect } from 'react';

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
  const [oppModalOpen, setOppModalOpen] = useState(false);
  const [oppCustomer, setOppCustomer] = useState<API.Customer | undefined>();
  const [customerSources, setCustomerSources] = useState<any[]>([]);
  const [channels, setChannels] = useState<any[]>([]);

  useEffect(() => {
    getCustomerSources().then((res) => setCustomerSources((res.data || []).filter((s: any) => s.status === 'active')));
    getChannels({ pageSize: 999, status: 'active' }).then((res) => setChannels(res.data || []));
  }, []);

  const statusOptions = [
    { label: '报价中', value: 'quoting' },
    { label: '已报价', value: 'quoted' },
    { label: '谈判中', value: 'negotiating' },
    { label: '已成交', value: 'won' },
    { label: '已失败', value: 'lost' },
  ];

  const currencyOptions = [
    { label: 'IDR', value: 'IDR' },
    { label: 'USD', value: 'USD' },
    { label: 'CNY', value: 'CNY' },
  ];

  const columns: ProColumns<API.Customer>[] = [
    {
      title: intl.formatMessage({ id: 'customers.groupName' }),
      dataIndex: 'group_name',
      width: 220,
      fixed: 'left',
      ellipsis: { showTitle: true },
      search: false,
      render: (_, record) => (
        <Tooltip title={record.group_name} placement="topLeft">
          <span
            style={{ color: '#1677ff', fontWeight: 'bold', cursor: 'pointer' }}
            onClick={() => {
              navigator.clipboard.writeText(record.group_name || '');
              message.success('已复制');
            }}
          >
            {record.group_name}
          </span>
        </Tooltip>
      ),
    },
    {
      title: intl.formatMessage({ id: 'customers.shortName' }),
      dataIndex: 'short_name',
      width: 120,
      ellipsis: true,
      search: false,
    },
    {
      title: intl.formatMessage({ id: 'customers.companyName' }),
      dataIndex: 'name',
      width: 200,
      ellipsis: { showTitle: true },
      render: (_, r: any) => (
        <Tooltip title={r.name} placement="topLeft">
          <span>{r.name}</span>
        </Tooltip>
      ),
    },
    { title: intl.formatMessage({ id: 'customers.wechat' }), dataIndex: 'wechat', search: false, hideInTable: true },
    { title: 'Email', dataIndex: 'email', search: false, hideInTable: true },
    {
      title: intl.formatMessage({ id: 'customers.industry' }),
      dataIndex: 'industry',
      width: 110,
      ellipsis: true,
      valueEnum: Object.fromEntries(industryOptions.map((o) => [o.value, { text: o.label }])),
    },
    {
      title: intl.formatMessage({ id: 'customers.level' }),
      dataIndex: 'level',
      width: 80,
      valueEnum: Object.fromEntries(levelOptions.map((o) => [o.value, { text: o.label }])),
    },
    {
      title: '客户来源',
      dataIndex: 'source',
      width: 150,
      ellipsis: { showTitle: true },
      search: false,
      render: (_, record) => {
        const src = customerSources.find((s) => s.code === record.source);
        if (!src) return record.source || '-';
        let detail = '';
        if (src.input_type === 'channel' && record.source_detail) {
          const ch = channels.find((c) => String(c.id) === String(record.source_detail));
          detail = ch ? ` (${ch.name})` : ` (${record.source_detail})`;
        } else if (src.input_type === 'text' && record.source_detail) {
          detail = ` (${record.source_detail})`;
        }
        const text = `${src.name}${detail}`;
        return (
          <Tooltip title={text} placement="topLeft">
            <span>{text}</span>
          </Tooltip>
        );
      },
    },
    {
      title: intl.formatMessage({ id: 'leads.contact' }),
      dataIndex: 'contact_person',
      width: 100,
      search: false,
    },
    { title: intl.formatMessage({ id: 'leads.phone' }), dataIndex: 'phone', search: false, hideInTable: true },
    {
      title: '创建人',
      dataIndex: 'created_by_name',
      width: 90,
      search: false,
      render: (_, r: any) =>
        r.created_by_name ? <span>{r.created_by_name}</span> : <span style={{ color: '#ccc' }}>-</span>,
    },
    {
      title: intl.formatMessage({ id: 'common.time' }),
      dataIndex: 'created_at',
      width: 160,
      valueType: 'dateTime',
      search: false,
    },
    {
      title: intl.formatMessage({ id: 'common.actions' }),
      valueType: 'option',
      width: 190,
      fixed: 'right',
      render: (_, record) => (
        <Space>
          <a onClick={() => { setOppCustomer(record); setOppModalOpen(true); }}>
            新增商机
          </a>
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
        scroll={{ x: 1500 }}
        request={async (params) => {
          const res = await getCustomers(params);
          return { data: res.data, total: res.total, success: res.success };
        }}
        toolBarRender={() => [
          <Tooltip key="backfill" title="为所有空群编号的客户自动补齐编号">
            <Button
              icon={<ToolOutlined />}
              onClick={async () => {
                const res = await backfillGroupIds();
                if (res.success) {
                  if (res.updated > 0) {
                    message.success(`已为 ${res.updated} 个客户补齐群编号`);
                    actionRef.current?.reload();
                  } else {
                    message.info('所有客户都已有群编号，无需补齐');
                  }
                } else {
                  message.error(res.errorMessage || '操作失败');
                }
              }}
            >
              补齐群编号
            </Button>
          </Tooltip>,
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
          try {
            await saveCustomer({ ...values, id: currentRow?.id });
          } catch (e: any) {
            const body = e?.response?.data || e?.data || {};
            if (body.errorCode === 'duplicate_customer') {
              const ex = body.existing || {};
              Modal.error({
                title: '该公司已存在，无法重复添加',
                content: (
                  <div style={{ lineHeight: 1.8 }}>
                    <div>
                      <strong>公司名称：</strong>
                      {ex.name || values.name}
                    </div>
                    {ex.group_name ? (
                      <div>
                        <strong>客户群：</strong>
                        {ex.group_name}
                      </div>
                    ) : null}
                    {ex.contact_person ? (
                      <div>
                        <strong>联系人：</strong>
                        {ex.contact_person}
                        {ex.phone ? ` / ${ex.phone}` : ''}
                      </div>
                    ) : null}
                    <div style={{ color: '#888', fontSize: 12, marginTop: 8 }}>
                      请在客户列表中搜索后直接使用已有记录。
                    </div>
                  </div>
                ),
                okText: '知道了',
              });
              return false;
            }
            message.error(body.errorMessage || e?.message || '保存失败');
            return false;
          }
          message.success(intl.formatMessage({ id: 'common.saveSuccess' }));
          setModalOpen(false);
          actionRef.current?.reload();
          return true;
        }}
      >
        <ProFormText name="short_name" label={intl.formatMessage({ id: 'customers.shortName' })} rules={[{ required: true }]} />
        <ProFormText name="name" label={intl.formatMessage({ id: 'customers.companyName' })} rules={[{ required: true }]} />
        <ProFormText name="contact_person" label={intl.formatMessage({ id: 'leads.contact' })} />
        <ProFormText name="phone" label={intl.formatMessage({ id: 'leads.phone' })} />
        <ProFormText name="wechat" label={intl.formatMessage({ id: 'customers.wechat' })} />
        <ProFormText name="email" label="Email" />
        <ProFormSelect name="industry" label={intl.formatMessage({ id: 'customers.industry' })} options={industryOptions} />
        <ProFormSelect name="level" label={intl.formatMessage({ id: 'customers.level' })} options={levelOptions} />
        <ProFormSelect name="source" label="客户来源"
          options={customerSources.map((s) => ({ label: s.name, value: s.code }))}
        />
        <ProFormDependency name={['source']}>
          {({ source }) => {
            const src = customerSources.find((s) => s.code === source);
            if (!src) return null;
            if (src.input_type === 'channel') {
              return (
                <ProFormSelect name="source_detail" label="推荐渠道"
                  options={channels.map((c) => ({ label: c.name, value: String(c.id) }))}
                  rules={[{ required: true, message: '请选择推荐渠道' }]}
                />
              );
            }
            if (src.input_type === 'text') {
              return (
                <ProFormText name="source_detail" label="来源说明" placeholder="请填写具体来源" />
              );
            }
            return null;
          }}
        </ProFormDependency>
        <ProFormTextArea colProps={{ span: 24 }} name="notes" label={intl.formatMessage({ id: 'common.notes' })} />
      </ModalForm>
      <ModalForm
        title="新增商机"
        open={oppModalOpen}
        onOpenChange={setOppModalOpen}
        initialValues={oppCustomer ? {
          customer_id: oppCustomer.id,
          customer_name: oppCustomer.group_name || oppCustomer.short_name || oppCustomer.name,
          contact_person: oppCustomer.contact_person,
          phone: oppCustomer.phone,
        } : undefined}
        modalProps={{ destroyOnClose: true, width: 700, styles: { body: { paddingTop: 24 } } }}
        grid={true}
        rowProps={{ gutter: [24, 16] }}
        colProps={{ span: 12 }}
        onFinish={async (values) => {
          await saveOpportunity({ ...values, customer_id: oppCustomer?.id });
          message.success(intl.formatMessage({ id: 'common.saveSuccess' }));
          setOppModalOpen(false);
          return true;
        }}
      >
        <ProFormText name="name" label="商机名称" rules={[{ required: true }]} />
        <ProFormText name="customer_name" label={intl.formatMessage({ id: 'contracts.customer' })} disabled />
        <ProFormText name="contact_person" label="联系人" />
        <ProFormTextArea colProps={{ span: 24 }} name="requirement" label="需求描述" />
        {/* 状态 / 负责人 不在表单中手动编辑：
            - 状态由「确认开始交付执行」按钮等业务动作驱动
            - 负责人由 认领 / 转移 / 创建时自动取当前用户 管理 */}
      </ModalForm>
    </>
  );
};

export default Customers;
