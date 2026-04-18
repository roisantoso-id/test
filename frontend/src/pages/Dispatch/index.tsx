import {
  getDispatchTasks,
  recomputeSuspensions,
  unsuspendDeliveryTask,
  getTeamMembers,
  assignDeliveryTask,
  getDeliveryTaskDetail,
} from '@/services/api';
import type { ActionType, ProColumns } from '@ant-design/pro-components';
import { ProTable } from '@ant-design/pro-components';
import {
  Tag,
  Badge,
  Button,
  Space,
  Modal,
  Form,
  Select,
  DatePicker,
  message,
  Drawer,
  Descriptions,
  List,
  Typography,
  Empty,
  Card,
  Tooltip,
  Steps,
  Tabs,
} from 'antd';
import {
  FileOutlined,
  IdcardOutlined,
  BankOutlined,
  CalculatorOutlined,
  SafetyCertificateOutlined,
  AppstoreOutlined,
  ClockCircleOutlined,
  UserAddOutlined,
  SyncOutlined,
  PauseCircleOutlined,
  CheckCircleOutlined,
} from '@ant-design/icons';

// 服务分类 → Ant Design Pro 风格 icon + 主题色
// 兼容新老两套分类名（老：签证办理 / 工商服务）
const CATEGORY_META: Record<string, { icon: React.ReactNode; color: string }> = {
  '签证': { icon: <IdcardOutlined />, color: 'geekblue' },
  '签证办理': { icon: <IdcardOutlined />, color: 'geekblue' },
  '企业服务': { icon: <BankOutlined />, color: 'blue' },
  '工商服务': { icon: <BankOutlined />, color: 'blue' },
  '财税服务': { icon: <CalculatorOutlined />, color: 'green' },
  '资质办理': { icon: <SafetyCertificateOutlined />, color: 'gold' },
};
const defaultCategoryMeta = { icon: <AppstoreOutlined />, color: 'default' };
import React, { useEffect, useRef, useState } from 'react';
import dayjs from 'dayjs';
import { useIntl } from '@umijs/max';
import { API_BASE_URL } from '@/services/config';

// Extract an integer "working days" estimate from free-text delivery_time
// Examples: "5个工作日" → 5; "3-5 days" → 5 (use upper bound); "7 business days" → 7
function parseDeliveryDays(s?: string): number | null {
  if (!s) return null;
  const nums = (s.match(/\d+/g) || []).map((n) => parseInt(n, 10)).filter((n) => n > 0 && n < 365);
  if (nums.length === 0) return null;
  return Math.max(...nums); // conservative: pick the upper bound
}

// Add N working days (Mon–Fri) to a start date
function addWorkingDays(start: dayjs.Dayjs, days: number): dayjs.Dayjs {
  let d = start;
  let remaining = days;
  while (remaining > 0) {
    d = d.add(1, 'day');
    const dow = d.day(); // 0=Sun, 6=Sat
    if (dow !== 0 && dow !== 6) remaining -= 1;
  }
  return d;
}

// Suggested internal due date: N working days − 2 buffer (minimum 1 working day)
function suggestDueDate(deliveryTime?: string): dayjs.Dayjs | null {
  const n = parseDeliveryDays(deliveryTime);
  if (!n) return null;
  const effective = Math.max(1, n - 2);
  return addWorkingDays(dayjs(), effective);
}

const TEAMS: Record<string, { label: string; color: string }> = {
  visa_team: { label: '签证组', color: 'orange' },
  legal_team: { label: '法务组', color: 'geekblue' },
  tax_team: { label: '财税组', color: 'green' },
};

const STATUS: Record<string, { label: string; badge: any; color: string }> = {
  awaiting_assignment: { label: '待分配', badge: 'default', color: 'default' },
  assigned: { label: '已分配', badge: 'processing', color: 'blue' },
  in_progress: { label: '进行中', badge: 'warning', color: 'orange' },
  suspended: { label: '挂起中', badge: 'default', color: 'gold' },
  completed: { label: '已完成', badge: 'success', color: 'green' },
};

