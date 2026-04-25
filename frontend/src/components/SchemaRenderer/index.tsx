import React, { useState, useRef } from 'react';
import {
  Card, Form, Input, InputNumber, Radio, Select, DatePicker, Checkbox, Button, Space, Tag, Upload, message,
  Divider, Popconfirm, Tabs, Empty, Tooltip, Row, Col, AutoComplete, Modal,
} from 'antd';
import { PlusOutlined, DeleteOutlined, UploadOutlined, EyeOutlined } from '@ant-design/icons';
import dayjs from 'dayjs';
import type {
  Schema, Phase, Section, Field, FormData, Subject, DocFile, SchemaRendererProps, SubjectType,
} from './types';
import {
  evalVisible, setIn, genSubjectId, companyFileKey, subjectFileKey,
  findFile, findFiles, getSubjects, withSubjects, subjectDisplayName,
} from './utils';
import { runOCR } from './ocr';

const { TextArea } = Input;

// ========== 单字段渲染 ==========
interface FieldRendererProps {
  field: Field;
  value: any;
  onChange: (v: any) => void;
  scopeData?: any; // 用于 visibleWhen
  readOnly?: boolean;
}
const FieldRenderer: React.FC<FieldRendererProps> = ({ field, value, onChange, readOnly }) => {
  const common = { disabled: readOnly };
  switch (field.type) {
    case 'text':
      return <Input {...common} value={value || ''} onChange={(e) => onChange(e.target.value)} placeholder={field.help} />;
    case 'textarea':
      return <TextArea {...common} value={value || ''} onChange={(e) => onChange(e.target.value)} autoSize={{ minRows: 2, maxRows: 6 }} placeholder={field.help} />;
    case 'number':
      return (
        <InputNumber
          {...common}
          value={value}
          onChange={(v) => onChange(v)}
          style={{ width: '100%' }}
          placeholder={field.help}
          // 千位分隔符 + 解析输入时去掉逗号
          formatter={(v) => (v === undefined || v === null || v === '') ? '' : `${v}`.replace(/\B(?=(\d{3})+(?!\d))/g, ',')}
          parser={(v) => (v ? Number(v.replace(/[^\d.-]/g, '')) : '') as any}
        />
      );
    case 'date':
      return <DatePicker {...common} value={value ? dayjs(value) : null} onChange={(d) => onChange(d ? d.format('YYYY-MM-DD') : '')} style={{ width: '100%' }} />;
    case 'radio':
      return (
        <Radio.Group {...common} value={value} onChange={(e) => onChange(e.target.value)} style={{ width: '100%' }}>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px 16px' }}>
            {(field.options || []).map((o) => (
              <Radio key={o.value} value={o.value} style={{ marginRight: 0 }}>
                {o.label}
                {o.hint ? <span style={{ color: '#999', marginLeft: 6, fontSize: 12 }}>· {o.hint}</span> : ''}
              </Radio>
            ))}
          </div>
        </Radio.Group>
      );
    case 'select':
      return <Select {...common} value={value} onChange={onChange} options={(field.options || []).map((o) => ({ label: o.label, value: o.value }))} style={{ width: '100%' }} />;
    case 'boolean':
      return <Checkbox {...common} checked={!!value} onChange={(e) => onChange(e.target.checked)}>{field.help || ''}</Checkbox>;
    case 'list': {
      // 简单值列表
      const arr: any[] = Array.isArray(value) ? value : [];
      const min = field.min || 0, max = field.max || 999;
      return (
        <Space direction="vertical" style={{ width: '100%' }}>
          {arr.map((v, i) => (
            <Space key={i}>
              <Input
                style={{ width: 320 }}
                disabled={readOnly}
                value={v || ''}
                onChange={(e) => {
                  const next = [...arr];
                  next[i] = e.target.value;
                  onChange(next);
                }}
              />
              {!readOnly && arr.length > min ? (
                <Button type="link" danger size="small" icon={<DeleteOutlined />} onClick={() => onChange(arr.filter((_, idx) => idx !== i))} />
              ) : null}
            </Space>
          ))}
          {!readOnly && arr.length < max ? (
            <Button size="small" icon={<PlusOutlined />} onClick={() => onChange([...arr, ''])}>添加</Button>
          ) : null}
        </Space>
      );
    }
    default:
      return <Input {...common} value={value || ''} onChange={(e) => onChange(e.target.value)} />;
  }
};

