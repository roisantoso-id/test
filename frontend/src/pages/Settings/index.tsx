import {
  getPaymentAccounts, savePaymentAccount, deletePaymentAccount,
  getCustomerSources, saveCustomerSource, deleteCustomerSource,
  getChannels, getUsers, saveUser, deleteUser, resetUserPassword,
  getSalesTeams, saveSalesTeam, deleteSalesTeam,
  getRolePermissions, saveRolePermissions,
  getSystemSettings, saveSystemSettings,
  getLoginLogs, getOperationLogs,
  testWecomSend,
  getWecomUsers,
} from '@/services/api';
import type { ActionType, ProColumns } from '@ant-design/pro-components';
import { ProTable, ModalForm, ProFormText, ProFormSelect, ProFormTextArea, ProFormDigit, ProFormDependency } from '@ant-design/pro-components';
import { Button, message, Popconfirm, Tag, Card, Tabs, Upload, Space, Tooltip, Checkbox, Table as AntTable, Spin, Form, Select, Switch, Descriptions, Divider, Typography, Input, InputNumber } from 'antd';
import {
  PlusOutlined, UploadOutlined, TeamOutlined, UserOutlined, CrownOutlined,
  SafetyOutlined, DashboardOutlined, FundOutlined, SendOutlined, DeploymentUnitOutlined,
  DollarOutlined, SettingOutlined, ClockCircleOutlined,
  FileTextOutlined, LoginOutlined, CheckCircleOutlined, CloseCircleOutlined,
  BellOutlined, WechatOutlined, ExperimentOutlined, AccountBookOutlined, ShopOutlined,
} from '@ant-design/icons';
import { API_BASE_URL } from '@/services/config';
import React, { useEffect, useRef, useState } from 'react';

const { Text } = Typography;

const typeOptions = [
  { label: '人民币对公', value: 'rmb_public', color: 'blue' },
  { label: '人民币对私', value: 'rmb_private', color: 'cyan' },
  { label: '人民币对公二维码', value: 'rmb_public_qr', color: 'purple' },
  { label: '人民币对私二维码', value: 'rmb_private_qr', color: 'magenta' },
  { label: '印尼盾对公', value: 'idr_public', color: 'green' },
  { label: '印尼盾对私', value: 'idr_private', color: 'lime' },
  { label: '印尼盾二维码', value: 'idr_qr', color: 'orange' },
];

