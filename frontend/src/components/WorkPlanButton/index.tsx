import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Badge,
  Button,
  Calendar,
  Card,
  Checkbox,
  DatePicker,
  Drawer,
  Empty,
  Form,
  Image,
  Input,
  Modal,
  Popconfirm,
  Popover,
  Segmented,
  Select,
  Space,
  Spin,
  Tag,
  Tooltip,
  Upload,
  message,
} from 'antd';
import {
  CheckCircleOutlined,
  DeleteOutlined,
  EditOutlined,
  PlusOutlined,
  ScheduleOutlined,
  UploadOutlined,
  UserAddOutlined,
} from '@ant-design/icons';
import { API_BASE_URL } from '@/services/config';
import dayjs, { Dayjs } from 'dayjs';
import { useModel, useIntl } from '@umijs/max';
import {
  getHolidays,
  getWorkPlans,
  getTeamWorkPlans,
  saveWorkPlan,
  deleteWorkPlan,
  toggleWorkPlanDone,
  incrementWorkPlanPomodoro,
  getOpportunities,
  getCustomers,
  assignWorkPlan,
  getAssignedWorkPlans,
  getUsers,
} from '@/services/api';

type HolidayItem = { date: string; name: string; country: 'CN' | 'ID'; type: 'holiday' | 'workday' };

type Plan = {
  id: number;
  user_id: number;
  title: string;
  plan_date: string;
  quadrant: number;
  opportunity_id: number;
  customer_id: number;
  status: string;
  remark: string;
  pomodoro_count?: number;
  opportunity_name?: string;
  opportunity_customer_name?: string;
  opportunity_group_id?: string;
  opportunity_group_name?: string;
  customer_name?: string;
  customer_group_id?: string;
  customer_group_name?: string;
  assigned_by?: number;
  assigned_by_name?: string;
  images?: string;
};

type AssignedItem = {
  id: number;
  title: string;
  plan_date: string;
  quadrant: number;
  status: string;
  remark?: string;
  assignee_name?: string;
  assignee_role?: string;
  opportunity_id?: number;
  customer_id?: number;
  opportunity_name?: string;
  opportunity_customer_name?: string;
  opportunity_group_name?: string;
  customer_name?: string;
  customer_group_name?: string;
  images?: string;
};

type UserOpt = { id: number; name: string; role: string };

const POMODORO_MIN = 25;

