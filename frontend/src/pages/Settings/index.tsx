import {
  getPaymentAccounts, savePaymentAccount, deletePaymentAccount,
  getCustomerSources, saveCustomerSource, deleteCustomerSource,
  getChannels,
} from '@/services/api';
import type { ActionType, ProColumns } from '@ant-design/pro-components';
import { ProTable, ModalForm, ProFormText, ProFormSelect, ProFormTextArea, ProFormDigit, ProFormDependency } from '@ant-design/pro-components';
import { Button, message, Popconfirm, Tag, Card, Tabs, Upload } from 'antd';
import { PlusOutlined, UploadOutlined } from '@ant-design/icons';
import { API_BASE_URL } from '@/services/config';
import React, { useRef, useState } from 'react';

const typeOptions = [
  { label: '人民币对公', value: 'rmb_public', color: 'blue' },
  { label: '人民币对私', value: 'rmb_private', color: 'cyan' },
  { label: '人民币二维码', value: 'rmb_qr', color: 'purple' },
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
          const isQrType = values.type === 'rmb_qr' || values.type === 'idr_qr';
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
            const isQr = type === 'rmb_qr' || type === 'idr_qr';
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

// ==================== 主页面 ====================
const Settings: React.FC = () => {
  return (
    <Card bordered={false}>
      <Tabs
        defaultActiveKey="payment"
        items={[
          { key: 'payment', label: '收款账户', children: <PaymentAccountTab /> },
          { key: 'source', label: '客户来源', children: <CustomerSourceTab /> },
        ]}
      />
    </Card>
  );
};

export default Settings;
