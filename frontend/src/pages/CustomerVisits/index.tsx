import { getCustomerVisits, saveCustomerVisit, deleteCustomerVisit, getCustomers } from '@/services/api';
import type { ActionType, ProColumns } from '@ant-design/pro-components';
import { ProTable, ModalForm, ProFormText, ProFormTextArea, ProFormDateTimePicker, ProFormSelect } from '@ant-design/pro-components';
import { useIntl, useModel } from '@umijs/max';
import { Button, Tag, Tooltip, Typography, message, Popconfirm, Space } from 'antd';
import { PlusOutlined, EditOutlined, DeleteOutlined, PhoneOutlined } from '@ant-design/icons';
import React, { useEffect, useRef, useState } from 'react';

const { Text } = Typography;

const CHANNEL_OPTIONS = [
  { label: '电话', value: '电话' },
  { label: '微信', value: '微信' },
  { label: '现场拜访', value: '现场拜访' },
  { label: '邮件', value: '邮件' },
  { label: '其他', value: '其他' },
];
const CHANNEL_COLOR: Record<string, string> = {
  '电话': 'blue',
  '微信': 'green',
  '现场拜访': 'volcano',
  '邮件': 'purple',
  '其他': 'default',
};

const CustomerVisits: React.FC = () => {
  const intl = useIntl();
  const { initialState } = useModel('@@initialState');
  const myUserId = Number((initialState as any)?.currentUser?.id || 0);
  const myRole = (initialState as any)?.currentUser?.role || '';
  const isAdmin = myRole === 'admin';

  const actionRef = useRef<ActionType>();
  const [modalOpen, setModalOpen] = useState(false);
  const [current, setCurrent] = useState<any>(null);

  // 客户联想下拉
  const [customerOptions, setCustomerOptions] = useState<{ label: string; value: number }[]>([]);
  useEffect(() => {
    getCustomers({ pageSize: 2000 }).then((res: any) => {
      const opts = (res?.data || []).map((c: any) => {
        const gid = c.group_id ? `[${c.group_id}] ` : '';
        const short = c.short_name || '';
        const name = c.name || '';
        const group = c.group_name || '';
        const display = group || short || name;
        const aliases = [short, name, group].filter((x) => x && x !== display).join(' ');
        return { label: `${gid}${display}${aliases ? ' ' + aliases : ''}`, value: c.id };
      });
      setCustomerOptions(opts);
    }).catch(() => setCustomerOptions([]));
  }, []);

  const openAdd = () => {
    setCurrent(null);
    setModalOpen(true);
  };
  const openEdit = (row: any) => {
    setCurrent(row);
    setModalOpen(true);
  };

  const columns: ProColumns[] = [
    {
      title: '客户',
      dataIndex: 'customer_id',
      width: 240,
      ellipsis: { showTitle: true },
      // 顶部搜索：联想 Select；列表渲染显示 group_name 优先
      renderFormItem: () => (
        <ProFormSelect
          name="customer_id"
          noStyle
          options={customerOptions}
          fieldProps={{
            showSearch: true,
            allowClear: true,
            optionFilterProp: 'label',
            popupMatchSelectWidth: false,
            placeholder: '按群编号 / 简称 / 全称 / 分组联想',
            filterOption: (input: string, option: any) => {
              const kw = (input || '').toLowerCase().trim();
              if (!kw) return true;
              return String(option?.label || '').toLowerCase().includes(kw);
            },
          }}
        />
      ),
      render: (_, r: any) => (
        <Tooltip title={r.customer_group_name || r.customer_name}>
          <span>{r.customer_group_name || r.customer_short || r.customer_name || '-'}</span>
        </Tooltip>
      ),
    },
    {
      title: '回访时间',
      dataIndex: 'visit_at',
      width: 170,
      valueType: 'dateTime',
      sorter: (a: any, b: any) => String(a.visit_at).localeCompare(String(b.visit_at)),
      search: false,
    },
    {
      title: '渠道',
      dataIndex: 'channel',
      width: 100,
      valueType: 'select',
      valueEnum: Object.fromEntries(CHANNEL_OPTIONS.map((o) => [o.value, { text: o.label }])),
      render: (_, r: any) => r.channel ? <Tag color={CHANNEL_COLOR[r.channel] || 'default'}>{r.channel}</Tag> : <Text type="secondary">-</Text>,
    },
    {
      title: '回访内容',
      dataIndex: 'content',
      ellipsis: true,
      // 顶部搜索关键字（content / 客户名/简称/群名 模糊）
      fieldProps: { placeholder: '搜索回访内容 / 客户名' },
      formItemProps: { name: 'keyword' },
      render: (_, r: any) => (
        <Tooltip title={r.content} placement="topLeft">
          <span style={{ whiteSpace: 'pre-wrap' }}>{r.content}</span>
        </Tooltip>
      ),
    },
    {
      title: '下次跟进',
      dataIndex: 'next_follow_up_at',
      width: 150,
      valueType: 'dateTime',
      search: false,
      render: (_, r: any) => r.next_follow_up_at || <Text type="secondary">-</Text>,
    },
    {
      title: '记录人',
      dataIndex: 'created_by_name',
      width: 110,
      search: false,
      render: (_, r: any) => r.created_by_name || '-',
    },
    {
      title: '记录时间',
      dataIndex: 'created_at',
      width: 170,
      valueType: 'dateTime',
      search: false,
    },
    {
      title: '操作',
      width: 130,
      fixed: 'right',
      search: false,
      render: (_, r: any) => {
        const canModify = isAdmin || Number(r.created_by) === myUserId;
        if (!canModify) return <Text type="secondary" style={{ fontSize: 12 }}>-</Text>;
        return (
          <Space size={4}>
            <Button type="link" size="small" icon={<EditOutlined />} onClick={() => openEdit(r)}>编辑</Button>
            <Popconfirm
              title="确认删除该条回访记录？"
              onConfirm={async () => {
                const res: any = await deleteCustomerVisit(r.id);
                if (res?.success) { message.success('已删除'); actionRef.current?.reload(); }
                else message.error(res?.errorMessage || '删除失败');
              }}
            >
              <Button type="link" size="small" danger icon={<DeleteOutlined />}>删除</Button>
            </Popconfirm>
          </Space>
        );
      },
    },
  ];

  return (
    <>
      <ProTable
        headerTitle={<><PhoneOutlined /> {intl.formatMessage({ id: 'menu.customerVisits' })}</>}
        actionRef={actionRef}
        rowKey="id"
        columns={columns}
        scroll={{ x: 1200, y: 'calc(100vh - 360px)' }}
        request={async (params) => {
          const res: any = await getCustomerVisits({
            current: params.current,
            pageSize: params.pageSize,
            customer_id: params.customer_id || undefined,
            channel: params.channel || undefined,
            keyword: params.keyword || undefined,
          });
          return { data: res.data || [], total: res.total || 0, success: res.success !== false };
        }}
        toolBarRender={() => [
          <Button key="add" type="primary" icon={<PlusOutlined />} onClick={openAdd}>新增回访</Button>,
        ]}
      />

      <ModalForm
        title={current ? '编辑回访记录' : '新增回访记录'}
        open={modalOpen}
        onOpenChange={setModalOpen}
        modalProps={{ destroyOnClose: true, width: 640, zIndex: 9999 }}
        initialValues={current || { visit_at: new Date().toISOString() }}
        onFinish={async (values) => {
          const payload: any = {
            ...values,
            id: current?.id,
            visit_at: values.visit_at,
            next_follow_up_at: values.next_follow_up_at || '',
          };
          const res: any = await saveCustomerVisit(payload);
          if (res?.success) {
            message.success('已保存');
            actionRef.current?.reload();
            return true;
          }
          message.error(res?.errorMessage || '保存失败');
          return false;
        }}
      >
        <ProFormSelect
          name="customer_id"
          label="客户"
          rules={[{ required: true, message: '请选择客户' }]}
          options={customerOptions}
          fieldProps={{
            showSearch: true,
            optionFilterProp: 'label',
            popupMatchSelectWidth: false,
            placeholder: '按群编号 / 简称 / 全称 / 分组联想',
            filterOption: (input: string, option: any) => {
              const kw = (input || '').toLowerCase().trim();
              if (!kw) return true;
              return String(option?.label || '').toLowerCase().includes(kw);
            },
          }}
        />
        <ProFormDateTimePicker
          name="visit_at"
          label="回访时间"
          rules={[{ required: true, message: '请选择回访时间' }]}
          fieldProps={{ style: { width: '100%' } }}
        />
        <ProFormSelect
          name="channel"
          label="回访渠道"
          options={CHANNEL_OPTIONS}
          placeholder="例：电话 / 微信"
        />
        <ProFormTextArea
          name="content"
          label="回访内容"
          rules={[{ required: true, message: '请填写回访内容' }]}
          fieldProps={{ rows: 5, placeholder: '客户当前状态、关心的问题、谈了什么、下一步行动等' }}
        />
        <ProFormDateTimePicker
          name="next_follow_up_at"
          label="下次跟进时间（可选）"
          fieldProps={{ style: { width: '100%' } }}
        />
      </ModalForm>
    </>
  );
};

export default CustomerVisits;
