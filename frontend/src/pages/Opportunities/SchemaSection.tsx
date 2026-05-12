import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Card, Spin, Tag, Space, Typography, Empty, Button, message } from 'antd';
import { FileTextOutlined, SaveOutlined, ReloadOutlined } from '@ant-design/icons';
import SchemaRenderer, { computeProgress, validateBusinessRules, intlLocaleToLang } from '@/components/SchemaRenderer';
import AktaExport from '@/components/SchemaRenderer/AktaExport';
import { useIntl } from '@umijs/max';
import type { Schema, FormData, DocFile } from '@/components/SchemaRenderer/types';
import {
  getDocSchema,
  getOpportunityFormData,
  saveOpportunityFormData,
  saveOpportunityDocument,
  deleteOpportunityDocument,
} from '@/services/api';
import { API_BASE_URL } from '@/services/config';

const { Text } = Typography;

interface Props {
  opportunityId: number;
  quotationItem: API.QuotationItem;
  product: API.Product;
  oppDocuments: API.OpportunityDocument[];
  reloadDocuments: () => Promise<void> | void;
  canEdit?: boolean;
}

// 把 oppDocuments 过滤出本商机条目相关的 schema 文件
function filterFiles(docs: API.OpportunityDocument[], item: API.QuotationItem, product: API.Product): DocFile[] {
  return docs
    .filter((d) => d.product_id === product.id)
    .filter((d) => {
      const qi = (d as any).quotation_item_id || 0;
      return qi === 0 || qi === item.id;
    })
    .filter((d) => {
      // 只取 schema 用法的文件（doc_name 形如 phase_company.* / subject.* / phase_roles.*）
      const n = d.doc_name || '';
      return n.startsWith('phase_company.') || n.startsWith('subject.') || n.startsWith('phase_roles.');
    })
    .map((d: any) => ({
      id: d.id,
      doc_name: d.doc_name,
      file_path: d.file_path,
      file_name: d.file_name,
      status: d.status,
    }));
}

