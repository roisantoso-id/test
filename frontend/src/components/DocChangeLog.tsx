import { getDocumentChangeLogs } from '@/services/api';
import { Empty, Spin, Table, Tag, Typography } from 'antd';
import React, { useEffect, useState } from 'react';

const { Text } = Typography;

const SCOPE_LABEL: Record<string, string> = {
  opportunity_doc: '商机资料',
  delivery_file: '交付件',
  applicant_file: '申请人文件',
  payment_proof: '付款凭证',
};

const ACTION_LABEL: Record<string, { text: string; color: string }> = {
  upload: { text: '上传', color: 'blue' },
  replace: { text: '替换', color: 'orange' },
  delete: { text: '删除', color: 'red' },
};

interface Props {
  opportunityId?: number;
  deliveryTaskId?: number;
}

const DocChangeLog: React.FC<Props> = ({ opportunityId, deliveryTaskId }) => {
  const [loading, setLoading] = useState(true);
  const [rows, setRows] = useState<any[]>([]);

  useEffect(() => {
    if (!opportunityId && !deliveryTaskId) return;
    setLoading(true);
    const params: any = {};
    if (opportunityId) params.opportunity_id = opportunityId;
    if (deliveryTaskId) params.delivery_task_id = deliveryTaskId;
    getDocumentChangeLogs(params)
      .then((res: any) => setRows(res?.data || []))
      .catch(() => setRows([]))
      .finally(() => setLoading(false));
  }, [opportunityId, deliveryTaskId]);

  if (loading) return <Spin style={{ display: 'block', margin: '20px auto' }} />;
  if (rows.length === 0) return <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="暂无资料变更记录" />;

  return (
    <Table
      size="small"
      dataSource={rows}
      rowKey="id"
      pagination={{ pageSize: 20, size: 'small' }}
      columns={[
        { title: '时间', dataIndex: 'created_at', width: 160, render: (v: string) => <Text style={{ fontSize: 12 }}>{(v || '').slice(0, 16)}</Text> },
        {
          title: '操作人', dataIndex: 'user_name', width: 110,
          render: (v: string) => v === 'customer'
            ? <Tag color="purple">客户</Tag>
            : <Text style={{ fontSize: 12 }}>{v || '-'}</Text>,
        },
        { title: '动作', dataIndex: 'action', width: 70, render: (v: string) => { const m = ACTION_LABEL[v] || { text: v, color: 'default' }; return <Tag color={m.color}>{m.text}</Tag>; } },
        { title: '类型', dataIndex: 'scope', width: 90, render: (v: string) => <Text style={{ fontSize: 12, color: '#888' }}>{SCOPE_LABEL[v] || v}</Text> },
        {
          title: '服务内容', dataIndex: 'service_name', width: 200, ellipsis: true,
          render: (v: string, r: any) => {
            const svc = (v || '').trim();
            const unit = (r.unit_key || '').trim();
            if (!svc) return <Text type="secondary" style={{ fontSize: 12 }}>-</Text>;
            return <Tag color="geekblue" style={{ fontSize: 12 }}>{svc}{unit ? ` #${unit}` : ''}</Tag>;
          },
        },
        { title: '资料名', dataIndex: 'doc_name', ellipsis: true, render: (v: string) => <Text style={{ fontSize: 12 }}>{v || '-'}</Text> },
        { title: '文件名', dataIndex: 'file_name', ellipsis: true, render: (v: string) => <Text type="secondary" style={{ fontSize: 12 }}>{v || '-'}</Text> },
        { title: '申请人', dataIndex: 'applicant_idx', width: 70, render: (v: number) => v > 0 ? <Tag>#{v}</Tag> : '-' },
      ]}
    />
  );
};

export default DocChangeLog;
