import {
  getOpportunities, saveOpportunity, deleteOpportunity, getQuotationItems, saveQuotationItems, getQuotationPriceLogs,
  getCustomers, getProducts, getOpportunityFiles, deleteOpportunityFile,
  getOpportunityPayments, createOpportunityPayment, deleteOpportunityPayment, updateOpportunityPayment, revokeOpportunityPayment,
  getPaymentAccounts, updateOpportunityStage,
  getOpportunityDocuments, saveOpportunityDocument, deleteOpportunityDocument,
  updateProductDocuments, createDeliveryTasks, confirmStartDelivery,
  claimOpportunity, transferOpportunity, getSalesUsers, revertOpportunityToDeveloping,
  markOpportunityLost,
  getOpportunitySummary,
  generateCustomerPortal, getCustomerPortal,
  getOpportunityFollowups, addOpportunityFollowup, deleteOpportunityFollowup,
  translateBatch,
  getDeliveryTasks,
  syncApplicantsFromPassports,
  checkCustomerOpenOpportunities,
  requestTermination, getTerminationByOpp,
} from '@/services/api';
import { API_BASE_URL } from '@/services/config';
import type { ActionType, ProColumns } from '@ant-design/pro-components';
import { ProTable, ModalForm, ProFormText, ProFormSelect, ProFormTextArea, ProFormDigit, ProFormDependency } from '@ant-design/pro-components';
import { useIntl, useModel, history } from '@umijs/max';
import {
  Button, message, Space, Tag, Drawer, Table, InputNumber, Input, Select, Modal, Steps,
  Popconfirm, Popover, Upload, Card, Descriptions, Form, Radio, Divider, List, Typography, Row, Col, Image, Cascader, Tooltip,
  Timeline, Spin, Empty, Progress, DatePicker, Alert, Segmented, Switch,
} from 'antd';
import dayjs from 'dayjs';
import quarterOfYear from 'dayjs/plugin/quarterOfYear';
dayjs.extend(quarterOfYear);
import { PlusOutlined, DeleteOutlined, UploadOutlined, InboxOutlined, FileTextOutlined, CheckCircleOutlined, ClockCircleOutlined, EditOutlined, SwapOutlined, UserAddOutlined, EyeOutlined, LockOutlined, GlobalOutlined, ArrowUpOutlined, ArrowDownOutlined, DollarOutlined, FieldTimeOutlined, QuestionCircleOutlined, PieChartOutlined, CloseCircleOutlined } from '@ant-design/icons';
import { PassportUploadButton, PassportExampleButton, isPassportDoc } from '@/components/PassportValidator';
import { isItkDocument, validateItkFile } from '@/components/ItkValidator';
import SchemaSection from './SchemaSection';
import DocChangeLog from '@/components/DocChangeLog';
import React, { useRef, useState, useCallback, useEffect } from 'react';

const { Dragger } = Upload;
const { Text } = Typography;

// 印尼盾原值动辄 7~10 位太挤，统一简写并取整：
//   < 1000 juta → "12jt"
//   ≥ 1000 juta → 用 miliar/M 表示 "1M"、"23M"
const fmtIdrJt = (n: number): string => {
  const jt = Number(n || 0) / 1_000_000;
  if (jt >= 1000) return `${Math.round(jt / 1000).toLocaleString()}M`;
  return `${Math.round(jt).toLocaleString()}jt`;
};

// 人民币缩写：
//   < 1 万 → 原值 "1,234"
//   < 100 万 → "12万"
//   ≥ 100 万 → "1百万"、"23百万"
const fmtCnyShort = (n: number): string => {
  const num = Number(n || 0);
  if (num >= 1_000_000) return `${Math.round(num / 1_000_000).toLocaleString()}百万`;
  if (num >= 10_000) return `${Math.round(num / 10_000).toLocaleString()}万`;
  return num.toLocaleString();
};

// Tax config per payment method (labels resolved in component via i18n)
const taxConfigs: Record<string, { labelKey: string; rate: number; type: string; formula?: string }[]> = {
  rmb_public: [{ labelKey: 'pages.opportunities.invoice.tax.rmb1pctCustomer', rate: 0.01, type: 'rmb_1pct', formula: 'customer_rmb' }],
  rmb_private: [{ labelKey: 'pages.opportunities.invoice.tax.zero', rate: 0, type: 'none' }],
  rmb_public_qr: [{ labelKey: 'pages.opportunities.invoice.tax.rmb1pctCustomer', rate: 0.01, type: 'rmb_1pct', formula: 'customer_rmb' }],
  rmb_private_qr: [{ labelKey: 'pages.opportunities.invoice.tax.zero', rate: 0, type: 'none' }],
  idr_public: [
    { labelKey: 'pages.opportunities.invoice.tax.idrCustomerOpt', rate: 0, type: 'idr_customer_tax', formula: 'customer' },
    { labelKey: 'pages.opportunities.invoice.tax.idrCompanyOpt', rate: 0.02, type: 'idr_company_tax' },
  ],
  idr_private: [{ labelKey: 'pages.opportunities.invoice.tax.zero', rate: 0, type: 'none' }],
  idr_qr: [{ labelKey: 'pages.opportunities.invoice.tax.zero', rate: 0, type: 'none' }],
};

const TEAM_LABEL: Record<string, string> = {
  visa_team: '签证组', legal_team: '法务组', tax_team: '财税组', finance_team: '财务组', executor: '执行',
};

const safeParseList = (v: any): any[] => {
  if (Array.isArray(v)) return v;
  if (typeof v !== 'string' || !v) return [];
  try { const j = JSON.parse(v); return Array.isArray(j) ? j : []; } catch { return []; }
};