// ==================== 收款账户 ====================
const PaymentAccountTab: React.FC = () => {
  const actionRef = useRef<ActionType>();
  const [modalOpen, setModalOpen] = useState(false);
  const [currentRow, setCurrentRow] = useState<API.PaymentAccount | undefined>();
  const [qrUrl, setQrUrl] = useState<string>('');

  const columns: ProColumns<API.PaymentAccount>[] = [
    {
      title: '收款方式', dataIndex: 'type', width: 120,
      render: (_, record) => {
        const opt = typeOptions.find((o) => o.value === record.type);
        return <Tag color={opt?.color || 'default'}>{opt?.label || record.type}</Tag>;
      },
      valueEnum: Object.fromEntries(typeOptions.map((o) => [o.value, { text: o.label }])),
    },
    { title: '公司主体', dataIndex: 'company_name', ellipsis: true },
    { title: '开户行', dataIndex: 'bank_name', ellipsis: true },
    { title: '账户名称', dataIndex: 'account_name', ellipsis: true, search: false },
    { title: '账号', dataIndex: 'account_number', ellipsis: true, search: false },
    { title: '支行', dataIndex: 'branch', ellipsis: true, search: false },
    {
      title: '二维码', dataIndex: 'qr_code_url', width: 70, search: false,
      render: (_, record) => record.qr_code_url
        ? <img src={record.qr_code_url} alt="QR" style={{ width: 40, height: 40, objectFit: 'contain' }} />
        : '-',
    },
    {
      title: '状态', dataIndex: 'status', width: 80,
      render: (_, record) => (
        <Tag color={record.status === 'active' ? 'green' : 'red'}>
          {record.status === 'active' ? '启用' : '停用'}
        </Tag>
      ),
      valueEnum: { active: { text: '启用', status: 'Success' }, inactive: { text: '停用', status: 'Error' } },
    },
    { title: '备注', dataIndex: 'notes', ellipsis: true, search: false },
    {
      title: '操作', valueType: 'option', width: 120,
      render: (_, record) => [
        <a key="edit" onClick={() => { setCurrentRow(record); setQrUrl(record.qr_code_url || ''); setModalOpen(true); }}>编辑</a>,
        <Popconfirm key="del" title="确认删除该账户?" onConfirm={async () => {
          await deletePaymentAccount(record.id);
          message.success('已删除');
          actionRef.current?.reload();
        }}>
          <a style={{ color: 'red' }}>删除</a>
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
            新增账户
          </Button>,
        ]}
        pagination={false}
      />
      <ModalForm
        title={currentRow ? '编辑收款账户' : '新增收款账户'}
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
            message.error('请上传二维码图片');
            return false;
          }
          await savePaymentAccount({ ...values, id: currentRow?.id, qr_code_url: isQrType ? qrUrl : '' });
          message.success('保存成功');
          setModalOpen(false);
          actionRef.current?.reload();
          return true;
        }}
      >
        <ProFormSelect name="type" label="收款方式" rules={[{ required: true }]}
          options={typeOptions.map((o) => ({ label: o.label, value: o.value }))} />
        <ProFormSelect name="status" label="状态" initialValue="active"
          options={[{ label: '启用', value: 'active' }, { label: '停用', value: 'inactive' }]} />
        <ProFormText name="company_name" label="公司主体" rules={[{ required: true }]} />
        <ProFormDependency name={['type']}>
          {({ type }) => {
            const isQr = type?.includes('_qr');
            return (
              <>
                {!isQr && <ProFormText name="bank_name" label="开户行" rules={[{ required: true }]} />}
                <ProFormText name="account_name" label="账户名称" rules={[{ required: !isQr }]} />
                {!isQr && <ProFormText name="account_number" label="账号" rules={[{ required: true }]} />}
                {!isQr && <ProFormText name="branch" label="支行" />}
                {isQr && (
                  <div style={{ gridColumn: 'span 2', marginBottom: 24 }}>
                    <div style={{ marginBottom: 8, fontWeight: 500 }}>
                      <span style={{ color: '#ff4d4f', marginRight: 4 }}>*</span>二维码图片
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
                            message.success('二维码上传成功');
                          }
                        } else if (info.file.status === 'error') {
                          message.error('上传失败');
                        }
                      }}
                    >
                      {qrUrl ? (
                        <img src={qrUrl} alt="QR" style={{ width: '100%', height: '100%', objectFit: 'contain' }} />
                      ) : (
                        <div>
                          <UploadOutlined />
                          <div style={{ marginTop: 8 }}>上传二维码</div>
                        </div>
                      )}
                    </Upload>
                  </div>
                )}
              </>
            );
          }}
        </ProFormDependency>
        <ProFormTextArea colProps={{ span: 24 }} name="notes" label="备注" />
      </ModalForm>
    </>
  );
};

// ==================== 客户来源 ====================
const inputTypeLabels: Record<string, string> = {
  '': '无需额外输入',
  none: '无需额外输入',
  channel: '选择渠道',
  text: '手动填写',
};

const CustomerSourceTab: React.FC = () => {
  const actionRef = useRef<ActionType>();
  const [modalOpen, setModalOpen] = useState(false);
  const [currentRow, setCurrentRow] = useState<any>(undefined);

  const columns: ProColumns[] = [
    { title: '来源名称', dataIndex: 'name', search: false },
    { title: '编码', dataIndex: 'code', width: 120, search: false },
    {
      title: '附加输入', dataIndex: 'input_type', width: 120, search: false,
      render: (_, record) => {
        const label = inputTypeLabels[record.input_type || ''] || record.input_type;
        const color = record.input_type === 'channel' ? 'blue' : record.input_type === 'text' ? 'orange' : 'default';
        return <Tag color={color}>{label}</Tag>;
      },
    },
    { title: '排序', dataIndex: 'sort_order', width: 70, search: false },
    {
      title: '状态', dataIndex: 'status', width: 80, search: false,
      render: (_, record) => (
        <Tag color={record.status === 'active' ? 'green' : 'red'}>
          {record.status === 'active' ? '启用' : '停用'}
        </Tag>
      ),
    },
    {
      title: '操作', valueType: 'option', width: 120,
      render: (_, record) => [
        <a key="edit" onClick={() => { setCurrentRow(record); setModalOpen(true); }}>编辑</a>,
        <Popconfirm key="del" title="确认删除该来源?" onConfirm={async () => {
          await deleteCustomerSource(record.id);
          message.success('已删除');
          actionRef.current?.reload();
        }}>
          <a style={{ color: 'red' }}>删除</a>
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
            新增来源
          </Button>,
        ]}
        pagination={false}
      />
      <ModalForm
        title={currentRow ? '编辑客户来源' : '新增客户来源'}
        open={modalOpen}
        onOpenChange={(open) => { if (!open) setCurrentRow(undefined); setModalOpen(open); }}
        initialValues={currentRow ? { ...currentRow, input_type: currentRow.input_type || 'none' } : { status: 'active', sort_order: 0, input_type: 'none' }}
        modalProps={{ destroyOnClose: true, width: 520 }}
        grid={true}
        onFinish={async (values) => {
          await saveCustomerSource({ ...values, id: currentRow?.id });
          message.success('保存成功');
          setModalOpen(false);
          actionRef.current?.reload();
          return true;
        }}
      >
        <ProFormText name="name" label="来源名称" colProps={{ span: 12 }} rules={[{ required: true, message: '请输入来源名称' }]} placeholder="如: 官网" />
        <ProFormText name="code" label="编码" colProps={{ span: 12 }} placeholder="如: website" />
        <ProFormSelect name="input_type" label="附加输入类型" colProps={{ span: 12 }}
          options={[
            { label: '无需额外输入', value: 'none' },
            { label: '选择渠道（关联渠道管理）', value: 'channel' },
            { label: '手动填写', value: 'text' },
          ]}
          extra="渠道推荐→选择渠道，其他→手动填写"
        />
        <ProFormSelect name="status" label="状态" colProps={{ span: 6 }}
          options={[{ label: '启用', value: 'active' }, { label: '停用', value: 'inactive' }]} />
        <ProFormDigit name="sort_order" label="排序" colProps={{ span: 6 }} fieldProps={{ precision: 0 }} />
      </ModalForm>
    </>
  );
};

