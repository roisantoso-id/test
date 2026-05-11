import { API_BASE_URL } from '@/services/config';
import { Button, Card, Descriptions, Empty, Image, Spin, Tag, Typography, Upload, message } from 'antd';
import { InboxOutlined, DollarOutlined, BankOutlined } from '@ant-design/icons';
import React, { useEffect, useState } from 'react';

const { Title, Text, Paragraph } = Typography;

const fmt = (n: number) => Number(n || 0).toLocaleString(undefined, { maximumFractionDigits: 0 });

const TailPaymentPortal: React.FC = () => {
  const [loading, setLoading] = useState(true);
  const [data, setData] = useState<any>(null);
  const [errMsg, setErrMsg] = useState('');
  const [token, setToken] = useState('');
  const [uploadingFor, setUploadingFor] = useState<number | null>(null);

  const load = async (tk: string) => {
    setLoading(true);
    try {
      const res = await fetch(`${API_BASE_URL}?action=tailPortalInfo&token=${encodeURIComponent(tk)}`);
      const j = await res.json();
      if (j?.success) { setData(j.data); setErrMsg(''); }
      else setErrMsg(j?.errorMessage || '链接无效');
    } catch (e: any) { setErrMsg(e?.message || '网络错误'); }
    setLoading(false);
  };

  useEffect(() => {
    const qs = new URLSearchParams(window.location.search);
    const tk = qs.get('token') || '';
    setToken(tk);
    if (tk) load(tk); else { setLoading(false); setErrMsg('缺少 token 参数'); }
  }, []);

  if (loading) return <div style={{ padding: 60, textAlign: 'center' }}><Spin size="large" /></div>;
  if (errMsg) return <div style={{ padding: 60, textAlign: 'center' }}><Empty description={errMsg} /></div>;
  if (!data) return null;

  const opp = data.opportunity;
  const ccy = opp.currency || 'IDR';
  const sym = ccy === 'CNY' ? '¥' : 'Rp';
  const remaining = data.remaining || 0;
  const totalPaid = data.total_paid || 0;
  const pendingPayments = (data.payments || []).filter((p: any) => p.status === 'pending');

  return (
    <div style={{ minHeight: '100vh', background: '#f0f2f5', padding: '24px 12px' }}>
      <div style={{ maxWidth: 720, margin: '0 auto' }}>
        <div style={{ textAlign: 'center', marginBottom: 24 }}>
          <img src="/bantu_logo.png" alt="Bantu" style={{ height: 36 }} />
          <Title level={4} style={{ marginTop: 8, marginBottom: 0 }}>尾款支付页 / Tail Payment</Title>
          <Text type="secondary">{opp.customer_name}</Text>
        </div>

        <Card size="small" style={{ marginBottom: 16 }}>
          <Descriptions column={1} size="small">
            <Descriptions.Item label="商机">{opp.name}</Descriptions.Item>
            <Descriptions.Item label="合同金额">{sym} {fmt(opp.total_amount)}</Descriptions.Item>
            <Descriptions.Item label="已付">{sym} {fmt(totalPaid)}</Descriptions.Item>
            <Descriptions.Item label={<Text strong>剩余应付</Text>}>
              <Text strong style={{ color: remaining > 0 ? '#cf1322' : '#52c41a', fontSize: 18 }}>
                {sym} {fmt(remaining)}
              </Text>
            </Descriptions.Item>
            {opp.delivery_completed_at ? (
              <Descriptions.Item label="交付完成">{opp.delivery_completed_at}</Descriptions.Item>
            ) : null}
          </Descriptions>
        </Card>

        {pendingPayments.length === 0 ? (
          <Card>
            <Empty description={remaining <= 0 ? '已全部结清，谢谢！' : '暂无待付款记录，请联系销售'} />
          </Card>
        ) : (
          pendingPayments.map((p: any) => {
            const acc = data.accounts?.[p.id];
            const pmCcy = String(p.payment_method || '').startsWith('rmb') ? 'CNY' : 'IDR';
            const pmSym = pmCcy === 'CNY' ? '¥' : 'Rp';
            return (
              <Card key={p.id} size="small" style={{ marginBottom: 16 }}
                title={<><DollarOutlined /> 待付 {pmSym} {fmt(p.amount)} {p.payment_ratio ? <Tag color="orange">{p.payment_ratio}</Tag> : null}</>}
              >
                {acc ? (
                  <div style={{ marginBottom: 16 }}>
                    <div style={{ marginBottom: 8 }}><BankOutlined /> <Text strong>{acc.account_name || acc.bank_name}</Text></div>
                    {acc.account_no ? <Paragraph copyable style={{ marginBottom: 4 }}>{acc.account_no}</Paragraph> : null}
                    {acc.bank_name && acc.account_name ? <Text type="secondary">{acc.bank_name}</Text> : null}
                    {acc.qr_code_url ? (
                      <div style={{ marginTop: 12, textAlign: 'center' }}>
                        <Image src={acc.qr_code_url} alt="收款二维码" width={200} />
                        <div style={{ marginTop: 4 }}><Text type="secondary" style={{ fontSize: 12 }}>扫码付款</Text></div>
                      </div>
                    ) : null}
                  </div>
                ) : (
                  <Paragraph type="warning">收款账户未配置，请联系销售获取</Paragraph>
                )}

                <Upload.Dragger
                  name="file"
                  multiple={false}
                  showUploadList={false}
                  customRequest={async (opt: any) => {
                    setUploadingFor(p.id);
                    try {
                      const fd = new FormData();
                      fd.append('file', opt.file);
                      fd.append('token', token);
                      fd.append('payment_id', String(p.id));
                      const res = await fetch(`${API_BASE_URL}?action=tailPortalUpload`, { method: 'POST', body: fd });
                      const j = await res.json();
                      if (j?.success) {
                        message.success('已上传，财务会尽快确认');
                        load(token);
                      } else {
                        message.error(j?.errorMessage || '上传失败');
                      }
                    } catch (e: any) {
                      message.error(e?.message || '上传失败');
                    } finally { setUploadingFor(null); }
                  }}
                  disabled={uploadingFor === p.id}
                >
                  <p className="ant-upload-drag-icon"><InboxOutlined /></p>
                  <p className="ant-upload-text">{uploadingFor === p.id ? '上传中…' : '点击或拖拽 转账截图 到此上传'}</p>
                  <p className="ant-upload-hint" style={{ fontSize: 12 }}>财务会核对到账后确认</p>
                </Upload.Dragger>
                {p.notes ? <Paragraph type="secondary" style={{ marginTop: 8, fontSize: 12 }}>{p.notes}</Paragraph> : null}
              </Card>
            );
          })
        )}

        <div style={{ textAlign: 'center', color: '#999', fontSize: 11, marginTop: 24 }}>
          PT Bantu Korporat Indonesia · 斑兔企服
        </div>
      </div>
    </div>
  );
};

export default TailPaymentPortal;
