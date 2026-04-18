import { getAnalytics } from '@/services/api';
import type { ProColumns } from '@ant-design/pro-components';
import { ProTable } from '@ant-design/pro-components';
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
import { ArrowUpOutlined, ArrowDownOutlined } from '@ant-design/icons';

dayjs.extend(isoWeek);

const { Text } = Typography;
const { RangePicker } = DatePicker;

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
  const d = delta(cur, prev);
  if (d.sign === 'flat') {
    return <Text style={{ color: '#999', fontSize: 12 }}>{label}：持平</Text>;
  }
  const color = d.sign === 'up' ? '#52c41a' : '#ff4d4f';
  const Icon = d.sign === 'up' ? ArrowUpOutlined : ArrowDownOutlined;
  return (
    <Text style={{ color, fontSize: 12 }}>
      {label}：<Icon /> {d.pct === null ? '新增' : `${Math.abs(d.pct).toFixed(1)}%`}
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

const fmtIdr = (v: number) =>
  `IDR ${Number(v || 0).toLocaleString(undefined, { maximumFractionDigits: 0 })}`;

const Analytics: React.FC = () => {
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
    { label: '回款', value: 'revenue' },
    { label: '新增商机金额', value: 'new_opps_amount' },
    { label: '成交商机金额', value: 'won_opps_amount' },
    { label: '新增商机数', value: 'new_opps_count' },
    { label: '成交商机数', value: 'won_opps_count' },
    { label: '完成任务', value: 'completed_tasks' },
  ];
  const isAmountMetric = ['revenue', 'new_opps_amount', 'won_opps_amount'].includes(trendMetric);

  const teamOptions = useMemo(() => {
    const set = new Set<string>();
    bySales.forEach((r) => r.team_name && set.add(r.team_name));
    return Array.from(set);
  }, [bySales]);

  // ==== 销售列 ====
  const salesColumns: ProColumns<any>[] = [
    { title: '销售', dataIndex: 'name', width: 120, fixed: 'left' },
    {
      title: '团队',
      dataIndex: 'team_name',
      width: 130,
      filters: teamOptions.map((t) => ({ text: t, value: t })),
      onFilter: (v, r) => r.team_name === v,
      render: (_, r) => r.team_name ? <Tag color="blue">{r.team_name}</Tag> : <Text type="secondary">-</Text>,
    },
    {
      title: '角色',
      dataIndex: 'role',
      width: 100,
      render: (_, r) => (r.role === 'sales_manager' ? <Tag color="purple">经理</Tag> : <Tag>销售</Tag>),
    },
    {
      title: '新增商机',
      children: [
        { title: '数', dataIndex: 'new_opps_count', width: 70, align: 'right', sorter: (a, b) => a.new_opps_count - b.new_opps_count },
        {
          title: '金额',
          dataIndex: 'new_opps_amount',
          width: 140,
          align: 'right',
          render: (_, r) => fmtIdr(r.new_opps_amount),
          sorter: (a, b) => a.new_opps_amount - b.new_opps_amount,
        },
      ],
    },
    {
      title: '成交商机',
      children: [
        { title: '数', dataIndex: 'won_opps_count', width: 70, align: 'right', sorter: (a, b) => a.won_opps_count - b.won_opps_count },
        {
          title: '金额',
          dataIndex: 'won_opps_amount',
          width: 140,
          align: 'right',
          render: (_, r) => (
            <Text strong style={{ color: '#52c41a' }}>{fmtIdr(r.won_opps_amount)}</Text>
          ),
          sorter: (a, b) => a.won_opps_amount - b.won_opps_amount,
        },
      ],
    },
    {
      title: '回款',
      dataIndex: 'revenue',
      width: 140,
      align: 'right',
      render: (_, r) => (
        <Text strong style={{ color: '#1677ff' }}>{fmtIdr(r.revenue)}</Text>
      ),
      sorter: (a, b) => a.revenue - b.revenue,
    },
    {
      title: (
        <Tooltip title="应发 = 本期锁定的提成；已发 = 本期批次已结算打款">
          提成（应发 / 已发）
        </Tooltip>
      ),
      width: 220,
      align: 'right',
      render: (_, r) => (
        <div>
          <div>{fmtIdr(r.commission_locked)}</div>
          <div style={{ color: '#888', fontSize: 12 }}>
            已发 {fmtIdr(r.commission_released)}
          </div>
        </div>
      ),
    },
  ];

  const salesTeamColumns: ProColumns<any>[] = [
    { title: '团队', dataIndex: 'team_name', width: 150 },
    { title: '经理', dataIndex: 'manager_name', width: 120, render: (_, r) => r.manager_name || '-' },
    { title: '成员数', dataIndex: 'members', width: 80, align: 'right' },
    { title: '新增商机数', dataIndex: 'new_opps_count', width: 100, align: 'right' },
    {
      title: '新增金额',
      dataIndex: 'new_opps_amount',
      width: 150,
      align: 'right',
      render: (_, r) => fmtIdr(r.new_opps_amount),
    },
    { title: '成交数', dataIndex: 'won_opps_count', width: 80, align: 'right' },
    {
      title: '成交金额',
      dataIndex: 'won_opps_amount',
      width: 150,
      align: 'right',
      render: (_, r) => (
        <Text strong style={{ color: '#52c41a' }}>{fmtIdr(r.won_opps_amount)}</Text>
      ),
    },
    {
      title: '回款',
      dataIndex: 'revenue',
      width: 150,
      align: 'right',
      render: (_, r) => <Text strong style={{ color: '#1677ff' }}>{fmtIdr(r.revenue)}</Text>,
    },
    {
      title: '提成合计（应发）',
      dataIndex: 'commission_locked',
      width: 150,
      align: 'right',
      render: (_, r) => fmtIdr(r.commission_locked),
    },
  ];

  // ==== 执行列 ====
  const execColumns: ProColumns<any>[] = [
    { title: '执行人', dataIndex: 'name', width: 120, fixed: 'left' },
    {
      title: '组',
      dataIndex: 'team_label',
      width: 100,
      filters: ['签证组', '法务组', '财税组', '中台'].map((t) => ({ text: t, value: t })),
      onFilter: (v, r) => r.team_label === v,
      render: (_, r) => <Tag color="geekblue">{r.team_label}</Tag>,
    },
    {
      title: '本期完成任务',
      dataIndex: 'completed_count',
      width: 120,
      align: 'right',
      sorter: (a, b) => a.completed_count - b.completed_count,
      render: (_, r) => (
        <Text strong style={{ color: '#52c41a' }}>{r.completed_count}</Text>
      ),
    },
    {
      title: '在处理任务',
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
        <Tooltip title="本期完成的任务从分配到完成的平均天数">
          平均交付天数
        </Tooltip>
      ),
      dataIndex: 'avg_days',
      width: 130,
      align: 'right',
      render: (_, r) =>
        r.avg_days !== null && r.avg_days !== undefined ? (
          `${r.avg_days.toFixed(1)} 天`
        ) : (
          <Text type="secondary">-</Text>
        ),
      sorter: (a, b) => (a.avg_days || 0) - (b.avg_days || 0),
    },
    {
      title: (
        <Tooltip title="应发 = 本期锁定的绩效；已发 = 本期批次已结算">
          绩效（应发 / 已发）
        </Tooltip>
      ),
      width: 220,
      align: 'right',
      render: (_, r) => (
        <div>
          <div>{fmtIdr(r.commission_locked)}</div>
          <div style={{ color: '#888', fontSize: 12 }}>
            已发 {fmtIdr(r.commission_released)}
          </div>
        </div>
      ),
    },
  ];

  const execTeamColumns: ProColumns<any>[] = [
    { title: '组', dataIndex: 'team_label', width: 120, render: (_, r) => <Tag color="geekblue">{r.team_label}</Tag> },
    { title: '成员数', dataIndex: 'members', width: 80, align: 'right' },
    { title: '本期完成任务', dataIndex: 'completed_count', width: 120, align: 'right' },
    { title: '在处理任务', dataIndex: 'in_progress_count', width: 110, align: 'right' },
    {
      title: '应发绩效',
      dataIndex: 'commission_locked',
      width: 140,
      align: 'right',
      render: (_, r) => fmtIdr(r.commission_locked),
    },
    {
      title: '已发绩效',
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
              { label: '本周', value: 'this_week' },
              { label: '上周', value: 'last_week' },
              { label: '本月', value: 'this_month' },
              { label: '上月', value: 'last_month' },
              { label: '自定义', value: 'custom' },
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
            区间：{range[0].format('YYYY-MM-DD')} ~ {range[1].format('YYYY-MM-DD')}
          </Text>
        </Space>
      </Card>

      {/* 总览卡片 */}
      <Row gutter={[12, 12]} style={{ marginBottom: 16 }}>
        <Col xs={12} sm={8} md={6}>
          <Card size="small" loading={loading}>
            <Statistic title="新增商机" value={summary.new_opps_count || 0} suffix="个" />
            <div style={{ marginTop: 4, color: '#888', fontSize: 12 }}>
              {fmtIdr(summary.new_opps_amount || 0)}
            </div>
            <div style={{ marginTop: 6, display: 'flex', flexDirection: 'column', gap: 2 }}>
              <DeltaTag label="环比" cur={summary.new_opps_count} prev={summaryPrev.new_opps_count} />
              <DeltaTag label="同比" cur={summary.new_opps_count} prev={summaryYoy.new_opps_count} />
            </div>
          </Card>
        </Col>
        <Col xs={12} sm={8} md={6}>
          <Card size="small" loading={loading}>
            <Statistic
              title="成交商机"
              value={summary.won_opps_count || 0}
              suffix="个"
              valueStyle={{ color: '#52c41a' }}
            />
            <div style={{ marginTop: 4, color: '#888', fontSize: 12 }}>
              {fmtIdr(summary.won_opps_amount || 0)}
            </div>
            <div style={{ marginTop: 6, display: 'flex', flexDirection: 'column', gap: 2 }}>
              <DeltaTag label="环比" cur={summary.won_opps_amount} prev={summaryPrev.won_opps_amount} />
              <DeltaTag label="同比" cur={summary.won_opps_amount} prev={summaryYoy.won_opps_amount} />
            </div>
          </Card>
        </Col>
        <Col xs={12} sm={8} md={6}>
          <Card size="small" loading={loading}>
            <Statistic
              title="回款"
              value={summary.revenue || 0}
              prefix="IDR"
              precision={0}
              valueStyle={{ color: '#1677ff' }}
            />
            <div style={{ marginTop: 6, display: 'flex', flexDirection: 'column', gap: 2 }}>
              <DeltaTag label="环比" cur={summary.revenue} prev={summaryPrev.revenue} />
              <DeltaTag label="同比" cur={summary.revenue} prev={summaryYoy.revenue} />
            </div>
          </Card>
        </Col>
        <Col xs={12} sm={8} md={6}>
          <Card size="small" loading={loading}>
            <Statistic
              title="完成任务"
              value={summary.completed_tasks || 0}
              suffix="个"
            />
            <div style={{ marginTop: 4, color: '#888', fontSize: 12 }}>
              在处理 {summary.in_progress_tasks || 0}
            </div>
            <div style={{ marginTop: 6, display: 'flex', flexDirection: 'column', gap: 2 }}>
              <DeltaTag label="环比" cur={summary.completed_tasks} prev={summaryPrev.completed_tasks} />
              <DeltaTag label="同比" cur={summary.completed_tasks} prev={summaryYoy.completed_tasks} />
            </div>
          </Card>
        </Col>
        <Col xs={12} sm={8} md={6}>
          <Card size="small" loading={loading}>
            <Statistic
              title="销售提成（应发）"
              value={summary.sales_commission_locked || 0}
              prefix="IDR"
              precision={0}
            />
            <div style={{ marginTop: 4, color: '#888', fontSize: 12 }}>
              已发 {fmtIdr(summary.sales_commission_released || 0)}
            </div>
            <div style={{ marginTop: 6, display: 'flex', flexDirection: 'column', gap: 2 }}>
              <DeltaTag label="环比" cur={summary.sales_commission_locked} prev={summaryPrev.sales_commission_locked} />
              <DeltaTag label="同比" cur={summary.sales_commission_locked} prev={summaryYoy.sales_commission_locked} />
            </div>
          </Card>
        </Col>
        <Col xs={12} sm={8} md={6}>
          <Card size="small" loading={loading}>
            <Statistic
              title="执行绩效（应发）"
              value={summary.executor_commission_locked || 0}
              prefix="IDR"
              precision={0}
            />
            <div style={{ marginTop: 4, color: '#888', fontSize: 12 }}>
              已发 {fmtIdr(summary.executor_commission_released || 0)}
            </div>
            <div style={{ marginTop: 6, display: 'flex', flexDirection: 'column', gap: 2 }}>
              <DeltaTag label="环比" cur={summary.executor_commission_locked} prev={summaryPrev.executor_commission_locked} />
              <DeltaTag label="同比" cur={summary.executor_commission_locked} prev={summaryYoy.executor_commission_locked} />
            </div>
          </Card>
        </Col>
      </Row>

      {/* 趋势图 */}
      <Card
        size="small"
        style={{ marginBottom: 16 }}
        title="日度趋势"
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
          <div style={{ padding: 40, textAlign: 'center', color: '#999' }}>暂无数据</div>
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
                  formatter={(v: any) =>
                    isAmountMetric ? [fmtIdr(v), trendMetrics.find((m) => m.value === trendMetric)?.label] : [v, trendMetrics.find((m) => m.value === trendMetric)?.label]
                  }
                  labelFormatter={(l) => l}
                />
                <Legend />
                <Line
                  type="monotone"
                  dataKey={trendMetric}
                  name={trendMetrics.find((m) => m.value === trendMetric)?.label || ''}
                  stroke={isAmountMetric ? '#1677ff' : '#52c41a'}
                  strokeWidth={2}
                  dot={{ r: 3 }}
                  activeDot={{ r: 5 }}
                />
              </LineChart>
            </ResponsiveContainer>
          </div>
        )}
        <div style={{ marginTop: 8, fontSize: 12, color: '#888' }}>
          对比区间 · 环比 {data?.prev_range?.start}~{data?.prev_range?.end} · 同比 {data?.yoy_range?.start}~{data?.yoy_range?.end}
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
          { key: 'sales', label: '销售' },
          { key: 'executor', label: '执行' },
        ]}
      />

      {tab === 'sales' ? (
        <>
          <div style={{ margin: '8px 0 6px 0' }}>
            <Text strong>按团队汇总</Text>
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
            <Text strong>按个人排行</Text>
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
            <Text strong>按组汇总</Text>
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
            <Text strong>按个人排行</Text>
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
