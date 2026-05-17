import React, { useCallback, useRef, useState } from 'react';
import { Input, List, Tag, Spin, Card, Button, Empty, Alert, Descriptions, Table, Tooltip, message } from 'antd';
import { ArrowLeftOutlined, CopyOutlined } from '@ant-design/icons';
import { getLocale } from '@umijs/max';
import { API_BASE_URL } from '@/services/config';

interface RiskScale {
  scale_code: string;
  scale_name: string;
  risk_raw?: string;
  risk?: string;
  licenses?: string[];
}
interface KbliRow {
  code: string;
  title: string;
  title_zh?: string;
  description?: string;
  description_zh?: string;
  risk_level?: string;
  risk_detail?: string; // JSON of RiskScale[]
  oss_detail_id?: string; // OSS 详情页 UUID，拼 https://oss.go.id/en/kbli/detail/{id}
  min_capital?: number;
  source?: string;
}

type Lang = 'zh' | 'en' | 'id';
const lang = (): Lang => {
  const l = (getLocale() || 'zh-CN').slice(0, 2);
  return l === 'en' || l === 'id' ? l : 'zh';
};
const tt = (dict: Record<Lang, string>) => dict[lang()];

const T = {
  placeholder: { zh: '输入 5 位 KBLI 编码或行业关键词（中文 / 印尼文 / 英文）', en: 'Enter a 5-digit KBLI code or keyword', id: 'Masukkan kode KBLI 5 digit atau kata kunci' },
  search: { zh: '查询', en: 'Search', id: 'Cari' },
  searching: { zh: '查询中…', en: 'Searching…', id: 'Mencari…' },
  noResult: { zh: '没有匹配的 KBLI，换个关键词或编码再试', en: 'No matching KBLI, try another keyword or code', id: 'Tidak ada KBLI yang cocok, coba kata kunci lain' },
  hint: { zh: '支持按编码前缀或行业关键词查询。数据来源：印尼投资协调署 OSS（oss.go.id）。', en: 'Search by code prefix or industry keyword. Data source: Indonesia OSS (oss.go.id).', id: 'Cari berdasarkan awalan kode atau kata kunci. Sumber: OSS (oss.go.id).' },
  back: { zh: '返回结果列表', en: 'Back to results', id: 'Kembali ke hasil' },
  riskLevel: { zh: '风险等级', en: 'Risk level', id: 'Tingkat risiko' },
  description: { zh: '业务描述', en: 'Business description', id: 'Deskripsi usaha' },
  noDescription: { zh: '（OSS 未提供该编码的详细描述）', en: '(No detailed description from OSS for this code)', id: '(OSS tidak menyediakan deskripsi untuk kode ini)' },
  minCapital: { zh: '最低投资额', en: 'Minimum capital', id: 'Modal minimum' },
  requirements: { zh: '准入许可要求', en: 'Licensing requirement', id: 'Perizinan berusaha' },
  categoryCode: { zh: '这是 KBLI 分类码（非 5 位经营码），仅用于检索定位，不能直接用于公司注册。', en: 'This is a KBLI category code (not a 5-digit business code) — for navigation only, not usable for company registration.', id: 'Ini adalah kode kategori KBLI, bukan kode usaha 5 digit.' },
  ossLink: { zh: '在 OSS 官网查看完整信息', en: 'View full details on OSS', id: 'Lihat detail lengkap di OSS' },
  result: { zh: '条结果', en: 'result(s)', id: 'hasil' },
  origText: { zh: '原文（印尼文）', en: 'Original (Indonesian)', id: 'Asli (Bahasa Indonesia)' },
  riskByScale: { zh: '按经营规模的风险等级与准入许可', en: 'Risk level & licensing by business scale', id: 'Tingkat risiko & perizinan per skala usaha' },
  scaleCol: { zh: '经营规模', en: 'Business scale', id: 'Skala usaha' },
  licenseCol: { zh: '准入许可', en: 'Licensing', id: 'Perizinan' },
  defaultScaleNote: { zh: '顶部徽章按「大型企业 Usaha Besar」口径（PT PMA 通常属此类）', en: 'The badge above reflects "Usaha Besar" (large) — PT PMA is usually this scale', id: 'Lencana di atas memakai skala "Usaha Besar"' },
  copyCode: { zh: '复制编码', en: 'Copy code', id: 'Salin kode' },
  copied: { zh: '已复制', en: 'Copied', id: 'Disalin' },
  copyFailed: { zh: '复制失败', en: 'Copy failed', id: 'Gagal menyalin' },
};