const DeliveringPopover: React.FC<{ oppId: number; children: React.ReactNode }> = ({ oppId, children }) => {
  const [open, setOpen] = React.useState(false);
  const [loading, setLoading] = React.useState(false);
  const [tasks, setTasks] = React.useState<any[] | null>(null);
  const load = async () => {
    if (tasks !== null || loading) return;
    setLoading(true);
    try {
      const res: any = await getDeliveryTasks({ opportunity_id: oppId });
      // 隐藏已取消的任务（商机终止审批后自动 cancel 的那些，不再列出来）
      const list = (res?.data || []).filter((t: any) => t.status !== 'cancelled');
      setTasks(list);
    } catch { setTasks([]); }
    finally { setLoading(false); }
  };
  const content = (
    <div style={{ width: 360, maxHeight: 360, overflowY: 'auto' }}>
      {loading && <div style={{ textAlign: 'center', padding: 16 }}><Spin size="small" /></div>}
      {!loading && tasks && tasks.length === 0 && <div style={{ color: '#999' }}>暂无交付任务</div>}
      {!loading && tasks && tasks.map((t: any) => {
        const steps = safeParseList(t.delivery_steps);
        const prog = safeParseList(t.step_progress);
        const total = steps.length;
        const done = prog.filter((x: any) => x?.status === 'done').length;
        const pct = total > 0 ? Math.round((done / total) * 100) : 0;
        const team = TEAM_LABEL[t.assigned_team] || t.assigned_team || '';
        const who = t.assigned_to_name || '未分配';
        return (
          <div key={t.id} style={{ padding: '8px 0', borderBottom: '1px solid #f0f0f0' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12, marginBottom: 4 }}>
              <span style={{ flex: 1, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{t.service_name}</span>
              <span style={{ color: '#1677ff', marginLeft: 8 }}>{team} · {who}</span>
            </div>
            <Progress percent={pct} size="small" style={{ margin: 0 }} />
            <div style={{ fontSize: 11, color: '#999' }}>{done}/{total} 步</div>
          </div>
        );
      })}
    </div>
  );
  return (
    <Popover
      content={content}
      title="交付进展"
      trigger="hover"
      mouseEnterDelay={0.2}
      open={open}
      onOpenChange={(v) => { setOpen(v); if (v) load(); }}
      overlayStyle={{ zIndex: 1100 }}
    >
      {children}
    </Popover>
  );
};

const Opportunities: React.FC = () => {
  const intl = useIntl();
  const t = (id: string, values?: Record<string, any>) => intl.formatMessage({ id }, values);
  const statusOptions = [
    { label: t('pages.opportunities.status.developing'), value: 'developing', color: 'processing' },
    { label: t('pages.opportunities.status.signed'), value: 'signed', color: 'cyan' },
    { label: t('pages.opportunities.status.delivering'), value: 'delivering', color: 'warning' },
    { label: t('pages.opportunities.status.pendingPayment'), value: 'pending_payment', color: 'orange' },
    { label: t('pages.opportunities.status.completed'), value: 'completed', color: 'success' },
    { label: '已终止', value: 'terminated', color: 'red' },
    // 虚拟值：实质推进过的（交付中 + 待收尾款 + 已完结），排除所有开发中商机
    { label: '已成交（排除开发中）', value: 'closed', color: 'default' },
  ];
  const paymentMethodLabels: Record<string, string> = {
    rmb_public: t('pages.opportunities.invoice.method.rmbPublic'),
    rmb_private: t('pages.opportunities.invoice.method.rmbPrivate'),
    rmb_public_qr: t('pages.opportunities.invoice.method.rmbPublicQr'),
    rmb_private_qr: t('pages.opportunities.invoice.method.rmbPrivateQr'),
    idr_public: t('pages.opportunities.invoice.method.idrPublic'),
    idr_private: t('pages.opportunities.invoice.method.idrPrivate'),
    idr_qr: t('pages.opportunities.invoice.method.idrQr'),
  };
  const { initialState } = useModel('@@initialState');
  const currentUser = initialState?.currentUser;
  const actionRef = useRef<ActionType>();
  const [modalOpen, setModalOpen] = useState(false);
  const [currentRow, setCurrentRow] = useState<API.Opportunity | undefined>();
  // 防重复录入：当前选中客户名下 10 天内的进行中商机
  const [dupOpps, setDupOpps] = useState<any[]>([]);
  const [dupChecking, setDupChecking] = useState(false);
  const [poolTab, setPoolTab] = useState<string>('private');
  const [recycleDays, setRecycleDays] = useState<number>(7);
  const [recycleEnabled, setRecycleEnabled] = useState<boolean>(true);
  // 顶部汇总：当前筛选下的商机总数 + 分币种总金额/已收款（不是当前页）+ 按状态拆分
  type StatusBucket = { status: string; count: number; cny: number; idr: number; paidCny: number; paidIdr: number };
  type CategoryBucket = { category: string; count: number; cny: number; idr: number };
  type ProductBucket = { category: string; productId: number; productName: string; count: number; cny: number; idr: number };
  type PopoverSummary = {
    count: number; cny: number; idr: number; paidCny: number; paidIdr: number;
    byStatus: StatusBucket[]; byCategory: CategoryBucket[]; byProduct: ProductBucket[];
    // 分类视图专属合计（应用 exclude_developing 后的真实总数）
    catTotal: { count: number; cny: number; idr: number };
  };
  const [summary, setSummary] = useState<{
    count: number; cny: number; idr: number; paidCny: number; paidIdr: number; byStatus: StatusBucket[]
  }>({ count: 0, cny: 0, idr: 0, paidCny: 0, paidIdr: 0, byStatus: [] });
  // Popover 专用：开 popover 时通过新端点拉（含 byCategory），可按销售单独筛
  const lastListParamsRef = useRef<any>({});
  const [popoverData, setPopoverData] = useState<PopoverSummary | null>(null);
  const [popoverLoading, setPopoverLoading] = useState(false);
  const [popoverTab, setPopoverTab] = useState<'status' | 'category'>('status');
  const [popoverOwnerEq, setPopoverOwnerEq] = useState<string>('');
  const [statsOpen, setStatsOpen] = useState(false);
  // 按服务分类视图：是否排除"开发中"未签约商机
  const [excludeDeveloping, setExcludeDeveloping] = useState(false);
  // 全视图：是否排除「代付美金单」（默认 true，开关关闭后纳入统计）
  const [excludeProxyPay, setExcludeProxyPay] = useState(true);
  const loadPopoverSummary = async (
    ownerEq: string,
    opts?: { excludeDeveloping?: boolean; includeProxyPay?: boolean },
  ) => {
    setPopoverLoading(true);
    try {
      const params: any = { ...lastListParamsRef.current };
      if (ownerEq) params.owner_eq = ownerEq;
      if (opts?.excludeDeveloping) params.exclude_developing = 1;
      if (opts?.includeProxyPay) params.include_proxy_pay = 1;
      const res: any = await getOpportunitySummary(params);
      const s = res?.summary || {};
      setPopoverData({
        count: Number(s.count || 0),
        cny: Number(s.cny || 0),
        idr: Number(s.idr || 0),
        paidCny: Number(s.paid_cny || 0),
        paidIdr: Number(s.paid_idr || 0),
        byStatus: Array.isArray(s.by_status) ? s.by_status.map((b: any) => ({
          status: String(b.status || ''),
          count: Number(b.count || 0),
          cny: Number(b.cny || 0),
          idr: Number(b.idr || 0),
          paidCny: Number(b.paid_cny || 0),
          paidIdr: Number(b.paid_idr || 0),
        })) : [],
        byCategory: Array.isArray(s.by_category) ? s.by_category.map((b: any) => ({
          category: String(b.category || ''),
          count: Number(b.count || 0),
          cny: Number(b.cny || 0),
          idr: Number(b.idr || 0),
        })) : [],
        byProduct: Array.isArray(s.by_product) ? s.by_product.map((b: any) => ({
          category: String(b.category || ''),
          productId: Number(b.product_id || 0),
          productName: String(b.product_name || ''),
          count: Number(b.count || 0),
          cny: Number(b.cny || 0),
          idr: Number(b.idr || 0),
        })) : [],
        catTotal: {
          count: Number(s.cat_total?.count || 0),
          cny: Number(s.cat_total?.cny || 0),
          idr: Number(s.cat_total?.idr || 0),
        },
      });
    } catch {
      setPopoverData(null);
    } finally {
      setPopoverLoading(false);
    }
  };
  const [salesUsers, setSalesUsers] = useState<{ id: number; name: string; role: string }[]>([]);
  // 商机新建/编辑客户下拉：mount 时一次性加载，label 包含 [群编号] 简称 全称 分组 全部别名供子串搜索
  const [customerOptions, setCustomerOptions] = useState<{ label: string; value: number }[]>([]);
  useEffect(() => {
    getCustomers({ pageSize: 2000 }).then((res: any) => {
      const opts = (res?.data || []).map((c: API.Customer) => {
        const gid = (c as any).group_id ? `[${(c as any).group_id}] ` : '';
        const short = c.short_name || '';
        const name = c.name || '';
        const group = c.group_name || '';
        const display = group || short || name;
        // 把所有别名拼进 label，用空格隔开 → 任一片段子串命中都能搜到
        const aliases = [short, name, group].filter((x) => x && x !== display).join(' ');
        return {
          label: `${gid}${display}${aliases ? ' ' + aliases : ''}`,
          value: c.id,
        };
      });
      setCustomerOptions(opts);
    }).catch(() => setCustomerOptions([]));
  }, []);
  const [transferModalOpen, setTransferModalOpen] = useState(false);
  const [transferTarget, setTransferTarget] = useState<string>('');
  const [transferOppId, setTransferOppId] = useState<number>(0);

  // Detail drawer state
  const [detailOpen, setDetailOpen] = useState(false);
  // 终止单
  const [termination, setTermination] = useState<any>(null);
  const [terminationModalOpen, setTerminationModalOpen] = useState(false);
  const [terminationForm] = Form.useForm();
  // 从交付撤回（退回开发中）的可选原因输入
  const [revertReason, setRevertReason] = useState('');
  // 标记为已流失
  const [lostModalOpen, setLostModalOpen] = useState(false);
  const [lostReason, setLostReason] = useState('');
  const [lostSubmitting, setLostSubmitting] = useState(false);
  const [detailOpp, setDetailOpp] = useState<API.Opportunity | undefined>();
  const [activeTab, setActiveTab] = useState('quotation');

  // Followups state
  const [followups, setFollowups] = useState<any[]>([]);
  const [followupInput, setFollowupInput] = useState('');
  const [followupsExpanded, setFollowupsExpanded] = useState(false);
  const loadFollowups = async (oppId: number) => {
    try {
      const res: any = await getOpportunityFollowups(oppId);
      setFollowups(res.data || []);
    } catch {
      setFollowups([]);
    }
  };
  const handleAddFollowup = async () => {
    if (!detailOpp || !followupInput.trim()) return;
    const res: any = await addOpportunityFollowup({
      opportunity_id: detailOpp.id,
      content: followupInput.trim(),
    });
    if (res.success) {
      setFollowupInput('');
      message.success(t('pages.opportunities.msg.followupAdded'));
      loadFollowups(detailOpp.id);
    } else {
      message.error(res.errorMessage || t('pages.opportunities.msg.addFail'));
    }
  };
  const handleDeleteFollowup = async (id: number) => {
    const res: any = await deleteOpportunityFollowup(id);
    if (res.success) {
      if (detailOpp) loadFollowups(detailOpp.id);
    } else {
      message.error(res.errorMessage || t('pages.opportunities.msg.deleteFail'));
    }
  };

  // Quotation state
  const [quotationItems, setQuotationItems] = useState<API.QuotationItem[]>([]);
  // 加载报价时的快照，用来在保存时与当前 quotationItems 对比，给"商机已进入交付"场景做改动 diff 提示
  const quotationOriginalRef = useRef<API.QuotationItem[]>([]);
  const [quotationLoading, setQuotationLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [products, setProducts] = useState<API.Product[]>([]);
  const [quotationCurrency, setQuotationCurrency] = useState<'CNY' | 'IDR'>('CNY');
  const [customerType, setCustomerType] = useState<'direct' | 'channel'>('direct');
  const [priceLogOpen, setPriceLogOpen] = useState(false);
  const [priceLogs, setPriceLogs] = useState<any[]>([]);
  const [priceLogLoading, setPriceLogLoading] = useState(false);

  // Drawer 打开时拉日志
  useEffect(() => {
    if (!priceLogOpen || !detailOpp?.id) return;
    setPriceLogLoading(true);
    getQuotationPriceLogs(detailOpp.id).then((r: any) => {
      if (r?.success) setPriceLogs(r.data || []);
    }).finally(() => setPriceLogLoading(false));
  }, [priceLogOpen, detailOpp?.id]);
  const [discountType, setDiscountType] = useState<'' | 'percent' | 'amount'>('');
  const [discountValue, setDiscountValue] = useState<number>(0);
  const [previewOpen, setPreviewOpen] = useState(false);
  const [portalModalOpen, setPortalModalOpen] = useState(false);
  const [portalInfo, setPortalInfoState] = useState<{ token: string; password: string; enabled?: number } | null>(null);
  const [portalLoading, setPortalLoading] = useState(false);
  const [notesEditIndex, setNotesEditIndex] = useState<number | null>(null);
  const [notesEditText, setNotesEditText] = useState<string>('');
  const notesTextAreaRef = useRef<any>(null);

  // Inline red marker: [R]...[/R]
  const RED_OPEN = '[R]';
  const RED_CLOSE = '[/R]';
  const hasRedMarkers = (raw?: string) => !!raw && raw.includes(RED_OPEN);
  const stripRedMarkers = (raw: string) =>
    raw.replace(/\[\/?R\]/g, '');
  const renderNotesSegments = (raw?: string): { text: string; red: boolean }[] => {
    const s = raw || '';
    if (!s) return [];
    const segs: { text: string; red: boolean }[] = [];
    const re = /\[R\]([\s\S]*?)\[\/R\]/g;
    let last = 0;
    let m: RegExpExecArray | null;
    while ((m = re.exec(s)) !== null) {
      if (m.index > last) segs.push({ text: s.slice(last, m.index), red: false });
      segs.push({ text: m[1], red: true });
      last = m.index + m[0].length;
    }
    if (last < s.length) segs.push({ text: s.slice(last), red: false });
    return segs;
  };
  const wrapSelectionRed = () => {
    const ta: HTMLTextAreaElement | undefined = notesTextAreaRef.current?.resizableTextArea?.textArea;
    if (!ta) return;
    const start = ta.selectionStart;
    const end = ta.selectionEnd;
    if (start === end) {
      message.info(t('pages.opportunities.msg.selectRedFirst'));
      return;
    }
    const before = notesEditText.slice(0, start);
    const sel = notesEditText.slice(start, end);
    const after = notesEditText.slice(end);
    // If selection already wrapped by [R]...[/R], unwrap
    if (before.endsWith(RED_OPEN) && after.startsWith(RED_CLOSE)) {
      const next = before.slice(0, -RED_OPEN.length) + sel + after.slice(RED_CLOSE.length);
      setNotesEditText(next);
      return;
    }
    // If selection itself contains markers, strip them first
    const cleanedSel = stripRedMarkers(sel);
    const next = before + RED_OPEN + cleanedSel + RED_CLOSE + after;
    setNotesEditText(next);
  };
  const clearAllRed = () => setNotesEditText((s) => stripRedMarkers(s));

  // 取产品价：按客户属性优先，渠道价为空回退直客价
  const pickProductPrice = useCallback((product: any, currency: 'CNY' | 'IDR', ct: 'direct' | 'channel'): number => {
    const direct = currency === 'CNY' ? Number(product.price_cny || 0) : Number(product.price_idr || 0);
    if (ct === 'channel') {
      const channel = currency === 'CNY' ? Number(product.channel_price_cny || 0) : Number(product.channel_price_idr || 0);
      // 渠道价没设 / 为 0 时回退直客价，避免变 0
      return channel > 0 ? channel : direct;
    }
    return direct;
  }, []);

  const handleCurrencyChange = useCallback((currency: 'CNY' | 'IDR') => {
    setQuotationCurrency(currency);
    setQuotationItems((prev) => prev.map((item) => {
      if (!item.product_id) return item;
      const product = products.find((p) => p.id === item.product_id);
      if (!product) return item;
      const price = pickProductPrice(product, currency, customerType);
      return { ...item, unit_price: price, amount: (item.quantity || 1) * price * Math.max(1, Number((item as any).category_count) || 1) };
    }));
  }, [products, customerType, pickProductPrice]);

  // 客户属性切换时也重新填价
  const handleCustomerTypeChange = useCallback((ct: 'direct' | 'channel') => {
    setCustomerType(ct);
    setQuotationItems((prev) => prev.map((item) => {
      if (!item.product_id) return item;
      const product = products.find((p) => p.id === item.product_id);
      if (!product) return item;
      const price = pickProductPrice(product, quotationCurrency, ct);
      return { ...item, unit_price: price, amount: (item.quantity || 1) * price * Math.max(1, Number((item as any).category_count) || 1) };
    }));
  }, [products, quotationCurrency, pickProductPrice]);

  // Contract files state
  const [contractFiles, setContractFiles] = useState<API.OpportunityFile[]>([]);

  // Payment state
  const [paymentAccounts, setPaymentAccounts] = useState<API.PaymentAccount[]>([]);
  const [payments, setPayments] = useState<API.OpportunityPayment[]>([]);
  const [paymentForm] = Form.useForm();
  const [selectedMethod, setSelectedMethod] = useState<string>('');
  const [exchangeRate, setExchangeRate] = useState<number>(0);
  const [receiptPreviewOpen, setReceiptPreviewOpen] = useState(false);
  const [editingPayment, setEditingPayment] = useState<any>(null);
  const [receiptPreviewData, setReceiptPreviewData] = useState<API.OpportunityPayment | undefined>();
  const [receiptLang, setReceiptLang] = useState<'zh' | 'en' | 'id'>('zh');
  const [quotLang, setQuotLang] = useState<'zh' | 'en' | 'id'>('zh');
  // Google Translate 批量缓存：key = `${lang}|${text}` → translated
  const [autoTrans, setAutoTrans] = useState<Record<string, string>>({});
  const [autoTransLoading, setAutoTransLoading] = useState(false);

  // 收据预览：切到非中文时翻译 service_name
  useEffect(() => {
    if (!receiptPreviewOpen) return;
    if (receiptLang === 'zh') return;
    const texts = new Set<string>();
    quotationItems.forEach((it: any) => {
      if (it.service_name) texts.add(String(it.service_name));
    });
    if (texts.size === 0) return;
    const target = receiptLang as 'en' | 'id';
    (async () => {
      try {
        const res: any = await translateBatch(target, Array.from(texts));
        if (res?.success && res.data) {
          setAutoTrans((prev) => {
            const next = { ...prev };
            Object.entries(res.data as Record<string, string>).forEach(([src, tgt]) => {
              next[`${target}|${src}`] = tgt;
            });
            return next;
          });
        }
      } catch (e) {}
    })();
  }, [receiptPreviewOpen, receiptLang, quotationItems]);

  // 预览打开或切到非中文时，批量送翻译（Google Translate；已缓存条目秒回）
  useEffect(() => {
    if (!previewOpen) return;
    if (quotLang === 'zh') return;
    const texts = new Set<string>();
    quotationItems.forEach((it: any) => {
      if (it.notes) texts.add(String(it.notes));
      if (it.service_name) texts.add(String(it.service_name));
      if (it.product_id) {
        const p = products.find((x) => x.id === it.product_id) as any;
        if (p) {
          if (p.name_zh) texts.add(String(p.name_zh));
          if (p.name) texts.add(String(p.name));
          if (p.delivery_time) texts.add(String(p.delivery_time));
          if (p.channel_delivery_time) texts.add(String(p.channel_delivery_time));
          const raw = String(p.required_documents || '');
          if (raw) {
            try {
              const j = JSON.parse(raw);
              if (Array.isArray(j)) j.forEach((d: any) => d?.name && texts.add(String(d.name)));
            } catch {
              raw.split(/\r?\n/).forEach((line) => {
                const n = line.split('|')[0]?.trim();
                if (n) texts.add(n);
              });
            }
          }
        }
      }
    });
    if (texts.size === 0) return;
    const target = quotLang as 'en' | 'id';
    (async () => {
      setAutoTransLoading(true);
      try {
        const res: any = await translateBatch(target, Array.from(texts));
        if (res?.success && res.data) {
          setAutoTrans((prev) => {
            const next = { ...prev };
            Object.entries(res.data as Record<string, string>).forEach(([src, tgt]) => {
              next[`${target}|${src}`] = tgt;
            });
            return next;
          });
        }
      } finally {
        setAutoTransLoading(false);
      }
    })();
  }, [previewOpen, quotLang, quotationItems, products]);

  // Documents state
  const [oppDocuments, setOppDocuments] = useState<API.OpportunityDocument[]>([]);
  // 交付执行里"申请人资料"只读 mirror（per_unit 签证类护照/eVISA/ITK/ITAS）
  const [applicantTasks, setApplicantTasks] = useState<Array<{ task_id: number; product_id: number; unit_key: string; applicants: any[] }>>([]);
  // 原来是数字 id，但未提交的 doc 没 id 时用负数派生；数量 > 1 拆 unit 后派生键
  // 会在不同 unit 之间冲突。改成 string key "itemId|unitKey|docName"。
  const [docEditingId, setDocEditingId] = useState<string | null>(null);
  const [docEditText, setDocEditText] = useState('');
  const [editingProductDocs, setEditingProductDocs] = useState<{ productId: number; docs: string } | null>(null);

  // Payment proof state
  const [proofFiles, setProofFiles] = useState<API.OpportunityFile[]>([]);
  const [previewFileUrl, setPreviewFileUrl] = useState<string>('');
  const [previewFileVisible, setPreviewFileVisible] = useState(false);
  const [previewFileName, setPreviewFileName] = useState('');

  const getFileUrl = (file: API.OpportunityFile) =>
    `${API_BASE_URL}?action=serveFile&path=${encodeURIComponent(file.file_path)}`;

  const isImageFile = (name: string) => /\.(png|jpe?g|gif|webp|bmp|svg)$/i.test(name);
  const isPdfFile = (name: string) => /\.pdf$/i.test(name);

  // 下载非图片/PDF 文件：直接跳 serveFile，后端已送 Content-Disposition: attachment
  // → 浏览器只会下载不会跳页；无需 fetch、无需 _blank，最稳。
  const triggerDownload = (url: string, fileName: string) => {
    try {
      const a = document.createElement('a');
      a.href = url;
      if (fileName) a.download = fileName;
      document.body.appendChild(a);
      a.click();
      setTimeout(() => a.remove(), 1000);
    } catch (e: any) {
      message.error('下载失败: ' + (e?.message || e));
      window.location.href = url;
    }
  };

  const handlePreviewFile = (file: API.OpportunityFile) => {
    const url = getFileUrl(file);
    const name = file.file_name || '';
    if (isPdfFile(name)) {
      window.open(url, '_blank');
      return;
    }
    if (isImageFile(name)) {
      setPreviewFileUrl(url);
      setPreviewFileName(name);
      setPreviewFileVisible(true);
      return;
    }
    // 其他（xlsx/doc/ppt/csv/zip/...) 一律强制下载
    triggerDownload(url, name);
  };

  // Pre-load logo as base64 for printing
  const [logoBase64, setLogoBase64] = useState<string>('');
  useEffect(() => {
    const img = new window.Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      try {
        const canvas = document.createElement('canvas');
        canvas.width = img.naturalWidth;
        canvas.height = img.naturalHeight;
        const ctx = canvas.getContext('2d');
        ctx?.drawImage(img, 0, 0);
        setLogoBase64(canvas.toDataURL('image/png'));
      } catch (e) { /* ignore */ }
    };
    img.src = '/bantu_logo.png';
  }, []);

  // Load products and sales users on mount
  useEffect(() => {
    getSalesUsers().then((res) => setSalesUsers(res.data || [])).catch(() => {});
    getProducts({ pageSize: 999, status: 'active' }).then((res) => {
      setProducts(res.data || []);
    });
  }, []);

  // 深链：?id=N 或 ?oppId=N → 自动打开商机详情抽屉（仪表盘/站内信跳转用）
  // 配合 ?previewPaymentId=K 自动弹出该 payment 的收据预览
  useEffect(() => {
    const qs = new URLSearchParams(window.location.search);
    const idParam = parseInt(qs.get('id') || qs.get('oppId') || '', 10);
    const tabParam = qs.get('tab');
    const previewPaymentId = parseInt(qs.get('previewPaymentId') || '', 10);
    if (!idParam || idParam <= 0) return;
    (async () => {
      try {
        const res: any = await getOpportunities({ id: idParam, pageSize: 1 } as any);
        const row = (res?.data || [])[0];
        if (row) {
          await openDetail(row);
          if (tabParam) {
            setActiveTab(tabParam);
            // openDetail 里 setDetailOpp 还没进 loadTabData 闭包，直接把 row 传进去
            loadTabData(tabParam, row);
          }
          if (previewPaymentId > 0) {
            // 等 invoice tab 数据加载完再开预览
            setTimeout(async () => {
              try {
                const pr: any = await (await import('@/services/api')).getOpportunityPayments(idParam);
                const target = (pr?.data || []).find((p: any) => Number(p.id) === previewPaymentId);
                if (target) {
                  setReceiptPreviewData(target);
                  setReceiptPreviewOpen(true);
                }
              } catch { /* ignore */ }
            }, 500);
          }
        }
      } catch (e) { /* ignore */ }
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // 深链：?customerId=N → 列表按该客户过滤
  const [forcedCustomerId, setForcedCustomerId] = useState<number | undefined>(() => {
    const qs = new URLSearchParams(window.location.search);
    const v = parseInt(qs.get('customerId') || qs.get('customer_id') || '', 10);
    return v > 0 ? v : undefined;
  });

  // 销售上传护照后自动触发 OCR：找到该商机+产品对应的 delivery_task，调 syncApplicantsFromPassports(force=true)
  // 静默执行，识别成功后弹一个轻量 message；任务还没创建（销售还没"开始交付"）则跳过
  const triggerPassportOcr = useCallback(async (oppId?: number | null, productId?: number | null) => {
    if (!oppId || !productId) return;
    try {
      const r: any = await getDeliveryTasks({ opportunity_id: oppId });
      const tasks: any[] = r?.data || [];
      const matched = tasks.filter((t) => Number(t.product_id) === Number(productId));
      if (matched.length === 0) return; // 还没开始交付
      // 多个 task（如 per_unit 拆单），并发触发；force=true 让重传能覆盖
      const results = await Promise.all(matched.map((t) => syncApplicantsFromPassports(t.id, true).catch(() => null)));
      const ok = results.filter((x: any) => x?.success && (x.updated || 0) > 0).length;
      if (ok > 0) message.success(intl.formatMessage({ id: 'pages.opportunities.msg.passportOcrSynced', defaultMessage: '已自动识别护照并同步申请人 ({count})' }, { count: ok }));
    } catch (e) { /* silent */ }
  }, [t]);

  const openDetail = useCallback(async (record: API.Opportunity) => {
    setDetailOpp(record);
    setActiveTab('quotation');
    setDetailOpen(true);
    // 拉这个商机的终止单状态
    try {
      const tr: any = await getTerminationByOpp(record.id);
      setTermination(tr?.data || null);
    } catch { setTermination(null); }
    setFollowups([]);
    setFollowupInput('');
    setFollowupsExpanded(false);
    loadFollowups(record.id);
    // 客户属性持久化字段恢复
    const ct = (record as any).customer_type === 'channel' ? 'channel' : 'direct';
    setCustomerType(ct);
    // 报价币种恢复：从商机记录读取，避免用上次的 state 默认（CNY）
    const recCcy = String((record as any).currency || '').toUpperCase();
    setQuotationCurrency(recCcy === 'IDR' ? 'IDR' : 'CNY');
    // Set default receipt customer name
    paymentForm.setFieldValue('receipt_customer_name', (record as any).customer_full_name || record.customer_name || '');
    // Load quotation items
    setQuotationLoading(true);
    try {
      const res = await getQuotationItems(record.id);
      const items = res.data || [];
      setQuotationItems(items);
      // 深拷快照（按 product_id + service_name + quantity + unit_price 比对，深拷防引用同步）
      quotationOriginalRef.current = JSON.parse(JSON.stringify(items));
    } catch {
      setQuotationItems([]);
      quotationOriginalRef.current = [];
    } finally {
      setQuotationLoading(false);
    }
    // Load discount from opportunity record
    const dt = (record as any).quotation_discount_type || '';
    const dv = Number((record as any).quotation_discount_value || 0);
    setDiscountType(dt === 'percent' || dt === 'amount' ? dt : '');
    setDiscountValue(isFinite(dv) ? dv : 0);
  }, []);

  // oppOverride：深链场景下 detailOpp 还没 setState 进闭包，直接传 row 进来
  const loadTabData = useCallback(async (tab: string, oppOverride?: API.Opportunity) => {
    const opp = oppOverride || detailOpp;
    if (!opp) return;
    if (tab === 'contract') {
      const res = await getOpportunityFiles(opp.id, 'contract');
      setContractFiles(res.data || []);
    } else if (tab === 'invoice') {
      const [accRes, payRes] = await Promise.all([
        getPaymentAccounts(),
        getOpportunityPayments(opp.id),
      ]);
      setPaymentAccounts(accRes.data || []);
      setPayments(payRes.data || []);
    } else if (tab === 'payment') {
      const res = await getOpportunityFiles(opp.id, 'payment_proof');
      setProofFiles(res.data || []);
    } else if (tab === 'documents') {
      // 办理资料页的"开始交付"按钮需要 payments 判断付款是否确认，
      // 直接加载 documents + payments + proofFiles，避免用户必须先点别的 tab 才能刷新
      const [docRes, payRes, proofRes] = await Promise.all([
        getOpportunityDocuments(opp.id),
        getOpportunityPayments(opp.id),
        getOpportunityFiles(opp.id, 'payment_proof'),
      ]);
      setOppDocuments(docRes.data || []);
      setApplicantTasks((docRes as any).applicant_tasks || []);
      setPayments(payRes.data || []);
      setProofFiles(proofRes.data || []);
    }
  }, [detailOpp]);

  const handleTabChange = useCallback((tab: string) => {
    setActiveTab(tab);
    loadTabData(tab);
  }, [loadTabData]);

  // ==================== Quotation ====================
  const handleAddItem = useCallback(() => {
    setQuotationItems((prev) => [
      ...prev,
      { service_name: '', quantity: 1, unit_price: 0, amount: 0, notes: '' },
    ]);
  }, []);

  const handleRemoveItem = useCallback((index: number) => {
    setQuotationItems((prev) => prev.filter((_, i) => i !== index));
  }, []);

  // 上下移动报价行（数组交换）
  const handleMoveItem = useCallback((index: number, direction: 'up' | 'down') => {
    setQuotationItems((prev) => {
      const next = [...prev];
      const target = direction === 'up' ? index - 1 : index + 1;
      if (target < 0 || target >= next.length) return prev;
      [next[index], next[target]] = [next[target], next[index]];
      return next;
    });
  }, []);

  const handleItemChange = useCallback((index: number, field: string, value: any) => {
    setQuotationItems((prev) => {
      const updated = [...prev];
      const item = { ...updated[index], [field]: value };
      if (field === 'quantity' || field === 'unit_price' || field === 'category_count') {
        const cat = Math.max(1, Number(item.category_count) || 1);
        item.amount = (item.quantity || 0) * (item.unit_price || 0) * cat;
      }
      updated[index] = item;
      return updated;
    });
    // 单价 > 100 万 + 当前是 CNY → 弹货币确认
    if (field === 'unit_price' && quotationCurrency === 'CNY' && Number(value) > 1_000_000) {
      Modal.confirm({
        title: '⚠ 价格异常确认',
        content: (
          <div style={{ lineHeight: 1.8 }}>
            <div>当前货币：<b>人民币 (CNY)</b></div>
            <div>单价：<b style={{ color: '#cf1322' }}>¥ {Number(value).toLocaleString()}</b></div>
            <div style={{ marginTop: 8, color: '#666', fontSize: 12 }}>
              CNY 单价超过 100 万较少见。请确认货币单位是否选错（应为印尼盾 IDR）？
            </div>
          </div>
        ),
        okText: '改为 IDR',
        cancelText: '保持 CNY',
        onOk: () => setQuotationCurrency('IDR'),
      });
    }
  }, [quotationCurrency]);

  const handleSelectProduct = useCallback((index: number, productId: number) => {
    const product = products.find((p) => p.id === productId);
    if (!product) return;
    const price = pickProductPrice(product, quotationCurrency, customerType);
    setQuotationItems((prev) => {
      const updated = [...prev];
      const cat = Math.max(1, Number((updated[index] as any).category_count) || 1);
      updated[index] = {
        ...updated[index],
        product_id: productId,
        service_name: product.name_zh,
        unit_price: price,
        amount: (updated[index].quantity || 1) * price * cat,
      };
      return updated;
    });
  }, [products, quotationCurrency, customerType, pickProductPrice]);

  const subtotalAmount = quotationItems.reduce((sum, item) => sum + (item.amount || 0), 0);
  const discountAmount = (() => {
    if (discountType === 'percent' && discountValue > 0) return subtotalAmount * Math.min(100, discountValue) / 100;
    if (discountType === 'amount' && discountValue > 0) return Math.min(subtotalAmount, discountValue);
    return 0;
  })();
  const totalAmount = Math.max(0, subtotalAmount - discountAmount);

  const handleSaveQuotation = useCallback(async () => {
    if (!detailOpp) return;

    // 已进入交付/付款/完成阶段，且报价有变动 → 弹改动 diff 提示
    const status = String(detailOpp.status || '');
    const isDelivering = status !== '' && status !== 'developing';
    if (isDelivering) {
      const oldItems = quotationOriginalRef.current || [];
      const keyOf = (it: any) => `${it.product_id || 0}|${it.service_name || ''}`;
      const oldByKey = new Map(oldItems.map((it: any) => [keyOf(it), it]));
      const newByKey = new Map(quotationItems.map((it: any) => [keyOf(it), it]));
      const added: any[] = [];
      const removed: any[] = [];
      const changed: { from: any; to: any }[] = [];
      newByKey.forEach((nv, k) => {
        const ov = oldByKey.get(k);
        if (!ov) added.push(nv);
        else {
          const numChanged = Number(ov.quantity || 0) !== Number(nv.quantity || 0)
            || Number(ov.unit_price || 0) !== Number(nv.unit_price || 0);
          if (numChanged) changed.push({ from: ov, to: nv });
        }
      });
      oldByKey.forEach((ov, k) => { if (!newByKey.has(k)) removed.push(ov); });

      const hasDiff = added.length || removed.length || changed.length;
      if (hasDiff) {
        const proceed = await new Promise<boolean>((resolve) => {
          Modal.confirm({
            title: '⚠️ 该商机已进入交付/付款阶段，确认改动？',
            icon: null,
            width: 640,
            zIndex: 9999,
            okText: '我了解风险，继续保存',
            okButtonProps: { danger: true },
            cancelText: '取消',
            content: (
              <div style={{ fontSize: 13, lineHeight: 1.7 }}>
                <div style={{ background: '#fff1f0', border: '1px solid #ffa39e', padding: '8px 12px', borderRadius: 4, color: '#820014', marginBottom: 12 }}>
                  保存后系统不会自动同步以下数据，请人工核对：
                  <ul style={{ margin: '6px 0 0 18px', padding: 0 }}>
                    <li>已发收据 / 已开发票金额不会重算（差额需走退款或补单）</li>
                    <li>已生成的交付任务不会自动新增 / 取消（要 admin 重新派单或挂起）</li>
                    <li>提成快照 / 渠道分成 / 供应商成本：已锁定的不会更新</li>
                  </ul>
                </div>
                {added.length > 0 && (
                  <div style={{ marginBottom: 8 }}>
                    <Text strong style={{ color: '#52c41a' }}>+ 新增（{added.length}）：</Text>
                    <ul style={{ margin: '4px 0 0 18px' }}>
                      {added.map((it: any, i: number) => (
                        <li key={i}>{it.service_name || `产品 #${it.product_id}`} — 数量 {it.quantity || 1} × 单价 {(it.unit_price || 0).toLocaleString()}</li>
                      ))}
                    </ul>
                  </div>
                )}
                {removed.length > 0 && (
                  <div style={{ marginBottom: 8 }}>
                    <Text strong style={{ color: '#cf1322' }}>- 删除（{removed.length}）：</Text>
                    <ul style={{ margin: '4px 0 0 18px' }}>
                      {removed.map((it: any, i: number) => (
                        <li key={i}>{it.service_name || `产品 #${it.product_id}`} — 原数量 {it.quantity || 1} × 单价 {(it.unit_price || 0).toLocaleString()}（对应交付任务可能已开始/完成，需人工处理）</li>
                      ))}
                    </ul>
                  </div>
                )}
                {changed.length > 0 && (
                  <div style={{ marginBottom: 4 }}>
                    <Text strong style={{ color: '#d48806' }}>~ 修改（{changed.length}）：</Text>
                    <ul style={{ margin: '4px 0 0 18px' }}>
                      {changed.map((c, i) => (
                        <li key={i}>
                          {c.to.service_name || `产品 #${c.to.product_id}`}：
                          数量 {c.from.quantity || 1} → {c.to.quantity || 1}，
                          单价 {(c.from.unit_price || 0).toLocaleString()} → {(c.to.unit_price || 0).toLocaleString()}
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
              </div>
            ),
            onOk: () => resolve(true),
            onCancel: () => resolve(false),
          });
        });
        if (!proceed) return;
      }
    }

    setSaving(true);
    try {
      await saveQuotationItems({
        opportunity_id: detailOpp.id,
        items: quotationItems,
        discount_type: discountType,
        discount_value: discountValue,
        currency: quotationCurrency,
        customer_type: customerType,
      } as any);
      message.success(t('pages.opportunities.msg.saveSuccess'));
      // 保存成功后把当前内容设为新基线，避免再次"改动"误报
      quotationOriginalRef.current = JSON.parse(JSON.stringify(quotationItems));
      actionRef.current?.reload();
    } finally {
      setSaving(false);
    }
  }, [detailOpp, quotationItems, discountType, discountValue, quotationCurrency, customerType]);

  const quotationColumns = [
    {
      title: t('pages.opportunities.quot.col.no'),
      width: 50,
      render: (_: any, __: any, index: number) => index + 1,
    },
    {
      title: t('pages.opportunities.quot.col.service'),
      dataIndex: 'service_name',
      width: 320,
      render: (_: any, __: any, index: number) => {
        const currentPid = quotationItems[index]?.product_id;
        const currentProduct = currentPid ? products.find((p) => p.id === currentPid) : undefined;

        // Build cascader tree: category -> subcategory -> product
        const catMap = new Map<string, Map<string, API.Product[]>>();
        for (const p of products) {
          const cat = p.category || t('pages.opportunities.quot.cat.other');
          const sub = (p as any).subcategory || p.type || t('pages.opportunities.quot.subcat.default');
          if (!catMap.has(cat)) catMap.set(cat, new Map());
          const subMap = catMap.get(cat)!;
          if (!subMap.has(sub)) subMap.set(sub, []);
          subMap.get(sub)!.push(p);
        }
        const options = Array.from(catMap.entries()).map(([cat, subMap]) => ({
          value: cat,
          label: cat,
          children: Array.from(subMap.entries()).map(([sub, prods]) => ({
            value: sub,
            label: sub,
            children: prods.map((p) => ({
              value: p.id,
              label: `${p.code} ${p.name_zh}`,
            })),
          })),
        }));

        const currentValue = currentProduct
          ? [
              currentProduct.category || t('pages.opportunities.quot.cat.other'),
              (currentProduct as any).subcategory || currentProduct.type || t('pages.opportunities.quot.subcat.default'),
              currentProduct.id,
            ]
          : undefined;

        return (
          <Cascader
            style={{ width: '100%' }}
            value={currentValue as any}
            options={options}
            placeholder={t('pages.opportunities.quot.cascader.placeholder')}
            showSearch={{
              filter: (input, path) =>
                path.some((o) => String(o.label).toLowerCase().includes(input.toLowerCase())),
            }}
            changeOnSelect={false}
            displayRender={(labels) => {
              // Show only the leaf (product) for compactness
              return labels[labels.length - 1] || '';
            }}
            onChange={(val) => {
              if (!val || val.length < 3) {
                handleItemChange(index, 'service_name', '');
                return;
              }
              const pid = val[2] as number;
              handleSelectProduct(index, pid);
            }}
            allowClear
          />
        );
      },
    },
    {
      title: t('pages.opportunities.quot.col.duration'),
      dataIndex: 'duration',
      width: 210,
      render: (_: any, __: any, index: number) => {
        const pid = quotationItems[index]?.product_id;
        if (!pid) return '-';
        const product = products.find((p) => p.id === pid) as any;
        if (!product) return '-';
        const direct = product.delivery_time || '';
        const channel = product.channel_delivery_time || '';
        if (direct && channel && direct !== channel) {
          return (
            <div style={{ fontSize: 12, lineHeight: 1.4 }}>
              <div>{t('pages.opportunities.quot.duration.direct')}: {direct}</div>
              <div style={{ color: '#888' }}>{t('pages.opportunities.quot.duration.channel')}: {channel}</div>
            </div>
          );
        }
        return direct || channel || '-';
      },
    },
    {
      title: t('pages.opportunities.quot.col.qty'),
      dataIndex: 'quantity',
      width: 80,
      render: (_: any, __: any, index: number) => (
        <InputNumber
          min={1}
          value={quotationItems[index]?.quantity}
          onChange={(v) => handleItemChange(index, 'quantity', v || 1)}
          style={{ width: '100%' }}
        />
      ),
    },
    {
      // 类目数：仅商标类（category='商标' 或 subcategory 含'商标'）显示
      title: <span>类目数 <Tooltip title="商标注册：每个商标涉及几个类目。总价 = 数量 × 单价 × 类目数"><QuestionCircleOutlined style={{ color: '#999', fontSize: 12 }} /></Tooltip></span>,
      width: 100,
      render: (_: any, __: any, index: number) => {
        const it: any = quotationItems[index];
        const product: any = it?.product_id ? products.find((p) => p.id === it.product_id) : undefined;
        const isTrademark = String(product?.category || '').includes('商标') || String(product?.subcategory || '').includes('商标');
        if (!isTrademark) return <Text type="secondary">—</Text>;
        return (
          <InputNumber
            min={1}
            value={it?.category_count ?? 1}
            onChange={(v) => handleItemChange(index, 'category_count', Math.max(1, Number(v) || 1))}
            style={{ width: '100%' }}
          />
        );
      },
    },
    {
      // 服务周期：仅财税类显示。周期单位/补报权限/窗口提示读 product 配置
      title: '服务周期',
      width: 170,
      render: (_: any, __: any, index: number) => {
        const it = quotationItems[index] as any;
        const pid = it?.product_id;
        const product: any = pid ? products.find((p) => p.id === pid) : undefined;
        const isFin = String(product?.category || '') === '财税服务';
        if (!isFin) return <Text type="secondary">—</Text>;
        const periodUnit: 'month' | 'quarter' | 'year' = (product?.period_unit || 'month') as any;
        const allowBackfill = product?.allow_backfill !== 0; // 缺省允许
        const windowHint: string = product?.period_window_hint || '';
        let cfg: any = {};
        try {
          const raw = it?.unit_config;
          cfg = raw ? (typeof raw === 'string' ? JSON.parse(raw) : raw) : {};
        } catch { cfg = {}; }
        const sp = cfg?.service_period || {};
        const startStr = sp.start_date || '';
        const startD = startStr ? dayjs(startStr) : null;
        const qty = Number(it?.quantity || 1);
        const monthsPerUnit = periodUnit === 'year' ? 12 : periodUnit === 'quarter' ? 3 : 1;
        const endD = startD ? startD.add(qty * monthsPerUnit, 'month').subtract(1, 'day') : null;
        const pickerType = periodUnit === 'year' ? 'year' : periodUnit === 'quarter' ? 'quarter' : 'month';
        const fmt = periodUnit === 'year' ? 'YYYY' : periodUnit === 'quarter' ? 'YYYY-[Q]Q' : 'YYYY-MM';
        const placeholder = periodUnit === 'year' ? '开始年度' : periodUnit === 'quarter' ? '开始季度' : '开始月份';
        // 补报禁用：禁止选过去的期
        const disabledDate = (cur: any) => {
          if (allowBackfill || !cur) return false;
          const now = dayjs();
          if (periodUnit === 'year') return cur.year() < now.year();
          if (periodUnit === 'quarter') return cur.year() < now.year() || (cur.year() === now.year() && cur.quarter() < now.quarter());
          return cur.year() < now.year() || (cur.year() === now.year() && cur.month() < now.month());
        };
        const unitLabel = periodUnit === 'year' ? '年' : periodUnit === 'quarter' ? '季' : '月';
        return (
          <Space direction="vertical" size={2} style={{ width: '100%' }}>
            <Tooltip title={windowHint || ''}>
              <DatePicker
                size="small"
                picker={pickerType as any}
                value={startD as any}
                format={fmt}
                onChange={(v) => {
                  // 落到对应单位的起始日（年→1/1, 季→季首月1号, 月→月1号）
                  const s = v
                    ? (periodUnit === 'year'
                        ? (v as any).startOf('year').format('YYYY-MM-DD')
                        : periodUnit === 'quarter'
                          ? (v as any).startOf('quarter').format('YYYY-MM-DD')
                          : (v as any).startOf('month').format('YYYY-MM-DD'))
                    : '';
                  const next = { ...(cfg || {}), service_period: { ...(sp || {}), start_date: s, unit: periodUnit } };
                  handleItemChange(index, 'unit_config', JSON.stringify(next));
                }}
                disabledDate={disabledDate}
                placeholder={placeholder}
                style={{ width: '100%' }}
              />
            </Tooltip>
            {endD ? (
              <Text type="secondary" style={{ fontSize: 11 }}>
                结束 {endD.format('YYYY-MM-DD')}（{qty} 个{unitLabel}）
              </Text>
            ) : (
              <Text type="secondary" style={{ fontSize: 11 }}>{windowHint || '未设开始时间'}</Text>
            )}
          </Space>
        );
      },
    },
    {
      title: t('pages.opportunities.quot.col.unitPrice', { ccy: quotationCurrency }),
      dataIndex: 'unit_price',
      width: 162,
      render: (_: any, __: any, index: number) => {
        const pid = quotationItems[index]?.product_id;
        const product: any = pid ? products.find((p) => p.id === pid) : undefined;
        const cost = Number(product?.cost_price || 0);
        const tip = product
          ? (cost > 0
              ? t('pages.opportunities.quot.cost.tip', { value: `Rp ${cost.toLocaleString()}` })
              : t('pages.opportunities.quot.cost.none'))
          : t('pages.opportunities.quot.cost.pickFirst');
        return (
          <Space.Compact style={{ width: '100%' }}>
            <InputNumber
              min={0}
              value={quotationItems[index]?.unit_price}
              onChange={(v) => handleItemChange(index, 'unit_price', v || 0)}
              style={{ flex: 1 }}
              formatter={(v) => `${v}`.replace(/\B(?=(\d{3})+(?!\d))/g, ',')}
            />
            <Tooltip title={tip} placement="topLeft">
              <Button
                type="default"
                icon={<DollarOutlined style={{ color: cost > 0 ? '#52c41a' : '#bfbfbf' }} />}
                style={{ cursor: 'help' }}
              />
            </Tooltip>
          </Space.Compact>
        );
      },
    },
    {
      title: t('pages.opportunities.quot.col.subtotal', { ccy: quotationCurrency }),
      dataIndex: 'amount',
      width: 150,
      render: (_: any, __: any, index: number) => (
        <Text strong>{quotationCurrency === 'CNY' ? '¥' : 'Rp'} {(quotationItems[index]?.amount || 0).toLocaleString()}</Text>
      ),
    },
    {
      title: t('pages.opportunities.quot.col.notes'),
      dataIndex: 'notes',
      width: 80,
      render: (_: any, __: any, index: number) => {
        const raw = quotationItems[index]?.notes || '';
        const plain = stripRedMarkers(raw);
        const has = !!plain.trim();
        const red = hasRedMarkers(raw);
        return (
          <Button
            size="small"
            type={has ? 'primary' : 'default'}
            danger={has && red}
            onClick={() => {
              setNotesEditIndex(index);
              setNotesEditText(raw);
            }}
          >
            {has ? t('pages.opportunities.quot.notes.view') : t('pages.opportunities.quot.notes.add')}
          </Button>
        );
      },
    },
    {
      title: '排序',
      width: 70,
      render: (_: any, __: any, index: number) => (
        <Space size={2}>
          <Button
            type="text"
            size="small"
            icon={<ArrowUpOutlined />}
            disabled={index === 0}
            onClick={() => handleMoveItem(index, 'up')}
            title="上移"
          />
          <Button
            type="text"
            size="small"
            icon={<ArrowDownOutlined />}
            disabled={index === quotationItems.length - 1}
            onClick={() => handleMoveItem(index, 'down')}
            title="下移"
          />
        </Space>
      ),
    },
    {
      title: '',
      width: 40,
      render: (_: any, __: any, index: number) => (
        <Popconfirm title={t('pages.opportunities.quot.confirmDelete')} onConfirm={() => handleRemoveItem(index)}>
          <Button type="text" danger icon={<DeleteOutlined />} size="small" />
        </Popconfirm>
      ),
    },
  ];

  // ==================== Contract Upload ====================
  const getUploadProps = (fileType: string) => ({
    name: 'file',
    action: `${API_BASE_URL}?action=uploadFile`,
    headers: {
      Authorization: `Bearer ${localStorage.getItem('token') || ''}`,
    },
    data: {
      opportunity_id: detailOpp?.id,
      file_type: fileType,
    },
    onChange(info: any) {
      if (info.file.status === 'done') {
        message.success(`${info.file.name} ${t('pages.opportunities.msg.uploadSuccess')}`);
        loadTabData(fileType === 'contract' ? 'contract' : 'payment');
      } else if (info.file.status === 'error') {
        message.error(`${info.file.name} ${t('pages.opportunities.msg.uploadFail')}`);
      }
    },
    showUploadList: false,
  });

  // ==================== Payment/Invoice ====================
  const handleCreatePayment = useCallback(async () => {
    if (!detailOpp) return;
    try {
      const values = await paymentForm.validateFields();
      // Calculate tax for submission — use values.amount (set by form) to avoid stale closure
      const configs = taxConfigs[values.payment_method] || [];
      const taxCfg = configs.find((c) => c.type === values.tax_type);
      let taxRate = taxCfg?.rate || 0;
      let untaxedAmount = values.amount;
      let taxAmount = 0;
      if (taxCfg) {
        if (taxCfg.formula === 'customer') {
          // 客户承担PPh23: values.amount = DPP - PPh23
          // DPP = amount / 0.98, PPh23 = DPP × 0.02
          const dpp = Math.round(values.amount / 0.98);
          taxAmount = Math.round(dpp * 0.02);
          untaxedAmount = dpp; // DPP
        } else if (taxCfg.formula === 'customer_rmb') {
          // 客户承担增值税1%: values.amount = 原价 × 1.01（客户付款），反推原价
          const baseAmt = Math.round(values.amount / 1.01);
          taxAmount = values.amount - baseAmt;
          untaxedAmount = baseAmt; // 税前原价
          taxRate = 0.01;
        } else if (taxCfg.type === 'idr_company_tax') {
          // 斑兔承担PPh23: values.amount = 原价×0.98 → 原价 = amount/0.98
          const baseAmt = Math.round(values.amount / 0.98);
          taxAmount = baseAmt - values.amount;
          untaxedAmount = baseAmt;
        }
      }
      await createOpportunityPayment({
        ...values,
        opportunity_id: detailOpp.id,
        tax_type: values.tax_type || '',
        tax_rate: taxRate,
        tax_amount: taxAmount,
        untaxed_amount: untaxedAmount,
        exchange_rate: exchangeRate || 0,
        quotation_currency: quotationCurrency,
      });
      message.success(t('pages.opportunities.msg.receiptCreated'));
      // 保留付款方式、税率、比例、收款账户等选项，不重置表单
      loadTabData('invoice');
    } catch (e) {
      // validation error
    }
  }, [detailOpp, paymentForm, loadTabData, exchangeRate, quotationCurrency]);

  const filteredAccounts = paymentAccounts.filter((a) => a.type === selectedMethod && a.status === 'active');

  // ==================== Columns ====================
  const columns: ProColumns<API.Opportunity>[] = [
    {
      title: t('pages.opportunities.col.id'),
      dataIndex: 'id',
      width: 70,
      search: false,
      fixed: 'left',
      render: (_, r: any) => {
        const ratio = String(r?.first_payment_ratio || '');
        const isZeroAdvance = ratio === '0%' || /^\s*0\s*%?\s*$/.test(ratio);
        return (
          <span>
            {isZeroAdvance && (
              <Tooltip title={t('pages.opportunities.zeroAdvance.tip')} placement="topLeft">
                <FieldTimeOutlined style={{ color: '#cf1322', marginRight: 4 }} />
              </Tooltip>
            )}
            {r.id}
          </span>
        );
      },
    },
    {
      title: t('pages.opportunities.col.name'),
      dataIndex: 'name',
      width: 220,
      ellipsis: { showTitle: true },
      fixed: 'left',
      render: (_, r: any) => {
        const itemCount = Number((r as any).quotation_item_count || 0);
        const total = Number((r as any).total_amount || 0);
        const ccy = (r as any).currency || (r as any).quotation_currency || 'IDR';
        const sym = ccy === 'CNY' ? '¥' : 'Rp';
        // 零元成交：合计 = 0 且至少有 1 个报价项（避免把"还没填报价"的草稿误认成零元）
        const isFreeOpp = total === 0 && itemCount > 0;
        return (
          <div>
            <Tooltip title={r.name} placement="topLeft">
              <span style={{ display: 'inline-block', maxWidth: '100%', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', verticalAlign: 'middle' }}>{r.name}</span>
            </Tooltip>
            {isFreeOpp ? (
              <Tag color="gold" style={{ marginLeft: 6 }}>{t('pages.opportunities.freeOpp.tag')}</Tag>
            ) : (total > 0 ? (
              <Tag color="blue" style={{ marginLeft: 6 }}>{sym} {ccy === 'IDR' ? fmtIdrJt(total) : (ccy === 'CNY' || ccy === 'RMB' ? fmtCnyShort(total) : total.toLocaleString())}</Tag>
            ) : null)}
            {itemCount > 0 ? (
              <div style={{ fontSize: 11, color: '#888', marginTop: 2 }}>
                {(() => {
                  const qtyStr = String((r as any).quotation_item_quantities || '');
                  const qtys = qtyStr ? qtyStr.split(',').map((s) => Number(s) || 1) : [];
                  const label = qtys.length > 0
                    ? qtys.map((q) => `1项*${q}`).join('、')
                    : `${itemCount} 项`;
                  return <Tag>{label}</Tag>;
                })()}
              </div>
            ) : null}
          </div>
        );
      },
    },
    {
      title: t('pages.opportunities.col.customer'),
      dataIndex: 'customer_id', // 提交 customer_id 给后端做精确过滤
      width: 130,
      ellipsis: { showTitle: true },
      // 顶部搜索框：用联想 Select，按群编号 / 简称 / 全称 / 分组任意子串筛
      renderFormItem: () => (
        <Select
          showSearch
          allowClear
          placeholder={t('pages.opportunities.col.customer')}
          optionFilterProp="label"
          filterOption={(input, option: any) => {
            const kw = (input || '').toLowerCase().trim();
            if (!kw) return true;
            return String(option?.label || '').toLowerCase().includes(kw);
          }}
          options={customerOptions}
          loading={customerOptions.length === 0}
        />
      ),
      render: (_, r: any) => (
        <Tooltip title={r.customer_name} placement="topLeft">
          <span>{r.customer_name}</span>
        </Tooltip>
      ),
    },
    {
      title: t('pages.opportunities.col.customerGroup'),
      dataIndex: 'customer_group_name',
      width: 170,
      ellipsis: { showTitle: true },
      search: false,
      render: (_, r: any) => {
        const group = r.customer_group_name;
        if (!group) return <span style={{ color: '#ccc' }}>-</span>;
        const m = String(group).match(/\[\D*(\d+)\]/);
        const copyText = m ? m[1] : group;
        return (
          <Tooltip title={`${group}（点击复制群编号 ${copyText}）`} placement="topLeft">
            <span
              style={{ color: '#1677ff', cursor: 'pointer', whiteSpace: 'nowrap' }}
              onClick={(e) => {
                e.stopPropagation();
                navigator.clipboard.writeText(copyText);
                message.success('已复制群编号');
              }}
            >
              {group}
            </span>
          </Tooltip>
        );
      },
    },
    {
      title: t('pages.opportunities.col.status'),
      dataIndex: 'status',
      width: 100,
      render: (_, record) => {
        // 终止状态优先
        if (record.status === 'terminated') {
          return <Tag color="red">已终止</Tag>;
        }
        // 已签约子状态：DB status 仍为 developing，但已开过收据（signed_at 非空）
        if (record.status === 'developing' && (record as any).signed_at) {
          return <Tag color="cyan">{t('pages.opportunities.status.signed')}</Tag>;
        }
        const opt = statusOptions.find((o) => o.value === record.status);
        const tag = opt ? <Tag color={opt.color}>{opt.label}</Tag> : <Tag>{record.status}</Tag>;
        if (record.status === 'delivering') {
          return <DeliveringPopover oppId={record.id as number}><span style={{ cursor: 'help' }}>{tag}</span></DeliveringPopover>;
        }
        return tag;
      },
      valueEnum: Object.fromEntries(statusOptions.map((o) => [o.value, { text: o.label }])),
    },
    {
      title: t('pages.opportunities.col.owner'),
      dataIndex: 'owner',
      width: 100,
      hideInSearch: currentUser?.role !== 'admin',
      valueType: 'select',
      fieldProps: {
        showSearch: true,
        allowClear: true,
        placeholder: t('pages.opportunities.col.owner'),
        filterOption: (input: string, option: any) =>
          (option?.label as string)?.toLowerCase().includes(input.toLowerCase()),
        options: salesUsers.map((u) => ({ label: u.name, value: u.name })),
      },
    },
    {
      title: t('pages.opportunities.col.createdAt'),
      dataIndex: 'created_at',
      valueType: 'dateTime',
      width: 155,
      search: false,
    },
    {
      title: t('pages.opportunities.col.createdAt'),
      dataIndex: 'created_range',
      valueType: 'dateRange',
      hideInTable: true,
      search: {
        transform: (v: any) => {
          if (!v || !Array.isArray(v) || v.length < 2) return {};
          return { created_from: `${v[0]} 00:00:00`, created_to: `${v[1]} 23:59:59` };
        },
      },
    },
    {
      title: t('pages.opportunities.col.autoRecycle'),
      dataIndex: 'status_changed_at',
      width: 90,
      search: false,
      hideInTable: poolTab === 'public' || !recycleEnabled,
      render: (_, record) => {
        // 仅 "开发中" 状态在私海的商机才有自动流转倒计时
        if (record.pool === 'public' || record.status !== 'developing') return <span style={{ color: '#ccc' }}>-</span>;
        if (!recycleEnabled) return <span style={{ color: '#ccc' }}>-</span>;
        if (!record.status_changed_at) return <span style={{ color: '#ccc' }}>-</span>;
        const changedAt = new Date(record.status_changed_at.replace(' ', 'T'));
        const now = new Date();
        const totalMs = recycleDays * 24 * 60 * 60 * 1000;
        const diffMs = totalMs - (now.getTime() - changedAt.getTime());
        if (diffMs <= 0) return <Tag color="red">{t('pages.opportunities.recycle.aboutToRecycle')}</Tag>;
        const daysLeft = Math.ceil(diffMs / (24 * 60 * 60 * 1000));
        const hoursLeft = Math.ceil(diffMs / (60 * 60 * 1000));
        if (daysLeft <= 2) {
          return <Tag color="orange" icon={<ClockCircleOutlined />}>{hoursLeft < 24 ? t('pages.opportunities.recycle.hours', { n: hoursLeft }) : t('pages.opportunities.recycle.days', { n: daysLeft })}</Tag>;
        }
        return <Tag color="blue">{t('pages.opportunities.recycle.days', { n: daysLeft })}</Tag>;
      },
    },
    {
      title: t('pages.opportunities.col.actions'),
      valueType: 'option',
      width: 180,
      fixed: 'right',
      render: (_, record) => {
        const isDeveloping = record.status === 'developing';
        return (
        <Space>
          {poolTab === 'public' && isDeveloping && currentUser?.role && ['sales', 'sales_manager'].includes(currentUser.role) && (
            <a onClick={async () => {
              try {
                const res = await claimOpportunity(record.id);
                if (res && res.success === false) {
                  message.error(res.errorMessage || t('pages.opportunities.msg.claimFail'));
                  return;
                }
                message.success(t('pages.opportunities.msg.claimSuccess'));
                actionRef.current?.reload();
              } catch (err: any) {
                message.error(err?.response?.data?.errorMessage || err?.message || t('pages.opportunities.msg.claimFail'));
              }
            }}><UserAddOutlined /> {t('pages.opportunities.action.claim')}</a>
          )}
          {((isDeveloping || currentUser?.role === 'admin') && poolTab === 'private') && (
            <a onClick={() => {
              setTransferOppId(record.id);
              setTransferTarget('');
              setTransferModalOpen(true);
            }}><SwapOutlined /> {t('pages.opportunities.action.transfer')}</a>
          )}
          <a onClick={() => { setCurrentRow(record); setModalOpen(true); }}>{t('pages.opportunities.action.edit')}</a>
          <a onClick={() => openDetail(record)}>{t('pages.opportunities.action.detail')}</a>
          {currentUser?.role === 'admin' && (
            <Popconfirm
              title={t('pages.opportunities.delete.title')}
              description={
                <div style={{ maxWidth: 320, color: '#ff4d4f' }}>
                  {t('pages.opportunities.delete.desc')}
                </div>
              }
              okText={t('pages.opportunities.delete.okText')}
              okButtonProps={{ danger: true }}
              onConfirm={async () => {
                try {
                  const res: any = await deleteOpportunity(record.id);
                  if (res?.success) {
                    message.success(t('pages.opportunities.delete.done'));
                    actionRef.current?.reload();
                  } else {
                    message.error(res?.errorMessage || t('pages.opportunities.delete.fail'));
                  }
                } catch (e: any) {
                  message.error(e?.response?.data?.errorMessage || e?.message || t('pages.opportunities.delete.fail'));
                }
              }}
            >
              <a style={{ color: '#ff4d4f' }}>{t('pages.opportunities.action.delete')}</a>
            </Popconfirm>
          )}
        </Space>
        );
      },
    },
  ];

  // ==================== Render ====================
  return (
    <>
      <ProTable<API.Opportunity>
        headerTitle={t('pages.opportunities.headerTitle')}
        actionRef={actionRef}
        rowKey="id"
        columns={columns}
        scroll={{ x: 1220, y: 'calc(100vh - 360px)' }}
        params={poolTab === 'lost'
          ? { pool: '', lost: 1, ...(forcedCustomerId ? { customer_id: forcedCustomerId } : {}) }
          : { pool: poolTab, ...(forcedCustomerId ? { customer_id: forcedCustomerId } : {}) }}
        onRow={(record: any) => {
          const r = String(record?.first_payment_ratio || '');
          const isZeroAdvance = r === '0%' || /^\s*0\s*%?\s*$/.test(r);
          if (isZeroAdvance) {
            return { style: { color: '#cf1322' } };
          }
          return {};
        }}
        search={{ defaultCollapsed: false, labelWidth: 'auto' }}
        request={async (params) => {
          lastListParamsRef.current = params;
          const res: any = await getOpportunities(params);
          if (res.recycle_days !== undefined) setRecycleDays(res.recycle_days);
          if (res.recycle_enabled !== undefined) setRecycleEnabled(res.recycle_enabled);
          const s = res.summary || { cny: 0, idr: 0, paid_cny: 0, paid_idr: 0, by_status: [] };
          setSummary({
            count: Number(res.total || 0),
            cny: Number(s.cny || 0),
            idr: Number(s.idr || 0),
            paidCny: Number(s.paid_cny || 0),
            paidIdr: Number(s.paid_idr || 0),
            byStatus: Array.isArray(s.by_status) ? s.by_status.map((b: any) => ({
              status: String(b.status || ''),
              count: Number(b.count || 0),
              cny: Number(b.cny || 0),
              idr: Number(b.idr || 0),
              paidCny: Number(b.paid_cny || 0),
              paidIdr: Number(b.paid_idr || 0),
            })) : [],
          });
          return { data: res.data, total: res.total, success: res.success };
        }}
        toolbar={{
          menu: {
            type: 'tab',
            activeKey: poolTab,
            items: [
              { key: 'private', label: <span><LockOutlined /> {t('pages.opportunities.tab.private')}</span> },
              { key: 'public', label: <span><GlobalOutlined /> {t('pages.opportunities.tab.public')}</span> },
              { key: 'lost', label: <span><CloseCircleOutlined /> 已流失</span> },
            ],
            onChange: (key) => { setPoolTab(key as string); },
          },
        }}
        toolBarRender={() => [
          ...(forcedCustomerId ? [
            <Tag key="filter" color="orange" closable onClose={() => setForcedCustomerId(undefined)}>
              已按客户过滤 #{forcedCustomerId}
            </Tag>,
          ] : []),
          <Button
            key="summary"
            size="small"
            icon={<PieChartOutlined />}
            onClick={() => {
              setStatsOpen(true);
              // 每次打开都重拉：列表搜索条件（如创建时间、状态、负责人）可能已变化
              if (!popoverLoading) loadPopoverSummary(popoverOwnerEq, { excludeDeveloping, includeProxyPay: !excludeProxyPay });
            }}
          >
            商机统计 <Text type="secondary" style={{ fontSize: 12 }}>{summary.count}</Text>
          </Button>,
          <Button key="add" type="primary" icon={<PlusOutlined />}
            onClick={() => { setCurrentRow(undefined); setModalOpen(true); }}>
            {t('pages.opportunities.action.add')}
          </Button>,
        ]}
      />

      {/* 商机统计弹窗 */}
      {(() => {
        const statusMeta: Record<string, { label: string; tag: string }> = {
          developing:      { label: '开发中',   tag: 'blue' },
          signed:          { label: '已签约',   tag: 'green' },
          delivering:      { label: '交付中',   tag: 'cyan' },
          pending_payment: { label: '待收尾款', tag: 'orange' },
          completed:       { label: '已完结',   tag: 'default' },
          terminated:      { label: '已终止',   tag: 'volcano' },
          lost:            { label: '已流失',   tag: 'magenta' },
          cancelled:       { label: '已取消',   tag: 'default' },
        };
        const catColor: Record<string, string> = {
          '签证': 'purple', '企业服务': 'blue', '财税服务': 'green', '资质办理': 'orange', '未分类': 'default',
        };
        const data = popoverData;
        const statusRows = (data?.byStatus || []).filter((b) => b.count > 0);
        const catRows = (data?.byCategory || []).filter((b) => b.count > 0);
        // 统计口径里的创建时间范围（继承自列表搜索；transform 成 created_from/created_to）
        const cFrom = String(lastListParamsRef.current?.created_from || '').slice(0, 10);
        const cTo = String(lastListParamsRef.current?.created_to || '').slice(0, 10);
        const createdRangeLabel = (cFrom || cTo) ? `${cFrom || '最早'} ~ ${cTo || '至今'}` : '全部时间';

        const renderCnyCell = (cny: number, paid?: number) => cny > 0 ? (
          <div>
            <div>¥{cny.toLocaleString()}</div>
            {paid && paid > 0 ? <div style={{ fontSize: 11, color: '#52c41a' }}>已收 ¥{paid.toLocaleString()}</div> : null}
          </div>
        ) : <span style={{ color: '#ccc' }}>-</span>;
        const renderIdrCell = (idr: number, paid?: number) => idr > 0 ? (
          <div>
            <div>Rp{idr.toLocaleString()}</div>
            {paid && paid > 0 ? <div style={{ fontSize: 11, color: '#52c41a' }}>已收 Rp{paid.toLocaleString()}</div> : null}
          </div>
        ) : <span style={{ color: '#ccc' }}>-</span>;

        return (
          <Modal
            title="商机统计"
            open={statsOpen}
            onCancel={() => setStatsOpen(false)}
            footer={null}
            width={760}
            destroyOnClose
          >
            <div style={{ marginBottom: 10, color: '#666', fontSize: 12 }}>
              创建时间：<Text strong style={{ fontSize: 12 }}>{createdRangeLabel}</Text>
              <Text type="secondary" style={{ marginLeft: 6 }}>（跟随列表搜索的创建时间筛选）</Text>
            </div>
            <div style={{ marginBottom: 10, display: 'flex', alignItems: 'center', gap: 8, color: '#666', fontSize: 12 }}>
              <Switch
                size="small"
                checked={excludeProxyPay}
                onChange={(v) => {
                  setExcludeProxyPay(v);
                  loadPopoverSummary(popoverOwnerEq, { excludeDeveloping, includeProxyPay: !v });
                }}
              />
              <span>排除「代付美金单」（纯过路费，不计入业务统计；代缴员工社保等仍计入）</span>
            </div>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12, gap: 12 }}>
              <Segmented
                value={popoverTab}
                onChange={(v) => setPopoverTab(v as any)}
                options={[
                  { label: '按状态', value: 'status' },
                  { label: '按服务分类', value: 'category' },
                ]}
              />
              <Select
                style={{ minWidth: 200 }}
                placeholder="全部销售"
                allowClear
                showSearch
                value={popoverOwnerEq || undefined}
                optionFilterProp="label"
                onChange={(v) => {
                  const next = (v as string) || '';
                  setPopoverOwnerEq(next);
                  loadPopoverSummary(next, { excludeDeveloping, includeProxyPay: !excludeProxyPay });
                }}
                options={salesUsers.map((u) => ({ label: u.name, value: u.name }))}
              />
            </div>
            {popoverTab === 'category' ? (
              <div style={{ marginBottom: 10, display: 'flex', alignItems: 'center', gap: 8, color: '#666', fontSize: 12 }}>
                <Switch
                  size="small"
                  checked={excludeDeveloping}
                  onChange={(v) => {
                    setExcludeDeveloping(v);
                    loadPopoverSummary(popoverOwnerEq, { excludeDeveloping: v, includeProxyPay: !excludeProxyPay });
                  }}
                />
                <span>排除"开发中"商机（仅看已签约及之后阶段）</span>
              </div>
            ) : null}
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', marginBottom: 12, paddingBottom: 8, borderBottom: '1px solid #f0f0f0' }}>
              <span style={{ color: '#666' }}>
                商机总数{popoverOwnerEq ? `（${popoverOwnerEq}）` : ''}
                {data && popoverTab === 'category' && data.count > data.catTotal.count ? (
                  <Tooltip
                    placement="top"
                    title={
                      <div style={{ maxWidth: 260, fontSize: 12 }}>
                        分类视图需要从报价项推断服务分类，因此<strong>无报价项</strong>的商机不计入；
                        {excludeDeveloping ? '此外打开了「排除开发中」开关，真·开发中的也被剔除。' : ''}
                        切换到「按状态」可看到全量。
                      </div>
                    }
                  >
                    <span style={{ marginLeft: 6, fontSize: 12, color: '#fa8c16', cursor: 'help' }}>
                      （另有 {data.count - data.catTotal.count} 条未计入分类视图）
                    </span>
                  </Tooltip>
                ) : null}
              </span>
              <Text strong style={{ fontSize: 22 }}>
                {data ? (popoverTab === 'category' ? data.catTotal.count : data.count) : '-'}
              </Text>
            </div>
            <Spin spinning={popoverLoading}>
              {popoverTab === 'status' ? (
                <Table
                  size="small"
                  rowKey="status"
                  pagination={false}
                  dataSource={statusRows}
                  locale={{ emptyText: '暂无数据' }}
                  columns={[
                    { title: '状态', dataIndex: 'status', width: 110, render: (s: string) => {
                      const m = statusMeta[s] || { label: s, tag: 'default' };
                      return <Tag color={m.tag}>{m.label}</Tag>;
                    } },
                    { title: '商机数', dataIndex: 'count', width: 80, align: 'right' as const, render: (v: number) => <Text strong>{v}</Text> },
                    { title: 'CNY', width: 180, align: 'right' as const, render: (_: any, r: StatusBucket) => renderCnyCell(r.cny, r.paidCny) },
                    { title: 'IDR', width: 200, align: 'right' as const, render: (_: any, r: StatusBucket) => renderIdrCell(r.idr, r.paidIdr) },
                  ]}
                  summary={() => data && statusRows.length > 0 ? (
                    <Table.Summary fixed>
                      <Table.Summary.Row>
                        <Table.Summary.Cell index={0}><Text strong>合计</Text></Table.Summary.Cell>
                        <Table.Summary.Cell index={1} align="right"><Text strong>{data.count}</Text></Table.Summary.Cell>
                        <Table.Summary.Cell index={2} align="right">{renderCnyCell(data.cny, data.paidCny)}</Table.Summary.Cell>
                        <Table.Summary.Cell index={3} align="right">{renderIdrCell(data.idr, data.paidIdr)}</Table.Summary.Cell>
                      </Table.Summary.Row>
                    </Table.Summary>
                  ) : null}
                />
              ) : (
                <Table
                  size="small"
                  rowKey="category"
                  pagination={false}
                  dataSource={catRows}
                  locale={{ emptyText: '暂无数据' }}
                  expandable={{
                    rowExpandable: (r: CategoryBucket) => (data?.byProduct || []).some((p) => p.category === r.category),
                    expandedRowRender: (r: CategoryBucket) => {
                      const children = (data?.byProduct || []).filter((p) => p.category === r.category);
                      return (
                        <Table
                          size="small"
                          rowKey={(p: ProductBucket) => `${p.category}-${p.productId}-${p.productName}`}
                          pagination={false}
                          dataSource={children}
                          showHeader={false}
                          columns={[
                            { title: '产品', dataIndex: 'productName', width: 110, render: (v: string) => <Text type="secondary" style={{ paddingLeft: 16 }}>↳ {v}</Text> },
                            { title: '商机数', dataIndex: 'count', width: 80, align: 'right' as const },
                            { title: 'CNY', width: 180, align: 'right' as const, render: (_: any, p: ProductBucket) => p.cny > 0 ? `¥${p.cny.toLocaleString()}` : <span style={{ color: '#ccc' }}>-</span> },
                            { title: 'IDR', width: 200, align: 'right' as const, render: (_: any, p: ProductBucket) => p.idr > 0 ? `Rp${p.idr.toLocaleString()}` : <span style={{ color: '#ccc' }}>-</span> },
                          ]}
                        />
                      );
                    },
                  }}
                  columns={[
                    { title: '服务分类', dataIndex: 'category', width: 110, render: (v: string) => <Tag color={catColor[v] || 'default'}>{v}</Tag> },
                    { title: '商机数', dataIndex: 'count', width: 80, align: 'right' as const, render: (v: number) => <Text strong>{v}</Text> },
                    { title: 'CNY', dataIndex: 'cny', width: 180, align: 'right' as const, render: (v: number) => v > 0 ? `¥${v.toLocaleString()}` : <span style={{ color: '#ccc' }}>-</span> },
                    { title: 'IDR', dataIndex: 'idr', width: 200, align: 'right' as const, render: (v: number) => v > 0 ? `Rp${v.toLocaleString()}` : <span style={{ color: '#ccc' }}>-</span> },
                  ]}
                  summary={() => data && catRows.length > 0 ? (
                    <Table.Summary fixed>
                      <Table.Summary.Row>
                        {/* index=0 留给 expandable 的展开图标列，否则合计行整体左移一列 */}
                        <Table.Summary.Cell index={0}>{null}</Table.Summary.Cell>
                        <Table.Summary.Cell index={1}><Text strong>合计</Text></Table.Summary.Cell>
                        <Table.Summary.Cell index={2} align="right"><Text strong>{data.catTotal.count}</Text></Table.Summary.Cell>
                        <Table.Summary.Cell index={3} align="right"><Text strong>{data.catTotal.cny > 0 ? `¥${data.catTotal.cny.toLocaleString()}` : '-'}</Text></Table.Summary.Cell>
                        <Table.Summary.Cell index={4} align="right"><Text strong>{data.catTotal.idr > 0 ? `Rp${data.catTotal.idr.toLocaleString()}` : '-'}</Text></Table.Summary.Cell>
                      </Table.Summary.Row>
                    </Table.Summary>
                  ) : null}
                />
              )}
            </Spin>
          </Modal>
        );
      })()}

      {/* Create/Edit Modal */}
      <ModalForm
        title={currentRow ? t('pages.opportunities.modal.editTitle') : t('pages.opportunities.modal.addTitle')}
        open={modalOpen}
        onOpenChange={(v) => { setModalOpen(v); if (!v) setDupOpps([]); }}
        initialValues={currentRow}
        modalProps={{ destroyOnClose: true, width: 700, styles: { body: { paddingTop: 24 } } }}
        grid={true}
        rowProps={{ gutter: [24, 16] }}
        colProps={{ span: 12 }}
        onFinish={async (values) => {
          // 新建商机时：若该客户 10 天内已有进行中商机，二次确认防重复录入
          if (!currentRow?.id && dupOpps.length > 0) {
            const ok = await new Promise<boolean>((resolve) => {
              Modal.confirm({
                title: '疑似重复录入',
                width: 520,
                content: (
                  <div>
                    <p>该客户最近 10 天已有 {dupOpps.length} 个进行中商机：</p>
                    <ul style={{ paddingLeft: 18, margin: '8px 0' }}>
                      {dupOpps.map((o) => (
                        <li key={o.id}>
                          #{o.id}「{o.name}」<span style={{ color: '#999' }}>· {o.status} · {(o.created_at || '').slice(0, 10)} · {o.owner}</span>
                        </li>
                      ))}
                    </ul>
                    <p style={{ color: '#fa8c16' }}>确认这不是重复录入，仍要新建吗？</p>
                  </div>
                ),
                okText: '确认不是重复，继续新建',
                cancelText: '取消',
                onOk: () => resolve(true),
                onCancel: () => resolve(false),
              });
            });
            if (!ok) return false;
          }
          await saveOpportunity({ ...values, id: currentRow?.id });
          message.success(t('pages.opportunities.msg.saveSuccess'));
          setModalOpen(false);
          setDupOpps([]);
          actionRef.current?.reload();
          return true;
        }}
      >
        <ProFormText name="name" label={t('pages.opportunities.form.name')} rules={[{ required: true }]} />
        <ProFormSelect
          name="customer_id"
          label={t('pages.opportunities.form.customer')}
          rules={[{ required: true, message: t('pages.opportunities.form.customerRequired') }]}
          colProps={{ span: 12 }}
          options={customerOptions}
          placeholder={t('pages.opportunities.form.customer')}
          fieldProps={{
            showSearch: true,
            // label 已把"群编号 / 简称 / 全称 / 分组"用空格拼在一起，子串大小写不敏感匹配
            optionFilterProp: 'label',
            filterOption: (input: string, option: any) => {
              const kw = (input || '').toLowerCase().trim();
              if (!kw) return true;
              return String(option?.label || '').toLowerCase().includes(kw);
            },
            loading: customerOptions.length === 0,
            onChange: async (val: any) => {
              // 仅新建时查重（编辑已有商机不弹）
              if (currentRow?.id || !val) { setDupOpps([]); return; }
              setDupChecking(true);
              try {
                const r: any = await checkCustomerOpenOpportunities(Number(val));
                setDupOpps(r?.data || []);
              } catch { setDupOpps([]); }
              finally { setDupChecking(false); }
            },
          }}
        />
        <ProFormText name="contact_person" label={t('pages.opportunities.form.contactPerson')} />
        <ProFormTextArea colProps={{ span: 24 }} name="requirement" label={t('pages.opportunities.form.requirement')} />
        {/* 防重复录入提示：选客户后实时显示该客户名下 10 天内进行中商机 */}
        {!currentRow?.id && (dupChecking || dupOpps.length > 0) ? (
          <div style={{ gridColumn: '1 / -1' }}>
            {dupChecking ? (
              <Alert type="info" showIcon message="正在检查该客户是否已有进行中商机…" />
            ) : (
              <Alert
                type="warning"
                showIcon
                message={`⚠️ 该客户最近 10 天已有 ${dupOpps.length} 个进行中商机，请确认本次不是重复录入`}
                description={
                  <ul style={{ paddingLeft: 18, margin: 0 }}>
                    {dupOpps.map((o) => (
                      <li key={o.id}>
                        <a onClick={() => { setModalOpen(false); setDupOpps([]); history.push(`/opportunities?oppId=${o.id}`); }}>
                          #{o.id}「{o.name}」
                        </a>
                        <span style={{ color: '#999' }}> · {o.status} · {(o.created_at || '').slice(0, 10)} · {o.owner}</span>
                      </li>
                    ))}
                  </ul>
                }
              />
            )}
          </div>
        ) : null}
        {/* 状态 / 负责人 不在表单中手动编辑：
            - 状态由「确认开始交付执行」按钮等业务动作驱动
            - 负责人由 认领 / 转移 / 创建时自动取当前用户 管理 */}
      </ModalForm>

      {/* Transfer Modal */}
      <Modal
        title={t('pages.opportunities.transfer.title')}
        open={transferModalOpen}
        onCancel={() => setTransferModalOpen(false)}
        onOk={async () => {
          if (transferTarget === '__public__') {
            await transferOpportunity({ id: transferOppId, to_pool: 'public' });
            message.success(t('pages.opportunities.msg.returnedToPublic'));
          } else {
            if (!transferTarget) { message.warning(t('pages.opportunities.msg.selectTransferTarget')); return; }
            await transferOpportunity({ id: transferOppId, new_owner: transferTarget });
            message.success(t('pages.opportunities.msg.transferSuccess'));
          }
          setTransferModalOpen(false);
          actionRef.current?.reload();
        }}
      >
        <Select
          style={{ width: '100%', marginTop: 16 }}
          placeholder={t('pages.opportunities.transfer.placeholder')}
          value={transferTarget || undefined}
          onChange={(v) => setTransferTarget(v)}
          options={[
            { label: `🌐 ${t('pages.opportunities.transfer.returnPublic')}`, value: '__public__' },
            ...salesUsers.map((u) => ({ label: `${u.name} (${u.role === 'admin' ? t('pages.opportunities.transfer.role.admin') : u.role === 'sales_manager' ? t('pages.opportunities.transfer.role.salesManager') : t('pages.opportunities.transfer.role.sales')})`, value: u.name })),
          ]}
        />
      </Modal>

      {/* Detail Drawer with Stage Tabs */}
      <Drawer
        title={detailOpp
          ? `${t('pages.opportunities.detail.titleWithName', { name: detailOpp.name })}${(detailOpp as any).customer_group_name ? `（${(detailOpp as any).customer_group_name}）` : ''}`
          : t('pages.opportunities.detail.title')}
        width="80vw"
        open={detailOpen}
        onClose={() => { setDetailOpen(false); setDetailOpp(undefined); }}
        destroyOnClose
        zIndex={1000}
        extra={
          detailOpp ? (
            <Space>
              {detailOpp.status === 'delivering' && Number((detailOpp as any).dispatched_task_count || 0) === 0 ? (
                <Popconfirm
                  title="从交付撤回"
                  description={
                    <div style={{ maxWidth: 320 }}>
                      <div style={{ color: '#fa8c16', marginBottom: 8 }}>
                        会取消所有还没开始执行的交付任务，商机回到「已签约」状态可重新修改。<br/>
                        如果中台已分配执行，将无法撤回。
                      </div>
                      <Input.TextArea
                        rows={2}
                        placeholder="撤回原因（可选）"
                        value={revertReason}
                        onChange={(e) => setRevertReason(e.target.value)}
                      />
                    </div>
                  }
                  okText="确认撤回"
                  onCancel={() => setRevertReason('')}
                  onConfirm={async () => {
                    try {
                      const res: any = await revertOpportunityToDeveloping(detailOpp.id, revertReason);
                      if (res?.success) {
                        message.success('已从交付撤回');
                        setRevertReason('');
                        setDetailOpen(false);
                        setDetailOpp(undefined);
                        actionRef.current?.reload();
                      } else {
                        message.error(res?.errorMessage || '撤回失败');
                      }
                    } catch (e: any) {
                      message.error(e?.response?.data?.errorMessage || e?.message || '撤回失败');
                    }
                  }}
                >
                  <Button type="primary">从交付撤回</Button>
                </Popconfirm>
              ) : null}
              {detailOpp.status === 'developing' && !(detailOpp as any).signed_at ? (
                <Button danger onClick={() => { setLostReason(''); setLostModalOpen(true); }}>
                  标记为已流失
                </Button>
              ) : null}
              {(detailOpp.status === 'delivering' || detailOpp.status === 'pending_payment')
                && (!termination || termination.status === 'rejected') ? (
                <Button type="primary" danger onClick={async () => {
                  terminationForm.resetFields();
                  // 主动拉一次收款，避免没点过收款 tab 时 payments 为空导致"已确认到账"显示 0
                  if (detailOpp?.id) {
                    try {
                      const payRes: any = await getOpportunityPayments(detailOpp.id);
                      setPayments(payRes?.data || []);
                    } catch {}
                  }
                  setTerminationModalOpen(true);
                }}>
                  申请终止商机
                </Button>
              ) : null}
            </Space>
          ) : null
        }
      >
        {detailOpp && (() => {
          const isDevStatus = (detailOpp.status || '') === 'developing';
          const isPrivilegedRole = currentUser?.role && ['admin', 'dispatcher'].includes(currentUser.role);
          const isSalesRole = currentUser?.role && ['sales', 'sales_manager'].includes(currentUser.role);
          const canEditOpp = isDevStatus || !!isPrivilegedRole;
          // 办理资料独立放开：销售/销售经理在交付阶段也可维护；客户门户由 isPortal 单独锁
          const canEditDocs = canEditOpp || !!isSalesRole;
          // 创建收据 单独放权：销售在交付/待回款阶段也可补收款，仅 已完成 商机不再允许新增
          const canCreateReceipt = canEditOpp || (!!isSalesRole && (detailOpp.status || '') !== 'completed');
          return (
          <>
          {!canEditOpp && (
            <div style={{
              marginBottom: 12,
              padding: '8px 12px',
              background: '#fff7e6',
              border: '1px solid #ffd591',
              borderRadius: 4,
              color: '#d46b08',
              fontSize: 13,
            }}>
              该商机已进入交付阶段，<strong>报价</strong>仅管理员或中台可修改；销售可继续维护签约、收款、付款凭证、办理资料和跟进记录。
            </div>
          )}

          {/* 终止状态横幅 */}
          {termination && ['pending', 'approved', 'refunded', 'rejected'].includes(termination.status) && (
            <div style={{
              marginBottom: 12,
              padding: '10px 14px',
              borderRadius: 4,
              background: termination.status === 'refunded' ? '#fff1f0' : termination.status === 'rejected' ? '#fafafa' : '#fffbe6',
              border: `1px solid ${termination.status === 'refunded' ? '#ffa39e' : termination.status === 'rejected' ? '#d9d9d9' : '#ffd591'}`,
              color: termination.status === 'refunded' ? '#cf1322' : '#d46b08',
              fontSize: 13,
            }}>
              <Text strong>
                {termination.status === 'pending' && '⏳ 终止申请待审批'}
                {termination.status === 'approved' && '✅ 终止已批准，等待财务退款'}
                {termination.status === 'refunded' && `🔴 商机已终止，退款 ${(detailOpp as any)?.currency === 'CNY' ? '¥' : 'Rp'} ${Number(termination.actual_refund || 0).toLocaleString()}`}
                {termination.status === 'rejected' && '❌ 终止申请已驳回'}
              </Text>
              <div style={{ fontSize: 12, marginTop: 4 }}>
                {termination.status === 'rejected' ? `原因：${termination.rejected_reason || '-'}` : `理由：${termination.reason || '-'}`}
                {termination.requested_by_name ? ` · 发起人 ${termination.requested_by_name}` : ''}
                {termination.requested_at ? ` · ${termination.requested_at.slice(0, 16)}` : ''}
              </div>
            </div>
          )}

          {/* 申请终止按钮已挪到 Drawer 顶部右侧 extra 区域 */}
          <Card
            size="small"
            style={{ marginBottom: 16 }}
            title={
              <span>
                <EditOutlined style={{ marginRight: 6 }} />
                {t('pages.opportunities.followup.title')} <Text type="secondary" style={{ fontSize: 12 }}>{t('pages.opportunities.followup.count', { n: followups.length })}</Text>
              </span>
            }
            extra={
              followups.length > 3 ? (
                <a onClick={() => setFollowupsExpanded((s) => !s)}>
                  {followupsExpanded ? t('pages.opportunities.followup.collapse') : t('pages.opportunities.followup.viewAll', { n: followups.length })}
                </a>
              ) : null
            }
          >
            <div style={{ display: 'flex', gap: 8, marginBottom: 8 }}>
              <Input.TextArea
                rows={2}
                value={followupInput}
                placeholder={t('pages.opportunities.followup.placeholder')}
                onChange={(e) => setFollowupInput(e.target.value)}
              />
              <Button
                type="primary"
                onClick={handleAddFollowup}
                disabled={!followupInput.trim()}
              >
                {t('pages.opportunities.followup.add')}
              </Button>
            </div>
            {followups.length === 0 ? (
              <Text type="secondary" style={{ fontSize: 12 }}>
                {t('pages.opportunities.followup.empty.prefix')}
                <Text strong>
                  {' '}
                  {t('pages.opportunities.followup.empty.bold')}
                </Text>{' '}
                {t('pages.opportunities.followup.empty.suffix')}
              </Text>
            ) : (
              <div>
                {(followupsExpanded ? followups : followups.slice(0, 3)).map((f: any) => (
                  <div
                    key={f.id}
                    style={{
                      padding: 8,
                      background: '#fafafa',
                      border: '1px solid #f0f0f0',
                      borderRadius: 4,
                      marginBottom: 6,
                    }}
                  >
                    <div
                      style={{
                        display: 'flex',
                        justifyContent: 'space-between',
                        fontSize: 12,
                        color: '#888',
                        marginBottom: 4,
                      }}
                    >
                      <span>
                        {f.author_name || '-'} · {f.created_at}
                      </span>
                      <Popconfirm
                        title={t('pages.opportunities.followup.confirmDelete')}
                        onConfirm={() => handleDeleteFollowup(f.id)}
                      >
                        <a style={{ color: '#ff4d4f', fontSize: 12 }}>
                          <DeleteOutlined />
                        </a>
                      </Popconfirm>
                    </div>
                    <div style={{ whiteSpace: 'pre-wrap', fontSize: 13 }}>{f.content}</div>
                  </div>
                ))}
              </div>
            )}
          </Card>
          <Steps
            current={['quotation', 'contract', 'invoice', 'documents'].indexOf(activeTab)}
            onChange={(idx) => {
              const keys = ['quotation', 'contract', 'invoice', 'documents'];
              handleTabChange(keys[idx]);
            }}
            style={{ marginBottom: 24 }}
            size="small"
            items={[
              { title: t('pages.opportunities.step.quotation') },
              { title: t('pages.opportunities.step.contract') },
              { title: t('pages.opportunities.step.invoice') },
              { title: t('pages.opportunities.step.documents') },
            ]}
          />
          {activeTab === 'quotation' && (
                <div>
                  <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 16 }}>
                    <Space size="middle">
                      <Text strong style={{ fontSize: 16 }}>{t('pages.opportunities.quot.title')}</Text>
                      <Select
                        value={quotationCurrency}
                        onChange={(v) => handleCurrencyChange(v)}
                        style={{ width: 120 }}
                        options={[
                          { label: t('pages.opportunities.quot.currency.cny'), value: 'CNY' },
                          { label: t('pages.opportunities.quot.currency.idr'), value: 'IDR' },
                        ]}
                      />
                      <span style={{ width: 12, display: 'inline-block' }} />
                      <Text type="secondary" style={{ fontSize: 12 }}>客户属性</Text>
                      <Radio.Group
                        value={customerType}
                        onChange={(e) => {
                          const ct = e.target.value as 'direct' | 'channel';
                          if (ct === customerType) return;
                          // 报价行非空时先确认：切换会用对应价格表覆盖所有单价/小计，手改的也会被覆盖
                          if (quotationItems.length > 0) {
                            Modal.confirm({
                              title: '切换客户类型',
                              content: `切换为「${ct === 'direct' ? '直客' : '渠道'}」后，所有报价行的单价和小计会按对应价格表重新计算，手动调整过的价格也会被覆盖。是否继续？`,
                              okText: '继续切换',
                              cancelText: '保持不变',
                              onOk: () => handleCustomerTypeChange(ct),
                            });
                          } else {
                            handleCustomerTypeChange(ct);
                          }
                        }}
                        size="small"
                        optionType="button"
                        buttonStyle="solid"
                        options={[
                          { label: '直客', value: 'direct' },
                          { label: '渠道', value: 'channel' },
                        ]}
                      />
                    </Space>
                    <Space>
                      <Button type="primary" loading={saving} onClick={handleSaveQuotation} disabled={!canEditOpp}>{t('pages.opportunities.quot.save')}</Button>
                      <Button icon={<ClockCircleOutlined />} onClick={() => setPriceLogOpen(true)}>价格变更记录</Button>
                      {quotationItems.length > 0 && (
                        <Button onClick={() => setPreviewOpen(true)} icon={<FileTextOutlined />}>{t('pages.opportunities.quot.previewBtn')}</Button>
                      )}
                    </Space>
                  </div>
                  <Table
                    dataSource={quotationItems}
                    columns={quotationColumns}
                    rowKey={(_, index) => String(index)}
                    pagination={false}
                    loading={quotationLoading}
                    size="small"
                    scroll={{ x: 900 }}
                    footer={() => {
                      const cs = quotationCurrency === 'CNY' ? '¥' : 'Rp';
                      return (
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 16 }}>
                        <Button type="dashed" icon={<PlusOutlined />} onClick={handleAddItem}>
                          {t('pages.opportunities.quot.addService')}
                        </Button>
                        <div style={{ textAlign: 'right', minWidth: 320 }}>
                          <div style={{ marginBottom: 6 }}>
                            <Text type="secondary" style={{ marginRight: 8 }}>{t('pages.opportunities.quot.discount')}</Text>
                            <Select
                              size="small"
                              style={{ width: 100 }}
                              value={discountType}
                              onChange={(v) => { setDiscountType(v); if (!v) setDiscountValue(0); }}
                              options={[
                                { label: t('pages.opportunities.quot.discount.none'), value: '' },
                                { label: t('pages.opportunities.quot.discount.percent'), value: 'percent' },
                                { label: t('pages.opportunities.quot.discount.amount'), value: 'amount' },
                              ]}
                            />
                            {discountType && (
                              <InputNumber
                                size="small"
                                style={{ width: 120, marginLeft: 8 }}
                                min={0}
                                max={discountType === 'percent' ? 100 : undefined}
                                value={discountValue}
                                onChange={(v) => setDiscountValue(Number(v || 0))}
                                addonAfter={discountType === 'percent' ? '%' : cs}
                                placeholder={discountType === 'percent' ? t('pages.opportunities.quot.discount.percentPlaceholder') : t('pages.opportunities.quot.discount.amountPlaceholder')}
                              />
                            )}
                          </div>
                          <div>
                            <Text style={{ fontSize: 14 }}>{t('pages.opportunities.quot.subtotal')} </Text>
                            <Text style={{ fontSize: 14 }}>{cs} {subtotalAmount.toLocaleString()}</Text>
                          </div>
                          {discountAmount > 0 && (
                            <div>
                              <Text type="danger" style={{ fontSize: 14 }}>{t('pages.opportunities.quot.discountLabel')} </Text>
                              <Text type="danger" style={{ fontSize: 14 }}>-{cs} {discountAmount.toLocaleString()}</Text>
                            </div>
                          )}
                          <div style={{ marginTop: 4 }}>
                            <Text style={{ fontSize: 16 }}>{discountAmount > 0 ? t('pages.opportunities.quot.discountPriceLabel') : t('pages.opportunities.quot.totalLabel')}: </Text>
                            <Text strong style={{ fontSize: 18, color: '#1677ff' }}>
                              {cs} {totalAmount.toLocaleString()}
                            </Text>
                          </div>
                        </div>
                      </div>
                      );
                    }}
                  />
                </div>
          )}
          {activeTab === 'contract' && (
                <div>
                  <Card title={t('pages.opportunities.contract.cardTitle')} style={{ marginBottom: 16 }}>
                    <Upload.Dragger
                      {...getUploadProps('contract')}
                      disabled={!canCreateReceipt}
                      style={{ marginBottom: 16, background: '#fafbff' }}
                    >
                      <p className="ant-upload-drag-icon"><UploadOutlined style={{ color: '#1677ff' }} /></p>
                      <p className="ant-upload-text">{t('pages.opportunities.contract.dragHint')}</p>
                      <p className="ant-upload-hint">{t('pages.opportunities.contract.dragSub')}</p>
                    </Upload.Dragger>
                    <Divider style={{ margin: '4px 0 12px' }} />
                    <List
                      dataSource={contractFiles}
                      locale={{ emptyText: t('pages.opportunities.contract.empty') }}
                      renderItem={(file) => (
                        <List.Item
                          actions={[
                            <a key="preview" onClick={() => handlePreviewFile(file)}><EyeOutlined /> {t('pages.opportunities.contract.preview')}</a>,
                            <Popconfirm key="del" title={t('pages.opportunities.quot.confirmDelete')} onConfirm={async () => {
                              await deleteOpportunityFile(file.id);
                              message.success(t('pages.opportunities.msg.deleteSuccess'));
                              loadTabData('contract');
                            }}>
                              <a style={{ color: 'red' }}>{t('pages.opportunities.contract.delete')}</a>
                            </Popconfirm>,
                          ]}
                        >
                          <List.Item.Meta
                            avatar={
                              isImageFile(file.file_name)
                                ? <img src={getFileUrl(file)} alt="" style={{ width: 48, height: 48, objectFit: 'cover', borderRadius: 4, cursor: 'pointer' }} onClick={() => handlePreviewFile(file)} />
                                : <FileTextOutlined style={{ fontSize: 24 }} />
                            }
                            title={<a onClick={() => handlePreviewFile(file)} style={{ cursor: 'pointer' }}>{file.file_name}</a>}
                            description={t('pages.opportunities.contract.uploadTime', { time: file.created_at })}
                          />
                        </List.Item>
                      )}
                    />
                  </Card>
                </div>
          )}
          {activeTab === 'invoice' && (
                <div>
                  {quotationItems.length > 0 && (
                    <Card title={t('pages.opportunities.invoice.serviceCard')} style={{ marginBottom: 16 }}>
                      <Table
                        dataSource={quotationItems}
                        rowKey={(_, i) => `svc-${i}`}
                        pagination={false}
                        size="small"
                        columns={[
                          { title: t('pages.opportunities.invoice.col.serviceName'), dataIndex: 'service_name', ellipsis: true },
                          { title: t('pages.opportunities.invoice.col.qty'), dataIndex: 'quantity', width: 80 },
                          { title: t('pages.opportunities.invoice.col.unitPrice', { ccy: quotationCurrency }), dataIndex: 'unit_price', width: 120,
                            render: (v: number) => v?.toLocaleString() },
                          { title: t('pages.opportunities.invoice.col.subtotal', { ccy: quotationCurrency }), dataIndex: 'amount', width: 120,
                            render: (v: number) => v?.toLocaleString() },
                        ]}
                        summary={() => {
                          const cs = quotationCurrency === 'CNY' ? '¥' : 'Rp';
                          const hasDiscount = discountAmount > 0;
                          return (
                            <>
                              {hasDiscount && (
                                <>
                                  <Table.Summary.Row>
                                    <Table.Summary.Cell index={0} colSpan={3} align="right">
                                      <Text type="secondary">原价小计</Text>
                                    </Table.Summary.Cell>
                                    <Table.Summary.Cell index={1}>
                                      <Text type="secondary">{cs} {subtotalAmount.toLocaleString()}</Text>
                                    </Table.Summary.Cell>
                                  </Table.Summary.Row>
                                  <Table.Summary.Row>
                                    <Table.Summary.Cell index={0} colSpan={3} align="right">
                                      <Text style={{ color: '#cf1322' }}>
                                        优惠
                                        {discountType === 'percent' ? `（${discountValue}%）` : '（按金额）'}
                                      </Text>
                                    </Table.Summary.Cell>
                                    <Table.Summary.Cell index={1}>
                                      <Text style={{ color: '#cf1322' }}>- {cs} {discountAmount.toLocaleString()}</Text>
                                    </Table.Summary.Cell>
                                  </Table.Summary.Row>
                                </>
                              )}
                              <Table.Summary.Row>
                                <Table.Summary.Cell index={0} colSpan={3} align="right">
                                  <strong>{hasDiscount ? '折后' : ''}{t('pages.opportunities.invoice.totalLabel')}</strong>
                                </Table.Summary.Cell>
                                <Table.Summary.Cell index={1}>
                                  <strong>{cs} {totalAmount.toLocaleString()}</strong>
                                </Table.Summary.Cell>
                              </Table.Summary.Row>
                            </>
                          );
                        }}
                      />
                    </Card>
                  )}
                  {payments.length > 0 && payments.map((p: any) => {
                    const pCs = p.payment_method?.startsWith('idr') ? 'Rp' : '¥';
                    const invFilesRaw: any = p.invoice_files;
                    let invFiles: any[] = [];
                    try {
                      if (typeof invFilesRaw === 'string') invFiles = JSON.parse(invFilesRaw || '[]') || [];
                      else if (Array.isArray(invFilesRaw)) invFiles = invFilesRaw;
                    } catch {}
                    const invStatus = (p as any).invoice_status;
                    const isAutoBalance = typeof p.notes === 'string' && p.notes.includes('系统自动生成');
                    return (
                    <Card
                      key={p.id}
                      title={
                        <span>
                          {t('pages.opportunities.invoice.receiptCard')}
                          <Tag color={p.payment_ratio === '100%' ? 'green' : 'blue'} style={{ marginLeft: 8 }}>{p.payment_ratio || '100%'}</Tag>
                          {isAutoBalance ? <Tag color="orange" style={{ marginLeft: 4 }}>尾款</Tag> : null}
                        </span>
                      }
                      style={{ marginBottom: 16 }}
                    >
                      <div>
                        <div style={{ marginBottom: 8, display: 'flex', justifyContent: 'flex-end', gap: 12 }}>
                          <a onClick={() => { setReceiptPreviewData(p); setReceiptPreviewOpen(true); }}>{t('pages.opportunities.invoice.previewBtn')}</a>
                          {p.billing_company && (
                            <a onClick={() => {
                              Modal.info({
                                title: t('pages.opportunities.invoice.billingInfo'),
                                width: 500,
                                content: (
                                  <Descriptions column={1} size="small" style={{ marginTop: 16 }}>
                                    <Descriptions.Item label={t('pages.opportunities.invoice.billing.company')}>{p.billing_company || '-'}</Descriptions.Item>
                                    <Descriptions.Item label={t('pages.opportunities.invoice.billing.taxNumber')}>{p.billing_tax_number || '-'}</Descriptions.Item>
                                    <Descriptions.Item label={t('pages.opportunities.invoice.billing.address')}>{p.billing_address || '-'}</Descriptions.Item>
                                    <Descriptions.Item label={t('pages.opportunities.invoice.billing.phone')}>{p.billing_phone || '-'}</Descriptions.Item>
                                    <Descriptions.Item label={t('pages.opportunities.invoice.billing.bankInfo')}>{p.billing_bank_info || '-'}</Descriptions.Item>
                                  </Descriptions>
                                ),
                              });
                            }}>{t('pages.opportunities.invoice.billingInfo')}</a>
                          )}
                          {invStatus === 'issued' && invFiles.length > 0 && (
                            <a onClick={() => {
                              Modal.info({
                                title: t('pages.opportunities.invoice.invoiceProof'),
                                width: 720,
                                icon: null,
                                content: (
                                  <div
                                    style={{
                                      display: 'grid',
                                      gridTemplateColumns: 'repeat(auto-fill, minmax(220px, 1fr))',
                                      gap: 12,
                                      marginTop: 12,
                                    }}
                                  >
                                    {invFiles.map((f: any, idx: number) => {
                                      const url = `${API_BASE_URL}?action=serveFile&path=${encodeURIComponent(f.file_path)}`;
                                      const isImg = /\.(jpe?g|png|gif|webp|bmp)$/i.test(f.file_name || f.file_path);
                                      return (
                                        <div key={idx} style={{ border: '1px solid #f0f0f0', borderRadius: 6, padding: 8, background: '#fafafa' }}>
                                          <div style={{ height: 180, background: '#fff', display: 'flex', alignItems: 'center', justifyContent: 'center', overflow: 'hidden', marginBottom: 6 }}>
                                            {isImg ? (
                                              <img src={url} alt={f.file_name} style={{ maxHeight: 180, maxWidth: '100%', objectFit: 'contain' }} />
                                            ) : (
                                              <Text type="secondary" style={{ padding: 8, textAlign: 'center' }}>{t('pages.opportunities.invoice.notImage')}</Text>
                                            )}
                                          </div>
                                          <div style={{ fontSize: 12 }}>
                                            <div style={{ fontWeight: 500, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }} title={f.file_name}>
                                              {f.file_name}
                                            </div>
                                            <a href={url} target="_blank" rel="noreferrer">{t('pages.opportunities.invoice.download')}</a>
                                          </div>
                                        </div>
                                      );
                                    })}
                                  </div>
                                ),
                              });
                            }}>
                              <Tag color="green" style={{ cursor: 'pointer' }}>{t('pages.opportunities.invoice.invoiceIssued', { n: invFiles.length })}</Tag>
                            </a>
                          )}
                          {invStatus === 'pending' && (
                            <Tag color="orange">{t('pages.opportunities.invoice.invoicePending')}</Tag>
                          )}
                          {/* 编辑收据：pending 状态可改 抬头 / 付款方式 / 金额 / 备注 */}
                          {p.status !== 'confirmed' && invStatus !== 'issued' && (
                            <a
                              style={{ marginRight: 8 }}
                              onClick={() => setEditingPayment(p)}
                            >
                              编辑
                            </a>
                          )}
                          {/* 撤销收据：仅当 status != confirmed 且 invoice_status != issued 才可删 */}
                          {p.status !== 'confirmed' && invStatus !== 'issued' && (
                            <Popconfirm
                              title="撤销这张收据？"
                              description={invStatus === 'pending'
                                ? '会同时撤销对应的开票申请（系统会通知财务）。'
                                : '该操作不可恢复。'}
                              okText="确认撤销"
                              okButtonProps={{ danger: true }}
                              onConfirm={async () => {
                                try {
                                  const res: any = await deleteOpportunityPayment(p.id);
                                  if (res?.success) {
                                    message.success('已撤销');
                                    loadTabData('invoice');
                                  } else {
                                    message.error(res?.errorMessage || '撤销失败');
                                  }
                                } catch (e: any) {
                                  message.error(e?.response?.data?.errorMessage || e?.message || '撤销失败');
                                }
                              }}
                            >
                              <a style={{ color: '#ff4d4f' }}>撤销收据</a>
                            </Popconfirm>
                          )}
                          {p.status !== 'confirmed' && invStatus === 'issued' && (
                            <Tooltip title="已开票的收据不可直接撤销，请联系财务先作废发票">
                              <span style={{ color: '#bfbfbf', cursor: 'not-allowed' }}>撤销收据</span>
                            </Tooltip>
                          )}
                          {/* 0% 首款已审批：仅 admin 可撤销审批，让收据回到 pending 重新审 */}
                          {(() => {
                            const ratioPct = parseInt(String(p.payment_ratio || '').replace(/[^0-9]/g, ''), 10);
                            const isZeroAdvance = ratioPct === 0 || (Number(p.amount) || 0) <= 0;
                            const isAdmin = currentUser?.role === 'admin';
                            if (!(isZeroAdvance && p.status === 'confirmed' && isAdmin)) return null;
                            return (
                              <a
                                style={{ color: '#cf1322' }}
                                onClick={() => {
                                  let reason = '';
                                  Modal.confirm({
                                    title: '撤销 0% 首款审批',
                                    icon: null,
                                    width: 480,
                                    zIndex: 9999,
                                    okText: '确认撤销',
                                    okButtonProps: { danger: true },
                                    cancelText: '取消',
                                    content: (
                                      <div>
                                        <div style={{ background: '#fffbe6', border: '1px solid #ffe58f', padding: '8px 12px', borderRadius: 4, color: '#874d00', fontSize: 12, marginBottom: 12 }}>
                                          ⚠️ 撤销后该收款回到 pending 状态，需销售经理重新审批。若该商机已自动生成交付任务，需人工处理。
                                        </div>
                                        <div style={{ fontSize: 12, marginBottom: 6 }}>撤销原因（必填）：</div>
                                        <Input.TextArea
                                          autoFocus
                                          rows={3}
                                          placeholder="例：客户取消订单 / 审批信息有误 / 等..."
                                          onChange={(e) => { reason = e.target.value; }}
                                        />
                                      </div>
                                    ),
                                    onOk: async () => {
                                      const r = reason.trim();
                                      if (!r) {
                                        message.warning('请填写撤销原因');
                                        return Promise.reject();
                                      }
                                      try {
                                        const res: any = await revokeOpportunityPayment({ id: p.id, reason: r });
                                        if (res?.success) {
                                          message.success('已撤销 0% 首款审批');
                                          loadTabData('invoice');
                                        } else {
                                          message.error(res?.errorMessage || '撤销失败');
                                          return Promise.reject();
                                        }
                                      } catch (e: any) {
                                        message.error(e?.response?.data?.errorMessage || e?.message || '撤销失败');
                                        return Promise.reject();
                                      }
                                    },
                                  });
                                }}
                              >
                                撤销审批
                              </a>
                            );
                          })()}
                        </div>
                        <Descriptions column={3} size="small" style={{ width: '100%' }}>
                          <Descriptions.Item label={t('pages.opportunities.invoice.paymentRatio')}>
                            <Tag color={p.payment_ratio === '100%' ? 'green' : 'blue'}>{p.payment_ratio || '100%'}</Tag>
                          </Descriptions.Item>
                          <Descriptions.Item label={t('pages.opportunities.invoice.amount')}>{pCs} {p.amount?.toLocaleString()}</Descriptions.Item>
                          <Descriptions.Item label={t('pages.opportunities.invoice.paymentMethod')}>{paymentMethodLabels[p.payment_method]}</Descriptions.Item>
                          <Descriptions.Item label={t('pages.opportunities.invoice.taxRate')}>
                            {(() => {
                              const taxTypeLabels: Record<string, string> = {
                                none: t('pages.opportunities.invoice.taxLabel.none'),
                                rmb_1pct: t('pages.opportunities.invoice.taxLabel.rmb1pct'),
                                idr_customer_tax: t('pages.opportunities.invoice.taxLabel.idrCustomer'),
                                idr_company_tax: t('pages.opportunities.invoice.taxLabel.idrCompany'),
                              };
                              return <span>{taxTypeLabels[p.tax_type] || t('pages.opportunities.invoice.taxLabel.none')}{p.tax_amount ? ` (${t('pages.opportunities.invoice.taxAmount')}: ${pCs}${p.tax_amount.toLocaleString()})` : ''}</span>;
                            })()}
                          </Descriptions.Item>
                          <Descriptions.Item label={t('pages.opportunities.invoice.account')}>
                            {p.payment_method?.includes('_qr')
                              ? `${p.account_company || '-'} - ${p.account_name || t('pages.opportunities.invoice.qrPlaceholder')}`
                              : <>
                                  {p.account_company ? `${p.account_company} - ${p.account_bank || ''}` : '-'}
                                  {p.account_number ? ` (${p.account_number})` : ''}
                                </>
                            }
                          </Descriptions.Item>
                          <Descriptions.Item label={t('pages.opportunities.invoice.status')}>
                            <Tag color={p.status === 'confirmed' ? 'green' : 'orange'}>
                              {p.status === 'confirmed' ? t('pages.opportunities.invoice.status.confirmed') : t('pages.opportunities.invoice.status.pending')}
                            </Tag>
                          </Descriptions.Item>
                          {p.billing_company && (
                            <Descriptions.Item label={t('pages.opportunities.invoice.billingCompany')}>{p.billing_company}</Descriptions.Item>
                          )}
                          <Descriptions.Item label={t('pages.opportunities.invoice.time')}>{p.created_at}</Descriptions.Item>
                          {(p as any).exchange_rate > 0 && (
                            <Descriptions.Item label={t('pages.opportunities.invoice.exchangeRate')}>1 {(p as any).quotation_currency} = {(p as any).exchange_rate} {p.payment_method?.startsWith('idr') ? 'IDR' : 'CNY'}</Descriptions.Item>
                          )}
                          {p.status === 'confirmed' && (p as any).actual_amount > 0 && (
                            <Descriptions.Item label={t('pages.opportunities.invoice.actualReceived')}>
                              {(() => {
                                const diff = Math.abs(Number((p as any).actual_amount || 0) - Number(p.amount || 0)) > 0.001;
                                return (
                                  <span style={{ color: diff ? '#fa8c16' : undefined, fontWeight: 600 }}>
                                    {pCs} {Number((p as any).actual_amount).toLocaleString()}
                                    {diff ? ` ${t('pages.opportunities.invoice.mismatch')}` : ''}
                                  </span>
                                );
                              })()}
                            </Descriptions.Item>
                          )}
                          {p.status === 'confirmed' && (p as any).confirmed_by_name && (
                            <Descriptions.Item label={t('pages.opportunities.invoice.confirmedBy')}>{(p as any).confirmed_by_name}</Descriptions.Item>
                          )}
                          {p.status === 'confirmed' && (p as any).confirmed_at && (
                            <Descriptions.Item label={t('pages.opportunities.invoice.confirmedAt')}>{(p as any).confirmed_at}</Descriptions.Item>
                          )}
                        </Descriptions>
                        {(p as any).confirmation_notes && (
                          <div style={{ marginTop: 8 }}>
                            <Text type="secondary">{t('pages.opportunities.invoice.confirmNotes')} </Text>
                            <Text style={{ whiteSpace: 'pre-wrap' }}>{(p as any).confirmation_notes}</Text>
                          </div>
                        )}
                        {quotationItems.length > 0 && (
                          <div style={{ marginTop: 8 }}>
                            <Text type="secondary">{t('pages.opportunities.invoice.serviceList')} </Text>
                            <Text>{quotationItems.map((item) => {
                              // 优先取最新产品名（同步服务定价改名），quotation_items.service_name 是快照兜底
                              const prod = products.find((p) => p.id === item.product_id);
                              const name = prod?.name_zh || item.service_name || '';
                              const isTrademark = String((prod as any)?.category || '').includes('商标') || String((prod as any)?.subcategory || '').includes('商标');
                              const cat = Number((item as any).category_count || 1);
                              if (isTrademark && cat > 1) {
                                return `${name}（${item.quantity || 1} 商标 × ${cat} 类目）`;
                              }
                              return name;
                            }).filter(Boolean).join(', ')}</Text>
                          </div>
                        )}
                        {/* 付款凭证：和 payment 行直接绑定，财务/销售收到客户转账截图后内部上传 */}
                        <div style={{ marginTop: 12, padding: 8, background: '#fafafa', borderRadius: 4 }}>
                          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 6 }}>
                            <Text strong style={{ fontSize: 13 }}>付款凭证 ({((p as any).proofs || []).length})</Text>
                            <Upload
                              name="file"
                              action={`${API_BASE_URL}?action=uploadFile`}
                              headers={{ Authorization: `Bearer ${localStorage.getItem('token') || ''}` }}
                              data={{ opportunity_id: detailOpp?.id, file_type: 'payment_proof', payment_id: p.id }}
                              showUploadList={false}
                              disabled={!canCreateReceipt}
                              onChange={(info: any) => {
                                if (info.file.status === 'done') {
                                  if (info.file.response?.success !== false) {
                                    message.success(t('pages.opportunities.msg.uploadSuccess'));
                                    loadTabData('invoice');
                                  } else {
                                    message.error(info.file.response?.errorMessage || t('pages.opportunities.msg.uploadFail'));
                                  }
                                } else if (info.file.status === 'error') {
                                  message.error(`${info.file.name} ${t('pages.opportunities.msg.uploadFail')}`);
                                }
                              }}
                            >
                              <Button size="small" icon={<UploadOutlined />} disabled={!canCreateReceipt}>上传凭证</Button>
                            </Upload>
                          </div>
                          {((p as any).proofs || []).length === 0 ? (
                            <Text type="secondary" style={{ fontSize: 12 }}>暂无</Text>
                          ) : (
                            <Space direction="vertical" size={4} style={{ width: '100%' }}>
                              {((p as any).proofs || []).map((pf: any) => (
                                <div key={pf.id} style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 12 }}>
                                  <FileTextOutlined style={{ color: '#1677ff' }} />
                                  <a onClick={() => handlePreviewFile({ file_name: pf.file_name, file_path: pf.file_path })} style={{ flex: 1, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{pf.file_name}</a>
                                  <Text type="secondary" style={{ fontSize: 11 }}>{(pf.created_at || '').slice(0, 16)}</Text>
                                  <Popconfirm title={t('pages.opportunities.quot.confirmDelete')} onConfirm={async () => {
                                    await deleteOpportunityFile(pf.id);
                                    message.success(t('pages.opportunities.msg.deleteSuccess'));
                                    loadTabData('invoice');
                                  }}>
                                    <a style={{ color: '#ff4d4f' }}>删除</a>
                                  </Popconfirm>
                                </div>
                              ))}
                            </Space>
                          )}
                        </div>
                      </div>
                    </Card>
                    );
                  })}
                  <Card title={t('pages.opportunities.invoice.newReceiptCard')} style={{ marginBottom: 16 }}>
                    <Form form={paymentForm} layout="vertical"
                      initialValues={{ receipt_customer_name: (detailOpp as any)?.customer_full_name || detailOpp?.customer_name || '' }}
                    >
                      <Form.Item name="receipt_customer_name" label={t('pages.opportunities.invoice.customerName')}>
                        <Input placeholder={t('pages.opportunities.invoice.customerNamePlaceholder')} />
                      </Form.Item>
                      <Form.Item name="payment_method" label={t('pages.opportunities.invoice.method.required')} rules={[{ required: true }]}>
                        <Radio.Group onChange={(e) => {
                          const m = e.target.value;
                          setSelectedMethod(m);
                          const cfgs = taxConfigs[m] || [];
                          paymentForm.setFieldValue('tax_type', cfgs.length === 1 ? cfgs[0].type : undefined);
                        }}>
                          <Radio.Button value="rmb_public">{t('pages.opportunities.invoice.method.rmbPublic')}</Radio.Button>
                          <Radio.Button value="rmb_private">{t('pages.opportunities.invoice.method.rmbPrivate')}</Radio.Button>
                          <Radio.Button value="rmb_public_qr">{t('pages.opportunities.invoice.method.rmbPublicQr')}</Radio.Button>
                          <Radio.Button value="rmb_private_qr">{t('pages.opportunities.invoice.method.rmbPrivateQr')}</Radio.Button>
                          <Radio.Button value="idr_public">{t('pages.opportunities.invoice.method.idrPublic')}</Radio.Button>
                          <Radio.Button value="idr_private">{t('pages.opportunities.invoice.method.idrPrivate')}</Radio.Button>
                          <Radio.Button value="idr_qr">{t('pages.opportunities.invoice.method.idrQr')}</Radio.Button>
                        </Radio.Group>
                      </Form.Item>
                      {/* Tax type selector */}
                      {selectedMethod && taxConfigs[selectedMethod] && (
                        <Form.Item name="tax_type" label={t('pages.opportunities.invoice.tax.label')} rules={[{ required: true, message: t('pages.opportunities.invoice.tax.required') }]}
                          initialValue={taxConfigs[selectedMethod]?.length === 1 ? taxConfigs[selectedMethod][0].type : undefined}
                        >
                          <Radio.Group>
                            {taxConfigs[selectedMethod].map((tc) => (
                              <Radio key={tc.type} value={tc.type}>{t(tc.labelKey)}</Radio>
                            ))}
                          </Radio.Group>
                        </Form.Item>
                      )}
                      <Form.Item name="payment_ratio" label={t('pages.opportunities.invoice.ratio.label')} rules={[{ required: true }]}>
                        <Radio.Group onChange={() => paymentForm.setFieldsValue({})}>
                          <Radio value="100%">{t('pages.opportunities.invoice.ratio.full')}</Radio>
                          <Radio value="70%">{t('pages.opportunities.invoice.ratio.70')}</Radio>
                          <Radio value="50%">{t('pages.opportunities.invoice.ratio.50')}</Radio>
                          <Radio value="25%">{t('pages.opportunities.invoice.ratio.25')}</Radio>
                          <Radio value="0%">{t('pages.opportunities.invoice.ratio.0')}</Radio>
                        </Radio.Group>
                      </Form.Item>
                      <Form.Item name="amount" hidden><Input /></Form.Item>
                      <Form.Item name="exchange_rate" hidden><Input /></Form.Item>
                      {/* 跨币种汇率输入 */}
                      {(() => {
                        const paymentCcy = selectedMethod?.startsWith('idr') ? 'IDR' : selectedMethod?.startsWith('rmb') ? 'CNY' : '';
                        const isCross = paymentCcy && paymentCcy !== quotationCurrency;
                        if (!isCross) return null;
                        const fromLabel = quotationCurrency === 'CNY' ? t('pages.opportunities.invoice.ccy.cny') : t('pages.opportunities.invoice.ccy.idr');
                        const toLabel = paymentCcy === 'IDR' ? t('pages.opportunities.invoice.ccy.idr') : t('pages.opportunities.invoice.ccy.cny');
                        return (
                          <Form.Item label={t('pages.opportunities.invoice.fxLabel', { from: fromLabel, to: toLabel })} required>
                            <InputNumber
                              style={{ width: '100%' }}
                              placeholder={t('pages.opportunities.invoice.fxPlaceholder', { from: fromLabel, to: toLabel })}
                              min={0}
                              value={exchangeRate || undefined}
                              onChange={(v) => {
                                setExchangeRate(v || 0);
                                paymentForm.setFieldValue('exchange_rate', v || 0);
                              }}
                            />
                            {exchangeRate > 0 && (
                              <Text type="secondary" style={{ fontSize: 12 }}>
                                报价 {quotationCurrency === 'CNY' ? '¥' : 'Rp'}{totalAmount.toLocaleString()} ≈ {paymentCcy === 'IDR' ? 'Rp' : '¥'}{Math.round(totalAmount * exchangeRate).toLocaleString()}
                              </Text>
                            )}
                          </Form.Item>
                        );
                      })()}
                      <Form.Item shouldUpdate={(prev, cur) => prev.payment_ratio !== cur.payment_ratio || prev.tax_type !== cur.tax_type} noStyle>
                        {() => {
                          const ratio = paymentForm.getFieldValue('payment_ratio');
                          const taxType = paymentForm.getFieldValue('tax_type');
                          // Determine if cross-currency
                          const paymentCcy = selectedMethod?.startsWith('idr') ? 'IDR' : selectedMethod?.startsWith('rmb') ? 'CNY' : '';
                          const isCross = paymentCcy && paymentCcy !== quotationCurrency;
                          // Base amount in quotation currency
                          // 把 "70%" / "0%" 等解析成 0..1 的小数；非法值兜底到 1（100%）
                          const ratioPct = parseInt(String(ratio || '').replace(/[^0-9]/g, ''), 10);
                          const ratioDec = Number.isFinite(ratioPct) && ratioPct >= 0 && ratioPct <= 100 ? ratioPct / 100 : 1;
                          const quotBase = totalAmount * ratioDec;
                          // Convert to payment currency if cross-currency
                          const baseAmount = isCross && exchangeRate > 0 ? Math.round(quotBase * exchangeRate) : quotBase;
                          const payCs = paymentCcy === 'IDR' ? 'Rp' : paymentCcy === 'CNY' ? '¥' : (quotationCurrency === 'CNY' ? '¥' : 'Rp');
                          const quotCs = quotationCurrency === 'CNY' ? '¥' : 'Rp';
                          // Calculate tax
                          const configs = taxConfigs[selectedMethod] || [];
                          const taxCfg = configs.find((c) => c.type === taxType);
                          let untaxedAmt = baseAmount;
                          let taxAmt = 0;
                          let totalWithTax = baseAmount;
                          if (taxCfg) {
                            if (taxCfg.formula === 'customer') {
                              // 客户承担PPh23: 每项/0.98得DPP, PPh23=DPP×2%, 客户付=DPP-PPh23
                              const dpp = Math.round(baseAmount / 0.98);
                              taxAmt = Math.round(dpp * 0.02);
                              untaxedAmt = dpp; // DPP (含税基数)
                              totalWithTax = dpp - taxAmt; // 客户最终付款
                            } else if (taxCfg.formula === 'customer_rmb') {
                              // 客户承担增值税1%: 客户付款 = 原价 + 1%
                              taxAmt = Math.round(baseAmount * 0.01);
                              untaxedAmt = baseAmount;
                              totalWithTax = baseAmount + taxAmt;
                            } else if (taxCfg.type === 'idr_company_tax') {
                              // 斑兔承担PPh23: 客户付原价×0.98
                              taxAmt = Math.round(baseAmount * 0.02);
                              untaxedAmt = baseAmount;
                              totalWithTax = baseAmount - taxAmt;
                            }
                          }
                          if (ratio && (!isCross || exchangeRate > 0)) {
                            paymentForm.setFieldValue('amount', totalWithTax);
                          }
                          const showAmount = isCross && !exchangeRate ? false : !!ratio;
                          return (
                            <Form.Item label={t('pages.opportunities.invoice.payAmount')}>
                              <Text strong style={{ fontSize: 16 }}>
                                {payCs} {showAmount ? totalWithTax.toLocaleString() : '-'}
                              </Text>
                              {ratio === '70%' && (
                                <Text type="secondary" style={{ marginLeft: 8 }}>
                                  {t('pages.opportunities.invoice.amountHint.70', { sym: quotCs, base: totalAmount.toLocaleString(), cross: isCross && exchangeRate > 0 ? ` × ${exchangeRate}` : '' })}
                                </Text>
                              )}
                              {ratio === '50%' && (
                                <Text type="secondary" style={{ marginLeft: 8 }}>
                                  {t('pages.opportunities.invoice.amountHint.50', { sym: quotCs, base: totalAmount.toLocaleString(), cross: isCross && exchangeRate > 0 ? ` × ${exchangeRate}` : '' })}
                                </Text>
                              )}
                              {ratio === '25%' && (
                                <Text type="secondary" style={{ marginLeft: 8 }}>
                                  {t('pages.opportunities.invoice.amountHint.25', { sym: quotCs, base: totalAmount.toLocaleString(), cross: isCross && exchangeRate > 0 ? ` × ${exchangeRate}` : '' })}
                                </Text>
                              )}
                              {isCross && ratio && ratio !== '70%' && ratio !== '50%' && ratio !== '25%' && exchangeRate > 0 && (
                                <Text type="secondary" style={{ marginLeft: 8 }}>
                                  {t('pages.opportunities.invoice.amountHint.fx', { sym: quotCs, base: quotBase.toLocaleString(), rate: exchangeRate })}
                                </Text>
                              )}
                              {showAmount && taxAmt > 0 && (
                                <div style={{ marginTop: 8, fontSize: 13, color: '#666' }}>
                                  {taxCfg?.formula === 'customer' ? (
                                    <>
                                      <div>{t('pages.opportunities.invoice.dpp', { sym: payCs, amt: untaxedAmt.toLocaleString() })}</div>
                                      <div>{t('pages.opportunities.invoice.pph23', { sym: payCs, amt: taxAmt.toLocaleString() })}</div>
                                      <div style={{ fontWeight: 'bold' }}>{t('pages.opportunities.invoice.customerPay.dpp', { sym: payCs, amt: totalWithTax.toLocaleString() })}</div>
                                    </>
                                  ) : (
                                    <>
                                      <div>{t('pages.opportunities.invoice.quotAmount', { sym: payCs, amt: untaxedAmt.toLocaleString() })}</div>
                                      <div>{t('pages.opportunities.invoice.tax.amount', { sym: payCs, amt: taxAmt.toLocaleString() })}
                                        {taxCfg?.type === 'idr_company_tax' ? t('pages.opportunities.invoice.tax.companyBear') : taxCfg?.formula === 'customer_rmb' ? t('pages.opportunities.invoice.tax.customerBear') : ''}
                                      </div>
                                      <div style={{ fontWeight: 'bold' }}>{t('pages.opportunities.invoice.customerPay', { sym: payCs, amt: totalWithTax.toLocaleString() })}</div>
                                    </>
                                  )}
                                </div>
                              )}
                            </Form.Item>
                          );
                        }}
                      </Form.Item>
                      {selectedMethod && (
                        <Form.Item
                          name="account_id"
                          label={t('pages.opportunities.invoice.account')}
                          rules={[
                            { required: true, message: t('pages.opportunities.invoice.account.required') },
                            // 币种一致校验：付款方式与所选账户必须同币种（rmb_* ↔ rmb_*，idr_* ↔ idr_*）
                            {
                              validator: async (_, value) => {
                                if (!value || !selectedMethod) return;
                                const acc = paymentAccounts.find((a) => a.id === value);
                                if (!acc) return;
                                const pm3 = String(selectedMethod).slice(0, 3).toLowerCase();
                                const at3 = String(acc.type || '').slice(0, 3).toLowerCase();
                                if ((pm3 === 'idr' || pm3 === 'rmb') && pm3 !== at3) {
                                  throw new Error(`所选账户币种(${at3 === 'idr' ? '印尼盾' : '人民币'})与付款方式(${pm3 === 'idr' ? '印尼盾' : '人民币'})不一致，请重新选择`);
                                }
                              },
                            },
                          ]}
                          extra={
                            filteredAccounts.length === 0 ? (
                              <span style={{ color: '#ff4d4f' }}>
                                {t('pages.opportunities.invoice.account.empty')}
                              </span>
                            ) : null
                          }
                        >
                          <Select
                            placeholder={
                              filteredAccounts.length === 0
                                ? t('pages.opportunities.invoice.account.emptyPlaceholder')
                                : t('pages.opportunities.invoice.account.placeholder')
                            }
                            notFoundContent={t('pages.opportunities.invoice.account.notFound')}
                            disabled={filteredAccounts.length === 0}
                          >
                            {filteredAccounts.map((a) => (
                              <Select.Option key={a.id} value={a.id}>
                                {selectedMethod?.includes('_qr')
                                  ? `${a.company_name} - ${a.account_name || t('pages.opportunities.invoice.qrPlaceholder')}`
                                  : `${a.company_name} - ${a.bank_name} (${a.account_number})`}
                              </Select.Option>
                            ))}
                          </Select>
                        </Form.Item>
                      )}
                      <Form.Item shouldUpdate={(prev, cur) => prev.account_id !== cur.account_id} noStyle>
                        {() => {
                          const accId = paymentForm.getFieldValue('account_id');
                          const acc = paymentAccounts.find((a) => a.id === accId);
                          if (!acc?.qr_code_url) return null;
                          return (
                            <Form.Item label={t('pages.opportunities.invoice.qrCode')}>
                              <img src={acc.qr_code_url} alt={t('pages.opportunities.invoice.qrCode')} style={{ maxWidth: 200, border: '1px solid #eee', borderRadius: 8, padding: 4 }} />
                            </Form.Item>
                          );
                        }}
                      </Form.Item>
                      {(selectedMethod === 'rmb_public' || selectedMethod === 'rmb_public_qr') && (
                        <>
                          <Divider>{t('pages.opportunities.invoice.billing.divider')}</Divider>
                          <Row gutter={24}>
                            <Col span={12}>
                              <Form.Item name="billing_company" label={t('pages.opportunities.invoice.billing.company')}>
                                <Input />
                              </Form.Item>
                            </Col>
                            <Col span={12}>
                              <Form.Item name="billing_tax_number" label={t('pages.opportunities.invoice.billing.taxNumber')}>
                                <Input />
                              </Form.Item>
                            </Col>
                            <Col span={12}>
                              <Form.Item name="billing_address" label={t('pages.opportunities.invoice.billing.address')}>
                                <Input />
                              </Form.Item>
                            </Col>
                            <Col span={12}>
                              <Form.Item name="billing_phone" label={t('pages.opportunities.invoice.billing.phone')}>
                                <Input />
                              </Form.Item>
                            </Col>
                            <Col span={24}>
                              <Form.Item name="billing_bank_info" label={t('pages.opportunities.invoice.billing.bankInfo')}>
                                <Input />
                              </Form.Item>
                            </Col>
                          </Row>
                        </>
                      )}
                      <Form.Item>
                        <Button type="primary" onClick={handleCreatePayment} disabled={!canCreateReceipt}>{t('pages.opportunities.invoice.createReceipt')}</Button>
                      </Form.Item>
                    </Form>
                  </Card>
                </div>
          )}
          {activeTab === 'documents' && (
                <div>
                  <Card
                    size="small"
                    style={{ marginBottom: 12, background: '#f0f5ff', border: '1px solid #adc6ff' }}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8 }}>
                      <div>
                        <div style={{ fontWeight: 600, marginBottom: 4 }}>
                          <GlobalOutlined style={{ marginRight: 6, color: '#0052D9' }} />
                          {t('pages.opportunities.docs.portalTitle')}
                        </div>
                        <div style={{ color: '#666', fontSize: 12 }}>
                          {t('pages.opportunities.docs.portalDesc')}
                        </div>
                      </div>
                      <Button
                        type="primary"
                        icon={<EyeOutlined />}
                        loading={portalLoading}
                        onClick={async () => {
                          if (!detailOpp?.id) return;
                          setPortalLoading(true);
                          let existing: any = null;
                          try {
                            existing = await getCustomerPortal(detailOpp.id);
                          } catch { /* ignore - will generate */ }
                          try {
                            if (existing && existing.success && existing.token) {
                              setPortalInfoState({ token: existing.token, password: existing.password, enabled: existing.enabled });
                              setPortalModalOpen(true);
                            } else {
                              const gen: any = await generateCustomerPortal(detailOpp.id, false);
                              if (gen.success) {
                                setPortalInfoState({ token: gen.token, password: gen.password, enabled: 1 });
                                setPortalModalOpen(true);
                              } else {
                                message.error(gen.errorMessage || t('pages.opportunities.msg.generateFail'));
                              }
                            }
                          } catch (e: any) {
                            message.error(e?.response?.data?.errorMessage || e?.message || t('pages.opportunities.msg.generateFail'));
                          } finally {
                            setPortalLoading(false);
                          }
                        }}
                      >
                        {t('pages.opportunities.docs.portalBtn')}
                      </Button>
                    </div>
                  </Card>
                  {(() => {
                    // Group by product from quotation items
                    const serviceProducts = quotationItems
                      .filter((item) => item.product_id)
                      .map((item) => {
                        let product = products.find((p) => Number(p.id) === Number(item.product_id));
                        // 商品被归档时 products(status=active) 拿不到 → 用 item 自带字段合成最小 product 兜底
                        if (!product) {
                          const it: any = item;
                          product = {
                            id: Number(it.product_id),
                            name_zh: it.product_name || it.service_name || '',
                            required_documents: it.product_required_documents || '',
                            document_schema_code: it.product_document_schema_code || '',
                            category: it.product_category || '',
                            subcategory: it.product_subcategory || '',
                          } as any;
                        }
                        return product ? { item, product } : null;
                      })
                      .filter(Boolean) as { item: API.QuotationItem; product: API.Product }[];

                    if (serviceProducts.length === 0) {
                      return <Card><Text type="secondary">{t('pages.opportunities.docs.selectServiceFirst')}</Text></Card>;
                    }

                    return serviceProducts.map(({ item, product }) => {
                      // 启用 schema 的服务（PT PMA/PMDN 等）走 SchemaSection 渲染，跳过老的 required_documents 列表
                      if (product.document_schema_code) {
                        return (
                          <SchemaSection
                            key={item.id}
                            opportunityId={detailOpp?.id || 0}
                            quotationItem={item}
                            product={product}
                            oppDocuments={oppDocuments}
                            reloadDocuments={() => loadTabData('documents')}
                            canEdit={canEditDocs}
                          />
                        );
                      }
                      // upstream 机制已废弃：所有 required_documents 一律按客户提交项处理
                      let requiredDocs: { name: string; type: string }[] = [];
                      const raw = (product.required_documents || '').trim();
                      if (raw) {
                        try {
                          const parsed = JSON.parse(raw);
                          if (Array.isArray(parsed)) {
                            requiredDocs = parsed.map((d: any) => ({
                              name: String(d.name || ''),
                              type: d.type === 'text' ? 'text' : 'file',
                            })).filter((d) => d.name);
                          }
                        } catch {
                          // Fallback: parse "name|type[|source]" per line（第三段 source 已忽略）
                          requiredDocs = raw.split(/\r?\n/).map((line) => {
                            const [n, t] = line.split('|').map((s) => (s || '').trim());
                            if (!n) return null;
                            const norm = (t || '').toLowerCase();
                            const type = (norm === 'text' || norm === '文本') ? 'text' : 'file';
                            return { name: n, type };
                          }).filter(Boolean) as { name: string; type: string }[];
                        }
                      }

                      // 同 product 在本商机 quotation_items 里出现几次：>1 才需要按 quotation_item_id 区分
                      const sameProductCount = quotationItems.filter((q) => q.product_id === product.id).length;
                      // 按 quotation_item 精确过滤；只有同产品出现 ≥2 次时才严格匹配 quotation_item_id
                      // 否则放宽（覆盖"删过报价行重建导致 quotation_item_id 漂移"的历史数据）
                      // PDO/SQLite 把整数列返回成字符串，比对前统一 Number()
                      const productDocs = oppDocuments.filter((d) => {
                        if (Number((d as any).product_id || 0) !== Number(product.id)) return false;
                        if (sameProductCount <= 1) return true;
                        const dQi = Number((d as any).quotation_item_id || 0);
                        return dQi === 0 || dQi === Number(item.id);
                      });
                      // 数量>1：一律拆 N 份子区块（签证=每个申请人一份；其它=每套一份）
                      const qty = Math.max(1, Number((item as any).quantity || 1));
                      const units: string[] = qty > 1 ? Array.from({ length: qty }, (_, i) => String(i + 1)) : [''];
                      const matchQi = (d: any) => {
                        if (sameProductCount <= 1) return true;
                        const dQi = Number(d.quotation_item_id || 0);
                        return dQi === 0 || dQi === Number(item.id);
                      };
                      // 严格按 (doc_name, unit_key, qi) 匹配。历史上各种漂移/错位已由
                      // scripts/normalize_opportunity_documents.sql 一次性归一化；read 侧不再兜底
                      const normName = (s: string) => String(s || '').replace(/^\d+\s*[.、]\s*/, '').trim();
                      const findExistingDoc = (docName: string, unitKey: string) => {
                        const target = normName(docName);
                        return productDocs.find((d) => {
                          if (normName(d.doc_name) !== target) return false;
                          if (((d as any).unit_key || '') !== (unitKey || '')) return false;
                          return matchQi(d);
                        });
                      };

                      return (
                        <Card
                          key={item.id}
                          title={
                            <Space>
                              <FileTextOutlined />
                              {item.service_name || product.name_zh}
                              {qty > 1 ? <Tag color="blue">数量 × {qty}</Tag> : null}
                            </Space>
                          }
                          style={{ marginBottom: 16 }}
                        >
                          {requiredDocs.length === 0 ? (
                            <Text type="secondary">{t('pages.opportunities.docs.notConfigured')}</Text>
                          ) : (
                            units.map((unitKey) => (
                            <div key={unitKey || 'one'} style={{ marginTop: unitKey ? 12 : 0, paddingTop: unitKey ? 8 : 0, borderTop: unitKey ? '2px solid #eef3fc' : undefined }}>
                            {unitKey ? (
                              <div style={{ fontSize: 13, fontWeight: 600, color: '#0052D9', marginBottom: 8 }}>
                                申请人 / 单位 #{unitKey}
                              </div>
                            ) : null}
                            <List
                              grid={{ gutter: 16, column: 2, xs: 1, sm: 1, md: 2 }}
                              dataSource={requiredDocs}
                              renderItem={(doc) => {
                                // 严格按 (doc_name, unit_key, quotation_item_id) 命中；
                                // 不再 fallback 到 product_id 宽匹配，避免其它 unit 的记录串扰
                                const existing = findExistingDoc(doc.name, unitKey);
                                const isSubmitted = existing?.status === 'submitted';

                                return (
                                  <List.Item
                                    actions={
                                      existing
                                        ? [
                                            existing.file_path ? (
                                              <a
                                                key="preview"
                                                onClick={() => {
                                                  const fp = existing.file_path || '';
                                                  const url = fp.startsWith('http')
                                                    ? fp
                                                    : `${API_BASE_URL}?action=serveFile&path=${encodeURIComponent(fp)}`;
                                                  const fname = existing.file_name || fp.split('/').pop() || 'download';
                                                  if (isImageFile(fname)) {
                                                    setPreviewFileUrl(url);
                                                    setPreviewFileName(fname);
                                                    setPreviewFileVisible(true);
                                                  } else if (isPdfFile(fname)) {
                                                    window.open(url, '_blank', 'noopener,noreferrer');
                                                  } else {
                                                    triggerDownload(url, fname);
                                                  }
                                                }}
                                              >
                                                {t('pages.opportunities.docs.preview')}
                                              </a>
                                            ) : null,
                                            <Popconfirm key="del" title={t('pages.opportunities.quot.confirmDelete')} onConfirm={async () => {
                                              await deleteOpportunityDocument(existing.id);
                                              message.success(t('pages.opportunities.msg.deleteSuccess'));
                                              loadTabData('documents');
                                            }}>
                                              <a style={{ color: 'red' }}>{t('pages.opportunities.contract.delete')}</a>
                                            </Popconfirm>,
                                          ].filter(Boolean)
                                        : []
                                    }
                                  >
                                    <div style={{ width: '100%' }}>
                                      <div style={{ display: 'flex', alignItems: 'center', marginBottom: 8, flexWrap: 'wrap', gap: 4 }}>
                                        {isSubmitted ? (
                                          <CheckCircleOutlined style={{ color: '#52c41a', marginRight: 8 }} />
                                        ) : (
                                          <ClockCircleOutlined style={{ color: '#faad14', marginRight: 8 }} />
                                        )}
                                        <Text strong>{doc.name}</Text>
                                        <Tag color={doc.type === 'file' ? 'blue' : 'green'}>
                                          {doc.type === 'file' ? t('pages.opportunities.docs.typeFile') : t('pages.opportunities.docs.fillText')}
                                        </Tag>
                                        {isSubmitted && <Tag color="success">{t('pages.opportunities.docs.submitted')}</Tag>}
                                        {doc.type === 'file' && isPassportDoc(doc.name) && (
                                          <span style={{ marginLeft: 'auto' }}>
                                            <PassportExampleButton size="small" />
                                          </span>
                                        )}
                                      </div>
                                      {doc.type === 'file' ? (
                                        existing && existing.file_name ? (
                                          <div>
                                            <FileTextOutlined style={{ marginRight: 4 }} />
                                            <Text>{existing.file_name}</Text>
                                          </div>
                                        ) : isPassportDoc(doc.name) ? (
                                          <PassportUploadButton
                                            accept="image/*,application/pdf"
                                            buttonProps={{ size: 'small', disabled: !canEditDocs }}
                                            doUpload={async (f: File) => {
                                              const fd = new FormData();
                                              fd.append('file', f);
                                              fd.append('opportunity_id', String(detailOpp?.id || ''));
                                              fd.append('file_type', 'document');
                                              const res = await fetch(`${API_BASE_URL}?action=uploadFile`, {
                                                method: 'POST',
                                                headers: { Authorization: `Bearer ${localStorage.getItem('token') || ''}` },
                                                body: fd,
                                              });
                                              const json = await res.json();
                                              if (!json.success) throw new Error(json.errorMessage || t('pages.opportunities.msg.uploadFail'));
                                              await saveOpportunityDocument({
                                                id: existing?.id,
                                                opportunity_id: detailOpp?.id,
                                                product_id: product.id,
                                                quotation_item_id: item.id,
                                                unit_key: unitKey,
                                                doc_name: doc.name,
                                                doc_type: 'file',
                                                file_path: json.data?.file_path || '',
                                                file_name: f.name,
                                                status: 'submitted',
                                              });
                                              message.success(t('pages.opportunities.msg.uploadSuccess'));
                                              loadTabData('documents');
                                              // 销售上传完护照后自动同步申请人 OCR
                                              if (isPassportDoc(doc.name)) triggerPassportOcr(detailOpp?.id, product.id);
                                            }}
                                          >
                                            {t('pages.opportunities.docs.uploadPassport')}
                                          </PassportUploadButton>
                                        ) : (
                                          <Upload
                                            name="file"
                                            action={`${API_BASE_URL}?action=uploadFile`}
                                            headers={{ Authorization: `Bearer ${localStorage.getItem('token') || ''}` }}
                                            data={{ opportunity_id: detailOpp?.id, file_type: 'document' }}
                                            showUploadList={false}
                                            disabled={!canEditDocs}
                                            accept={isItkDocument(doc.name, '') ? 'image/*,application/pdf' : undefined}
                                            beforeUpload={async (file) => {
                                              // ITK/ITAS 类文档：上传前本地识别有效期并用 Modal 提示
                                              if (isItkDocument(doc.name, file.name)) {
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
                                              return true; // 继续上传
                                            }}
                                            onChange={async (info) => {
                                              if (info.file.status === 'done' && info.file.response?.success) {
                                                await saveOpportunityDocument({
                                                  id: existing?.id,
                                                  opportunity_id: detailOpp?.id,
                                                  product_id: product.id,
                                                  quotation_item_id: item.id,
                                                  unit_key: unitKey,
                                                  doc_name: doc.name,
                                                  doc_type: 'file',
                                                  file_path: info.file.response.data?.file_path || '',
                                                  file_name: info.file.name,
                                                  status: 'submitted',
                                                });
                                                message.success(t('pages.opportunities.msg.uploadSuccess'));
                                                loadTabData('documents');
                                                if (isPassportDoc(doc.name)) triggerPassportOcr(detailOpp?.id, product.id);
                                              }
                                            }}
                                          >
                                            <Button icon={<UploadOutlined />} size="small" disabled={!canEditDocs}>{t('pages.opportunities.docs.uploadFile')}</Button>
                                          </Upload>
                                        )
                                      ) : (() => {
                                        const editKey = existing?.id ? `id:${existing.id}` : `new:${item.id}|${unitKey}|${doc.name}`;
                                        return docEditingId === editKey ? (
                                          <Space.Compact style={{ width: '100%' }}>
                                            <Input
                                              value={docEditText}
                                              onChange={(e) => setDocEditText(e.target.value)}
                                              placeholder={t('pages.opportunities.docs.inputPlaceholder')}
                                            />
                                            <Button type="primary" onClick={async () => {
                                              await saveOpportunityDocument({
                                                id: existing?.id,
                                                opportunity_id: detailOpp?.id,
                                                product_id: product.id,
                                                quotation_item_id: item.id,
                                                unit_key: unitKey,
                                                doc_name: doc.name,
                                                doc_type: 'text',
                                                text_value: docEditText,
                                                status: 'submitted',
                                              });
                                              message.success(t('pages.opportunities.msg.saveSuccess'));
                                              setDocEditingId(null);
                                              setDocEditText('');
                                              loadTabData('documents');
                                            }} disabled={!canEditDocs}>{t('pages.opportunities.notes.save')}</Button>
                                            <Button onClick={() => { setDocEditingId(null); setDocEditText(''); }}>{t('pages.opportunities.notes.cancel')}</Button>
                                          </Space.Compact>
                                        ) : (
                                          <div>
                                            {existing?.text_value ? (
                                              <Text>{existing.text_value}</Text>
                                            ) : null}
                                            <Button
                                              type="link"
                                              size="small"
                                              disabled={!canEditDocs}
                                              onClick={() => {
                                                setDocEditingId(editKey);
                                                setDocEditText(existing?.text_value || '');
                                              }}
                                            >
                                              {existing?.text_value ? t('pages.opportunities.docs.modify') : t('pages.opportunities.docs.fill')}
                                            </Button>
                                          </div>
                                        );
                                      })()}
                                    </div>
                                  </List.Item>
                                );
                              }}
                            />
                            </div>
                            ))
                          )}
                          {requiredDocs.length > 0 && (() => {
                            const done = requiredDocs.filter((r) =>
                              productDocs.some((d) => d.doc_name === r.name && d.status === 'submitted'),
                            ).length;
                            return (
                              <div style={{ marginTop: 12, textAlign: 'right' }}>
                                <Text type="secondary">客户资料 {done}/{requiredDocs.length} 已提交</Text>
                              </div>
                            );
                          })()}
                          {(() => {
                            // 只读 mirror：交付执行里申请人卡上传的护照/eVISA/ITK/ITAS
                            const tasksForProduct = applicantTasks.filter((t) => t.product_id === product.id);
                            if (tasksForProduct.length === 0) return null;
                            const KIND_LABELS: Record<string, string> = { passport: '护照', evisa: 'eVISA', itk: 'ITK', itas: 'ITAS' };
                            const allApplicants: Array<{ task_id: number; unit_key: string; a: any }> = [];
                            tasksForProduct.forEach((t) => {
                              (t.applicants || []).forEach((a: any) => allApplicants.push({ task_id: t.task_id, unit_key: t.unit_key, a }));
                            });
                            if (allApplicants.length === 0) return null;
                            return (
                              <div style={{ marginTop: 16, paddingTop: 12, borderTop: '1px dashed #d9d9d9' }}>
                                <div style={{ fontSize: 13, fontWeight: 600, color: '#0052D9', marginBottom: 8 }}>
                                  申请人资料（来自交付执行，只读）
                                </div>
                                <div style={{ color: '#999', fontSize: 12, marginBottom: 8 }}>
                                  如需修改请到「交付执行」对应任务里操作。
                                </div>
                                <div style={{ overflowX: 'auto' }}>
                                  <table style={{ width: '100%', fontSize: 13, borderCollapse: 'collapse' }}>
                                    <thead>
                                      <tr style={{ background: '#fafafa' }}>
                                        <th style={{ padding: '6px 8px', border: '1px solid #f0f0f0', minWidth: 110 }}>姓名</th>
                                        <th style={{ padding: '6px 8px', border: '1px solid #f0f0f0', minWidth: 140 }}>护照号</th>
                                        <th style={{ padding: '6px 8px', border: '1px solid #f0f0f0', minWidth: 140 }}>护照</th>
                                        <th style={{ padding: '6px 8px', border: '1px solid #f0f0f0', minWidth: 140 }}>eVISA</th>
                                        <th style={{ padding: '6px 8px', border: '1px solid #f0f0f0', minWidth: 140 }}>ITK</th>
                                        <th style={{ padding: '6px 8px', border: '1px solid #f0f0f0', minWidth: 140 }}>ITAS</th>
                                      </tr>
                                    </thead>
                                    <tbody>
                                      {allApplicants.map(({ task_id, unit_key, a }, i) => (
                                        <tr key={`${task_id}-${unit_key}-${a.idx}-${i}`}>
                                          <td style={{ padding: '6px 8px', border: '1px solid #f0f0f0' }}>{a.name_zh || a.name || '-'}{a.name_pinyin ? <span style={{ color: '#999', fontSize: 12 }}> / {a.name_pinyin}</span> : null}</td>
                                          <td style={{ padding: '6px 8px', border: '1px solid #f0f0f0' }}>{a.passport || '-'}</td>
                                          {['passport', 'evisa', 'itk', 'itas'].map((k) => {
                                            const f = a.files && a.files[k];
                                            return (
                                              <td key={k} style={{ padding: '6px 8px', border: '1px solid #f0f0f0' }}>
                                                {f && f.path ? (
                                                  <a href={`${API_BASE_URL}?action=serveFile&path=${encodeURIComponent(f.path)}`} target="_blank" rel="noreferrer">
                                                    <FileTextOutlined /> {f.name || KIND_LABELS[k]}
                                                  </a>
                                                ) : <span style={{ color: '#bfbfbf' }}>—</span>}
                                              </td>
                                            );
                                          })}
                                        </tr>
                                      ))}
                                    </tbody>
                                  </table>
                                </div>
                              </div>
                            );
                          })()}
                        </Card>
                      );
                    });
                  })()}
                  {(() => {
                    // Gate: compute missing docs per product
                    const parseDocs = (raw: string) => {
                      raw = (raw || '').trim();
                      if (!raw) return [] as { name: string; type: string }[];
                      try {
                        const parsed = JSON.parse(raw);
                        if (Array.isArray(parsed)) {
                          return parsed
                            .map((d: any) => ({ name: String(d.name || ''), type: d.type === 'text' ? 'text' : 'file' }))
                            .filter((d) => d.name);
                        }
                      } catch {}
                      return raw
                        .split(/\r?\n/)
                        .map((line) => {
                          const [n, t] = line.split('|').map((s) => (s || '').trim());
                          if (!n) return null as any;
                          const norm = (t || '').toLowerCase();
                          const type = norm === 'text' || norm === '文本' ? 'text' : 'file';
                          return { name: n, type };
                        })
                        .filter(Boolean) as { name: string; type: string }[];
                    };
                    const missing: string[] = [];
                    let totalReq = 0, totalDone = 0;
                    quotationItems.filter((it) => it.product_id).forEach((it) => {
                      const product = products.find((p) => p.id === it.product_id);
                      if (!product) return;
                      const reqs = parseDocs(product.required_documents || '');
                      const productDocs = oppDocuments.filter((d) => Number((d as any).product_id || 0) === Number(product.id));
                      const normName2 = (s: string) => String(s || '').replace(/^\d+\s*[.、]\s*/, '').trim();
                      totalReq += reqs.length;
                      reqs.forEach((r) => {
                        const target = normName2(r.name);
                        const found = productDocs.find((d) => normName2(d.doc_name) === target && d.status === 'submitted');
                        if (found) totalDone += 1;
                        else missing.push(`${it.service_name || product.name_zh} - ${r.name}`);
                      });
                    });
                    const allDone = totalReq > 0 && missing.length === 0;
                    const status = (detailOpp as any)?.status || '';
                    const isDelivering = status === 'delivering';
                    const isPendingFinal = status === 'pending_payment';
                    const isCompleted = status === 'completed';
                    const started = isDelivering || isPendingFinal || isCompleted;
                    // 付款门控：至少有 1 笔付款 且 所有付款均已确认
                    const paymentsList = payments || [];
                    const pendingPayments = paymentsList.filter((p: any) => (p.status || '') !== 'confirmed').length;
                    const paymentDone = paymentsList.length > 0 && pendingPayments === 0;
                    // 组合单判定：含"公司注册" + 其他服务。组合单跳过资料齐全校验
                    // （组合单里非注册任务一开始就挂起，不在启动时收集资料）
                    const hasCompanyReg = quotationItems.some((it) => {
                      const p = products.find((pp) => pp.id === it.product_id);
                      if (!p) return false;
                      const sub = (p as any).subcategory || '';
                      const name = p.name_zh || '';
                      return sub.includes('公司注册') || name.includes('公司注册');
                    });
                    const hasOther = quotationItems.some((it) => {
                      const p = products.find((pp) => pp.id === it.product_id);
                      if (!p) return false;
                      const sub = (p as any).subcategory || '';
                      const name = p.name_zh || '';
                      return !(sub.includes('公司注册') || name.includes('公司注册'));
                    });
                    const isCombo = hasCompanyReg && hasOther;
                    // 资料齐全不再作为启动交付门槛（仅前端展示进度），真正门槛由付款确认控制
                    const docsOk = true;
                    return (
                      <div style={{ marginTop: 24, textAlign: 'center' }}>
                        {!started && !isCombo && !allDone && missing.length > 0 ? (
                          <div style={{ marginBottom: 12, color: '#faad14', fontSize: 12 }}>
                            {t('pages.opportunities.docs.missingHint', { n: missing.length })}
                          </div>
                        ) : null}
                        {!started && docsOk && !paymentDone ? (
                          <div style={{ marginBottom: 12, color: '#ff4d4f', fontSize: 13 }}>
                            {paymentsList.length === 0
                              ? t('pages.opportunities.docs.paymentNoneHint')
                              : t('pages.opportunities.docs.paymentPendingHint', { n: pendingPayments })}
                          </div>
                        ) : null}
                        {!started && isCombo ? (
                          <div style={{ marginBottom: 12, color: '#1677ff', fontSize: 12 }}>
                            {t('pages.opportunities.docs.comboHint')}
                          </div>
                        ) : null}
                        {!started && !isCombo && totalReq === 0 ? (
                          <div style={{ marginBottom: 12, color: '#faad14', fontSize: 13 }}>
                            {t('pages.opportunities.docs.configureHint')}
                          </div>
                        ) : null}
                        {isDelivering ? (
                          <Button type="primary" size="large" disabled>
                            {t('pages.opportunities.docs.btn.delivering')}
                          </Button>
                        ) : isPendingFinal ? (
                          <Button size="large" style={{ background: '#fa8c16', color: '#fff', borderColor: '#fa8c16' }} disabled>
                            {t('pages.opportunities.docs.btn.pendingFinal')}
                          </Button>
                        ) : isCompleted ? (
                          <Button size="large" disabled>
                            {t('pages.opportunities.docs.btn.completed')}
                          </Button>
                        ) : (
                          <Button
                            type="primary"
                            size="large"
                            disabled={!docsOk || !paymentDone}
                            onClick={async () => {
                              try {
                                const res: any = await confirmStartDelivery(detailOpp?.id as number);
                                if (res.success) {
                                  message.success(t('pages.opportunities.msg.deliveryPushed', { n: res.created }));
                                  setDetailOpp({ ...(detailOpp as any), status: 'delivering' });
                                  loadTabData('documents');
                                  actionRef.current?.reload();
                                } else {
                                  if (res.missing && res.missing.length) {
                                    Modal.error({
                                      title: t('pages.opportunities.docs.modal.missingTitle'),
                                      content: (
                                        <List
                                          size="small"
                                          dataSource={res.missing}
                                          renderItem={(m: string) => <List.Item>{m}</List.Item>}
                                        />
                                      ),
                                    });
                                  } else {
                                    message.error(res.errorMessage || t('pages.opportunities.docs.startFail'));
                                  }
                                }
                              } catch (e: any) {
                                const body = e?.response?.data;
                                message.error(body?.errorMessage || e?.message || t('pages.opportunities.docs.startFail'));
                              }
                            }}
                          >
                            {t('pages.opportunities.docs.btn.startDelivery', { done: totalDone, total: totalReq })}
                          </Button>
                        )}
                      </div>
                    );
                  })()}
                  <Card size="small" style={{ marginTop: 16 }} title="📋 资料变更日志">
                    <DocChangeLog opportunityId={detailOpp?.id} />
                  </Card>
                </div>
          )}
          </>
          );
        })()}
      </Drawer>

      {/* 申请终止 Modal */}
      {(() => {
        const paidTotal = (payments || [])
          .filter((p: any) => p.status === 'confirmed')
          .reduce((s: number, p: any) => s + Number(p.amount || 0), 0);
        const cs = (detailOpp as any)?.currency === 'CNY' ? '¥' : 'Rp';
        const pctOptions = [10, 20, 30, 40, 50, 80];
        return (
        <>
        <Modal
          title="申请终止商机"
          open={terminationModalOpen}
          onCancel={() => setTerminationModalOpen(false)}
          onOk={async () => {
            if (!detailOpp?.id) return;
            try {
              const v = await terminationForm.validateFields();
              const pct = Number(v.refund_pct) || 0;
              const refundAmt = Math.round(paidTotal * pct / 100);
              const r: any = await requestTermination({
                opportunity_id: detailOpp.id,
                reason: v.reason,
                requested_refund: refundAmt,
              });
              if (r?.success !== false) {
                message.success('终止申请已提交，等待经理审批');
                setTerminationModalOpen(false);
                try {
                  const tr: any = await getTerminationByOpp(detailOpp.id);
                  setTermination(tr?.data || null);
                } catch {}
              } else {
                message.error(r?.errorMessage || '提交失败');
              }
            } catch (e: any) {
              if (e?.errorFields) return;
              message.error(e?.message || '提交失败');
            }
          }}
          okText="提交申请"
          okButtonProps={{ danger: true }}
          destroyOnClose
          zIndex={9999}
        >
          <Form form={terminationForm} layout="vertical">
            <div style={{ marginBottom: 12, padding: 10, background: '#fff7e6', border: '1px solid #ffd591', borderRadius: 4, fontSize: 12, color: '#d46b08' }}>
              ⚠️ 提交后将通知销售经理审批。批准后系统会自动取消进行中的所有任务；财务会按你选择的比例退款（不超过已收款 80%）。
            </div>
            <div style={{ marginBottom: 12, padding: 10, background: '#f0f5ff', border: '1px solid #adc6ff', borderRadius: 4, fontSize: 13 }}>
              客户已确认到账：<b>{cs} {paidTotal.toLocaleString()}</b>
            </div>
            <Form.Item name="reason" label="终止原因" rules={[{ required: true, message: '请详细说明终止原因' }]}>
              <Input.TextArea rows={3} placeholder="例：客户突然出国、客户改变主意、其他不可抗力等" />
            </Form.Item>
            <Form.Item
              name="refund_pct"
              label="退款比例（按已收款百分比）"
              rules={[{ required: true, message: '请选择退款比例' }]}
            >
              <Radio.Group optionType="button" buttonStyle="solid">
                {pctOptions.map((p) => (
                  <Radio.Button key={p} value={p}>{p}%</Radio.Button>
                ))}
              </Radio.Group>
            </Form.Item>
            <Form.Item shouldUpdate noStyle>
              {() => {
                const pct = Number(terminationForm.getFieldValue('refund_pct')) || 0;
                if (!pct) return null;
                const amt = Math.round(paidTotal * pct / 100);
                return (
                  <div style={{ marginTop: -8, padding: 10, background: '#fff1f0', border: '1px solid #ffa39e', borderRadius: 4, fontSize: 13, color: '#cf1322' }}>
                    预计退款金额：<b>{cs} {amt.toLocaleString()}</b>
                    <span style={{ marginLeft: 8, color: '#8c8c8c' }}>= {cs} {paidTotal.toLocaleString()} × {pct}%</span>
                  </div>
                );
              }}
            </Form.Item>
          </Form>
        </Modal>

        <Modal
          title="标记为已流失"
          open={lostModalOpen}
          onCancel={() => setLostModalOpen(false)}
          confirmLoading={lostSubmitting}
          okText="确认标记"
          okButtonProps={{ danger: true }}
          destroyOnClose
          zIndex={9999}
          onOk={async () => {
            if (!detailOpp?.id) return;
            if (!lostReason.trim()) { message.error('请填写流失原因'); return; }
            setLostSubmitting(true);
            try {
              const r: any = await markOpportunityLost(detailOpp.id, lostReason.trim());
              if (r?.success) {
                message.success('已标记为流失');
                setLostModalOpen(false);
                setDetailOpen(false);
                setDetailOpp(undefined);
                actionRef.current?.reload();
              } else {
                message.error(r?.errorMessage || '操作失败');
              }
            } catch (e: any) {
              message.error(e?.response?.data?.errorMessage || e?.message || '操作失败');
            } finally {
              setLostSubmitting(false);
            }
          }}
        >
          <div style={{ marginBottom: 12, padding: 10, background: '#fff0f6', border: '1px solid #ffadd2', borderRadius: 4, fontSize: 12, color: '#c41d7f' }}>
            标记后商机将移入「已流失」，不计入业务统计；不涉及退款。仅开发中（未签约）的商机可标记，已签约请走「终止商机」。
          </div>
          <Form layout="vertical">
            <Form.Item label="流失原因" required>
              <Input.TextArea
                rows={3}
                value={lostReason}
                onChange={(e) => setLostReason(e.target.value)}
                placeholder="例：客户预算不足、选择了竞品、需求暂缓、联系不上等"
              />
            </Form.Item>
          </Form>
        </Modal>
        </>
        );
      })()}

      {/* File Preview Modal — 必须 zIndex>=9999，否则二次打开会被 Drawer (1000) 累加压住 */}
      <Modal
        open={previewFileVisible}
        title={previewFileName}
        footer={null}
        onCancel={() => setPreviewFileVisible(false)}
        width={800}
        zIndex={9999}
        styles={{ body: { textAlign: 'center', padding: 16 } }}
      >
        <img src={previewFileUrl} alt={previewFileName} style={{ maxWidth: '100%', maxHeight: '70vh' }} />
      </Modal>

      {/* Edit Product Required Documents Modal */}
      <Modal
        title={t('pages.opportunities.docs.editModal.title')}
        open={!!editingProductDocs}
        onCancel={() => setEditingProductDocs(null)}
        zIndex={9999}
        onOk={async () => {
          if (!editingProductDocs) return;
          const lines = editingProductDocs.docs.split('\n').filter((l) => l.trim());
          const docs = lines.map((line) => {
            const parts = line.split('|');
            return { name: parts[0]?.trim() || '', type: parts[1]?.trim() || 'file' };
          }).filter((d) => d.name);
          await updateProductDocuments({
            id: editingProductDocs.productId,
            required_documents: JSON.stringify(docs),
          });
          // refresh products
          const res = await getProducts({ pageSize: 999, status: 'active' });
          setProducts(res.data || []);
          message.success(t('pages.opportunities.docs.editModal.saved'));
          setEditingProductDocs(null);
          if (detailOpp) loadTabData('documents');
        }}
        okText={t('pages.opportunities.notes.save')}
      >
        <div style={{ marginBottom: 12 }}>
          <Text type="secondary">{t('pages.opportunities.docs.editModal.hint')}</Text>
          <br />
          <Text type="secondary">{t('pages.opportunities.docs.editModal.example')}</Text>
          <pre style={{ background: '#f5f5f5', padding: 8, borderRadius: 4, fontSize: 12 }}>
{`护照扫描件|file
公司营业执照|file
法人姓名|text
联系电话|text`}
          </pre>
        </div>
        <Input.TextArea
          rows={10}
          value={editingProductDocs?.docs || ''}
          onChange={(e) => setEditingProductDocs((prev) => prev ? { ...prev, docs: e.target.value } : null)}
          placeholder={t('pages.opportunities.docs.editModal.placeholder')}
        />
      </Modal>

      {/* Customer Portal Link Modal */}
      <Modal
        title={t('pages.opportunities.portal.title')}
        open={portalModalOpen}
        onCancel={() => setPortalModalOpen(false)}
        width={560}
        zIndex={3000}
        footer={[
          <Popconfirm
            key="regen"
            title={t('pages.opportunities.portal.confirmRegen')}
            onConfirm={async () => {
              if (!detailOpp?.id) return;
              setPortalLoading(true);
              try {
                const res: any = await generateCustomerPortal(detailOpp.id, true);
                if (res.success) {
                  setPortalInfoState({ token: res.token, password: res.password, enabled: 1 });
                  message.success(t('pages.opportunities.msg.regenerated'));
                } else {
                  message.error(res.errorMessage || t('pages.opportunities.msg.regenerateFail'));
                }
              } finally {
                setPortalLoading(false);
              }
            }}
          >
            <Button danger loading={portalLoading}>{t('pages.opportunities.portal.regenBtn')}</Button>
          </Popconfirm>,
          <Button key="close" type="primary" onClick={() => setPortalModalOpen(false)}>{t('pages.opportunities.portal.closeBtn')}</Button>,
        ]}
      >
        {portalInfo && (() => {
          const url = `${window.location.origin}/customer-portal?token=${portalInfo.token}`;
          const urlWithPwd = `${url}&p=${portalInfo.password}`;
          const copy = (text: string, label: string) => {
            navigator.clipboard?.writeText(text).then(
              () => message.success(t('pages.opportunities.msg.copied', { label })),
              () => message.error(t('pages.opportunities.msg.copyFail')),
            );
          };
          return (
            <div>
              <div style={{ marginBottom: 16 }}>
                <div style={{ color: '#666', fontSize: 12, marginBottom: 6 }}>{t('pages.opportunities.portal.urlLabel')}</div>
                <Input.Group compact>
                  <Input value={url} readOnly style={{ width: 'calc(100% - 80px)' }} />
                  <Button type="primary" onClick={() => copy(url, t('pages.opportunities.portal.urlCopy'))} style={{ width: 80 }}>{t('pages.opportunities.portal.copy')}</Button>
                </Input.Group>
              </div>
              <div style={{ marginBottom: 16 }}>
                <div style={{ color: '#666', fontSize: 12, marginBottom: 6 }}>{t('pages.opportunities.portal.passwordLabel')}</div>
                <Input.Group compact>
                  <Input value={portalInfo.password} readOnly style={{ width: 'calc(100% - 80px)', fontFamily: 'monospace', fontSize: 16, fontWeight: 600, letterSpacing: 2 }} />
                  <Button type="primary" onClick={() => copy(portalInfo.password, t('pages.opportunities.portal.passwordCopy'))} style={{ width: 80 }}>{t('pages.opportunities.portal.copy')}</Button>
                </Input.Group>
              </div>
              <div style={{ marginBottom: 8 }}>
                <div style={{ color: '#666', fontSize: 12, marginBottom: 6 }}>{t('pages.opportunities.portal.combinedLabel')}</div>
                <Input.Group compact>
                  <Input value={urlWithPwd} readOnly style={{ width: 'calc(100% - 160px)' }} />
                  <Button onClick={() => copy(urlWithPwd, t('pages.opportunities.portal.combinedCopy'))} style={{ width: 80 }}>{t('pages.opportunities.portal.copy')}</Button>
                  <Button type="primary" onClick={() => window.open(urlWithPwd, '_blank')} style={{ width: 80 }}>一键访问</Button>
                </Input.Group>
              </div>
              <div style={{ marginTop: 12, padding: 8, background: '#fffbe6', border: '1px solid #ffe58f', borderRadius: 4, fontSize: 12, color: '#876800' }}>
                {t('pages.opportunities.portal.tip')}
              </div>
            </div>
          );
        })()}
      </Modal>

      {/* Notes Edit Modal */}
      <Modal
        title={t('pages.opportunities.notes.title')}
        open={notesEditIndex !== null}
        onCancel={() => setNotesEditIndex(null)}
        zIndex={9999}
        onOk={() => {
          if (notesEditIndex !== null) {
            // Trim whitespace but keep markers
            handleItemChange(notesEditIndex, 'notes', notesEditText.trim());
          }
          setNotesEditIndex(null);
        }}
        okText={t('pages.opportunities.notes.save')}
        cancelText={t('pages.opportunities.notes.cancel')}
        width={480}
        destroyOnClose
      >
        <Input.TextArea
          ref={notesTextAreaRef}
          rows={5}
          value={notesEditText}
          onChange={(e) => setNotesEditText(e.target.value)}
          placeholder={t('pages.opportunities.notes.placeholder')}
        />
        <div style={{ marginTop: 12, display: 'flex', gap: 8, alignItems: 'center' }}>
          <Button size="small" danger onClick={wrapSelectionRed}>
            {t('pages.opportunities.notes.markRed')}
          </Button>
          <Button size="small" onClick={clearAllRed} disabled={!hasRedMarkers(notesEditText)}>
            {t('pages.opportunities.notes.clearRed')}
          </Button>
          <span style={{ color: '#999', fontSize: 12 }}>
            {t('pages.opportunities.notes.syntax')}
          </span>
        </div>
        {hasRedMarkers(notesEditText) && (
          <div style={{ marginTop: 12, padding: 8, background: '#fafafa', borderRadius: 4, fontSize: 13 }}>
            <div style={{ color: '#999', marginBottom: 4 }}>{t('pages.opportunities.notes.previewLabel')}</div>
            <div>
              {renderNotesSegments(notesEditText).map((seg, i) => (
                <span key={i} style={{ color: seg.red ? '#d4380d' : undefined }}>{seg.text}</span>
              ))}
            </div>
          </div>
        )}
      </Modal>

      {/* 价格变更记录 Drawer */}
      <Drawer
        title="报价价格变更记录"
        open={priceLogOpen}
        onClose={() => setPriceLogOpen(false)}
        width={720}
        zIndex={1500}
      >
        {priceLogLoading ? (
          <div style={{ textAlign: 'center', padding: 40 }}><Spin /></div>
        ) : priceLogs.length === 0 ? (
          <Empty description="暂无价格变更记录" />
        ) : (
          <Timeline
            items={priceLogs.map((l) => {
              const sym = l.currency === 'CNY' ? '¥' : 'Rp';
              const fmt = (v: number) => `${sym} ${Number(v).toLocaleString()}`;
              const color = l.change_kind === 'add' ? 'green' : l.change_kind === 'remove' ? 'red' : 'blue';
              const kindLabel = l.change_kind === 'add' ? '新增' : l.change_kind === 'remove' ? '移除' : '变更';
              const priceChanged = Number(l.old_price) !== Number(l.new_price);
              const qtyChanged = Number(l.old_quantity) !== Number(l.new_quantity);
              return {
                key: l.id,
                color,
                children: (
                  <div>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline' }}>
                      <span><Tag color={color}>{kindLabel}</Tag> <b>{l.service_name || '-'}</b></span>
                      <span style={{ color: '#999', fontSize: 12 }}>{l.changed_at}</span>
                    </div>
                    <div style={{ marginTop: 6, fontSize: 13, lineHeight: 1.8 }}>
                      {priceChanged ? (
                        <div>
                          单价：<span style={{ color: '#999', textDecoration: 'line-through' }}>{fmt(l.old_price)}</span>
                          <span style={{ margin: '0 6px' }}>→</span>
                          <b style={{ color: Number(l.new_price) > Number(l.old_price) ? '#fa8c16' : '#52c41a' }}>{fmt(l.new_price)}</b>
                        </div>
                      ) : null}
                      {qtyChanged ? (
                        <div>数量：{l.old_quantity} → <b>{l.new_quantity}</b></div>
                      ) : null}
                      <div style={{ color: '#666', fontSize: 12 }}>
                        操作人：{l.changed_by_name || `用户#${l.changed_by_user_id}`}
                        <Tag style={{ marginLeft: 8 }}>{l.customer_type === 'channel' ? '渠道' : '直客'}</Tag>
                      </div>
                    </div>
                  </div>
                ),
              };
            })}
          />
        )}
      </Drawer>

      {/* Quotation Preview Modal */}
      <Modal
        title={
          <div style={{ textAlign: 'center', padding: '4px 0' }}>
            <Button size="small" onClick={() => setPreviewOpen(false)}>{t('pages.opportunities.quotPreview.closeAlt')}</Button>
          </div>
        }
        closable={false}
        open={previewOpen}
        onCancel={() => setPreviewOpen(false)}
        width={1000}
        zIndex={9999}
        footer={[
          <Select key="lang" value={quotLang} onChange={(v) => setQuotLang(v)} style={{ width: 120, marginRight: 8 }}>
            <Select.Option value="zh">中文</Select.Option>
            <Select.Option value="en">English</Select.Option>
            <Select.Option value="id">Bahasa</Select.Option>
          </Select>,
          <Button key="pdf" type="primary" onClick={async () => {
            const el = document.getElementById('quotation-preview');
            if (!el) return;
            // 文件名规则：斑兔企服报价单_客户简称_日期
            const custShort = (detailOpp?.customer_name || '').trim() || '客户';
            const today = dayjs().format('YYYY-MM-DD');
            const title = `斑兔企服报价单_${custShort}_${today}`;
            try {
              setAutoTransLoading(true);
              const [{ default: html2canvas }, { default: jsPDF }] = await Promise.all([
                import('html2canvas'),
                import('jspdf'),
              ]);
              const canvas = await html2canvas(el as HTMLElement, {
                scale: 2, useCORS: true, backgroundColor: '#ffffff', logging: false,
              });
              const imgData = canvas.toDataURL('image/jpeg', 0.92);
              const pdf = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
              const pageW = pdf.internal.pageSize.getWidth();
              const pageH = pdf.internal.pageSize.getHeight();
              const margin = 10;
              const imgW = pageW - margin * 2;
              const imgH = (canvas.height * imgW) / canvas.width;
              let heightLeft = imgH;
              let position = margin;
              pdf.addImage(imgData, 'JPEG', margin, position, imgW, imgH);
              heightLeft -= (pageH - margin * 2);
              while (heightLeft > 0) {
                position = heightLeft - imgH + margin;
                pdf.addPage();
                pdf.addImage(imgData, 'JPEG', margin, position, imgW, imgH);
                heightLeft -= (pageH - margin * 2);
              }
              pdf.save(`${title}.pdf`);
            } catch (e: any) {
              message.error('PDF 生成失败: ' + (e?.message || e));
            } finally {
              setAutoTransLoading(false);
            }
          }}>{quotLang === 'zh' ? '下载 PDF' : quotLang === 'en' ? 'Download PDF' : 'Unduh PDF'}</Button>,
          <Button key="print" onClick={async () => {
            const el = document.getElementById('quotation-preview');
            if (!el) return;
            const html = el.innerHTML.replace(/src="\/bantu_logo\.png"/g, `src="${logoBase64 || '/bantu_logo.png'}"`);
            const win = window.open('', '_blank');
            if (!win) return;
            const title = quotLang === 'zh' ? '斑兔企服 报价单' : quotLang === 'en' ? 'PT BANTU - Quotation' : 'PT BANTU - Penawaran Harga';
            win.document.write(`<html><head><title>${title}</title><style>
              body{font-family:Arial,sans-serif;padding:40px;color:#333}
              table{width:100%;border-collapse:collapse;margin:16px 0}
              th,td{border:1px solid #333;padding:8px 10px;text-align:left;font-size:13px}
              th{background:#f5f5f5;font-weight:bold}
              @media print{body{padding:20px}}
            </style></head><body>${html}</body></html>`);
            win.document.close();
            win.print();
          }}>{quotLang === 'zh' ? '打印' : quotLang === 'en' ? 'Print' : 'Cetak'}</Button>,
          <Button key="word" onClick={() => {
            const L = quotLang;
            const esc = (s: any) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
            const title = L === 'zh' ? '斑兔企服 报价单' : L === 'en' ? 'PT BANTU - Quotation' : 'PT BANTU - Penawaran Harga';
            // 轻量翻译：只用 autoTrans 缓存（后端已翻译存库），没命中则原样返回
            const translateCN = (text: string): string => {
              if (!text || L === 'zh') return text || '';
              return autoTrans[`${L}|${text}`] || text;
            };
            const labels = {
              companyName: L === 'zh' ? '斑兔企服' : 'PT BANTU',
              docTitle: L === 'zh' ? '服务报价单' : L === 'en' ? 'QUOTATION' : 'PENAWARAN HARGA',
              customer: L === 'zh' ? '客户' : L === 'en' ? 'Client' : 'Klien',
              date: L === 'zh' ? '日期' : L === 'en' ? 'Date' : 'Tanggal',
              currency: L === 'zh' ? '货币' : L === 'en' ? 'Currency' : 'Mata Uang',
              no: L === 'zh' ? '序号' : 'No',
              service: L === 'zh' ? '服务内容' : L === 'en' ? 'Description' : 'Deskripsi Layanan',
              duration: L === 'zh' ? '办理时效' : L === 'en' ? 'Processing Time' : 'Waktu Proses',
              qty: L === 'zh' ? '数量' : L === 'en' ? 'Qty' : 'Jumlah',
              unitPrice: L === 'zh' ? '单价' : L === 'en' ? 'Unit Price' : 'Harga Satuan',
              subtotal: L === 'zh' ? '小计' : 'Subtotal',
              remarks: L === 'zh' ? '备注' : L === 'en' ? 'Remarks' : 'Catatan',
              total: L === 'zh' ? '总金额' : L === 'en' ? 'Total' : 'Total',
              slogan: L === 'zh' ? '斑兔企服，让出海印尼更轻松' : L === 'en' ? 'PT BANTU - Your Business Partner in Indonesia' : 'PT BANTU - Mitra Bisnis Anda di Indonesia',
              reqDocs: L === 'zh' ? '所需客户资料' : L === 'en' ? 'Required customer documents' : 'Dokumen klien yang diperlukan',
            };
            const currencyLabel = quotationCurrency === 'CNY' ? (L === 'zh' ? '人民币' : 'CNY') : (L === 'zh' ? '印尼盾' : 'IDR');
            const dateStr = new Date().toLocaleDateString(L === 'zh' ? 'zh-CN' : L === 'id' ? 'id-ID' : 'en-US');
            const logoSrc = logoBase64 || '/bantu_logo.png';

            // 本地化产品名（和预览逻辑一致）
            const localName = (item: any): string => {
              if (L === 'zh') return item.service_name || '';
              const p = item.product_id ? products.find((x) => x.id === item.product_id) : null;
              const localized = L === 'en' ? (p?.name_en || '') : (p?.name_id || '');
              if (localized) return localized;
              return translateCN(item.service_name || p?.name_zh || '');
            };
            const durationStr = (item: any): string => {
              if (!item.product_id) return '-';
              const p = products.find((x) => x.id === item.product_id) as any;
              if (!p) return '-';
              const direct = translateCN(p.delivery_time || '');
              const channel = translateCN(p.channel_delivery_time || '');
              const chLabel = L === 'zh' ? '渠道' : 'Channel';
              if (direct && channel && direct !== channel) return `${direct} / ${chLabel} ${channel}`;
              return direct || channel || '-';
            };
            const reqDocsFor = (item: any): string[] => {
              if (!item.product_id) return [];
              const p = products.find((x) => x.id === item.product_id) as any;
              if (!p) return [];
              const raw = String(p.required_documents || '');
              if (!raw.trim()) return [];
              let arr: any[] = [];
              try { const j = JSON.parse(raw); if (Array.isArray(j)) arr = j; } catch {}
              if (arr.length === 0) {
                arr = raw.split(/\r?\n/).map((line) => {
                  const [n, , src] = line.split('|').map((x) => (x || '').trim());
                  return n ? { name: n, source: src } : null;
                }).filter(Boolean);
              }
              return arr
                .map((d: any) => translateCN(String(d?.name || '').trim()))
                .filter(Boolean);
            };

            // 表格行
            const rows = quotationItems.map((item: any, idx: number) => {
              const notesHtml = renderNotesSegments(item.notes).map((seg) =>
                `<span style="${seg.red ? 'color:#d4380d;' : ''}">${esc(translateCN(seg.text))}</span>`
              ).join('');
              const docs = reqDocsFor(item);
              const sep = L === 'zh' ? '、' : ', ';
              const docsRow = docs.length > 0
                ? `<tr><td style="border:1px solid #333;background:#fafbff;"></td><td colspan="6" style="border:1px solid #333;padding:6px 10px;background:#fafbff;font-size:11px;color:#555;"><b style="color:#0052D9;">${esc(labels.reqDocs)}：</b>${esc(docs.join(sep))}</td></tr>`
                : '';
              return `<tr>
                <td style="border:1px solid #333;padding:8px 10px;text-align:center;">${idx + 1}</td>
                <td style="border:1px solid #333;padding:8px 10px;">${esc(localName(item))}</td>
                <td style="border:1px solid #333;padding:8px 10px;text-align:center;">${esc(durationStr(item))}</td>
                <td style="border:1px solid #333;padding:8px 10px;text-align:center;">${esc(item.quantity)}</td>
                <td style="border:1px solid #333;padding:8px 10px;text-align:right;">${(item.unit_price || 0).toLocaleString()}</td>
                <td style="border:1px solid #333;padding:8px 10px;text-align:right;">${(item.amount || 0).toLocaleString()}</td>
                <td style="border:1px solid #333;padding:8px 10px;">${notesHtml}</td>
              </tr>${docsRow}`;
            }).join('');

            const discountRow = discountAmount > 0 ? `<tr>
              <td colspan="5" style="border:1px solid #333;padding:8px 10px;text-align:right;font-weight:bold;background:#fafafa;color:#c41d7f;">${esc(L === 'zh' ? (discountType === 'percent' ? `优惠 (${discountValue}%)` : '优惠金额') : L === 'en' ? 'Discount' : 'Diskon')}</td>
              <td style="border:1px solid #333;padding:8px 10px;text-align:right;font-weight:bold;background:#fafafa;color:#c41d7f;">-${discountAmount.toLocaleString()}</td>
              <td style="border:1px solid #333;padding:8px 10px;background:#fafafa;"></td>
            </tr>` : '';

            // 发票/税费说明
            const taxNotesHtml = L === 'zh' ? `
              <div style="font-weight:bold;">服务价格不含税，税费需客户方承担。</div>
              <div style="font-weight:bold;margin-top:4px;">发票类型及税率：</div>
              <div>(1) 中国发票</div>
              <div style="padding-left:14px;">增值税专用发票或普通发票，税率 1%，开票项目：技术服务、咨询费。</div>
              <div style="margin-top:2px;">(2) 印尼发票</div>
              <div style="padding-left:14px;">PPh23 税率 2%，开票内容：咨询费。</div>
              <div style="margin-top:6px;">发票邮递费由客户方承担。</div>` : L === 'en' ? `
              <div style="font-weight:bold;">Service prices are exclusive of tax. Taxes are borne by the customer.</div>
              <div style="font-weight:bold;margin-top:4px;">Invoice types &amp; tax rates:</div>
              <div>(1) China invoice</div>
              <div style="padding-left:14px;">VAT special or general invoice, rate 1%, items: technical service / consulting fee.</div>
              <div style="margin-top:2px;">(2) Indonesia invoice</div>
              <div style="padding-left:14px;">PPh23, rate 2%, content: consulting fee.</div>
              <div style="margin-top:6px;">Invoice postage is borne by the customer.</div>` : `
              <div style="font-weight:bold;">Harga layanan belum termasuk pajak. Pajak ditanggung oleh pihak klien.</div>
              <div style="font-weight:bold;margin-top:4px;">Jenis faktur &amp; tarif pajak:</div>
              <div>(1) Faktur Tiongkok</div>
              <div style="padding-left:14px;">Faktur PPN khusus atau biasa, tarif 1%, item: layanan teknis / biaya konsultasi.</div>
              <div style="margin-top:2px;">(2) Faktur Indonesia</div>
              <div style="padding-left:14px;">PPh23, tarif 2%, isi: biaya konsultasi.</div>
              <div style="margin-top:6px;">Biaya pengiriman faktur ditanggung oleh klien.</div>`;

            const topNotes = [
              L === 'zh' ? (quotationCurrency === 'CNY' ? '人民币，国内对国内付款' : '印尼盾，印尼对印尼付款')
                : L === 'en' ? (quotationCurrency === 'CNY' ? 'Payment in CNY, domestic transfer' : 'Payment in IDR, local transfer in Indonesia')
                : (quotationCurrency === 'CNY' ? 'Pembayaran dalam CNY, transfer domestik' : 'Pembayaran dalam IDR, transfer lokal di Indonesia'),
              L === 'zh' ? '以上报价有效期为 30 天' : L === 'en' ? 'This quotation is valid for 30 days' : 'Penawaran ini berlaku selama 30 hari',
              L === 'zh' ? '本报价单由斑兔企服出具，最终以签约合同为准'
                : L === 'en' ? 'This quotation is issued by PT BANTU BUSINESS SERVICES, subject to final contract'
                : 'Penawaran ini diterbitkan oleh PT BANTU BUSINESS SERVICES, tunduk pada kontrak akhir',
            ].map((n) => `<div style="color:#666;">* ${esc(n)}</div>`).join('');

            const body = `
<table cellspacing="0" cellpadding="0" style="width:100%;border-collapse:collapse;margin-bottom:8px;"><tr>
  <td style="vertical-align:middle;width:60px;"><img src="${logoSrc}" width="50" height="50" /></td>
  <td style="vertical-align:middle;padding-left:8px;">
    <div style="font-size:20px;font-weight:bold;letter-spacing:2px;">${esc(labels.companyName)}</div>
    ${L === 'zh' ? '<div style="font-size:11px;color:#666;letter-spacing:1px;">BANTUQIFU</div>' : ''}
  </td>
  <td style="vertical-align:middle;text-align:right;">
    <div style="font-size:20px;font-weight:bold;">${esc(labels.docTitle)}</div>
    ${L === 'zh' ? '<div style="font-size:12px;color:#666;">QUOTATION</div>' : ''}
  </td>
</tr></table>
<div style="border-top:2px solid #1677ff;margin-bottom:12px;"></div>
<table cellspacing="0" cellpadding="0" style="width:100%;margin-bottom:12px;font-size:13px;"><tr>
  <td style="text-align:left;">${esc(labels.customer)}: ${esc(detailOpp?.customer_name || '-')}</td>
  <td style="text-align:right;">${esc(labels.date)}: ${esc(dateStr)}</td>
</tr></table>
<div style="text-align:right;margin-bottom:12px;font-size:13px;">${esc(labels.currency)}: ${esc(quotationCurrency)}</div>

<table cellspacing="0" cellpadding="0" style="width:100%;border-collapse:collapse;">
  <thead><tr>
    <th style="border:1px solid #333;padding:8px 10px;background:#f5f5f5;width:40px;">${esc(labels.no)}</th>
    <th style="border:1px solid #333;padding:8px 10px;background:#f5f5f5;">${esc(labels.service)}</th>
    <th style="border:1px solid #333;padding:8px 10px;background:#f5f5f5;width:110px;">${esc(labels.duration)}</th>
    <th style="border:1px solid #333;padding:8px 10px;background:#f5f5f5;width:60px;">${esc(labels.qty)}</th>
    <th style="border:1px solid #333;padding:8px 10px;background:#f5f5f5;width:110px;text-align:right;">${esc(labels.unitPrice)}(${esc(currencyLabel)})</th>
    <th style="border:1px solid #333;padding:8px 10px;background:#f5f5f5;width:110px;text-align:right;">${esc(labels.subtotal)}</th>
    <th style="border:1px solid #333;padding:8px 10px;background:#f5f5f5;">${esc(labels.remarks)}</th>
  </tr></thead>
  <tbody>
    ${rows}
    <tr>
      <td colspan="5" style="border:1px solid #333;padding:8px 10px;text-align:right;font-weight:bold;background:#fafafa;">${esc(labels.subtotal)}</td>
      <td style="border:1px solid #333;padding:8px 10px;text-align:right;font-weight:bold;background:#fafafa;">${subtotalAmount.toLocaleString()}</td>
      <td style="border:1px solid #333;padding:8px 10px;background:#fafafa;"></td>
    </tr>
    ${discountRow}
    <tr>
      <td colspan="5" style="border:1px solid #333;padding:8px 10px;text-align:right;font-weight:bold;background:#f0f0f0;font-size:14px;">${esc(discountAmount > 0 ? (L === 'zh' ? '优惠价' : L === 'en' ? 'Final Price' : 'Harga Akhir') : labels.total)}</td>
      <td style="border:1px solid #333;padding:8px 10px;text-align:right;font-weight:bold;background:#f0f0f0;font-size:14px;">${totalAmount.toLocaleString()}</td>
      <td style="border:1px solid #333;padding:8px 10px;background:#f0f0f0;"></td>
    </tr>
  </tbody>
</table>

<div style="margin-top:18px;padding:12px 14px;background:#fafafa;border:1px solid #e5e5e5;font-size:12px;line-height:1.8;color:#444;">
  ${topNotes}
  <div style="height:8px;"></div>
  ${taxNotesHtml}
</div>

<div style="border-top:2px solid #1677ff;margin-top:20px;padding-top:10px;"></div>
<table cellspacing="0" cellpadding="0" style="width:100%;"><tr>
  <td style="vertical-align:middle;width:50px;"><img src="${logoSrc}" width="36" height="36" /></td>
  <td style="vertical-align:middle;padding-left:8px;">
    <div style="font-size:13px;font-weight:bold;">${esc(labels.slogan)}</div>
    <div style="font-size:11px;color:#666;">www.bantuqifu.com</div>
  </td>
</tr></table>`;

            const docHtml = `<html xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:w="urn:schemas-microsoft-com:office:word" xmlns="http://www.w3.org/TR/REC-html40">
<head><meta charset="utf-8"><title>${esc(title)}</title>
<xml><w:WordDocument><w:View>Print</w:View><w:Zoom>100</w:Zoom><w:DoNotOptimizeForBrowser/></w:WordDocument></xml>
<style>
  @page { size: A4; margin: 2cm; }
  body { font-family: '微软雅黑','Microsoft YaHei',Arial,sans-serif; color:#333; font-size:12px; }
  table { border-collapse:collapse; }
</style></head><body>${body}</body></html>`;
            const blob = new Blob(['\ufeff', docHtml], { type: 'application/msword' });
            const url = URL.createObjectURL(blob);
            const a = document.createElement('a');
            a.href = url;
            a.download = `${title}.doc`;
            document.body.appendChild(a);
            a.click();
            setTimeout(() => { URL.revokeObjectURL(url); a.remove(); }, 500);
          }}>{quotLang === 'zh' ? '导出 Word' : quotLang === 'en' ? 'Export Word' : 'Ekspor Word'}</Button>,
          <Button key="close" onClick={() => setPreviewOpen(false)}>{quotLang === 'zh' ? '关闭' : 'Close'}</Button>,
        ]}
      >
        {(() => {
          const L = quotLang;
          // 轻量术语词典：DB 里是中文字段（delivery_time / notes / doc 名等）
          // 切到非中文时用这张表做关键词替换，命中即翻译，没命中保持原文。
          const QUOT_TERMS: Record<string, { en: string; id: string }> = {
            // 时间/工作日
            '工作日': { en: 'working days', id: 'hari kerja' },
            '日': { en: 'days', id: 'hari' },
            '周': { en: 'weeks', id: 'minggu' },
            '月': { en: 'months', id: 'bulan' },
            // 流程关键字
            '渠道': { en: 'Channel', id: 'Channel' },
            '加急': { en: 'rush', id: 'cepat' },
            '常规': { en: 'regular', id: 'reguler' },
            '新办': { en: 'New', id: 'Baru' },
            '续签': { en: 'Renewal', id: 'Perpanjangan' },
            '转签': { en: 'Convert', id: 'Konversi' },
            '变更': { en: 'Change', id: 'Perubahan' },
            '注销': { en: 'Cancel', id: 'Pembatalan' },
            '雅加达市内': { en: 'Jakarta city', id: 'dalam Jakarta' },
            '雅加达市外': { en: 'outside Jakarta', id: 'luar Jakarta' },
            '非雅加达外岛': { en: 'outer islands', id: 'pulau luar Jakarta' },
            '第一次': { en: '1st time', id: 'pertama' },
            '两年期': { en: '2 years', id: '2 tahun' },
            '一年期': { en: '1 year', id: '1 tahun' },
            '预投资': { en: 'pre-investment', id: 'pra-investasi' },
            '投资': { en: 'investment', id: 'investasi' },
            '考察': { en: 'inspection', id: 'kunjungan' },
            '往返': { en: 'multiple-entry', id: 'multi kunjungan' },
            // 资料常见词（和 supplier portal 词典保持一致）
            '护照首页照片': { en: 'Passport data page', id: 'Halaman depan paspor' },
            '电子版证件照': { en: 'Digital ID photo', id: 'Pas foto digital' },
            '酒店地址': { en: 'Hotel address', id: 'Alamat hotel' },
            'molina账户和密码': { en: 'MOLINA account & password', id: 'Akun & kata sandi MOLINA' },
            '担保公司资料': { en: 'Guarantor company documents', id: 'Dokumen perusahaan penjamin' },
            '担保人': { en: 'Guarantor', id: 'Penjamin' },
            '公司注册方案信息': { en: 'Company registration plan info', id: 'Info rencana pendaftaran perusahaan' },
            '公司注册信息确认表': { en: 'Company registration confirmation form', id: 'Formulir konfirmasi pendaftaran perusahaan' },
            '董事护照/KTP': { en: 'Director passport/KTP', id: 'Paspor/KTP Direktur' },
            '董事NPWP': { en: 'Director NPWP', id: 'NPWP Direktur' },
            '董事长护照/KTP': { en: 'President Director passport/KTP', id: 'Paspor/KTP Presiden Direktur' },
            '董事长NPWP': { en: 'President Director NPWP', id: 'NPWP Presiden Direktur' },
            '监事护照/KTP/NPWP': { en: 'Commissioner passport/KTP/NPWP', id: 'Paspor/KTP/NPWP Komisaris' },
            '监事长护照/KTP/NPWP': { en: 'President Commissioner passport/KTP/NPWP', id: 'Paspor/KTP/NPWP Presiden Komisaris' },
            '办公室租赁合同扫描件（如使用虚拟办公室无需提供）': { en: 'Office lease agreement scan (not required for virtual office)', id: 'Scan perjanjian sewa kantor (tidak perlu untuk kantor virtual)' },
          };
          const translateCN = (text: string): string => {
            if (!text || L === 'zh') return text;
            const tt = String(text).trim();
            if (!tt) return text;
            // 1) Google 翻译缓存优先
            const gKey = `${L}|${tt}`;
            if (autoTrans[gKey]) return autoTrans[gKey];
            // 2) 内置词典全字匹配
            const exact = QUOT_TERMS[tt];
            if (exact) return exact[L === 'en' ? 'en' : 'id'];
            // 3) 子串替换（从长到短）
            const keys = Object.keys(QUOT_TERMS).sort((a, b) => b.length - a.length);
            let out = text;
            for (const k of keys) {
              if (out.includes(k)) out = out.split(k).join(QUOT_TERMS[k][L === 'en' ? 'en' : 'id']);
            }
            return out;
          };
          const t = {
            companyName: L === 'zh' ? '斑兔企服' : 'PT BANTU BUSINESS SERVICES',
            companySlogan: L === 'zh' ? '斑兔企服，让出海印尼更轻松' : L === 'en' ? 'PT BANTU - Your Business Partner in Indonesia' : 'PT BANTU - Mitra Bisnis Anda di Indonesia',
            title: L === 'zh' ? '服务报价单' : L === 'en' ? 'QUOTATION' : 'PENAWARAN HARGA',
            subtitle: L === 'zh' ? 'QUOTATION' : '',
            customer: L === 'zh' ? '客户' : L === 'en' ? 'Client' : 'Klien',
            date: L === 'zh' ? '日期' : L === 'en' ? 'Date' : 'Tanggal',
            currency: L === 'zh' ? '货币' : L === 'en' ? 'Currency' : 'Mata Uang',
            no: L === 'zh' ? '序号' : 'No',
            service: L === 'zh' ? '服务内容' : L === 'en' ? 'Description' : 'Deskripsi Layanan',
            duration: L === 'zh' ? '办理时效' : L === 'en' ? 'Processing Time' : 'Waktu Proses',
            qty: L === 'zh' ? '数量' : L === 'en' ? 'Qty' : 'Jumlah',
            unitPrice: L === 'zh' ? '单价' : L === 'en' ? 'Unit Price' : 'Harga Satuan',
            subtotal: L === 'zh' ? '小计' : L === 'en' ? 'Subtotal' : 'Subtotal',
            remarks: L === 'zh' ? '备注' : L === 'en' ? 'Remarks' : 'Catatan',
            tax: L === 'zh' ? '税金' : L === 'en' ? 'Tax' : 'Pajak',
            subtotalLabel: L === 'zh' ? '小计' : L === 'en' ? 'Subtotal' : 'Subtotal',
            total: L === 'zh' ? '总金额' : L === 'en' ? 'Total' : 'Total',
            currencyLabel: quotationCurrency === 'CNY' ? (L === 'zh' ? '人民币' : 'CNY') : (L === 'zh' ? '印尼盾' : 'IDR'),
            notes: [
              L === 'zh' ? (quotationCurrency === 'CNY' ? '人民币，国内对国内付款' : '印尼盾，印尼对印尼付款')
                : L === 'en' ? (quotationCurrency === 'CNY' ? 'Payment in CNY, domestic transfer' : 'Payment in IDR, local transfer in Indonesia')
                : (quotationCurrency === 'CNY' ? 'Pembayaran dalam CNY, transfer domestik' : 'Pembayaran dalam IDR, transfer lokal di Indonesia'),
              L === 'zh' ? '以上报价有效期为 30 天' : L === 'en' ? 'This quotation is valid for 30 days' : 'Penawaran ini berlaku selama 30 hari',
              L === 'zh' ? '本报价单由斑兔企服出具，最终以签约合同为准'
                : L === 'en' ? 'This quotation is issued by PT BANTU BUSINESS SERVICES, subject to final contract'
                : 'Penawaran ini diterbitkan oleh PT BANTU BUSINESS SERVICES, tunduk pada kontrak akhir',
            ],
          };
          return (
        <div id="quotation-preview">
          <div style={{ display: 'flex', alignItems: 'center', marginBottom: 20 }}>
            <img src="/bantu_logo.png" alt="BANTU" style={{ height: 50, marginRight: 12 }} />
            <div>
              <div style={{ fontSize: 20, fontWeight: 'bold', letterSpacing: 2 }}>{t.companyName}</div>
              {L === 'zh' && <div style={{ fontSize: 11, color: '#666', letterSpacing: 1 }}>BANTUQIFU</div>}
            </div>
            <div style={{ flex: 1, textAlign: 'right' }}>
              <div style={{ fontSize: 20, fontWeight: 'bold' }}>{t.title}</div>
              {t.subtitle && <div style={{ fontSize: 12, color: '#666' }}>{t.subtitle}</div>}
            </div>
          </div>
          <div style={{ borderTop: '2px solid #1677ff', marginBottom: 16 }} />
          <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 12, fontSize: 13 }}>
            <span>{t.customer}: {detailOpp?.customer_name || '-'}</span>
            <span>{t.date}: {new Date().toLocaleDateString(L === 'zh' ? 'zh-CN' : L === 'id' ? 'id-ID' : 'en-US')}</span>
          </div>
          <div style={{ display: 'flex', justifyContent: 'flex-end', marginBottom: 16, fontSize: 13 }}>
            <span>{t.currency}: {quotationCurrency}</span>
          </div>
          <table style={{ width: '100%', borderCollapse: 'collapse' }}>
            <thead>
              <tr>
                <th style={{ border: '1px solid #333', padding: '8px 10px', background: '#f5f5f5', width: 40 }}>{t.no}</th>
                <th style={{ border: '1px solid #333', padding: '8px 10px', background: '#f5f5f5' }}>{t.service}</th>
                <th style={{ border: '1px solid #333', padding: '8px 10px', background: '#f5f5f5', width: 110 }}>{t.duration}</th>
                <th style={{ border: '1px solid #333', padding: '8px 10px', background: '#f5f5f5', width: 60 }}>{t.qty}</th>
                <th style={{ border: '1px solid #333', padding: '8px 10px', background: '#f5f5f5', width: 110, textAlign: 'right' }}>
                  {t.unitPrice}({t.currencyLabel})
                </th>
                <th style={{ border: '1px solid #333', padding: '8px 10px', background: '#f5f5f5', width: 110, textAlign: 'right' }}>
                  {t.subtotalLabel}
                </th>
                <th style={{ border: '1px solid #333', padding: '8px 10px', background: '#f5f5f5', width: 180 }}>
                  {L === 'zh' ? '所需客户资料' : L === 'en' ? 'Required Documents' : 'Dokumen yang Diperlukan'}
                </th>
                <th style={{ border: '1px solid #333', padding: '8px 10px', background: '#f5f5f5' }}>{t.remarks}</th>
              </tr>
            </thead>
            <tbody>
              {quotationItems.map((item, idx) => {
                // 解析该服务的所需客户资料
                const reqDocs: string[] = (() => {
                  if (!item.product_id) return [];
                  const p = products.find((x) => x.id === item.product_id) as any;
                  if (!p) return [];
                  const raw = String(p.required_documents || '');
                  if (!raw.trim()) return [];
                  let arr: any[] = [];
                  try { const j = JSON.parse(raw); if (Array.isArray(j)) arr = j; } catch {}
                  if (arr.length === 0) {
                    arr = raw.split(/\r?\n/).map((line) => {
                      const [n, , src] = line.split('|').map((x) => (x || '').trim());
                      return n ? { name: n, source: src } : null;
                    }).filter(Boolean);
                  }
                  return arr
                    .map((d: any) => String(d?.name || '').trim())
                    .filter(Boolean);
                })();
                return (
                  <React.Fragment key={idx}>
                    <tr>
                      <td style={{ border: '1px solid #333', padding: '8px 10px', textAlign: 'center' }}>{idx + 1}</td>
                      <td style={{ border: '1px solid #333', padding: '8px 10px' }}>
                        {(() => {
                          if (L === 'zh') return item.service_name;
                          // 优先用产品已配置的多语言名；没配则走 Azure Translator 翻译中文
                          const p = item.product_id ? products.find((x) => x.id === item.product_id) : null;
                          const localized = L === 'en' ? (p?.name_en || '') : (p?.name_id || '');
                          if (localized) return localized;
                          return translateCN(item.service_name || p?.name_zh || '');
                        })()}
                      </td>
                      <td style={{ border: '1px solid #333', padding: '8px 10px', textAlign: 'center' }}>
                        {(() => {
                          if (!item.product_id) return '-';
                          const p = products.find((x) => x.id === item.product_id) as any;
                          if (!p) return '-';
                          const direct = translateCN(p.delivery_time || '');
                          const channel = translateCN(p.channel_delivery_time || '');
                          const chLabel = L === 'zh' ? '渠道' : L === 'en' ? 'Channel' : 'Channel';
                          if (direct && channel && direct !== channel) return `${direct} / ${chLabel} ${channel}`;
                          return direct || channel || '-';
                        })()}
                      </td>
                      <td style={{ border: '1px solid #333', padding: '8px 10px', textAlign: 'center' }}>{item.quantity}</td>
                      <td style={{ border: '1px solid #333', padding: '8px 10px', textAlign: 'right' }}>
                        {(item.unit_price || 0).toLocaleString()}
                      </td>
                      <td style={{ border: '1px solid #333', padding: '8px 10px', textAlign: 'right' }}>
                        {(item.amount || 0).toLocaleString()}
                      </td>
                      <td style={{ border: '1px solid #333', padding: '6px 10px', fontSize: 12, color: '#333', verticalAlign: 'top' }}>
                        {reqDocs.length === 0 ? (
                          <span style={{ color: '#bfbfbf' }}>—</span>
                        ) : (
                          reqDocs.map((name, i) => (
                            <div key={i} style={{ lineHeight: 1.6 }}>
                              {i + 1}. {translateCN(name)}
                            </div>
                          ))
                        )}
                      </td>
                      <td style={{ border: '1px solid #333', padding: '8px 10px' }}>
                        {renderNotesSegments(item.notes).map((seg, si) => (
                          <span key={si} style={{ color: seg.red ? '#d4380d' : undefined }}>{translateCN(seg.text)}</span>
                        ))}
                      </td>
                    </tr>
                  </React.Fragment>
                );
              })}
              {/* Subtotal row（表头 8 列：序号/服务/时效/数量/单价/小计/所需资料/备注） */}
              <tr>
                <td colSpan={5} style={{ border: '1px solid #333', padding: '8px 10px', textAlign: 'right', fontWeight: 'bold', background: '#fafafa' }}>
                  {t.subtotalLabel}
                </td>
                <td style={{ border: '1px solid #333', padding: '8px 10px', textAlign: 'right', fontWeight: 'bold', background: '#fafafa' }}>
                  {subtotalAmount.toLocaleString()}
                </td>
                <td style={{ border: '1px solid #333', padding: '8px 10px', background: '#fafafa' }}></td>
                <td style={{ border: '1px solid #333', padding: '8px 10px', background: '#fafafa' }}></td>
              </tr>
              {/* Discount row (only if set) */}
              {discountAmount > 0 && (
                <tr>
                  <td colSpan={5} style={{ border: '1px solid #333', padding: '8px 10px', textAlign: 'right', fontWeight: 'bold', background: '#fafafa', color: '#c41d7f' }}>
                    {L === 'zh'
                      ? (discountType === 'percent' ? `优惠 (${discountValue}%)` : '优惠金额')
                      : L === 'en' ? 'Discount' : 'Diskon'}
                  </td>
                  <td style={{ border: '1px solid #333', padding: '8px 10px', textAlign: 'right', fontWeight: 'bold', background: '#fafafa', color: '#c41d7f' }}>
                    -{discountAmount.toLocaleString()}
                  </td>
                  <td style={{ border: '1px solid #333', padding: '8px 10px', background: '#fafafa' }}></td>
                  <td style={{ border: '1px solid #333', padding: '8px 10px', background: '#fafafa' }}></td>
                </tr>
              )}
              {/* Grand total row */}
              <tr>
                <td colSpan={5} style={{ border: '1px solid #333', padding: '8px 10px', textAlign: 'right', fontWeight: 'bold', background: '#f0f0f0', fontSize: 14 }}>
                  {discountAmount > 0 ? (L === 'zh' ? '优惠价' : L === 'en' ? 'Final Price' : 'Harga Akhir') : t.total}
                </td>
                <td style={{ border: '1px solid #333', padding: '8px 10px', textAlign: 'right', fontWeight: 'bold', background: '#f0f0f0', fontSize: 14 }}>
                  {totalAmount.toLocaleString()}
                </td>
                <td style={{ border: '1px solid #333', padding: '8px 10px', background: '#f0f0f0' }}></td>
                <td style={{ border: '1px solid #333', padding: '8px 10px', background: '#f0f0f0' }}></td>
              </tr>
            </tbody>
          </table>
          <div style={{ marginTop: 20, padding: '12px 14px', background: '#fafafa', border: '1px solid #e5e5e5', borderRadius: 4, fontSize: 12, lineHeight: 1.8, color: '#444' }}>
            {t.notes.map((n, i) => <div key={i} style={{ color: '#666' }}>* {n}</div>)}
            <div style={{ height: 8 }} />
            {L === 'zh' ? (
              <>
                <div style={{ fontWeight: 600, color: '#222', marginBottom: 4 }}>服务价格不含税，税费需客户方承担。</div>
                <div style={{ fontWeight: 600, color: '#222', marginBottom: 4 }}>发票类型及税率：</div>
                <div>(1) 中国发票</div>
                <div style={{ paddingLeft: 14 }}>增值税专用发票或普通发票，税率 1%，开票项目：技术服务、咨询费。</div>
                <div style={{ marginTop: 2 }}>(2) 印尼发票</div>
                <div style={{ paddingLeft: 14 }}>PPh23 税率 2%，开票内容：咨询费。</div>
                <div style={{ marginTop: 6 }}>发票邮递费由客户方承担。</div>
              </>
            ) : L === 'en' ? (
              <>
                <div style={{ fontWeight: 600, color: '#222', marginBottom: 4 }}>Service prices are exclusive of tax. Taxes are borne by the customer.</div>
                <div style={{ fontWeight: 600, color: '#222', marginBottom: 4 }}>Invoice types & tax rates:</div>
                <div>(1) China invoice</div>
                <div style={{ paddingLeft: 14 }}>VAT special or general invoice, rate 1%, items: technical service / consulting fee.</div>
                <div style={{ marginTop: 2 }}>(2) Indonesia invoice</div>
                <div style={{ paddingLeft: 14 }}>PPh23, rate 2%, content: consulting fee.</div>
                <div style={{ marginTop: 6 }}>Invoice postage is borne by the customer.</div>
              </>
            ) : (
              <>
                <div style={{ fontWeight: 600, color: '#222', marginBottom: 4 }}>Harga layanan belum termasuk pajak. Pajak ditanggung oleh pihak klien.</div>
                <div style={{ fontWeight: 600, color: '#222', marginBottom: 4 }}>Jenis faktur & tarif pajak:</div>
                <div>(1) Faktur Tiongkok</div>
                <div style={{ paddingLeft: 14 }}>Faktur PPN khusus atau biasa, tarif 1%, item: layanan teknis / biaya konsultasi.</div>
                <div style={{ marginTop: 2 }}>(2) Faktur Indonesia</div>
                <div style={{ paddingLeft: 14 }}>PPh23, tarif 2%, isi: biaya konsultasi.</div>
                <div style={{ marginTop: 6 }}>Biaya pengiriman faktur ditanggung oleh klien.</div>
              </>
            )}
          </div>

          <div style={{ borderTop: '2px solid #1677ff', marginTop: 30, paddingTop: 12, display: 'flex', alignItems: 'center' }}>
            <img src="/bantu_logo.png" alt="BANTU" style={{ height: 36, marginRight: 10 }} />
            <div>
              <div style={{ fontSize: 13, fontWeight: 'bold' }}>{t.companySlogan}</div>
              <div style={{ fontSize: 12, color: '#666' }}>www.bantuqifu.com</div>
            </div>
          </div>
        </div>
          );
        })()}
      </Modal>

      {/* Receipt Preview Modal */}
      <Modal
        title={
          <div style={{ textAlign: 'center', padding: '4px 0' }}>
            <Button size="small" onClick={() => setReceiptPreviewOpen(false)}>{t('pages.opportunities.quotPreview.closeAlt')}</Button>
          </div>
        }
        closable={false}
        open={receiptPreviewOpen}
        onCancel={() => setReceiptPreviewOpen(false)}
        width={800}
        zIndex={1100}
        footer={[
          <Select key="lang" value={receiptLang} onChange={setReceiptLang} style={{ width: 120, marginRight: 8 }}>
            <Select.Option value="zh">中文</Select.Option>
            <Select.Option value="en">English</Select.Option>
            <Select.Option value="id">Bahasa</Select.Option>
          </Select>,
          <Button key="pdf" type="primary" onClick={async () => {
            const el = document.getElementById('receipt-preview');
            if (!el) return;
            // 文件名规则：斑兔企服收据_客户简称_发票编号
            const custShort = (detailOpp?.customer_name || '').trim() || '客户';
            const rInvDate = receiptPreviewData?.created_at?.split(' ')[0] || new Date().toISOString().split('T')[0];
            const rInvNo = receiptPreviewData
              ? `INV-${new Date(rInvDate).getFullYear()}-${String(receiptPreviewData.id).padStart(4, '0')}`
              : 'INV';
            const title = `斑兔企服收据_${custShort}_${rInvNo}`;
            try {
              const [{ default: html2canvas }, { default: jsPDF }] = await Promise.all([
                import('html2canvas'),
                import('jspdf'),
              ]);
              const canvas = await html2canvas(el as HTMLElement, {
                scale: 2, useCORS: true, backgroundColor: '#ffffff', logging: false,
              });
              const imgData = canvas.toDataURL('image/jpeg', 0.92);
              const pdf = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
              const pageW = pdf.internal.pageSize.getWidth();
              const pageH = pdf.internal.pageSize.getHeight();
              const margin = 10;
              const imgW = pageW - margin * 2;
              const imgH = (canvas.height * imgW) / canvas.width;
              let heightLeft = imgH;
              let position = margin;
              pdf.addImage(imgData, 'JPEG', margin, position, imgW, imgH);
              heightLeft -= (pageH - margin * 2);
              while (heightLeft > 0) {
                position = heightLeft - imgH + margin;
                pdf.addPage();
                pdf.addImage(imgData, 'JPEG', margin, position, imgW, imgH);
                heightLeft -= (pageH - margin * 2);
              }
              pdf.save(`${title}.pdf`);
            } catch (e: any) {
              message.error('PDF 生成失败: ' + (e?.message || e));
            }
          }}>{receiptLang === 'zh' ? '下载 PDF' : receiptLang === 'en' ? 'Download PDF' : 'Unduh PDF'}</Button>,
          <Button key="print" onClick={() => {
            const el = document.getElementById('receipt-preview');
            if (!el) return;
            const html = el.innerHTML.replace(/src="\/bantu_logo\.png"/g, `src="${logoBase64 || '/bantu_logo.png'}"`);
            const win = window.open('', '_blank');
            if (!win) return;
            win.document.write(`<html><head><title>${receiptLang === 'zh' ? '收据' : receiptLang === 'en' ? 'Receipt' : 'Kwitansi'}</title><style>
              body{font-family:Arial,sans-serif;padding:40px;color:#333}
              table{width:100%;border-collapse:collapse;margin:16px 0}
              th,td{border:1px solid #333;padding:8px 10px;text-align:left;font-size:13px}
              th{background:#f5f5f5;font-weight:bold}
              td.num{text-align:right}
              .total-row td{font-weight:bold;background:#fafafa}
              @media print{body{padding:20px}}
            </style></head><body>${html}</body></html>`);
            win.document.close();
            win.print();
          }}>{t('pages.opportunities.receiptPreview.print')}</Button>,
          <Button key="close" onClick={() => setReceiptPreviewOpen(false)}>{t('pages.opportunities.receiptPreview.close')}</Button>,
        ]}
      >
        {receiptPreviewData && (() => {
          const invDate = receiptPreviewData.created_at?.split(' ')[0] || new Date().toISOString().split('T')[0];
          const invDateFmt = (() => {
            const d = new Date(invDate);
            const months = ['JAN','FEB','MAR','APR','MAY','JUN','JUL','AUG','SEP','OCT','NOV','DEC'];
            return `${String(d.getDate()).padStart(2,'0')} ${months[d.getMonth()]} ${d.getFullYear()}`;
          })();
          const invNo = `INV/${new Date(invDate).getFullYear()}/${String(receiptPreviewData.id).padStart(4, '0')}`;
          // Currency symbol based on payment method (not quotation currency)
          const pm = receiptPreviewData.payment_method || '';
          const cs = pm.startsWith('rmb') ? '¥' : pm.startsWith('idr') ? 'Rp' : (quotationCurrency === 'CNY' ? '¥' : 'Rp');
          const rxRate = (receiptPreviewData as any).exchange_rate || 0;
          const quotCcy = (receiptPreviewData as any).quotation_currency || quotationCurrency;
          // Calculate tax display values
          let taxAmt = receiptPreviewData.tax_amount || 0;
          let untaxedAmt = receiptPreviewData.untaxed_amount || 0;
          let grandTotal = receiptPreviewData.amount || 0;
          const storedTaxType = receiptPreviewData.tax_type || '';
          // Fallback for old records without tax data
          if (!taxAmt && !untaxedAmt && grandTotal > 0 && storedTaxType && storedTaxType !== 'none') {
            if (storedTaxType === 'idr_customer_tax') {
              // 客户承担PPh23: amount=DPP-PPh23, DPP=amount/0.98
              const dpp = Math.round(grandTotal / 0.98);
              taxAmt = Math.round(dpp * 0.02);
              untaxedAmt = dpp; // DPP
            } else if (storedTaxType === 'idr_company_tax') {
              // 斑兔承担: reconstruct — stored amount is 原价×0.98
              untaxedAmt = Math.round(grandTotal / 0.98);
              taxAmt = Math.round(untaxedAmt * 0.02);
            } else if (storedTaxType === 'rmb_1pct') {
              // 客户承担增值税1%: 客户付原价, tax = 原价×1%
              untaxedAmt = grandTotal;
              taxAmt = Math.round(grandTotal * 0.01);
            }
          }
          if (!untaxedAmt) untaxedAmt = grandTotal;
          // 人民币增值税：客户承担，GRAND TOTAL = 原价 + 增值税
          if (storedTaxType === 'rmb_1pct' && taxAmt > 0) {
            grandTotal = untaxedAmt + taxAmt;
          }
          // 是否跨币种（报价币种 ≠ 支付币种）
          const isCrossCurrency = rxRate > 0 && ((quotCcy === 'CNY' && pm.startsWith('idr')) || (quotCcy === 'IDR' && pm.startsWith('rmb')));

          // 收据抬头公司名：对公→选中账户的公司主体；对私→随机取同币种对公账户的公司主体
          const headerCompanyName = (() => {
            const isPublic = pm.includes('_public') && !pm.includes('_qr');
            if (isPublic) {
              // 对公：用选中的收款账户公司名
              return receiptPreviewData.account_company || 'PT BANTU BUSINESS SERVICES';
            }
            // 对私/二维码：随机取同币种对公账户的公司主体
            const currencyPrefix = pm.startsWith('rmb') ? 'rmb_public' : 'idr_public';
            const publicAccounts = paymentAccounts.filter((a) => a.type === currencyPrefix && a.status === 'active');
            if (publicAccounts.length > 0) {
              // 用收据ID取模，确保同一收据始终显示同一公司名
              const idx = (receiptPreviewData.id || 0) % publicAccounts.length;
              return publicAccounts[idx].company_name;
            }
            return receiptPreviewData.account_company || 'PT BANTU BUSINESS SERVICES';
          })();

          return (
          <div id="receipt-preview" style={{ fontFamily: 'Arial, sans-serif', color: '#333', fontSize: 13 }}>
            {/* ===== Header ===== */}
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 16 }}>
              <div style={{ display: 'flex', alignItems: 'center' }}>
                <img src="/bantu_logo.png" alt="Bantu" style={{ height: 52, marginRight: 16 }} />
                <div style={{ fontSize: 18, fontWeight: 700, color: '#1a1a1a', letterSpacing: 1 }}>{headerCompanyName}</div>
              </div>
              <div style={{ fontSize: 11, color: '#999', textAlign: 'right', lineHeight: 1.5, fontStyle: 'italic' }}>
                Focus landing services in Indonesia
              </div>
            </div>
            <div style={{ borderTop: '3px solid #0052D9', marginBottom: 20 }} />

            {/* ===== Invoice Title & Client ===== */}
            <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 20 }}>
              <div>
                <div style={{ fontSize: 11, color: '#999', marginBottom: 2 }}>
                  {receiptLang === 'zh' ? '发票' : receiptLang === 'en' ? 'INVOICE' : 'FAKTUR'}
                </div>
                <div style={{ fontSize: 18, fontWeight: 'bold', color: '#0052D9' }}>{invNo}</div>
              </div>
              <div style={{ textAlign: 'right' }}>
                <div style={{ fontSize: 15, fontWeight: 'bold' }}>{((receiptPreviewData as any)?.receipt_customer_name && (receiptPreviewData as any).receipt_customer_name.trim() !== '') ? (receiptPreviewData as any).receipt_customer_name : ((detailOpp as any)?.customer_full_name || detailOpp?.customer_name || '-')}</div>
              </div>
            </div>

            {/* ===== Dates ===== */}
            <div style={{ display: 'flex', gap: 40, marginBottom: 20, fontSize: 12, color: '#555' }}>
              <div>
                <span style={{ color: '#999' }}>{receiptLang === 'zh' ? '发票日期' : receiptLang === 'en' ? 'Invoice Date' : 'Tanggal Faktur'}:</span>{' '}
                <span style={{ fontWeight: 'bold', color: '#333' }}>{invDate}</span>
              </div>
              <div>
                <span style={{ color: '#999' }}>{receiptLang === 'zh' ? '应付日期' : receiptLang === 'en' ? 'Due Date' : 'Jatuh Tempo'}:</span>{' '}
                <span style={{ fontWeight: 'bold', color: '#333' }}>{invDate}</span>
              </div>
            </div>

            {/* ===== Items Table ===== */}
            <table style={{ width: '100%', borderCollapse: 'collapse', marginBottom: 0 }}>
              <thead>
                <tr style={{ background: '#0052D9', color: '#fff' }}>
                  <th style={{ padding: '10px 12px', textAlign: 'left', fontSize: 12, fontWeight: 600 }}>
                    {receiptLang === 'zh' ? '项目名称 Description' : receiptLang === 'en' ? 'Description' : 'Deskripsi'}
                  </th>
                  <th style={{ padding: '10px 12px', textAlign: 'center', width: 70, fontSize: 12, fontWeight: 600 }}>
                    {receiptLang === 'zh' ? '数量' : receiptLang === 'en' ? 'Qty' : 'Jumlah'}
                  </th>
                  <th style={{ padding: '10px 12px', textAlign: 'right', width: 140, fontSize: 12, fontWeight: 600 }}>
                    {receiptLang === 'zh' ? '价格 Unit Price' : receiptLang === 'en' ? 'Unit Price' : 'Harga Satuan'}
                  </th>
                  <th style={{ padding: '10px 12px', textAlign: 'right', width: 140, fontSize: 12, fontWeight: 600 }}>
                    {receiptLang === 'zh' ? '总数 Total' : receiptLang === 'en' ? 'Total' : 'Total'}
                  </th>
                </tr>
              </thead>
              <tbody>
                {quotationItems.map((item, idx) => {
                  // 印尼盾对公 + 客户承担税费: 单价和小计按 /0.98 显示DPP，保持原币种不换算汇率
                  const isDppMode = storedTaxType === 'idr_customer_tax';
                  let displayUnitPrice = item.unit_price || 0;
                  let displayAmount = item.amount || 0;
                  const itemCs = quotCcy === 'CNY' ? '¥' : 'Rp';
                  if (isDppMode) {
                    displayUnitPrice = Math.round(displayUnitPrice / 0.98);
                    displayAmount = Math.round(displayAmount / 0.98);
                  }
                  return (
                  <tr key={idx} style={{ borderBottom: '1px solid #e8e8e8', background: idx % 2 === 0 ? '#fafbfc' : '#fff' }}>
                    <td style={{ padding: '10px 12px' }}>
                      {receiptLang === 'zh' ? item.service_name : (autoTrans[`${receiptLang}|${item.service_name}`] || item.service_name)}
                      {(() => {
                        const cat = Number((item as any).category_count || 1);
                        const prod: any = products.find((p) => p.id === item.product_id);
                        const isTm = String(prod?.category || '').includes('商标') || String(prod?.subcategory || '').includes('商标');
                        if (isTm && cat > 1) {
                          const label = receiptLang === 'zh' ? `（× ${cat} 类目）` : receiptLang === 'en' ? ` (× ${cat} classes)` : ` (× ${cat} kelas)`;
                          return <span style={{ color: '#666', fontSize: 12, marginLeft: 4 }}>{label}</span>;
                        }
                        return null;
                      })()}
                    </td>
                    <td style={{ padding: '10px 12px', textAlign: 'center' }}>{Number(item.quantity).toFixed(2)}</td>
                    <td style={{ padding: '10px 12px', textAlign: 'right' }}>{itemCs}{displayUnitPrice.toLocaleString()}</td>
                    <td style={{ padding: '10px 12px', textAlign: 'right' }}>{itemCs}{displayAmount.toLocaleString()}</td>
                  </tr>
                  );
                })}
              </tbody>
            </table>

            {/* ===== Totals ===== */}
            <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: 16 }}>
              <div style={{ width: 380 }}>
                {/* 报价金额: DPP模式下显示DPP合计（和items一致），否则显示原价 */}
                {(() => {
                  const isDppMode = storedTaxType === 'idr_customer_tax';
                  const quotSubtotal = isDppMode ? Math.round(totalAmount / 0.98) : totalAmount;
                  return (
                    <>
                      {isCrossCurrency && (
                        <div style={{ display: 'flex', justifyContent: 'space-between', padding: '6px 0', borderBottom: '1px solid #eee', fontSize: 13, color: '#666' }}>
                          <span>{receiptLang === 'zh' ? '报价金额' : 'Quotation Amount'}</span>
                          <span>{quotCcy === 'CNY' ? '¥' : 'Rp'}{quotSubtotal.toLocaleString()}</span>
                        </div>
                      )}
                      {isCrossCurrency && (
                        <div style={{ display: 'flex', justifyContent: 'space-between', padding: '6px 0', borderBottom: '1px solid #eee', fontSize: 12, color: '#999' }}>
                          <span>{receiptLang === 'zh' ? '汇率' : 'Exchange Rate'}</span>
                          <span>1 {quotCcy} = {rxRate} {pm.startsWith('idr') ? 'IDR' : 'CNY'}</span>
                        </div>
                      )}
                      {/* 折算金额 / 报价金额 */}
                      <div style={{ display: 'flex', justifyContent: 'space-between', padding: '6px 0', borderBottom: '1px solid #eee', fontSize: 13 }}>
                        <span>{receiptLang === 'zh' ? (isCrossCurrency ? '折算金额' : '小计') : receiptLang === 'en' ? 'Subtotal' : 'Subtotal'}</span>
                        <span>{cs}{untaxedAmt.toLocaleString()}</span>
                      </div>
                    </>
                  );
                })()}
                {/* 税金 */}
                {(() => {
                  const tt = storedTaxType;
                  let taxLabel = '';
                  let isDeduction = false; // PPh23 客户承担时显示为扣减
                  if (tt === 'idr_customer_tax') {
                    taxLabel = 'PPh23 (2%)';
                    isDeduction = true;
                  } else if (tt === 'idr_company_tax') {
                    taxLabel = 'PPh23 (2%)';
                  } else if (tt === 'rmb_1pct') {
                    taxLabel = receiptLang === 'zh' ? '增值税 1%' : 'VAT 1%';
                  } else {
                    taxLabel = receiptLang === 'zh' ? '税金' : 'Tax';
                  }
                  return (
                    <div style={{ display: 'flex', justifyContent: 'space-between', padding: '6px 0', borderBottom: '1px solid #eee', fontSize: 13 }}>
                      <span>{taxLabel}</span>
                      <span>{taxAmt > 0 ? `${isDeduction ? '-' : ''}${cs}${taxAmt.toLocaleString()}` : '-'}</span>
                    </div>
                  );
                })()}
                {/* GRAND TOTAL */}
                <div style={{ display: 'flex', justifyContent: 'space-between', padding: '10px 0', fontSize: 16, fontWeight: 'bold', borderTop: '2px solid #333' }}>
                  <span>GRAND TOTAL</span>
                  <span style={{ color: '#1677ff' }}>{cs}{grandTotal.toLocaleString()}</span>
                </div>
              </div>
            </div>

            {/* ===== Signature ===== */}
            <div style={{ marginTop: 40, fontSize: 12, color: '#555', position: 'relative' }}>
              <div>Jakarta, {invDateFmt}</div>
              <div style={{ marginTop: 60, fontWeight: 'bold', fontSize: 13 }}>Finance</div>
              <div style={{ borderTop: '1px solid #333', width: 150, marginTop: 4 }} />
              {/* IDR 收据左下角签章（仅当 payment_method 以 idr_ 开头） */}
              {String(receiptPreviewData.payment_method || '').toLowerCase().startsWith('idr') && (
                <img
                  src="/bantu_stamp.png"
                  alt="Stamp"
                  style={{ position: 'absolute', left: 0, bottom: -10, width: 160, height: 'auto', opacity: 0.95 }}
                />
              )}
            </div>

            {/* ===== Payment Info ===== */}
            {receiptPreviewData.account_company && (() => {
              const isQr = receiptPreviewData.payment_method?.includes('_qr');
              const qrUrl = receiptPreviewData.account_qr_code_url;
              return (
              <div style={{ marginTop: 30, padding: '14px 16px', background: '#f5f7fa', borderRadius: 6, border: '1px solid #e8e8e8' }}>
                <div style={{ fontSize: 12, fontWeight: 'bold', marginBottom: 8, color: '#0052D9' }}>
                  {receiptLang === 'zh' ? '付款信息 Payment Information' : receiptLang === 'en' ? 'Payment Information' : 'Informasi Pembayaran'}
                </div>
                {isQr && qrUrl ? (
                  <div style={{ textAlign: 'center', padding: '10px 0' }}>
                    <img src={qrUrl} alt="QR Code" style={{ maxWidth: 220, border: '1px solid #e8e8e8', borderRadius: 8, padding: 6 }} />
                    <div style={{ fontSize: 12, color: '#666', marginTop: 8 }}>
                      <strong>{receiptPreviewData.account_company}</strong>
                      {receiptPreviewData.account_name && (
                        <span style={{ marginLeft: 8 }}>({receiptPreviewData.account_name})</span>
                      )}
                    </div>
                  </div>
                ) : (
                  <div style={{ fontSize: 12, lineHeight: 2 }}>
                    <span style={{ color: '#999' }}>ACCOUNT:</span> <strong>{receiptPreviewData.account_number}</strong><br />
                    <span style={{ color: '#999' }}>BANK:</span> <strong>{receiptPreviewData.account_bank}</strong><br />
                    <span style={{ color: '#999' }}>NAME:</span> <strong>{receiptPreviewData.account_company}</strong>
                  </div>
                )}
              </div>
              );
            })()}

            {/* ===== Billing info for rmb_public ===== */}
            {receiptPreviewData.billing_company && (
              <div style={{ marginTop: 16, padding: '14px 16px', background: '#f5f7fa', borderRadius: 6, border: '1px solid #e8e8e8' }}>
                <div style={{ fontSize: 12, fontWeight: 'bold', marginBottom: 8, color: '#0052D9' }}>
                  {receiptLang === 'zh' ? '开票信息' : receiptLang === 'en' ? 'Invoice Information' : 'Informasi Faktur'}
                </div>
                <div style={{ fontSize: 12, lineHeight: 2 }}>
                  <span style={{ color: '#999' }}>{receiptLang === 'zh' ? '公司:' : 'Company:'}</span> <strong>{receiptPreviewData.billing_company}</strong><br />
                  {receiptPreviewData.billing_tax_number && <><span style={{ color: '#999' }}>{receiptLang === 'zh' ? '税号:' : 'Tax ID:'}</span> <strong>{receiptPreviewData.billing_tax_number}</strong><br /></>}
                  {receiptPreviewData.billing_address && <><span style={{ color: '#999' }}>{receiptLang === 'zh' ? '地址:' : 'Address:'}</span> <strong>{receiptPreviewData.billing_address}</strong><br /></>}
                  {receiptPreviewData.billing_phone && <><span style={{ color: '#999' }}>{receiptLang === 'zh' ? '电话:' : 'Phone:'}</span> <strong>{receiptPreviewData.billing_phone}</strong><br /></>}
                  {receiptPreviewData.billing_bank_info && <><span style={{ color: '#999' }}>{receiptLang === 'zh' ? '开户行:' : 'Bank:'}</span> <strong>{receiptPreviewData.billing_bank_info}</strong></>}
                </div>
              </div>
            )}

            {/* ===== Footer ===== */}
            <div style={{ borderTop: '3px solid #0052D9', marginTop: 30, paddingTop: 10, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
              <img src="/bantu_logo.png" alt="Bantu" style={{ height: 30, marginRight: 10 }} />
              <div style={{ fontSize: 11, color: '#999' }}>
                {headerCompanyName} | www.bantuqifu.com
              </div>
            </div>
          </div>
          );
        })()}
      </Modal>

      <ModalForm
        title="编辑收据"
        open={!!editingPayment}
        onOpenChange={(v) => { if (!v) setEditingPayment(null); }}
        modalProps={{ destroyOnClose: true, width: 640, zIndex: 1100 }}
        initialValues={editingPayment || {}}
        onFinish={async (values: any) => {
          if (!editingPayment?.id) return false;
          const body: any = {
            id: editingPayment.id,
            amount: values.amount,
            payment_method: values.payment_method,
            payment_ratio: values.payment_ratio,
            billing_company: values.billing_company,
            billing_tax_number: values.billing_tax_number,
            billing_address: values.billing_address,
            billing_phone: values.billing_phone,
            billing_bank_info: values.billing_bank_info,
            receipt_customer_name: values.receipt_customer_name,
            notes: values.notes,
          };
          const res: any = await updateOpportunityPayment(body);
          if (res?.success) {
            message.success('已保存');
            setEditingPayment(null);
            loadTabData('invoice');
            return true;
          }
          message.error(res?.errorMessage || '保存失败');
          return false;
        }}
      >
        <ProFormSelect
          name="payment_method"
          label="付款方式"
          options={[
            { label: '人民币-对公', value: 'rmb_public' },
            { label: '人民币-对公（二维码）', value: 'rmb_public_qr' },
            { label: '人民币-私户', value: 'rmb_private' },
            { label: '人民币-私户（二维码）', value: 'rmb_private_qr' },
            { label: '印尼盾-对公', value: 'idr_public' },
            { label: '印尼盾-私户', value: 'idr_private' },
          ]}
        />
        <ProFormText name="payment_ratio" label="收款比例" placeholder="例：50%" />
        <ProFormDigit
          name="amount"
          label="金额"
          fieldProps={{
            style: { width: '100%' },
            formatter: (v: any) => `${v}`.replace(/\B(?=(\d{3})+(?!\d))/g, ','),
            parser: (v: any) => Number(`${v}`.replace(/[^0-9.-]/g, '')) as any,
          }}
        />
        <ProFormText name="receipt_customer_name" label="收据抬头（客户名）" />
        <ProFormText name="billing_company" label="开票公司名" />
        <ProFormText name="billing_tax_number" label="税号" />
        <ProFormText name="billing_address" label="地址" />
        <ProFormText name="billing_phone" label="电话" />
        <ProFormText name="billing_bank_info" label="开户行" />
        <ProFormTextArea name="notes" label="备注" fieldProps={{ rows: 2 }} />
      </ModalForm>
    </>
  );
};

export default Opportunities;
