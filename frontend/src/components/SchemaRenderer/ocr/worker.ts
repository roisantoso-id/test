// 通用 Tesseract worker 加载，按语言缓存
let workersByLang: Record<string, Promise<any>> = {};

export const getWorker = async (lang: 'eng' | 'ind' | 'eng+ind' = 'ind'): Promise<any> => {
  if (!workersByLang[lang]) {
    workersByLang[lang] = (async () => {
      const Tesseract = await import('tesseract.js');
      const worker: any = await (Tesseract as any).createWorker(lang);
      return worker;
    })();
  }
  return workersByLang[lang];
};

// pdfjs 懒加载（与 ItkValidator 相同模式）
let pdfjsPromise: Promise<any> | null = null;
const loadPdfjs = async () => {
  if (!pdfjsPromise) {
    pdfjsPromise = (async () => {
      // @ts-ignore
      const pdfjs: any = await import('pdfjs-dist/build/pdf.mjs');
      const version = pdfjs.version || '4.0.379';
      pdfjs.GlobalWorkerOptions.workerSrc =
        `https://unpkg.com/pdfjs-dist@${version}/build/pdf.worker.min.mjs`;
      return pdfjs;
    })();
  }
  return pdfjsPromise;
};

// 把 PDF 第 1 页渲染成图片 dataURL（用于护照/KTP/NPWP 扫描件 OCR）
const pdfFirstPageToDataUrl = async (file: File): Promise<string> => {
  const pdfjs = await loadPdfjs();
  const buf = await file.arrayBuffer();
  const doc = await pdfjs.getDocument({ data: buf }).promise;
  const page = await doc.getPage(1);
  // 高分辨率渲染（scale=2.5）保证 OCR 准确率
  const viewport = page.getViewport({ scale: 2.5 });
  const canvas = document.createElement('canvas');
  canvas.width = viewport.width;
  canvas.height = viewport.height;
  const ctx = canvas.getContext('2d')!;
  await page.render({ canvasContext: ctx, viewport }).promise;
  return canvas.toDataURL('image/jpeg', 0.92);
};

// 直接从 PDF 抽 selectable text（如果 PDF 是文本型而非扫描图，省掉 OCR 直接拿）
export const extractPdfText = async (file: File): Promise<string> => {
  try {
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
    return text.trim();
  } catch { return ''; }
};

// 把图片缩放到 1600 宽以内，加快识别 + 控内存
// PDF 自动转图片
export const prepareImage = async (file: File): Promise<string> => {
  if (file.type === 'application/pdf') {
    return await pdfFirstPageToDataUrl(file);
  }
  if (!file.type.startsWith('image/')) throw new Error('NOT_IMAGE');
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
