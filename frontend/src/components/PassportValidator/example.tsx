import { Modal, Typography } from 'antd';
import { InfoCircleOutlined } from '@ant-design/icons';
import React, { useState } from 'react';

const { Text, Paragraph } = Typography;

// Inline SVG illustration of a passport data page with MRZ highlighted.
const PassportSVG: React.FC = () => (
  <svg viewBox="0 0 520 360" width="100%" style={{ maxWidth: 520, border: '1px solid #e8e8e8', borderRadius: 6, background: '#fafafa' }}>
    {/* outer page */}
    <rect x="10" y="10" width="500" height="340" rx="10" fill="#fff" stroke="#333" strokeWidth="2" />
    {/* photo */}
    <rect x="30" y="40" width="110" height="140" fill="#f0f0f0" stroke="#888" strokeWidth="1.5" />
    <circle cx="85" cy="90" r="22" fill="#ccc" />
    <path d="M55 150 Q85 115 115 150 Z" fill="#ccc" />
    <text x="85" y="200" fontSize="11" fill="#888" textAnchor="middle">个人照片</text>
    {/* fields */}
    <g fontFamily="monospace" fontSize="11" fill="#555">
      <text x="160" y="55">Type / 类型     P</text>
      <text x="160" y="75">Country / 国家   CHN</text>
      <text x="160" y="95">Passport No.    E12345678</text>
      <text x="160" y="115">Surname         ZHANG</text>
      <text x="160" y="135">Given Name      SAN</text>
      <text x="160" y="155">Nationality     CHINESE</text>
      <text x="160" y="175">DOB             01 JAN 1990</text>
      <text x="160" y="195">Sex             M</text>
      <text x="160" y="215">Place of Birth  BEIJING</text>
      <text x="160" y="235">Date of Issue   01 JAN 2020</text>
      <text x="160" y="255">Date of Expiry  01 JAN 2030</text>
    </g>
    {/* MRZ highlight box */}
    <rect x="20" y="275" width="480" height="60" fill="#fff8e1" stroke="#fa8c16" strokeWidth="2" strokeDasharray="4 3" />
    <text x="30" y="293" fontSize="10" fill="#fa8c16" fontWeight="700">↓ 机读码（MRZ）· 必须清晰完整</text>
    <g fontFamily="Courier,monospace" fontSize="13" fill="#111" letterSpacing="1.4">
      <text x="30" y="315">P&lt;CHNZHANG&lt;&lt;SAN&lt;&lt;&lt;&lt;&lt;&lt;&lt;&lt;&lt;&lt;&lt;&lt;&lt;&lt;&lt;&lt;&lt;&lt;&lt;&lt;&lt;&lt;&lt;&lt;&lt;&lt;&lt;&lt;&lt;&lt;&lt;&lt;&lt;</text>
      <text x="30" y="332">E12345678&lt;2CHN9001017M3001014&lt;&lt;&lt;&lt;&lt;&lt;&lt;&lt;&lt;&lt;&lt;&lt;04</text>
    </g>
  </svg>
);

export const PassportExampleButton: React.FC<{ children?: React.ReactNode; size?: 'small' | 'middle' | 'large' }> = ({ children, size }) => {
  const [open, setOpen] = useState(false);
  return (
    <>
      <a
        onClick={(e) => {
          e.preventDefault();
          e.stopPropagation();
          setOpen(true);
        }}
        style={{ fontSize: size === 'small' ? 12 : 13 }}
      >
        <InfoCircleOutlined style={{ marginRight: 4 }} />
        {children || '护照拍摄示例'}
      </a>
      <Modal
        title="护照拍摄要求"
        open={open}
        onCancel={() => setOpen(false)}
        footer={null}
        width={600}
      >
        <PassportSVG />
        <Paragraph style={{ marginTop: 16, marginBottom: 4 }}>
          <Text strong>请按以下要求拍摄护照个人信息页：</Text>
        </Paragraph>
        <ul style={{ paddingLeft: 20, color: '#555', fontSize: 13 }}>
          <li>完整拍摄整页，<Text type="danger">四个角都要在画面内</Text>，不要裁切或遮挡</li>
          <li><Text type="danger">底部两行机读码</Text>（图中橙框区域）必须清晰、连续、无反光</li>
          <li>光线均匀，避免使用闪光灯造成反光；护照平放、不要倾斜</li>
          <li>对焦清晰，文字无模糊，分辨率建议 1200×800 以上</li>
          <li>支持格式：JPG / PNG / PDF，大小不超过 20MB</li>
        </ul>
        <Paragraph style={{ marginTop: 12, fontSize: 12, color: '#999' }}>
          系统将自动识别护照号并校验；若因反光或遮挡导致识别失败，会提示您重新上传。
        </Paragraph>
      </Modal>
    </>
  );
};

export default PassportExampleButton;
