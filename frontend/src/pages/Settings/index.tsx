import {
  getPaymentAccounts, savePaymentAccount, deletePaymentAccount,
  getCustomerSources, saveCustomerSource, deleteCustomerSource,
  getChannels, getUsers, saveUser, deleteUser, resetUserPassword,
  getSalesTeams, saveSalesTeam, deleteSalesTeam,
  getRolePermissions, saveRolePermissions,
  getSystemSettings, saveSystemSettings,
  getLoginLogs, getOperationLogs, getNotificationLogs,
  testWecomSend,
  getWecomUsers,
  bulkImportWecomUsers,
} from '@/services/api';
import type { ActionType, ProColumns } from '@ant-design/pro-components';
import { ProTable, ModalForm, ProFormText, ProFormSelect, ProFormTextArea, ProFormDigit, ProFormDependency } from '@ant-design/pro-components';
import { Button, message, Modal, Popconfirm, Tag, Card, Tabs, Upload, Space, Tooltip, Checkbox, Table as AntTable, Spin, Form, Select, Switch, Descriptions, Divider, Typography, Input, InputNumber } from 'antd';
import {
  PlusOutlined, UploadOutlined, TeamOutlined, UserOutlined, CrownOutlined,
  SafetyOutlined, DashboardOutlined, FundOutlined, SendOutlined, DeploymentUnitOutlined, LineChartOutlined,
  DollarOutlined, SettingOutlined, ClockCircleOutlined,
  FileTextOutlined, LoginOutlined, CheckCircleOutlined, CloseCircleOutlined,
  BellOutlined, WechatOutlined, ExperimentOutlined, AccountBookOutlined, ShopOutlined,
  GlobalOutlined, ReloadOutlined,
} from '@ant-design/icons';
import { API_BASE_URL } from '@/services/config';
import { useIntl, request } from '@umijs/max';
import React, { useEffect, useRef, useState } from 'react';

const { Text } = Typography;

// ==================== 收款账户 ====================
const PaymentAccountTab: React.FC = () => {
  const intl = useIntl();
  const t = (id: string, values?: Record<string, any>) => intl.formatMessage({ id }, values);
  const actionRef = useRef<ActionType>();
  const [modalOpen, setModalOpen] = useState(false);
  const [currentRow, setCurrentRow] = useState<API.PaymentAccount | undefined>();
  const [qrUrl, setQrUrl] = useState<string>('');

  const typeOptions = [
    { label: t('pages.settings.payment.type.rmb_public'), value: 'rmb_public', color: 'blue' },
    { label: t('pages.settings.payment.type.rmb_private'), value: 'rmb_private', color: 'cyan' },
    { label: t('pages.settings.payment.type.rmb_public_qr'), value: 'rmb_public_qr', color: 'purple' },
    { label: t('pages.settings.payment.type.rmb_private_qr'), value: 'rmb_private_qr', color: 'magenta' },
    { label: t('pages.settings.payment.type.idr_public'), value: 'idr_public', color: 'green' },
    { label: t('pages.settings.payment.type.idr_private'), value: 'idr_private', color: 'lime' },
    { label: t('pages.settings.payment.type.idr_qr'), value: 'idr_qr', color: 'orange' },
  ];

  const columns: ProColumns<API.PaymentAccount>[] = [
    {
      title: t('pages.settings.payment.col.method'), dataIndex: 'type', width: 120,
      render: (_, record) => {
        const opt = typeOptions.find((o) => o.value === record.type);
        return <Tag color={opt?.color || 'default'}>{opt?.label || record.type}</Tag>;
      },
      valueEnum: Object.fromEntries(typeOptions.map((o) => [o.value, { text: o.label }])),
    },
    { title: t('pages.settings.payment.col.company'), dataIndex: 'company_name', ellipsis: true },
    { title: t('pages.settings.payment.col.bank'), dataIndex: 'bank_name', ellipsis: true },
    { title: t('pages.settings.payment.col.accountName'), dataIndex: 'account_name', ellipsis: true, search: false },
    { title: t('pages.settings.payment.col.accountNumber'), dataIndex: 'account_number', ellipsis: true, search: false },
    { title: t('pages.settings.payment.col.branch'), dataIndex: 'branch', ellipsis: true, search: false },
    {
      title: t('pages.settings.payment.col.qr'), dataIndex: 'qr_code_url', width: 70, search: false,
      render: (_, record) => record.qr_code_url
        ? <img src={record.qr_code_url} alt="QR" style={{ width: 40, height: 40, objectFit: 'contain' }} />
        : '-',
    },
    {
      title: t('pages.settings.common.status'), dataIndex: 'status', width: 80,
      render: (_, record) => (
        <Tag color={record.status === 'active' ? 'green' : 'red'}>
          {record.status === 'active' ? t('pages.settings.common.active') : t('pages.settings.common.inactive')}
        </Tag>
      ),
      valueEnum: {
        active: { text: t('pages.settings.common.active'), status: 'Success' },
        inactive: { text: t('pages.settings.common.inactive'), status: 'Error' },
      },
    },
    { title: t('pages.settings.common.notes'), dataIndex: 'notes', ellipsis: true, search: false },
    {
      title: intl.formatMessage({ id: 'common.actions' }), valueType: 'option', width: 120,
      render: (_, record) => [
        <a key="edit" onClick={() => { setCurrentRow(record); setQrUrl(record.qr_code_url || ''); setModalOpen(true); }}>{t('pages.settings.common.edit')}</a>,
        <Popconfirm key="del" title={t('pages.settings.payment.confirmDelete')} onConfirm={async () => {
          await deletePaymentAccount(record.id);
          message.success(t('pages.settings.common.deleted'));
          actionRef.current?.reload();
        }}>
          <a style={{ color: 'red' }}>{t('pages.settings.common.delete')}</a>
        </Popconfirm>,
      ],
    },
  ];

  return (
    <>
      <ProTable<API.PaymentAccount>
        actionRef={actionRef}
        rowKey="id"
        columns={columns}
        search={{ labelWidth: 100 }}
        request={async (params) => {
          const res = await getPaymentAccounts(params);
          return { data: res.data || [], total: (res.data || []).length, success: true };
        }}
        toolBarRender={() => [
          <Button key="add" type="primary" icon={<PlusOutlined />}
            onClick={() => { setCurrentRow(undefined); setModalOpen(true); }}>
            {t('pages.settings.payment.addAccount')}
          </Button>,
        ]}
        pagination={false}
      />
      <ModalForm
        title={currentRow ? t('pages.settings.payment.editTitle') : t('pages.settings.payment.addTitle')}
        open={modalOpen}
        onOpenChange={(open) => {
          if (!open) { setCurrentRow(undefined); setQrUrl(''); }
          else { setQrUrl(currentRow?.qr_code_url || ''); }
          setModalOpen(open);
        }}
        initialValues={currentRow}
        modalProps={{ destroyOnClose: true, width: 600, styles: { body: { paddingTop: 24 } } }}
        grid={true}
        rowProps={{ gutter: [24, 16] }}
        colProps={{ span: 12 }}
        onFinish={async (values) => {
          const isQrType = values.type?.includes('_qr');
          if (isQrType && !qrUrl) {
            message.error(t('pages.settings.payment.qrRequired'));
            return false;
          }
          await savePaymentAccount({ ...values, id: currentRow?.id, qr_code_url: isQrType ? qrUrl : '' });
          message.success(t('pages.settings.common.saveSuccess'));
          setModalOpen(false);
          actionRef.current?.reload();
          return true;
        }}
      >
        <ProFormSelect name="type" label={t('pages.settings.payment.col.method')} rules={[{ required: true }]}
          options={typeOptions.map((o) => ({ label: o.label, value: o.value }))} />
        <ProFormSelect name="status" label={t('pages.settings.common.status')} initialValue="active"
          options={[
            { label: t('pages.settings.common.active'), value: 'active' },
            { label: t('pages.settings.common.inactive'), value: 'inactive' },
          ]} />
        <ProFormText name="company_name" label={t('pages.settings.payment.col.company')} rules={[{ required: true }]} />
        <ProFormDependency name={['type']}>
          {({ type }) => {
            const isQr = type?.includes('_qr');
            return (
              <>
                {!isQr && <ProFormText name="bank_name" label={t('pages.settings.payment.col.bank')} rules={[{ required: true }]} />}
                <ProFormText name="account_name" label={t('pages.settings.payment.col.accountName')} rules={[{ required: !isQr }]} />
                {!isQr && <ProFormText name="account_number" label={t('pages.settings.payment.col.accountNumber')} rules={[{ required: true }]} />}
                {!isQr && <ProFormText name="branch" label={t('pages.settings.payment.col.branch')} />}
                {isQr && (
                  <div style={{ gridColumn: 'span 2', marginBottom: 24 }}>
                    <div style={{ marginBottom: 8, fontWeight: 500 }}>
                      <span style={{ color: '#ff4d4f', marginRight: 4 }}>*</span>{t('pages.settings.payment.qrImageLabel')}
                    </div>
                    <Upload
                      name="file"
                      action={`${API_BASE_URL}?action=uploadQrCode`}
                      listType="picture-card"
                      showUploadList={false}
                      accept="image/*"
                      headers={{ Authorization: `Bearer ${localStorage.getItem('token') || ''}` }}
                      onChange={(info) => {
                        if (info.file.status === 'done') {
                          const url = info.file.response?.data?.url;
                          if (url) {
                            setQrUrl(url);
                            message.success(t('pages.settings.payment.qrUploadSuccess'));
                          }
                        } else if (info.file.status === 'error') {
                          message.error(t('pages.settings.payment.uploadFailed'));
                        }
                      }}
                    >
                      {qrUrl ? (
                        <img src={qrUrl} alt="QR" style={{ width: '100%', height: '100%', objectFit: 'contain' }} />
                      ) : (
                        <div>
                          <UploadOutlined />
                          <div style={{ marginTop: 8 }}>{t('pages.settings.payment.uploadQr')}</div>
                        </div>
                      )}
                    </Upload>
                  </div>
                )}
              </>
            );
          }}
        </ProFormDependency>
        <ProFormTextArea colProps={{ span: 24 }} name="notes" label={t('pages.settings.common.notes')} />
      </ModalForm>
    </>
  );
};

