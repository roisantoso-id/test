import { Modal, message, Button, Typography } from 'antd';
import { UploadOutlined, LoadingOutlined } from '@ant-design/icons';
import React, { useState } from 'react';
import Upload from 'antd/es/upload';
import { runPassportOCR } from './ocr';
import type { ValidationVerdict } from './mrz';

const { Text, Paragraph } = Typography;

export { PassportExampleButton } from './example';
export { runPassportOCR } from './ocr';

// Detect whether a doc name refers to a passport.
export const isPassportDoc = (name: string): boolean => {
  if (!name) return false;
  const s = name.toLowerCase();
  return s.includes('护照') || s.includes('passport');
};

export type PassportUploadProps = {
  // Perform the actual upload. Receives the approved File and must succeed/throw.
  doUpload: (file: File) => Promise<void>;
  // Button label
  children?: React.ReactNode;
  buttonProps?: React.ComponentProps<typeof Button>;
  accept?: string;
  // If this doc isn't a passport, caller can pass false to skip OCR entirely.
  enableOCR?: boolean;
};

const showVerdictAndConfirm = (v: ValidationVerdict): Promise<boolean> =>
  new Promise((resolve) => {
    if (v.level === 'ok') {
      message.success(v.summary);
      resolve(true);
      return;
    }
    Modal.confirm({
      title: '护照识别异常',
      width: 520,
      okText: '仍然提交',
      cancelText: '重新拍摄上传',
      okButtonProps: { danger: true },
      content: (
        <div>
          <Paragraph style={{ marginBottom: 8 }}>
            <Text strong>{v.summary}</Text>
          </Paragraph>
          {v.passportNumber && (
            <Paragraph style={{ marginBottom: 8, color: '#555' }}>
              识别到护照号：<Text code>{v.passportNumber}</Text>
              {v.countryLabel ? <Text type="secondary">（{v.countryLabel}）</Text> : null}
            </Paragraph>
          )}
          <ul style={{ paddingLeft: 20, color: '#d48806', fontSize: 13, marginBottom: 8 }}>
            {v.details.map((d, i) => (
              <li key={i}>{d}</li>
            ))}
          </ul>
          <Text type="secondary" style={{ fontSize: 12 }}>
            建议重新拍摄上传；若确认原件信息无误，也可选择仍然提交，但将被标记为待人工审核。
          </Text>
        </div>
      ),
      onOk: () => resolve(true),
      onCancel: () => resolve(false),
    });
  });

export const PassportUploadButton: React.FC<PassportUploadProps> = ({
  doUpload,
  children,
  buttonProps,
  accept,
  enableOCR = true,
}) => {
  const [ocrLoading, setOcrLoading] = useState(false);

  return (
    <Upload
      name="file"
      accept={accept}
      showUploadList={false}
      customRequest={async ({ file, onSuccess, onError }) => {
        const f = file as File;
        try {
          let approved = true;
          if (enableOCR && f.type.startsWith('image/')) {
            setOcrLoading(true);
            const verdict = await runPassportOCR(f);
            setOcrLoading(false);
            approved = await showVerdictAndConfirm(verdict);
          }
          if (!approved) {
            onError?.(new Error('user cancelled'));
            return;
          }
          await doUpload(f);
          onSuccess?.({} as any, f as any);
        } catch (e: any) {
          setOcrLoading(false);
          message.error(e?.message || '上传失败');
          onError?.(e);
        }
      }}
    >
      <Button
        icon={ocrLoading ? <LoadingOutlined /> : <UploadOutlined />}
        disabled={ocrLoading}
        {...buttonProps}
      >
        {ocrLoading ? '识别中...' : children || '上传护照'}
      </Button>
    </Upload>
  );
};

export default PassportUploadButton;
