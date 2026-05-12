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
  evalVisible, setIn, genSubjectId, companyFileKey, subjectFileKey, rolesFileKey,
  findFile, findFiles, getSubjects, withSubjects, subjectDisplayName, pickLabel,
} from './utils';
import { runOCR } from './ocr';

// SchemaRenderer 自带 UI 文案字典（不依赖外部 i18n）
const UI: Record<string, Record<'zh' | 'en' | 'id', string>> = {
  add: { zh: '添加', en: 'Add', id: 'Tambah' },
  delete: { zh: '删除？', en: 'Delete?', id: 'Hapus?' },
  uploadFile: { zh: '上传文件', en: 'Upload', id: 'Unggah' },
  uploadMulti: { zh: '上传文件 (可多选)', en: 'Upload (multiple)', id: 'Unggah (multipel)' },
  notUploaded: { zh: '未上传', en: 'Not uploaded', id: 'Belum diunggah' },
  uploaded: { zh: '已上传', en: 'Uploaded', id: 'Telah diunggah' },
  searchPlaceholder: { zh: '输入 5 位编码 / 印尼文 / 中文搜索', en: 'Search by KBLI code or text', id: 'Cari kode KBLI atau teks' },
  searching: { zh: '搜索中...', en: 'Searching...', id: 'Mencari...' },
  noResult: { zh: '无结果（也可手填）', en: 'No results (manual entry OK)', id: 'Tidak ada hasil (boleh isi manual)' },
  realtime: { zh: '实时搜索', en: 'Live Search', id: 'Pencarian Langsung' },
  category: { zh: '类别', en: 'Category', id: 'Kategori' },
  categoryHint: { zh: '提示：仅 5 位 leaf 码可填入注册表，请继续输入更具体编号', en: 'Tip: only 5-digit leaf codes can be saved; type more specific code', id: 'Tip: hanya kode 5 digit yang dapat disimpan; ketik kode lebih spesifik' },
  pickFirst: { zh: '请先在「第一阶段 · 公司基础信息」选择公司性质 (PMA / PMDN)，才能登记主体。', en: 'Please select company type (PMA/PMDN) in Phase 1 first, before registering subjects.', id: 'Pilih dulu jenis perusahaan (PMA/PMDN) di Tahap 1 sebelum mendaftarkan subjek.' },
  notRegistered: { zh: '尚未登记', en: 'Not registered', id: 'Belum terdaftar' },
  removeSubject: { zh: '删除该主体？', en: 'Delete this subject?', id: 'Hapus subjek ini?' },
  notAssigned: { zh: '尚未分配', en: 'Not assigned', id: 'Belum ditugaskan' },
  remove: { zh: '移除？', en: 'Remove?', id: 'Hapus?' },
  selectFromRegistry: { zh: '从已登记主体中选择', en: 'Select from registered subjects', id: 'Pilih dari subjek terdaftar' },
  selectMultiRegistry: { zh: '多选已登记主体', en: 'Select multiple subjects', id: 'Pilih beberapa subjek' },
  noCandidate: { zh: '没有可添加的主体', en: 'No subjects available', id: 'Tidak ada subjek tersedia' },
  atLeast: { zh: '至少', en: 'min', id: 'min' },
  items: { zh: '项', en: 'items', id: 'item' },
  oneRequired: { zh: '至少需要', en: 'requires at least', id: 'memerlukan minimal' },
  aiOcr: { zh: 'AI 识别', en: 'AI OCR', id: 'OCR AI' },
  aiOcrHint: { zh: '上传后系统会尝试自动识别字段，请核对结果', en: 'Auto field-extraction after upload, please verify', id: 'Ekstraksi otomatis setelah unggah, harap verifikasi' },
  recognizing: { zh: 'AI 识别中...', en: 'AI recognizing...', id: 'OCR berjalan...' },
  preCheckPassport: { zh: '正在识别护照有效期...', en: 'Checking passport expiry...', id: 'Memeriksa masa berlaku paspor...' },
  passportExpired: { zh: '⚠ 护照已过期', en: '⚠ Passport expired', id: '⚠ Paspor kedaluwarsa' },
  passportShort: { zh: '⚠ 护照有效期不足 180 天', en: '⚠ Passport expires within 180 days', id: '⚠ Paspor kurang dari 180 hari' },
  passportExpiry: { zh: '护照有效期', en: 'Passport expiry', id: 'Masa berlaku paspor' },
  daysToToday: { zh: '距今', en: 'From today', id: 'Dari hari ini' },
  expiredDays: { zh: '已过期 {n} 天', en: 'Expired {n} days ago', id: 'Kedaluwarsa {n} hari lalu' },
  remainingDays: { zh: '还有 {n} 天', en: '{n} days remaining', id: 'Tersisa {n} hari' },
  passportRule: { zh: '印尼公司注册要求护照有效期 ≥ 6 个月（180 天）。', en: 'Indonesian PT registration requires passport validity ≥ 6 months (180 days).', id: 'Pendaftaran PT Indonesia memerlukan masa berlaku paspor ≥ 6 bulan (180 hari).' },
  cannotUseExpired: { zh: '此护照已过期，无法用于注册。', en: 'This passport has expired and cannot be used.', id: 'Paspor ini sudah kedaluwarsa dan tidak dapat digunakan.' },
  mayBeRejected: { zh: '此护照可能不被受理。', en: 'This passport may be rejected.', id: 'Paspor ini mungkin ditolak.' },
  uploadAnyway: { zh: '仍然上传', en: 'Upload anyway', id: 'Tetap unggah' },
  cancel: { zh: '取消', en: 'Cancel', id: 'Batal' },
  uploadCancelled: { zh: '已取消上传', en: 'Upload cancelled', id: 'Unggahan dibatalkan' },
  ocrSuccess: { zh: 'AI 自动填充 {n} 个字段，请核对', en: 'AI auto-filled {n} fields, please verify', id: 'OCR mengisi {n} kolom, harap verifikasi' },
  ocrSkipped: { zh: '字段已存在，跳过自动填充', en: 'Fields already filled, skipping auto-fill', id: 'Kolom sudah terisi, lewati' },
  ocrFailed: { zh: 'OCR 识别失败：', en: 'OCR failed: ', id: 'OCR gagal: ' },
  uploadOk: { zh: '上传成功', en: 'Uploaded', id: 'Berhasil diunggah' },
  uploadFail: { zh: '上传失败', en: 'Upload failed', id: 'Gagal unggah' },
  kbliHint: { zh: '联动搜索：键入编码 / 印尼文 / 中文，命中后回填行业标题与风险等级', en: 'Live search: type code / Indonesian / Chinese; selection auto-fills title and risk level', id: 'Pencarian langsung: ketik kode / Bahasa Indonesia / Mandarin; pilih untuk mengisi otomatis' },
};
const tt = (key: string, lang: 'zh' | 'en' | 'id' = 'zh', vars?: Record<string, any>): string => {
  let s = UI[key]?.[lang] || UI[key]?.zh || key;
  if (vars) for (const [k, v] of Object.entries(vars)) s = s.replace(`{${k}}`, String(v));
  return s;
};

