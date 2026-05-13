import { getCustomers, saveCustomer, deleteCustomer, saveOpportunity, getCustomerSources, getChannels, backfillGroupIds, getUsers, saveCustomerVisit, getCustomerVisits } from '@/services/api';
import type { ActionType, ProColumns } from '@ant-design/pro-components';
import { ProTable, ModalForm, ProFormText, ProFormSelect, ProFormTextArea, ProFormDependency, ProFormDateTimePicker } from '@ant-design/pro-components';
import { useIntl, useModel, history } from '@umijs/max';
import { Button, message, Modal, Popconfirm, Select, Space, Tooltip, Drawer, List, Tag, Empty, Typography } from 'antd';
import { PlusOutlined, ToolOutlined } from '@ant-design/icons';
import React, { useRef, useState, useEffect } from 'react';

// 工业/等级等 value 在 DB 中保留原始中文，UI label 通过 intl 翻译
const INDUSTRY_VALUES = [
  '跨境电商', '国内电商', '物流/货代', '外贸/进出口', '生产制造', '零售批发',
  'IT/科技', '金融投资', '房地产', '咨询服务', '教育培训', '医疗健康',
  '餐饮食品', '旅游酒店', '媒体/广告', '建筑工程', '其他',
];

const INDUSTRY_I18N_KEY: Record<string, string> = {
  '跨境电商': 'pages.customers.industry.crossBorder',
  '国内电商': 'pages.customers.industry.domesticEcommerce',
  '物流/货代': 'pages.customers.industry.logistics',
  '外贸/进出口': 'pages.customers.industry.trade',
  '生产制造': 'pages.customers.industry.manufacturing',
  '零售批发': 'pages.customers.industry.retail',
  'IT/科技': 'pages.customers.industry.tech',
  '金融投资': 'pages.customers.industry.finance',
  '房地产': 'pages.customers.industry.realEstate',
  '咨询服务': 'pages.customers.industry.consulting',
  '教育培训': 'pages.customers.industry.education',
  '医疗健康': 'pages.customers.industry.healthcare',
  '餐饮食品': 'pages.customers.industry.foodBeverage',
  '旅游酒店': 'pages.customers.industry.tourism',
  '媒体/广告': 'pages.customers.industry.media',
  '建筑工程': 'pages.customers.industry.construction',
  '其他': 'pages.customers.industry.other',
};

const LEVEL_VALUES = ['L2', 'L3', 'L4', 'L5', 'L6'];

