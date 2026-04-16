import {
  getMyDeliveryTasks,
  getDeliveryTaskDetail,
  startDeliveryTask,
  updateDeliveryStep,
  completeDeliveryTask,
  rejectDeliveryTask,
  deleteDeliveryFile,
  submitDailyReport,
  deleteDailyReport,
  getProductVendors,
  getTaskCosts,
  submitTaskCosts,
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
  Row,
  Col,
  Avatar,
  Statistic,
  Timeline,
  Progress,
} from 'antd';
import {
  UploadOutlined,
  ReloadOutlined,
  CheckCircleOutlined,
  RollbackOutlined,
  FileOutlined,
  DeleteOutlined,
  PlusOutlined,
  DollarOutlined,
} from '@ant-design/icons';
import { InputNumber, Select, Checkbox } from 'antd';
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
      setCostModalOpen(false);
      setDrawerOpen(false);
      reloadDetail();
    } else {
      if (res.error_code === 'costs_required') {
        message.warning('请先登记交付成本');
        openCostModal();
      } else {
        message.error(res.errorMessage || intl.formatMessage({ id: 'deliveryExec.completeFailed' }));
      }
    }
  };

  // --- 成本登记 ---
  const [costModalOpen, setCostModalOpen] = useState(false);
  const [costLoading, setCostLoading] = useState(false);
  const [costVendors, setCostVendors] = useState<any[]>([]);
  const [existingCosts, setExistingCosts] = useState<any[]>([]);
  const [noExternalCost, setNoExternalCost] = useState(false);
  const [costRows, setCostRows] = useState<
    { vendor_id?: number; amount?: number; currency: string; notes: string }[]
  >([]);

  const openCostModal = async () => {
    if (!detail?.data) return;
    setCostModalOpen(true);
    setCostLoading(true);
    setNoExternalCost(false);
    try {
      const pid = Number(detail.data.product_id) || 0;
      const tid = Number(detail.data.id);
      const [vRes, cRes]: any[] = await Promise.all([
        pid ? getProductVendors(pid) : Promise.resolve({ data: [] }),
        getTaskCosts(tid),
      ]);
      const vendors = vRes.data || [];
      const existing = cRes.data || [];
      setCostVendors(vendors);
      setExistingCosts(existing);

      // 预填：优先已有 pending 记录；否则按 product_vendors 生成候选行（每个供应商一行，默认金额=default_cost）
      const pending = existing.filter((c: any) => c.status === 'pending');
      if (pending.length > 0) {
        setCostRows(
          pending.map((c: any) => ({
            vendor_id: c.vendor_id,
            amount: Number(c.amount) || 0,
            currency: c.currency || 'IDR',
            notes: c.notes || '',
          })),
        );
      } else if (vendors.length > 0) {
        setCostRows(
          vendors.map((v: any) => ({
            vendor_id: v.vendor_id,
            amount: Number(v.default_cost) || 0,
            currency: v.vendor_currency || 'IDR',
            notes: '',
          })),
        );
      } else {
        setCostRows([{ amount: 0, currency: 'IDR', notes: '' }]);
      }
    } catch (e: any) {
      message.error('加载失败：' + (e?.message || e));
    } finally {
      setCostLoading(false);
    }
  };

  const addCostRow = () => {
    setCostRows([...costRows, { amount: 0, currency: 'IDR', notes: '' }]);
  };
  const updateCostRow = (idx: number, patch: any) => {
    const n = [...costRows];
    n[idx] = { ...n[idx], ...patch };
    setCostRows(n);
  };
  const removeCostRow = (idx: number) => {
    setCostRows(costRows.filter((_, i) => i !== idx));
  };

  const submitCostsAndComplete = async () => {
    if (!detail?.data) return;
    const tid = Number(detail.data.id);
    let items: any[] = [];
    if (noExternalCost) {
      items = [{ amount: 0, currency: 'IDR', notes: '自营/无外部成本' }];
    } else {
      if (costVendors.length === 0) {
        message.warning('该服务未预设供应商，请联系管理员维护后再完成任务，或勾选"本任务无外部成本"');
        return;
      }
      for (const r of costRows) {
        const amt = Number(r.amount) || 0;
        if (amt > 0 && !r.vendor_id) {
          message.warning('金额大于 0 时必须选择供应商');
          return;
        }
        items.push({
          vendor_id: r.vendor_id || 0,
          amount: amt,
          currency: r.currency || 'IDR',
          notes: r.notes || '',
        });
      }
      if (items.length === 0) {
        message.warning('请至少登记一条成本记录');
        return;
      }
    }
    const res: any = await submitTaskCosts({ task_id: tid, items });
    if (!res.success) {
      message.error(res.errorMessage || '成本登记失败');
      return;
    }
    // 接着完成任务
    await handleComplete(tid);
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

  const currentUser: any = (initialState as any)?.currentUser || {};
  const userName = currentUser.name || currentUser.username || '';
  const userRole = currentUser.role_name || currentUser.role || '';
  const hour = new Date().getHours();
  const greeting = hour < 6 ? '凌晨好' : hour < 11 ? '早安' : hour < 14 ? '午安' : hour < 18 ? '下午好' : '晚上好';

  const countAll = tasks.length;
  const countInProgress = tasks.filter((t) => t.status === 'in_progress').length;
  const countAssigned = tasks.filter((t) => t.status === 'assigned').length;
  const countCompleted = tasks.filter((t) => t.status === 'completed').length;

  const recentReports = tasks
    .flatMap((t: any) => {
      const list = parseList(t.daily_reports);
      return list.map((r: any) => ({ ...r, task: t }));
    })
    .sort((a, b) => String(b.created_at || '').localeCompare(String(a.created_at || '')))
    .slice(0, 10);

  return (
    <div style={{ padding: '12px 0' }}>
      <Card bordered={false} style={{ marginBottom: 16 }} bodyStyle={{ padding: '16px 24px' }}>
        <Row align="middle" gutter={16}>
          <Col flex="auto">
            <Space size={16} align="center">
              <Avatar size={56} style={{ background: '#1677ff', fontSize: 20 }}>
                {userName.slice(0, 1).toUpperCase() || 'U'}
              </Avatar>
              <div>
                <div style={{ fontSize: 18, fontWeight: 500 }}>
                  {greeting}，{userName}，{intl.formatMessage({ id: 'deliveryExec.title' })}
                </div>
                <div style={{ color: '#888', fontSize: 13, marginTop: 2 }}>
                  {userRole}{userRole ? ' · ' : ''}今日共 {countAll} 个任务,其中 {countInProgress} 个执行中
                </div>
              </div>
            </Space>
          </Col>
          <Col>
            <Space size={48}>
              <Statistic title="任务总数" value={countAll} />
              <Statistic title="执行中" value={countInProgress} valueStyle={{ color: '#fa8c16' }} />
              <Statistic title="已完成" value={countCompleted} valueStyle={{ color: '#52c41a' }} />
            </Space>
          </Col>
        </Row>
      </Card>

      <Row gutter={16}>
        <Col xs={24} lg={16}>
          <Card
            bordered={false}
            title={
              <Space>
                <span>进行中的项目</span>
                <Segmented
                  size="small"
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
            }
            extra={
              <Button type="link" size="small" icon={<ReloadOutlined />} onClick={load} loading={loading}>
                {intl.formatMessage({ id: 'common.refresh' })}
              </Button>
            }
            bodyStyle={{ padding: 12 }}
          >
            {tasks.length === 0 ? (
              <Empty description={loading ? intl.formatMessage({ id: 'common.loading' }) : intl.formatMessage({ id: 'common.noData2' })} />
            ) : (
              <Row gutter={[12, 12]}>
                {tasks.map((t) => {
                  const s = STATUS[t.status];
                  const statusLabel = s ? intl.formatMessage({ id: s.labelKey }) : t.status;
                  const p = PRIORITY[t.priority || 'normal'];
                  const priorityLabel = p ? intl.formatMessage({ id: p.labelKey }) : '';
                  const pr = parseList(t.step_progress);
                  const totalSteps = parseList(t.delivery_steps).length;
                  const doneSteps = pr.filter((x: any) => x.status === 'done').length;
                  const percent = totalSteps > 0 ? Math.round((doneSteps / totalSteps) * 100) : 0;
                  const avatarColor = s?.color === 'green' ? '#52c41a'
                    : s?.color === 'orange' ? '#fa8c16'
                    : s?.color === 'blue' ? '#1677ff' : '#bfbfbf';
                  return (
                    <Col key={t.id} xs={24} sm={12} xl={8}>
                      <Card
                        size="small"
                        hoverable
                        onClick={() => openDetail(t.id)}
                        style={{ height: '100%' }}
                        bodyStyle={{ padding: 12 }}
                      >
                        <Space align="start" style={{ width: '100%' }}>
                          <Avatar style={{ background: avatarColor }}>
                            {(t.service_name || '').slice(0, 1)}
                          </Avatar>
                          <div style={{ flex: 1, minWidth: 0 }}>
                            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                              <span style={{ fontSize: 14, fontWeight: 500, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{t.service_name}</span>
                              {t.priority && t.priority !== 'normal' ? (
                                <Tag color={p.color} style={{ marginInlineEnd: 0, flexShrink: 0 }}>{priorityLabel}</Tag>
                              ) : null}
                            </div>
                            <div style={{ color: '#666', fontSize: 12, marginTop: 4, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                              {t.customer_group_name || t.customer_name}
                            </div>
                          </div>
                        </Space>
                        <Progress percent={percent} size="small" style={{ marginTop: 10, marginBottom: 4 }} />
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: 12, color: '#999' }}>
                          <Badge status={s?.badge || 'default'} text={statusLabel} />
                          <span>{t.due_date || t.assigned_at || '-'}</span>
                        </div>
                      </Card>
                    </Col>
                  );
                })}
              </Row>
            )}
          </Card>

          <Card bordered={false} title="项目日报" style={{ marginTop: 16 }} bodyStyle={{ padding: '16px 24px' }}>
            {recentReports.length === 0 ? (
              <Empty description="暂无日报" />
            ) : (
              <Timeline
                items={recentReports.map((r: any) => ({
                  color: 'blue',
                  children: (
                    <>
                      <Space size={6} wrap>
                        <Tag color="blue" style={{ marginInlineEnd: 0 }}>{r.date}</Tag>
                        <a onClick={() => openDetail(r.task.id)}>{r.task.service_name}</a>
                        <span style={{ color: '#666' }}>· {r.task.customer_group_name || r.task.customer_name}</span>
                        <span style={{ color: '#999', fontSize: 12 }}>· {r.author_name || '-'}</span>
                      </Space>
                      <div style={{ marginTop: 4, color: '#333', whiteSpace: 'pre-wrap' }}>{r.content}</div>
                      <div style={{ color: '#bbb', fontSize: 12, marginTop: 2 }}>{r.created_at}</div>
                    </>
                  ),
                }))}
              />
            )}
          </Card>
        </Col>

        <Col xs={24} lg={8}>
          <Card bordered={false} title="状态分布" bodyStyle={{ padding: '16px 20px' }}>
            <div style={{ marginBottom: 12 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 13 }}>
                <span>待开始</span><span>{countAssigned}</span>
              </div>
              <Progress percent={countAll ? Math.round((countAssigned / countAll) * 100) : 0} strokeColor="#1677ff" showInfo={false} />
            </div>
            <div style={{ marginBottom: 12 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 13 }}>
                <span>执行中</span><span>{countInProgress}</span>
              </div>
              <Progress percent={countAll ? Math.round((countInProgress / countAll) * 100) : 0} strokeColor="#fa8c16" showInfo={false} />
            </div>
            <div>
              <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 13 }}>
                <span>已完成</span><span>{countCompleted}</span>
              </div>
              <Progress percent={countAll ? Math.round((countCompleted / countAll) * 100) : 0} strokeColor="#52c41a" showInfo={false} />
            </div>
          </Card>

          <Card bordered={false} title="快速开始 / 便捷导航" style={{ marginTop: 16 }} bodyStyle={{ padding: '16px 20px' }}>
            <Space wrap>
              <Button size="small" onClick={() => setFilter('assigned')}>待开始任务</Button>
              <Button size="small" onClick={() => setFilter('in_progress')}>执行中任务</Button>
              <Button size="small" onClick={() => setFilter('completed')}>已完成任务</Button>
              <Button size="small" onClick={() => setFilter('')}>全部任务</Button>
              <Button size="small" icon={<ReloadOutlined />} onClick={load}>刷新</Button>
            </Space>
          </Card>
        </Col>
      </Row>

      <Drawer
        title={detail?.data ? `${intl.formatMessage({ id: 'deliveryExec.taskDetail' })} - ${detail.data.service_name}` : intl.formatMessage({ id: 'deliveryExec.taskDetail' })}
        open={drawerOpen}
        onClose={() => setDrawerOpen(false)}
        width="70vw"
        extra={
          detail?.data ? (
            (() => {
              const cuId = (initialState as any)?.currentUser?.id;
              const cuRole = (initialState as any)?.currentUser?.role;
              const isAdmin = cuRole === 'admin';
              const isAssignee = Number(detail.data.assigned_to) === Number(cuId);
              if (!isAdmin && !isAssignee) return null;
              return (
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
                  <Button type="primary" icon={<CheckCircleOutlined />} onClick={openCostModal}>
                    {intl.formatMessage({ id: 'deliveryExec.complete' })}
                  </Button>
                </>
              ) : null}
            </Space>
              );
            })()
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
              <div>
                {steps.map((s: any, idx: number) => {
                  const pr = progress[idx] || { status: 'pending', notes: '' };
                  const _cuId = (initialState as any)?.currentUser?.id;
                  const _cuRole = (initialState as any)?.currentUser?.role;
                  const _viewerReadOnly = _cuRole !== 'admin' && Number(detail.data.assigned_to) !== Number(_cuId);
                  const readOnly =
                    _viewerReadOnly ||
                    detail.data.status === 'completed' || detail.data.status === 'awaiting_assignment';
                  const stepFiles = files.filter((f: any) => f.tag === `step_${idx}`);
                  const dotColor = pr.status === 'done' ? '#52c41a' : pr.status === 'doing' ? '#1677ff' : pr.status === 'blocked' ? '#ff4d4f' : '#bfbfbf';
                  return (
                    <div key={idx} style={{ display: 'flex', gap: 12, paddingBottom: 16 }}>
                      <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', flex: '0 0 28px' }}>
                        <span
                          style={{
                            display: 'inline-flex',
                            width: 26,
                            height: 26,
                            borderRadius: '50%',
                            background: dotColor,
                            color: '#fff',
                            fontSize: 13,
                            fontWeight: 600,
                            alignItems: 'center',
                            justifyContent: 'center',
                            flexShrink: 0,
                          }}
                        >
                          {idx + 1}
                        </span>
                        {idx < steps.length - 1 ? (
                          <div style={{ flex: 1, width: 1, background: '#f0f0f0', marginTop: 4 }} />
                        ) : null}
                      </div>
                      <div style={{ flex: 1, minWidth: 0 }}>
                        <Space style={{ marginBottom: 4 }}>
                          <span style={{ fontWeight: 500 }}>{s.title}</span>
                          <Tag color={STEP_STATUS[pr.status]?.color || 'default'}>
                            {STEP_STATUS[pr.status] ? intl.formatMessage({ id: STEP_STATUS[pr.status].labelKey }) : pr.status}
                          </Tag>
                        </Space>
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
                        <div style={{ marginTop: 8, padding: 8, background: '#f7faff', borderRadius: 4 }}>
                          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 6 }}>
                            <Typography.Text style={{ fontSize: 12, color: '#666' }}>
                              本步骤交付资料 ({stepFiles.length})
                            </Typography.Text>
                            <Upload.Dragger
                              name="file"
                              action={`${API_BASE_URL}?action=uploadDeliveryFile`}
                              headers={{ Authorization: `Bearer ${token}` }}
                              data={{ id: detail.data.id, tag: `step_${idx}` }}
                              showUploadList={false}
                              disabled={readOnly}
                              multiple
                              style={{
                                padding: '4px 14px',
                                background: '#ffffff',
                                border: '1px dashed #b0c6ff',
                                borderRadius: 4,
                              }}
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
                              <Typography.Text style={{ fontSize: 12, color: '#1677ff' }}>
                                <UploadOutlined /> 点击选择 / 拖拽文件到此上传
                              </Typography.Text>
                            </Upload.Dragger>
                          </div>
                          {stepFiles.length > 0 ? (
                            <List
                              size="small"
                              dataSource={stepFiles}
                              renderItem={(f: any) => (
                                <List.Item
                                  style={{ padding: '4px 0' }}
                                  actions={[
                                    <a
                                      key="dl"
                                      href={`${API_BASE_URL}?action=serveFile&path=${encodeURIComponent(f.path)}`}
                                      target="_blank"
                                      rel="noreferrer"
                                    >
                                      {intl.formatMessage({ id: 'common.download' })}
                                    </a>,
                                    !readOnly ? (
                                      <Popconfirm
                                        key="del"
                                        title={intl.formatMessage({ id: 'deliveryExec.confirmDeleteFile' })}
                                        onConfirm={() => handleDeleteFile(f.id)}
                                      >
                                        <a style={{ color: '#ff4d4f' }}>
                                          <DeleteOutlined />
                                        </a>
                                      </Popconfirm>
                                    ) : null,
                                  ].filter(Boolean) as any}
                                >
                                  <Space size={6}>
                                    <FileOutlined />
                                    <span style={{ fontSize: 12 }}>{f.name}</span>
                                    <span style={{ color: '#999', fontSize: 11 }}>
                                      {(f.size / 1024).toFixed(1)} KB
                                    </span>
                                  </Space>
                                </List.Item>
                              )}
                            />
                          ) : null}
                        </div>
                      </div>
                    </div>
                  </div>
                  );
                })}
              </div>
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
              {(() => {
                const otherFiles = files.filter((f: any) => !(f.tag || '').startsWith('step_'));
                return otherFiles.length === 0 ? (
                  <Empty description={intl.formatMessage({ id: 'deliveryExec.noDeliveryFiles' })} />
                ) : (
                <List
                  size="small"
                  dataSource={otherFiles}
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
                );
              })()}
            </div>

            <Typography.Title level={5} style={{ marginTop: 24 }}>日报</Typography.Title>
            <DailyReports
              taskId={detail.data.id}
              reports={parseList(detail.data.daily_reports)}
              currentUserId={(initialState as any)?.currentUser?.id}
              readOnly={
                (((initialState as any)?.currentUser?.role !== 'admin' && Number(detail.data.assigned_to) !== Number((initialState as any)?.currentUser?.id)) ||
                 detail.data.status === 'completed' || detail.data.status === 'awaiting_assignment')
              }
              onChange={reloadDetail}
            />
          </>
        )}
      </Drawer>

      <Modal
        title={
          <span>
            <DollarOutlined /> 登记交付成本{detail?.data ? ` - ${detail.data.service_name}` : ''}
          </span>
        }
        open={costModalOpen}
        onCancel={() => setCostModalOpen(false)}
        onOk={submitCostsAndComplete}
        okText="提交成本并完成任务"
        width={780}
        destroyOnClose
      >
        <div style={{ color: '#666', marginBottom: 12, fontSize: 13 }}>
          完成交付前需登记本次交付的外部成本（支付给供应商的金额）。登记后财务将按供应商汇总并统一结算。
        </div>
        {costLoading ? (
          <div style={{ color: '#999' }}>加载中…</div>
        ) : (
          <>
            <Checkbox
              checked={noExternalCost}
              onChange={(e) => setNoExternalCost(e.target.checked)}
              style={{ marginBottom: 12 }}
            >
              本任务无外部成本（自营 / 全内部人力）
            </Checkbox>
            {!noExternalCost && costVendors.length === 0 ? (
              <div
                style={{
                  background: '#fff2f0',
                  border: '1px solid #ffccc7',
                  borderRadius: 4,
                  padding: 12,
                  marginBottom: 12,
                  fontSize: 13,
                  color: '#a8071a',
                  lineHeight: 1.7,
                }}
              >
                <div style={{ fontWeight: 600, marginBottom: 4 }}>
                  ⚠️ 无法登记成本 — 该服务未预设任何供应商
                </div>
                <div>
                  请 <strong>联系管理员 / 财务</strong> 先在「服务管理 → 供应商」里为该服务挂上供应商，然后回来继续。
                </div>
                <div style={{ marginTop: 6, color: '#595959' }}>
                  如本任务确实无外部成本（内部自营 / 全员工人力），请在上方勾选「本任务无外部成本」后提交。
                </div>
              </div>
            ) : null}
            {!noExternalCost && costVendors.length > 0 && (
              <>
                <div style={{ fontWeight: 500, marginBottom: 8 }}>
                  成本明细（可多条）
                </div>
                {costRows.map((r, idx) => (
                  <div
                    key={idx}
                    style={{
                      display: 'grid',
                      gridTemplateColumns: '1fr 140px 90px 30px',
                      gap: 8,
                      alignItems: 'flex-start',
                      padding: 10,
                      background: '#fafafa',
                      border: '1px solid #f0f0f0',
                      borderRadius: 6,
                      marginBottom: 8,
                    }}
                  >
                    <div>
                      <Select
                        placeholder="选择供应商"
                        value={r.vendor_id}
                        style={{ width: '100%' }}
                        onChange={(v) => {
                          const picked = costVendors.find((x) => x.vendor_id === v);
                          updateCostRow(idx, {
                            vendor_id: v,
                            currency: picked?.vendor_currency || r.currency,
                            amount:
                              r.amount && r.amount > 0
                                ? r.amount
                                : Number(picked?.default_cost) || 0,
                          });
                        }}
                        options={costVendors.map((v: any) => ({
                          value: v.vendor_id,
                          label: `${v.vendor_name} (${v.vendor_currency})`,
                        }))}
                        allowClear
                        showSearch
                        optionFilterProp="label"
                      />
                      <Input
                        placeholder="备注（选填）"
                        value={r.notes}
                        onChange={(e) => updateCostRow(idx, { notes: e.target.value })}
                        style={{ marginTop: 6 }}
                      />
                    </div>
                    <InputNumber
                      value={r.amount}
                      min={0}
                      onChange={(v) => updateCostRow(idx, { amount: Number(v) || 0 })}
                      style={{ width: '100%' }}
                      placeholder="金额"
                    />
                    <Select
                      value={r.currency}
                      onChange={(v) => updateCostRow(idx, { currency: v })}
                      options={[
                        { value: 'IDR', label: 'IDR' },
                        { value: 'CNY', label: 'CNY' },
                        { value: 'USD', label: 'USD' },
                      ]}
                    />
                    <Button
                      type="text"
                      danger
                      size="small"
                      icon={<DeleteOutlined />}
                      onClick={() => removeCostRow(idx)}
                    />
                  </div>
                ))}
                <Button
                  type="dashed"
                  block
                  icon={<PlusOutlined />}
                  onClick={addCostRow}
                  style={{ marginTop: 4 }}
                >
                  添加成本记录
                </Button>
              </>
            )}

            {existingCosts.filter((c: any) => c.status === 'settled').length > 0 && (
              <div style={{ marginTop: 16, fontSize: 12, color: '#888' }}>
                <Typography.Text type="secondary">
                  已结算成本（不可修改）：
                </Typography.Text>
                {existingCosts
                  .filter((c: any) => c.status === 'settled')
                  .map((c: any) => (
                    <div key={c.id} style={{ marginTop: 4 }}>
                      · {c.vendor_name || '-'} {c.currency} {Number(c.amount).toLocaleString()}
                    </div>
                  ))}
              </div>
            )}
          </>
        )}
      </Modal>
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

