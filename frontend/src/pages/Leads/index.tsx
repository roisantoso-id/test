import { getLeads, saveLead, deleteLead } from '@/services/api';
import type { ActionType, ProColumns } from '@ant-design/pro-components';
import { ProTable, ModalForm, ProFormText, ProFormSelect, ProFormTextArea, ProFormDigit } from '@ant-design/pro-components';
import { useIntl } from '@umijs/max';
import { Button, message, Popconfirm, Tag, Space } from 'antd';
import { PlusOutlined } from '@ant-design/icons';
import React, { useRef, useState } from 'react';

const Leads: React.FC = () => {
  const intl = useIntl();
  const actionRef = useRef<ActionType>();
  const [modalOpen, setModalOpen] = useState(false);
  const [currentRow, setCurrentRow] = useState<API.Lead | undefined>();

  const statusColors: Record<string, string> = {
    new: 'blue', contacted: 'cyan', qualified: 'green',
    proposal: 'orange', negotiation: 'gold', won: 'success', lost: 'error',
  };

  const columns: ProColumns<API.Lead>[] = [
    { title: intl.formatMessage({ id: 'leads.name' }), dataIndex: 'name', ellipsis: true },
    { title: intl.formatMessage({ id: 'leads.contact' }), dataIndex: 'contact_person', ellipsis: true },
    { title: intl.formatMessage({ id: 'leads.phone' }), dataIndex: 'phone', search: false },
    {
      title: intl.formatMessage({ id: 'leads.source' }),
      dataIndex: 'source',
      valueEnum: {
        website: { text: 'Website' },
        referral: { text: 'Referral' },
        exhibition: { text: 'Exhibition' },
        socialMedia: { text: 'Social Media' },
        coldCall: { text: 'Cold Call' },
      },
    },
    {
      title: intl.formatMessage({ id: 'leads.status' }),
      dataIndex: 'status',
      render: (_, record) => <Tag color={statusColors[record.status]}>{record.status}</Tag>,
      valueEnum: {
        new: { text: 'New' }, contacted: { text: 'Contacted' },
        qualified: { text: 'Qualified' }, proposal: { text: 'Proposal' },
        negotiation: { text: 'Negotiation' }, won: { text: 'Won' }, lost: { text: 'Lost' },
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
          <a onClick={() => { setCurrentRow(record); setModalOpen(true); }}>
            {intl.formatMessage({ id: 'common.edit' })}
          </a>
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
        </Space>
      ),
    },
  ];

  return (
    <>
      <ProTable<API.Lead>
        headerTitle={intl.formatMessage({ id: 'menu.leads' })}
        actionRef={actionRef}
        rowKey="id"
        columns={columns}
        request={async (params) => {
          const res = await getLeads(params);
          return { data: res.data, total: res.total, success: res.success };
        }}
        toolBarRender={() => [
          <Button
            key="add"
            type="primary"
            icon={<PlusOutlined />}
            onClick={() => { setCurrentRow(undefined); setModalOpen(true); }}
          >
            {intl.formatMessage({ id: 'common.add' })}
          </Button>,
        ]}
      />
      <ModalForm
        title={currentRow ? intl.formatMessage({ id: 'common.edit' }) : intl.formatMessage({ id: 'common.add' })}
        open={modalOpen}
        onOpenChange={setModalOpen}
        initialValues={currentRow}
        modalProps={{ destroyOnClose: true }}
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
        <ProFormSelect name="source" label={intl.formatMessage({ id: 'leads.source' })} options={[
          { label: 'Website', value: 'website' },
          { label: 'Referral', value: 'referral' },
          { label: 'Exhibition', value: 'exhibition' },
          { label: 'Social Media', value: 'socialMedia' },
          { label: 'Cold Call', value: 'coldCall' },
        ]} />
        <ProFormSelect name="status" label={intl.formatMessage({ id: 'leads.status' })} options={[
          { label: 'New', value: 'new' },
          { label: 'Contacted', value: 'contacted' },
          { label: 'Qualified', value: 'qualified' },
          { label: 'Proposal', value: 'proposal' },
          { label: 'Negotiation', value: 'negotiation' },
          { label: 'Won', value: 'won' },
          { label: 'Lost', value: 'lost' },
        ]} />
        <ProFormDigit name="expected_amount" label={intl.formatMessage({ id: 'leads.amount' })} />
        <ProFormText name="owner" label={intl.formatMessage({ id: 'leads.owner' })} />
        <ProFormTextArea name="notes" label={intl.formatMessage({ id: 'common.notes' })} />
      </ModalForm>
    </>
  );
};

export default Leads;