// 复制到剪贴板：优先 navigator.clipboard（https / localhost），否则用 textarea 兜底
const copyToClipboard = async (text: string): Promise<boolean> => {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch { /* fall through to textarea */ }
  try {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(ta);
    return ok;
  } catch {
    return false;
  }
};
const handleCopyCode = async (code: string) => {
  const ok = await copyToClipboard(code);
  if (ok) message.success(`${tt(T.copied)} ${code}`);
  else message.error(tt(T.copyFailed));
};

// 根据 source 字段渲染版本标签：bps_2025 = 2025 标准，其它 = 2020 / 未知
const versionTag = (source?: string) => {
  if (source === 'bps_2025') return <Tag color="green" style={{ marginLeft: 6 }}>KBLI 2025</Tag>;
  return <Tag style={{ marginLeft: 6 }}>KBLI 2020</Tag>;
};

// OSS 经营规模 → 中文
const SCALE_ZH: Record<string, string> = {
  'Usaha Mikro': '微型企业',
  'Usaha Kecil': '小型企业',
  'Usaha Menengah': '中型企业',
  'Usaha Besar': '大型企业',
};
// OSS 许可类型 → 中文（未知的原样显示）
const LICENSE_ZH: Record<string, string> = {
  NIB: 'NIB（营业识别号）',
  'Sertifikat Standar': '标准认证书（Sertifikat Standar）',
  Izin: '经营许可证（Izin）',
};
const scaleLabel = (raw: string) => (lang() === 'zh' ? SCALE_ZH[raw] || raw : raw);
const licenseLabel = (raw: string) => (lang() === 'zh' ? LICENSE_ZH[raw] || raw : raw);

interface RiskMeta {
  label: Record<Lang, string>;
  tag: string;
  color: string;
  req: Record<Lang, string>;
}
const RISK: Record<string, RiskMeta> = {
  rendah: {
    label: { zh: '低风险', en: 'Low', id: 'Rendah' },
    tag: 'R',
    color: 'green',
    req: { zh: '仅需 NIB（营业识别号），无需额外许可即可经营。', en: 'NIB (business ID) only — no additional license required.', id: 'Hanya perlu NIB, tanpa izin tambahan.' },
  },
  menengah: {
    label: { zh: '中低风险', en: 'Medium-Low', id: 'Menengah Rendah' },
    tag: 'MR',
    color: 'gold',
    req: { zh: 'NIB + 标准认证书（Sertifikat Standar，企业自我声明即生效）。', en: 'NIB + Standard Certificate (self-declared by the company).', id: 'NIB + Sertifikat Standar (pernyataan mandiri).' },
  },
  menengah_tinggi: {
    label: { zh: '中高风险', en: 'Medium-High', id: 'Menengah Tinggi' },
    tag: 'MT',
    color: 'orange',
    req: { zh: 'NIB + 标准认证书（Sertifikat Standar，须经主管部门核验后生效）。', en: 'NIB + Standard Certificate (verified by the relevant authority).', id: 'NIB + Sertifikat Standar (terverifikasi pemerintah).' },
  },
  tinggi: {
    label: { zh: '高风险', en: 'High', id: 'Tinggi' },
    tag: 'T',
    color: 'red',
    req: { zh: 'NIB + 经营许可证（Izin），须主管部门审批后方可经营。', en: 'NIB + business License (Izin) approved by the relevant authority.', id: 'NIB + Izin dari kementerian/lembaga terkait.' },
  },
};

const riskTag = (raw?: string) => {
  const meta = RISK[(raw || '').trim()];
  if (!meta) return <Tag>{tt({ zh: '风险未知', en: 'Risk N/A', id: 'Risiko N/A' })}</Tag>;
  return <Tag color={meta.color}>{`${meta.tag} · ${tt(meta.label)}`}</Tag>;
};

