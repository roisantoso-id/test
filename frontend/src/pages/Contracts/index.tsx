import { getContracts, saveContract } from '@/services/api';
import type { ActionType, ProColumns } from '@ant-design/pro-components';
import { ProTable, ModalForm, ProFormText, ProFormSelect, ProFormDigit, ProFormDatePicker, ProFormTextArea } from '@ant-design/pro-components';
import { useIntl } from '@umijs/max';
import { Button, message, Tag, Progress } from 'antd';
import { PlusOutlined } from '@ant-design/icons';
import React, { useRef, useState } from 'react';

const Contracts: React.FC = () => {
  const intl = useIntl();
  const actionRef = useRef<ActionType>();
  const [modalOpen, setModalOpen] = useState(false);
  const [currentRow, setCurrentRow] = useState<API.Contract | undefined>();

  const statusColors: Record<string, string> = {
    draft: 'default', signed: 'blue', executing: 'processing', completed: 'success', cancelled: 'error',
  };

  const columns: ProColumns<API.Contract>[] = [
    { title: intl.formatMessage({ id: 'contracts.no' }), dataIndex: 'contract_no', copyable: true },
    { title: intl.formatMessage({ id: 'contracts.name' }), dataIndex: 'name', ellipsis: true },
    { title: intl.formatMessage({ id: 'contracts.customer' }), dataIndex: 'customer_name', search: false },
    {
      title: intl.formatMessage({ id: 'contracts.amount' }),
      dataIndex: 'amount',
      search: false,
      render: (v: any) => `IDR ${(v || 0).toLocaleString()}`,
    },
    {
      title: intl.formatMessage({ id: 'contracts.status' }),
      dataIndex: 'status',
      render: (_, record) => <Tag color={statusColors[record.status]}>{record.status}</Tag>,
      valueEnum: {
        draft: { text: 'Draft' }, signed: { text: 'Signed' },
        executing: { text: 'Executing' }, completed: { text: 'Completed' }, cancelled: { text: 'Cancelled' },
      },
    },
    {
      title: intl.formatMessage({ id: 'contracts.progress' }),
      dataIndex: 'progress',
      search: false,
      render: (_, record) => <Progress percent={record.progress} size="small" />,
    },
    { title: intl.formatMessage({ id: 'contracts.endDate' }), dataIndex: 'end_date', valueType: 'date', search: false },
    {
      title: intl.formatMessage({ id: 'common.actions' }),
      valueType: 'option',
      render: (_, record) => (
        <a onClick={() => { setCurrentRow(record); setModalOpen(true); }}>
          {intl.formatMessage({ id: 'common.edit' })}
        </a>
      ),
    },
  ];

  return (
    <>
      <ProTable<API.Contract>
        headerTitle={intl.formatMessage({ id: 'menu.contracts' })}
        actionRef={actionRef}
        rowKey="id"
        columns={columns}
        request={async (params) => {
          const res = await getContracts(params);
          return { data: res.data, total: res.total, success: res.success };
        }}
        toolBarRender={() => [
          <Button key="add" type="primary" icon={<PlusOutlined />}
            onClick={() => { setCurrentRow(undefined); setModalOpen(true); }}>
            {intl.formatMessage({ id: 'common.add' })}
          </Button>,
        ]}
      />
      <ModalForm
        title={currentRow ? intl.formatMessage({ id: 'common.edit' }) : intl.formatMessage({ id: 'common.add' })}
        open={modalOpen}
        onOpenChange={setModalOpen}
        initialValues={currentRow}
        modalProps={{ destroyOnClose: true, styles: { body: { paddingTop: 24 } } }}
        onFinish={async (values) => {
          await saveContract({ ...values, id: currentRow?.id });
          message.success(intl.formatMessage({ id: 'common.saveSuccess' }));
          setModalOpen(false);
          actionRef.current?.reload();
          return true;
        }}
      >
        <ProFormText name="contract_no" label={intl.formatMessage({ id: 'contracts.no' })} rules={[{ required: true }]} />
        <ProFormText name="name" label={intl.formatMessage({ id: 'contracts.name' })} rules={[{ required: true }]} />
        <ProFormSelect name="type" label={intl.formatMessage({ id: 'contracts.type' })} options={[
          { label: '签证服务', value: 'visaProcessing' },
          { label: '企业服务', value: 'companyRegistration' },
          { label: '财税服务', value: 'taxAccounting' },
          { label: '资质办理', value: 'productCertification' },
        ]} />
        <ProFormDigit name="amount" label={intl.formatMessage({ id: 'contracts.amount' })} />
        <ProFormDatePicker name="sign_date" label={intl.formatMessage({ id: 'contracts.signDate' })} />
        <ProFormDatePicker name="start_date" label={intl.formatMessage({ id: 'contracts.startDate' })} />
        <ProFormDatePicker name="end_date" label={intl.formatMessage({ id: 'contracts.endDate' })} />
        <ProFormSelect name="status" label={intl.formatMessage({ id: 'contracts.status' })} options={[
          { label: 'Draft', value: 'draft' },
          { label: 'Signed', value: 'signed' },
          { label: 'Executing', value: 'executing' },
          { label: 'Completed', value: 'completed' },
          { label: 'Cancelled', value: 'cancelled' },
        ]} />
        <ProFormTextArea name="notes" label={intl.formatMessage({ id: 'common.notes' })} />
      </ModalForm>
    </>
  );
};

export default Contracts;
