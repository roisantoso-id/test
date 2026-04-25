// 通用 Tesseract worker 加载，按语言缓存
let workersByLang: Record<string, Promise<any>> = {};

export const getWorker = async (lang: 'eng' | 'ind' | 'eng+ind' = 'ind'): Promise<any> => {
  if (!workersByLang[lang]) {
    workersByLang[lang] = (async () => {
      const Tesseract = await import('tesseract.js');
      // ind 模型对印尼字段（KTP/NPWP）效果好
      // eng+ind 双语对护照 + KTP 混合识别更稳，但首次加载慢一点
      const worker: any = await (Tesseract as any).createWorker(lang);
      return worker;
    })();
  }
  return workersByLang[lang];
};

// 把图片缩放到 1600 宽以内，加快识别 + 控内存
export const prepareImage = async (file: File): Promise<string> => {
  if (file.type === 'application/pdf') throw new Error('PDF_UNSUPPORTED');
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
