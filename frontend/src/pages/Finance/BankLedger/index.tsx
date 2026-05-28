import React, { useEffect, useMemo, useState } from 'react';
import {
  Card, Tabs, Tag, Table, Button, Space, message, Modal, Form, Input, InputNumber,
  DatePicker, Upload, Select, Popconfirm, Typography, Tooltip, Checkbox, Empty, Alert,
} from 'antd';
import {
  PlusOutlined, UploadOutlined, ReloadOutlined, DeleteOutlined, BankOutlined, RobotOutlined,
} from '@ant-design/icons';
import { useIntl } from '@umijs/max';
import dayjs from 'dayjs';
import {
  getPaymentAccounts, getBankTransactions, createBankTransaction,
  deleteBankTransaction, confirmBankImport, syncWecomBills,
} from '@/services/api';
import { WechatOutlined } from '@ant-design/icons';
import { API_BASE_URL } from '@/services/config';
import { getSystemSettings, saveSystemSettings } from '@/services/api';
import { SettingOutlined } from '@ant-design/icons';

const { Text } = Typography;
const { RangePicker } = DatePicker;

interface Account {
  id: number;
  type: string;
  company_name: string;
  bank_name: string;
  account_number: string;
  account_name: string;
}

interface Txn {
  id: number;
  account_id: number;
  txn_date: string;
  amount: number;
  currency: string;
  counterparty: string;
  reference: string;
  bank_ref: string;
  source: string;
  notes: string;
  imported_by_name: string;
  created_at: string;
}

// type → 银行代码（用于 AI 解析 prompt 选择）。其余类型先不做 AI 解析。
const typeBankCode: Record<string, { code: string; label: string; currency: 'CNY' | 'IDR' }> = {
  rmb_public: { code: 'icbc', label: '工商银行 / 招商银行（人民币对公）', currency: 'CNY' },
  idr_public: { code: 'bca', label: 'BCA（印尼盾对公）', currency: 'IDR' },
};

const currencySym = (c: string) => (c === 'CNY' ? '¥' : c === 'IDR' ? 'Rp' : c);

const sourceLabel = (s: string) => {
  const m: Record<string, { label: string; color: string }> = {
    manual: { label: '手动', color: 'default' },
    import_bca: { label: 'BCA 导入', color: 'orange' },
    import_icbc: { label: '工行导入', color: 'red' },
    import_cmb: { label: '招行导入', color: 'red' },
    wecom_api: { label: '企微同步', color: 'green' },
    ai_parse: { label: 'AI 识别', color: 'blue' },
  };
  return m[s] || { label: s, color: 'default' };
};