const DailyReports: React.FC<{
  taskId: number;
  reports: any[];
  currentUserId?: number;
  readOnly?: boolean;
  onChange: () => void;
}> = ({ taskId, reports, currentUserId, readOnly, onChange }) => {
  const [content, setContent] = useState('');
  const [date, setDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [saving, setSaving] = useState(false);

  const submit = async () => {
    if (!content.trim()) {
      message.warning('请填写日报内容');
      return;
    }
    setSaving(true);
    try {
      const res: any = await submitDailyReport({ id: taskId, report_date: date, content: content.trim() });
      if (res.success) {
        message.success('日报已提交');
        setContent('');
        onChange();
      } else {
        message.error(res.errorMessage || '提交失败');
      }
    } finally {
      setSaving(false);
    }
  };

  const remove = async (rid: string) => {
    const res: any = await deleteDailyReport({ id: taskId, report_id: rid });
    if (res.success) {
      message.success('已删除');
      onChange();
    } else {
      message.error(res.errorMessage || '删除失败');
    }
  };

  const sorted = [...reports].sort((a, b) => String(b.created_at || '').localeCompare(String(a.created_at || '')));

  return (
    <div>
      {!readOnly ? (
        <div style={{ padding: 12, background: '#fafafa', borderRadius: 4, marginBottom: 12 }}>
          <Space style={{ marginBottom: 8 }}>
            <span style={{ fontSize: 13, color: '#666' }}>日期:</span>
            <Input
              type="date"
              value={date}
              onChange={(e) => setDate(e.target.value)}
              style={{ width: 160 }}
              size="small"
            />
          </Space>
          <Input.TextArea
            rows={3}
            value={content}
            onChange={(e) => setContent(e.target.value)}
            placeholder="今日进展、遇到的问题、明日计划..."
          />
          <div style={{ marginTop: 8, textAlign: 'right' }}>
            <Button type="primary" size="small" loading={saving} onClick={submit}>
              提交日报
            </Button>
          </div>
        </div>
      ) : null}

      {sorted.length === 0 ? (
        <Empty description="暂无日报" />
      ) : (
        <List
          size="small"
          dataSource={sorted}
          renderItem={(r: any) => (
            <List.Item
              actions={
                !readOnly && (r.author_id === currentUserId)
                  ? [
                      <Popconfirm
                        key="del"
                        title="删除这条日报?"
                        onConfirm={() => remove(r.id)}
                      >
                        <a style={{ color: '#ff4d4f' }}>
                          <DeleteOutlined />
                        </a>
                      </Popconfirm>,
                    ]
                  : []
              }
            >
              <List.Item.Meta
                title={
                  <Space>
                    <Tag color="blue">{r.date}</Tag>
                    <span style={{ fontSize: 13 }}>{r.author_name || '-'}</span>
                    <span style={{ color: '#999', fontSize: 12 }}>{r.created_at}</span>
                  </Space>
                }
                description={
                  <div style={{ whiteSpace: 'pre-wrap', color: '#333', marginTop: 4 }}>{r.content}</div>
                }
              />
            </List.Item>
          )}
        />
      )}
    </div>
  );
};

export default DeliveryExec;
