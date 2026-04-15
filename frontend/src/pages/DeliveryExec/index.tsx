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

const STATUS: Record<string, { labelKey: string; badge: any; color: string }> = {
  awaiting_assignment: { labelKey: 'deliveryExec.status.awaitingAssignment', badge: 'default', color: 'default' },
  assigned: { labelKey: 'deliveryExec.status.assigned', badge: 'processing', color: 'blue' },
  in_progress: { labelKey: 'deliveryExec.status.inProgress', badge: 'warning', color: 'orange' },
  completed: { labelKey: 'deliveryExec.status.completed', badge: 'success', color: 'green' },
};

const STEP_STATUS: Record<string, { labelKey: string; color: string }> = {
  pending: { labelKey: 'deliveryExec.step.pending', color: 'default' },
  doing: { labelKey: 'deliveryExec.step.doing', color: 'processing' },
  done: { labelKey: 'deliveryExec.step.done', color: 'success' },
  blocked: { labelKey: 'deliveryExec.step.blocked', color: 'error' },
};

const PRIORITY: Record<string, { labelKey: string; color: string }> = {
  normal: { labelKey: 'deliveryExec.priority.normal', color: 'default' },
  urgent: { labelKey: 'deliveryExec.priority.urgent', color: 'red' },
  critical: { labelKey: 'deliveryExec.priority.critical', color: 'volcano' },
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
      message.error(res.errorMessage || intl.formatMessage({ id: 'deliveryExec.loadFailed' }));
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
      message.success(intl.formatMessage({ id: 'deliveryExec.started' }));
      reloadDetail();
    } else {
      message.error(res.errorMessage || intl.formatMessage({ id: 'deliveryExec.opFailed' }));
    }
  };

  const handleReject = async (id: number) => {
    let reason = '';
    Modal.confirm({
      title: intl.formatMessage({ id: 'deliveryExec.rejectTitle' }),
      content: (
        <Input.TextArea
          autoFocus
          rows={4}
          placeholder={intl.formatMessage({ id: 'deliveryExec.rejectPlaceholder' })}
          onChange={(e) => (reason = e.target.value)}
        />
      ),
      okText: intl.formatMessage({ id: 'deliveryExec.rejectOk' }),
      okButtonProps: { danger: true },
      onOk: async () => {
        if (!reason.trim()) {
          message.warning(intl.formatMessage({ id: 'deliveryExec.rejectReasonRequired' }));
          throw new Error('empty');
        }
        const res: any = await rejectDeliveryTask({ id, reason: reason.trim() });
        if (res.success) {
          message.success(intl.formatMessage({ id: 'deliveryExec.rejected' }));
          setDrawerOpen(false);
          reloadDetail();
        } else {
          message.error(res.errorMessage || intl.formatMessage({ id: 'deliveryExec.rejectFailed' }));
          throw new Error('fail');
        }
      },
    });
  };

  const handleComplete = async (id: number) => {
    const res: any = await completeDeliveryTask(id);
    if (res.success) {
      message.success(intl.formatMessage({ id: 'deliveryExec.taskCompleted' }));
      setDrawerOpen(false);
      reloadDetail();
    } else {
      message.error(res.errorMessage || intl.formatMessage({ id: 'deliveryExec.completeFailed' }));
    }
  };

  const updateStep = async (index: number, status: string, notes: string) => {
    const id = detail.data.id;
    const res: any = await updateDeliveryStep({ id, index, status, notes });
    if (res.success) {
      message.success(intl.formatMessage({ id: 'deliveryExec.saved' }));
      reloadDetail();
    } else {
      message.error(res.errorMessage || intl.formatMessage({ id: 'deliveryExec.saveFailed' }));
    }
  };

  const handleDeleteFile = async (fileId: string) => {
    const id = detail.data.id;
    const res: any = await deleteDeliveryFile({ id, file_id: fileId });
    if (res.success) {
      message.success(intl.formatMessage({ id: 'deliveryExec.deleted' }));
      reloadDetail();
    } else {
      message.error(res.errorMessage || intl.formatMessage({ id: 'deliveryExec.deleteFailed' }));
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
            {intl.formatMessage({ id: 'deliveryExec.title' })}
          </Typography.Title>
          <Segmented
            value={filter || 'all'}
            onChange={(v) => setFilter(v === 'all' ? '' : String(v))}
            options={[
              { label: intl.formatMessage({ id: 'common.all' }), value: 'all' },
              { label: intl.formatMessage({ id: 'deliveryExec.status.assigned' }), value: 'assigned' },
              { label: intl.formatMessage({ id: 'deliveryExec.status.inProgress' }), value: 'in_progress' },
              { label: intl.formatMessage({ id: 'deliveryExec.status.completed' }), value: 'completed' },
            ]}
          />
        </Space>
        <Button icon={<ReloadOutlined />} onClick={load} loading={loading}>
          {intl.formatMessage({ id: 'common.refresh' })}
        </Button>
      </div>

      {tasks.length === 0 ? (
        <Empty description={loading ? intl.formatMessage({ id: 'common.loading' }) : intl.formatMessage({ id: 'common.noData2' })} />
      ) : (
        <div
          style={{
            display: 'grid',
            gap: 12,
            gridTemplateColumns: 'repeat(auto-fill, minmax(360px, 1fr))',
          }}
        >
          {tasks.map((t) => {
            const s = STATUS[t.status];
            const statusLabel = s ? intl.formatMessage({ id: s.labelKey }) : t.status;
            const p = PRIORITY[t.priority || 'normal'];
            const priorityLabel = p ? intl.formatMessage({ id: p.labelKey }) : '';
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
                    <Badge status={s?.badge || 'default'} text={statusLabel} />
                    {t.priority && t.priority !== 'normal' ? (
                      <Tag color={p.color}>{priorityLabel}</Tag>
                    ) : null}
                  </Space>
                }
                extra={
                  t.due_date ? <span style={{ color: '#ff4d4f', fontSize: 12 }}>{intl.formatMessage({ id: 'deliveryExec.dueBy' }, { date: t.due_date })}</span> : null
                }
              >
                <div style={{ fontSize: 15, fontWeight: 500, marginBottom: 4 }}>{t.service_name}</div>
                <div style={{ color: '#666', fontSize: 13 }}>
                  {t.opportunity_name} · {t.customer_name}
                </div>
                <div style={{ marginTop: 10, fontSize: 12, color: '#999' }}>
                  {intl.formatMessage({ id: 'deliveryExec.progress' }, { done: doneSteps, total: totalSteps, at: t.assigned_at || '-' })}
                </div>
                {t.rejection_reason ? (
                  <div style={{ marginTop: 6, color: '#ff4d4f', fontSize: 12 }}>
                    {intl.formatMessage({ id: 'deliveryExec.rejectedBefore' }, { reason: t.rejection_reason })}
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
        title={detail?.data ? `${intl.formatMessage({ id: 'deliveryExec.taskDetail' })} - ${detail.data.service_name}` : intl.formatMessage({ id: 'deliveryExec.taskDetail' })}
        open={drawerOpen}
        onClose={() => setDrawerOpen(false)}
        width="70vw"
        extra={
          detail?.data ? (
            <Space>
              {detail.data.status === 'assigned' ? (
                <>
                  <Button icon={<RollbackOutlined />} danger onClick={() => handleReject(detail.data.id)}>
                    {intl.formatMessage({ id: 'deliveryExec.reject' })}
                  </Button>
                  <Button type="primary" onClick={() => handleStart(detail.data.id)}>
                    {intl.formatMessage({ id: 'deliveryExec.start' })}
                  </Button>
                </>
              ) : null}
              {detail.data.status === 'in_progress' ? (
                <>
                  <Button icon={<RollbackOutlined />} danger onClick={() => handleReject(detail.data.id)}>
                    {intl.formatMessage({ id: 'deliveryExec.reject' })}
                  </Button>
                  <Popconfirm
                    title={intl.formatMessage({ id: 'deliveryExec.confirmComplete' })}
                    description={intl.formatMessage({ id: 'deliveryExec.confirmCompleteDesc' })}
                    onConfirm={() => handleComplete(detail.data.id)}
                  >
                    <Button type="primary" icon={<CheckCircleOutlined />}>
                      {intl.formatMessage({ id: 'deliveryExec.complete' })}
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
              <Descriptions.Item label={intl.formatMessage({ id: 'deliveryExec.labelOpp' })}>{detail.data.opportunity_name}</Descriptions.Item>
              <Descriptions.Item label={intl.formatMessage({ id: 'deliveryExec.labelOwner' })}>{detail.data.opp_owner || '-'}</Descriptions.Item>
              <Descriptions.Item label={intl.formatMessage({ id: 'deliveryExec.labelExecutor' })}>
                {detail.data.assigned_user_name || detail.data.assigned_to_name || '-'}
              </Descriptions.Item>
              <Descriptions.Item label={intl.formatMessage({ id: 'deliveryExec.labelService' })}>{detail.data.service_name}</Descriptions.Item>
              <Descriptions.Item label={intl.formatMessage({ id: 'deliveryExec.labelDueDate' })}>{detail.data.due_date || '-'}</Descriptions.Item>
              <Descriptions.Item label={intl.formatMessage({ id: 'deliveryExec.labelStatus' })}>
                <Badge
                  status={STATUS[detail.data.status]?.badge || 'default'}
                  text={STATUS[detail.data.status] ? intl.formatMessage({ id: STATUS[detail.data.status].labelKey }) : detail.data.status}
                />
              </Descriptions.Item>
              <Descriptions.Item label={intl.formatMessage({ id: 'deliveryExec.labelPriority' })}>
                {(() => {
                  const p = PRIORITY[detail.data.priority || 'normal'];
                  return <Tag color={p.color}>{intl.formatMessage({ id: p.labelKey })}</Tag>;
                })()}
              </Descriptions.Item>
            </Descriptions>

            {(detail.data.opp_requirement || detail.quotation_item?.notes || detail.quotation_item?.quantity > 1) ? (
              <>
                <Typography.Title level={5} style={{ marginTop: 20 }}>{intl.formatMessage({ id: 'deliveryExec.requirement' })}</Typography.Title>
                <Descriptions column={1} size="small" bordered>
                  {detail.quotation_item?.quantity && detail.quotation_item.quantity > 1 ? (
                    <Descriptions.Item label={intl.formatMessage({ id: 'deliveryExec.labelQuantity' })}>{detail.quotation_item.quantity}</Descriptions.Item>
                  ) : null}
                  {detail.quotation_item?.notes ? (
                    <Descriptions.Item label={intl.formatMessage({ id: 'deliveryExec.labelServiceNotes' })}>
                      <span style={{ whiteSpace: 'pre-wrap' }}>{detail.quotation_item.notes}</span>
                    </Descriptions.Item>
                  ) : null}
                  {detail.data.opp_requirement ? (
                    <Descriptions.Item label={intl.formatMessage({ id: 'deliveryExec.labelOppRequirement' })}>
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
              <Empty description={intl.formatMessage({ id: 'deliveryExec.customerNotSubmitted' })} />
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
                          <FileOutlined /> {d.file_name || intl.formatMessage({ id: 'deliveryExec.downloadFile' })}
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
              <Empty description={intl.formatMessage({ id: 'deliveryExec.stepsNotConfigured' })} />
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
                          {STEP_STATUS[pr.status] ? intl.formatMessage({ id: STEP_STATUS[pr.status].labelKey }) : pr.status}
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
                          <div style={{ color: '#666', fontSize: 12 }}>{intl.formatMessage({ id: 'deliveryExec.notesLabel' }, { notes: pr.notes })}</div>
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
                    message.success(intl.formatMessage({ id: 'deliveryExec.uploadSuccess' }, { name: info.file.name }));
                    reloadDetail();
                  } else {
                    message.error(res?.errorMessage || intl.formatMessage({ id: 'deliveryExec.uploadFailed' }));
                  }
                } else if (info.file.status === 'error') {
                  message.error(intl.formatMessage({ id: 'deliveryExec.uploadFailedName' }, { name: info.file.name }));
                }
              }}
            >
              <Button icon={<UploadOutlined />}>{intl.formatMessage({ id: 'deliveryExec.uploadFile' })}</Button>
            </Upload>
            <div style={{ marginTop: 12 }}>
              {files.length === 0 ? (
                <Empty description={intl.formatMessage({ id: 'deliveryExec.noDeliveryFiles' })} />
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
                          {intl.formatMessage({ id: 'common.download' })}
                        </a>,
                        <Popconfirm
                          key="del"
                          title={intl.formatMessage({ id: 'deliveryExec.confirmDeleteFile' })}
                          onConfirm={() => handleDeleteFile(f.id)}
                        >
                          <a style={{ color: '#ff4d4f' }}>
                            <DeleteOutlined /> {intl.formatMessage({ id: 'deliveryExec.delete' })}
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
  const intl = useIntl();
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
            {intl.formatMessage({ id: v.labelKey })}
          </Button>
        ))}
      </Space>
      <Input.TextArea
        rows={2}
        value={notes}
        onChange={(e) => setNotes(e.target.value)}
        placeholder={intl.formatMessage({ id: 'deliveryExec.progressNotes' })}
      />
      <div style={{ marginTop: 6, textAlign: 'right' }}>
        <Button size="small" type="primary" onClick={() => onSave(status, notes)}>
          {intl.formatMessage({ id: 'deliveryExec.save' })}
        </Button>
      </div>
    </div>
  );
};

export default DeliveryExec;
