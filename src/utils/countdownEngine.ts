import {
  CountdownCalendarType,
  CountdownCategory,
  CountdownItem,
  CountdownRepeatMode,
  MorandiColorId,
} from '../types/countdown';
import {
  MAX_CALC_YEAR,
  MIN_CALC_YEAR,
  MS_PER_DAY,
  clampYmdParts,
  daysInGregorianMonth,
  decomposeNaturalCalendarSpan,
  formatYmdParts,
  fromUtcEpochDay,
  getLocalTodayYmd,
  parseYmdParts,
  resolveLunarBirthdayInYear,
  toUtcEpochDay,
} from './dateCalcEngine';
import {
  LunarInfo,
  getLunarInfo,
  getLunarLeapMonth,
  getLunarMonthLength,
  lunarToSolarUtcMs,
} from './lunarCalendar';

export interface MorandiThemeSpec {
  id: MorandiColorId;
  label: string;
  hex: string;
  iconBgClass: string;
  iconTextClass: string;
  accentTextClass: string;
  progressBarClass: string;
  heroGradientClass: string;
  calendarBadgeClass: string;
}

export const MORANDI_THEMES: MorandiThemeSpec[] = [
  {
    id: 'ocean',
    label: '雾霭蓝',
    hex: '#6B8CAE',
    iconBgClass: 'bg-[#6B8CAE]/16 dark:bg-[#6B8CAE]/24',
    iconTextClass: 'text-[#4B6B8D] dark:text-[#9BB8D6]',
    accentTextClass: 'text-[#4E6F91] dark:text-[#8FB0D2]',
    progressBarClass: 'bg-[#6B8CAE] dark:bg-[#8FB0D2]',
    heroGradientClass:
      'from-[#6B8CAE]/[0.18] via-[#8AA6C1]/[0.10] to-[#D8E2EB]/[0.24] dark:from-[#6B8CAE]/26 dark:via-[#4A6785]/18 dark:to-[#1C1C1E]',
    calendarBadgeClass: 'bg-[#6B8CAE]/15 text-[#4B6B8D] dark:bg-[#6B8CAE]/25 dark:text-[#A9C4DE]',
  },
  {
    id: 'sage',
    label: '鼠尾草',
    hex: '#7A9A82',
    iconBgClass: 'bg-[#7A9A82]/16 dark:bg-[#7A9A82]/24',
    iconTextClass: 'text-[#506F58] dark:text-[#A1BEA8]',
    accentTextClass: 'text-[#52735B] dark:text-[#9EC0A7]',
    progressBarClass: 'bg-[#7A9A82] dark:bg-[#9EC0A7]',
    heroGradientClass:
      'from-[#7A9A82]/[0.18] via-[#96B29D]/[0.10] to-[#DEE8E0]/[0.24] dark:from-[#7A9A82]/26 dark:via-[#53705B]/18 dark:to-[#1C1C1E]',
    calendarBadgeClass: 'bg-[#7A9A82]/16 text-[#4D6E55] dark:bg-[#7A9A82]/26 dark:text-[#ACD0B5]',
  },
  {
    id: 'terracotta',
    label: '陶土粉',
    hex: '#C48A7E',
    iconBgClass: 'bg-[#C48A7E]/18 dark:bg-[#C48A7E]/24',
    iconTextClass: 'text-[#9A5F54] dark:text-[#DFB0A7]',
    accentTextClass: 'text-[#9C6156] dark:text-[#E2B4AB]',
    progressBarClass: 'bg-[#C48A7E] dark:bg-[#E2B4AB]',
    heroGradientClass:
      'from-[#C48A7E]/[0.18] via-[#D6A69C]/[0.10] to-[#EFE1DE]/[0.24] dark:from-[#C48A7E]/26 dark:via-[#8B564C]/18 dark:to-[#1C1C1E]',
    calendarBadgeClass: 'bg-[#C48A7E]/18 text-[#9A5F54] dark:bg-[#C48A7E]/26 dark:text-[#E7BEB6]',
  },
  {
    id: 'mauve',
    label: '莫兰迪紫',
    hex: '#9B89A6',
    iconBgClass: 'bg-[#9B89A6]/18 dark:bg-[#9B89A6]/24',
    iconTextClass: 'text-[#705D7C] dark:text-[#C5B5CF]',
    accentTextClass: 'text-[#746180] dark:text-[#C8B8D2]',
    progressBarClass: 'bg-[#9B89A6] dark:bg-[#C8B8D2]',
    heroGradientClass:
      'from-[#9B89A6]/[0.18] via-[#B4A5BE]/[0.10] to-[#E6E0EA]/[0.24] dark:from-[#9B89A6]/26 dark:via-[#6A5875]/18 dark:to-[#1C1C1E]',
    calendarBadgeClass: 'bg-[#9B89A6]/18 text-[#6E5B7A] dark:bg-[#9B89A6]/26 dark:text-[#CEC0D8]',
  },
  {
    id: 'ochre',
    label: '暖砂金',
    hex: '#C2A373',
    iconBgClass: 'bg-[#C2A373]/18 dark:bg-[#C2A373]/24',
    iconTextClass: 'text-[#8F7040] dark:text-[#DEC49A]',
    accentTextClass: 'text-[#927343] dark:text-[#E0C79E]',
    progressBarClass: 'bg-[#C2A373] dark:bg-[#E0C79E]',
    heroGradientClass:
      'from-[#C2A373]/[0.18] via-[#D4BA91]/[0.10] to-[#EFE7DA]/[0.24] dark:from-[#C2A373]/26 dark:via-[#846A41]/18 dark:to-[#1C1C1E]',
    calendarBadgeClass: 'bg-[#C2A373]/18 text-[#8C6E3F] dark:bg-[#C2A373]/26 dark:text-[#E5CD9F]',
  },
  {
    id: 'slate',
    label: '云母灰',
    hex: '#7C8594',
    iconBgClass: 'bg-[#7C8594]/16 dark:bg-[#7C8594]/24',
    iconTextClass: 'text-[#525B69] dark:text-[#B4BCC8]',
    accentTextClass: 'text-[#555F6E] dark:text-[#BCC4D0]',
    progressBarClass: 'bg-[#7C8594] dark:bg-[#B4BCC8]',
    heroGradientClass:
      'from-[#7C8594]/[0.16] via-[#9BA3B0]/[0.09] to-[#E4E7EC]/[0.24] dark:from-[#7C8594]/24 dark:via-[#4E5663]/18 dark:to-[#1C1C1E]',
    calendarBadgeClass: 'bg-[#7C8594]/16 text-[#505968] dark:bg-[#7C8594]/25 dark:text-[#C1C8D3]',
  },
];

