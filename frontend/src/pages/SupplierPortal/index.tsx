import React, { useEffect, useState } from 'react';
import { Button, Input, message, Upload, Tag, Spin, Divider, Card, Empty, Modal, List, Typography } from 'antd';
import { UploadOutlined, LockOutlined, DownloadOutlined, ClockCircleOutlined, CheckCircleOutlined, CloseCircleOutlined, FileTextOutlined } from '@ant-design/icons';
import { API_BASE_URL } from '@/services/config';

interface CustomerDoc {
  id: number;
  doc_name: string;
  doc_type: string;
  file_name?: string;
  file_path?: string;
  text_value?: string;
}
interface VendorUpload {
  id: number;
  doc_name: string;
  file_name: string;
  file_path: string;
  file_size: number;
  uploader_note: string;
  status: 'pending' | 'approved' | 'rejected';
  uploaded_at: string;
  review_notes: string;
}
interface PortalInfo {
  task: {
    id: number;
    service_name: string;
    service_code: string;
    status: string;
    vendor_instructions: string;
    customer_name: string;
    opportunity_name: string;
  };
  product: {
    code: string;
    name_zh: string;
    name_id: string;
    delivery_documents: string;
  };
  customer_docs: CustomerDoc[];
  uploads: VendorUpload[];
}

