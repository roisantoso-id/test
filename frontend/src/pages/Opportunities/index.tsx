import {
  getOpportunities, saveOpportunity, getQuotationItems, saveQuotationItems,
  getCustomers, getProducts, getOpportunityFiles, deleteOpportunityFile,
  getOpportunityPayments, createOpportunityPayment, deleteOpportunityPayment,
  getPaymentAccounts, updateOpportunityStage,
  getOpportunityDocuments, saveOpportunityDocument, deleteOpportunityDocument,
  updateProductDocuments, createDeliveryTasks, confirmStartDelivery,
  claimOpportunity, transferOpportunity, getSalesUsers, getTransferLogs,
  generateCustomerPortal, getCustomerPortal,
  getOpportunityFollowups, addOpportunityFollowup, deleteOpportunityFollowup,
} from '@/services/api';
import { API_BASE_URL } from '@/services/config';
import type { ActionType, ProColumns } from '@ant-design/pro-components';
import { ProTable, ModalForm, ProFormText, ProFormSelect, ProFormTextArea } from '@ant-design/pro-components';
import { useIntl, useModel } from '@umijs/max';
import {
  Button, message, Space, Tag, Drawer, Table, InputNumber, Input, Select, Modal, Steps,
  Popconfirm, Upload, Card, Descriptions, Form, Radio, Divider, List, Typography, Row, Col, Image, Cascader, Tooltip,
} from 'antd';
import { PlusOutlined, DeleteOutlined, UploadOutlined, InboxOutlined, FileTextOutlined, CheckCircleOutlined, ClockCircleOutlined, EditOutlined, SwapOutlined, UserAddOutlined, EyeOutlined, LockOutlined, GlobalOutlined } from '@ant-design/icons';
import { PassportUploadButton, PassportExampleButton, isPassportDoc } from '@/components/PassportValidator';
import React, { useRef, useState, useCallback, useEffect } from 'react';

const { Dragger } = Upload;
const { Text } = Typography;

const statusOptions = [
  { label: '开发中', value: 'developing', color: 'processing' },
  { label: '交付中', value: 'delivering', color: 'warning' },
  { label: '待收尾款', value: 'pending_payment', color: 'orange' },
  { label: '已完结', value: 'completed', color: 'success' },
];

const stageLabels: Record<string, string> = {
  quotation: '报价表',
  contract: '签约',
  invoice: '收款',
  payment: '付款凭证',
  documents: '确认办理资料',
  completed: '已完成',
};

const paymentMethodLabels: Record<string, string> = {
  rmb_public: '人民币对公',
  rmb_private: '人民币对私',
  rmb_public_qr: '人民币对公二维码',
  rmb_private_qr: '人民币对私二维码',
  idr_public: '印尼盾对公',
  idr_private: '印尼盾对私',
  idr_qr: '印尼盾二维码',
};

// Tax config per payment method
const taxConfigs: Record<string, { label: string; rate: number; type: string; formula?: string }[]> = {
  rmb_public: [{ label: '增值税 1% (客户承担)', rate: 0.01, type: 'rmb_1pct', formula: 'customer_rmb' }],
  rmb_private: [{ label: '0 税率', rate: 0, type: 'none' }],
  rmb_public_qr: [{ label: '增值税 1% (客户承担)', rate: 0.01, type: 'rmb_1pct', formula: 'customer_rmb' }],
  rmb_private_qr: [{ label: '0 税率', rate: 0, type: 'none' }],
  idr_public: [
    { label: '客户承担税费 (报价/0.98×0.02)', rate: 0, type: 'idr_customer_tax', formula: 'customer' },
    { label: '斑兔承担税费 2%', rate: 0.02, type: 'idr_company_tax' },
  ],
  idr_private: [{ label: '0 税率', rate: 0, type: 'none' }],
  idr_qr: [{ label: '0 税率', rate: 0, type: 'none' }],
};

