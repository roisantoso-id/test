import { getCustomerLibrary, getCustomers } from '@/services/api';
import { API_BASE_URL } from '@/services/config';
import type { ProColumns } from '@ant-design/pro-components';
import { ProTable } from '@ant-design/pro-components';
import { useIntl } from '@umijs/max';
import { Button, Select, Space, Tag, Tooltip, Typography } from 'antd';
import {
  DownloadOutlined,
  IdcardOutlined,
  BankOutlined,
  CalculatorOutlined,
  SafetyCertificateOutlined,
  AppstoreOutlined,
  ProfileOutlined,
} from '@ant-design/icons';
import SchemaTaskView from '@/components/SchemaRenderer/SchemaTaskView';
import { intlLocaleToLang } from '@/components/SchemaRenderer';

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
import React, { useEffect, useState } from 'react';

const { Text } = Typography;

interface Row {
  task_id: number;
  opportunity_id: number;
  product_id: number;
  service_name: string;
  status: string;
  completed_at: string | null;
  assigned_to_name: string;
  opportunity_name: string;
  customer_id: number;
  customer_name: string;
  customer_short: string;
  customer_group: string;
  product_category: string;
  product_subcategory: string;
  product_name_zh: string;
  product_name_en?: string;
  product_name_id?: string;
  files: Array<{ id: string; name: string; path: string; url?: string; size?: number; uploaded_at?: string }>;
  customer_docs: Array<{ id: number; doc_name: string; doc_type: string; file_path?: string; file_name?: string; text_value?: string; status?: string; url?: string }>;
  document_schema_code?: string;
  form_data?: any;
}

const STATUS_KEY: Record<string, string> = {
  completed: 'pages.customerLibrary.status.completed',
  in_progress: 'pages.customerLibrary.status.inProgress',
  assigned: 'pages.customerLibrary.status.assigned',
  awaiting_assignment: 'pages.customerLibrary.status.pending',
  suspended: 'pages.customerLibrary.status.suspended',
};

const STATUS_COLOR: Record<string, string> = {
  completed: 'green',
  in_progress: 'orange',
  assigned: 'blue',
  awaiting_assignment: 'default',
  suspended: 'gold',
};

