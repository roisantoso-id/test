// MRZ (Machine Readable Zone) parsing & validation for passports.
// Reference: ICAO 9303 TD3 format (passport) — 2 lines × 44 chars.
// Line 2 layout:
//   [0-8]  passport number (9 chars, padded with '<')
//   [9]    check digit for passport number
//   [10-12] issuing country (already on line 1 too)
//   ...

// Character value for MRZ check digit calculation.
const charValue = (c: string): number => {
  if (c >= '0' && c <= '9') return c.charCodeAt(0) - 48;
  if (c >= 'A' && c <= 'Z') return c.charCodeAt(0) - 55;
  return 0; // '<' or other
};

const WEIGHTS = [7, 3, 1];

export const mrzCheckDigit = (field: string): number => {
  let sum = 0;
  for (let i = 0; i < field.length; i++) {
    sum += charValue(field[i]) * WEIGHTS[i % 3];
  }
  return sum % 10;
};

export type MRZResult = {
  found: boolean;              // MRZ-like lines detected
  complete: boolean;           // both lines fully captured (44 chars each)
  passportNumber: string;      // extracted raw (may contain padding)
  passportNumberClean: string; // trimmed of '<' padding
  countryCode: string;         // 3-letter ISO (from line 2 pos 10-12)
  checkDigitOK: boolean;       // passport number checksum passes
  rawLines: string[];          // the two lines we detected
  expiryDateRaw: string;       // 6 chars YYMMDD (pos 21-26)
  expiryCheckDigitOK: boolean; // expiry date checksum passes (pos 27)
  expiryDate: Date | null;     // parsed Date; null if unparseable
  monthsUntilExpiry: number | null; // whole months from today; null if not parsed
};

// Heuristic: from raw OCR text, pick the last 2 lines that look like MRZ.
// MRZ characters: A-Z, 0-9, '<'. We tolerate some OCR noise (spaces, lowercase).
export const extractMRZLines = (ocrText: string): string[] => {
  const lines = ocrText
    .split(/\r?\n/)
    .map((l) =>
      l
        .toUpperCase()
        .replace(/\s+/g, '')
        .replace(/[^A-Z0-9<]/g, ''),
    )
    .filter((l) => l.length >= 30);

  // Lines that are "MRZ-like": high ratio of allowed chars & contain '<' or are all caps/digits long.
  const candidates = lines.filter(
    (l) => /^[A-Z0-9<]+$/.test(l) && (l.includes('<') || l.length >= 40),
  );

  if (candidates.length >= 2) {
    return candidates.slice(-2);
  }
  if (candidates.length === 1) {
    return [candidates[0]];
  }
  return [];
};

// Parse YYMMDD from MRZ; two-digit year assumes 2000-2099 (valid passport expiry range).
// Returns null on bad digits.
const parseMRZDate = (yymmdd: string): Date | null => {
  if (!/^\d{6}$/.test(yymmdd)) return null;
  const yy = parseInt(yymmdd.slice(0, 2), 10);
  const mm = parseInt(yymmdd.slice(2, 4), 10);
  const dd = parseInt(yymmdd.slice(4, 6), 10);
  if (mm < 1 || mm > 12 || dd < 1 || dd > 31) return null;
  // Expiry: always 21st century
  const year = 2000 + yy;
  const d = new Date(year, mm - 1, dd);
  if (d.getFullYear() !== year || d.getMonth() !== mm - 1 || d.getDate() !== dd) return null;
  return d;
};

// Whole months between today and `d`; positive if `d` is in the future.
const monthsDiff = (d: Date): number => {
  const now = new Date();
  const years = d.getFullYear() - now.getFullYear();
  const months = d.getMonth() - now.getMonth();
  let total = years * 12 + months;
  // Fractional month based on day-of-month: if target day-of-month < today's, subtract one.
  if (d.getDate() < now.getDate()) total -= 1;
  return total;
};

