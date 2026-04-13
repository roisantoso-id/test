import { getDeliveryTasks, updateDeliveryTask, deleteDeliveryTask, getUsers } from '@/services/api';
import type { ActionType, ProColumns } from '@ant-design/pro-components';
import { ProTable, ModalForm, ProFormSelect, ProFormText, ProFormTextArea, ProFormDatePicker } from '@ant-design/pro-components';
import { Tag, message, Popconfirm, Space, Badge } from 'antd';
import React, { useRef, useState, useEffect } from 'react';

const teamOptions = [
  { label: '签证组', value: 'visa_team', color: 'orange' },
  { label: '法务组', value: 'legal_team', color: 'geekblue' },
  { label: '财税组', value: 'tax_team', color: 'green' },
  { label: '内部财务组', value: 'finance_team', color: 'gold' },
];

const statusOptions = [
  { label: '待分配', value: 'pending', color: 'default', badge: 'default' },
  { label: '已分配', value: 'assigned', color: 'blue', badge: 'processing' },
  { label: '进行中', value: 'in_progress', color: 'orange', badge: 'warning' },
  { label: '已完成', value: 'completed', color: 'green', badge: 'success' },
];

const priorityOptions = [
  { label: '普通', value: 'normal', color: 'default' },
  { label: '紧急', value: 'urgent', color: 'red' },
  { label: '加急', value: 'rush', color: 'volcano' },
];

