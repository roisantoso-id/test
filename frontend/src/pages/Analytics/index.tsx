import { getAnalytics } from '@/services/api';
import type { ProColumns } from '@ant-design/pro-components';
import { ProTable } from '@ant-design/pro-components';
import { useIntl } from '@umijs/max';
import {
  Card,
  Col,
  DatePicker,
  Radio,
  Row,
  Space,
  Statistic,
  Tabs,
  Tag,
  Typography,
  Tooltip,
  Alert,
  Segmented,
  Popover,
  List,
} from 'antd';
import dayjs, { Dayjs } from 'dayjs';
import isoWeek from 'dayjs/plugin/isoWeek';
import React, { useEffect, useMemo, useState } from 'react';
import {
  LineChart,
  Line,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip as RcTooltip,
  Legend,
  ResponsiveContainer,
} from 'recharts';
import { ArrowUpOutlined, ArrowDownOutlined, QuestionCircleOutlined } from '@ant-design/icons';

dayjs.extend(isoWeek);

const { Text } = Typography;
const { RangePicker } = DatePicker;

// 统计口径说明（个人排行 / 团队排行共用）
const NEW_OPPS_TIP = '本期内创建的商机数量（按商机创建时间统计，与是否收款无关）';
const WON_OPPS_TIP = '本期内首次拿到确认到账的商机数量（含部分收款；按首笔确认收款时间统计，不要求尾款收齐）';
const titleWithTip = (label: string, tip: string) => (
  <span>
    {label}{' '}
    <Tooltip title={tip}>
      <QuestionCircleOutlined style={{ color: '#999', fontSize: 12, cursor: 'help' }} />
    </Tooltip>
  </span>
);

// 计算 (cur - prev) / prev 的百分比；prev=0 且 cur>0 返回 +∞（符号 ↑）
function delta(cur: number, prev: number): { pct: number | null; sign: 'up' | 'down' | 'flat' } {
  const c = Number(cur || 0);
  const p = Number(prev || 0);
  if (p === 0 && c === 0) return { pct: 0, sign: 'flat' };
  if (p === 0) return { pct: null, sign: 'up' };
  const pct = ((c - p) / p) * 100;
  if (Math.abs(pct) < 0.05) return { pct: 0, sign: 'flat' };
  return { pct, sign: pct > 0 ? 'up' : 'down' };
}

const DeltaTag: React.FC<{ label: string; cur: number; prev: number }> = ({ label, cur, prev }) => {
  const intl = useIntl();
  const t = (id: string, values?: Record<string, any>) => intl.formatMessage({ id }, values);
  const d = delta(cur, prev);
  if (d.sign === 'flat') {
    return <Text style={{ color: '#999', fontSize: 12 }}>{t('pages.analytics.delta.flat', { label })}</Text>;
  }
  const color = d.sign === 'up' ? '#52c41a' : '#ff4d4f';
  const Icon = d.sign === 'up' ? ArrowUpOutlined : ArrowDownOutlined;
  return (
    <Text style={{ color, fontSize: 12 }}>
      {label}：<Icon /> {d.pct === null ? t('pages.analytics.delta.new') : `${Math.abs(d.pct).toFixed(1)}%`}
    </Text>
  );
};

type Preset = 'this_week' | 'last_week' | 'this_month' | 'last_month' | 'custom';

function presetRange(preset: Preset): [Dayjs, Dayjs] {
  const now = dayjs();
  if (preset === 'this_week') return [now.startOf('isoWeek'), now.endOf('isoWeek')];
  if (preset === 'last_week')
    return [now.subtract(1, 'week').startOf('isoWeek'), now.subtract(1, 'week').endOf('isoWeek')];
  if (preset === 'this_month') return [now.startOf('month'), now.endOf('month')];
  if (preset === 'last_month')
    return [now.subtract(1, 'month').startOf('month'), now.subtract(1, 'month').endOf('month')];
  return [now.subtract(7, 'day').startOf('day'), now.endOf('day')];
}