// 关联标签格式：[群名] 公司名（如 [斑兔企服20053] 大斌新型建材）
function groupLabel(bracket?: string, name?: string): string {
  const g = bracket ? `[${bracket}] ` : '';
  const n = name || '';
  return (g + n).trim();
}
// 待办图片：后端存相对 path 的 JSON 数组，转成可访问的 serveFile URL
function parseImageUrls(images?: string): string[] {
  if (!images) return [];
  try {
    const arr = JSON.parse(images);
    if (!Array.isArray(arr)) return [];
    return arr
      .map((p: any) => String(p || '').trim())
      .filter(Boolean)
      .map((p: string) => `${API_BASE_URL}?action=serveFile&path=${encodeURIComponent(p)}`);
  } catch {
    return [];
  }
}
function mmss(sec: number): string {
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

// 圆环倒计时（SVG 进度环 + 中心 mm:ss）
const PomodoroRing: React.FC<{ total: number; left: number; running: boolean; size?: number }> = ({
  total,
  left,
  running,
  size = 132,
}) => {
  const intl = useIntl();
  const stroke = 10;
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  const ratio = total > 0 ? left / total : 0;
  const offset = c * (1 - ratio);
  return (
    <div style={{ position: 'relative', width: size, height: size, flex: '0 0 auto' }}>
      <svg width={size} height={size} style={{ transform: 'rotate(-90deg)' }}>
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="#ffe7d9" strokeWidth={stroke} />
        <circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          fill="none"
          stroke="#fa541c"
          strokeWidth={stroke}
          strokeLinecap="round"
          strokeDasharray={c}
          strokeDashoffset={offset}
          style={{ transition: 'stroke-dashoffset 0.9s linear' }}
        />
      </svg>
      <div
        style={{
          position: 'absolute',
          inset: 0,
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          justifyContent: 'center',
        }}
      >
        <div style={{ fontSize: 28, fontWeight: 700, color: '#d4380d', fontVariantNumeric: 'tabular-nums', lineHeight: 1 }}>
          {mmss(left)}
        </div>
        <div style={{ fontSize: 12, color: running ? '#fa8c16' : '#bfbfbf', marginTop: 4 }}>
          {intl.formatMessage({ id: running ? 'workPlan.pomo.inProgress' : 'workPlan.pomo.paused' })}
        </div>
      </div>
    </div>
  );
};

type TeamGroup = {
  user_id: number;
  user_name: string;
  user_role: string;
  plans: Plan[];
};

// 颜色与象限号；标签走 i18n（workPlan.quadrant.{key}）
const QUADRANTS = [
  { key: 1, color: '#cf1322', bg: '#fff1f0', border: '#ffccc7' },
  { key: 2, color: '#d46b08', bg: '#fff7e6', border: '#ffd591' },
  { key: 3, color: '#0958d9', bg: '#e6f4ff', border: '#91caff' },
  { key: 4, color: '#389e0d', bg: '#f6ffed', border: '#b7eb8f' },
];

// 关联商机/客户的异步搜索下拉
const RelationSelect: React.FC<{
  kind: 'opportunity' | 'customer';
  value?: number;
  initialLabel?: string;
  onChange?: (id: number, label: string) => void;
}> = ({ kind, value, initialLabel, onChange }) => {
  const intl = useIntl();
  const [options, setOptions] = useState<{ value: number; label: string }[]>([]);
  const [fetching, setFetching] = useState(false);

  // 回显已选项
  useEffect(() => {
    if (value && initialLabel) {
      setOptions((prev) =>
        prev.some((o) => o.value === value) ? prev : [{ value, label: initialLabel }, ...prev],
      );
    }
  }, [value, initialLabel]);

  const doSearch = useCallback(
    async (kw: string) => {
      setFetching(true);
      try {
        const res: any =
          kind === 'opportunity'
            ? await getOpportunities({ name: kw, pageSize: 20 })
            : await getCustomers({ name: kw, pageSize: 20 });
        const list: any[] = res?.data || [];
        setOptions(
          list.map((it) => {
            let label: string;
            if (kind === 'opportunity') {
              // [群名] 公司名 · 商机名
              const company = it.customer_full_name || it.customer_name || '';
              const head = groupLabel(it.customer_group_name, company);
              label = [head, it.name].filter(Boolean).join(' · ') || it.name;
            } else {
              // [群名] 公司名（无群名退公司全名/简称）
              const company = it.name || it.short_name || '';
              label = groupLabel(it.group_name, company) || it.name;
            }
            return { value: it.id, label };
          }),
        );
      } catch {
        // ignore
      } finally {
        setFetching(false);
      }
    },
    [kind],
  );

  // 打开即拉一批默认数据
  useEffect(() => {
    doSearch('');
  }, [doSearch]);

  return (
    <Select
      showSearch
      allowClear
      placeholder={intl.formatMessage({ id: kind === 'opportunity' ? 'workPlan.search.opportunity' : 'workPlan.search.customer' })}
      filterOption={false}
      notFoundContent={fetching ? <Spin size="small" /> : null}
      onSearch={doSearch}
      options={options}
      value={value || undefined}
      onChange={(v, opt: any) => onChange?.(v || 0, opt?.label || '')}
      style={{ width: '100%' }}
    />
  );
};

const PlanItem: React.FC<{
  plan: Plan;
  readOnly?: boolean;
  pomoActive?: boolean;
  onToggle?: (p: Plan) => void;
  onEdit?: (p: Plan) => void;
  onDelete?: (p: Plan) => void;
  onStartPomo?: (p: Plan) => void;
  onDragStart?: (p: Plan) => void;
  onDragEnd?: () => void;
}> = ({ plan, readOnly, pomoActive, onToggle, onEdit, onDelete, onStartPomo, onDragStart, onDragEnd }) => {
  const intl = useIntl();
  const done = plan.status === 'done';
  const oppGroup = [groupLabel(plan.opportunity_group_name, plan.opportunity_customer_name || ''), plan.opportunity_name]
    .filter(Boolean)
    .join(' · ');
  const cusGroup = groupLabel(plan.customer_group_name, plan.customer_name);
  return (
    <div
      draggable={!readOnly}
      onDragStart={() => onDragStart?.(plan)}
      onDragEnd={() => onDragEnd?.()}
      style={{
        display: 'flex',
        alignItems: 'flex-start',
        gap: 6,
        padding: '4px 0',
        borderBottom: '1px dashed #f0f0f0',
        cursor: readOnly ? 'default' : 'move',
      }}
    >
      {readOnly ? (
        <Checkbox checked={done} disabled style={{ marginTop: 2 }} />
      ) : (
        <Popconfirm
          title={intl.formatMessage({ id: done ? 'workPlan.confirm.unmarkDone' : 'workPlan.confirm.markDone' })}
          okText={intl.formatMessage({ id: 'workPlan.ok' })}
          cancelText={intl.formatMessage({ id: 'workPlan.cancel' })}
          onConfirm={() => onToggle?.(plan)}
        >
          <Checkbox checked={done} style={{ marginTop: 2 }} />
        </Popconfirm>
      )}
      <div style={{ flex: 1, minWidth: 0 }}>
        <div
          style={{
            textDecoration: done ? 'line-through' : 'none',
            color: done ? '#999' : 'inherit',
            wordBreak: 'break-word',
          }}
        >
          {plan.title}
          {plan.pomodoro_count ? (
            <Tag color="volcano" style={{ marginInlineStart: 6 }}>
              🍅 {plan.pomodoro_count}
            </Tag>
          ) : null}
        </div>
        <div style={{ marginTop: 2 }}>
          {plan.assigned_by && plan.assigned_by !== plan.user_id ? (
            <Tag color="purple" style={{ marginInlineEnd: 4 }}>
              {intl.formatMessage({ id: 'workPlan.tag.assignedBy' }, { name: plan.assigned_by_name || '' })}
            </Tag>
          ) : null}
          {plan.opportunity_id ? (
            <Tag color="blue" style={{ marginInlineEnd: 4 }}>
              {intl.formatMessage(
                { id: 'workPlan.tag.opportunity' },
                { label: oppGroup || plan.opportunity_name || `#${plan.opportunity_id}` },
              )}
            </Tag>
          ) : null}
          {plan.customer_id ? (
            <Tag color="green" style={{ marginInlineEnd: 4 }}>
              {intl.formatMessage({ id: 'workPlan.tag.customer' }, { label: cusGroup || `#${plan.customer_id}` })}
            </Tag>
          ) : null}
        </div>
        {plan.remark ? (
          <div style={{ fontSize: 12, color: '#999', marginTop: 2 }}>{plan.remark}</div>
        ) : null}
        {parseImageUrls(plan.images).length > 0 ? (
          <div style={{ marginTop: 4 }}>
            <Image.PreviewGroup>
              {parseImageUrls(plan.images).map((u, i) => (
                <Image
                  key={i}
                  src={u}
                  width={48}
                  height={48}
                  style={{ objectFit: 'cover', borderRadius: 4, marginInlineEnd: 6 }}
                />
              ))}
            </Image.PreviewGroup>
          </div>
        ) : null}
      </div>
      {!readOnly && (
        <Space size={2}>
          <Tooltip title={intl.formatMessage({ id: pomoActive ? 'workPlan.pomo.active' : 'workPlan.pomo.start' })}>
            <Button
              type={pomoActive ? 'primary' : 'text'}
              size="small"
              onClick={() => onStartPomo?.(plan)}
              style={{ padding: '0 4px' }}
            >
              🍅
            </Button>
          </Tooltip>
          <Button type="text" size="small" icon={<EditOutlined />} onClick={() => onEdit?.(plan)} />
          <Popconfirm
            title={intl.formatMessage({ id: 'workPlan.confirm.delete' })}
            onConfirm={() => onDelete?.(plan)}
            okText={intl.formatMessage({ id: 'workPlan.delete' })}
            cancelText={intl.formatMessage({ id: 'workPlan.cancel' })}
          >
            <Button type="text" size="small" danger icon={<DeleteOutlined />} />
          </Popconfirm>
        </Space>
      )}
    </div>
  );
};

const WorkPlanButton: React.FC = () => {
  const intl = useIntl();
  const t = (id: string, values?: Record<string, any>) => intl.formatMessage({ id }, values);
  const roleLabel = (r: string) => intl.formatMessage({ id: `role.${r}`, defaultMessage: r });
  const { initialState } = useModel('@@initialState');
  const role = (initialState?.currentUser as any)?.role || '';
  const isAdmin = role === 'admin';

  const [open, setOpen] = useState(false);
  const [mode, setMode] = useState<'mine' | 'team'>('mine');
  // 今日无计划时的引导气泡
  const [nudgeOpen, setNudgeOpen] = useState(false);

  // 我的计划
  const [selectedDate, setSelectedDate] = useState<Dayjs>(dayjs());
  const [plans, setPlans] = useState<Plan[]>([]);
  const [monthCounts, setMonthCounts] = useState<Record<string, number>>({});
  const [loading, setLoading] = useState(false);

  // 节假日（按年从后端缓存拉取）
  const [holidays, setHolidays] = useState<HolidayItem[]>([]);
  const [holidayYear, setHolidayYear] = useState<number>(0);

  const loadHolidays = useCallback(async (year: number) => {
    try {
      const res: any = await getHolidays(year);
      setHolidays(res?.data || []);
      setHolidayYear(year);
    } catch {
      // 拉取失败：日历仍可用，仅不显示节假日
    }
  }, []);

  // 编辑弹窗
  const [editOpen, setEditOpen] = useState(false);
  const [editing, setEditing] = useState<Plan | null>(null);
  const [form] = Form.useForm();
  const [saving, setSaving] = useState(false);

  // 团队看板
  const [teamDate, setTeamDate] = useState<Dayjs>(dayjs());
  const [teamData, setTeamData] = useState<TeamGroup[]>([]);
  const [teamLoading, setTeamLoading] = useState(false);
  const [teamMonthCounts, setTeamMonthCounts] = useState<Record<string, { total: number; done: number }>>({});
  const [teamRoleFilter, setTeamRoleFilter] = useState<string[]>([]);

  // 番茄钟
  const [pomo, setPomo] = useState<{ planId: number; title: string; total: number; left: number; running: boolean } | null>(null);
  // 拖拽改象限
  const [dragId, setDragId] = useState<number | null>(null);
  const [dragOverQ, setDragOverQ] = useState<number | null>(null);
  // 已完成区是否展开
  const [showDone, setShowDone] = useState(false);

  // 新增待办（委派给他人）
  const [assignOpen, setAssignOpen] = useState(false);
  const [assignSaving, setAssignSaving] = useState(false);
  const [assignForm] = Form.useForm();
  const [users, setUsers] = useState<UserOpt[]>([]);
  const [assignRoleFilter, setAssignRoleFilter] = useState<string>('');
  // 待办图片上传：fileList 用于 Upload 展示，path 用于提交
  const [assignFileList, setAssignFileList] = useState<any[]>([]);
  // 我分配出去的待办
  const [assignedList, setAssignedList] = useState<AssignedItem[]>([]);
  const [showAssigned, setShowAssigned] = useState(false);
  const assignRelationType = Form.useWatch('relationType', assignForm);

  const loadAssigned = useCallback(async () => {
    try {
      const res: any = await getAssignedWorkPlans();
      setAssignedList(res?.data || []);
    } catch {
      // ignore（也会顺带触发后端补列）
    }
  }, []);

  const loadDay = useCallback(async (d: Dayjs) => {
    setLoading(true);
    try {
      const res: any = await getWorkPlans({ plan_date: d.format('YYYY-MM-DD') });
      setPlans(res?.data || []);
      setMonthCounts(res?.monthCounts || {});
    } catch {
      // ignore
    } finally {
      setLoading(false);
    }
  }, []);

  const loadTeam = useCallback(async (d: Dayjs) => {
    setTeamLoading(true);
    try {
      const res: any = await getTeamWorkPlans(d.format('YYYY-MM-DD'));
      setTeamData(res?.data || []);
      setTeamMonthCounts(res?.monthCounts || {});
    } catch {
      // ignore
    } finally {
      setTeamLoading(false);
    }
  }, []);

  useEffect(() => {
    if (open && mode === 'mine') {
      loadDay(selectedDate);
      loadAssigned();
      if (users.length === 0) {
        getUsers({ status: 'active' })
          .then((res: any) => setUsers((res?.data || []).map((u: any) => ({ id: u.id, name: u.name, role: u.role }))))
          .catch(() => {});
      }
      if (selectedDate.year() !== holidayYear) loadHolidays(selectedDate.year());
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  // 登录后检查：今日若无工作计划，弹气泡引导制定（每天只提醒一次，关掉或已开过抽屉则不再弹）
  useEffect(() => {
    const today = dayjs().format('YYYY-MM-DD');
    const dismissKey = `workplan_nudge_dismissed_${today}`;
    if (localStorage.getItem(dismissKey) === '1') return;
    getWorkPlans({ plan_date: today })
      .then((res: any) => {
        if ((res?.data || []).length === 0) setNudgeOpen(true);
      })
      .catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const dismissNudge = () => {
    setNudgeOpen(false);
    localStorage.setItem(`workplan_nudge_dismissed_${dayjs().format('YYYY-MM-DD')}`, '1');
  };

  const openAssign = () => {
    setAssignRoleFilter('');
    setAssignFileList([]);
    assignForm.setFieldsValue({
      user_ids: undefined,
      title: '',
      plan_date: selectedDate,
      quadrant: 2,
      relationType: 'none',
      opportunity_id: undefined,
      customer_id: undefined,
      remark: '',
    });
    setAssignOpen(true);
  };

  const submitAssign = async () => {
    try {
      const v = await assignForm.validateFields();
      setAssignSaving(true);
      const relType = v.relationType;
      const images = assignFileList
        .map((f: any) => f?.response?.data?.path || f?.path || '')
        .filter(Boolean);
      await assignWorkPlan({
        user_ids: v.user_ids,
        title: v.title.trim(),
        plan_date: (v.plan_date as Dayjs).format('YYYY-MM-DD'),
        quadrant: v.quadrant,
        opportunity_id: relType === 'opportunity' ? v.opportunity_id || 0 : 0,
        customer_id: relType === 'customer' ? v.customer_id || 0 : 0,
        remark: (v.remark || '').trim(),
        images,
      });
      message.success(t('workPlan.assign.success'));
      setAssignOpen(false);
      setShowAssigned(true);
      loadAssigned();
      loadDay(selectedDate);
    } catch (e: any) {
      if (e?.errorFields) return;
      message.error(t('workPlan.assign.failed'));
    } finally {
      setAssignSaving(false);
    }
  };

  const openEdit = (p: Plan | null) => {
    setEditing(p);
    form.setFieldsValue({
      title: p?.title || '',
      quadrant: p?.quadrant || 2,
      relationType: p?.opportunity_id ? 'opportunity' : p?.customer_id ? 'customer' : 'none',
      opportunity_id: p?.opportunity_id || undefined,
      customer_id: p?.customer_id || undefined,
      remark: p?.remark || '',
    });
    setEditOpen(true);
  };

  const submitEdit = async () => {
    try {
      const v = await form.validateFields();
      setSaving(true);
      const relType = v.relationType;
      await saveWorkPlan({
        id: editing?.id,
        title: v.title.trim(),
        plan_date: selectedDate.format('YYYY-MM-DD'),
        quadrant: v.quadrant,
        opportunity_id: relType === 'opportunity' ? v.opportunity_id || 0 : 0,
        customer_id: relType === 'customer' ? v.customer_id || 0 : 0,
        remark: (v.remark || '').trim(),
      });
      message.success(t('workPlan.msg.saved'));
      setEditOpen(false);
      loadDay(selectedDate);
    } catch (e: any) {
      if (e?.errorFields) return; // 表单校验
      message.error(t('workPlan.msg.saveFailed'));
    } finally {
      setSaving(false);
    }
  };

  const onToggle = async (p: Plan) => {
    const next = p.status === 'done' ? 'pending' : 'done';
    // 乐观更新
    setPlans((prev) => prev.map((x) => (x.id === p.id ? { ...x, status: next } : x)));
    try {
      await toggleWorkPlanDone(p.id, next);
      loadAssigned();
    } catch {
      loadDay(selectedDate);
    }
  };

  const onDelete = async (p: Plan) => {
    await deleteWorkPlan(p.id);
    message.success(t('workPlan.msg.deleted'));
    loadDay(selectedDate);
  };

  // 番茄钟倒计时
  useEffect(() => {
    if (!pomo || !pomo.running) return;
    const t = setInterval(() => {
      setPomo((prev) => {
        if (!prev || !prev.running) return prev;
        if (prev.left <= 1) {
          return { ...prev, left: 0, running: false };
        }
        return { ...prev, left: prev.left - 1 };
      });
    }, 1000);
    return () => clearInterval(t);
  }, [pomo?.running]);

  // 倒计时归零：记一个番茄并提醒
  useEffect(() => {
    if (!pomo || pomo.running || pomo.left !== 0) return;
    const finishedId = pomo.planId;
    const finishedTitle = pomo.title;
    (async () => {
      try {
        await incrementWorkPlanPomodoro(finishedId);
        setPlans((prev) =>
          prev.map((x) => (x.id === finishedId ? { ...x, pomodoro_count: (x.pomodoro_count || 0) + 1 } : x)),
        );
      } catch {
        // ignore
      }
    })();
    message.success(t('workPlan.pomo.doneMsg', { title: finishedTitle }));
    try {
      if (typeof Notification !== 'undefined') {
        const notifyTitle = t('workPlan.pomo.doneTitle');
        if (Notification.permission === 'granted') {
          new Notification(notifyTitle, { body: finishedTitle });
        } else if (Notification.permission !== 'denied') {
          Notification.requestPermission().then((perm) => {
            if (perm === 'granted') new Notification(notifyTitle, { body: finishedTitle });
          });
        }
      }
    } catch {
      // ignore
    }
    setPomo(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pomo?.left, pomo?.running]);

  const startPomo = (p: Plan) => {
    if (typeof Notification !== 'undefined' && Notification.permission === 'default') {
      Notification.requestPermission().catch(() => {});
    }
    const begin = () =>
      setPomo({ planId: p.id, title: p.title, total: POMODORO_MIN * 60, left: POMODORO_MIN * 60, running: true });
    if (pomo && pomo.planId !== p.id) {
      Modal.confirm({
        title: t('workPlan.pomo.switchTitle'),
        content: t('workPlan.pomo.switchContent', { title: pomo.title }),
        okText: t('workPlan.pomo.switchOk'),
        cancelText: t('workPlan.cancel'),
        zIndex: 9999,
        onOk: begin,
      });
    } else if (pomo && pomo.planId === p.id) {
      // 暂停 / 继续
      setPomo((prev) => (prev ? { ...prev, running: !prev.running } : prev));
    } else {
      begin();
    }
  };

  // 拖拽到目标象限
  const moveToQuadrant = async (p: Plan, q: number) => {
    if (p.quadrant === q) return;
    setPlans((prev) => prev.map((x) => (x.id === p.id ? { ...x, quadrant: q } : x)));
    try {
      await saveWorkPlan({
        id: p.id,
        title: p.title,
        plan_date: p.plan_date,
        quadrant: q,
        opportunity_id: p.opportunity_id || 0,
        customer_id: p.customer_id || 0,
        remark: p.remark || '',
      });
    } catch {
      message.error(t('workPlan.msg.moveFailed'));
      loadDay(selectedDate);
    }
  };

  // 按日期归并节假日：放假(off，区分中/印/两国)与调休补班(work)
  const holidayMap = useMemo(() => {
    const m: Record<string, { cn: boolean; id: boolean; offNames: string[]; workNames: string[] }> = {};
    holidays.forEach((h) => {
      if (!m[h.date]) m[h.date] = { cn: false, id: false, offNames: [], workNames: [] };
      if (h.type === 'workday') {
        if (h.name && !m[h.date].workNames.includes(h.name)) m[h.date].workNames.push(h.name);
      } else {
        if (h.country === 'CN') m[h.date].cn = true;
        else m[h.date].id = true;
        if (h.name && !m[h.date].offNames.includes(h.name)) m[h.date].offNames.push(h.name);
      }
    });
    return m;
  }, [holidays]);

  // 日历单元格：节假日 + 调休补班 + 计划数角标
  const cellRender = (current: Dayjs, info: any) => {
    if (info.type !== 'date') return info.originNode;
    const ds = current.format('YYYY-MM-DD');
    const h = holidayMap[ds];
    const cnt = monthCounts[ds] || 0;
    const hasOff = h && h.offNames.length > 0;
    const offColor = hasOff ? (h.cn && h.id ? '#722ed1' : h.cn ? '#cf1322' : '#1677ff') : '';
    const offFlag = hasOff ? (h.cn && h.id ? '🇨🇳🇮🇩' : h.cn ? '🇨🇳' : '🇮🇩') : '';
    const offName = hasOff ? h.offNames.join(' / ') : '';
    const hasWork = h && !hasOff && h.workNames.length > 0;
    return (
      <div style={{ minHeight: 22 }}>
        {hasOff && (
          <div
            style={{
              fontSize: 11,
              lineHeight: 1.2,
              color: offColor,
              whiteSpace: 'nowrap',
              overflow: 'hidden',
              textOverflow: 'ellipsis',
            }}
            title={offName}
          >
            {offFlag} {offName}
          </div>
        )}
        {hasWork && (
          <div style={{ fontSize: 11, lineHeight: 1.2, color: '#8c8c8c' }} title={t('workPlan.legend.workday')}>
            🇨🇳 {t('workPlan.cell.workdayTag')}
          </div>
        )}
        {cnt > 0 && <Badge color="#0052D9" count={cnt} size="small" style={{ marginTop: 2 }} />}
      </div>
    );
  };

  // 团队看板日历单元格：节假日 + 团队当天「完成/总数」
  const teamCellRender = (current: Dayjs, info: any) => {
    if (info.type !== 'date') return info.originNode;
    const ds = current.format('YYYY-MM-DD');
    const h = holidayMap[ds];
    const hasOff = h && h.offNames.length > 0;
    const offColor = hasOff ? (h.cn && h.id ? '#722ed1' : h.cn ? '#cf1322' : '#1677ff') : '';
    const offFlag = hasOff ? (h.cn && h.id ? '🇨🇳🇮🇩' : h.cn ? '🇨🇳' : '🇮🇩') : '';
    const offName = hasOff ? h.offNames.join(' / ') : '';
    const c = teamMonthCounts[ds];
    return (
      <div style={{ minHeight: 22 }}>
        {hasOff && (
          <div
            style={{
              fontSize: 11,
              lineHeight: 1.2,
              color: offColor,
              whiteSpace: 'nowrap',
              overflow: 'hidden',
              textOverflow: 'ellipsis',
            }}
            title={offName}
          >
            {offFlag} {offName}
          </div>
        )}
        {c && c.total > 0 && (
          <div style={{ marginTop: 2 }}>
            <Tag color={c.done >= c.total ? 'success' : 'processing'} style={{ marginInlineEnd: 0, fontSize: 11, lineHeight: '16px', padding: '0 5px' }}>
              {c.done}/{c.total}
            </Tag>
          </div>
        )}
      </div>
    );
  };

  // 象限只放待办，已完成单独折叠展示
  const plansByQuadrant = useMemo(() => {
    const m: Record<number, Plan[]> = { 1: [], 2: [], 3: [], 4: [] };
    plans.forEach((p) => {
      if (p.status === 'done') return;
      const q = p.quadrant >= 1 && p.quadrant <= 4 ? p.quadrant : 2;
      m[q].push(p);
    });
    return m;
  }, [plans]);

  const donePlans = useMemo(() => plans.filter((p) => p.status === 'done'), [plans]);

  const relationType = Form.useWatch('relationType', form);

  return (
    <>
      <Popover
        open={nudgeOpen}
        placement="bottom"
        trigger={[]}
        onOpenChange={(v) => { if (!v) dismissNudge(); }}
        title={t('workPlan.nudge.title')}
        content={
          <div style={{ maxWidth: 240 }}>
            <div style={{ color: '#666', marginBottom: 10 }}>{t('workPlan.nudge.desc')}</div>
            <Space>
              <Button
                type="primary"
                size="small"
                onClick={() => {
                  dismissNudge();
                  setOpen(true);
                  openEdit(null);
                }}
              >
                {t('workPlan.nudge.cta')}
              </Button>
              <Button size="small" type="text" onClick={dismissNudge}>
                {t('workPlan.nudge.later')}
              </Button>
            </Space>
          </div>
        }
      >
        <Tooltip title={t('workPlan.title')}>
          <span
            style={{ cursor: 'pointer', padding: '0 12px', display: 'inline-flex', alignItems: 'center' }}
            onClick={() => { setNudgeOpen(false); setOpen(true); }}
          >
            <ScheduleOutlined style={{ fontSize: 16 }} />
          </span>
        </Tooltip>
      </Popover>

      <Drawer
        title={t('workPlan.title')}
        width="80%"
        open={open}
        onClose={() => setOpen(false)}
        styles={{ body: { paddingTop: 12 } }}
      >
        {isAdmin && (
          <Segmented
            value={mode}
            onChange={(v) => {
              const m = v as 'mine' | 'team';
              setMode(m);
              if (m === 'team') {
                // 团队看板默认对齐当前在「我的计划」选中的日期，避免切过去是空的
                setTeamDate(selectedDate);
                loadTeam(selectedDate);
                if (selectedDate.year() !== holidayYear) loadHolidays(selectedDate.year());
              }
            }}
            options={[
              { label: t('workPlan.tab.mine'), value: 'mine' },
              { label: t('workPlan.tab.team'), value: 'team' },
            ]}
            style={{ marginBottom: 12 }}
          />
        )}

        {mode === 'mine' ? (
          <div style={{ display: 'flex', gap: 16, alignItems: 'flex-start', flexWrap: 'wrap' }}>
            {/* 左：日历 */}
            <div style={{ flex: '0 1 462px', minWidth: 360 }}>
              <Calendar
                value={selectedDate}
                onSelect={(d) => {
                  setSelectedDate(d);
                  loadDay(d);
                  if (d.year() !== holidayYear) loadHolidays(d.year());
                }}
                onPanelChange={(d) => {
                  setSelectedDate(d);
                  loadDay(d);
                  if (d.year() !== holidayYear) loadHolidays(d.year());
                }}
                cellRender={cellRender}
              />
              <div style={{ marginTop: 4, fontSize: 12, color: '#999' }}>
                <span style={{ color: '#cf1322' }}>● {t('workPlan.legend.cn')}</span>
                {'　'}
                <span style={{ color: '#1677ff' }}>● {t('workPlan.legend.id')}</span>
                {'　'}
                <span style={{ color: '#722ed1' }}>● {t('workPlan.legend.both')}</span>
                {'　'}
                <span style={{ color: '#8c8c8c' }}>{t('workPlan.cell.workdayTag')} {t('workPlan.legend.workday')}</span>
                <div>{t('workPlan.legend.source')}</div>
              </div>
            </div>

            {/* 右：四象限 */}
            <div style={{ flex: '2 1 520px', minWidth: 360 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
                <b>{t('workPlan.dayTitle', { date: selectedDate.format('YYYY-MM-DD') })}</b>
                <Space size={8}>
                  <Button
                    size="small"
                    icon={<CheckCircleOutlined />}
                    type={showDone ? 'primary' : 'default'}
                    onClick={() => setShowDone((v) => !v)}
                    style={{ height: 43 }}
                  >
                    {t('workPlan.done', { count: donePlans.length })}
                  </Button>
                  <Button size="small" icon={<UserAddOutlined />} onClick={openAssign} style={{ height: 43 }}>
                    {t('workPlan.assign.btn')}
                  </Button>
                  <Button type="primary" size="small" icon={<PlusOutlined />} onClick={() => openEdit(null)} style={{ height: 43 }}>
                    {t('workPlan.add')}
                  </Button>
                </Space>
              </div>
              {pomo && (
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: 16,
                    padding: '12px 16px',
                    marginBottom: 10,
                    background: 'linear-gradient(135deg, #fff7e6 0%, #fff2e8 100%)',
                    border: '1px solid #ffbb96',
                    borderRadius: 10,
                  }}
                >
                  <PomodoroRing total={pomo.total} left={pomo.left} running={pomo.running} />
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ fontSize: 12, color: '#999', marginBottom: 4 }}>{t('workPlan.pomo.focusing')}</div>
                    <div
                      style={{
                        fontSize: 16,
                        fontWeight: 600,
                        wordBreak: 'break-word',
                        marginBottom: 12,
                      }}
                    >
                      {pomo.title}
                    </div>
                    <Space>
                      <Button
                        type="primary"
                        onClick={() => setPomo((prev) => (prev ? { ...prev, running: !prev.running } : prev))}
                      >
                        {t(pomo.running ? 'workPlan.pomo.pause' : 'workPlan.pomo.resume')}
                      </Button>
                      <Button danger onClick={() => setPomo(null)}>
                        {t('workPlan.pomo.stop')}
                      </Button>
                    </Space>
                  </div>
                </div>
              )}
              <Spin spinning={loading}>
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
                  {QUADRANTS.map((q) => (
                    <Card
                      key={q.key}
                      size="small"
                      title={<span style={{ color: q.color, fontSize: 13 }}>{t(`workPlan.quadrant.${q.key}`)}</span>}
                      onDragOver={(e) => {
                        e.preventDefault();
                        if (dragOverQ !== q.key) setDragOverQ(q.key);
                      }}
                      onDragLeave={() => setDragOverQ((prev) => (prev === q.key ? null : prev))}
                      onDrop={() => {
                        const p = plans.find((x) => x.id === dragId);
                        if (p) moveToQuadrant(p, q.key);
                        setDragId(null);
                        setDragOverQ(null);
                      }}
                      styles={{
                        header: { background: q.bg, borderBottom: `1px solid ${q.border}`, minHeight: 32 },
                        body: { padding: '4px 10px', minHeight: 60 },
                      }}
                      style={{
                        borderColor: dragOverQ === q.key ? q.color : q.border,
                        boxShadow: dragOverQ === q.key ? `0 0 0 2px ${q.border}` : undefined,
                      }}
                    >
                      {plansByQuadrant[q.key].length === 0 ? (
                        <div style={{ color: '#ccc', fontSize: 12, padding: '8px 0' }}>
                          {t(dragOverQ === q.key ? 'workPlan.dropHere' : 'workPlan.empty')}
                        </div>
                      ) : (
                        plansByQuadrant[q.key].map((p) => (
                          <PlanItem
                            key={p.id}
                            plan={p}
                            pomoActive={pomo?.planId === p.id}
                            onToggle={onToggle}
                            onEdit={openEdit}
                            onDelete={onDelete}
                            onStartPomo={startPomo}
                            onDragStart={(pp) => setDragId(pp.id)}
                            onDragEnd={() => {
                              setDragId(null);
                              setDragOverQ(null);
                            }}
                          />
                        ))
                      )}
                    </Card>
                  ))}
                </div>
              </Spin>

              {/* 已完成区（折叠） */}
              {showDone && (
                <Card
                  size="small"
                  style={{ marginTop: 12 }}
                  title={<span style={{ color: '#52c41a', fontSize: 13 }}>✓ {t('workPlan.doneSection', { count: donePlans.length })}</span>}
                  styles={{ body: { padding: '4px 10px', minHeight: 40 } }}
                >
                  {donePlans.length === 0 ? (
                    <div style={{ color: '#ccc', fontSize: 12, padding: '8px 0' }}>{t('workPlan.noneDone')}</div>
                  ) : (
                    donePlans.map((p) => (
                      <PlanItem
                        key={p.id}
                        plan={p}
                        pomoActive={pomo?.planId === p.id}
                        onToggle={onToggle}
                        onEdit={openEdit}
                        onDelete={onDelete}
                        onStartPomo={startPomo}
                      />
                    ))
                  )}
                </Card>
              )}

              {/* 我分配出去的待办（折叠） */}
              <Card
                size="small"
                style={{ marginTop: 12 }}
                title={
                  <span
                    style={{ color: '#1677ff', fontSize: 13, cursor: 'pointer' }}
                    onClick={() => setShowAssigned((v) => !v)}
                  >
                    {showAssigned ? '▾' : '▸'} {t('workPlan.assign.section', { count: assignedList.length })}
                  </span>
                }
                styles={{ body: { padding: showAssigned ? '4px 10px' : 0, minHeight: showAssigned ? 40 : 0 } }}
              >
                {showAssigned &&
                  (assignedList.length === 0 ? (
                    <div style={{ color: '#ccc', fontSize: 12, padding: '8px 0' }}>{t('workPlan.assign.none')}</div>
                  ) : (
                    assignedList.map((a) => {
                      const done = a.status === 'done';
                      const opp = a.opportunity_id
                        ? [groupLabel(a.opportunity_group_name, a.opportunity_customer_name || ''), a.opportunity_name]
                            .filter(Boolean)
                            .join(' · ')
                        : '';
                      const cus = a.customer_id ? groupLabel(a.customer_group_name, a.customer_name) : '';
                      return (
                        <div
                          key={a.id}
                          style={{ padding: '4px 0', borderBottom: '1px dashed #f0f0f0', fontSize: 13 }}
                        >
                          <Space size={6} wrap>
                            <Tag color={done ? 'success' : 'default'}>
                              {done ? t('workPlan.assign.statusDone') : t('workPlan.assign.statusPending')}
                            </Tag>
                            <span style={{ color: '#1677ff' }}>
                              → {a.assignee_name}
                              {a.assignee_role ? `（${roleLabel(a.assignee_role)}）` : ''}
                            </span>
                            <span style={{ textDecoration: done ? 'line-through' : 'none', color: done ? '#999' : 'inherit' }}>
                              {a.title}
                            </span>
                            <span style={{ color: '#999', fontSize: 12 }}>{a.plan_date}</span>
                            {opp ? <Tag color="blue">{t('workPlan.tag.opportunity', { label: opp })}</Tag> : null}
                            {cus ? <Tag color="green">{t('workPlan.tag.customer', { label: cus })}</Tag> : null}
                          </Space>
                          {parseImageUrls(a.images).length > 0 ? (
                            <div style={{ marginTop: 4 }}>
                              <Image.PreviewGroup>
                                {parseImageUrls(a.images).map((u, i) => (
                                  <Image
                                    key={i}
                                    src={u}
                                    width={40}
                                    height={40}
                                    style={{ objectFit: 'cover', borderRadius: 4, marginInlineEnd: 6 }}
                                  />
                                ))}
                              </Image.PreviewGroup>
                            </div>
                          ) : null}
                        </div>
                      );
                    })
                  ))}
              </Card>
            </div>
          </div>
        ) : (
          // 团队看板（仅 admin）：左侧日历总览 + 右侧选中日的每人详情
          <div style={{ display: 'flex', gap: 16, alignItems: 'flex-start', flexWrap: 'wrap' }}>
            {/* 左：团队日历总览 */}
            <div style={{ flex: '0 1 462px', minWidth: 360 }}>
              <Calendar
                value={teamDate}
                onSelect={(d) => {
                  setTeamDate(d);
                  loadTeam(d);
                  if (d.year() !== holidayYear) loadHolidays(d.year());
                }}
                onPanelChange={(d) => {
                  setTeamDate(d);
                  loadTeam(d);
                  if (d.year() !== holidayYear) loadHolidays(d.year());
                }}
                cellRender={teamCellRender}
              />
              <div style={{ marginTop: 4, fontSize: 12, color: '#999' }}>
                {t('workPlan.team.cellHint')}
              </div>
            </div>

            {/* 右：选中日每人详情 */}
            <div style={{ flex: '2 1 520px', minWidth: 360 }}>
              <div style={{ marginBottom: 8, display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                <b>{t('workPlan.team.title', { date: teamDate.format('YYYY-MM-DD') })}</b>
                <Select
                  mode="multiple"
                  allowClear
                  size="small"
                  maxTagCount="responsive"
                  style={{ width: 180, marginLeft: 'auto' }}
                  placeholder={t('workPlan.team.roleFilter')}
                  value={teamRoleFilter}
                  onChange={setTeamRoleFilter}
                  options={Array.from(new Set(teamData.map((g) => g.user_role))).map((r) => ({
                    value: r,
                    label: roleLabel(r),
                  }))}
                />
              </div>
              <Spin spinning={teamLoading}>
              {(() => {
                const shownTeam = teamRoleFilter.length
                  ? teamData.filter((g) => teamRoleFilter.includes(g.user_role))
                  : teamData;
                return shownTeam.length === 0 ? (
                <Empty description={t('workPlan.team.empty')} />
              ) : (
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(300px, 1fr))', gap: 12 }}>
                  {shownTeam.map((g) => {
                    const byQ: Record<number, Plan[]> = { 1: [], 2: [], 3: [], 4: [] };
                    g.plans.forEach((p) => byQ[p.quadrant >= 1 && p.quadrant <= 4 ? p.quadrant : 2].push(p));
                    const doneCnt = g.plans.filter((p) => p.status === 'done').length;
                    return (
                      <Card
                        key={g.user_id}
                        size="small"
                        title={
                          <span>
                            {g.user_name}
                            <Tag style={{ marginLeft: 6 }}>{roleLabel(g.user_role)}</Tag>
                          </span>
                        }
                        extra={
                          <span style={{ fontSize: 12, color: '#999' }}>
                            {t('workPlan.team.doneOfTotal', { done: doneCnt, total: g.plans.length })}
                          </span>
                        }
                      >
                        {QUADRANTS.map((q) =>
                          byQ[q.key].length === 0 ? null : (
                            <div key={q.key} style={{ marginBottom: 6 }}>
                              <div style={{ fontSize: 12, color: q.color, marginBottom: 2 }}>{t(`workPlan.quadrant.${q.key}`)}</div>
                              {byQ[q.key].map((p) => (
                                <PlanItem key={p.id} plan={p} readOnly />
                              ))}
                            </div>
                          ),
                        )}
                      </Card>
                    );
                  })}
                </div>
              );
              })()}
              </Spin>
            </div>
          </div>
        )}
      </Drawer>

      {/* 新增/编辑 弹窗（Drawer 内 Modal 必须 zIndex 9999） */}
      <Modal
        title={editing ? t('workPlan.edit.title') : t('workPlan.edit.titleNew')}
        open={editOpen}
        onOk={submitEdit}
        confirmLoading={saving}
        onCancel={() => setEditOpen(false)}
        zIndex={9999}
        okText={t('workPlan.save')}
        cancelText={t('workPlan.cancel')}
        destroyOnClose
      >
        <Form form={form} layout="vertical">
          <Form.Item label={t('workPlan.field.content')} name="title" rules={[{ required: true, message: t('workPlan.field.contentRequired') }]}>
            <Input.TextArea rows={2} placeholder={t('workPlan.field.contentPlaceholder')} maxLength={200} />
          </Form.Item>
          <Form.Item label={t('workPlan.field.priority')} name="quadrant" rules={[{ required: true }]}>
            <Select
              options={QUADRANTS.map((q) => ({ value: q.key, label: t(`workPlan.quadrant.${q.key}`) }))}
            />
          </Form.Item>
          <Form.Item label={t('workPlan.field.relation')} name="relationType" initialValue="none">
            <Segmented
              options={[
                { label: t('workPlan.relation.none'), value: 'none' },
                { label: t('workPlan.relation.opportunity'), value: 'opportunity' },
                { label: t('workPlan.relation.customer'), value: 'customer' },
              ]}
            />
          </Form.Item>
          {relationType === 'opportunity' && (
            <Form.Item label={t('workPlan.field.selectOpportunity')} name="opportunity_id">
              <RelationSelect
                kind="opportunity"
                initialLabel={(() => {
                  if (!editing?.opportunity_id) return undefined;
                  const head = groupLabel(editing.opportunity_group_name, editing.opportunity_customer_name || '');
                  return [head, editing.opportunity_name].filter(Boolean).join(' · ') || editing.opportunity_name;
                })()}
                value={form.getFieldValue('opportunity_id')}
                onChange={(id) => form.setFieldValue('opportunity_id', id)}
              />
            </Form.Item>
          )}
          {relationType === 'customer' && (
            <Form.Item label={t('workPlan.field.selectCustomer')} name="customer_id">
              <RelationSelect
                kind="customer"
                initialLabel={(() => {
                  if (!editing?.customer_id) return undefined;
                  return groupLabel(editing.customer_group_name, editing.customer_name) || editing.customer_name;
                })()}
                value={form.getFieldValue('customer_id')}
                onChange={(id) => form.setFieldValue('customer_id', id)}
              />
            </Form.Item>
          )}
          <Form.Item label={t('workPlan.field.remark')} name="remark">
            <Input.TextArea rows={2} placeholder={t('workPlan.field.remarkPlaceholder')} maxLength={500} />
          </Form.Item>
        </Form>
      </Modal>

      {/* 新增待办（委派给他人） */}
      <Modal
        title={t('workPlan.assign.title')}
        open={assignOpen}
        onOk={submitAssign}
        confirmLoading={assignSaving}
        onCancel={() => setAssignOpen(false)}
        zIndex={9999}
        okText={t('workPlan.assign.ok')}
        cancelText={t('workPlan.cancel')}
        destroyOnClose
      >
        <Form form={assignForm} layout="vertical">
          <Form.Item label={t('workPlan.assign.roleFilter')}>
            <Select
              allowClear
              placeholder={t('workPlan.assign.roleFilterPh')}
              value={assignRoleFilter || undefined}
              onChange={(v) => {
                setAssignRoleFilter(v || '');
                assignForm.setFieldValue('user_ids', undefined);
              }}
              options={Array.from(new Set(users.map((u) => u.role))).map((r) => ({ value: r, label: roleLabel(r) }))}
            />
          </Form.Item>
          <Form.Item label={t('workPlan.assign.assignee')} name="user_ids" rules={[{ required: true, message: t('workPlan.assign.assigneeRequired') }]}>
            <Select
              mode="multiple"
              showSearch
              optionFilterProp="label"
              placeholder={t('workPlan.assign.assigneePh')}
              options={users
                .filter((u) => !assignRoleFilter || u.role === assignRoleFilter)
                .map((u) => ({ value: u.id, label: `${u.name}（${roleLabel(u.role)}）` }))}
            />
          </Form.Item>
          <Form.Item label={t('workPlan.assign.contentLabel')} name="title" rules={[{ required: true, message: t('workPlan.assign.contentRequired') }]}>
            <Input.TextArea rows={2} placeholder={t('workPlan.assign.contentPlaceholder')} maxLength={200} />
          </Form.Item>
          <Form.Item label={t('workPlan.assign.images')}>
            <Upload
              name="file"
              action={`${API_BASE_URL}?action=uploadQrCode`}
              listType="picture-card"
              accept="image/*"
              multiple
              headers={{ Authorization: `Bearer ${localStorage.getItem('token') || ''}` }}
              fileList={assignFileList}
              onChange={(info) => {
                setAssignFileList(info.fileList);
                if (info.file.status === 'error') message.error(t('workPlan.assign.imageFailed'));
              }}
            >
              {assignFileList.length >= 6 ? null : (
                <div>
                  <UploadOutlined />
                  <div style={{ marginTop: 6 }}>{t('workPlan.assign.imageUpload')}</div>
                </div>
              )}
            </Upload>
          </Form.Item>
          <Form.Item label={t('workPlan.assign.dueDate')} name="plan_date" rules={[{ required: true, message: t('workPlan.assign.dueDateRequired') }]}>
            <DatePicker style={{ width: '100%' }} />
          </Form.Item>
          <Form.Item label={t('workPlan.field.priority')} name="quadrant" rules={[{ required: true }]}>
            <Select options={QUADRANTS.map((q) => ({ value: q.key, label: t(`workPlan.quadrant.${q.key}`) }))} />
          </Form.Item>
          <Form.Item label={t('workPlan.field.relation')} name="relationType" initialValue="none">
            <Segmented
              options={[
                { label: t('workPlan.relation.none'), value: 'none' },
                { label: t('workPlan.relation.opportunity'), value: 'opportunity' },
                { label: t('workPlan.relation.customer'), value: 'customer' },
              ]}
            />
          </Form.Item>
          {assignRelationType === 'opportunity' && (
            <Form.Item label={t('workPlan.field.selectOpportunity')} name="opportunity_id">
              <RelationSelect
                kind="opportunity"
                value={assignForm.getFieldValue('opportunity_id')}
                onChange={(id) => assignForm.setFieldValue('opportunity_id', id)}
              />
            </Form.Item>
          )}
          {assignRelationType === 'customer' && (
            <Form.Item label={t('workPlan.field.selectCustomer')} name="customer_id">
              <RelationSelect
                kind="customer"
                value={assignForm.getFieldValue('customer_id')}
                onChange={(id) => assignForm.setFieldValue('customer_id', id)}
              />
            </Form.Item>
          )}
          <Form.Item label={t('workPlan.field.remark')} name="remark">
            <Input.TextArea rows={2} placeholder={t('workPlan.field.remarkPlaceholder')} maxLength={500} />
          </Form.Item>
        </Form>
      </Modal>
    </>
  );
};

export default WorkPlanButton;