// ==================== 客户来源 ====================
const CustomerSourceTab: React.FC = () => {
  const intl = useIntl();
  const t = (id: string, values?: Record<string, any>) => intl.formatMessage({ id }, values);
  const actionRef = useRef<ActionType>();
  const [modalOpen, setModalOpen] = useState(false);
  const [currentRow, setCurrentRow] = useState<any>(undefined);

  const inputTypeLabels: Record<string, string> = {
    '': t('pages.settings.source.inputType.none'),
    none: t('pages.settings.source.inputType.none'),
    channel: t('pages.settings.source.inputType.channel'),
    text: t('pages.settings.source.inputType.text'),
  };

  const columns: ProColumns[] = [
    { title: t('pages.settings.source.col.name'), dataIndex: 'name', search: false },
    { title: t('pages.settings.source.col.code'), dataIndex: 'code', width: 120, search: false },
    {
      title: t('pages.settings.source.col.inputType'), dataIndex: 'input_type', width: 120, search: false,
      render: (_, record) => {
        const label = inputTypeLabels[record.input_type || ''] || record.input_type;
        const color = record.input_type === 'channel' ? 'blue' : record.input_type === 'text' ? 'orange' : 'default';
        return <Tag color={color}>{label}</Tag>;
      },
    },
    { title: t('pages.settings.common.sortOrder'), dataIndex: 'sort_order', width: 70, search: false },
    {
      title: t('pages.settings.common.status'), dataIndex: 'status', width: 80, search: false,
      render: (_, record) => (
        <Tag color={record.status === 'active' ? 'green' : 'red'}>
          {record.status === 'active' ? t('pages.settings.common.active') : t('pages.settings.common.inactive')}
        </Tag>
      ),
    },
    {
      title: intl.formatMessage({ id: 'common.actions' }), valueType: 'option', width: 120,
      render: (_, record) => [
        <a key="edit" onClick={() => { setCurrentRow(record); setModalOpen(true); }}>{t('pages.settings.common.edit')}</a>,
        <Popconfirm key="del" title={t('pages.settings.source.confirmDelete')} onConfirm={async () => {
          await deleteCustomerSource(record.id);
          message.success(t('pages.settings.common.deleted'));
          actionRef.current?.reload();
        }}>
          <a style={{ color: 'red' }}>{t('pages.settings.common.delete')}</a>
        </Popconfirm>,
      ],
    },
  ];

  return (
    <>
      <ProTable
        actionRef={actionRef}
        rowKey="id"
        columns={columns}
        search={false}
        request={async () => {
          const res = await getCustomerSources();
          return { data: res.data || [], total: (res.data || []).length, success: true };
        }}
        toolBarRender={() => [
          <Button key="add" type="primary" icon={<PlusOutlined />}
            onClick={() => { setCurrentRow(undefined); setModalOpen(true); }}>
            {t('pages.settings.source.addSource')}
          </Button>,
        ]}
        pagination={false}
      />
      <ModalForm
        title={currentRow ? t('pages.settings.source.editTitle') : t('pages.settings.source.addTitle')}
        open={modalOpen}
        onOpenChange={(open) => { if (!open) setCurrentRow(undefined); setModalOpen(open); }}
        initialValues={currentRow ? { ...currentRow, input_type: currentRow.input_type || 'none' } : { status: 'active', sort_order: 0, input_type: 'none' }}
        modalProps={{ destroyOnClose: true, width: 520 }}
        grid={true}
        onFinish={async (values) => {
          await saveCustomerSource({ ...values, id: currentRow?.id });
          message.success(t('pages.settings.common.saveSuccess'));
          setModalOpen(false);
          actionRef.current?.reload();
          return true;
        }}
      >
        <ProFormText name="name" label={t('pages.settings.source.col.name')} colProps={{ span: 12 }} rules={[{ required: true, message: t('pages.settings.source.nameRequired') }]} placeholder={t('pages.settings.source.namePlaceholder')} />
        <ProFormText name="code" label={t('pages.settings.source.col.code')} colProps={{ span: 12 }} placeholder={t('pages.settings.source.codePlaceholder')} />
        <ProFormSelect name="input_type" label={t('pages.settings.source.col.inputTypeFull')} colProps={{ span: 12 }}
          options={[
            { label: t('pages.settings.source.inputType.none'), value: 'none' },
            { label: t('pages.settings.source.inputType.channelFull'), value: 'channel' },
            { label: t('pages.settings.source.inputType.text'), value: 'text' },
          ]}
          extra={t('pages.settings.source.inputTypeExtra')}
        />
        <ProFormSelect name="status" label={t('pages.settings.common.status')} colProps={{ span: 6 }}
          options={[
            { label: t('pages.settings.common.active'), value: 'active' },
            { label: t('pages.settings.common.inactive'), value: 'inactive' },
          ]} />
        <ProFormDigit name="sort_order" label={t('pages.settings.common.sortOrder')} colProps={{ span: 6 }} fieldProps={{ precision: 0 }} />
      </ModalForm>
    </>
  );
};

// ==================== 账户管理 ====================
const roleMeta = [
  { value: 'admin', color: 'red' },
  { value: 'sales_manager', color: 'blue' },
  { value: 'sales', color: 'cyan' },
  { value: 'dispatcher', color: 'purple' },
  { value: 'visa_team', color: 'orange' },
  { value: 'legal_team', color: 'geekblue' },
  { value: 'tax_team', color: 'green' },
  { value: 'finance_team', color: 'gold' },
];