// ==================== 账户管理 ====================
const roleOptions = [
  { label: '管理员', value: 'admin', color: 'red' },
  { label: '销售经理', value: 'sales_manager', color: 'blue' },
  { label: '销售', value: 'sales', color: 'cyan' },
  { label: '中台负责人', value: 'dispatcher', color: 'purple' },
  { label: '签证组', value: 'visa_team', color: 'orange' },
  { label: '法务组', value: 'legal_team', color: 'geekblue' },
  { label: '财税组', value: 'tax_team', color: 'green' },
  { label: '内部财务组', value: 'finance_team', color: 'gold' },
];

const UserManagementTab: React.FC = () => {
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
        if (force) message.success(`已刷新，共 ${(res.data || []).length} 人`);
      } else {
        message.warning(res.errorMessage || '获取企微用户失败');
      }
    } catch (e: any) {
      message.warning(e?.message || '获取企微用户失败');
    } finally {
      setWecomLoading(false);
    }
  };

  const columns: ProColumns[] = [
    { title: '用户名', dataIndex: 'username', width: 120 },
    { title: '姓名', dataIndex: 'name', width: 100 },
    {
      title: '角色', dataIndex: 'role', width: 120,
      render: (_, record) => {
        const opt = roleOptions.find((o) => o.value === record.role);
        return <Tag color={opt?.color || 'default'}>{opt?.label || record.role}</Tag>;
      },
      valueEnum: Object.fromEntries(roleOptions.map((o) => [o.value, { text: o.label }])),
    },
    {
      title: '所属分组', dataIndex: 'team_name', width: 120, search: false,
      render: (_, record) => record.team_name
        ? <Tag icon={<TeamOutlined />} color="purple">{record.team_name}</Tag>
        : <span style={{ color: '#ccc' }}>-</span>,
    },
    { title: '邮箱', dataIndex: 'email', ellipsis: true, search: false },
    { title: '手机', dataIndex: 'phone', width: 130, search: false },
    {
      title: '状态', dataIndex: 'status', width: 80,
      render: (_, record) => (
        <Tag color={record.status === 'active' ? 'green' : 'red'}>
          {record.status === 'active' ? '启用' : '停用'}
        </Tag>
      ),
      valueEnum: { active: { text: '启用' }, inactive: { text: '停用' } },
    },
    { title: '创建时间', dataIndex: 'created_at', width: 170, search: false },
    {
      title: '操作', valueType: 'option', width: 180,
      render: (_, record) => [
        <a key="edit" onClick={() => { setCurrentRow(record); setModalOpen(true); }}>编辑</a>,
        <a key="pwd" onClick={() => { setPwdUserId(record.id); setPwdModalOpen(true); }}>重置密码</a>,
        <Popconfirm key="del" title="确认删除该用户?" onConfirm={async () => {
          const res = await deleteUser(record.id);
          if (res.success) { message.success('已删除'); actionRef.current?.reload(); }
          else { message.error(res.errorMessage || '删除失败'); }
        }}>
          <a style={{ color: 'red' }}>删除</a>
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
          <Button key="add" type="primary" icon={<PlusOutlined />}
            onClick={() => { setCurrentRow(undefined); setModalOpen(true); }}>
            新增用户
          </Button>,
        ]}
        pagination={false}
      />
      <ModalForm
        title={currentRow ? '编辑用户' : '新增用户'}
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
            message.success('保存成功');
            setModalOpen(false);
            actionRef.current?.reload();
            return true;
          } else {
            message.error(res.errorMessage || '保存失败');
            return false;
          }
        }}
      >
        <ProFormText name="username" label="用户名" rules={[{ required: true }]} placeholder="登录用户名" />
        <ProFormText name="name" label="姓名" rules={[{ required: true }]} placeholder="真实姓名" />
        {!currentRow && (
          <ProFormText.Password name="password" label="密码" rules={[{ required: true, min: 6, message: '密码至少6位' }]}
            placeholder="登录密码" />
        )}
        <ProFormSelect name="role" label="角色" rules={[{ required: true }]}
          options={roleOptions.map((o) => ({ label: o.label, value: o.value }))} />
        <ProFormSelect name="team_id" label="所属分组" placeholder="选择分组（可选）"
          options={[
            { label: '无分组', value: 0 },
            ...teams.filter((t: any) => t.status === 'active').map((t: any) => ({ label: t.name, value: t.id })),
          ]}
        />
        <ProFormText name="email" label="邮箱" placeholder="邮箱地址" />
        <ProFormText name="phone" label="手机" placeholder="手机号码" />
        <ProFormSelect
          name="wecom_userid"
          label="企微账号"
          placeholder={wecomLoading ? '加载中…' : '从企业微信通讯录中选择'}
          options={wecomUsers.map((u) => ({ label: `${u.name}（${u.userid}）`, value: u.userid }))}
          fieldProps={{
            showSearch: true,
            allowClear: true,
            loading: wecomLoading,
            optionFilterProp: 'label',
            notFoundContent: wecomLoading ? <Spin size="small" /> : '暂无数据，请先在"站内信"里配置企业微信并启用',
            dropdownRender: (menu: any) => (
              <>
                {menu}
                <Divider style={{ margin: '4px 0' }} />
                <div style={{ padding: '4px 8px', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <Typography.Text type="secondary" style={{ fontSize: 12 }}>
                    {wecomCachedAt ? `缓存于 ${new Date(wecomCachedAt * 1000).toLocaleString()}` : '尚未拉取'}
                  </Typography.Text>
                  <Button type="link" size="small" loading={wecomLoading}
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => loadWecomUsers(true)}>刷新</Button>
                </div>
              </>
            ),
          }}
          extra="从企业微信通讯录中选择该员工；未开启企微推送时此项可留空"
        />
        <ProFormSelect name="status" label="状态"
          options={[{ label: '启用', value: 'active' }, { label: '停用', value: 'inactive' }]} />
        <ProFormSelect name="lang" label="语言"
          options={[{ label: '中文', value: 'zh' }, { label: 'English', value: 'en' }, { label: 'Bahasa', value: 'id' }]} />
      </ModalForm>
      <ModalForm
        title="重置密码"
        open={pwdModalOpen}
        onOpenChange={(open) => { if (!open) setPwdUserId(0); setPwdModalOpen(open); }}
        modalProps={{ destroyOnClose: true, width: 400 }}
        onFinish={async (values) => {
          const res = await resetUserPassword({ id: pwdUserId, password: values.password });
          if (res.success) {
            message.success('密码已重置');
            setPwdModalOpen(false);
            return true;
          } else {
            message.error(res.errorMessage || '重置失败');
            return false;
          }
        }}
      >
        <ProFormText.Password name="password" label="新密码" rules={[{ required: true, min: 6, message: '密码至少6位' }]} placeholder="输入新密码" />
        <ProFormText.Password name="confirmPassword" label="确认密码"
          rules={[
            { required: true, message: '请确认密码' },
            ({ getFieldValue }) => ({
              validator(_, value) {
                if (!value || getFieldValue('password') === value) return Promise.resolve();
                return Promise.reject(new Error('两次密码输入不一致'));
              },
            }),
          ]}
          placeholder="再次输入新密码"
        />
      </ModalForm>
    </>
  );
};

