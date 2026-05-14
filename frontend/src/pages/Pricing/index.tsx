import { getProducts, saveProduct, importProducts, seedProducts, deleteProduct, updateProductDeliverySteps, getCategoryCollectionModes, saveCategoryCollectionModes, getCategoryTeamMap, saveCategoryTeamMap, renumberProductCodes } from '@/services/api';
import type { ActionType, ProColumns } from '@ant-design/pro-components';
import { ProTable, ModalForm, ProFormText, ProFormSelect, ProFormDigit, ProFormTextArea, ProFormDependency } from '@ant-design/pro-components';
import { useIntl } from '@umijs/max';
import { Button, message, Tag, Popconfirm, Upload, Space, Modal, Input, Divider, Select, Form, Typography, InputNumber, Tooltip, AutoComplete, Col } from 'antd';
const { Text } = Typography;
import { PlusOutlined, DownloadOutlined, UploadOutlined, OrderedListOutlined, DeleteOutlined, ArrowUpOutlined, ArrowDownOutlined, SettingOutlined, QuestionCircleOutlined } from '@ant-design/icons';
import React, { useEffect, useMemo, useRef, useState } from 'react';

const fmtPrice = (v: number) => v ? `Rp ${v.toLocaleString()}` : '-';
const fmtCny = (v: number) => v ? `¥ ${v.toLocaleString()}` : '-';

// Indonesian translation map (abbreviated forms)
const ZH_TO_ID: [string, string][] = [
  ['雅加达市内', 'Jkt Dalam'], ['雅加达市外', 'Jkt Luar'], ['非雅加达外岛', 'Luar Pulau'],
  ['雅加达', 'Jkt'], ['外岛', 'Luar Pulau'],
  ['商务考察', 'Kunj Bisnis'], ['参加展会', 'Pameran'], ['预投资考察', 'Pra-Inv'], ['技术指导', 'Tech Support'],
  ['社会文化签', 'Visa Sosbud'], ['旅游签', 'Visa Turis'], ['商务签', 'Visa Bisnis'],
  ['过桥签', 'Bridging'], ['工作签', 'Visa Kerja'], ['家属签', 'Visa Keluarga'],
  ['退休签', 'Visa Pensiun'], ['投资签', 'Visa Investor'], ['学生签', 'Visa Pelajar'],
  ['公司注册', 'Pendirian PT'], ['公司注销', 'Pembubaran PT'], ['公司变更', 'Perubahan PT'],
  ['营业执照', 'NIB'], ['虚拟办公室', 'Virtual Office'], ['实体办公室', 'Kantor Fisik'],
  ['商标注册', 'Daftar Merek'], ['进口许可', 'Izin Impor'], ['出口许可', 'Izin Ekspor'],
  ['食品许可', 'Izin Makanan'], ['药品许可', 'Izin Obat'],
  ['新办', 'Baru'], ['续签', 'Extend'], ['转签', 'Transfer'], ['加急', 'Urgent'], ['常规', 'Reguler'],
  ['办公室', 'Kantor'], ['许可证', 'Izin'], ['许可', 'Izin'],
  ['记账', 'Pembukuan'], ['报税', 'Lapor Pajak'], ['审计', 'Audit'],
  ['月度', 'Bulanan'], ['年度', 'Tahunan'], ['季度', 'Triwulan'],
  ['资质', 'Lisensi'], ['专利', 'Paten'], ['版权', 'Hak Cipta'],
  ['公司', 'PT'], ['注册', 'Pendirian'], ['注销', 'Pembubaran'], ['变更', 'Perubahan'],
  ['护照', 'Paspor'], ['身份证', 'KTP'], ['居留证', 'ITAS'], ['签证', 'Visa'],
  ['转成', '→'], ['担保', 'Sponsor'],
];

function translateToId(zh: string): string {
  if (!zh) return '';
  let s = zh;
  const sorted = [...ZH_TO_ID].sort((a, b) => b[0].length - a[0].length);
  for (const [k, v] of sorted) s = s.split(k).join(v);
  return s.replace(/\s+/g, ' ').trim();
}

const CATEGORY_OPTIONS = [
  { label: '签证', value: '签证' },
  { label: '企业服务', value: '企业服务' },
  { label: '财税服务', value: '财税服务' },
  { label: '资质办理', value: '资质办理' },
];

// 价格输入框：仅 UI 显示千分位，onChange 给到表单 / 落库的仍是纯数字
const priceInputProps = {
  precision: 0,
  style: { width: '100%' },
  formatter: (v: string | number | undefined) => {
    if (v === undefined || v === null || v === '') return '';
    return `${v}`.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  },
  parser: (v: string | undefined) => {
    if (!v) return '' as any;
    const n = v.replace(/[^\d.-]/g, '');
    return n === '' ? ('' as any) : Number(n);
  },
};

const mapCategory = (cat: string) => {
  const m: Record<string, string> = {
    '签证办理': '签证', '工商服务': '企业服务',
    '财税服务': '财税服务', '资质办理': '资质办理',
  };
  return m[cat] || cat || '';
};