// ========== 文件字段渲染 ==========
interface FileSlotProps {
  field: Field;
  docName: string;
  files: DocFile[];
  onUpload: (f: File, docName: string) => Promise<DocFile | null>;
  onDeleteFile: (file: DocFile) => Promise<void>;
  readOnly?: boolean;
}
const FileSlot: React.FC<FileSlotProps> = ({ field, docName, files, onUpload, onDeleteFile, readOnly }) => {
  const [uploading, setUploading] = useState(false);
  const matched = field.multiple ? findFiles(files, docName) : (findFile(files, docName) ? [findFile(files, docName)!] : []);
  return (
    <div>
      <Upload
        accept={field.accept}
        multiple={!!field.multiple}
        showUploadList={false}
        disabled={readOnly || uploading}
        beforeUpload={async (f) => {
          setUploading(true);
          try {
            const r = await onUpload(f as File, docName);
            if (r) message.success(`${(f as File).name} 上传成功`);
            else message.error('上传失败');
          } catch (e: any) {
            message.error(e?.message || '上传失败');
          } finally {
            setUploading(false);
          }
          return false;
        }}
      >
        <Button icon={<UploadOutlined />} loading={uploading} size="small">
          {field.multiple ? '上传文件 (可多选)' : '上传文件'}
        </Button>
      </Upload>
      <div style={{ marginTop: 6 }}>
        {matched.length === 0 ? (
          <span style={{ color: '#999', fontSize: 12 }}>未上传</span>
        ) : (
          matched.map((f) => (
            <Tag key={f.id || f.doc_name + f.file_path} color="blue" style={{ marginBottom: 4 }}>
              <a
                href={`/api/handler.php?action=serveFile&path=${encodeURIComponent(f.file_path || '')}`}
                target="_blank"
                rel="noopener noreferrer"
                style={{ marginRight: 4 }}
              ><EyeOutlined /> {f.file_name || '已上传'}</a>
              {!readOnly ? (
                <Popconfirm title="删除？" onConfirm={() => onDeleteFile(f)}>
                  <DeleteOutlined style={{ color: '#ff4d4f', cursor: 'pointer' }} />
                </Popconfirm>
              ) : null}
            </Tag>
          ))
        )}
      </div>
    </div>
  );
};

// 决定字段在两列布局里占几列：宽控件占满 24，紧凑控件占 12
const colSpanFor = (f: Field): number => {
  if (['textarea', 'list', 'radio', 'file'].includes(f.type)) return 24;
  return 12;
};

// ========== Phase 1: 公司基础信息 ==========
const CompanyPhase: React.FC<{
  phase: Phase;
  data: FormData;
  files: DocFile[];
  onChange: (d: FormData) => void;
  onUpload: SchemaRendererProps['onUpload'];
  onDeleteFile: SchemaRendererProps['onDeleteFile'];
  readOnly?: boolean;
}> = ({ phase, data, files, onChange, onUpload, onDeleteFile, readOnly }) => {
  const phaseData = data?.[phase.id] || {};
  return (
    <div>
      {(phase.sections || []).map((sec) => {
        const sectionData = phaseData?.[sec.id] || {};
        return (
          <Card key={sec.id} title={sec.title} size="small" style={{ marginBottom: 16 }}>
            <Form layout="vertical">
              <Row gutter={[16, 0]}>
                {sec.fields.map((f) => {
                  if (f.hidden) return null;
                  if (!evalVisible(f, sectionData)) return null;
                  const span = colSpanFor(f);
                  if (f.type === 'file') {
                    return (
                      <Col span={span} key={f.key}>
                        <Form.Item label={<>{f.label}{f.required ? <span style={{ color: '#ff4d4f' }}>*</span> : null}</>} extra={f.help}>
                          <FileSlot
                            field={f}
                            docName={companyFileKey(sec.id, f.key)}
                            files={files}
                            onUpload={onUpload}
                            onDeleteFile={onDeleteFile}
                            readOnly={readOnly}
                          />
                        </Form.Item>
                      </Col>
                    );
                  }
                  return (
                    <Col span={span} key={f.key}>
                      <Form.Item label={<>{f.label}{f.required ? <span style={{ color: '#ff4d4f' }}>*</span> : null}</>} extra={f.help}>
                        <FieldRenderer
                          field={f}
                          value={sectionData[f.key]}
                          onChange={(v) => onChange(setIn(data, [phase.id, sec.id, f.key], v))}
                          scopeData={sectionData}
                          readOnly={readOnly}
                        />
                      </Form.Item>
                    </Col>
                  );
                })}
              </Row>
            </Form>
          </Card>
        );
      })}
    </div>
  );
};