const Delivery: React.FC = () => {
  const actionRef = useRef<ActionType>();
  const [modalOpen, setModalOpen] = useState(false);
  const [currentRow, setCurrentRow] = useState<any>(undefined);
  const [users, setUsers] = useState<any[]>([]);

  useEffect(() => {
    getUsers({ status: 'active' }).then((res) => setUsers(res.data || []));
  }, []);

  // Filter users by team role
  const getTeamMembers = (team: string) => {
    return users.filter((u) => u.role === team);
  };

  const columns: ProColumns[] = [
    {
      title: '状态', dataIndex: 'status', width: 90, filters: true,
      valueEnum: Object.fromEntries(statusOptions.map((o) => [o.value, { text: o.label, status: o.badge }])),
      render: (_, record) => {
        const opt = statusOptions.find((o) => o.value === record.status);
        return <Badge status={opt?.badge as any || 'default'} text={opt?.label || record.status} />;
      },
    },
    {
      title: '优先级', dataIndex: 'priority', width: 80,
      render: (_, record) => {
        const opt = priorityOptions.find((o) => o.value === record.priority);
        return record.priority !== 'normal'
          ? <Tag color={opt?.color}>{opt?.label}</Tag>
          : <span style={{ color: '#999' }}>{opt?.label}</span>;
      },
      valueEnum: Object.fromEntries(priorityOptions.map((o) => [o.value, { text: o.label }])),
    },
    { title: '商机名称', dataIndex: 'opportunity_name', ellipsis: true },
    { title: '客户', dataIndex: 'customer_name', width: 120, ellipsis: true },
    { title: '服务项目', dataIndex: 'service_name', ellipsis: true, search: false },
    {
      title: '执行组', dataIndex: 'assigned_team', width: 100,
      render: (_, record) => {
        if (!record.assigned_team) return <Tag>未分配</Tag>;
        const opt = teamOptions.find((o) => o.value === record.assigned_team);
        return <Tag color={opt?.color}>{opt?.label || record.assigned_team}</Tag>;
      },
      valueEnum: Object.fromEntries(teamOptions.map((o) => [o.value, { text: o.label }])),
    },
    {
      title: '执行人', dataIndex: 'assigned_to_name', width: 100, search: false,
      render: (_, record) => record.assigned_to_name || <span style={{ color: '#ccc' }}>-</span>,
    },
    { title: '截止日期', dataIndex: 'due_date', width: 110, search: false,
      render: (_, record) => record.due_date || '-',
    },
    { title: '创建时间', dataIndex: 'created_at', width: 170, search: false },
    {
      title: '操作', valueType: 'option', width: 130, fixed: 'right',
      render: (_, record) => [
        <a key="assign" onClick={() => { setCurrentRow(record); setModalOpen(true); }}>
          {record.status === 'pending' ? '分配' : '编辑'}
        </a>,
        <Popconfirm key="del" title="确认删除该任务?" onConfirm={async () => {
          await deleteDeliveryTask(record.id);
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
      <ProTable
        headerTitle="交付管理"
        actionRef={actionRef}
        rowKey="id"
        columns={columns}
        search={{ labelWidth: 80 }}
        scroll={{ x: 1200 }}
        request={async (params) => {
          const res = await getDeliveryTasks(params);
          return { data: res.data || [], total: (res.data || []).length, success: true };
        }}
        pagination={{ pageSize: 20 }}
        toolbar={{
          multipleLine: true,
        }}
        summary={(data) => {
          const pending = data.filter((d) => d.status === 'pending').length;
          const assigned = data.filter((d) => d.status === 'assigned').length;
          const inProgress = data.filter((d) => d.status === 'in_progress').length;
          const completed = data.filter((d) => d.status === 'completed').length;
          return (
            <div style={{ padding: '8px 0' }}>
              <Space size={24}>
                <span><Badge status="default" /> 待分配 <strong>{pending}</strong></span>
                <span><Badge status="processing" /> 已分配 <strong>{assigned}</strong></span>
                <span><Badge status="warning" /> 进行中 <strong>{inProgress}</strong></span>
                <span><Badge status="success" /> 已完成 <strong>{completed}</strong></span>
              </Space>
            </div>
          );
        }}
      />
      <ModalForm
        title={currentRow?.status === 'pending' ? '分配任务' : '编辑任务'}
        open={modalOpen}
        onOpenChange={(open) => { if (!open) setCurrentRow(undefined); setModalOpen(open); }}
        initialValues={currentRow}
        modalProps={{ destroyOnClose: true, width: 560, styles: { body: { paddingTop: 24 } } }}
        grid={true}
        rowProps={{ gutter: [24, 16] }}
        colProps={{ span: 12 }}
        onFinish={async (values) => {
          // Auto set assigned_to_name
          const user = users.find((u) => u.id === values.assigned_to);
          const res = await updateDeliveryTask({
            ...values,
            id: currentRow?.id,
            assigned_to_name: user?.name || '',
            status: values.assigned_to ? (values.status === 'pending' ? 'assigned' : values.status) : values.status,
          });
          if (res.success) {
            message.success('保存成功');
            setModalOpen(false);
            actionRef.current?.reload();
            return true;
          }
          message.error(res.errorMessage || '保存失败');
          return false;
        }}
      >
        <div style={{ gridColumn: 'span 2', marginBottom: 8, padding: '8px 12px', background: '#f5f7fa', borderRadius: 6, fontSize: 13 }}>
          <strong>{currentRow?.opportunity_name}</strong>
          <span style={{ marginLeft: 12, color: '#666' }}>{currentRow?.customer_name}</span>
          <span style={{ marginLeft: 12, color: '#0052D9' }}>{currentRow?.service_name}</span>
        </div>
        <ProFormSelect name="assigned_team" label="执行组" rules={[{ required: true, message: '请选择执行组' }]}
          options={teamOptions.map((o) => ({ label: o.label, value: o.value }))}
          fieldProps={{
            onChange: () => {
              // Clear assigned_to when team changes - handled by destroyOnClose
            },
          }}
        />
        <ProFormSelect name="assigned_to" label="执行人"
          dependencies={['assigned_team']}
          request={async (params) => {
            const team = params.assigned_team;
            if (!team) return [];
            const members = getTeamMembers(team);
            return members.map((u: any) => ({ label: u.name, value: u.id }));
          }}
        />
        <ProFormSelect name="status" label="状态"
          options={statusOptions.map((o) => ({ label: o.label, value: o.value }))} />
        <ProFormSelect name="priority" label="优先级"
          options={priorityOptions.map((o) => ({ label: o.label, value: o.value }))} />
        <ProFormDatePicker name="due_date" label="截止日期" colProps={{ span: 12 }} />
        <ProFormTextArea name="notes" label="备注" colProps={{ span: 24 }} />
      </ModalForm>
    </>
  );
};

export default Delivery;