const UserManagementTab: React.FC = () => {
  const intl = useIntl();
  const t = (id: string, values?: Record<string, any>) => intl.formatMessage({ id }, values);
  const roleOptions = roleMeta.map((r) => ({
    label: t(`pages.settings.users.role.${r.value}`),
    value: r.value,
    color: r.color,
  }));
  const actionRef = useRef<ActionType>();
  const [modalOpen, setModalOpen] = useState(false);
  const [currentRow, setCurrentRow] = useState<any>(undefined);
  const [pwdModalOpen, setPwdModalOpen] = useState(false);
  const [pwdUserId, setPwdUserId] = useState<number>(0);
  const [teams, setTeams] = useState<any[]>([]);
  const [wecomUsers, setWecomUsers] = useState<{ userid: string; name: string }[]>([]);
  const [wecomLoading, setWecomLoading] = useState(false);
  const [wecomCachedAt, setWecomCachedAt] = useState<number>(0);

  useEffect(() => {
    getSalesTeams().then((res) => setTeams(res.data || []));
  }, []);

  const loadWecomUsers = async (force?: boolean) => {
    setWecomLoading(true);
    try {
      const res: any = await getWecomUsers(force);
      if (res.success) {
        setWecomUsers(res.data || []);
        setWecomCachedAt(res.cached_at || 0);
        if (force) message.success(t('pages.settings.users.wecomRefreshed', { count: (res.data || []).length }));
      } else {
        message.warning(res.errorMessage || t('pages.settings.users.wecomFetchFailed'));
      }
    } catch (e: any) {
      message.warning(e?.message || t('pages.settings.users.wecomFetchFailed'));
    } finally {
      setWecomLoading(false);
    }
  };

  const columns: ProColumns[] = [
    { title: t('pages.settings.users.col.username'), dataIndex: 'username', width: 120 },
    { title: t('pages.settings.users.col.name'), dataIndex: 'name', width: 100 },
    {
      title: t('pages.settings.users.col.role'), dataIndex: 'role', width: 120,
      render: (_, record) => {
        const opt = roleOptions.find((o) => o.value === record.role);
        return <Tag color={opt?.color || 'default'}>{opt?.label || record.role}</Tag>;
      },
      valueEnum: Object.fromEntries(roleOptions.map((o) => [o.value, { text: o.label }])),
    },
    {
      title: t('pages.settings.users.col.team'), dataIndex: 'team_name', width: 120, search: false,
      render: (_, record) => record.team_name
        ? <Tag icon={<TeamOutlined />} color="purple">{record.team_name}</Tag>
        : <span style={{ color: '#ccc' }}>-</span>,
    },
    { title: t('pages.settings.users.col.email'), dataIndex: 'email', ellipsis: true, search: false },
    { title: t('pages.settings.users.col.phone'), dataIndex: 'phone', width: 130, search: false },
    {
      title: t('pages.settings.common.status'), dataIndex: 'status', width: 80,
      render: (_, record) => (
        <Tag color={record.status === 'active' ? 'green' : 'red'}>
          {record.status === 'active' ? t('pages.settings.common.active') : t('pages.settings.common.inactive')}
        </Tag>
      ),
      valueEnum: {
        active: { text: t('pages.settings.common.active') },
        inactive: { text: t('pages.settings.common.inactive') },
      },
    },
    { title: t('pages.settings.users.col.createdAt'), dataIndex: 'created_at', width: 170, search: false },
    {
      title: intl.formatMessage({ id: 'common.actions' }), valueType: 'option', width: 180,
      render: (_, record) => [
        <a key="edit" onClick={() => { setCurrentRow(record); setModalOpen(true); }}>{t('pages.settings.common.edit')}</a>,
        <a key="pwd" onClick={() => { setPwdUserId(record.id); setPwdModalOpen(true); }}>{t('pages.settings.users.resetPassword')}</a>,
        <Popconfirm key="del" title={t('pages.settings.users.confirmDelete')} onConfirm={async () => {
          const res = await deleteUser(record.id);
          if (res.success) { message.success(t('pages.settings.common.deleted')); actionRef.current?.reload(); }
          else { message.error(res.errorMessage || t('pages.settings.common.deleteFailed')); }
        }}>
          <a style={{ color: 'red' }}>{t('pages.settings.common.delete')}</a>
        </Popconfirm>,
      ],
    },
  ];

  return (
    <>
      <ProTable
        actionRef={actionRef}
        rowKey="id"
        columns={columns}
        search={{ labelWidth: 80 }}
        request={async (params) => {
          const res = await getUsers(params);
          return { data: res.data || [], total: (res.data || []).length, success: true };
        }}
        toolBarRender={() => [
          <Button
            key="import"
            icon={<WechatOutlined style={{ color: '#07c160' }} />}
            onClick={() => {
              Modal.confirm({
                title: t('pages.settings.users.importConfirm.title'),
                content: t('pages.settings.users.importConfirm.body'),
                okText: t('pages.settings.users.importConfirm.ok'),
                width: 560,
                onOk: async () => {
                  const res: any = await bulkImportWecomUsers();
                  if (!res.success) {
                    message.error(res.errorMessage || t('pages.settings.users.importFail'));
                    return;
                  }
                  const s = res.summary || {};
                  Modal.success({
                    title: t('pages.settings.users.importDone.title'),
                    width: 640,
                    content: (
                      <div style={{ lineHeight: 1.8 }}>
                        <div style={{ marginBottom: 8 }}>
                          {t('pages.settings.users.importDone.summary', {
                            total: s.total_in_cache, created: s.created,
                            linked: s.linked, skipped: s.skipped,
                          })}
                        </div>
                        {res.created.length > 0 && (
                          <div>
                            <div style={{ fontWeight: 500 }}>
                              {t('pages.settings.users.importDone.section.created')} ({res.created.length})
                            </div>
                            {res.created.map((u: any) => (
                              <div key={u.id} style={{ fontSize: 12, color: '#595959' }}>
                                · {u.name} ({u.username})
                              </div>
                            ))}
                          </div>
                        )}
                        {res.linked.length > 0 && (
                          <div style={{ marginTop: 8 }}>
                            <div style={{ fontWeight: 500 }}>
                              {t('pages.settings.users.importDone.section.linked')} ({res.linked.length})
                            </div>
                            {res.linked.map((u: any, i: number) => (
                              <div key={i} style={{ fontSize: 12, color: '#595959' }}>
                                · {u.name} → {u.system_user}
                              </div>
                            ))}
                          </div>
                        )}
                        {res.skipped.length > 0 && (
                          <div style={{ marginTop: 8 }}>
                            <div style={{ fontWeight: 500 }}>
                              {t('pages.settings.users.importDone.section.skipped')} ({res.skipped.length})
                            </div>
                            {res.skipped.map((u: any, i: number) => (
                              <div key={i} style={{ fontSize: 12, color: '#999' }}>
                                · {u.name || u.wecom_userid} - {u.reason}
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    ),
                  });
                  actionRef.current?.reload();
                },
              });
            }}
          >
            {t('pages.settings.users.importFromWecom')}
          </Button>,
          <Button key="add" type="primary" icon={<PlusOutlined />}
            onClick={() => { setCurrentRow(undefined); setModalOpen(true); }}>
            {t('pages.settings.users.addUser')}
          </Button>,
        ]}
        pagination={false}
      />
      <ModalForm
        title={currentRow ? t('pages.settings.users.editTitle') : t('pages.settings.users.addTitle')}
        open={modalOpen}
        onOpenChange={(open) => {
          if (!open) setCurrentRow(undefined);
          setModalOpen(open);
          if (open && wecomUsers.length === 0 && !wecomLoading) loadWecomUsers(false);
        }}
        initialValues={currentRow || { status: 'active', role: 'sales', lang: 'zh' }}
        modalProps={{ destroyOnClose: true, width: 600, styles: { body: { paddingTop: 24 } } }}
        grid={true}
        rowProps={{ gutter: [24, 16] }}
        colProps={{ span: 12 }}
        onFinish={async (values) => {
          const res = await saveUser({ ...values, id: currentRow?.id });
          if (res.success) {
            message.success(t('pages.settings.common.saveSuccess'));
            setModalOpen(false);
            actionRef.current?.reload();
            return true;
          } else {
            message.error(res.errorMessage || t('pages.settings.common.saveFailed'));
            return false;
          }
        }}
      >
        <ProFormText name="username" label={t('pages.settings.users.col.username')} rules={[{ required: true }]} placeholder={t('pages.settings.users.usernamePlaceholder')} />
        <ProFormText name="name" label={t('pages.settings.users.col.name')} rules={[{ required: true }]} placeholder={t('pages.settings.users.namePlaceholder')} />
        {!currentRow && (
          <ProFormText.Password name="password" label={t('pages.settings.users.password')} rules={[{ required: true, min: 6, message: t('pages.settings.users.passwordMin') }]}
            placeholder={t('pages.settings.users.passwordPlaceholder')} />
        )}
        <ProFormSelect name="role" label={t('pages.settings.users.col.role')} rules={[{ required: true }]}
          options={roleOptions.map((o) => ({ label: o.label, value: o.value }))} />
        <ProFormSelect name="team_id" label={t('pages.settings.users.col.team')} placeholder={t('pages.settings.users.teamPlaceholder')}
          options={[
            { label: t('pages.settings.users.noTeam'), value: 0 },
            ...teams.filter((tm: any) => tm.status === 'active').map((tm: any) => ({ label: tm.name, value: tm.id })),
          ]}
        />
        <ProFormText name="email" label={t('pages.settings.users.col.email')} placeholder={t('pages.settings.users.emailPlaceholder')} />
        <ProFormText name="phone" label={t('pages.settings.users.col.phone')} placeholder={t('pages.settings.users.phonePlaceholder')} />
        <ProFormSelect
          name="wecom_userid"
          label={t('pages.settings.users.wecomAccount')}
          placeholder={wecomLoading ? t('pages.settings.users.wecomLoading') : t('pages.settings.users.wecomPlaceholder')}
          options={wecomUsers.map((u) => ({ label: t('pages.settings.users.wecomOptionLabel', { name: u.name, userid: u.userid }), value: u.userid }))}
          fieldProps={{
            showSearch: true,
            allowClear: true,
            loading: wecomLoading,
            optionFilterProp: 'label',
            notFoundContent: wecomLoading ? <Spin size="small" /> : t('pages.settings.users.wecomEmpty'),
            dropdownRender: (menu: any) => (
              <>
                {menu}
                <Divider style={{ margin: '4px 0' }} />
                <div style={{ padding: '4px 8px', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <Typography.Text type="secondary" style={{ fontSize: 12 }}>
                    {wecomCachedAt ? t('pages.settings.users.wecomCachedAt', { time: new Date(wecomCachedAt * 1000).toLocaleString() }) : t('pages.settings.users.wecomNotFetched')}
                  </Typography.Text>
                  <Button type="link" size="small" loading={wecomLoading}
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => loadWecomUsers(true)}>{t('pages.settings.users.wecomRefresh')}</Button>
                </div>
              </>
            ),
          }}
          extra={t('pages.settings.users.wecomExtra')}
        />
        <ProFormSelect name="status" label={t('pages.settings.common.status')}
          options={[
            { label: t('pages.settings.common.active'), value: 'active' },
            { label: t('pages.settings.common.inactive'), value: 'inactive' },
          ]} />
        <ProFormSelect name="lang" label={t('pages.settings.users.language')}
          options={[{ label: '中文', value: 'zh' }, { label: 'English', value: 'en' }, { label: 'Bahasa', value: 'id' }]} />
      </ModalForm>
      <ModalForm
        title={t('pages.settings.users.resetPassword')}
        open={pwdModalOpen}
        onOpenChange={(open) => { if (!open) setPwdUserId(0); setPwdModalOpen(open); }}
        modalProps={{ destroyOnClose: true, width: 400 }}
        onFinish={async (values) => {
          const res = await resetUserPassword({ id: pwdUserId, password: values.password });
          if (res.success) {
            message.success(t('pages.settings.users.passwordReset'));
            setPwdModalOpen(false);
            return true;
          } else {
            message.error(res.errorMessage || t('pages.settings.users.passwordResetFailed'));
            return false;
          }
        }}
      >
        <ProFormText.Password name="password" label={t('pages.settings.users.newPassword')} rules={[{ required: true, min: 6, message: t('pages.settings.users.passwordMin') }]} placeholder={t('pages.settings.users.newPasswordPlaceholder')} />
        <ProFormText.Password name="confirmPassword" label={t('pages.settings.users.confirmPassword')}
          rules={[
            { required: true, message: t('pages.settings.users.confirmPasswordRequired') },
            ({ getFieldValue }) => ({
              validator(_, value) {
                if (!value || getFieldValue('password') === value) return Promise.resolve();
                return Promise.reject(new Error(t('pages.settings.users.passwordMismatch')));
              },
            }),
          ]}
          placeholder={t('pages.settings.users.confirmPasswordPlaceholder')}
        />
      </ModalForm>
    </>
  );
};

// ==================== 销售分组 ====================
const SalesTeamTab: React.FC = () => {
  const intl = useIntl();
  const t = (id: string, values?: Record<string, any>) => intl.formatMessage({ id }, values);
  const actionRef = useRef<ActionType>();
  const [modalOpen, setModalOpen] = useState(false);
  const [currentRow, setCurrentRow] = useState<any>(undefined);
  const [allUsers, setAllUsers] = useState<any[]>([]);

  const loadUsers = async () => {
    const res = await getUsers({ status: 'active' });
    setAllUsers(res.data || []);
  };

  useEffect(() => { loadUsers(); }, []);

  const managerOptions = allUsers
    .filter((u: any) => u.role === 'sales_manager')
    .map((u: any) => ({ label: `${u.name} (${u.username})`, value: u.id }));

  const dispatcherOptions = allUsers
    .filter((u: any) => u.role === 'dispatcher' || u.role === 'admin')
    .map((u: any) => ({ label: `${u.name} (${u.username})`, value: u.id }));

  const columns: ProColumns[] = [
    { title: t('pages.settings.teams.col.name'), dataIndex: 'name', search: false, width: 150 },
    {
      title: t('pages.settings.teams.col.manager'), dataIndex: 'manager_name', width: 130, search: false,
      render: (_, record) => record.manager_name
        ? <Tag icon={<CrownOutlined />} color="blue">{record.manager_name}</Tag>
        : <Tag color="default">{t('pages.settings.teams.managerUnset')}</Tag>,
    },
    {
      title: '中台负责人', dataIndex: 'dispatcher_name', width: 130, search: false,
      render: (_, record: any) => record.dispatcher_name
        ? <Tag color="geekblue">{record.dispatcher_name}</Tag>
        : <Tag color="default">未指派</Tag>,
    },
    {
      title: t('pages.settings.teams.col.groupPrefix'), dataIndex: 'group_number_prefix', width: 130, search: false,
      render: (_, record) => record.group_number_prefix
        ? <Tag color="volcano">{record.group_number_prefix}xxx</Tag>
        : <span style={{ color: '#ccc' }}>{t('pages.settings.teams.prefixUnset')}</span>,
    },
    {
      title: t('pages.settings.teams.col.members'), dataIndex: 'members', search: false,
      render: (_, record) => {
        const members = record.members || [];
        if (members.length === 0) return <span style={{ color: '#999' }}>{t('pages.settings.teams.noMembers')}</span>;
        return (
          <Space size={4} wrap>
            {members.map((m: any) => (
              <Tooltip key={m.id} title={m.role === 'sales_manager' ? t('pages.settings.teams.roleSalesManager') : t('pages.settings.teams.roleSales')}>
                <Tag
                  icon={m.role === 'sales_manager' ? <CrownOutlined /> : <UserOutlined />}
                  color={m.role === 'sales_manager' ? 'blue' : 'cyan'}
                >
                  {m.name}
                </Tag>
              </Tooltip>
            ))}
          </Space>
        );
      },
    },
    {
      title: t('pages.settings.teams.col.memberCount'), dataIndex: 'member_count', width: 70, search: false,
      render: (_, record) => <Tag>{t('pages.settings.teams.memberCountUnit', { count: record.member_count || 0 })}</Tag>,
    },
    {
      title: t('pages.settings.common.status'), dataIndex: 'status', width: 80, search: false,
      render: (_, record) => (
        <Tag color={record.status === 'active' ? 'green' : 'red'}>
          {record.status === 'active' ? t('pages.settings.common.active') : t('pages.settings.common.inactive')}
        </Tag>
      ),
    },
    { title: t('pages.settings.common.notes'), dataIndex: 'notes', ellipsis: true, search: false },
    {
      title: intl.formatMessage({ id: 'common.actions' }), valueType: 'option', width: 120,
      render: (_, record) => [
        <a key="edit" onClick={() => { setCurrentRow(record); setModalOpen(true); }}>{t('pages.settings.common.edit')}</a>,
        <Popconfirm key="del" title={t('pages.settings.teams.confirmDelete')} onConfirm={async () => {
          await deleteSalesTeam(record.id);
          message.success(t('pages.settings.common.deleted'));
          actionRef.current?.reload();
        }}>
          <a style={{ color: 'red' }}>{t('pages.settings.common.delete')}</a>
        </Popconfirm>,
      ],
    },
  ];

  return (
    <>
      <ProTable
        actionRef={actionRef}
        rowKey="id"
        columns={columns}
        search={false}
        request={async () => {
          const res = await getSalesTeams();
          return { data: res.data || [], total: (res.data || []).length, success: true };
        }}
        toolBarRender={() => [
          <Button key="add" type="primary" icon={<PlusOutlined />}
            onClick={() => { setCurrentRow(undefined); setModalOpen(true); }}>
            {t('pages.settings.teams.addTeam')}
          </Button>,
        ]}
        pagination={false}
      />
      <ModalForm
        title={currentRow ? t('pages.settings.teams.editTitle') : t('pages.settings.teams.addTitle')}
        open={modalOpen}
        onOpenChange={(open) => { if (!open) setCurrentRow(undefined); setModalOpen(open); }}
        initialValues={currentRow || { status: 'active' }}
        modalProps={{ destroyOnClose: true, width: 500, styles: { body: { paddingTop: 24 } } }}
        grid={true}
        rowProps={{ gutter: [24, 16] }}
        colProps={{ span: 12 }}
        onFinish={async (values) => {
          const res = await saveSalesTeam({ ...values, id: currentRow?.id });
          if (res.success) {
            message.success(t('pages.settings.common.saveSuccess'));
            setModalOpen(false);
            actionRef.current?.reload();
            return true;
          } else {
            message.error(res.errorMessage || t('pages.settings.common.saveFailed'));
            return false;
          }
        }}
      >
        <ProFormText name="name" label={t('pages.settings.teams.col.name')} rules={[{ required: true, message: t('pages.settings.teams.nameRequired') }]} placeholder={t('pages.settings.teams.namePlaceholder')} />
        <ProFormSelect name="manager_id" label={t('pages.settings.teams.col.manager')} placeholder={t('pages.settings.teams.managerPlaceholder')}
          options={managerOptions} />
        <ProFormSelect
          name="dispatcher_id"
          label="中台负责人（该组商机自动派给）"
          placeholder="选择一个 中控/admin 账户（留空则派单由全部 admin 中控可见）"
          options={dispatcherOptions}
          allowClear
          fieldProps={{ popupMatchSelectWidth: false }}
        />
        <ProFormText name="group_number_prefix" label={t('pages.settings.teams.col.groupPrefix')} placeholder={t('pages.settings.teams.prefixPlaceholder')}
          extra={t('pages.settings.teams.prefixExtra')}
          rules={[{ pattern: /^\d{1,4}$/, message: t('pages.settings.teams.prefixRule') }]}
        />
        <ProFormSelect name="status" label={t('pages.settings.common.status')}
          options={[
            { label: t('pages.settings.common.active'), value: 'active' },
            { label: t('pages.settings.common.inactive'), value: 'inactive' },
          ]} />
        <ProFormTextArea colProps={{ span: 24 }} name="notes" label={t('pages.settings.common.notes')} />
      </ModalForm>
    </>
  );
};

// ==================== 权限配置 ====================
const moduleMeta = [
  { key: 'dashboard', icon: <DashboardOutlined /> },
  { key: 'analytics', icon: <LineChartOutlined /> },
  { key: 'customers', icon: <UserOutlined /> },
  { key: 'customer_library', icon: <UserOutlined /> },
  { key: 'opportunities', icon: <FundOutlined /> },
  { key: 'dispatch', icon: <DeploymentUnitOutlined /> },
  { key: 'delivery_exec', icon: <SendOutlined /> },
  { key: 'mailbox', icon: <BellOutlined /> },
  { key: 'pricing', icon: <DollarOutlined /> },
  { key: 'channels', icon: <TeamOutlined /> },
  { key: 'finance', icon: <AccountBookOutlined /> },
  { key: 'vendors', icon: <ShopOutlined /> },
  { key: 'settings', icon: <SettingOutlined /> },
];

const RolePermissionTab: React.FC = () => {
  const intl = useIntl();
  const t = (id: string, values?: Record<string, any>) => intl.formatMessage({ id }, values);
  const roleOptions = roleMeta.map((r) => ({
    label: t(`pages.settings.users.role.${r.value}`),
    value: r.value,
    color: r.color,
  }));
  const moduleList = moduleMeta.map((m) => ({
    ...m,
    label: t(`pages.settings.roles.module.${m.key}`),
  }));
  const [permissions, setPermissions] = useState<Record<string, string[]>>({});
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState<string | null>(null);

  const loadPermissions = async () => {
    setLoading(true);
    try {
      const res = await getRolePermissions();
      const map: Record<string, string[]> = {};
      (res.data || []).forEach((p: any) => { map[p.role] = p.modules || []; });
      setPermissions(map);
    } catch (e) {
      message.error(t('pages.settings.roles.loadFailed'));
    }
    setLoading(false);
  };

  useEffect(() => { loadPermissions(); }, []);

  const handleToggle = async (role: string, moduleKey: string, checked: boolean) => {
    if (role === 'admin') return; // admin 不可修改
    const current = permissions[role] || [];
    const updated = checked
      ? [...current, moduleKey]
      : current.filter((m) => m !== moduleKey);
    // Optimistic update
    setPermissions({ ...permissions, [role]: updated });
    setSaving(role);
    try {
      await saveRolePermissions({ role, modules: updated });
      message.success(t('pages.settings.roles.updated', { role: roleOptions.find((r) => r.value === role)?.label || role }));
    } catch (e) {
      message.error(t('pages.settings.common.saveFailed'));
      loadPermissions(); // rollback
    }
    setSaving(null);
  };

  const columns = [
    {
      title: t('pages.settings.roles.col.role'),
      dataIndex: 'role',
      width: 140,
      fixed: 'left' as const,
      render: (role: string) => {
        const opt = roleOptions.find((r) => r.value === role);
        return (
          <Tag color={opt?.color || 'default'} style={{ fontSize: 13 }}>
            {opt?.label || role}
          </Tag>
        );
      },
    },
    ...moduleList.map((mod) => ({
      title: (
        <div style={{ textAlign: 'center' }}>
          <div style={{ fontSize: 16, color: '#1890ff' }}>{mod.icon}</div>
          <div style={{ fontSize: 12, marginTop: 4 }}>{mod.label}</div>
        </div>
      ),
      dataIndex: mod.key,
      width: 100,
      align: 'center' as const,
      render: (_: any, record: any) => {
        const isAdmin = record.role === 'admin';
        const checked = (permissions[record.role] || []).includes(mod.key);
        return (
          <Checkbox
            checked={isAdmin ? true : checked}
            disabled={isAdmin}
            onChange={(e) => handleToggle(record.role, mod.key, e.target.checked)}
          />
        );
      },
    })),
  ];

  const dataSource = roleOptions.map((r) => ({ key: r.value, role: r.value }));

  if (loading) return <Spin style={{ display: 'block', margin: '40px auto' }} />;

  return (
    <div>
      <WatermarkSwitch />
      <div style={{ marginBottom: 16, padding: '12px 16px', background: '#f6f8fa', borderRadius: 8, border: '1px solid #e8e8e8' }}>
        <SafetyOutlined style={{ marginRight: 8, color: '#1890ff' }} />
        <span style={{ color: '#666' }}>{t('pages.settings.roles.intro')}</span>
      </div>
      <AntTable
        dataSource={dataSource}
        columns={columns}
        pagination={false}
        bordered
        size="middle"
        loading={saving !== null}
        scroll={{ x: 'max-content' }}
      />
    </div>
  );
};

// 系统水印开关：写 system_settings.system_watermark_enabled（1=开，0=关）。
// 改完需要用户刷新页面才能看到水印变化（initialState 在 layout 启动时拉取）。
const WatermarkSwitch: React.FC = () => {
  const [enabled, setEnabled] = useState<boolean>(true);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  useEffect(() => {
    (async () => {
      try {
        const res: any = await getSystemSettings();
        if (res?.success) {
          const map: Record<string, string> = {};
          (res.data || []).forEach((s: any) => { map[s.setting_key] = s.setting_value; });
          setEnabled(map['system_watermark_enabled'] !== '0');
        }
      } catch {}
      setLoading(false);
    })();
  }, []);
  const handleChange = async (v: boolean) => {
    setSaving(true);
    const prev = enabled;
    setEnabled(v);
    try {
      await saveSystemSettings([{ setting_key: 'system_watermark_enabled', setting_value: v ? '1' : '0' }]);
      message.success(v ? '已开启系统水印（刷新页面生效）' : '已关闭系统水印（刷新页面生效）');
    } catch (e: any) {
      setEnabled(prev);
      message.error(e?.message || '保存失败');
    }
    setSaving(false);
  };
  if (loading) return null;
  return (
    <div style={{ marginBottom: 16, padding: '12px 16px', background: '#fffbe6', borderRadius: 8, border: '1px solid #ffe58f', display: 'flex', alignItems: 'center', gap: 12 }}>
      <SafetyOutlined style={{ color: '#fa8c16', fontSize: 16 }} />
      <div style={{ flex: 1 }}>
        <div style={{ fontWeight: 600 }}>系统水印（防截图泄露）</div>
        <Text type="secondary" style={{ fontSize: 12 }}>开启后，所有内部页面会铺满半透明斜向水印「斑兔企服 + 当前用户姓名」。截图也会带上水印，泄露后可追溯到具体账号。</Text>
      </div>
      <Switch checked={enabled} onChange={handleChange} loading={saving} />
    </div>
  );
};

// ==================== 销售配置 ====================
const SalesConfigTab: React.FC = () => {
  const intl = useIntl();
  const t = (id: string, values?: Record<string, any>) => intl.formatMessage({ id }, values);
  const recycleDaysOptions = [
    { label: t('pages.settings.salesConfig.days.1'), value: '1' },
    { label: t('pages.settings.salesConfig.days.3'), value: '3' },
    { label: t('pages.settings.salesConfig.days.5'), value: '5' },
    { label: t('pages.settings.salesConfig.days.7'), value: '7' },
    { label: t('pages.settings.salesConfig.days.14'), value: '14' },
    { label: t('pages.settings.salesConfig.days.21'), value: '21' },
    { label: t('pages.settings.salesConfig.days.30'), value: '30' },
    { label: t('pages.settings.salesConfig.days.60'), value: '60' },
    { label: t('pages.settings.salesConfig.days.90'), value: '90' },
  ];
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [recycleEnabled, setRecycleEnabled] = useState(true);
  const [recycleDays, setRecycleDays] = useState('7');
  const [commissionRate, setCommissionRate] = useState('20');
  const [executorCommissionRate, setExecutorCommissionRate] = useState('5');
  const [tailFirstDays, setTailFirstDays] = useState('7');
  const [tailManagerDays, setTailManagerDays] = useState('14');
  const [tailFinanceDays, setTailFinanceDays] = useState('21');

  const loadSettings = async () => {
    setLoading(true);
    try {
      const res = await getSystemSettings();
      if (res.success) {
        const settings = res.data || [];
        const map: Record<string, string> = {};
        settings.forEach((s: any) => { map[s.setting_key] = s.setting_value; });
        setRecycleEnabled(map['opp_auto_recycle_enabled'] !== '0');
        setRecycleDays(map['opp_auto_recycle_days'] || '7');
        setCommissionRate(map['commission_rate_percent'] || '20');
        setExecutorCommissionRate(map['executor_commission_rate_percent'] || '5');
        setTailFirstDays(map['tail_payment_first_days'] || '7');
        setTailManagerDays(map['tail_payment_escalate_manager_days'] || '14');
        setTailFinanceDays(map['tail_payment_escalate_finance_days'] || '21');
      }
    } catch (e: any) {
      message.error(t('pages.settings.salesConfig.loadFailed', { msg: e?.message || t('pages.settings.salesConfig.serverNotUpdated') }));
    }
    setLoading(false);
  };

  useEffect(() => { loadSettings(); }, []);

  const handleSave = async () => {
    setSaving(true);
    try {
      const res = await saveSystemSettings([
        { setting_key: 'opp_auto_recycle_enabled', setting_value: recycleEnabled ? '1' : '0' },
        { setting_key: 'opp_auto_recycle_days', setting_value: recycleDays },
        { setting_key: 'commission_rate_percent', setting_value: String(commissionRate) },
        { setting_key: 'executor_commission_rate_percent', setting_value: String(executorCommissionRate) },
        { setting_key: 'tail_payment_first_days', setting_value: String(tailFirstDays) },
        { setting_key: 'tail_payment_escalate_manager_days', setting_value: String(tailManagerDays) },
        { setting_key: 'tail_payment_escalate_finance_days', setting_value: String(tailFinanceDays) },
      ]);
      if (res.success) {
        message.success(t('pages.settings.common.saveSuccess'));
      } else {
        message.error(res.errorMessage || t('pages.settings.common.saveFailed'));
      }
    } catch (e: any) {
      message.error(t('pages.settings.salesConfig.saveFailedWith', { msg: e?.message || t('pages.settings.salesConfig.serverCheck') }));
    }
    setSaving(false);
  };

  if (loading) return <Spin style={{ display: 'block', margin: '40px auto' }} />;

  return (
    <div style={{ maxWidth: 720 }}>
      <Card
        title={<><ClockCircleOutlined style={{ marginRight: 8 }} />{t('pages.settings.salesConfig.recycleTitle')}</>}
        size="small"
        style={{ marginBottom: 16 }}
      >
        <div style={{ padding: '8px 0', marginBottom: 16, color: '#666', fontSize: 13, lineHeight: 1.8 }}>
          <Text type="secondary">
            {t('pages.settings.salesConfig.recycleIntro')}
          </Text>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', marginBottom: 20, gap: 12 }}>
          <Text strong>{t('pages.settings.salesConfig.enableAuto')}</Text>
          <Switch
            checked={recycleEnabled}
            onChange={setRecycleEnabled}
            checkedChildren={t('pages.settings.salesConfig.switchOn')}
            unCheckedChildren={t('pages.settings.salesConfig.switchOff')}
          />
          {!recycleEnabled && (
            <Tag color="warning">{t('pages.settings.salesConfig.disabledWarn')}</Tag>
          )}
        </div>

        {recycleEnabled && (
          <div style={{ display: 'flex', alignItems: 'center', marginBottom: 20, gap: 12 }}>
            <Text strong>{t('pages.settings.salesConfig.autoTime')}</Text>
            <Select
              value={recycleDays}
              onChange={setRecycleDays}
              style={{ width: 180 }}
              options={recycleDaysOptions}
            />
            <Text type="secondary" style={{ fontSize: 12 }}>
              {t('pages.settings.salesConfig.autoTimeHint')}
            </Text>
          </div>
        )}

        <Divider style={{ margin: '16px 0' }} />

        <Button type="primary" onClick={handleSave} loading={saving}>
          {t('pages.settings.common.saveConfig')}
        </Button>
      </Card>

      <Card
        title={<><DollarOutlined style={{ marginRight: 8 }} />{t('pages.settings.salesConfig.commissionTitle')}</>}
        size="small"
        style={{ marginBottom: 16 }}
      >
        <div style={{ padding: '8px 0', marginBottom: 16, color: '#666', fontSize: 13, lineHeight: 1.8 }}>
          <Text type="secondary">
            {intl.formatMessage(
              { id: 'pages.settings.salesConfig.commissionIntro' },
              { formula: <Text strong>{t('pages.settings.salesConfig.commissionFormula')}</Text> }
            )}
          </Text>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginBottom: 12 }}>
          <Text strong style={{ width: 130, display: 'inline-block' }}>{t('pages.settings.salesConfig.salesRateLabel')}</Text>
          <InputNumber
            min={0}
            max={100}
            step={0.5}
            value={Number(commissionRate)}
            onChange={(v) => setCommissionRate(String(v ?? 0))}
            addonAfter="%"
            style={{ width: 160 }}
          />
          <Text type="secondary" style={{ fontSize: 12 }}>
            {t('pages.settings.salesConfig.salesRateHint')}
          </Text>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
          <Text strong style={{ width: 130, display: 'inline-block' }}>{t('pages.settings.salesConfig.executorRateLabel')}</Text>
          <InputNumber
            min={0}
            max={100}
            step={0.5}
            value={Number(executorCommissionRate)}
            onChange={(v) => setExecutorCommissionRate(String(v ?? 0))}
            addonAfter="%"
            style={{ width: 160 }}
          />
          <Text type="secondary" style={{ fontSize: 12 }}>
            {t('pages.settings.salesConfig.executorRateHint')}
          </Text>
        </div>
        <div style={{ marginTop: 8, color: '#888', fontSize: 12 }}>
          {t('pages.settings.salesConfig.lockNote')}
        </div>
        <Divider style={{ margin: '16px 0' }} />
        <Button type="primary" onClick={handleSave} loading={saving}>
          {t('pages.settings.common.saveConfig')}
        </Button>
      </Card>

      <Card
        title={<><ClockCircleOutlined style={{ marginRight: 8 }} />尾款催收阶梯</>}
        size="small"
        style={{ marginBottom: 16 }}
      >
        <div style={{ padding: '8px 0', marginBottom: 16, color: '#666', fontSize: 13, lineHeight: 1.8 }}>
          <Text type="secondary">
            交付完成（delivery_completed_at）开始计天，自动通知谁按下面的天数升级。同笔商机两次提醒至少间隔 7 天，避免刷屏。
          </Text>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginBottom: 12 }}>
          <Text strong style={{ width: 130, display: 'inline-block' }}>第一档：通知销售</Text>
          <InputNumber
            min={1}
            max={365}
            value={Number(tailFirstDays)}
            onChange={(v) => setTailFirstDays(String(v ?? 7))}
            addonAfter="天后"
            style={{ width: 160 }}
          />
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginBottom: 12 }}>
          <Text strong style={{ width: 130, display: 'inline-block' }}>第二档：升级到经理</Text>
          <InputNumber
            min={1}
            max={365}
            value={Number(tailManagerDays)}
            onChange={(v) => setTailManagerDays(String(v ?? 14))}
            addonAfter="天后"
            style={{ width: 160 }}
          />
          <Text type="secondary" style={{ fontSize: 12 }}>同时通知销售 + 经理</Text>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
          <Text strong style={{ width: 130, display: 'inline-block' }}>第三档：升级到财务</Text>
          <InputNumber
            min={1}
            max={365}
            value={Number(tailFinanceDays)}
            onChange={(v) => setTailFinanceDays(String(v ?? 21))}
            addonAfter="天后"
            style={{ width: 160 }}
          />
          <Text type="secondary" style={{ fontSize: 12 }}>同时通知销售 + 经理 + 财务全组</Text>
        </div>
        <Divider style={{ margin: '16px 0' }} />
        <Button type="primary" onClick={handleSave} loading={saving}>
          {t('pages.settings.common.saveConfig')}
        </Button>
      </Card>
    </div>
  );
};

