// Astronomical Vietnamese Lunar Calendar (UTC+7 / Asia/Ho_Chi_Minh)
// Implements Ho Ngoc Duc's standard Vietnamese lunar conversion algorithm.

export interface LunarDate {
  day: number;
  month: number;
  year: number;
  isLeap: boolean;
  jd: number;
}

export interface HolidayItem {
  id: string;
  name: string;
  type: 'lunar' | 'solar' | 'solar_term';
  category: 'major' | 'cultural' | 'memorial';
  description: string;
  solarDate: Date;
  lunarDate: LunarDate;
}

const PI = Math.PI;
const VN_TZ = 7;

export const CAN = ['Giáp', 'Ất', 'Bính', 'Đinh', 'Mậu', 'Kỷ', 'Canh', 'Tân', 'Nhâm', 'Quý'];
export const CHI = ['Tý', 'Sửu', 'Dần', 'Mão', 'Thìn', 'Tỵ', 'Ngọ', 'Mùi', 'Thân', 'Dậu', 'Tuất', 'Hợi'];
export const WEEKDAYS_VI = ['Chủ Nhật', 'Thứ Hai', 'Thứ Ba', 'Thứ Tư', 'Thứ Năm', 'Thứ Sáu', 'Thứ Bảy'];
export const WEEKDAYS_SHORT_VI = ['CN', 'T2', 'T3', 'T4', 'T5', 'T6', 'T7'];

function INT(d: number): number {
  return Math.floor(d);
}

export function jdFromDate(dd: number, mm: number, yy: number): number {
  const a = INT((14 - mm) / 12);
  const y = yy + 4800 - a;
  const m = mm + 12 * a - 3;
  let jd =
    dd +
    INT((153 * m + 2) / 5) +
    365 * y +
    INT(y / 4) -
    INT(y / 100) +
    INT(y / 400) -
    32045;
  if (jd < 2299161) {
    jd = dd + INT((153 * m + 2) / 5) + 365 * y + INT(y / 4) - 32083;
  }
  return jd;
}

export function jdToDate(jd: number): { day: number; month: number; year: number } {
  let a: number;
  let b: number;
  let c: number;
  if (jd > 2299160) {
    a = jd + 32044;
    b = INT((4 * a + 3) / 146097);
    c = a - INT((b * 146097) / 4);
  } else {
    b = 0;
    c = jd + 32082;
  }
  const d = INT((4 * c + 3) / 1461);
  const e = c - INT((1461 * d) / 4);
  const m = INT((5 * e + 2) / 153);
  const day = e - INT((153 * m + 2) / 5) + 1;
  const month = m + 3 - 12 * INT(m / 10);
  const year = b * 100 + d - 4800 + INT(m / 10);
  return { day, month, year };
}

function getNewMoonDay(k: number, timeZone = VN_TZ): number {
  const T = k / 1236.85;
  const T2 = T * T;
  const T3 = T2 * T;
  const dr = PI / 180;
  let Jd1 = 2415020.75933 + 29.53058868 * k + 0.0001178 * T2 - 0.000000155 * T3;
  Jd1 += 0.00033 * Math.sin((166.56 + 132.87 * T - 0.009173 * T2) * dr);
  const M = 359.2242 + 29.10535608 * k - 0.0000333 * T2 - 0.00000347 * T3;
  const Mpr = 306.0253 + 385.81691806 * k + 0.0107306 * T2 + 0.00001236 * T3;
  const F = 21.2964 + 390.67050646 * k - 0.0016528 * T2 - 0.00000239 * T3;
  let C1 = (0.1734 - 0.000393 * T) * Math.sin(M * dr) + 0.0021 * Math.sin(2 * dr * M);
  C1 = C1 - 0.4068 * Math.sin(Mpr * dr) + 0.0161 * Math.sin(dr * 2 * Mpr);
  C1 -= 0.0004 * Math.sin(dr * 3 * Mpr);
  C1 = C1 + 0.0104 * Math.sin(dr * 2 * F) - 0.0051 * Math.sin(dr * (M + Mpr));
  C1 = C1 - 0.0074 * Math.sin(dr * (M - Mpr)) + 0.0004 * Math.sin(dr * (2 * F + M));
  C1 = C1 - 0.0004 * Math.sin(dr * (2 * F - M)) - 0.0006 * Math.sin(dr * (2 * F + Mpr));
  C1 = C1 + 0.001 * Math.sin(dr * (2 * F - Mpr)) + 0.0005 * Math.sin(dr * (2 * Mpr + M));
  let deltat: number;
  if (T < -11) {
    deltat = 0.001 + 0.000839 * T + 0.0002261 * T2 - 0.00000845 * T3 - 0.000000081 * T * T3;
  } else {
    deltat = -0.000278 + 0.000265 * T + 0.000262 * T2;
  }
  const JdNew = Jd1 + C1 - deltat;
  return INT(JdNew + 0.5 + timeZone / 24);
}