const MORANDI_MAP = new Map<MorandiColorId, MorandiThemeSpec>(
  MORANDI_THEMES.map((t) => [t.id, t])
);

export function getMorandiTheme(colorId?: MorandiColorId | string): MorandiThemeSpec {
  if (colorId && MORANDI_MAP.has(colorId as MorandiColorId)) {
    return MORANDI_MAP.get(colorId as MorandiColorId)!;
  }
  return MORANDI_THEMES[0];
}

export function defaultMorandiForCategory(category: CountdownCategory): MorandiColorId {
  switch (category) {
    case 'anniversary':
      return 'terracotta';
    case 'birthday':
      return 'mauve';
    case 'exam':
      return 'ocean';
    case 'holiday':
      return 'ochre';
    case 'life':
    default:
      return 'sage';
  }
}

const VALID_CATEGORIES = new Set<CountdownCategory>([
  'anniversary',
  'exam',
  'birthday',
  'holiday',
  'life',
]);

const VALID_COLORS = new Set<MorandiColorId>(MORANDI_THEMES.map((t) => t.id));

export function localYmdFromTimestamp(ts?: number): string {
  const dt = typeof ts === 'number' && Number.isFinite(ts) && ts > 0 ? new Date(ts) : new Date();
  return formatYmdParts(clampYmdParts(dt.getFullYear(), dt.getMonth() + 1, dt.getDate()));
}

