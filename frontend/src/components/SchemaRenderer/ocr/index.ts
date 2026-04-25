// OCR 分发：根据 schema 中 primaryDocs[].ocr.model 调用对应识别器
// 返回标准化的字段 map，调用方决定怎么填到 subject 数据里

import { runKtpOCR } from './ktp';
import { runNpwpOCR } from './npwp';
import { runPassportOCR } from '@/components/PassportValidator';

export interface OcrResult {
  // 字段名 → 值（与 schema subjectType.fields[].key 对应）
  extracted: Record<string, any>;
  confidence: number; // 0-1
  rawText?: string;
  // 用户提示用
  summary: string;
  level: 'ok' | 'warn' | 'error';
}

export type OcrModel =
  | 'indonesian_ktp'
  | 'indonesian_npwp'
  | 'passport_mrz';

// schema 里 primaryDocs[].ocr 形如：
//   { "model": "indonesian_ktp", "extractsTo": ["name", "ktp_no", "birth_date"] }
// extractsTo 用于过滤，只取 schema 想要的字段
export const runOCR = async (
  file: File,
  ocrConfig: { model: OcrModel; extractsTo?: string[] },
): Promise<OcrResult | null> => {
  if (!file.type.startsWith('image/')) {
    return null; // PDF / 其他非图片跳过 OCR
  }

  try {
    if (ocrConfig.model === 'indonesian_ktp') {
      const r = await runKtpOCR(file);
      const all: Record<string, any> = {
        name: r.name,
        ktp_no: r.ktp_no,
        birth_date: r.birth_date,
        birth_place: r.birth_place,
        address_text: r.address_text,
      };
      const extracted = filterExtracted(all, ocrConfig.extractsTo);
      const filledCount = Object.values(extracted).filter((v) => v !== undefined && v !== '').length;
      return {
        extracted,
        confidence: r.confidence || 0,
        rawText: r.rawText,
        summary: filledCount > 0 ? `识别到 ${filledCount} 个字段，请核对后保存` : '未能从 KTP 自动识别字段，请手填',
        level: filledCount > 0 ? 'ok' : 'warn',
      };
    }
    if (ocrConfig.model === 'indonesian_npwp') {
      const r = await runNpwpOCR(file);
      const all: Record<string, any> = {
        npwp_no: r.npwp_no,
        name: r.name,
      };
      const extracted = filterExtracted(all, ocrConfig.extractsTo);
      const filledCount = Object.values(extracted).filter((v) => v !== undefined && v !== '').length;
      return {
        extracted,
        confidence: r.confidence || 0,
        rawText: r.rawText,
        summary: filledCount > 0 ? `识别到 ${filledCount} 个字段，请核对后保存` : '未能从 NPWP 自动识别号码，请手填',
        level: filledCount > 0 ? 'ok' : 'warn',
      };
    }
    if (ocrConfig.model === 'passport_mrz') {
      const verdict: any = await runPassportOCR(file);
      const all: Record<string, any> = {
        passport_no: verdict.passportNumber,
        passport_expiry: verdict.expiryDateText,
        nationality: verdict.countryLabel || verdict.countryCode,
        // name MRZ 解析出来通常带 < 分隔，比较脏，留空让用户从护照首页手输
      };
      const extracted = filterExtracted(all, ocrConfig.extractsTo);
      const filledCount = Object.values(extracted).filter((v) => v !== undefined && v !== '').length;
      return {
        extracted,
        confidence: verdict.level === 'fail' ? 0.3 : 0.9,
        summary: verdict.summary || (filledCount > 0 ? `识别到 ${filledCount} 个字段` : '护照 MRZ 识别失败，请手填'),
        level: filledCount > 0 ? 'ok' : 'warn',
      };
    }
  } catch (e: any) {
    return {
      extracted: {},
      confidence: 0,
      summary: 'OCR 出错：' + (e?.message || e),
      level: 'error',
    };
  }

  return null;
};

const filterExtracted = (all: Record<string, any>, allowKeys?: string[]): Record<string, any> => {
  if (!allowKeys || allowKeys.length === 0) {
    // 没声明的话全部返回，让上层挑
    const out: Record<string, any> = {};
    for (const [k, v] of Object.entries(all)) {
      if (v !== undefined && v !== '' && v !== null) out[k] = v;
    }
    return out;
  }
  const out: Record<string, any> = {};
  for (const k of allowKeys) {
    if (all[k] !== undefined && all[k] !== '' && all[k] !== null) out[k] = all[k];
  }
  return out;
};

const toIsoDate = (d: Date | string): string => {
  if (!d) return '';
  const date = typeof d === 'string' ? new Date(d) : d;
  if (isNaN(date.getTime())) return '';
  return date.toISOString().slice(0, 10);
};