function getSunLongitudeDegrees(jdn: number, timeZone = VN_TZ): number {
  const T = (jdn - 2451545.5 - timeZone / 24) / 36525;
  const T2 = T * T;
  const dr = PI / 180;
  const M = 357.5291 + 35999.0503 * T - 0.0001559 * T2 - 0.00000048 * T * T2;
  const L0 = 280.46645 + 36000.76983 * T + 0.0003032 * T2;
  let DL = (1.9146 - 0.004817 * T - 0.000014 * T2) * Math.sin(dr * M);
  DL += (0.019993 - 0.000101 * T) * Math.sin(dr * 2 * M) + 0.00029 * Math.sin(dr * 3 * M);
  let L = L0 + DL;
  L = L * dr;
  L = L - PI * 2 * INT(L / (PI * 2));
  return (L * 180) / PI;
}

function getSunLongitude(jdn: number, timeZone = VN_TZ): number {
  return INT(getSunLongitudeDegrees(jdn, timeZone) / 30);
}

function getLunarMonth11(yy: number, timeZone = VN_TZ): number {
  const off = jdFromDate(31, 12, yy) - 2415021;
  const k = INT(off / 29.530588853);
  let nm = getNewMoonDay(k, timeZone);
  const sunLong = getSunLongitude(nm, timeZone);
  if (sunLong >= 9) {
    nm = getNewMoonDay(k - 1, timeZone);
  }
  return nm;
}

function getLeapMonthOffset(a11: number, timeZone = VN_TZ): number {
  const k = INT((a11 - 2415021.076998695) / 29.530588853 + 0.5);
  let last = 0;
  let i = 1;
  let arc = getSunLongitude(getNewMoonDay(k + i, timeZone), timeZone);
  do {
    last = arc;
    i++;
    arc = getSunLongitude(getNewMoonDay(k + i, timeZone), timeZone);
  } while (arc !== last && i < 14);
  return i - 1;
}

export function convertSolar2Lunar(
  dd: number,
  mm: number,
  yy: number,
  timeZone = VN_TZ
): LunarDate {
  const dayNumber = jdFromDate(dd, mm, yy);
  const k = INT((dayNumber - 2415021.076998695) / 29.530588853);
  let monthStart = getNewMoonDay(k + 1, timeZone);
  if (monthStart > dayNumber) {
    monthStart = getNewMoonDay(k, timeZone);
  }
  let a11 = getLunarMonth11(yy, timeZone);
  let b11 = a11;
  let lunarYear: number;
  if (a11 >= monthStart) {
    lunarYear = yy;
    a11 = getLunarMonth11(yy - 1, timeZone);
  } else {
    lunarYear = yy + 1;
    b11 = getLunarMonth11(yy + 1, timeZone);
  }
  const lunarDay = dayNumber - monthStart + 1;
  const diff = INT((monthStart - a11) / 29);
  let lunarLeap = false;
  let lunarMonth = diff + 11;
  if (b11 - a11 > 365) {
    const leapMonthDiff = getLeapMonthOffset(a11, timeZone);
    if (diff >= leapMonthDiff) {
      lunarMonth = diff + 10;
      if (diff === leapMonthDiff) {
        lunarLeap = true;
      }
    }
  }
  if (lunarMonth > 12) {
    lunarMonth -= 12;
  }
  if (lunarMonth >= 11 && diff < 4) {
    lunarYear -= 1;
  }
  return { day: lunarDay, month: lunarMonth, year: lunarYear, isLeap: lunarLeap, jd: dayNumber };
}