export function getSolarYmdFromLunar(
  lunarYear: number,
  lunarMonth: number,
  lunarDay: number,
  lunarIsLeap: boolean
): string {
  const safeYear = Math.max(MIN_CALC_YEAR, Math.min(MAX_CALC_YEAR, Math.trunc(lunarYear) || 2026));
  const safeMonth = Math.max(1, Math.min(12, Math.trunc(lunarMonth) || 1));
  const leapM = getLunarLeapMonth(safeYear);
  const useLeap = Boolean(lunarIsLeap && leapM === safeMonth);
  const maxDay = getLunarMonthLength(safeYear, safeMonth, useLeap) || 29;
  const safeDay = Math.max(1, Math.min(maxDay, Math.trunc(lunarDay) || 1));
  const utcMs = lunarToSolarUtcMs(safeYear, safeMonth, safeDay, useLeap);
  const epochDay = Math.round(utcMs / MS_PER_DAY);
  return formatYmdParts(fromUtcEpochDay(epochDay));
}

export function getLunarCoordsFromSolarYmd(solarYmd: string): {
  lunarYear: number;
  lunarMonth: number;
  lunarDay: number;
  lunarIsLeap: boolean;
  lunarLabel: string;
} {
  const parts = parseYmdParts(solarYmd) || parseYmdParts(getLocalTodayYmd())!;
  const info = getLunarInfo(new Date(parts.y, parts.m - 1, parts.d));
  return {
    lunarYear: info.lunarYear,
    lunarMonth: info.lunarMonth,
    lunarDay: info.lunarDay,
    lunarIsLeap: info.isLeap,
    lunarLabel: `${info.lunarMonthName}${info.lunarDayName}`,
  };
}

export function normalizeCountdownItem(raw: unknown): CountdownItem | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const r = raw as Record<string, unknown>;
  const id = typeof r.id === 'string' && r.id.trim() ? r.id.trim().slice(0, 140) : '';
  const title = typeof r.title === 'string' ? r.title.trim().slice(0, 120) : '';
  if (!id || !title) return null;

  const category: CountdownCategory = VALID_CATEGORIES.has(r.category as CountdownCategory)
    ? (r.category as CountdownCategory)
    : 'anniversary';

  const calendarType: CountdownCalendarType =
    r.calendarType === 'lunar' ? 'lunar' : 'solar';

  const repeatMode: CountdownRepeatMode =
    r.repeatMode === 'yearly'
      ? 'yearly'
      : r.repeatMode === 'monthly'
      ? 'monthly'
      : 'none';

  const fallbackToday = getLocalTodayYmd();
  const rawTarget =
    typeof r.targetDate === 'string' && /^\d{4}-\d{2}-\d{2}/.test(r.targetDate.trim())
      ? r.targetDate.trim().slice(0, 10)
      : fallbackToday;
  const targetParts = parseYmdParts(rawTarget);
  let targetDate = targetParts ? formatYmdParts(targetParts) : fallbackToday;

  let lunarYear =
    typeof r.lunarYear === 'number' && Number.isInteger(r.lunarYear)
      ? Math.max(MIN_CALC_YEAR, Math.min(MAX_CALC_YEAR, r.lunarYear))
      : undefined;
  let lunarMonth =
    typeof r.lunarMonth === 'number' && Number.isInteger(r.lunarMonth)
      ? Math.max(1, Math.min(12, r.lunarMonth))
      : undefined;
  let lunarDay =
    typeof r.lunarDay === 'number' && Number.isInteger(r.lunarDay)
      ? Math.max(1, Math.min(30, r.lunarDay))
      : undefined;
  let lunarIsLeap = typeof r.lunarIsLeap === 'boolean' ? r.lunarIsLeap : undefined;

  if (calendarType === 'lunar') {
    if (lunarYear && lunarMonth && lunarDay) {
      const leapM = getLunarLeapMonth(lunarYear);
      const validLeap = Boolean(lunarIsLeap && leapM === lunarMonth);
      const maxD = getLunarMonthLength(lunarYear, lunarMonth, validLeap) || 29;
      lunarIsLeap = validLeap;
      lunarDay = Math.min(lunarDay, maxD);
      targetDate = getSolarYmdFromLunar(lunarYear, lunarMonth, lunarDay, validLeap);
    } else {
      const derived = getLunarCoordsFromSolarYmd(targetDate);
      lunarYear = derived.lunarYear;
      lunarMonth = derived.lunarMonth;
      lunarDay = derived.lunarDay;
      lunarIsLeap = derived.lunarIsLeap;
    }
  }

  const nowTs = Date.now();
  const createdAt =
    typeof r.createdAt === 'number' && Number.isFinite(r.createdAt) && r.createdAt > 0
      ? r.createdAt
      : nowTs;
  const updatedAt =
    typeof r.updatedAt === 'number' && Number.isFinite(r.updatedAt) && r.updatedAt > 0
      ? r.updatedAt
      : createdAt;

  const themeColor: MorandiColorId = VALID_COLORS.has(r.themeColor as MorandiColorId)
    ? (r.themeColor as MorandiColorId)
    : defaultMorandiForCategory(category);

  const notes =
    typeof r.notes === 'string' && r.notes.trim() ? r.notes.trim().slice(0, 1000) : undefined;

  return {
    id,
    title,
    targetDate,
    calendarType,
    lunarYear,
    lunarMonth,
    lunarDay,
    lunarIsLeap,
    category,
    isPinned: Boolean(r.isPinned),
    themeColor,
    syncToCalendar: Boolean(r.syncToCalendar),
    notes,
    repeatMode,
    createdAt,
    updatedAt,
  };
}