const Customers: React.FC = () => {
  const intl = useIntl();
  const t = (id: string, values?: Record<string, any>) => intl.formatMessage({ id }, values);
  const { initialState } = useModel('@@initialState');
  const isAdmin = initialState?.currentUser?.role === 'admin';

  const industryOptions = INDUSTRY_VALUES.map((v) => ({
    value: v,
    label: INDUSTRY_I18N_KEY[v] ? t(INDUSTRY_I18N_KEY[v]) : v,
  }));
  const levelOptions = LEVEL_VALUES.map((v) => ({
    value: v,
    label: t(`pages.customers.level.${v}`),
  }));

  const actionRef = useRef<ActionType>();
  const [modalOpen, setModalOpen] = useState(false);
  const [currentRow, setCurrentRow] = useState<API.Customer | undefined>();
  const [oppModalOpen, setOppModalOpen] = useState(false);
  const [oppCustomer, setOppCustomer] = useState<API.Customer | undefined>();
  const [visitModalOpen, setVisitModalOpen] = useState(false);
  const [visitCustomer, setVisitCustomer] = useState<API.Customer | undefined>();
  const [visitListCustomer, setVisitListCustomer] = useState<API.Customer | undefined>();
  const [visitListLoading, setVisitListLoading] = useState(false);
  const [visitListData, setVisitListData] = useState<any[]>([]);
  const openVisitList = async (record: API.Customer) => {
    setVisitListCustomer(record);
    setVisitListLoading(true);
    try {
      const res: any = await getCustomerVisits({ customer_id: record.id, pageSize: 100 });
      setVisitListData(res?.data || []);
    } catch { setVisitListData([]); }
    finally { setVisitListLoading(false); }
  };
  const [customerSources, setCustomerSources] = useState<any[]>([]);
  const [channels, setChannels] = useState<any[]>([]);
  const [userOptions, setUserOptions] = useState<{ label: string; value: number }[]>([]);
  // 客户联想搜索（公司名称列顶部搜索用）：label 已把 [群编号] 显示名 + 全称/简称/分组拼好
  const [customerLookup, setCustomerLookup] = useState<{ label: string; value: number }[]>([]);

  useEffect(() => {
    getCustomerSources().then((res) => setCustomerSources((res.data || []).filter((s: any) => s.status === 'active')));
    getChannels({ pageSize: 999, status: 'active' }).then((res) => setChannels(res.data || []));
    getUsers({ pageSize: 999 }).then((res: any) => {
      const opts = (res?.data || []).map((u: any) => ({ label: u.name || u.username, value: u.id }));
      setUserOptions(opts);
    }).catch(() => setUserOptions([]));
    getCustomers({ pageSize: 2000 }).then((res: any) => {
      const opts = (res?.data || []).map((c: any) => {
        const gid = c.group_id ? `[${c.group_id}] ` : '';
        const short = c.short_name || '';
        const name = c.name || '';
        const group = c.group_name || '';
        const display = group || short || name;
        const aliases = [short, name, group].filter((x) => x && x !== display).join(' ');
        return {
          label: `${gid}${display}${aliases ? ' ' + aliases : ''}`,
          value: c.id,
        };
      });
      setCustomerLookup(opts);
    }).catch(() => setCustomerLookup([]));
  }, []);

  // 所有非固定操作列统一单行展示（不折行），溢出由 ellipsis 截断
  const nowrapCell = () => ({ style: { whiteSpace: 'nowrap' as const } });

  const columns: ProColumns<API.Customer>[] = [
    {
      title: t('pages.customers.col.groupName'),
      dataIndex: 'group_name',
      width: 220,
      fixed: 'left',
      ellipsis: { showTitle: true },
      search: false,
      onCell: nowrapCell,
      render: (_, record) => (
        <Tooltip title={record.group_name} placement="topLeft">
          <span
            style={{ color: '#1677ff', fontWeight: 'bold', cursor: 'pointer', whiteSpace: 'nowrap' }}
            onClick={() => {
              navigator.clipboard.writeText(record.group_name || '');
              message.success(t('pages.customers.msg.copied'));
            }}
          >
            {record.group_name}
          </span>
        </Tooltip>
      ),
    },
    {
      title: t('pages.customers.col.shortName'),
      dataIndex: 'short_name',
      width: 120,
      ellipsis: true,
      search: false,
      onCell: nowrapCell,
    },
    {
      title: t('pages.customers.col.companyName'),
      // 顶部搜索按 id 精确过滤；列表内仍按 name 渲染
      dataIndex: 'id',
      width: 170,
      ellipsis: { showTitle: true },
      onCell: nowrapCell,
      // 联想搜索：按 群编号 / 简称 / 全称 / 分组 任一片段匹配（label 已把别名空格拼一起）
      renderFormItem: () => (
        <Select
          showSearch
          allowClear
          placeholder={t('pages.customers.col.companyName')}
          optionFilterProp="label"
          filterOption={(input, option: any) => {
            const kw = (input || '').toLowerCase().trim();
            if (!kw) return true;
            return String(option?.label || '').toLowerCase().includes(kw);
          }}
          // popupMatchSelectWidth 关掉让长群名能完整显示
          popupMatchSelectWidth={false as any}
          options={customerLookup}
          loading={customerLookup.length === 0}
        />
      ),
      render: (_, r: any) => (
        <Tooltip title={r.name} placement="topLeft">
          <span style={{ whiteSpace: 'nowrap' }}>{r.name}</span>
        </Tooltip>
      ),
    },
    { title: t('customers.wechat'), dataIndex: 'wechat', search: false, hideInTable: true },
    { title: 'Email', dataIndex: 'email', search: false, hideInTable: true },
    {
      title: t('pages.customers.col.industry'),
      dataIndex: 'industry',
      width: 140,
      ellipsis: true,
      onCell: nowrapCell,
      valueEnum: Object.fromEntries(industryOptions.map((o) => [o.value, { text: o.label }])),
    },
    {
      title: t('pages.customers.col.level'),
      dataIndex: 'level',
      width: 140,
      ellipsis: { showTitle: true },
      onCell: nowrapCell,
      valueEnum: Object.fromEntries(levelOptions.map((o) => [o.value, { text: o.label }])),
    },
    {
      title: t('pages.customers.col.source'),
      dataIndex: 'source',
      width: 130,
      ellipsis: { showTitle: true },
      search: false,
      onCell: nowrapCell,
      render: (_, record) => {
        const src = customerSources.find((s) => s.code === record.source);
        if (!src) return record.source || '-';
        let detail = '';
        if (src.input_type === 'channel' && record.source_detail) {
          const ch = channels.find((c) => String(c.id) === String(record.source_detail));
          detail = ch ? ` (${ch.name})` : ` (${record.source_detail})`;
        } else if (src.input_type === 'text' && record.source_detail) {
          detail = ` (${record.source_detail})`;
        }
        const text = `${src.name}${detail}`;
        return (
          <Tooltip title={text} placement="topLeft">
            <span style={{ whiteSpace: 'nowrap' }}>{text}</span>
          </Tooltip>
        );
      },
    },
    {
      title: '商机',
      dataIndex: 'opp_count',
      width: 80,
      search: false,
      onCell: nowrapCell,
      render: (_, r: any) => {
        const total = Number(r.opp_count || 0);
        if (total === 0) return <span style={{ color: '#ccc' }}>-</span>;
        const dev = Number(r.opp_developing || 0);
        const signed = Number(r.opp_signed || 0);
        const del = Number(r.opp_delivering || 0);
        const pp = Number(r.opp_pending_payment || 0);
        const done = Number(r.opp_completed || 0);
        const content = (
          <div style={{ minWidth: 160, fontSize: 13, lineHeight: 2 }}>
            <div><Tag color="blue">开发中</Tag> {dev}</div>
            <div><Tag color="cyan">已签约</Tag> {signed}</div>
            <div><Tag color="warning">交付中</Tag> {del}</div>
            <div><Tag color="orange">待回款</Tag> {pp}</div>
            <div><Tag color="success">已完成</Tag> {done}</div>
          </div>
        );
        return (
          <Tooltip title={content} placement="left" color="#fff" overlayInnerStyle={{ color: '#333' }}>
            <a onClick={() => history.push(`/opportunities?customerId=${r.id}`)}>{total}</a>
          </Tooltip>
        );
      },
    },
    {
      title: t('pages.customers.col.contactPerson'),
      dataIndex: 'contact_person',
      width: 110,
      ellipsis: true,
      search: false,
      onCell: nowrapCell,
    },
    { title: t('pages.customers.col.phone'), dataIndex: 'phone', search: false, hideInTable: true },
    {
      title: t('pages.customers.col.createdBy'),
      dataIndex: 'created_by', // 顶部搜索按 user_id 提交后端做精确过滤
      width: 100,
      onCell: nowrapCell,
      renderFormItem: () => (
        <Select
          showSearch
          allowClear
          placeholder={t('pages.customers.col.createdBy')}
          optionFilterProp="label"
          filterOption={(input, option: any) => {
            const kw = (input || '').toLowerCase().trim();
            if (!kw) return true;
            return String(option?.label || '').toLowerCase().includes(kw);
          }}
          options={userOptions}
          loading={userOptions.length === 0}
        />
      ),
      render: (_, r: any) =>
        r.created_by_name ? <span>{r.created_by_name}</span> : <span style={{ color: '#ccc' }}>-</span>,
    },
    {
      title: t('pages.customers.col.createdAt'),
      dataIndex: 'created_at',
      width: 170,
      valueType: 'dateTime',
      search: false,
      onCell: nowrapCell,
    },
    {
      title: t('pages.customers.col.lastVisit'),
      dataIndex: 'last_visit_at',
      width: 240,
      search: false,
      onCell: nowrapCell,
      render: (_, r: any) => {
        if (!r.last_visit_at) return <span style={{ color: '#ccc' }}>—</span>;
        const snippet = String(r.last_visit_content || '').replace(/\s+/g, ' ').slice(0, 30);
        return (
          <Tooltip title={r.last_visit_content} placement="topLeft">
            <div style={{ fontSize: 12, lineHeight: 1.4 }}>
              <div>{r.last_visit_at}{r.last_visit_channel ? ` · ${r.last_visit_channel}` : ''}</div>
              {snippet ? <div style={{ color: '#888' }}>{snippet}{String(r.last_visit_content || '').length > 30 ? '…' : ''}</div> : null}
            </div>
          </Tooltip>
        );
      },
    },
    {
      title: t('common.actions'),
      valueType: 'option',
      width: 300,
      fixed: 'right',
      onCell: nowrapCell,
      render: (_, record) => (
        <Space size={10} style={{ whiteSpace: 'nowrap', flexWrap: 'nowrap' }}>
          <a onClick={() => { setOppCustomer(record); setOppModalOpen(true); }}>
            {t('pages.customers.action.newOpportunity')}
          </a>
          <a onClick={() => { setVisitCustomer(record); setVisitModalOpen(true); }}>
            回访
          </a>
          <a onClick={() => openVisitList(record)}>
            记录{((record as any).visit_count ?? 0) > 0 ? ` (${(record as any).visit_count})` : ''}
          </a>
          <a onClick={() => { setCurrentRow(record); setModalOpen(true); }}>
            {t('common.edit')}
          </a>
          {isAdmin && (
            <Popconfirm
              title={t('common.confirmDelete')}
              onConfirm={async () => {
                await deleteCustomer(record.id);
                message.success(t('common.deleteSuccess'));
                actionRef.current?.reload();
              }}
            >
              <a style={{ color: '#ff4d4f' }}>{t('common.delete')}</a>
            </Popconfirm>
          )}
        </Space>
      ),
    },
  ];

  return (
    <>
      <ProTable<API.Customer>
        headerTitle={t('menu.customers')}
        actionRef={actionRef}
        rowKey="id"
        columns={columns}
        scroll={{ x: 1850, y: 'calc(100vh - 320px)' }}
        request={async (params) => {
          const res = await getCustomers(params);
          return { data: res.data, total: res.total, success: res.success };
        }}
        toolBarRender={() => [
          <Tooltip key="backfill" title={t('pages.customers.action.backfillTip')}>
            <Button
              icon={<ToolOutlined />}
              onClick={async () => {
                const res = await backfillGroupIds();
                if (res.success) {
                  if (res.updated > 0) {
                    message.success(t('pages.customers.msg.backfillDone', { count: res.updated }));
                    actionRef.current?.reload();
                  } else {
                    message.info(t('pages.customers.msg.backfillAllHaveIds'));
                  }
                } else {
                  message.error(res.errorMessage || t('pages.customers.msg.operationFailed'));
                }
              }}
            >
              {t('pages.customers.action.backfillGroupIds')}
            </Button>
          </Tooltip>,
          <Button
            key="add"
            type="primary"
            icon={<PlusOutlined />}
            onClick={() => { setCurrentRow(undefined); setModalOpen(true); }}
          >
            {t('common.add')}
          </Button>,
        ]}
      />
      <ModalForm
        title={currentRow ? t('common.edit') : t('common.add')}
        open={modalOpen}
        onOpenChange={setModalOpen}
        initialValues={currentRow}
        modalProps={{ destroyOnClose: true, width: 700, styles: { body: { paddingTop: 24 } } }}
        grid={true}
        rowProps={{ gutter: [24, 16] }}
        colProps={{ span: 12 }}
        onFinish={async (values) => {
          try {
            await saveCustomer({ ...values, id: currentRow?.id });
          } catch (e: any) {
            const body = e?.response?.data || e?.data || {};
            if (body.errorCode === 'duplicate_group_id') {
              const ex = body.existing || {};
              Modal.error({
                title: '群编号冲突',
                content: (
                  <div style={{ lineHeight: 1.8 }}>
                    <div>该群编号已被以下客户占用：</div>
                    <div style={{ marginTop: 6 }}>
                      <strong>客户名：</strong>{ex.name || '-'}
                    </div>
                    {ex.group_name ? <div><strong>完整群名：</strong>{ex.group_name}</div> : null}
                    <div style={{ color: '#888', fontSize: 12, marginTop: 8 }}>
                      请更换一个未被占用的编号后再保存
                    </div>
                  </div>
                ),
                okText: '知道了',
              });
              return false;
            }
            if (body.errorCode === 'invalid_group_id') {
              message.error(body.errorMessage || '群编号格式不合法');
              return false;
            }
            if (body.errorCode === 'duplicate_customer') {
              const ex = body.existing || {};
              Modal.error({
                title: t('pages.customers.dup.title'),
                content: (
                  <div style={{ lineHeight: 1.8 }}>
                    <div>
                      <strong>{t('pages.customers.dup.companyLabel')}</strong>
                      {ex.name || values.name}
                    </div>
                    {ex.group_name ? (
                      <div>
                        <strong>{t('pages.customers.dup.groupLabel')}</strong>
                        {ex.group_name}
                      </div>
                    ) : null}
                    {ex.contact_person ? (
                      <div>
                        <strong>{t('pages.customers.dup.contactLabel')}</strong>
                        {ex.contact_person}
                        {ex.phone ? ` / ${ex.phone}` : ''}
                      </div>
                    ) : null}
                    <div style={{ color: '#888', fontSize: 12, marginTop: 8 }}>
                      {t('pages.customers.dup.hint')}
                    </div>
                  </div>
                ),
                okText: t('pages.customers.dup.ok'),
              });
              return false;
            }
            message.error(body.errorMessage || e?.message || t('pages.customers.dup.saveFailed'));
            return false;
          }
          message.success(t('common.saveSuccess'));
          setModalOpen(false);
          actionRef.current?.reload();
          return true;
        }}
      >
        <ProFormText name="short_name" label={t('customers.shortName')} rules={[{ required: true }]} />
        <ProFormText name="name" label={t('customers.companyName')} rules={[{ required: true }]} />
        {currentRow ? (
          <ProFormText
            name="group_id"
            label="群编号"
            tooltip="纯数字，不能含 4（历史遗留已含 4 的老客户保留可编辑）"
            rules={[
              { pattern: /^\d+$/, message: '群编号必须是纯数字' },
              {
                validator: (_, v) => {
                  if (!v) return Promise.resolve();
                  const original = String((currentRow as any)?.group_id ?? '');
                  // 老客户原本就含 4 → 放行，不阻止编辑保存
                  if (original.includes('4')) return Promise.resolve();
                  if (String(v).includes('4')) return Promise.reject('群编号不能包含数字 4');
                  return Promise.resolve();
                },
              },
            ]}
          />
        ) : null}
        <ProFormText name="contact_person" label={t('leads.contact')} />
        <ProFormText name="phone" label={t('leads.phone')} />
        <ProFormText name="wechat" label={t('pages.customers.form.wechat')} />
        <ProFormText name="email" label={t('pages.customers.form.email')} />
        <ProFormSelect name="industry" label={t('customers.industry')} options={industryOptions} />
        <ProFormSelect name="level" label={t('customers.level')} options={levelOptions} />
        <ProFormSelect
          name="source"
          label={t('pages.customers.form.sourceLabel')}
          options={customerSources.map((s) => ({ label: s.name, value: s.code }))}
        />
        <ProFormDependency name={['source']}>
          {({ source }) => {
            const src = customerSources.find((s) => s.code === source);
            if (!src) return null;
            if (src.input_type === 'channel') {
              return (
                <ProFormSelect
                  name="source_detail"
                  label={t('pages.customers.form.channelLabel')}
                  options={channels.map((c) => ({ label: c.name, value: String(c.id) }))}
                  rules={[{ required: true, message: t('pages.customers.form.channelRequired') }]}
                />
              );
            }
            if (src.input_type === 'text') {
              return (
                <ProFormText
                  name="source_detail"
                  label={t('pages.customers.form.sourceDetailLabel')}
                  placeholder={t('pages.customers.form.sourceDetailPlaceholder')}
                />
              );
            }
            return null;
          }}
        </ProFormDependency>
        <ProFormTextArea colProps={{ span: 24 }} name="notes" label={t('common.notes')} />
      </ModalForm>
      <ModalForm
        title={t('pages.customers.modal.newOpportunityTitle')}
        open={oppModalOpen}
        onOpenChange={setOppModalOpen}
        initialValues={oppCustomer ? {
          customer_id: oppCustomer.id,
          customer_name: oppCustomer.group_name || oppCustomer.short_name || oppCustomer.name,
          contact_person: oppCustomer.contact_person,
          phone: oppCustomer.phone,
        } : undefined}
        modalProps={{ destroyOnClose: true, width: 700, styles: { body: { paddingTop: 24 } } }}
        grid={true}
        rowProps={{ gutter: [24, 16] }}
        colProps={{ span: 12 }}
        onFinish={async (values) => {
          await saveOpportunity({ ...values, customer_id: oppCustomer?.id });
          message.success(t('common.saveSuccess'));
          setOppModalOpen(false);
          return true;
        }}
      >
        <ProFormText name="name" label={t('pages.customers.form.oppName')} rules={[{ required: true }]} />
        <ProFormText name="customer_name" label={t('contracts.customer')} disabled />
        <ProFormText name="contact_person" label={t('pages.customers.form.contactPerson')} />
        <ProFormTextArea colProps={{ span: 24 }} name="requirement" label={t('pages.customers.form.requirement')} />
      </ModalForm>

      <ModalForm
        title={`回访 - ${visitCustomer?.short_name || visitCustomer?.name || ''}`}
        open={visitModalOpen}
        onOpenChange={(v) => { setVisitModalOpen(v); if (!v) setVisitCustomer(undefined); }}
        modalProps={{ destroyOnClose: true, width: 600, zIndex: 9999 }}
        initialValues={{ visit_at: new Date().toISOString() }}
        onFinish={async (values) => {
          if (!visitCustomer?.id) return false;
          const res: any = await saveCustomerVisit({
            customer_id: visitCustomer.id,
            visit_at: values.visit_at,
            channel: values.channel || '',
            content: values.content,
            next_follow_up_at: values.next_follow_up_at || '',
          });
          if (res?.success) {
            message.success('回访已记录');
            setVisitModalOpen(false);
            setVisitCustomer(undefined);
            return true;
          }
          message.error(res?.errorMessage || '保存失败');
          return false;
        }}
      >
        <ProFormDateTimePicker
          name="visit_at"
          label="回访时间"
          rules={[{ required: true, message: '请选择回访时间' }]}
          fieldProps={{ style: { width: '100%' } }}
        />
        <ProFormSelect
          name="channel"
          label="回访渠道"
          options={[
            { label: '电话', value: '电话' },
            { label: '微信', value: '微信' },
            { label: '现场拜访', value: '现场拜访' },
            { label: '邮件', value: '邮件' },
            { label: '其他', value: '其他' },
          ]}
          placeholder="例：电话 / 微信"
        />
        <ProFormTextArea
          name="content"
          label="回访内容"
          rules={[{ required: true, message: '请填写回访内容' }]}
          fieldProps={{ rows: 5, placeholder: '客户当前状态、关心的问题、谈了什么、下一步行动等' }}
        />
        <ProFormDateTimePicker
          name="next_follow_up_at"
          label="下次跟进时间（可选）"
          fieldProps={{ style: { width: '100%' } }}
        />
      </ModalForm>

      <Drawer
        title={`回访记录 - ${visitListCustomer?.short_name || visitListCustomer?.name || ''}`}
        open={!!visitListCustomer}
        onClose={() => { setVisitListCustomer(undefined); setVisitListData([]); }}
        width={640}
        zIndex={1100}
        extra={
          visitListCustomer ? (
            <Button type="primary" onClick={() => { setVisitCustomer(visitListCustomer); setVisitModalOpen(true); }}>
              新增回访
            </Button>
          ) : null
        }
      >
        {visitListLoading ? (
          <div style={{ textAlign: 'center', padding: 40 }}>加载中…</div>
        ) : visitListData.length === 0 ? (
          <Empty description="暂无回访记录" />
        ) : (
          <List
            dataSource={visitListData}
            renderItem={(r: any) => (
              <List.Item key={r.id} style={{ flexDirection: 'column', alignItems: 'stretch' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 4 }}>
                  <Space>
                    {r.channel ? <Tag color="blue">{r.channel}</Tag> : null}
                    <Typography.Text strong>{r.visit_at || r.created_at}</Typography.Text>
                  </Space>
                  <Typography.Text type="secondary" style={{ fontSize: 12 }}>{r.created_by_name || '-'}</Typography.Text>
                </div>
                <div style={{ whiteSpace: 'pre-wrap', color: '#333' }}>{r.content || '-'}</div>
                {r.next_follow_up_at ? (
                  <div style={{ marginTop: 4, color: '#fa8c16', fontSize: 12 }}>下次跟进：{r.next_follow_up_at}</div>
                ) : null}
              </List.Item>
            )}
          />
        )}
      </Drawer>
    </>
  );
};

export default Customers;
