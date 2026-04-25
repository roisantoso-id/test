// NPWP（印尼税卡）OCR 解析
// 旧格式：xx.xxx.xxx.x-xxx.xxx (15 位)
// 新格式：纯 16 位 (与 KTP 同号或个体不同)
// 卡上还有姓名 + 地址，这里只关心号码 + 姓名

import { getWorker, prepareImage } from './worker';

export interface NpwpFields {
  npwp_no?: string;       // 标准化为 xx.xxx.xxx.x-xxx.xxx 或 16 位
  name?: string;
  rawText?: string;
  confidence?: number;
}

const NPWP_RE_DOT = /\b(\d{2}\.\d{3}\.\d{3}\.\d-\d{3}\.\d{3})\b/;
const NPWP_RE_NODOT = /\b(\d{15})\b/;
const NPWP_RE_NEW16 = /\b(\d{16})\b/;

const formatNpwp = (raw: string): string => {
  // 15 位无点 → 加点；16 位新格式不变
  if (/^\d{15}$/.test(raw)) {
    return `${raw.slice(0, 2)}.${raw.slice(2, 5)}.${raw.slice(5, 8)}.${raw.slice(8, 9)}-${raw.slice(9, 12)}.${raw.slice(12, 15)}`;
  }
  return raw;
};

export const parseNpwpText = (text: string): NpwpFields => {
  const fields: NpwpFields = { rawText: text };
  const oneLine = text.replace(/\s+/g, ' ');

  let m = oneLine.match(NPWP_RE_DOT);
  if (m) fields.npwp_no = m[1];
  if (!fields.npwp_no) {
    m = oneLine.match(NPWP_RE_NODOT);
    if (m) fields.npwp_no = formatNpwp(m[1]);
  }
  if (!fields.npwp_no) {
    m = oneLine.match(NPWP_RE_NEW16);
    if (m) fields.npwp_no = m[1];
  }

  // 姓名通常在 NPWP 号下面那行，全大写
  const lines = text.split('\n').map((l) => l.trim()).filter(Boolean);
  if (fields.npwp_no) {
    const idx = lines.findIndex((l) => l.includes(fields.npwp_no!) || l.replace(/[^\d]/g, '').includes(fields.npwp_no!.replace(/\D/g, '')));
    for (let j = idx + 1; j < Math.min(idx + 4, lines.length); j++) {
      const cleaned = lines[j].replace(/[^A-Za-z .\-']/g, '').trim();
      if (/^[A-Z][A-Z .\-']{2,40}$/.test(cleaned) && cleaned.length >= 4) {
        fields.name = cleaned;
        break;
      }
    }
  }

  return fields;
};

export const runNpwpOCR = async (file: File): Promise<NpwpFields> => {
  try {
    const dataUrl = await prepareImage(file);
    const worker = await getWorker('ind');
    const { data } = await worker.recognize(dataUrl);
    const text: string = data?.text || '';
    const result = parseNpwpText(text);
    result.confidence = (data?.confidence || 0) / 100;
    return result;
  } catch (e: any) {
    return { rawText: '', confidence: 0 };
  }
};