const CustomerLibrary: React.FC = () => {
  const intl = useIntl();
  const t = (id: string, values?: Record<string, any>) => intl.formatMessage({ id }, values);

  const [rows, setRows] = useState<Row[]>([]);
  const [loading, setLoading] = useState(false);
  const [customerId, setCustomerId] = useState<number | null>(null);
  const [customerOptions, setCustomerOptions] = useState<{ label: string; value: number }[]>([]);
  const [categoryFilter, setCategoryFilter] = useState<string>('');
  const [expandedKeys, setExpandedKeys] = useState<React.Key[]>([]);
  const toggleExpand = (taskId: number) => {
    setExpandedKeys((prev) => prev.includes(taskId) ? prev.filter((k) => k !== taskId) : [...prev, taskId]);
  };

  const load = async () => {
    setLoading(true);
    try {
      const params: any = {};
      if (customerId) params.customer_id = customerId;
      const res: any = await getCustomerLibrary(params);
      setRows(res.data || []);
    } finally {
      setLoading(false);
    }
  };
  useEffect(() => {
    load();
  }, []);
  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [customerId]);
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

  const fileUrl = (rel: string) =>
    `${API_BASE_URL}?action=serveFile&path=${encodeURIComponent(rel)}`;

  const columns: ProColumns<Row>[] = [
    {
      title: t('pages.customerLibrary.col.customer'),
      dataIndex: 'customer_group',
      width: 260,
      ellipsis: { showTitle: true },
      render: (_, r) => (
        <Tooltip title={`${r.customer_group || ''} / ${r.customer_name || ''}`} placement="topLeft">
          <div style={{ lineHeight: 1.3 }}>
            <div style={{ fontWeight: 500 }}>{r.customer_short || r.customer_name || '-'}</div>
            <div style={{ fontSize: 11, color: '#888' }}>{r.customer_group || ''}</div>
          </div>
        </Tooltip>
      ),
    },
    {
      title: t('pages.customerLibrary.col.service'),
      dataIndex: 'service_name',
      width: 200,
      ellipsis: { showTitle: true },
      render: (_, r) => {
        // 按当前语言挑产品名；缺译回退到中文 / service_name（service_name 是任务上的快照）
        const localized = intl.locale === 'id-ID'
          ? (r.product_name_id || r.product_name_zh || r.service_name)
          : intl.locale === 'en-US'
            ? (r.product_name_en || r.product_name_zh || r.service_name)
            : (r.product_name_zh || r.service_name);
        return <Tooltip title={localized}><span>{localized}</span></Tooltip>;
      },
    },
    {
      title: t('pages.customerLibrary.col.category'),
      dataIndex: 'product_category',
      width: 240,
      render: (_, r) => {
        if (!r.product_category) return <Text type="secondary">-</Text>;
        const meta = CATEGORY_META[r.product_category] || defaultCategoryMeta;
        // 类别本地化：查 i18n key，找不到回退原文
        const catKey = `pages.customerLibrary.category.${r.product_category}`;
        const cat = intl.formatMessage({ id: catKey, defaultMessage: r.product_category });
        const full = `${cat}${r.product_subcategory ? ` / ${r.product_subcategory}` : ''}`;
        return (
          <Tooltip title={full}>
            <Tag
              color={meta.color}
              icon={meta.icon}
              style={{
                maxWidth: '100%',
                whiteSpace: 'nowrap',
                overflow: 'hidden',
                textOverflow: 'ellipsis',
                verticalAlign: 'middle',
                display: 'inline-flex',
                alignItems: 'center',
              }}
            >
              <span style={{ overflow: 'hidden', textOverflow: 'ellipsis' }}>{full}</span>
            </Tag>
          </Tooltip>
        );
      },
    },
    {
      title: t('pages.customerLibrary.col.status'),
      dataIndex: 'status',
      width: 100,
      render: (_, r) => {
        const key = STATUS_KEY[r.status];
        const color = STATUS_COLOR[r.status] || 'default';
        return <Tag color={color}>{key ? t(key) : r.status}</Tag>;
      },
    },
    {
      title: t('pages.customerLibrary.col.opportunity'),
      dataIndex: 'opportunity_name',
      width: 200,
      ellipsis: { showTitle: true },
      render: (_, r) => (
        <a
          href={`/opportunities?oppId=${r.opportunity_id}`}
          target="_blank"
          rel="noreferrer"
        >
          {r.opportunity_name || `#${r.opportunity_id}`}
        </a>
      ),
    },
    {
      title: t('pages.customerLibrary.col.executor'),
      dataIndex: 'assigned_to_name',
      width: 100,
      render: (_, r) => r.assigned_to_name || <Text type="secondary">-</Text>,
    },
    {
      title: t('pages.customerLibrary.col.completedAt'),
      dataIndex: 'completed_at',
      width: 140,
      render: (_, r) => r.completed_at || <Text type="secondary">-</Text>,
    },
    {
      title: t('pages.customerLibrary.col.customerDocs'),
      dataIndex: 'customer_docs',
      width: 280,
      render: (_, r) => {
        if (r.document_schema_code) {
          return <Text type="secondary">-</Text>;
        }
        const docs = r.customer_docs || [];
        if (docs.length === 0) return <Text type="secondary">-</Text>;
        return (
          <Space size={[4, 4]} wrap>
            {docs.map((d) => {
              const submitted = !!(d.file_path || d.text_value);
              const isFile = d.doc_type === 'file' || !!d.file_path;
              const label = d.doc_name || t('pages.customerLibrary.docs.defaultLabel');
              if (submitted && isFile) {
                return (
                  <Tooltip key={d.id} title={d.file_name || label}>
                    <a
                      href={d.url || fileUrl(d.file_path || '')}
                      target="_blank"
                      rel="noreferrer"
                      style={{ fontSize: 12 }}
                    >
                      <DownloadOutlined /> {label.length > 14 ? label.slice(0, 14) + '…' : label}
                    </a>
                  </Tooltip>
                );
              }
              if (submitted && !isFile) {
                return (
                  <Tooltip key={d.id} title={d.text_value}>
                    <Tag color="blue" style={{ fontSize: 11, margin: 0 }}>{label}: {(d.text_value || '').slice(0, 10)}{(d.text_value || '').length > 10 ? '…' : ''}</Tag>
                  </Tooltip>
                );
              }
              return (
                <Tag key={d.id} style={{ fontSize: 11, margin: 0, color: '#bbb', borderStyle: 'dashed' }}>{t('pages.customerLibrary.docs.notSubmitted', { label })}</Tag>
              );
            })}
          </Space>
        );
      },
    },
    {
      title: t('pages.customerLibrary.col.files'),
      dataIndex: 'files',
      width: 260,
      render: (_, r) => {
        if (!r.files || r.files.length === 0) {
          return <Text type="secondary">{t('pages.customerLibrary.noFiles')}</Text>;
        }
        return (
          <Space size={[4, 4]} wrap>
            {r.files.map((f) => (
              <Tooltip key={f.id || f.path} title={f.name}>
                <a
                  href={f.url || fileUrl(f.path)}
                  target="_blank"
                  rel="noreferrer"
                  style={{ fontSize: 12 }}
                >
                  <DownloadOutlined /> {f.name.length > 20 ? f.name.slice(0, 20) + '…' : f.name}
                </a>
              </Tooltip>
            ))}
          </Space>
        );
      },
    },
    {
      title: intl.formatMessage({ id: 'pages.customerLibrary.col.action', defaultMessage: '操作' }),
      key: 'action',
      width: 140,
      fixed: 'right',
      render: (_, r) => {
        if (!r.document_schema_code) return <Text type="secondary">-</Text>;
        const expanded = expandedKeys.includes(r.task_id);
        return (
          <Button
            type={expanded ? 'default' : 'primary'}
            size="small"
            icon={<ProfileOutlined />}
            onClick={() => toggleExpand(r.task_id)}
          >
            {expanded ? t('pages.customerLibrary.action.collapse') : t('pages.customerLibrary.action.viewFull')}
          </Button>
        );
      },
    },
  ];

  return (
    <ProTable<Row>
      headerTitle={t('pages.customerLibrary.headerTitle')}
      search={false}
      columns={columns}
      dataSource={categoryFilter
        ? rows.filter((r) => {
            const c = String(r.product_category || '').trim();
            // 兼容老数据别名
            if (categoryFilter === '签证') return c === '签证' || c === '签证办理';
            if (categoryFilter === '企业服务') return c === '企业服务' || c === '工商服务';
            return c === categoryFilter;
          })
        : rows}
      loading={loading}
      rowKey="task_id"
      pagination={{ pageSize: 30 }}
      scroll={{ x: 1900, y: 'calc(100vh - 320px)' }}
      expandable={{
        rowExpandable: (r) => !!r.document_schema_code,
        expandedRowKeys: expandedKeys,
        onExpandedRowsChange: (keys) => setExpandedKeys([...keys]),
        showExpandColumn: false,
        expandIcon: () => null,
        expandedRowRender: (r) => (
          <div style={{ padding: '8px 0' }}>
            <SchemaTaskView
              schemaCode={r.document_schema_code || ''}
              formData={r.form_data || {}}
              customerDocs={r.customer_docs as any}
              lang={intlLocaleToLang(intl.locale)}
            />
          </div>
        ),
      }}
      toolBarRender={() => [
        <Select
          key="category"
          allowClear
          style={{ width: 140 }}
          value={categoryFilter || undefined}
          onChange={(v) => setCategoryFilter(v || '')}
          placeholder={t('pages.customerLibrary.filter.category')}
          options={[
            { label: t('pages.customerLibrary.filter.cat.visa'), value: '签证' },
            { label: t('pages.customerLibrary.filter.cat.corp'), value: '企业服务' },
            { label: t('pages.customerLibrary.filter.cat.tax'), value: '财税服务' },
            { label: t('pages.customerLibrary.filter.cat.cert'), value: '资质办理' },
          ]}
        />,
        <Select
          key="customer"
          showSearch
          allowClear
          style={{ width: 260 }}
          placeholder={t('pages.customerLibrary.filter.customer')}
          value={customerId ?? undefined}
          onChange={(v) => setCustomerId(v ?? null)}
          optionFilterProp="label"
          filterOption={(input, option: any) => {
            const kw = (input || '').toLowerCase().trim();
            if (!kw) return true;
            return String(option?.label || '').toLowerCase().includes(kw);
          }}
          options={customerOptions}
          loading={customerOptions.length === 0}
        />,
        <Button key="refresh" onClick={load}>
          {intl.formatMessage({ id: 'common.refresh' })}
        </Button>,
      ]}
      options={false}
    />
  );
};

export default CustomerLibrary;
