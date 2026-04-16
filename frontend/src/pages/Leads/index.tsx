import {
  getLeads, saveLead, deleteLead,
  getFollowups, addFollowup,
  releaseLeadToPublic, claimLead, convertToOpportunity,
} from '@/services/api';
import type { ActionType, ProColumns } from '@ant-design/pro-components';
import { ProTable, ModalForm, ProFormText, ProFormSelect, ProFormTextArea, ProFormDigit } from '@ant-design/pro-components';
import { useIntl } from '@umijs/max';
import { Button, message, Popconfirm, Tag, Space, Tabs, Drawer, Timeline, Input, Spin } from 'antd';
import { PlusOutlined } from '@ant-design/icons';
import React, { useRef, useState, useCallback } from 'react';

const Leads: React.FC = () => {
  const intl = useIntl();
  const t = (id: string) => intl.formatMessage({ id });
  const actionRef = useRef<ActionType>();
  const [modalOpen, setModalOpen] = useState(false);
  const [currentRow, setCurrentRow] = useState<API.Lead | undefined>();
  const [activeTab, setActiveTab] = useState<string>('private');

  // Followup drawer state
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [drawerLead, setDrawerLead] = useState<API.Lead | undefined>();
  const [followups, setFollowups] = useState<API.LeadFollowup[]>([]);
  const [followupLoading, setFollowupLoading] = useState(false);
  const [followupContent, setFollowupContent] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const statusColors: Record<string, string> = {
    new: 'blue', contacted: 'cyan', qualified: 'green',
    proposal: 'orange', negotiation: 'gold', won: 'success', lost: 'error',
  };

  const openFollowupDrawer = useCallback(async (record: API.Lead) => {
    setDrawerLead(record);
    setDrawerOpen(true);
    setFollowupLoading(true);
    try {
      const res = await getFollowups(record.id);
      setFollowups(res.data || []);
    } catch {
      setFollowups([]);
    } finally {
      setFollowupLoading(false);
    }
  }, []);

  const handleAddFollowup = useCallback(async () => {
    if (!followupContent.trim() || !drawerLead) return;
    setSubmitting(true);
    try {
      await addFollowup({ lead_id: drawerLead.id, content: followupContent });
      message.success(intl.formatMessage({ id: 'common.saveSuccess' }));
      setFollowupContent('');
      const res = await getFollowups(drawerLead.id);
      setFollowups(res.data || []);
    } finally {
      setSubmitting(false);
    }
  }, [followupContent, drawerLead, intl]);

  const getColumns = (poolType: string): ProColumns<API.Lead>[] => {
    const base: ProColumns<API.Lead>[] = [
      {
        title: intl.formatMessage({ id: 'leads.name' }),
        dataIndex: 'name',
        ellipsis: true,
        render: (_, record) => (
          <a onClick={() => openFollowupDrawer(record)}>{record.name}</a>
        ),
      },
      { title: intl.formatMessage({ id: 'leads.contact' }), dataIndex: 'contact_person', ellipsis: true },
      { title: intl.formatMessage({ id: 'leads.phone' }), dataIndex: 'phone', search: false },
      { title: intl.formatMessage({ id: 'leads.requirement' }), dataIndex: 'requirement', ellipsis: true, search: false },
      {
        title: t('leads.source'),
        dataIndex: 'source',
        valueEnum: {
          website: { text: t('pages.leads.source.website') },
          referral: { text: t('pages.leads.source.referral') },
          exhibition: { text: t('pages.leads.source.exhibition') },
          socialMedia: { text: t('pages.leads.source.socialMedia') },
          coldCall: { text: t('pages.leads.source.coldCall') },
        },
      },
      {
        title: t('leads.status'),
        dataIndex: 'status',
        render: (_, record) => (
          <Tag color={statusColors[record.status]}>
            {t(`pages.leads.status.${record.status}`) || record.status}
          </Tag>
        ),
        valueEnum: {
          new: { text: t('pages.leads.status.new') },
          contacted: { text: t('pages.leads.status.contacted') },
          qualified: { text: t('pages.leads.status.qualified') },
          proposal: { text: t('pages.leads.status.proposal') },
          negotiation: { text: t('pages.leads.status.negotiation') },
          won: { text: t('pages.leads.status.won') },
          lost: { text: t('pages.leads.status.lost') },
        },
      },
      {
        title: intl.formatMessage({ id: 'leads.amount' }),
        dataIndex: 'expected_amount',
        search: false,
        render: (v: any) => `IDR ${(v || 0).toLocaleString()}`,
      },
      { title: intl.formatMessage({ id: 'leads.owner' }), dataIndex: 'owner' },
      {
        title: intl.formatMessage({ id: 'common.actions' }),
        valueType: 'option',
        render: (_, record) => (
          <Space>
            {poolType === 'private' && (
              <>
                <a onClick={() => { setCurrentRow(record); setModalOpen(true); }}>
                  {intl.formatMessage({ id: 'common.edit' })}
                </a>
                <Popconfirm
                  title={t('pages.leads.confirm.release')}
                  onConfirm={async () => {
                    await releaseLeadToPublic(record.id);
                    message.success(t('common.saveSuccess'));
                    actionRef.current?.reload();
                  }}
                >
                  <a>{t('leads.release')}</a>
                </Popconfirm>
                <Popconfirm
                  title={t('pages.leads.confirm.convert')}
                  onConfirm={async () => {
                    await convertToOpportunity(record.id);
                    message.success(t('common.saveSuccess'));
                    actionRef.current?.reload();
                  }}
                >
                  <a style={{ color: '#52c41a' }}>{t('leads.convert')}</a>
                </Popconfirm>
                <Popconfirm
                  title={intl.formatMessage({ id: 'common.confirmDelete' })}
                  onConfirm={async () => {
                    await deleteLead(record.id);
                    message.success(intl.formatMessage({ id: 'common.deleteSuccess' }));
                    actionRef.current?.reload();
                  }}
                >
                  <a style={{ color: '#ff4d4f' }}>{intl.formatMessage({ id: 'common.delete' })}</a>
                </Popconfirm>
              </>
            )}
            {poolType === 'public' && (
              <Popconfirm
                title={t('pages.leads.confirm.claim')}
                onConfirm={async () => {
                  await claimLead(record.id);
                  message.success(t('common.saveSuccess'));
                  actionRef.current?.reload();
                }}
              >
                <a style={{ color: '#1677ff' }}>{t('leads.claim')}</a>
              </Popconfirm>
            )}
          </Space>
        ),
      },
    ];
    return base;
  };

  return (
    <>
      <Tabs
        activeKey={activeTab}
        onChange={(key) => {
          setActiveTab(key);
          actionRef.current?.reload();
        }}
        items={[
          { key: 'private', label: intl.formatMessage({ id: 'leads.privateSea' }) },
          { key: 'public', label: intl.formatMessage({ id: 'leads.publicSea' }) },
        ]}
      />
      <ProTable<API.Lead>
        headerTitle={intl.formatMessage({ id: 'menu.leads' })}
        actionRef={actionRef}
        rowKey="id"
        columns={getColumns(activeTab)}
        request={async (params) => {
          const res = await getLeads({ ...params, pool_type: activeTab });
          return { data: res.data, total: res.total, success: res.success };
        }}
        toolBarRender={() =>
          activeTab === 'private'
            ? [
                <Button
                  key="add"
                  type="primary"
                  icon={<PlusOutlined />}
                  onClick={() => { setCurrentRow(undefined); setModalOpen(true); }}
                >
                  {intl.formatMessage({ id: 'common.add' })}
                </Button>,
              ]
            : []
        }
      />
      <ModalForm
        title={currentRow ? intl.formatMessage({ id: 'common.edit' }) : intl.formatMessage({ id: 'common.add' })}
        open={modalOpen}
        onOpenChange={setModalOpen}
        initialValues={currentRow}
        modalProps={{ destroyOnClose: true, styles: { body: { paddingTop: 24 } } }}
        onFinish={async (values) => {
          await saveLead({ ...values, id: currentRow?.id });
          message.success(intl.formatMessage({ id: 'common.saveSuccess' }));
          setModalOpen(false);
          actionRef.current?.reload();
          return true;
        }}
      >
        <ProFormText name="name" label={intl.formatMessage({ id: 'leads.name' })} rules={[{ required: true }]} />
        <ProFormText name="contact_person" label={intl.formatMessage({ id: 'leads.contact' })} />
        <ProFormText name="email" label="Email" />
        <ProFormText name="phone" label={intl.formatMessage({ id: 'leads.phone' })} />
        <ProFormTextArea name="requirement" label={intl.formatMessage({ id: 'leads.requirement' })} />
        <ProFormSelect name="source" label={t('leads.source')} options={[
          { label: t('pages.leads.source.website'), value: 'website' },
          { label: t('pages.leads.source.referral'), value: 'referral' },
          { label: t('pages.leads.source.exhibition'), value: 'exhibition' },
          { label: t('pages.leads.source.socialMedia'), value: 'socialMedia' },
          { label: t('pages.leads.source.coldCall'), value: 'coldCall' },
        ]} />
        <ProFormSelect name="status" label={t('leads.status')} options={[
          { label: t('pages.leads.status.new'), value: 'new' },
          { label: t('pages.leads.status.contacted'), value: 'contacted' },
          { label: t('pages.leads.status.qualified'), value: 'qualified' },
          { label: t('pages.leads.status.proposal'), value: 'proposal' },
          { label: t('pages.leads.status.negotiation'), value: 'negotiation' },
          { label: t('pages.leads.status.won'), value: 'won' },
          { label: t('pages.leads.status.lost'), value: 'lost' },
        ]} />
        <ProFormDigit name="expected_amount" label={intl.formatMessage({ id: 'leads.amount' })} />
        <ProFormText name="owner" label={intl.formatMessage({ id: 'leads.owner' })} />
        <ProFormTextArea name="notes" label={intl.formatMessage({ id: 'common.notes' })} />
      </ModalForm>

      <Drawer
        title={intl.formatMessage({ id: 'leads.followup' })}
        width={500}
        open={drawerOpen}
        onClose={() => { setDrawerOpen(false); setDrawerLead(undefined); setFollowups([]); setFollowupContent(''); }}
        destroyOnClose
      >
        {drawerLead && (
          <div style={{ marginBottom: 24 }}>
            <h3>{drawerLead.name}</h3>
            <p>{t('leads.contact')}: {drawerLead.contact_person || '-'}</p>
            <p>{t('leads.phone')}: {drawerLead.phone || '-'}</p>
            <p>
              {t('leads.status')}:{' '}
              <Tag color={statusColors[drawerLead.status]}>
                {intl.formatMessage({ id: `pages.leads.status.${drawerLead.status}` }) || drawerLead.status}
              </Tag>
            </p>
            {drawerLead.requirement && (
              <p>{t('leads.requirement')}: {drawerLead.requirement}</p>
            )}
          </div>
        )}
        <h4>{t('leads.followup')}</h4>
        {followupLoading ? (
          <Spin />
        ) : (
          <Timeline
            items={followups.map((f) => ({
              children: (
                <div>
                  <div style={{ fontWeight: 'bold' }}>{f.user_name || '-'} <span style={{ fontWeight: 'normal', color: '#999' }}>{f.created_at}</span></div>
                  <div>{f.content}</div>
                </div>
              ),
            }))}
          />
        )}
        <div style={{ marginTop: 16 }}>
          <Input.TextArea
            rows={3}
            value={followupContent}
            onChange={(e) => setFollowupContent(e.target.value)}
            placeholder={intl.formatMessage({ id: 'leads.followupPlaceholder' })}
          />
          <Button
            type="primary"
            style={{ marginTop: 8 }}
            loading={submitting}
            onClick={handleAddFollowup}
          >
            {intl.formatMessage({ id: 'leads.addFollowup' })}
          </Button>
        </div>
      </Drawer>
    </>
  );
};

export default Leads;
