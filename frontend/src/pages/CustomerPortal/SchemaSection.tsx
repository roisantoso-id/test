import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Card, Spin, Tag, Space, Typography, Empty, Button, message } from 'antd';
import { FileTextOutlined, SaveOutlined } from '@ant-design/icons';
import SchemaRenderer, { computeProgress, validateBusinessRules } from '@/components/SchemaRenderer';
import type { Schema, FormData, DocFile, Lang } from '@/components/SchemaRenderer/types';
import { getDocSchema, portalGetFormData, portalSaveFormData } from '@/services/api';
import { API_BASE_URL } from '@/services/config';

const { Text } = Typography;

interface PortalItem {
  quotation_item_id: number;
  product_id: number;
  service_name: string;
  name_zh: string;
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
  status?: string;
}

interface Props {
  token: string;
  password: string;
  item: PortalItem;
  documents: PortalDoc[];
  reload: () => void;
  lang?: Lang;
  canEdit?: boolean;
}

function filterFiles(docs: PortalDoc[], item: PortalItem): DocFile[] {
  return docs
    // PDO/SQLite 可能把整数列返回成字符串，统一 Number() 后再比
    .filter((d) => Number(d.product_id || 0) === Number(item.product_id))
    .filter((d) => {
      const qi = Number(d.quotation_item_id || 0);
      return qi === 0 || qi === Number(item.quotation_item_id);
    })
    .filter((d) => {
      const n = d.doc_name || '';
      return n.startsWith('phase_company.') || n.startsWith('subject.') || n.startsWith('phase_roles.');
    })
    .map((d) => ({
      id: d.id,
      doc_name: d.doc_name,
      file_path: d.file_path,
      file_name: d.file_name,
      status: d.status,
    }));
}

