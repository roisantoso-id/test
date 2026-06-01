import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Badge,
  Button,
  Calendar,
  Card,
  Checkbox,
  Drawer,
  Empty,
  Form,
  Input,
  Modal,
  Popconfirm,
  Segmented,
  Select,
  Space,
  Spin,
  Tag,
  Tooltip,
  message,
} from 'antd';
import {
  CheckCircleOutlined,
  DeleteOutlined,
  EditOutlined,
  PlusOutlined,
  ScheduleOutlined,
} from '@ant-design/icons';
import dayjs, { Dayjs } from 'dayjs';
import { useModel } from '@umijs/max';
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
};

const POMODORO_MIN = 25;

// 关联标签格式：[群名] 公司名（如 [斑兔企服20053] 大斌新型建材）
function groupLabel(bracket?: string, name?: string): string {
  const g = bracket ? `[${bracket}] ` : '';
  const n = name || '';
  return (g + n).trim();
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
          {running ? '专注中 🍅' : '已暂停'}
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

const QUADRANTS = [
  { key: 1, label: '重要 · 紧急', color: '#cf1322', bg: '#fff1f0', border: '#ffccc7' },
  { key: 2, label: '重要 · 不紧急', color: '#d46b08', bg: '#fff7e6', border: '#ffd591' },
  { key: 3, label: '不重要 · 紧急', color: '#0958d9', bg: '#e6f4ff', border: '#91caff' },
  { key: 4, label: '不重要 · 不紧急', color: '#389e0d', bg: '#f6ffed', border: '#b7eb8f' },
];

const ROLE_LABELS: Record<string, string> = {
  admin: '管理员',
  sales_manager: '销售经理',
  sales: '销售',
  dispatcher: '中台负责人',
  visa_team: '签证组',
  legal_team: '法务组',
  tax_team: '财税组',
  finance_team: '财务组',
};

// 关联商机/客户的异步搜索下拉
const RelationSelect: React.FC<{
  kind: 'opportunity' | 'customer';
  value?: number;
  initialLabel?: string;
  onChange?: (id: number, label: string) => void;
}> = ({ kind, value, initialLabel, onChange }) => {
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
              // [群名] 公司名（取关联客户的群名 + 公司全名）
              const company = it.customer_full_name || it.customer_name || it.name;
              label = groupLabel(it.customer_group_name, company) || it.name;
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
      placeholder={kind === 'opportunity' ? '搜索商机名称 / 群编号' : '搜索客户名称 / 群编号'}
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
  const done = plan.status === 'done';
  const oppGroup = groupLabel(plan.opportunity_group_name, plan.opportunity_customer_name || plan.opportunity_name);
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
          title={done ? '取消「已完成」标记？' : '确认标记为已完成？'}
          okText="确定"
          cancelText="取消"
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
          {plan.opportunity_id ? (
            <Tag color="blue" style={{ marginInlineEnd: 4 }}>
              商机：{oppGroup || plan.opportunity_name || `#${plan.opportunity_id}`}
            </Tag>
          ) : null}
          {plan.customer_id ? (
            <Tag color="green" style={{ marginInlineEnd: 4 }}>
              客户：{cusGroup || `#${plan.customer_id}`}
            </Tag>
          ) : null}
        </div>
        {plan.remark ? (
          <div style={{ fontSize: 12, color: '#999', marginTop: 2 }}>{plan.remark}</div>
        ) : null}
      </div>
      {!readOnly && (
        <Space size={2}>
          <Tooltip title={pomoActive ? '正在专注此任务' : '开始番茄钟（25 分钟专注）'}>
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
          <Popconfirm title="删除这条计划？" onConfirm={() => onDelete?.(plan)} okText="删除" cancelText="取消">
            <Button type="text" size="small" danger icon={<DeleteOutlined />} />
          </Popconfirm>
        </Space>
      )}
    </div>
  );
};

