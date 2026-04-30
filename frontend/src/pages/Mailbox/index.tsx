import {
  syncMailbox,
  getMailboxMessages,
  updateMailboxAttachment,
  linkMailboxAttachment,
  ignoreMailboxAttachment,
  getOpportunities,
} from '@/services/api';
import { Switch } from 'antd';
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
  matched_task_id?: number;
  matched_applicant_idx?: number;
  matched_applicant_name?: string;
  matched_task_service?: string;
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

const AUTO_ARCHIVE_KEY = 'mailbox_auto_archive';

const Mailbox: React.FC = () => {
  const [tab, setTab] = useState<'pending' | 'done'>('pending');
  const [messages, setMessages] = useState<Msg[]>([]);
  const [loading, setLoading] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [autoParsing, setAutoParsing] = useState<Record<number, boolean>>({});
  const [autoArchive, setAutoArchive] = useState<boolean>(
    () => localStorage.getItem(AUTO_ARCHIVE_KEY) === '1',
  );

  const [linkOpen, setLinkOpen] = useState(false);
  const [linkAtt, setLinkAtt] = useState<Att | null>(null);
  const [oppOptions, setOppOptions] = useState<any[]>([]);
  const [selectedOppId, setSelectedOppId] = useState<number | null>(null);
  const [oppSearch, setOppSearch] = useState('');
  const [passportFilter, setPassportFilter] = useState('');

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

  // 客户端识别单个附件（下载 PDF → ITK validator），如启用 autoArchive 且匹配到商机则自动归档
  const parseAttachment = async (att: Att, silent = false): Promise<{ matched: boolean; archived: boolean }> => {
    if (autoParsing[att.id]) return { matched: false, archived: false };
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
      // 优先看是否匹配到具体申请人（新口径），降级看商机
      const matchedApplicant = !!(r?.matched_task_id && r?.matched_applicant_idx);
      const matched = matchedApplicant || !!(r?.matched_customer_id && r?.matched_opportunity_id);
      let archived = false;
      if (r?.success && matched && autoArchive) {
        const linkPayload: any = { id: att.id };
        if (matchedApplicant) {
          linkPayload.task_id = r.matched_task_id;
          linkPayload.applicant_idx = r.matched_applicant_idx;
          linkPayload.kind = payload.kind || (verdict.fields.stayExpiry ? 'itk' : 'evisa');
        } else {
          linkPayload.opportunity_id = r.matched_opportunity_id;
        }
        const link: any = await linkMailboxAttachment(linkPayload);
        if (link?.success) archived = true;
      }
      if (!silent) {
        if (archived) {
          message.success(matchedApplicant ? '已自动挂到对应申请人' : '识别并自动归档成功');
        } else if (matchedApplicant) {
          message.success('识别成功，已匹配到申请人（可点「归档」确认）');
        } else if (matched) {
          message.success('识别成功，已匹配到商机（可点「归档」确认）');
        } else if (r?.success) {
          message.success(
            verdict.fields.passportNumber
              ? '识别成功，但该护照号未匹配到任何申请人（请在交付执行→申请人清单里补录护照号）'
              : '识别成功，但未从 PDF 中提取到护照号',
          );
        }
      }
      return { matched, archived };
    } catch (e: any) {
      if (!silent) message.error(e?.message || '识别失败');
      return { matched: false, archived: false };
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
    message.info(`开始识别 ${todo.length} 个附件${autoArchive ? '（识别后自动归档已启用）' : ''}...`);
    let archived = 0;
    let matched = 0;
    for (const a of todo) {
      // eslint-disable-next-line no-await-in-loop
      const r = await parseAttachment(a, true);
      if (r.archived) archived++;
      else if (r.matched) matched++;
    }
    await load();
    message.success(
      `完成：${archived} 个自动归档 · ${matched} 个匹配到商机待确认 · ${todo.length - archived - matched} 个未匹配`,
    );
  };

  // 一键：同步 + 识别 +（如启用）归档
  const syncAndProcess = async () => {
    setSyncing(true);
    try {
      const res: any = await syncMailbox();
      if (!res.success) {
        message.error(res.errorMessage || '同步失败');
        return;
      }
      const s = res.summary || {};
      message.success(`同步完成：新入库 ${s.new ?? 0} 封邮件 / ${s.attachments ?? 0} 个附件`);
      await load();
      // 拉取后立刻处理
      setTimeout(() => parseAll(), 100);
    } finally {
      setSyncing(false);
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
    if (!linkAtt) return;
    // 若附件已识别到具体申请人，直接走申请人路径
    const a: any = linkAtt;
    if (a.matched_task_id && a.matched_applicant_idx) {
      const res: any = await linkMailboxAttachment({
        id: linkAtt.id,
        task_id: a.matched_task_id,
        applicant_idx: a.matched_applicant_idx,
        kind: a.kind || 'evisa',
      });
      if (res.success) {
        message.success('已挂到对应申请人');
        setLinkOpen(false);
        load();
      } else {
        message.error(res.errorMessage || '归档失败');
      }
      return;
    }
    if (!selectedOppId) {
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
          <MailOutlined /> 移民局收件箱（eVISA / ITK-ITAS 自动归档）
          {loading && <Spin size="small" />}
        </Space>
      }
      extra={
        <Space>
          <span>
            <Switch
              checked={autoArchive}
              onChange={(v) => {
                setAutoArchive(v);
                localStorage.setItem(AUTO_ARCHIVE_KEY, v ? '1' : '0');
              }}
              size="small"
            />{' '}
            <span style={{ fontSize: 12 }}>识别后自动归档</span>
          </span>
          <Button type="primary" icon={<SyncOutlined spin={syncing} />} onClick={syncAndProcess} loading={syncing}>
            一键同步+归档
          </Button>
          <Button icon={<SyncOutlined />} onClick={handleSync} loading={syncing}>
            仅同步
          </Button>
          <Button icon={<FileTextOutlined />} onClick={parseAll}>
            识别待处理附件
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
        tabBarExtraContent={
          <Input.Search
            allowClear
            placeholder="按护照号搜索"
            style={{ width: 220 }}
            value={passportFilter}
            onChange={(e) => setPassportFilter(e.target.value)}
            onSearch={(v) => setPassportFilter(v)}
          />
        }
        items={[
          { key: 'pending', label: <span><ClockCircleOutlined /> 待处理</span> },
          { key: 'done', label: <span><CheckCircleOutlined /> 已处理</span> },
        ]}
      />
      {(() => {
        const kw = passportFilter.trim().toUpperCase();
        const filtered = !kw
          ? messages
          : messages
              .map((m: any) => ({
                ...m,
                attachments: (m.attachments || []).filter((a: any) =>
                  String(a.passport_number || '').toUpperCase().includes(kw)
                ),
              }))
              .filter((m: any) => (m.attachments || []).length > 0);
        if (filtered.length === 0 && !loading) {
          return <Empty description={kw ? `未找到护照号包含「${passportFilter}」的邮件` : '暂无邮件，点右上角「一键同步+归档」拉取'} />;
        }
        return (
        <List
          dataSource={filtered}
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
                        <a key="manual" onClick={() => {
                          let pn = a.passport_number || '';
                          Modal.confirm({
                            title: '手动输入护照号',
                            content: (
                              <div>
                                <div style={{ color: '#666', marginBottom: 8, fontSize: 12 }}>
                                  自动识别失败时，销售可从 PDF 里复制护照号贴进来，系统会按护照号自动匹配申请人/商机。
                                </div>
                                <Input
                                  defaultValue={pn}
                                  placeholder="例：EA5329086"
                                  onChange={(e) => { pn = e.target.value.trim().toUpperCase(); }}
                                />
                              </div>
                            ),
                            okText: '保存并匹配',
                            onOk: async () => {
                              if (!pn) { message.warning('请输入护照号'); return Promise.reject(); }
                              const r: any = await updateMailboxAttachment({
                                id: a.id,
                                passport_number: pn,
                                kind: a.kind || 'evisa',
                              });
                              if (!r?.success) { message.error(r?.errorMessage || '保存失败'); return; }
                              if (r.matched_task_id && r.matched_applicant_idx) {
                                const link: any = await linkMailboxAttachment({
                                  id: a.id,
                                  task_id: r.matched_task_id,
                                  applicant_idx: r.matched_applicant_idx,
                                  kind: a.kind || 'evisa',
                                });
                                if (link?.success) { message.success('已保存并自动归档到申请人'); load(); return; }
                              }
                              message.success('已保存护照号，请在列表点「归档」选择目标商机');
                              load();
                            },
                          });
                        }}>
                          手填护照号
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
                          {a.matched_applicant_idx ? (
                            <span>
                              <Tag color="blue" style={{ marginInlineEnd: 0 }}>申请人 #{a.matched_applicant_idx}</Tag>
                              <Text strong style={{ marginLeft: 4 }}>{a.matched_applicant_name || '-'}</Text>
                              {a.matched_task_service ? <Text type="secondary" style={{ marginLeft: 4 }}>· {a.matched_task_service}</Text> : null}
                            </span>
                          ) : null}
                          {!a.matched_applicant_idx && a.customer_name ? <span>客户：<Text strong>{a.customer_group || a.customer_name}</Text></span> : null}
                          {!a.matched_applicant_idx && a.opp_name ? <span>商机：{a.opp_name}</span> : null}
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
        );
      })()}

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