export function convertLunar2Solar(
  lunarDay: number,
  lunarMonth: number,
  lunarYear: number,
  lunarLeap = false,
  timeZone = VN_TZ
): { day: number; month: number; year: number } | null {
  let a11: number;
  let b11: number;
  if (lunarMonth < 11) {
    a11 = getLunarMonth11(lunarYear - 1, timeZone);
    b11 = getLunarMonth11(lunarYear, timeZone);
  } else {
    a11 = getLunarMonth11(lunarYear, timeZone);
    b11 = getLunarMonth11(lunarYear + 1, timeZone);
  }
  const k = INT(0.5 + (a11 - 2415021.076998695) / 29.530588853);
  let off = lunarMonth - 11;
  if (off < 0) off += 12;
  if (b11 - a11 > 365) {
    const leapOff = getLeapMonthOffset(a11, timeZone);
    let leapMonth = leapOff - 2;
    if (leapMonth < 0) leapMonth += 12;
    if (lunarLeap && lunarMonth !== leapMonth) {
      return null;
    } else if (lunarLeap || off >= leapOff) {
      off += 1;
    }
  } else if (lunarLeap) {
    return null;
  }
  const monthStart = getNewMoonDay(k + off, timeZone);
  const nextMonthStart = getNewMoonDay(k + off + 1, timeZone);
  const monthLength = nextMonthStart - monthStart;
  // If user saved day 30 (e.g., 30 Tết) in a 29-day lunar month, gracefully clamp to last day of that month
  const clampedDay = Math.min(lunarDay, monthLength);
  return jdToDate(monthStart + clampedDay - 1);
}

export function getCanChiYear(lunarYear: number): string {
  return `${CAN[(lunarYear + 6) % 10]} ${CHI[(lunarYear + 8) % 12]}`;
}

export function getCanChiMonth(lunarMonth: number, lunarYear: number): string {
  return `${CAN[(lunarYear * 12 + lunarMonth + 3) % 10]} ${CHI[(lunarMonth + 1) % 12]}`;
}

export function getCanChiDay(jd: number): string {
  return `${CAN[(jd + 9) % 10]} ${CHI[(jd + 1) % 12]}`;
}

export function formatLunarShort(lunar: LunarDate): string {
  const leapStr = lunar.isLeap ? ' nhuận' : '';
  return `${lunar.day}/${lunar.month}${leapStr} ÂL`;
}

export function formatLunarFull(lunar: LunarDate): string {
  const leapStr = lunar.isLeap ? ' (nhuận)' : '';
  return `Ngày ${lunar.day} tháng ${lunar.month}${leapStr} năm ${getCanChiYear(lunar.year)}`;
}

export function formatSolarVi(date: Date): string {
  const wd = WEEKDAYS_VI[date.getDay()];
  const dd = String(date.getDate()).padStart(2, '0');
  const mm = String(date.getMonth() + 1).padStart(2, '0');
  return `${wd}, ${dd}/${mm}/${date.getFullYear()}`;
}

export function startOfDay(date: Date): Date {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate());
}

export function diffCalendarDays(from: Date, to: Date): number {
  const a = startOfDay(from).getTime();
  const b = startOfDay(to).getTime();
  return Math.round((b - a) / 86400000);
}

export function isSameDay(a: Date, b: Date): boolean {
  return (
    a.getFullYear() === b.getFullYear() &&
    a.getMonth() === b.getMonth() &&
    a.getDate() === b.getDate()
  );
}

/**
 * Find exact solar date of Tiet Thanh Minh (Sun longitude reaches 15 deg, usually April 4 or 5).
 */
export function getThanhMinhDate(solarYear: number): Date {
  for (let d = 3; d <= 6; d++) {
    const jd = jdFromDate(d, 4, solarYear);
    const lonToday = getSunLongitudeDegrees(jd, VN_TZ);
    const lonNext = getSunLongitudeDegrees(jd + 1, VN_TZ);
    if (lonToday <= 15 && lonNext >= 15) {
      return new Date(solarYear, 3, d);
    }
  }
  return new Date(solarYear, 3, 5);
}

/**
 * Find the next upcoming solar date for a recurring lunar anniversary (lunarDay/lunarMonth).
 */
