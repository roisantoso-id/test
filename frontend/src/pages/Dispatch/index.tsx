import {
  getDispatchTasks,
  recomputeSuspensions,
  unsuspendDeliveryTask,
  getTeamMembers,
  assignDeliveryTask,
  getDeliveryTaskDetail,
  generateVendorPortal,
  getVendorPortal,
  getCustomers,
} from '@/services/api';
import SchemaTaskView from '@/components/SchemaRenderer/SchemaTaskView';
import { intlLocaleToLang } from '@/components/SchemaRenderer';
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
  Input,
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

const TEAMS: Record<string, { labelKey: string; color: string }> = {
  visa_team: { labelKey: 'pages.dispatch.team.visa', color: 'orange' },
  legal_team: { labelKey: 'pages.dispatch.team.legal', color: 'geekblue' },
  tax_team: { labelKey: 'pages.dispatch.team.tax', color: 'green' },
};

const STATUS: Record<string, { labelKey: string; badge: any; color: string }> = {
  awaiting_assignment: { labelKey: 'pages.dispatch.status.awaitingAssignment', badge: 'default', color: 'default' },
  assigned: { labelKey: 'pages.dispatch.status.assigned', badge: 'processing', color: 'blue' },
  in_progress: { labelKey: 'pages.dispatch.status.inProgress', badge: 'warning', color: 'orange' },
  suspended: { labelKey: 'pages.dispatch.status.suspended', badge: 'default', color: 'gold' },
  completed: { labelKey: 'pages.dispatch.status.completed', badge: 'success', color: 'green' },
};

const STEP_STATUS: Record<string, { labelKey: string; color: string }> = {
  pending: { labelKey: 'pages.dispatch.stepStatus.pending', color: 'default' },
  doing: { labelKey: 'pages.dispatch.stepStatus.doing', color: 'processing' },
  done: { labelKey: 'pages.dispatch.stepStatus.done', color: 'success' },
  blocked: { labelKey: 'pages.dispatch.stepStatus.blocked', color: 'error' },
};

const PRIORITY: Record<string, { labelKey: string; color: string }> = {
  normal: { labelKey: 'pages.dispatch.priority.normal', color: 'default' },
  urgent: { labelKey: 'pages.dispatch.priority.urgent', color: 'red' },
  critical: { labelKey: 'pages.dispatch.priority.critical', color: 'volcano' },
};