// ==================== 销售分组 ====================
const SalesTeamTab: React.FC = () => {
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

  const columns: ProColumns[] = [
    { title: '分组名称', dataIndex: 'name', search: false, width: 150 },
    {
      title: '销售经理', dataIndex: 'manager_name', width: 130, search: false,
      render: (_, record) => record.manager_name
        ? <Tag icon={<CrownOutlined />} color="blue">{record.manager_name}</Tag>
        : <Tag color="default">未指定</Tag>,
    },
    {
      title: '客户群编号前缀', dataIndex: 'group_number_prefix', width: 130, search: false,
      render: (_, record) => record.group_number_prefix
        ? <Tag color="volcano">{record.group_number_prefix}xxx</Tag>
        : <span style={{ color: '#ccc' }}>未设置</span>,
    },
    {
      title: '组员', dataIndex: 'members', search: false,
      render: (_, record) => {
        const members = record.members || [];
        if (members.length === 0) return <span style={{ color: '#999' }}>暂无成员，请在账户管理中分配</span>;
        return (
          <Space size={4} wrap>
            {members.map((m: any) => (
              <Tooltip key={m.id} title={m.role === 'sales_manager' ? '销售经理' : '销售'}>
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
      title: '人数', dataIndex: 'member_count', width: 70, search: false,
      render: (_, record) => <Tag>{record.member_count || 0}人</Tag>,
    },
    {
      title: '状态', dataIndex: 'status', width: 80, search: false,
      render: (_, record) => (
        <Tag color={record.status === 'active' ? 'green' : 'red'}>
          {record.status === 'active' ? '启用' : '停用'}
        </Tag>
      ),
    },
    { title: '备注', dataIndex: 'notes', ellipsis: true, search: false },
    {
      title: '操作', valueType: 'option', width: 120,
      render: (_, record) => [
        <a key="edit" onClick={() => { setCurrentRow(record); setModalOpen(true); }}>编辑</a>,
        <Popconfirm key="del" title="删除分组后，组内成员将变为无分组状态" onConfirm={async () => {
          await deleteSalesTeam(record.id);
          message.success('已删除');
          actionRef.current?.reload();
        }}>
          <a style={{ color: 'red' }}>删除</a>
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
            新建分组
          </Button>,
        ]}
        pagination={false}
      />
      <ModalForm
        title={currentRow ? '编辑销售分组' : '新建销售分组'}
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
            message.success('保存成功');
            setModalOpen(false);
            actionRef.current?.reload();
            return true;
          } else {
            message.error(res.errorMessage || '保存失败');
            return false;
          }
        }}
      >
        <ProFormText name="name" label="分组名称" rules={[{ required: true, message: '请输入分组名称' }]} placeholder="如：华南销售组" />
        <ProFormSelect name="manager_id" label="销售经理" placeholder="选择销售经理"
          options={managerOptions} />
        <ProFormText name="group_number_prefix" label="客户群编号前缀" placeholder="如：200、301、50"
          extra="该组销售创建客户时，群编号以此开头，默认5位数，含4自动跳过"
          rules={[{ pattern: /^\d{1,4}$/, message: '请输入1-4位数字' }]}
        />
        <ProFormSelect name="status" label="状态"
          options={[{ label: '启用', value: 'active' }, { label: '停用', value: 'inactive' }]} />
        <ProFormTextArea colProps={{ span: 24 }} name="notes" label="备注" />
      </ModalForm>
    </>
  );
};

// ==================== 权限配置 ====================
const moduleList = [
  { key: 'dashboard', label: '仪表盘', icon: <DashboardOutlined /> },
  { key: 'customers', label: '客户管理', icon: <UserOutlined /> },
  { key: 'opportunities', label: '商机管理', icon: <FundOutlined /> },
  { key: 'dispatch', label: '中控管理', icon: <DeploymentUnitOutlined /> },
  { key: 'delivery_exec', label: '交付执行', icon: <SendOutlined /> },
  { key: 'pricing', label: '服务定价', icon: <DollarOutlined /> },
  { key: 'channels', label: '渠道管理', icon: <TeamOutlined /> },
  { key: 'finance', label: '财务管理', icon: <AccountBookOutlined /> },
  { key: 'vendors', label: '供应商管理', icon: <ShopOutlined /> },
  { key: 'settings', label: '系统设置', icon: <SettingOutlined /> },
];

const RolePermissionTab: React.FC = () => {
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
      message.error('加载权限配置失败');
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
      message.success(`${roleOptions.find((r) => r.value === role)?.label || role} 权限已更新`);
    } catch (e) {
      message.error('保存失败');
      loadPermissions(); // rollback
    }
    setSaving(null);
  };

  const columns = [
    {
      title: '角色',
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
      <div style={{ marginBottom: 16, padding: '12px 16px', background: '#f6f8fa', borderRadius: 8, border: '1px solid #e8e8e8' }}>
        <SafetyOutlined style={{ marginRight: 8, color: '#1890ff' }} />
        <span style={{ color: '#666' }}>配置每个角色可以访问哪些模块。管理员始终拥有全部权限，不可修改。修改后即时生效，用户需刷新页面。</span>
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

// ==================== 销售配置 ====================
const recycleDaysOptions = [
  { label: '1 天', value: '1' },
  { label: '3 天', value: '3' },
  { label: '5 天', value: '5' },
  { label: '1 周', value: '7' },
  { label: '2 周', value: '14' },
  { label: '3 周', value: '21' },
  { label: '1 个月', value: '30' },
  { label: '2 个月', value: '60' },
  { label: '3 个月', value: '90' },
];

const SalesConfigTab: React.FC = () => {
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [recycleEnabled, setRecycleEnabled] = useState(true);
  const [recycleDays, setRecycleDays] = useState('7');
  const [commissionRate, setCommissionRate] = useState('20');
  const [executorCommissionRate, setExecutorCommissionRate] = useState('5');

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
      }
    } catch (e: any) {
      message.error('加载配置失败: ' + (e?.message || '请确认服务器已更新'));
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
      ]);
      if (res.success) {
        message.success('保存成功');
      } else {
        message.error(res.errorMessage || '保存失败');
      }
    } catch (e: any) {
      message.error('保存失败: ' + (e?.message || '请检查服务器是否已更新'));
    }
    setSaving(false);
  };

  if (loading) return <Spin style={{ display: 'block', margin: '40px auto' }} />;

  return (
    <div style={{ maxWidth: 720 }}>
      <Card
        title={<><ClockCircleOutlined style={{ marginRight: 8 }} />商机自动流转回公海</>}
        size="small"
        style={{ marginBottom: 16 }}
      >
        <div style={{ padding: '8px 0', marginBottom: 16, color: '#666', fontSize: 13, lineHeight: 1.8 }}>
          <Text type="secondary">
            当销售认领或创建商机后，如果在设定时间内没有新增跟进记录，系统会自动将该商机退回公海。
            一旦商机状态变更为"交付中"、"待收尾款"或"已完结"，则不再触发自动流转。
            若商机从未登记过跟进记录，则按状态变更时间（status_changed_at）作为起算点。
          </Text>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', marginBottom: 20, gap: 12 }}>
          <Text strong>启用自动流转：</Text>
          <Switch
            checked={recycleEnabled}
            onChange={setRecycleEnabled}
            checkedChildren="开"
            unCheckedChildren="关"
          />
          {!recycleEnabled && (
            <Tag color="warning">关闭后商机将不再自动退回公海</Tag>
          )}
        </div>

        {recycleEnabled && (
          <div style={{ display: 'flex', alignItems: 'center', marginBottom: 20, gap: 12 }}>
            <Text strong>自动流转时间：</Text>
            <Select
              value={recycleDays}
              onChange={setRecycleDays}
              style={{ width: 180 }}
              options={recycleDaysOptions}
            />
            <Text type="secondary" style={{ fontSize: 12 }}>
              （商机超过此时间未新增跟进记录则自动退回公海）
            </Text>
          </div>
        )}

        <Divider style={{ margin: '16px 0' }} />

        <Button type="primary" onClick={handleSave} loading={saving}>
          保存配置
        </Button>
      </Card>

      <Card
        title={<><DollarOutlined style={{ marginRight: 8 }} />销售提成系数</>}
        size="small"
        style={{ marginBottom: 16 }}
      >
        <div style={{ padding: '8px 0', marginBottom: 16, color: '#666', fontSize: 13, lineHeight: 1.8 }}>
          <Text type="secondary">
            商机结清（所有收款已确认 + 所有交付任务完成 + 所有供应商成本已结算）时，
            系统会自动按 <Text strong>毛利 × 系数</Text> 锁定该商机的提成。毛利 = 实际收款 - 供应商成本 - 渠道分成。
          </Text>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginBottom: 12 }}>
          <Text strong style={{ width: 130, display: 'inline-block' }}>销售提成系数：</Text>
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
            商机毛利 × 该系数 = 销售本人提成
          </Text>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
          <Text strong style={{ width: 130, display: 'inline-block' }}>执行提成系数：</Text>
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
            商机毛利 × 该系数 → 均分给商机内所有任务的执行人
          </Text>
        </div>
        <div style={{ marginTop: 8, color: '#888', fontSize: 12 }}>
          变更仅影响新锁定的商机，已锁定快照不受影响。
        </div>
        <Divider style={{ margin: '16px 0' }} />
        <Button type="primary" onClick={handleSave} loading={saving}>
          保存配置
        </Button>
      </Card>
    </div>
  );
};

