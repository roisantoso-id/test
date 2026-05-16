import { getChannels, saveChannel, deleteChannel, getChannelCustomers } from '@/services/api';
import type { ActionType, ProColumns } from '@ant-design/pro-components';
import { ProTable, ModalForm, ProFormText, ProFormSelect, ProFormDigit, ProFormTextArea } from '@ant-design/pro-components';
import { Button, message, Popconfirm, Tag, Drawer, Table, Popover, List, Typography, Empty, Spin } from 'antd';
import { PlusOutlined, UserOutlined } from '@ant-design/icons';
import React, { useRef, useState, useCallback, useEffect } from 'react';

const { Text } = Typography;

const STATUS_LABEL: Record<string, { color: string; label: string }> = {
  developing: { color: 'processing', label: '开发中' },
  delivering: { color: 'warning', label: '交付中' },
  pending_payment: { color: 'orange', label: '待回款' },
  completed: { color: 'success', label: '已完结' },
  terminated: { color: 'red', label: '已终止' },
};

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
  // 查看客户 Drawer
  const [custDrawerOpen, setCustDrawerOpen] = useState(false);
  const [custChannel, setCustChannel] = useState<API.Channel | null>(null);
  const [custList, setCustList] = useState<any[]>([]);
  const [custLoading, setCustLoading] = useState(false);
  const openCustomers = useCallback(async (ch: API.Channel) => {
    setCustChannel(ch); setCustDrawerOpen(true); setCustLoading(true);
    try {
      const r: any = await getChannelCustomers(ch.id);
      setCustList(r?.data || []);
    } catch (e: any) { message.error(e?.message || '加载失败'); setCustList([]); }
    finally { setCustLoading(false); }
  }, []);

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
      width: 180,
      render: (_, record) => [
        <a key="view" onClick={() => openCustomers(record)}><UserOutlined /> 查看客户</a>,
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

      <Drawer
        title={custChannel ? `${custChannel.name} — 推荐客户` : '推荐客户'}
        open={custDrawerOpen}
        onClose={() => setCustDrawerOpen(false)}
        width={900}
        destroyOnClose
      >
        {custLoading ? (
          <Spin />
        ) : custList.length === 0 ? (
          <Empty description="该渠道暂无客户" />
        ) : (
          <Table
            rowKey="id"
            dataSource={custList}
            pagination={{ pageSize: 30 }}
            scroll={{ x: 800 }}
            columns={[
              { title: '#', dataIndex: 'id', width: 60 },
              {
                title: '客户',
                dataIndex: 'short_name',
                ellipsis: true,
                render: (_: any, r: any) => (
                  <a onClick={() => window.open(`/customers?id=${r.id}`, '_blank')}>
                    {r.short_name || r.name}
                  </a>
                ),
              },
              { title: '客户群', dataIndex: 'group_name', width: 180, ellipsis: true, render: (v: string) => v || '-' },
              { title: '联系人', dataIndex: 'contact_person', width: 100 },
              { title: '电话', dataIndex: 'phone', width: 130 },
              {
                title: '商机数',
                dataIndex: 'opp_count',
                width: 100,
                align: 'right' as const,
                render: (_: any, r: any) => {
                  const n = Number(r.opp_count || 0);
                  if (n === 0) return <Text type="secondary">0</Text>;
                  const opps: any[] = r.opps || [];
                  const content = (
                    <List
                      size="small"
                      style={{ maxHeight: 360, overflow: 'auto', minWidth: 320 }}
                      dataSource={opps}
                      renderItem={(o: any) => {
                        const sym = o.currency === 'CNY' ? '¥' : 'Rp';
                        const meta = STATUS_LABEL[o.status] || { color: 'default', label: o.status };
                        return (
                          <List.Item style={{ padding: '4px 0' }}>
                            <div style={{ flex: 1, overflow: 'hidden', marginRight: 8 }}>
                              <a onClick={() => window.open(`/opportunities?oppId=${o.id}`, '_blank')}
                                style={{ display: 'block', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}
                                title={o.name}>
                                {o.name}
                              </a>
                              <div style={{ fontSize: 11, color: '#999' }}>
                                <Tag color={meta.color} style={{ fontSize: 11 }}>{meta.label}</Tag>
                                · {o.owner || '-'} · {(o.created_at || '').slice(0, 10)}
                              </div>
                            </div>
                            <span style={{ color: '#888', whiteSpace: 'nowrap', fontSize: 12 }}>{sym} {Number(o.total_amount || 0).toLocaleString()}</span>
                          </List.Item>
                        );
                      }}
                    />
                  );
                  return (
                    <Popover content={content} title={`共 ${n} 个商机`} placement="left" trigger="hover">
                      <a><Tag color="blue">{n}</Tag></a>
                    </Popover>
                  );
                },
              },
              {
                title: '创建时间', dataIndex: 'created_at', width: 110,
                render: (v: string) => (v || '').slice(0, 10),
              },
            ]}
          />
        )}
      </Drawer>
    </>
  );
};

export default Channels;