// ========== Phase 2: 主体登记 ==========
const SubjectsPhase: React.FC<{
  phase: Phase;
  data: FormData;
  files: DocFile[];
  onChange: (d: FormData) => void;
  onUpload: SchemaRendererProps['onUpload'];
  onDeleteFile: SchemaRendererProps['onDeleteFile'];
  readOnly?: boolean;
}> = ({ phase, data, files, onChange, onUpload, onDeleteFile, readOnly }) => {
  const subjects = getSubjects(data);
  const companyKind = data?.phase_company?.company_basic?.company_kind;
  const allowedTypes = (phase.subjectTypes || []).filter((st) => !companyKind || st.allowedFor.includes(companyKind));

  const updateSubject = (id: string, patch: Partial<Subject>) => {
    onChange(withSubjects(data, subjects.map((s) => (s.id === id ? { ...s, ...patch } : s))));
  };
  const removeSubject = (id: string) => {
    onChange(withSubjects(data, subjects.filter((s) => s.id !== id)));
  };
  const addSubject = (type: string) => {
    const id = genSubjectId();
    onChange(withSubjects(data, [...subjects, { id, type }]));
  };

  return (
    <div>
      {!companyKind ? (
        <Card size="small" style={{ marginBottom: 16, background: '#fff7e6', borderColor: '#ffd591' }}>
          <span style={{ color: '#d46b08' }}>请先在「第一阶段 · 公司基础信息」选择公司性质 (PMA / PMDN)，才能登记主体。</span>
        </Card>
      ) : null}
      {allowedTypes.map((st) => {
        const items = subjects.filter((s) => s.type === st.type);
        const isEmpty = items.length === 0;
        return (
          <Card
            key={st.type}
            title={<span>{st.label} <Tag color={isEmpty ? 'default' : 'blue'}>{items.length}</Tag></span>}
            size="small"
            style={{ marginBottom: 8 }}
            bodyStyle={isEmpty ? { display: 'none' } : undefined}
            extra={!readOnly && companyKind ? <Button size="small" type="primary" icon={<PlusOutlined />} onClick={() => addSubject(st.type)}>添加</Button> : null}
          >
            {items.map((subj, idx) => (
              <Card key={subj.id} type="inner" size="small" title={`#${idx + 1} ${subjectDisplayName(subj)}`}
                extra={!readOnly ? <Popconfirm title="删除该主体？" onConfirm={() => removeSubject(subj.id)}><Button danger size="small" icon={<DeleteOutlined />} /></Popconfirm> : null}
                style={{ marginBottom: 12 }}
              >
                <Form layout="vertical">
                  <Row gutter={[16, 0]}>
                    {/* primaryDocs：主证件文件上传，配 ocr 时上传后自动识别填字段（占满 24） */}
                    {(st.primaryDocs || []).map((pd) => (
                      <Col span={24} key={pd.key}>
                        <Form.Item label={<>{pd.label}{pd.required ? <span style={{ color: '#ff4d4f' }}>*</span> : null}{pd.ocr ? <Tag color="purple" style={{ marginLeft: 6 }}>AI 识别</Tag> : null}</>} extra={pd.help || (pd.ocr ? '上传后系统会尝试自动识别字段，请核对结果' : '')}>
                          <FileSlot
                            field={pd}
                            docName={subjectFileKey(subj.id, pd.key)}
                            files={files}
                            readOnly={readOnly}
                            onUpload={async (file, docName) => {
                              // 护照专属：上传前先 OCR，检查有效期 < 180 天则弹确认
                              let preOcrResult: any = null;
                              if (pd.ocr?.model === 'passport_mrz' && file.type.startsWith('image/')) {
                                try {
                                  message.loading({ content: '正在识别护照有效期...', key: 'pre_ocr_' + subj.id, duration: 0 });
                                  preOcrResult = await runOCR(file, pd.ocr);
                                  message.destroy('pre_ocr_' + subj.id);
                                } catch (e) { message.destroy('pre_ocr_' + subj.id); }

                                const expiryStr = preOcrResult?.extracted?.passport_expiry;
                                if (expiryStr) {
                                  const expiryDate = new Date(expiryStr);
                                  const days = Math.floor((expiryDate.getTime() - Date.now()) / 86400000);
                                  if (days < 180) {
                                    const ok = await new Promise<boolean>((resolve) => {
                                      Modal.confirm({
                                        title: days < 0 ? '⚠ 护照已过期' : '⚠ 护照有效期不足 180 天',
                                        content: (
                                          <div style={{ lineHeight: 1.8 }}>
                                            <div>护照有效期：<b>{expiryStr}</b></div>
                                            <div>距今：<b style={{ color: days < 0 ? '#cf1322' : '#fa8c16' }}>{days < 0 ? `已过期 ${-days} 天` : `还有 ${days} 天`}</b></div>
                                            <div style={{ marginTop: 8, color: '#666', fontSize: 12 }}>
                                              印尼公司注册要求护照有效期 ≥ 6 个月（180 天）。
                                              {days < 0 ? '此护照已过期，无法用于注册。' : '此护照可能不被受理。'}
                                            </div>
                                          </div>
                                        ),
                                        okText: '仍然上传',
                                        cancelText: '取消',
                                        okButtonProps: { danger: true },
                                        onOk: () => resolve(true),
                                        onCancel: () => resolve(false),
                                      });
                                    });
                                    if (!ok) {
                                      message.info('已取消上传');
                                      return null;
                                    }
                                  }
                                }
                              }

                              const uploaded = await onUpload(file, docName);
                              // 上传成功后填字段（护照已经 OCR 过了，复用结果；其他类型现在跑）
                              if (uploaded && pd.ocr && file.type.startsWith('image/')) {
                                try {
                                  let r = preOcrResult;
                                  if (!r) {
                                    message.loading({ content: 'AI 识别中...', key: 'ocr_' + subj.id, duration: 0 });
                                    r = await runOCR(file, pd.ocr);
                                    message.destroy('ocr_' + subj.id);
                                  }
                                  if (r && Object.keys(r.extracted).length > 0) {
                                    const patch: any = {};
                                    for (const [k, v] of Object.entries(r.extracted)) {
                                      if (subj[k] === undefined || subj[k] === '') patch[k] = v;
                                    }
                                    if (Object.keys(patch).length > 0) {
                                      updateSubject(subj.id, patch);
                                      message.success(`AI 自动填充 ${Object.keys(patch).length} 个字段，请核对`);
                                    } else {
                                      message.info(r.summary || '字段已存在，跳过自动填充');
                                    }
                                  } else if (r) {
                                    message.warning(r.summary);
                                  }
                                } catch (e: any) {
                                  message.destroy('ocr_' + subj.id);
                                  message.warning('OCR 识别失败：' + (e?.message || e));
                                }
                              }
                              return uploaded;
                            }}
                            onDeleteFile={onDeleteFile}
                          />
                        </Form.Item>
                      </Col>
                    ))}
                    {/* 普通字段两列布局 */}
                    {(st.fields || []).map((f) => {
                      if (!evalVisible(f, subj)) return null;
                      // subjectRef / subjectList 占满 24
                      const span = (f.type === 'subjectRef' || f.type === 'subjectList') ? 24 : colSpanFor(f);
                      if (f.type === 'subjectRef') {
                        const candidates = subjects.filter((s) => (f.subjectTypes || []).includes(s.type));
                        return (
                          <Col span={span} key={f.key}>
                            <Form.Item label={<>{f.label}{f.required ? <span style={{ color: '#ff4d4f' }}>*</span> : null}</>} extra={f.help}>
                              <Select
                                disabled={readOnly}
                                value={subj[f.key]}
                                onChange={(v) => updateSubject(subj.id, { [f.key]: v })}
                                options={candidates.map((c) => ({ label: subjectDisplayName(c, allowedTypes.find((t) => t.type === c.type)?.label), value: c.id }))}
                                placeholder="从已登记主体中选择"
                                style={{ width: '100%' }}
                                allowClear
                              />
                            </Form.Item>
                          </Col>
                        );
                      }
                      if (f.type === 'subjectList') {
                        const candidates = subjects.filter((s) => (f.subjectTypes || []).includes(s.type));
                        const selected: string[] = subj[f.key] || [];
                        return (
                          <Col span={span} key={f.key}>
                            <Form.Item label={<>{f.label}{f.required ? <span style={{ color: '#ff4d4f' }}>*</span> : null}</>} extra={f.help}>
                              <Select
                                disabled={readOnly}
                                mode="multiple"
                                value={selected}
                                onChange={(vs) => updateSubject(subj.id, { [f.key]: vs })}
                                options={candidates.map((c) => ({ label: subjectDisplayName(c, allowedTypes.find((t) => t.type === c.type)?.label), value: c.id }))}
                                placeholder="多选已登记主体"
                                style={{ width: '100%' }}
                              />
                            </Form.Item>
                          </Col>
                        );
                      }
                      return (
                        <Col span={span} key={f.key}>
                          <Form.Item label={<>{f.label}{f.required ? <span style={{ color: '#ff4d4f' }}>*</span> : null}</>} extra={f.help}>
                            <FieldRenderer
                              field={f}
                              value={subj[f.key]}
                              onChange={(v) => updateSubject(subj.id, { [f.key]: v })}
                              readOnly={readOnly}
                            />
                          </Form.Item>
                        </Col>
                      );
                    })}
                  </Row>
                </Form>
              </Card>
            ))}
          </Card>
        );
      })}
    </div>
  );
};

