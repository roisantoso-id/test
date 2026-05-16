import React, { useEffect, useMemo, useState } from 'react';
import { Button, Input, message, Upload, Tag, Spin, Divider, Card, Tabs, Empty } from 'antd';
import { UploadOutlined, CheckCircleOutlined, ClockCircleOutlined, FileTextOutlined, LockOutlined, SafetyOutlined, DownloadOutlined, InboxOutlined } from '@ant-design/icons';
import { API_BASE_URL } from '@/services/config';
import { PassportUploadButton, PassportExampleButton, isPassportDoc } from '@/components/PassportValidator';
import { ItkValidator, isItkDocument, validateItkFile } from '@/components/ItkValidator';
import type { ItkVerdict } from '@/components/ItkValidator';
import PortalSchemaSection from './SchemaSection';

interface RequiredDoc { name: string; type: 'file' | 'text' }
interface PortalItem {
  quotation_item_id: number;
  product_id: number;
  service_name: string;
  name_zh: string;
  required_documents: string;
  quantity?: number;
  collection_mode?: 'single' | 'per_unit' | 'periodic';
  document_schema_code?: string;
}
interface PortalDoc {
  id: number;
  product_id: number;
  quotation_item_id?: number;
  unit_key?: string;
  doc_name: string;
  doc_type: string;
  file_name?: string;
  file_path?: string;
  text_value?: string;
  status?: string;
}
interface DeliveryFile {
  id: string;
  name: string;
  path: string;
  size: number;
  uploaded_at: string;
}
interface DeliveryApplicant {
  idx: number;
  name: string;
  files: Record<string, { name: string; path: string; uploaded_at: string }>;
}
interface DeliveryGroup {
  product_id: number;
  service_name: string;
  status: string;
  completed: boolean;
  files: DeliveryFile[];
  applicants?: DeliveryApplicant[];
}
interface PortalInfo {
  opportunity: { id: number; opp_no: string; customer_name: string; status?: string };
  items: PortalItem[];
  documents: PortalDoc[];
  deliveries?: DeliveryGroup[];
}

const parseRequiredDocs = (raw: string): RequiredDoc[] => {
  // upstream 机制已废弃：源标记忽略，所有项一律按客户提交
  const s = (raw || '').trim();
  if (!s) return [];
  try {
    const parsed = JSON.parse(s);
    if (Array.isArray(parsed)) {
      return parsed
        .map((d: any) => ({
          name: String(d.name || ''),
          type: (d.type === 'text' ? 'text' : 'file') as 'file' | 'text',
        }))
        .filter((d) => d.name);
    }
  } catch { /* ignore */ }
  return s.split(/\r?\n/).map((line) => {
    const [n, t] = line.split('|').map((x) => (x || '').trim());
    if (!n) return null;
    const norm = (t || '').toLowerCase();
    const type = (norm === 'text' || norm === '文本') ? 'text' : 'file';
    return { name: n, type } as RequiredDoc;
  }).filter(Boolean) as RequiredDoc[];
};

