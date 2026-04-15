import {
  getMyDeliveryTasks,
  getDeliveryTaskDetail,
  startDeliveryTask,
  updateDeliveryStep,
  completeDeliveryTask,
  rejectDeliveryTask,
  deleteDeliveryFile,
} from '@/services/api';
import { useModel, useIntl } from '@umijs/max';
import { API_BASE_URL } from '@/services/config';
import {
  Card,
  Tag,
  Badge,
  Space,
  Button,
  Drawer,
  Steps,
  Input,
  Upload,
  List,
  Modal,
  message,
  Empty,
  Descriptions,
  Typography,
  Segmented,
  Tooltip,
  Popconfirm,
} from 'antd';
import {
  UploadOutlined,
  ReloadOutlined,
  CheckCircleOutlined,
  RollbackOutlined,
  FileOutlined,
  DeleteOutlined,
} from '@ant-design/icons';
import React, { useEffect, useState } from 'react';

const STATUS: Record<string, { label: string; badge: any; color: string }> = {
  awaiting_assignment: { label: '待分配', badge: 'default', color: 'default' },
  assigned: { label: '待开始', badge: 'processing', color: 'blue' },
  in_progress: { label: '进行中', badge: 'warning', color: 'orange' },
  completed: { label: '已完成', badge: 'success', color: 'green' },
};

const STEP_STATUS: Record<string, { label: string; color: string }> = {
  pending: { label: '未开始', color: 'default' },
  doing: { label: '进行中', color: 'processing' },
  done: { label: '已完成', color: 'success' },
  blocked: { label: '受阻', color: 'error' },
};

const PRIORITY: Record<string, { label: string; color: string }> = {
  normal: { label: '普通', color: 'default' },
  urgent: { label: '紧急', color: 'red' },
  critical: { label: '非常紧急', color: 'volcano' },
};