// ========== Phase 3: 角色分配 ==========
const RolesPhase: React.FC<{
  phase: Phase;
  data: FormData;
  onChange: (d: FormData) => void;
  readOnly?: boolean;
}> = ({ phase, data, onChange, readOnly }) => {
  const subjects = getSubjects(data);
  const phaseData = data?.[phase.id] || {};

  return (
    <div>
      {(phase.sections || []).map((sec) => {
        const items: any[] = phaseData?.[sec.id] || [];
        const allowedSubjects = subjects.filter((s) => (sec.subjectTypes || []).includes(s.type));
        const usedIds = new Set(items.map((i) => i.subject_id));
        const candidatesNotUsed = allowedSubjects.filter((s) => !usedIds.has(s.id));

        const update = (next: any[]) => onChange(setIn(data, [phase.id, sec.id], next));

        return (
          <Card key={sec.id} title={<span>{sec.title} <Tag>{items.length}</Tag>{sec.minItems ? <span style={{ color: '#999', fontSize: 12, marginLeft: 6 }}>至少 {sec.minItems} 项</span> : null}</span>}
            size="small" style={{ marginBottom: 16 }}>
            {items.length === 0 ? <Empty description="尚未分配" image={Empty.PRESENTED_IMAGE_SIMPLE} /> : null}
            {items.map((it, idx) => {
              const subj = subjects.find((s) => s.id === it.subject_id);
              return (
                <Card key={idx} type="inner" size="small" title={`#${idx + 1} ${subj ? subjectDisplayName(subj) : '(主体已删除)'}`}
                  extra={!readOnly ? <Popconfirm title="移除？" onConfirm={() => update(items.filter((_, i) => i !== idx))}><Button danger size="small" icon={<DeleteOutlined />} /></Popconfirm> : null}
                  style={{ marginBottom: 8 }}
                >
                  <Form layout="vertical">
                    {(sec.extraFields || []).map((ef) => (
                      <Form.Item key={ef.key} label={<>{ef.label}{ef.required ? <span style={{ color: '#ff4d4f' }}>*</span> : null}</>} extra={ef.help}>
                        <FieldRenderer
                          field={ef}
                          value={it[ef.key]}
                          onChange={(v) => {
                            const next = [...items];
                            next[idx] = { ...it, [ef.key]: v };
                            update(next);
                          }}
                          readOnly={readOnly}
                        />
                      </Form.Item>
                    ))}
                  </Form>
                </Card>
              );
            })}
            {!readOnly ? (
              <Space>
                <Select
                  placeholder={candidatesNotUsed.length === 0 ? '没有可添加的主体' : sec.addLabel || '+ 添加'}
                  disabled={candidatesNotUsed.length === 0}
                  value={undefined}
                  style={{ width: 280 }}
                  options={candidatesNotUsed.map((c) => ({ label: subjectDisplayName(c), value: c.id }))}
                  onChange={(v) => update([...items, { subject_id: v }])}
                />
              </Space>
            ) : null}
          </Card>
        );
      })}
    </div>
  );
};

