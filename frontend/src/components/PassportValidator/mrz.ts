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
  checkDigitOK: boolean;       // MRZ checksum passes
  rawLines: string[];          // the two lines we detected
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
  };
  if (linesRaw.length < 2) return result;

  // Pad/truncate to 44.
  const l1 = (linesRaw[0] + '<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<').slice(0, 44);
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

export type ValidationVerdict = {
  level: 'ok' | 'warn' | 'fail';
  summary: string;
  details: string[];
  passportNumber?: string;
  countryCode?: string;
  countryLabel?: string;
};

export const validateMRZ = (mrz: MRZResult): ValidationVerdict => {
  const details: string[] = [];
  if (!mrz.found) {
    return {
      level: 'fail',
      summary: '未识别到机读码（MRZ）',
      details: ['请确保拍摄护照个人信息页，底部两行机读码完整可见，光线均匀无反光。'],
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

  const base = {
    passportNumber: mrz.passportNumberClean,
    countryCode: mrz.countryCode,
    countryLabel: country?.label,
  };

  if (details.length === 0) {
    return {
      ...base,
      level: 'ok',
      summary: `识别通过：${country ? country.label : mrz.countryCode} 护照号 ${mrz.passportNumberClean}`,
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