// 全局主币种（由顶层组件通过 setPrimaryCurrency 写入）
let __analyticsPrimaryCcy: 'IDR' | 'CNY' = 'IDR';
const nfmt = (v: number) => Number(v || 0).toLocaleString(undefined, { maximumFractionDigits: 0 });
const fmtIdr = (v: number) => {
  const sym = __analyticsPrimaryCcy === 'CNY' ? '¥' : 'Rp';
  return `${sym} ${nfmt(v)}`;
};

// 多币种渲染：同时有 CNY + IDR 则两行；都 0 显示 "-"；只一种则该种一行
const renderMulti = (rec: any, key: string) => {
  const cny = Number(rec?.[`${key}_cny`] || 0);
  const idr = Number(rec?.[`${key}_idr`] || 0);
  if (cny === 0 && idr === 0) return <span style={{ color: '#bbb' }}>-</span>;
  return (
    <div style={{ lineHeight: 1.35 }}>
      {cny > 0 ? <div>¥ {nfmt(cny)}</div> : null}
      {idr > 0 ? <div>Rp {nfmt(idr)}</div> : null}
    </div>
  );
};
// 总览卡用：双币种两行渲染，参数直接传金额
const renderDual = (idr: number, cny: number) => {
  if (!idr && !cny) return <span style={{ color: '#bbb' }}>-</span>;
  return (
    <div style={{ lineHeight: 1.35 }}>
      {idr > 0 ? <div>Rp {nfmt(idr)}</div> : null}
      {cny > 0 ? <div>¥ {nfmt(cny)}</div> : null}
    </div>
  );
};
// 文本版本（用于 sorter / tooltip）
const multiTotalText = (rec: any, key: string) => {
  const cny = Number(rec?.[`${key}_cny`] || 0);
  const idr = Number(rec?.[`${key}_idr`] || 0);
  const parts = [];
  if (cny > 0) parts.push(`¥ ${nfmt(cny)}`);
  if (idr > 0) parts.push(`Rp ${nfmt(idr)}`);
  return parts.join(' / ') || '-';
};