export function normalizeCountdownList(rawList: unknown): CountdownItem[] {
  if (!Array.isArray(rawList)) return [];
  const seenIds = new Set<string>();
  const out: CountdownItem[] = [];
  for (const raw of rawList) {
    const clean = normalizeCountdownItem(raw);
    if (!clean || seenIds.has(clean.id)) continue;
    seenIds.add(clean.id);
    out.push(clean);
  }
  return out;
}

export function diffUtcDaysYmd(fromYmd: string, toYmd: string): number {
  const fromParts = parseYmdParts(fromYmd);
  const toParts = parseYmdParts(toYmd);
  if (!fromParts || !toParts) return 0;
  return toUtcEpochDay(toParts) - toUtcEpochDay(fromParts);
}

const LUNAR_MONTH_LABELS = [
  '正月',
  '二月',
  '三月',
  '四月',
  '五月',
  '六月',
  '七月',
  '八月',
  '九月',
  '十月',
  '冬月',
  '腊月',
] as const;

const LUNAR_DAY_LABELS = [
  '初一',
  '初二',
  '初三',
  '初四',
  '初五',
  '初六',
  '初七',
  '初八',
  '初九',
  '初十',
  '十一',
  '十二',
  '十三',
  '十四',
  '十五',
  '十六',
  '十七',
  '十八',
  '十九',
  '二十',
  '廿一',
  '廿二',
  '廿三',
  '廿四',
  '廿五',
  '廿六',
  '廿七',
  '廿八',
  '廿九',
  '三十',
] as const;

export function formatLunarDateText(
  lunarYear: number,
  lunarMonth: number,
  lunarDay: number,
  lunarIsLeap = false,
  includeYear = true
): string {
  const mName = `${lunarIsLeap ? '闰' : ''}${LUNAR_MONTH_LABELS[(lunarMonth - 1) % 12] || '正月'}`;
  const dName = LUNAR_DAY_LABELS[(lunarDay - 1) % 30] || '初一';
  return includeYear ? `${lunarYear}年${mName}${dName}` : `${mName}${dName}`;
}

export interface CountdownComputation {
  item: CountdownItem;
  originSolarYmd: string;
  effectiveSolarYmd: string;
  effectiveLunarLabel: string;
  originLunarLabel: string;
  diffDays: number; // 0 = today, >0 = days remaining, <0 = days elapsed (negative)
  isToday: boolean;
  isPast: boolean;
  isFuture: boolean;
  progressPct: number; // 0..100
  naturalSpanFromOrigin: { years: number; months: number; days: number } | null;
  elapsedOriginDays: number; // >=0 when origin <= today
  nextHundredMilestone: { targetDay: number; daysRemaining: number } | null;
  nextThousandMilestone: { targetDay: number; daysRemaining: number } | null;
  usedFeb28Fallback: boolean;
  usedLunarDay29Fallback: boolean;
  usedLunarLeapFallback: boolean;
}