const PortalSchemaSection: React.FC<Props> = ({ token, password, item, documents, reload, lang = 'zh', canEdit = true }) => {
  const schemaCode = item.document_schema_code || '';
  const [schema, setSchema] = useState<Schema | null>(null);
  const [data, setData] = useState<FormData>({});
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [dirty, setDirty] = useState(false);
  const saveTimer = useRef<any>(null);

  const inferDefaultCompanyKind = (): 'pma' | 'pmdn' | '' => {
    const haystack = `${item.service_name || ''} ${item.name_zh || ''}`.toUpperCase();
    if (haystack.includes('PMDN')) return 'pmdn';
    if (haystack.includes('PMA')) return 'pma';
    return '';
  };

  useEffect(() => {
    if (!schemaCode || !token || !item.quotation_item_id) return;
    let cancelled = false;
    (async () => {
      setLoading(true);
      try {
        const [schemaRes, dataRes]: any[] = await Promise.all([
          getDocSchema(schemaCode),
          portalGetFormData({ token, password, quotation_item_id: item.quotation_item_id, unit_key: '' }),
        ]);
        if (cancelled) return;
        if (schemaRes?.success) setSchema(schemaRes.data);
        let initial = dataRes?.data?.data || {};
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
      } catch (e: any) {
        message.error('加载失败：' + (e?.message || e));
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => { cancelled = true; };
  }, [schemaCode, token, password, item.quotation_item_id]);

  const triggerAutoSave = useCallback((newData: FormData) => {
    if (saveTimer.current) clearTimeout(saveTimer.current);
    saveTimer.current = setTimeout(async () => {
      try {
        setSaving(true);
        await portalSaveFormData({
          token, password,
          quotation_item_id: item.quotation_item_id,
          unit_key: '',
          schema_code: schemaCode,
          schema_version: schema?.version || '',
          data: newData,
        });
        setDirty(false);
      } catch (e: any) {
        message.error('保存失败：' + (e?.message || e));
      } finally {
        setSaving(false);
      }
    }, 1500);
  }, [token, password, item.quotation_item_id, schemaCode, schema?.version]);

  const handleChange = (newData: FormData) => {
    setData(newData);
    setDirty(true);
    triggerAutoSave(newData);
  };

  const handleManualSave = async () => {
    if (saveTimer.current) clearTimeout(saveTimer.current);
    try {
      setSaving(true);
      await portalSaveFormData({
        token, password,
        quotation_item_id: item.quotation_item_id,
        unit_key: '',
        schema_code: schemaCode,
        schema_version: schema?.version || '',
        data,
      });
      setDirty(false);
      message.success('已保存');
    } catch (e: any) {
      message.error('保存失败：' + (e?.message || e));
    } finally {
      setSaving(false);
    }
  };

  // Portal 上传走 portalUpload action（自带 token+password 鉴权）
  const handleUpload = async (file: File, docName: string): Promise<DocFile | null> => {
    const fd = new window.FormData();
    fd.append('file', file);
    fd.append('token', token);
    fd.append('password', password);
    fd.append('product_id', String(item.product_id));
    fd.append('quotation_item_id', String(item.quotation_item_id));
    fd.append('unit_key', '');
    fd.append('doc_name', docName);
    const res = await fetch(`${API_BASE_URL}?action=portalUpload`, {
      method: 'POST',
      body: fd,
    });
    const json: any = await res.json();
    if (!json?.success) {
      message.error(json?.errorMessage || '上传失败');
      return null;
    }
    reload();
    return {
      doc_name: docName,
      file_path: json.data?.file_path || json.path || '',
      file_name: file.name,
      status: 'submitted',
    };
  };

  // Portal 不允许客户删自己交的文件（避免误删，业务上由销售内部删）
  const handleDeleteFile = async (_file: DocFile) => {
    message.warning('如需删除已提交资料，请联系销售在内部系统删除。');
  };

  if (!schemaCode) return null;
  if (loading) return <Card type="inner" style={{ marginTop: 16 }}><Spin /> 加载表单中...</Card>;
  if (!schema) return <Card type="inner"><Empty description="表单加载失败" /></Card>;

  const files = filterFiles(documents, item);
  const progress = computeProgress(schema, data, files);
  const issues = validateBusinessRules(data, schemaCode);
  const errors = issues.filter((i) => i.level === 'error');
  const warnings = issues.filter((i) => i.level === 'warning');

  return (
    <Card
      type="inner"
      style={{ marginTop: 16, borderRadius: 8 }}
      title={
        <Space>
          <FileTextOutlined style={{ color: '#0052D9' }} />
          {item.service_name || item.name_zh}
          <Tag color="purple">{schema.title}</Tag>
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
          <Button size="small" type="primary" icon={<SaveOutlined />} onClick={handleManualSave} loading={saving}>立即保存</Button>
        </Space>
      }
    >
      {errors.length > 0 ? (
        <div style={{ marginBottom: 12, padding: '8px 12px', background: '#fff1f0', border: '1px solid #ffa39e', borderRadius: 4, fontSize: 12 }}>
          <Text style={{ color: '#cf1322', fontWeight: 600 }}>请修正以下问题：</Text>
          <ul style={{ margin: '4px 0 0 16px', padding: 0, color: '#cf1322' }}>
            {errors.map((e, i) => <li key={i}>{e.message}</li>)}
          </ul>
        </div>
      ) : null}
      {warnings.length > 0 ? (
        <div style={{ marginBottom: 12, padding: '6px 10px', background: '#fffbe6', border: '1px solid #ffe58f', borderRadius: 4, fontSize: 12 }}>
          <Text type="secondary" style={{ color: '#d48806' }}>建议：</Text>
          <ul style={{ margin: '4px 0 0 16px', padding: 0, color: '#d48806' }}>
            {warnings.map((w, i) => <li key={i}>{w.message}</li>)}
          </ul>
        </div>
      ) : null}
      {progress.missingLabels.length > 0 ? (
        <div style={{ marginBottom: 12, padding: '6px 10px', background: '#fafafa', border: '1px solid #d9d9d9', borderRadius: 4, fontSize: 12 }}>
          <Text type="secondary">还需填写：</Text>
          <span style={{ marginLeft: 6, color: '#666' }}>{progress.missingLabels.slice(0, 6).join(' / ')}{progress.missingLabels.length > 6 ? ` +${progress.missingLabels.length - 6}` : ''}</span>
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
        mode="portal"
        lang={lang}
      />
    </Card>
  );
};

export default PortalSchemaSection;
