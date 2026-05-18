import {
  getMyDeliveryTasks,
  getDeliveryTaskDetail,
  startDeliveryTask,
  updateDeliveryStep,
  completeDeliveryTask,
  rejectDeliveryTask,
  deleteDeliveryFile,
  submitDailyReport,
  deleteDailyReport,
  getProductVendors,
  getTaskCosts,
  submitTaskCosts,
} from '@/services/api';
import { useModel, useIntl } from '@umijs/max';
import { API_BASE_URL } from '@/services/config';
import { generateVendorPortal, getVendorPortal, updateVendorInstructions, listVendorUploads, approveVendorUpload, rejectVendorUpload, updateApplicants, deleteApplicantFile, saveOpportunityDocument, syncApplicantsFromPassports, translateBatch, getCustomers } from '@/services/api';
import { isItkDocument, validateItkFile } from '@/components/ItkValidator';
import SchemaTaskView from '@/components/SchemaRenderer/SchemaTaskView';
import { intlLocaleToLang } from '@/components/SchemaRenderer';
import DocChangeLog from '@/components/DocChangeLog';
import {
  Card,
  Tag,
  Badge,
  Space,
  Button,
  Drawer,
  Steps,
  Input,
  Upload,
  List,
  Modal,
  message,
  Empty,
  Descriptions,
  Typography,
  Segmented,
  Tooltip,
  Popconfirm,
  Row,
  Col,
  Avatar,
  Statistic,
  Timeline,
  Progress,
  Alert,
  Divider,
} from 'antd';
import {
  UploadOutlined,
  ReloadOutlined,
  CheckCircleOutlined,
  RollbackOutlined,
  FileOutlined,
  DeleteOutlined,
  PlusOutlined,
  DollarOutlined,
  InfoCircleOutlined,
} from '@ant-design/icons';
import { InputNumber, Select, Checkbox, Table } from 'antd';
import React, { useEffect, useMemo, useState } from 'react';

const STATUS: Record<string, { labelKey: string; badge: any; color: string }> = {
  awaiting_assignment: { labelKey: 'deliveryExec.status.awaitingAssignment', badge: 'default', color: 'default' },
  assigned: { labelKey: 'deliveryExec.status.assigned', badge: 'processing', color: 'blue' },
  in_progress: { labelKey: 'deliveryExec.status.inProgress', badge: 'warning', color: 'orange' },
  completed: { labelKey: 'deliveryExec.status.completed', badge: 'success', color: 'green' },
};

const STEP_STATUS: Record<string, { labelKey: string; color: string }> = {
  pending: { labelKey: 'deliveryExec.step.pending', color: 'default' },
  doing: { labelKey: 'deliveryExec.step.doing', color: 'processing' },
  done: { labelKey: 'deliveryExec.step.done', color: 'success' },
  blocked: { labelKey: 'deliveryExec.step.blocked', color: 'error' },
};

const PRIORITY: Record<string, { labelKey: string; color: string }> = {
  normal: { labelKey: 'deliveryExec.priority.normal', color: 'default' },
  urgent: { labelKey: 'deliveryExec.priority.urgent', color: 'red' },
  critical: { labelKey: 'deliveryExec.priority.critical', color: 'volcano' },
};

