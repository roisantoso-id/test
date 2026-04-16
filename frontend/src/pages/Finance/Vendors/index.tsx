import {
  getVendors,
  saveVendor,
  deleteVendor,
  getVendorProducts,
} from '@/services/api';
import type { ActionType, ProColumns } from '@ant-design/pro-components';
import { ProTable } from '@ant-design/pro-components';
import {
  Button,
  Drawer,
  Form,
  Input,
  Modal,
  Select,
  Space,
  Tag,
  Typography,
  message,
} from 'antd';
import React, { useRef, useState } from 'react';

const { Text } = Typography;

interface VendorRow {
  id: number;
  name: string;
  code: string;
  contact_person: string;
  phone: string;
  email: string;
  address: string;
  currency: string;
  settlement_bank_name: string;
  settlement_account_name: string;
  settlement_account_number: string;
  settlement_bank_branch: string;
  notes: string;
  status: string;
  product_count: number;
  created_at: string;
}

const currencyLabel = (c?: string) => {
  if (!c) return '-';
  if (c === 'CNY' || c === 'RMB') return '人民币 (CNY)';
  if (c === 'IDR') return '印尼盾 (IDR)';
  if (c === 'USD') return '美元 (USD)';
  return c;
};

const Vendors: React.FC = () => {
  const actionRef = useRef<ActionType>();
  const [editOpen, setEditOpen] = useState(false);
  const [editing, setEditing] = useState<Partial<VendorRow> | null>(null);
  const [form] = Form.useForm();

  const [detailOpen, setDetailOpen] = useState(false);
  const [detailVendor, setDetailVendor] = useState<VendorRow | null>(null);
  const [detailProducts, setDetailProducts] = useState<any[]>([]);
  const [detailLoading, setDetailLoading] = useState(false);

  const openCreate = () => {
    setEditing({});
    form.resetFields();
    form.setFieldsValue({ currency: 'IDR', status: 'active' });
    setEditOpen(true);
  };

  const openEdit = (row: VendorRow) => {
    setEditing(row);
    form.resetFields();
    form.setFieldsValue({ ...row });
    setEditOpen(true);
  };

  const handleSave = async () => {
    try {
      const v = await form.validateFields();
      const payload = { ...(editing?.id ? { id: editing.id } : {}), ...v };
      const res: any = await saveVendor(payload);
      if (res.success) {
        message.success('已保存');
        setEditOpen(false);
        actionRef.current?.reload();
      } else {
        message.error(res.errorMessage || '保存失败');
      }
    } catch {}
  };

  const handleDelete = (row: VendorRow) => {
    Modal.confirm({
      title: `删除供应商 ${row.name}？`,
      content:
        row.product_count > 0
          ? `该供应商已关联 ${row.product_count} 个服务，无法硬删除，将自动停用。`
          : '删除后不可恢复。',
      okText: '确认',
      okType: 'danger',
      onOk: async () => {
        const res: any = await deleteVendor(row.id);
        if (res.success) {
          message.success(res.message || '已删除');
          actionRef.current?.reload();
        } else {
          message.error(res.errorMessage || '删除失败');
        }
      },
    });
  };

  const openDetail = async (row: VendorRow) => {
    setDetailVendor(row);
    setDetailOpen(true);
    setDetailLoading(true);
    try {
      const res: any = await getVendorProducts(row.id);
      setDetailProducts(res.data || []);
    } catch {
      setDetailProducts([]);
    } finally {
      setDetailLoading(false);
    }
  };

  const columns: ProColumns<VendorRow>[] = [
    {
      title: '状态',
      dataIndex: 'status',
      width: 80,
      valueType: 'select',
      valueEnum: {
        active: { text: '启用', status: 'Success' },
        inactive: { text: '停用', status: 'Default' },
      },
      render: (_, r) =>
        r.status === 'active' ? (
          <Tag color="green">启用</Tag>
        ) : (
          <Tag>停用</Tag>
        ),
    },
    {
      title: '名称',
      dataIndex: 'name',
      width: 180,
      render: (_, r) => (
        <a onClick={() => openDetail(r)}>{r.name}</a>
      ),
    },
    { title: '编码', dataIndex: 'code', width: 120, search: false },
    { title: '联系人', dataIndex: 'contact_person', width: 100, search: false },
    { title: '电话', dataIndex: 'phone', width: 130, search: false },
    {
      title: '币种',
      dataIndex: 'currency',
      width: 110,
      search: false,
      render: (_, r) => currencyLabel(r.currency),
    },
    {
      title: '关联服务',
      dataIndex: 'product_count',
      width: 90,
      search: false,
      align: 'right',
      render: (_, r) =>
        r.product_count > 0 ? (
          <Tag color="blue">{r.product_count}</Tag>
        ) : (
          <Text type="secondary">0</Text>
        ),
    },
    {
      title: '结算账户',
      dataIndex: 'settlement_account_number',
      width: 200,
      search: false,
      ellipsis: true,
      render: (_, r) =>
        r.settlement_account_number ? (
          <Text style={{ fontSize: 12 }}>
            {r.settlement_bank_name} / {r.settlement_account_number}
          </Text>
        ) : (
          <Text type="secondary">未配置</Text>
        ),
    },
    {
      title: '关键词',
      dataIndex: 'keyword',
      hideInTable: true,
    },
    {
      title: '操作',
      valueType: 'option',
      width: 160,
      render: (_, r) => [
        <a key="detail" onClick={() => openDetail(r)}>
          详情
        </a>,
        <a key="edit" onClick={() => openEdit(r)}>
          编辑
        </a>,
        <a key="del" style={{ color: '#ff4d4f' }} onClick={() => handleDelete(r)}>
          删除
        </a>,
      ],
    },
  ];

  return (
    <>
      <ProTable<VendorRow>
        headerTitle="供应商"
        actionRef={actionRef}
        rowKey="id"
        columns={columns}
        search={{ labelWidth: 80 }}
        request={async (params) => {
          const p = params as any;
          const res: any = await getVendors({
            keyword: p.name || p.keyword,
            status: p.status,
          });
          return {
            data: res.data || [],
            total: (res.data || []).length,
            success: true,
          };
        }}
        pagination={{ pageSize: 20 }}
        toolBarRender={() => [
          <Button key="new" type="primary" onClick={openCreate}>
            新增供应商
          </Button>,
        ]}
      />

      <Modal
        title={editing?.id ? '编辑供应商' : '新增供应商'}
        open={editOpen}
        onCancel={() => setEditOpen(false)}
        onOk={handleSave}
        width={720}
        destroyOnClose
      >
        <Form form={form} layout="vertical">
          <Typography.Title level={5} style={{ marginTop: 0 }}>
            基础信息
          </Typography.Title>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
            <Form.Item
              name="name"
              label="名称"
              rules={[{ required: true, message: '请输入名称' }]}
            >
              <Input placeholder="供应商名称" />
            </Form.Item>
            <Form.Item name="code" label="编码">
              <Input placeholder="可选" />
            </Form.Item>
            <Form.Item name="contact_person" label="联系人">
              <Input />
            </Form.Item>
            <Form.Item name="phone" label="电话">
              <Input />
            </Form.Item>
            <Form.Item name="email" label="邮箱">
              <Input />
            </Form.Item>
            <Form.Item
              name="currency"
              label="结算币种"
              rules={[{ required: true, message: '请选择币种' }]}
              tooltip="一个供应商只使用一种币种结算"
            >
              <Select
                options={[
                  { value: 'IDR', label: '印尼盾 (IDR)' },
                  { value: 'CNY', label: '人民币 (CNY)' },
                  { value: 'USD', label: '美元 (USD)' },
                ]}
              />
            </Form.Item>
          </div>
          <Form.Item name="address" label="地址">
            <Input.TextArea rows={2} />
          </Form.Item>

          <Typography.Title level={5}>结算账户</Typography.Title>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
            <Form.Item name="settlement_bank_name" label="开户行">
              <Input />
            </Form.Item>
            <Form.Item name="settlement_bank_branch" label="支行">
              <Input />
            </Form.Item>
            <Form.Item name="settlement_account_name" label="账户名称">
              <Input />
            </Form.Item>
            <Form.Item name="settlement_account_number" label="账号">
              <Input />
            </Form.Item>
          </div>

          <Form.Item name="notes" label="备注">
            <Input.TextArea rows={2} />
          </Form.Item>
          <Form.Item name="status" label="状态" initialValue="active">
            <Select
              options={[
                { value: 'active', label: '启用' },
                { value: 'inactive', label: '停用' },
              ]}
            />
          </Form.Item>
        </Form>
      </Modal>

      <Drawer
        title={detailVendor ? `供应商 - ${detailVendor.name}` : '供应商详情'}
        open={detailOpen}
        onClose={() => setDetailOpen(false)}
        width={560}
      >
        {detailVendor && (
          <div style={{ marginBottom: 16 }}>
            <p>
              <strong>编码：</strong>
              {detailVendor.code || '-'}
            </p>
            <p>
              <strong>联系人：</strong>
              {detailVendor.contact_person || '-'} / {detailVendor.phone || '-'}
            </p>
            <p>
              <strong>币种：</strong>
              {currencyLabel(detailVendor.currency)}
            </p>
            <p>
              <strong>结算账户：</strong>
              {detailVendor.settlement_account_number ? (
                <span>
                  {detailVendor.settlement_bank_name}
                  {detailVendor.settlement_bank_branch
                    ? ` (${detailVendor.settlement_bank_branch})`
                    : ''}{' '}
                  / {detailVendor.settlement_account_name} /{' '}
                  {detailVendor.settlement_account_number}
                </span>
              ) : (
                <Text type="secondary">未配置</Text>
              )}
            </p>
            {detailVendor.notes ? (
              <p>
                <strong>备注：</strong>
                {detailVendor.notes}
              </p>
            ) : null}
          </div>
        )}
        <Typography.Title level={5}>覆盖的服务（共 {detailProducts.length}）</Typography.Title>
        {detailLoading ? (
          <Text type="secondary">加载中…</Text>
        ) : detailProducts.length === 0 ? (
          <Text type="secondary">暂未关联任何服务</Text>
        ) : (
          <div>
            {detailProducts.map((p: any) => (
              <div
                key={p.id}
                style={{
                  padding: '8px 0',
                  borderBottom: '1px solid #f0f0f0',
                  display: 'flex',
                  justifyContent: 'space-between',
                }}
              >
                <div>
                  <div style={{ fontWeight: 500 }}>{p.product_name}</div>
                  <div style={{ fontSize: 12, color: '#888' }}>
                    {p.product_code} · {p.category}
                    {p.subcategory ? ` / ${p.subcategory}` : ''}
                  </div>
                </div>
                <div style={{ textAlign: 'right' }}>
                  <div style={{ color: '#fa8c16', fontWeight: 500 }}>
                    默认成本：{Number(p.default_cost || 0).toLocaleString()}
                  </div>
                  {p.notes ? (
                    <div style={{ fontSize: 12, color: '#888' }}>{p.notes}</div>
                  ) : null}
                </div>
              </div>
            ))}
          </div>
        )}
        <div style={{ marginTop: 16 }}>
          <Space>
            <Button
              onClick={() => {
                setDetailOpen(false);
                if (detailVendor) openEdit(detailVendor);
              }}
            >
              编辑信息
            </Button>
          </Space>
        </div>
      </Drawer>
    </>
  );
};

export default Vendors;
