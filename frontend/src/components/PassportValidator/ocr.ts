// Lazy-loaded Tesseract OCR for passport MRZ.
// Worker is cached across calls.

import { parseMRZ, validateMRZ, computeExpiryStatus, COUNTRY_PATTERNS } from './mrz';
import type { ValidationVerdict, MRZResult } from './mrz';
import { API_BASE_URL } from '@/services/config';

let workerPromise: Promise<any> | null = null;

const loadWorker = async () => {
  if (!workerPromise) {
    workerPromise = (async () => {
      const Tesseract = await import('tesseract.js');
      const worker: any = await (Tesseract as any).createWorker('eng');
      // Restrict charset to MRZ-valid chars for better accuracy.
      await worker.setParameters({
        tessedit_char_whitelist: 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789<',
      });
      return worker;
    })();
  }
  return workerPromise;
};

// Downscale overly large images for speed. Accepts File/Blob, returns dataURL.
const prepareImage = async (file: File): Promise<string> => {
  if (file.type === 'application/pdf') {
    // PDFs are not supported by Tesseract directly — skip OCR.
    throw new Error('PDF_UNSUPPORTED');
  }
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = reject;
      el.src = url;
    });
    const maxW = 1600;
    const scale = img.width > maxW ? maxW / img.width : 1;
    const w = Math.round(img.width * scale);
    const h = Math.round(img.height * scale);
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d')!;
    ctx.drawImage(img, 0, 0, w, h);
    return canvas.toDataURL('image/jpeg', 0.92);
  } finally {
    URL.revokeObjectURL(url);
  }
};

// 本地 Tesseract MRZ 识别 — 主路径
const runPassportOCRLocal = async (file: File): Promise<{ verdict: ValidationVerdict; mrz: MRZResult | null }> => {
  if (file.type === 'application/pdf') {
    return {
      verdict: {
        level: 'warn',
        summary: 'PDF 无法自动识别',
        details: ['系统暂不支持 PDF 自动识别护照号，请核对后提交，或改用图片格式上传。'],
        expiryStatus: 'unknown',
        monthsUntilExpiry: null,
      },
      mrz: null,
    };
  }
  if (!file.type.startsWith('image/')) {
    return {
      verdict: {
        level: 'warn',
        summary: '非图片文件跳过识别',
        details: ['当前文件不是图片，系统未进行护照号自动校验。'],
        expiryStatus: 'unknown',
        monthsUntilExpiry: null,
      },
      mrz: null,
    };
  }
  const dataUrl = await prepareImage(file);
  const worker = await loadWorker();
  const { data } = await worker.recognize(dataUrl);
  const text: string = data?.text || '';
  const mrz = parseMRZ(text);
  return { verdict: validateMRZ(mrz), mrz };
};

// 阿里云护照 OCR fallback ——本地识别失败/拿不到护照号时调用
type AliyunPassportData = {
  name?: string;
  name_pinyin?: string;
  passport_number?: string;
  nationality?: string;
  birth_date?: string;
  expiry_date?: string;
  issue_date?: string;
  gender?: string;
};

const callAliyunPassportOcr = async (file: File): Promise<{ data: AliyunPassportData | null; error?: string }> => {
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
      console.warn('[aliyun-ocr] fallback failed:', json?.errorMessage);
      return { data: null, error: json?.errorMessage || '云端识别接口未返回成功' };
    }
    return { data: (json.data || null) as AliyunPassportData | null };
  } catch (e: any) {
    // eslint-disable-next-line no-console
    console.warn('[aliyun-ocr] network error:', e);
    return { data: null, error: '云端识别网络错误：' + (e?.message || e) };
  }
};

