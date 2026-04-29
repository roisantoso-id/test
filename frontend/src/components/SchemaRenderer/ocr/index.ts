// OCR 分发：根据 schema 中 primaryDocs[].ocr.model 调用对应识别器
// 返回标准化的字段 map，调用方决定怎么填到 subject 数据里

import { runKtpOCR } from './ktp';
import { runNpwpOCR } from './npwp';
import { getWorker, prepareImage } from './worker';
import { parseMRZ, validateMRZ, COUNTRY_PATTERNS } from '@/components/PassportValidator/mrz';
import { API_BASE_URL } from '@/services/config';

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
  const isImage = file.type.startsWith('image/');
  const isPdf = file.type === 'application/pdf';
  if (!isImage && !isPdf) {
    return null; // 其他类型跳过 OCR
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
      // 1) 本地 Tesseract MRZ
      const dataUrl = await prepareImage(file);
      const Tesseract: any = await import('tesseract.js');
      const worker: any = await Tesseract.createWorker('eng');
      let verdict: ReturnType<typeof validateMRZ> | null = null;
      let mrz: ReturnType<typeof parseMRZ> | null = null;
      try {
        await worker.setParameters({
          tessedit_char_whitelist: 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789<',
        });
        const { data } = await worker.recognize(dataUrl);
        const text: string = data?.text || '';
        mrz = parseMRZ(text);
        verdict = validateMRZ(mrz);
      } finally {
        try { await worker.terminate(); } catch {}
      }

      // 2) 判断是否要二次识别 —— 本地识别非 ok 即兜底（warn / fail / 出错）
      const localFailed = !verdict || verdict.level !== 'ok';

      if (localFailed && file.type.startsWith('image/')) {
        const cloud = await callAliyunPassportOcrSchema(file);
        if (cloud && cloud.passport_number) {
          const all: Record<string, any> = {
            name: cloud.name_pinyin || cloud.name,
            passport_no: cloud.passport_number,
            passport_expiry: cloud.expiry_date ? normalizeDate(cloud.expiry_date) : '',
            nationality: cloud.nationality || '',
          };
          const extracted = filterExtracted(all, ocrConfig.extractsTo);
          const filledCount = Object.values(extracted).filter((v) => v !== undefined && v !== '').length;
          return {
            extracted,
            confidence: 0.95,
            summary: filledCount > 0 ? `阿里云 OCR 识别到 ${filledCount} 个字段，请核对后保存` : '云端识别也未取到字段',
            level: filledCount > 0 ? 'ok' : 'warn',
          };
        }
      }

      // 3) 落回本地结果
      const all: Record<string, any> = {
        passport_no: verdict?.passportNumber,
        passport_expiry: verdict?.expiryDateText,
        nationality: verdict?.countryLabel || verdict?.countryCode,
      };
      const extracted = filterExtracted(all, ocrConfig.extractsTo);
      const filledCount = Object.values(extracted).filter((v) => v !== undefined && v !== '').length;
      return {
        extracted,
        confidence: verdict?.level === 'fail' ? 0.3 : 0.9,
        summary: verdict?.summary || (filledCount > 0 ? `识别到 ${filledCount} 个字段` : '护照 MRZ 识别失败，请手填'),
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

// "2030-01-15" / "20300115" / "2030.01.15" → "2030-01-15"
const normalizeDate = (s: string): string => {
  const m = s.match(/(\d{4})\D?(\d{1,2})\D?(\d{1,2})/);
  if (!m) return '';
  return `${m[1]}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}`;
};

const callAliyunPassportOcrSchema = async (file: File): Promise<any | null> => {
  try {
    const fd = new FormData();
    fd.append('file', file);
    const res = await fetch(`${API_BASE_URL}?action=aliyunPassportOcr`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${localStorage.getItem('token') || ''}` },
      body: fd,
    });
    const json = await res.json();
    if (!json?.success) {
      // eslint-disable-next-line no-console
      console.warn('[aliyun-ocr/schema] fallback failed:', json?.errorMessage);
      return null;
    }
    return json.data || null;
  } catch (e) {
    // eslint-disable-next-line no-console
    console.warn('[aliyun-ocr/schema] network error:', e);
    return null;
  }
};