const WorkPlanButton: React.FC = () => {
  const { initialState } = useModel('@@initialState');
  const role = (initialState?.currentUser as any)?.role || '';
  const isAdmin = role === 'admin';

  const [open, setOpen] = useState(false);
  const [mode, setMode] = useState<'mine' | 'team'>('mine');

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

  // 番茄钟
  const [pomo, setPomo] = useState<{ planId: number; title: string; total: number; left: number; running: boolean } | null>(null);
  // 拖拽改象限
  const [dragId, setDragId] = useState<number | null>(null);
  const [dragOverQ, setDragOverQ] = useState<number | null>(null);
  // 已完成区是否展开
  const [showDone, setShowDone] = useState(false);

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
      if (selectedDate.year() !== holidayYear) loadHolidays(selectedDate.year());
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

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
      message.success('已保存');
      setEditOpen(false);
      loadDay(selectedDate);
    } catch (e: any) {
      if (e?.errorFields) return; // 表单校验
      message.error('保存失败');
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
    } catch {
      loadDay(selectedDate);
    }
  };

  const onDelete = async (p: Plan) => {
    await deleteWorkPlan(p.id);
    message.success('已删除');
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
    message.success(`🍅 番茄钟完成：${finishedTitle}，休息一下吧`);
    try {
      if (typeof Notification !== 'undefined') {
        if (Notification.permission === 'granted') {
          new Notification('🍅 番茄钟完成', { body: finishedTitle });
        } else if (Notification.permission !== 'denied') {
          Notification.requestPermission().then((perm) => {
            if (perm === 'granted') new Notification('🍅 番茄钟完成', { body: finishedTitle });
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
        title: '切换专注任务？',
        content: `当前正在专注「${pomo.title}」，切换后本次计时将作废。`,
        okText: '切换',
        cancelText: '取消',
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
      message.error('调整失败');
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
          <div style={{ fontSize: 11, lineHeight: 1.2, color: '#8c8c8c' }} title="调休补班（上班）">
            🇨🇳 班·补班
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
      <Tooltip title="工作计划">
        <span
          style={{ cursor: 'pointer', padding: '0 12px', display: 'inline-flex', alignItems: 'center' }}
          onClick={() => setOpen(true)}
        >
          <ScheduleOutlined style={{ fontSize: 16 }} />
        </span>
      </Tooltip>

      <Drawer
        title="工作计划"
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
              { label: '我的计划', value: 'mine' },
              { label: '团队看板', value: 'team' },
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
                <span style={{ color: '#cf1322' }}>● 中国</span>
                {'　'}
                <span style={{ color: '#1677ff' }}>● 印尼</span>
                {'　'}
                <span style={{ color: '#722ed1' }}>● 两国同日</span>
                {'　'}
                <span style={{ color: '#8c8c8c' }}>班 中国调休补班</span>
                <div>数据来自公开源（中国含调休补班）；印尼伊斯兰节日以政府公告为准</div>
              </div>
            </div>

            {/* 右：四象限 */}
            <div style={{ flex: '2 1 520px', minWidth: 360 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
                <b>{selectedDate.format('YYYY年MM月DD日')} 的工作计划</b>
                <Space size={8}>
                  <Button
                    size="small"
                    icon={<CheckCircleOutlined />}
                    type={showDone ? 'primary' : 'default'}
                    onClick={() => setShowDone((v) => !v)}
                  >
                    已完成 {donePlans.length}
                  </Button>
                  <Button type="primary" size="small" icon={<PlusOutlined />} onClick={() => openEdit(null)}>
                    新增计划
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
                    <div style={{ fontSize: 12, color: '#999', marginBottom: 4 }}>正在专注</div>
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
                        {pomo.running ? '暂停' : '继续'}
                      </Button>
                      <Button danger onClick={() => setPomo(null)}>
                        结束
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
                      title={<span style={{ color: q.color, fontSize: 13 }}>{q.label}</span>}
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
                          {dragOverQ === q.key ? '放到这里' : '暂无'}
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
                  title={<span style={{ color: '#52c41a', fontSize: 13 }}>✓ 已完成（{donePlans.length}）</span>}
                  styles={{ body: { padding: '4px 10px', minHeight: 40 } }}
                >
                  {donePlans.length === 0 ? (
                    <div style={{ color: '#ccc', fontSize: 12, padding: '8px 0' }}>当天还没有完成的计划</div>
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
                数字为当天团队计划「完成 / 总数」，点某天查看每人明细
              </div>
            </div>

            {/* 右：选中日每人详情 */}
            <div style={{ flex: '2 1 520px', minWidth: 360 }}>
              <div style={{ marginBottom: 8 }}>
                <b>{teamDate.format('YYYY年MM月DD日')} 团队工作计划</b>
              </div>
              <Spin spinning={teamLoading}>
              {teamData.length === 0 ? (
                <Empty description="当天暂无成员填写工作计划" />
              ) : (
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(300px, 1fr))', gap: 12 }}>
                  {teamData.map((g) => {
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
                            <Tag style={{ marginLeft: 6 }}>{ROLE_LABELS[g.user_role] || g.user_role}</Tag>
                          </span>
                        }
                        extra={
                          <span style={{ fontSize: 12, color: '#999' }}>
                            {doneCnt}/{g.plans.length} 完成
                          </span>
                        }
                      >
                        {QUADRANTS.map((q) =>
                          byQ[q.key].length === 0 ? null : (
                            <div key={q.key} style={{ marginBottom: 6 }}>
                              <div style={{ fontSize: 12, color: q.color, marginBottom: 2 }}>{q.label}</div>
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
              )}
              </Spin>
            </div>
          </div>
        )}
      </Drawer>

      {/* 新增/编辑 弹窗（Drawer 内 Modal 必须 zIndex 9999） */}
      <Modal
        title={editing ? '编辑工作计划' : '新增工作计划'}
        open={editOpen}
        onOk={submitEdit}
        confirmLoading={saving}
        onCancel={() => setEditOpen(false)}
        zIndex={9999}
        okText="保存"
        cancelText="取消"
        destroyOnClose
      >
        <Form form={form} layout="vertical">
          <Form.Item label="计划内容" name="title" rules={[{ required: true, message: '请填写计划内容' }]}>
            <Input.TextArea rows={2} placeholder="例如：跟进 XX 客户报价" maxLength={200} />
          </Form.Item>
          <Form.Item label="优先级（四象限）" name="quadrant" rules={[{ required: true }]}>
            <Select
              options={QUADRANTS.map((q) => ({ value: q.key, label: q.label }))}
            />
          </Form.Item>
          <Form.Item label="关联" name="relationType" initialValue="none">
            <Segmented
              options={[
                { label: '不关联', value: 'none' },
                { label: '关联商机', value: 'opportunity' },
                { label: '关联客户', value: 'customer' },
              ]}
            />
          </Form.Item>
          {relationType === 'opportunity' && (
            <Form.Item label="选择商机" name="opportunity_id">
              <RelationSelect
                kind="opportunity"
                initialLabel={(() => {
                  if (!editing?.opportunity_id) return undefined;
                  const company = editing.opportunity_customer_name || editing.opportunity_name;
                  return groupLabel(editing.opportunity_group_name, company) || editing.opportunity_name;
                })()}
                value={form.getFieldValue('opportunity_id')}
                onChange={(id) => form.setFieldValue('opportunity_id', id)}
              />
            </Form.Item>
          )}
          {relationType === 'customer' && (
            <Form.Item label="选择客户" name="customer_id">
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
          <Form.Item label="备注" name="remark">
            <Input.TextArea rows={2} placeholder="可选" maxLength={500} />
          </Form.Item>
        </Form>
      </Modal>
    </>
  );
};

export default WorkPlanButton;