// 把 Aliyun 返回字段标准化成 ValidationVerdict
const verdictFromAliyun = (d: AliyunPassportData): ValidationVerdict => {
  const passportNumber = (d.passport_number || '').toUpperCase().replace(/\s+/g, '');
  const countryCode = (d.nationality || 'CHN').toUpperCase().slice(0, 3);
  const country = COUNTRY_PATTERNS[countryCode];
  // expiry_date 可能形如 "2030-01-15" / "20300115" / "2030.01.15"
  let expiryDate: Date | null = null;
  if (d.expiry_date) {
    const m = d.expiry_date.match(/(\d{4})\D?(\d{1,2})\D?(\d{1,2})/);
    if (m) {
      const y = parseInt(m[1], 10);
      const mo = parseInt(m[2], 10);
      const dd = parseInt(m[3], 10);
      const dt = new Date(y, mo - 1, dd);
      if (dt.getFullYear() === y && dt.getMonth() === mo - 1 && dt.getDate() === dd) {
        expiryDate = dt;
      }
    }
  }
  const expiryDateText = expiryDate
    ? `${expiryDate.getFullYear()}-${String(expiryDate.getMonth() + 1).padStart(2, '0')}-${String(expiryDate.getDate()).padStart(2, '0')}`
    : undefined;
  let monthsUntilExpiry: number | null = null;
  if (expiryDate) {
    const now = new Date();
    monthsUntilExpiry = (expiryDate.getFullYear() - now.getFullYear()) * 12 + (expiryDate.getMonth() - now.getMonth());
    if (expiryDate.getDate() < now.getDate()) monthsUntilExpiry -= 1;
  }
  // 复用原 MRZ 同款判定（>=18 ok / 6-18 short_only / <6 blocked / null unknown）
  const mrzLike: MRZResult = {
    found: !!passportNumber,
    complete: !!passportNumber,
    passportNumber,
    passportNumberClean: passportNumber,
    countryCode,
    checkDigitOK: true,
    rawLines: [],
    expiryDateRaw: '',
    expiryCheckDigitOK: true,
    expiryDate,
    monthsUntilExpiry,
  };
  const expiryStatus = computeExpiryStatus(mrzLike);

  if (!passportNumber) {
    return {
      level: 'warn',
      summary: '阿里云 OCR 也未识别到护照号，请人工核对',
      details: [],
      expiryStatus,
      monthsUntilExpiry,
      expiryDateText,
    };
  }

  if (expiryStatus === 'blocked') {
    return {
      level: 'fail',
      summary: `护照有效期不足 6 个月${expiryDateText ? `（到期：${expiryDateText}）` : ''}，无法办理任何签证`,
      details: ['根据印尼出入境规定，无论办理哪种签证，护照至少需保留 6 个月以上有效期。', '请先更新护照后再上传。'],
      passportNumber,
      countryCode,
      countryLabel: country?.label,
      expiryStatus,
      monthsUntilExpiry,
      expiryDateText,
    };
  }
  if (expiryStatus === 'short_only') {
    return {
      level: 'warn',
      summary: `护照有效期 ${monthsUntilExpiry} 个月${expiryDateText ? `（到期：${expiryDateText}）` : ''}，不足 18 个月`,
      details: [
        '短期签证要求护照 6 个月以上有效期 — 可以办理；',
        '长期签证要求护照 18 个月以上有效期 — 不能办理，请更新护照后再来。',
        '请确认本次办理是短期签证还是长期签证。',
      ],
      passportNumber,
      countryCode,
      countryLabel: country?.label,
      expiryStatus,
      monthsUntilExpiry,
      expiryDateText,
    };
  }
  return {
    level: 'ok',
    summary: `阿里云 OCR 识别通过：${country ? country.label : countryCode} 护照号 ${passportNumber}${expiryDateText ? `，有效期至 ${expiryDateText}（${monthsUntilExpiry} 个月）` : ''}`,
    details: [],
    passportNumber,
    countryCode,
    countryLabel: country?.label,
    expiryStatus,
    monthsUntilExpiry,
    expiryDateText,
  };
};

// 是否需要走云端 fallback：本地非 ok 即触发（包括 warn / fail / 出错），
// 这样"护照识别异常" Modal 出现前会先尝试 Aliyun 二次识别
const needsCloudFallback = (file: File, verdict: ValidationVerdict, mrz: MRZResult | null): boolean => {
  // 仅图片走 fallback —— PDF / 非图片云端这条接口也吃不下
  if (!file.type.startsWith('image/')) return false;
  // 到期被硬阻断（blocked）已经是确定结论，没必要再请求一次
  if (verdict.expiryStatus === 'blocked') return false;
  // 本地通过则不必走云
  if (verdict.level === 'ok') return false;
  // 其它情况一律尝试云端：MRZ 未找到 / 校验位错 / 国格式不符 / OCR 异常 / short_only 但护照号识别有疑问
  return true;
};

export const runPassportOCR = async (file: File): Promise<ValidationVerdict> => {
  let local: { verdict: ValidationVerdict; mrz: MRZResult | null };
  try {
    local = await runPassportOCRLocal(file);
  } catch (e: any) {
    local = {
      verdict: {
        level: 'warn',
        summary: '识别过程出错',
        details: [String(e?.message || e) || '未知错误，请手动核对护照内容。'],
        expiryStatus: 'unknown',
        monthsUntilExpiry: null,
      },
      mrz: null,
    };
  }

  if (!needsCloudFallback(file, local.verdict, local.mrz)) {
    return local.verdict;
  }

  // 二次识别：调用阿里云 OCR
  // eslint-disable-next-line no-console
  console.info('[passport-ocr] local result', local.verdict.level, '— trying Aliyun fallback');
  const cloud = await callAliyunPassportOcr(file);
  if (!cloud.data || !cloud.data.passport_number) {
    // 云端也失败 — 返回原本地结果（保留原 details 让用户知道情况）
    const tail = cloud.error
      ? `已尝试云端 OCR 二次识别失败：${cloud.error}`
      : '已尝试云端 OCR 二次识别，仍未识别到护照号。';
    return {
      ...local.verdict,
      details: [...(local.verdict.details || []), tail],
    };
  }
  return verdictFromAliyun(cloud.data);
};