const { TextArea } = Input;

// ========== 单字段渲染 ==========
interface FieldRendererProps {
  field: Field;
  value: any;
  onChange: (v: any) => void;
  scopeData?: any;
  readOnly?: boolean;
  lang?: 'zh' | 'en' | 'id';
}
const FieldRenderer: React.FC<FieldRendererProps> = ({ field, value, onChange, readOnly, lang = 'zh' }) => {
  const common = { disabled: readOnly };
  const helpText = pickLabel(field, 'help', lang);
  switch (field.type) {
    case 'text':
      return <Input {...common} value={value || ''} onChange={(e) => onChange(e.target.value)} placeholder={helpText} />;
    case 'textarea':
      return <TextArea {...common} value={value || ''} onChange={(e) => onChange(e.target.value)} autoSize={{ minRows: 2, maxRows: 6 }} placeholder={helpText} />;
    case 'number':
      return (
        <InputNumber
          {...common}
          value={value}
          onChange={(v) => onChange(v)}
          style={{ width: '100%' }}
          placeholder={helpText}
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
                {pickLabel(o, 'label', lang)}
                {o.hint ? <span style={{ color: '#999', marginLeft: 6, fontSize: 12 }}>· {o.hint}</span> : ''}
              </Radio>
            ))}
          </div>
        </Radio.Group>
      );
    case 'select':
      return <Select {...common} value={value} onChange={onChange} options={(field.options || []).map((o) => ({ label: pickLabel(o, 'label', lang), value: o.value }))} style={{ width: '100%' }} />;
    case 'boolean':
      return <Checkbox {...common} checked={!!value} onChange={(e) => onChange(e.target.checked)}>{helpText}</Checkbox>;
    case 'checkboxGroup': {
      const arr: string[] = Array.isArray(value) ? value : [];
      return (
        <Checkbox.Group
          {...common}
          value={arr}
          onChange={(v) => onChange(v)}
          style={{ width: '100%' }}
        >
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '8px 16px' }}>
            {(field.options || []).map((o) => (
              <Checkbox key={o.value} value={o.value}>
                {pickLabel(o, 'label', lang)}
              </Checkbox>
            ))}
          </div>
        </Checkbox.Group>
      );
    }
    case 'secret': {
      // 后端返回 '__SECRET_SET__' 表示已存储但不暴露明文（客户门户/无权限角色）
      // 解密后的明文（admin/dispatcher/sales 等）直接显示
      const isMasked = value === '__SECRET_SET__';
      const v = isMasked ? '' : (value || '');
      return (
        <div>
          <Input.Password
            {...common}
            value={v}
            placeholder={isMasked ? (lang === 'en' ? 'Already saved (leave blank to keep)' : lang === 'id' ? 'Sudah tersimpan (kosongkan untuk pertahankan)' : '已保存（留空保持不变）') : helpText}
            onChange={(e) => onChange(e.target.value)}
          />
          {isMasked ? (
            <div style={{ fontSize: 11, color: '#888', marginTop: 2 }}>
              {lang === 'en' ? '🔒 Password is encrypted. Type a new value to overwrite.' : lang === 'id' ? '🔒 Kata sandi terenkripsi. Ketik nilai baru untuk menimpa.' : '🔒 密码已加密保存。输入新值则覆盖，留空保持不变。'}
            </div>
          ) : null}
        </div>
      );
    }
    case 'list': {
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
                <Button type="link" danger size="small" icon={<DeleteOutlined />} onClick={() => onChange(arr.filter((_, idx) => idx !== i))}>{lang === 'en' ? 'Remove' : lang === 'id' ? 'Hapus' : '删除'}</Button>
              ) : null}
            </Space>
          ))}
          {!readOnly && arr.length < max ? (
            <Button size="small" icon={<PlusOutlined />} onClick={() => onChange([...arr, ''])}>{tt('add', lang)}</Button>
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
  lang?: 'zh' | 'en' | 'id';
}
const FileSlot: React.FC<FileSlotProps> = ({ field, docName, files, onUpload, onDeleteFile, readOnly, lang = 'zh' }) => {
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
          {field.multiple ? tt('uploadMulti', lang) : tt('uploadFile', lang)}
        </Button>
      </Upload>
      <div style={{ marginTop: 6 }}>
        {matched.length === 0 ? (
          <span style={{ color: '#999', fontSize: 12 }}>{tt('notUploaded', lang)}</span>
        ) : (
          matched.map((f) => (
            <Tag key={f.id || f.doc_name + f.file_path} color="blue" style={{ marginBottom: 4 }}>
              <a
                href={`/api/handler.php?action=serveFile&path=${encodeURIComponent(f.file_path || '')}`}
                target="_blank"
                rel="noopener noreferrer"
                style={{ marginRight: 4 }}
              ><EyeOutlined /> {f.file_name || tt('uploaded', lang)}</a>
              {!readOnly ? (
                <Popconfirm title={tt('delete', lang)} onConfirm={() => onDeleteFile(f)}>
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
  if (['textarea', 'list', 'radio', 'file', 'checkboxGroup'].includes(f.type)) return 24;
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
  lang?: 'zh' | 'en' | 'id';
}> = ({ phase, data, files, onChange, onUpload, onDeleteFile, readOnly, lang = 'zh' }) => {
  const phaseData = data?.[phase.id] || {};
  return (
    <div>
      {(phase.sections || []).map((sec) => {
        const sectionData = phaseData?.[sec.id] || {};
        // section 级 visibleWhen：基于 phaseData 解析
        if (sec.visibleWhen) {
          const fakeField: any = { visibleWhen: sec.visibleWhen };
          if (!evalVisible(fakeField, phaseData, phaseData)) return null;
        }
        return (
          <Card key={sec.id} title={pickLabel(sec, 'title', lang)} size="small" style={{ marginBottom: 16 }}>
            <Form layout="vertical">
              <Row gutter={[16, 0]}>
                {sec.fields.map((f) => {
                  if (f.hidden) return null;
                  if (!evalVisible(f, sectionData, phaseData)) return null;
                  const span = colSpanFor(f);
                  const lbl = pickLabel(f, 'label', lang);
                  const help = pickLabel(f, 'help', lang);
                  if (f.type === 'file') {
                    return (
                      <Col span={span} key={f.key}>
                        <Form.Item label={<>{lbl}{f.required ? <span style={{ color: '#ff4d4f' }}>*</span> : null}</>} extra={help}>
                          <FileSlot
                            field={f}
                            docName={companyFileKey(sec.id, f.key)}
                            files={files}
                            onUpload={onUpload}
                            onDeleteFile={onDeleteFile}
                            readOnly={readOnly}
                            lang={lang}
                          />
                        </Form.Item>
                      </Col>
                    );
                  }
                  return (
                    <Col span={span} key={f.key}>
                      <Form.Item label={<>{lbl}{f.required ? <span style={{ color: '#ff4d4f' }}>*</span> : null}</>} extra={help}>
                        <FieldRenderer
                          field={f}
                          value={sectionData[f.key]}
                          onChange={(v) => onChange(setIn(data, [phase.id, sec.id, f.key], v))}
                          scopeData={sectionData}
                          readOnly={readOnly}
                          lang={lang}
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
  lang?: 'zh' | 'en' | 'id';
}> = ({ phase, data, files, onChange, onUpload, onDeleteFile, readOnly, lang = 'zh' }) => {
  const subjects = getSubjects(data);
  // 兼容公司变更 schema：target_company_kind 仅在勾选"公司性质变更"时显示，
  // 否则按 current_company_kind 视为不变
  const companyKind = data?.phase_company?.company_basic?.company_kind
    || data?.phase_company?.target_company_kind?.company_kind
    || data?.phase_company?.current_company?.current_company_kind;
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
          <span style={{ color: '#d46b08' }}>{tt('pickFirst', lang)}</span>
        </Card>
      ) : null}
      {allowedTypes.map((st) => {
        const items = subjects.filter((s) => s.type === st.type);
        const isEmpty = items.length === 0;
        return (
          <Card
            key={st.type}
            title={<span>{pickLabel(st, 'label', lang)} <Tag color={isEmpty ? 'default' : 'blue'}>{items.length}</Tag></span>}
            size="small"
            style={{ marginBottom: 8 }}
            bodyStyle={isEmpty ? { display: 'none' } : undefined}
            extra={!readOnly && companyKind ? <Button size="small" type="primary" icon={<PlusOutlined />} onClick={() => addSubject(st.type)}>{tt('add', lang)}</Button> : null}
          >
            {items.map((subj, idx) => (
              <Card key={subj.id} type="inner" size="small" title={`#${idx + 1} ${subjectDisplayName(subj)}`}
                extra={!readOnly ? <Popconfirm title={tt('removeSubject', lang)} onConfirm={() => removeSubject(subj.id)}><Button danger size="small" icon={<DeleteOutlined />} /></Popconfirm> : null}
                style={{ marginBottom: 12 }}
              >
                <Form layout="vertical">
                  <Row gutter={[16, 0]}>
                    {(st.primaryDocs || []).map((pd) => (
                      <Col span={24} key={pd.key}>
                        <Form.Item label={<>{pickLabel(pd, 'label', lang)}{pd.required ? <span style={{ color: '#ff4d4f' }}>*</span> : null}{pd.ocr ? <Tag color="purple" style={{ marginLeft: 6 }}>{tt('aiOcr', lang)}</Tag> : null}</>} extra={pickLabel(pd, 'help', lang) || (pd.ocr ? tt('aiOcrHint', lang) : '')}>
                          <FileSlot
                            field={pd}
                            docName={subjectFileKey(subj.id, pd.key)}
                            files={files}
                            readOnly={readOnly}
                            lang={lang}
                            onUpload={async (file, docName) => {
                              let preOcrResult: any = null;
                              if (pd.ocr?.model === 'passport_mrz' && file.type.startsWith('image/')) {
                                try {
                                  message.loading({ content: tt('preCheckPassport', lang), key: 'pre_ocr_' + subj.id, duration: 0 });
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
                                        title: days < 0 ? tt('passportExpired', lang) : tt('passportShort', lang),
                                        content: (
                                          <div style={{ lineHeight: 1.8 }}>
                                            <div>{tt('passportExpiry', lang)}：<b>{expiryStr}</b></div>
                                            <div>{tt('daysToToday', lang)}：<b style={{ color: days < 0 ? '#cf1322' : '#fa8c16' }}>{days < 0 ? tt('expiredDays', lang, { n: -days }) : tt('remainingDays', lang, { n: days })}</b></div>
                                            <div style={{ marginTop: 8, color: '#666', fontSize: 12 }}>
                                              {tt('passportRule', lang)}
                                              {days < 0 ? tt('cannotUseExpired', lang) : tt('mayBeRejected', lang)}
                                            </div>
                                          </div>
                                        ),
                                        okText: tt('uploadAnyway', lang),
                                        cancelText: tt('cancel', lang),
                                        okButtonProps: { danger: true },
                                        onOk: () => resolve(true),
                                        onCancel: () => resolve(false),
                                      });
                                    });
                                    if (!ok) {
                                      message.info(tt('uploadCancelled', lang));
                                      return null;
                                    }
                                  }
                                }
                              }

                              const uploaded = await onUpload(file, docName);
                              if (uploaded && pd.ocr && file.type.startsWith('image/')) {
                                try {
                                  let r = preOcrResult;
                                  if (!r) {
                                    message.loading({ content: tt('recognizing', lang), key: 'ocr_' + subj.id, duration: 0 });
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
                                      message.success(tt('ocrSuccess', lang, { n: Object.keys(patch).length }));
                                    } else {
                                      message.info(r.summary || tt('ocrSkipped', lang));
                                    }
                                  } else if (r) {
                                    message.warning(r.summary);
                                  }
                                } catch (e: any) {
                                  message.destroy('ocr_' + subj.id);
                                  message.warning(tt('ocrFailed', lang) + (e?.message || e));
                                }
                              }
                              return uploaded;
                            }}
                            onDeleteFile={onDeleteFile}
                          />
                        </Form.Item>
                      </Col>
                    ))}
                    {(st.fields || []).map((f) => {
                      if (!evalVisible(f, subj)) return null;
                      const span = (f.type === 'subjectRef' || f.type === 'subjectList') ? 24 : colSpanFor(f);
                      const lbl = pickLabel(f, 'label', lang);
                      const help = pickLabel(f, 'help', lang);
                      if (f.type === 'subjectRef') {
                        const candidates = subjects.filter((s) => (f.subjectTypes || []).includes(s.type));
                        return (
                          <Col span={span} key={f.key}>
                            <Form.Item label={<>{lbl}{f.required ? <span style={{ color: '#ff4d4f' }}>*</span> : null}</>} extra={help}>
                              <Select
                                disabled={readOnly}
                                value={subj[f.key]}
                                onChange={(v) => updateSubject(subj.id, { [f.key]: v })}
                                options={candidates.map((c) => ({ label: subjectDisplayName(c, pickLabel(allowedTypes.find((t) => t.type === c.type), 'label', lang)), value: c.id }))}
                                placeholder={tt('selectFromRegistry', lang)}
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
                            <Form.Item label={<>{lbl}{f.required ? <span style={{ color: '#ff4d4f' }}>*</span> : null}</>} extra={help}>
                              <Select
                                disabled={readOnly}
                                mode="multiple"
                                value={selected}
                                onChange={(vs) => updateSubject(subj.id, { [f.key]: vs })}
                                options={candidates.map((c) => ({ label: subjectDisplayName(c, pickLabel(allowedTypes.find((t) => t.type === c.type), 'label', lang)), value: c.id }))}
                                placeholder={tt('selectMultiRegistry', lang)}
                                style={{ width: '100%' }}
                              />
                            </Form.Item>
                          </Col>
                        );
                      }
                      return (
                        <Col span={span} key={f.key}>
                          <Form.Item label={<>{lbl}{f.required ? <span style={{ color: '#ff4d4f' }}>*</span> : null}</>} extra={help}>
                            <FieldRenderer
                              field={f}
                              value={subj[f.key]}
                              onChange={(v) => updateSubject(subj.id, { [f.key]: v })}
                              readOnly={readOnly}
                              lang={lang}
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
  files: DocFile[];
  onChange: (d: FormData) => void;
  onUpload: SchemaRendererProps['onUpload'];
  onDeleteFile: SchemaRendererProps['onDeleteFile'];
  readOnly?: boolean;
  lang?: 'zh' | 'en' | 'id';
}> = ({ phase, data, files, onChange, onUpload, onDeleteFile, readOnly, lang = 'zh' }) => {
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
          <Card key={sec.id} title={<span>{pickLabel(sec, 'title', lang)} <Tag>{items.length}</Tag>{sec.minItems ? <span style={{ color: '#999', fontSize: 12, marginLeft: 6 }}>{tt('atLeast', lang)} {sec.minItems} {tt('items', lang)}</span> : null}</span>}
            size="small" style={{ marginBottom: 16 }}>
            {items.length === 0 ? <Empty description={tt('notAssigned', lang)} image={Empty.PRESENTED_IMAGE_SIMPLE} /> : null}
            {items.map((it, idx) => {
              const subj = subjects.find((s) => s.id === it.subject_id);
              return (
                <Card key={idx} type="inner" size="small" title={`#${idx + 1} ${subj ? subjectDisplayName(subj) : '-'}`}
                  extra={!readOnly ? <Popconfirm title={tt('remove', lang)} onConfirm={() => update(items.filter((_, i) => i !== idx))}><Button danger size="small" icon={<DeleteOutlined />} /></Popconfirm> : null}
                  style={{ marginBottom: 8 }}
                >
                  <Form layout="vertical">
                    {(sec.extraFields || []).map((ef) => (
                      <Form.Item key={ef.key} label={<>{pickLabel(ef, 'label', lang)}{ef.required ? <span style={{ color: '#ff4d4f' }}>*</span> : null}</>} extra={pickLabel(ef, 'help', lang)}>
                        <FieldRenderer
                          field={ef}
                          value={it[ef.key]}
                          onChange={(v) => {
                            const next = [...items];
                            next[idx] = { ...it, [ef.key]: v };
                            update(next);
                          }}
                          readOnly={readOnly}
                          lang={lang}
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
                  placeholder={candidatesNotUsed.length === 0 ? tt('noCandidate', lang) : pickLabel(sec, 'addLabel', lang) || tt('add', lang)}
                  disabled={candidatesNotUsed.length === 0}
                  value={undefined}
                  style={{ width: 280 }}
                  options={candidatesNotUsed.map((c) => ({ label: subjectDisplayName(c), value: c.id }))}
                  onChange={(v) => update([...items, { subject_id: v }])}
                />
              </Space>
            ) : null}
            {/* section 级补充文档 (extraDocs) — 例如 beneficiary 的股权穿透资料 */}
            {((sec as any).extraDocs || []).length > 0 ? (
              <div style={{ marginTop: 12, paddingTop: 12, borderTop: '1px dashed #d9d9d9' }}>
                {((sec as any).extraDocs as Field[]).map((doc) => {
                  const docKey = rolesFileKey(sec.id, doc.key);
                  const lbl = pickLabel(doc, 'label', lang);
                  const help = pickLabel(doc, 'help', lang);
                  return (
                    <Form.Item
                      key={doc.key}
                      label={<>{lbl}{doc.required ? <span style={{ color: '#ff4d4f' }}>*</span> : null}</>}
                      extra={help}
                      style={{ marginBottom: 12 }}
                    >
                      <FileSlot
                        field={doc}
                        docName={docKey}
                        files={files}
                        onUpload={onUpload}
                        onDeleteFile={onDeleteFile}
                        readOnly={readOnly}
                        lang={lang}
                      />
                    </Form.Item>
                  );
                })}
              </div>
            ) : null}
          </Card>
        );
      })}
    </div>
  );
};

// KBLI 联动搜索
const KbliAutoComplete: React.FC<{
  value: string;
  onSelect: (row: any) => void;
  onTextChange: (v: string) => void;
  disabled?: boolean;
  lang?: 'zh' | 'en' | 'id';
}> = ({ value, onSelect, onTextChange, disabled, lang = 'zh' }) => {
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
      placeholder={tt('searchPlaceholder', lang)}
      notFoundContent={loading ? tt('searching', lang) : tt('noResult', lang)}
      options={options.map((o) => {
        const isCategory = (o.code || '').length < 5;
        // 中文环境优先 title_zh；其他语言优先 title (印尼原文)
        const primaryTitle = lang === 'zh' ? (o.title_zh || o.title) : (o.title || o.title_zh);
        const secondaryTitle = lang === 'zh' ? (o.title_zh && o.title ? o.title : '') : (o.title && o.title_zh ? o.title_zh : '');
        return {
          value: o.code,
          label: (
            <div style={{ lineHeight: 1.4 }}>
              <div>
                <Tag color={isCategory ? 'default' : 'blue'} style={{ marginRight: 4 }}>{o.code}</Tag>
                <span style={{ fontWeight: 600 }}>{primaryTitle}</span>
                {isCategory ? (
                  <Tag color="purple" style={{ marginLeft: 6 }}>{tt('category', lang)} ({o.code.length})</Tag>
                ) : null}
                {!isCategory && o.risk_level ? (
                  <Tag color={
                    o.risk_level === 'tinggi' ? 'red' :
                    o.risk_level === 'menengah_tinggi' ? 'orange' :
                    o.risk_level === 'menengah' ? 'gold' : 'green'
                  } style={{ marginLeft: 6 }}>{o.risk_level}</Tag>
                ) : null}
              </div>
              {secondaryTitle ? <div style={{ fontSize: 12, color: '#999' }}>{secondaryTitle}</div> : null}
              {isCategory ? <div style={{ fontSize: 11, color: '#722ed1' }}>{tt('categoryHint', lang)}</div> : null}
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
  lang?: 'zh' | 'en' | 'id';
}> = ({ phase, data, onChange, readOnly, lang = 'zh' }) => {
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
          extra={!readOnly && items.length > min ? <Popconfirm title={tt('delete', lang)} onConfirm={() => update(items.filter((_, i) => i !== idx))}><Button danger size="small" icon={<DeleteOutlined />} /></Popconfirm> : null}
          style={{ marginBottom: 8 }}
        >
          <Form layout="vertical">
            <Row gutter={[16, 0]}>
              {(phase.itemFields || []).map((f) => {
                if (f.hidden) return null;
                const lbl = pickLabel(f, 'label', lang);
                const help = pickLabel(f, 'help', lang);
                if (f.key === 'code') {
                  return (
                    <Col span={24} key={f.key}>
                      <Form.Item label={<>{lbl}{f.required ? <span style={{ color: '#ff4d4f' }}>*</span> : null}<Tag color="purple" style={{ marginLeft: 6 }}>{tt('realtime', lang)}</Tag></>} extra={help || tt('kbliHint', lang)}>
                        <KbliAutoComplete
                          disabled={readOnly}
                          value={it.code || ''}
                          onTextChange={(v) => {
                            const next = [...items];
                            next[idx] = { ...it, code: v };
                            update(next);
                          }}
                          onSelect={(row) => applyKbliRow(row, idx, it)}
                          lang={lang}
                        />
                      </Form.Item>
                    </Col>
                  );
                }
                return (
                  <Col span={12} key={f.key}>
                    <Form.Item label={<>{lbl}{f.required ? <span style={{ color: '#ff4d4f' }}>*</span> : null}</>} extra={help}>
                      <FieldRenderer
                        field={f}
                        value={it[f.key]}
                        onChange={(v) => {
                          const next = [...items];
                          next[idx] = { ...it, [f.key]: v };
                          update(next);
                        }}
                        readOnly={readOnly}
                        lang={lang}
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
        <Button icon={<PlusOutlined />} onClick={() => update([...items, {}])}>{pickLabel(phase, 'addLabel', lang) || tt('add', lang)}</Button>
      ) : null}
    </div>
  );
};

// ========== 主入口 ==========
const SchemaRenderer: React.FC<SchemaRendererProps> = (props) => {
  const { schema, data, files, onChange, onUpload, onDeleteFile, readOnly, lang = 'zh' } = props;
  const [activePhase, setActivePhase] = useState(schema.phases?.[0]?.id || '');

  // 渲染单个 phase 的内容
  const renderPhase = (phase: Phase) => (
    <div>
      {pickLabel(phase, 'description', lang) ? <div style={{ color: '#666', fontSize: 12, marginBottom: 12 }}>{pickLabel(phase, 'description', lang)}</div> : null}
      {phase.id === 'phase_company' || phase.sections ? (
        phase.id === 'phase_roles' ? (
          <RolesPhase phase={phase} data={data} files={files} onChange={onChange} onUpload={onUpload} onDeleteFile={onDeleteFile} readOnly={readOnly} lang={lang} />
        ) : (
          <CompanyPhase phase={phase} data={data} files={files} onChange={onChange} onUpload={onUpload} onDeleteFile={onDeleteFile} readOnly={readOnly} lang={lang} />
        )
      ) : null}
      {phase.id === 'phase_subjects' ? (
        <SubjectsPhase phase={phase} data={data} files={files} onChange={onChange} onUpload={onUpload} onDeleteFile={onDeleteFile} readOnly={readOnly} lang={lang} />
      ) : null}
      {phase.id === 'phase_kbli' || (phase as any).type === 'list' ? (
        <KbliPhase phase={phase} data={data} onChange={onChange} readOnly={readOnly} lang={lang} />
      ) : null}
    </div>
  );

  // 单 phase 跳过 Tabs，避免孤零零一个 Tab
  if (schema.phases.length === 1) {
    return <div>{renderPhase(schema.phases[0])}</div>;
  }

  return (
    <div>
      <Tabs
        activeKey={activePhase}
        onChange={setActivePhase}
        items={schema.phases.map((phase) => ({
          key: phase.id,
          label: pickLabel(phase, 'title', lang),
          children: renderPhase(phase),
        }))}
      />
    </div>
  );
};

export default SchemaRenderer;
export type { Schema, FormData, DocFile, Lang } from './types';
export { computeProgress, validateBusinessRules, pickLabel, intlLocaleToLang } from './utils';