// ==================== 系统日志 ====================

// 日志操作类型颜色 —— DB 值保留原汁原味（中文动词），仅颜色映射
const actionColorMap: Record<string, string> = {
  '新建客户': 'green', '编辑客户': 'blue', '删除客户': 'red',
  '新建线索': 'green', '编辑线索': 'blue', '删除线索': 'red',
  '新建商机': 'green', '编辑商机': 'blue',
  '新建用户': 'green', '编辑用户': 'blue', '删除用户': 'red',
};

function getActionColor(action: string): string {
  if (!action) return 'default';
  if (/新建|创建|添加|生成/.test(action)) return 'green';
  if (/删除|打回|驳回|释放/.test(action)) return 'red';
  if (/编辑|修改|更新|保存|设置|配置/.test(action)) return 'blue';
  if (/认领|转让|分配|指派|转交/.test(action)) return 'purple';
  if (/开始|启动|完成|确认|提交/.test(action)) return 'cyan';
  if (/导入|导出|上传|下载/.test(action)) return 'gold';
  return 'default';
}

// 对象类型 DB 值 —— 英文 key，用 intl 翻译成当前语言
const TARGET_TYPE_KEYS = [
  'customer', 'lead', 'opportunity', 'user', 'team', 'role_permission',
  'system_settings', 'followup', 'source', 'channel', 'delivery_task',
  'payment_account', 'contract', 'product', 'category', 'system',
];