const BankLedger: React.FC = () => {
  const intl = useIntl();
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [activeAccountId, setActiveAccountId] = useState<number>(0);
  const [txns, setTxns] = useState<Txn[]>([]);
  const [loading, setLoading] = useState(false);
  const [dateRange, setDateRange] = useState<[any, any] | null>(null);

  const activeAccount = useMemo(
    () => accounts.find((a) => a.id === activeAccountId),
    [accounts, activeAccountId],
  );

  // 加载收款账户作为 tabs
  const loadAccounts = async () => {
    try {
      const res: any = await getPaymentAccounts({ status: 'active' });
      const list: Account[] = res.data || [];
      setAccounts(list);
      if (list.length > 0 && !activeAccountId) {
        setActiveAccountId(list[0].id);
      }
    } catch (e: any) {
      message.error('加载收款账户失败：' + (e?.message || ''));
    }
  };

  const loadTxns = async () => {
    if (!activeAccountId) return;
    setLoading(true);
    try {
      const params: any = { account_id: activeAccountId };
      if (dateRange && dateRange[0] && dateRange[1]) {
        params.start = dayjs(dateRange[0]).format('YYYY-MM-DD');
        params.end = dayjs(dateRange[1]).format('YYYY-MM-DD');
      }
      const res: any = await getBankTransactions(params);
      setTxns(res.data || []);
    } catch (e: any) {
      message.error('加载流水失败：' + (e?.message || ''));
    }
    setLoading(false);
  };

  useEffect(() => { loadAccounts(); }, []);
  useEffect(() => { loadTxns(); /* eslint-disable-next-line */ }, [activeAccountId, dateRange]);

  // 手动新增
  const [addOpen, setAddOpen] = useState(false);
  const [addForm] = Form.useForm();
  const handleAdd = async () => {
    try {
      const v = await addForm.validateFields();
      const res: any = await createBankTransaction({
        account_id: activeAccountId,
        txn_date: dayjs(v.txn_date).format('YYYY-MM-DD HH:mm:ss'),
        amount: Number(v.amount),
        currency: v.currency,
        counterparty: v.counterparty || '',
        reference: v.reference || '',
        bank_ref: v.bank_ref || '',
        notes: v.notes || '',
      });
      if (res.success) {
        message.success('已添加');
        setAddOpen(false);
        addForm.resetFields();
        loadTxns();
      } else {
        message.error(res.errorMessage || '保存失败');
      }
    } catch (e: any) {
      if (e?.errorFields) return;
      message.error(e?.message || '保存失败');
    }
  };

  // 企微同步时间范围 Modal
  const [syncRangeOpen, setSyncRangeOpen] = useState(false);
  const [syncRange, setSyncRange] = useState<[any, any] | null>([dayjs().subtract(30, 'day'), dayjs()]);
  const [syncing, setSyncing] = useState(false);
  const runWecomSync = async () => {
    if (!syncRange || !syncRange[0] || !syncRange[1]) { message.warning('请选时间范围'); return; }
    setSyncing(true);
    try {
      const r: any = await syncWecomBills({
        begin: dayjs(syncRange[0]).format('YYYY-MM-DD'),
        end: dayjs(syncRange[1]).format('YYYY-MM-DD'),
      });
      if (r.success) {
        const d = r.data || {};
        const reasons = d.skip_reasons ? Object.entries(d.skip_reasons).map(([k, v]) => `${k}:${v}`).join(' ') : '';
        message.success(`同步完成（${d.range}）：抓取 ${d.fetched}，新增 ${d.inserted}，跳过 ${d.skipped}${reasons ? '（' + reasons + '）' : ''}`);
        setSyncRangeOpen(false);
        loadTxns();
      } else {
        message.error(r.errorMessage || '同步失败');
      }
    } catch (e: any) { message.error(e?.message || '同步失败'); }
    setSyncing(false);
  };

  // 企微同步配置 Modal
  const [wecomConfigOpen, setWecomConfigOpen] = useState(false);
  const [wecomConfigForm] = Form.useForm();
  const openWecomConfig = async () => {
    try {
      const res: any = await getSystemSettings();
      if (res?.success) {
        const map: Record<string, string> = {};
        (res.data || []).forEach((s: any) => { map[s.setting_key] = s.setting_value; });
        wecomConfigForm.setFieldsValue({
          wecom_externalpay_corpid: map['wecom_externalpay_corpid'] || map['wecom_corpid'] || '',
          wecom_externalpay_secret: map['wecom_externalpay_secret'] || '',
          wecom_externalpay_account_id: Number(map['wecom_externalpay_account_id'] || activeAccountId) || activeAccountId,
          cron_secret: map['cron_secret'] || '',
        });
      }
    } catch {}
    setWecomConfigOpen(true);
  };
  const saveWecomConfig = async () => {
    try {
      const v = await wecomConfigForm.validateFields();
      await saveSystemSettings([
        { setting_key: 'wecom_externalpay_corpid', setting_value: String(v.wecom_externalpay_corpid || '').trim() },
        { setting_key: 'wecom_externalpay_secret', setting_value: String(v.wecom_externalpay_secret || '').trim() },
        { setting_key: 'wecom_externalpay_account_id', setting_value: String(v.wecom_externalpay_account_id || 0) },
        { setting_key: 'cron_secret', setting_value: String(v.cron_secret || '').trim() },
      ]);
      message.success('配置已保存');
      setWecomConfigOpen(false);
    } catch (e: any) {
      if (e?.errorFields) return;
      message.error(e?.message || '保存失败');
    }
  };

  // AI 导入对账单
  const [importOpen, setImportOpen] = useState(false);
  const [parseLoading, setParseLoading] = useState(false);
  const [previewRows, setPreviewRows] = useState<any[]>([]);
  const [selectedIdx, setSelectedIdx] = useState<number[]>([]);
  const [importBankCode, setImportBankCode] = useState<string>('');

  const openImport = () => {
    setPreviewRows([]);
    setSelectedIdx([]);
    const bc = activeAccount ? (typeBankCode[activeAccount.type]?.code || '') : '';
    setImportBankCode(bc);
    setImportOpen(true);
  };

  const handleParseUpload = async (file: File) => {
    if (!activeAccountId || !importBankCode) {
      message.warning('请先选择银行类型');
      return false;
    }
    setParseLoading(true);
    try {
      const fd = new FormData();
      fd.append('file', file);
      fd.append('account_id', String(activeAccountId));
      fd.append('bank_code', importBankCode);
      const res = await fetch(`${API_BASE_URL}?action=importBankStatement`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${localStorage.getItem('token') || ''}` },
        body: fd,
      });
      const data: any = await res.json();
      if (!data.success || !data.job_id) {
        message.error(data.errorMessage || '提交失败');
        setParseLoading(false);
        return false;
      }
      const jobId = data.job_id;
      const hide = message.loading('AI 识别中…（大 PDF 可能 1~2 分钟）', 0);
      // 轮询：最多 5 分钟，每 3 秒一次
      try {
        for (let i = 0; i < 100; i++) {
          await new Promise((r) => setTimeout(r, 3000));
          const r2 = await fetch(`${API_BASE_URL}?action=getBankImportJob&id=${jobId}`, {
            headers: { Authorization: `Bearer ${localStorage.getItem('token') || ''}` },
          });
          const j: any = await r2.json();
          if (!j.success) { hide(); message.error(j.errorMessage || '查询失败'); break; }
          if (j.status === 'completed') {
            hide();
            const rows: any[] = j.data || [];
            setPreviewRows(rows);
            setSelectedIdx(rows.map((r, idx) => (r.duplicate ? -1 : idx)).filter((idx) => idx >= 0));
            message.success(`AI 识别完成，共 ${rows.length} 条（${rows.filter((r) => r.duplicate).length} 条已存在）`);
            break;
          }
          if (j.status === 'failed') {
            hide();
            message.error(j.errorMessage || '识别失败');
            break;
          }
          // processing → 继续等
          if (i === 99) {
            hide();
            message.warning('识别超过 5 分钟仍未完成，请稍后到任务记录里查看结果（可能 OpenAI 那边在排队）');
          }
        }
      } catch (e: any) {
        hide();
        throw e;
      }
    } catch (e: any) {
      message.error(e?.message || '识别失败');
    }
    setParseLoading(false);
    return false;
  };

  const handleConfirmImport = async () => {
    const rows = selectedIdx.map((i) => previewRows[i]).filter(Boolean);
    if (rows.length === 0) { message.warning('请至少选一行'); return; }
    try {
      const res: any = await confirmBankImport({
        account_id: activeAccountId,
        bank_code: importBankCode,
        rows,
      });
      if (res.success) {
        message.success(`导入完成：新增 ${res.inserted} 条，跳过重复 ${res.skipped} 条`);
        setImportOpen(false);
        loadTxns();
      } else {
        message.error(res.errorMessage || '导入失败');
      }
    } catch (e: any) {
      message.error(e?.message || '导入失败');
    }
  };

  // 汇总
  const summary = useMemo(() => {
    let count = txns.length, income = 0, outcome = 0;
    for (const t of txns) {
      const a = Number(t.amount || 0);
      if (a > 0) income += a;
      else outcome += a;
    }
    return { count, income, outcome, net: income + outcome };
  }, [txns]);

  const columns = [
    { title: '交易时间', dataIndex: 'txn_date', width: 160, render: (v: string) => v?.slice(0, 19) || '-' },
    {
      title: '方向',
      dataIndex: 'amount',
      width: 70,
      align: 'center' as const,
      render: (v: number) => v >= 0 ? <Tag color="green">入账</Tag> : <Tag color="red">出账</Tag>,
    },
    {
      title: '金额',
      dataIndex: 'amount',
      width: 140,
      align: 'right' as const,
      render: (v: number, r: Txn) => (
        <Text strong style={{ color: v >= 0 ? '#52c41a' : '#fa541c' }}>
          {currencySym(r.currency)} {Number(v).toLocaleString()}
        </Text>
      ),
    },
    { title: '对方', dataIndex: 'counterparty', ellipsis: true, width: 180 },
    { title: '摘要 / 备注', dataIndex: 'reference', ellipsis: true, width: 200 },
    {
      title: '银行流水号',
      dataIndex: 'bank_ref',
      width: 280,
      render: (v: string) => v ? <Text code style={{ fontSize: 12 }}>{v}</Text> : <span style={{ color: '#ccc' }}>-</span>,
    },
    {
      title: '来源',
      dataIndex: 'source',
      width: 100,
      render: (s: string) => {
        const o = sourceLabel(s);
        return <Tag color={o.color}>{o.label}</Tag>;
      },
    },
    { title: '录入人', dataIndex: 'imported_by_name', width: 90, render: (v: string) => v || '-' },
    {
      title: '操作',
      width: 80,
      render: (_: any, r: Txn) => (
        <Popconfirm title="删除该条流水？" onConfirm={async () => {
          await deleteBankTransaction(r.id);
          message.success('已删除');
          loadTxns();
        }}>
          <a style={{ color: '#ff4d4f' }}><DeleteOutlined /> 删除</a>
        </Popconfirm>
      ),
    },
  ];

  const accountLabel = (a: Account) =>
    `${a.bank_name} - ${a.account_name || a.company_name}（${a.account_number.slice(-4) || '****'}）`;

  return (
    <Card>
      <Alert
        showIcon
        type="info"
        message="银行明细 / Bank Ledger"
        description={
          <span>
            按收款账户分 tab 维护流水。手动录入或上传对账单（PDF/图片）由 AI 自动识别后批量导入。重复流水按 (账户+日期+金额+对方+流水号) 自动去重。
            <br />
            <Text type="secondary" style={{ fontSize: 12 }}>
              tab 同步自「系统设置 → 收款账户」。「人民币对公二维码」类型的企业微信收款 API 同步功能将在企微 API 文档确认后接入。
            </Text>
          </span>
        }
        style={{ marginBottom: 12 }}
      />

      <Tabs
        activeKey={String(activeAccountId)}
        onChange={(k) => setActiveAccountId(Number(k))}
        items={accounts.map((a) => ({
          key: String(a.id),
          label: (
            <span>
              <BankOutlined /> {accountLabel(a)}
            </span>
          ),
        }))}
      />

      {!activeAccountId ? (
        <Empty description="没有收款账户，请先到「系统设置 → 收款账户」添加" />
      ) : (
        <>
          <div style={{ marginBottom: 12, display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 12 }}>
            <Space wrap>
              <RangePicker value={dateRange as any} onChange={(v) => setDateRange(v as any)} />
              <Button onClick={loadTxns} icon={<ReloadOutlined />}>刷新</Button>
            </Space>
            <Space>
              <span style={{ fontSize: 13 }}>
                笔数 <Text strong>{summary.count}</Text>
                {summary.income > 0 ? <> · 入账 <Text strong style={{ color: '#52c41a' }}>{summary.income.toLocaleString()}</Text></> : null}
                {summary.outcome < 0 ? <> · 出账 <Text strong style={{ color: '#fa541c' }}>{summary.outcome.toLocaleString()}</Text></> : null}
                {' · '}净额 <Text strong>{summary.net.toLocaleString()}</Text>
              </span>
              <Button icon={<PlusOutlined />} onClick={() => {
                addForm.resetFields();
                const currency = activeAccount ? (typeBankCode[activeAccount.type]?.currency || (activeAccount.type.startsWith('idr') ? 'IDR' : 'CNY')) : 'CNY';
                addForm.setFieldsValue({ currency, txn_date: dayjs() });
                setAddOpen(true);
              }}>手动新增</Button>
              {activeAccount?.type === 'rmb_public_qr' ? (
                <Button icon={<SettingOutlined />} onClick={openWecomConfig}>配置企微同步</Button>
              ) : null}
              {activeAccount?.type === 'rmb_public_qr' ? (
                <Button icon={<WechatOutlined />} style={{ color: '#07c160', borderColor: '#07c160' }}
                  onClick={() => setSyncRangeOpen(true)}>同步企微收款</Button>
              ) : null}
              <Button type="primary" icon={<RobotOutlined />} onClick={openImport}>
                AI 识别对账单
              </Button>
            </Space>
          </div>

          <Table
            rowKey="id"
            loading={loading}
            dataSource={txns}
            columns={columns as any}
            pagination={{ pageSize: 50, showSizeChanger: true }}
            scroll={{ x: 1200 }}
            size="small"
          />
        </>
      )}

      {/* 手动新增 Modal */}
      <Modal
        title="手动新增银行流水"
        open={addOpen}
        onCancel={() => setAddOpen(false)}
        onOk={handleAdd}
        okText="保存"
        destroyOnClose
        zIndex={9999}
      >
        <Form form={addForm} layout="vertical">
          <Form.Item label="交易时间" name="txn_date" rules={[{ required: true }]}>
            <DatePicker showTime style={{ width: '100%' }} format="YYYY-MM-DD HH:mm:ss" />
          </Form.Item>
          <Space style={{ width: '100%' }} align="start">
            <Form.Item label="金额（正=入账，负=出账）" name="amount" rules={[{ required: true }]} style={{ flex: 1 }}>
              <InputNumber style={{ width: '100%' }} placeholder="例：5000 / -200" />
            </Form.Item>
            <Form.Item label="币种" name="currency" rules={[{ required: true }]}>
              <Select style={{ width: 110 }} options={[
                { label: 'CNY ¥', value: 'CNY' },
                { label: 'IDR Rp', value: 'IDR' },
              ]} />
            </Form.Item>
          </Space>
          <Form.Item label="对方" name="counterparty">
            <Input placeholder="对方户名 / 付款方 / 收款方" />
          </Form.Item>
          <Form.Item label="摘要 / 备注" name="reference">
            <Input placeholder="附言 / 用途" />
          </Form.Item>
          <Form.Item label="银行流水号" name="bank_ref">
            <Input placeholder="Reference No / Trace No（用于去重，没有可空）" />
          </Form.Item>
          <Form.Item label="内部备注" name="notes">
            <Input.TextArea rows={2} />
          </Form.Item>
        </Form>
      </Modal>

      {/* AI 导入 Modal */}
      <Modal
        title="AI 识别银行对账单"
        open={importOpen}
        onCancel={() => setImportOpen(false)}
        width={1000}
        zIndex={9999}
        destroyOnClose
        footer={previewRows.length > 0 ? [
          <Button key="cancel" onClick={() => setImportOpen(false)}>取消</Button>,
          <Button key="ok" type="primary" onClick={handleConfirmImport}>
            确认导入选中 {selectedIdx.length} 条
          </Button>,
        ] : null}
      >
        <div style={{ marginBottom: 12 }}>
          <Space>
            <span>银行类型：</span>
            <Select
              style={{ width: 280 }}
              value={importBankCode}
              onChange={setImportBankCode}
              options={[
                { label: '工商银行 / ICBC（人民币对公）', value: 'icbc' },
                { label: '招商银行 / CMB（人民币对公）', value: 'cmb' },
                { label: 'BCA（印尼盾对公）', value: 'bca' },
              ]}
            />
            <Upload
              showUploadList={false}
              accept=".pdf,.jpg,.jpeg,.png,.webp"
              beforeUpload={(file) => handleParseUpload(file as File)}
              disabled={!importBankCode || parseLoading}
            >
              <Button icon={<UploadOutlined />} loading={parseLoading} type="primary" disabled={!importBankCode}>
                上传对账单（PDF / JPG / PNG）
              </Button>
            </Upload>
          </Space>
        </div>

        {previewRows.length === 0 ? (
          <Alert
            type="info"
            showIcon
            message="使用说明"
            description={
              <ol style={{ marginBottom: 0, paddingLeft: 20 }}>
                <li>选银行类型 → 上传对账单文件（截图 / PDF / 单张图片均可，单张 20MB 以内）</li>
                <li>OpenAI Vision 识别每一行流水（约 10~30 秒）</li>
                <li>识别后预览所有行，自动检测重复行（重复的不会勾选），你勾选要导入的</li>
                <li>点「确认导入」即批量入库，UNIQUE 约束二次去重</li>
              </ol>
            }
          />
        ) : (
          <Table
            rowKey={(_, idx) => String(idx)}
            dataSource={previewRows}
            size="small"
            pagination={false}
            scroll={{ y: 420 }}
            columns={[
              {
                title: <Checkbox
                  indeterminate={selectedIdx.length > 0 && selectedIdx.length < previewRows.filter((r) => !r.duplicate).length}
                  checked={selectedIdx.length === previewRows.filter((r) => !r.duplicate).length && selectedIdx.length > 0}
                  onChange={(e) => {
                    if (e.target.checked) {
                      setSelectedIdx(previewRows.map((r, i) => (r.duplicate ? -1 : i)).filter((i) => i >= 0));
                    } else {
                      setSelectedIdx([]);
                    }
                  }}
                />,
                width: 40,
                render: (_: any, r: any, idx: number) => (
                  <Checkbox
                    disabled={r.duplicate}
                    checked={selectedIdx.includes(idx)}
                    onChange={(e) => {
                      if (e.target.checked) setSelectedIdx([...selectedIdx, idx]);
                      else setSelectedIdx(selectedIdx.filter((x) => x !== idx));
                    }}
                  />
                ),
              },
              { title: '交易时间', dataIndex: 'txn_date', width: 140 },
              {
                title: '金额',
                dataIndex: 'amount',
                width: 130,
                align: 'right' as const,
                render: (v: number, r: any) => (
                  <Text strong style={{ color: v >= 0 ? '#52c41a' : '#fa541c' }}>
                    {currencySym(r.currency)} {Number(v).toLocaleString()}
                  </Text>
                ),
              },
              { title: '对方', dataIndex: 'counterparty', ellipsis: true, width: 180 },
              { title: '摘要', dataIndex: 'reference', ellipsis: true },
              { title: '流水号', dataIndex: 'bank_ref', width: 140, render: (v: string) => v || '-' },
              {
                title: '状态',
                width: 90,
                render: (_: any, r: any) =>
                  r.duplicate ? <Tooltip title="已存在相同流水"><Tag color="default">已存在</Tag></Tooltip>
                              : <Tag color="green">可导入</Tag>,
              },
            ]}
          />
        )}
      </Modal>

      {/* 企微同步时间范围 Modal */}
      <Modal
        title="同步企微对外收款"
        open={syncRangeOpen}
        onCancel={() => setSyncRangeOpen(false)}
        onOk={runWecomSync}
        okText="开始同步"
        confirmLoading={syncing}
        zIndex={9999}
        destroyOnClose
      >
        <Alert
          showIcon
          type="info"
          message="选择拉取的时间范围"
          description={
            <span style={{ fontSize: 12 }}>
              按 transaction_id 自动去重，重复同步不会出错。跨度超过 1 个月会自动分段（企微 API 限制 ≤30 天）。
              <br />
              如果只想增量更新，定时任务用最近 2~3 天即可。
            </span>
          }
          style={{ marginBottom: 16 }}
        />
        <Space direction="vertical" size={12} style={{ width: '100%' }}>
          <RangePicker
            value={syncRange as any}
            onChange={(v) => setSyncRange(v as any)}
            style={{ width: '100%' }}
            allowClear={false}
          />
          <Space wrap>
            <Button size="small" onClick={() => setSyncRange([dayjs().subtract(7, 'day'), dayjs()])}>最近 7 天</Button>
            <Button size="small" onClick={() => setSyncRange([dayjs().subtract(30, 'day'), dayjs()])}>最近 30 天</Button>
            <Button size="small" onClick={() => setSyncRange([dayjs().subtract(90, 'day'), dayjs()])}>最近 90 天</Button>
            <Button size="small" onClick={() => setSyncRange([dayjs().subtract(180, 'day'), dayjs()])}>最近半年</Button>
            <Button size="small" onClick={() => setSyncRange([dayjs().subtract(365, 'day'), dayjs()])}>最近一年</Button>
          </Space>
        </Space>
      </Modal>

      {/* 企微同步配置 Modal */}
      <Modal
        title="企业微信对外收款 同步配置"
        open={wecomConfigOpen}
        onCancel={() => setWecomConfigOpen(false)}
        onOk={saveWecomConfig}
        okText="保存"
        zIndex={9999}
        destroyOnClose
        width={620}
      >
        <Alert
          showIcon
          type="info"
          message="把企微对外收款记录定时同步到本账户"
          description={
            <span style={{ fontSize: 12 }}>
              <b>关键：</b>填的是「对外收款」绑定的那个企微自建应用（不是企业本身）的 CorpID + 应用 Secret。
              <br />
              ① 如果对外收款绑的是<b>你现在通知用的同一个应用</b>（比如"斑兔小助手"），CorpID + Secret 跟系统设置→站内信里的<b>完全一致</b>，直接复制过来填，系统会自动复用 token 不会重复调用。
              <br />
              ② 如果是<b>另一个应用</b>，去企微管理后台 → 应用管理 → 那个应用页面，复制它自己的 Secret。
              <br />
              <b>定时同步：</b>设置 cron_secret 后，宝塔/crontab 配 <Text code>{`curl 'https://os.bantuqifu.com/api/handler.php?action=cronSyncWecomBills&cron_key=YOUR_SECRET&days=2'`}</Text> 每小时跑一次即可。
            </span>
          }
          style={{ marginBottom: 16 }}
        />
        <Space style={{ marginBottom: 12 }}>
          <Button size="small" onClick={async () => {
            try {
              const res: any = await getSystemSettings();
              if (res?.success) {
                const map: Record<string, string> = {};
                (res.data || []).forEach((s: any) => { map[s.setting_key] = s.setting_value; });
                wecomConfigForm.setFieldsValue({
                  wecom_externalpay_corpid: map['wecom_corpid'] || '',
                  wecom_externalpay_secret: map['wecom_secret'] || '',
                });
                message.success('已沿用通知用的 CorpID + Secret');
              }
            } catch {}
          }}>沿用通知用的应用配置</Button>
        </Space>
        <Form form={wecomConfigForm} layout="vertical">
          <Form.Item label="CorpID（企业微信企业 ID）" name="wecom_externalpay_corpid" extra="留空则自动用通知用的 CorpID（绑定同一应用如斑兔小助手时直接留空）">
            <Input placeholder="留空 = 用通知设置里的 wecom_corpid" />
          </Form.Item>
          <Form.Item label="Secret（应用 Secret，需有「对外收款」权限的应用）" name="wecom_externalpay_secret" extra="留空则自动用通知用的 Secret（同应用时留空）">
            <Input.Password placeholder="留空 = 用通知设置里的 wecom_secret" autoComplete="new-password" />
          </Form.Item>
          <Form.Item label="关联收款账户" name="wecom_externalpay_account_id" rules={[{ required: true }]} extra="企微收来的钱会以该账户名义入账到本系统的银行明细">
            <Select options={accounts.map((a) => ({ label: accountLabel(a), value: a.id }))} />
          </Form.Item>
          <Form.Item label="Cron 密钥（可选，配置定时任务用）" name="cron_secret" extra="留空则不启用定时同步；填一个长随机串，定时任务 URL 里用 cron_key 传">
            <Input placeholder="例如：随机生成 32 位字符" />
          </Form.Item>
        </Form>
      </Modal>
    </Card>
  );
};

export default BankLedger;
