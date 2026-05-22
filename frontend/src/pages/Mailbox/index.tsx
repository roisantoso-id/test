import {
  syncMailbox,
  getMailboxMessages,
  updateMailboxAttachment,
  linkMailboxAttachment,
  ignoreMailboxAttachment,
  getOpportunities,
  getItkExpiryReminders,
  markItkExpiryHandled,
} from '@/services/api';
import { Switch, Table, Popconfirm } from 'antd';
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
  Segmented,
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
import { useIntl } from '@umijs/max';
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
  visa_index?: string;
  visa_no?: string;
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
  body_text?: string;
  body_html?: string;
}

const fileUrl = (path: string) =>
  `${API_BASE_URL}?action=serveFile&path=${encodeURIComponent(path)}`;

const AUTO_ARCHIVE_KEY = 'mailbox_auto_archive';

const Mailbox: React.FC = () => {
  const intl = useIntl();
  const t = (id: string, values?: Record<string, any>) => intl.formatMessage({ id }, values);

  const kindTag = (k: string) => {
    if (k === 'evisa') return <Tag color="blue">{t('pages.mailbox.kind.evisa')}</Tag>;
    if (k === 'itk') return <Tag color="geekblue">{t('pages.mailbox.kind.itk')}</Tag>;
    return <Tag>{k || t('pages.mailbox.kind.other')}</Tag>;
  };

  // 从服务名里提取应办的签证 index（[新办]D2_1Y_EVISA → D2 / 夫妻E31_2Y → E31 / C2_单次商务 → C2）
  const extractExpectedIndex = (serviceName?: string): string => {
    if (!serviceName) return '';
    // 取第一个签证 index 形态的 token：1 个字母 B-E + 1~3 位数字 + 可选字母
    const m = serviceName.match(/\b([B-E]\d{1,3}[A-Z]?)\b/);
    return m ? m[1].toUpperCase() : '';
  };
  // 核对结果：'' 无法核对 / 'ok' 一致 / 'mismatch' 不符
  const checkVisaMatch = (a: any): { state: '' | 'ok' | 'mismatch'; expected: string } => {
    const got = String(a.visa_index || '').toUpperCase();
    const expected = extractExpectedIndex(a.matched_task_service);
    if (!got || !expected) return { state: '', expected };
    return { state: got === expected ? 'ok' : 'mismatch', expected };
  };

  const statusTag = (s: string) => {
    if (s === 'linked') return <Tag color="green"><CheckCircleOutlined /> {t('pages.mailbox.status.linked')}</Tag>;
    if (s === 'recognized') return <Tag color="gold">{t('pages.mailbox.status.recognized')}</Tag>;
    if (s === 'ignored') return <Tag>{t('pages.mailbox.status.ignored')}</Tag>;
    return <Tag color="default">{t('pages.mailbox.status.pending')}</Tag>;
  };

  const [tab, setTab] = useState<'pending' | 'done' | 'expiry'>('pending');
  const [expiryRows, setExpiryRows] = useState<any[]>([]);
  const [expiryLoading, setExpiryLoading] = useState(false);
  const [expiryCat, setExpiryCat] = useState<'all' | 'work' | 'investment' | 'business' | 'voa' | 'multi' | 'other'>('all');
  const loadExpiry = async () => {
    setExpiryLoading(true);
    try {
      const res: any = await getItkExpiryReminders();
      setExpiryRows(res?.data || []);
    } catch { setExpiryRows([]); }
    setExpiryLoading(false);
  };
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
  const [bodyMsg, setBodyMsg] = useState<Msg | null>(null);

  const load = async () => {
    setLoading(true);
    try {
      const res: any = await getMailboxMessages({ status: tab });
      setMessages(res.data || []);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { if (tab === 'expiry') loadExpiry(); else load(); /* eslint-disable-next-line */ }, [tab]);

  const handleSync = async () => {
    setSyncing(true);
    try {
      const res: any = await syncMailbox();
      if (res.success) {
        const s = res.summary || {};
        message.success(t('pages.mailbox.msg.syncDone', { fetched: s.fetched ?? 0, n: s.new ?? 0, atts: s.attachments ?? 0 }));
        load();
      } else {
        message.error(res.errorMessage || t('pages.mailbox.msg.syncFailed'));
      }
    } finally {
      setSyncing(false);
    }
  };

  const parseAttachment = async (att: Att, silent = false): Promise<{ matched: boolean; archived: boolean }> => {
    if (autoParsing[att.id]) return { matched: false, archived: false };
    setAutoParsing((m) => ({ ...m, [att.id]: true }));
    try {
      const resp = await fetch(fileUrl(att.file_path), {
        headers: { Authorization: `Bearer ${localStorage.getItem('token') || ''}` },
      });
      if (!resp.ok) throw new Error(t('pages.mailbox.msg.downloadFailed'));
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
        // 签证类型 index：eVISA 用 visaIndex，ITK 用 permitIndex（如 C22B14），统一存 visa_index
        visa_index: (verdict.fields as any).visaIndex || (verdict.fields as any).permitIndex || '',
        visa_no: (verdict.fields as any).visaNo || '',
        applicant_name: (verdict.fields as any).name || '',
      };
      const r: any = await updateMailboxAttachment(payload);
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
          message.success(matchedApplicant ? t('pages.mailbox.msg.autoLinkedApplicant') : t('pages.mailbox.msg.parsedAndArchived'));
        } else if (matchedApplicant) {
          message.success(t('pages.mailbox.msg.matchedApplicant'));
        } else if (matched) {
          message.success(t('pages.mailbox.msg.matchedOpp'));
        } else if (r?.success) {
          message.success(
            verdict.fields.passportNumber
              ? t('pages.mailbox.msg.parsedNoMatch')
              : t('pages.mailbox.msg.parsedNoPassport'),
          );
        }
      }
      return { matched, archived };
    } catch (e: any) {
      if (!silent) message.error(e?.message || t('pages.mailbox.msg.parseFailed'));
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
      message.info(t('pages.mailbox.msg.noPending'));
      return;
    }
    message.info(autoArchive
      ? t('pages.mailbox.msg.parseStartAuto', { n: todo.length })
      : t('pages.mailbox.msg.parseStart', { n: todo.length }));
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
      t('pages.mailbox.msg.parseSummary', { archived, matched, unmatched: todo.length - archived - matched }),
    );
  };

  const syncAndProcess = async () => {
    setSyncing(true);
    try {
      const res: any = await syncMailbox();
      if (!res.success) {
        message.error(res.errorMessage || t('pages.mailbox.msg.syncFailed'));
        return;
      }
      const s = res.summary || {};
      message.success(t('pages.mailbox.msg.syncDoneShort', { n: s.new ?? 0, atts: s.attachments ?? 0 }));
      await load();
      setTimeout(() => parseAll(), 100);
    } finally {
      setSyncing(false);
    }
  };

  const openLink = async (att: Att) => {
    setLinkAtt(att);
    setSelectedOppId(att.matched_opportunity_id || null);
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
    const a: any = linkAtt;
    if (a.matched_task_id && a.matched_applicant_idx) {
      const res: any = await linkMailboxAttachment({
        id: linkAtt.id,
        task_id: a.matched_task_id,
        applicant_idx: a.matched_applicant_idx,
        kind: a.kind || 'evisa',
      });
      if (res.success) {
        message.success(t('pages.mailbox.msg.linkedApplicant'));
        setLinkOpen(false);
        load();
      } else {
        message.error(res.errorMessage || t('pages.mailbox.msg.archiveFailed'));
      }
      return;
    }
    if (!selectedOppId) {
      message.warning(t('pages.mailbox.msg.selectOpp'));
      return;
    }
    const res: any = await linkMailboxAttachment({ id: linkAtt.id, opportunity_id: selectedOppId });
    if (res.success) {
      message.success(t('pages.mailbox.msg.linkedOpp'));
      setLinkOpen(false);
      load();
    } else {
      message.error(res.errorMessage || t('pages.mailbox.msg.archiveFailed'));
    }
  };

  const handleIgnore = async (att: Att) => {
    const res: any = await ignoreMailboxAttachment(att.id);
    if (res.success) {
      message.success(t('pages.mailbox.msg.ignored'));
      load();
    }
  };

  return (
    <Card
      title={
        <Space>
          <MailOutlined /> {t('pages.mailbox.title')}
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
            <span style={{ fontSize: 12 }}>{t('pages.mailbox.autoArchive')}</span>
          </span>
          <Button type="primary" icon={<SyncOutlined spin={syncing} />} onClick={syncAndProcess} loading={syncing}>
            {t('pages.mailbox.btn.syncAndProcess')}
          </Button>
          <Button icon={<SyncOutlined />} onClick={handleSync} loading={syncing}>
            {t('pages.mailbox.btn.syncOnly')}
          </Button>
          <Button icon={<FileTextOutlined />} onClick={parseAll}>
            {t('pages.mailbox.btn.parseAll')}
          </Button>
        </Space>
      }
    >
      <Alert
        type="info"
        showIcon
        style={{ marginBottom: 12 }}
        message={t('pages.mailbox.alert')}
      />
      <Tabs
        activeKey={tab}
        onChange={(k) => setTab(k as any)}
        tabBarExtraContent={
          <Input.Search
            allowClear
            placeholder={t('pages.mailbox.search.passport')}
            style={{ width: 220 }}
            value={passportFilter}
            onChange={(e) => setPassportFilter(e.target.value)}
            onSearch={(v) => setPassportFilter(v)}
          />
        }
        items={[
          { key: 'pending', label: <span><ClockCircleOutlined /> {t('pages.mailbox.tab.pending')}</span> },
          { key: 'done', label: <span><CheckCircleOutlined /> {t('pages.mailbox.tab.done')}</span> },
          { key: 'expiry', label: <span><ClockCircleOutlined /> ITK/ITAS 到期提醒</span> },
        ]}
      />
      {tab === 'expiry' ? (() => {
        const catCount = (c: string) => c === 'all' ? expiryRows.length : expiryRows.filter((r: any) => r.category === c).length;
        const catRows = expiryCat === 'all' ? expiryRows : expiryRows.filter((r: any) => r.category === expiryCat);
        return (
        <>
        <Segmented
          style={{ marginBottom: 12 }}
          value={expiryCat}
          onChange={(v) => setExpiryCat(v as any)}
          options={[
            { label: `工作签 (${catCount('work')})`, value: 'work' },
            { label: `投资签 (${catCount('investment')})`, value: 'investment' },
            { label: `商务签 (${catCount('business')})`, value: 'business' },
            { label: `落地签 (${catCount('voa')})`, value: 'voa' },
            { label: `多次往返签 (${catCount('multi')})`, value: 'multi' },
            { label: `未识别 (${catCount('other')})`, value: 'other' },
            { label: `全部 (${catCount('all')})`, value: 'all' },
          ]}
        />
        <Table
          rowKey="id"
          loading={expiryLoading}
          dataSource={catRows}
          size="small"
          pagination={{ pageSize: 50 }}
          locale={{ emptyText: '暂无待处理的 ITK/ITAS 到期项' }}
          columns={[
            {
              title: '剩余', dataIndex: 'days_left', width: 90, fixed: 'left' as const,
              sorter: (a: any, b: any) => a.days_left - b.days_left,
              defaultSortOrder: 'ascend' as const,
              render: (d: number, r: any) => {
                if (r.expired) return <Tag color="red">已过期 {-d} 天</Tag>;
                if (r.due) return <Tag color="orange">剩 {d} 天</Tag>;
                return <Tag color="default">剩 {d} 天</Tag>;
              },
            },
            { title: '客户群', dataIndex: 'customer_group', width: 180, ellipsis: true },
            { title: '申请人', dataIndex: 'applicant_name', width: 110 },
            { title: '护照号', dataIndex: 'passport_number', width: 130, render: (v: string) => v ? <Text code>{v}</Text> : '-' },
            { title: '签证类型', dataIndex: 'visa_type', width: 120, render: (v: string) => <Tag color="volcano">{v}</Tag> },
            { title: '到期日', dataIndex: 'stay_expiry', width: 110, render: (v: string) => <Text type="warning">{v}</Text> },
            {
              title: '提醒规则', dataIndex: 'lead_days', width: 100,
              render: (v: number) => <Text type="secondary" style={{ fontSize: 12 }}>提前 {v} 天</Text>,
            },
            {
              title: '操作', width: 210, fixed: 'right' as const,
              render: (_: any, r: any) => (
                <Space>
                  <a href={`${API_BASE_URL.replace('/api/handler.php','')}${r.file_url}`} target="_blank" rel="noreferrer">
                    <DownloadOutlined /> 文件
                  </a>
                  <Popconfirm title="标记为已处理？处理后不再出现在此列表" onConfirm={async () => {
                    await markItkExpiryHandled(r.id, true);
                    message.success('已标记处理');
                    loadExpiry();
                  }}>
                    <Button size="small" type="primary" ghost icon={<CheckCircleOutlined />}>标记为已处理</Button>
                  </Popconfirm>
                </Space>
              ),
            },
          ]}
        />
        </>
        );
      })() : (() => {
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
          return <Empty description={kw ? t('pages.mailbox.empty.search', { kw: passportFilter }) : t('pages.mailbox.empty.default')} />;
        }
        return (
        <List
          dataSource={filtered}
          renderItem={(m) => (
            <List.Item key={m.id} style={{ flexDirection: 'column', alignItems: 'stretch' }}>
              <div style={{ width: '100%', marginBottom: 8 }}>
                <Space>
                  {kindTag(m.kind)}
                  <Text strong>{m.subject || t('pages.mailbox.list.noSubject')}</Text>
                  {(m.body_html || m.body_text) ? (
                    <a onClick={() => setBodyMsg(m)}>查看正文</a>
                  ) : null}
                </Space>
                <div style={{ color: '#888', fontSize: 12, marginTop: 2 }}>
                  {t('pages.mailbox.list.from', { addr: m.from_addr || '-', time: m.received_at || '-' })}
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
                        <DownloadOutlined /> {t('pages.mailbox.action.download')}
                      </a>,
                      a.status === 'pending' ? (
                        <a key="parse" onClick={() => parseAttachment(a)}>
                          {autoParsing[a.id] ? <><Spin size="small" /> {t('pages.mailbox.action.parsing')}</> : t('pages.mailbox.action.parse')}
                        </a>
                      ) : null,
                      a.status !== 'linked' && a.status !== 'ignored' ? (
                        <a key="manual" onClick={() => {
                          let pn = a.passport_number || '';
                          Modal.confirm({
                            title: t('pages.mailbox.modal.manualTitle'),
                            content: (
                              <div>
                                <div style={{ color: '#666', marginBottom: 8, fontSize: 12 }}>
                                  {t('pages.mailbox.modal.manualDesc')}
                                </div>
                                <Input
                                  defaultValue={pn}
                                  placeholder={t('pages.mailbox.modal.manualPlaceholder')}
                                  onChange={(e) => { pn = e.target.value.trim().toUpperCase(); }}
                                />
                              </div>
                            ),
                            okText: t('pages.mailbox.modal.manualOk'),
                            onOk: async () => {
                              if (!pn) { message.warning(t('pages.mailbox.msg.passportRequired')); return Promise.reject(); }
                              const r: any = await updateMailboxAttachment({
                                id: a.id,
                                passport_number: pn,
                                kind: a.kind || 'evisa',
                              });
                              if (!r?.success) { message.error(r?.errorMessage || t('pages.mailbox.msg.saveFailed')); return; }
                              if (r.matched_task_id && r.matched_applicant_idx) {
                                const link: any = await linkMailboxAttachment({
                                  id: a.id,
                                  task_id: r.matched_task_id,
                                  applicant_idx: r.matched_applicant_idx,
                                  kind: a.kind || 'evisa',
                                });
                                if (link?.success) { message.success(t('pages.mailbox.msg.savedAndLinked')); load(); return; }
                              }
                              message.success(t('pages.mailbox.msg.savedManual'));
                              load();
                            },
                          });
                        }}>
                          {t('pages.mailbox.action.manualPassport')}
                        </a>
                      ) : null,
                      a.status !== 'linked' && a.status !== 'ignored' ? (
                        <a key="link" onClick={() => openLink(a)}>
                          <LinkOutlined /> {t('pages.mailbox.action.archive')}
                        </a>
                      ) : null,
                      a.status !== 'linked' && a.status !== 'ignored' ? (
                        <a key="ignore" style={{ color: '#999' }} onClick={() => handleIgnore(a)}>
                          <CloseOutlined /> {t('pages.mailbox.action.ignore')}
                        </a>
                      ) : null,
                    ].filter(Boolean)}
                  >
                    <List.Item.Meta
                      title={
                        <Space wrap>
                          <Text>{a.filename}</Text>
                          {kindTag(a.kind || m.kind)}
                          {a.visa_index ? <Tag color="volcano">签证类型 {a.visa_index}</Tag> : null}
                          {(() => {
                            const chk = checkVisaMatch(a);
                            if (chk.state === 'ok') return <Tag color="green">✓ 类型匹配</Tag>;
                            if (chk.state === 'mismatch') return <Tag color="red">⚠ 类型不符！应办 {chk.expected}</Tag>;
                            return null;
                          })()}
                          {statusTag(a.status)}
                        </Space>
                      }
                      description={
                        <Space wrap size="small" style={{ fontSize: 12 }}>
                          {a.passport_number ? <span>{t('pages.mailbox.info.passport')}：<Text code>{a.passport_number}</Text></span> : null}
                          {a.permit_number ? <span>{t('pages.mailbox.info.permit')}：<Text code>{a.permit_number}</Text></span> : null}
                          {a.stay_expiry ? <span>{t('pages.mailbox.info.expiry')}：<Text type="warning">{a.stay_expiry}</Text></span> : null}
                          {a.matched_applicant_idx ? (
                            <span>
                              <Tag color="blue" style={{ marginInlineEnd: 0 }}>{t('pages.mailbox.info.applicant', { idx: a.matched_applicant_idx })}</Tag>
                              <Text strong style={{ marginLeft: 4 }}>{a.matched_applicant_name || '-'}</Text>
                              {a.matched_task_service ? <Text type="secondary" style={{ marginLeft: 4 }}>· {a.matched_task_service}</Text> : null}
                            </span>
                          ) : null}
                          {!a.matched_applicant_idx && a.customer_name ? <span>{t('pages.mailbox.info.customer')}：<Text strong>{a.customer_group || a.customer_name}</Text></span> : null}
                          {!a.matched_applicant_idx && a.opp_name ? <span>{t('pages.mailbox.info.opportunity')}：{a.opp_name}</span> : null}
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
        title={t('pages.mailbox.modal.archiveTitle')}
        open={linkOpen}
        onCancel={() => setLinkOpen(false)}
        onOk={handleLink}
        okText={t('pages.mailbox.modal.archiveOk')}
        destroyOnClose
      >
        {linkAtt && (
          <div style={{ marginBottom: 12 }}>
            <Text type="secondary" style={{ fontSize: 12 }}>
              {t('pages.mailbox.modal.attachmentLine', { filename: linkAtt.filename })}
              {linkAtt.passport_number ? ` · ${t('pages.mailbox.info.passport')} ${linkAtt.passport_number}` : ''}
              {linkAtt.stay_expiry ? ` · ${t('pages.mailbox.info.expiry')} ${linkAtt.stay_expiry}` : ''}
            </Text>
          </div>
        )}
        <Input.Search
          placeholder={t('pages.mailbox.modal.searchOpp')}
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
          placeholder={t('pages.mailbox.modal.selectOpp')}
          value={selectedOppId || undefined}
          onChange={(v) => setSelectedOppId(v)}
          options={oppOptions.map((o: any) => ({
            label: `${o.name}（${o.customer_name || ''}）`,
            value: o.id,
          }))}
          filterOption={false}
        />
      </Modal>

      <Modal
        title={bodyMsg?.subject || '邮件正文'}
        open={!!bodyMsg}
        onCancel={() => setBodyMsg(null)}
        footer={null}
        width={820}
        zIndex={9999}
        destroyOnClose
      >
        {bodyMsg && (
          <div>
            <div style={{ color: '#888', fontSize: 12, marginBottom: 12 }}>
              {bodyMsg.from_addr} · {bodyMsg.received_at}
            </div>
            {bodyMsg.body_html ? (
              <iframe
                title="email-body"
                sandbox=""
                srcDoc={bodyMsg.body_html}
                style={{ width: '100%', minHeight: 480, border: '1px solid #eee', borderRadius: 4 }}
              />
            ) : (
              <pre style={{ whiteSpace: 'pre-wrap', wordBreak: 'break-word', maxHeight: 480, overflow: 'auto', fontFamily: 'inherit', background: '#fafafa', padding: 12, borderRadius: 4 }}>
                {bodyMsg.body_text || '（无正文）'}
              </pre>
            )}
          </div>
        )}
      </Modal>
    </Card>
  );
};

export default Mailbox;