const LoginLogsSubTab: React.FC = () => {
  const intl = useIntl();
  const t = (id: string, values?: Record<string, any>) => intl.formatMessage({ id }, values);
  const actionRef = useRef<ActionType>();
  const columns: ProColumns[] = [
    { title: 'ID', dataIndex: 'id', width: 60, search: false },
    { title: t('pages.settings.logs.col.username'), dataIndex: 'username', width: 120 },
    {
      title: t('pages.settings.logs.col.status'), dataIndex: 'status', width: 90,
      render: (_, record: any) => record.status === 'success'
        ? <Tag icon={<CheckCircleOutlined />} color="success">{t('pages.settings.logs.statusSuccess')}</Tag>
        : <Tag icon={<CloseCircleOutlined />} color="error">{t('pages.settings.logs.statusFail')}</Tag>,
      valueEnum: {
        success: { text: t('pages.settings.logs.statusSuccess') },
        fail: { text: t('pages.settings.logs.statusFail') },
      },
    },
    { title: t('pages.settings.logs.col.ip'), dataIndex: 'ip', width: 140 },
    { title: t('pages.settings.logs.col.detail'), dataIndex: 'detail', ellipsis: true, search: false },
    {
      title: t('pages.settings.logs.col.browser'), dataIndex: 'user_agent', ellipsis: true, search: false, width: 200,
      render: (_, record: any) => {
        const ua = record.user_agent || '';
        // Extract browser name simply
        if (ua.includes('Chrome')) return 'Chrome';
        if (ua.includes('Firefox')) return 'Firefox';
        if (ua.includes('Safari')) return 'Safari';
        if (ua.includes('Edge')) return 'Edge';
        return ua.substring(0, 50);
      },
    },
    { title: t('pages.settings.logs.col.time'), dataIndex: 'created_at', width: 170, valueType: 'dateTime', search: false },
    {
      title: t('pages.settings.logs.col.dateRange'), dataIndex: 'dateRange', valueType: 'dateRange', hideInTable: true,
      search: { transform: (value: any) => ({ startDate: value[0], endDate: value[1] }) },
    },
  ];

  return (
    <ProTable
      actionRef={actionRef}
      rowKey="id"
      columns={columns}
      search={{ labelWidth: 100, defaultCollapsed: false }}
      request={async (params) => {
        const res = await getLoginLogs(params);
        return { data: res.data || [], total: res.total || 0, success: true };
      }}
      pagination={{ defaultPageSize: 20, showSizeChanger: true }}
    />
  );
};