const Opportunities: React.FC = () => {
  const intl = useIntl();
  const { initialState } = useModel('@@initialState');
  const currentUser = initialState?.currentUser;
  const actionRef = useRef<ActionType>();
  const [modalOpen, setModalOpen] = useState(false);
  const [currentRow, setCurrentRow] = useState<API.Opportunity | undefined>();
  const [poolTab, setPoolTab] = useState<string>('private');
  const [recycleDays, setRecycleDays] = useState<number>(7);
  const [recycleEnabled, setRecycleEnabled] = useState<boolean>(true);
  const [salesUsers, setSalesUsers] = useState<{ id: number; name: string; role: string }[]>([]);
  const [transferModalOpen, setTransferModalOpen] = useState(false);
  const [transferTarget, setTransferTarget] = useState<string>('');
  const [transferOppId, setTransferOppId] = useState<number>(0);

  // Detail drawer state
  const [detailOpen, setDetailOpen] = useState(false);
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
      message.success('已添加跟进');
      loadFollowups(detailOpp.id);
    } else {
      message.error(res.errorMessage || '添加失败');
    }
  };
  const handleDeleteFollowup = async (id: number) => {
    const res: any = await deleteOpportunityFollowup(id);
    if (res.success) {
      if (detailOpp) loadFollowups(detailOpp.id);
    } else {
      message.error(res.errorMessage || '删除失败');
    }
  };

  // Quotation state
  const [quotationItems, setQuotationItems] = useState<API.QuotationItem[]>([]);
  const [quotationLoading, setQuotationLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [products, setProducts] = useState<API.Product[]>([]);
  const [quotationCurrency, setQuotationCurrency] = useState<'CNY' | 'IDR'>('CNY');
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
      message.info('请先选中要标红的文字');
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

  const handleCurrencyChange = useCallback((currency: 'CNY' | 'IDR') => {
    setQuotationCurrency(currency);
    setQuotationItems((prev) => prev.map((item) => {
      if (!item.product_id) return item;
      const product = products.find((p) => p.id === item.product_id);
      if (!product) return item;
      const price = currency === 'CNY' ? (product.price_cny || 0) : (product.price_idr || 0);
      return { ...item, unit_price: price, amount: (item.quantity || 1) * price };
    }));
  }, [products]);

  // Contract files state
  const [contractFiles, setContractFiles] = useState<API.OpportunityFile[]>([]);

  // Payment state
  const [paymentAccounts, setPaymentAccounts] = useState<API.PaymentAccount[]>([]);
  const [payments, setPayments] = useState<API.OpportunityPayment[]>([]);
  const [paymentForm] = Form.useForm();
  const [selectedMethod, setSelectedMethod] = useState<string>('');
  const [exchangeRate, setExchangeRate] = useState<number>(0);
  const [receiptPreviewOpen, setReceiptPreviewOpen] = useState(false);
  const [receiptPreviewData, setReceiptPreviewData] = useState<API.OpportunityPayment | undefined>();
  const [receiptLang, setReceiptLang] = useState<'zh' | 'en' | 'id'>('zh');
  const [quotLang, setQuotLang] = useState<'zh' | 'en' | 'id'>('zh');

  // Documents state
  const [oppDocuments, setOppDocuments] = useState<API.OpportunityDocument[]>([]);
  const [docEditingId, setDocEditingId] = useState<number | null>(null);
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

  const handlePreviewFile = (file: API.OpportunityFile) => {
    const url = getFileUrl(file);
    if (isPdfFile(file.file_name)) {
      window.open(url, '_blank');
    } else {
      setPreviewFileUrl(url);
      setPreviewFileName(file.file_name);
      setPreviewFileVisible(true);
    }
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

  const openDetail = useCallback(async (record: API.Opportunity) => {
    setDetailOpp(record);
    setActiveTab('quotation');
    setDetailOpen(true);
    setFollowups([]);
    setFollowupInput('');
    setFollowupsExpanded(false);
    loadFollowups(record.id);
    // Set default receipt customer name
    paymentForm.setFieldValue('receipt_customer_name', (record as any).customer_full_name || record.customer_name || '');
    // Load quotation items
    setQuotationLoading(true);
    try {
      const res = await getQuotationItems(record.id);
      setQuotationItems(res.data || []);
    } catch {
      setQuotationItems([]);
    } finally {
      setQuotationLoading(false);
    }
    // Load discount from opportunity record
    const dt = (record as any).quotation_discount_type || '';
    const dv = Number((record as any).quotation_discount_value || 0);
    setDiscountType(dt === 'percent' || dt === 'amount' ? dt : '');
    setDiscountValue(isFinite(dv) ? dv : 0);
  }, []);

  const loadTabData = useCallback(async (tab: string) => {
    if (!detailOpp) return;
    if (tab === 'contract') {
      const res = await getOpportunityFiles(detailOpp.id, 'contract');
      setContractFiles(res.data || []);
    } else if (tab === 'invoice') {
      const [accRes, payRes] = await Promise.all([
        getPaymentAccounts(),
        getOpportunityPayments(detailOpp.id),
      ]);
      setPaymentAccounts(accRes.data || []);
      setPayments(payRes.data || []);
    } else if (tab === 'payment') {
      const res = await getOpportunityFiles(detailOpp.id, 'payment_proof');
      setProofFiles(res.data || []);
    } else if (tab === 'documents') {
      const res = await getOpportunityDocuments(detailOpp.id);
      setOppDocuments(res.data || []);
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

  const handleItemChange = useCallback((index: number, field: string, value: any) => {
    setQuotationItems((prev) => {
      const updated = [...prev];
      const item = { ...updated[index], [field]: value };
      if (field === 'quantity' || field === 'unit_price') {
        item.amount = (item.quantity || 0) * (item.unit_price || 0);
      }
      updated[index] = item;
      return updated;
    });
  }, []);

  const handleSelectProduct = useCallback((index: number, productId: number) => {
    const product = products.find((p) => p.id === productId);
    if (!product) return;
    const price = quotationCurrency === 'CNY' ? (product.price_cny || 0) : (product.price_idr || 0);
    setQuotationItems((prev) => {
      const updated = [...prev];
      updated[index] = {
        ...updated[index],
        product_id: productId,
        service_name: product.name_zh,
        unit_price: price,
        amount: (updated[index].quantity || 1) * price,
      };
      return updated;
    });
  }, [products, quotationCurrency]);

  const subtotalAmount = quotationItems.reduce((sum, item) => sum + (item.amount || 0), 0);
  const discountAmount = (() => {
    if (discountType === 'percent' && discountValue > 0) return subtotalAmount * Math.min(100, discountValue) / 100;
    if (discountType === 'amount' && discountValue > 0) return Math.min(subtotalAmount, discountValue);
    return 0;
  })();
  const totalAmount = Math.max(0, subtotalAmount - discountAmount);

  const handleSaveQuotation = useCallback(async () => {
    if (!detailOpp) return;
    setSaving(true);
    try {
      await saveQuotationItems({
        opportunity_id: detailOpp.id,
        items: quotationItems,
        discount_type: discountType,
        discount_value: discountValue,
      } as any);
      message.success('保存成功');
      actionRef.current?.reload();
    } finally {
      setSaving(false);
    }
  }, [detailOpp, quotationItems, discountType, discountValue]);

  const quotationColumns = [
    {
      title: '序号',
      width: 50,
      render: (_: any, __: any, index: number) => index + 1,
    },
    {
      title: '服务内容',
      dataIndex: 'service_name',
      width: 320,
      render: (_: any, __: any, index: number) => {
        const currentPid = quotationItems[index]?.product_id;
        const currentProduct = currentPid ? products.find((p) => p.id === currentPid) : undefined;

        // Build cascader tree: category -> subcategory -> product
        const catMap = new Map<string, Map<string, API.Product[]>>();
        for (const p of products) {
          const cat = p.category || '其他';
          const sub = (p as any).subcategory || p.type || '默认';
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
              currentProduct.category || '其他',
              (currentProduct as any).subcategory || currentProduct.type || '默认',
              currentProduct.id,
            ]
          : undefined;

        return (
          <Cascader
            style={{ width: '100%' }}
            value={currentValue as any}
            options={options}
            placeholder="选择：分类 / 子类 / 服务项目"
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
      title: '办理时效',
      dataIndex: 'duration',
      width: 140,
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
              <div>直客: {direct}</div>
              <div style={{ color: '#888' }}>渠道: {channel}</div>
            </div>
          );
        }
        return direct || channel || '-';
      },
    },
    {
      title: '数量',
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
      title: `单价(${quotationCurrency})`,
      dataIndex: 'unit_price',
      width: 120,
      render: (_: any, __: any, index: number) => (
        <InputNumber
          min={0}
          value={quotationItems[index]?.unit_price}
          onChange={(v) => handleItemChange(index, 'unit_price', v || 0)}
          style={{ width: '100%' }}
          formatter={(v) => `${v}`.replace(/\B(?=(\d{3})+(?!\d))/g, ',')}
        />
      ),
    },
    {
      title: `小计(${quotationCurrency})`,
      dataIndex: 'amount',
      width: 100,
      render: (_: any, __: any, index: number) => (
        <Text strong>{quotationCurrency === 'CNY' ? '¥' : 'Rp'} {(quotationItems[index]?.amount || 0).toLocaleString()}</Text>
      ),
    },
    {
      title: '备注',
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
            {has ? '查看备注' : '添加备注'}
          </Button>
        );
      },
    },
    {
      title: '',
      width: 40,
      render: (_: any, __: any, index: number) => (
        <Popconfirm title="确认删除?" onConfirm={() => handleRemoveItem(index)}>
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
        message.success(`${info.file.name} 上传成功`);
        loadTabData(fileType === 'contract' ? 'contract' : 'payment');
      } else if (info.file.status === 'error') {
        message.error(`${info.file.name} 上传失败`);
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
          // 客户承担增值税1%: values.amount = 原价 (客户付原价)
          const baseAmt = values.amount;
          taxAmount = Math.round(baseAmt * 0.01);
          untaxedAmount = baseAmt;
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
      message.success('收据已创建');
      // 保留付款方式、税率、比例、收款账户等选项，不重置表单
      loadTabData('invoice');
    } catch (e) {
      // validation error
    }
  }, [detailOpp, paymentForm, loadTabData, exchangeRate, quotationCurrency]);

  const filteredAccounts = paymentAccounts.filter((a) => a.type === selectedMethod && a.status === 'active');

  // ==================== Columns ====================
  const columns: ProColumns<API.Opportunity>[] = [
    { title: '商机编号', dataIndex: 'id', width: 80, search: false, fixed: 'left' },
    {
      title: '商机名称',
      dataIndex: 'name',
      width: 220,
      ellipsis: { showTitle: true },
      fixed: 'left',
      render: (_, r: any) => (
        <Tooltip title={r.name} placement="topLeft">
          <span>{r.name}</span>
        </Tooltip>
      ),
    },
    {
      title: '客户',
      dataIndex: 'customer_name',
      width: 150,
      ellipsis: { showTitle: true },
      render: (_, r: any) => (
        <Tooltip title={r.customer_name} placement="topLeft">
          <span>{r.customer_name}</span>
        </Tooltip>
      ),
    },
    {
      title: '客户群',
      dataIndex: 'customer_group_name',
      width: 220,
      ellipsis: { showTitle: true },
      search: false,
      render: (_, r: any) =>
        r.customer_group_name ? (
          <Tooltip title={r.customer_group_name} placement="topLeft">
            <span style={{ whiteSpace: 'nowrap' }}>{r.customer_group_name}</span>
          </Tooltip>
        ) : (
          <span style={{ color: '#ccc' }}>-</span>
        ),
    },
    {
      title: '状态',
      dataIndex: 'status',
      width: 100,
      render: (_, record) => {
        const opt = statusOptions.find((o) => o.value === record.status);
        return opt ? <Tag color={opt.color}>{opt.label}</Tag> : <Tag>{record.status}</Tag>;
      },
      valueEnum: Object.fromEntries(statusOptions.map((o) => [o.value, { text: o.label }])),
    },
    { title: '负责人', dataIndex: 'owner', width: 100 },
    {
      title: '创建时间',
      dataIndex: 'created_at',
      valueType: 'dateTime',
      width: 170,
      search: false,
    },
    {
      title: '自动流转',
      dataIndex: 'status_changed_at',
      width: 120,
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
        if (diffMs <= 0) return <Tag color="red">即将流转</Tag>;
        const daysLeft = Math.ceil(diffMs / (24 * 60 * 60 * 1000));
        const hoursLeft = Math.ceil(diffMs / (60 * 60 * 1000));
        if (daysLeft <= 2) {
          return <Tag color="orange" icon={<ClockCircleOutlined />}>{hoursLeft < 24 ? `${hoursLeft}h` : `${daysLeft}天`}</Tag>;
        }
        return <Tag color="blue">{daysLeft}天</Tag>;
      },
    },
    {
      title: '操作',
      valueType: 'option',
      width: 220,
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
                  message.error(res.errorMessage || '认领失败');
                  return;
                }
                message.success('认领成功');
                actionRef.current?.reload();
              } catch (err: any) {
                message.error(err?.response?.data?.errorMessage || err?.message || '认领失败');
              }
            }}><UserAddOutlined /> 认领</a>
          )}
          {isDeveloping && poolTab === 'private' && (
            <a onClick={() => {
              setTransferOppId(record.id);
              setTransferTarget('');
              setTransferModalOpen(true);
            }}><SwapOutlined /> 转移</a>
          )}
          <a onClick={async () => {
            const res = await getTransferLogs(record.id);
            const logs = res.data || [];
            Modal.info({
              title: '流转记录',
              width: 600,
              content: logs.length === 0 ? <div style={{ padding: 16, color: '#999' }}>暂无流转记录</div> : (
                <List
                  size="small"
                  dataSource={logs}
                  style={{ marginTop: 16, maxHeight: 400, overflow: 'auto' }}
                  renderItem={(log: any) => (
                    <List.Item>
                      <div>
                        <Tag color={log.action === 'claim' ? 'green' : log.action === 'release' ? 'orange' : log.action === 'auto_recycle' ? 'red' : 'blue'}>
                          {log.action === 'claim' ? '认领' : log.action === 'release' ? '退回公海' : log.action === 'auto_recycle' ? '⏰ 自动流转' : '转移'}
                        </Tag>
                        <span>{log.notes}</span>
                        <span style={{ color: '#999', marginLeft: 8, fontSize: 12 }}>
                          操作人: {log.operator} | {log.created_at}
                        </span>
                      </div>
                    </List.Item>
                  )}
                />
              ),
            });
          }}>流转记录</a>
          <a onClick={() => { setCurrentRow(record); setModalOpen(true); }}>编辑</a>
          <a onClick={() => openDetail(record)}>详情</a>
        </Space>
        );
      },
    },
  ];

  // ==================== Render ====================
  return (
    <>
      <ProTable<API.Opportunity>
        headerTitle="商机管理"
        actionRef={actionRef}
        rowKey="id"
        columns={columns}
        scroll={{ x: 1400 }}
        params={{ pool: poolTab }}
        request={async (params) => {
          const res = await getOpportunities(params);
          if (res.recycle_days !== undefined) setRecycleDays(res.recycle_days);
          if (res.recycle_enabled !== undefined) setRecycleEnabled(res.recycle_enabled);
          return { data: res.data, total: res.total, success: res.success };
        }}
        toolbar={{
          menu: {
            type: 'tab',
            activeKey: poolTab,
            items: [
              { key: 'private', label: <span><LockOutlined /> 私海</span> },
              { key: 'public', label: <span><GlobalOutlined /> 公海</span> },
            ],
            onChange: (key) => { setPoolTab(key as string); },
          },
        }}
        toolBarRender={() => [
          <Button key="add" type="primary" icon={<PlusOutlined />}
            onClick={() => { setCurrentRow(undefined); setModalOpen(true); }}>
            新增
          </Button>,
        ]}
      />

      {/* Create/Edit Modal */}
      <ModalForm
        title={currentRow ? '编辑商机' : '新增商机'}
        open={modalOpen}
        onOpenChange={setModalOpen}
        initialValues={currentRow}
        modalProps={{ destroyOnClose: true, width: 700, styles: { body: { paddingTop: 24 } } }}
        grid={true}
        rowProps={{ gutter: [24, 16] }}
        colProps={{ span: 12 }}
        onFinish={async (values) => {
          await saveOpportunity({ ...values, id: currentRow?.id });
          message.success('保存成功');
          setModalOpen(false);
          actionRef.current?.reload();
          return true;
        }}
      >
        <ProFormText name="name" label="商机名称" rules={[{ required: true }]} />
        <ProFormSelect
          name="customer_id"
          label="客户"
          showSearch
          request={async () => {
            const res = await getCustomers({ pageSize: 999 });
            return (res.data || []).map((c: API.Customer) => ({
              label: c.group_name || c.short_name || c.name,
              value: c.id,
            }));
          }}
        />
        <ProFormText name="contact_person" label="联系人" />
        <ProFormTextArea colProps={{ span: 24 }} name="requirement" label="需求描述" />
        {/* 状态 / 负责人 不在表单中手动编辑：
            - 状态由「确认开始交付执行」按钮等业务动作驱动
            - 负责人由 认领 / 转移 / 创建时自动取当前用户 管理 */}
      </ModalForm>

      {/* Transfer Modal */}
      <Modal
        title="转移商机"
        open={transferModalOpen}
        onCancel={() => setTransferModalOpen(false)}
        onOk={async () => {
          if (transferTarget === '__public__') {
            await transferOpportunity({ id: transferOppId, to_pool: 'public' });
            message.success('已退回公海');
          } else {
            if (!transferTarget) { message.warning('请选择转移目标'); return; }
            await transferOpportunity({ id: transferOppId, new_owner: transferTarget });
            message.success('转移成功');
          }
          setTransferModalOpen(false);
          actionRef.current?.reload();
        }}
      >
        <Select
          style={{ width: '100%', marginTop: 16 }}
          placeholder="选择转移目标或退回公海"
          value={transferTarget || undefined}
          onChange={(v) => setTransferTarget(v)}
          options={[
            { label: '🌐 退回公海', value: '__public__' },
            ...salesUsers.map((u) => ({ label: `${u.name} (${u.role === 'admin' ? '管理员' : u.role === 'sales_manager' ? '销售经理' : '销售'})`, value: u.name })),
          ]}
        />
      </Modal>

      {/* Detail Drawer with Stage Tabs */}
      <Drawer
        title={detailOpp ? `商机详情 - ${detailOpp.name}` : '商机详情'}
        width="70vw"
        open={detailOpen}
        onClose={() => { setDetailOpen(false); setDetailOpp(undefined); }}
        destroyOnClose
      >
        {detailOpp && (
          <>
          <Card
            size="small"
            style={{ marginBottom: 16 }}
            title={
              <span>
                <EditOutlined style={{ marginRight: 6 }} />
                跟进记录 <Text type="secondary" style={{ fontSize: 12 }}>（{followups.length}）</Text>
              </span>
            }
            extra={
              followups.length > 3 ? (
                <a onClick={() => setFollowupsExpanded((s) => !s)}>
                  {followupsExpanded ? '收起' : `查看全部 (${followups.length})`}
                </a>
              ) : null
            }
          >
            <div style={{ display: 'flex', gap: 8, marginBottom: 8 }}>
              <Input.TextArea
                rows={2}
                value={followupInput}
                placeholder="记录一次沟通 / 电话 / 会议 / 微信沟通..."
                onChange={(e) => setFollowupInput(e.target.value)}
              />
              <Button
                type="primary"
                onClick={handleAddFollowup}
                disabled={!followupInput.trim()}
              >
                添加
              </Button>
            </div>
            {followups.length === 0 ? (
              <Text type="secondary" style={{ fontSize: 12 }}>
                暂无跟进记录。提示：超过
                <Text strong>
                  {' '}
                  N 天无跟进
                </Text>{' '}
                的私海商机将被系统自动退回公海。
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
                        title="删除该跟进记录？"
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
            current={['quotation', 'contract', 'invoice', 'payment', 'documents'].indexOf(activeTab)}
            onChange={(idx) => {
              const keys = ['quotation', 'contract', 'invoice', 'payment', 'documents'];
              handleTabChange(keys[idx]);
            }}
            style={{ marginBottom: 24 }}
            size="small"
            items={[
              { title: '报价表' },
              { title: '签约' },
              { title: '收款' },
              { title: '付款凭证' },
              { title: '办理资料' },
            ]}
          />
          {activeTab === 'quotation' && (
                <div>
                  <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 16 }}>
                    <Space>
                      <Text strong style={{ fontSize: 16 }}>斑兔企服 服务报价表</Text>
                      <Select
                        value={quotationCurrency}
                        onChange={(v) => handleCurrencyChange(v)}
                        style={{ width: 120 }}
                        options={[
                          { label: '人民币 CNY', value: 'CNY' },
                          { label: '印尼盾 IDR', value: 'IDR' },
                        ]}
                      />
                    </Space>
                    <Space>
                      <Button type="primary" loading={saving} onClick={handleSaveQuotation}>保存报价</Button>
                      {quotationItems.length > 0 && (
                        <Button onClick={() => setPreviewOpen(true)} icon={<FileTextOutlined />}>预览报价单</Button>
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
                          添加服务项目
                        </Button>
                        <div style={{ textAlign: 'right', minWidth: 320 }}>
                          <div style={{ marginBottom: 6 }}>
                            <Text type="secondary" style={{ marginRight: 8 }}>折扣:</Text>
                            <Select
                              size="small"
                              style={{ width: 100 }}
                              value={discountType}
                              onChange={(v) => { setDiscountType(v); if (!v) setDiscountValue(0); }}
                              options={[
                                { label: '不设置', value: '' },
                                { label: '打折(%)', value: 'percent' },
                                { label: '价格优惠', value: 'amount' },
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
                                placeholder={discountType === 'percent' ? '折扣百分比' : '优惠金额'}
                              />
                            )}
                          </div>
                          <div>
                            <Text style={{ fontSize: 14 }}>小计: </Text>
                            <Text style={{ fontSize: 14 }}>{cs} {subtotalAmount.toLocaleString()}</Text>
                          </div>
                          {discountAmount > 0 && (
                            <div>
                              <Text type="danger" style={{ fontSize: 14 }}>优惠: </Text>
                              <Text type="danger" style={{ fontSize: 14 }}>-{cs} {discountAmount.toLocaleString()}</Text>
                            </div>
                          )}
                          <div style={{ marginTop: 4 }}>
                            <Text style={{ fontSize: 16 }}>{discountAmount > 0 ? '优惠价' : '合计'}: </Text>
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
                  <Card title="合同文件" style={{ marginBottom: 16 }}>
                    <Upload {...getUploadProps('contract')}>
                      <Button icon={<UploadOutlined />}>上传合同文件</Button>
                    </Upload>
                    <Divider />
                    <List
                      dataSource={contractFiles}
                      locale={{ emptyText: '暂无合同文件' }}
                      renderItem={(file) => (
                        <List.Item
                          actions={[
                            <a key="preview" onClick={() => handlePreviewFile(file)}><EyeOutlined /> 查看</a>,
                            <Popconfirm key="del" title="确认删除?" onConfirm={async () => {
                              await deleteOpportunityFile(file.id);
                              message.success('已删除');
                              loadTabData('contract');
                            }}>
                              <a style={{ color: 'red' }}>删除</a>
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
                            description={`上传时间: ${file.created_at}`}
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
                    <Card title="服务内容" style={{ marginBottom: 16 }}>
                      <Table
                        dataSource={quotationItems}
                        rowKey={(_, i) => `svc-${i}`}
                        pagination={false}
                        size="small"
                        columns={[
                          { title: '服务名称', dataIndex: 'service_name', ellipsis: true },
                          { title: '数量', dataIndex: 'quantity', width: 80 },
                          { title: `单价(${quotationCurrency})`, dataIndex: 'unit_price', width: 120,
                            render: (v: number) => v?.toLocaleString() },
                          { title: `小计(${quotationCurrency})`, dataIndex: 'amount', width: 120,
                            render: (v: number) => v?.toLocaleString() },
                        ]}
                        summary={() => (
                          <Table.Summary.Row>
                            <Table.Summary.Cell index={0} colSpan={3} align="right"><strong>合计</strong></Table.Summary.Cell>
                            <Table.Summary.Cell index={1}>
                              <strong>{quotationCurrency === 'CNY' ? '¥' : 'Rp'} {totalAmount.toLocaleString()}</strong>
                            </Table.Summary.Cell>
                          </Table.Summary.Row>
                        )}
                      />
                    </Card>
                  )}
                  {payments.length > 0 && (() => {
                    const latestPayment = payments[0];
                    const p = latestPayment;
                    const pCs = p.payment_method?.startsWith('idr') ? 'Rp' : '¥';
                    const invFilesRaw: any = (p as any).invoice_files;
                    let invFiles: any[] = [];
                    try {
                      if (typeof invFilesRaw === 'string') invFiles = JSON.parse(invFilesRaw || '[]') || [];
                      else if (Array.isArray(invFilesRaw)) invFiles = invFilesRaw;
                    } catch {}
                    const invStatus = (p as any).invoice_status;
                    return (
                    <Card title="收据信息" style={{ marginBottom: 16 }}>
                      <div>
                        <div style={{ marginBottom: 8, display: 'flex', justifyContent: 'flex-end', gap: 12 }}>
                          <a onClick={() => { setReceiptPreviewData(p); setReceiptPreviewOpen(true); }}>预览</a>
                          {p.billing_company && (
                            <a onClick={() => {
                              Modal.info({
                                title: '开票信息',
                                width: 500,
                                content: (
                                  <Descriptions column={1} size="small" style={{ marginTop: 16 }}>
                                    <Descriptions.Item label="公司抬头">{p.billing_company || '-'}</Descriptions.Item>
                                    <Descriptions.Item label="税号">{p.billing_tax_number || '-'}</Descriptions.Item>
                                    <Descriptions.Item label="公司地址">{p.billing_address || '-'}</Descriptions.Item>
                                    <Descriptions.Item label="公司电话">{p.billing_phone || '-'}</Descriptions.Item>
                                    <Descriptions.Item label="开户行及账号">{p.billing_bank_info || '-'}</Descriptions.Item>
                                  </Descriptions>
                                ),
                              });
                            }}>开票信息</a>
                          )}
                          {invStatus === 'issued' && invFiles.length > 0 && (
                            <a onClick={() => {
                              Modal.info({
                                title: '发票凭证',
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
                                              <Text type="secondary" style={{ padding: 8, textAlign: 'center' }}>非图片文件</Text>
                                            )}
                                          </div>
                                          <div style={{ fontSize: 12 }}>
                                            <div style={{ fontWeight: 500, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }} title={f.file_name}>
                                              {f.file_name}
                                            </div>
                                            <a href={url} target="_blank" rel="noreferrer">下载</a>
                                          </div>
                                        </div>
                                      );
                                    })}
                                  </div>
                                ),
                              });
                            }}>
                              <Tag color="green" style={{ cursor: 'pointer' }}>发票已开（{invFiles.length}）</Tag>
                            </a>
                          )}
                          {invStatus === 'pending' && (
                            <Tag color="orange">发票申请中</Tag>
                          )}
                        </div>
                        <Descriptions column={3} size="small" style={{ width: '100%' }}>
                          <Descriptions.Item label="付款比例">
                            <Tag color={p.payment_ratio === '100%' ? 'green' : 'blue'}>{p.payment_ratio || '100%'}</Tag>
                          </Descriptions.Item>
                          <Descriptions.Item label="金额">{pCs} {p.amount?.toLocaleString()}</Descriptions.Item>
                          <Descriptions.Item label="付款方式">{paymentMethodLabels[p.payment_method]}</Descriptions.Item>
                          <Descriptions.Item label="税率">
                            {(() => {
                              const taxTypeLabels: Record<string, string> = {
                                none: '0%', rmb_1pct: '增值税1% (客户承担)',
                                idr_customer_tax: '客户承担税费',
                                idr_company_tax: '斑兔承担 2%',
                              };
                              return <span>{taxTypeLabels[p.tax_type] || '0%'}{p.tax_amount ? ` (税额: ${pCs}${p.tax_amount.toLocaleString()})` : ''}</span>;
                            })()}
                          </Descriptions.Item>
                          <Descriptions.Item label="收款账户">
                            {p.payment_method?.includes('_qr')
                              ? `${p.account_company || '-'} - ${p.account_name || '二维码'}`
                              : <>
                                  {p.account_company ? `${p.account_company} - ${p.account_bank || ''}` : '-'}
                                  {p.account_number ? ` (${p.account_number})` : ''}
                                </>
                            }
                          </Descriptions.Item>
                          <Descriptions.Item label="状态">
                            <Tag color={p.status === 'confirmed' ? 'green' : 'orange'}>
                              {p.status === 'confirmed' ? '已确认到账' : '待财务确认'}
                            </Tag>
                          </Descriptions.Item>
                          {p.billing_company && (
                            <Descriptions.Item label="开票抬头">{p.billing_company}</Descriptions.Item>
                          )}
                          <Descriptions.Item label="时间">{p.created_at}</Descriptions.Item>
                          {(p as any).exchange_rate > 0 && (
                            <Descriptions.Item label="汇率">1 {(p as any).quotation_currency} = {(p as any).exchange_rate} {p.payment_method?.startsWith('idr') ? 'IDR' : 'CNY'}</Descriptions.Item>
                          )}
                          {p.status === 'confirmed' && (p as any).actual_amount > 0 && (
                            <Descriptions.Item label="实际到账">
                              {(() => {
                                const diff = Math.abs(Number((p as any).actual_amount || 0) - Number(p.amount || 0)) > 0.001;
                                return (
                                  <span style={{ color: diff ? '#fa8c16' : undefined, fontWeight: 600 }}>
                                    {pCs} {Number((p as any).actual_amount).toLocaleString()}
                                    {diff ? ' ⚠ 与录入不一致' : ''}
                                  </span>
                                );
                              })()}
                            </Descriptions.Item>
                          )}
                          {p.status === 'confirmed' && (p as any).confirmed_by_name && (
                            <Descriptions.Item label="确认人">{(p as any).confirmed_by_name}</Descriptions.Item>
                          )}
                          {p.status === 'confirmed' && (p as any).confirmed_at && (
                            <Descriptions.Item label="确认时间">{(p as any).confirmed_at}</Descriptions.Item>
                          )}
                        </Descriptions>
                        {(p as any).confirmation_notes && (
                          <div style={{ marginTop: 8 }}>
                            <Text type="secondary">确认备注: </Text>
                            <Text style={{ whiteSpace: 'pre-wrap' }}>{(p as any).confirmation_notes}</Text>
                          </div>
                        )}
                        {quotationItems.length > 0 && (
                          <div style={{ marginTop: 8 }}>
                            <Text type="secondary">服务内容: </Text>
                            <Text>{quotationItems.map((item) => item.service_name).join('、')}</Text>
                          </div>
                        )}
                      </div>
                    </Card>
                    );
                  })()}
                  <Card title="新建收据" style={{ marginBottom: 16 }}>
                    <Form form={paymentForm} layout="vertical"
                      initialValues={{ receipt_customer_name: (detailOpp as any)?.customer_full_name || detailOpp?.customer_name || '' }}
                    >
                      <Form.Item name="receipt_customer_name" label="客户公司名称">
                        <Input placeholder="默认取客户资料中的公司名称，可修改为其他主体" />
                      </Form.Item>
                      <Form.Item name="payment_method" label="付款方式" rules={[{ required: true }]}>
                        <Radio.Group onChange={(e) => {
                          const m = e.target.value;
                          setSelectedMethod(m);
                          const cfgs = taxConfigs[m] || [];
                          paymentForm.setFieldValue('tax_type', cfgs.length === 1 ? cfgs[0].type : undefined);
                        }}>
                          <Radio.Button value="rmb_public">人民币对公</Radio.Button>
                          <Radio.Button value="rmb_private">人民币对私</Radio.Button>
                          <Radio.Button value="rmb_public_qr">人民币对公二维码</Radio.Button>
                          <Radio.Button value="rmb_private_qr">人民币对私二维码</Radio.Button>
                          <Radio.Button value="idr_public">印尼盾对公</Radio.Button>
                          <Radio.Button value="idr_private">印尼盾对私</Radio.Button>
                          <Radio.Button value="idr_qr">印尼盾二维码</Radio.Button>
                        </Radio.Group>
                      </Form.Item>
                      {/* Tax type selector */}
                      {selectedMethod && taxConfigs[selectedMethod] && (
                        <Form.Item name="tax_type" label="税率" rules={[{ required: true, message: '请选择税率' }]}
                          initialValue={taxConfigs[selectedMethod]?.length === 1 ? taxConfigs[selectedMethod][0].type : undefined}
                        >
                          <Radio.Group>
                            {taxConfigs[selectedMethod].map((tc) => (
                              <Radio key={tc.type} value={tc.type}>{tc.label}</Radio>
                            ))}
                          </Radio.Group>
                        </Form.Item>
                      )}
                      <Form.Item name="payment_ratio" label="付款比例" rules={[{ required: true }]}>
                        <Radio.Group onChange={() => paymentForm.setFieldsValue({})}>
                          <Radio value="100%">全款 100%</Radio>
                          <Radio value="70%">70%</Radio>
                        </Radio.Group>
                      </Form.Item>
                      <Form.Item name="amount" hidden><Input /></Form.Item>
                      <Form.Item name="exchange_rate" hidden><Input /></Form.Item>
                      {/* 跨币种汇率输入 */}
                      {(() => {
                        const paymentCcy = selectedMethod?.startsWith('idr') ? 'IDR' : selectedMethod?.startsWith('rmb') ? 'CNY' : '';
                        const isCross = paymentCcy && paymentCcy !== quotationCurrency;
                        if (!isCross) return null;
                        const fromLabel = quotationCurrency === 'CNY' ? '人民币' : '印尼盾';
                        const toLabel = paymentCcy === 'IDR' ? '印尼盾' : '人民币';
                        return (
                          <Form.Item label={`汇率 (1 ${fromLabel} = ? ${toLabel})`} required>
                            <InputNumber
                              style={{ width: '100%' }}
                              placeholder={`请输入 1 ${fromLabel} 兑换多少 ${toLabel}`}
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
                          const quotBase = ratio === '70%' ? totalAmount * 0.7 : totalAmount;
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
                              // 客户承担增值税1%: 客户付原价
                              taxAmt = Math.round(baseAmount * 0.01);
                              untaxedAmt = baseAmount;
                              totalWithTax = baseAmount;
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
                            <Form.Item label="收款金额">
                              <Text strong style={{ fontSize: 16 }}>
                                {payCs} {showAmount ? totalWithTax.toLocaleString() : '-'}
                              </Text>
                              {ratio === '70%' && (
                                <Text type="secondary" style={{ marginLeft: 8 }}>
                                  (报价总额 {quotCs}{totalAmount.toLocaleString()} × 70%{isCross && exchangeRate > 0 ? ` × ${exchangeRate}` : ''})
                                </Text>
                              )}
                              {isCross && ratio && ratio !== '70%' && exchangeRate > 0 && (
                                <Text type="secondary" style={{ marginLeft: 8 }}>
                                  (报价 {quotCs}{quotBase.toLocaleString()} × 汇率 {exchangeRate})
                                </Text>
                              )}
                              {showAmount && taxAmt > 0 && (
                                <div style={{ marginTop: 8, fontSize: 13, color: '#666' }}>
                                  {taxCfg?.formula === 'customer' ? (
                                    <>
                                      <div>DPP (原价/0.98): {payCs} {untaxedAmt.toLocaleString()}</div>
                                      <div>PPh23 (DPP×2%): -{payCs} {taxAmt.toLocaleString()}</div>
                                      <div style={{ fontWeight: 'bold' }}>客户付款 (DPP-PPh23): {payCs} {totalWithTax.toLocaleString()}</div>
                                    </>
                                  ) : (
                                    <>
                                      <div>报价金额: {payCs} {untaxedAmt.toLocaleString()}</div>
                                      <div>税金: {payCs} {taxAmt.toLocaleString()}
                                        {taxCfg?.type === 'idr_company_tax' ? ' (斑兔承担)' : taxCfg?.formula === 'customer_rmb' ? ' (客户承担)' : ''}
                                      </div>
                                      <div style={{ fontWeight: 'bold' }}>客户付款: {payCs} {totalWithTax.toLocaleString()}</div>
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
                          label="收款账户"
                          rules={[{ required: true, message: '请选择收款账户' }]}
                          extra={
                            filteredAccounts.length === 0 ? (
                              <span style={{ color: '#ff4d4f' }}>
                                暂未配置该付款方式的收款账户，请前往「系统设置 - 收款账户」添加
                              </span>
                            ) : null
                          }
                        >
                          <Select
                            placeholder={
                              filteredAccounts.length === 0
                                ? '暂无可选账户，请到系统设置添加'
                                : '选择收款账户'
                            }
                            notFoundContent="暂无账户"
                            disabled={filteredAccounts.length === 0}
                          >
                            {filteredAccounts.map((a) => (
                              <Select.Option key={a.id} value={a.id}>
                                {selectedMethod?.includes('_qr')
                                  ? `${a.company_name} - ${a.account_name || '二维码'}`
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
                            <Form.Item label="收款二维码">
                              <img src={acc.qr_code_url} alt="收款二维码" style={{ maxWidth: 200, border: '1px solid #eee', borderRadius: 8, padding: 4 }} />
                            </Form.Item>
                          );
                        }}
                      </Form.Item>
                      {(selectedMethod === 'rmb_public' || selectedMethod === 'rmb_public_qr') && (
                        <>
                          <Divider>客户开票信息</Divider>
                          <Row gutter={24}>
                            <Col span={12}>
                              <Form.Item name="billing_company" label="公司抬头">
                                <Input />
                              </Form.Item>
                            </Col>
                            <Col span={12}>
                              <Form.Item name="billing_tax_number" label="税号">
                                <Input />
                              </Form.Item>
                            </Col>
                            <Col span={12}>
                              <Form.Item name="billing_address" label="公司地址">
                                <Input />
                              </Form.Item>
                            </Col>
                            <Col span={12}>
                              <Form.Item name="billing_phone" label="公司电话">
                                <Input />
                              </Form.Item>
                            </Col>
                            <Col span={24}>
                              <Form.Item name="billing_bank_info" label="开户行及账号">
                                <Input />
                              </Form.Item>
                            </Col>
                          </Row>
                        </>
                      )}
                      <Form.Item>
                        <Button type="primary" onClick={handleCreatePayment}>创建收据</Button>
                      </Form.Item>
                    </Form>
                  </Card>
                </div>
          )}
          {activeTab === 'payment' && (
                <div>
                  <Card title="上传付款凭证">
                    <Dragger {...getUploadProps('payment_proof')}>
                      <p className="ant-upload-drag-icon"><InboxOutlined /></p>
                      <p className="ant-upload-text">点击或拖拽上传付款凭证</p>
                      <p className="ant-upload-hint">支持图片、PDF等格式</p>
                    </Dragger>
                    <Divider />
                    <List
                      dataSource={proofFiles}
                      locale={{ emptyText: '暂无付款凭证' }}
                      renderItem={(file) => (
                        <List.Item
                          actions={[
                            <a key="preview" onClick={() => handlePreviewFile(file)}><EyeOutlined /> 查看</a>,
                            <Popconfirm key="del" title="确认删除?" onConfirm={async () => {
                              await deleteOpportunityFile(file.id);
                              message.success('已删除');
                              loadTabData('payment');
                            }}>
                              <a style={{ color: 'red' }}>删除</a>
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
                            description={`上传时间: ${file.created_at}${file.amount ? ` | 金额: ${file.amount.toLocaleString()}` : ''}`}
                          />
                        </List.Item>
                      )}
                    />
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
                          客户专属链接（资料提交 / 交付成果下载）
                        </div>
                        <div style={{ color: '#666', fontSize: 12 }}>
                          生成专属链接发送给客户，客户凭密码即可在线上传所需资料；任务完成后也可通过同一链接下载交付成果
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
                                message.error(gen.errorMessage || '生成失败');
                              }
                            }
                          } catch (e: any) {
                            message.error(e?.response?.data?.errorMessage || e?.message || '生成失败');
                          } finally {
                            setPortalLoading(false);
                          }
                        }}
                      >
                        获取/生成客户链接
                      </Button>
                    </div>
                  </Card>
                  {(() => {
                    // Group by product from quotation items
                    const serviceProducts = quotationItems
                      .filter((item) => item.product_id)
                      .map((item) => {
                        const product = products.find((p) => p.id === item.product_id);
                        return product ? { item, product } : null;
                      })
                      .filter(Boolean) as { item: API.QuotationItem; product: API.Product }[];

                    if (serviceProducts.length === 0) {
                      return <Card><Text type="secondary">请先在报价表中选择服务项目</Text></Card>;
                    }

                    return serviceProducts.map(({ item, product }) => {
                      let requiredDocs: { name: string; type: string }[] = [];
                      const raw = (product.required_documents || '').trim();
                      if (raw) {
                        // Try JSON first
                        try {
                          const parsed = JSON.parse(raw);
                          if (Array.isArray(parsed)) {
                            requiredDocs = parsed.map((d: any) => ({
                              name: String(d.name || ''),
                              type: d.type === 'text' ? 'text' : 'file',
                            })).filter((d) => d.name);
                          }
                        } catch {
                          // Fallback: parse "name|type" per line (Excel format)
                          requiredDocs = raw.split(/\r?\n/).map((line) => {
                            const [n, t] = line.split('|').map((s) => (s || '').trim());
                            if (!n) return null;
                            // picture/file/image -> upload, else text
                            const norm = (t || '').toLowerCase();
                            const type = (norm === 'text' || norm === '文本') ? 'text' : 'file';
                            return { name: n, type };
                          }).filter(Boolean) as { name: string; type: string }[];
                        }
                      }

                      const productDocs = oppDocuments.filter((d) => d.product_id === product.id);

                      return (
                        <Card
                          key={product.id}
                          title={<Space><FileTextOutlined />{item.service_name || product.name_zh}</Space>}
                          style={{ marginBottom: 16 }}
                          extra={
                            <Button
                              size="small"
                              icon={<EditOutlined />}
                              onClick={() => setEditingProductDocs({
                                productId: product.id,
                                docs: requiredDocs.map((d) => `${d.name}|${d.type}`).join('\n') || '',
                              })}
                            >
                              配置所需资料
                            </Button>
                          }
                        >
                          {requiredDocs.length === 0 ? (
                            <Text type="secondary">暂未配置所需办理资料，请点击右上角「配置所需资料」添加</Text>
                          ) : (
                            <List
                              grid={{ gutter: 16, column: 2, xs: 1, sm: 1, md: 2 }}
                              dataSource={requiredDocs}
                              renderItem={(doc) => {
                                const existing = productDocs.find(
                                  (d) => d.doc_name === doc.name && d.product_id === product.id,
                                );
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
                                                  window.open(url, '_blank', 'noopener,noreferrer');
                                                }}
                                              >
                                                预览
                                              </a>
                                            ) : null,
                                            <Popconfirm key="del" title="确认删除?" onConfirm={async () => {
                                              await deleteOpportunityDocument(existing.id);
                                              message.success('已删除');
                                              loadTabData('documents');
                                            }}>
                                              <a style={{ color: 'red' }}>删除</a>
                                            </Popconfirm>,
                                          ].filter(Boolean)
                                        : []
                                    }
                                  >
                                    <div style={{ width: '100%' }}>
                                      <div style={{ display: 'flex', alignItems: 'center', marginBottom: 8 }}>
                                        {isSubmitted ? (
                                          <CheckCircleOutlined style={{ color: '#52c41a', marginRight: 8 }} />
                                        ) : (
                                          <ClockCircleOutlined style={{ color: '#faad14', marginRight: 8 }} />
                                        )}
                                        <Text strong>{doc.name}</Text>
                                        <Tag style={{ marginLeft: 8 }} color={doc.type === 'file' ? 'blue' : 'green'}>
                                          {doc.type === 'file' ? '上传文件' : '填写文本'}
                                        </Tag>
                                        {isSubmitted && <Tag color="success">已提交</Tag>}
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
                                            buttonProps={{ size: 'small' }}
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
                                              if (!json.success) throw new Error(json.errorMessage || '上传失败');
                                              await saveOpportunityDocument({
                                                id: existing?.id,
                                                opportunity_id: detailOpp?.id,
                                                product_id: product.id,
                                                doc_name: doc.name,
                                                doc_type: 'file',
                                                file_path: json.data?.file_path || '',
                                                file_name: f.name,
                                                status: 'submitted',
                                              });
                                              message.success('上传成功');
                                              loadTabData('documents');
                                            }}
                                          >
                                            上传护照
                                          </PassportUploadButton>
                                        ) : (
                                          <Upload
                                            name="file"
                                            action={`${API_BASE_URL}?action=uploadFile`}
                                            headers={{ Authorization: `Bearer ${localStorage.getItem('token') || ''}` }}
                                            data={{ opportunity_id: detailOpp?.id, file_type: 'document' }}
                                            showUploadList={false}
                                            onChange={async (info) => {
                                              if (info.file.status === 'done' && info.file.response?.success) {
                                                await saveOpportunityDocument({
                                                  id: existing?.id,
                                                  opportunity_id: detailOpp?.id,
                                                  product_id: product.id,
                                                  doc_name: doc.name,
                                                  doc_type: 'file',
                                                  file_path: info.file.response.data?.file_path || '',
                                                  file_name: info.file.name,
                                                  status: 'submitted',
                                                });
                                                message.success('上传成功');
                                                loadTabData('documents');
                                              }
                                            }}
                                          >
                                            <Button icon={<UploadOutlined />} size="small">上传文件</Button>
                                          </Upload>
                                        )
                                      ) : (
                                        docEditingId === (existing?.id || -product.id * 1000 - requiredDocs.indexOf(doc)) ? (
                                          <Space.Compact style={{ width: '100%' }}>
                                            <Input
                                              value={docEditText}
                                              onChange={(e) => setDocEditText(e.target.value)}
                                              placeholder="请输入内容"
                                            />
                                            <Button type="primary" onClick={async () => {
                                              await saveOpportunityDocument({
                                                id: existing?.id,
                                                opportunity_id: detailOpp?.id,
                                                product_id: product.id,
                                                doc_name: doc.name,
                                                doc_type: 'text',
                                                text_value: docEditText,
                                                status: 'submitted',
                                              });
                                              message.success('保存成功');
                                              setDocEditingId(null);
                                              setDocEditText('');
                                              loadTabData('documents');
                                            }}>保存</Button>
                                            <Button onClick={() => { setDocEditingId(null); setDocEditText(''); }}>取消</Button>
                                          </Space.Compact>
                                        ) : (
                                          <div>
                                            {existing?.text_value ? (
                                              <Text>{existing.text_value}</Text>
                                            ) : null}
                                            <Button
                                              type="link"
                                              size="small"
                                              onClick={() => {
                                                setDocEditingId(existing?.id || -product.id * 1000 - requiredDocs.indexOf(doc));
                                                setDocEditText(existing?.text_value || '');
                                              }}
                                            >
                                              {existing?.text_value ? '修改' : '填写'}
                                            </Button>
                                          </div>
                                        )
                                      )}
                                    </div>
                                  </List.Item>
                                );
                              }}
                            />
                          )}
                          {requiredDocs.length > 0 && (
                            <div style={{ marginTop: 12, textAlign: 'right' }}>
                              <Text type="secondary">
                                已完成: {productDocs.filter((d) => d.status === 'submitted').length} / {requiredDocs.length}
                              </Text>
                            </div>
                          )}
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
                      const productDocs = oppDocuments.filter((d) => d.product_id === product.id);
                      totalReq += reqs.length;
                      reqs.forEach((r) => {
                        const found = productDocs.find((d) => d.doc_name === r.name && d.status === 'submitted');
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
                    return (
                      <div style={{ marginTop: 24, textAlign: 'center' }}>
                        {!started && !allDone && missing.length > 0 ? (
                          <div style={{ marginBottom: 12, color: '#ff4d4f', fontSize: 13 }}>
                            尚有 <strong>{missing.length}</strong> 项客户资料未提交，无法开始交付
                          </div>
                        ) : null}
                        {!started && totalReq === 0 ? (
                          <div style={{ marginBottom: 12, color: '#faad14', fontSize: 13 }}>
                            请先为服务项目配置所需资料
                          </div>
                        ) : null}
                        {isDelivering ? (
                          <Button type="primary" size="large" disabled>
                            交付中
                          </Button>
                        ) : isPendingFinal ? (
                          <Button size="large" style={{ background: '#fa8c16', color: '#fff', borderColor: '#fa8c16' }} disabled>
                            待收尾款
                          </Button>
                        ) : isCompleted ? (
                          <Button size="large" disabled>
                            已完成
                          </Button>
                        ) : (
                          <Button
                            type="primary"
                            size="large"
                            disabled={!allDone}
                            onClick={async () => {
                              try {
                                const res: any = await confirmStartDelivery(detailOpp?.id as number);
                                if (res.success) {
                                  message.success(`已推送 ${res.created} 个交付任务到中控管理`);
                                  setDetailOpp({ ...(detailOpp as any), status: 'delivering' });
                                  loadTabData('documents');
                                  actionRef.current?.reload();
                                } else {
                                  if (res.missing && res.missing.length) {
                                    Modal.error({
                                      title: '客户资料尚未全部提交',
                                      content: (
                                        <List
                                          size="small"
                                          dataSource={res.missing}
                                          renderItem={(m: string) => <List.Item>{m}</List.Item>}
                                        />
                                      ),
                                    });
                                  } else {
                                    message.error(res.errorMessage || '开始交付失败');
                                  }
                                }
                              } catch (e: any) {
                                const body = e?.response?.data;
                                message.error(body?.errorMessage || e?.message || '开始交付失败');
                              }
                            }}
                          >
                            确认开始交付执行（{totalDone}/{totalReq}）
                          </Button>
                        )}
                      </div>
                    );
                  })()}
                </div>
          )}
          </>
        )}
      </Drawer>

      {/* File Preview Modal */}
      <Modal
        open={previewFileVisible}
        title={previewFileName}
        footer={null}
        onCancel={() => setPreviewFileVisible(false)}
        width={800}
        styles={{ body: { textAlign: 'center', padding: 16 } }}
      >
        <img src={previewFileUrl} alt={previewFileName} style={{ maxWidth: '100%', maxHeight: '70vh' }} />
      </Modal>

      {/* Edit Product Required Documents Modal */}
      <Modal
        title="配置所需办理资料"
        open={!!editingProductDocs}
        onCancel={() => setEditingProductDocs(null)}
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
          message.success('已保存');
          setEditingProductDocs(null);
          if (detailOpp) loadTabData('documents');
        }}
        okText="保存"
      >
        <div style={{ marginBottom: 12 }}>
          <Text type="secondary">每行一个资料项，格式: 资料名称|类型(file 或 text)</Text>
          <br />
          <Text type="secondary">示例:</Text>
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
          placeholder="每行一个: 资料名称|file 或 资料名称|text"
        />
      </Modal>

      {/* Customer Portal Link Modal */}
      <Modal
        title="客户资料提交链接"
        open={portalModalOpen}
        onCancel={() => setPortalModalOpen(false)}
        width={560}
        zIndex={3000}
        footer={[
          <Popconfirm
            key="regen"
            title="重新生成后旧链接与密码立即失效，确认重新生成?"
            onConfirm={async () => {
              if (!detailOpp?.id) return;
              setPortalLoading(true);
              try {
                const res: any = await generateCustomerPortal(detailOpp.id, true);
                if (res.success) {
                  setPortalInfoState({ token: res.token, password: res.password, enabled: 1 });
                  message.success('已重新生成');
                } else {
                  message.error(res.errorMessage || '重新生成失败');
                }
              } finally {
                setPortalLoading(false);
              }
            }}
          >
            <Button danger loading={portalLoading}>重新生成</Button>
          </Popconfirm>,
          <Button key="close" type="primary" onClick={() => setPortalModalOpen(false)}>关闭</Button>,
        ]}
      >
        {portalInfo && (() => {
          const url = `${window.location.origin}/customer-portal?token=${portalInfo.token}`;
          const urlWithPwd = `${url}&p=${portalInfo.password}`;
          const copy = (text: string, label: string) => {
            navigator.clipboard?.writeText(text).then(
              () => message.success(`${label} 已复制`),
              () => message.error('复制失败，请手动选择复制'),
            );
          };
          return (
            <div>
              <div style={{ marginBottom: 16 }}>
                <div style={{ color: '#666', fontSize: 12, marginBottom: 6 }}>访问链接（不含密码，建议分开发送更安全）</div>
                <Input.Group compact>
                  <Input value={url} readOnly style={{ width: 'calc(100% - 80px)' }} />
                  <Button type="primary" onClick={() => copy(url, '链接')} style={{ width: 80 }}>复制</Button>
                </Input.Group>
              </div>
              <div style={{ marginBottom: 16 }}>
                <div style={{ color: '#666', fontSize: 12, marginBottom: 6 }}>访问密码</div>
                <Input.Group compact>
                  <Input value={portalInfo.password} readOnly style={{ width: 'calc(100% - 80px)', fontFamily: 'monospace', fontSize: 16, fontWeight: 600, letterSpacing: 2 }} />
                  <Button type="primary" onClick={() => copy(portalInfo.password, '密码')} style={{ width: 80 }}>复制</Button>
                </Input.Group>
              </div>
              <div style={{ marginBottom: 8 }}>
                <div style={{ color: '#666', fontSize: 12, marginBottom: 6 }}>一键免密链接（链接与密码合一，便捷但较不安全）</div>
                <Input.Group compact>
                  <Input value={urlWithPwd} readOnly style={{ width: 'calc(100% - 80px)' }} />
                  <Button onClick={() => copy(urlWithPwd, '免密链接')} style={{ width: 80 }}>复制</Button>
                </Input.Group>
              </div>
              <div style={{ marginTop: 12, padding: 8, background: '#fffbe6', border: '1px solid #ffe58f', borderRadius: 4, fontSize: 12, color: '#876800' }}>
                建议：链接 + 密码 分两条消息发送给客户，任意一方泄露都无法单独访问。
              </div>
            </div>
          );
        })()}
      </Modal>

      {/* Notes Edit Modal */}
      <Modal
        title="编辑备注"
        open={notesEditIndex !== null}
        onCancel={() => setNotesEditIndex(null)}
        onOk={() => {
          if (notesEditIndex !== null) {
            // Trim whitespace but keep markers
            handleItemChange(notesEditIndex, 'notes', notesEditText.trim());
          }
          setNotesEditIndex(null);
        }}
        okText="保存"
        cancelText="取消"
        width={480}
        destroyOnClose
      >
        <Input.TextArea
          ref={notesTextAreaRef}
          rows={5}
          value={notesEditText}
          onChange={(e) => setNotesEditText(e.target.value)}
          placeholder="请输入备注内容。选中要标红的文字后点击下方按钮。"
        />
        <div style={{ marginTop: 12, display: 'flex', gap: 8, alignItems: 'center' }}>
          <Button size="small" danger onClick={wrapSelectionRed}>
            标红选中文字
          </Button>
          <Button size="small" onClick={clearAllRed} disabled={!hasRedMarkers(notesEditText)}>
            清除全部红色
          </Button>
          <span style={{ color: '#999', fontSize: 12 }}>
            标记语法：[R]红色文字[/R]
          </span>
        </div>
        {hasRedMarkers(notesEditText) && (
          <div style={{ marginTop: 12, padding: 8, background: '#fafafa', borderRadius: 4, fontSize: 13 }}>
            <div style={{ color: '#999', marginBottom: 4 }}>预览效果：</div>
            <div>
              {renderNotesSegments(notesEditText).map((seg, i) => (
                <span key={i} style={{ color: seg.red ? '#d4380d' : undefined }}>{seg.text}</span>
              ))}
            </div>
          </div>
        )}
      </Modal>

      {/* Quotation Preview Modal */}
      <Modal
        title={
          <div style={{ textAlign: 'center', padding: '4px 0' }}>
            <Button size="small" onClick={() => setPreviewOpen(false)}>关闭 / Close</Button>
          </div>
        }
        closable={false}
        open={previewOpen}
        onCancel={() => setPreviewOpen(false)}
        width={800}
        footer={[
          <Select key="lang" value={quotLang} onChange={(v) => setQuotLang(v)} style={{ width: 120, marginRight: 8 }}>
            <Select.Option value="zh">中文</Select.Option>
            <Select.Option value="en">English</Select.Option>
            <Select.Option value="id">Bahasa</Select.Option>
          </Select>,
          <Button key="print" type="primary" onClick={async () => {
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
          }}>{quotLang === 'zh' ? '打印 / 导出PDF' : 'Print / Export PDF'}</Button>,
          <Button key="close" onClick={() => setPreviewOpen(false)}>{quotLang === 'zh' ? '关闭' : 'Close'}</Button>,
        ]}
      >
        {(() => {
          const L = quotLang;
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
                <th style={{ border: '1px solid #333', padding: '8px 10px', background: '#f5f5f5' }}>{t.remarks}</th>
              </tr>
            </thead>
            <tbody>
              {quotationItems.map((item, idx) => (
                <tr key={idx}>
                  <td style={{ border: '1px solid #333', padding: '8px 10px', textAlign: 'center' }}>{idx + 1}</td>
                  <td style={{ border: '1px solid #333', padding: '8px 10px' }}>
                    {(() => {
                      if (L === 'zh') return item.service_name;
                      if (!item.product_id) return item.service_name;
                      const p = products.find((x) => x.id === item.product_id);
                      if (!p) return item.service_name;
                      return L === 'en' ? (p.name_en || item.service_name) : (p.name_id || item.service_name);
                    })()}
                  </td>
                  <td style={{ border: '1px solid #333', padding: '8px 10px', textAlign: 'center' }}>
                    {(() => {
                      if (!item.product_id) return '-';
                      const p = products.find((x) => x.id === item.product_id) as any;
                      if (!p) return '-';
                      const direct = p.delivery_time || '';
                      const channel = p.channel_delivery_time || '';
                      if (direct && channel && direct !== channel) return `${direct} / 渠道 ${channel}`;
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
                  <td style={{ border: '1px solid #333', padding: '8px 10px' }}>
                    {renderNotesSegments(item.notes).map((seg, si) => (
                      <span key={si} style={{ color: seg.red ? '#d4380d' : undefined }}>{seg.text}</span>
                    ))}
                  </td>
                </tr>
              ))}
              {/* Subtotal row */}
              <tr>
                <td colSpan={5} style={{ border: '1px solid #333', padding: '8px 10px', textAlign: 'right', fontWeight: 'bold', background: '#fafafa' }}>
                  {t.subtotalLabel}
                </td>
                <td style={{ border: '1px solid #333', padding: '8px 10px', textAlign: 'right', fontWeight: 'bold', background: '#fafafa' }}>
                  {subtotalAmount.toLocaleString()}
                </td>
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
              </tr>
            </tbody>
          </table>
          <div style={{ marginTop: 20, fontSize: 12, color: '#666', lineHeight: 1.8 }}>
            {t.notes.map((n, i) => <div key={i}>* {n}</div>)}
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
            <Button size="small" onClick={() => setReceiptPreviewOpen(false)}>关闭 / Close</Button>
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
          <Button key="print" type="primary" onClick={() => {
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
          }}>打印 / 导出PDF</Button>,
          <Button key="close" onClick={() => setReceiptPreviewOpen(false)}>关闭</Button>,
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
                    <td style={{ padding: '10px 12px' }}>{item.service_name}</td>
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
            <div style={{ marginTop: 40, fontSize: 12, color: '#555' }}>
              <div>Jakarta, {invDateFmt}</div>
              <div style={{ marginTop: 60, fontWeight: 'bold', fontSize: 13 }}>Finance</div>
              <div style={{ borderTop: '1px solid #333', width: 150, marginTop: 4 }} />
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
    </>
  );
};

export default Opportunities;
