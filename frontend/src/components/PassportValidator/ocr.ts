// Lazy-loaded Tesseract OCR for passport MRZ.
// Worker is cached across calls.

import { parseMRZ, validateMRZ } from './mrz';
import type { ValidationVerdict } from './mrz';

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

export const runPassportOCR = async (file: File): Promise<ValidationVerdict> => {
  try {
    if (file.type === 'application/pdf') {
      return {
        level: 'warn',
        summary: 'PDF 无法自动识别',
        details: ['系统暂不支持 PDF 自动识别护照号，请核对后提交，或改用图片格式上传。'],
        expiryStatus: 'unknown',
        monthsUntilExpiry: null,
      };
    }
    if (!file.type.startsWith('image/')) {
      return {
        level: 'warn',
        summary: '非图片文件跳过识别',
        details: ['当前文件不是图片，系统未进行护照号自动校验。'],
        expiryStatus: 'unknown',
        monthsUntilExpiry: null,
      };
    }
    const dataUrl = await prepareImage(file);
    const worker = await loadWorker();
    const { data } = await worker.recognize(dataUrl);
    const text: string = data?.text || '';
    const mrz = parseMRZ(text);
    return validateMRZ(mrz);
  } catch (e: any) {
    return {
      level: 'warn',
      summary: '识别过程出错',
      details: [String(e?.message || e) || '未知错误，请手动核对护照内容。'],
      expiryStatus: 'unknown',
      monthsUntilExpiry: null,
    };
  }
};
