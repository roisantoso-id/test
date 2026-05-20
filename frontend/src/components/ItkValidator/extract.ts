// ITK/ITAS 文本抽取：PDF 走 pdfjs-dist，图片走 tesseract.js
// Worker / pdfjs 懒加载

import { parseItkText, evaluateItk } from './parser';
import type { ItkVerdict } from './parser';

let tessWorker: Promise<any> | null = null;
let pdfjsPromise: Promise<any> | null = null;

const loadTesseract = async () => {
  if (!tessWorker) {
    tessWorker = (async () => {
      const Tesseract = await import('tesseract.js');
      const worker: any = await (Tesseract as any).createWorker('eng');
      // 不限制字符集：ITK 文本里有冒号、斜杠、数字、字母
      return worker;
    })();
  }
  return tessWorker;
};

const loadPdfjs = async () => {
  if (!pdfjsPromise) {
    pdfjsPromise = (async () => {
      // @ts-ignore
      const pdfjs: any = await import('pdfjs-dist/build/pdf.mjs');
      // Worker 走 CDN（unpkg），避免 webpack/vite 打包 worker 的差异
      const version = pdfjs.version || '4.0.379';
      pdfjs.GlobalWorkerOptions.workerSrc =
        `https://unpkg.com/pdfjs-dist@${version}/build/pdf.worker.min.mjs`;
      return pdfjs;
    })();
  }
  return pdfjsPromise;
};

async function extractPdfText(file: File): Promise<string> {
  const pdfjs = await loadPdfjs();
  const buf = await file.arrayBuffer();
  const doc = await pdfjs.getDocument({ data: buf }).promise;
  let text = '';
  const maxPages = Math.min(doc.numPages, 3);
  for (let i = 1; i <= maxPages; i++) {
    const page = await doc.getPage(i);
    const content = await page.getTextContent();
    text += content.items.map((it: any) => it.str).join('\n') + '\n';
  }
  return text;
}

async function imageToDataUrl(file: File): Promise<string> {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = reject;
      el.src = url;
    });
    const maxW = 1800;
    const scale = img.width > maxW ? maxW / img.width : 1;
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(img.width * scale);
    canvas.height = Math.round(img.height * scale);
    const ctx = canvas.getContext('2d')!;
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    return canvas.toDataURL('image/jpeg', 0.92);
  } finally {
    URL.revokeObjectURL(url);
  }
}

async function extractImageText(file: File): Promise<string> {
  const dataUrl = await imageToDataUrl(file);
  const worker = await loadTesseract();
  const { data } = await worker.recognize(dataUrl);
  return data?.text || '';
}

// 对外：给一个文件，返回 ITK 校验结果
export async function validateItkFile(file: File): Promise<ItkVerdict> {
  try {
    const isPdf =
      file.type === 'application/pdf' ||
      file.name.toLowerCase().endsWith('.pdf');
    const isImage = file.type.startsWith('image/');
    if (!isPdf && !isImage) {
      return {
        fields: { permitNumber: null, permitIndex: null, stayExpiry: null, passportNumber: null, passportExpiry: null, name: null, visaIndex: null, visaNo: null, rawText: '' },
        daysUntilStayExpiry: null,
        level: 'unknown',
        summary: '非 PDF/图片文件，跳过识别',
        details: ['请核对 ITK/ITAS 有效期是否符合要求。'],
      };
    }
    const text = isPdf ? await extractPdfText(file) : await extractImageText(file);
    const fields = parseItkText(text);
    return evaluateItk(fields);
  } catch (e: any) {
    return {
      fields: { permitNumber: null, permitIndex: null, stayExpiry: null, passportNumber: null, passportExpiry: null, name: null, visaIndex: null, visaNo: null, rawText: '' },
      daysUntilStayExpiry: null,
      level: 'unknown',
      summary: '识别过程出错',
      details: [String(e?.message || e) || '未知错误，请人工核对。'],
    };
  }
}