const SchemaSection: React.FC<Props> = ({ opportunityId, quotationItem, product, oppDocuments, reloadDocuments, canEdit = true }) => {
  const intl = useIntl();
  const lang = intlLocaleToLang(intl.locale);
  const schemaCode = product.document_schema_code || '';
  const [schema, setSchema] = useState<Schema | null>(null);
  const [data, setData] = useState<FormData>({});
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [dirty, setDirty] = useState(false);
  const lastDataRef = useRef<string>('{}');
  const saveTimer = useRef<any>(null);

  // 根据产品名/code 推断 PMA / PMDN 的默认值
  const inferDefaultCompanyKind = (): 'pma' | 'pmdn' | '' => {
    const haystack = `${product.name_zh || ''} ${product.name_en || ''} ${product.code || ''}`.toUpperCase();
    if (haystack.includes('PMDN')) return 'pmdn';
    if (haystack.includes('PMA')) return 'pma';
    return '';
  };

  // 加载 schema + 现有数据
  useEffect(() => {
    if (!schemaCode || !opportunityId || !quotationItem.id) {
      setLoading(false);  // 缺参数时直接退出 loading，避免永远转圈
      return;
    }
    let cancelled = false;
    (async () => {
      setLoading(true);
      try {
        const [schemaRes, dataRes]: any[] = await Promise.all([
          getDocSchema(schemaCode),
          getOpportunityFormData(opportunityId, quotationItem.id, ''),
        ]);
        if (cancelled) return;
        if (schemaRes?.success) setSchema(schemaRes.data);
        let initial = dataRes?.data?.data || {};
        // 若 company_kind 还没填，根据产品名预填默认值
        const defaultKind = inferDefaultCompanyKind();
        if (defaultKind && !initial?.phase_company?.company_basic?.company_kind) {
          initial = {
            ...initial,
            phase_company: {
              ...(initial.phase_company || {}),
              company_basic: {
                ...(initial?.phase_company?.company_basic || {}),
                company_kind: defaultKind,
              },
            },
          };
        }
        setData(initial);
        lastDataRef.current = JSON.stringify(initial);
      } catch (e: any) {
        message.error('加载 Schema 失败: ' + (e?.message || e));
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => { cancelled = true; };
  }, [schemaCode, opportunityId, quotationItem.id]);

  // 自动保存（debounce 1.5s）
  const triggerAutoSave = useCallback((newData: FormData) => {
    if (!canEdit) return;
    if (saveTimer.current) clearTimeout(saveTimer.current);
    saveTimer.current = setTimeout(async () => {
      try {
        setSaving(true);
        await saveOpportunityFormData({
          opportunity_id: opportunityId,
          quotation_item_id: quotationItem.id,
          unit_key: '',
          schema_code: schemaCode,
          schema_version: schema?.version || '',
          data: newData,
        });
        lastDataRef.current = JSON.stringify(newData);
        setDirty(false);
      } catch (e: any) {
        message.error('保存失败: ' + (e?.message || e));
      } finally {
        setSaving(false);
      }
    }, 1500);
  }, [opportunityId, quotationItem.id, schemaCode, schema?.version, canEdit]);

  const handleChange = (newData: FormData) => {
    setData(newData);
    setDirty(true);
    triggerAutoSave(newData);
  };

  const handleManualSave = async () => {
    if (saveTimer.current) clearTimeout(saveTimer.current);
    try {
      setSaving(true);
      await saveOpportunityFormData({
        opportunity_id: opportunityId,
        quotation_item_id: quotationItem.id,
        unit_key: '',
        schema_code: schemaCode,
        schema_version: schema?.version || '',
        data,
      });
      lastDataRef.current = JSON.stringify(data);
      setDirty(false);
      message.success('已保存');
    } catch (e: any) {
      message.error('保存失败: ' + (e?.message || e));
    } finally {
      setSaving(false);
    }
  };

  const handleUpload = async (file: File, docName: string): Promise<DocFile | null> => {
    const fd = new FormData();
    fd.append('file', file);
    fd.append('opportunity_id', String(opportunityId));
    fd.append('file_type', 'document');
    const res = await fetch(`${API_BASE_URL}?action=uploadFile`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${localStorage.getItem('token') || ''}` },
      body: fd,
    });
    const json: any = await res.json();
    if (!json?.success) {
      message.error(json?.errorMessage || '上传失败');
      return null;
    }
    // 写到 opportunity_documents（用 schema 约定的 doc_name）
    await saveOpportunityDocument({
      opportunity_id: opportunityId,
      product_id: product.id,
      quotation_item_id: quotationItem.id,
      unit_key: '',
      doc_name: docName,
      doc_type: 'file',
      file_path: json.data?.file_path || '',
      file_name: file.name,
      status: 'submitted',
    });
    await reloadDocuments();
    return {
      doc_name: docName,
      file_path: json.data?.file_path || '',
      file_name: file.name,
      status: 'submitted',
    };
  };

  const handleDeleteFile = async (file: DocFile) => {
    if (!file.id) {
      // 没 id 说明是 inline 创建的，找回真实记录
      const real = oppDocuments.find((d: any) => d.doc_name === file.doc_name && d.file_path === file.file_path);
      if (real) await deleteOpportunityDocument(real.id);
    } else {
      await deleteOpportunityDocument(file.id as number);
    }
    await reloadDocuments();
  };

  if (!schemaCode) return null;
  if (loading) return <Card size="small" style={{ marginBottom: 16 }}><Spin /> 加载 Schema 中...</Card>;
  if (!schema) return <Card size="small"><Empty description="Schema 加载失败" /></Card>;

  const files = filterFiles(oppDocuments, quotationItem, product);
  const progress = computeProgress(schema, data, files);
  const issues = validateBusinessRules(data, schemaCode);
  const errors = issues.filter((i) => i.level === 'error');
  const warnings = issues.filter((i) => i.level === 'warning');

  return (
    <Card
      title={
        <Space>
          <FileTextOutlined />
          {quotationItem.service_name || product.name_zh}
          <Tag color="purple">Schema · {schema.title}</Tag>
        </Space>
      }
      extra={
        <Space size="small">
          {progress.total > 0 ? (
            <Tag color={progress.filled === progress.total ? 'green' : 'orange'}>
              完成 {progress.filled}/{progress.total}
            </Tag>
          ) : null}
          {dirty ? <Tag color="orange">未保存</Tag> : (saving ? <Tag>保存中</Tag> : <Tag color="green">已保存</Tag>)}
          <Button size="small" icon={<SaveOutlined />} onClick={handleManualSave} loading={saving} disabled={!canEdit}>立即保存</Button>
          <Button size="small" icon={<ReloadOutlined />} onClick={() => window.location.reload()} />
        </Space>
      }
      style={{ marginBottom: 16 }}
    >
      {errors.length > 0 ? (
        <div style={{ marginBottom: 12, padding: '8px 12px', background: '#fff1f0', border: '1px solid #ffa39e', borderRadius: 4, fontSize: 12 }}>
          <Text style={{ color: '#cf1322', fontWeight: 600 }}>⚠ 业务规则错误（{errors.length}）</Text>
          <ul style={{ margin: '4px 0 0 16px', padding: 0, color: '#cf1322' }}>
            {errors.map((e, i) => <li key={i}>{e.message}</li>)}
          </ul>
        </div>
      ) : null}
      {warnings.length > 0 ? (
        <div style={{ marginBottom: 12, padding: '6px 10px', background: '#fffbe6', border: '1px solid #ffe58f', borderRadius: 4, fontSize: 12 }}>
          <Text type="secondary" style={{ color: '#d48806' }}>提示：</Text>
          <ul style={{ margin: '4px 0 0 16px', padding: 0, color: '#d48806' }}>
            {warnings.map((w, i) => <li key={i}>{w.message}</li>)}
          </ul>
        </div>
      ) : null}
      {progress.missingLabels.length > 0 ? (
        <div style={{ marginBottom: 12, padding: '6px 10px', background: '#fafafa', border: '1px solid #d9d9d9', borderRadius: 4, fontSize: 12 }}>
          <Text type="secondary">未填字段（仅提示，不影响启动交付）：</Text>
          <span style={{ marginLeft: 6, color: '#666' }}>{progress.missingLabels.slice(0, 8).join(' / ')}{progress.missingLabels.length > 8 ? ` +${progress.missingLabels.length - 8}` : ''}</span>
        </div>
      ) : null}
      <SchemaRenderer
        schema={schema}
        data={data}
        files={files}
        onChange={handleChange}
        onUpload={handleUpload}
        onDeleteFile={handleDeleteFile}
        readOnly={!canEdit}
        mode="internal"
        lang={lang}
      />
      <div style={{ marginTop: 16 }}>
        <AktaExport data={data} lang={lang} />
      </div>
    </Card>
  );
};

export default SchemaSection;