const STEP_STATUS: Record<string, { label: string; color: string }> = {
  pending: { label: '未开始', color: 'default' },
  doing: { label: '进行中', color: 'processing' },
  done: { label: '已完成', color: 'success' },
  blocked: { label: '受阻', color: 'error' },
};

const PRIORITY: Record<string, { label: string; color: string }> = {
  normal: { label: '普通', color: 'default' },
  urgent: { label: '紧急', color: 'red' },
  critical: { label: '非常紧急', color: 'volcano' },
};

const Dispatch: React.FC = () => {
  const intl = useIntl();
  const actionRef = useRef<ActionType>();
  const [assignOpen, setAssignOpen] = useState(false);
  const [current, setCurrent] = useState<any>(null);
  const [members, setMembers] = useState<any[]>([]);
  const [form] = Form.useForm();

  const [detailOpen, setDetailOpen] = useState(false);
  const [detail, setDetail] = useState<any>(null);

  // 状态 Tab 过滤（'' = 全部）
  const [statusTab, setStatusTab] = useState<string>('awaiting_assignment');

  const openAssign = async (row: any) => {
    setCurrent(row);
    form.resetFields();
    const suggested = row.due_date ? dayjs(row.due_date) : suggestDueDate(row.product_delivery_time);
    form.setFieldsValue({
      priority: row.priority || 'normal',
      due_date: suggested || undefined,
      assigned_to: row.assigned_to || undefined,
    });
    const res = await getTeamMembers(row.assigned_team);
    setMembers(res.data || []);
    setAssignOpen(true);
  };

  const openDetail = async (row: any) => {
    const res = await getDeliveryTaskDetail(row.id);
    setDetail(res);
    setDetailOpen(true);
  };

  const handleAssign = async () => {
    try {
      const v = await form.validateFields();
      const res: any = await assignDeliveryTask({
        id: current.id,
        assigned_to: v.assigned_to,
        due_date: v.due_date ? v.due_date.format('YYYY-MM-DD') : '',
        priority: v.priority,
      });
      if (res.success) {
        message.success('已分配');
        setAssignOpen(false);
        actionRef.current?.reload();
      } else {
        message.error(res.errorMessage || '分配失败');
      }
    } catch {}
  };

  const nowrapCell = () => ({ style: { whiteSpace: 'nowrap' as const } });

  const columns: ProColumns[] = [
    {
      title: '状态',
      dataIndex: 'status',
      width: 110,
      fixed: 'left',
      onCell: nowrapCell,
      valueEnum: Object.fromEntries(
        Object.entries(STATUS).map(([k, v]) => [k, { text: v.label, status: v.badge }]),
      ),
      render: (_, r) => {
        const s = STATUS[r.status] || { label: r.status, badge: 'default' };
        return <Badge status={s.badge} text={s.label} />;
      },
    },
    {
      title: '优先级',
      dataIndex: 'priority',
      width: 90,
      onCell: nowrapCell,
      render: (_, r) => {
        const p = PRIORITY[r.priority || 'normal'];
        return r.priority && r.priority !== 'normal' ? (
          <Tag color={p.color}>{p.label}</Tag>
        ) : (
          <span style={{ color: '#999' }}>普通</span>
        );
      },
    },
    {
      title: '商机',
      dataIndex: 'opportunity_name',
      ellipsis: { showTitle: true },
      width: 220,
      onCell: nowrapCell,
      render: (_, r: any) => (
        <Tooltip title={r.opportunity_name} placement="topLeft">
          <span>{r.opportunity_name}</span>
        </Tooltip>
      ),
    },
    {
      title: '群名',
      dataIndex: 'customer_group_name',
      width: 240,
      ellipsis: { showTitle: true },
      onCell: nowrapCell,
      render: (_, r: any) => {
        const group = r.customer_group_name;
        if (!group) return <span style={{ color: '#ccc' }}>-</span>;
        return (
          <Tooltip title={group} placement="topLeft">
            <span
              style={{ color: '#1677ff', cursor: 'pointer', fontWeight: 500 }}
              onClick={() => {
                navigator.clipboard.writeText(group);
                message.success('已复制');
              }}
            >
              {group}
            </span>
          </Tooltip>
        );
      },
    },
    {
      title: '服务分类',
      dataIndex: 'product_category',
      width: 180,
      ellipsis: { showTitle: true },
      onCell: nowrapCell,
      render: (_, r: any) => {
        if (!r.product_category) return <span style={{ color: '#ccc' }}>-</span>;
        const meta = CATEGORY_META[r.product_category] || defaultCategoryMeta;
        return (
          <Tag color={meta.color} icon={meta.icon} style={{ marginRight: 0 }}>
            {r.product_category}
            {r.product_subcategory ? ` / ${r.product_subcategory}` : ''}
          </Tag>
        );
      },
    },
    {
      title: '服务项目',
      dataIndex: 'service_name',
      width: 220,
      ellipsis: { showTitle: true },
      search: false,
      onCell: nowrapCell,
      render: (_, r: any) => (
        <Tooltip title={r.service_name} placement="topLeft">
          <span>{r.service_name}</span>
        </Tooltip>
      ),
    },
    {
      title: '执行组',
      dataIndex: 'assigned_team',
      width: 110,
      onCell: nowrapCell,
      render: (_, r) => {
        const t = TEAMS[r.assigned_team];
        return t ? <Tag color={t.color}>{t.label}</Tag> : <Tag>未知</Tag>;
      },
    },
    {
      title: '执行人',
      dataIndex: 'assigned_to_name',
      width: 110,
      search: false,
      onCell: nowrapCell,
      render: (_, r) =>
        r.assigned_to_name || <span style={{ color: '#ccc' }}>未分配</span>,
    },
    { title: '截止', dataIndex: 'due_date', width: 110, search: false, onCell: nowrapCell, render: (_, r) => r.due_date || '-' },
    { title: '创建时间', dataIndex: 'created_at', width: 160, search: false, onCell: nowrapCell },
    {
      title: '操作',
      valueType: 'option',
      width: 140,
      fixed: 'right',
      onCell: nowrapCell,
      render: (_, r) => [
        <a key="detail" onClick={() => openDetail(r)}>
          详情
        </a>,
        r.status === 'suspended' ? (
          <a
            key="unsus"
            style={{ color: '#faad14' }}
            onClick={() => {
              Modal.confirm({
                title: '解除挂起？',
                content: `确认手动释放「${r.service_name || '任务'}」，将进入待派单队列。`,
                okText: '确认解除',
                cancelText: '取消',
                onOk: async () => {
                  const res: any = await unsuspendDeliveryTask(r.id);
                  if (res?.success) {
                    message.success('已解除挂起');
                    actionRef.current?.reload();
                  } else {
                    message.error(res?.errorMessage || '操作失败');
                  }
                },
              });
            }}
          >
            解除挂起
          </a>
        ) : r.status !== 'completed' ? (
          <a key="assign" onClick={() => openAssign(r)}>
            {r.assigned_to ? '改派' : '分配'}
          </a>
        ) : null,
      ],
    },
  ];

  const rejectionReason = detail?.data?.rejection_reason;
  const steps = (() => {
    try { return JSON.parse(detail?.data?.delivery_steps || '[]'); } catch { return []; }
  })();
  const progress = (() => {
    try { return JSON.parse(detail?.data?.step_progress || '[]'); } catch { return []; }
  })();
  const files = (() => {
    try { return JSON.parse(detail?.data?.delivery_files || '[]'); } catch { return []; }
  })();

  return (
    <>
      <Tabs
        activeKey={statusTab}
        onChange={(k) => {
          setStatusTab(k);
          setTimeout(() => actionRef.current?.reload(), 0);
        }}
        items={[
          { key: 'awaiting_assignment', label: <span><ClockCircleOutlined /> 待分配</span> },
          { key: 'assigned', label: <span><UserAddOutlined /> 已分配</span> },
          { key: 'in_progress', label: <span><SyncOutlined /> 进行中</span> },
          { key: 'suspended', label: <span><PauseCircleOutlined /> 挂起中</span> },
          { key: 'completed', label: <span><CheckCircleOutlined /> 已完成</span> },
          { key: '', label: <span><AppstoreOutlined /> 全部</span> },
        ]}
      />
      <ProTable
        headerTitle="中控管理 - 交付任务池"
        actionRef={actionRef}
        rowKey="id"
        columns={columns}
        search={{ labelWidth: 80 }}
        scroll={{ x: 1820 }}
        params={{ status: statusTab }}
        toolBarRender={() => [
          <Button
            key="recompute"
            onClick={() => {
              Modal.confirm({
                title: '重算组合单挂起状态？',
                content:
                  '根据最新规则重新判定所有商机，调整任务在「待分配 ↔ 挂起中」之间的状态。已分配 / 进行中 / 已完成的任务不会被动到。',
                okText: '确认重算',
                cancelText: '取消',
                onOk: async () => {
                  try {
                    const res: any = await recomputeSuspensions();
                    if (res?.success) {
                      const s = res.summary || {};
                      Modal.success({
                        title: '重算完成',
                        content: `共检查 ${s.checked_opps ?? 0} 个商机：新增挂起 ${s.suspended ?? 0}，释放 ${s.released ?? 0}`,
                      });
                      actionRef.current?.reload();
                    } else {
                      message.error(res?.errorMessage || '重算失败');
                    }
                  } catch (e: any) {
                    message.error(e?.message || '重算失败');
                  }
                },
              });
            }}
          >
            重算挂起
          </Button>,
        ]}
        request={async (params: any) => {
          const { status: _ignored, ...rest } = params;
          const effective = statusTab ? { ...rest, status: statusTab } : rest;
          const res: any = await getDispatchTasks(effective);
          return { data: res.data || [], total: (res.data || []).length, success: true };
        }}
        pagination={{ pageSize: 20 }}
      />

      <Modal
        title={current ? `${intl.formatMessage({ id: 'dispatch.assignTitle' })} - ${current.service_name}` : intl.formatMessage({ id: 'dispatch.assignTitle' })}
        open={assignOpen}
        onCancel={() => setAssignOpen(false)}
        onOk={handleAssign}
        okText="确认分配"
        destroyOnClose
      >
        {current && (
          <div
            style={{
              marginBottom: 16,
              padding: 12,
              background: '#f5f7fa',
              borderRadius: 6,
              fontSize: 13,
            }}
          >
            <div>
              <strong>{current.opportunity_name}</strong>
              <span style={{ marginLeft: 12, color: '#666' }}>{current.customer_name}</span>
            </div>
            <div style={{ marginTop: 4 }}>
              <Tag color={TEAMS[current.assigned_team]?.color}>
                {TEAMS[current.assigned_team]?.label || current.assigned_team}
              </Tag>
              <span style={{ color: '#0052D9' }}>{current.service_name}</span>
            </div>
            {current.rejection_reason ? (
              <div style={{ marginTop: 6, color: '#ff4d4f' }}>
                打回原因：{current.rejection_reason}
              </div>
            ) : null}
          </div>
        )}
        <Form form={form} layout="vertical">
          <Form.Item
            label="执行人"
            name="assigned_to"
            rules={[{ required: true, message: '请选择执行人' }]}
          >
            <Select
              placeholder="选择组内成员"
              options={members.map((m) => ({ label: `${m.name} (${m.username})`, value: m.id }))}
              notFoundContent={members.length === 0 ? '该组暂无成员' : undefined}
            />
          </Form.Item>
          <Form.Item label="优先级" name="priority" initialValue="normal">
            <Select
              options={Object.entries(PRIORITY).map(([k, v]) => ({ label: v.label, value: k }))}
            />
          </Form.Item>
          <Form.Item
            label="截止日期"
            name="due_date"
            extra={
              current?.product_delivery_time
                ? intl.formatMessage({ id: 'dispatch.dueDateHint' }, { time: current.product_delivery_time })
                : undefined
            }
          >
            <DatePicker style={{ width: '100%' }} />
          </Form.Item>
        </Form>
      </Modal>

      <Drawer
        title={detail?.data ? `${intl.formatMessage({ id: 'dispatch.taskDetail' })} - ${detail.data.service_name}` : intl.formatMessage({ id: 'dispatch.taskDetail' })}
        open={detailOpen}
        onClose={() => setDetailOpen(false)}
        width="60vw"
      >
        {detail?.data && (
          <>
            <Descriptions column={2} size="small" bordered>
              <Descriptions.Item label="商机">{detail.data.opportunity_name}</Descriptions.Item>
              <Descriptions.Item label="客户">{detail.data.customer_name}</Descriptions.Item>
              <Descriptions.Item label="服务">{detail.data.service_name}</Descriptions.Item>
              <Descriptions.Item label={intl.formatMessage({ id: 'dispatch.owner' })}>{detail.data.opp_owner || '-'}</Descriptions.Item>
              <Descriptions.Item label="执行组">
                <Tag color={TEAMS[detail.data.assigned_team]?.color}>
                  {TEAMS[detail.data.assigned_team]?.label || detail.data.assigned_team}
                </Tag>
              </Descriptions.Item>
              <Descriptions.Item label="执行人">
                {detail.data.assigned_user_name || detail.data.assigned_to_name || '未分配'}
              </Descriptions.Item>
              <Descriptions.Item label="截止日期">{detail.data.due_date || '-'}</Descriptions.Item>
              <Descriptions.Item label="优先级">
                {(() => {
                  const p = PRIORITY[detail.data.priority || 'normal'];
                  return <Tag color={p.color}>{p.label}</Tag>;
                })()}
              </Descriptions.Item>
              <Descriptions.Item label="状态" span={2}>
                <Badge
                  status={STATUS[detail.data.status]?.badge || 'default'}
                  text={STATUS[detail.data.status]?.label || detail.data.status}
                />
              </Descriptions.Item>
              {rejectionReason ? (
                <Descriptions.Item label="打回原因" span={2}>
                  <span style={{ color: '#ff4d4f' }}>{rejectionReason}</span>
                </Descriptions.Item>
              ) : null}
            </Descriptions>

            {(detail.data.opp_requirement || detail.quotation_item?.notes || (detail.quotation_item?.quantity ?? 0) > 1) ? (
              <>
                <Typography.Title level={5} style={{ marginTop: 20 }}>办理要求</Typography.Title>
                <Descriptions column={1} size="small" bordered>
                  {detail.quotation_item?.quantity && detail.quotation_item.quantity > 1 ? (
                    <Descriptions.Item label="办理数量">{detail.quotation_item.quantity}</Descriptions.Item>
                  ) : null}
                  {detail.quotation_item?.notes ? (
                    <Descriptions.Item label="服务备注">
                      <span style={{ whiteSpace: 'pre-wrap' }}>{detail.quotation_item.notes}</span>
                    </Descriptions.Item>
                  ) : null}
                  {detail.data.opp_requirement ? (
                    <Descriptions.Item label="商机需求">
                      <span style={{ whiteSpace: 'pre-wrap' }}>{detail.data.opp_requirement}</span>
                    </Descriptions.Item>
                  ) : null}
                </Descriptions>
              </>
            ) : null}

            <Typography.Title level={5} style={{ marginTop: 24 }}>
              客户已提交资料
              {detail.required_customer_documents ? (
                <Tooltip title={detail.required_customer_documents}>
                  <Typography.Text type="secondary" style={{ marginLeft: 8, fontSize: 12 }}>
                    {intl.formatMessage({ id: 'dispatch.requiredDocs' })} ℹ️
                  </Typography.Text>
                </Tooltip>
              ) : null}
            </Typography.Title>
            {(detail.customer_docs || []).length === 0 ? (
              <Empty description="客户尚未提交资料" />
            ) : (
              <List
                size="small"
                grid={{ gutter: 12, column: 2, xs: 1, sm: 1, md: 2 }}
                dataSource={detail.customer_docs}
                renderItem={(d: any) => (
                  <List.Item>
                    <Card size="small" title={d.doc_name || d.document_name || d.name || '资料'}>
                      {d.file_path ? (
                        <a
                          href={`${API_BASE_URL}?action=serveFile&path=${encodeURIComponent(d.file_path)}`}
                          target="_blank"
                          rel="noreferrer"
                        >
                          <FileOutlined /> {d.file_name || '下载文件'}
                        </a>
                      ) : (d.text_value || d.text_content) ? (
                        <div style={{ whiteSpace: 'pre-wrap', color: '#333' }}>{d.text_value || d.text_content}</div>
                      ) : (
                        <span style={{ color: '#999' }}>暂无内容</span>
                      )}
                    </Card>
                  </List.Item>
                )}
              />
            )}

            <Typography.Title level={5} style={{ marginTop: 24 }}>
              交付步骤
            </Typography.Title>
            {steps.length === 0 ? (
              <Empty description="未配置交付步骤" />
            ) : (
              <Steps
                direction="vertical"
                current={-1}
                items={steps.map((s: any, idx: number) => {
                  const pr = progress[idx] || { status: 'pending', notes: '' };
                  return {
                    title: (
                      <Space>
                        <span>{s.title}</span>
                        <Tag color={STEP_STATUS[pr.status]?.color || 'default'}>
                          {STEP_STATUS[pr.status]?.label || pr.status}
                        </Tag>
                      </Space>
                    ),
                    status:
                      pr.status === 'done'
                        ? 'finish'
                        : pr.status === 'doing'
                        ? 'process'
                        : pr.status === 'blocked'
                        ? 'error'
                        : 'wait',
                    description: (
                      <div style={{ marginTop: 4 }}>
                        {s.description ? (
                          <div style={{ color: '#666', marginBottom: 6 }}>{s.description}</div>
                        ) : null}
                        {pr.notes ? (
                          <div style={{ color: '#333', fontSize: 13, marginBottom: 4 }}>备注：{pr.notes}</div>
                        ) : null}
                        {pr.completed_at ? (
                          <div style={{ fontSize: 12, color: '#999' }}>
                            {pr.completed_by} · {pr.completed_at}
                          </div>
                        ) : null}
                      </div>
                    ),
                  };
                })}
              />
            )}

            <Typography.Title level={5} style={{ marginTop: 24 }}>
              交付文件 ({files.length})
              {detail.required_delivery_documents ? (
                <Tooltip title={detail.required_delivery_documents}>
                  <Typography.Text type="secondary" style={{ marginLeft: 8, fontSize: 12 }}>
                    {intl.formatMessage({ id: 'dispatch.requiredDocs' })} ℹ️
                  </Typography.Text>
                </Tooltip>
              ) : null}
            </Typography.Title>
            {files.length === 0 ? (
              <Empty description="暂无交付文件" />
            ) : (
              <List
                size="small"
                dataSource={files}
                renderItem={(f: any) => (
                  <List.Item
                    actions={[
                      <a
                        key="dl"
                        href={`${API_BASE_URL}?action=serveFile&path=${encodeURIComponent(f.path)}`}
                        target="_blank"
                        rel="noreferrer"
                      >
                        下载
                      </a>,
                    ]}
                  >
                    <List.Item.Meta
                      title={f.name}
                      description={
                        <span style={{ color: '#999', fontSize: 12 }}>
                          {f.uploaded_at} · {(f.size / 1024).toFixed(1)} KB
                        </span>
                      }
                    />
                  </List.Item>
                )}
              />
            )}
          </>
        )}
      </Drawer>
    </>
  );
};

export default Dispatch;
