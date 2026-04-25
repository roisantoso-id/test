// KTP（印尼身份证）OCR 解析
// 典型 KTP 字段：
//   PROVINSI ...
//   KABUPATEN ... / KOTA ...
//   NIK : 1234567890123456
//   Nama : RUDI SETIAWAN
//   Tempat/Tgl Lahir : JAKARTA, 01-01-1990
//   Jenis Kelamin : LAKI-LAKI / PEREMPUAN
//   Alamat : ...
//   RT/RW
//   Kel/Desa
//   Kecamatan
//   Agama
//   Status Perkawinan
//   Pekerjaan

import { getWorker, prepareImage } from './worker';

export interface KtpFields {
  ktp_no?: string;       // 16 位
  name?: string;
  birth_place?: string;
  birth_date?: string;   // YYYY-MM-DD
  address_text?: string;
  rawText?: string;
  confidence?: number;   // 0-1，0.7+ 视为高置信度
}

const cleanLine = (s: string) =>
  (s || '')
    .replace(/[^A-Za-z0-9 .,/:\-]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

export const parseKtpText = (text: string): KtpFields => {
  const fields: KtpFields = { rawText: text };
  const lines = text.split('\n').map((l) => l.trim()).filter(Boolean);

  // NIK: 16 位连续数字
  const nikRe = /\b(\d{16})\b/;
  for (const l of lines) {
    const m = l.match(nikRe);
    if (m) { fields.ktp_no = m[1]; break; }
  }

  // 姓名：行里有 "Nama" 关键字时取冒号后；否则在 NIK 之后第一行连续大写字母行可能是姓名
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i];
    const m = l.match(/Nama\s*:?\s*(.+)/i);
    if (m && m[1]) {
      const v = cleanLine(m[1]).replace(/^:?\s*/, '');
      if (/^[A-Z][A-Z\s.\-']{2,}$/.test(v)) {
        fields.name = v;
        break;
      }
    }
  }
  // fallback：NIK 行下面那行通常是姓名（全大写）
  if (!fields.name && fields.ktp_no) {
    const idx = lines.findIndex((l) => l.includes(fields.ktp_no!));
    for (let j = idx + 1; j < Math.min(idx + 4, lines.length); j++) {
      const candidate = cleanLine(lines[j]).replace(/^Nama\s*:?\s*/i, '');
      if (/^[A-Z][A-Z\s.\-']{2,}$/.test(candidate) && candidate.length >= 4 && candidate.length <= 40) {
        fields.name = candidate;
        break;
      }
    }
  }

  // 出生地 + 出生日期：JAKARTA, 01-01-1990
  for (const l of lines) {
    const m = l.match(/Tempat[^:]*Lahir\s*:?\s*([A-Za-z .]+),?\s*(\d{1,2}[-\/]\d{1,2}[-\/]\d{4})/i);
    if (m) {
      fields.birth_place = m[1].trim();
      const dParts = m[2].split(/[-\/]/);
      fields.birth_date = `${dParts[2]}-${dParts[1].padStart(2, '0')}-${dParts[0].padStart(2, '0')}`;
      break;
    }
  }
  // 没匹配到上面格式的话，单独抓日期
  if (!fields.birth_date) {
    for (const l of lines) {
      const m = l.match(/(\d{1,2})[-\/](\d{1,2})[-\/](\d{4})/);
      if (m) {
        fields.birth_date = `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`;
        break;
      }
    }
  }

  // 地址（多行的拼接，简单版只取 "Alamat" 后那行）
  const alamatIdx = lines.findIndex((l) => /^Alamat\s*:?/i.test(l));
  if (alamatIdx >= 0) {
    const direct = lines[alamatIdx].replace(/^Alamat\s*:?/i, '').trim();
    let alamat = direct;
    for (let j = alamatIdx + 1; j < Math.min(alamatIdx + 4, lines.length); j++) {
      const next = lines[j];
      // 遇到下一个字段标签就停
      if (/^(RT|RW|Kel|Desa|Kecamatan|Agama|Status|Pekerjaan)/i.test(next)) break;
      alamat += ' ' + next;
    }
    fields.address_text = cleanLine(alamat);
  }

  return fields;
};

export const runKtpOCR = async (file: File): Promise<KtpFields> => {
  try {
    const dataUrl = await prepareImage(file);
    const worker = await getWorker('ind');
    const { data } = await worker.recognize(dataUrl);
    const text: string = data?.text || '';
    const result = parseKtpText(text);
    result.confidence = (data?.confidence || 0) / 100;
    return result;
  } catch (e: any) {
    return { rawText: '', confidence: 0 };
  }
};
