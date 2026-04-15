import { getDashboardStats } from '@/services/api';
import { StatisticCard, ProCard } from '@ant-design/pro-components';
import { useIntl, useRequest, history } from '@umijs/max';
import { Col, Row, Table, Tag, Spin, Progress, Card, Typography, Space, Tooltip, Badge, Empty } from 'antd';
import {
  TeamOutlined, FileTextOutlined, DollarOutlined, RiseOutlined,
  FundProjectionScreenOutlined, UserAddOutlined, ThunderboltOutlined,
  ClockCircleOutlined, TrophyOutlined, AlertOutlined, CarryOutOutlined,
} from '@ant-design/icons';
import React from 'react';

const { Text, Title } = Typography;

const Dashboard: React.FC = () => {
  const intl = useIntl();
  const { data, loading } = useRequest(getDashboardStats);
  const stats = data?.data;

  if (loading) return <Spin size="large" style={{ display: 'block', margin: '100px auto' }} />;

  const oppByStatus = stats?.oppByStatus || {};
  const oppTotal = stats?.oppTotal || 0;
  const monthlyRevenue = stats?.monthlyRevenue || [];
  const deliveryByStatus = stats?.deliveryByStatus || {};
  const topSales = stats?.topSales || [];
  const pendingPayments = stats?.pendingPayments || [];
  const pendingFinalPayments = stats?.pendingFinalPayments || [];
  const maxMonthly = Math.max(...monthlyRevenue.map((m: any) => m.amount), 1);

  const statusLabels: Record<string, { label: string; color: string }> = {
    developing: { label: intl.formatMessage({ id: 'dashboard.developing' }), color: '#1890ff' },
    delivering: { label: intl.formatMessage({ id: 'dashboard.delivering' }), color: '#faad14' },
    pending_payment: { label: intl.formatMessage({ id: 'dashboard.pendingPayment' }), color: '#fa8c16' },
    completed: { label: intl.formatMessage({ id: 'dashboard.completed' }), color: '#52c41a' },
  };

  const deliveryLabels: Record<string, { label: string; color: string }> = {
    pending: { label: intl.formatMessage({ id: 'dashboard.tasksPending' }), color: 'default' },
    assigned: { label: intl.formatMessage({ id: 'dashboard.tasksAssigned' }), color: 'processing' },
    in_progress: { label: intl.formatMessage({ id: 'dashboard.tasksInProgress' }), color: 'warning' },
    completed: { label: intl.formatMessage({ id: 'dashboard.tasksCompleted' }), color: 'success' },
  };

  return (
    <div>
      {/* Sales reminder: pending final payments for me */}
      {pendingFinalPayments.length > 0 && (
        <Card
          style={{ marginBottom: 16, borderLeft: '4px solid #fa8c16' }}
          bodyStyle={{ padding: '16px 20px' }}
        >
          <div style={{ display: 'flex', alignItems: 'center', marginBottom: 10 }}>
            <AlertOutlined style={{ color: '#fa8c16', fontSize: 18, marginRight: 8 }} />
            <Title level={5} style={{ margin: 0 }}>{intl.formatMessage({ id: 'dashboard.pendingFinalPaymentsTitle' })}</Title>
            <Tag color="orange" style={{ marginLeft: 12 }}>{pendingFinalPayments.length}</Tag>
          </div>
          <Table
            size="small"
            dataSource={pendingFinalPayments}
            rowKey="id"
            pagination={false}
            onRow={(r: any) => ({ onClick: () => history.push(`/opportunities?id=${r.id}`), style: { cursor: 'pointer' } })}
            columns={[
              { title: intl.formatMessage({ id: 'dashboard.col.oppName' }), dataIndex: 'name', ellipsis: true },
              { title: intl.formatMessage({ id: 'dashboard.col.customer' }), dataIndex: 'customer_name', width: 160, ellipsis: true },
              {
                title: intl.formatMessage({ id: 'dashboard.col.totalAmount' }),
                dataIndex: 'total_amount',
                width: 140,
                align: 'right',
                render: (v: number) => <Text>{(v || 0).toLocaleString()}</Text>,
              },
              {
                title: intl.formatMessage({ id: 'dashboard.col.paidAmount' }),
                dataIndex: 'paid_amount',
                width: 140,
                align: 'right',
                render: (v: number) => <Text type="secondary">{(v || 0).toLocaleString()}</Text>,
              },
              {
                title: intl.formatMessage({ id: 'dashboard.col.pendingAmount' }),
                width: 140,
                align: 'right',
                render: (_: any, r: any) => {
                  const bal = (r.total_amount || 0) - (r.paid_amount || 0);
                  return <Text strong style={{ color: '#fa8c16' }}>{bal.toLocaleString()}</Text>;
                },
              },
              { title: intl.formatMessage({ id: 'dashboard.col.deliveredAt' }), dataIndex: 'updated_at', width: 160 },
            ]}
          />
        </Card>
      )}

      {/* Row 1: Key Stats */}
      <Row gutter={[16, 16]}>
        <Col xs={24} sm={12} lg={6}>
          <Card hoverable bodyStyle={{ padding: '20px 24px' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <div>
                <Text type="secondary" style={{ fontSize: 13 }}>{intl.formatMessage({ id: 'dashboard.oppTotal' })}</Text>
                <Title level={3} style={{ margin: '4px 0 0', color: '#1890ff' }}>{oppTotal}</Title>
              </div>
              <div style={{ width: 48, height: 48, borderRadius: 12, background: '#e6f4ff', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                <FundProjectionScreenOutlined style={{ fontSize: 24, color: '#1890ff' }} />
              </div>
            </div>
            <div style={{ marginTop: 12, display: 'flex', gap: 8 }}>
              <Tag color="blue">{oppByStatus.developing || 0} {intl.formatMessage({ id: 'dashboard.developing' })}</Tag>
              <Tag color="orange">{oppByStatus.delivering || 0} {intl.formatMessage({ id: 'dashboard.delivering' })}</Tag>
            </div>
          </Card>
        </Col>
        <Col xs={24} sm={12} lg={6}>
          <Card hoverable bodyStyle={{ padding: '20px 24px' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <div>
                <Text type="secondary" style={{ fontSize: 13 }}>{intl.formatMessage({ id: 'dashboard.customerTotal' })}</Text>
                <Title level={3} style={{ margin: '4px 0 0', color: '#722ed1' }}>{stats?.customerCount || 0}</Title>
              </div>
              <div style={{ width: 48, height: 48, borderRadius: 12, background: '#f9f0ff', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                <TeamOutlined style={{ fontSize: 24, color: '#722ed1' }} />
              </div>
            </div>
            <div style={{ marginTop: 12 }}>
              <Tag icon={<UserAddOutlined />} color="purple">{intl.formatMessage({ id: 'dashboard.newThisMonth' })} {stats?.newCustomersThisMonth || 0}</Tag>
            </div>
          </Card>
        </Col>
        <Col xs={24} sm={12} lg={6}>
          <Card hoverable bodyStyle={{ padding: '20px 24px' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <div>
                <Text type="secondary" style={{ fontSize: 13 }}>{intl.formatMessage({ id: 'dashboard.leadTotal' })}</Text>
                <Title level={3} style={{ margin: '4px 0 0', color: '#13c2c2' }}>{stats?.leadCount || 0}</Title>
              </div>
              <div style={{ width: 48, height: 48, borderRadius: 12, background: '#e6fffb', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                <ThunderboltOutlined style={{ fontSize: 24, color: '#13c2c2' }} />
              </div>
            </div>
            <div style={{ marginTop: 12 }}>
              <Tag icon={<RiseOutlined />} color="cyan">{intl.formatMessage({ id: 'dashboard.newThisMonth' })} {stats?.newLeadsThisMonth || 0}</Tag>
            </div>
          </Card>
        </Col>
        <Col xs={24} sm={12} lg={6}>
          <Card hoverable bodyStyle={{ padding: '20px 24px' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <div>
                <Text type="secondary" style={{ fontSize: 13 }}>{intl.formatMessage({ id: 'dashboard.totalRevenue' })}</Text>
                <Title level={3} style={{ margin: '4px 0 0', color: '#faad14' }}>
                  {((stats?.totalRevenue || 0) / 1000000).toFixed(1)}M
                </Title>
              </div>
              <div style={{ width: 48, height: 48, borderRadius: 12, background: '#fffbe6', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                <DollarOutlined style={{ fontSize: 24, color: '#faad14' }} />
              </div>
            </div>
            <div style={{ marginTop: 12 }}>
              <Text type="secondary" style={{ fontSize: 12 }}>IDR {(stats?.totalRevenue || 0).toLocaleString()}</Text>
            </div>
          </Card>
        </Col>
      </Row>

      {/* Row 2: Pipeline + Revenue Trend */}
      <Row gutter={[16, 16]} style={{ marginTop: 16 }}>
        <Col xs={24} lg={10}>
          <ProCard title={<><FundProjectionScreenOutlined /> {intl.formatMessage({ id: 'dashboard.oppPipeline' })}</>} bordered bodyStyle={{ padding: '16px 24px' }}>
            {Object.entries(statusLabels).map(([key, { label, color }]) => {
              const count = oppByStatus[key] || 0;
              const pct = oppTotal > 0 ? Math.round((count / oppTotal) * 100) : 0;
              return (
                <div key={key} style={{ marginBottom: 16 }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 4 }}>
                    <Text style={{ fontSize: 13 }}>{label}</Text>
                    <Text strong>{count} <Text type="secondary" style={{ fontSize: 12 }}>({pct}%)</Text></Text>
                  </div>
                  <Progress percent={pct} strokeColor={color} showInfo={false} size="small" />
                </div>
              );
            })}
            <div style={{ borderTop: '1px solid #f0f0f0', paddingTop: 12, marginTop: 4, display: 'flex', justifyContent: 'space-between' }}>
              <Text type="secondary">{intl.formatMessage({ id: 'dashboard.publicPool' })}</Text>
              <Tag color="blue">{stats?.oppByPool?.public || 0}</Tag>
            </div>
            <div style={{ display: 'flex', justifyContent: 'space-between', marginTop: 4 }}>
              <Text type="secondary">{intl.formatMessage({ id: 'dashboard.privatePool' })}</Text>
              <Tag color="green">{stats?.oppByPool?.private || 0}</Tag>
            </div>
          </ProCard>
        </Col>
        <Col xs={24} lg={14}>
          <ProCard title={<><DollarOutlined /> {intl.formatMessage({ id: 'dashboard.revenueTrend' })}</>} bordered bodyStyle={{ padding: '16px 24px' }}>
            <div style={{ display: 'flex', alignItems: 'flex-end', gap: 12, height: 180 }}>
              {monthlyRevenue.map((m: any, i: number) => {
                const h = maxMonthly > 0 ? Math.max((m.amount / maxMonthly) * 160, 4) : 4;
                const isLast = i === monthlyRevenue.length - 1;
                return (
                  <Tooltip key={m.month} title={`${m.month}: IDR ${m.amount.toLocaleString()}`}>
                    <div style={{ flex: 1, display: 'flex', flexDirection: 'column', alignItems: 'center' }}>
                      <Text style={{ fontSize: 11, color: '#999', marginBottom: 4 }}>
                        {m.amount > 0 ? `${(m.amount / 1000000).toFixed(1)}M` : '-'}
                      </Text>
                      <div style={{
                        width: '100%',
                        maxWidth: 48,
                        height: h,
                        borderRadius: '6px 6px 2px 2px',
                        background: isLast
                          ? 'linear-gradient(180deg, #0052D9, #3385ff)'
                          : 'linear-gradient(180deg, #91caff, #bae0ff)',
                        transition: 'height 0.5s ease',
                      }} />
                      <Text style={{ fontSize: 11, color: '#999', marginTop: 6 }}>
                        {m.month.slice(5)}{intl.formatMessage({ id: 'dashboard.month' })}
                      </Text>
                    </div>
                  </Tooltip>
                );
              })}
            </div>
          </ProCard>
        </Col>
      </Row>

      {/* Row 3: Delivery + Top Sales + Pending */}
      <Row gutter={[16, 16]} style={{ marginTop: 16 }}>
        <Col xs={24} lg={8}>
          <ProCard title={<><CarryOutOutlined /> {intl.formatMessage({ id: 'dashboard.deliveryTasks' })}</>} bordered bodyStyle={{ padding: '16px 24px' }}>
            {Object.entries(deliveryLabels).map(([key, { label, color }]) => {
              const count = deliveryByStatus[key] || 0;
              return (
                <div key={key} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '8px 0', borderBottom: '1px solid #fafafa' }}>
                  <Badge status={color as any} text={<Text style={{ fontSize: 13 }}>{label}</Text>} />
                  <Text strong style={{ fontSize: 15 }}>{count}</Text>
                </div>
              );
            })}
            <div style={{ textAlign: 'center', marginTop: 12 }}>
              <Text type="secondary" style={{ fontSize: 12 }}>
                {intl.formatMessage({ id: 'dashboard.totalTasks' }, { count: Object.values(deliveryByStatus).reduce((a: number, b: number) => a + b, 0) })}
              </Text>
            </div>
          </ProCard>
        </Col>
        <Col xs={24} lg={8}>
          <ProCard title={<><TrophyOutlined /> {intl.formatMessage({ id: 'dashboard.salesRanking' })}</>} bordered bodyStyle={{ padding: '16px 24px' }}>
            {topSales.length === 0 ? (
              <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description={intl.formatMessage({ id: 'common.noData' })} />
            ) : (
              topSales.map((s: any, i: number) => {
                const medals = ['#FFD700', '#C0C0C0', '#CD7F32'];
                return (
                  <div key={s.owner} style={{ display: 'flex', alignItems: 'center', padding: '8px 0', borderBottom: '1px solid #fafafa' }}>
                    <div style={{
                      width: 24, height: 24, borderRadius: '50%', marginRight: 12,
                      background: i < 3 ? medals[i] : '#f0f0f0',
                      color: i < 3 ? '#fff' : '#999',
                      display: 'flex', alignItems: 'center', justifyContent: 'center',
                      fontSize: 12, fontWeight: 700,
                    }}>
                      {i + 1}
                    </div>
                    <div style={{ flex: 1 }}>
                      <Text style={{ fontSize: 13 }}>{s.owner}</Text>
                    </div>
                    <div style={{ textAlign: 'right' }}>
                      <Text strong>{s.opp_count}</Text>
                      <Text type="secondary" style={{ fontSize: 11, marginLeft: 4 }}>{intl.formatMessage({ id: 'dashboard.deals' })}</Text>
                    </div>
                  </div>
                );
              })
            )}
          </ProCard>
        </Col>
        <Col xs={24} lg={8}>
          <ProCard title={<><AlertOutlined style={{ color: '#fa8c16' }} /> {intl.formatMessage({ id: 'dashboard.pendingPayments' })}</>} bordered bodyStyle={{ padding: '16px 24px' }}>
            {pendingPayments.length === 0 ? (
              <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description={intl.formatMessage({ id: 'dashboard.noPendingPayments' })} />
            ) : (
              pendingPayments.map((p: any) => (
                <div key={p.id} style={{ padding: '8px 0', borderBottom: '1px solid #fafafa' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                    <Text style={{ fontSize: 13 }} ellipsis={{ tooltip: p.name }}>{p.name}</Text>
                    <Text strong style={{ color: '#fa8c16', fontSize: 13 }}>
                      {(p.total_amount || 0).toLocaleString()}
                    </Text>
                  </div>
                  <div style={{ display: 'flex', justifyContent: 'space-between', marginTop: 2 }}>
                    <Text type="secondary" style={{ fontSize: 11 }}>{p.customer_name}</Text>
                    <Text type="secondary" style={{ fontSize: 11 }}>{p.owner}</Text>
                  </div>
                </div>
              ))
            )}
          </ProCard>
        </Col>
      </Row>

      {/* Row 4: Recent leads + Activities */}
      <Row gutter={[16, 16]} style={{ marginTop: 16 }}>
        <Col xs={24} lg={12}>
          <ProCard title={<><ThunderboltOutlined /> {intl.formatMessage({ id: 'dashboard.recentLeads' })}</>} bordered>
            <Table
              size="small"
              dataSource={stats?.recentLeads || []}
              rowKey="id"
              pagination={false}
              columns={[
                { title: intl.formatMessage({ id: 'leads.name' }), dataIndex: 'name', ellipsis: true },
                {
                  title: intl.formatMessage({ id: 'leads.status' }),
                  dataIndex: 'status',
                  width: 90,
                  render: (s: string) => {
                    const colors: Record<string, string> = {
                      new: 'blue', contacted: 'cyan', qualified: 'green',
                      proposal: 'orange', negotiation: 'gold', won: 'success', lost: 'error',
                    };
                    return <Tag color={colors[s] || 'default'}>{s}</Tag>;
                  },
                },
                {
                  title: intl.formatMessage({ id: 'leads.amount' }),
                  dataIndex: 'expected_amount',
                  width: 140,
                  render: (v: number) => `IDR ${(v || 0).toLocaleString()}`,
                },
              ]}
            />
          </ProCard>
        </Col>
        <Col xs={24} lg={12}>
          <ProCard title={<><ClockCircleOutlined /> {intl.formatMessage({ id: 'dashboard.recentActivities' })}</>} bordered>
            <Table
              size="small"
              dataSource={stats?.recentActivities || []}
              rowKey="id"
              pagination={false}
              columns={[
                { title: intl.formatMessage({ id: 'common.content' }), dataIndex: 'content_zh', ellipsis: true },
                { title: intl.formatMessage({ id: 'common.time' }), dataIndex: 'created_at', width: 160 },
              ]}
            />
          </ProCard>
        </Col>
      </Row>
    </div>
  );
};

export default Dashboard;