// 子类下拉：随搜索表单里 category 响应式过滤，使用 Form.useWatch 订阅 category 变化
type SubOption = { label: string; value: string; category?: string };
const SubcategorySelect: React.FC<{
  options: SubOption[];
  value?: string;
  onChange?: (v: string | undefined) => void;
}> = ({ options, value, onChange }) => {
  const form = Form.useFormInstance();
  const category = Form.useWatch('category', form);
  const filtered = useMemo(() => {
    if (!category) return options;
    return options.filter((o) => mapCategory(o.category || '') === category);
  }, [category, options]);
  return (
    <Select
      allowClear
      showSearch
      placeholder={category ? `${category} 下的子类` : '选择或搜索子类'}
      options={filtered}
      value={value}
      onChange={onChange}
      filterOption={(input, option) =>
        (option?.label as string)?.toLowerCase().includes(input.toLowerCase())
      }
    />
  );
};

// 模态框版：AutoComplete，既能从已有子类选，也能直接输新值
const SubcategoryAutoComplete: React.FC<{
  options: SubOption[];
  value?: string;
  onChange?: (v: string | undefined) => void;
}> = ({ options, value, onChange }) => {
  const form = Form.useFormInstance();
  const category = Form.useWatch('category', form);
  const filtered = useMemo(() => {
    if (!category) return options;
    return options.filter((o) => mapCategory(o.category || '') === category);
  }, [category, options]);
  return (
    <AutoComplete
      allowClear
      style={{ width: '100%' }}
      placeholder={category ? `${category} 下的子类（可选已有 / 输入新建）` : '请先选择服务分类'}
      options={filtered}
      value={value}
      onChange={(v) => onChange?.(v)}
      filterOption={(input, option) =>
        (option?.label as string)?.toLowerCase().includes((input || '').toLowerCase())
      }
    />
  );
};