const OperationLogsSubTab: React.FC = () => {
  const intl = useIntl();
  const t = (id: string, values?: Record<string, any>) => intl.formatMessage({ id }, values);

  // 将 DB 中的中文动作翻译为当前语言标签，找不到的就直接展示原始 DB 值
  const translateAction = (action: string): string => {
    if (!action) return '';
    const id = `pages.settings.logs.action.${action}`;
    const msg = intl.formatMessage({ id, defaultMessage: action });
    return msg;
  };
  const translateTarget = (target: string): string => {
    if (!target) return '-';
    if (TARGET_TYPE_KEYS.includes(target)) {
      return intl.formatMessage({ id: `pages.settings.logs.target.${target}`, defaultMessage: target });
    }
    return target;
  };

  const actionRef = useRef<ActionType>();
  const columns: ProColumns[] = [
    { title: 'ID', dataIndex: 'id', width: 70, search: false, fixed: 'left' },
    { title: t('pages.settings.logs.col.operator'), dataIndex: 'username', width: 110, ellipsis: true },
    {
      title: t('pages.settings.logs.col.action'), dataIndex: 'action', width: 220, ellipsis: true,
      // 注意：URL 里已有 action=getOperationLogs，搜索字段改 key 避免撞名
      search: { transform: (value: any) => ({ action_like: value }) },
      render: (_, record: any) => {
        const color = actionColorMap[record.action] || getActionColor(record.action);
        return (
          <Tag color={color} style={{ maxWidth: '100%', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
            {translateAction(record.action)}
          </Tag>
        );
      },
    },
    {
      title: t('pages.settings.logs.col.targetType'), dataIndex: 'target_type', width: 90, search: false, ellipsis: true,
      render: (_, record: any) => translateTarget(record.target_type),
    },
    { title: t('pages.settings.logs.col.targetId'), dataIndex: 'target_id', width: 80, search: false },
    {
      title: t('pages.settings.logs.col.detail'), dataIndex: 'detail', ellipsis: true, search: false, minWidth: 260,
      render: (_, record: any) => {
        const d = record.detail || '-';
        if (d === '-') return d;
        return (
          <Tooltip title={<div style={{ maxWidth: 520, wordBreak: 'break-all' }}>{d}</div>}>
            <span style={{ display: 'inline-block', maxWidth: '100%', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{d}</span>
          </Tooltip>
        );
      },
    },
    { title: t('pages.settings.logs.col.ip'), dataIndex: 'ip', width: 140, search: false },
    { title: t('pages.settings.logs.col.time'), dataIndex: 'created_at', width: 170, valueType: 'dateTime', search: false, fixed: 'right' },
    {
      title: t('pages.settings.logs.col.dateRange'), dataIndex: 'dateRange', valueType: 'dateRange', hideInTable: true,
      search: { transform: (value: any) => ({ startDate: value[0], endDate: value[1] }) },
    },
  ];

  return (
    <ProTable
      actionRef={actionRef}
      rowKey="id"
      columns={columns}
      scroll={{ x: 1200 }}
      search={{ labelWidth: 100, defaultCollapsed: false }}
      request={async (params) => {
        const res = await getOperationLogs(params);
        return { data: res.data || [], total: res.total || 0, success: true };
      }}
      pagination={{ defaultPageSize: 20, showSizeChanger: true }}
    />
  );
};

const NotificationLogsSubTab: React.FC = () => {
  const actionRef = useRef<ActionType>();
  const columns: ProColumns[] = [
    { title: 'ID', dataIndex: 'id', width: 70, search: false },
    {
      title: '收件人', dataIndex: 'username', width: 130,
      render: (_, r: any) => r.user_name ? `${r.user_name} (${r.username || '-'})` : (r.username || `#${r.user_id}`),
    },
    {
      title: '角色', dataIndex: 'user_role', width: 100, search: false,
      render: (_, r: any) => r.user_role || '-',
    },
    {
      title: '通知类型', dataIndex: 'type', width: 200,
      search: { transform: (v: any) => ({ type_like: v }) },
      render: (_, r: any) => <Tag color="blue">{r.type}</Tag>,
    },
    {
      title: '标题', dataIndex: 'title', width: 280, ellipsis: true,
      search: { transform: (v: any) => ({ title_like: v }) },
    },
    {
      title: '内容', dataIndex: 'content', ellipsis: true, search: false, minWidth: 240,
      render: (_, r: any) => {
        const c = r.content || '-';
        if (c === '-') return c;
        return (
          <Tooltip title={<div style={{ maxWidth: 520, wordBreak: 'break-all' }}>{c}</div>}>
            <span style={{ display: 'inline-block', maxWidth: '100%', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{c}</span>
          </Tooltip>
        );
      },
    },
    {
      title: '关联', dataIndex: 'ref', width: 150, search: false,
      render: (_, r: any) => r.ref_type ? `${r.ref_type}#${r.ref_id}` : '-',
    },
    {
      title: '已读', dataIndex: 'is_read', width: 80,
      valueType: 'select',
      valueEnum: { all: { text: '全部' }, '1': { text: '已读' }, '0': { text: '未读' } },
      render: (_, r: any) => r.is_read ? <Tag color="green">已读</Tag> : <Tag color="orange">未读</Tag>,
    },
    { title: '发送时间', dataIndex: 'created_at', width: 170, valueType: 'dateTime', search: false },
    {
      title: '日期范围', dataIndex: 'dateRange', valueType: 'dateRange', hideInTable: true,
      search: { transform: (value: any) => ({ startDate: value[0], endDate: value[1] }) },
    },
  ];
  return (
    <ProTable
      actionRef={actionRef}
      rowKey="id"
      columns={columns}
      scroll={{ x: 1400 }}
      search={{ labelWidth: 90, defaultCollapsed: false }}
      request={async (params) => {
        const res = await getNotificationLogs(params);
        return { data: res.data || [], total: res.total || 0, success: true };
      }}
      pagination={{ defaultPageSize: 20, showSizeChanger: true }}
    />
  );
};

const SystemLogsTab: React.FC = () => {
  const intl = useIntl();
  const t = (id: string) => intl.formatMessage({ id });
  return (
    <Tabs
      defaultActiveKey="login"
      type="line"
      size="small"
      items={[
        {
          key: 'login',
          label: <span><LoginOutlined style={{ marginRight: 4 }} />{t('pages.settings.logs.login')}</span>,
          children: <LoginLogsSubTab />,
        },
        {
          key: 'operation',
          label: <span><FileTextOutlined style={{ marginRight: 4 }} />{t('pages.settings.logs.operation')}</span>,
          children: <OperationLogsSubTab />,
        },
        {
          key: 'notification',
          label: <span><BellOutlined style={{ marginRight: 4 }} />站内信日志</span>,
          children: <NotificationLogsSubTab />,
        },
      ]}
    />
  );
};

// ==================== 站内信设置 ====================
// 所有通知触发节点 — 键值对应后端 createNotification/notifyByRoles 里的 type
// recipients 是该节点的收件目标人描述（中文，显示用）
const NOTIF_TRIGGERS: Array<{ type: string; channel: 'both' | 'inapp' | 'wecom'; recipients: string }> = [
  { type: 'login_alert', channel: 'wecom', recipients: '用户本人（登录时）' },
  { type: 'opportunity_auto_recycled', channel: 'both', recipients: '原销售负责人' },
  { type: 'opportunity_released', channel: 'both', recipients: '原负责人 + 所有销售 & 销售经理（公海广播）' },
  { type: 'opportunity_transferred', channel: 'both', recipients: '新销售负责人' },
  { type: 'opportunity_in_public_pool', channel: 'both', recipients: '所有销售 + 销售经理' },
  { type: 'opportunity_stage_advanced', channel: 'both', recipients: 'dispatcher + 商机销售负责人' },
  { type: 'portal_document_submitted', channel: 'both', recipients: '商机销售负责人' },
  { type: 'payment_created', channel: 'both', recipients: '商机销售负责人（创建人不通知自己）' },
  { type: 'payment_confirmed', channel: 'both', recipients: '商机销售负责人' },
  { type: 'payment_revoked', channel: 'both', recipients: '商机销售负责人' },
  { type: 'payment_zero_advance_pending', channel: 'both', recipients: '该商机所属销售组的销售经理（0% 首款待审批）' },
  { type: 'payment_proof_pending', channel: 'both', recipients: '商机销售 + 销售经理 + finance_team（到期未上传催办）' },
  { type: 'payment_proof_uploaded', channel: 'both', recipients: 'finance_team + 销售经理（凭证上传即时）' },
  { type: 'invoice_request_created', channel: 'both', recipients: 'finance_team（财务组）' },
  { type: 'invoice_request_cancelled', channel: 'both', recipients: 'finance_team' },
  { type: 'invoice_issued', channel: 'both', recipients: '商机销售负责人' },
  { type: 'invoice_voided', channel: 'both', recipients: '商机销售负责人' },
  { type: 'balance_invoice_created', channel: 'both', recipients: '商机销售负责人 + finance_team（若对公人民币）' },
  { type: 'tail_payment_overdue', channel: 'both', recipients: '商机销售 + 销售经理 + finance_team' },
  { type: 'task_cost_cancelled', channel: 'both', recipients: '任务执行人 + 商机销售 + finance_team' },
  { type: 'delivery_ready_for_dispatch', channel: 'both', recipients: 'dispatcher（中控）' },
  { type: 'delivery_task_assigned', channel: 'both', recipients: '被派单的执行人' },
  { type: 'delivery_task_rejected', channel: 'both', recipients: 'admin + dispatcher' },
  { type: 'delivery_task_completed', channel: 'both', recipients: '商机销售负责人' },
  { type: 'delivery_daily_report', channel: 'both', recipients: '商机销售负责人' },
  { type: 'docs_pending', channel: 'inapp', recipients: '商机销售负责人' },
  { type: 'quotation_overpriced', channel: 'both', recipients: '销售经理（sales_manager）' },
  { type: 'task_suspended', channel: 'both', recipients: '商机销售负责人' },
  { type: 'task_unsuspended', channel: 'both', recipients: '商机销售负责人' },
  { type: 'vendor_portal_upload', channel: 'both', recipients: '任务执行人（供应商上传待审核时）' },
  { type: 'termination_requested', channel: 'both', recipients: '销售经理 + admin + 该商机执行人' },
  { type: 'termination_approved', channel: 'both', recipients: 'finance_team + 销售经理 + 发起销售 + 执行人' },
  { type: 'termination_rejected', channel: 'both', recipients: '发起销售 + 销售经理 + 执行人' },
  { type: 'termination_refunded', channel: 'both', recipients: '发起销售 + 销售经理' },
];

const NotificationConfigTab: React.FC = () => {
  const intl = useIntl();
  const t = (id: string, values?: Record<string, any>) => intl.formatMessage({ id }, values);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);
  const [enabled, setEnabled] = useState(false);
  const [corpid, setCorpid] = useState('');
  const [agentid, setAgentid] = useState('');
  const [secret, setSecret] = useState('');
  const [triggerState, setTriggerState] = useState<Record<string, boolean>>({});
  const [triggerSaving, setTriggerSaving] = useState<string | null>(null);

  const load = async () => {
    setLoading(true);
    try {
      const res = await getSystemSettings();
      if (res.success) {
        const map: Record<string, string> = {};
        (res.data || []).forEach((s: any) => { map[s.setting_key] = s.setting_value; });
        setEnabled(map['wecom_enabled'] === '1');
        setCorpid(map['wecom_corpid'] || '');
        setAgentid(map['wecom_agentid'] || '');
        setSecret(map['wecom_secret'] || '');
        const tState: Record<string, boolean> = {};
        NOTIF_TRIGGERS.forEach(({ type }) => {
          const v = map[`notif_enabled_${type}`];
          tState[type] = v !== '0';
        });
        setTriggerState(tState);
      }
    } catch (e: any) {
      message.error(t('pages.settings.notification.loadFailedWith', { msg: e?.message || '' }));
    }
    setLoading(false);
  };

  const toggleTrigger = async (type: string, on: boolean) => {
    setTriggerSaving(type);
    const prev = triggerState;
    setTriggerState({ ...prev, [type]: on });
    try {
      const res = await saveSystemSettings([
        { setting_key: `notif_enabled_${type}`, setting_value: on ? '1' : '0' },
      ]);
      if (!res.success) {
        message.error(res.errorMessage || t('pages.settings.common.saveFailed'));
        setTriggerState(prev);
      }
    } catch (e: any) {
      message.error(t('pages.settings.notification.saveFailedWith', { msg: e?.message || '' }));
      setTriggerState(prev);
    } finally {
      setTriggerSaving(null);
    }
  };
  useEffect(() => { load(); }, []);

  const handleSave = async () => {
    setSaving(true);
    try {
      const res = await saveSystemSettings([
        { setting_key: 'wecom_enabled', setting_value: enabled ? '1' : '0' },
        { setting_key: 'wecom_corpid', setting_value: corpid.trim() },
        { setting_key: 'wecom_agentid', setting_value: agentid.trim() },
        { setting_key: 'wecom_secret', setting_value: secret.trim() },
        // 修改凭证后清掉 access_token 缓存
        { setting_key: 'wecom_access_token_expire', setting_value: '0' },
      ]);
      if (res.success) message.success(t('pages.settings.notification.saved'));
      else message.error(res.errorMessage || t('pages.settings.common.saveFailed'));
    } catch (e: any) {
      message.error(t('pages.settings.notification.saveFailedWith', { msg: e?.message || '' }));
    }
    setSaving(false);
  };

  const handleTest = async () => {
    setTesting(true);
    try {
      const res: any = await testWecomSend();
      if (res.success) message.success(res.message || t('pages.settings.notification.sent'));
      else message.error(res.errorMessage || t('pages.settings.notification.testFailed'));
    } catch (e: any) {
      message.error(t('pages.settings.notification.testFailedWith', { msg: e?.message || '' }));
    }
    setTesting(false);
  };

  if (loading) return <Spin style={{ display: 'block', margin: '40px auto' }} />;

  return (
    <div style={{ maxWidth: 760 }}>
      <Card
        title={<><BellOutlined style={{ marginRight: 8 }} />{t('pages.settings.notification.triggers.cardTitle')}</>}
        size="small"
        style={{ marginBottom: 16 }}
      >
        <Text type="secondary" style={{ display: 'block', marginBottom: 12 }}>
          {t('pages.settings.notification.triggers.intro')}
        </Text>
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: '1fr 1fr',
            gap: 8,
          }}
        >
          {NOTIF_TRIGGERS.map(({ type, channel, recipients }) => (
            <div
              key={type}
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                padding: '8px 10px',
                background: '#fafafa',
                border: '1px solid #f0f0f0',
                borderRadius: 4,
                gap: 12,
              }}
            >
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ fontSize: 13, fontWeight: 500, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                  {t(`pages.settings.notification.triggers.type.${type}`)}
                </div>
                <div style={{ fontSize: 11, color: '#666', marginTop: 2, lineHeight: 1.5 }}>
                  <span style={{ color: '#0052D9' }}>收件：</span>{recipients}
                </div>
                <div style={{ fontSize: 11, color: '#999', marginTop: 1 }}>
                  通道：{t(`pages.settings.notification.triggers.channel.${channel}`)} · 类型 key <code style={{ fontSize: 10 }}>{type}</code>
                </div>
              </div>
              <Switch
                checked={!!triggerState[type]}
                loading={triggerSaving === type}
                onChange={(v) => toggleTrigger(type, v)}
                size="small"
              />
            </div>
          ))}
        </div>
      </Card>

      <Card
        title={<><WechatOutlined style={{ marginRight: 8, color: '#07c160' }} />{t('pages.settings.notification.wecomTitle')}</>}
        size="small"
      >
        <Text type="secondary" style={{ display: 'block', marginBottom: 16, lineHeight: 1.8 }}>
          {t('pages.settings.notification.wecomIntro1')}
          <br />
          {intl.formatMessage(
            { id: 'pages.settings.notification.wecomIntro2' },
            { agentId: <Text code>AgentId</Text>, secret: <Text code>Secret</Text> }
          )}
        </Text>

        <div style={{ display: 'flex', alignItems: 'center', marginBottom: 20, gap: 12 }}>
          <Text strong>{t('pages.settings.notification.enableWecom')}</Text>
          <Switch
            checked={enabled}
            onChange={setEnabled}
            checkedChildren={t('pages.settings.salesConfig.switchOn')}
            unCheckedChildren={t('pages.settings.salesConfig.switchOff')}
          />
          {!enabled && <Tag>{t('pages.settings.notification.disabledHint')}</Tag>}
        </div>

        <div style={{ marginBottom: 12 }}>
          <Text strong style={{ display: 'block', marginBottom: 4 }}>{t('pages.settings.notification.corpidLabel')}</Text>
          <Input
            value={corpid}
            onChange={(e) => setCorpid(e.target.value)}
            placeholder="ww1234567890abcdef"
          />
        </div>

        <div style={{ marginBottom: 12 }}>
          <Text strong style={{ display: 'block', marginBottom: 4 }}>{t('pages.settings.notification.agentidLabel')}</Text>
          <Input
            value={agentid}
            onChange={(e) => setAgentid(e.target.value)}
            placeholder="1000002"
          />
        </div>

        <div style={{ marginBottom: 20 }}>
          <Text strong style={{ display: 'block', marginBottom: 4 }}>{t('pages.settings.notification.secretLabel')}</Text>
          <Input.Password
            value={secret}
            onChange={(e) => setSecret(e.target.value)}
            placeholder={t('pages.settings.notification.secretPlaceholder')}
            autoComplete="new-password"
          />
        </div>

        <Divider style={{ margin: '16px 0' }} />

        <Space>
          <Button type="primary" onClick={handleSave} loading={saving}>
            {t('pages.settings.common.saveConfig')}
          </Button>
          <Button
            icon={<ExperimentOutlined />}
            onClick={handleTest}
            loading={testing}
            disabled={!enabled}
          >
            {t('pages.settings.notification.testBtn')}
          </Button>
          <Text type="secondary" style={{ fontSize: 12 }}>
            {t('pages.settings.notification.testHint')}
          </Text>
        </Space>
      </Card>
    </div>
  );
};

// ==================== OSS 存储配置 ====================
const OssSettingsTab: React.FC = () => {
  const [loading, setLoading] = useState(false);
  const [testing, setTesting] = useState(false);
  const [form] = Form.useForm();
  const [hasSecret, setHasSecret] = useState(false);

  const load = async () => {
    setLoading(true);
    try {
      const res: any = await request('', { params: { action: 'getOssSettings' } });
      if (res.success && res.data) {
        form.setFieldsValue({
          enabled: res.data.enabled,
          endpoint: res.data.endpoint || 'https://oss-ap-southeast-5.aliyuncs.com',
          region: res.data.region || 'oss-ap-southeast-5',
          bucket: res.data.bucket,
          access_key_id: res.data.access_key_id,
          access_key_secret: '',
          path_prefix: res.data.path_prefix || 'prod',
        });
        setHasSecret(!!res.data.has_access_key_secret);
      }
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { load(); }, []);

  const save = async () => {
    const v = await form.validateFields();
    const res: any = await request('', { method: 'POST', params: { action: 'saveOssSettings' }, data: v });
    if (res.success) {
      message.success('已保存，配置立即生效（后续上传走 OSS）');
      load();
    } else {
      message.error(res.errorMessage || '保存失败');
    }
  };

  const test = async () => {
    setTesting(true);
    try {
      const res: any = await request('', { params: { action: 'testOssConnection' } });
      if (res.success) {
        message.success(res.message || 'OSS 连接成功');
      } else {
        message.error(res.message || '连接失败');
      }
    } finally {
      setTesting(false);
    }
  };

  return (
    <div style={{ maxWidth: 720 }}>
      <Typography.Paragraph type="secondary">
        配置阿里云 OSS 对象存储用于附件文件（合同、交付件、转账凭证、客户资料等）。
        启用后所有新上传的文件直接入 OSS；未启用或配置不全时会落回本地 <code>data/uploads/</code>。
        历史文件保留在原位置不受影响。AccessKey Secret 以 AES-256 加密保存在 DB。
      </Typography.Paragraph>
      <Form form={form} layout="vertical" disabled={loading}>
        <Form.Item name="enabled" label="启用 OSS" valuePropName="checked">
          <Checkbox>启用后新附件直传 OSS</Checkbox>
        </Form.Item>
        <Form.Item
          name="endpoint"
          label="Endpoint（服务器→OSS，推荐用内网 -internal 免流量）"
          rules={[{ required: true }]}
          extra="如果 ECS 和 OSS 同区域，可填 oss-xxx-internal.aliyuncs.com"
        >
          <Input placeholder="https://oss-ap-southeast-5-internal.aliyuncs.com" />
        </Form.Item>
        <Form.Item
          name="public_endpoint"
          label="公网 Endpoint（签给浏览器访问，留空则从上面自动去掉 -internal）"
          extra="仅当你希望手动指定（比如 CDN 加速域名）时填；否则留空"
        >
          <Input placeholder="https://oss-ap-southeast-5.aliyuncs.com（自动推导）" />
        </Form.Item>
        <Form.Item name="region" label="Region" extra="如 oss-ap-southeast-5（雅加达）">
          <Input placeholder="oss-ap-southeast-5" />
        </Form.Item>
        <Form.Item name="bucket" label="Bucket" rules={[{ required: true }]}>
          <Input placeholder="bantucrm-attachments" />
        </Form.Item>
        <Form.Item name="access_key_id" label="AccessKey ID" rules={[{ required: true }]}>
          <Input />
        </Form.Item>
        <Form.Item
          name="access_key_secret"
          label={hasSecret ? 'AccessKey Secret（已保存，留空不修改）' : 'AccessKey Secret'}
          rules={hasSecret ? [] : [{ required: true }]}
        >
          <Input.Password autoComplete="new-password" placeholder={hasSecret ? '已保存（不回显）' : ''} />
        </Form.Item>
        <Form.Item
          name="path_prefix"
          label="路径前缀"
          extra="存入 OSS 的 key 前缀，区分环境/项目，例如 prod 或 bantu/prod"
        >
          <Input placeholder="prod" />
        </Form.Item>
        <Space>
          <Button type="primary" onClick={save} loading={loading}>保存</Button>
          <Button onClick={test} loading={testing}>测试连接</Button>
        </Space>
      </Form>
    </div>
  );
};

// ==================== OpenAI 护照识别配置 ====================
const OcrSettingsTab: React.FC = () => {
  const [loading, setLoading] = useState(false);
  const [form] = Form.useForm();
  const [hasApiKey, setHasApiKey] = useState(false);

  const load = async () => {
    setLoading(true);
    try {
      const res: any = await request('', { params: { action: 'getOcrSettings' } });
      if (res.success && res.data) {
        form.setFieldsValue({
          api_key: '',
          model: res.data.model || 'gpt-4.1-mini',
          endpoint: res.data.endpoint || 'https://api.openai.com/v1/chat/completions',
        });
        setHasApiKey(!!res.data.has_api_key);
      }
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { load(); }, []);

  const save = async () => {
    const v = await form.validateFields();
    const res: any = await request('', { method: 'POST', params: { action: 'saveOcrSettings' }, data: v });
    if (res.success) {
      message.success('已保存。下次护照 OCR 二次识别会用新配置。');
      load();
    } else {
      message.error(res.errorMessage || '保存失败');
    }
  };

  return (
    <div style={{ maxWidth: 720 }}>
      <Typography.Paragraph type="secondary">
        配置 OpenAI Vision 护照识别 — 前端浏览器先用 Tesseract MRZ 本地识别，识别失败时自动回退到云端 OpenAI 二次识别。
      </Typography.Paragraph>
      <Form form={form} layout="vertical" disabled={loading}>
        <div style={{ background: '#f6ffed', border: '1px solid #b7eb8f', borderRadius: 6, padding: 12, marginBottom: 16 }}>
          <Typography.Title level={5} style={{ marginTop: 0 }}>OpenAI Vision API</Typography.Title>
          <Typography.Paragraph type="secondary" style={{ fontSize: 12, marginBottom: 8 }}>
            到 <code>platform.openai.com</code> → API keys 创建一个 secret key。
            模型默认 <code>gpt-4.1-mini</code>（便宜、对护照识别足够），需更高准度可改 <code>gpt-4o</code> 或 <code>gpt-4.1</code>。
          </Typography.Paragraph>
          <Form.Item
            name="api_key"
            label={hasApiKey ? 'API Key（已保存，留空不修改）' : 'API Key'}
            extra="格式 sk-... ；保存后加密存储，不会回显"
          >
            <Input.Password autoComplete="new-password" placeholder={hasApiKey ? '已保存（不回显）' : 'sk-...'} />
          </Form.Item>
          <Form.Item name="model" label="Model" extra="推荐 gpt-4.1-mini（成本最低）">
            <Input placeholder="gpt-4.1-mini" />
          </Form.Item>
          <Form.Item name="endpoint" label="Endpoint" extra="默认 OpenAI 官方；如走代理/Azure 兼容网关可改">
            <Input placeholder="https://api.openai.com/v1/chat/completions" />
          </Form.Item>
        </div>

        <Space>
          <Button type="primary" onClick={save} loading={loading}>保存</Button>
        </Space>
      </Form>
    </div>
  );
};

// ==================== OCR 识别日志 ====================
const OcrLogsTab: React.FC = () => {
  const [loading, setLoading] = useState(false);
  const [logs, setLogs] = useState<any[]>([]);
  const [detail, setDetail] = useState<any | null>(null);

  const load = async () => {
    setLoading(true);
    try {
      const res: any = await request('', { params: { action: 'getPassportOcrLogs', limit: 200 } });
      if (res.success) setLogs(res.data || []);
    } finally { setLoading(false); }
  };
  useEffect(() => { load(); }, []);

  return (
    <div>
      <Typography.Paragraph type="secondary">
        最近 200 条护照/ITAS OCR 调用记录（含成功/失败、识别结果、错误原因）。点行展开看完整详情。
      </Typography.Paragraph>
      <div style={{ marginBottom: 8 }}>
        <Button size="small" icon={<ReloadOutlined />} onClick={load} loading={loading}>刷新</Button>
      </div>
      <AntTable
        size="small"
        rowKey="id"
        loading={loading}
        dataSource={logs}
        pagination={{ pageSize: 30 }}
        onRow={(r: any) => ({ onClick: () => setDetail(r), style: { cursor: 'pointer' } })}
        columns={[
          { title: '时间', dataIndex: 'created_at', width: 160 },
          { title: '操作人', dataIndex: 'username', width: 100 },
          {
            title: '触发',
            width: 100,
            render: (_: any, r: any) => {
              const t = r.detail_json?.trigger || '-';
              const map: any = { sync: '批量同步', sync_fallback: '兜底同步', oneshot: '单张识别' };
              return map[t] || t;
            },
          },
          {
            title: '结果',
            width: 80,
            render: (_: any, r: any) => r.detail_json?.ok ? <Tag color="green">成功</Tag> : <Tag color="red">失败</Tag>,
          },
          {
            title: '资料',
            ellipsis: true,
            render: (_: any, r: any) => r.detail_json?.doc_name || '-',
          },
          {
            title: '识别护照号',
            width: 150,
            render: (_: any, r: any) => r.detail_json?.data?.passport_number || <span style={{ color: '#bfbfbf' }}>—</span>,
          },
          {
            title: '错误',
            ellipsis: true,
            render: (_: any, r: any) => r.detail_json?.error
              ? <span style={{ color: '#cf1322', fontSize: 12 }}>{r.detail_json.error}</span>
              : null,
          },
        ]}
      />
      <Modal
        open={!!detail}
        title="OCR 调用详情"
        width={720}
        onCancel={() => setDetail(null)}
        onOk={() => setDetail(null)}
        footer={<Button onClick={() => setDetail(null)}>关闭</Button>}
      >
        {detail && (
          <pre style={{ background: '#fafafa', padding: 12, borderRadius: 4, fontSize: 12, maxHeight: 480, overflow: 'auto' }}>
            {JSON.stringify(detail.detail_json, null, 2)}
          </pre>
        )}
      </Modal>
    </div>
  );
};

// ==================== 邮件同步（IMAP）配置 ====================
const MailSettingsTab: React.FC = () => {
  const [loading, setLoading] = useState(false);
  const [testing, setTesting] = useState(false);
  const [form] = Form.useForm();
  const [hasPassword, setHasPassword] = useState(false);

  const load = async () => {
    setLoading(true);
    try {
      const res: any = await request('', { params: { action: 'getMailSettings' } });
      if (res.success && res.data) {
        form.setFieldsValue({
          enabled: res.data.enabled,
          imap_host: res.data.imap_host || 'imap.gmail.com',
          imap_port: res.data.imap_port || 993,
          imap_ssl: res.data.imap_ssl !== false,
          username: res.data.username || '',
          password: '',
          folder: res.data.folder || 'INBOX',
          sender_filter: res.data.sender_filter || '',
          auto_sync_enabled: res.data.auto_sync_enabled || false,
        });
        setHasPassword(!!res.data.has_password);
      }
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { load(); }, []);

  const save = async () => {
    const v = await form.validateFields();
    const res: any = await request('', { method: 'POST', params: { action: 'saveMailSettings' }, data: v });
    if (res.success) {
      message.success('已保存');
      load();
    } else {
      message.error(res.errorMessage || '保存失败');
    }
  };

  const test = async () => {
    setTesting(true);
    try {
      const res: any = await request('', { params: { action: 'testMailConnection' } });
      if (res.success) {
        message.success(res.message || 'IMAP 连接成功');
      } else {
        message.error(res.message || '连接失败');
      }
    } finally {
      setTesting(false);
    }
  };

  return (
    <div style={{ maxWidth: 720 }}>
      <Typography.Paragraph type="secondary">
        配置 IMAP 邮箱，用于自动收取移民局 eVISA / ITK/ITAS 邮件并按护照号自动归档到对应商机/任务。
        推荐使用 Gmail 专用账号（<code>imap.gmail.com:993/ssl</code>），
        登录密码用 <a href="https://myaccount.google.com/apppasswords" target="_blank" rel="noreferrer">应用专用密码</a>
        （不能用 Google 账号原密码）。密码以 AES-256 加密存于 DB。
      </Typography.Paragraph>
      <Form form={form} layout="vertical" disabled={loading}>
        <Form.Item name="enabled" label="启用邮件同步" valuePropName="checked">
          <Checkbox>启用后可从后台拉取邮件</Checkbox>
        </Form.Item>
        <Form.Item name="imap_host" label="IMAP 主机" rules={[{ required: true }]}>
          <Input placeholder="imap.gmail.com" />
        </Form.Item>
        <Form.Item name="imap_port" label="端口" rules={[{ required: true }]}>
          <InputNumber style={{ width: '100%' }} min={1} max={65535} />
        </Form.Item>
        <Form.Item name="imap_ssl" label="使用 SSL" valuePropName="checked">
          <Checkbox>SSL / TLS（Gmail 必须勾选）</Checkbox>
        </Form.Item>
        <Form.Item name="username" label="邮箱地址" rules={[{ required: true }]}>
          <Input placeholder="bantuvisa.imm@gmail.com" />
        </Form.Item>
        <Form.Item
          name="password"
          label={hasPassword ? '密码（已保存，留空不修改）' : '密码（建议使用 App Password）'}
          rules={hasPassword ? [] : [{ required: true }]}
        >
          <Input.Password autoComplete="new-password" placeholder={hasPassword ? '已保存（不回显）' : ''} />
        </Form.Item>
        <Form.Item name="folder" label="文件夹" extra="默认 INBOX；也可填具体标签/文件夹名，如 Visa">
          <Input placeholder="INBOX" />
        </Form.Item>
        <Form.Item
          name="sender_filter"
          label="发件人过滤（可选）"
          extra="只处理来自此发件人的邮件，可多个用 , 分隔。如 noreply@imigrasi.go.id"
        >
          <Input placeholder="noreply@imigrasi.go.id" />
        </Form.Item>
        <Form.Item name="auto_sync_enabled" label="定时自动同步" valuePropName="checked">
          <Checkbox>启用后每 10 分钟自动拉取新邮件（需服务器配置 cron）</Checkbox>
        </Form.Item>
        <Space>
          <Button type="primary" onClick={save} loading={loading}>保存</Button>
          <Button onClick={test} loading={testing}>测试连接</Button>
        </Space>
      </Form>
    </div>
  );
};

// ==================== 主页面 ====================
// ==================== 翻译服务（Microsoft / Azure Translator） ====================
const TranslateSettingsTab: React.FC = () => {
  const [apiKey, setApiKey] = useState('');
  const [region, setRegion] = useState('');
  const [savedRegion, setSavedRegion] = useState('');
  const [hasKey, setHasKey] = useState(false);
  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);

  useEffect(() => {
    (async () => {
      try {
        const res = await getSystemSettings();
        const map: Record<string, string> = {};
        (res.data || []).forEach((s: any) => { map[s.setting_key] = s.setting_value; });
        setHasKey(!!map['azure_translator_key']);
        setSavedRegion(map['azure_translator_region'] || '');
        setRegion(map['azure_translator_region'] || '');
      } catch {}
    })();
  }, []);

  const handleSave = async () => {
    if (!apiKey.trim() && region === savedRegion) { message.warning('请输入 API Key 或修改 Region'); return; }
    setSaving(true);
    try {
      const payload: any[] = [];
      if (apiKey.trim()) payload.push({ setting_key: 'azure_translator_key', setting_value: apiKey.trim() });
      payload.push({ setting_key: 'azure_translator_region', setting_value: region.trim() });
      const res = await saveSystemSettings(payload);
      if (res.success) {
        message.success('已保存');
        if (apiKey.trim()) setHasKey(true);
        setApiKey('');
        setSavedRegion(region.trim());
      } else message.error(res.errorMessage || '保存失败');
    } finally {
      setSaving(false);
    }
  };

  const handleTest = async () => {
    setTesting(true);
    try {
      const res: any = await request('', {
        method: 'POST',
        params: { action: 'translateBatch' },
        data: { target_lang: 'en', texts: ['护照首页照片', '两年期签证', '5-10 工作日'] },
      });
      if (res?.success) {
        Modal.info({
          title: '翻译测试结果',
          width: 560,
          content: (
            <div style={{ fontFamily: 'monospace', fontSize: 13, lineHeight: 1.8 }}>
              {Object.entries(res.data as Record<string, string>).map(([src, tgt]) => (
                <div key={src}><b>{src}</b> → {tgt}</div>
              ))}
              {res.warning ? <div style={{ color: '#faad14', marginTop: 8 }}>{res.warning}</div> : null}
            </div>
          ),
        });
      } else {
        message.error(res?.errorMessage || '测试失败');
      }
    } finally {
      setTesting(false);
    }
  };

  return (
    <Card
      title={<><GlobalOutlined style={{ marginRight: 8 }} /> Microsoft / Azure Translator 配置</>}
      size="small"
    >
      <Typography.Paragraph type="secondary" style={{ marginBottom: 12 }}>
        配置 Azure Translator（Cognitive Services）Key 后，报价单预览等位置切换到英文/印尼文时，从数据库读出的中文字段会自动翻译。
        系统会把翻译结果缓存到 <Typography.Text code>translations</Typography.Text> 表，相同字段不会重复消耗 API 配额。
      </Typography.Paragraph>
      <Typography.Paragraph type="secondary" style={{ marginBottom: 16, fontSize: 12 }}>
        获取 Key：登录 <a href="https://portal.azure.com/" target="_blank" rel="noreferrer">Azure Portal</a>，创建
        <Typography.Text code>Translator</Typography.Text> 资源，在「Keys and Endpoint」复制 Key1 与 Region（例如
        <Typography.Text code>eastasia</Typography.Text>、<Typography.Text code>southeastasia</Typography.Text>）。全球资源可不填 Region。
      </Typography.Paragraph>
      <div style={{ marginBottom: 8 }}>
        <span style={{ marginRight: 8, color: '#555' }}>当前状态：</span>
        {hasKey ? <Tag color="green">已配置</Tag> : <Tag color="default">未配置</Tag>}
      </div>
      <Input.Password
        placeholder={hasKey ? '留空不修改；填入新 Key 即覆盖' : '粘贴你的 Azure Translator Key'}
        value={apiKey}
        onChange={(e) => setApiKey(e.target.value)}
        style={{ marginBottom: 12, maxWidth: 520 }}
      />
      <Input
        placeholder="Region（可选，例如 eastasia / southeastasia；全球资源留空）"
        value={region}
        onChange={(e) => setRegion(e.target.value)}
        style={{ marginBottom: 12, maxWidth: 520 }}
      />
      <Space>
        <Button type="primary" loading={saving} onClick={handleSave}>保存</Button>
        <Button loading={testing} onClick={handleTest} disabled={!hasKey && !apiKey.trim()}>
          测试翻译
        </Button>
      </Space>
    </Card>
  );
};

const Settings: React.FC = () => {
  const intl = useIntl();
  const t = (id: string) => intl.formatMessage({ id });
  return (
    <Card bordered={false}>
      <Tabs
        defaultActiveKey="users"
        items={[
          { key: 'users', label: <span><UserOutlined /> {t('pages.settings.tab.users')}</span>, children: <UserManagementTab /> },
          { key: 'teams', label: <span><TeamOutlined /> {t('pages.settings.tab.teams')}</span>, children: <SalesTeamTab /> },
          { key: 'salesConfig', label: <span><DollarOutlined /> {t('pages.settings.tab.salesConfig')}</span>, children: <SalesConfigTab /> },
          { key: 'notifications', label: <span><BellOutlined /> {t('pages.settings.tab.notifications')}</span>, children: <NotificationConfigTab /> },
          { key: 'permissions', label: <span><SafetyOutlined /> {t('pages.settings.tab.permissions')}</span>, children: <RolePermissionTab /> },
          { key: 'payment', label: <span><AccountBookOutlined /> {t('pages.settings.tab.payment')}</span>, children: <PaymentAccountTab /> },
          { key: 'source', label: <span><ShopOutlined /> {t('pages.settings.tab.source')}</span>, children: <CustomerSourceTab /> },
          { key: 'oss', label: <span><SafetyOutlined /> OSS 存储</span>, children: <OssSettingsTab /> },
          { key: 'ocr', label: <span><SafetyOutlined /> OpenAI 护照识别</span>, children: <OcrSettingsTab /> },
          { key: 'ocrLogs', label: <span><FileTextOutlined /> OCR 识别日志</span>, children: <OcrLogsTab /> },
          { key: 'mail', label: <span><BellOutlined /> 邮件同步</span>, children: <MailSettingsTab /> },
          { key: 'translate', label: <span><GlobalOutlined /> 翻译服务</span>, children: <TranslateSettingsTab /> },
          { key: 'logs', label: <span><FileTextOutlined /> {t('pages.settings.tab.logs')}</span>, children: <SystemLogsTab /> },
        ]}
      />
    </Card>
  );
};

export default Settings;