// KBLI 联动搜索：输入数字 / 印尼文 / 中文都能搜，选中即填表
const KbliAutoComplete: React.FC<{
  value: string;
  onSelect: (row: any) => void;
  onTextChange: (v: string) => void;
  disabled?: boolean;
}> = ({ value, onSelect, onTextChange, disabled }) => {
  const [options, setOptions] = useState<any[]>([]);
  const [loading, setLoading] = useState(false);
  const debTimer = useRef<any>(null);

  const search = (q: string) => {
    if (debTimer.current) clearTimeout(debTimer.current);
    if (!q) { setOptions([]); return; }
    debTimer.current = setTimeout(async () => {
      setLoading(true);
      try {
        const { searchKbli } = await import('@/services/api');
        const r: any = await searchKbli(q);
        if (r?.success && Array.isArray(r.data)) setOptions(r.data);
      } catch (e) { /* ignore */ }
      finally { setLoading(false); }
    }, 300);
  };

  return (
    <AutoComplete
      disabled={disabled}
      value={value}
      onChange={(v) => onTextChange((v || '').toString())}
      onSearch={search}
      style={{ width: '100%' }}
      placeholder="输入 5 位编码 / 印尼文 / 中文搜索"
      notFoundContent={loading ? '搜索中...' : '无结果（也可手填）'}
      options={options.map((o) => {
        const isCategory = (o.code || '').length < 5;
        return {
          value: o.code,
          label: (
            <div style={{ lineHeight: 1.4 }}>
              <div>
                <Tag color={isCategory ? 'default' : 'blue'} style={{ marginRight: 4 }}>{o.code}</Tag>
                <span style={{ fontWeight: 600 }}>{o.title_zh || o.title}</span>
                {isCategory ? (
                  <Tag color="purple" style={{ marginLeft: 6 }}>类别（{o.code.length} 位）</Tag>
                ) : null}
                {!isCategory && o.risk_level ? (
                  <Tag color={
                    o.risk_level === 'tinggi' ? 'red' :
                    o.risk_level === 'menengah_tinggi' ? 'orange' :
                    o.risk_level === 'menengah' ? 'gold' : 'green'
                  } style={{ marginLeft: 6 }}>{o.risk_level}</Tag>
                ) : null}
              </div>
              {o.title_zh && o.title ? <div style={{ fontSize: 12, color: '#999' }}>{o.title}</div> : null}
              {isCategory ? <div style={{ fontSize: 11, color: '#722ed1' }}>提示：仅 5 位 leaf 码可填入注册表，请继续输入更具体编号</div> : null}
            </div>
          ),
          rawData: o,
          disabled: isCategory,
        };
      })}
      onSelect={(_, option: any) => {
        if (option?.rawData && !option.disabled) onSelect(option.rawData);
      }}
      filterOption={false}
    />
  );
};