const SupplierPortal: React.FC = () => {
  const [token, setToken] = useState(() => new URLSearchParams(window.location.search).get('token') || '');
  const [password, setPassword] = useState('');
  const [verified, setVerified] = useState(false);
  const [info, setInfo] = useState<PortalInfo | null>(null);
  const [loading, setLoading] = useState(false);
  const [selectedDoc, setSelectedDoc] = useState<string>('');
  const [noteText, setNoteText] = useState<string>('');

  const load = async (tk: string, pw: string) => {
    setLoading(true);
    try {
      const res = await fetch(`${API_BASE_URL}?action=vendorPortalInfo`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token: tk, password: pw }),
      });
      const data = await res.json();
      if (!data?.success) {
        message.error(data?.errorMessage || '链接或密码不正确');
        setVerified(false);
        return false;
      }
      setInfo(data);
      setVerified(true);
      return true;
    } catch (e: any) {
      message.error(e?.message || '加载失败');
      return false;
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    // 读取 localStorage 里残留的密码（同链接再访问无需重新输入）
    if (token) {
      const cached = localStorage.getItem(`vendor_portal_pwd_${token}`);
      if (cached) {
        setPassword(cached);
        load(token, cached).then((ok) => { if (!ok) localStorage.removeItem(`vendor_portal_pwd_${token}`); });
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const onLogin = async () => {
    if (!token || !password) { message.warning('请输入链接 token 和密码'); return; }
    const ok = await load(token, password);
    if (ok) localStorage.setItem(`vendor_portal_pwd_${token}`, password);
  };

  const reload = () => token && password && load(token, password);

  if (!verified) {
    return (
      <div style={{ minHeight: '100vh', display: 'flex', alignItems: 'center', justifyContent: 'center', background: '#f0f2f5' }}>
        <Card style={{ width: 420 }} title={<span><LockOutlined /> 供应商门户登录</span>}>
          <Input
            placeholder="链接 token"
            value={token}
            onChange={(e) => setToken(e.target.value)}
            style={{ marginBottom: 12 }}
          />
          <Input.Password
            placeholder="密码"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            onPressEnter={onLogin}
            style={{ marginBottom: 12 }}
          />
          <Button type="primary" block onClick={onLogin} loading={loading}>进入</Button>
        </Card>
      </div>
    );
  }

  if (!info) return <div style={{ padding: 40, textAlign: 'center' }}><Spin /></div>;

  const deliveryDocs = String(info.product.delivery_documents || '')
    .split(/\r?\n|,|，/)
    .map((x) => x.trim())
    .filter(Boolean);

  const statusColor: Record<string, string> = {
    pending: 'default',
    approved: 'success',
    rejected: 'error',
  };
  const statusIcon: Record<string, React.ReactNode> = {
    pending: <ClockCircleOutlined />,
    approved: <CheckCircleOutlined />,
    rejected: <CloseCircleOutlined />,
  };
  const statusLabel: Record<string, string> = {
    pending: '待审核',
    approved: '已采纳',
    rejected: '已驳回',
  };

  return (
    <div style={{ minHeight: '100vh', background: '#f0f2f5', padding: 16 }}>
      <div style={{ maxWidth: 960, margin: '0 auto' }}>
        <Card bordered={false} style={{ marginBottom: 16 }}>
          <Typography.Title level={4} style={{ margin: 0 }}>
            <Tag color="blue">{info.product.code || '-'}</Tag>
            {info.task.service_name}
          </Typography.Title>
          <div style={{ color: '#999', fontSize: 12, marginTop: 4 }}>
            {info.product.name_id}
          </div>
          <Divider style={{ margin: '12px 0' }} />
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, 1fr)', gap: 8, fontSize: 13 }}>
            <div><b>商机：</b>{info.task.opportunity_name}</div>
            <div><b>客户：</b>{info.task.customer_name}</div>
          </div>
          {info.task.vendor_instructions ? (
            <div style={{ marginTop: 12, padding: 12, background: '#fff7e6', border: '1px solid #ffe7ba', borderRadius: 4 }}>
              <div style={{ fontSize: 12, color: '#d46b08', marginBottom: 4, fontWeight: 500 }}>办理说明</div>
              <div style={{ whiteSpace: 'pre-wrap' }}>{info.task.vendor_instructions}</div>
            </div>
          ) : null}
        </Card>

        <Card title={<span><FileTextOutlined /> 客户已提交资料（可下载）</span>} bordered={false} style={{ marginBottom: 16 }}>
          {info.customer_docs.length === 0 ? (
            <Empty description="暂无客户资料" />
          ) : (
            <List
              size="small"
              dataSource={info.customer_docs}
              renderItem={(d) => (
                <List.Item
                  actions={d.doc_type === 'file' && d.file_path ? [
                    <a key="dl" href={`${API_BASE_URL}?action=serveFile&path=${encodeURIComponent(d.file_path)}`} target="_blank" rel="noreferrer">
                      <DownloadOutlined /> 下载
                    </a>,
                  ] : []}
                >
                  <div>
                    <div style={{ fontWeight: 500 }}>{d.doc_name}</div>
                    {d.doc_type === 'text' ? (
                      <div style={{ color: '#666', fontSize: 13, whiteSpace: 'pre-wrap' }}>{d.text_value || '-'}</div>
                    ) : (
                      <div style={{ color: '#999', fontSize: 12 }}>{d.file_name || '-'}</div>
                    )}
                  </div>
                </List.Item>
              )}
            />
          )}
        </Card>

        <Card title="上传办理结果" bordered={false} style={{ marginBottom: 16 }}>
          <div style={{ marginBottom: 12 }}>
            <div style={{ fontSize: 13, color: '#666', marginBottom: 6 }}>选择对应的交付件类型（可留空）：</div>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
              <Tag
                color={selectedDoc === '' ? 'blue' : 'default'}
                style={{ cursor: 'pointer' }}
                onClick={() => setSelectedDoc('')}
              >
                未指定
              </Tag>
              {deliveryDocs.map((d) => (
                <Tag
                  key={d}
                  color={selectedDoc === d ? 'blue' : 'default'}
                  style={{ cursor: 'pointer' }}
                  onClick={() => setSelectedDoc(d)}
                >
                  {d}
                </Tag>
              ))}
            </div>
          </div>
          <Input.TextArea
            rows={2}
            placeholder="备注（选填，给执行人员看）"
            value={noteText}
            onChange={(e) => setNoteText(e.target.value)}
            style={{ marginBottom: 12 }}
          />
          <Upload.Dragger
            name="file"
            action={`${API_BASE_URL}?action=vendorPortalUpload`}
            data={{ token, password, doc_name: selectedDoc, uploader_note: noteText }}
            showUploadList={false}
            multiple
            onChange={(info2) => {
              if (info2.file.status === 'done') {
                const res: any = info2.file.response;
                if (res?.success) {
                  message.success(`${info2.file.name} 上传成功，等待审核`);
                  reload();
                } else {
                  message.error(res?.errorMessage || '上传失败');
                }
              } else if (info2.file.status === 'error') {
                message.error(`${info2.file.name} 上传失败`);
              }
            }}
          >
            <p className="ant-upload-drag-icon"><UploadOutlined /></p>
            <p className="ant-upload-text">点击或拖拽文件到这里上传</p>
            <p className="ant-upload-hint">单文件 ≤ 30MB，支持 PDF / 图片 / Office 文档等</p>
          </Upload.Dragger>
        </Card>

        <Card title={`我已上传（${info.uploads.length}）`} bordered={false}>
          {info.uploads.length === 0 ? (
            <Empty description="暂无上传记录" />
          ) : (
            <List
              size="small"
              dataSource={info.uploads}
              renderItem={(u) => (
                <List.Item
                  actions={[
                    <a key="dl" href={`${API_BASE_URL}?action=serveFile&path=${encodeURIComponent(u.file_path)}`} target="_blank" rel="noreferrer">
                      <DownloadOutlined />
                    </a>,
                  ]}
                >
                  <List.Item.Meta
                    title={
                      <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                        <Tag color={statusColor[u.status]} icon={statusIcon[u.status]}>{statusLabel[u.status]}</Tag>
                        {u.doc_name ? <Tag>{u.doc_name}</Tag> : null}
                        <span>{u.file_name}</span>
                      </div>
                    }
                    description={
                      <div style={{ fontSize: 12, color: '#999' }}>
                        {u.uploaded_at}
                        {u.uploader_note ? ` · 备注：${u.uploader_note}` : ''}
                        {u.status === 'rejected' && u.review_notes ? (
                          <div style={{ color: '#ff4d4f', marginTop: 2 }}>驳回原因：{u.review_notes}</div>
                        ) : null}
                      </div>
                    }
                  />
                </List.Item>
              )}
            />
          )}
        </Card>
      </div>
    </div>
  );
};

export default SupplierPortal;
