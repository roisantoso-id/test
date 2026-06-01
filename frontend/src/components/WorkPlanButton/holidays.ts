// 节假日数据（2026 年）。中国法定节假日 + 印尼国定假日。
// 注意：伊斯兰教/农历相关节日按月相推算，日期为估算，可能与官方公告差 1 天，后续可校正。
// country: 'CN' 中国（红色）/ 'ID' 印尼（橙色）

// country: CN 中国 / ID 印尼 / BOTH 两国同日
export type Holiday = { name: string; country: 'CN' | 'ID' | 'BOTH' };

// key = YYYY-MM-DD
export const HOLIDAYS_2026: Record<string, Holiday> = {
  // —— 中国 ——
  '2026-01-01': { name: '元旦', country: 'CN' },
  '2026-02-16': { name: '春节·除夕', country: 'CN' },
  '2026-02-17': { name: '春节 / Imlek 华人新年', country: 'BOTH' },
  '2026-02-18': { name: '春节', country: 'CN' },
  '2026-02-19': { name: '春节', country: 'CN' },
  '2026-02-20': { name: '春节', country: 'CN' },
  '2026-02-21': { name: '春节', country: 'CN' },
  '2026-02-22': { name: '春节', country: 'CN' },
  '2026-04-04': { name: '清明节', country: 'CN' },
  '2026-04-05': { name: '清明节', country: 'CN' },
  '2026-04-06': { name: '清明节', country: 'CN' },
  '2026-05-01': { name: '劳动节 / Hari Buruh', country: 'BOTH' },
  '2026-05-02': { name: '劳动节', country: 'CN' },
  '2026-05-03': { name: '劳动节', country: 'CN' },
  '2026-06-19': { name: '端午节', country: 'CN' },
  '2026-06-20': { name: '端午节', country: 'CN' },
  '2026-06-21': { name: '端午节', country: 'CN' },
  '2026-09-25': { name: '中秋节', country: 'CN' },
  '2026-09-26': { name: '中秋节', country: 'CN' },
  '2026-09-27': { name: '中秋节', country: 'CN' },
  '2026-10-01': { name: '国庆节', country: 'CN' },
  '2026-10-02': { name: '国庆节', country: 'CN' },
  '2026-10-03': { name: '国庆节', country: 'CN' },
  '2026-10-04': { name: '国庆节', country: 'CN' },
  '2026-10-05': { name: '国庆节', country: 'CN' },
  '2026-10-06': { name: '国庆节', country: 'CN' },
  '2026-10-07': { name: '国庆节', country: 'CN' },

  // —— 印尼 ——
  '2026-01-16': { name: 'Isra Mikraj（夜行登霄）', country: 'ID' },
  '2026-03-19': { name: 'Nyepi（安宁日）', country: 'ID' },
  '2026-03-20': { name: 'Idul Fitri（开斋节）', country: 'ID' },
  '2026-03-21': { name: 'Idul Fitri（开斋节）', country: 'ID' },
  '2026-04-03': { name: 'Wafat Isa Almasih（耶稣受难日）', country: 'ID' },
  '2026-05-14': { name: 'Kenaikan Isa Almasih（耶稣升天）', country: 'ID' },
  '2026-05-27': { name: 'Idul Adha（宰牲节）', country: 'ID' },
  '2026-05-31': { name: 'Waisak（卫塞节）', country: 'ID' },
  '2026-06-01': { name: 'Hari Lahir Pancasila（建国五原则日）', country: 'ID' },
  '2026-06-16': { name: 'Tahun Baru Islam（伊斯兰新年）', country: 'ID' },
  '2026-08-17': { name: 'Hari Kemerdekaan（独立日）', country: 'ID' },
  '2026-08-25': { name: 'Maulid Nabi（圣纪节）', country: 'ID' },
  '2026-12-25': { name: 'Hari Natal（圣诞节）', country: 'ID' },
};

export function getHoliday(dateStr: string): Holiday | undefined {
  return HOLIDAYS_2026[dateStr];
}