export function getNextSolarDateForLunarAnniversary(
  lunarDay: number,
  lunarMonth: number,
  isLeapMonth: boolean,
  referenceDate: Date = new Date()
): { solarDate: Date; lunarYear: number; daysUntil: number } {
  const today = startOfDay(referenceDate);
  const todayLunar = convertSolar2Lunar(today.getDate(), today.getMonth() + 1, today.getFullYear());

  for (let offset = -1; offset <= 2; offset++) {
    const candidateYear = todayLunar.year + offset;
    // Try leap month first if requested; otherwise fall back to normal month if that year has no leap month
    let solar = isLeapMonth
      ? convertLunar2Solar(lunarDay, lunarMonth, candidateYear, true)
      : null;
    if (!solar) {
      solar = convertLunar2Solar(lunarDay, lunarMonth, candidateYear, false);
    }
    if (!solar) continue;
    const candidateDate = new Date(solar.year, solar.month - 1, solar.day);
    const daysUntil = diffCalendarDays(today, candidateDate);
    if (daysUntil >= 0) {
      return { solarDate: candidateDate, lunarYear: candidateYear, daysUntil };
    }
  }

  // Fallback (should never be reached)
  const fallback = new Date(today.getFullYear() + 1, today.getMonth(), today.getDate());
  return {
    solarDate: fallback,
    lunarYear: todayLunar.year + 1,
    daysUntil: diffCalendarDays(today, fallback),
  };
}

/**
 * Check if a specific solar date matches a recurring lunar anniversary (lunarDay/lunarMonth).
 */
export function doesSolarDateMatchAnniversary(
  solarDate: Date,
  lunarDay: number,
  lunarMonth: number,
  isLeapMonth: boolean
): boolean {
  const lunar = convertSolar2Lunar(
    solarDate.getDate(),
    solarDate.getMonth() + 1,
    solarDate.getFullYear()
  );
  if (lunar.month !== lunarMonth) return false;
  if (isLeapMonth && lunar.isLeap) {
    // exact leap month match
  } else if (lunar.isLeap && !isLeapMonth) {
    return false;
  }

  // Direct day match
  if (lunar.day === lunarDay) return true;

  // Handle 30th lunar day in a 29-day month: match day 29 if tomorrow is day 1
  if (lunarDay === 30 && lunar.day === 29) {
    const tomorrow = new Date(
      solarDate.getFullYear(),
      solarDate.getMonth(),
      solarDate.getDate() + 1
    );
    const tomorrowLunar = convertSolar2Lunar(
      tomorrow.getDate(),
      tomorrow.getMonth() + 1,
      tomorrow.getFullYear()
    );
    if (tomorrowLunar.day === 1) return true;
  }
  return false;
}

const LUNAR_HOLIDAYS: Array<{
  id: string;
  day: number;
  month: number;
  name: string;
  category: 'major' | 'cultural' | 'memorial';
  description: string;
}> = [
  { id: 'tet-1', day: 1, month: 1, name: 'Mùng 1 Tết Nguyên Đán', category: 'major', description: 'Đầu năm mới Âm lịch — chúc Tết, lễ gia tiên.' },
  { id: 'tet-2', day: 2, month: 1, name: 'Mùng 2 Tết Nguyên Đán', category: 'major', description: 'Tết bên ngoại, thăm hỏi họ hàng.' },
  { id: 'tet-3', day: 3, month: 1, name: 'Mùng 3 Tết Nguyên Đán', category: 'major', description: 'Tết thầy, hóa vàng tiễn tổ tiên.' },
  { id: 'ram-thang-gieng', day: 15, month: 1, name: 'Tết Nguyên Tiêu (Rằm tháng Giêng)', category: 'cultural', description: 'Lễ Rằm đầu tiên trong năm, cúng gia tiên cầu bình an.' },
  { id: 'han-thuc', day: 3, month: 3, name: 'Tết Hàn Thực', category: 'cultural', description: 'Cúng bánh trôi, bánh chay tưởng nhớ tổ tiên.' },
  { id: 'gio-to', day: 10, month: 3, name: 'Giỗ Tổ Hùng Vương', category: 'major', description: 'Ngày quốc lễ tưởng nhớ các Vua Hùng.' },
  { id: 'phat-dan', day: 15, month: 4, name: 'Lễ Phật Đản', category: 'cultural', description: 'Rằm tháng Tư — Đại lễ Phật Đản.' },
  { id: 'doan-ngo', day: 5, month: 5, name: 'Tết Đoan Ngọ', category: 'cultural', description: 'Tết diệt sâu bọ, dâng hoa quả cúng tổ tiên.' },
  { id: 'vu-lan', day: 15, month: 7, name: 'Lễ Vu Lan (Rằm tháng Bảy)', category: 'memorial', description: 'Mùa báo hiếu cha mẹ, ông bà và viếng mộ gia tiên.' },
  { id: 'trung-thu', day: 15, month: 8, name: 'Tết Trung Thu', category: 'cultural', description: 'Tết đoàn viên, Rằm tháng Tám.' },
  { id: 'trung-cuu', day: 9, month: 9, name: 'Tết Trùng Cửu', category: 'cultural', description: 'Mùng 9 tháng 9 Âm lịch.' },
  { id: 'ha-nguyen', day: 15, month: 10, name: 'Tết Hạ Nguyên (Rằm tháng Mười)', category: 'cultural', description: 'Lễ cơm mới tạ ơn tổ tiên.' },
  { id: 'ong-tao', day: 23, month: 12, name: 'Tiễn Ông Công Ông Táo', category: 'memorial', description: 'Cúng Táo Quân và chuẩn bị đi chạp mộ cuối năm.' },
  { id: 'tat-nien', day: 30, month: 12, name: 'Tất Niên — Mời Tổ Tiên Về Ăn Tết', category: 'memorial', description: 'Ngày cuối cùng của năm Âm lịch — tảo mộ, rước ông bà.' },
];