// ==================== 系统日志 ====================

const actionLabelMap: Record<string, { label: string; color: string }> = {
  '新建客户': { label: '新建客户', color: 'green' },
  '编辑客户': { label: '编辑客户', color: 'blue' },
  '删除客户': { label: '删除客户', color: 'red' },
  '新建线索': { label: '新建线索', color: 'green' },
  '编辑线索': { label: '编辑线索', color: 'blue' },
  '删除线索': { label: '删除线索', color: 'red' },
  '新建商机': { label: '新建商机', color: 'green' },
  '编辑商机': { label: '编辑商机', color: 'blue' },
  '新建用户': { label: '新建用户', color: 'green' },
  '编辑用户': { label: '编辑用户', color: 'blue' },
  '删除用户': { label: '删除用户', color: 'red' },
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

const targetTypeMap: Record<string, string> = {
  customer: '客户',
  lead: '线索',
  opportunity: '商机',
  user: '用户',
  team: '销售分组',
  role_permission: '角色权限',
  system_settings: '系统设置',
  followup: '跟进',
  source: '客户来源',
  channel: '渠道',
  delivery_task: '交付任务',
  payment_account: '收款账户',
  contract: '合同',
  product: '产品',
  category: '分类',
  system: '系统',
};

const LoginLogsSubTab: React.FC = () => {
  const actionRef = useRef<ActionType>();
  const columns: ProColumns[] = [
    { title: 'ID', dataIndex: 'id', width: 60, search: false },
    { title: '用户名', dataIndex: 'username', width: 120 },
    {
      title: '状态', dataIndex: 'status', width: 90,
      render: (_, record: any) => record.status === 'success'
        ? <Tag icon={<CheckCircleOutlined />} color="success">成功</Tag>
        : <Tag icon={<CloseCircleOutlined />} color="error">失败</Tag>,
      valueEnum: { success: { text: '成功' }, fail: { text: '失败' } },
    },
    { title: 'IP地址', dataIndex: 'ip', width: 140 },
    { title: '详情', dataIndex: 'detail', ellipsis: true, search: false },
    {
      title: '浏览器', dataIndex: 'user_agent', ellipsis: true, search: false, width: 200,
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
    { title: '时间', dataIndex: 'created_at', width: 170, valueType: 'dateTime', search: false },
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
  const actionRef = useRef<ActionType>();
  const columns: ProColumns[] = [
    { title: 'ID', dataIndex: 'id', width: 60, search: false },
    { title: '操作人', dataIndex: 'username', width: 100 },
    {
      title: '操作', dataIndex: 'action', width: 120,
      // 注意：URL 里已有 action=getOperationLogs，搜索字段改 key 避免撞名
      search: { transform: (value: any) => ({ action_like: value }) },
      render: (_, record: any) => {
        const info = actionLabelMap[record.action];
        if (info) return <Tag color={info.color}>{info.label}</Tag>;
        return <Tag color={getActionColor(record.action)}>{record.action}</Tag>;
      },
    },
    {
      title: '对象类型', dataIndex: 'target_type', width: 90, search: false,
      render: (_, record: any) => targetTypeMap[record.target_type] || record.target_type || '-',
    },
    { title: '对象ID', dataIndex: 'target_id', width: 70, search: false },
    { title: '详情', dataIndex: 'detail', ellipsis: true, search: false },
    { title: 'IP地址', dataIndex: 'ip', width: 140, search: false },
    { title: '时间', dataIndex: 'created_at', width: 170, valueType: 'dateTime', search: false },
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
      search={{ labelWidth: 100, defaultCollapsed: false }}
      request={async (params) => {
        const res = await getOperationLogs(params);
        return { data: res.data || [], total: res.total || 0, success: true };
      }}
      pagination={{ defaultPageSize: 20, showSizeChanger: true }}
    />
  );
};

const SystemLogsTab: React.FC = () => {
  return (
    <Tabs
      defaultActiveKey="login"
      type="line"
      size="small"
      items={[
        {
          key: 'login',
          label: <span><LoginOutlined style={{ marginRight: 4 }} />登录日志</span>,
          children: <LoginLogsSubTab />,
        },
        {
          key: 'operation',
          label: <span><FileTextOutlined style={{ marginRight: 4 }} />操作日志</span>,
          children: <OperationLogsSubTab />,
        },
      ]}
    />
  );
};

// ==================== 站内信设置 ====================
const NotificationConfigTab: React.FC = () => {
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);
  const [enabled, setEnabled] = useState(false);
  const [corpid, setCorpid] = useState('');
  const [agentid, setAgentid] = useState('');
  const [secret, setSecret] = useState('');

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
      }
    } catch (e: any) {
      message.error('加载配置失败: ' + (e?.message || ''));
    }
    setLoading(false);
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
      if (res.success) message.success('已保存');
      else message.error(res.errorMessage || '保存失败');
    } catch (e: any) {
      message.error('保存失败: ' + (e?.message || ''));
    }
    setSaving(false);
  };

  const handleTest = async () => {
    setTesting(true);
    try {
      const res: any = await testWecomSend();
      if (res.success) message.success(res.message || '已发送');
      else message.error(res.errorMessage || '测试失败');
    } catch (e: any) {
      message.error('测试失败: ' + (e?.message || ''));
    }
    setTesting(false);
  };

  if (loading) return <Spin style={{ display: 'block', margin: '40px auto' }} />;

  return (
    <div style={{ maxWidth: 760 }}>
      <Card
        title={<><BellOutlined style={{ marginRight: 8 }} />站内信</>}
        size="small"
        style={{ marginBottom: 16 }}
      >
        <Text type="secondary" style={{ lineHeight: 1.8 }}>
          系统会在关键事件发生时给相关人员发送站内信，显示在顶部铃铛图标里。已接入的触发点：
          <ul style={{ paddingLeft: 20, margin: '8px 0' }}>
            <li>交付组完成某个服务的交付任务 → 通知对应商机的销售负责人</li>
          </ul>
          更多触发点将陆续接入（如商机认领、付款到账等）。
        </Text>
      </Card>

      <Card
        title={<><WechatOutlined style={{ marginRight: 8, color: '#07c160' }} />企业微信推送（可选）</>}
        size="small"
      >
        <Text type="secondary" style={{ display: 'block', marginBottom: 16, lineHeight: 1.8 }}>
          开启后，每条站内信会同时推送到对应用户的企业微信。需要在企微管理后台创建一个「自建应用」，
          然后把下面三项凭证填入；同时在「账户管理」里给每个用户填写对应的企微 UserID。
          <br />
          凭证获取路径：企业微信管理后台 → 应用管理 → 自建 → 选择应用 → 查看 <Text code>AgentId</Text> 和 <Text code>Secret</Text>；
          企业 ID 在「我的企业 → 企业信息」页。
        </Text>

        <div style={{ display: 'flex', alignItems: 'center', marginBottom: 20, gap: 12 }}>
          <Text strong>启用企业微信推送：</Text>
          <Switch
            checked={enabled}
            onChange={setEnabled}
            checkedChildren="开"
            unCheckedChildren="关"
          />
          {!enabled && <Tag>关闭后仅显示站内信</Tag>}
        </div>

        <div style={{ marginBottom: 12 }}>
          <Text strong style={{ display: 'block', marginBottom: 4 }}>企业 ID (CorpID)</Text>
          <Input
            value={corpid}
            onChange={(e) => setCorpid(e.target.value)}
            placeholder="ww1234567890abcdef"
          />
        </div>

        <div style={{ marginBottom: 12 }}>
          <Text strong style={{ display: 'block', marginBottom: 4 }}>应用 AgentId</Text>
          <Input
            value={agentid}
            onChange={(e) => setAgentid(e.target.value)}
            placeholder="1000002"
          />
        </div>

        <div style={{ marginBottom: 20 }}>
          <Text strong style={{ display: 'block', marginBottom: 4 }}>应用 Secret</Text>
          <Input.Password
            value={secret}
            onChange={(e) => setSecret(e.target.value)}
            placeholder="自建应用 Secret"
            autoComplete="new-password"
          />
        </div>

        <Divider style={{ margin: '16px 0' }} />

        <Space>
          <Button type="primary" onClick={handleSave} loading={saving}>
            保存配置
          </Button>
          <Button
            icon={<ExperimentOutlined />}
            onClick={handleTest}
            loading={testing}
            disabled={!enabled}
          >
            发送测试消息给我
          </Button>
          <Text type="secondary" style={{ fontSize: 12 }}>
            测试会用你当前账号的企微 UserID 发送
          </Text>
        </Space>
      </Card>
    </div>
  );
};

// ==================== 主页面 ====================
const Settings: React.FC = () => {
  return (
    <Card bordered={false}>
      <Tabs
        defaultActiveKey="users"
        items={[
          { key: 'users', label: '账户管理', children: <UserManagementTab /> },
          { key: 'teams', label: '销售分组', children: <SalesTeamTab /> },
          { key: 'salesConfig', label: '销售配置', children: <SalesConfigTab /> },
          { key: 'notifications', label: '站内信', children: <NotificationConfigTab /> },
          { key: 'permissions', label: '权限配置', children: <RolePermissionTab /> },
          { key: 'payment', label: '收款账户', children: <PaymentAccountTab /> },
          { key: 'source', label: '客户来源', children: <CustomerSourceTab /> },
          { key: 'logs', label: '系统日志', children: <SystemLogsTab /> },
        ]}
      />
    </Card>
  );
};

export default Settings;