const DeliveryExec: React.FC = () => {
  const intl = useIntl();
  const { initialState } = useModel('@@initialState');
  const token = (initialState as any)?.currentUser?.token || localStorage.getItem('token') || '';

  const [filter, setFilter] = useState<string>('');
  const [tasks, setTasks] = useState<any[]>([]);
  const [loading, setLoading] = useState(false);
  const [detail, setDetail] = useState<any>(null);
  const [drawerOpen, setDrawerOpen] = useState(false);

  const load = async () => {
    setLoading(true);
    try {
      const res: any = await getMyDeliveryTasks(filter ? { status: filter } : {});
      setTasks(res.data || []);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, [filter]);

  const openDetail = async (id: number) => {
    const res: any = await getDeliveryTaskDetail(id);
    if (!res.success) {
      message.error(res.errorMessage || '加载失败');
      return;
    }
    setDetail(res);
    setDrawerOpen(true);
  };

  const reloadDetail = async () => {
    if (detail?.data?.id) {
      const res: any = await getDeliveryTaskDetail(detail.data.id);
      setDetail(res);
    }
    load();
  };

  const handleStart = async (id: number) => {
    const res: any = await startDeliveryTask(id);
    if (res.success) {
      message.success('已开始任务');
      reloadDetail();
    } else {
      message.error(res.errorMessage || '操作失败');
    }
  };

  const handleReject = async (id: number) => {
    let reason = '';
    Modal.confirm({
      title: '打回任务',
      content: (
        <Input.TextArea
          autoFocus
          rows={4}
          placeholder="请说明打回原因（如资料不完整等）"
          onChange={(e) => (reason = e.target.value)}
        />
      ),
      okText: '确认打回',
      okButtonProps: { danger: true },
      onOk: async () => {
        if (!reason.trim()) {
          message.warning('请填写打回原因');
          throw new Error('empty');
        }
        const res: any = await rejectDeliveryTask({ id, reason: reason.trim() });
        if (res.success) {
          message.success('已打回');
          setDrawerOpen(false);
          reloadDetail();
        } else {
          message.error(res.errorMessage || '打回失败');
          throw new Error('fail');
        }
      },
    });
  };

  const handleComplete = async (id: number) => {
    const res: any = await completeDeliveryTask(id);
    if (res.success) {
      message.success('任务已完成');
      setDrawerOpen(false);
      reloadDetail();
    } else {
      message.error(res.errorMessage || '完成失败');
    }
  };

  const updateStep = async (index: number, status: string, notes: string) => {
    const id = detail.data.id;
    const res: any = await updateDeliveryStep({ id, index, status, notes });
    if (res.success) {
      message.success('已保存');
      reloadDetail();
    } else {
      message.error(res.errorMessage || '保存失败');
    }
  };

  const handleDeleteFile = async (fileId: string) => {
    const id = detail.data.id;
    const res: any = await deleteDeliveryFile({ id, file_id: fileId });
    if (res.success) {
      message.success('已删除');
      reloadDetail();
    } else {
      message.error(res.errorMessage || '删除失败');
    }
  };

  const parseList = (s: string) => {
    try {
      return JSON.parse(s || '[]') || [];
    } catch {
      return [];
    }
  };
  const steps = detail ? parseList(detail.data.delivery_steps) : [];
  const progress = detail ? parseList(detail.data.step_progress) : [];
  const files = detail ? parseList(detail.data.delivery_files) : [];
  const customerDocs = detail?.customer_docs || [];

  return (
    <div style={{ padding: '12px 0' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 16, alignItems: 'center' }}>
        <Space>
          <Typography.Title level={4} style={{ margin: 0 }}>
            我的交付任务
          </Typography.Title>
          <Segmented
            value={filter || 'all'}
            onChange={(v) => setFilter(v === 'all' ? '' : String(v))}
            options={[
              { label: '全部', value: 'all' },
              { label: '待开始', value: 'assigned' },
              { label: '进行中', value: 'in_progress' },
              { label: '已完成', value: 'completed' },
            ]}
          />
        </Space>
        <Button icon={<ReloadOutlined />} onClick={load} loading={loading}>
          刷新
        </Button>
      </div>

      {tasks.length === 0 ? (
        <Empty description={loading ? '加载中...' : '暂无任务'} />
      ) : (
        <div
          style={{
            display: 'grid',
            gap: 12,
            gridTemplateColumns: 'repeat(auto-fill, minmax(360px, 1fr))',
          }}
        >
          {tasks.map((t) => {
            const s = STATUS[t.status] || { label: t.status, badge: 'default' };
            const p = PRIORITY[t.priority || 'normal'];
            const pr = parseList(t.step_progress);
            const totalSteps = parseList(t.delivery_steps).length;
            const doneSteps = pr.filter((x: any) => x.status === 'done').length;
            return (
              <Card
                key={t.id}
                size="small"
                hoverable
                onClick={() => openDetail(t.id)}
                title={
                  <Space>
                    <Badge status={s.badge} text={s.label} />
                    {t.priority && t.priority !== 'normal' ? (
                      <Tag color={p.color}>{p.label}</Tag>
                    ) : null}
                  </Space>
                }
                extra={
                  t.due_date ? <span style={{ color: '#ff4d4f', fontSize: 12 }}>截止 {t.due_date}</span> : null
                }
              >
                <div style={{ fontSize: 15, fontWeight: 500, marginBottom: 4 }}>{t.service_name}</div>
                <div style={{ color: '#666', fontSize: 13 }}>
                  {t.opportunity_name} · {t.customer_name}
                </div>
                <div style={{ marginTop: 10, fontSize: 12, color: '#999' }}>
                  进度 {doneSteps}/{totalSteps} 步 · 分配 {t.assigned_at || '-'}
                </div>
                {t.rejection_reason ? (
                  <div style={{ marginTop: 6, color: '#ff4d4f', fontSize: 12 }}>
                    曾打回：{t.rejection_reason}
                  </div>
                ) : null}
                <div style={{ marginTop: 10, textAlign: 'right' }}>
                  <Button
                    type="primary"
                    size="small"
                    onClick={(e) => {
                      e.stopPropagation();
                      openDetail(t.id);
                    }}
                  >
                    {intl.formatMessage({ id: 'deliveryExec.viewDetail' })}
                  </Button>
                </div>
              </Card>
            );
          })}
        </div>
      )}

      <Drawer
        title={detail?.data ? `任务详情 - ${detail.data.service_name}` : '任务详情'}
        open={drawerOpen}
        onClose={() => setDrawerOpen(false)}
        width="70vw"
        extra={
          detail?.data ? (
            <Space>
              {detail.data.status === 'assigned' ? (
                <>
                  <Button icon={<RollbackOutlined />} danger onClick={() => handleReject(detail.data.id)}>
                    打回
                  </Button>
                  <Button type="primary" onClick={() => handleStart(detail.data.id)}>
                    开始任务
                  </Button>
                </>
              ) : null}
              {detail.data.status === 'in_progress' ? (
                <>
                  <Button icon={<RollbackOutlined />} danger onClick={() => handleReject(detail.data.id)}>
                    打回
                  </Button>
                  <Popconfirm
                    title="确认完成整个任务？"
                    description="请确认所有步骤都已完成并上传必要文件"
                    onConfirm={() => handleComplete(detail.data.id)}
                  >
                    <Button type="primary" icon={<CheckCircleOutlined />}>
                      完成任务
                    </Button>
                  </Popconfirm>
                </>
              ) : null}
            </Space>
          ) : null
        }
      >
        {detail?.data && (
          <>
            <Descriptions column={2} size="small" bordered>
              <Descriptions.Item label="商机">{detail.data.opportunity_name}</Descriptions.Item>
              <Descriptions.Item label="负责销售">{detail.data.opp_owner || '-'}</Descriptions.Item>
              <Descriptions.Item label="服务">{detail.data.service_name}</Descriptions.Item>
              <Descriptions.Item label="截止日期">{detail.data.due_date || '-'}</Descriptions.Item>
              <Descriptions.Item label="状态">
                <Badge
                  status={STATUS[detail.data.status]?.badge || 'default'}
                  text={STATUS[detail.data.status]?.label || detail.data.status}
                />
              </Descriptions.Item>
              <Descriptions.Item label="优先级">
                {(() => {
                  const p = PRIORITY[detail.data.priority || 'normal'];
                  return <Tag color={p.color}>{p.label}</Tag>;
                })()}
              </Descriptions.Item>
            </Descriptions>

            {(detail.data.opp_requirement || detail.quotation_item?.notes || detail.quotation_item?.quantity > 1) ? (
              <>
                <Typography.Title level={5} style={{ marginTop: 20 }}>{intl.formatMessage({ id: 'deliveryExec.requirement' })}</Typography.Title>
                <Descriptions column={1} size="small" bordered>
                  {detail.quotation_item?.quantity && detail.quotation_item.quantity > 1 ? (
                    <Descriptions.Item label="办理数量">{detail.quotation_item.quantity}</Descriptions.Item>
                  ) : null}
                  {detail.quotation_item?.notes ? (
                    <Descriptions.Item label="服务备注">
                      <span style={{ whiteSpace: 'pre-wrap' }}>{detail.quotation_item.notes}</span>
                    </Descriptions.Item>
                  ) : null}
                  {detail.data.opp_requirement ? (
                    <Descriptions.Item label="商机需求">
                      <span style={{ whiteSpace: 'pre-wrap' }}>{detail.data.opp_requirement}</span>
                    </Descriptions.Item>
                  ) : null}
                </Descriptions>
              </>
            ) : null}

            <Typography.Title level={5} style={{ marginTop: 24 }}>
              {intl.formatMessage({ id: 'deliveryExec.customerDocs' })}
              {detail.required_customer_documents ? (
                <Tooltip title={detail.required_customer_documents}>
                  <Typography.Text type="secondary" style={{ marginLeft: 8, fontSize: 12 }}>
                    {intl.formatMessage({ id: 'dispatch.requiredDocs' })} ℹ️
                  </Typography.Text>
                </Tooltip>
              ) : null}
            </Typography.Title>
            {customerDocs.length === 0 ? (
              <Empty description="客户尚未提交资料" />
            ) : (
              <List
                size="small"
                grid={{ gutter: 12, column: 2, xs: 1, sm: 1, md: 2 }}
                dataSource={customerDocs}
                renderItem={(d: any) => (
                  <List.Item>
                    <Card size="small" title={d.doc_name || d.document_name || d.name || intl.formatMessage({ id: 'deliveryExec.document' })}>
                      {d.file_path ? (
                        <a
                          href={`${API_BASE_URL}?action=serveFile&path=${encodeURIComponent(d.file_path)}`}
                          target="_blank"
                          rel="noreferrer"
                        >
                          <FileOutlined /> {d.file_name || '下载文件'}
                        </a>
                      ) : (d.text_value || d.text_content) ? (
                        <div style={{ whiteSpace: 'pre-wrap', color: '#333' }}>{d.text_value || d.text_content}</div>
                      ) : (
                        <span style={{ color: '#999' }}>{intl.formatMessage({ id: 'deliveryExec.noContent' })}</span>
                      )}
                    </Card>
                  </List.Item>
                )}
              />
            )}

            <Typography.Title level={5} style={{ marginTop: 24 }}>
              {intl.formatMessage({ id: 'deliveryExec.deliverySteps' })}
            </Typography.Title>
            {steps.length === 0 ? (
              <Empty description="未配置交付步骤" />
            ) : (
              <Steps
                direction="vertical"
                current={-1}
                items={steps.map((s: any, idx: number) => {
                  const pr = progress[idx] || { status: 'pending', notes: '' };
                  const readOnly =
                    detail.data.status === 'completed' || detail.data.status === 'awaiting_assignment';
                  return {
                    title: (
                      <Space>
                        <span>{s.title}</span>
                        <Tag color={STEP_STATUS[pr.status]?.color || 'default'}>
                          {STEP_STATUS[pr.status]?.label || pr.status}
                        </Tag>
                      </Space>
                    ),
                    status:
                      pr.status === 'done'
                        ? 'finish'
                        : pr.status === 'doing'
                        ? 'process'
                        : pr.status === 'blocked'
                        ? 'error'
                        : 'wait',
                    description: (
                      <div style={{ marginTop: 4 }}>
                        {s.description ? (
                          <div style={{ color: '#666', marginBottom: 6 }}>{s.description}</div>
                        ) : null}
                        {pr.completed_at ? (
                          <div style={{ fontSize: 12, color: '#999' }}>
                            {pr.completed_by} · {pr.completed_at}
                          </div>
                        ) : null}
                        {!readOnly ? (
                          <StepEditor
                            step={pr}
                            onSave={(status, notes) => updateStep(idx, status, notes)}
                          />
                        ) : pr.notes ? (
                          <div style={{ color: '#666', fontSize: 12 }}>备注：{pr.notes}</div>
                        ) : null}
                      </div>
                    ),
                  };
                })}
              />
            )}

            <Typography.Title level={5} style={{ marginTop: 24 }}>
              {intl.formatMessage({ id: 'deliveryExec.deliveryFiles' })}
              {detail.required_delivery_documents ? (
                <Tooltip title={detail.required_delivery_documents}>
                  <Typography.Text type="secondary" style={{ marginLeft: 8, fontSize: 12 }}>
                    {intl.formatMessage({ id: 'dispatch.requiredDocs' })} ℹ️
                  </Typography.Text>
                </Tooltip>
              ) : null}
            </Typography.Title>
            <Upload
              name="file"
              action={`${API_BASE_URL}?action=uploadDeliveryFile`}
              headers={{ Authorization: `Bearer ${token}` }}
              data={{ id: detail.data.id }}
              showUploadList={false}
              disabled={detail.data.status === 'completed' || detail.data.status === 'awaiting_assignment'}
              onChange={(info) => {
                if (info.file.status === 'done') {
                  const res: any = info.file.response;
                  if (res?.success) {
                    message.success(`${info.file.name} 上传成功`);
                    reloadDetail();
                  } else {
                    message.error(res?.errorMessage || '上传失败');
                  }
                } else if (info.file.status === 'error') {
                  message.error(`${info.file.name} 上传失败`);
                }
              }}
            >
              <Button icon={<UploadOutlined />}>{intl.formatMessage({ id: 'deliveryExec.uploadFile' })}</Button>
            </Upload>
            <div style={{ marginTop: 12 }}>
              {files.length === 0 ? (
                <Empty description="暂无交付文件" />
              ) : (
                <List
                  size="small"
                  dataSource={files}
                  renderItem={(f: any) => (
                    <List.Item
                      actions={[
                        <a
                          key="dl"
                          href={`${API_BASE_URL}?action=serveFile&path=${encodeURIComponent(f.path)}`}
                          target="_blank"
                          rel="noreferrer"
                        >
                          下载
                        </a>,
                        <Popconfirm
                          key="del"
                          title="确认删除该文件？"
                          onConfirm={() => handleDeleteFile(f.id)}
                        >
                          <a style={{ color: '#ff4d4f' }}>
                            <DeleteOutlined /> 删除
                          </a>
                        </Popconfirm>,
                      ]}
                    >
                      <List.Item.Meta
                        title={
                          <Space>
                            <FileOutlined /> {f.name}
                          </Space>
                        }
                        description={
                          <span style={{ color: '#999', fontSize: 12 }}>
                            {f.uploaded_at} · {(f.size / 1024).toFixed(1)} KB
                          </span>
                        }
                      />
                    </List.Item>
                  )}
                />
              )}
            </div>
          </>
        )}
      </Drawer>
    </div>
  );
};

const StepEditor: React.FC<{ step: any; onSave: (status: string, notes: string) => void }> = ({
  step,
  onSave,
}) => {
  const [notes, setNotes] = useState(step.notes || '');
  const [status, setStatus] = useState(step.status || 'pending');

  useEffect(() => {
    setNotes(step.notes || '');
    setStatus(step.status || 'pending');
  }, [step]);

  return (
    <div style={{ marginTop: 8, padding: 8, background: '#fafafa', borderRadius: 4 }}>
      <Space style={{ marginBottom: 6 }}>
        {Object.entries(STEP_STATUS).map(([k, v]) => (
          <Button
            key={k}
            size="small"
            type={status === k ? 'primary' : 'default'}
            onClick={() => setStatus(k)}
          >
            {v.label}
          </Button>
        ))}
      </Space>
      <Input.TextArea
        rows={2}
        value={notes}
        onChange={(e) => setNotes(e.target.value)}
        placeholder="进展备注（选填）"
      />
      <div style={{ marginTop: 6, textAlign: 'right' }}>
        <Button size="small" type="primary" onClick={() => onSave(status, notes)}>
          保存
        </Button>
      </div>
    </div>
  );
};

export default DeliveryExec;