const SOLAR_HOLIDAYS: Array<{
  id: string;
  day: number;
  month: number;
  name: string;
  category: 'major' | 'cultural' | 'memorial';
  description: string;
}> = [
  { id: 'new-year', day: 1, month: 1, name: 'Tết Dương lịch', category: 'major', description: 'Ngày đầu năm mới Dương lịch.' },
  { id: 'womens-day', day: 8, month: 3, name: 'Quốc tế Phụ nữ (8/3)', category: 'cultural', description: 'Ngày tôn vinh phụ nữ.' },
  { id: 'reunification', day: 30, month: 4, name: 'Giải phóng miền Nam (30/4)', category: 'major', description: 'Ngày lễ lớn của cả nước.' },
  { id: 'labor-day', day: 1, month: 5, name: 'Quốc tế Lao động (1/5)', category: 'major', description: 'Ngày Quốc tế Lao động.' },
  { id: 'martyrs-day', day: 27, month: 7, name: 'Ngày Thương binh Liệt sĩ (27/7)', category: 'memorial', description: 'Tri ân và viếng mộ anh hùng liệt sĩ, người có công.' },
  { id: 'national-day', day: 2, month: 9, name: 'Quốc khánh Việt Nam (2/9)', category: 'major', description: 'Ngày Quốc khánh nước CHXHCN Việt Nam.' },
  { id: 'vn-women', day: 20, month: 10, name: 'Ngày Phụ nữ Việt Nam (20/10)', category: 'cultural', description: 'Ngày Phụ nữ Việt Nam.' },
  { id: 'teachers-day', day: 20, month: 11, name: 'Ngày Nhà giáo Việt Nam (20/11)', category: 'cultural', description: 'Tri ân thầy cô giáo.' },
  { id: 'christmas', day: 25, month: 12, name: 'Lễ Giáng Sinh', category: 'cultural', description: 'Ngày lễ Giáng Sinh.' },
];

export function getHolidaysForSolarDate(date: Date): HolidayItem[] {
  const dd = date.getDate();
  const mm = date.getMonth() + 1;
  const yy = date.getFullYear();
  const lunar = convertSolar2Lunar(dd, mm, yy);
  const items: HolidayItem[] = [];

  // Solar holidays
  for (const h of SOLAR_HOLIDAYS) {
    if (h.day === dd && h.month === mm) {
      items.push({
        id: `${h.id}-${yy}`,
        name: h.name,
        type: 'solar',
        category: h.category,
        description: h.description,
        solarDate: startOfDay(date),
        lunarDate: lunar,
      });
    }
  }

  // Tiet Thanh Minh (exact astronomical solar term)
  const thanhMinh = getThanhMinhDate(yy);
  if (isSameDay(thanhMinh, date)) {
    items.push({
      id: `thanh-minh-${yy}`,
      name: 'Tiết Thanh Minh (Tảo mộ)',
      type: 'solar_term',
      category: 'memorial',
      description: 'Dịp quan trọng nhất trong năm để con cháu đi tảo mộ, sửa sang phần mộ tổ tiên.',
      solarDate: startOfDay(date),
      lunarDate: lunar,
    });
  }

  // Lunar holidays (skip leap months)
  if (!lunar.isLeap) {
    for (const h of LUNAR_HOLIDAYS) {
      let matches = h.day === lunar.day && h.month === lunar.month;
      // 30 Tết in a 29-day Chạp month falls on 29/12 ÂL
      if (!matches && h.day === 30 && h.month === 12 && lunar.month === 12 && lunar.day === 29) {
        const next = new Date(yy, mm - 1, dd + 1);
        const nextLunar = convertSolar2Lunar(next.getDate(), next.getMonth() + 1, next.getFullYear());
        if (nextLunar.day === 1) matches = true;
      }
      if (matches) {
        items.push({
          id: `${h.id}-${lunar.year}`,
          name: h.name,
          type: 'lunar',
          category: h.category,
          description: h.description,
          solarDate: startOfDay(date),
          lunarDate: lunar,
        });
      }
    }
  }

  return items;
}

