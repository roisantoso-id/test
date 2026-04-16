import { getProducts, saveProduct, importProducts, deleteProduct, updateProductDeliverySteps, getCategoryCollectionModes, saveCategoryCollectionModes, getProductVendors, getVendors, linkProductVendor, unlinkProductVendor } from '@/services/api';
import type { ActionType, ProColumns } from '@ant-design/pro-components';
import { ProTable, ModalForm, ProFormText, ProFormSelect, ProFormDigit, ProFormTextArea } from '@ant-design/pro-components';
import { useIntl, useModel } from '@umijs/max';
import { Button, message, Tag, Popconfirm, Upload, Space, Modal, Input, Divider, Select, InputNumber, Empty } from 'antd';
import { PlusOutlined, DownloadOutlined, UploadOutlined, OrderedListOutlined, DeleteOutlined, ArrowUpOutlined, ArrowDownOutlined, SettingOutlined, ShopOutlined } from '@ant-design/icons';
import React, { useRef, useState } from 'react';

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

const mapCategory = (cat: string) => {
  const m: Record<string, string> = {
    '签证办理': '签证', '工商服务': '企业服务',
    '财税服务': '财税服务', '资质办理': '资质办理',
  };
  return m[cat] || cat || '';
};

const Pricing: React.FC = () => {
  const intl = useIntl();
  const actionRef = useRef<ActionType>();
  const { initialState } = useModel('@@initialState');
  const currentUser = (initialState as any)?.currentUser;
  const canManageVendors =
    currentUser?.role === 'admin' || currentUser?.role === 'finance_team';
  const [modalOpen, setModalOpen] = useState(false);
  const [currentRow, setCurrentRow] = useState<API.Product | undefined>();
  const [importing, setImporting] = useState(false);
  const [stepsOpen, setStepsOpen] = useState(false);
  const [stepsRow, setStepsRow] = useState<any>(null);
  const [stepsDraft, setStepsDraft] = useState<{ title: string; description: string }[]>([]);
  const [modeOpen, setModeOpen] = useState(false);
  const [modeMap, setModeMap] = useState<Record<string, string>>({});
  const [modeLoading, setModeLoading] = useState(false);

  // 供应商关联
  const [vendorOpen, setVendorOpen] = useState(false);
  const [vendorRow, setVendorRow] = useState<any>(null);
  const [vendorLoading, setVendorLoading] = useState(false);
  const [linkedVendors, setLinkedVendors] = useState<any[]>([]);
  const [vendorOptions, setVendorOptions] = useState<any[]>([]);
  const [addVendorId, setAddVendorId] = useState<number | undefined>();
  const [addDefaultCost, setAddDefaultCost] = useState<number | undefined>();
  const [addNotes, setAddNotes] = useState<string>('');

  const openVendorPanel = async (row: any) => {
    setVendorRow(row);
    setVendorOpen(true);
    setVendorLoading(true);
    setAddVendorId(undefined);
    setAddDefaultCost(row.cost_price || undefined);
    setAddNotes('');
    try {
      const [linkedRes, allRes]: any = await Promise.all([
        getProductVendors(row.id),
        getVendors({ status: 'active' }),
      ]);
      setLinkedVendors(linkedRes.data || []);
      setVendorOptions(allRes.data || []);
    } catch {
      setLinkedVendors([]);
      setVendorOptions([]);
    } finally {
      setVendorLoading(false);
    }
  };

  const reloadLinkedVendors = async () => {
    if (!vendorRow) return;
    const res: any = await getProductVendors(vendorRow.id);
    setLinkedVendors(res.data || []);
  };

  const handleAddVendor = async () => {
    if (!addVendorId) {
      message.warning('请选择供应商');
      return;
    }
    const res: any = await linkProductVendor({
      product_id: vendorRow.id,
      vendor_id: addVendorId,
      default_cost: Number(addDefaultCost) || 0,
      notes: addNotes,
    });
    if (res.success) {
      message.success(res.updated ? '已更新' : '已添加');
      setAddVendorId(undefined);
      setAddDefaultCost(vendorRow.cost_price || undefined);
      setAddNotes('');
      reloadLinkedVendors();
    } else {
      message.error(res.errorMessage || '操作失败');
    }
  };

  const handleUnlinkVendor = (pvId: number) => {
    Modal.confirm({
      title: '解除该供应商与服务的关联？',
      onOk: async () => {
        const res: any = await unlinkProductVendor(pvId);
        if (res.success) {
          message.success('已解除');
          reloadLinkedVendors();
        } else {
          message.error(res.errorMessage || '解除失败');
        }
      },
    });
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

  const openStepsEditor = (row: any) => {
    setStepsRow(row);
    let arr: any[] = [];
    try {
      const raw = row.delivery_steps;
      if (typeof raw === 'string' && raw.trim()) arr = JSON.parse(raw);
      else if (Array.isArray(raw)) arr = raw;
    } catch {}
    if (!Array.isArray(arr) || arr.length === 0) {
      arr = [
        { title: '审核客户资料', description: '' },
        { title: '提交办理', description: '' },
        { title: '领取交付件', description: '' },
      ];
    }
    setStepsDraft(arr.map((s: any) => ({ title: s.title || '', description: s.description || '' })));
    setStepsOpen(true);
  };

  const saveSteps = async () => {
    const clean = stepsDraft.filter((s) => s.title.trim());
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

  const columns: ProColumns<API.Product>[] = [
    { title: '编号', dataIndex: 'code', width: 80, fixed: 'left' },
    { title: '服务项目', dataIndex: 'name_zh', ellipsis: true, width: 220, fixed: 'left' },
    { title: '印尼语(简)', dataIndex: 'name_id', ellipsis: true, width: 180, search: false },
    { title: '分类', dataIndex: 'category', width: 90,
      valueEnum: Object.fromEntries(CATEGORY_OPTIONS.map(o => [o.value, { text: o.label }])) },
    { title: '子类', dataIndex: 'subcategory', width: 160, ellipsis: true, search: false },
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
      title: '操作', valueType: 'option', width: 240, fixed: 'right',
      render: (_, record) => [
        <a key="edit" onClick={() => { setCurrentRow(record); setModalOpen(true); }}>编辑</a>,
        <a key="steps" onClick={() => openStepsEditor(record)}>交付步骤</a>,
        canManageVendors ? (
          <a key="vendors" onClick={() => openVendorPanel(record)}>
            <ShopOutlined /> 供应商
          </a>
        ) : null,
        <Popconfirm key="del" title="确认删除？" onConfirm={async () => {
          await deleteProduct(record.id);
          message.success('已删除');
          actionRef.current?.reload();
        }}>
          <a style={{ color: '#ff4d4f' }}>删除</a>
        </Popconfirm>,
      ].filter(Boolean) as React.ReactNode[],
    },
  ];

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
          delivery_documents: row[19] || '',
          sla: row[20] || '',
          commission_rate: num(row[21]),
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

  return (
    <>
      <ProTable<API.Product>
        headerTitle={intl.formatMessage({ id: 'menu.pricing' })}
        actionRef={actionRef}
        rowKey="id"
        columns={columns}
        scroll={{ x: 1600 }}
        request={async (params) => {
          const res = await getProducts(params);
          return { data: res.data, total: res.total, success: res.success };
        }}
        pagination={{ defaultPageSize: 20 }}
        toolBarRender={() => [
          <Space key="ops">
            <Button icon={<SettingOutlined />} onClick={openModeConfig}>{intl.formatMessage({ id: 'pricing.collectionMode' })}</Button>
            <Button icon={<DownloadOutlined />} onClick={downloadTemplate}>{intl.formatMessage({ id: 'pricing.downloadTemplate' })}</Button>
            <Upload accept=".xlsx,.xls" showUploadList={false} beforeUpload={handleExcelUpload}>
              <Button icon={<UploadOutlined />} loading={importing}>Excel 导入</Button>
            </Upload>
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
          await saveProduct({ ...values, id: currentRow?.id });
          message.success('保存成功');
          setModalOpen(false);
          actionRef.current?.reload();
          return true;
        }}
      >
        <ProFormText name="code" label="编号" rules={[{ required: true }]} placeholder="如 ID001" />
        <ProFormSelect name="status" label="状态" initialValue="active" options={[
          { label: '在线', value: 'active' }, { label: '停用', value: 'inactive' },
        ]} />
        <ProFormText name="name_zh" label="服务项目" rules={[{ required: true }]} colProps={{ span: 24 }} />
        <ProFormText name="name_id" label="印尼语(简)" colProps={{ span: 24 }}
          extra="留空将根据中文名自动翻译" />
        <ProFormSelect name="category" label="服务分类" rules={[{ required: true }]} options={CATEGORY_OPTIONS} />
        <ProFormText name="subcategory" label="服务子类" />
        <ProFormText name="delivery_time" label="直客交付时效" />
        <ProFormText name="channel_delivery_time" label="渠道交付时效" />
        <ProFormText name="sla" label="SLA" />
        <ProFormDigit name="cost_price" label="成本价(IDR)" fieldProps={{ precision: 0 }} />
        <ProFormDigit name="channel_price_idr" label="渠道价(IDR)" fieldProps={{ precision: 0 }} />
        <ProFormDigit name="channel_price_cny" label="渠道价(CNY)" fieldProps={{ precision: 0 }} />
        <ProFormDigit name="price_idr" label="直客价(IDR)" fieldProps={{ precision: 0 }} />
        <ProFormDigit name="price_cny" label="直客价(CNY)" fieldProps={{ precision: 0 }} />
        <ProFormDigit name="commission_rate" label="提成比例" fieldProps={{ precision: 4, step: 0.01 }} />
        <ProFormTextArea colProps={{ span: 24 }} name="required_documents" label="所需资料" />
        <ProFormTextArea colProps={{ span: 24 }} name="delivery_documents" label="交付资料" />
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
        title={vendorRow ? `关联供应商 - ${vendorRow.name_zh}` : '关联供应商'}
        open={vendorOpen}
        onCancel={() => setVendorOpen(false)}
        footer={null}
        width={720}
        destroyOnClose
      >
        <div style={{ color: '#666', marginBottom: 12, fontSize: 13 }}>
          <ShopOutlined /> 为该服务关联可选的供应商，并维护默认成本。任务完成时将以此作为成本记账的候选列表。
        </div>
        <Divider style={{ margin: '8px 0' }} />
        <div style={{ fontWeight: 500, marginBottom: 8 }}>已关联供应商</div>
        {vendorLoading ? (
          <div style={{ color: '#999' }}>加载中…</div>
        ) : linkedVendors.length === 0 ? (
          <Empty description="暂未关联任何供应商" image={Empty.PRESENTED_IMAGE_SIMPLE} />
        ) : (
          <div style={{ marginBottom: 12 }}>
            {linkedVendors.map((pv: any) => (
              <div
                key={pv.id}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: 8,
                  padding: 10,
                  background: '#fafafa',
                  border: '1px solid #f0f0f0',
                  borderRadius: 6,
                  marginBottom: 8,
                }}
              >
                <div style={{ flex: 1 }}>
                  <div style={{ fontWeight: 500 }}>
                    {pv.vendor_name}{' '}
                    <Tag color="blue">{pv.vendor_currency}</Tag>
                    {pv.vendor_status === 'inactive' ? <Tag>已停用</Tag> : null}
                  </div>
                  {pv.notes ? (
                    <div style={{ fontSize: 12, color: '#888' }}>{pv.notes}</div>
                  ) : null}
                </div>
                <div style={{ color: '#fa8c16', fontWeight: 500, minWidth: 120, textAlign: 'right' }}>
                  默认成本：{Number(pv.default_cost || 0).toLocaleString()}
                </div>
                <Button
                  type="text"
                  danger
                  size="small"
                  icon={<DeleteOutlined />}
                  onClick={() => handleUnlinkVendor(pv.id)}
                />
              </div>
            ))}
          </div>
        )}

        <Divider style={{ margin: '12px 0' }} />
        <div style={{ fontWeight: 500, marginBottom: 8 }}>添加 / 更新</div>
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: '1fr 160px',
            gap: 8,
            marginBottom: 8,
          }}
        >
          <Select
            showSearch
            placeholder="选择供应商"
            value={addVendorId}
            onChange={(v) => setAddVendorId(v)}
            filterOption={(input, option) =>
              (option?.label as string).toLowerCase().includes(input.toLowerCase())
            }
            options={vendorOptions.map((v: any) => ({
              value: v.id,
              label: `${v.name} (${v.currency})`,
            }))}
          />
          <InputNumber
            value={addDefaultCost as number | undefined}
            onChange={(v) => setAddDefaultCost(v as number)}
            placeholder="默认成本"
            style={{ width: '100%' }}
            min={0}
          />
        </div>
        <Input
          placeholder="备注（选填）"
          value={addNotes}
          onChange={(e) => setAddNotes(e.target.value)}
          style={{ marginBottom: 8 }}
        />
        <Button type="primary" onClick={handleAddVendor} icon={<PlusOutlined />}>
          保存关联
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
    </>
  );
};

export default Pricing;
