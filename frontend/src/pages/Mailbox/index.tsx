import {
  syncMailbox,
  getMailboxMessages,
  updateMailboxAttachment,
  linkMailboxAttachment,
  ignoreMailboxAttachment,
  getOpportunities,
} from '@/services/api';
import { API_BASE_URL } from '@/services/config';
import { validateItkFile } from '@/components/ItkValidator';
import {
  Button,
  Card,
  Space,
  Tag,
  Typography,
  Alert,
  Empty,
  Modal,
  Select,
  Input,
  message,
  Tabs,
  List,
  Spin,
} from 'antd';
import {
  SyncOutlined,
  MailOutlined,
  FileTextOutlined,
  LinkOutlined,
  CloseOutlined,
  CheckCircleOutlined,
  ClockCircleOutlined,
  DownloadOutlined,
} from '@ant-design/icons';
import React, { useEffect, useState } from 'react';

const { Text } = Typography;

interface Att {
  id: number;
  message_id: number;
  filename: string;
  file_path: string;
  size: number;
  kind: string;
  passport_number: string;
  permit_number: string;
  stay_expiry: string | null;
  matched_customer_id: number;
  matched_opportunity_id: number;
  status: 'pending' | 'recognized' | 'linked' | 'ignored';
  customer_name?: string;
  customer_group?: string;
  opp_name?: string;
}

interface Msg {
  id: number;
  imap_uid: number;
  subject: string;
  from_addr: string;
  received_at: string;
  kind: string;
  processed_at: string | null;
  attachments: Att[];
}

const fileUrl = (path: string) =>
  `${API_BASE_URL}?action=serveFile&path=${encodeURIComponent(path)}`;

const kindTag = (k: string) => {
  if (k === 'evisa') return <Tag color="blue">eVISA</Tag>;
  if (k === 'itk') return <Tag color="geekblue">ITK/ITAS</Tag>;
  return <Tag>{k || '其他'}</Tag>;
};

const statusTag = (s: string) => {
  if (s === 'linked') return <Tag color="green"><CheckCircleOutlined /> 已归档</Tag>;
  if (s === 'recognized') return <Tag color="gold">已识别，待归档</Tag>;
  if (s === 'ignored') return <Tag>已忽略</Tag>;
  return <Tag color="default">待识别</Tag>;
};

