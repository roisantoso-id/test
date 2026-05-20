// 从 ITK/ITAS 文本里提取关键字段
// 典型内容（PDF / OCR 出来）：
//   PERMIT NUMBER : C22B1400BD260695166
//   STAY PERMIT EXPIRY : 17/06/2026
//   STAY PERMIT INDEX C22B14
//   Passport Number  Nomor Paspor : EA5329086
//   Passport Expiry  Tanggal Habis Berlaku Paspor : 02-07-2027

export interface ItkFields {
  permitNumber: string | null;
  permitIndex: string | null;
  stayExpiry: Date | null;
  passportNumber: string | null;
  passportExpiry: Date | null;
  name: string | null;
  // eVISA / eVOA：签证类型 index（如 B1 / C1 / C2 / D2 / E31A / B211A），右上角大字
  visaIndex: string | null;
  visaNo: string | null;       // Visa No. / Nomor Visa
  rawText: string;
}

export type ItkExpiryLevel = 'ok' | 'warn' | 'danger' | 'expired' | 'unknown';

export interface ItkVerdict {
  fields: ItkFields;
  daysUntilStayExpiry: number | null;
  level: ItkExpiryLevel;
  summary: string;
  details: string[];
}

// 尝试解析 "17/06/2026" / "17-06-2026" / "2026-06-17" / "17 Jun 2026" 等
export function parseFlexibleDate(s: string): Date | null {
  if (!s) return null;
  const trimmed = s.trim();
  // DD/MM/YYYY or DD-MM-YYYY
  let m = trimmed.match(/^(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{4})$/);
  if (m) {
    const d = parseInt(m[1], 10), mo = parseInt(m[2], 10) - 1, y = parseInt(m[3], 10);
    const dt = new Date(y, mo, d);
    if (dt.getFullYear() === y && dt.getMonth() === mo && dt.getDate() === d) return dt;
  }
  // YYYY-MM-DD
  m = trimmed.match(/^(\d{4})[\/\-](\d{1,2})[\/\-](\d{1,2})$/);
  if (m) {
    const y = parseInt(m[1], 10), mo = parseInt(m[2], 10) - 1, d = parseInt(m[3], 10);
    const dt = new Date(y, mo, d);
    if (dt.getFullYear() === y && dt.getMonth() === mo && dt.getDate() === d) return dt;
  }
  // "17 Jun 2026" / "17 June 2026"
  const months: Record<string, number> = {
    jan: 0, feb: 1, mar: 2, apr: 3, may: 4, jun: 5, jul: 6,
    aug: 7, sep: 8, sept: 8, oct: 9, nov: 10, dec: 11,
  };
  m = trimmed.match(/^(\d{1,2})\s+([A-Za-z]+)\s+(\d{4})$/);
  if (m) {
    const d = parseInt(m[1], 10);
    const mo = months[m[2].slice(0, 4).toLowerCase()];
    const y = parseInt(m[3], 10);
    if (mo !== undefined) {
      const dt = new Date(y, mo, d);
      if (dt.getFullYear() === y && dt.getMonth() === mo && dt.getDate() === d) return dt;
    }
  }
  return null;
}

