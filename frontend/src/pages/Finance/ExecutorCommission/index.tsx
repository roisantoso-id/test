import { getExecutorCommissions, releaseExecutorCommission } from '@/services/api';
import type { ProColumns } from '@ant-design/pro-components';
import { ProTable } from '@ant-design/pro-components';
import { useModel } from '@umijs/max';
import {
  Button,
  Input,
  Modal,
  Space,
  Statistic,
  Tabs,
  Tag,
  Typography,
  message,
} from 'antd';
import React, { useEffect, useState } from 'react';

const { Text } = Typography;

interface Row {
  id: number;
  opportunity_id: number;
  task_id: number;
  executor_id: number;
  executor_name: string;
  currency: string;
  gross_profit_share: number;
  commission_rate: number;
  commission: number;
  notes: string;
  locked_at: string;
  released_at: string | null;
  released_by_name: string;
  released_notes: string;
  service_name: string;
  opportunity_name: string;
  opp_name: string;
  customer_name: string;
  opp_owner: string;
}

const fmt = (c: string, v: number) =>
  `${c || ''} ${Number(v || 0).toLocaleString(undefined, { maximumFractionDigits: 2 })}`;

const ExecutorCommission: React.FC = () => {
  const { initialState } = useModel('@@initialState');
  const currentUser = (initialState as any)?.currentUser;
  const role = currentUser?.role;
  const canRelease = role === 'admin' || role === 'finance_team';

  const [tab, setTab] = useState<'pending_release' | 'released' | 'all'>('pending_release');
  const [rows, setRows] = useState<Row[]>([]);
  const [loading, setLoading] = useState(false);

  const [releaseOpen, setReleaseOpen] = useState(false);
  const [releaseRow, setReleaseRow] = useState<Row | null>(null);
  const [releaseNotes, setReleaseNotes] = useState('');

  const load = async () => {
    setLoading(true);
    try {
      const res: any = await getExecutorCommissions({ status: tab });
      setRows(res.data || []);
    } finally {
      setLoading(false);
    }
  };
  useEffect(() => {
    load();
  }, [tab]);

  const openRelease = (r: Row) => {
    setReleaseRow(r);
    setReleaseNotes('');
    setReleaseOpen(true);
  };
  const handleRelease = async () => {
    if (!releaseRow) return;
    const res: any = await releaseExecutorCommission({
      id: releaseRow.id,
      notes: releaseNotes,
    });
    if (res.success) {
      message.success('已标记发放');
      setReleaseOpen(false);
      load();
    } else {
      message.error(res.errorMessage || '发放失败');
    }
  };

  // 汇总（仅当前列表）
  const totals: Record<string, number> = {};
  rows.forEach((r) => {
    const key = r.currency || 'IDR';
    totals[key] = (totals[key] || 0) + Number(r.commission || 0);
  });

  const columns: ProColumns<Row>[] = [
    {
      title: '状态',
      dataIndex: 'released_at',
      width: 90,
      render: (_, r) =>
        r.released_at ? <Tag color="green">已发放</Tag> : <Tag color="orange">待发放</Tag>,
    },
    { title: '执行人', dataIndex: 'executor_name', width: 110 },
    { title: '商机', dataIndex: 'opp_name', ellipsis: true, width: 220 },
    { title: '服务', dataIndex: 'service_name', ellipsis: true, width: 200 },
    { title: '销售', dataIndex: 'opp_owner', width: 100 },
    {
      title: '毛利份额',
      dataIndex: 'gross_profit_share',
      width: 150,
      align: 'right',
      render: (_, r) => (
        <Text style={{ color: '#1677ff' }}>{fmt(r.currency, r.gross_profit_share)}</Text>
      ),
    },
    {
      title: '系数',
      dataIndex: 'commission_rate',
      width: 70,
      align: 'right',
      render: (_, r) => `${r.commission_rate}%`,
    },
    {
      title: '提成',
      dataIndex: 'commission',
      width: 150,
      align: 'right',
      render: (_, r) => (
        <Text strong style={{ color: '#52c41a' }}>
          {fmt(r.currency, r.commission)}
        </Text>
      ),
    },
    { title: '锁定时间', dataIndex: 'locked_at', width: 140 },
    {
      title: '发放',
      dataIndex: 'released_at',
      width: 140,
      render: (_, r) =>
        r.released_at ? (
          <div style={{ fontSize: 12 }}>
            <div>{r.released_at}</div>
            <div style={{ color: '#888' }}>by {r.released_by_name || '-'}</div>
          </div>
        ) : (
          <Text type="secondary">-</Text>
        ),
    },
    {
      title: '操作',
      valueType: 'option',
      width: 140,
      fixed: 'right',
      render: (_, r) => {
        const actions: React.ReactNode[] = [
          <a
            key="view"
            href={`/opportunities?oppId=${r.opportunity_id}`}
            target="_blank"
            rel="noreferrer"
          >
            查看商机
          </a>,
        ];
        if (!r.released_at && canRelease) {
          actions.unshift(
            <a key="release" onClick={() => openRelease(r)}>
              发放
            </a>,
          );
        }
        return actions;
      },
    },
  ];

  return (
    <>
      <div style={{ marginBottom: 16, display: 'flex', gap: 16 }}>
        {Object.entries(totals).map(([ccy, v]) => (
          <Statistic
            key={ccy}
            title={`本列表合计（${ccy}）`}
            value={v}
            precision={2}
            valueStyle={{ color: '#52c41a' }}
          />
        ))}
        {!canRelease && (
          <Text type="secondary" style={{ alignSelf: 'center' }}>
            当前仅显示你本人作为执行人的提成记录
          </Text>
        )}
      </div>
      <Tabs
        activeKey={tab}
        onChange={(k) => setTab(k as any)}
        items={[
          { key: 'pending_release', label: '待发放' },
          { key: 'released', label: '已发放' },
          { key: 'all', label: '全部' },
        ]}
      />
      <ProTable<Row>
        headerTitle="执行绩效提成"
        search={false}
        columns={columns}
        dataSource={rows}
        loading={loading}
        rowKey="id"
        pagination={{ pageSize: 20 }}
        scroll={{ x: 1500 }}
        toolBarRender={() => [
          <Button key="refresh" onClick={load}>
            刷新
          </Button>,
        ]}
      />

      <Modal
        title={releaseRow ? `发放执行提成 - ${releaseRow.service_name}` : '发放'}
        open={releaseOpen}
        onCancel={() => setReleaseOpen(false)}
        onOk={handleRelease}
        destroyOnClose
      >
        {releaseRow && (
          <Space direction="vertical" size={12} style={{ width: '100%' }}>
            <div>
              执行人：<strong>{releaseRow.executor_name}</strong>
            </div>
            <div>
              提成金额：
              <strong style={{ color: '#52c41a' }}>
                {fmt(releaseRow.currency, releaseRow.commission)}
              </strong>
              （毛利份额 {fmt(releaseRow.currency, releaseRow.gross_profit_share)} ×{' '}
              {releaseRow.commission_rate}%）
            </div>
            <Input.TextArea
              rows={3}
              placeholder="备注（选填，如：已随 X 月工资发放 / 转账流水号等）"
              value={releaseNotes}
              onChange={(e) => setReleaseNotes(e.target.value)}
            />
          </Space>
        )}
      </Modal>
    </>
  );
};

export default ExecutorCommission;