const Analytics: React.FC = () => {
  const intl = useIntl();
  const t = (id: string, values?: Record<string, any>) => intl.formatMessage({ id }, values);

  const [preset, setPreset] = useState<Preset>('this_week');
  const [range, setRange] = useState<[Dayjs, Dayjs]>(() => presetRange('this_week'));
  const [data, setData] = useState<any>(null);
  const [loading, setLoading] = useState(false);
  const [tab, setTab] = useState<'sales' | 'executor'>('sales');

  useEffect(() => {
    if (preset !== 'custom') setRange(presetRange(preset));
  }, [preset]);

  const load = async () => {
    setLoading(true);
    try {
      const res: any = await getAnalytics({
        start: range[0].format('YYYY-MM-DD'),
        end: range[1].format('YYYY-MM-DD'),
      });
      setData(res.data || null);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [range[0].valueOf(), range[1].valueOf()]);

  // 同步主币种到模块级变量，给 fmtIdr 用
  __analyticsPrimaryCcy = (data?.primary_currency === 'CNY') ? 'CNY' : 'IDR';

  const summary = data?.summary || {};
  const summaryPrev = data?.summary_prev || {};
  const summaryYoy = data?.summary_yoy || {};
  const trend: any[] = data?.trend || [];
  const bySales: any[] = data?.by_sales || [];
  const bySalesTeam: any[] = data?.by_sales_team || [];
  const byExecutor: any[] = data?.by_executor || [];
  const byExecutorTeam: any[] = data?.by_executor_team || [];

  const [trendMetric, setTrendMetric] = useState<'revenue' | 'new_opps_amount' | 'won_opps_amount' | 'new_opps_count' | 'won_opps_count' | 'completed_tasks'>('revenue');
  const trendMetrics = [
    { label: t('pages.analytics.trend.metric.revenue'), value: 'revenue' },
    { label: t('pages.analytics.trend.metric.newOppsAmount'), value: 'new_opps_amount' },
    { label: t('pages.analytics.trend.metric.wonOppsAmount'), value: 'won_opps_amount' },
    { label: t('pages.analytics.trend.metric.newOppsCount'), value: 'new_opps_count' },
    { label: t('pages.analytics.trend.metric.wonOppsCount'), value: 'won_opps_count' },
    { label: t('pages.analytics.trend.metric.completedTasks'), value: 'completed_tasks' },
  ];
  const isAmountMetric = ['revenue', 'new_opps_amount', 'won_opps_amount'].includes(trendMetric);

  const teamOptions = useMemo(() => {
    const set = new Set<string>();
    bySales.forEach((r) => r.team_name && set.add(r.team_name));
    return Array.from(set);
  }, [bySales]);

  // hover 计数 → 弹卡片列出商机名称 + 金额
  const renderOppCountCell = (count: number, list: any[], color?: string) => {
    const n = Number(count || 0);
    const cell = <span style={{ color, fontWeight: color ? 500 : undefined }}>{n}</span>;
    if (n === 0 || !Array.isArray(list) || list.length === 0) return cell;
    const content = (
      <List
        size="small"
        style={{ maxHeight: 320, overflow: 'auto', minWidth: 280 }}
        dataSource={list}
        renderItem={(o: any) => {
          const sym = o.currency === 'CNY' ? '¥' : 'Rp';
          return (
            <List.Item style={{ padding: '4px 0' }}>
              <div style={{ flex: 1, overflow: 'hidden', marginRight: 12 }}>
                <a
                  onClick={() => window.open(`/opportunities?oppId=${o.id}`, '_blank')}
                  style={{ display: 'block', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}
                  title={o.name}
                >
                  {o.name}
                </a>
                {o.customer_group_name ? (
                  <div style={{ color: '#999', fontSize: 12, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }} title={o.customer_group_name}>
                    {o.customer_group_name}
                  </div>
                ) : null}
              </div>
              <span style={{ color: '#888', whiteSpace: 'nowrap' }}>{sym} {nfmt(o.amount)}</span>
            </List.Item>
          );
        }}
      />
    );
    return (
      <Popover content={content} title={`共 ${n} 个`} placement="left" trigger="hover">
        <a style={{ color, fontWeight: 500 }}>{n}</a>
      </Popover>
    );
  };

  // ==== 销售列 ====
  const salesColumns: ProColumns<any>[] = [
    { title: t('pages.analytics.sales.col.name'), dataIndex: 'name', width: 120, fixed: 'left' },
    {
      title: t('pages.analytics.sales.col.team'),
      dataIndex: 'team_name',
      width: 130,
      filters: teamOptions.map((tn) => ({ text: tn, value: tn })),
      onFilter: (v, r) => r.team_name === v,
      render: (_, r) => r.team_name ? <Tag color="blue">{r.team_name}</Tag> : <Text type="secondary">-</Text>,
    },
    {
      title: t('pages.analytics.sales.col.role'),
      dataIndex: 'role',
      width: 100,
      render: (_, r) => (r.role === 'sales_manager' ? <Tag color="purple">{t('pages.analytics.sales.role.manager')}</Tag> : <Tag>{t('pages.analytics.sales.role.sales')}</Tag>),
    },
    {
      title: t('pages.analytics.sales.col.newOpps'),
      children: [
        {
          title: titleWithTip('新增数', NEW_OPPS_TIP),
          dataIndex: 'new_opps_count',
          width: 90,
          align: 'right',
          sorter: (a, b) => a.new_opps_count - b.new_opps_count,
          render: (_, r) => renderOppCountCell(r.new_opps_count, r.new_opps_list || []),
        },
        {
          title: t('pages.analytics.sales.col.amount'),
          dataIndex: 'new_opps_amount',
          width: 160,
          align: 'right',
          render: (_, r) => renderMulti(r, 'new_opps_amount'),
          sorter: (a, b) => a.new_opps_amount - b.new_opps_amount,
        },
      ],
    },
    {
      title: t('pages.analytics.sales.col.wonOpps'),
      children: [
        {
          title: titleWithTip('成交数', WON_OPPS_TIP),
          dataIndex: 'won_opps_count',
          width: 90,
          align: 'right',
          sorter: (a, b) => a.won_opps_count - b.won_opps_count,
          render: (_, r) => renderOppCountCell(r.won_opps_count, r.won_opps_list || [], '#52c41a'),
        },
        {
          title: t('pages.analytics.sales.col.wonAmount'),
          dataIndex: 'won_opps_amount',
          width: 180,
          align: 'right',
          render: (_, r) => <span style={{ color: '#52c41a', fontWeight: 500 }}>{renderMulti(r, 'won_opps_amount')}</span>,
          sorter: (a, b) => a.won_opps_amount - b.won_opps_amount,
        },
      ],
    },
    {
      title: t('pages.analytics.sales.col.revenue'),
      children: [
        {
          title: '执行中数量',
          dataIndex: 'in_progress_count',
          width: 100,
          align: 'right',
          sorter: (a, b) => (a.in_progress_count || 0) - (b.in_progress_count || 0),
          render: (_, r) => renderOppCountCell(r.in_progress_count, r.in_progress_list || [], '#fa8c16'),
        },
        {
          title: t('pages.analytics.sales.col.amount'),
          dataIndex: 'revenue',
          width: 160,
          align: 'right',
          render: (_, r) => <span style={{ color: '#1677ff', fontWeight: 500 }}>{renderMulti(r, 'revenue')}</span>,
          sorter: (a, b) => a.revenue - b.revenue,
        },
      ],
    },
    {
      title: (
        <Tooltip title={t('pages.analytics.sales.col.commissionTooltip')}>
          {t('pages.analytics.sales.col.commissionTitle')}
        </Tooltip>
      ),
      width: 240,
      align: 'right',
      render: (_, r) => (
        <div>
          <div>{renderMulti(r, 'commission_locked')}</div>
          <div style={{ color: '#888', fontSize: 12, marginTop: 2 }}>
            已发 {multiTotalText(r, 'commission_released')}
          </div>
        </div>
      ),
    },
  ];

  const salesTeamColumns: ProColumns<any>[] = [
    { title: t('pages.analytics.salesTeam.col.team'), dataIndex: 'team_name', width: 150 },
    { title: t('pages.analytics.salesTeam.col.manager'), dataIndex: 'manager_name', width: 120, render: (_, r) => r.manager_name || '-' },
    { title: t('pages.analytics.salesTeam.col.members'), dataIndex: 'members', width: 80, align: 'right' },
    { title: titleWithTip(t('pages.analytics.salesTeam.col.newOppsCount'), NEW_OPPS_TIP), dataIndex: 'new_opps_count', width: 120, align: 'right' },
    {
      title: t('pages.analytics.salesTeam.col.newAmount'),
      dataIndex: 'new_opps_amount',
      width: 160,
      align: 'right',
      render: (_, r) => renderMulti(r, 'new_opps_amount'),
    },
    { title: titleWithTip(t('pages.analytics.salesTeam.col.wonCount'), WON_OPPS_TIP), dataIndex: 'won_opps_count', width: 100, align: 'right' },
    {
      title: t('pages.analytics.salesTeam.col.wonAmount'),
      dataIndex: 'won_opps_amount',
      width: 180,
      align: 'right',
      render: (_, r) => <span style={{ color: '#52c41a', fontWeight: 500 }}>{renderMulti(r, 'won_opps_amount')}</span>,
    },
    {
      title: t('pages.analytics.salesTeam.col.revenue'),
      dataIndex: 'revenue',
      width: 180,
      align: 'right',
      render: (_, r) => <span style={{ color: '#1677ff', fontWeight: 500 }}>{renderMulti(r, 'revenue')}</span>,
    },
    {
      title: t('pages.analytics.salesTeam.col.commissionLocked'),
      dataIndex: 'commission_locked',
      width: 160,
      align: 'right',
      render: (_, r) => renderMulti(r, 'commission_locked'),
    },
  ];

  // ==== 执行列 ====
  const execTeamLabels: Record<string, string> = {
    '签证组': t('pages.analytics.exec.team.visa'),
    '法务组': t('pages.analytics.exec.team.legal'),
    '财税组': t('pages.analytics.exec.team.tax'),
    '中台': t('pages.analytics.exec.team.middle'),
  };
  const renderExecTeam = (label: string) => execTeamLabels[label] || label;

  const execColumns: ProColumns<any>[] = [
    { title: t('pages.analytics.exec.col.name'), dataIndex: 'name', width: 120, fixed: 'left' },
    {
      title: t('pages.analytics.exec.col.team'),
      dataIndex: 'team_label',
      width: 110,
      filters: ['签证组', '法务组', '财税组', '中台'].map((tn) => ({ text: renderExecTeam(tn), value: tn })),
      onFilter: (v, r) => r.team_label === v,
      render: (_, r) => <Tag color="geekblue">{renderExecTeam(r.team_label)}</Tag>,
    },
    {
      title: t('pages.analytics.exec.col.completed'),
      dataIndex: 'completed_count',
      width: 120,
      align: 'right',
      sorter: (a, b) => a.completed_count - b.completed_count,
      render: (_, r) => (
        <Text strong style={{ color: '#52c41a' }}>{r.completed_count}</Text>
      ),
    },
    {
      title: t('pages.analytics.exec.col.inProgress'),
      dataIndex: 'in_progress_count',
      width: 110,
      align: 'right',
      render: (_, r) =>
        r.in_progress_count > 0 ? (
          <Text style={{ color: '#fa8c16' }}>{r.in_progress_count}</Text>
        ) : (
          <Text type="secondary">0</Text>
        ),
    },
    {
      title: (
        <Tooltip title={t('pages.analytics.exec.col.avgDaysTooltip')}>
          {t('pages.analytics.exec.col.avgDaysTitle')}
        </Tooltip>
      ),
      dataIndex: 'avg_days',
      width: 130,
      align: 'right',
      render: (_, r) =>
        r.avg_days !== null && r.avg_days !== undefined ? (
          t('pages.analytics.exec.col.avgDaysValue', { days: r.avg_days.toFixed(1) })
        ) : (
          <Text type="secondary">-</Text>
        ),
      sorter: (a, b) => (a.avg_days || 0) - (b.avg_days || 0),
    },
    {
      title: (
        <Tooltip title={t('pages.analytics.exec.col.commissionTooltip')}>
          {t('pages.analytics.exec.col.commissionTitle')}
        </Tooltip>
      ),
      width: 220,
      align: 'right',
      render: (_, r) => (
        <div>
          <div>{fmtIdr(r.commission_locked)}</div>
          <div style={{ color: '#888', fontSize: 12 }}>
            {t('pages.analytics.sales.col.commissionReleased', { amount: fmtIdr(r.commission_released) })}
          </div>
        </div>
      ),
    },
  ];

  const execTeamColumns: ProColumns<any>[] = [
    { title: t('pages.analytics.exec.col.team'), dataIndex: 'team_label', width: 120, render: (_, r) => <Tag color="geekblue">{renderExecTeam(r.team_label)}</Tag> },
    { title: t('pages.analytics.execTeam.col.members'), dataIndex: 'members', width: 80, align: 'right' },
    { title: t('pages.analytics.execTeam.col.completed'), dataIndex: 'completed_count', width: 120, align: 'right' },
    { title: t('pages.analytics.execTeam.col.inProgress'), dataIndex: 'in_progress_count', width: 110, align: 'right' },
    {
      title: t('pages.analytics.execTeam.col.commissionLocked'),
      dataIndex: 'commission_locked',
      width: 140,
      align: 'right',
      render: (_, r) => fmtIdr(r.commission_locked),
    },
    {
      title: t('pages.analytics.execTeam.col.commissionReleased'),
      dataIndex: 'commission_released',
      width: 140,
      align: 'right',
      render: (_, r) => <Text style={{ color: '#52c41a' }}>{fmtIdr(r.commission_released)}</Text>,
    },
  ];

  return (
    <div>
      {/* 时间选择 */}
      <Card size="small" style={{ marginBottom: 16 }}>
        <Space size="middle" wrap>
          <Radio.Group
            optionType="button"
            buttonStyle="solid"
            value={preset}
            onChange={(e) => setPreset(e.target.value)}
            options={[
              { label: t('pages.analytics.preset.thisWeek'), value: 'this_week' },
              { label: t('pages.analytics.preset.lastWeek'), value: 'last_week' },
              { label: t('pages.analytics.preset.thisMonth'), value: 'this_month' },
              { label: t('pages.analytics.preset.lastMonth'), value: 'last_month' },
              { label: t('pages.analytics.preset.custom'), value: 'custom' },
            ]}
          />
          <RangePicker
            value={range}
            disabled={preset !== 'custom'}
            onChange={(v) => {
              if (!v || !v[0] || !v[1]) return;
              setRange([v[0] as Dayjs, v[1] as Dayjs]);
              setPreset('custom');
            }}
          />
          <Text type="secondary">
            {t('pages.analytics.range.label', { start: range[0].format('YYYY-MM-DD'), end: range[1].format('YYYY-MM-DD') })}
          </Text>
        </Space>
      </Card>

      {/* 总览卡片 */}
      <Row gutter={[12, 12]} style={{ marginBottom: 16 }}>
        <Col xs={12} sm={8} md={6}>
          <Card size="small" loading={loading}>
            <Statistic title={t('pages.analytics.stat.newOpps')} value={summary.new_opps_count || 0} />
            <div style={{ marginTop: 4, color: '#888', fontSize: 12 }}>
              {renderDual(summary.new_opps_amount || 0, summary.new_opps_amount_cny || 0)}
            </div>
            <div style={{ marginTop: 6, display: 'flex', flexDirection: 'column', gap: 2 }}>
              <DeltaTag label={t('pages.analytics.label.qoq')} cur={summary.new_opps_count} prev={summaryPrev.new_opps_count} />
              <DeltaTag label={t('pages.analytics.label.yoy')} cur={summary.new_opps_count} prev={summaryYoy.new_opps_count} />
            </div>
          </Card>
        </Col>
        <Col xs={12} sm={8} md={6}>
          <Card size="small" loading={loading}>
            <Statistic
              title={t('pages.analytics.stat.wonOpps')}
              value={summary.won_opps_count || 0}
              valueStyle={{ color: '#52c41a' }}
            />
            <div style={{ marginTop: 4, color: '#888', fontSize: 12 }}>
              {renderDual(summary.won_opps_amount || 0, summary.won_opps_amount_cny || 0)}
            </div>
            <div style={{ marginTop: 6, display: 'flex', flexDirection: 'column', gap: 2 }}>
              <DeltaTag label={t('pages.analytics.label.qoq')} cur={summary.won_opps_amount} prev={summaryPrev.won_opps_amount} />
              <DeltaTag label={t('pages.analytics.label.yoy')} cur={summary.won_opps_amount} prev={summaryYoy.won_opps_amount} />
            </div>
          </Card>
        </Col>
        <Col xs={12} sm={8} md={6}>
          <Card size="small" loading={loading}>
            <div style={{ color: 'rgba(0,0,0,0.45)', fontSize: 14 }}>{t('pages.analytics.stat.revenue')}</div>
            <div style={{ color: '#1677ff', fontSize: 18, fontWeight: 500, marginTop: 4, lineHeight: 1.35 }}>
              {renderDual(summary.revenue || 0, summary.revenue_cny || 0)}
            </div>
            <div style={{ marginTop: 6, display: 'flex', flexDirection: 'column', gap: 2 }}>
              <DeltaTag label={t('pages.analytics.label.qoq')} cur={summary.revenue} prev={summaryPrev.revenue} />
              <DeltaTag label={t('pages.analytics.label.yoy')} cur={summary.revenue} prev={summaryYoy.revenue} />
            </div>
          </Card>
        </Col>
        <Col xs={12} sm={8} md={6}>
          <Card size="small" loading={loading}>
            <Statistic
              title={t('pages.analytics.stat.completedTasks')}
              value={summary.completed_tasks || 0}
            />
            <div style={{ marginTop: 4, color: '#888', fontSize: 12 }}>
              {t('pages.analytics.stat.inProgressTasks', { count: summary.in_progress_tasks || 0 })}
            </div>
            <div style={{ marginTop: 6, display: 'flex', flexDirection: 'column', gap: 2 }}>
              <DeltaTag label={t('pages.analytics.label.qoq')} cur={summary.completed_tasks} prev={summaryPrev.completed_tasks} />
              <DeltaTag label={t('pages.analytics.label.yoy')} cur={summary.completed_tasks} prev={summaryYoy.completed_tasks} />
            </div>
          </Card>
        </Col>
        <Col xs={12} sm={8} md={6}>
          <Card size="small" loading={loading}>
            <Statistic
              title={t('pages.analytics.stat.salesCommissionLocked')}
              value={summary.sales_commission_locked || 0}
              prefix="IDR"
              precision={0}
            />
            <div style={{ marginTop: 4, color: '#888', fontSize: 12 }}>
              {t('pages.analytics.stat.released', { amount: fmtIdr(summary.sales_commission_released || 0) })}
            </div>
            <div style={{ marginTop: 6, display: 'flex', flexDirection: 'column', gap: 2 }}>
              <DeltaTag label={t('pages.analytics.label.qoq')} cur={summary.sales_commission_locked} prev={summaryPrev.sales_commission_locked} />
              <DeltaTag label={t('pages.analytics.label.yoy')} cur={summary.sales_commission_locked} prev={summaryYoy.sales_commission_locked} />
            </div>
          </Card>
        </Col>
        <Col xs={12} sm={8} md={6}>
          <Card size="small" loading={loading}>
            <Statistic
              title={t('pages.analytics.stat.executorCommissionLocked')}
              value={summary.executor_commission_locked || 0}
              prefix="IDR"
              precision={0}
            />
            <div style={{ marginTop: 4, color: '#888', fontSize: 12 }}>
              {t('pages.analytics.stat.released', { amount: fmtIdr(summary.executor_commission_released || 0) })}
            </div>
            <div style={{ marginTop: 6, display: 'flex', flexDirection: 'column', gap: 2 }}>
              <DeltaTag label={t('pages.analytics.label.qoq')} cur={summary.executor_commission_locked} prev={summaryPrev.executor_commission_locked} />
              <DeltaTag label={t('pages.analytics.label.yoy')} cur={summary.executor_commission_locked} prev={summaryYoy.executor_commission_locked} />
            </div>
          </Card>
        </Col>
      </Row>

      {/* 趋势图 */}
      <Card
        size="small"
        style={{ marginBottom: 16 }}
        title={t('pages.analytics.trend.title')}
        extra={
          <Segmented
            size="small"
            value={trendMetric}
            onChange={(v) => setTrendMetric(v as any)}
            options={trendMetrics}
          />
        }
      >
        {trend.length === 0 ? (
          <div style={{ padding: 40, textAlign: 'center', color: '#999' }}>{t('pages.analytics.trend.empty')}</div>
        ) : (
          <div style={{ width: '100%', height: 280 }}>
            <ResponsiveContainer>
              <LineChart data={trend} margin={{ top: 8, right: 16, left: 0, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#eee" />
                <XAxis dataKey="date" tickFormatter={(v) => v.slice(5)} />
                <YAxis
                  tickFormatter={(v) =>
                    isAmountMetric ? `${(v / 1_000_000).toFixed(1)}M` : String(v)
                  }
                  width={60}
                />
                <RcTooltip
                  formatter={(v: any, name: any) => {
                    const isCny = String(name).includes('CNY') || String(name).endsWith('(¥)');
                    if (isAmountMetric) return [`${isCny ? '¥' : 'Rp'} ${nfmt(Number(v) || 0)}`, name];
                    return [v, name];
                  }}
                  labelFormatter={(l) => l}
                />
                <Legend />
                <Line
                  type="monotone"
                  dataKey={trendMetric}
                  name={`${trendMetrics.find((m) => m.value === trendMetric)?.label || ''}${isAmountMetric ? ' (Rp)' : ''}`}
                  stroke={isAmountMetric ? '#1677ff' : '#52c41a'}
                  strokeWidth={2}
                  dot={{ r: 3 }}
                  activeDot={{ r: 5 }}
                />
                {isAmountMetric && (
                  <Line
                    type="monotone"
                    dataKey={`${trendMetric}_cny`}
                    name={`${trendMetrics.find((m) => m.value === trendMetric)?.label || ''} (¥)`}
                    stroke="#fa8c16"
                    strokeWidth={2}
                    dot={{ r: 3 }}
                    activeDot={{ r: 5 }}
                  />
                )}
              </LineChart>
            </ResponsiveContainer>
          </div>
        )}
        <div style={{ marginTop: 8, fontSize: 12, color: '#888' }}>
          {t('pages.analytics.trend.compare', {
            qoqStart: data?.prev_range?.start,
            qoqEnd: data?.prev_range?.end,
            yoqStart: data?.yoy_range?.start,
            yoqEnd: data?.yoy_range?.end,
          })}
        </div>
      </Card>

      {data?.currency_note && (
        <Alert
          type="info"
          showIcon
          message={data.currency_note}
          style={{ marginBottom: 12 }}
        />
      )}

      <Tabs
        activeKey={tab}
        onChange={(k) => setTab(k as any)}
        items={[
          { key: 'sales', label: t('pages.analytics.tab.sales') },
          { key: 'executor', label: t('pages.analytics.tab.executor') },
        ]}
      />

      {tab === 'sales' ? (
        <>
          <div style={{ margin: '8px 0 6px 0' }}>
            <Text strong>{t('pages.analytics.section.byTeam')}</Text>
          </div>
          <ProTable
            search={false}
            options={false}
            pagination={false}
            columns={salesTeamColumns}
            dataSource={bySalesTeam}
            loading={loading}
            rowKey="team_id"
            size="small"
            style={{ marginBottom: 16 }}
            scroll={{ x: 1200 }}
          />
          <div style={{ margin: '8px 0 6px 0' }}>
            <Text strong>{t('pages.analytics.section.byPerson')}</Text>
          </div>
          <ProTable
            search={false}
            options={false}
            pagination={{ pageSize: 30 }}
            columns={salesColumns}
            dataSource={bySales}
            loading={loading}
            rowKey="user_id"
            size="small"
            scroll={{ x: 1400 }}
          />
        </>
      ) : (
        <>
          <div style={{ margin: '8px 0 6px 0' }}>
            <Text strong>{t('pages.analytics.section.byGroup')}</Text>
          </div>
          <ProTable
            search={false}
            options={false}
            pagination={false}
            columns={execTeamColumns}
            dataSource={byExecutorTeam}
            loading={loading}
            rowKey="team_label"
            size="small"
            style={{ marginBottom: 16 }}
            scroll={{ x: 900 }}
          />
          <div style={{ margin: '8px 0 6px 0' }}>
            <Text strong>{t('pages.analytics.section.byPerson')}</Text>
          </div>
          <ProTable
            search={false}
            options={false}
            pagination={{ pageSize: 30 }}
            columns={execColumns}
            dataSource={byExecutor}
            loading={loading}
            rowKey="user_id"
            size="small"
            scroll={{ x: 1100 }}
          />
        </>
      )}
    </div>
  );
};

export default Analytics;