// 主解析：在任意文本里找 ITK/ITAS 字段
export function parseItkText(raw: string): ItkFields {
  const text = (raw || '').replace(/\r/g, '');
  const result: ItkFields = {
    permitNumber: null,
    permitIndex: null,
    stayExpiry: null,
    passportNumber: null,
    passportExpiry: null,
    name: null,
    visaIndex: null,
    visaNo: null,
    rawText: text,
  };

  // ===== eVISA / eVOA 签证类型 index =====
  // 文档右上角大字（B1 / C1 / C2 / D1 / D2 / C7 / C18 / E23 / E28 / E31A / B211A ...）
  // 印尼签证 index 规律：1 个字母(B/C/D/E) + 1~3 位数字 + 可选 1 个字母
  const isEvisa = /EVOA|Electronic\s*Visa|Tipe\s*Visa|Nomor\s*Visa|Visa\s*No\.?/i.test(text);
  if (isEvisa) {
    // Visa No. / Nomor Visa : Z1A9708916
    const vno = text.match(/(?:Visa\s*No\.?|Nomor\s*Visa)[\s\S]{0,40}?[:：]\s*([A-Z0-9]{6,14})/i);
    if (vno) result.visaNo = vno[1].toUpperCase();
    // index：扫描独立成行的 token，取第一个形如签证 index 的（排除明显不是的）
    const lines = text.split('\n').map((l) => l.trim()).filter(Boolean);
    for (const ln of lines) {
      const m = ln.match(/^([B-E]\d{1,3}[A-Z]?)$/);
      if (m) { result.visaIndex = m[1]; break; }
    }
    // 兜底：行内紧跟 EVOA / Electronic Visa 前后的 index
    if (!result.visaIndex) {
      const m2 = text.match(/\b([B-E]\d{1,3}[A-Z]?)\b\s*(?:\n|\r)?\s*(?:EVOA|Electronic\s*Visa)/i);
      if (m2) result.visaIndex = m2[1];
    }
  }

  // STAY PERMIT EXPIRY : 17/06/2026
  const expiryMatch = text.match(/STAY\s*PERMIT\s*EXPIRY\s*[:：]?\s*([0-9]{1,2}[\/\-][0-9]{1,2}[\/\-][0-9]{4})/i);
  if (expiryMatch) result.stayExpiry = parseFlexibleDate(expiryMatch[1]);

  // PERMIT NUMBER : C22B1400BD260695166
  const permitMatch = text.match(/PERMIT\s*NUMBER\s*[:：]?\s*([A-Z0-9]{10,})/i);
  if (permitMatch) result.permitNumber = permitMatch[1];

  // STAY PERMIT INDEX: C22B14 / C31E23 / E28 etc.
  const idxMatch = text.match(/STAY\s*PERMIT\s*INDEX[^\n]*\n?\s*([A-Z0-9]{3,})/i);
  if (idxMatch) result.permitIndex = idxMatch[1];

  // 多套模式依次尝试，任一命中即用
  // 1) ITK/ITAS 标准：Passport Number : EA5329086
  let pn = text.match(/Passport\s*Number[\s\S]{0,60}?[:：]\s*([A-Z0-9]{6,12})/i);
  // 2) 印尼 eVISA：Nomor Paspor : EA5329086
  if (!pn) pn = text.match(/Nomor\s*Paspor[\s\S]{0,60}?[:：]\s*([A-Z0-9]{6,12})/i);
  // 3) 混合标签：Paspor / Passport : EA5329086 或单独 Paspor : XXX
  if (!pn) pn = text.match(/\bPaspor\b[^\n]{0,80}?[:：]\s*([A-Z]{1,2}[0-9]{6,9})/i);
  // 4) 泛匹配：护照号标签后跟常见格式
  if (!pn) pn = text.match(/(?:Passport|Paspor|Nomor\s*Paspor)[\s\S]{0,80}?\b([A-Z]{1,2}\d{6,9})\b/i);
  // 5) MRZ 行：P<IDN... 或 P<CHN... 的第二段起始那 9 位
  if (!pn) pn = text.match(/\n\s*([A-Z]{1,2}\d{7,8})\d[A-Z]{3}\d{7}/);
  // 6) 纯字母数字护照格式（1-2 大写字母 + 7-8 位数字），旁边有 paspor/passport 上下文
  if (!pn) {
    const m = text.match(/\b([A-Z]{1,2}\d{7,8})\b/g);
    if (m && /pasp|passport/i.test(text)) {
      // 第一个符合格式的视为护照号
      pn = [m[0], m[0]] as any;
    }
  }
  if (pn) result.passportNumber = (pn[1] || '').toUpperCase();

  // Passport Expiry / Tanggal Habis Berlaku Paspor : 02-07-2027
  let pe = text.match(/Passport\s*Expiry[\s\S]{0,80}?[:：]\s*([0-9]{1,2}[\/\-][0-9]{1,2}[\/\-][0-9]{4})/i);
  if (!pe) pe = text.match(/(?:Tanggal\s*Habis\s*Berlaku(?:\s*Paspor)?|Masa\s*Berlaku\s*Paspor)[\s\S]{0,80}?[:：]\s*([0-9]{1,2}[\/\-][0-9]{1,2}[\/\-][0-9]{4})/i);
  if (pe) result.passportExpiry = parseFlexibleDate(pe[1]);

  // Name: first line before "PERMIT NUMBER"
  const nameMatch = text.match(/^\s*([A-Z][A-Z\s]{2,40})\s*\n[\s\S]{0,50}PERMIT\s*NUMBER/);
  if (nameMatch) result.name = nameMatch[1].trim();

  return result;
}

// 判断级别
export function evaluateItk(fields: ItkFields): ItkVerdict {
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  let days: number | null = null;
  let level: ItkExpiryLevel = 'unknown';
  let summary = '未识别到 ITK/ITAS 有效期';
  const details: string[] = [];

  if (fields.stayExpiry) {
    const expiry = new Date(fields.stayExpiry);
    expiry.setHours(0, 0, 0, 0);
    days = Math.round((expiry.getTime() - today.getTime()) / 86400000);
    const ymd = `${expiry.getFullYear()}-${String(expiry.getMonth() + 1).padStart(2, '0')}-${String(expiry.getDate()).padStart(2, '0')}`;
    if (days < 0) {
      level = 'expired';
      summary = `ITK/ITAS 已过期 ${-days} 天（到期日 ${ymd}）`;
    } else if (days <= 14) {
      level = 'danger';
      summary = `ITK/ITAS 仅剩 ${days} 天（到期日 ${ymd}）`;
    } else if (days <= 30) {
      level = 'warn';
      summary = `ITK/ITAS 剩余 ${days} 天（到期日 ${ymd}），建议尽快续签`;
    } else {
      level = 'ok';
      summary = `ITK/ITAS 剩余 ${days} 天（到期日 ${ymd}）`;
    }
    if (fields.permitNumber) details.push(`Permit Number: ${fields.permitNumber}`);
    if (fields.permitIndex) details.push(`Stay Permit Index: ${fields.permitIndex}`);
  } else {
    details.push('文档中未找到 "STAY PERMIT EXPIRY" 字段，请人工核对。');
    if (fields.rawText) {
      details.push('识别到的文本长度：' + fields.rawText.length + ' 字符');
    }
  }
  if (fields.passportExpiry) {
    const pe = new Date(fields.passportExpiry);
    pe.setHours(0, 0, 0, 0);
    const pd = Math.round((pe.getTime() - today.getTime()) / 86400000);
    details.push(`护照有效期至 ${pe.getFullYear()}-${String(pe.getMonth() + 1).padStart(2, '0')}-${String(pe.getDate()).padStart(2, '0')}（剩 ${pd} 天）`);
  }
  return { fields, daysUntilStayExpiry: days, level, summary, details };
}