const CustomerPortal: React.FC = () => {
  const qs = useMemo(() => new URLSearchParams(window.location.search), []);
  const token = qs.get('token') || '';
  const initialPwd = qs.get('p') || '';

  const [password, setPassword] = useState(initialPwd);
  const [authed, setAuthed] = useState(false);
  const [loading, setLoading] = useState(false);
  const [info, setInfo] = useState<PortalInfo | null>(null);
  const [textInputs, setTextInputs] = useState<Record<string, string>>({}); // key = `${pid}|${name}`
  const [itkVerdicts, setItkVerdicts] = useState<Record<string, ItkVerdict>>({}); // key = `${pid}|${name}` → 最近一次上传的识别结果

  const callApi = async (action: string, extra: Record<string, any> = {}) => {
    const params = new URLSearchParams({ action, token, password });
    const res = await fetch(`${API_BASE_URL}?${params.toString()}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ token, password, ...extra }),
    });
    return res.json();
  };

  const loadInfo = async (pwd?: string) => {
    setLoading(true);
    try {
      const p = pwd ?? password;
      const params = new URLSearchParams({ action: 'portalInfo', token, password: p });
      const res = await fetch(`${API_BASE_URL}?${params.toString()}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token, password: p }),
      });
      const data = await res.json();
      if (data.success) {
        setInfo(data);
        setAuthed(true);
      } else {
        message.error(data.errorMessage || '验证失败');
      }
    } catch {
      message.error('网络错误');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (token && initialPwd) loadInfo(initialPwd);
    // eslint-disable-next-line
  }, []);

  // 用 (quotation_item_id, unit_key, doc_name) 作为唯一键，兼容历史数据（quotation_item_id=0）
  const docKey = (qiId: number, unitKey: string, name: string) => `${qiId}|${unitKey}|${name}`;
  // 比对 doc_name 前剥掉可能的 "1." / "2. " 等编号前缀；
  // 兼容产品 required_documents 改名前后历史上传不一致的场景
  const normalizeDocName = (s: string) => String(s || '').replace(/^\d+\s*[.、]\s*/, '').trim();
  const findExisting = (qiId: number, productId: number, unitKey: string, name: string) => {
    if (!info) return undefined;
    // PDO/SQLite 可能把整数列返回成字符串，统一 Number() 后再比
    const cur = String(unitKey || '');
    const target = normalizeDocName(name);
    // 同产品在本商机出现几次：>1 才需要按 quotation_item_id 严格区分；否则放宽用 product_id
    // （覆盖：历史上传的 quotation_item_id 是旧的报价行 id，新建报价行后 id 变化但 product_id 仍一致）
    const sameProductCount = info.items.filter((i) => Number(i.product_id) === Number(productId)).length;
    const candidates = info.documents.filter((d) => {
      if (normalizeDocName(d.doc_name) !== target) return false;
      const dQi = Number(d.quotation_item_id || 0);
      const dPid = Number(d.product_id || 0);
      if (sameProductCount <= 1) return dPid === Number(productId);
      // 多个同产品报价行：严格按 quotation_item_id 区分；dQi=0 历史数据落回 product_id
      return dQi > 0 ? dQi === Number(qiId) : dPid === Number(productId);
    });
    // 优先 unit_key 精确命中；找不到时——若当前是单 unit 视图（unitKey=''）——
    // 放宽：返回最近一条（兼容历史 per_unit 数据 / qty 变更后 unit_key 不匹配的场景）
    const exact = candidates.find((d) => String(d.unit_key || '') === cur);
    if (exact) return exact;
    if (cur === '' && candidates.length > 0) return candidates[candidates.length - 1];
    return undefined;
  };

  const handleSubmitText = async (qiId: number, productId: number, unitKey: string, docName: string) => {
    const text = textInputs[docKey(qiId, unitKey, docName)] || '';
    const data = await callApi('portalSubmitText', {
      product_id: productId,
      quotation_item_id: qiId,
      unit_key: unitKey,
      doc_name: docName,
      text_value: text,
    });
    if (data.success) {
      message.success('提交成功');
      loadInfo();
    } else {
      message.error(data.errorMessage || '提交失败');
    }
  };

  const brand = (
    <div style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
      <img src="/bantu_logo.png" alt="Bantu" style={{ height: 36, display: 'block' }} />
      <div style={{ lineHeight: 1.15, textAlign: 'left' }}>
        <div style={{ fontSize: 19, fontWeight: 700, letterSpacing: 0, color: '#0052D9' }}>斑兔企服</div>
        <div style={{ fontSize: 10.5, color: '#888', letterSpacing: 0.5, marginTop: 2 }}>BANTU · 让出海印尼更轻松</div>
      </div>
    </div>
  );

  if (!token) {
    return (
      <div style={portalStyles.bgLayer}>
        <Card style={portalStyles.card}>
          <div style={{ marginBottom: 16 }}>{brand}</div>
          <Divider style={{ margin: '12px 0' }} />
          <div style={{ color: '#c00', textAlign: 'center' }}>链接无效：缺少参数</div>
        </Card>
      </div>
    );
  }

  if (!authed) {
    return (
      <div style={portalStyles.bgLayer}>
        <Card style={portalStyles.card}>
          <div style={{ marginBottom: 28 }}>
            {brand}
          </div>
          <div style={{ textAlign: 'center', marginBottom: 16 }}>
            <h2 style={{ margin: 0, fontSize: 18 }}>资料提交通道</h2>
            <div style={{ color: '#888', fontSize: 13, marginTop: 4 }}>
              请输入销售人员提供的访问密码
            </div>
          </div>
          <Input.Password
            size="large"
            prefix={<LockOutlined />}
            placeholder="访问密码"
            value={password}
            onChange={(e) => setPassword(e.target.value.toUpperCase())}
            onPressEnter={() => loadInfo()}
            style={{ marginBottom: 16 }}
          />
          <Button
            type="primary"
            size="large"
            block
            loading={loading}
            onClick={() => loadInfo()}
            disabled={!password}
          >
            进入
          </Button>
          <div style={{ textAlign: 'center', marginTop: 24, fontSize: 12, color: '#bbb' }}>
            <SafetyOutlined /> 本页由 斑兔企服 提供安全通道
          </div>
        </Card>
      </div>
    );
  }

  return (
    <div style={portalStyles.bgLayer}>
      <div style={portalStyles.mainWrap}>
        {/* Header */}
        <div style={portalStyles.header}>
          {brand}
          <div style={{ textAlign: 'right' }}>
            <div style={{ fontSize: 13, color: '#888' }}>客户</div>
            <div style={{ fontSize: 16, fontWeight: 600 }}>{info?.opportunity.customer_name || '-'}</div>
            {info?.opportunity.opp_no && (
              <div style={{ fontSize: 12, color: '#aaa' }}>商机编号: {info.opportunity.opp_no}</div>
            )}
          </div>
        </div>

        <Card style={{ borderRadius: 12 }}>
          {loading && <Spin />}
          <Tabs
            defaultActiveKey="submit"
            items={[
              {
                key: 'submit',
                label: <span><UploadOutlined /> 资料提交</span>,
                children: renderSubmitTab(),
              },
              {
                key: 'download',
                label: <span><DownloadOutlined /> 交付成果</span>,
                children: renderDownloadTab(),
              },
            ]}
          />
        </Card>
        <div style={{ textAlign: 'center', marginTop: 24, color: '#aaa', fontSize: 12 }}>
          © {new Date().getFullYear()} 斑兔企服 BANTUQIFU. All rights reserved. · www.bantuqifu.com
        </div>
      </div>
    </div>
  );

  function renderSubmitTab() {
    const portalLocked = !!info?.opportunity?.status && info.opportunity.status !== 'developing';
    return (
      <>
        <div style={{ marginBottom: 12 }}>
          <h3 style={{ margin: 0, fontSize: 16 }}>请提交以下办理资料</h3>
          <div style={{ color: '#888', fontSize: 13, marginTop: 4 }}>
            提交后我方会尽快处理。您可以反复提交以更新资料。
          </div>
        </div>
        {portalLocked && (
          <div style={{
            marginBottom: 16,
            padding: '10px 14px',
            background: '#fff7e6',
            border: '1px solid #ffd591',
            borderRadius: 6,
            color: '#d46b08',
            fontSize: 13,
          }}>
            <LockOutlined style={{ marginRight: 6 }} />
            您的项目已进入交付办理阶段，资料提交已封档。如需补充材料请联系您的对接经理。
          </div>
        )}

        {info?.items?.length === 0 && (
          <div style={{ color: '#888' }}>暂无需要提交的资料</div>
        )}

        {info?.items?.map((item) => {
            // PT PMA/PMDN 等启用了 schema 的服务走结构化表单
            if (item.document_schema_code) {
              return (
                <PortalSchemaSection
                  key={item.quotation_item_id || item.product_id}
                  token={token}
                  password={password}
                  item={item}
                  documents={info?.documents || []}
                  reload={() => loadInfo()}
                  canEdit={!portalLocked}
                />
              );
            }
            const docs = parseRequiredDocs(item.required_documents || '');
            const qty = Math.max(1, Number(item.quantity || 1));
            const isPerUnit = item.collection_mode === 'per_unit' && qty > 1;
            const units: string[] = isPerUnit ? Array.from({ length: qty }, (_, i) => String(i + 1)) : [''];
            return (
              <Card
                key={item.quotation_item_id || item.product_id}
                type="inner"
                title={
                  <span>
                    <FileTextOutlined style={{ marginRight: 8, color: '#0052D9' }} />
                    {item.service_name || item.name_zh}
                    {qty > 1 ? <Tag color="blue" style={{ marginLeft: 8 }}>数量 × {qty}</Tag> : null}
                  </span>
                }
                style={{ marginTop: 16, borderRadius: 8 }}
              >
                {docs.length === 0 && <div style={{ color: '#888' }}>（本服务暂无需要客户提交的资料）</div>}
                {units.map((unitKey) => (
                <div key={unitKey || 'one'} style={{ borderTop: unitKey ? '2px solid #eef3fc' : undefined, marginTop: unitKey ? 12 : 0, paddingTop: unitKey ? 8 : 0 }}>
                {unitKey ? (
                  <div style={{ fontSize: 13, fontWeight: 600, color: '#0052D9', marginBottom: 6 }}>
                    申请人 / 单位 #{unitKey}
                  </div>
                ) : null}
                {docs.map((doc) => {
                  const existing = findExisting(item.quotation_item_id, item.product_id, unitKey, doc.name);
                  const submitted = existing?.status === 'submitted';
                  return (
                    <div
                      key={doc.name}
                      style={{ padding: '12px 0', borderTop: '1px solid #f0f0f0' }}
                    >
                      <div style={{ display: 'flex', alignItems: 'center', marginBottom: 8, flexWrap: 'wrap', gap: 8 }}>
                        {submitted ? (
                          <CheckCircleOutlined style={{ color: '#52c41a' }} />
                        ) : (
                          <ClockCircleOutlined style={{ color: '#faad14' }} />
                        )}
                        <span style={{ fontWeight: 600 }}>{doc.name}</span>
                        <Tag color={doc.type === 'file' ? 'blue' : 'green'}>
                          {doc.type === 'file' ? '上传文件/图片' : '填写文本'}
                        </Tag>
                        {submitted && <Tag color="success">已提交</Tag>}
                        {doc.type === 'file' && isPassportDoc(doc.name) && (
                          <span style={{ marginLeft: 'auto' }}>
                            <PassportExampleButton />
                          </span>
                        )}
                      </div>
                      {doc.type === 'file' ? (
                        <div>
                          {existing?.file_name && (
                            <div style={{ marginBottom: 6, color: '#555', fontSize: 13 }}>
                              <FileTextOutlined style={{ marginRight: 4 }} />已上传：{existing.file_name}（可重新上传覆盖）
                            </div>
                          )}
                          {isPassportDoc(doc.name) ? (
                            <PassportUploadButton
                              accept="image/*,application/pdf"
                              buttonProps={{ type: submitted ? 'default' : 'primary', disabled: portalLocked }}
                              doUpload={async (f: File) => {
                                const fd = new FormData();
                                fd.append('file', f);
                                fd.append('token', token);
                                fd.append('password', password);
                                fd.append('product_id', String(item.product_id));
                                fd.append('quotation_item_id', String(item.quotation_item_id || 0));
                                fd.append('unit_key', unitKey);
                                fd.append('doc_name', doc.name);
                                const res = await fetch(`${API_BASE_URL}?action=portalUpload`, {
                                  method: 'POST',
                                  body: fd,
                                });
                                const data = await res.json();
                                if (!data.success) throw new Error(data.errorMessage || '上传失败');
                                message.success('上传成功');
                                loadInfo();
                              }}
                            >
                              {submitted ? '重新上传护照' : '选择护照图片上传'}
                            </PassportUploadButton>
                          ) : (
                            <>
                              <Upload
                                name="file"
                                showUploadList={false}
                                disabled={portalLocked}
                                accept={isItkDocument(doc.name, '') ? 'image/*,application/pdf' : undefined}
                                customRequest={async ({ file, onSuccess, onError }) => {
                                  try {
                                    // ITK/ITAS 类：上传前本地识别有效期，存到 verdicts 供上方 Alert 显示
                                    const key = docKey(item.quotation_item_id, unitKey, doc.name);
                                    if (isItkDocument(doc.name, (file as any)?.name)) {
                                      try {
                                        const v = await validateItkFile(file as File);
                                        setItkVerdicts((m) => ({ ...m, [key]: v }));
                                        if (v.level === 'expired') {
                                          message.warning('该 ITK/ITAS 已过期，请确认是否继续上传');
                                        } else if (v.level === 'danger') {
                                          message.warning(v.summary);
                                        }
                                      } catch {}
                                    }
                                    const fd = new FormData();
                                    fd.append('file', file as Blob);
                                    fd.append('token', token);
                                    fd.append('password', password);
                                    fd.append('product_id', String(item.product_id));
                                    fd.append('doc_name', doc.name);
                                    const res = await fetch(`${API_BASE_URL}?action=portalUpload`, {
                                      method: 'POST',
                                      body: fd,
                                    });
                                    const data = await res.json();
                                    if (data.success) {
                                      message.success('上传成功');
                                      onSuccess?.(data, file as any);
                                      loadInfo();
                                    } else {
                                      message.error(data.errorMessage || '上传失败');
                                      onError?.(new Error(data.errorMessage || 'failed'));
                                    }
                                  } catch (e: any) {
                                    message.error(e?.message || '上传失败');
                                    onError?.(e);
                                  }
                                }}
                              >
                                <Button icon={<UploadOutlined />} type={submitted ? 'default' : 'primary'} disabled={portalLocked}>
                                  {submitted ? '重新上传' : '选择文件上传'}
                                </Button>
                              </Upload>
                              {isItkDocument(doc.name, existing?.file_name) && itkVerdicts[docKey(item.quotation_item_id, unitKey, doc.name)] ? (
                                (() => {
                                  const v = itkVerdicts[docKey(item.quotation_item_id, unitKey, doc.name)];
                                  const type = v.level === 'ok' ? 'success' :
                                    v.level === 'warn' ? 'warning' :
                                    (v.level === 'danger' || v.level === 'expired') ? 'error' : 'info';
                                  return (
                                    <div style={{ marginTop: 8 }}>
                                      <div
                                        style={{
                                          padding: 8,
                                          border: '1px solid #d9d9d9',
                                          borderRadius: 4,
                                          fontSize: 12,
                                          background:
                                            type === 'success' ? '#f6ffed' :
                                            type === 'warning' ? '#fffbe6' :
                                            type === 'error' ? '#fff1f0' : '#e6f4ff',
                                        }}
                                      >
                                        <strong>ITK/ITAS 识别：</strong>{v.summary}
                                      </div>
                                    </div>
                                  );
                                })()
                              ) : null}
                            </>
                          )}
                        </div>
                      ) : (
                        <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                          <Input
                            placeholder="请输入内容"
                            defaultValue={existing?.text_value || ''}
                            value={textInputs[docKey(item.quotation_item_id, unitKey, doc.name)] ?? existing?.text_value ?? ''}
                            onChange={(e) => setTextInputs((prev) => ({ ...prev, [docKey(item.quotation_item_id, unitKey, doc.name)]: e.target.value }))}
                            style={{ flex: 1 }}
                          />
                          <Button type="primary" disabled={portalLocked} onClick={() => handleSubmitText(item.quotation_item_id, item.product_id, unitKey, doc.name)}>
                            提交
                          </Button>
                        </div>
                      )}
                    </div>
                  );
                })}
                </div>
                ))}
              </Card>
            );
          })}
      </>
    );
  }

  function renderDownloadTab() {
    const groups = info?.deliveries || [];
    const totalFiles = groups.reduce((s, g) => {
      const flat = g.files?.length || 0;
      const ap = (g.applicants || []).reduce((t, a) => t + Object.keys(a.files || {}).length, 0);
      return s + flat + ap;
    }, 0);
    const formatSize = (n: number) => {
      if (!n) return '';
      if (n >= 1024 * 1024) return `${(n / 1024 / 1024).toFixed(1)} MB`;
      if (n >= 1024) return `${(n / 1024).toFixed(0)} KB`;
      return `${n} B`;
    };
    return (
      <>
        <div style={{ marginBottom: 12 }}>
          <h3 style={{ margin: 0, fontSize: 16 }}>办理交付成果</h3>
          <div style={{ color: '#888', fontSize: 13, marginTop: 4 }}>
            这里展示我方完成办理后交付给您的文件，可直接下载保存。
          </div>
        </div>

        {groups.length === 0 && (
          <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="暂无办理项目" />
        )}

        {groups.length > 0 && totalFiles === 0 && (
          <div style={{ padding: '24px 12px', textAlign: 'center', color: '#888', background: '#fafafa', borderRadius: 8 }}>
            <InboxOutlined style={{ fontSize: 36, color: '#bbb', marginBottom: 8 }} />
            <div>办理进行中，完成后可在此下载交付材料</div>
          </div>
        )}

        {groups.map((g) => (
          <Card
            key={g.product_id}
            type="inner"
            title={
              <span>
                <FileTextOutlined style={{ marginRight: 8, color: '#0052D9' }} />
                {g.service_name}
                {g.completed ? (
                  <Tag color="success" style={{ marginLeft: 8 }}>已完成</Tag>
                ) : (
                  <Tag color="processing" style={{ marginLeft: 8 }}>办理中</Tag>
                )}
              </span>
            }
            style={{ marginTop: 16, borderRadius: 8 }}
          >
            {/* per_unit 多申请人分组展示 */}
            {g.applicants && g.applicants.length > 0 ? (
              (() => {
                const kinds: { key: string; label: string }[] = [
                  { key: 'evisa', label: 'eVISA' },
                  { key: 'itk', label: 'ITK' },
                  { key: 'itas', label: 'ITAS' },
                ];
                return g.applicants.map((ap) => {
                  const hasAny = kinds.some((k) => ap.files && ap.files[k.key]);
                  return (
                    <div key={ap.idx} style={{ borderTop: '1px solid #f0f0f0', padding: '10px 0' }}>
                      <div style={{ fontSize: 13, fontWeight: 600, marginBottom: 6 }}>
                        <Tag color="blue" style={{ marginInlineEnd: 6 }}>#{ap.idx}</Tag>
                        {ap.name || `申请人 ${ap.idx}`}
                      </div>
                      {!hasAny ? (
                        <div style={{ color: '#aaa', fontSize: 12, paddingLeft: 4 }}>暂无交付文件</div>
                      ) : (
                        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
                          {kinds.map((k) => {
                            const f = ap.files?.[k.key];
                            if (!f) return null;
                            return (
                              <Button
                                key={k.key}
                                size="small"
                                icon={<DownloadOutlined />}
                                href={`${API_BASE_URL}?action=serveFile&path=${encodeURIComponent(f.path)}`}
                                target="_blank"
                                rel="noreferrer"
                              >
                                {k.label}
                              </Button>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  );
                });
              })()
            ) : g.files.length === 0 ? (
              <div style={{ color: '#aaa', fontSize: 13 }}>暂无交付文件</div>
            ) : (
              g.files.map((f) => (
                <div
                  key={f.id}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    padding: '10px 0',
                    borderTop: '1px solid #f0f0f0',
                    gap: 12,
                  }}
                >
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ fontSize: 13, fontWeight: 500, wordBreak: 'break-all' }}>
                      <FileTextOutlined style={{ marginRight: 6, color: '#52c41a' }} />{f.name}
                    </div>
                    <div style={{ fontSize: 11, color: '#999', marginTop: 2 }}>
                      {formatSize(f.size)}{f.size && f.uploaded_at ? ' · ' : ''}{f.uploaded_at}
                    </div>
                  </div>
                  <Button
                    type="primary"
                    icon={<DownloadOutlined />}
                    size="small"
                    href={`${API_BASE_URL}?action=serveFile&path=${encodeURIComponent(f.path)}`}
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    下载
                  </Button>
                </div>
              ))
            )}
          </Card>
        ))}
      </>
    );
  }
};

const portalStyles: Record<string, React.CSSProperties> = {
  bgLayer: {
    position: 'fixed',
    inset: 0,
    background: 'linear-gradient(160deg, #eef3fc 0%, #f5f7fa 60%, #fff 100%)',
    overflowY: 'auto',
  },
  card: {
    width: 380,
    maxWidth: '92vw',
    margin: '8vh auto 24px',
    borderRadius: 12,
    boxShadow: '0 10px 30px rgba(0,82,217,0.08)',
  },
  mainWrap: {
    maxWidth: 720,
    margin: '0 auto',
    padding: '32px 16px 48px',
  },
  header: {
    display: 'flex',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 20,
    padding: '12px 16px',
    background: '#fff',
    borderRadius: 12,
    boxShadow: '0 4px 12px rgba(0,0,0,0.04)',
  },
};

export default CustomerPortal;