export function getUpcomingHolidays(
  fromDate: Date = new Date(),
  horizonDays = 90
): Array<HolidayItem & { daysUntil: number }> {
  const start = startOfDay(fromDate);
  const results: Array<HolidayItem & { daysUntil: number }> = [];

  for (let i = 0; i <= horizonDays; i++) {
    const d = new Date(start.getFullYear(), start.getMonth(), start.getDate() + i);
    const holidays = getHolidaysForSolarDate(d);
    for (const h of holidays) {
      results.push({ ...h, daysUntil: i });
    }
  }

  return results;
}

/**
 * Parse a free-text Vietnamese lunar anniversary string like "15/08 Âm lịch" or "3/11 AL" into {day, month}.
 */
export function parseLunarDayMonthText(raw: string): { day: number; month: number } | null {
  const m = raw.trim().match(/(\d{1,2})\s*[/\-.\s]\s*(\d{1,2})/);
  if (!m) return null;
  const day = Number(m[1]);
  const month = Number(m[2]);
  if (day >= 1 && day <= 30 && month >= 1 && month <= 12) {
    return { day, month };
  }
  return null;
}

/**
 * Generate a standard .ics calendar file with advance VALARM alerts so iOS/Android rings natively.
 */
export function buildAnniversaryIcs(params: {
  title: string;
  solarDate: Date;
  lunarLabel: string;
  remindDaysBefore: number;
  description: string;
  location?: string;
}): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  const y = params.solarDate.getFullYear();
  const m = pad(params.solarDate.getMonth() + 1);
  const d = pad(params.solarDate.getDate());
  const next = new Date(y, params.solarDate.getMonth(), params.solarDate.getDate() + 1);
  const ny = next.getFullYear();
  const nm = pad(next.getMonth() + 1);
  const nd = pad(next.getDate());

  const escapeIcs = (s: string) =>
    s.replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\n/g, '\\n');

  const now = new Date();
  const dtstamp = `${now.getUTCFullYear()}${pad(now.getUTCMonth() + 1)}${pad(now.getUTCDate())}T${pad(now.getUTCHours())}${pad(now.getUTCMinutes())}${pad(now.getUTCSeconds())}Z`;
  const uid = `anlac-${y}${m}${d}-${Math.random().toString(36).slice(2, 10)}@dinhvimo`;

  const alarms: string[] = [];
  if (params.remindDaysBefore > 0) {
    alarms.push(
      'BEGIN:VALARM',
      `TRIGGER:-P${params.remindDaysBefore}DT0H0M0S`,
      'ACTION:DISPLAY',
      `DESCRIPTION:${escapeIcs(`Nhắc trước ${params.remindDaysBefore} ngày: ${params.title} (${params.lunarLabel})`)}`,
      'END:VALARM'
    );
  }
  alarms.push(
    'BEGIN:VALARM',
    'TRIGGER:-P1DT0H0M0S',
    'ACTION:DISPLAY',
    `DESCRIPTION:${escapeIcs(`Ngày mai là ${params.title} (${params.lunarLabel})`)}`,
    'END:VALARM'
  );

  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//An Lac//Lich Ngay Gio Gia Tien//VI',
    'CALSCALE:GREGORIAN',
    'BEGIN:VEVENT',
    `UID:${uid}`,
    `DTSTAMP:${dtstamp}`,
    `DTSTART;VALUE=DATE:${y}${m}${d}`,
    `DTEND;VALUE=DATE:${ny}${nm}${nd}`,
    `SUMMARY:${escapeIcs(`${params.title} (${params.lunarLabel})`)}`,
    `DESCRIPTION:${escapeIcs(params.description)}`,
    ...(params.location ? [`LOCATION:${escapeIcs(params.location)}`] : []),
    ...alarms,
    'END:VEVENT',
    'END:VCALENDAR',
  ];

  return lines.join('\r\n');
}

export function downloadIcsFile(filename: string, icsContent: string): void {
  const blob = new Blob([icsContent], { type: 'text/calendar;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}