export const parseMRZ = (ocrText: string): MRZResult => {
  const linesRaw = extractMRZLines(ocrText);
  const result: MRZResult = {
    found: linesRaw.length > 0,
    complete: false,
    passportNumber: '',
    passportNumberClean: '',
    countryCode: '',
    checkDigitOK: false,
    rawLines: linesRaw,
    expiryDateRaw: '',
    expiryCheckDigitOK: false,
    expiryDate: null,
    monthsUntilExpiry: null,
  };
  if (linesRaw.length < 2) return result;

  // Pad/truncate to 44.
  // Line 1 intentionally unused here; keep padded reference for future fields.
  (linesRaw[0] + '<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<').slice(0, 44);
  const l2 = (linesRaw[1] + '<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<').slice(0, 44);

  result.complete = linesRaw[0].length >= 40 && linesRaw[1].length >= 40;

  const passportField = l2.slice(0, 9);
  const checkChar = l2[9];
  result.passportNumber = passportField;
  result.passportNumberClean = passportField.replace(/</g, '');
  result.countryCode = l2.slice(10, 13).replace(/</g, '');

  if (checkChar >= '0' && checkChar <= '9') {
    const expected = mrzCheckDigit(passportField);
    result.checkDigitOK = expected === Number(checkChar);
  }

  // Expiry date: positions 21-26 (YYMMDD), check digit at 27
  const expiryField = l2.slice(21, 27);
  const expiryCheck = l2[27];
  result.expiryDateRaw = expiryField;
  if (/^\d{6}$/.test(expiryField)) {
    const parsed = parseMRZDate(expiryField);
    result.expiryDate = parsed;
    if (parsed) {
      result.monthsUntilExpiry = monthsDiff(parsed);
    }
    if (expiryCheck >= '0' && expiryCheck <= '9') {
      const expected = mrzCheckDigit(expiryField);
      result.expiryCheckDigitOK = expected === Number(expiryCheck);
    }
  }
  return result;
};

// Country-specific passport number regex (applied to clean number, upper-case).
// If OCR character-confusion may happen (O vs 0, I vs 1), we do a tolerance pass.
export const COUNTRY_PATTERNS: Record<string, { label: string; patterns: RegExp[] }> = {
  CHN: {
    label: '中国',
    // Ordinary: E + 8 digits (e.g. E12345678) or EH/EA/EJ + 7 digits.
    // Older: G + 8 digits. Diplomatic/Public Affairs: D/S + digits.
    patterns: [/^[EG][A-Z0-9]\d{7}$/, /^[DS]\d{8}$/, /^[EG]\d{8}$/],
  },
  IDN: {
    label: '印尼',
    // Commonly: letter + 7 digits, or 8 digits.
    patterns: [/^[A-Z]\d{7}$/, /^\d{8}$/, /^[A-Z]{1,2}\d{6,7}$/],
  },
  VNM: {
    label: '越南',
    // B/C/N + 7 digits typical.
    patterns: [/^[A-Z]\d{7}$/, /^[A-Z]{2}\d{7}$/],
  },
  IND: {
    label: '印度',
    // Letter + 7 digits (e.g. Z1234567).
    patterns: [/^[A-Z]\d{7}$/],
  },
  JPN: {
    label: '日本',
    // 2 letters + 7 digits (e.g. TK1234567).
    patterns: [/^[A-Z]{2}\d{7}$/],
  },
  KOR: {
    label: '韩国',
    // Letter + 8 digits (M/S/R/D/O/G + 8 digits).
    patterns: [/^[A-Z]\d{8}$/],
  },
};

// 护照到期状态：
//   'ok'        — 到期时间充足（≥ 18 个月），长期/短期签证均可上传
//   'short_only' — 6 ≤ 月数 < 18，只能办短期签证；需要由客户确认
//   'blocked'   — 月数 < 6 ，任何签证都办不了，直接拒绝上传
//   'unknown'   — MRZ 未解析出到期日，无法判断（保守放行走原有 warn 流程）
export type ExpiryStatus = 'ok' | 'short_only' | 'blocked' | 'unknown';

export type ValidationVerdict = {
  level: 'ok' | 'warn' | 'fail';
  summary: string;
  details: string[];
  passportNumber?: string;
  countryCode?: string;
  countryLabel?: string;
  expiryStatus: ExpiryStatus;
  monthsUntilExpiry: number | null;
  expiryDateText?: string;      // e.g. "2027-03-15"
};

const formatDate = (d: Date): string =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

