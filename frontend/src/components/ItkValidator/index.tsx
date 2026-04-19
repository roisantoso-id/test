// ITK/ITAS 有效期校验 UI 组件
// - 接收一个 File（PDF 或图片），自动识别 STAY PERMIT EXPIRY，显示剩余天数
// - 级别：ok(>30) / warn(<=30) / danger(<=14) / expired(<0)
// - 可配置显示详细字段（permit number 等）

import React, { useEffect, useState } from 'react';
import { Alert, Spin, Descriptions, Tag } from 'antd';
import { validateItkFile } from './extract';
import type { ItkVerdict } from './parser';

export interface ItkValidatorProps {
  file: File | null;
  showDetails?: boolean;
  onResult?: (v: ItkVerdict) => void;
}

const levelType = (l: ItkVerdict['level']): 'success' | 'warning' | 'error' | 'info' => {
  if (l === 'ok') return 'success';
  if (l === 'warn') return 'warning';
  if (l === 'danger' || l === 'expired') return 'error';
  return 'info';
};

const fmtDate = (d: Date | null): string => {
  if (!d) return '-';
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

export const ItkValidator: React.FC<ItkValidatorProps> = ({ file, showDetails, onResult }) => {
  const [loading, setLoading] = useState(false);
  const [verdict, setVerdict] = useState<ItkVerdict | null>(null);

  useEffect(() => {
    if (!file) {
      setVerdict(null);
      return;
    }
    let cancelled = false;
    setLoading(true);
    validateItkFile(file)
      .then((v) => {
        if (!cancelled) {
          setVerdict(v);
          onResult?.(v);
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [file]);

  if (!file) return null;
  if (loading) {
    return (
      <div style={{ padding: 8 }}>
        <Spin size="small" /> <span style={{ marginLeft: 8 }}>正在识别 ITK/ITAS 有效期...</span>
      </div>
    );
  }
  if (!verdict) return null;

  return (
    <div style={{ marginTop: 8 }}>
      <Alert
        type={levelType(verdict.level)}
        showIcon
        message={verdict.summary}
        description={
          showDetails && (verdict.details.length > 0 || verdict.fields.stayExpiry) ? (
            <div style={{ marginTop: 6 }}>
              {verdict.fields.stayExpiry ? (
                <Descriptions size="small" column={2} style={{ fontSize: 12 }}>
                  {verdict.fields.name ? (
                    <Descriptions.Item label="姓名">{verdict.fields.name}</Descriptions.Item>
                  ) : null}
                  {verdict.fields.permitNumber ? (
                    <Descriptions.Item label="Permit Number">{verdict.fields.permitNumber}</Descriptions.Item>
                  ) : null}
                  {verdict.fields.permitIndex ? (
                    <Descriptions.Item label="Index">
                      <Tag>{verdict.fields.permitIndex}</Tag>
                    </Descriptions.Item>
                  ) : null}
                  <Descriptions.Item label="ITK 有效期至">{fmtDate(verdict.fields.stayExpiry)}</Descriptions.Item>
                  {verdict.daysUntilStayExpiry !== null ? (
                    <Descriptions.Item label="剩余天数">
                      <Tag color={verdict.level === 'ok' ? 'green' : verdict.level === 'warn' ? 'orange' : 'red'}>
                        {verdict.daysUntilStayExpiry} 天
                      </Tag>
                    </Descriptions.Item>
                  ) : null}
                  {verdict.fields.passportNumber ? (
                    <Descriptions.Item label="护照号">{verdict.fields.passportNumber}</Descriptions.Item>
                  ) : null}
                  {verdict.fields.passportExpiry ? (
                    <Descriptions.Item label="护照有效期">{fmtDate(verdict.fields.passportExpiry)}</Descriptions.Item>
                  ) : null}
                </Descriptions>
              ) : (
                <ul style={{ margin: 0, paddingLeft: 20 }}>
                  {verdict.details.map((d, i) => (
                    <li key={i}>{d}</li>
                  ))}
                </ul>
              )}
            </div>
          ) : null
        }
      />
    </div>
  );
};

// 命名判断：基于文件名/文档名判断是否 ITK/ITAS 类文档（用来决定是否需要识别）
export function isItkDocument(docName: string | undefined, fileName: string | undefined): boolean {
  const s = ((docName || '') + ' ' + (fileName || '')).toUpperCase();
  if (!s.trim()) return false;
  return /\bITK\b|\bITAS\b|BRIDGING_?ITK|STAY\s*PERMIT/.test(s);
}

export { validateItkFile };
export type { ItkVerdict } from './parser';
