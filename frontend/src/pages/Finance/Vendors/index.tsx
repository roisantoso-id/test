import {
  getVendors,
  saveVendor,
  deleteVendor,
  getVendorProducts,
} from '@/services/api';
import type { ActionType, ProColumns } from '@ant-design/pro-components';
import { ProTable } from '@ant-design/pro-components';
import { useIntl } from '@umijs/max';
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
  categories: string[];
  category_count: number;
  created_at: string;
}

// 分类值与 DB 中一致（固定中文），以下仅做展示翻译映射
const CATEGORY_VALUES = ['签证', '企业服务', '财税服务', '资质办理'];
const CATEGORY_I18N_KEY: Record<string, string> = {
  签证: 'common.category.visa',
  企业服务: 'common.category.enterprise',
  财税服务: 'common.category.tax',
  资质办理: 'common.category.qualification',
};

const Vendors: React.FC = () => {
  const intl = useIntl();
  const t = (id: string, values?: Record<string, any>) => intl.formatMessage({ id }, values);

  const currencyLabel = (c?: string) => {
    if (!c) return '-';
    if (c === 'CNY' || c === 'RMB') return t('common.currency.CNY');
    if (c === 'IDR') return t('common.currency.IDR');
    if (c === 'USD') return t('common.currency.USD');
    return c;
  };

  const categoryLabel = (v: string) => {
    const key = CATEGORY_I18N_KEY[v];
    return key ? t(key) : v;
  };

  const CATEGORY_OPTIONS = CATEGORY_VALUES.map((v) => ({ label: categoryLabel(v), value: v }));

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
    form.setFieldsValue({ currency: 'IDR', status: 'active', categories: [] });
    setEditOpen(true);
  };

  const openEdit = (row: VendorRow) => {
    setEditing(row);
    form.resetFields();
    form.setFieldsValue({ ...row, categories: row.categories || [] });
    setEditOpen(true);
  };

  const handleSave = async () => {
    try {
      const v = await form.validateFields();
      const payload = { ...(editing?.id ? { id: editing.id } : {}), ...v };
      const res: any = await saveVendor(payload);
      if (res.success) {
        message.success(t('pages.vendors.msg.saved'));
        setEditOpen(false);
        actionRef.current?.reload();
      } else {
        message.error(res.errorMessage || t('pages.vendors.msg.saveFailed'));
      }
    } catch {}
  };

  const handleDelete = (row: VendorRow) => {
    Modal.confirm({
      title: t('pages.vendors.delete.title', { name: row.name }),
      content:
        (row.category_count || 0) > 0
          ? t('pages.vendors.delete.contentWithCategories', { count: row.category_count })
          : t('pages.vendors.delete.contentDefault'),
      okText: t('pages.vendors.delete.ok'),
      okType: 'danger',
      onOk: async () => {
        const res: any = await deleteVendor(row.id);
        if (res.success) {
          message.success(res.message || t('pages.vendors.msg.deleted'));
          actionRef.current?.reload();
        } else {
          message.error(res.errorMessage || t('pages.vendors.msg.deleteFailed'));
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
      title: t('pages.vendors.col.status'),
      dataIndex: 'status',
      width: 80,
      valueType: 'select',
      valueEnum: {
        active: { text: t('pages.vendors.status.active'), status: 'Success' },
        inactive: { text: t('pages.vendors.status.inactive'), status: 'Default' },
      },
      render: (_, r) =>
        r.status === 'active' ? (
          <Tag color="green">{t('pages.vendors.status.active')}</Tag>
        ) : (
          <Tag>{t('pages.vendors.status.inactive')}</Tag>
        ),
    },
    {
      title: t('pages.vendors.col.name'),
      dataIndex: 'name',
      width: 180,
      render: (_, r) => (
        <a onClick={() => openDetail(r)}>{r.name}</a>
      ),
    },
    { title: t('pages.vendors.col.code'), dataIndex: 'code', width: 120, search: false },
    { title: t('pages.vendors.col.contactPerson'), dataIndex: 'contact_person', width: 100, search: false },
    { title: t('pages.vendors.col.phone'), dataIndex: 'phone', width: 130, search: false },
    {
      title: t('pages.vendors.col.currency'),
      dataIndex: 'currency',
      width: 110,
      search: false,
      render: (_, r) => currencyLabel(r.currency),
    },
    {
      title: t('pages.vendors.col.categories'),
      dataIndex: 'categories',
      width: 240,
      search: false,
      render: (_, r) =>
        r.categories && r.categories.length > 0 ? (
          <Space size={4} wrap>
            {r.categories.map((c) => (
              <Tag key={c} color="blue">
                {categoryLabel(c)}
              </Tag>
            ))}
          </Space>
        ) : (
          <Text type="secondary">{t('pages.vendors.cell.unset')}</Text>
        ),
    },
    {
      title: t('pages.vendors.col.settlementAccount'),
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
          <Text type="secondary">{t('pages.vendors.cell.unconfigured')}</Text>
        ),
    },
    {
      title: t('pages.vendors.col.keyword'),
      dataIndex: 'keyword',
      hideInTable: true,
    },
    {
      title: t('common.actions'),
      valueType: 'option',
      width: 160,
      render: (_, r) => [
        <a key="detail" onClick={() => openDetail(r)}>
          {t('pages.vendors.action.detail')}
        </a>,
        <a key="edit" onClick={() => openEdit(r)}>
          {t('pages.vendors.action.edit')}
        </a>,
        <a key="del" style={{ color: '#ff4d4f' }} onClick={() => handleDelete(r)}>
          {t('pages.vendors.action.delete')}
        </a>,
      ],
    },
  ];

  return (
    <>
      <ProTable<VendorRow>
        headerTitle={t('pages.vendors.headerTitle')}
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
            {t('pages.vendors.action.new')}
          </Button>,
        ]}
      />

      <Modal
        title={editing?.id ? t('pages.vendors.modal.editTitle') : t('pages.vendors.modal.createTitle')}
        open={editOpen}
        onCancel={() => setEditOpen(false)}
        onOk={handleSave}
        width={720}
        destroyOnClose
      >
        <Form form={form} layout="vertical">
          <Typography.Title level={5} style={{ marginTop: 0 }}>
            {t('pages.vendors.section.basicInfo')}
          </Typography.Title>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
            <Form.Item
              name="name"
              label={t('pages.vendors.field.name')}
              rules={[{ required: true, message: t('pages.vendors.field.nameRequired') }]}
            >
              <Input placeholder={t('pages.vendors.field.namePlaceholder')} />
            </Form.Item>
            <Form.Item name="code" label={t('pages.vendors.field.code')}>
              <Input placeholder={t('pages.vendors.field.codePlaceholder')} />
            </Form.Item>
            <Form.Item name="contact_person" label={t('pages.vendors.field.contactPerson')}>
              <Input />
            </Form.Item>
            <Form.Item name="phone" label={t('pages.vendors.field.phone')}>
              <Input />
            </Form.Item>
            <Form.Item name="email" label={t('pages.vendors.field.email')}>
              <Input />
            </Form.Item>
            <Form.Item
              name="currency"
              label={t('pages.vendors.field.currency')}
              rules={[{ required: true, message: t('pages.vendors.field.currencyRequired') }]}
              tooltip={t('pages.vendors.field.currencyTip')}
            >
              <Select
                options={[
                  { value: 'IDR', label: t('common.currency.IDR') },
                  { value: 'CNY', label: t('common.currency.CNY') },
                  { value: 'USD', label: t('common.currency.USD') },
                ]}
              />
            </Form.Item>
          </div>
          <Form.Item name="address" label={t('pages.vendors.field.address')}>
            <Input.TextArea rows={2} />
          </Form.Item>

          <Form.Item
            name="categories"
            label={t('pages.vendors.field.categories')}
            tooltip={t('pages.vendors.field.categoriesTip')}
          >
            <Select
              mode="multiple"
              placeholder={t('pages.vendors.field.categoriesPlaceholder')}
              options={CATEGORY_OPTIONS}
            />
          </Form.Item>

          <Typography.Title level={5}>{t('pages.vendors.section.settlement')}</Typography.Title>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
            <Form.Item name="settlement_bank_name" label={t('pages.vendors.field.bankName')}>
              <Input />
            </Form.Item>
            <Form.Item name="settlement_bank_branch" label={t('pages.vendors.field.bankBranch')}>
              <Input />
            </Form.Item>
            <Form.Item name="settlement_account_name" label={t('pages.vendors.field.accountName')}>
              <Input />
            </Form.Item>
            <Form.Item name="settlement_account_number" label={t('pages.vendors.field.accountNumber')}>
              <Input />
            </Form.Item>
          </div>

          <Form.Item name="notes" label={t('pages.vendors.field.notes')}>
            <Input.TextArea rows={2} />
          </Form.Item>
          <Form.Item name="status" label={t('pages.vendors.col.status')} initialValue="active">
            <Select
              options={[
                { value: 'active', label: t('pages.vendors.status.active') },
                { value: 'inactive', label: t('pages.vendors.status.inactive') },
              ]}
            />
          </Form.Item>
        </Form>
      </Modal>

      <Drawer
        title={
          detailVendor
            ? t('pages.vendors.drawer.title', { name: detailVendor.name })
            : t('pages.vendors.drawer.defaultTitle')
        }
        open={detailOpen}
        onClose={() => setDetailOpen(false)}
        width={560}
      >
        {detailVendor && (
          <div style={{ marginBottom: 16 }}>
            <p>
              <strong>{t('pages.vendors.drawer.code')}</strong>
              {detailVendor.code || '-'}
            </p>
            <p>
              <strong>{t('pages.vendors.drawer.contactPerson')}</strong>
              {detailVendor.contact_person || '-'} / {detailVendor.phone || '-'}
            </p>
            <p>
              <strong>{t('pages.vendors.drawer.currency')}</strong>
              {currencyLabel(detailVendor.currency)}
            </p>
            <p>
              <strong>{t('pages.vendors.drawer.categories')}</strong>
              {detailVendor.categories && detailVendor.categories.length > 0 ? (
                <Space size={4} wrap>
                  {detailVendor.categories.map((c) => (
                    <Tag key={c} color="blue">
                      {categoryLabel(c)}
                    </Tag>
                  ))}
                </Space>
              ) : (
                <Text type="secondary">{t('pages.vendors.cell.unset')}</Text>
              )}
            </p>
            <p>
              <strong>{t('pages.vendors.drawer.settlementAccount')}</strong>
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
                <Text type="secondary">{t('pages.vendors.cell.unconfigured')}</Text>
              )}
            </p>
            {detailVendor.notes ? (
              <p>
                <strong>{t('pages.vendors.drawer.notes')}</strong>
                {detailVendor.notes}
              </p>
            ) : null}
          </div>
        )}
        <Typography.Title level={5}>
          {t('pages.vendors.drawer.productsTitle', { count: detailProducts.length })}
        </Typography.Title>
        {detailLoading ? (
          <Text type="secondary">{t('pages.vendors.drawer.loading')}</Text>
        ) : detailProducts.length === 0 ? (
          <Text type="secondary">{t('pages.vendors.drawer.emptyProducts')}</Text>
        ) : (
          <div>
            {Object.entries(
              detailProducts.reduce((acc: Record<string, any[]>, p: any) => {
                const key = p.category || t('common.category.uncategorized');
                (acc[key] = acc[key] || []).push(p);
                return acc;
              }, {}),
            ).map(([cat, list]) => (
              <div key={cat} style={{ marginBottom: 12 }}>
                <div style={{ fontWeight: 500, marginBottom: 6 }}>
                  <Tag color="blue">{categoryLabel(cat)}</Tag>
                  <Text type="secondary" style={{ fontSize: 12 }}>
                    {t('pages.vendors.drawer.categoryCount', { count: (list as any[]).length })}
                  </Text>
                </div>
                {(list as any[]).map((p: any) => (
                  <div
                    key={p.product_id}
                    style={{
                      padding: '6px 0',
                      borderBottom: '1px solid #f0f0f0',
                      display: 'flex',
                      justifyContent: 'space-between',
                    }}
                  >
                    <div>
                      <div style={{ fontSize: 13 }}>{p.product_name}</div>
                      <div style={{ fontSize: 11, color: '#888' }}>
                        {p.product_code}
                        {p.subcategory ? ` · ${p.subcategory}` : ''}
                      </div>
                    </div>
                    <div style={{ color: '#fa8c16', fontWeight: 500, fontSize: 12 }}>
                      {t('pages.vendors.drawer.referenceCost')}
                      {Number(p.default_cost || 0).toLocaleString()}
                    </div>
                  </div>
                ))}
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
              {t('pages.vendors.action.editInfo')}
            </Button>
          </Space>
        </div>
      </Drawer>
    </>
  );
};

export default Vendors;