// 根据 MRZResult 判定到期状态
export const computeExpiryStatus = (mrz: MRZResult): ExpiryStatus => {
  if (mrz.expiryDate == null || mrz.monthsUntilExpiry == null) return 'unknown';
  const m = mrz.monthsUntilExpiry;
  if (m < 6) return 'blocked';
  if (m < 18) return 'short_only';
  return 'ok';
};

export const validateMRZ = (mrz: MRZResult): ValidationVerdict => {
  const details: string[] = [];
  const expiryStatus = computeExpiryStatus(mrz);
  const expiryDateText = mrz.expiryDate ? formatDate(mrz.expiryDate) : undefined;

  if (!mrz.found) {
    return {
      level: 'fail',
      summary: '未识别到机读码（MRZ）',
      details: ['请确保拍摄护照个人信息页，底部两行机读码完整可见，光线均匀无反光。'],
      expiryStatus,
      monthsUntilExpiry: mrz.monthsUntilExpiry,
      expiryDateText,
    };
  }
  if (!mrz.complete) {
    details.push(`机读码行长度不完整（${mrz.rawLines.map((l) => l.length).join(' / ')}，标准为 44）。可能被反光或边缘遮挡。`);
  }
  if (mrz.passportNumberClean.length < 5) {
    details.push('护照号识别过短，怀疑被截断。');
  }

  const country = COUNTRY_PATTERNS[mrz.countryCode];
  let regexOK = true;
  if (country) {
    regexOK = country.patterns.some((p) => p.test(mrz.passportNumberClean));
    if (!regexOK) {
      details.push(`护照号「${mrz.passportNumberClean}」不符合${country.label}护照号的常见格式。`);
    }
  }

  if (!mrz.checkDigitOK) {
    details.push('机读码校验位不通过（很可能底部数字被反光遮挡或识别错误）。');
  }

  // 到期日判定（硬规则）：无论其它字段是否异常，到期日阻断/短签提示都要返回
  if (expiryStatus === 'blocked') {
    return {
      level: 'fail',
      summary: `护照有效期不足 6 个月${expiryDateText ? `（到期：${expiryDateText}）` : ''}，无法办理任何签证`,
      details: [
        '根据印尼出入境规定，无论办理哪种签证，护照至少需保留 6 个月以上有效期。',
        '请先更新护照后再上传。',
      ],
      passportNumber: mrz.passportNumberClean,
      countryCode: mrz.countryCode,
      countryLabel: country?.label,
      expiryStatus,
      monthsUntilExpiry: mrz.monthsUntilExpiry,
      expiryDateText,
    };
  }

  const base = {
    passportNumber: mrz.passportNumberClean,
    countryCode: mrz.countryCode,
    countryLabel: country?.label,
    expiryStatus,
    monthsUntilExpiry: mrz.monthsUntilExpiry,
    expiryDateText,
  };

  if (expiryStatus === 'short_only') {
    // 走 warn 流程，让前端二次确认"长期签 vs 短期签"
    return {
      ...base,
      level: 'warn',
      summary: `护照有效期 ${mrz.monthsUntilExpiry} 个月${expiryDateText ? `（到期：${expiryDateText}）` : ''}，不足 18 个月`,
      details: [
        '短期签证要求护照 6 个月以上有效期 — 可以办理；',
        '长期签证要求护照 18 个月以上有效期 — 不能办理，请更新护照后再来。',
        '请确认本次办理是短期签证还是长期签证。',
      ],
    };
  }

  if (!mrz.expiryDate) {
    // 到期日未解出：不强行阻断，留到原有异常流程让人工确认
    details.push('未能识别护照到期日，请人工核对（确保护照有效期 ≥ 6 个月，长期签证 ≥ 18 个月）。');
  }

  if (details.length === 0) {
    return {
      ...base,
      level: 'ok',
      summary: `识别通过：${country ? country.label : mrz.countryCode} 护照号 ${mrz.passportNumberClean}${expiryDateText ? `，有效期至 ${expiryDateText}（${mrz.monthsUntilExpiry} 个月）` : ''}`,
      details: [],
    };
  }

  // Any failure → warn (per spec: soft mode B, allow override)
  const level: 'warn' | 'fail' = mrz.complete && mrz.checkDigitOK && regexOK ? 'warn' : 'warn';
  return {
    ...base,
    level,
    summary: '护照识别存在异常，建议重新拍摄上传',
    details,
  };
};