const KbliLookup: React.FC = () => {
  const [q, setQ] = useState('');
  const [results, setResults] = useState<KbliRow[]>([]);
  const [loading, setLoading] = useState(false);
  const [searched, setSearched] = useState(false);
  const [selected, setSelected] = useState<KbliRow | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout>>();

  const doSearch = useCallback(async (term: string) => {
    const t = term.trim();
    if (!t) {
      setResults([]);
      setSearched(false);
      return;
    }
    setLoading(true);
    try {
      const res = await fetch(`${API_BASE_URL}?action=searchKbli&q=${encodeURIComponent(t)}`);
      const j = await res.json();
      setResults(j?.success && Array.isArray(j.data) ? j.data : []);
    } catch {
      setResults([]);
    }
    setLoading(false);
    setSearched(true);
  }, []);

  const onChange = (val: string) => {
    setQ(val);
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => doSearch(val), 400);
  };

  const openDetail = async (row: KbliRow) => {
    setSelected(row);
    if (!/^\d{5}$/.test(row.code)) return;
    setDetailLoading(true);
    try {
      const res = await fetch(`${API_BASE_URL}?action=getKbliEntry&code=${row.code}`);
      const j = await res.json();
      if (j?.success && j.data) {
        // getKbliEntry 走 OSS 实拉，risk_level 等字段可能为空；用列表行已有的值兜底，
        // 只让详情里"非空"的字段覆盖（避免详情把列表行的风险等级清掉）
        const fresh: Record<string, unknown> = {};
        Object.entries(j.data).forEach(([k, v]) => {
          if (v !== '' && v != null) fresh[k] = v;
        });
        setSelected({ ...row, ...fresh } as KbliRow);
      }
    } catch {
      /* keep the row we already have */
    }
    setDetailLoading(false);
  };

  if (selected) {
    const isCategory = !/^\d{5}$/.test(selected.code);
    const meta = RISK[(selected.risk_level || '').trim()];
    let scales: RiskScale[] = [];
    try {
      const parsed = JSON.parse(selected.risk_detail || '[]');
      if (Array.isArray(parsed)) scales = parsed;
    } catch {
      /* risk_detail 不是合法 JSON，按没数据处理 */
    }
    return (
      <div>
        <Button type="link" icon={<ArrowLeftOutlined />} style={{ paddingLeft: 0, marginBottom: 8 }} onClick={() => setSelected(null)}>
          {tt(T.back)}
        </Button>
        <Spin spinning={detailLoading}>
          <Card>
            <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap', marginBottom: 4 }}>
              <span style={{ fontSize: 24, fontWeight: 700, color: '#0052D9' }}>{selected.code}</span>
              {riskTag(selected.risk_level)}
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 4, flexWrap: 'wrap' }}>
              <span style={{ fontSize: 17, fontWeight: 600 }}>{selected.title_zh || selected.title}</span>
              {versionTag(selected.source)}
              <Tooltip title={tt(T.copyCode)}>
                <Button type="text" size="small" icon={<CopyOutlined />} onClick={() => handleCopyCode(selected.code)} />
              </Tooltip>
            </div>
            {selected.title_zh && selected.title ? (
              <div style={{ color: '#888', fontSize: 13, marginTop: 2 }}>{selected.title}</div>
            ) : null}

            {isCategory ? (
              <Alert style={{ marginTop: 12 }} type="warning" showIcon message={tt(T.categoryCode)} />
            ) : null}

            {scales.length > 0 ? (
              <div style={{ marginTop: 16 }}>
                <div style={{ fontWeight: 600, marginBottom: 8 }}>{tt(T.riskByScale)}</div>
                <Table<RiskScale>
                  size="small"
                  bordered
                  pagination={false}
                  rowKey="scale_code"
                  dataSource={scales}
                  columns={[
                    { title: tt(T.scaleCol), dataIndex: 'scale_name', width: 120, render: (v: string) => scaleLabel(v) },
                    { title: tt(T.riskLevel), dataIndex: 'risk', width: 120, render: (v: string) => riskTag(v) },
                    {
                      title: tt(T.licenseCol),
                      dataIndex: 'licenses',
                      render: (v: string[]) => (v && v.length ? v.map(licenseLabel).join('、') : 'NIB'),
                    },
                  ]}
                />
                <div style={{ color: '#999', fontSize: 12, marginTop: 6 }}>{tt(T.defaultScaleNote)}</div>
              </div>
            ) : (
              <Descriptions column={1} style={{ marginTop: 16 }} size="small" bordered>
                <Descriptions.Item label={tt(T.riskLevel)}>{riskTag(selected.risk_level)}</Descriptions.Item>
                <Descriptions.Item label={tt(T.requirements)}>
                  {meta ? tt(meta.req) : <span style={{ color: '#999' }}>—</span>}
                </Descriptions.Item>
              </Descriptions>
            )}

            <Descriptions column={1} style={{ marginTop: 16 }} size="small" bordered>
              {selected.min_capital && selected.min_capital > 0 ? (
                <Descriptions.Item label={tt(T.minCapital)}>
                  Rp {Number(selected.min_capital).toLocaleString('id-ID')}
                </Descriptions.Item>
              ) : null}
              <Descriptions.Item label={tt(T.description)}>
                {selected.description_zh ? (
                  <div>
                    <div style={{ whiteSpace: 'pre-wrap' }}>{selected.description_zh}</div>
                    {selected.description ? (
                      <div style={{ color: '#888', fontSize: 12, marginTop: 8, whiteSpace: 'pre-wrap', borderTop: '1px dashed #eee', paddingTop: 6 }}>
                        <span style={{ color: '#bbb' }}>{tt(T.origText)}：</span>{selected.description}
                      </div>
                    ) : null}
                  </div>
                ) : selected.description ? (
                  <span style={{ whiteSpace: 'pre-wrap' }}>{selected.description}</span>
                ) : (
                  <span style={{ color: '#999' }}>{tt(T.noDescription)}</span>
                )}
              </Descriptions.Item>
            </Descriptions>

            <div style={{ marginTop: 14 }}>
              <a
                href={selected.oss_detail_id
                  ? `https://oss.go.id/en/kbli/detail/${selected.oss_detail_id}`
                  : 'https://oss.go.id/informasi/kbli-berbasis-risiko'}
                target="_blank"
                rel="noreferrer"
              >
                {tt(T.ossLink)} →
              </a>
            </div>
          </Card>
        </Spin>
      </div>
    );
  }

  return (
    <div>
      <Input.Search
        size="large"
        allowClear
        placeholder={tt(T.placeholder)}
        enterButton={tt(T.search)}
        value={q}
        onChange={(e) => onChange(e.target.value)}
        onSearch={(v) => doSearch(v)}
        loading={loading}
      />
      <div style={{ color: '#999', fontSize: 12, margin: '8px 2px 12px' }}>{tt(T.hint)}</div>

      {loading ? (
        <div style={{ textAlign: 'center', padding: '32px 0' }}>
          <Spin />
          <div style={{ marginTop: 8, color: '#999' }}>{tt(T.searching)}</div>
        </div>
      ) : searched && results.length === 0 ? (
        <Empty description={tt(T.noResult)} image={Empty.PRESENTED_IMAGE_SIMPLE} />
      ) : results.length > 0 ? (
        <>
          <div style={{ color: '#999', fontSize: 12, marginBottom: 4 }}>{results.length} {tt(T.result)}</div>
          <List
            bordered
            dataSource={results}
            renderItem={(row) => (
              <List.Item
                style={{ cursor: 'pointer' }}
                onClick={() => openDetail(row)}
                actions={[riskTag(row.risk_level)]}
              >
                <List.Item.Meta
                  title={
                    <span>
                      <Tag color="blue">{row.code}</Tag>
                      {row.title_zh || row.title}
                      {versionTag(row.source)}
                      <Tooltip title={tt(T.copyCode)}>
                        <Button
                          type="text"
                          size="small"
                          icon={<CopyOutlined />}
                          style={{ marginLeft: 4 }}
                          onClick={(e) => { e.stopPropagation(); handleCopyCode(row.code); }}
                        />
                      </Tooltip>
                    </span>
                  }
                  description={
                    <>
                      {row.title_zh && row.title ? (
                        <div style={{ color: '#888' }}>{row.title}</div>
                      ) : null}
                      {row.description_zh ? (
                        <div
                          style={{
                            color: '#555',
                            fontSize: 12,
                            marginTop: 2,
                            display: '-webkit-box',
                            WebkitLineClamp: 2,
                            WebkitBoxOrient: 'vertical',
                            overflow: 'hidden',
                          }}
                        >
                          {row.description_zh}
                        </div>
                      ) : null}
                    </>
                  }
                />
              </List.Item>
            )}
          />
        </>
      ) : null}
    </div>
  );
};

export default KbliLookup;