const Mailbox: React.FC = () => {
  const [tab, setTab] = useState<'pending' | 'done'>('pending');
  const [messages, setMessages] = useState<Msg[]>([]);
  const [loading, setLoading] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [autoParsing, setAutoParsing] = useState<Record<number, boolean>>({});

  const [linkOpen, setLinkOpen] = useState(false);
  const [linkAtt, setLinkAtt] = useState<Att | null>(null);
  const [oppOptions, setOppOptions] = useState<any[]>([]);
  const [selectedOppId, setSelectedOppId] = useState<number | null>(null);
  const [oppSearch, setOppSearch] = useState('');

  const load = async () => {
    setLoading(true);
    try {
      const res: any = await getMailboxMessages({ status: tab });
      setMessages(res.data || []);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { load(); }, [tab]);

  const handleSync = async () => {
    setSyncing(true);
    try {
      const res: any = await syncMailbox();
      if (res.success) {
        const s = res.summary || {};
        message.success(`同步完成：扫描 ${s.fetched ?? 0}，新入库 ${s.new ?? 0}，附件 ${s.attachments ?? 0}`);
        load();
      } else {
        message.error(res.errorMessage || '同步失败');
      }
    } finally {
      setSyncing(false);
    }
  };

  // 客户端识别单个附件（下载 PDF → ITK validator）
  const parseAttachment = async (att: Att) => {
    if (autoParsing[att.id]) return;
    setAutoParsing((m) => ({ ...m, [att.id]: true }));
    try {
      const resp = await fetch(fileUrl(att.file_path), {
        headers: { Authorization: `Bearer ${localStorage.getItem('token') || ''}` },
      });
      if (!resp.ok) throw new Error('下载失败');
      const blob = await resp.blob();
      const file = new File([blob], att.filename, { type: 'application/pdf' });
      const verdict = await validateItkFile(file);
      const payload = {
        id: att.id,
        passport_number: verdict.fields.passportNumber || '',
        permit_number: verdict.fields.permitNumber || '',
        stay_expiry: verdict.fields.stayExpiry
          ? verdict.fields.stayExpiry.toISOString().slice(0, 10)
          : '',
        kind: verdict.fields.stayExpiry ? 'itk' : (att.kind || ''),
      };
      const r: any = await updateMailboxAttachment(payload);
      if (r.success) {
        message.success(
          `识别成功${r.matched_customer_id ? '，已匹配到客户' : '，未找到护照号匹配的客户'}`,
        );
        load();
      }
    } catch (e: any) {
      message.error(e?.message || '识别失败');
    } finally {
      setAutoParsing((m) => ({ ...m, [att.id]: false }));
    }
  };

  const parseAll = async () => {
    const todo = messages
      .flatMap((m) => m.attachments)
      .filter((a) => a.status === 'pending');
    if (todo.length === 0) {
      message.info('当前没有待识别的附件');
      return;
    }
    message.info(`开始识别 ${todo.length} 个附件...`);
    for (const a of todo) {
      // eslint-disable-next-line no-await-in-loop
      await parseAttachment(a);
    }
  };

  const openLink = async (att: Att) => {
    setLinkAtt(att);
    setSelectedOppId(att.matched_opportunity_id || null);
    // 预加载商机列表（按匹配到的客户优先显示）
    try {
      const params: any = { pageSize: 50 };
      if (att.matched_customer_id) params.customer_id = att.matched_customer_id;
      if (oppSearch) params.keyword = oppSearch;
      const res: any = await getOpportunities(params);
      setOppOptions(res.data || []);
    } catch {
      setOppOptions([]);
    }
    setLinkOpen(true);
  };

  const handleLink = async () => {
    if (!linkAtt || !selectedOppId) {
      message.warning('请选择商机');
      return;
    }
    const res: any = await linkMailboxAttachment({ id: linkAtt.id, opportunity_id: selectedOppId });
    if (res.success) {
      message.success('已归档到商机文件');
      setLinkOpen(false);
      load();
    } else {
      message.error(res.errorMessage || '归档失败');
    }
  };

  const handleIgnore = async (att: Att) => {
    const res: any = await ignoreMailboxAttachment(att.id);
    if (res.success) {
      message.success('已忽略');
      load();
    }
  };

  return (
    <Card
      title={
        <Space>
          <MailOutlined /> 邮件收件箱（eVISA / ITK-ITAS 自动归档）
          {loading && <Spin size="small" />}
        </Space>
      }
      extra={
        <Space>
          <Button icon={<SyncOutlined spin={syncing} />} onClick={handleSync} loading={syncing}>
            同步邮件
          </Button>
          <Button icon={<FileTextOutlined />} onClick={parseAll}>
            识别所有待处理附件
          </Button>
        </Space>
      }
    >
      <Alert
        type="info"
        showIcon
        style={{ marginBottom: 12 }}
        message="从配置的 Gmail 拉取主题为 Indonesia Immigration One Platform System 的邮件，附件 PDF 会在本地识别出护照号/有效期，按护照号自动匹配客户商机后一键归档。"
      />
      <Tabs
        activeKey={tab}
        onChange={(k) => setTab(k as any)}
        items={[
          { key: 'pending', label: <span><ClockCircleOutlined /> 待处理</span> },
          { key: 'done', label: <span><CheckCircleOutlined /> 已处理</span> },
        ]}
      />
      {messages.length === 0 && !loading ? (
        <Empty description="暂无邮件，点右上角「同步邮件」拉取" />
      ) : (
        <List
          dataSource={messages}
          renderItem={(m) => (
            <List.Item key={m.id} style={{ flexDirection: 'column', alignItems: 'stretch' }}>
              <div style={{ width: '100%', marginBottom: 8 }}>
                <Space>
                  {kindTag(m.kind)}
                  <Text strong>{m.subject || '(无主题)'}</Text>
                </Space>
                <div style={{ color: '#888', fontSize: 12, marginTop: 2 }}>
                  来自 {m.from_addr || '-'} · {m.received_at || '-'}
                </div>
              </div>
              <List
                size="small"
                bordered
                dataSource={m.attachments}
                renderItem={(a) => (
                  <List.Item
                    key={a.id}
                    actions={[
                      <a key="dl" href={fileUrl(a.file_path)} target="_blank" rel="noreferrer">
                        <DownloadOutlined /> 下载
                      </a>,
                      a.status === 'pending' ? (
                        <a key="parse" onClick={() => parseAttachment(a)}>
                          {autoParsing[a.id] ? <><Spin size="small" /> 识别中</> : '识别'}
                        </a>
                      ) : null,
                      a.status !== 'linked' && a.status !== 'ignored' ? (
                        <a key="link" onClick={() => openLink(a)}>
                          <LinkOutlined /> 归档
                        </a>
                      ) : null,
                      a.status !== 'linked' && a.status !== 'ignored' ? (
                        <a key="ignore" style={{ color: '#999' }} onClick={() => handleIgnore(a)}>
                          <CloseOutlined /> 忽略
                        </a>
                      ) : null,
                    ].filter(Boolean)}
                  >
                    <List.Item.Meta
                      title={
                        <Space wrap>
                          <Text>{a.filename}</Text>
                          {kindTag(a.kind || m.kind)}
                          {statusTag(a.status)}
                        </Space>
                      }
                      description={
                        <Space wrap size="small" style={{ fontSize: 12 }}>
                          {a.passport_number ? <span>护照：<Text code>{a.passport_number}</Text></span> : null}
                          {a.permit_number ? <span>Permit：<Text code>{a.permit_number}</Text></span> : null}
                          {a.stay_expiry ? <span>到期：<Text type="warning">{a.stay_expiry}</Text></span> : null}
                          {a.customer_name ? <span>客户：<Text strong>{a.customer_group || a.customer_name}</Text></span> : null}
                          {a.opp_name ? <span>商机：{a.opp_name}</span> : null}
                        </Space>
                      }
                    />
                  </List.Item>
                )}
                style={{ background: '#fafafa' }}
              />
            </List.Item>
          )}
        />
      )}

      <Modal
        title="归档到商机"
        open={linkOpen}
        onCancel={() => setLinkOpen(false)}
        onOk={handleLink}
        okText="确认归档"
        destroyOnClose
      >
        {linkAtt && (
          <div style={{ marginBottom: 12 }}>
            <Text type="secondary" style={{ fontSize: 12 }}>
              附件：{linkAtt.filename}
              {linkAtt.passport_number ? ` · 护照 ${linkAtt.passport_number}` : ''}
              {linkAtt.stay_expiry ? ` · 到期 ${linkAtt.stay_expiry}` : ''}
            </Text>
          </div>
        )}
        <Input.Search
          placeholder="搜索商机（名称/客户）"
          onSearch={async (v) => {
            setOppSearch(v);
            const res: any = await getOpportunities({ pageSize: 50, keyword: v } as any);
            setOppOptions(res.data || []);
          }}
          style={{ marginBottom: 8 }}
        />
        <Select
          showSearch
          style={{ width: '100%' }}
          placeholder="选择归档到的商机"
          value={selectedOppId || undefined}
          onChange={(v) => setSelectedOppId(v)}
          options={oppOptions.map((o: any) => ({
            label: `${o.name}（${o.customer_name || ''}）`,
            value: o.id,
          }))}
          filterOption={false}
        />
      </Modal>
    </Card>
  );
};

export default Mailbox;
