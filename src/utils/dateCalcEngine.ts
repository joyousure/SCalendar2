import { Language } from '../types/calendar';
import { HolidayCnDay } from './holidayCn';
import {
  getLunarInfo,
  getLunarLeapMonth,
  getLunarMonthLength,
  lunarToSolarUtcMs,
} from './lunarCalendar';

export const MIN_CALC_YEAR = 1900;
export const MAX_CALC_YEAR = 2100;
export const MS_PER_DAY = 86_400_000;
export const MAX_OFFSET_DAYS = 3650;
export const BIRTH_DATE_STORAGE_KEY = 'tools_date_calc_birth_v1';

export interface YmdParts {
  y: number;
  m: number; // 1..12
  d: number; // 1..31
}

export const MIN_EPOCH_DAY = Math.floor(Date.UTC(MIN_CALC_YEAR, 0, 1) / MS_PER_DAY);
export const MAX_EPOCH_DAY = Math.floor(Date.UTC(MAX_CALC_YEAR, 11, 31) / MS_PER_DAY);

export function isLeapGregorianYear(year: number): boolean {
  return (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
}

export function daysInGregorianMonth(year: number, month1To12: number): number {
  const safeMonth = Math.max(1, Math.min(12, month1To12));
  return new Date(Date.UTC(year, safeMonth, 0)).getUTCDate();
}

export function clampYmdParts(y: number, m: number, d: number): YmdParts {
  const cy = Math.max(MIN_CALC_YEAR, Math.min(MAX_CALC_YEAR, Math.trunc(y) || MIN_CALC_YEAR));
  const cm = Math.max(1, Math.min(12, Math.trunc(m) || 1));
  const maxD = daysInGregorianMonth(cy, cm);
  const cd = Math.max(1, Math.min(maxD, Math.trunc(d) || 1));
  return { y: cy, m: cm, d: cd };
}

export function formatYmdParts(parts: YmdParts): string {
  return `${String(parts.y).padStart(4, '0')}-${String(parts.m).padStart(2, '0')}-${String(parts.d).padStart(2, '0')}`;
}

export function parseYmdParts(ymd: string): YmdParts | null {
  if (typeof ymd !== 'string') return null;
  const match = ymd.trim().match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
  if (!match) return null;
  const y = Number(match[1]);
  const m = Number(match[2]);
  const d = Number(match[3]);
  if (!Number.isInteger(y) || !Number.isInteger(m) || !Number.isInteger(d)) return null;
  if (y < MIN_CALC_YEAR || y > MAX_CALC_YEAR) return null;
  if (m < 1 || m > 12) return null;
  const maxD = daysInGregorianMonth(y, m);
  if (d < 1 || d > maxD) return null;
  return { y, m, d };
}

export function normalizeYmdOrFallback(raw: string, fallbackYmd?: string): string {
  const parsed = parseYmdParts(raw);
  if (parsed) return formatYmdParts(parsed);
  if (fallbackYmd) {
    const fb = parseYmdParts(fallbackYmd);
    if (fb) return formatYmdParts(fb);
  }
  return getLocalTodayYmd();
}

export function getLocalTodayYmd(): string {
  const now = new Date();
  return formatYmdParts(clampYmdParts(now.getFullYear(), now.getMonth() + 1, now.getDate()));
}

export function toUtcEpochDay(parts: YmdParts): number {
  return Math.floor(Date.UTC(parts.y, parts.m - 1, parts.d) / MS_PER_DAY);
}

export function fromUtcEpochDay(epochDay: number): YmdParts {
  const clamped = Math.max(MIN_EPOCH_DAY, Math.min(MAX_EPOCH_DAY, epochDay));
  const dt = new Date(clamped * MS_PER_DAY);
  return {
    y: dt.getUTCFullYear(),
    m: dt.getUTCMonth() + 1,
    d: dt.getUTCDate(),
  };
}

export function getUtcDayOfWeek(epochDay: number): number {
  // 1970-01-01 (epochDay 0) was Thursday (4)
  return (((epochDay + 4) % 7) + 7) % 7; // 0=Sun .. 6=Sat
}

export function addUtcDaysYmd(ymd: string, deltaDays: number): string {
  const parts = parseYmdParts(ymd) || parseYmdParts(getLocalTodayYmd())!;
  const nextEpoch = toUtcEpochDay(parts) + Math.trunc(deltaDays);
  return formatYmdParts(fromUtcEpochDay(nextEpoch));
}

// -----------------------------------------------------------------------------
// Built-in Chinese Statutory Holidays & Adjusted Workday Schedule (2024–2026)
// Synced online cache (`statutory_holidays_cache_{year}`) overlays per year;
// years outside known tables fall back automatically to Mon–Fri workdays.
// -----------------------------------------------------------------------------

interface HolidayRuleSpan {
  start: string;
  end: string;
  name: string;
  isOffDay: boolean;
}

const BUILTIN_CN_SPANS: Record<number, HolidayRuleSpan[]> = {
  2024: [
    { start: '2024-01-01', end: '2024-01-01', name: '元旦', isOffDay: true },
    { start: '2024-02-04', end: '2024-02-04', name: '春节调休补班', isOffDay: false },
    { start: '2024-02-10', end: '2024-02-17', name: '春节', isOffDay: true },
    { start: '2024-02-18', end: '2024-02-18', name: '春节调休补班', isOffDay: false },
    { start: '2024-04-04', end: '2024-04-06', name: '清明节', isOffDay: true },
    { start: '2024-04-07', end: '2024-04-07', name: '清明调休补班', isOffDay: false },
    { start: '2024-04-28', end: '2024-04-28', name: '劳动节调休补班', isOffDay: false },
    { start: '2024-05-01', end: '2024-05-05', name: '劳动节', isOffDay: true },
    { start: '2024-05-11', end: '2024-05-11', name: '劳动节调休补班', isOffDay: false },
    { start: '2024-06-08', end: '2024-06-10', name: '端午节', isOffDay: true },
    { start: '2024-09-14', end: '2024-09-14', name: '中秋节调休补班', isOffDay: false },
    { start: '2024-09-15', end: '2024-09-17', name: '中秋节', isOffDay: true },
    { start: '2024-09-29', end: '2024-09-29', name: '国庆节调休补班', isOffDay: false },
    { start: '2024-10-01', end: '2024-10-07', name: '国庆节', isOffDay: true },
    { start: '2024-10-12', end: '2024-10-12', name: '国庆节调休补班', isOffDay: false },
  ],
  2025: [
    { start: '2025-01-01', end: '2025-01-01', name: '元旦', isOffDay: true },
    { start: '2025-01-26', end: '2025-01-26', name: '春节调休补班', isOffDay: false },
    { start: '2025-01-28', end: '2025-02-04', name: '春节', isOffDay: true },
    { start: '2025-02-08', end: '2025-02-08', name: '春节调休补班', isOffDay: false },
    { start: '2025-04-04', end: '2025-04-06', name: '清明节', isOffDay: true },
    { start: '2025-04-27', end: '2025-04-27', name: '劳动节调休补班', isOffDay: false },
    { start: '2025-05-01', end: '2025-05-05', name: '劳动节', isOffDay: true },
    { start: '2025-05-31', end: '2025-06-02', name: '端午节', isOffDay: true },
    { start: '2025-09-28', end: '2025-09-28', name: '国庆节调休补班', isOffDay: false },
    { start: '2025-10-01', end: '2025-10-08', name: '国庆节、中秋节', isOffDay: true },
    { start: '2025-10-11', end: '2025-10-11', name: '国庆节调休补班', isOffDay: false },
  ],
  2026: [
    { start: '2026-01-01', end: '2026-01-03', name: '元旦', isOffDay: true },
    { start: '2026-01-04', end: '2026-01-04', name: '元旦调休补班', isOffDay: false },
    { start: '2026-02-14', end: '2026-02-14', name: '春节调休补班', isOffDay: false },
    { start: '2026-02-15', end: '2026-02-23', name: '春节', isOffDay: true },
    { start: '2026-02-28', end: '2026-02-28', name: '春节调休补班', isOffDay: false },
    { start: '2026-04-04', end: '2026-04-06', name: '清明节', isOffDay: true },
    { start: '2026-05-01', end: '2026-05-05', name: '劳动节', isOffDay: true },
    { start: '2026-05-09', end: '2026-05-09', name: '劳动节调休补班', isOffDay: false },
    { start: '2026-06-19', end: '2026-06-21', name: '端午节', isOffDay: true },
    { start: '2026-09-20', end: '2026-09-20', name: '国庆节调休补班', isOffDay: false },
    { start: '2026-09-25', end: '2026-09-27', name: '中秋节', isOffDay: true },
    { start: '2026-10-01', end: '2026-10-07', name: '国庆节', isOffDay: true },
    { start: '2026-10-10', end: '2026-10-10', name: '国庆节调休补班', isOffDay: false },
  ],
};

const BUILTIN_CN_EPOCH_MAPS: Map<number, Map<number, HolidayCnDay>> = (() => {
  const byYear = new Map<number, Map<number, HolidayCnDay>>();
  for (const [yrStr, spans] of Object.entries(BUILTIN_CN_SPANS)) {
    const yr = Number(yrStr);
    const map = new Map<number, HolidayCnDay>();
    for (const sp of spans) {
      const sParts = parseYmdParts(sp.start);
      const eParts = parseYmdParts(sp.end);
      if (!sParts || !eParts) continue;
      const sEp = toUtcEpochDay(sParts);
      const eEp = toUtcEpochDay(eParts);
      for (let ep = sEp; ep <= eEp; ep++) {
        const ymd = formatYmdParts(fromUtcEpochDay(ep));
        map.set(ep, {
          name: sp.name,
          date: ymd,
          isOffDay: sp.isOffDay,
        });
      }
    }
    byYear.set(yr, map);
  }
  return byYear;
})();

const HOLIDAY_CACHE_KEY_PREFIX = 'statutory_holidays_cache_';

function readCachedYearHolidayEpochMap(year: number): Map<number, HolidayCnDay> | null {
  if (typeof localStorage === 'undefined') return null;
  try {
    const raw = localStorage.getItem(`${HOLIDAY_CACHE_KEY_PREFIX}${year}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed) || parsed.length === 0) return null;
    const map = new Map<number, HolidayCnDay>();
    for (const item of parsed) {
      if (!item || typeof item.date !== 'string' || typeof item.name !== 'string') continue;
      const parts = parseYmdParts(item.date);
      if (!parts) continue;
      map.set(toUtcEpochDay(parts), {
        name: item.name,
        date: item.date,
        isOffDay: Boolean(item.isOffDay),
      });
    }
    return map.size > 0 ? map : null;
  } catch {
    return null;
  }
}

export interface YearHolidayResolver {
  evaluateEpochDay: (epochDay: number) => {
    isWorkday: boolean;
    holiday: HolidayCnDay | null;
    usedKnownRules: boolean;
  };
}

export function createYearHolidayResolver(): YearHolidayResolver {
  const yearCache = new Map<number, Map<number, HolidayCnDay> | null>();

  const getMapForYear = (year: number): Map<number, HolidayCnDay> | null => {
    if (yearCache.has(year)) return yearCache.get(year) ?? null;
    const cached = readCachedYearHolidayEpochMap(year);
    if (cached) {
      yearCache.set(year, cached);
      return cached;
    }
    const builtin = BUILTIN_CN_EPOCH_MAPS.get(year) ?? null;
    yearCache.set(year, builtin);
    return builtin;
  };

  return {
    evaluateEpochDay: (epochDay: number) => {
      const parts = fromUtcEpochDay(epochDay);
      const yearMap = getMapForYear(parts.y);
      const entry = yearMap?.get(epochDay) ?? null;
      if (entry) {
        return {
          isWorkday: !entry.isOffDay,
          holiday: entry,
          usedKnownRules: true,
        };
      }
      const dow = getUtcDayOfWeek(epochDay);
      return {
        isWorkday: dow >= 1 && dow <= 5,
        holiday: null,
        usedKnownRules: yearMap !== null,
      };
    },
  };
}

// -----------------------------------------------------------------------------
// Tab 1: Date Interval Calculation
// -----------------------------------------------------------------------------

export interface StatutoryHolidayDetailItem {
  date: string;
  name: string;
  isOffDay: boolean; // true = 法定休假, false = 调休补班
  weekdayIdx: number;
}

export interface DateIntervalResult {
  diffDays: number;
  weeks: number;
  remDays: number;
  naturalYears: number;
  naturalMonths: number;
  naturalDays: number;
  workdays: number;
  offDays: number;
  statutoryOffCount: number;
  adjustedWorkdayCount: number;
  holidaysInRange: StatutoryHolidayDetailItem[];
  isReverse: boolean;
  effectiveStartYmd: string;
  effectiveEndYmd: string;
  hasFallbackYears: boolean;
}

export function decomposeNaturalCalendarSpan(
  startParts: YmdParts,
  effEndParts: YmdParts
): { years: number; months: number; days: number } {
  const startEpoch = toUtcEpochDay(startParts);
  const effEndEpoch = toUtcEpochDay(effEndParts);
  if (effEndEpoch <= startEpoch) {
    return { years: 0, months: 0, days: 0 };
  }

  let years = Math.max(0, effEndParts.y - startParts.y);
  while (years > 0) {
    const cand = clampYmdParts(startParts.y + years, startParts.m, startParts.d);
    if (toUtcEpochDay(cand) <= effEndEpoch) break;
    years -= 1;
  }

  let months = 0;
  for (let m = 1; m <= 11; m++) {
    const totalMonths = years * 12 + m;
    const candY = startParts.y + Math.floor((startParts.m - 1 + totalMonths) / 12);
    const candM = ((startParts.m - 1 + totalMonths) % 12) + 1;
    const cand = clampYmdParts(candY, candM, startParts.d);
    if (toUtcEpochDay(cand) <= effEndEpoch) {
      months = m;
    } else {
      break;
    }
  }

  const anchorTotalMonths = years * 12 + months;
  const anchorY = startParts.y + Math.floor((startParts.m - 1 + anchorTotalMonths) / 12);
  const anchorM = ((startParts.m - 1 + anchorTotalMonths) % 12) + 1;
  const anchor = clampYmdParts(anchorY, anchorM, startParts.d);
  const days = Math.max(0, effEndEpoch - toUtcEpochDay(anchor));

  return { years, months, days };
}

export function calculateDateInterval(
  startYmd: string,
  endYmd: string,
  includeEndDay: boolean
): DateIntervalResult | null {
  const sParts = parseYmdParts(startYmd);
  const eParts = parseYmdParts(endYmd);
  if (!sParts || !eParts) return null;

  const sEpoch = toUtcEpochDay(sParts);
  const eEpoch = toUtcEpochDay(eParts);
  const isReverse = eEpoch < sEpoch;

  const minEpoch = Math.min(sEpoch, eEpoch);
  const maxEpoch = Math.max(sEpoch, eEpoch);
  const minParts = fromUtcEpochDay(minEpoch);
  const maxParts = fromUtcEpochDay(maxEpoch);

  const rawDiff = maxEpoch - minEpoch;
  const diffDays = includeEndDay ? rawDiff + 1 : rawDiff;

  const effEndEpoch = includeEndDay ? Math.min(MAX_EPOCH_DAY + 1, maxEpoch + 1) : maxEpoch;
  const effEndParts =
    effEndEpoch > MAX_EPOCH_DAY
      ? { y: MAX_CALC_YEAR + 1, m: 1, d: 1 }
      : fromUtcEpochDay(effEndEpoch);

  const natural =
    includeEndDay && maxEpoch === MAX_EPOCH_DAY
      ? (() => {
          const base = decomposeNaturalCalendarSpan(minParts, maxParts);
          return { ...base, days: base.days + 1 };
        })()
      : decomposeNaturalCalendarSpan(minParts, effEndParts);

  const resolver = createYearHolidayResolver();
  const loopEndInclusive = includeEndDay ? maxEpoch : maxEpoch - 1;
  let workdays = 0;
  let statutoryOffCount = 0;
  let adjustedWorkdayCount = 0;
  let hasFallbackYears = false;
  const holidaysInRange: StatutoryHolidayDetailItem[] = [];

  for (let ep = minEpoch; ep <= loopEndInclusive; ep++) {
    const res = resolver.evaluateEpochDay(ep);
    if (!res.usedKnownRules) hasFallbackYears = true;
    if (res.isWorkday) {
      workdays += 1;
    }
    if (res.holiday) {
      if (res.holiday.isOffDay) statutoryOffCount += 1;
      else adjustedWorkdayCount += 1;
      holidaysInRange.push({
        date: res.holiday.date,
        name: res.holiday.name,
        isOffDay: res.holiday.isOffDay,
        weekdayIdx: getUtcDayOfWeek(ep),
      });
    }
  }

  return {
    diffDays,
    weeks: Math.floor(diffDays / 7),
    remDays: diffDays % 7,
    naturalYears: natural.years,
    naturalMonths: natural.months,
    naturalDays: natural.days,
    workdays,
    offDays: Math.max(0, diffDays - workdays),
    statutoryOffCount,
    adjustedWorkdayCount,
    holidaysInRange,
    isReverse,
    effectiveStartYmd: formatYmdParts(minParts),
    effectiveEndYmd: formatYmdParts(maxParts),
    hasFallbackYears,
  };
}

// -----------------------------------------------------------------------------
// Tab 2: Date Offset Calculation
// -----------------------------------------------------------------------------

export interface DateOffsetResult {
  targetDateStr: string;
  weekdayIdx: number;
  lunarMonthDay: string;
  fullGanZhi: string;
  solarTerm?: string;
  festival?: string;
  statutoryBadge?: { name: string; isOffDay: boolean } | null;
  yi: string;
  ji: string;
  safeDaysApplied: number;
  clampedAtBounds: boolean;
}

export function sanitizeOffsetDays(raw: number | string): number {
  const n = typeof raw === 'number' ? raw : parseInt(String(raw).replace(/\D/g, ''), 10);
  if (!Number.isFinite(n) || n < 0) return 0;
  return Math.min(MAX_OFFSET_DAYS, Math.trunc(n));
}

export function calculateDateOffset(
  baseYmd: string,
  daysCount: number,
  direction: 'forward' | 'backward',
  workdaysOnly: boolean
): DateOffsetResult | null {
  const baseParts = parseYmdParts(baseYmd);
  if (!baseParts) return null;

  const safeDays = sanitizeOffsetDays(daysCount);
  const step = direction === 'forward' ? 1 : -1;
  const resolver = createYearHolidayResolver();

  let curEpoch = toUtcEpochDay(baseParts);
  let clampedAtBounds = false;

  if (!workdaysOnly) {
    const rawTarget = curEpoch + step * safeDays;
    if (rawTarget < MIN_EPOCH_DAY || rawTarget > MAX_EPOCH_DAY) {
      clampedAtBounds = true;
    }
    curEpoch = Math.max(MIN_EPOCH_DAY, Math.min(MAX_EPOCH_DAY, rawTarget));
  } else if (safeDays > 0) {
    let remaining = safeDays;
    while (remaining > 0) {
      const nextEpoch = curEpoch + step;
      if (nextEpoch < MIN_EPOCH_DAY || nextEpoch > MAX_EPOCH_DAY) {
        clampedAtBounds = true;
        break;
      }
      curEpoch = nextEpoch;
      const check = resolver.evaluateEpochDay(curEpoch);
      if (check.isWorkday) {
        remaining -= 1;
      }
    }
  }

  const targetParts = fromUtcEpochDay(curEpoch);
  const targetDateStr = formatYmdParts(targetParts);
  const targetLocalDate = new Date(targetParts.y, targetParts.m - 1, targetParts.d);
  const lunar = getLunarInfo(targetLocalDate);
  const dayStatus = resolver.evaluateEpochDay(curEpoch);

  return {
    targetDateStr,
    weekdayIdx: getUtcDayOfWeek(curEpoch),
    lunarMonthDay: `${lunar.lunarMonthName}${lunar.lunarDayName}`,
    fullGanZhi: lunar.fullGanZhi,
    solarTerm: lunar.solarTerm,
    festival: lunar.lunarFestival || lunar.solarFestival,
    statutoryBadge: dayStatus.holiday
      ? { name: dayStatus.holiday.name, isOffDay: dayStatus.holiday.isOffDay }
      : null,
    yi: lunar.yi.slice(0, 4).join(' · '),
    ji: lunar.ji.slice(0, 3).join(' · '),
    safeDaysApplied: safeDays,
    clampedAtBounds,
  };
}

// -----------------------------------------------------------------------------
// Tab 3: Age & Dual-Calendar Birthday Calculation
// -----------------------------------------------------------------------------

export interface WesternZodiacInfo {
  symbol: string;
  name: string;
}

export interface AgeCalcResult {
  zhouSui: number;
  xuSui: number;
  livingDays: number;
  isFutureBirth: boolean;
  nextSolarBirthday: {
    dateStr: string;
    daysLeft: number;
    usedFeb28Fallback: boolean;
  };
  nextLunarBirthday: {
    dateStr: string;
    daysLeft: number;
    lunarLabel: string;
    usedLeapFallback: boolean;
    usedDay29Fallback: boolean;
  };
  sign: WesternZodiacInfo;
  zodiac: string;
  lunarBirth: string;
  birthLunarYear: number;
  birthLunarMonth: number;
  birthLunarDay: number;
  birthLunarIsLeap: boolean;
}

const WESTERN_ZODIAC_SIGNS: Array<{
  symbol: string;
  startM: number;
  startD: number;
  endM: number;
  endD: number;
  names: Partial<Record<Language, string>> & { en: string };
}> = [
  { symbol: '♒', startM: 1, startD: 20, endM: 2, endD: 18, names: { 'zh-CN': '水瓶座', 'zh-TW': '水瓶座', en: 'Aquarius', ja: 'みずがめ座', ko: '물병자리', fr: 'Verseau', fa: 'دلو', mn: 'Хумх', ru: 'Водолей', ug: 'سۇغۇلغان' } },
  { symbol: '♓', startM: 2, startD: 19, endM: 3, endD: 20, names: { 'zh-CN': '双鱼座', 'zh-TW': '雙魚座', en: 'Pisces', ja: 'うお座', ko: '물고기자리', fr: 'Poissons', fa: 'حوت', mn: 'Загас', ru: 'Рыбы', ug: 'بېلىق' } },
  { symbol: '♈', startM: 3, startD: 21, endM: 4, endD: 19, names: { 'zh-CN': '白羊座', 'zh-TW': '牡羊座', en: 'Aries', ja: 'おひつじ座', ko: '양자리', fr: 'Bélier', fa: 'حمل', mn: 'Хонь', ru: 'Овен', ug: 'قوزا' } },
  { symbol: '♉', startM: 4, startD: 20, endM: 5, endD: 20, names: { 'zh-CN': '金牛座', 'zh-TW': '金牛座', en: 'Taurus', ja: 'おうし座', ko: '황소자리', fr: 'Taureau', fa: 'ثور', mn: 'Үхэр', ru: 'Телец', ug: 'بۇقا' } },
  { symbol: '♊', startM: 5, startD: 21, endM: 6, endD: 21, names: { 'zh-CN': '双子座', 'zh-TW': '雙子座', en: 'Gemini', ja: 'ふたご座', ko: '쌍둥이자리', fr: 'Gémeaux', fa: 'جوزا', mn: 'Ихэр', ru: 'Близнецы', ug: 'قوشماق' } },
  { symbol: '♋', startM: 6, startD: 22, endM: 7, endD: 22, names: { 'zh-CN': '巨蟹座', 'zh-TW': '巨蟹座', en: 'Cancer', ja: 'かに座', ko: '게자리', fr: 'Cancer', fa: 'سرطان', mn: 'Мэлхий', ru: 'Рак', ug: 'قىسقۇچپاقا' } },
  { symbol: '♌', startM: 7, startD: 23, endM: 8, endD: 22, names: { 'zh-CN': '狮子座', 'zh-TW': '獅子座', en: 'Leo', ja: 'しし座', ko: '사자자리', fr: 'Lion', fa: 'اسد', mn: 'Арслан', ru: 'Лев', ug: 'شىر' } },
  { symbol: '♍', startM: 8, startD: 23, endM: 9, endD: 22, names: { 'zh-CN': '处女座', 'zh-TW': '處女座', en: 'Virgo', ja: 'おとめ座', ko: '처녀자리', fr: 'Vierge', fa: 'سنبله', mn: 'Охин', ru: 'Дева', ug: 'سۇمبۇلە' } },
  { symbol: '♎', startM: 9, startD: 23, endM: 10, endD: 23, names: { 'zh-CN': '天秤座', 'zh-TW': '天秤座', en: 'Libra', ja: 'てんびん座', ko: '천칭자리', fr: 'Balance', fa: 'میزان', mn: 'Жинлүүр', ru: 'Весы', ug: 'تارازا' } },
  { symbol: '♏', startM: 10, startD: 24, endM: 11, endD: 22, names: { 'zh-CN': '天蝎座', 'zh-TW': '天蠍座', en: 'Scorpio', ja: 'さそり座', ko: '전갈자리', fr: 'Scorpion', fa: 'عقرب', mn: 'Хилэнц', ru: 'Скорпион', ug: 'چايان' } },
  { symbol: '♐', startM: 11, startD: 23, endM: 12, endD: 21, names: { 'zh-CN': '射手座', 'zh-TW': '射手座', en: 'Sagittarius', ja: 'いて座', ko: '사수자리', fr: 'Sagittaire', fa: 'قوس', mn: 'Нум', ru: 'Стрелец', ug: 'ياي' } },
  { symbol: '♑', startM: 12, startD: 22, endM: 1, endD: 19, names: { 'zh-CN': '摩羯座', 'zh-TW': '摩羯座', en: 'Capricorn', ja: 'やぎ座', ko: '염소자리', fr: 'Capricorne', fa: 'جدی', mn: 'Матар', ru: 'Козерог', ug: 'ئوغلاق' } },
];

export function resolveWesternZodiacSign(month: number, day: number, lang: Language): WesternZodiacInfo {
  const matched =
    WESTERN_ZODIAC_SIGNS.find(
      (s) => (s.startM === month && day >= s.startD) || (s.endM === month && day <= s.endD)
    ) || WESTERN_ZODIAC_SIGNS[2];
  return {
    symbol: matched.symbol,
    name: matched.names[lang] || matched.names.en,
  };
}

export function resolveLunarBirthdayInYear(
  targetLunarYear: number,
  birthLunarMonth: number,
  birthLunarDay: number,
  birthIsLeap: boolean
): {
  solarParts: YmdParts;
  epochDay: number;
  lunarLabel: string;
  usedLeapFallback: boolean;
  usedDay29Fallback: boolean;
} {
  const safeYear = Math.max(MIN_CALC_YEAR, Math.min(MAX_CALC_YEAR, targetLunarYear));
  const leapMonth = getLunarLeapMonth(safeYear);
  const useLeap = Boolean(birthIsLeap && leapMonth === birthLunarMonth);
  const usedLeapFallback = Boolean(birthIsLeap && !useLeap);
  const monthLen = getLunarMonthLength(safeYear, birthLunarMonth, useLeap);
  const targetDay = Math.max(1, Math.min(birthLunarDay, monthLen || 29));
  const usedDay29Fallback = birthLunarDay === 30 && targetDay === 29;
  const utcMs = lunarToSolarUtcMs(safeYear, birthLunarMonth, targetDay, useLeap);
  const epochDay = Math.round(utcMs / MS_PER_DAY);
  const solarParts = fromUtcEpochDay(epochDay);
  const lunarInfo = getLunarInfo(new Date(solarParts.y, solarParts.m - 1, solarParts.d));
  return {
    solarParts,
    epochDay,
    lunarLabel: `${lunarInfo.lunarMonthName}${lunarInfo.lunarDayName}`,
    usedLeapFallback,
    usedDay29Fallback,
  };
}

export function calculateAgeAndBirthdays(
  birthYmd: string,
  todayYmd: string,
  lang: Language
): AgeCalcResult | null {
  const bParts = parseYmdParts(birthYmd);
  const tParts = parseYmdParts(todayYmd);
  if (!bParts || !tParts) return null;

  const birthEpoch = toUtcEpochDay(bParts);
  const todayEpoch = toUtcEpochDay(tParts);
  const isFutureBirth = birthEpoch > todayEpoch;
  const livingDays = isFutureBirth ? 0 : todayEpoch - birthEpoch;

  let zhouSui = 0;
  if (!isFutureBirth) {
    zhouSui = tParts.y - bParts.y;
    if (tParts.m < bParts.m || (tParts.m === bParts.m && tParts.d < bParts.d)) {
      zhouSui -= 1;
    }
    zhouSui = Math.max(0, zhouSui);
  }

  const birthLunar = getLunarInfo(new Date(bParts.y, bParts.m - 1, bParts.d));
  const todayLunar = getLunarInfo(new Date(tParts.y, tParts.m - 1, tParts.d));

  // Traditional Chinese nominal age (虚岁): increments on Lunar New Year (正月初一)
  const xuSui = isFutureBirth
    ? 0
    : Math.max(1, todayLunar.lunarYear - birthLunar.lunarYear + 1);

  // Next Gregorian birthday (Feb 29 automatically falls back to Feb 28 in non-leap years)
  const isFeb29Birth = bParts.m === 2 && bParts.d === 29;
  let nextSolarParts: YmdParts;
  if (isFutureBirth) {
    nextSolarParts = bParts;
  } else {
    const thisYearCand = clampYmdParts(tParts.y, bParts.m, bParts.d);
    if (toUtcEpochDay(thisYearCand) >= todayEpoch) {
      nextSolarParts = thisYearCand;
    } else {
      nextSolarParts = clampYmdParts(Math.min(MAX_CALC_YEAR, tParts.y + 1), bParts.m, bParts.d);
    }
  }
  const nextSolarEpoch = toUtcEpochDay(nextSolarParts);
  const solarDaysLeft = Math.max(0, nextSolarEpoch - todayEpoch);

  // Next Lunar birthday (supports 腊月三十 -> 腊月二十九 & leap-month -> regular-month fallback)
  let nextLunarResult: {
    dateStr: string;
    daysLeft: number;
    lunarLabel: string;
    usedLeapFallback: boolean;
    usedDay29Fallback: boolean;
  };

  if (isFutureBirth) {
    nextLunarResult = {
      dateStr: formatYmdParts(bParts),
      daysLeft: birthEpoch - todayEpoch,
      lunarLabel: `${birthLunar.lunarMonthName}${birthLunar.lunarDayName}`,
      usedLeapFallback: false,
      usedDay29Fallback: false,
    };
  } else {
    let chosen = resolveLunarBirthdayInYear(
      todayLunar.lunarYear,
      birthLunar.lunarMonth,
      birthLunar.lunarDay,
      birthLunar.isLeap
    );
    for (let offset = 0; offset <= 2; offset++) {
      const candYear = Math.min(MAX_CALC_YEAR, todayLunar.lunarYear + offset);
      const cand = resolveLunarBirthdayInYear(
        candYear,
        birthLunar.lunarMonth,
        birthLunar.lunarDay,
        birthLunar.isLeap
      );
      if (cand.epochDay >= todayEpoch) {
        chosen = cand;
        break;
      }
    }
    nextLunarResult = {
      dateStr: formatYmdParts(chosen.solarParts),
      daysLeft: Math.max(0, chosen.epochDay - todayEpoch),
      lunarLabel: chosen.lunarLabel,
      usedLeapFallback: chosen.usedLeapFallback,
      usedDay29Fallback: chosen.usedDay29Fallback,
    };
  }

  return {
    zhouSui,
    xuSui,
    livingDays,
    isFutureBirth,
    nextSolarBirthday: {
      dateStr: formatYmdParts(nextSolarParts),
      daysLeft: solarDaysLeft,
      usedFeb28Fallback: isFeb29Birth && nextSolarParts.d === 28,
    },
    nextLunarBirthday: nextLunarResult,
    sign: resolveWesternZodiacSign(bParts.m, bParts.d, lang),
    zodiac: birthLunar.zodiac,
    lunarBirth: `${birthLunar.ganZhiYear} ${birthLunar.lunarMonthName}${birthLunar.lunarDayName}`,
    birthLunarYear: birthLunar.lunarYear,
    birthLunarMonth: birthLunar.lunarMonth,
    birthLunarDay: birthLunar.lunarDay,
    birthLunarIsLeap: birthLunar.isLeap,
  };
}

export function getUpcomingLunarBirthdayDates(
  birthLunarMonth: number,
  birthLunarDay: number,
  birthIsLeap: boolean,
  todayYmd: string,
  yearsCount = 10
): Array<{ lunarYear: number; solarDateStr: string; lunarLabel: string }> {
  const tParts = parseYmdParts(todayYmd) || parseYmdParts(getLocalTodayYmd())!;
  const todayEpoch = toUtcEpochDay(tParts);
  const todayLunar = getLunarInfo(new Date(tParts.y, tParts.m - 1, tParts.d));

  let startLunarYear = todayLunar.lunarYear;
  const currentYearCand = resolveLunarBirthdayInYear(
    startLunarYear,
    birthLunarMonth,
    birthLunarDay,
    birthIsLeap
  );
  if (currentYearCand.epochDay < todayEpoch) {
    startLunarYear += 1;
  }

  const out: Array<{ lunarYear: number; solarDateStr: string; lunarLabel: string }> = [];
  for (let i = 0; i < yearsCount; i++) {
    const ly = startLunarYear + i;
    if (ly > MAX_CALC_YEAR) break;
    const res = resolveLunarBirthdayInYear(ly, birthLunarMonth, birthLunarDay, birthIsLeap);
    out.push({
      lunarYear: ly,
      solarDateStr: formatYmdParts(res.solarParts),
      lunarLabel: res.lunarLabel,
    });
  }
  return out;
}
