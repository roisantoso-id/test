import { getDashboardStats, confirmOpportunityPayment } from '@/services/api';
import { ProCard } from '@ant-design/pro-components';
import { useRequest, history, useIntl } from '@umijs/max';
import { Col, Row, Table, Tag, Spin, Progress, Card, Typography, Tooltip, Badge, Empty, List, Avatar, Modal, Input, Button, Select, Space, message } from 'antd';
import {
  DollarOutlined, RiseOutlined, FallOutlined,
  FundProjectionScreenOutlined, FilterOutlined,
  TrophyOutlined, AlertOutlined, CarryOutOutlined,
  CheckCircleOutlined, FileTextOutlined, WarningOutlined, TeamOutlined,
} from '@ant-design/icons';
import React, { useState } from 'react';

const { Text, Title } = Typography;

const formatIDR = (v: number) => {
  if (!v) return '0';
  if (v >= 1_000_000_000) return `${(v / 1_000_000_000).toFixed(2)}B`;
  if (v >= 1_000_000) return `${(v / 1_000_000).toFixed(1)}JT`; // Juta = 百万
  if (v >= 1_000) return `${(v / 1_000).toFixed(1)}K`;
  return String(Math.round(v));
};
const formatCNY = (v: number) => {
  if (!v) return '0';
  if (v >= 100_000_000) return `${(v / 100_000_000).toFixed(2)}亿`;
  if (v >= 10_000) return `${(v / 10_000).toFixed(1)}万`;
  return String(Math.round(v));
};
// 双币种显示：IDR 在前、CNY 在后；为 0 一侧省略；都为 0 显示 "0"
const formatMoney = (idr: number, cny: number) => {
  const a = idr ? `Rp ${formatIDR(idr)}` : '';
  const b = cny ? `¥ ${formatCNY(cny)}` : '';
  if (!a && !b) return '0';
  if (a && b) return `${a} / ${b}`;
  return a || b;
};