const Dispatch: React.FC = () => {
  const intl = useIntl();
  const t = (id: string, values?: Record<string, any>) => intl.formatMessage({ id }, values);
  const actionRef = useRef<ActionType>();
  const [assignOpen, setAssignOpen] = useState(false);
  const [current, setCurrent] = useState<any>(null);
  const [members, setMembers] = useState<any[]>([]);
  const [form] = Form.useForm();

  const [detailOpen, setDetailOpen] = useState(false);
  const [detail, setDetail] = useState<any>(null);

  // 状态 Tab 过滤（'' = 全部）
  const [statusTab, setStatusTab] = useState<string>('awaiting_assignment');

  // 客户联想搜索 options（label 已把 [群编号] / 显示名 / 别名 拼好）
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
        message.success(t('pages.dispatch.msg.assigned'));
        setAssignOpen(false);
        actionRef.current?.reload();
      } else {
        message.error(res.errorMessage || t('pages.dispatch.msg.assignFailed'));
      }
    } catch {}
  };

  const nowrapCell = () => ({ style: { whiteSpace: 'nowrap' as const } });

  const columns: ProColumns[] = [
    {
      title: t('pages.dispatch.col.status'),
      dataIndex: 'status',
      width: 110,
      fixed: 'left',
      onCell: nowrapCell,
      valueEnum: Object.fromEntries(
        Object.entries(STATUS).map(([k, v]) => [k, { text: t(v.labelKey), status: v.badge }]),
      ),
      render: (_, r) => {
        const s = STATUS[r.status];
        return <Badge status={s?.badge || 'default'} text={s ? t(s.labelKey) : r.status} />;
      },
    },
    {
      title: t('pages.dispatch.col.priority'),
      dataIndex: 'priority',
      width: 90,
      search: false,
      onCell: nowrapCell,
      render: (_, r) => {
        const p = PRIORITY[r.priority || 'normal'];
        return r.priority && r.priority !== 'normal' ? (
          <Tag color={p.color}>{t(p.labelKey)}</Tag>
        ) : (
          <span style={{ color: '#999' }}>{t('pages.dispatch.priority.normal')}</span>
        );
      },
    },
    {
      title: t('pages.dispatch.col.opportunity'),
      dataIndex: 'opportunity_name',
      ellipsis: { showTitle: true },
      width: 220,
      onCell: nowrapCell,
      search: false,
      render: (_, r: any) => (
        <Tooltip title={r.opportunity_name} placement="topLeft">
          <span>{r.opportunity_name}</span>
        </Tooltip>
      ),
    },
    {
      title: t('pages.dispatch.col.groupName'),
      // 顶部搜索按 customer_id 精确过滤；列表渲染仍按 customer_group_name
      dataIndex: 'customer_id',
      width: 240,
      ellipsis: { showTitle: true },
      onCell: nowrapCell,
      renderFormItem: () => (
        <Select
          showSearch
          allowClear
          placeholder={t('pages.dispatch.col.groupName')}
          optionFilterProp="label"
          filterOption={(input, option: any) => {
            const kw = (input || '').toLowerCase().trim();
            if (!kw) return true;
            return String(option?.label || '').toLowerCase().includes(kw);
          }}
          // 弹层不强制对齐输入框宽度，但限定上限；选项内长文本截断显示
          popupMatchSelectWidth={false as any}
          dropdownStyle={{ maxWidth: 360 }}
          optionRender={(opt) => (
            <span style={{ display: 'inline-block', maxWidth: 320, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
              {opt.label}
            </span>
          )}
          options={customerOptions}
          loading={customerOptions.length === 0}
        />
      ),
      render: (_, r: any) => {
        const group = r.customer_group_name;
        if (!group) return <span style={{ color: '#ccc' }}>-</span>;
        // 点击复制群编号（[斑兔企服NNNNN] 中的 NNNNN）；提取不到时回退完整群名
        const m = String(group).match(/\[\D*(\d+)\]/);
        const copyText = m ? m[1] : group;
        return (
          <Tooltip title={`${group}（点击复制群编号 ${copyText}）`} placement="topLeft">
            <span
              style={{ color: '#1677ff', cursor: 'pointer', fontWeight: 500 }}
              onClick={() => {
                navigator.clipboard.writeText(copyText);
                message.success(t('pages.dispatch.msg.copied'));
              }}
            >
              {group}
            </span>
          </Tooltip>
        );
      },
    },
    {
      title: t('pages.dispatch.col.sales'),
      dataIndex: 'opportunity_owner',
      width: 120,
      search: false,
      onCell: nowrapCell,
      render: (_, r: any) => r.opportunity_owner
        ? <Tag color="geekblue" style={{ marginInlineEnd: 0 }}>{r.opportunity_owner}</Tag>
        : <span style={{ color: '#ccc' }}>-</span>,
    },
    {
      title: t('pages.dispatch.col.serviceCategory'),
      dataIndex: 'product_category',
      width: 180,
      ellipsis: { showTitle: true },
      onCell: nowrapCell,
      renderFormItem: () => (
        <Select
          allowClear
          placeholder={t('pages.dispatch.col.serviceCategory')}
          options={[
            { label: intl.locale === 'id-ID' ? 'Visa' : (intl.locale === 'en-US' ? 'Visa' : '签证'), value: '签证' },
            { label: intl.locale === 'id-ID' ? 'Layanan Korporat' : (intl.locale === 'en-US' ? 'Corporate Services' : '企业服务'), value: '企业服务' },
            { label: intl.locale === 'id-ID' ? 'Layanan Pajak' : (intl.locale === 'en-US' ? 'Tax Services' : '财税服务'), value: '财税服务' },
            { label: intl.locale === 'id-ID' ? 'Sertifikasi' : (intl.locale === 'en-US' ? 'Certification' : '资质办理'), value: '资质办理' },
          ]}
        />
      ),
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
      title: t('pages.dispatch.col.service'),
      dataIndex: 'service_name',
      width: 220,
      ellipsis: { showTitle: true },
      search: false,
      onCell: nowrapCell,
      render: (_, r: any) => {
        const raw = String(r.service_name || '');
        const m = raw.match(/^【服务周期\s*([\d\-~\s]+)】\s*(.*)$/);
        const periodLabel = m ? m[1].trim() : '';
        const cleanName = m ? m[2] : raw;
        return (
          <Tooltip title={raw} placement="topLeft">
            <div style={{ display: 'flex', flexDirection: 'column', lineHeight: 1.3, minWidth: 0 }}>
              <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                {r.product_code ? (
                  <Tag color="blue" style={{ marginRight: 4, fontSize: 10, lineHeight: '16px', padding: '0 4px' }}>{r.product_code}</Tag>
                ) : null}
                {cleanName}
              </span>
              {periodLabel ? (
                <Tag color="cyan" style={{ marginTop: 2, marginRight: 0, fontSize: 11, alignSelf: 'flex-start' }}>
                  📅 {periodLabel}
                </Tag>
              ) : null}
              {r.product_name_id ? (
                <span style={{ fontSize: 11, color: '#999', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                  {r.product_name_id}
                </span>
              ) : null}
            </div>
          </Tooltip>
        );
      },
    },
    {
      title: '申请人',
      dataIndex: 'applicant_search',
      width: 180,
      onCell: nowrapCell,
      renderFormItem: () => (
        <Input allowClear placeholder="姓名 / 护照号" />
      ),
      render: (_, r: any) => {
        const cat = String(r.product_category || '');
        const isVisa = cat === '签证' || cat === '签证办理';
        if (!isVisa) return <span style={{ color: '#bfbfbf' }}>—</span>;
        let apps: any[] = [];
        try {
          apps = typeof r.applicants === 'string' ? JSON.parse(r.applicants || '[]') : (r.applicants || []);
        } catch { apps = []; }
        const a = apps[0];
        if (!a) return <span style={{ color: '#bfbfbf' }}>—</span>;
        const zh = (a.name_zh || '').trim();
        const py = (a.name_pinyin || '').trim();
        if (!zh && !py) return <span style={{ color: '#faad14', fontSize: 12 }}>未识别</span>;
        if (zh && py) return <span>{zh}<span style={{ color: '#999', fontSize: 12 }}> ({py})</span></span>;
        return <span>{zh || py}</span>;
      },
    },
    {
      title: t('pages.dispatch.col.team'),
      dataIndex: 'assigned_team',
      width: 110,
      search: false,
      onCell: nowrapCell,
      render: (_, r) => {
        const team = TEAMS[r.assigned_team];
        return team ? <Tag color={team.color}>{t(team.labelKey)}</Tag> : <Tag>{t('pages.dispatch.team.unknown')}</Tag>;
      },
    },
    {
      title: t('pages.dispatch.col.assignee'),
      dataIndex: 'assigned_to_name',
      width: 110,
      search: false,
      onCell: nowrapCell,
      render: (_, r) =>
        r.assigned_to_name || <span style={{ color: '#ccc' }}>{t('pages.dispatch.unassigned')}</span>,
    },
    { title: t('pages.dispatch.col.dueDate'), dataIndex: 'due_date', width: 110, search: false, onCell: nowrapCell, render: (_, r) => r.due_date || '-' },
    { title: t('pages.dispatch.col.createdAt'), dataIndex: 'created_at', width: 160, search: false, onCell: nowrapCell },
    {
      title: t('pages.dispatch.col.operation'),
      valueType: 'option',
      width: 140,
      fixed: 'right',
      onCell: nowrapCell,
      render: (_, r) => [
        <a key="detail" onClick={() => openDetail(r)}>
          {t('pages.dispatch.action.detail')}
        </a>,
        r.status === 'suspended' ? (
          <a
            key="unsus"
            style={{ color: '#faad14' }}
            onClick={() => {
              Modal.confirm({
                title: t('pages.dispatch.unsuspend.title'),
                content: t('pages.dispatch.unsuspend.content', { service: r.service_name || t('pages.dispatch.taskFallback') }),
                okText: t('pages.dispatch.unsuspend.ok'),
                cancelText: t('common.settlement.action.cancel'),
                onOk: async () => {
                  const res: any = await unsuspendDeliveryTask(r.id);
                  if (res?.success) {
                    message.success(t('pages.dispatch.unsuspend.success'));
                    actionRef.current?.reload();
                  } else {
                    message.error(res?.errorMessage || t('pages.dispatch.unsuspend.failed'));
                  }
                },
              });
            }}
          >
            {t('pages.dispatch.action.unsuspend')}
          </a>
        ) : r.status !== 'completed' ? (
          <a key="assign" onClick={() => openAssign(r)}>
            {r.assigned_to ? t('pages.dispatch.action.reassign') : t('pages.dispatch.action.assign')}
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
          { key: 'awaiting_assignment', label: <span><ClockCircleOutlined /> {t('pages.dispatch.status.awaitingAssignment')}</span> },
          { key: 'assigned', label: <span><UserAddOutlined /> {t('pages.dispatch.status.assigned')}</span> },
          { key: 'in_progress', label: <span><SyncOutlined /> {t('pages.dispatch.status.inProgress')}</span> },
          { key: 'suspended', label: <span><PauseCircleOutlined /> {t('pages.dispatch.status.suspended')}</span> },
          { key: 'completed', label: <span><CheckCircleOutlined /> {t('pages.dispatch.status.completed')}</span> },
          { key: '', label: <span><AppstoreOutlined /> {t('pages.dispatch.status.all')}</span> },
        ]}
      />
      <ProTable
        headerTitle={t('pages.dispatch.headerTitle')}
        actionRef={actionRef}
        rowKey="id"
        columns={columns}
        search={{ labelWidth: 70, span: 6 }}
        scroll={{ x: 1820 }}
        params={{ status: statusTab }}
        toolBarRender={() => [
          <Button
            key="recompute"
            onClick={() => {
              Modal.confirm({
                title: t('pages.dispatch.recompute.title'),
                content: t('pages.dispatch.recompute.content'),
                okText: t('pages.dispatch.recompute.ok'),
                cancelText: t('common.settlement.action.cancel'),
                onOk: async () => {
                  try {
                    const res: any = await recomputeSuspensions();
                    if (res?.success) {
                      const s = res.summary || {};
                      Modal.success({
                        title: t('pages.dispatch.recompute.doneTitle'),
                        content: t('pages.dispatch.recompute.doneContent', {
                          opps: s.checked_opps ?? 0,
                          suspended: s.suspended ?? 0,
                          released: s.released ?? 0,
                        }),
                      });
                      actionRef.current?.reload();
                    } else {
                      message.error(res?.errorMessage || t('pages.dispatch.recompute.failed'));
                    }
                  } catch (e: any) {
                    message.error(e?.message || t('pages.dispatch.recompute.failed'));
                  }
                },
              });
            }}
          >
            {t('pages.dispatch.action.recompute')}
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
        title={current ? `${t('pages.dispatch.assign.title')} - ${current.service_name}` : t('pages.dispatch.assign.title')}
        open={assignOpen}
        onCancel={() => setAssignOpen(false)}
        onOk={handleAssign}
        okText={t('pages.dispatch.assign.ok')}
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
                {TEAMS[current.assigned_team] ? t(TEAMS[current.assigned_team].labelKey) : current.assigned_team}
              </Tag>
              <span style={{ color: '#0052D9' }}>{current.service_name}</span>
            </div>
            {current.rejection_reason ? (
              <div style={{ marginTop: 6, color: '#ff4d4f' }}>
                {t('pages.dispatch.rejectionReason')}：{current.rejection_reason}
              </div>
            ) : null}
          </div>
        )}
        <Form form={form} layout="vertical">
          <Form.Item
            label={t('pages.dispatch.col.assignee')}
            name="assigned_to"
            rules={[{ required: true, message: t('pages.dispatch.assign.requiredAssignee') }]}
          >
            <Select
              placeholder={t('pages.dispatch.assign.selectMember')}
              options={members.map((m) => ({ label: `${m.name} (${m.username})`, value: m.id }))}
              notFoundContent={members.length === 0 ? t('pages.dispatch.assign.noMember') : undefined}
            />
          </Form.Item>
          <Form.Item label={t('pages.dispatch.col.priority')} name="priority" initialValue="normal">
            <Select
              options={Object.entries(PRIORITY).map(([k, v]) => ({ label: t(v.labelKey), value: k }))}
            />
          </Form.Item>
          <Form.Item
            label={t('pages.dispatch.col.dueDate')}
            name="due_date"
            extra={
              current?.product_delivery_time
                ? t('pages.dispatch.dueDateHint', { time: current.product_delivery_time })
                : undefined
            }
          >
            <DatePicker style={{ width: '100%' }} />
          </Form.Item>
        </Form>
      </Modal>

      <Drawer
        title={detail?.data ? `${t('pages.dispatch.detail.title')} - ${detail.data.service_name}` : t('pages.dispatch.detail.title')}
        open={detailOpen}
        onClose={() => setDetailOpen(false)}
        width="60vw"
        extra={
          detail?.data ? (
            <Button
              type="primary"
              size="small"
              onClick={() => { window.open(`/delivery-exec?taskId=${detail.data.id}`, '_blank'); }}
            >
              打开交付详情 / 编辑
            </Button>
          ) : null
        }
      >
        {detail?.data && (
          <>
            <div style={{ background: '#fff7e6', border: '1px solid #ffe7ba', borderRadius: 4, padding: '8px 12px', fontSize: 12, color: '#d46b08', marginBottom: 12 }}>
              本页是任务概览（只读）。要编辑申请人清单、上传交付件、更新步骤进度等，请点右上角「打开交付详情 / 编辑」进入交付执行页。
            </div>

            {/* 供应商门户：中控的高频操作，放在最前面 */}
            <Typography.Title level={5} style={{ marginTop: 0, marginBottom: 8 }}>供应商门户（外包协作）</Typography.Title>
            <DispatchVendorPortalBlock taskId={detail.data.id} />

            <Descriptions column={2} size="small" bordered style={{ marginTop: 24 }}>
              <Descriptions.Item label={t('pages.dispatch.detail.opportunity')}>{detail.data.opportunity_name}</Descriptions.Item>
              <Descriptions.Item label={t('pages.dispatch.detail.customer')}>{detail.data.customer_name}</Descriptions.Item>
              <Descriptions.Item label={t('pages.dispatch.detail.service')}>{detail.data.service_name}</Descriptions.Item>
              <Descriptions.Item label={t('pages.dispatch.detail.owner')}>{detail.data.opp_owner || '-'}</Descriptions.Item>
              <Descriptions.Item label={t('pages.dispatch.col.team')}>
                <Tag color={TEAMS[detail.data.assigned_team]?.color}>
                  {TEAMS[detail.data.assigned_team] ? t(TEAMS[detail.data.assigned_team].labelKey) : detail.data.assigned_team}
                </Tag>
              </Descriptions.Item>
              <Descriptions.Item label={t('pages.dispatch.col.assignee')}>
                {detail.data.assigned_user_name || detail.data.assigned_to_name || t('pages.dispatch.unassigned')}
              </Descriptions.Item>
              <Descriptions.Item label={t('pages.dispatch.col.dueDate')}>{detail.data.due_date || '-'}</Descriptions.Item>
              <Descriptions.Item label={t('pages.dispatch.col.priority')}>
                {(() => {
                  const p = PRIORITY[detail.data.priority || 'normal'];
                  return <Tag color={p.color}>{t(p.labelKey)}</Tag>;
                })()}
              </Descriptions.Item>
              <Descriptions.Item label={t('pages.dispatch.col.status')} span={2}>
                <Badge
                  status={STATUS[detail.data.status]?.badge || 'default'}
                  text={STATUS[detail.data.status] ? t(STATUS[detail.data.status].labelKey) : detail.data.status}
                />
              </Descriptions.Item>
              {rejectionReason ? (
                <Descriptions.Item label={t('pages.dispatch.rejectionReason')} span={2}>
                  <span style={{ color: '#ff4d4f' }}>{rejectionReason}</span>
                </Descriptions.Item>
              ) : null}
            </Descriptions>

            {(detail.data.opp_requirement || detail.quotation_item?.notes || (detail.quotation_item?.quantity ?? 0) > 1) ? (
              <>
                <Typography.Title level={5} style={{ marginTop: 20 }}>{t('pages.dispatch.detail.requirementTitle')}</Typography.Title>
                <Descriptions column={1} size="small" bordered>
                  {detail.quotation_item?.quantity && detail.quotation_item.quantity > 1 ? (
                    <Descriptions.Item label={t('pages.dispatch.detail.quantity')}>{detail.quotation_item.quantity}</Descriptions.Item>
                  ) : null}
                  {detail.quotation_item?.notes ? (
                    <Descriptions.Item label={t('pages.dispatch.detail.serviceNotes')}>
                      <span style={{ whiteSpace: 'pre-wrap' }}>{detail.quotation_item.notes}</span>
                    </Descriptions.Item>
                  ) : null}
                  {detail.data.opp_requirement ? (
                    <Descriptions.Item label={t('pages.dispatch.detail.oppRequirement')}>
                      <span style={{ whiteSpace: 'pre-wrap' }}>{detail.data.opp_requirement}</span>
                    </Descriptions.Item>
                  ) : null}
                </Descriptions>
              </>
            ) : null}

            <Typography.Title level={5} style={{ marginTop: 24 }}>
              {t('pages.dispatch.detail.customerDocsTitle')}
              {detail.required_customer_documents ? (
                <Tooltip title={detail.required_customer_documents}>
                  <Typography.Text type="secondary" style={{ marginLeft: 8, fontSize: 12 }}>
                    {t('pages.dispatch.detail.requiredDocs')} ℹ️
                  </Typography.Text>
                </Tooltip>
              ) : null}
            </Typography.Title>
            {detail.document_schema_code ? (
              <SchemaTaskView
                schemaCode={detail.document_schema_code}
                formData={detail.form_data || {}}
                customerDocs={detail.customer_docs || []}
                lang={intlLocaleToLang(intl.locale)}
              />
            ) : (detail.customer_docs || []).length === 0 ? (
              <Empty description={t('pages.dispatch.detail.customerDocsEmpty')} />
            ) : (() => {
              // 多申请人模式按 unit_key 分组（per_unit 签证），单申请人保持平铺
              const docs: any[] = detail.customer_docs || [];
              const byUnit = new Map<string, any[]>();
              docs.forEach((d) => {
                const uk = String(d.unit_key ?? '');
                if (!byUnit.has(uk)) byUnit.set(uk, []);
                byUnit.get(uk)!.push(d);
              });
              const unitKeys = Array.from(byUnit.keys()).sort((a, b) => {
                const na = Number(a), nb = Number(b);
                if (Number.isFinite(na) && Number.isFinite(nb)) return na - nb;
                return a.localeCompare(b);
              });
              const isPerUnit = unitKeys.length > 1 || (unitKeys.length === 1 && unitKeys[0] !== '');
              const renderCard = (d: any) => (
                <List.Item>
                  <Card size="small" title={d.doc_name || d.document_name || d.name || t('pages.dispatch.detail.docFallback')}>
                    {d.file_path ? (
                      <a
                        href={`${API_BASE_URL}?action=serveFile&path=${encodeURIComponent(d.file_path)}`}
                        target="_blank"
                        rel="noreferrer"
                      >
                        <FileOutlined /> {d.file_name || t('pages.dispatch.detail.downloadFile')}
                      </a>
                    ) : (d.text_value || d.text_content) ? (
                      <div style={{ whiteSpace: 'pre-wrap', color: '#333' }}>{d.text_value || d.text_content}</div>
                    ) : (
                      <span style={{ color: '#999' }}>{t('pages.dispatch.detail.noContent')}</span>
                    )}
                  </Card>
                </List.Item>
              );
              if (!isPerUnit) {
                return (
                  <List
                    size="small"
                    grid={{ gutter: 12, column: 2, xs: 1, sm: 1, md: 2 }}
                    dataSource={docs}
                    renderItem={renderCard}
                  />
                );
              }
              return (
                <div>
                  {unitKeys.map((uk) => (
                    <div key={uk || 'misc'} style={{ marginBottom: 16 }}>
                      <div style={{ fontSize: 13, fontWeight: 600, color: '#0052D9', margin: '8px 0 6px', borderTop: '2px solid #eef3fc', paddingTop: 8 }}>
                        {uk === '' ? '未分配申请人' : `申请人 #${uk}`}
                        <Tag color="blue" style={{ marginLeft: 8 }}>{byUnit.get(uk)!.length} 项</Tag>
                      </div>
                      <List
                        size="small"
                        grid={{ gutter: 12, column: 2, xs: 1, sm: 1, md: 2 }}
                        dataSource={byUnit.get(uk)!}
                        renderItem={renderCard}
                      />
                    </div>
                  ))}
                </div>
              );
            })()}

            <Typography.Title level={5} style={{ marginTop: 24 }}>
              {t('pages.dispatch.detail.stepsTitle')}
            </Typography.Title>
            {steps.length === 0 ? (
              <Empty description={t('pages.dispatch.detail.stepsEmpty')} />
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
                          {STEP_STATUS[pr.status] ? t(STEP_STATUS[pr.status].labelKey) : pr.status}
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
                          <div style={{ color: '#333', fontSize: 13, marginBottom: 4 }}>{t('pages.dispatch.detail.noteLabel')}：{pr.notes}</div>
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
              {t('pages.dispatch.detail.filesTitle', { count: files.length })}
              {detail.required_delivery_documents ? (
                <Tooltip title={detail.required_delivery_documents}>
                  <Typography.Text type="secondary" style={{ marginLeft: 8, fontSize: 12 }}>
                    {t('pages.dispatch.detail.requiredDocs')} ℹ️
                  </Typography.Text>
                </Tooltip>
              ) : null}
            </Typography.Title>
            {files.length === 0 ? (
              <Empty description={t('pages.dispatch.detail.filesEmpty')} />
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
                        {t('pages.dispatch.detail.download')}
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

// 中控用的供应商门户精简版：生成 / 复制 / 一键访问 / 重新生成（不带审核 / 上传列表 / 说明编辑）
import { Input as AntInput } from 'antd';
const DispatchVendorPortalBlock: React.FC<{ taskId: number }> = ({ taskId }) => {
  const [token, setToken] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);

  React.useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const r: any = await getVendorPortal(taskId);
        if (!cancelled && r?.success) {
          setToken(r.token || '');
          setPassword(r.password || '');
        }
      } catch {}
    })();
    return () => { cancelled = true; };
  }, [taskId]);

  const generate = async (regen = false) => {
    setLoading(true);
    try {
      const r: any = await generateVendorPortal(taskId, regen);
      if (r?.success) {
        setToken(r.token);
        setPassword(r.password);
        message.success(regen ? '已重新生成（旧链接失效）' : '已生成供应商链接');
      } else {
        message.error(r?.errorMessage || '生成失败');
      }
    } finally { setLoading(false); }
  };

  const url = token ? `${window.location.origin}/supplier-portal?token=${token}` : '';
  const urlWithPwd = token && password ? `${url}&p=${encodeURIComponent(password)}` : '';

  if (!token) {
    return (
      <Card size="small" bordered style={{ background: '#fafbff' }}>
        <div style={{ color: '#666', marginBottom: 8, fontSize: 12 }}>
          没外包时不用动。如果需要把办理交给外部供应商，可以生成一个专属链接发给对方。
        </div>
        <Button type="primary" onClick={() => generate(false)} loading={loading}>生成供应商门户链接</Button>
      </Card>
    );
  }

  const copy = (text: string, label: string) => {
    navigator.clipboard?.writeText(text).then(
      () => message.success(`已复制${label}`),
      () => message.error('复制失败'),
    );
  };

  return (
    <Card size="small" bordered style={{ background: '#fafbff' }}>
      <div style={{ display: 'flex', gap: 8, alignItems: 'center', marginBottom: 8 }}>
        <span style={{ fontSize: 12, color: '#999', width: 50 }}>链接：</span>
        <AntInput value={url} readOnly style={{ flex: 1, fontFamily: 'monospace' }} />
        <Button onClick={() => window.open(urlWithPwd, '_blank')}>打开页面</Button>
        <Button type="primary" onClick={() => copy(urlWithPwd, '免密访问链接')}>一键复制访问链接</Button>
      </div>
      <div style={{ display: 'flex', gap: 8, alignItems: 'center', marginBottom: 4 }}>
        <span style={{ fontSize: 12, color: '#999', width: 50 }}>密码：</span>
        <AntInput value={password} readOnly style={{ width: 180, fontFamily: 'monospace' }} />
        <Button onClick={() => copy(password, '密码')}>复制</Button>
        <Button danger size="small" onClick={() => generate(true)}>重新生成</Button>
      </div>
      <div style={{ marginTop: 8, fontSize: 12, color: '#876800', background: '#fffbe6', padding: '6px 10px', border: '1px solid #ffe58f', borderRadius: 4 }}>
        提示：供应商办理说明、上传文件审核等更详细操作，请打开「交付执行」页处理。
      </div>
    </Card>
  );
};

export default Dispatch;