const Pricing: React.FC = () => {
  const intl = useIntl();
  const actionRef = useRef<ActionType>();
  const [modalOpen, setModalOpen] = useState(false);
  const [currentRow, setCurrentRow] = useState<API.Product | undefined>();
  const [importing, setImporting] = useState(false);
  const [stepsOpen, setStepsOpen] = useState(false);
  const [stepsRow, setStepsRow] = useState<any>(null);
  const [stepsDraft, setStepsDraft] = useState<{ title: string; description: string; required_docs?: string[] }[]>([]);
  const [modeOpen, setModeOpen] = useState(false);
  const [modeMap, setModeMap] = useState<Record<string, string>>({});
  const [modeLoading, setModeLoading] = useState(false);

  const [teamOpen, setTeamOpen] = useState(false);
  const [teamMap, setTeamMap] = useState<Record<string, string>>({});
  const [teamLoading, setTeamLoading] = useState(false);

  const openTeamConfig = async () => {
    setTeamOpen(true);
    setTeamLoading(true);
    try {
      const res: any = await getCategoryTeamMap();
      setTeamMap(res?.data || {});
    } catch (e: any) {
      message.error('加载失败: ' + (e?.message || e));
    } finally {
      setTeamLoading(false);
    }
  };

  const saveTeamConfig = async () => {
    try {
      const res: any = await saveCategoryTeamMap(teamMap);
      if (res?.success) {
        message.success('已保存');
        setTeamOpen(false);
      } else {
        message.error(res?.errorMessage || '保存失败');
      }
    } catch (e: any) {
      message.error(e?.message || '保存失败');
    }
  };

  const openModeConfig = async () => {
    setModeOpen(true);
    setModeLoading(true);
    try {
      const res: any = await getCategoryCollectionModes();
      setModeMap(res?.data || {});
    } catch (e: any) {
      message.error('加载失败: ' + (e?.message || e));
    } finally {
      setModeLoading(false);
    }
  };

  const saveModeConfig = async () => {
    try {
      const res: any = await saveCategoryCollectionModes(modeMap);
      if (res?.success) {
        message.success('已保存');
        setModeOpen(false);
      } else {
        message.error(res?.errorMessage || '保存失败');
      }
    } catch (e: any) {
      message.error(e?.message || '保存失败');
    }
  };

  const downloadTemplate = async () => {
    try {
      const XLSX = await import('xlsx');
      const header = [
        '', '分类', '子类', '服务项目(中)', '服务项目(印尼语)', '状态', '交付时效',
        '成本(IDR)', '渠道价(IDR)', '渠道价(CNY)', '直客价(IDR)', '直客价(CNY)',
        '', '', '', '', '', '',
        '所需资料', '交付资料', 'SLA', '提成比例',
      ];
      const example = [
        '', '签证', '旅游签', '旅游签新办', 'Visa Turis Baru', '在线', '5个工作日',
        500000, 800000, 400, 1000000, 500,
        '', '', '', '', '', '',
        '护照原件;身份证照片', 'eVisa 电子签', '5天内出签', 0.1,
      ];
      const ws = XLSX.utils.aoa_to_sheet([[], header, example]);
      const wb = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(wb, ws, '服务清单');
      XLSX.writeFile(wb, '服务导入模板.xlsx');
    } catch (e: any) {
      message.error('生成模板失败: ' + (e?.message || e));
    }
  };

  const CATEGORY_MODE_OPTIONS = [
    { label: '单套资料 (single) - 一次性交付，一套资料', value: 'single' },
    { label: '按申请人 (per_unit) - 每个数量一套资料（如签证）', value: 'per_unit' },
    { label: '按周期 (periodic) - 按月/期交付（如财税托管）', value: 'periodic' },
  ];

  // 兼容解析 delivery_steps：JSON 数组、对象数组、或多行文本格式
  const parseAnyStepsValue = (raw: any): Array<{ title: string; description: string; required_docs?: string[] }> => {
    if (!raw) return [];
    const pickDocs = (s: any): string[] => {
      const rd = s?.required_docs;
      if (Array.isArray(rd)) return rd.map((x) => String(x || '').trim()).filter(Boolean);
      return [];
    };
    // 已经是数组
    if (Array.isArray(raw)) {
      return raw
        .map((s: any) => ({ title: String(s?.title || '').trim(), description: String(s?.description || '').trim(), required_docs: pickDocs(s) }))
        .filter((s) => s.title);
    }
    if (typeof raw !== 'string') return [];
    const text = raw.trim();
    if (!text) return [];
    // 尝试 JSON
    if (text.startsWith('[')) {
      try {
        const arr = JSON.parse(text);
        if (Array.isArray(arr)) {
          return arr
            .map((s: any) => ({ title: String(s?.title || '').trim(), description: String(s?.description || '').trim(), required_docs: pickDocs(s) }))
            .filter((s) => s.title);
        }
      } catch {}
    }
    // 回退：多行文本格式（老数据 / 直接导入文本未转 JSON）
    const parsed = text
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean)
      .map((line) => {
        const cleaned = line.replace(/^\d+[.、\s]*/, '').trim();
        const pipeIdx = cleaned.indexOf('|');
        if (pipeIdx === -1) return { title: cleaned, description: '', required_docs: [] };
        return { title: cleaned.slice(0, pipeIdx).trim(), description: cleaned.slice(pipeIdx + 1).trim(), required_docs: [] };
      })
      .filter((s) => s.title);
    return parsed;
  };

  const openStepsEditor = (row: any) => {
    setStepsRow(row);
    let arr = parseAnyStepsValue(row.delivery_steps);
    if (arr.length === 0) {
      arr = [
        { title: '审核客户资料', description: '' },
        { title: '提交办理', description: '' },
        { title: '领取交付件', description: '' },
      ];
    }
    setStepsDraft(arr);
    setStepsOpen(true);
  };

  const saveSteps = async () => {
    const clean = stepsDraft
      .filter((s) => s.title.trim())
      .map((s) => ({
        title: s.title.trim(),
        description: (s.description || '').trim(),
        required_docs: Array.isArray(s.required_docs) ? s.required_docs.filter((x) => x && x.trim()) : [],
      }));
    if (clean.length === 0) {
      message.warning('至少需要一个步骤');
      return;
    }
    const res: any = await updateProductDeliverySteps({ id: stepsRow.id, delivery_steps: clean });
    if (res.success) {
      message.success('交付步骤已保存');
      setStepsOpen(false);
      actionRef.current?.reload();
    } else {
      message.error(res.errorMessage || '保存失败');
    }
  };

  // 所有子类选项 — 组件挂载时单独拉全量一次，保证下拉覆盖所有子类
  const [allProducts, setAllProducts] = useState<API.Product[]>([]);
  useEffect(() => {
    (async () => {
      try {
        const res: any = await getProducts({ current: 1, pageSize: 999 } as any);
        setAllProducts(res.data || []);
      } catch {}
    })();
  }, []);
  const subcategoryOptions = useMemo(() => {
    // 子类聚合该子类下产品的最大 sort_order，按降序排（大=前）
    const map = new Map<string, { label: string; value: string; category?: string; maxSort: number }>();
    allProducts.forEach((p) => {
      const s = (p as any).subcategory?.trim();
      if (!s) return;
      const sort = Number((p as any).sort_order) || 0;
      const exist = map.get(s);
      if (!exist) {
        map.set(s, { label: s, value: s, category: (p as any).category, maxSort: sort });
      } else if (sort > exist.maxSort) {
        exist.maxSort = sort;
      }
    });
    return Array.from(map.values()).sort((a, b) => {
      if (b.maxSort !== a.maxSort) return b.maxSort - a.maxSort;
      return a.label.localeCompare(b.label, 'zh');
    });
  }, [allProducts]);

  const columns: ProColumns<API.Product>[] = [
    { title: '编号', dataIndex: 'code', width: 80, fixed: 'left' },
    {
      title: (
        <span>
          排序{' '}
          <Tooltip title="数值越大越靠前">
            <QuestionCircleOutlined style={{ color: '#999', fontSize: 12, cursor: 'help' }} />
          </Tooltip>
        </span>
      ),
      dataIndex: 'sort_order',
      width: 88,
      search: false,
      fixed: 'left',
      sorter: (a: any, b: any) => (b.sort_order || 0) - (a.sort_order || 0),
      render: (_, record) => {
        const val = (record as any).sort_order || 0;
        return (
          <InputNumber
            size="small"
            min={0}
            max={9999}
            value={val}
            style={{ width: 72 }}
            onChange={async (v) => {
              const newVal = Number(v) || 0;
              if (newVal === val) return;
              try {
                const res: any = await saveProduct({ ...record, sort_order: newVal } as any);
                if (res?.success !== false) {
                  message.success('排序已保存');
                  actionRef.current?.reload();
                } else {
                  message.error(res?.errorMessage || '保存失败');
                }
              } catch (e: any) {
                message.error(e?.message || '保存失败');
              }
            }}
          />
        );
      },
    },
    { title: '服务项目', dataIndex: 'name_zh', ellipsis: true, width: 220, fixed: 'left' },
    { title: '印尼语(简)', dataIndex: 'name_id', ellipsis: true, width: 180, search: false },
    {
      title: '分类', dataIndex: 'category', width: 90,
      valueEnum: Object.fromEntries(CATEGORY_OPTIONS.map(o => [o.value, { text: o.label }])),
    },
    {
      title: '子类',
      dataIndex: 'subcategory',
      width: 160,
      ellipsis: true,
      renderFormItem: () => <SubcategorySelect options={subcategoryOptions} />,
    },
    { title: '交付时效', dataIndex: 'delivery_time', width: 110, ellipsis: true, search: false },
    { title: '成本(IDR)', dataIndex: 'cost_price', search: false, width: 110, render: (_, r) => fmtPrice((r as any).cost_price) },
    { title: '渠道价(IDR)', dataIndex: 'channel_price_idr', search: false, width: 120, render: (_, r) => fmtPrice((r as any).channel_price_idr) },
    { title: '渠道价(CNY)', dataIndex: 'channel_price_cny', search: false, width: 110, render: (_, r) => fmtCny((r as any).channel_price_cny) },
    { title: '直客价(IDR)', dataIndex: 'price_idr', search: false, width: 120, render: (_, r) => fmtPrice((r as any).price_idr) },
    { title: '直客价(CNY)', dataIndex: 'price_cny', search: false, width: 110, render: (_, r) => fmtCny((r as any).price_cny) },
    { title: '状态', dataIndex: 'status', width: 70,
      render: (_, record) => (
        <Tag color={record.status === 'active' ? 'green' : 'red'}>
          {record.status === 'active' ? '在线' : '停用'}
        </Tag>
      ),
      valueEnum: { active: { text: '在线', status: 'Success' }, inactive: { text: '停用', status: 'Error' } },
    },
    {
      title: '操作', valueType: 'option', width: 180, fixed: 'right',
      render: (_, record) => [
        <a key="edit" onClick={() => { setCurrentRow(record); setModalOpen(true); }}>编辑</a>,
        <a key="steps" onClick={() => openStepsEditor(record)}>交付步骤</a>,
        <Popconfirm key="del" title="确认删除？" onConfirm={async () => {
          try {
            const res: any = await deleteProduct(record.id);
            if (res?.success) {
              message.success('已删除');
              actionRef.current?.reload();
              return;
            }
            // 被引用 → 弹下架确认
            if (res?.errorCode === 'product_in_use') {
              Modal.confirm({
                title: '该产品已被业务使用',
                icon: null,
                width: 480,
                zIndex: 9999,
                okText: '下架',
                okButtonProps: { danger: true },
                cancelText: '取消',
                content: (
                  <div style={{ fontSize: 13, lineHeight: 1.7 }}>
                    <div style={{ background: '#fffbe6', border: '1px solid #ffe58f', padding: '8px 12px', borderRadius: 4, color: '#874d00', marginBottom: 12 }}>
                      被引用情况：{(res?.refs || []).join('、')}
                    </div>
                    <div>无法直接删除，避免历史商机/交付任务出错。</div>
                    <div>是否改为「<b>下架</b>」（status = archived）？下架后服务定价列表默认看不到，但历史记录仍可正常显示。</div>
                  </div>
                ),
                onOk: async () => {
                  try {
                    const r2: any = await deleteProduct({ id: record.id, archive_instead: true } as any);
                    if (r2?.success) {
                      message.success(r2.archived ? '已下架' : '已删除');
                      actionRef.current?.reload();
                    } else {
                      message.error(r2?.errorMessage || '操作失败');
                    }
                  } catch (e: any) {
                    message.error(e?.response?.data?.errorMessage || e?.message || '操作失败');
                  }
                },
              });
              return;
            }
            message.error(res?.errorMessage || '删除失败');
          } catch (e: any) {
            message.error(e?.response?.data?.errorMessage || e?.message || '删除失败');
          }
        }}>
          <a style={{ color: '#ff4d4f' }}>删除</a>
        </Popconfirm>,
      ],
    },
  ];

  // 把 xlsx 多行文本解析成 delivery_steps JSON: [{title, description}, ...]
  // 每行形如 "1审核客户资料|1-2个工作日" 或 "2交付evisa|file"
  const parseStepsText = (raw: any): string => {
    if (!raw) return '';
    const text = String(raw).trim();
    if (!text) return '';
    // 如果已经是 JSON 数组直接返回
    if (text.startsWith('[')) {
      try { JSON.parse(text); return text; } catch {}
    }
    const items = text.split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean)
      .map((line) => {
        // 去掉行首的编号 "1." "1、" "1 " 等
        const cleaned = line.replace(/^\d+[.、\s]*/, '').trim();
        const pipeIdx = cleaned.indexOf('|');
        if (pipeIdx === -1) return { title: cleaned, description: '' };
        return {
          title: cleaned.slice(0, pipeIdx).trim(),
          description: cleaned.slice(pipeIdx + 1).trim(),
        };
      })
      .filter((s) => s.title);
    return JSON.stringify(items);
  };

  const handleExcelUpload = async (file: File) => {
    setImporting(true);
    try {
      const XLSX = await import('xlsx');
      const buf = await file.arrayBuffer();
      const wb = XLSX.read(buf, { type: 'array' });
      const ws = wb.Sheets[wb.SheetNames[0]];
      const rows: any[][] = XLSX.utils.sheet_to_json(ws, { header: 1, defval: null });
      // Header row is index 1 (row 0 is blank in template); data from index 2
      let curCat = '', curSub = '';
      const products: any[] = [];
      let idx = 0;
      for (let i = 2; i < rows.length; i++) {
        const row = rows[i] || [];
        const serviceItem = row[3];
        if (!serviceItem) continue;
        const cat = row[1] || curCat; if (row[1]) curCat = row[1];
        const sub = row[2] || curSub; if (row[2]) curSub = row[2];
        const nameZh = String(serviceItem).trim();
        const nameIdExcel = (row[4] ? String(row[4]).trim() : '');
        const nameId = nameIdExcel || translateToId(nameZh);
        idx += 1;
        const code = `ID${String(idx).padStart(3, '0')}`;
        const num = (v: any) => { const n = parseFloat(v); return isFinite(n) ? n : 0; };
        // 列映射（新版 xlsx）：
        //  row[18]=所需资料, row[19]=交付步骤, row[20]=交付资料, row[21]=是否有执行绩效（是/否）
        const hasExecRaw = row[21] ? String(row[21]).trim() : '是';
        const hasExec = !(hasExecRaw === '否' || hasExecRaw.toLowerCase() === 'no' || hasExecRaw === 'false' || hasExecRaw === '0');
        products.push({
          code, name_zh: nameZh, name_en: '', name_id: nameId,
          category: mapCategory(cat), type: sub, subcategory: sub,
          status: (row[5] || '在线') === '在线' ? 'active' : 'inactive',
          delivery_time: row[6] || '',
          cost_price: num(row[7]),
          channel_price_idr: num(row[8]),
          channel_price_cny: num(row[9]),
          price_idr: num(row[10]),
          price_cny: num(row[11]),
          required_documents: row[18] || '',
          delivery_steps: parseStepsText(row[19]),
          delivery_documents: row[20] || '',
          has_executor_commission: hasExec ? 1 : 0,
          description: '',
        });
      }
      if (!products.length) {
        message.error('Excel 未识别到产品行');
        return false;
      }
      const res: any = await importProducts({ products, clear: true });
      if (res?.success) {
        message.success(`已导入 ${res.imported} 个产品`);
        actionRef.current?.reload();
      } else {
        message.error(res?.errorMessage || '导入失败');
      }
    } catch (e: any) {
      message.error('解析 Excel 失败: ' + (e?.message || e));
    } finally {
      setImporting(false);
    }
    return false; // prevent auto-upload
  };

  // 印尼语(简) 列：印尼语界面保持在服务项目后面（方便对照），中文/英文界面挪到状态列后面
  const orderedColumns = (() => {
    if (intl.locale === 'id-ID') return columns;
    const idIdx = columns.findIndex((c: any) => c.dataIndex === 'name_id');
    if (idIdx < 0) return columns;
    const arr = [...columns];
    const [idCol] = arr.splice(idIdx, 1);
    const statusIdx = arr.findIndex((c: any) => c.dataIndex === 'status');
    if (statusIdx < 0) { arr.push(idCol); return arr; }
    arr.splice(statusIdx + 1, 0, idCol);
    return arr;
  })();

  return (
    <>
      <ProTable<API.Product>
        headerTitle={intl.formatMessage({ id: 'menu.pricing' })}
        actionRef={actionRef}
        rowKey="id"
        columns={orderedColumns}
        scroll={{ x: 1600, y: 'calc(100vh - 360px)' }}
        search={{ labelWidth: 80, defaultCollapsed: false, span: 6 }}
        request={async (params) => {
          const res = await getProducts(params);
          return { data: res.data, total: res.total, success: res.success };
        }}
        pagination={{ defaultPageSize: 20 }}
        toolBarRender={() => [
          <Space key="ops">
            <Button icon={<SettingOutlined />} onClick={openModeConfig}>{intl.formatMessage({ id: 'pricing.collectionMode' })}</Button>
            <Button icon={<SettingOutlined />} onClick={openTeamConfig}>分类归属团队</Button>
            <Popconfirm
              title="重编产品编号（跳过含 4 的序号）"
              description="先 dry-run 看改哪些，再确认执行。不会改 products.id（外键不受影响）。"
              okText="dry-run"
              cancelText="直接执行"
              onConfirm={async () => {
                const r: any = await renumberProductCodes(true);
                if (r?.success) {
                  Modal.confirm({
                    title: `预览：将改 ${r.changed} 条编号`,
                    width: 520,
                    content: (
                      <div style={{ maxHeight: 360, overflow: 'auto', fontSize: 12 }}>
                        {r.changes.slice(0, 50).map((c: any) => (
                          <div key={c.id}>
                            <Tag color="red">{c.old || '空'}</Tag> → <Tag color="green">{c.new}</Tag> {c.name}
                          </div>
                        ))}
                        {r.changes.length > 50 ? <div style={{ color: '#888' }}>（还有 {r.changes.length - 50} 条未显示）</div> : null}
                      </div>
                    ),
                    okText: '确认执行',
                    onOk: async () => {
                      const r2: any = await renumberProductCodes(false);
                      if (r2?.success) {
                        message.success(`已重编 ${r2.changed} 条`);
                        actionRef.current?.reload();
                      } else {
                        message.error(r2?.errorMessage || '执行失败');
                      }
                    },
                  });
                }
              }}
              onCancel={async () => {
                const r: any = await renumberProductCodes(false);
                if (r?.success) { message.success(`已重编 ${r.changed} 条`); actionRef.current?.reload(); }
                else message.error(r?.errorMessage || '执行失败');
              }}
            >
              <Button danger>规范编号（避讳 4）</Button>
            </Popconfirm>
            <Button type="primary" icon={<PlusOutlined />}
              onClick={() => { setCurrentRow(undefined); setModalOpen(true); }}>
              新增
            </Button>
          </Space>,
        ]}
      />
      <ModalForm
        title={currentRow ? '编辑服务' : '新增服务'}
        open={modalOpen}
        onOpenChange={setModalOpen}
        initialValues={currentRow}
        modalProps={{ destroyOnClose: true, width: 760, styles: { body: { paddingTop: 24 } } }}
        grid={true}
        rowProps={{ gutter: [24, 16] }}
        colProps={{ span: 12 }}
        onFinish={async (values) => {
          if (!values.name_id && values.name_zh) values.name_id = translateToId(values.name_zh);
          // 把 currentRow 现有值打底（sort_order、has_executor_commission 等非 modal 字段不应被重置为默认值）
          const merged = { ...(currentRow || {}), ...values, id: currentRow?.id };
          await saveProduct(merged);
          message.success('保存成功');
          setModalOpen(false);
          actionRef.current?.reload();
          return true;
        }}
      >
        <ProFormText
          name="code"
          label="编号"
          placeholder="留空系统自动分配（避讳含 4 的序号）"
          tooltip="不填则自动给下一个不含 4 的 IDNNN；填写的话不能含数字 4"
          rules={[
            { pattern: /^[^4]*$/, message: '编号不能含数字 4（业务避讳），可留空让系统自动分配' },
          ]}
        />
        <ProFormSelect name="status" label="状态" initialValue="active" options={[
          { label: '在线', value: 'active' }, { label: '停用', value: 'inactive' },
        ]} />
        <ProFormText name="name_zh" label="服务项目" rules={[{ required: true }]} colProps={{ span: 24 }} />
        <ProFormText name="name_id" label="印尼语(简)" colProps={{ span: 24 }}
          extra="留空将根据中文名自动翻译" />
        <ProFormSelect name="category" label="服务分类" rules={[{ required: true }]} options={CATEGORY_OPTIONS} />
        <Col span={12}>
          <Form.Item name="subcategory" label="服务子类">
            <SubcategoryAutoComplete options={subcategoryOptions} />
          </Form.Item>
        </Col>
        <ProFormText name="delivery_time" label="交付时效" placeholder="例：1个工作日 / 3-5 days" />
        <ProFormDigit name="cost_price" label="成本价(IDR)" fieldProps={priceInputProps} />
        <ProFormDigit name="channel_price_idr" label="渠道价(IDR)" fieldProps={priceInputProps} />
        <ProFormDigit name="channel_price_cny" label="渠道价(CNY)" fieldProps={priceInputProps} />
        <ProFormDigit name="price_idr" label="直客价(IDR)" fieldProps={priceInputProps} />
        <ProFormDigit name="price_cny" label="直客价(CNY)" fieldProps={priceInputProps} />
        <ProFormSelect
          name="has_executor_commission"
          label="是否计提执行绩效"
          options={[
            { label: '是（默认）', value: 1 },
            { label: '否（代缴等无利润服务）', value: 0 },
          ]}
          fieldProps={{ defaultValue: 1 }}
          tooltip="为否时，该产品对应的交付任务完成后不会分配执行绩效提成"
        />
        <ProFormDependency name={['category']}>
          {({ category }) => (category === '财税服务') ? (
            <>
              <ProFormSelect
                colProps={{ span: 8 }}
                name="period_unit"
                label="周期单位"
                tooltip="财税类专用：决定报价时服务周期的最小单位"
                options={[
                  { label: '月度', value: 'month' },
                  { label: '季度', value: 'quarter' },
                  { label: '年度', value: 'year' },
                ]}
                fieldProps={{ allowClear: true }}
              />
              <ProFormSelect
                colProps={{ span: 8 }}
                name="allow_backfill"
                label="允许补报"
                tooltip="是否允许销售在报价时选历史期作为开始时间。LKPM 选 否，其他选 是"
                options={[
                  { label: '是', value: 1 },
                  { label: '否（只能本期）', value: 0 },
                ]}
                initialValue={1}
              />
              <ProFormText
                colProps={{ span: 8 }}
                name="period_window_hint"
                label="提交窗口提示"
                tooltip="展示给销售和中台看，例如「每季度首月 1-10 日」"
                placeholder="如：每季度首月 1-10 日"
              />
            </>
          ) : null}
        </ProFormDependency>
        <ProFormSelect
          colProps={{ span: 24 }}
          name="document_schema_code"
          label="结构化文档 Schema"
          tooltip="选择后，办理资料和客户门户会用对应的多步表单代替下方的简易资料列表。仅 PT 公司注册等特定服务用得到。"
          options={[
            { label: '不启用（用下方简易资料列表）', value: '' },
            { label: 'pt_company_v1（PT PMA / PMDN 公司注册）', value: 'pt_company_v1' },
            { label: 'kbli_activation_v1（KBLI 激活：OSS 账号 + KBLI 列表）', value: 'kbli_activation_v1' },
            { label: 'change_company_v1（公司变更：KBLI / 股东 / 股本 / 地址 等）', value: 'change_company_v1' },
          ]}
          fieldProps={{ allowClear: true }}
        />
        <ProFormTextArea
          colProps={{ span: 24 }}
          name="required_documents"
          label="所需资料（客户需提交，启用 Schema 后此字段被忽略）"
          placeholder={`每行一条，格式：名称|类型（type = picture / file / text）
如：
护照首页照片|picture
酒店地址|text`}
          fieldProps={{ autoSize: { minRows: 3, maxRows: 8 } }}
        />
        <ProFormTextArea
          colProps={{ span: 24 }}
          name="delivery_documents"
          label="交付资料（办理完成后交付给客户）"
          placeholder={`每行一条，格式：名称|类型
如：
evisa|file
itk|file`}
          fieldProps={{ autoSize: { minRows: 2, maxRows: 6 } }}
        />
        {currentRow ? (
          <div style={{ gridColumn: '1 / -1', marginBottom: 16 }}>
            <div style={{ fontSize: 14, marginBottom: 6 }}>
              当前交付步骤（只读预览）
            </div>
            <div
              style={{
                padding: '8px 12px',
                background: '#fafafa',
                border: '1px dashed #d9d9d9',
                borderRadius: 4,
                fontSize: 13,
                maxHeight: 180,
                overflow: 'auto',
              }}
            >
              {(() => {
                const raw = (currentRow as any)?.delivery_steps;
                const steps = parseAnyStepsValue(raw);
                if (steps.length === 0) {
                  return <Text type="secondary">未配置步骤</Text>;
                }
                return (
                  <ol style={{ margin: 0, paddingLeft: 20 }}>
                    {steps.map((s, i) => (
                      <li key={i} style={{ marginBottom: 4 }}>
                        <Text strong>{s.title}</Text>
                        {s.description ? (
                          <Text type="secondary" style={{ marginLeft: 8 }}>· {s.description}</Text>
                        ) : null}
                      </li>
                    ))}
                  </ol>
                );
              })()}
            </div>
            <Text type="secondary" style={{ fontSize: 12 }}>
              要编辑步骤：关闭此弹窗，在列表行点「交付步骤」按钮。
            </Text>
          </div>
        ) : null}
        <ProFormTextArea colProps={{ span: 24 }} name="description" label="备注" />
      </ModalForm>

      <Modal
        title={stepsRow ? `交付步骤 - ${stepsRow.name_zh}` : '交付步骤'}
        open={stepsOpen}
        onCancel={() => setStepsOpen(false)}
        onOk={saveSteps}
        okText="保存步骤"
        width={680}
        destroyOnClose
      >
        <div style={{ color: '#666', marginBottom: 12, fontSize: 13 }}>
          <OrderedListOutlined /> 配置该服务的交付执行步骤。交付执行人员将按顺序完成每个步骤。
        </div>
        <Divider style={{ margin: '8px 0' }} />
        {stepsDraft.map((s, idx) => (
          <div
            key={idx}
            style={{
              padding: 10,
              background: '#fafafa',
              border: '1px solid #f0f0f0',
              borderRadius: 6,
              marginBottom: 10,
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 6 }}>
              <span
                style={{
                  flex: '0 0 28px',
                  width: 28,
                  height: 28,
                  borderRadius: '50%',
                  background: '#1677ff',
                  color: '#fff',
                  fontSize: 13,
                  fontWeight: 600,
                  display: 'inline-flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                }}
              >
                {idx + 1}
              </span>
              <Input
                value={s.title}
                placeholder="步骤标题（如：审核客户资料）"
                onChange={(e) => {
                  const n = [...stepsDraft];
                  n[idx] = { ...n[idx], title: e.target.value };
                  setStepsDraft(n);
                }}
              />
              <Space.Compact>
                <Button
                  size="small"
                  icon={<ArrowUpOutlined />}
                  disabled={idx === 0}
                  onClick={() => {
                    const n = [...stepsDraft];
                    [n[idx - 1], n[idx]] = [n[idx], n[idx - 1]];
                    setStepsDraft(n);
                  }}
                />
                <Button
                  size="small"
                  icon={<ArrowDownOutlined />}
                  disabled={idx === stepsDraft.length - 1}
                  onClick={() => {
                    const n = [...stepsDraft];
                    [n[idx + 1], n[idx]] = [n[idx], n[idx + 1]];
                    setStepsDraft(n);
                  }}
                />
                <Button
                  size="small"
                  danger
                  icon={<DeleteOutlined />}
                  onClick={() => setStepsDraft(stepsDraft.filter((_, i) => i !== idx))}
                />
              </Space.Compact>
            </div>
            <Input.TextArea
              rows={2}
              value={s.description}
              placeholder="步骤说明（选填）"
              onChange={(e) => {
                const n = [...stepsDraft];
                n[idx] = { ...n[idx], description: e.target.value };
                setStepsDraft(n);
              }}
            />
            {(() => {
              // 从当前编辑产品的 delivery_documents 拆分出可选的交付件名称
              const docsRaw: string = String((stepsRow as any)?.delivery_documents || '');
              const docOptions = docsRaw
                .split(/\r?\n|,|，/)
                .map((x) => x.trim())
                .filter(Boolean)
                .map((x) => ({ label: x, value: x }));
              return (
                <div style={{ marginTop: 8 }}>
                  <div style={{ fontSize: 12, color: '#999', marginBottom: 4 }}>
                    本步骤完成时需产出的交付件（留空则不强制）
                  </div>
                  <Select
                    mode="multiple"
                    allowClear
                    value={s.required_docs || []}
                    placeholder={docOptions.length ? '选择需要上传的交付件' : '该服务未配置交付件清单'}
                    options={docOptions}
                    style={{ width: '100%' }}
                    onChange={(v) => {
                      const n = [...stepsDraft];
                      n[idx] = { ...n[idx], required_docs: v };
                      setStepsDraft(n);
                    }}
                  />
                </div>
              );
            })()}
          </div>
        ))}
        <Button
          type="dashed"
          block
          icon={<PlusOutlined />}
          onClick={() => setStepsDraft([...stepsDraft, { title: '', description: '' }])}
        >
          添加步骤
        </Button>
      </Modal>

      <Modal
        title="分类资料采集模式配置"
        open={modeOpen}
        onCancel={() => setModeOpen(false)}
        onOk={saveModeConfig}
        okText="保存"
        confirmLoading={modeLoading}
        width={640}
        destroyOnClose
      >
        <div style={{ color: '#666', marginBottom: 12, fontSize: 13 }}>
          <SettingOutlined /> 根据服务分类设置资料采集模式。商机报价与交付时，将按该模式收集资料和执行交付。
        </div>
        <Divider style={{ margin: '8px 0' }} />
        {CATEGORY_OPTIONS.map((cat) => (
          <div
            key={cat.value}
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: 12,
              padding: 10,
              background: '#fafafa',
              border: '1px solid #f0f0f0',
              borderRadius: 6,
              marginBottom: 10,
            }}
          >
            <div style={{ width: 100, fontWeight: 500 }}>{cat.label}</div>
            <Select
              style={{ flex: 1 }}
              value={modeMap[cat.value] || 'single'}
              onChange={(v) => setModeMap({ ...modeMap, [cat.value]: v })}
              options={CATEGORY_MODE_OPTIONS}
            />
          </div>
        ))}
      </Modal>

      <Modal
        title="分类归属团队配置"
        open={teamOpen}
        onCancel={() => setTeamOpen(false)}
        onOk={saveTeamConfig}
        okText="保存"
        confirmLoading={teamLoading}
        width={640}
        destroyOnClose
      >
        <div style={{ color: '#666', marginBottom: 12, fontSize: 13 }}>
          <SettingOutlined /> 设置每个服务分类对应的执行团队。商机启动交付时，新建的任务会自动按此分配团队。
        </div>
        <Divider style={{ margin: '8px 0' }} />
        {CATEGORY_OPTIONS.map((cat) => (
          <div
            key={cat.value}
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: 12,
              padding: 10,
              background: '#fafafa',
              border: '1px solid #f0f0f0',
              borderRadius: 6,
              marginBottom: 10,
            }}
          >
            <div style={{ width: 100, fontWeight: 500 }}>{cat.label}</div>
            <Select
              style={{ flex: 1 }}
              value={teamMap[cat.value] || 'legal_team'}
              onChange={(v) => setTeamMap({ ...teamMap, [cat.value]: v })}
              options={[
                { label: '签证组 (visa_team)', value: 'visa_team' },
                { label: '法务组 (legal_team)', value: 'legal_team' },
                { label: '财税组 (tax_team)', value: 'tax_team' },
                { label: '内部财务组 (finance_team)', value: 'finance_team' },
                { label: '中台 (dispatcher)', value: 'dispatcher' },
              ]}
            />
          </div>
        ))}
      </Modal>
    </>
  );
};

export default Pricing;