export function computeCountdownStatus(
  item: CountdownItem,
  todayYmd: string = getLocalTodayYmd()
): CountdownComputation {
  const normalized = normalizeCountdownItem(item) || item;
  const todayParts = parseYmdParts(todayYmd) || parseYmdParts(getLocalTodayYmd())!;
  const todayEpoch = toUtcEpochDay(todayParts);
  const todayLunar = getLunarInfo(new Date(todayParts.y, todayParts.m - 1, todayParts.d));

  // Origin solar date
  const originSolarYmd =
    normalized.calendarType === 'lunar' &&
    normalized.lunarYear &&
    normalized.lunarMonth &&
    normalized.lunarDay
      ? getSolarYmdFromLunar(
          normalized.lunarYear,
          normalized.lunarMonth,
          normalized.lunarDay,
          Boolean(normalized.lunarIsLeap)
        )
      : normalizeCountdownOriginYmd(normalized.targetDate, todayYmd);

  const originParts = parseYmdParts(originSolarYmd) || todayParts;
  const originLunarInfo = getLunarInfo(new Date(originParts.y, originParts.m - 1, originParts.d));
  const originLunarLabel =
    normalized.calendarType === 'lunar' &&
    normalized.lunarYear &&
    normalized.lunarMonth &&
    normalized.lunarDay
      ? formatLunarDateText(
          normalized.lunarYear,
          normalized.lunarMonth,
          normalized.lunarDay,
          Boolean(normalized.lunarIsLeap),
          true
        )
      : `${originLunarInfo.lunarYear}年${originLunarInfo.lunarMonthName}${originLunarInfo.lunarDayName}`;

  let effectiveSolarYmd = originSolarYmd;
  let effectiveLunarLabel = `${originLunarInfo.lunarMonthName}${originLunarInfo.lunarDayName}`;
  let cyclePrevSolarYmd: string | null = null;
  let usedFeb28Fallback = false;
  let usedLunarDay29Fallback = false;
  let usedLunarLeapFallback = false;

  if (normalized.repeatMode === 'yearly') {
    if (normalized.calendarType === 'lunar') {
      const originLY = normalized.lunarYear || originLunarInfo.lunarYear;
      const originLM = normalized.lunarMonth || originLunarInfo.lunarMonth;
      const originLD = normalized.lunarDay || originLunarInfo.lunarDay;
      const originLeap = Boolean(
        normalized.lunarYear ? normalized.lunarIsLeap : originLunarInfo.isLeap
      );

      let candYear = Math.max(todayLunar.lunarYear, originLY);
      let chosen = resolveLunarBirthdayInYear(candYear, originLM, originLD, originLeap);
      let guard = 0;
      while (chosen.epochDay < todayEpoch && candYear < MAX_CALC_YEAR && guard < 4) {
        candYear += 1;
        guard += 1;
        chosen = resolveLunarBirthdayInYear(candYear, originLM, originLD, originLeap);
      }

      effectiveSolarYmd = formatYmdParts(chosen.solarParts);
      effectiveLunarLabel = chosen.lunarLabel;
      usedLunarDay29Fallback = chosen.usedDay29Fallback;
      usedLunarLeapFallback = chosen.usedLeapFallback;

      const prevYear = Math.max(MIN_CALC_YEAR, candYear - 1);
      const prevRes = resolveLunarBirthdayInYear(prevYear, originLM, originLD, originLeap);
      cyclePrevSolarYmd = formatYmdParts(prevRes.solarParts);
    } else {
      const isFeb29 = originParts.m === 2 && originParts.d === 29;
      let candYear = Math.max(todayParts.y, originParts.y);
      let candParts = clampYmdParts(candYear, originParts.m, originParts.d);
      if (toUtcEpochDay(candParts) < todayEpoch && candYear < MAX_CALC_YEAR) {
        candYear += 1;
        candParts = clampYmdParts(candYear, originParts.m, originParts.d);
      }
      effectiveSolarYmd = formatYmdParts(candParts);
      usedFeb28Fallback = isFeb29 && candParts.d === 28;
      const effLunar = getLunarInfo(new Date(candParts.y, candParts.m - 1, candParts.d));
      effectiveLunarLabel = `${effLunar.lunarMonthName}${effLunar.lunarDayName}`;

      const prevParts = clampYmdParts(Math.max(MIN_CALC_YEAR, candYear - 1), originParts.m, originParts.d);
      cyclePrevSolarYmd = formatYmdParts(prevParts);
    }
  } else if (normalized.repeatMode === 'monthly') {
    let candYear = todayParts.y;
    let candMonth = todayParts.m;
    let candParts = clampYmdParts(candYear, candMonth, originParts.d);
    const originEpoch = toUtcEpochDay(originParts);
    let safety = 0;
    while (
      (toUtcEpochDay(candParts) < todayEpoch || toUtcEpochDay(candParts) < originEpoch) &&
      safety < 2400
    ) {
      safety += 1;
      candMonth += 1;
      if (candMonth > 12) {
        candMonth = 1;
        candYear += 1;
      }
      if (candYear > MAX_CALC_YEAR) break;
      candParts = clampYmdParts(candYear, candMonth, originParts.d);
    }
    effectiveSolarYmd = formatYmdParts(candParts);
    const effLunar = getLunarInfo(new Date(candParts.y, candParts.m - 1, candParts.d));
    effectiveLunarLabel = `${effLunar.lunarMonthName}${effLunar.lunarDayName}`;

    let prevYear = candParts.y;
    let prevMonth = candParts.m - 1;
    if (prevMonth < 1) {
      prevMonth = 12;
      prevYear = Math.max(MIN_CALC_YEAR, prevYear - 1);
    }
    cyclePrevSolarYmd = formatYmdParts(clampYmdParts(prevYear, prevMonth, originParts.d));
  }

  const diffDays = diffUtcDaysYmd(todayYmd, effectiveSolarYmd);
  const isToday = diffDays === 0;
  const isPast = diffDays < 0;
  const isFuture = diffDays > 0;

  // Progress bar percentage with zero-denominator guard
  let progressPct = 100;
  if (isToday) {
    progressPct = 100;
  } else if (isPast) {
    progressPct = 100;
  } else if (normalized.repeatMode !== 'none' && cyclePrevSolarYmd) {
    const totalSpan = Math.max(1, diffUtcDaysYmd(cyclePrevSolarYmd, effectiveSolarYmd));
    const elapsed = Math.max(0, diffUtcDaysYmd(cyclePrevSolarYmd, todayYmd));
    progressPct = Math.min(99, Math.max(2, Math.round((elapsed / totalSpan) * 100)));
  } else {
    const createdYmd = localYmdFromTimestamp(normalized.createdAt);
    const totalSpan = Math.max(1, diffUtcDaysYmd(createdYmd, effectiveSolarYmd));
    const elapsed = Math.max(0, diffUtcDaysYmd(createdYmd, todayYmd));
    progressPct = Math.min(99, Math.max(2, Math.round((elapsed / totalSpan) * 100)));
  }

  // Natural calendar decomposition & milestones when origin date is in the past (or today)
  const originToToday = diffUtcDaysYmd(originSolarYmd, todayYmd);
  const elapsedOriginDays = Math.max(0, originToToday);
  const naturalSpanFromOrigin =
    originToToday > 0 ? decomposeNaturalCalendarSpan(originParts, todayParts) : null;

  let nextHundredMilestone: { targetDay: number; daysRemaining: number } | null = null;
  let nextThousandMilestone: { targetDay: number; daysRemaining: number } | null = null;
  if (originToToday >= 0) {
    const next100Target = (Math.floor(elapsedOriginDays / 100) + 1) * 100;
    nextHundredMilestone = {
      targetDay: next100Target,
      daysRemaining: Math.max(1, next100Target - elapsedOriginDays),
    };
    const next1000Target = (Math.floor(elapsedOriginDays / 1000) + 1) * 1000;
    nextThousandMilestone = {
      targetDay: next1000Target,
      daysRemaining: Math.max(1, next1000Target - elapsedOriginDays),
    };
  }

  return {
    item: normalized,
    originSolarYmd,
    effectiveSolarYmd,
    effectiveLunarLabel,
    originLunarLabel,
    diffDays,
    isToday,
    isPast,
    isFuture,
    progressPct,
    naturalSpanFromOrigin,
    elapsedOriginDays,
    nextHundredMilestone,
    nextThousandMilestone,
    usedFeb28Fallback,
    usedLunarDay29Fallback,
    usedLunarLeapFallback,
  };
}