// ========== Phase 4: KBLI ==========
const KbliPhase: React.FC<{
  phase: Phase;
  data: FormData;
  onChange: (d: FormData) => void;
  readOnly?: boolean;
}> = ({ phase, data, onChange, readOnly }) => {
  const items: any[] = data?.[phase.id] || [];
  const update = (next: any[]) => onChange(setIn(data, [phase.id], next));
  const min = phase.minItems || 0, max = phase.maxItems || 99;

  // 应用一条 KBLI 记录到表单项
  const applyKbliRow = (row: any, idx: number, currentItem: any) => {
    const next = [...items];
    next[idx] = {
      ...currentItem,
      code: row.code,
      title: row.title || currentItem.title || '',
      title_zh: row.title_zh || '',
      risk_level: row.risk_level || '',
      description: row.description || currentItem.description || '',
    };
    update(next);
  };

  // 失焦精确查（5 位）
  const lookupKbli = async (code: string, idx: number, currentItem: any) => {
    if (!/^\d{5}$/.test(code)) return;
    try {
      const { getKbliEntry } = await import('@/services/api');
      const r: any = await getKbliEntry(code);
      if (r?.success && r.data) applyKbliRow(r.data, idx, currentItem);
    } catch (e) { /* ignore */ }
  };

  return (
    <div>
      <div style={{ marginBottom: 8, padding: '6px 10px', background: '#e6f4ff', border: '1px solid #91caff', borderRadius: 4, fontSize: 12, color: '#0050b3' }}>
        提示：填写 5 位 KBLI 编码后，系统会自动查字典反填行业标题和风险等级。
        若字典里没有该编码，请手填 title 和 type。完整 KBLI 列表见 <a href="https://oss.go.id/informasi/kbli-berbasis-risiko" target="_blank" rel="noreferrer">OSS 官网</a>。
      </div>
      {items.map((it, idx) => (
        <Card key={idx} type="inner" size="small"
          title={
            <Space>
              <span>KBLI #{idx + 1}</span>
              {it.risk_level ? <Tag color={
                it.risk_level === 'tinggi' ? 'red' :
                it.risk_level === 'menengah_tinggi' ? 'orange' :
                it.risk_level === 'menengah' ? 'gold' : 'green'
              }>{it.risk_level}</Tag> : null}
              {it.title_zh ? <Tag color="cyan">{it.title_zh}</Tag> : null}
            </Space>
          }
          extra={!readOnly && items.length > min ? <Popconfirm title="删除？" onConfirm={() => update(items.filter((_, i) => i !== idx))}><Button danger size="small" icon={<DeleteOutlined />} /></Popconfirm> : null}
          style={{ marginBottom: 8 }}
        >
          <Form layout="vertical">
            <Row gutter={[16, 0]}>
              {(phase.itemFields || []).map((f) => {
                if (f.hidden) return null;
                if (f.key === 'code') {
                  return (
                    <Col span={24} key={f.key}>
                      <Form.Item label={<>{f.label}{f.required ? <span style={{ color: '#ff4d4f' }}>*</span> : null}<Tag color="purple" style={{ marginLeft: 6 }}>实时搜索</Tag></>} extra={f.help || '联动搜索：键入编码 / 印尼文 / 中文，命中后回填行业标题与风险等级'}>
                        <KbliAutoComplete
                          disabled={readOnly}
                          value={it.code || ''}
                          onTextChange={(v) => {
                            const next = [...items];
                            next[idx] = { ...it, code: v };
                            update(next);
                          }}
                          onSelect={(row) => applyKbliRow(row, idx, it)}
                        />
                      </Form.Item>
                    </Col>
                  );
                }
                // KBLI 子字段统一两列（title + type 一行排），radio 也强制 12
                return (
                  <Col span={12} key={f.key}>
                    <Form.Item label={<>{f.label}{f.required ? <span style={{ color: '#ff4d4f' }}>*</span> : null}</>} extra={f.help}>
                      <FieldRenderer
                        field={f}
                        value={it[f.key]}
                        onChange={(v) => {
                          const next = [...items];
                          next[idx] = { ...it, [f.key]: v };
                          update(next);
                        }}
                        readOnly={readOnly}
                      />
                    </Form.Item>
                  </Col>
                );
              })}
            </Row>
          </Form>
        </Card>
      ))}
      {!readOnly && items.length < max ? (
        <Button icon={<PlusOutlined />} onClick={() => update([...items, {}])}>{phase.addLabel || '+ 添加'}</Button>
      ) : null}
    </div>
  );
};