const Dashboard: React.FC = () => {
  const intl = useIntl();
  const T = (id: string) => intl.formatMessage({ id });
  const [topSalesMonth, setTopSalesMonth] = useState<string>(() => {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
  });
  const [execRankingMonth, setExecRankingMonth] = useState<string>(() => {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
  });
  const [execRankingTeam, setExecRankingTeam] = useState<string>('');
  const { data, loading } = useRequest(
    () => getDashboardStats({ topSalesMonth, execRankingMonth, execRankingTeam }),
    { refreshDeps: [topSalesMonth, execRankingMonth, execRankingTeam] },
  );
  // umi useRequest may auto-unwrap {success,data}; fall back to raw if already unwrapped
  const stats: any = (data as any)?.data ?? data;

  // 0% 首款审批 Modal 状态 — 必须放在任何条件 return 之前，避免 hook 数量在两次渲染之间变化（React #310）
  const [approveOpen, setApproveOpen] = useState(false);
  const [approveTarget, setApproveTarget] = useState<any>(null);
  const [approveNotes, setApproveNotes] = useState('');
  const [approving, setApproving] = useState(false);

  // 只在首屏加载时显示满屏 Spin；后续切月份/部门 ajax 刷新，不卸载页面避免跳到顶部
  if (loading && !stats) return <Spin size="large" style={{ display: 'block', margin: '100px auto' }} />;

  const oppByStatus = stats?.oppByStatus || {};
  const oppValueByStatus = stats?.oppValueByStatus || {};
  const oppValueByStatusCNY = stats?.oppValueByStatusCNY || {};
  const oppTotal = stats?.oppTotal || 0;
  const pipelineValue = stats?.pipelineValue || 0;
  const pipelineValueCNY = stats?.pipelineValueCNY || 0;
  const totalRevenue = stats?.totalRevenue || 0;
  const totalRevenueCNY = stats?.totalRevenueCNY || 0;
  const monthlyRevenue = stats?.monthlyRevenue || [];
  const deliveryByStatus = stats?.deliveryByStatus || {};
  const deliveryTotal = stats?.deliveryTotal || 0;
  const deliveryCompletionRate = stats?.deliveryCompletionRate || 0;
  const overdueTasks = stats?.overdueTasks || [];
  const overdueCount = stats?.overdueCount || 0;
  const topSalesByRevenue = stats?.topSalesByRevenue || [];
  const execRanking: any[] = stats?.execRanking || [];
  const pendingPayments = stats?.pendingPayments || [];
  const pendingFinalPayments = stats?.pendingFinalPayments || [];
  const customersWithoutOpp = stats?.customersWithoutOpp || [];
  const unconvertedOpportunities = stats?.unconvertedOpportunities || [];
  const myZeroAdvancePending = stats?.myZeroAdvancePending || [];

  const openApprove = (p: any) => {
    setApproveTarget(p);
    setApproveNotes('');
    setApproveOpen(true);
  };
  const submitApprove = async () => {
    if (!approveTarget) return;
    setApproving(true);
    try {
      const res: any = await confirmOpportunityPayment({
        id: approveTarget.payment_id,
        actual_amount: 0,
        confirmation_notes: approveNotes ? `[0% 首款审批] ${approveNotes}` : '[0% 首款审批] 同意进入交付',
      });
      if (res?.success) {
        message.success('已通过审批，销售可点"确认开始交付"了');
        setApproveOpen(false);
        // 重新拉仪表盘数据，带审批的卡片会自动刷新
        window.location.reload();
      } else {
        message.error(res?.errorMessage || '审批失败');
      }
    } catch (e: any) {
      message.error(e?.message || '审批请求异常');
    } finally {
      setApproving(false);
    }
  };
  const recentDailyReports = stats?.recentDailyReports || [];
  const recentOppFollowups = stats?.recentOppFollowups || [];
  const revenueThisMonth = stats?.revenueThisMonth || 0;
  const revenueThisMonthCNY = stats?.revenueThisMonthCNY || 0;
  const revenueGrowth = stats?.revenueGrowth || 0;
  const wonThisMonthCount = stats?.wonThisMonthCount || 0;
  const wonThisMonthAmount = stats?.wonThisMonthAmount || 0;
  const wonThisMonthAmountCNY = stats?.wonThisMonthAmountCNY || 0;
  const newCustomersThisMonth = stats?.newCustomersThisMonth || 0;
  const newOppsThisMonth = stats?.newOppsThisMonth || 0;
  const maxMonthly = Math.max(...monthlyRevenue.map((m: any) => (m.amount || 0) + (m.amount_cny || 0) * 2300), 1);

  // Conversion funnel: 客户 → 商机 → 成交
  const customerCount = stats?.customerCount || 0;
  const completedCount = stats?.deliveredCompletedCount || 0;
  const awaitingPaymentCount = stats?.deliveredAwaitingCount || 0;
  const wonCount = completedCount + awaitingPaymentCount;
  const customerToOpp = customerCount > 0 ? Math.round((oppTotal / customerCount) * 100) : 0;
  const oppToWon = oppTotal > 0 ? Math.round((wonCount / oppTotal) * 100) : 0;
  const recentOpportunities = stats?.recentOpportunities || [];
  const recentCustomers = stats?.recentCustomers || [];

  const stageMeta: Record<string, { label: string; color: string }> = {
    developing: { label: '开发中', color: '#1890ff' },
    delivering: { label: '交付中', color: '#faad14' },
    pending_payment: { label: '待回款', color: '#fa8c16' },
    completed: { label: '已完成', color: '#52c41a' },
  };

  const deliveryMeta: Record<string, { label: string; color: any }> = {
    awaiting_assignment: { label: '待分配', color: 'default' },
    assigned: { label: '已分配', color: 'processing' },
    in_progress: { label: '进行中', color: 'warning' },
    completed: { label: '已完成', color: 'success' },
    rejected: { label: '已拒绝', color: 'error' },
  };

  return (
    <div>
      {/* ====== KPI Row 1: Overall scale ====== */}
      <Row gutter={[16, 16]}>
        <Col xs={12} sm={12} lg={6}>
          <Card hoverable bodyStyle={{ padding: 20 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
              <div>
                <Text type="secondary" style={{ fontSize: 13 }}>客户总数</Text>
                <Title level={3} style={{ margin: '4px 0 0', color: '#722ed1' }}>{customerCount}</Title>
                <div style={{ marginTop: 6, fontSize: 12 }}>
                  <Text type="secondary">本月新增 {newCustomersThisMonth}</Text>
                </div>
              </div>
              <div style={{ width: 44, height: 44, borderRadius: 10, background: '#f9f0ff', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                <TeamOutlined style={{ fontSize: 22, color: '#722ed1' }} />
              </div>
            </div>
          </Card>
        </Col>
        <Col xs={12} sm={12} lg={6}>
          <Card hoverable bodyStyle={{ padding: 20 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
              <div>
                <Text type="secondary" style={{ fontSize: 13 }}>商机总数</Text>
                <Title level={3} style={{ margin: '4px 0 0', color: '#1890ff' }}>{oppTotal}</Title>
                <div style={{ marginTop: 6, fontSize: 12 }}>
                  <Text type="secondary">开发 {oppByStatus.developing || 0} · 交付 {oppByStatus.delivering || 0}</Text>
                </div>
              </div>
              <div style={{ width: 44, height: 44, borderRadius: 10, background: '#e6f4ff', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                <FundProjectionScreenOutlined style={{ fontSize: 22, color: '#1890ff' }} />
              </div>
            </div>
          </Card>
        </Col>
        <Col xs={12} sm={12} lg={6}>
          <Card hoverable bodyStyle={{ padding: 20 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
              <div>
                <Text type="secondary" style={{ fontSize: 13 }}>累计成交</Text>
                <Title level={3} style={{ margin: '4px 0 0', color: '#52c41a' }}>{wonCount}</Title>
                <div style={{ marginTop: 6, fontSize: 12 }}>
                  <Text type="secondary">已完成 {completedCount} · 待回款 {awaitingPaymentCount}</Text>
                </div>
              </div>
              <div style={{ width: 44, height: 44, borderRadius: 10, background: '#f6ffed', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                <CheckCircleOutlined style={{ fontSize: 22, color: '#52c41a' }} />
              </div>
            </div>
          </Card>
        </Col>
        <Col xs={12} sm={12} lg={6}>
          <Card hoverable bodyStyle={{ padding: 20 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
              <div>
                <Text type="secondary" style={{ fontSize: 13 }}>累计营收</Text>
                <Title level={3} style={{ margin: '4px 0 0', color: '#faad14' }}>{formatMoney(totalRevenue, totalRevenueCNY)}</Title>
                <div style={{ marginTop: 6, fontSize: 12 }}>
                  <Text type="secondary">全部回款 (IDR / CNY)</Text>
                </div>
              </div>
              <div style={{ width: 44, height: 44, borderRadius: 10, background: '#fffbe6', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                <DollarOutlined style={{ fontSize: 22, color: '#faad14' }} />
              </div>
            </div>
          </Card>
        </Col>
      </Row>

      {/* ====== KPI Row 2: This month / pipeline / overdue ====== */}
      <Row gutter={[16, 16]} style={{ marginTop: 16 }}>
        <Col xs={12} sm={12} lg={6}>
          <Card hoverable bodyStyle={{ padding: 20 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
              <div>
                <Text type="secondary" style={{ fontSize: 13 }}>本月营收</Text>
                <Title level={3} style={{ margin: '4px 0 0', color: '#faad14' }}>{formatMoney(revenueThisMonth, revenueThisMonthCNY)}</Title>
                <div style={{ marginTop: 6, fontSize: 12 }}>
                  {revenueGrowth >= 0 ? (
                    <Text type="success"><RiseOutlined /> {revenueGrowth}% 环比</Text>
                  ) : (
                    <Text type="danger"><FallOutlined /> {Math.abs(revenueGrowth)}% 环比</Text>
                  )}
                </div>
              </div>
              <div style={{ width: 44, height: 44, borderRadius: 10, background: '#fffbe6', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                <DollarOutlined style={{ fontSize: 22, color: '#faad14' }} />
              </div>
            </div>
          </Card>
        </Col>
        <Col xs={12} sm={12} lg={6}>
          <Card hoverable bodyStyle={{ padding: 20 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
              <div>
                <Text type="secondary" style={{ fontSize: 13 }}>本月成交</Text>
                <Title level={3} style={{ margin: '4px 0 0', color: '#52c41a' }}>{wonThisMonthCount}</Title>
                <div style={{ marginTop: 6, fontSize: 12 }}>
                  <Text type="secondary">金额 {formatMoney(wonThisMonthAmount, wonThisMonthAmountCNY)}</Text>
                </div>
              </div>
              <div style={{ width: 44, height: 44, borderRadius: 10, background: '#f6ffed', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                <CheckCircleOutlined style={{ fontSize: 22, color: '#52c41a' }} />
              </div>
            </div>
          </Card>
        </Col>
        <Col xs={12} sm={12} lg={6}>
          <Card hoverable bodyStyle={{ padding: 20 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
              <div>
                <Text type="secondary" style={{ fontSize: 13 }}>在途商机总额</Text>
                <Title level={3} style={{ margin: '4px 0 0', color: '#1890ff' }}>{formatMoney(pipelineValue, pipelineValueCNY)}</Title>
                <div style={{ marginTop: 6, fontSize: 12 }}>
                  <Text type="secondary">开发 + 交付 + 待回款</Text>
                </div>
              </div>
              <div style={{ width: 44, height: 44, borderRadius: 10, background: '#e6f4ff', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                <FundProjectionScreenOutlined style={{ fontSize: 22, color: '#1890ff' }} />
              </div>
            </div>
          </Card>
        </Col>
        <Col xs={12} sm={12} lg={6}>
          <Card hoverable bodyStyle={{ padding: 20 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
              <div>
                <Text type="secondary" style={{ fontSize: 13 }}>逾期交付任务</Text>
                <Title level={3} style={{ margin: '4px 0 0', color: overdueCount > 0 ? '#ff4d4f' : '#999' }}>{overdueCount}</Title>
                <div style={{ marginTop: 6, fontSize: 12 }}>
                  <Text type="secondary">完成率 {deliveryCompletionRate}%</Text>
                </div>
              </div>
              <div style={{ width: 44, height: 44, borderRadius: 10, background: overdueCount > 0 ? '#fff1f0' : '#fafafa', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                <WarningOutlined style={{ fontSize: 22, color: overdueCount > 0 ? '#ff4d4f' : '#999' }} />
              </div>
            </div>
          </Card>
        </Col>
      </Row>

      {/* ====== Overdue alert + Customers without opportunity + Pending final payments ====== */}
      {(overdueTasks.length > 0 || customersWithoutOpp.length > 0 || unconvertedOpportunities.length > 0 || pendingFinalPayments.length > 0) && (
        <Row gutter={[16, 16]} style={{ marginTop: 16 }}>
          {overdueTasks.length > 0 && (
            <Col xs={24} lg={12}>
              <Card
                style={{ borderLeft: '4px solid #ff4d4f', height: '100%', borderRadius: 0 }}
                bodyStyle={{ padding: '14px 18px' }}
                title={<><WarningOutlined style={{ color: '#ff4d4f' }} /> 逾期任务预警 <Tag color="red">{overdueCount}</Tag></>}
                size="small"
              >
                <Table
                  size="small"
                  dataSource={overdueTasks}
                  rowKey="id"
                  pagination={false}
                  scroll={{ y: 260 }}
                  onRow={() => ({ onClick: () => history.push('/delivery-exec'), style: { cursor: 'pointer' } })}
                  columns={[
                    { title: '任务', dataIndex: 'service_name', ellipsis: true },
                    { title: '客户群', dataIndex: 'customer_group_name' },
                    { title: '负责人', dataIndex: 'assigned_to_name', width: 90, ellipsis: true },
                    { title: '截止日', dataIndex: 'due_date', width: 100, render: (v: string) => <Text type="danger">{v}</Text> },
                  ]}
                />
              </Card>
            </Col>
          )}
          {customersWithoutOpp.length > 0 && (
            <Col xs={24} lg={12}>
              <Card
                style={{ borderLeft: '4px solid #faad14', height: '100%', borderRadius: 0 }}
                bodyStyle={{ padding: '14px 18px' }}
                title={<><AlertOutlined style={{ color: '#faad14' }} /> 未产生商机客户提醒 <Tag color="orange">{customersWithoutOpp.length}</Tag></>}
                size="small"
              >
                <Table
                  size="small"
                  dataSource={customersWithoutOpp}
                  rowKey="id"
                  pagination={false}
                  scroll={{ y: 260 }}
                  onRow={(r: any) => ({ onClick: () => history.push(`/customers?id=${r.id}`), style: { cursor: 'pointer' } })}
                  columns={[
                    { title: '客户', dataIndex: 'short_name', ellipsis: true, render: (_: any, r: any) => r.short_name || r.name },
                    {
                      title: '客户群',
                      dataIndex: 'group_name',
                      onCell: () => ({ onClick: (e: any) => e.stopPropagation() }),
                      render: (v: string) => {
                        if (!v) return <span style={{ color: '#ccc' }}>-</span>;
                        const m = String(v).match(/\[\D*(\d+)\]/);
                        const copyText = m ? m[1] : v;
                        return (
                          <Tooltip title={`点击复制群编号 ${copyText}`} placement="topLeft">
                            <span
                              style={{ color: '#1677ff', cursor: 'pointer' }}
                              onClick={(e) => {
                                e.stopPropagation();
                                navigator.clipboard.writeText(copyText);
                                message.success('已复制群编号');
                              }}
                            >
                              {v}
                            </span>
                          </Tooltip>
                        );
                      },
                    },
                    { title: '创建人', dataIndex: 'created_by_name', width: 90, ellipsis: true },
                    { title: '录入日', dataIndex: 'created_at', width: 100, render: (v: string) => <Text type="warning">{(v || '').slice(0, 10)}</Text> },
                  ]}
                />
              </Card>
            </Col>
          )}
          {unconvertedOpportunities.length > 0 && (
            <Col xs={24} lg={12}>
              <Card
                style={{ borderLeft: '4px solid #000', height: '100%', borderRadius: 0 }}
                bodyStyle={{ padding: '14px 18px' }}
                title={<><AlertOutlined style={{ color: '#000' }} /> 未转化商机提醒 <Tag color="default">{unconvertedOpportunities.length}</Tag></>}
                size="small"
              >
                <Table
                  size="small"
                  dataSource={unconvertedOpportunities}
                  rowKey="id"
                  pagination={false}
                  scroll={{ y: 260 }}
                  onRow={(r: any) => ({ onClick: () => history.push(`/opportunities?oppId=${r.id}`), style: { cursor: 'pointer' } })}
                  columns={[
                    { title: '商机', dataIndex: 'name', ellipsis: true },
                    {
                      title: '客户群',
                      dataIndex: 'customer_group_name',
                      onCell: () => ({ onClick: (e: any) => e.stopPropagation() }),
                      render: (v: string, r: any) => {
                        const display = v || r.customer_short || r.customer_name;
                        if (!display) return <span style={{ color: '#ccc' }}>-</span>;
                        const m = String(display).match(/\[\D*(\d+)\]/);
                        const copyText = m ? m[1] : display;
                        return (
                          <Tooltip title={`点击复制群编号 ${copyText}`} placement="topLeft">
                            <span
                              style={{ color: '#1677ff', cursor: 'pointer' }}
                              onClick={(e) => {
                                e.stopPropagation();
                                navigator.clipboard.writeText(copyText);
                                message.success('已复制群编号');
                              }}
                            >
                              {display}
                            </span>
                          </Tooltip>
                        );
                      },
                    },
                    { title: '负责人', dataIndex: 'owner', width: 90, ellipsis: true },
                    { title: '创建日', dataIndex: 'created_at', width: 100, render: (v: string) => <Text type="warning">{(v || '').slice(0, 10)}</Text> },
                  ]}
                />
              </Card>
            </Col>
          )}
          {pendingFinalPayments.length > 0 && (
            <Col xs={24} lg={12}>
              <Card
                style={{ borderLeft: '4px solid #722ed1', height: '100%', borderRadius: 0 }}
                bodyStyle={{ padding: '14px 18px' }}
                title={<><AlertOutlined style={{ color: '#722ed1' }} /> 待回款提醒 <Tag color="purple">{pendingFinalPayments.length}</Tag></>}
                size="small"
              >
                <Table
                  size="small"
                  dataSource={pendingFinalPayments}
                  rowKey="id"
                  pagination={false}
                  scroll={{ y: 260 }}
                  onRow={(r: any) => ({ onClick: () => history.push(`/opportunities?id=${r.id}`), style: { cursor: 'pointer' } })}
                  columns={[
                    { title: '商机', dataIndex: 'name', ellipsis: true },
                    {
                      title: '客户群',
                      dataIndex: 'customer_group_name',
                      ellipsis: true,
                      onCell: () => ({ onClick: (e: any) => e.stopPropagation() }),
                      render: (v: string, r: any) => {
                        const display = v || r.customer_short_name || r.customer_name;
                        if (!display) return <span style={{ color: '#ccc' }}>-</span>;
                        const m = String(display).match(/\[\D*(\d+)\]/);
                        const copyText = m ? m[1] : display;
                        return (
                          <Tooltip title={`${display}（点击复制群编号 ${copyText}）`} placement="topLeft">
                            <span
                              style={{ color: '#1677ff', cursor: 'pointer', display: 'inline-block', maxWidth: '100%', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', verticalAlign: 'bottom' }}
                              onClick={(e) => {
                                e.stopPropagation();
                                navigator.clipboard.writeText(copyText);
                                message.success('已复制群编号');
                              }}
                            >
                              {display}
                            </span>
                          </Tooltip>
                        );
                      },
                    },
                    { title: '销售', dataIndex: 'owner', width: 90, ellipsis: true },
                    {
                      title: '尾款',
                      width: 100,
                      align: 'right',
                      render: (_: any, r: any) => {
                        const bal = (r.total_amount || 0) - (r.paid_amount || 0);
                        const sym = r.currency === 'CNY' ? '¥' : 'Rp';
                        const txt = r.currency === 'CNY' ? formatCNY(bal) : formatIDR(bal);
                        return <Text strong style={{ color: '#fa8c16' }}>{`${sym} ${txt}`}</Text>;
                      },
                    },
                  ]}
                />
              </Card>
            </Col>
          )}
        </Row>
      )}

      {/* ====== 转化漏斗 + 商机阶段分布 ====== */}
      <Row gutter={[16, 16]} style={{ marginTop: 16 }}>
        <Col xs={24} lg={12}>
          <ProCard title={<><FilterOutlined /> 转化漏斗</>} bordered bodyStyle={{ padding: '20px 24px' }} style={{ height: '100%' }}>
            <div style={{ marginBottom: 20 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 6 }}>
                <Text>客户</Text><Text strong>{customerCount}</Text>
              </div>
              <div style={{ height: 28, background: '#e6f4ff', borderRadius: 4, display: 'flex', alignItems: 'center', paddingLeft: 12 }}>
                <Text style={{ color: '#1890ff', fontSize: 12 }}>本月新增 {newCustomersThisMonth}</Text>
              </div>
            </div>
            <div style={{ textAlign: 'center', color: '#999', fontSize: 12, marginBottom: 8 }}>↓ 商机转化率 {customerToOpp}%</div>
            <div style={{ marginBottom: 20 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 6 }}>
                <Text>商机</Text><Text strong>{oppTotal}</Text>
              </div>
              <div style={{ height: 28, background: '#fff7e6', borderRadius: 4, display: 'flex', alignItems: 'center', paddingLeft: 12, width: '80%' }}>
                <Text style={{ color: '#faad14', fontSize: 12 }}>本月新增 {newOppsThisMonth} · 开发中 {oppByStatus.developing || 0} · 交付中 {oppByStatus.delivering || 0}</Text>
              </div>
            </div>
            <div style={{ textAlign: 'center', color: '#999', fontSize: 12, marginBottom: 8 }}>↓ 赢单率 {oppToWon}%</div>
            <div>
              <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 6 }}>
                <Text>成交</Text><Text strong>{wonCount}</Text>
              </div>
              <div style={{ height: 28, background: '#f6ffed', borderRadius: 4, display: 'flex', alignItems: 'center', paddingLeft: 12, width: '60%' }}>
                <Text style={{ color: '#52c41a', fontSize: 12 }}>已完成 {completedCount} · 待回款 {awaitingPaymentCount}</Text>
              </div>
            </div>
          </ProCard>
        </Col>
        <Col xs={24} lg={12}>
          <ProCard title={<><FundProjectionScreenOutlined /> 商机阶段分布</>} bordered bodyStyle={{ padding: '20px 24px' }} style={{ height: '100%' }}>
            {Object.entries(stageMeta).map(([key, { label, color }]) => {
              // 待回款 / 已完成 与"尾款追踪"对齐：用"已交付"口径，避免 status 滞后导致计数偏差
              let count: number;
              let amount: number;
              let amountCny: number;
              if (key === 'pending_payment') {
                count = awaitingPaymentCount;
                amount = stats?.deliveredAwaitingAmount || 0;
                amountCny = stats?.deliveredAwaitingAmountCNY || 0;
              } else if (key === 'completed') {
                count = completedCount;
                amount = stats?.deliveredCompletedAmount || 0;
                amountCny = stats?.deliveredCompletedAmountCNY || 0;
              } else {
                count = oppByStatus[key] || 0;
                amount = oppValueByStatus[key] || 0;
                amountCny = oppValueByStatusCNY[key] || 0;
              }
              const pct = oppTotal > 0 ? Math.round((count / oppTotal) * 100) : 0;
              return (
                <div key={key} style={{ marginBottom: 14 }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 4 }}>
                    <Text style={{ fontSize: 13 }}>{label}</Text>
                    <div>
                      <Text strong>{count}</Text>
                      <Text type="secondary" style={{ fontSize: 12, marginLeft: 8 }}>({pct}%)</Text>
                      <Text style={{ marginLeft: 12, color }} strong>{formatMoney(amount, amountCny)}</Text>
                    </div>
                  </div>
                  <Progress percent={pct} strokeColor={color} showInfo={false} size="small" />
                </div>
              );
            })}
            <div style={{ borderTop: '1px solid #f0f0f0', paddingTop: 12, marginTop: 8, display: 'flex', justifyContent: 'space-between' }}>
              <div>
                <Text type="secondary">公海池</Text>
                <Tag color="blue" style={{ marginLeft: 8 }}>{stats?.oppByPool?.public || 0}</Tag>
              </div>
              <div>
                <Text type="secondary">私有池</Text>
                <Tag color="green" style={{ marginLeft: 8 }}>{stats?.oppByPool?.private || 0}</Tag>
              </div>
            </div>
          </ProCard>
        </Col>
      </Row>

      {/* ====== Revenue trend ====== */}
      <Row gutter={[16, 16]} style={{ marginTop: 16 }}>
        <Col xs={24}>
          <ProCard title={<><DollarOutlined /> 近 6 个月营收走势</>} bordered bodyStyle={{ padding: '16px 24px' }}>
            <div style={{ display: 'flex', alignItems: 'flex-end', gap: 12, height: 180 }}>
              {monthlyRevenue.map((m: any, i: number) => {
                const combined = (m.amount || 0) + (m.amount_cny || 0) * 2300;
                const h = maxMonthly > 0 ? Math.max((combined / maxMonthly) * 160, 4) : 4;
                const isLast = i === monthlyRevenue.length - 1;
                const cny = m.amount_cny || 0;
                return (
                  <Tooltip key={m.month} title={`${m.month}: Rp ${(m.amount||0).toLocaleString()}${cny ? `  /  ¥ ${cny.toLocaleString()}` : ''}`}>
                    <div style={{ flex: 1, display: 'flex', flexDirection: 'column', alignItems: 'center' }}>
                      <div style={{ fontSize: 11, color: '#999', marginBottom: 4, textAlign: 'center', lineHeight: 1.2 }}>
                        {m.amount > 0 ? <div>Rp {formatIDR(m.amount)}</div> : null}
                        {cny > 0 ? <div>¥ {formatCNY(cny)}</div> : null}
                        {!m.amount && !cny ? '-' : null}
                      </div>
                      <div style={{
                        width: '100%',
                        maxWidth: 64,
                        height: h,
                        borderRadius: '6px 6px 2px 2px',
                        background: isLast
                          ? 'linear-gradient(180deg, #0052D9, #3385ff)'
                          : 'linear-gradient(180deg, #91caff, #bae0ff)',
                        transition: 'height 0.5s ease',
                      }} />
                      <Text style={{ fontSize: 11, color: '#999', marginTop: 6 }}>{m.month.slice(5)}月</Text>
                    </div>
                  </Tooltip>
                );
              })}
            </div>
          </ProCard>
        </Col>
      </Row>

      {/* ====== Delivery + Sales ranking + Pending payments ====== */}
      <Row gutter={[16, 16]} style={{ marginTop: 16 }}>
        <Col xs={24} lg={8}>
          <ProCard title={<><CarryOutOutlined /> 交付任务总览</>} bordered bodyStyle={{ padding: '16px 24px' }} style={{ height: '100%' }}>
            <div style={{ textAlign: 'center', marginBottom: 16 }}>
              <Progress
                type="dashboard"
                percent={deliveryCompletionRate}
                size={120}
                strokeColor={{ '0%': '#108ee9', '100%': '#87d068' }}
                format={(p) => <div><div style={{ fontSize: 22, fontWeight: 600 }}>{p}%</div><div style={{ fontSize: 11, color: '#999' }}>完成率</div></div>}
              />
            </div>
            {Object.entries(deliveryMeta).map(([key, { label, color }]) => {
              const count = deliveryByStatus[key] || 0;
              if (count === 0) return null;
              return (
                <div key={key} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '6px 0', borderBottom: '1px solid #fafafa' }}>
                  <Badge status={color} text={<Text style={{ fontSize: 13 }}>{label}</Text>} />
                  <Text strong style={{ fontSize: 14 }}>{count}</Text>
                </div>
              );
            })}
            <div style={{ textAlign: 'center', marginTop: 10 }}>
              <Text type="secondary" style={{ fontSize: 12 }}>共 {deliveryTotal} 个任务</Text>
            </div>
          </ProCard>
        </Col>
        <Col xs={24} lg={8}>
          <ProCard
            title={<><TrophyOutlined /> 销售业绩榜（按成交额）</>}
            extra={
              (() => {
                const months: { label: string; value: string }[] = [{ label: '全部', value: 'all' }];
                const now = new Date();
                for (let i = 0; i < 12; i++) {
                  const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
                  const v = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
                  const label = i === 0 ? `本月 (${v})` : i === 1 ? `上月 (${v})` : v;
                  months.push({ label, value: v });
                }
                return (
                  <Select
                    size="small"
                    style={{ width: 150 }}
                    value={topSalesMonth}
                    onChange={(v) => setTopSalesMonth(v)}
                    options={months}
                  />
                );
              })()
            }
            bordered
            bodyStyle={{ padding: '16px 24px' }}
            style={{ height: '100%' }}
          >
            {topSalesByRevenue.length === 0 ? (
              <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="暂无数据" />
            ) : (
              <div style={{ maxHeight: 360, overflowY: 'auto' }}>{
              topSalesByRevenue.map((s: any, i: number) => {
                const medals = ['#FFD700', '#C0C0C0', '#CD7F32'];
                const sortKey = (x: any) => (x.won_amount || 0) + (x.won_amount_cny || 0) * 2300;
                const maxAmt = Math.max(...topSalesByRevenue.map((x: any) => sortKey(x)), 1);
                const pct = Math.round((sortKey(s) / maxAmt) * 100);
                return (
                  <div key={s.owner} style={{ padding: '8px 0', borderBottom: '1px solid #fafafa' }}>
                    <div style={{ display: 'flex', alignItems: 'center', marginBottom: 4 }}>
                      <div style={{
                        width: 22, height: 22, borderRadius: '50%', marginRight: 10,
                        background: i < 3 ? medals[i] : '#f0f0f0',
                        color: i < 3 ? '#fff' : '#999',
                        display: 'flex', alignItems: 'center', justifyContent: 'center',
                        fontSize: 11, fontWeight: 700,
                      }}>{i + 1}</div>
                      <Text style={{ fontSize: 13, flex: 1 }}>{s.owner}</Text>
                      <Text strong style={{ fontSize: 13, color: '#faad14' }}>{formatMoney(s.won_amount, s.won_amount_cny)}</Text>
                    </div>
                    <Progress percent={pct} showInfo={false} size="small" strokeColor="#faad14" />
                    <Text type="secondary" style={{ fontSize: 11 }}>{s.won_count} 单成交</Text>
                  </div>
                );
              })
              }</div>
            )}
          </ProCard>
        </Col>
        <Col xs={24} lg={8}>
          <ProCard
            title={<><TrophyOutlined /> 执行排行榜（按完成数）</>}
            extra={
              <Space size={6} wrap>
                <Select
                  size="small"
                  style={{ width: 110 }}
                  value={execRankingTeam || 'all'}
                  onChange={(v) => setExecRankingTeam(v === 'all' ? '' : v)}
                  options={[
                    { label: '全部部门', value: 'all' },
                    { label: '签证组', value: 'visa_team' },
                    { label: '法务组', value: 'legal_team' },
                    { label: '财税组', value: 'tax_team' },
                    { label: '财务组', value: 'finance_team' },
                  ]}
                />
                <Select
                  size="small"
                  style={{ width: 130 }}
                  value={execRankingMonth}
                  onChange={(v) => setExecRankingMonth(v)}
                  options={(() => {
                    const months: { label: string; value: string }[] = [{ label: '全部', value: 'all' }];
                    const now = new Date();
                    for (let i = 0; i < 12; i++) {
                      const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
                      const v = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
                      months.push({ label: i === 0 ? `本月 (${v})` : i === 1 ? `上月 (${v})` : v, value: v });
                    }
                    return months;
                  })()}
                />
              </Space>
            }
            bordered
            bodyStyle={{ padding: '16px 24px' }}
            style={{ height: '100%' }}
          >
            {execRanking.length === 0 ? (
              <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="暂无数据" />
            ) : (
              <div style={{ maxHeight: 360, overflowY: 'auto' }}>{
                execRanking.map((s: any, i: number) => {
                  const medals = ['#FFD700', '#C0C0C0', '#CD7F32'];
                  const maxCount = Math.max(...execRanking.map((x: any) => x.completed_count || 0), 1);
                  const pct = Math.round(((s.completed_count || 0) / maxCount) * 100);
                  const teamLabel: Record<string, string> = {
                    visa_team: '签证组', legal_team: '法务组', tax_team: '财税组', finance_team: '财务组',
                  };
                  return (
                    <div key={`${s.assigned_to}-${s.assigned_team}`} style={{ padding: '8px 0', borderBottom: '1px solid #fafafa' }}>
                      <div style={{ display: 'flex', alignItems: 'center', marginBottom: 4 }}>
                        <div style={{
                          width: 22, height: 22, borderRadius: '50%', marginRight: 10,
                          background: i < 3 ? medals[i] : '#f0f0f0',
                          color: i < 3 ? '#fff' : '#999',
                          display: 'flex', alignItems: 'center', justifyContent: 'center',
                          fontSize: 11, fontWeight: 700,
                        }}>{i + 1}</div>
                        <Text style={{ fontSize: 13, flex: 1 }}>
                          {s.assigned_to_name || `#${s.assigned_to}`}
                          {s.assigned_team ? <Tag style={{ marginLeft: 6, fontSize: 10 }}>{teamLabel[s.assigned_team] || s.assigned_team}</Tag> : null}
                        </Text>
                        <Text strong style={{ fontSize: 13, color: '#1677ff' }}>{s.completed_count} 单</Text>
                      </div>
                      <Progress percent={pct} showInfo={false} size="small" strokeColor="#1677ff" />
                    </div>
                  );
                })
              }</div>
            )}
          </ProCard>
        </Col>
      </Row>

      {/* ====== 销售经理：待我审批 0% 首款 (仅有数据时显示) ====== */}
      {myZeroAdvancePending.length > 0 && (
        <Row gutter={[16, 16]} style={{ marginTop: 16 }}>
          <Col xs={24}>
            <ProCard
              title={<><AlertOutlined style={{ color: '#cf1322' }} /> 待我审批 0% 首款（先执行 后付费） · {myZeroAdvancePending.length} 笔</>}
              bordered
              bodyStyle={{ padding: '8px 16px' }}
            >
              <List
                dataSource={myZeroAdvancePending}
                renderItem={(p: any) => (
                  <List.Item
                    actions={[
                      <Button key="approve" type="primary" danger onClick={() => openApprove(p)}>
                        审批通过
                      </Button>,
                      <a key="detail" onClick={(e) => { e.stopPropagation(); history.push(`/opportunities?id=${p.opportunity_id}`); }}>
                        查看商机
                      </a>,
                    ]}
                  >
                    <List.Item.Meta
                      title={
                        <span>
                          <Tag color="red">0% 首款</Tag>
                          <Text strong>{p.opp_name}</Text>
                          <Text type="secondary" style={{ marginLeft: 8, fontSize: 12 }}>
                            · {p.customer_name || '-'} · 销售 {p.opp_owner || '-'}
                          </Text>
                        </span>
                      }
                      description={
                        <Text type="secondary" style={{ fontSize: 12 }}>
                          提交时间 {p.created_at} — 审批通过后销售可点"确认开始交付"进入交付环节
                        </Text>
                      }
                    />
                  </List.Item>
                )}
              />
            </ProCard>
          </Col>
        </Row>
      )}

      {/* ====== Recent opportunities + Recent customers ====== */}
      <Row gutter={[16, 16]} style={{ marginTop: 16 }}>
        <Col xs={24} lg={12}>
          <ProCard title={<><FundProjectionScreenOutlined /> 最新商机</>} bordered>
            <Table
              size="small"
              dataSource={recentOpportunities}
              rowKey="id"
              pagination={false}
              onRow={(r: any) => ({ onClick: () => history.push(`/opportunities?id=${r.id}`), style: { cursor: 'pointer' } })}
              columns={[
                { title: '商机', dataIndex: 'name', ellipsis: true },
                { title: '客户群', dataIndex: 'customer_group_name', width: 160, ellipsis: true },
                {
                  title: '状态',
                  dataIndex: 'status',
                  width: 90,
                  render: (s: string) => {
                    const meta = stageMeta[s];
                    return meta ? <Tag color={meta.color}>{meta.label}</Tag> : <Tag>{s}</Tag>;
                  },
                },
                {
                  title: '金额',
                  dataIndex: 'total_amount',
                  width: 110,
                  align: 'right',
                  render: (v: number, r: any) => r.currency === 'CNY' ? `¥ ${formatCNY(v || 0)}` : `Rp ${formatIDR(v || 0)}`,
                },
              ]}
            />
          </ProCard>
        </Col>
        <Col xs={24} lg={12}>
          <ProCard title={<><TeamOutlined /> 最新客户</>} bordered>
            <Table
              size="small"
              dataSource={recentCustomers}
              rowKey="id"
              pagination={false}
              onRow={() => ({ onClick: () => history.push('/customers'), style: { cursor: 'pointer' } })}
              columns={[
                { title: '客户群名', dataIndex: 'group_name', ellipsis: true },
                { title: '简称', dataIndex: 'short_name', width: 120, ellipsis: true },
                { title: '行业', dataIndex: 'industry', width: 110, ellipsis: true },
                { title: '级别', dataIndex: 'level', width: 70, render: (v: string) => v ? <Tag>{v}</Tag> : '-' },
              ]}
            />
          </ProCard>
        </Col>
      </Row>

      {/* ====== 交付日报 + 商机跟进 ====== */}
      <Row gutter={[16, 16]} style={{ marginTop: 16 }}>
        <Col xs={24} lg={12}>
          <ProCard title={<><FileTextOutlined /> {T('pages.dashboard.deliveryReports')}</>} bordered bodyStyle={{ padding: '8px 16px' }} style={{ height: '100%' }}>
            {recentDailyReports.length === 0 ? (
              <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description={T('pages.dashboard.deliveryReports.empty')} />
            ) : (
              <div style={{ maxHeight: 360, overflowY: 'auto' }}>
              <List
                dataSource={recentDailyReports}
                renderItem={(r: any) => (
                  <List.Item style={{ padding: '10px 0' }}>
                    <List.Item.Meta
                      avatar={<Avatar style={{ background: '#1890ff' }}>{(r.author || '?').slice(0, 1)}</Avatar>}
                      title={
                        <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                          <Text style={{ fontSize: 13 }}>{r.author} · <Text type="secondary" style={{ fontSize: 12 }}>{r.service_name}</Text></Text>
                          <Text type="secondary" style={{ fontSize: 11 }}>{r.report_date}</Text>
                        </div>
                      }
                      description={<Text style={{ fontSize: 12, color: '#555' }} ellipsis={{ tooltip: r.content }}>{r.content}</Text>}
                    />
                  </List.Item>
                )}
              />
              </div>
            )}
          </ProCard>
        </Col>
        <Col xs={24} lg={12}>
          <ProCard title={<><FileTextOutlined /> {T('pages.dashboard.oppFollowups')}</>} bordered bodyStyle={{ padding: '8px 16px' }} style={{ height: '100%' }}>
            {recentOppFollowups.length === 0 ? (
              <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description={T('pages.dashboard.oppFollowups.empty')} />
            ) : (
              <div style={{ maxHeight: 360, overflowY: 'auto' }}>
              <List
                dataSource={recentOppFollowups}
                renderItem={(r: any) => (
                  <List.Item style={{ padding: '10px 0', cursor: 'pointer' }} onClick={() => history.push(`/opportunities?oppId=${r.opportunity_id}`)}>
                    <List.Item.Meta
                      avatar={<Avatar style={{ background: '#52c41a' }}>{(r.author_name || '?').slice(0, 1)}</Avatar>}
                      title={
                        <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                          <Text style={{ fontSize: 13 }}>
                            {r.author_name || r.owner || '-'}
                            {' · '}
                            <Text type="secondary" style={{ fontSize: 12 }}>
                              {r.customer_group_name || ''}{r.customer_group_name ? ' / ' : ''}{r.opportunity_name}
                            </Text>
                          </Text>
                          <Text type="secondary" style={{ fontSize: 11 }}>{(r.created_at || '').slice(0, 16)}</Text>
                        </div>
                      }
                      description={<Text style={{ fontSize: 12, color: '#555' }} ellipsis={{ tooltip: r.content }}>{r.content}</Text>}
                    />
                  </List.Item>
                )}
              />
              </div>
            )}
          </ProCard>
        </Col>
      </Row>

      {/* 0% 首款审批 Modal */}
      <Modal
        title="0% 首款审批（先执行 后付费）"
        open={approveOpen}
        onCancel={() => setApproveOpen(false)}
        onOk={submitApprove}
        confirmLoading={approving}
        okText="审批通过"
        okButtonProps={{ danger: true }}
        cancelText="取消"
        zIndex={9999}
        destroyOnClose
      >
        {approveTarget && (
          <div style={{ fontSize: 13, lineHeight: 1.8 }}>
            <div><Text type="secondary">商机：</Text><Text strong>{approveTarget.opp_name}</Text></div>
            <div><Text type="secondary">客户：</Text>{approveTarget.customer_name || '-'}</div>
            <div><Text type="secondary">销售：</Text>{approveTarget.opp_owner || '-'}</div>
            <div><Text type="secondary">提交时间：</Text>{approveTarget.created_at}</div>
            <div style={{ background: '#fffbe6', border: '1px solid #ffe58f', padding: '8px 12px', borderRadius: 4, marginTop: 12, color: '#874d00' }}>
              ⚠️ 你确认这笔商机是「先执行、后付费」吗？审批通过后该商机即可进入交付环节，请承担信用风险。
            </div>
            <div style={{ marginTop: 12 }}>
              <Text type="secondary" style={{ fontSize: 12 }}>审批备注（可选）：</Text>
              <Input.TextArea
                rows={3}
                value={approveNotes}
                onChange={(e) => setApproveNotes(e.target.value)}
                placeholder="例：客户长期合作，信用良好；2026-05-15 前必须收齐尾款"
              />
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
};

export default Dashboard;