function normalizeCountdownOriginYmd(targetDate: string, fallbackYmd: string): string {
  const parsed = parseYmdParts(targetDate);
  if (parsed) return formatYmdParts(parsed);
  return fallbackYmd;
}

/**
 * Dynamically determines whether a synced CountdownItem falls on a given calendar grid date.
 * Honors `repeatMode === 'yearly'` with both solar (Feb 29 -> Feb 28) and lunar
 * (腊月三十 -> 腊月二十九, leap month -> regular month fallback) boundary rules.
 */
export function doesCountdownMatchDate(
  item: CountdownItem,
  cellDate: Date,
  cellYmd: string,
  precomputedLunar?: LunarInfo | null
): boolean {
  if (!item.syncToCalendar) return false;
  const originSolarYmd =
    item.calendarType === 'lunar' && item.lunarYear && item.lunarMonth && item.lunarDay
      ? getSolarYmdFromLunar(
          item.lunarYear,
          item.lunarMonth,
          item.lunarDay,
          Boolean(item.lunarIsLeap)
        )
      : item.targetDate;

  if (item.repeatMode === 'none') {
    return originSolarYmd === cellYmd;
  }

  const cellY = cellDate.getFullYear();
  const cellM = cellDate.getMonth() + 1;
  const cellD = cellDate.getDate();

  if (item.repeatMode === 'yearly') {
    if (item.calendarType === 'lunar') {
      const lunar = precomputedLunar || getLunarInfo(cellDate);
      const originParts = parseYmdParts(originSolarYmd);
      const originLunar =
        item.lunarYear && item.lunarMonth && item.lunarDay
          ? {
              year: item.lunarYear,
              month: item.lunarMonth,
              day: item.lunarDay,
              isLeap: Boolean(item.lunarIsLeap),
            }
          : originParts
          ? (() => {
              const inf = getLunarInfo(
                new Date(originParts.y, originParts.m - 1, originParts.d)
              );
              return {
                year: inf.lunarYear,
                month: inf.lunarMonth,
                day: inf.lunarDay,
                isLeap: inf.isLeap,
              };
            })()
          : null;
      if (!originLunar) return false;
      if (lunar.lunarYear < originLunar.year) return false;

      const yearLeapMonth = getLunarLeapMonth(lunar.lunarYear);
      const expectLeap = Boolean(originLunar.isLeap && yearLeapMonth === originLunar.month);
      if (lunar.lunarMonth !== originLunar.month || lunar.isLeap !== expectLeap) {
        return false;
      }
      const monthLen = getLunarMonthLength(lunar.lunarYear, originLunar.month, expectLeap) || 29;
      const expectedDay = Math.min(originLunar.day, monthLen);
      return lunar.lunarDay === expectedDay;
    }

    // Solar yearly (Feb 29 -> Feb 28 fallback in non-leap years)
    const originParts = parseYmdParts(originSolarYmd);
    if (!originParts) return false;
    if (cellY < originParts.y) return false;
    if (cellM !== originParts.m) return false;
    const expectedDay = Math.min(originParts.d, daysInGregorianMonth(cellY, originParts.m));
    return cellD === expectedDay;
  }

  // Monthly repeat fallback
  if (cellYmd < originSolarYmd) return false;
  const originParts = parseYmdParts(originSolarYmd);
  if (!originParts) return false;
  const expectedDay = Math.min(originParts.d, daysInGregorianMonth(cellY, cellM));
  return cellD === expectedDay;
}

export function getCountdownsForCalendarDate(
  countdowns: CountdownItem[],
  cellDate: Date,
  cellYmd: string,
  precomputedLunar?: LunarInfo | null
): CountdownItem[] {
  if (!Array.isArray(countdowns) || countdowns.length === 0) return [];
  const synced = countdowns.filter((c) => Boolean(c?.syncToCalendar));
  if (synced.length === 0) return [];
  let cachedLunar = precomputedLunar || null;
  const matched: CountdownItem[] = [];
  for (const item of synced) {
    if (item.calendarType === 'lunar' && !cachedLunar) {
      cachedLunar = getLunarInfo(cellDate);
    }
    if (doesCountdownMatchDate(item, cellDate, cellYmd, cachedLunar)) {
      matched.push(item);
    }
  }
  return matched;
}