// ========== 主入口 ==========
const SchemaRenderer: React.FC<SchemaRendererProps> = (props) => {
  const { schema, data, files, onChange, onUpload, onDeleteFile, readOnly } = props;
  const [activePhase, setActivePhase] = useState(schema.phases?.[0]?.id || '');

  return (
    <div>
      <Tabs
        activeKey={activePhase}
        onChange={setActivePhase}
        items={schema.phases.map((phase) => ({
          key: phase.id,
          label: phase.title,
          children: (
            <div>
              {phase.description ? <div style={{ color: '#666', fontSize: 12, marginBottom: 12 }}>{phase.description}</div> : null}
              {phase.id === 'phase_company' || phase.sections ? (
                phase.id === 'phase_roles' ? (
                  <RolesPhase phase={phase} data={data} onChange={onChange} readOnly={readOnly} />
                ) : (
                  <CompanyPhase phase={phase} data={data} files={files} onChange={onChange} onUpload={onUpload} onDeleteFile={onDeleteFile} readOnly={readOnly} />
                )
              ) : null}
              {phase.id === 'phase_subjects' ? (
                <SubjectsPhase phase={phase} data={data} files={files} onChange={onChange} onUpload={onUpload} onDeleteFile={onDeleteFile} readOnly={readOnly} />
              ) : null}
              {phase.id === 'phase_kbli' ? (
                <KbliPhase phase={phase} data={data} onChange={onChange} readOnly={readOnly} />
              ) : null}
            </div>
          ),
        }))}
      />
    </div>
  );
};

export default SchemaRenderer;
export type { Schema, FormData, DocFile } from './types';
export { computeProgress, validateBusinessRules } from './utils';
