import { getDashboardStats } from '@/services/api';
import { StatisticCard, ProCard } from '@ant-design/pro-components';
import { useIntl, useRequest } from '@umijs/max';
import { Col, Row, Table, Tag, Spin } from 'antd';
import {
  TeamOutlined,
  FileTextOutlined,
  DollarOutlined,
  RiseOutlined,
} from '@ant-design/icons';
import React from 'react';

const Dashboard: React.FC = () => {
  const intl = useIntl();
  const { data, loading } = useRequest(getDashboardStats);
  const stats = data?.data;

  if (loading) return <Spin size="large" style={{ display: 'block', margin: '100px auto' }} />;

  return (
    <div>
      <Row gutter={[16, 16]}>
        <Col xs={24} sm={12} lg={6}>
          <StatisticCard
            statistic={{
              title: intl.formatMessage({ id: 'dashboard.leads' }),
              value: stats?.leadCount || 0,
              icon: <TeamOutlined style={{ fontSize: 24, color: '#1890ff' }} />,
            }}
          />
        </Col>
        <Col xs={24} sm={12} lg={6}>
          <StatisticCard
            statistic={{
              title: intl.formatMessage({ id: 'dashboard.contracts' }),
              value: stats?.contractCount || 0,
              icon: <FileTextOutlined style={{ fontSize: 24, color: '#52c41a' }} />,
            }}
          />
        </Col>
        <Col xs={24} sm={12} lg={6}>
          <StatisticCard
            statistic={{
              title: intl.formatMessage({ id: 'dashboard.revenue' }),
              value: stats?.totalRevenue || 0,
              prefix: 'IDR',
              icon: <DollarOutlined style={{ fontSize: 24, color: '#faad14' }} />,
            }}
          />
        </Col>
        <Col xs={24} sm={12} lg={6}>
          <StatisticCard
            statistic={{
              title: intl.formatMessage({ id: 'dashboard.customers' }),
              value: stats?.customerCount || 0,
              icon: <RiseOutlined style={{ fontSize: 24, color: '#722ed1' }} />,
            }}
          />
        </Col>
      </Row>

      <Row gutter={[16, 16]} style={{ marginTop: 16 }}>
        <Col xs={24} lg={12}>
          <ProCard title={intl.formatMessage({ id: 'dashboard.recentLeads' })} bordered>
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
                  render: (v: number) => `IDR ${(v || 0).toLocaleString()}`,
                },
              ]}
            />
          </ProCard>
        </Col>
        <Col xs={24} lg={12}>
          <ProCard title={intl.formatMessage({ id: 'dashboard.recentActivities' })} bordered>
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