// 共享：把 DB 存的中文动态翻译到当前 locale，结果会话内缓存
function useZhTranslate(texts: string[]): (s: string) => string {
  const intl = useIntl();
  const [cache, setCache] = useState<Record<string, string>>({});

  useEffect(() => {
    if (intl.locale === 'zh-CN') return;
    const target = intl.locale === 'id-ID' ? 'id' : 'en';
    const need = new Set<string>();
    texts.forEach((t) => {
      if (t && /[一-龥]/.test(t) && !cache[t]) need.add(t);
    });
    if (need.size === 0) return;
    const arr = Array.from(need);
    translateBatch(target as 'en' | 'id', arr).then((r: any) => {
      if (!r || !r.success) return;
      const map = (r.data && typeof r.data === 'object') ? r.data : {};
      const out: Record<string, string> = {};
      arr.forEach((src) => {
        const tgt = String(map[src] ?? '').trim();
        if (tgt && tgt !== src) out[src] = tgt;
      });
      if (Object.keys(out).length > 0) {
        setCache((prev) => ({ ...prev, ...out }));
      }
    }).catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [intl.locale, texts.join('|')]);

  return (s: string) => {
    if (!s) return s;
    if (intl.locale === 'zh-CN') return s;
    if (!/[一-龥]/.test(s)) return s;
    return cache[s] || s;
  };
}

// 按当前 locale 渲染服务名：
//   id-ID → product_name_id + 申请人后缀（如 " · #2 王智立 / WANG ZHILI"）
//   en-US → product_name_en + 后缀
//   zh-CN / 默认 → 直接 service_name（已含中文 base + 后缀）
function localizeServiceName(t: any, locale: string): string {
  const raw = String(t?.service_name || '');
  if (!raw) return '';
  // 兼容三种后缀：" · 申请人#N"、" · #N 姓名"（旧）、" · 姓名(拼音)#N" / " · 姓名#N"
  const m = raw.match(/^(.*?)(\s*·\s*[^·]*#\d+.*)$/u);
  let suffix = m ? m[2] : '';
  const isId = locale === 'id-ID';
  const isEn = locale === 'en-US';
  // 把后缀里 DB 存的"申请人"翻译成当前语言（这是 DB 里少数中文字面量之一）
  if (suffix && (isId || isEn)) {
    suffix = suffix.replace(/申请人/g, isId ? 'Pemohon' : 'Applicant');
  }
  const localBase = isId ? (t?.product_name_id || '')
    : isEn ? (t?.product_name_en || '')
    : '';
  if (!localBase) return (m ? m[1] : raw) + suffix;
  return localBase + suffix;
}

const DeliveryExec: React.FC = () => {
  const intl = useIntl();
  const { initialState } = useModel('@@initialState');
  const token = (initialState as any)?.currentUser?.token || localStorage.getItem('token') || '';

  const [filter, setFilter] = useState<string>('');
  const [categoryFilter, setCategoryFilter] = useState<string>('');
  const [customerFilter, setCustomerFilter] = useState<number | null>(null);
  const [applicantFilter, setApplicantFilter] = useState<string>('');
  const [assigneeFilter, setAssigneeFilter] = useState<number | null>(null);
  const [customerOptions, setCustomerOptions] = useState<{ label: string; value: number }[]>([]);
  const [scope, setScope] = useState<'mine' | 'team'>('mine');
  const [tasks, setTasks] = useState<any[]>([]);
  const [loading, setLoading] = useState(false);
  const [detail, setDetail] = useState<any>(null);
  const [drawerOpen, setDrawerOpen] = useState(false);

  const currentUserRole: string = (initialState as any)?.currentUser?.role || '';
  const currentUserId: number = Number((initialState as any)?.currentUser?.id || 0);
  // 仅执行组成员可看到「本组任务」切换
  const canViewTeamScope = ['visa_team', 'legal_team', 'tax_team', 'finance_team'].includes(currentUserRole);

  const load = async () => {
    setLoading(true);
    try {
      const params: any = {};
      if (filter) params.status = filter;
      if (canViewTeamScope) params.scope = scope;
      const res: any = await getMyDeliveryTasks(params);
      setTasks(res.data || []);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, [filter, scope]);

  useEffect(() => {
    getCustomers({ pageSize: 2000 }).then((res: any) => {
      const opts = (res?.data || []).map((c: any) => {
        const gid = c.group_id ? `[${c.group_id}] ` : '';
        const short = c.short_name || '';
        const name = c.name || '';
        const group = c.group_name || '';
        const display = group || short || name;
        const aliases = [short, name, group].filter((x) => x && x !== display).join(' ');
        return {
          label: `${gid}${display}${aliases ? ' ' + aliases : ''}`,
          value: c.id,
        };
      });
      setCustomerOptions(opts);
    }).catch(() => setCustomerOptions([]));
  }, []);

  // 支持 /delivery-exec?taskId=N 深链直接打开任务详情（admin/dispatcher 从中控跳转场景）
  useEffect(() => {
    const qs = new URLSearchParams(window.location.search);
    const tid = parseInt(qs.get('taskId') || '', 10);
    if (tid > 0) {
      openDetail(tid);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const openDetail = async (id: number) => {
    const res: any = await getDeliveryTaskDetail(id);
    if (!res.success) {
      message.error(res.errorMessage || intl.formatMessage({ id: 'deliveryExec.loadFailed' }));
      return;
    }
    setDetail(res);
    setDrawerOpen(true);
  };

  const reloadDetail = async () => {
    if (detail?.data?.id) {
      const res: any = await getDeliveryTaskDetail(detail.data.id);
      setDetail(res);
    }
    load();
  };

  const handleStart = async (id: number) => {
    const res: any = await startDeliveryTask(id);
    if (res.success) {
      message.success(intl.formatMessage({ id: 'deliveryExec.started' }));
      reloadDetail();
    } else {
      message.error(res.errorMessage || intl.formatMessage({ id: 'deliveryExec.opFailed' }));
    }
  };

  const handleReject = async (id: number) => {
    let reason = '';
    Modal.confirm({
      title: intl.formatMessage({ id: 'deliveryExec.rejectTitle' }),
      content: (
        <Input.TextArea
          autoFocus
          rows={4}
          placeholder={intl.formatMessage({ id: 'deliveryExec.rejectPlaceholder' })}
          onChange={(e) => (reason = e.target.value)}
        />
      ),
      okText: intl.formatMessage({ id: 'deliveryExec.rejectOk' }),
      okButtonProps: { danger: true },
      onOk: async () => {
        if (!reason.trim()) {
          message.warning(intl.formatMessage({ id: 'deliveryExec.rejectReasonRequired' }));
          throw new Error('empty');
        }
        const res: any = await rejectDeliveryTask({ id, reason: reason.trim() });
        if (res.success) {
          message.success(intl.formatMessage({ id: 'deliveryExec.rejected' }));
          setDrawerOpen(false);
          reloadDetail();
        } else {
          message.error(res.errorMessage || intl.formatMessage({ id: 'deliveryExec.rejectFailed' }));
          throw new Error('fail');
        }
      },
    });
  };

  const handleComplete = async (id: number) => {
    // 预检：交付步骤是否都已标记完成
    try {
      const stepList: any[] = detail ? parseList(detail.data.delivery_steps) : [];
      const progList: any[] = detail ? parseList(detail.data.step_progress) : [];
      const stepCount = Math.max(stepList.length, progList.length);
      const unfinished: { index: number; title: string; status: string }[] = [];
      for (let i = 0; i < stepCount; i++) {
        const st = progList[i]?.status || 'pending';
        if (st !== 'done') {
          const title =
            (typeof stepList[i] === 'string' ? stepList[i] : stepList[i]?.title) ||
            progList[i]?.title ||
            intl.formatMessage({ id: 'pages.deliveryExec.step.fallbackTitle' }, { n: i + 1 });
          unfinished.push({ index: i + 1, title, status: st });
        }
      }
      if (unfinished.length > 0) {
        const statusLabel: Record<string, string> = {
          pending: intl.formatMessage({ id: 'pages.deliveryExec.step.statusPending' }),
          doing: intl.formatMessage({ id: 'pages.deliveryExec.step.statusDoing' }),
          blocked: intl.formatMessage({ id: 'pages.deliveryExec.step.statusBlocked' }),
        };
        Modal.warning({
          title: intl.formatMessage({ id: 'pages.deliveryExec.step.unfinishedTitle' }, { n: unfinished.length }),
          width: 520,
          content: (
            <div>
              <div style={{ marginBottom: 8, color: '#666' }}>
                {intl.formatMessage({ id: 'pages.deliveryExec.step.unfinishedDesc' })}
              </div>
              <ul style={{ paddingLeft: 20, margin: 0 }}>
                {unfinished.map((u) => (
                  <li key={u.index} style={{ marginBottom: 4 }}>
                    <span style={{ color: '#1677ff' }}>#{u.index}</span> {u.title}
                    <span style={{ marginLeft: 8, color: '#ff4d4f' }}>
                      [{statusLabel[u.status] || u.status}]
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          ),
          okText: intl.formatMessage({ id: 'pages.deliveryExec.step.ack' }),
        });
        return;
      }
    } catch (e) {
      // 预检失败不阻断，继续走后端校验
    }

    const res: any = await completeDeliveryTask(id);
    if (res.success) {
      message.success(intl.formatMessage({ id: 'deliveryExec.taskCompleted' }));
      setCostModalOpen(false);
      setDrawerOpen(false);
      reloadDetail();
    } else {
      if (res.error_code === 'costs_required') {
        message.warning(intl.formatMessage({ id: 'pages.deliveryExec.costRequired' }));
        openCostModal();
      } else {
        message.error(res.errorMessage || intl.formatMessage({ id: 'deliveryExec.completeFailed' }));
      }
    }
  };

  // --- 成本登记 ---
  const [costModalOpen, setCostModalOpen] = useState(false);
  const [costLoading, setCostLoading] = useState(false);
  const [costVendors, setCostVendors] = useState<any[]>([]);
  const [existingCosts, setExistingCosts] = useState<any[]>([]);
  const [noExternalCost, setNoExternalCost] = useState(false);
  const [costRows, setCostRows] = useState<
    { vendor_id?: number; amount?: number; currency: string; notes: string }[]
  >([]);

  const openCostModal = async () => {
    if (!detail?.data) return;
    setCostModalOpen(true);
    setCostLoading(true);
    setNoExternalCost(false);
    try {
      const pid = Number(detail.data.product_id) || 0;
      const tid = Number(detail.data.id);
      const [vRes, cRes]: any[] = await Promise.all([
        pid ? getProductVendors(pid) : Promise.resolve({ data: [] }),
        getTaskCosts(tid),
      ]);
      const vendors = vRes.data || [];
      const existing = cRes.data || [];
      setCostVendors(vendors);
      setExistingCosts(existing);

      // 预填：优先已有 pending 记录；否则按 product_vendors 生成候选行（每个供应商一行，默认金额=default_cost）
      const pending = existing.filter((c: any) => c.status === 'pending');
      if (pending.length > 0) {
        setCostRows(
          pending.map((c: any) => ({
            vendor_id: c.vendor_id,
            amount: Number(c.amount) || 0,
            currency: c.currency || 'IDR',
            notes: c.notes || '',
          })),
        );
      } else if (vendors.length > 0) {
        setCostRows(
          vendors.map((v: any) => ({
            vendor_id: v.vendor_id,
            amount: Number(v.default_cost) || 0,
            currency: v.vendor_currency || 'IDR',
            notes: '',
          })),
        );
      } else {
        setCostRows([{ amount: 0, currency: 'IDR', notes: '' }]);
      }
    } catch (e: any) {
      message.error(intl.formatMessage({ id: 'pages.deliveryExec.loadFailedWith' }, { msg: e?.message || String(e) }));
    } finally {
      setCostLoading(false);
    }
  };

  const addCostRow = () => {
    setCostRows([...costRows, { amount: 0, currency: 'IDR', notes: '' }]);
  };
  const updateCostRow = (idx: number, patch: any) => {
    const n = [...costRows];
    n[idx] = { ...n[idx], ...patch };
    setCostRows(n);
  };
  const removeCostRow = (idx: number) => {
    setCostRows(costRows.filter((_, i) => i !== idx));
  };

  const submitCostsAndComplete = async () => {
    if (!detail?.data) return;
    const tid = Number(detail.data.id);
    let items: any[] = [];
    if (noExternalCost) {
      items = [{ amount: 0, currency: 'IDR', notes: intl.formatMessage({ id: 'pages.deliveryExec.selfOperatedNote' }) }];
    } else {
      if (costVendors.length === 0) {
        message.warning(intl.formatMessage({ id: 'pages.deliveryExec.noVendorWarn' }));
        return;
      }
      for (const r of costRows) {
        const amt = Number(r.amount) || 0;
        if (amt > 0 && !r.vendor_id) {
          message.warning(intl.formatMessage({ id: 'pages.deliveryExec.vendorRequired' }));
          return;
        }
        items.push({
          vendor_id: r.vendor_id || 0,
          amount: amt,
          currency: r.currency || 'IDR',
          notes: r.notes || '',
        });
      }
      if (items.length === 0) {
        message.warning(intl.formatMessage({ id: 'pages.deliveryExec.atLeastOneRow' }));
        return;
      }
    }
    const res: any = await submitTaskCosts({ task_id: tid, items });
    if (!res.success) {
      message.error(res.errorMessage || intl.formatMessage({ id: 'pages.deliveryExec.costSubmitFailed' }));
      return;
    }
    // 接着完成任务
    await handleComplete(tid);
  };

  const updateStep = async (index: number, status: string, notes: string) => {
    const id = detail.data.id;
    const res: any = await updateDeliveryStep({ id, index, status, notes });
    if (res.success) {
      message.success(intl.formatMessage({ id: 'deliveryExec.saved' }));
      reloadDetail();
    } else {
      message.error(res.errorMessage || intl.formatMessage({ id: 'deliveryExec.saveFailed' }));
    }
  };

  const handleDeleteFile = async (fileId: string) => {
    const id = detail.data.id;
    const res: any = await deleteDeliveryFile({ id, file_id: fileId });
    if (res.success) {
      message.success(intl.formatMessage({ id: 'deliveryExec.deleted' }));
      reloadDetail();
    } else {
      message.error(res.errorMessage || intl.formatMessage({ id: 'deliveryExec.deleteFailed' }));
    }
  };

  const parseList = (s: string) => {
    try {
      return JSON.parse(s || '[]') || [];
    } catch {
      return [];
    }
  };
  const steps = detail ? parseList(detail.data.delivery_steps) : [];
  const progress = detail ? parseList(detail.data.step_progress) : [];
  const files = detail ? parseList(detail.data.delivery_files) : [];
  const customerDocs = detail?.customer_docs || [];

  // 用共享 hook 把 step 标题/描述/required_docs 里的中文按 locale 翻译
  const stepTexts = useMemo(() => {
    const arr: string[] = [];
    steps.forEach((s: any) => {
      if (typeof s === 'string') arr.push(s);
      else if (s) {
        if (s.title) arr.push(String(s.title));
        if (s.description) arr.push(String(s.description));
        (s.required_docs || []).forEach((d: any) => { if (d) arr.push(String(d)); });
      }
    });
    return arr;
  }, [detail?.data?.delivery_steps]);
  const trStep = useZhTranslate(stepTexts);

  const currentUser: any = (initialState as any)?.currentUser || {};
  const userName = currentUser.name || currentUser.username || '';
  const userRole = currentUser.role_name || currentUser.role || '';
  const hour = new Date().getHours();
  const greetingKey =
    hour < 6
      ? 'pages.deliveryExec.greetingDawn'
      : hour < 11
      ? 'pages.deliveryExec.greetingMorning'
      : hour < 14
      ? 'pages.deliveryExec.greetingNoon'
      : hour < 18
      ? 'pages.deliveryExec.greetingAfternoon'
      : 'pages.deliveryExec.greetingEvening';
  const greeting = intl.formatMessage({ id: greetingKey });

  const countAll = tasks.length;
  const countInProgress = tasks.filter((t) => t.status === 'in_progress').length;
  const countAssigned = tasks.filter((t) => t.status === 'assigned').length;
  const countCompleted = tasks.filter((t) => t.status === 'completed').length;

  const recentReports = tasks
    .flatMap((t: any) => {
      const list = parseList(t.daily_reports);
      return list.map((r: any) => ({ ...r, task: t }));
    })
    .sort((a, b) => String(b.created_at || '').localeCompare(String(a.created_at || '')))
    .slice(0, 10);

  return (
    <div style={{ padding: '12px 0' }}>
      <Card bordered={false} style={{ marginBottom: 16 }} bodyStyle={{ padding: '16px 24px' }}>
        <Row align="middle" gutter={16}>
          <Col flex="auto">
            <Space size={16} align="center">
              <Avatar size={56} style={{ background: '#1677ff', fontSize: 20 }}>
                {userName.slice(0, 1).toUpperCase() || 'U'}
              </Avatar>
              <div>
                <div style={{ fontSize: 18, fontWeight: 500 }}>
                  {greeting}, {userName} · {intl.formatMessage({ id: 'deliveryExec.title' })}
                </div>
                <div style={{ color: '#888', fontSize: 13, marginTop: 2 }}>
                  {userRole}{userRole ? ' · ' : ''}{intl.formatMessage({ id: 'pages.deliveryExec.headerSummary' }, { all: countAll, inProgress: countInProgress })}
                </div>
              </div>
            </Space>
          </Col>
          <Col>
            <Space size={48}>
              <Statistic title={intl.formatMessage({ id: 'pages.deliveryExec.statTotal' })} value={countAll} />
              <Statistic title={intl.formatMessage({ id: 'pages.deliveryExec.statInProgress' })} value={countInProgress} valueStyle={{ color: '#fa8c16' }} />
              <Statistic title={intl.formatMessage({ id: 'pages.deliveryExec.statCompleted' })} value={countCompleted} valueStyle={{ color: '#52c41a' }} />
            </Space>
          </Col>
        </Row>
      </Card>

      <Row gutter={16}>
        <Col span={24}>
          <Card
            bordered={false}
            title={
              <Space wrap>
                <span>{intl.formatMessage({ id: 'pages.deliveryExec.projectsOngoing' })}</span>
                {canViewTeamScope && (
                  <Segmented
                    size="small"
                    value={scope}
                    onChange={(v) => setScope(v as 'mine' | 'team')}
                    options={[
                      { label: intl.formatMessage({ id: 'pages.deliveryExec.scope.mine' }), value: 'mine' },
                      { label: intl.formatMessage({ id: 'pages.deliveryExec.scope.team' }), value: 'team' },
                    ]}
                  />
                )}
                <Segmented
                  size="small"
                  value={filter || 'all'}
                  onChange={(v) => setFilter(v === 'all' ? '' : String(v))}
                  options={[
                    { label: intl.formatMessage({ id: 'common.all' }), value: 'all' },
                    { label: intl.formatMessage({ id: 'deliveryExec.status.assigned' }), value: 'assigned' },
                    { label: intl.formatMessage({ id: 'deliveryExec.status.inProgress' }), value: 'in_progress' },
                    { label: intl.formatMessage({ id: 'deliveryExec.status.completed' }), value: 'completed' },
                  ]}
                />
                <Select
                  size="small"
                  style={{ width: 140 }}
                  value={categoryFilter || ''}
                  onChange={(v) => setCategoryFilter(v || '')}
                  placeholder={intl.formatMessage({ id: 'pages.deliveryExec.filter.category' })}
                  options={[
                    { label: intl.formatMessage({ id: 'pages.deliveryExec.filter.allCategories' }), value: '' },
                    { label: intl.locale === 'id-ID' ? 'Visa' : (intl.locale === 'en-US' ? 'Visa' : '签证'), value: '签证' },
                    { label: intl.locale === 'id-ID' ? 'Layanan Korporat' : (intl.locale === 'en-US' ? 'Corporate Services' : '企业服务'), value: '企业服务' },
                    { label: intl.locale === 'id-ID' ? 'Layanan Pajak' : (intl.locale === 'en-US' ? 'Tax Services' : '财税服务'), value: '财税服务' },
                    { label: intl.locale === 'id-ID' ? 'Sertifikasi' : (intl.locale === 'en-US' ? 'Certification' : '资质办理'), value: '资质办理' },
                  ]}
                />
                <Select
                  size="small"
                  style={{ width: 360 }}
                  value={customerFilter ?? undefined}
                  onChange={(v) => setCustomerFilter(v ?? null)}
                  placeholder={intl.formatMessage({ id: 'pages.deliveryExec.filter.customer' })}
                  showSearch
                  allowClear
                  optionFilterProp="label"
                  filterOption={(input, option: any) => {
                    const kw = (input || '').toLowerCase().trim();
                    if (!kw) return true;
                    return String(option?.label || '').toLowerCase().includes(kw);
                  }}
                  // 弹层不对齐输入框，但限制最大宽度，超长选项截断
                  popupMatchSelectWidth={false as any}
                  dropdownStyle={{ maxWidth: 420 }}
                  optionRender={(opt) => (
                    <span style={{ display: 'inline-block', maxWidth: 380, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                      {opt.label}
                    </span>
                  )}
                  options={customerOptions}
                  loading={customerOptions.length === 0}
                />
                <Input.Search
                  size="small"
                  style={{ width: 220 }}
                  placeholder={intl.formatMessage({ id: 'pages.deliveryExec.filter.applicant' })}
                  allowClear
                  value={applicantFilter}
                  onChange={(e) => setApplicantFilter(e.target.value)}
                />
                {canViewTeamScope && scope === 'team' && (
                  <Select
                    size="small"
                    style={{ width: 160 }}
                    value={assigneeFilter ?? undefined}
                    onChange={(v) => setAssigneeFilter(v ?? null)}
                    placeholder={intl.formatMessage({ id: 'pages.deliveryExec.filter.assignee' })}
                    allowClear
                    showSearch
                    optionFilterProp="label"
                    options={(() => {
                      const seen = new Map<number, string>();
                      tasks.forEach((t) => {
                        const uid = Number(t.assigned_to || 0);
                        if (uid > 0 && !seen.has(uid)) seen.set(uid, t.assigned_user_name || `#${uid}`);
                      });
                      return Array.from(seen.entries()).map(([value, label]) => ({ value, label }));
                    })()}
                  />
                )}
              </Space>
            }
            extra={
              <Button type="link" size="small" icon={<ReloadOutlined />} onClick={load} loading={loading}>
                {intl.formatMessage({ id: 'common.refresh' })}
              </Button>
            }
            bodyStyle={{ padding: 12 }}
          >
            <Table
              size="small"
              rowKey="id"
              scroll={{ x: 1500, y: 'calc(100vh - 380px)' }}
              loading={loading}
              dataSource={(() => {
                let list = tasks;
                if (categoryFilter) {
                  list = list.filter((x) => {
                    const c = String(x.product_category || '').trim();
                    // 兼容老数据别名：'签证办理' / '工商服务'
                    if (categoryFilter === '签证') return c === '签证' || c === '签证办理';
                    if (categoryFilter === '企业服务') return c === '企业服务' || c === '工商服务';
                    return c === categoryFilter;
                  });
                }
                if (customerFilter) {
                  list = list.filter((x) => Number(x.customer_id) === customerFilter);
                }
                if (canViewTeamScope && scope === 'team' && assigneeFilter) {
                  list = list.filter((x) => Number(x.assigned_to) === assigneeFilter);
                }
                const kw = applicantFilter.trim().toLowerCase();
                if (kw) {
                  list = list.filter((x) => {
                    const raw = x.applicants;
                    if (!raw) return false;
                    const s = typeof raw === 'string' ? raw : JSON.stringify(raw);
                    return s.toLowerCase().includes(kw);
                  });
                }
                return list;
              })()}
              pagination={{ pageSize: 30, showSizeChanger: true, showTotal: (t) => intl.formatMessage({ id: 'pages.deliveryExec.pagination.total' }, { total: t }) }}
              onRow={(t) => {
                // 本组任务模式下：非己任务可打开查看（只读）+ 下载资料；编辑/提交由 detail 抽屉里的 canEdit 控件统一拒
                const isOthers = scope === 'team' && Number(t.assigned_to) !== currentUserId && Number(t.assigned_to) > 0;
                return {
                  onClick: () => openDetail(t.id),
                  style: { cursor: 'pointer', opacity: isOthers ? 0.85 : 1 },
                };
              }}
              locale={{ emptyText: <Empty description={intl.formatMessage({ id: 'common.noData2' })} /> }}
              columns={[
                {
                  title: intl.formatMessage({ id: 'pages.deliveryExec.col.id' }),
                  dataIndex: 'id',
                  width: 60,
                  fixed: 'left' as const,
                  render: (id: number) => <span style={{ color: '#999', fontSize: 12 }}>#{id}</span>,
                },
                {
                  title: intl.formatMessage({ id: 'pages.deliveryExec.col.service' }),
                  dataIndex: 'service_name',
                  width: 360,
                  ellipsis: { showTitle: false } as any,
                  render: (_: any, t: any) => {
                    const display = localizeServiceName(t, intl.locale);
                    // 服务周期：优先用独立字段 period_start/end（新任务都写入），兜底从 service_name 前缀解析
                    let periodLabel = '';
                    if (t.period_start && t.period_end) {
                      periodLabel = `${t.period_start} ~ ${t.period_end}`;
                    } else if (t.period_label) {
                      periodLabel = t.period_label;
                    } else {
                      const m = display.match(/^【服务周期\s*([\d\-~\s]+)】/);
                      if (m) periodLabel = m[1].trim();
                    }
                    // 去掉显示名里的"【服务周期...】"前缀（独立 Tag 已经展示了）
                    const cleanName = display.replace(/^【服务周期\s*[\d\-~\s]+】\s*/, '');
                    const isTerminated = t.opportunity_status === 'terminated';
                    return (
                      <Tooltip title={display} placement="topLeft">
                        <div style={{ display: 'flex', flexDirection: 'column', lineHeight: 1.3 }}>
                          <span style={{ fontWeight: 500 }}>
                            {isTerminated ? (
                              <Tag color="red" style={{ marginRight: 4, fontSize: 11 }}>商机已终止</Tag>
                            ) : null}
                            {cleanName}
                          </span>
                          {periodLabel ? (
                            <Tag color="cyan" style={{ marginRight: 0, marginTop: 2, fontSize: 11, alignSelf: 'flex-start' }}>
                              📅 {periodLabel}
                            </Tag>
                          ) : null}
                        </div>
                      </Tooltip>
                    );
                  },
                },
                {
                  title: intl.formatMessage({ id: 'pages.deliveryExec.col.customer' }),
                  dataIndex: 'customer_name',
                  width: 200,
                  ellipsis: true,
                  render: (_: any, t: any) => {
                    const name = t.customer_group_name || t.customer_name;
                    const oppNo = t.opportunity_no || `#${t.opportunity_id || '-'}`;
                    const oppLine = intl.formatMessage(
                      { id: 'pages.deliveryExec.oppTooltip' },
                      { no: oppNo, name: t.opportunity_name || '-' },
                    );
                    return (
                      <span>
                        {t.opportunity_id ? (
                          <Tooltip title={oppLine} placement="topLeft">
                            <InfoCircleOutlined
                              style={{ marginRight: 6, color: '#8c8c8c', cursor: 'help' }}
                              onClick={(e) => e.stopPropagation()}
                            />
                          </Tooltip>
                        ) : null}
                        {name}
                      </span>
                    );
                  },
                },
                {
                  title: intl.formatMessage({ id: 'pages.deliveryExec.col.applicant' }),
                  width: 180,
                  render: (_: any, t: any) => {
                    const cat = String(t.product_category || '');
                    const isVisa = cat === '签证' || cat === '签证办理';
                    if (!isVisa) return <span style={{ color: '#bfbfbf' }}>—</span>;
                    let apps: any[] = [];
                    try {
                      apps = typeof t.applicants === 'string' ? JSON.parse(t.applicants || '[]') : (t.applicants || []);
                    } catch { apps = []; }
                    const a = apps[0];
                    if (!a) return <span style={{ color: '#bfbfbf' }}>—</span>;
                    const zh = (a.name_zh || '').trim();
                    const py = (a.name_pinyin || '').trim();
                    if (!zh && !py) return <span style={{ color: '#faad14', fontSize: 12 }}>{intl.formatMessage({ id: 'pages.deliveryExec.applicantCard.unrecognized' })}</span>;
                    if (zh && py) return <span>{zh}<span style={{ color: '#999', fontSize: 12 }}> ({py})</span></span>;
                    return <span>{zh || py}</span>;
                  },
                },
                {
                  title: intl.formatMessage({ id: 'pages.deliveryExec.col.oppOwner' }),
                  dataIndex: 'opportunity_owner',
                  width: 100,
                  render: (name: string) => name || <span style={{ color: '#bfbfbf' }}>—</span>,
                },
                {
                  title: intl.formatMessage({ id: 'pages.deliveryExec.col.executor' }),
                  dataIndex: 'assigned_user_name',
                  width: 100,
                  render: (name: string) => name || <span style={{ color: '#bfbfbf' }}>—</span>,
                },
                {
                  title: intl.formatMessage({ id: 'pages.deliveryExec.col.progress' }),
                  width: 180,
                  render: (_: any, t: any) => {
                    const pr = parseList(t.step_progress);
                    const totalSteps = parseList(t.delivery_steps).length;
                    const doneSteps = pr.filter((x: any) => x.status === 'done').length;
                    const percent = totalSteps > 0 ? Math.round((doneSteps / totalSteps) * 100) : 0;
                    return (
                      <div>
                        <Progress percent={percent} size="small" style={{ marginBottom: 0 }} />
                        <div style={{ fontSize: 11, color: '#999' }}>{doneSteps}/{totalSteps}</div>
                      </div>
                    );
                  },
                },
                {
                  title: intl.formatMessage({ id: 'pages.deliveryExec.col.status' }),
                  dataIndex: 'status',
                  width: 110,
                  render: (status: string) => {
                    const s = STATUS[status];
                    return <Badge status={s?.badge || 'default'} text={s ? intl.formatMessage({ id: s.labelKey }) : status} />;
                  },
                },
                {
                  title: intl.formatMessage({ id: 'pages.deliveryExec.col.due' }),
                  width: 130,
                  render: (_: any, t: any) => (
                    <span style={{ fontSize: 12, color: '#666' }}>{t.due_date || t.assigned_at || '-'}</span>
                  ),
                },
              ]}
            />
          </Card>

          <Card bordered={false} title={intl.formatMessage({ id: 'pages.deliveryExec.projectReports' })} style={{ marginTop: 16 }} bodyStyle={{ padding: '16px 24px' }}>
            {recentReports.length === 0 ? (
              <Empty description={intl.formatMessage({ id: 'pages.deliveryExec.noReports' })} />
            ) : (
              <Timeline
                items={recentReports.map((r: any) => ({
                  color: 'blue',
                  children: (
                    <>
                      <Space size={6} wrap>
                        <Tag color="blue" style={{ marginInlineEnd: 0 }}>{r.date}</Tag>
                        {r.task.product_code ? (
                          <Tag color="geekblue" style={{ marginInlineEnd: 0 }}>{r.task.product_code}</Tag>
                        ) : null}
                        <a onClick={() => openDetail(r.task.id)}>{r.task.service_name}</a>
                        {r.task.product_name_id ? (
                          <span style={{ color: '#999', fontSize: 11 }}>{r.task.product_name_id}</span>
                        ) : null}
                        <span style={{ color: '#666' }}>· {r.task.customer_group_name || r.task.customer_name}</span>
                        <span style={{ color: '#999', fontSize: 12 }}>· {r.author_name || '-'}</span>
                      </Space>
                      <div style={{ marginTop: 4, color: '#333', whiteSpace: 'pre-wrap' }}>{r.content}</div>
                      <div style={{ color: '#bbb', fontSize: 12, marginTop: 2 }}>{r.created_at}</div>
                    </>
                  ),
                }))}
              />
            )}
          </Card>
        </Col>
      </Row>

      <Drawer
        title={detail?.data ? `${intl.formatMessage({ id: 'deliveryExec.taskDetail' })} - ${localizeServiceName(detail.data, intl.locale)}` : intl.formatMessage({ id: 'deliveryExec.taskDetail' })}
        open={drawerOpen}
        onClose={() => setDrawerOpen(false)}
        width="70vw"
        extra={
          detail?.data ? (
            (() => {
              const cuId = (initialState as any)?.currentUser?.id;
              const cuRole = (initialState as any)?.currentUser?.role;
              const isAdmin = cuRole === 'admin';
              const isAssignee = Number(detail.data.assigned_to) === Number(cuId);
              if (!isAdmin && !isAssignee) return null;
              return (
            <Space>
              {detail.data.status === 'assigned' ? (
                <>
                  <Button icon={<RollbackOutlined />} danger onClick={() => handleReject(detail.data.id)}>
                    {intl.formatMessage({ id: 'deliveryExec.reject' })}
                  </Button>
                  <Button type="primary" onClick={() => handleStart(detail.data.id)}>
                    {intl.formatMessage({ id: 'deliveryExec.start' })}
                  </Button>
                </>
              ) : null}
              {detail.data.status === 'in_progress' ? (
                <>
                  <Button icon={<RollbackOutlined />} danger onClick={() => handleReject(detail.data.id)}>
                    {intl.formatMessage({ id: 'deliveryExec.reject' })}
                  </Button>
                  <Button type="primary" icon={<CheckCircleOutlined />} onClick={openCostModal}>
                    {intl.formatMessage({ id: 'deliveryExec.complete' })}
                  </Button>
                </>
              ) : null}
            </Space>
              );
            })()
          ) : null
        }
      >
        {detail?.data && (
          <>
            {(() => {
              const sn: string = detail.data.service_name || '';
              const isNewVisa = /^\[新办\]/.test(sn) && /(EVISA|ITK|ITAS|签|VISA)/i.test(sn);
              if (!isNewVisa) return null;
              const sysMail: string = detail?.system_mail_username || '';
              return (
                <Alert
                  type="error"
                  showIcon
                  style={{ marginBottom: 12 }}
                  message={
                    <span style={{ color: '#d4380d', fontWeight: 600 }}>
                      {intl.formatMessage({ id: 'pages.deliveryExec.visaMailTip' })}
                    </span>
                  }
                  description={
                    <span style={{ color: '#d4380d' }}>
                      {sysMail ? (
                        <>
                          {intl.formatMessage({ id: 'pages.deliveryExec.visaMailTipDesc' })}
                          <b style={{ marginLeft: 6 }}>{sysMail}</b>
                          <Button
                            size="small"
                            type="link"
                            style={{ marginLeft: 4, padding: '0 4px', color: '#d4380d' }}
                            onClick={() => {
                              navigator.clipboard.writeText(sysMail);
                              message.success(intl.formatMessage({ id: 'pages.customers.msg.copied' }));
                            }}
                          >
                            {intl.formatMessage({ id: 'pages.deliveryExec.copyMail' })}
                          </Button>
                        </>
                      ) : (
                        intl.formatMessage({ id: 'pages.deliveryExec.visaMailTipNotConfigured' })
                      )}
                    </span>
                  }
                />
              );
            })()}

            {/* 供应商门户置顶：高频操作（外包链接），日常打开任务即可见 */}
            <VendorPortalPanel taskId={detail.data.id} onDelta={reloadDetail} />

            <Descriptions column={2} size="small" bordered style={{ marginTop: 24 }}>
              <Descriptions.Item label={intl.formatMessage({ id: 'deliveryExec.labelOpp' })}>{detail.data.opportunity_name}</Descriptions.Item>
              <Descriptions.Item label={intl.formatMessage({ id: 'deliveryExec.labelOwner' })}>{detail.data.opp_owner || '-'}</Descriptions.Item>
              <Descriptions.Item label={intl.formatMessage({ id: 'pages.deliveryExec.labelCustomerGroup' })} span={2}>
                {detail.data.customer_group_name ? (() => {
                  const gn = String(detail.data.customer_group_name);
                  // 点击复制群编号（[斑兔企服NNNNN] 中的 NNNNN）；提取不到回退完整群名
                  const m = gn.match(/\[\D*(\d+)\]/);
                  const copyText = m ? m[1] : gn;
                  return (
                    <span
                      style={{ color: '#1677ff', cursor: 'pointer', fontWeight: 500 }}
                      title={`点击复制群编号 ${copyText}`}
                      onClick={() => {
                        navigator.clipboard.writeText(copyText);
                        message.success(intl.formatMessage({ id: 'pages.customers.msg.copied' }));
                      }}
                    >
                      {gn}
                    </span>
                  );
                })() : (
                  <span style={{ color: '#ccc' }}>-</span>
                )}
              </Descriptions.Item>
              <Descriptions.Item label={intl.formatMessage({ id: 'deliveryExec.labelExecutor' })}>
                {detail.data.assigned_user_name || detail.data.assigned_to_name || '-'}
              </Descriptions.Item>
              <Descriptions.Item label={intl.formatMessage({ id: 'deliveryExec.labelService' })}>
                {/* 去掉【服务周期...】前缀（下方独立行展示） */}
                {String(localizeServiceName(detail.data, intl.locale) || '').replace(/^【服务周期\s*[\d\-~\s]+】\s*/, '')}
                {detail.data.product_code ? (
                  <Tag color="blue" style={{ marginLeft: 6 }}>{detail.data.product_code}</Tag>
                ) : null}
                {intl.locale !== 'id-ID' && detail.data.product_name_id ? (
                  <span style={{ color: '#999', fontSize: 12, marginLeft: 8 }}>
                    {detail.data.product_name_id}
                  </span>
                ) : null}
              </Descriptions.Item>
              {(() => {
                const ps = detail.data.period_start;
                const pe = detail.data.period_end;
                if (!ps && !pe && !detail.data.period_label) return null;
                const label = (ps && pe) ? `${ps} ~ ${pe}` : (detail.data.period_label || '');
                return (
                  <Descriptions.Item label={intl.formatMessage({ id: 'pages.deliveryExec.labelPeriod' })} span={2}>
                    <Tag color="cyan" style={{ fontSize: 13 }}>📅 {label}</Tag>
                  </Descriptions.Item>
                );
              })()}
              <Descriptions.Item label={intl.formatMessage({ id: 'deliveryExec.labelDueDate' })}>{detail.data.due_date || '-'}</Descriptions.Item>
              <Descriptions.Item label={intl.formatMessage({ id: 'deliveryExec.labelStatus' })}>
                <Badge
                  status={STATUS[detail.data.status]?.badge || 'default'}
                  text={STATUS[detail.data.status] ? intl.formatMessage({ id: STATUS[detail.data.status].labelKey }) : detail.data.status}
                />
              </Descriptions.Item>
              <Descriptions.Item label={intl.formatMessage({ id: 'deliveryExec.labelPriority' })}>
                {(() => {
                  const p = PRIORITY[detail.data.priority || 'normal'];
                  return <Tag color={p.color}>{intl.formatMessage({ id: p.labelKey })}</Tag>;
                })()}
              </Descriptions.Item>
            </Descriptions>

            {(detail.data.opp_requirement || detail.quotation_item?.notes || detail.quotation_item?.quantity > 1) ? (
              <>
                <Typography.Title level={5} style={{ marginTop: 20 }}>{intl.formatMessage({ id: 'deliveryExec.requirement' })}</Typography.Title>
                <Descriptions column={1} size="small" bordered>
                  {detail.quotation_item?.quantity && detail.quotation_item.quantity > 1 ? (
                    <Descriptions.Item label={intl.formatMessage({ id: 'deliveryExec.labelQuantity' })}>{detail.quotation_item.quantity}</Descriptions.Item>
                  ) : null}
                  {detail.quotation_item?.notes ? (
                    <Descriptions.Item label={intl.formatMessage({ id: 'deliveryExec.labelServiceNotes' })}>
                      <span style={{ whiteSpace: 'pre-wrap' }}>{detail.quotation_item.notes}</span>
                    </Descriptions.Item>
                  ) : null}
                  {detail.data.opp_requirement ? (
                    <Descriptions.Item label={intl.formatMessage({ id: 'deliveryExec.labelOppRequirement' })}>
                      <span style={{ whiteSpace: 'pre-wrap' }}>{detail.data.opp_requirement}</span>
                    </Descriptions.Item>
                  ) : null}
                </Descriptions>
              </>
            ) : null}

            <Typography.Title level={5} style={{ marginTop: 24 }}>
              {intl.formatMessage({ id: 'deliveryExec.customerDocs' })}
            </Typography.Title>
            {(detail as any).document_schema_code ? (
              <SchemaTaskView
                schemaCode={(detail as any).document_schema_code}
                formData={(detail as any).form_data || {}}
                customerDocs={customerDocs as any}
                lang={intlLocaleToLang(intl.locale)}
              />
            ) : (
              <CustomerDocsCard
                oppId={detail.data.opportunity_id}
                productId={detail.data.product_id}
                requiredRaw={detail.required_customer_documents || ''}
                existing={customerDocs}
                taskUnitKey={String(detail.data.unit_key || '')}
                applicantsCount={(() => {
                  try {
                    const a = typeof detail.data.applicants === 'string'
                      ? JSON.parse(detail.data.applicants || '[]')
                      : (detail.data.applicants || []);
                    return Array.isArray(a) ? a.length : 1;
                  } catch { return 1; }
                })()}
                canEdit={(() => {
                  const r = (initialState as any)?.currentUser?.role;
                  const uid = (initialState as any)?.currentUser?.id;
                  // admin/dispatcher 可以在派单前就先上传办理资料；执行人需要先被分到才能编辑
                  if (r === 'admin' || r === 'dispatcher') return detail.data.status !== 'completed';
                  const isAssignee = Number(detail.data.assigned_to) === Number(uid);
                  return isAssignee && detail.data.status !== 'completed' && detail.data.status !== 'awaiting_assignment';
                })()}
                onChange={reloadDetail}
              />
            )}

            <ApplicantsCard
              taskId={detail.data.id}
              applicantsJson={detail.data.applicants}
              readOnly={((() => {
                const r = (initialState as any)?.currentUser?.role;
                const uid = (initialState as any)?.currentUser?.id;
                // admin/dispatcher 派单前可先填申请人信息；执行人需要被分配后才能改
                if (r === 'admin' || r === 'dispatcher') return detail.data.status === 'completed';
                const isAssignee = Number(detail.data.assigned_to) === Number(uid);
                return !isAssignee || detail.data.status === 'completed' || detail.data.status === 'awaiting_assignment';
              })())}
              onChange={reloadDetail}
            />

            <Typography.Title level={5} style={{ marginTop: 24 }}>
              {intl.formatMessage({ id: 'deliveryExec.deliverySteps' })}
            </Typography.Title>
            {steps.length === 0 ? (
              <Empty description={intl.formatMessage({ id: 'deliveryExec.stepsNotConfigured' })} />
            ) : (
              <div>
                {steps.map((s: any, idx: number) => {
                  const pr = progress[idx] || { status: 'pending', notes: '' };
                  const _cuId = (initialState as any)?.currentUser?.id;
                  const _cuRole = (initialState as any)?.currentUser?.role;
                  // 可编辑：admin / dispatcher / 任务 assignee
                  const _canEdit = _cuRole === 'admin' || _cuRole === 'dispatcher' || Number(detail.data.assigned_to) === Number(_cuId);
                  const _viewerReadOnly = !_canEdit;
                  const readOnly =
                    _viewerReadOnly ||
                    detail.data.status === 'completed' || detail.data.status === 'awaiting_assignment';
                  const requiredDocs: string[] = Array.isArray(s?.required_docs) ? s.required_docs.filter((x: any) => x && String(x).trim()) : [];
                  const stepTagSet = new Set([`step_${idx}`, ...requiredDocs]);
                  const stepFiles = files.filter((f: any) => stepTagSet.has(f.tag));
                  const dotColor = pr.status === 'done' ? '#52c41a' : pr.status === 'doing' ? '#1677ff' : pr.status === 'blocked' ? '#ff4d4f' : '#bfbfbf';
                  return (
                    <div key={idx} style={{ display: 'flex', gap: 12, paddingBottom: 16 }}>
                      <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', flex: '0 0 28px' }}>
                        <span
                          style={{
                            display: 'inline-flex',
                            width: 26,
                            height: 26,
                            borderRadius: '50%',
                            background: dotColor,
                            color: '#fff',
                            fontSize: 13,
                            fontWeight: 600,
                            alignItems: 'center',
                            justifyContent: 'center',
                            flexShrink: 0,
                          }}
                        >
                          {idx + 1}
                        </span>
                        {idx < steps.length - 1 ? (
                          <div style={{ flex: 1, width: 1, background: '#f0f0f0', marginTop: 4 }} />
                        ) : null}
                      </div>
                      <div style={{ flex: 1, minWidth: 0 }}>
                        <Space style={{ marginBottom: 4 }}>
                          <span style={{ fontWeight: 500 }}>{trStep(s.title)}</span>
                          <Tag color={STEP_STATUS[pr.status]?.color || 'default'}>
                            {STEP_STATUS[pr.status] ? intl.formatMessage({ id: STEP_STATUS[pr.status].labelKey }) : pr.status}
                          </Tag>
                        </Space>
                        <div style={{ marginTop: 4 }}>
                        {s.description ? (
                          <div style={{ color: '#666', marginBottom: 6 }}>{trStep(s.description)}</div>
                        ) : null}
                        {pr.completed_at ? (
                          <div style={{ fontSize: 12, color: '#999' }}>
                            {pr.completed_by} · {pr.completed_at}
                          </div>
                        ) : null}
                        {!readOnly ? (
                          <StepEditor
                            step={pr}
                            onSave={(status, notes) => updateStep(idx, status, notes)}
                          />
                        ) : pr.notes ? (
                          <div style={{ color: '#666', fontSize: 12 }}>{intl.formatMessage({ id: 'deliveryExec.notesLabel' }, { notes: pr.notes })}</div>
                        ) : null}
                        {requiredDocs.length > 0 ? (
                          <div style={{ marginTop: 8, padding: 8, background: '#fff7e6', border: '1px solid #ffe7ba', borderRadius: 4 }}>
                            <div style={{ fontSize: 12, color: '#d46b08', marginBottom: 6, fontWeight: 500 }}>
                              {intl.formatMessage({ id: 'pages.deliveryExec.stepRequiredDocs' })}
                            </div>
                            {requiredDocs.map((docName: string) => {
                              const uploaded = files.filter((f: any) => f.tag === docName);
                              return (
                                <div key={docName} style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '4px 0' }}>
                                  <Tag color={uploaded.length > 0 ? 'green' : 'default'} style={{ marginInlineEnd: 0, minWidth: 56, textAlign: 'center' }}>
                                    {uploaded.length > 0
                                      ? intl.formatMessage({ id: 'pages.deliveryExec.uploaded' })
                                      : intl.formatMessage({ id: 'pages.deliveryExec.notUploaded' })}
                                  </Tag>
                                  <span style={{ flex: 1, fontSize: 13 }}>{trStep(docName)}</span>
                                  {!readOnly ? (
                                    <Upload
                                      name="file"
                                      action={`${API_BASE_URL}?action=uploadDeliveryFile`}
                                      headers={{ Authorization: `Bearer ${token}` }}
                                      data={{ id: detail.data.id, tag: docName }}
                                      showUploadList={false}
                                      multiple={false}
                                      beforeUpload={async (file) => {
                                        if (isItkDocument(docName || s?.title || '', file.name)) {
                                          try {
                                            const v = await validateItkFile(file);
                                            const color =
                                              v.level === 'ok' ? '#52c41a' :
                                              v.level === 'warn' ? '#faad14' :
                                              v.level === 'danger' || v.level === 'expired' ? '#ff4d4f' : '#999';
                                            Modal.info({
                                              title: 'ITK/ITAS 识别结果',
                                              content: (
                                                <div>
                                                  <p style={{ color, fontWeight: 600 }}>{v.summary}</p>
                                                  {v.fields.stayExpiry ? (
                                                    <p style={{ fontSize: 12, color: '#888' }}>
                                                      到期日：{v.fields.stayExpiry.toISOString().slice(0, 10)}
                                                      {v.fields.permitNumber ? ` · Permit ${v.fields.permitNumber}` : ''}
                                                    </p>
                                                  ) : null}
                                                </div>
                                              ),
                                            });
                                          } catch {}
                                        }
                                        return true;
                                      }}
                                      onChange={(info) => {
                                        if (info.file.status === 'done') {
                                          const res: any = info.file.response;
                                          if (res?.success) {
                                            message.success(intl.formatMessage({ id: 'deliveryExec.uploadSuccess' }, { name: info.file.name }));
                                            reloadDetail();
                                          } else {
                                            message.error(res?.errorMessage || intl.formatMessage({ id: 'deliveryExec.uploadFailed' }));
                                          }
                                        } else if (info.file.status === 'error') {
                                          message.error(intl.formatMessage({ id: 'deliveryExec.uploadFailedName' }, { name: info.file.name }));
                                        }
                                      }}
                                    >
                                      <Button size="small" icon={<UploadOutlined />}>
                                        {uploaded.length > 0
                                          ? intl.formatMessage({ id: 'pages.deliveryExec.reupload' })
                                          : intl.formatMessage({ id: 'pages.deliveryExec.upload' })}
                                      </Button>
                                    </Upload>
                                  ) : null}
                                </div>
                              );
                            })}
                          </div>
                        ) : null}
                        <div style={{ marginTop: 8, padding: 8, background: '#f7faff', borderRadius: 4 }}>
                          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 6 }}>
                            <Typography.Text style={{ fontSize: 12, color: '#666' }}>
                              {intl.formatMessage({ id: 'pages.deliveryExec.stepFiles' }, { count: stepFiles.length })}
                            </Typography.Text>
                            <Upload.Dragger
                              name="file"
                              action={`${API_BASE_URL}?action=uploadDeliveryFile`}
                              headers={{ Authorization: `Bearer ${token}` }}
                              data={{ id: detail.data.id, tag: `step_${idx}` }}
                              showUploadList={false}
                              disabled={readOnly}
                              multiple
                              beforeUpload={async (file) => {
                                // 交付件里常见的 ITK/ITAS：上传前本地识别有效期
                                if (isItkDocument(s?.title || '', file.name)) {
                                  try {
                                    const v = await validateItkFile(file);
                                    const color =
                                      v.level === 'ok' ? '#52c41a' :
                                      v.level === 'warn' ? '#faad14' :
                                      v.level === 'danger' || v.level === 'expired' ? '#ff4d4f' : '#999';
                                    Modal.info({
                                      title: 'ITK/ITAS 识别结果',
                                      content: (
                                        <div>
                                          <p style={{ color, fontWeight: 600 }}>{v.summary}</p>
                                          {v.fields.stayExpiry ? (
                                            <p style={{ fontSize: 12, color: '#888' }}>
                                              到期日：{v.fields.stayExpiry.toISOString().slice(0, 10)}
                                              {v.fields.permitNumber ? ` · Permit ${v.fields.permitNumber}` : ''}
                                            </p>
                                          ) : null}
                                        </div>
                                      ),
                                    });
                                  } catch {}
                                }
                                return true;
                              }}
                              style={{
                                padding: '4px 14px',
                                background: '#ffffff',
                                border: '1px dashed #b0c6ff',
                                borderRadius: 4,
                              }}
                              onChange={(info) => {
                                if (info.file.status === 'done') {
                                  const res: any = info.file.response;
                                  if (res?.success) {
                                    message.success(intl.formatMessage({ id: 'deliveryExec.uploadSuccess' }, { name: info.file.name }));
                                    reloadDetail();
                                  } else {
                                    message.error(res?.errorMessage || intl.formatMessage({ id: 'deliveryExec.uploadFailed' }));
                                  }
                                } else if (info.file.status === 'error') {
                                  message.error(intl.formatMessage({ id: 'deliveryExec.uploadFailedName' }, { name: info.file.name }));
                                }
                              }}
                            >
                              <Typography.Text style={{ fontSize: 12, color: '#1677ff' }}>
                                <UploadOutlined /> {intl.formatMessage({ id: 'pages.deliveryExec.uploadHint' })}
                              </Typography.Text>
                            </Upload.Dragger>
                          </div>
                          {stepFiles.length > 0 ? (
                            <List
                              size="small"
                              dataSource={stepFiles}
                              renderItem={(f: any) => (
                                <List.Item
                                  style={{ padding: '4px 0' }}
                                  actions={[
                                    <a
                                      key="dl"
                                      href={`${API_BASE_URL}?action=serveFile&path=${encodeURIComponent(f.path)}`}
                                      target="_blank"
                                      rel="noreferrer"
                                    >
                                      {intl.formatMessage({ id: 'common.download' })}
                                    </a>,
                                    !readOnly ? (
                                      <Popconfirm
                                        key="del"
                                        title={intl.formatMessage({ id: 'deliveryExec.confirmDeleteFile' })}
                                        onConfirm={() => handleDeleteFile(f.id)}
                                      >
                                        <a style={{ color: '#ff4d4f' }}>
                                          <DeleteOutlined />
                                        </a>
                                      </Popconfirm>
                                    ) : null,
                                  ].filter(Boolean) as any}
                                >
                                  <Space size={6}>
                                    <FileOutlined />
                                    <span style={{ fontSize: 12 }}>{f.name}</span>
                                    <span style={{ color: '#999', fontSize: 11 }}>
                                      {(f.size / 1024).toFixed(1)} KB
                                    </span>
                                  </Space>
                                </List.Item>
                              )}
                            />
                          ) : null}
                        </div>
                      </div>
                    </div>
                  </div>
                  );
                })}
              </div>
            )}

            <Typography.Title level={5} style={{ marginTop: 24 }}>
              {intl.formatMessage({ id: 'deliveryExec.deliveryFiles' })}
              {detail.required_delivery_documents ? (
                <Tooltip title={detail.required_delivery_documents}>
                  <Typography.Text type="secondary" style={{ marginLeft: 8, fontSize: 12 }}>
                    {intl.formatMessage({ id: 'dispatch.requiredDocs' })} ℹ️
                  </Typography.Text>
                </Tooltip>
              ) : null}
            </Typography.Title>
            <Upload
              name="file"
              action={`${API_BASE_URL}?action=uploadDeliveryFile`}
              headers={{ Authorization: `Bearer ${token}` }}
              data={{ id: detail.data.id }}
              showUploadList={false}
              disabled={detail.data.status === 'completed' || detail.data.status === 'awaiting_assignment'}
              onChange={(info) => {
                if (info.file.status === 'done') {
                  const res: any = info.file.response;
                  if (res?.success) {
                    message.success(intl.formatMessage({ id: 'deliveryExec.uploadSuccess' }, { name: info.file.name }));
                    reloadDetail();
                  } else {
                    message.error(res?.errorMessage || intl.formatMessage({ id: 'deliveryExec.uploadFailed' }));
                  }
                } else if (info.file.status === 'error') {
                  message.error(intl.formatMessage({ id: 'deliveryExec.uploadFailedName' }, { name: info.file.name }));
                }
              }}
            >
              <Button icon={<UploadOutlined />}>{intl.formatMessage({ id: 'deliveryExec.uploadFile' })}</Button>
            </Upload>
            <div style={{ marginTop: 12 }}>
              {(() => {
                const otherFiles = files.filter((f: any) => !(f.tag || '').startsWith('step_'));
                return otherFiles.length === 0 ? (
                  <Empty description={intl.formatMessage({ id: 'deliveryExec.noDeliveryFiles' })} />
                ) : (
                <List
                  size="small"
                  dataSource={otherFiles}
                  renderItem={(f: any) => (
                    <List.Item
                      actions={[
                        <a
                          key="dl"
                          href={`${API_BASE_URL}?action=serveFile&path=${encodeURIComponent(f.path)}`}
                          target="_blank"
                          rel="noreferrer"
                        >
                          {intl.formatMessage({ id: 'common.download' })}
                        </a>,
                        <Popconfirm
                          key="del"
                          title={intl.formatMessage({ id: 'deliveryExec.confirmDeleteFile' })}
                          onConfirm={() => handleDeleteFile(f.id)}
                        >
                          <a style={{ color: '#ff4d4f' }}>
                            <DeleteOutlined /> {intl.formatMessage({ id: 'deliveryExec.delete' })}
                          </a>
                        </Popconfirm>,
                      ]}
                    >
                      <List.Item.Meta
                        title={
                          <Space>
                            <FileOutlined /> {f.name}
                          </Space>
                        }
                        description={
                          <span style={{ color: '#999', fontSize: 12 }}>
                            {f.uploaded_at} · {(f.size / 1024).toFixed(1)} KB
                          </span>
                        }
                      />
                    </List.Item>
                  )}
                />
                );
              })()}
            </div>

            <Typography.Title level={5} style={{ marginTop: 24 }}>{intl.formatMessage({ id: 'pages.deliveryExec.dailyReport' })}</Typography.Title>
            <DailyReports
              taskId={detail.data.id}
              reports={parseList(detail.data.daily_reports)}
              currentUserId={(initialState as any)?.currentUser?.id}
              readOnly={(() => {
                const r = (initialState as any)?.currentUser?.role;
                const canEdit = r === 'admin' || r === 'dispatcher' || Number(detail.data.assigned_to) === Number((initialState as any)?.currentUser?.id);
                return !canEdit || detail.data.status === 'completed' || detail.data.status === 'awaiting_assignment';
              })()}
              onChange={reloadDetail}
            />
            <Card size="small" style={{ marginTop: 16 }} title={intl.formatMessage({ id: 'pages.deliveryExec.docChangeLogTitle' })}>
              <DocChangeLog opportunityId={detail?.data?.opportunity_id} />
            </Card>
          </>
        )}
      </Drawer>

      <Modal
        title={
          <span>
            <DollarOutlined /> {intl.formatMessage({ id: 'pages.deliveryExec.costModalTitle' })}{detail?.data ? ` - ${detail.data.service_name}` : ''}
          </span>
        }
        open={costModalOpen}
        onCancel={() => setCostModalOpen(false)}
        onOk={submitCostsAndComplete}
        okText={intl.formatMessage({ id: 'pages.deliveryExec.costModalOk' })}
        width={780}
        destroyOnClose
      >
        <div style={{ color: '#666', marginBottom: 12, fontSize: 13 }}>
          {intl.formatMessage({ id: 'pages.deliveryExec.costModalDesc' })}
        </div>
        {costLoading ? (
          <div style={{ color: '#999' }}>{intl.formatMessage({ id: 'pages.deliveryExec.costLoading' })}</div>
        ) : (
          <>
            <Checkbox
              checked={noExternalCost}
              onChange={(e) => setNoExternalCost(e.target.checked)}
              style={{ marginBottom: 12 }}
            >
              {intl.formatMessage({ id: 'pages.deliveryExec.noExternalCost' })}
            </Checkbox>
            {!noExternalCost && costVendors.length === 0 ? (
              <div
                style={{
                  background: '#fff2f0',
                  border: '1px solid #ffccc7',
                  borderRadius: 4,
                  padding: 12,
                  marginBottom: 12,
                  fontSize: 13,
                  color: '#a8071a',
                  lineHeight: 1.7,
                }}
              >
                <div style={{ fontWeight: 600, marginBottom: 4 }}>
                  {intl.formatMessage({ id: 'pages.deliveryExec.noVendorTitle' })}
                </div>
                <div>
                  {intl.formatMessage({ id: 'pages.deliveryExec.contactAdminPrefix' })}<strong>{intl.formatMessage({ id: 'pages.deliveryExec.contactAdminBold' })}</strong>{intl.formatMessage({ id: 'pages.deliveryExec.contactAdminSuffix' })}
                </div>
                <div style={{ marginTop: 6, color: '#595959' }}>
                  {intl.formatMessage({ id: 'pages.deliveryExec.noVendorHint' })}
                </div>
              </div>
            ) : null}
            {!noExternalCost && costVendors.length > 0 && (
              <>
                <div style={{ fontWeight: 500, marginBottom: 8 }}>
                  {intl.formatMessage({ id: 'pages.deliveryExec.costDetailTitle' })}
                </div>
                {costRows.map((r, idx) => (
                  <div
                    key={idx}
                    style={{
                      display: 'grid',
                      gridTemplateColumns: '1fr 140px 90px 30px',
                      gap: 8,
                      alignItems: 'flex-start',
                      padding: 10,
                      background: '#fafafa',
                      border: '1px solid #f0f0f0',
                      borderRadius: 6,
                      marginBottom: 8,
                    }}
                  >
                    <div>
                      <Select
                        placeholder={intl.formatMessage({ id: 'pages.deliveryExec.selectVendor' })}
                        value={r.vendor_id}
                        style={{ width: '100%' }}
                        onChange={(v) => {
                          const picked = costVendors.find((x) => x.vendor_id === v);
                          updateCostRow(idx, {
                            vendor_id: v,
                            currency: picked?.vendor_currency || r.currency,
                            amount:
                              r.amount && r.amount > 0
                                ? r.amount
                                : Number(picked?.default_cost) || 0,
                          });
                        }}
                        options={costVendors.map((v: any) => ({
                          value: v.vendor_id,
                          label: `${v.vendor_name} (${v.vendor_currency})`,
                        }))}
                        allowClear
                        showSearch
                        optionFilterProp="label"
                      />
                      <Input
                        placeholder={intl.formatMessage({ id: 'pages.deliveryExec.notesOptional' })}
                        value={r.notes}
                        onChange={(e) => updateCostRow(idx, { notes: e.target.value })}
                        style={{ marginTop: 6 }}
                      />
                    </div>
                    <InputNumber
                      value={r.amount}
                      min={0}
                      onChange={(v) => updateCostRow(idx, { amount: Number(v) || 0 })}
                      style={{ width: '100%' }}
                      placeholder={intl.formatMessage({ id: 'pages.deliveryExec.amount' })}
                    />
                    <Select
                      value={r.currency}
                      onChange={(v) => updateCostRow(idx, { currency: v })}
                      options={[
                        { value: 'IDR', label: 'IDR' },
                        { value: 'CNY', label: 'CNY' },
                        { value: 'USD', label: 'USD' },
                      ]}
                    />
                    <Button
                      type="text"
                      danger
                      size="small"
                      icon={<DeleteOutlined />}
                      onClick={() => removeCostRow(idx)}
                    />
                  </div>
                ))}
                <Button
                  type="dashed"
                  block
                  icon={<PlusOutlined />}
                  onClick={addCostRow}
                  style={{ marginTop: 4 }}
                >
                  {intl.formatMessage({ id: 'pages.deliveryExec.addCostRow' })}
                </Button>
              </>
            )}

            {existingCosts.filter((c: any) => c.status === 'settled').length > 0 && (
              <div style={{ marginTop: 16, fontSize: 12, color: '#888' }}>
                <Typography.Text type="secondary">
                  {intl.formatMessage({ id: 'pages.deliveryExec.settledCosts' })}
                </Typography.Text>
                {existingCosts
                  .filter((c: any) => c.status === 'settled')
                  .map((c: any) => (
                    <div key={c.id} style={{ marginTop: 4 }}>
                      · {c.vendor_name || '-'} {c.currency} {Number(c.amount).toLocaleString()}
                    </div>
                  ))}
              </div>
            )}
          </>
        )}
      </Modal>
    </div>
  );
};

const StepEditor: React.FC<{ step: any; onSave: (status: string, notes: string) => void }> = ({
  step,
  onSave,
}) => {
  const intl = useIntl();
  const [notes, setNotes] = useState(step.notes || '');
  const [status, setStatus] = useState(step.status || 'pending');

  useEffect(() => {
    setNotes(step.notes || '');
    setStatus(step.status || 'pending');
  }, [step]);

  return (
    <div style={{ marginTop: 8, padding: 8, background: '#fafafa', borderRadius: 4 }}>
      <Space style={{ marginBottom: 6 }}>
        {Object.entries(STEP_STATUS).map(([k, v]) => (
          <Button
            key={k}
            size="small"
            type={status === k ? 'primary' : 'default'}
            onClick={() => setStatus(k)}
          >
            {intl.formatMessage({ id: v.labelKey })}
          </Button>
        ))}
      </Space>
      <Input.TextArea
        rows={2}
        value={notes}
        onChange={(e) => setNotes(e.target.value)}
        placeholder={intl.formatMessage({ id: 'deliveryExec.progressNotes' })}
      />
      <div style={{ marginTop: 6, textAlign: 'right' }}>
        <Button size="small" type="primary" onClick={() => onSave(status, notes)}>
          {intl.formatMessage({ id: 'deliveryExec.save' })}
        </Button>
      </div>
    </div>
  );
};

// 解析 required_documents 为 [{name, type}]
const parseRequiredDocsRaw = (raw: string): Array<{ name: string; type: 'file' | 'text' }> => {
  const s = (raw || '').trim();
  if (!s) return [];
  try {
    const j = JSON.parse(s);
    if (Array.isArray(j)) {
      return j
        .map((d: any) => ({ name: String(d?.name || '').trim(), type: (String(d?.type || '').toLowerCase() === 'text' ? 'text' : 'file') as 'file' | 'text' }))
        .filter((d) => d.name);
    }
  } catch {}
  return s.split(/\r?\n/).map((line) => {
    const [n, t] = line.split('|').map((x) => (x || '').trim());
    if (!n) return null;
    const norm = (t || '').toLowerCase();
    const type = (norm === 'text' || norm === '文本') ? 'text' : 'file';
    return { name: n, type };
  }).filter(Boolean) as Array<{ name: string; type: 'file' | 'text' }>;
};

// 客户资料卡：admin / dispatcher / 任务执行人 可代客户补/改
const CustomerDocsCard: React.FC<{
  oppId: number; productId: number; requiredRaw: string; existing: any[]; canEdit: boolean; onChange?: () => void; applicantsCount?: number; taskUnitKey?: string;
}> = ({ oppId, productId, requiredRaw, existing, canEdit, onChange, applicantsCount = 1, taskUnitKey = '' }) => {
  const intl = useIntl();
  const T = (id: string, values?: Record<string, any>) => intl.formatMessage({ id }, values);
  const token = localStorage.getItem('token') || '';
  const required = useMemo(() => parseRequiredDocsRaw(requiredRaw), [requiredRaw]);
  // 复合键 (doc_name + unit_key)，避免多申请人同名 doc 互相覆盖
  const byKey = useMemo(() => {
    const m: Record<string, any> = {};
    (existing || []).forEach((d) => {
      if (!d?.doc_name) return;
      const uk = String(d.unit_key ?? '');
      m[`${d.doc_name}|${uk}`] = d;
    });
    return m;
  }, [existing]);
  const [textDraft, setTextDraft] = useState<Record<string, string>>({});

  // 用共享 hook 翻译 doc_name（required + existing 里所有的中文项）
  const tr = useZhTranslate(useMemo(() => {
    const out = required.map((r) => r.name);
    (existing || []).forEach((d) => { if (d?.doc_name) out.push(d.doc_name); });
    return out;
  }, [required, existing]));

  if (required.length === 0) {
    return <Empty description={T('pages.deliveryExec.docs.empty')} style={{ marginTop: 12 }} />;
  }

  // 三种场景：
  //   ① 拆单后单申请人任务（taskUnitKey 非空，applicantsCount=1）：units=[taskUnitKey]，
  //      也兼容老 doc unit_key='' 的情况，用 fallback 索引
  //   ② 老多申请人单任务（applicantsCount>1）：units=['1','2',...]
  //   ③ 普通单申请人（taskUnitKey='' applicantsCount=1）：units=['']
  const isPerUnit = applicantsCount > 1;
  const units: string[] = isPerUnit
    ? Array.from({ length: applicantsCount }, (_, i) => String(i + 1))
    : [taskUnitKey || ''];

  // 拆单单申请人场景下，doc 可能带 task.unit_key，也可能是老的 unit_key=''；先精确，缺失时回退 ''
  const lookupDoc = (name: string, unitKey: string) => {
    const exact = byKey[`${name}|${unitKey}`];
    if (exact) return exact;
    // 单申请人 + taskUnitKey 非空 → fallback 到老数据 unit_key=''
    if (!isPerUnit && taskUnitKey && unitKey === taskUnitKey) {
      const legacy = byKey[`${name}|`];
      if (legacy) return legacy;
    }
    return null;
  };

  const totalSlots = required.length * units.length;
  const submittedCount = units.reduce((acc, uk) => {
    return acc + required.filter((r) => {
      const doc = lookupDoc(r.name, uk);
      return doc && (doc.file_path || doc.text_value);
    }).length;
  }, 0);

  const saveText = async (doc: { name: string; type: string }, unitKey: string) => {
    const draftKey = `${doc.name}|${unitKey}`;
    const existingRow = lookupDoc(doc.name, unitKey);
    const value = textDraft[draftKey] ?? existingRow?.text_value ?? '';
    try {
      const res: any = await saveOpportunityDocument({
        id: existingRow?.id,
        opportunity_id: oppId,
        product_id: productId,
        unit_key: unitKey,
        doc_name: doc.name,
        doc_type: 'text',
        text_value: value,
        status: 'submitted',
      });
      if (res?.success !== false) {
        message.success(T('pages.deliveryExec.docs.saveOk'));
        // 清掉草稿（不要置 ''，否则 ?? 不会回退到 doc.text_value，输入框会显示空）
        const nextDraft = { ...textDraft };
        delete nextDraft[draftKey];
        setTextDraft(nextDraft);
        onChange && onChange();
      } else {
        message.error(res?.errorMessage || T('pages.deliveryExec.docs.saveFail'));
      }
    } catch (e: any) { message.error(e?.message || T('pages.deliveryExec.docs.saveFail')); }
  };

  // 把每行展平为表格 dataSource
  type RowItem = { key: string; unitKey: string; doc: { name: string; type: string }; existing: any | null };
  const rows: RowItem[] = [];
  units.forEach((uk) => {
    required.forEach((r) => {
      rows.push({ key: `${r.name}|${uk}`, unitKey: uk, doc: r, existing: lookupDoc(r.name, uk) });
    });
  });

  return (
    <div>
      <div style={{ color: '#999', fontSize: 12, margin: '4px 0 12px' }}>
        {T('pages.deliveryExec.docs.summarySubmitted', {
          done: <b key="d" style={{ color: submittedCount === totalSlots ? '#52c41a' : '#d48806' }}>{submittedCount}</b>,
          total: totalSlots,
        })}
        {isPerUnit ? T('pages.deliveryExec.docs.perUnitNote', { count: applicantsCount, items: required.length }) : ''}
        {canEdit ? T('pages.deliveryExec.docs.editorNote') : T('pages.deliveryExec.docs.readOnlyNote')}
      </div>
      <Table
        size="small"
        rowKey="key"
        pagination={false}
        dataSource={rows}
        columns={[
          ...(isPerUnit ? [{
            title: T('pages.deliveryExec.docs.colApplicant'),
            dataIndex: 'unitKey',
            width: 80,
            render: (uk: string) => <Tag color="blue">#{uk}</Tag>,
          }] : []),
          {
            title: T('pages.deliveryExec.docs.colItem'),
            dataIndex: ['doc', 'name'],
            render: (_: any, row: RowItem) => (
              <span>
                {row.existing && (row.existing.file_path || row.existing.text_value)
                  ? <Tag color="green" style={{ marginInlineEnd: 6 }}>{T('pages.deliveryExec.docs.submitted')}</Tag>
                  : <Tag color="default" style={{ marginInlineEnd: 6 }}>{T('pages.deliveryExec.docs.pending')}</Tag>}
                {tr(row.doc.name)}
              </span>
            ),
          },
          {
            title: T('pages.deliveryExec.docs.colType'),
            dataIndex: ['doc', 'type'],
            width: 70,
            render: (t: string) => t === 'file' ? T('pages.deliveryExec.docs.typeFile') : T('pages.deliveryExec.docs.typeText'),
          },
          {
            title: T('pages.deliveryExec.docs.colContent'),
            render: (_: any, row: RowItem) => {
              const doc = row.existing;
              if (row.doc.type === 'file') {
                if (doc?.file_path) {
                  return (
                    <a href={`${API_BASE_URL}?action=serveFile&path=${encodeURIComponent(doc.file_path)}`} target="_blank" rel="noreferrer">
                      <FileOutlined /> {doc.file_name || T('pages.deliveryExec.docs.downloadFile')}
                    </a>
                  );
                }
                return <span style={{ color: '#bfbfbf', fontSize: 12 }}>—</span>;
              }
              if (canEdit) {
                return (
                  <Input.TextArea
                    rows={1}
                    autoSize={{ minRows: 1, maxRows: 4 }}
                    value={textDraft[row.key] ?? doc?.text_value ?? ''}
                    onChange={(e) => setTextDraft({ ...textDraft, [row.key]: e.target.value })}
                    placeholder={T('pages.deliveryExec.docs.placeholderText', { name: tr(row.doc.name) })}
                  />
                );
              }
              return <span style={{ whiteSpace: 'pre-wrap', color: '#333', fontSize: 13 }}>{doc?.text_value || <span style={{ color: '#bfbfbf' }}>—</span>}</span>;
            },
          },
          {
            title: T('pages.deliveryExec.docs.colAction'),
            width: 130,
            render: (_: any, row: RowItem) => {
              const doc = row.existing;
              if (!canEdit) return null;
              if (row.doc.type === 'file') {
                return (
                  <Upload
                    name="file"
                    action={`${API_BASE_URL}?action=uploadOpportunityDocument`}
                    headers={{ Authorization: `Bearer ${token}` }}
                    data={{ opportunity_id: oppId, product_id: productId, doc_name: row.doc.name, unit_key: row.unitKey }}
                    showUploadList={false}
                    multiple={false}
                    onChange={(info) => {
                      if (info.file.status === 'done') {
                        const res: any = info.file.response;
                        if (res?.success !== false) { message.success(T('pages.deliveryExec.docs.uploadOk')); onChange && onChange(); }
                        else message.error(res?.errorMessage || T('pages.deliveryExec.docs.uploadFail'));
                      } else if (info.file.status === 'error') {
                        message.error(`${info.file.name} ${T('pages.deliveryExec.docs.uploadFail')}`);
                      }
                    }}
                  >
                    <Button size="small" icon={<UploadOutlined />}>
                      {doc?.file_path ? T('pages.deliveryExec.docs.btnReplace') : T('pages.deliveryExec.docs.btnUpload')}
                    </Button>
                  </Upload>
                );
              }
              return (
                <Button size="small" type="primary" onClick={() => saveText(row.doc, row.unitKey)}>
                  {doc ? T('pages.deliveryExec.docs.btnUpdate') : T('pages.deliveryExec.docs.btnSave')}
                </Button>
              );
            },
          },
        ]}
      />
    </div>
  );
};

/**
 * 多申请人（per_unit 签证）：一个任务承载 N 个申请人，每人独立护照 + 文件集。
 * applicants JSON: [{ idx, name, passport, status, files: {evisa, itk, itas}, notes }]
 */
const DOC_KINDS: { key: string; label: string; color: string }[] = [
  { key: 'evisa', label: 'eVISA', color: 'blue' },
  { key: 'itk', label: 'ITK', color: 'green' },
  { key: 'itas', label: 'ITAS', color: 'purple' },
];

const ApplicantsCard: React.FC<{ taskId: number; applicantsJson: any; readOnly: boolean; onChange?: () => void }> = ({ taskId, applicantsJson, readOnly, onChange }) => {
  const intl = useIntl();
  const token = localStorage.getItem('token') || '';
  const [list, setList] = useState<any[]>(() => {
    try {
      const a = typeof applicantsJson === 'string' ? JSON.parse(applicantsJson || '[]') : (applicantsJson || []);
      return Array.isArray(a) ? a : [];
    } catch { return []; }
  });
  useEffect(() => {
    try {
      const a = typeof applicantsJson === 'string' ? JSON.parse(applicantsJson || '[]') : (applicantsJson || []);
      setList(Array.isArray(a) ? a : []);
    } catch { setList([]); }
  }, [applicantsJson]);

  // ⚠️ 所有 hook 必须放在任何条件 return 之前，否则 list 由空变非空时 hook 数变化触发 React #310
  const [syncing, setSyncing] = useState(false);

  if (!list || list.length === 0) return null; // 非 per_unit 任务直接不显示

  const saveDraft = async (next: any[]) => {
    setList(next);
    try {
      const res: any = await updateApplicants(taskId, next);
      if (res?.success !== false) { onChange && onChange(); }
      else message.error(res?.errorMessage || intl.formatMessage({ id: 'common.saveFail' }));
    } catch (e: any) { message.error(e?.message || intl.formatMessage({ id: 'common.saveFail' })); }
  };

  const patchApplicant = (idx: number, patch: any) => {
    const next = list.map((a) => a.idx === idx ? { ...a, ...patch } : a);
    saveDraft(next);
  };

  const doneCountForKind = (k: string) => list.filter((a) => a.files && a.files[k]).length;
  const handleSyncFromPassports = async () => {
    setSyncing(true);
    try {
      const r: any = await syncApplicantsFromPassports(taskId);
      if (r?.success) {
        const ok = (r.updated || 0);
        const total = (r.total || list.length);
        const stats = r.stats || {};
        const errors: string[] = r.errors || [];
        const hints: string[] = r.hint || [];
        if (Array.isArray(r.applicants)) setList(r.applicants);
        onChange && onChange();

        // 诊断 Modal
        Modal.info({
          title: ok > 0
            ? intl.formatMessage({ id: 'pages.deliveryExec.sync.title.syncedSome' }, { ok, total })
            : intl.formatMessage({ id: 'pages.deliveryExec.sync.title.none' }),
          width: 640,
          content: (
            <div style={{ fontSize: 13, lineHeight: 1.7 }}>
              <div style={{ marginBottom: 8 }}>
                {intl.formatMessage(
                  { id: 'pages.deliveryExec.sync.scanStats' },
                  { scanned: stats.scanned ?? 0, hit: stats.passport_docs ?? 0, ok }
                )}
              </div>
              {(stats.no_unit_key > 0 || stats.qi_mismatch > 0 || stats.idx_overflow > 0 || stats.unit_mismatch > 0) && (
                <div style={{ marginBottom: 8 }}>
                  <b>{intl.formatMessage({ id: 'pages.deliveryExec.sync.skipReasons' })}</b>：
                  {stats.no_unit_key > 0 ? <div>{intl.formatMessage({ id: 'pages.deliveryExec.sync.skip.noUnit' }, { n: stats.no_unit_key })}</div> : null}
                  {stats.unit_mismatch > 0 ? <div>{intl.formatMessage({ id: 'pages.deliveryExec.sync.skip.unitMismatch' }, { n: stats.unit_mismatch })}</div> : null}
                  {stats.qi_mismatch > 0 ? <div>{intl.formatMessage({ id: 'pages.deliveryExec.sync.skip.qiMismatch' }, { n: stats.qi_mismatch })}</div> : null}
                  {stats.idx_overflow > 0 ? <div>{intl.formatMessage({ id: 'pages.deliveryExec.sync.skip.idxOverflow' }, { n: stats.idx_overflow })}</div> : null}
                </div>
              )}
              {stats.auto_claimed > 0 && (
                <div style={{ background: '#f6ffed', border: '1px solid #b7eb8f', padding: '8px 12px', borderRadius: 4, color: '#389e0d', marginBottom: 8 }}>
                  {intl.formatMessage({ id: 'pages.deliveryExec.sync.autoClaimed' })}
                </div>
              )}
              {hints.length > 0 && (
                <div style={{ marginBottom: 8 }}>
                  <b>{intl.formatMessage({ id: 'pages.deliveryExec.sync.unmatchedTitle' })}</b>：
                  <ul style={{ paddingLeft: 18, margin: 0 }}>
                    {hints.map((h, i) => <li key={i} style={{ color: '#666' }}>{h}</li>)}
                  </ul>
                </div>
              )}
              {errors.length > 0 && (
                <div style={{ marginBottom: 8 }}>
                  <b style={{ color: '#cf1322' }}>{intl.formatMessage({ id: 'pages.deliveryExec.sync.errorsTitle' })}</b>：
                  <ul style={{ paddingLeft: 18, margin: 0 }}>
                    {errors.map((e, i) => <li key={i} style={{ color: '#cf1322' }}>{e}</li>)}
                  </ul>
                </div>
              )}
              {ok === 0 && stats.passport_docs === 0 && (
                <div style={{ background: '#fffbe6', border: '1px solid #ffe58f', padding: '8px 12px', borderRadius: 4, color: '#d46b08' }}>
                  {intl.formatMessage({ id: 'pages.deliveryExec.sync.warnNoPassport' })}
                </div>
              )}
              {ok === 0 && stats.passport_docs > 0 && stats.no_unit_key === stats.passport_docs && (
                <div style={{ background: '#fffbe6', border: '1px solid #ffe58f', padding: '8px 12px', borderRadius: 4, color: '#d46b08' }}>
                  {intl.formatMessage({ id: 'pages.deliveryExec.sync.warnNoUnitKey' })}
                </div>
              )}
            </div>
          ),
          okText: intl.formatMessage({ id: 'pages.deliveryExec.sync.ack' }),
        });
      } else {
        message.error(r?.errorMessage || intl.formatMessage({ id: 'common.saveFail' }));
      }
    } catch (e: any) {
      message.error(e?.message || intl.formatMessage({ id: 'common.saveFail' }));
    } finally {
      setSyncing(false);
    }
  };

  return (
    <div style={{ marginTop: 24 }}>
      <Typography.Title level={5} style={{ margin: 0, display: 'flex', alignItems: 'center', flexWrap: 'wrap' }}>
        <span>{intl.formatMessage({ id: 'pages.deliveryExec.applicantCard.title' })}</span>
        <Tag color="blue" style={{ marginLeft: 8 }}>
          {list.length} {intl.formatMessage({ id: 'pages.deliveryExec.applicantCard.peopleSuffix' })}
        </Tag>
        {DOC_KINDS.map((k) => (
          <Tag key={k.key} color={doneCountForKind(k.key) === list.length ? 'green' : 'default'} style={{ marginLeft: 4 }}>
            {k.label} {doneCountForKind(k.key)}/{list.length}
          </Tag>
        ))}
        {!readOnly && (
          <Button
            size="small"
            type="primary"
            ghost
            loading={syncing}
            onClick={handleSyncFromPassports}
            style={{ marginLeft: 'auto' }}
          >
            {intl.formatMessage({ id: 'pages.deliveryExec.applicantCard.syncBtn' })}
          </Button>
        )}
      </Typography.Title>
      <div style={{ color: '#999', fontSize: 12, margin: '4px 0 12px' }}>
        {intl.formatMessage({ id: 'pages.deliveryExec.applicantCard.helpLine1' })}
        {' '}
        {intl.formatMessage({ id: 'pages.deliveryExec.applicantCard.helpLine2' })}
      </div>
      <div style={{ overflowX: 'auto' }}>
        <table style={{ width: '100%', fontSize: 13, borderCollapse: 'collapse' }}>
          <thead>
            <tr style={{ background: '#fafafa' }}>
              <th style={{ padding: '8px 6px', border: '1px solid #f0f0f0', width: 40 }}>#</th>
              <th style={{ padding: '8px 6px', border: '1px solid #f0f0f0', minWidth: 110 }}>{intl.formatMessage({ id: 'pages.deliveryExec.col.nameZh' })}</th>
              <th style={{ padding: '8px 6px', border: '1px solid #f0f0f0', minWidth: 140 }}>{intl.formatMessage({ id: 'pages.deliveryExec.col.namePinyin' })}</th>
              <th style={{ padding: '8px 6px', border: '1px solid #f0f0f0', minWidth: 140 }}>{intl.formatMessage({ id: 'pages.deliveryExec.col.passport' })}</th>
              {DOC_KINDS.map((k) => (
                <th key={k.key} style={{ padding: '8px 6px', border: '1px solid #f0f0f0', minWidth: 140 }}>{k.label}</th>
              ))}
              <th style={{ padding: '8px 6px', border: '1px solid #f0f0f0', minWidth: 140 }}>{intl.formatMessage({ id: 'pages.deliveryExec.col.notes' })}</th>
            </tr>
          </thead>
          <tbody>
            {list.map((a) => (
              <tr key={a.idx}>
                <td style={{ padding: '6px', border: '1px solid #f0f0f0', textAlign: 'center', color: '#888' }}>{a.idx}</td>
                <td style={{ padding: '6px', border: '1px solid #f0f0f0' }}>
                  <Input
                    size="small"
                    value={a.name_zh ?? a.name ?? ''}
                    disabled={readOnly}
                    placeholder=""
                    onChange={(e) => setList(list.map((x) => x.idx === a.idx ? { ...x, name_zh: e.target.value, name: e.target.value || x.name_pinyin || '' } : x))}
                    onBlur={(e) => patchApplicant(a.idx, { name_zh: e.target.value, name: e.target.value || a.name_pinyin || '' })}
                  />
                </td>
                <td style={{ padding: '6px', border: '1px solid #f0f0f0' }}>
                  <Input
                    size="small"
                    value={a.name_pinyin ?? ''}
                    disabled={readOnly}
                    placeholder=""
                    onChange={(e) => setList(list.map((x) => x.idx === a.idx ? { ...x, name_pinyin: e.target.value } : x))}
                    onBlur={(e) => patchApplicant(a.idx, { name_pinyin: e.target.value })}
                  />
                </td>
                <td style={{ padding: '6px', border: '1px solid #f0f0f0' }}>
                  <Input
                    size="small"
                    value={a.passport || ''}
                    disabled={readOnly}
                    placeholder=""
                    onChange={(e) => setList(list.map((x) => x.idx === a.idx ? { ...x, passport: e.target.value } : x))}
                    onBlur={(e) => patchApplicant(a.idx, { passport: e.target.value })}
                  />
                </td>
                {DOC_KINDS.map((k) => {
                  const f = a.files && a.files[k.key];
                  return (
                    <td key={k.key} style={{ padding: '6px', border: '1px solid #f0f0f0' }}>
                      {f ? (
                        <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                          <a href={`${API_BASE_URL}?action=serveFile&path=${encodeURIComponent(f.path)}`} target="_blank" rel="noreferrer" style={{ maxWidth: 100, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                            {f.name || intl.formatMessage({ id: 'pages.deliveryExec.applicantCard.fileFallback' })}
                          </a>
                          {!readOnly && (
                            <Popconfirm title={intl.formatMessage({ id: 'pages.deliveryExec.applicantCard.confirmDeleteFile' })} onConfirm={async () => {
                              const res: any = await deleteApplicantFile(taskId, a.idx, k.key);
                              if (res?.success !== false) { onChange && onChange(); } else message.error(res?.errorMessage || intl.formatMessage({ id: 'common.deleteFail' }));
                            }}>
                              <a style={{ color: '#ff4d4f', fontSize: 12 }}>{intl.formatMessage({ id: 'pages.deliveryExec.applicantCard.btnDelete' })}</a>
                            </Popconfirm>
                          )}
                        </div>
                      ) : (
                        !readOnly ? (
                          <Upload
                            name="file"
                            action={`${API_BASE_URL}?action=uploadApplicantFile`}
                            headers={{ Authorization: `Bearer ${token}` }}
                            data={{ task_id: taskId, idx: a.idx, kind: k.key }}
                            showUploadList={false}
                            multiple={false}
                            onChange={(info) => {
                              if (info.file.status === 'done') {
                                const r: any = info.file.response;
                                if (r?.success !== false) { message.success(intl.formatMessage({ id: 'common.uploadOk' })); onChange && onChange(); }
                                else message.error(r?.errorMessage || intl.formatMessage({ id: 'common.uploadFail' }));
                              } else if (info.file.status === 'error') {
                                message.error(`${info.file.name} ${intl.formatMessage({ id: 'common.uploadFail' })}`);
                              }
                            }}
                          >
                            <Button size="small" icon={<UploadOutlined />}>{intl.formatMessage({ id: 'pages.deliveryExec.applicantCard.btnUpload' })}</Button>
                          </Upload>
                        ) : <span style={{ color: '#bbb' }}>-</span>
                      )}
                    </td>
                  );
                })}
                <td style={{ padding: '6px', border: '1px solid #f0f0f0' }}>
                  <Input
                    size="small"
                    value={a.notes || ''}
                    disabled={readOnly}
                    onChange={(e) => setList(list.map((x) => x.idx === a.idx ? { ...x, notes: e.target.value } : x))}
                    onBlur={(e) => patchApplicant(a.idx, { notes: e.target.value })}
                  />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
};

const VendorPortalPanel: React.FC<{ taskId: number; onDelta?: () => void }> = ({ taskId, onDelta }) => {
  const intl = useIntl();
  const T = (id: string, values?: Record<string, any>) => intl.formatMessage({ id }, values);
  const [token, setToken] = useState('');
  const [password, setPassword] = useState('');
  const [enabled, setEnabled] = useState(false);
  const [uploads, setUploads] = useState<any[]>([]);
  const [loading, setLoading] = useState(false);
  const [instructions, setInstructions] = useState('');
  const [rejectOpen, setRejectOpen] = useState(false);
  const [rejectId, setRejectId] = useState<number | null>(null);
  const [rejectReason, setRejectReason] = useState('');

  const load = async () => {
    setLoading(true);
    try {
      const r: any = await getVendorPortal(taskId);
      if (r?.success) {
        setToken(r.token || '');
        setPassword(r.password || '');
        setEnabled(!!r.enabled);
      }
      const ru: any = await listVendorUploads(taskId);
      if (ru?.success) setUploads(ru.data || []);
      // 再拉一次任务详情拿 vendor_instructions
      const r2 = await fetch(`${API_BASE_URL}?action=getDeliveryTaskDetail&id=${taskId}`, {
        headers: { Authorization: `Bearer ${localStorage.getItem('token')}` },
      }).then((x) => x.json());
      if (r2?.success) setInstructions(r2.data?.vendor_instructions || '');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { load(); /* eslint-disable-next-line */ }, [taskId]);

  const generate = async (regenerate = false) => {
    const r: any = await generateVendorPortal(taskId, regenerate);
    if (r?.success) {
      setToken(r.token);
      setPassword(r.password);
      setEnabled(true);
      message.success(regenerate ? T('pages.deliveryExec.vendor.regenerated') : T('pages.deliveryExec.vendor.generated'));
    }
  };

  const portalUrl = token ? `${window.location.origin}/supplier-portal?token=${token}` : '';

  const saveInstructions = async () => {
    await updateVendorInstructions(taskId, instructions);
    message.success(T('pages.deliveryExec.vendor.instructionsSaved'));
  };

  const doApprove = async (id: number) => {
    const r: any = await approveVendorUpload(id);
    if (r?.success) { message.success(T('pages.deliveryExec.vendor.approved')); load(); onDelta && onDelta(); }
    else message.error(r?.errorMessage || T('pages.deliveryExec.vendor.opFail'));
  };

  const doReject = async () => {
    if (!rejectId || !rejectReason.trim()) { message.warning(T('pages.deliveryExec.vendor.rejectReasonRequired')); return; }
    const r: any = await rejectVendorUpload(rejectId, rejectReason.trim());
    if (r?.success) { message.success(T('pages.deliveryExec.vendor.rejected')); setRejectOpen(false); setRejectId(null); setRejectReason(''); load(); }
    else message.error(r?.errorMessage || T('pages.deliveryExec.vendor.opFail'));
  };

  const pending = uploads.filter((u) => u.status === 'pending');

  return (
    <>
      <Typography.Title level={5} style={{ marginTop: 24 }}>{T('pages.deliveryExec.vendor.title')}</Typography.Title>
      <Card size="small" bordered style={{ background: '#fafbff' }}>
        {!token ? (
          <div>
            <div style={{ color: '#666', marginBottom: 8 }}>
              {T('pages.deliveryExec.vendor.intro')}
            </div>
            <Button type="primary" onClick={() => generate(false)} loading={loading}>{T('pages.deliveryExec.vendor.btnGenerate')}</Button>
          </div>
        ) : (
          <div>
            <div style={{ display: 'flex', gap: 12, alignItems: 'center', marginBottom: 8 }}>
              <span style={{ fontSize: 12, color: '#999' }}>{T('pages.deliveryExec.vendor.linkLabel')}</span>
              <Input value={portalUrl} readOnly style={{ flex: 1, fontFamily: 'monospace' }} />
              <Button onClick={() => window.open(`${portalUrl}&p=${encodeURIComponent(password)}`, '_blank')}>{T('pages.deliveryExec.vendor.btnOpen')}</Button>
              <Button type="primary" onClick={() => {
                navigator.clipboard.writeText(`${portalUrl}&p=${encodeURIComponent(password)}`);
                message.success(T('pages.deliveryExec.vendor.urlCopied'));
              }}>{T('pages.deliveryExec.vendor.btnCopyUrl')}</Button>
            </div>
            <div style={{ display: 'flex', gap: 12, alignItems: 'center', marginBottom: 8 }}>
              <span style={{ fontSize: 12, color: '#999' }}>{T('pages.deliveryExec.vendor.passwordLabel')}</span>
              <Input value={password} readOnly style={{ width: 180, fontFamily: 'monospace' }} />
              <Button onClick={() => { navigator.clipboard.writeText(password); message.success(T('pages.deliveryExec.vendor.pwdCopied')); }}>{T('pages.deliveryExec.vendor.btnCopyPwd')}</Button>
              <Button danger onClick={() => generate(true)}>{T('pages.deliveryExec.vendor.btnRegen')}</Button>
            </div>
            <div style={{ marginTop: 12 }}>
              <div style={{ fontSize: 12, color: '#999', marginBottom: 4 }}>{T('pages.deliveryExec.vendor.instructionsTitle')}</div>
              <Input.TextArea
                rows={3}
                value={instructions}
                onChange={(e) => setInstructions(e.target.value)}
                placeholder={T('pages.deliveryExec.vendor.instructionsPlaceholder')}
              />
              <Button size="small" style={{ marginTop: 6 }} onClick={saveInstructions}>{T('pages.deliveryExec.vendor.btnSaveInstructions')}</Button>
            </div>
            <Divider style={{ margin: '12px 0' }} />
            <div>
              <div style={{ fontSize: 12, color: '#666', marginBottom: 8 }}>
                {T('pages.deliveryExec.vendor.uploadsSummary', {
                  n: uploads.length,
                  p: <b key="p" style={{ color: pending.length ? '#fa8c16' : '#52c41a' }}>{pending.length}</b>,
                })}
              </div>
              {uploads.length === 0 ? (
                <Empty description={T('pages.deliveryExec.vendor.empty')} />
              ) : (
                <List
                  size="small"
                  dataSource={uploads}
                  renderItem={(u: any) => (
                    <List.Item
                      actions={
                        u.status === 'pending' ? [
                          <a key="ok" onClick={() => doApprove(u.id)}>{T('pages.deliveryExec.vendor.btnApprove')}</a>,
                          <a key="no" style={{ color: '#ff4d4f' }} onClick={() => { setRejectId(u.id); setRejectOpen(true); }}>{T('pages.deliveryExec.vendor.btnReject')}</a>,
                          <a key="dl" href={`${API_BASE_URL}?action=serveFile&path=${encodeURIComponent(u.file_path)}`} target="_blank" rel="noreferrer">{T('common.download')}</a>,
                        ] : [
                          <a key="dl" href={`${API_BASE_URL}?action=serveFile&path=${encodeURIComponent(u.file_path)}`} target="_blank" rel="noreferrer">{T('common.download')}</a>,
                        ]
                      }
                    >
                      <List.Item.Meta
                        title={
                          <Space size={6} wrap>
                            <Tag color={u.status === 'pending' ? 'orange' : u.status === 'approved' ? 'green' : 'red'}>
                              {u.status === 'pending' ? '待审核' : u.status === 'approved' ? '已采纳' : '已驳回'}
                            </Tag>
                            {u.doc_name ? <Tag>{u.doc_name}</Tag> : null}
                            <span>{u.file_name}</span>
                          </Space>
                        }
                        description={
                          <span style={{ fontSize: 12, color: '#999' }}>
                            {u.uploaded_at}
                            {u.uploader_note ? ` · 备注：${u.uploader_note}` : ''}
                            {u.status === 'rejected' && u.review_notes ? `（驳回：${u.review_notes}）` : ''}
                          </span>
                        }
                      />
                    </List.Item>
                  )}
                />
              )}
            </div>
          </div>
        )}
      </Card>

      <Modal
        title={T('pages.deliveryExec.vendor.rejectTitle')}
        open={rejectOpen}
        onOk={doReject}
        onCancel={() => { setRejectOpen(false); setRejectReason(''); }}
        okText={T('pages.deliveryExec.vendor.btnReject')}
      >
        <Input.TextArea rows={3} value={rejectReason} onChange={(e) => setRejectReason(e.target.value)} placeholder={T('pages.deliveryExec.vendor.rejectReasonPlaceholder')} />
      </Modal>
    </>
  );
};

const DailyReports: React.FC<{
  taskId: number;
  reports: any[];
  currentUserId?: number;
  readOnly?: boolean;
  onChange: () => void;
}> = ({ taskId, reports, currentUserId, readOnly, onChange }) => {
  const intl = useIntl();
  const [content, setContent] = useState('');
  const [date, setDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [saving, setSaving] = useState(false);

  const submit = async () => {
    if (!content.trim()) {
      message.warning(intl.formatMessage({ id: 'pages.deliveryExec.reportContentRequired' }));
      return;
    }
    setSaving(true);
    try {
      const res: any = await submitDailyReport({ id: taskId, report_date: date, content: content.trim() });
      if (res.success) {
        message.success(intl.formatMessage({ id: 'pages.deliveryExec.reportSubmitted' }));
        setContent('');
        onChange();
      } else {
        message.error(res.errorMessage || intl.formatMessage({ id: 'pages.deliveryExec.submitFailed' }));
      }
    } finally {
      setSaving(false);
    }
  };

  const remove = async (rid: string) => {
    const res: any = await deleteDailyReport({ id: taskId, report_id: rid });
    if (res.success) {
      message.success(intl.formatMessage({ id: 'pages.deliveryExec.deletedMsg' }));
      onChange();
    } else {
      message.error(res.errorMessage || intl.formatMessage({ id: 'pages.deliveryExec.deleteFailedMsg' }));
    }
  };

  const sorted = [...reports].sort((a, b) => String(b.created_at || '').localeCompare(String(a.created_at || '')));

  return (
    <div>
      {!readOnly ? (
        <div style={{ padding: 12, background: '#fafafa', borderRadius: 4, marginBottom: 12 }}>
          <Space style={{ marginBottom: 8 }}>
            <span style={{ fontSize: 13, color: '#666' }}>{intl.formatMessage({ id: 'pages.deliveryExec.dateLabel' })}</span>
            <Input
              type="date"
              value={date}
              onChange={(e) => setDate(e.target.value)}
              style={{ width: 160 }}
              size="small"
            />
          </Space>
          <Input.TextArea
            rows={3}
            value={content}
            onChange={(e) => setContent(e.target.value)}
            placeholder={intl.formatMessage({ id: 'pages.deliveryExec.reportPlaceholder' })}
          />
          <div style={{ marginTop: 8, textAlign: 'right' }}>
            <Button type="primary" size="small" loading={saving} onClick={submit}>
              {intl.formatMessage({ id: 'pages.deliveryExec.submitReport' })}
            </Button>
          </div>
        </div>
      ) : null}

      {sorted.length === 0 ? (
        <Empty description={intl.formatMessage({ id: 'pages.deliveryExec.noReports' })} />
      ) : (
        <List
          size="small"
          dataSource={sorted}
          renderItem={(r: any) => (
            <List.Item
              actions={
                !readOnly && (r.author_id === currentUserId)
                  ? [
                      <Popconfirm
                        key="del"
                        title={intl.formatMessage({ id: 'pages.deliveryExec.confirmDeleteReport' })}
                        onConfirm={() => remove(r.id)}
                      >
                        <a style={{ color: '#ff4d4f' }}>
                          <DeleteOutlined />
                        </a>
                      </Popconfirm>,
                    ]
                  : []
              }
            >
              <List.Item.Meta
                title={
                  <Space>
                    <Tag color="blue">{r.date}</Tag>
                    <span style={{ fontSize: 13 }}>{r.author_name || '-'}</span>
                    <span style={{ color: '#999', fontSize: 12 }}>{r.created_at}</span>
                  </Space>
                }
                description={
                  <div style={{ whiteSpace: 'pre-wrap', color: '#333', marginTop: 4 }}>{r.content}</div>
                }
              />
            </List.Item>
          )}
        />
      )}
    </div>
  );
};

export default DeliveryExec;
