import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  Calendar,
  CalendarCheck2,
  Cake,
  Check,
  ChevronRight,
  Clock,
  GraduationCap,
  Heart,
  Pencil,
  Pin,
  PinOff,
  Plane,
  Plus,
  Repeat,
  Search,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import {
  CountdownCalendarType,
  CountdownCategory,
  CountdownItem,
  CountdownRepeatMode,
  MorandiColorId,
} from '../types/countdown';
import { AppSettings, CalendarEvent } from '../types/calendar';
import { getExtraLabels, isRtlLanguage } from '../utils/i18n';
import { useSearchHistory } from '../utils/searchHistory';
import { SearchHistoryBar } from './SearchHistoryBar';
import {
  MORANDI_THEMES,
  CountdownComputation,
  computeCountdownStatus,
  defaultMorandiForCategory,
  formatLunarDateText,
  getLunarCoordsFromSolarYmd,
  getMorandiTheme,
  getSolarYmdFromLunar,
} from '../utils/countdownEngine';
import {
  MAX_CALC_YEAR,
  MIN_CALC_YEAR,
  daysInGregorianMonth,
  formatYmdParts,
  getLocalTodayYmd,
  parseYmdParts,
} from '../utils/dateCalcEngine';
import { getLunarLeapMonth, getLunarMonthLength } from '../utils/lunarCalendar';
import {
  blurActiveElement,
  useBodyScrollLock,
  usePortalThemeSync,
  useSheetSwipeDownClose,
} from '../utils/portalLayer';
import { BACK_PRIORITY, useSystemBackLayer } from '../utils/systemBack';
import { CircleCloseButton } from './IosNavChrome';

interface CountdownViewProps {
  countdowns: CountdownItem[];
  onUpdateCountdowns: (items: CountdownItem[]) => void;
  onAddToCalendar?: (event: CalendarEvent) => void;
  settings: AppSettings;
  onClose?: () => void;
}

type CategoryFilter = CountdownCategory | 'all';
type SortMode = 'soonest' | 'newest';

interface ColdStartTemplate {
  key: string;
  label: string;
  title: string;
  calendarType: CountdownCalendarType;
  repeatMode: CountdownRepeatMode;
  category: CountdownCategory;
  themeColor: MorandiColorId;
  syncToCalendar: boolean;
  lunarYear?: number;
  lunarMonth?: number;
  lunarDay?: number;
  solarDate?: string;
}

const LUNAR_MONTH_NAMES = [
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

const LUNAR_DAY_NAMES = [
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

const YEAR_OPTIONS = Array.from(
  { length: MAX_CALC_YEAR - MIN_CALC_YEAR + 1 },
  (_, i) => MIN_CALC_YEAR + i
);

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

function getCategoryIcon(category: CountdownCategory, className = 'w-4 h-4') {
  switch (category) {
    case 'anniversary':
      return <Heart className={className} />;
    case 'birthday':
      return <Cake className={className} />;
    case 'exam':
      return <GraduationCap className={className} />;
    case 'holiday':
      return <Plane className={className} />;
    case 'life':
    default:
      return <Sparkles className={className} />;
  }
}

function getCategoryLabel(category: CountdownCategory): string {
  switch (category) {
    case 'anniversary':
      return '纪念日';
    case 'birthday':
      return '生日';
    case 'exam':
      return '考试';
    case 'holiday':
      return '节日';
    case 'life':
    default:
      return '生活';
  }
}

function getRepeatLabel(mode: CountdownRepeatMode): string {
  if (mode === 'yearly') return '每年循环';
  if (mode === 'monthly') return '每月循环';
  return '单次';
}

function buildColdStartTemplates(todayYmd: string): ColdStartTemplate[] {
  const todayParts = parseYmdParts(todayYmd) || { y: 2026, m: 6, d: 1 };
  const gaokaoYear =
    todayParts.m > 6 || (todayParts.m === 6 && todayParts.d > 7) ? todayParts.y + 1 : todayParts.y;
  const springSolar = getSolarYmdFromLunar(2027, 1, 1, false);
  const nextPaydayDay = Math.min(15, daysInGregorianMonth(todayParts.y, todayParts.m));
  const paydaySolar = `${todayParts.y}-${pad2(todayParts.m)}-${pad2(nextPaydayDay)}`;

  return [
    {
      key: 'spring-2027',
      label: '2027 春节',
      title: '2027 农历春节',
      calendarType: 'lunar',
      repeatMode: 'yearly',
      category: 'holiday',
      themeColor: 'ochre',
      syncToCalendar: true,
      lunarYear: 2027,
      lunarMonth: 1,
      lunarDay: 1,
      solarDate: springSolar,
    },
    {
      key: 'gaokao',
      label: '高考倒计时',
      title: `${gaokaoYear} 高考`,
      calendarType: 'solar',
      repeatMode: 'none',
      category: 'exam',
      themeColor: 'ocean',
      syncToCalendar: true,
      solarDate: `${gaokaoYear}-06-07`,
    },
    {
      key: 'love-anniv',
      label: '恋爱/结婚纪念日',
      title: '我们的纪念日',
      calendarType: 'solar',
      repeatMode: 'yearly',
      category: 'anniversary',
      themeColor: 'terracotta',
      syncToCalendar: true,
      solarDate: todayYmd,
    },
    {
      key: 'birthday',
      label: '生日提醒',
      title: '重要生日',
      calendarType: 'lunar',
      repeatMode: 'yearly',
      category: 'birthday',
      themeColor: 'mauve',
      syncToCalendar: true,
      lunarYear: todayParts.y,
      lunarMonth: 8,
      lunarDay: 15,
    },
    {
      key: 'payday',
      label: '发薪日',
      title: '每月发薪日',
      calendarType: 'solar',
      repeatMode: 'monthly',
      category: 'life',
      themeColor: 'sage',
      syncToCalendar: false,
      solarDate: paydaySolar,
    },
  ];
}

export const CountdownView: React.FC<CountdownViewProps> = ({
  countdowns,
  onUpdateCountdowns,
  settings,
  onClose,
}) => {
  const ui = getExtraLabels(settings.language);
  const isRtl = isRtlLanguage(settings.language);
  const todayYmd = getLocalTodayYmd();

  const scrollContainerRef = useRef<HTMLDivElement | null>(null);
  const [isHeaderCollapsed, setIsHeaderCollapsed] = useState(false);

  const [filterCat, setFilterCat] = useState<CategoryFilter>('all');
  const [sortMode, setSortMode] = useState<SortMode>('soonest');
  const [searchQuery, setSearchQuery] = useState('');
  const { history: countdownSearchHistory, recordQuery: addSearchHistory, removeQuery: removeSearchHistory, clearHistory: clearSearchHistory } =
    useSearchHistory('countdown');

  // Active Sheets
  const [selectedDetailId, setSelectedDetailId] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  const [isFormOpen, setIsFormOpen] = useState(false);
  const [editingItemId, setEditingItemId] = useState<string | null>(null);

  // Form States
  const [formTitle, setFormTitle] = useState('');
  const [formCalendarType, setFormCalendarType] = useState<CountdownCalendarType>('solar');
  const [formSolarYmd, setFormSolarYmd] = useState<string>(todayYmd);
  const [formLunarYear, setFormLunarYear] = useState<number>(() => getLunarCoordsFromSolarYmd(todayYmd).lunarYear);
  const [formLunarMonth, setFormLunarMonth] = useState<number>(() => getLunarCoordsFromSolarYmd(todayYmd).lunarMonth);
  const [formLunarDay, setFormLunarDay] = useState<number>(() => getLunarCoordsFromSolarYmd(todayYmd).lunarDay);
  const [formLunarIsLeap, setFormLunarIsLeap] = useState<boolean>(false);
  const [formCategory, setFormCategory] = useState<CountdownCategory>('anniversary');
  const [formRepeatMode, setFormRepeatMode] = useState<CountdownRepeatMode>('yearly');
  const [formThemeColor, setFormThemeColor] = useState<MorandiColorId>('terracotta');
  const [formPinned, setFormPinned] = useState<boolean>(false);
  const [formSyncToCalendar, setFormSyncToCalendar] = useState<boolean>(true);
  const [formNotes, setFormNotes] = useState<string>('');

  const [toastMsg, setToastMsg] = useState<string | null>(null);
  const toastTimerRef = useRef<number | null>(null);

  const showToast = useCallback((msg: string) => {
    setToastMsg(msg);
    if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => {
      setToastMsg(null);
      toastTimerRef.current = null;
    }, 2200);
  }, []);

  useEffect(() => {
    return () => {
      if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    };
  }, []);

  const handleScroll = useCallback((e: React.UIEvent<HTMLDivElement>) => {
    const top = e.currentTarget.scrollTop;
    setIsHeaderCollapsed(top > 40);
  }, []);

  const closeDetailSheet = useCallback(() => {
    blurActiveElement();
    setConfirmDeleteId(null);
    setSelectedDetailId(null);
  }, []);

  const closeFormSheet = useCallback(() => {
    blurActiveElement();
    setIsFormOpen(false);
    setEditingItemId(null);
  }, []);

  // Compute all countdown statuses with dual-calendar UTC engine
  const computedAll = useMemo<CountdownComputation[]>(() => {
    return countdowns.map((item) => computeCountdownStatus(item, todayYmd));
  }, [countdowns, todayYmd]);

  const computedMap = useMemo(() => {
    const map = new Map<string, CountdownComputation>();
    computedAll.forEach((c) => map.set(c.item.id, c));
    return map;
  }, [computedAll]);

  const detailComputed = selectedDetailId ? computedMap.get(selectedDetailId) || null : null;
  const isDetailOpen = Boolean(detailComputed);
  const hasAnySheetOpen = isDetailOpen || isFormOpen;

  // Main page closes via parent ToolsView if no sheet is open
  useSystemBackLayer(
    Boolean(onClose) && !hasAnySheetOpen,
    () => {
      onClose?.();
    },
    BACK_PRIORITY.MODAL + 10
  );

  // Detail & Form Sheet Portal Infra
  const detailTheme = usePortalThemeSync(isDetailOpen);
  const formTheme = usePortalThemeSync(isFormOpen);
  useBodyScrollLock(isDetailOpen || isFormOpen);

  useSystemBackLayer(isDetailOpen && !isFormOpen, closeDetailSheet, BACK_PRIORITY.MODAL + 25);
  useSystemBackLayer(isFormOpen, closeFormSheet, BACK_PRIORITY.MODAL + 35);

  const detailSwipe = useSheetSwipeDownClose(isDetailOpen && !isFormOpen, closeDetailSheet);
  const formSwipe = useSheetSwipeDownClose(isFormOpen, closeFormSheet);

  // Filtered & sorted collections
  const filteredList = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return computedAll.filter((entry) => {
      if (filterCat !== 'all' && entry.item.category !== filterCat) return false;
      if (!q) return true;
      return (
        entry.item.title.toLowerCase().includes(q) ||
        (entry.item.notes || '').toLowerCase().includes(q) ||
        entry.effectiveSolarYmd.includes(q) ||
        entry.effectiveLunarLabel.toLowerCase().includes(q)
      );
    });
  }, [computedAll, filterCat, searchQuery]);

  // Hero Spotlight: Pinned item first, else closest upcoming, else latest past
  const heroItem = useMemo<CountdownComputation | null>(() => {
    if (computedAll.length === 0) return null;
    const pinned = computedAll.find((c) => c.item.isPinned);
    if (pinned) return pinned;
    const upcoming = computedAll
      .filter((c) => c.diffDays >= 0)
      .sort((a, b) => a.diffDays - b.diffDays);
    if (upcoming.length > 0) return upcoming[0];
    return [...computedAll].sort((a, b) => b.diffDays - a.diffDays)[0];
  }, [computedAll]);

  const upcomingRows = useMemo(() => {
    const rows = filteredList.filter((c) => c.diffDays >= 0);
    return rows.sort((a, b) => {
      if (sortMode === 'newest') return (b.item.createdAt || 0) - (a.item.createdAt || 0);
      if (a.item.isPinned !== b.item.isPinned) return a.item.isPinned ? -1 : 1;
      return a.diffDays - b.diffDays;
    });
  }, [filteredList, sortMode]);

  const pastRows = useMemo(() => {
    const rows = filteredList.filter((c) => c.diffDays < 0);
    return rows.sort((a, b) => {
      if (sortMode === 'newest') return (b.item.createdAt || 0) - (a.item.createdAt || 0);
      return b.diffDays - a.diffDays; // most recent past first (-10 before -500)
    });
  }, [filteredList, sortMode]);

  const coldStartTemplates = useMemo(() => buildColdStartTemplates(todayYmd), [todayYmd]);

  const syncedCount = useMemo(
    () => countdowns.filter((c) => c.syncToCalendar).length,
    [countdowns]
  );

  // Open Create Form (optionally from cold-start template)
  const openCreateForm = useCallback(
    (tpl?: ColdStartTemplate) => {
      blurActiveElement();
      setEditingItemId(null);
      if (tpl) {
        setFormTitle(tpl.title);
        setFormCalendarType(tpl.calendarType);
        const solar =
          tpl.calendarType === 'lunar' && tpl.lunarYear && tpl.lunarMonth && tpl.lunarDay
            ? getSolarYmdFromLunar(tpl.lunarYear, tpl.lunarMonth, tpl.lunarDay, false)
            : tpl.solarDate || todayYmd;
        setFormSolarYmd(solar);
        const lc = getLunarCoordsFromSolarYmd(solar);
        setFormLunarYear(tpl.lunarYear || lc.lunarYear);
        setFormLunarMonth(tpl.lunarMonth || lc.lunarMonth);
        setFormLunarDay(tpl.lunarDay || lc.lunarDay);
        setFormLunarIsLeap(false);
        setFormCategory(tpl.category);
        setFormRepeatMode(tpl.repeatMode);
        setFormThemeColor(tpl.themeColor);
        setFormPinned(countdowns.length === 0);
        setFormSyncToCalendar(tpl.syncToCalendar);
        setFormNotes('');
      } else {
        setFormTitle('');
        setFormCalendarType('solar');
        setFormSolarYmd(todayYmd);
        const lc = getLunarCoordsFromSolarYmd(todayYmd);
        setFormLunarYear(lc.lunarYear);
        setFormLunarMonth(lc.lunarMonth);
        setFormLunarDay(lc.lunarDay);
        setFormLunarIsLeap(lc.lunarIsLeap);
        setFormCategory('anniversary');
        setFormRepeatMode('none');
        setFormThemeColor(defaultMorandiForCategory('anniversary'));
        setFormPinned(countdowns.length === 0);
        setFormSyncToCalendar(true);
        setFormNotes('');
      }
      setIsFormOpen(true);
    },
    [countdowns.length, todayYmd]
  );

  const openEditForm = useCallback((item: CountdownItem) => {
    blurActiveElement();
    setEditingItemId(item.id);
    setFormTitle(item.title);
    setFormCalendarType(item.calendarType);
    setFormSolarYmd(item.targetDate);
    if (item.lunarYear && item.lunarMonth && item.lunarDay) {
      setFormLunarYear(item.lunarYear);
      setFormLunarMonth(item.lunarMonth);
      setFormLunarDay(item.lunarDay);
      setFormLunarIsLeap(Boolean(item.lunarIsLeap));
    } else {
      const lc = getLunarCoordsFromSolarYmd(item.targetDate);
      setFormLunarYear(lc.lunarYear);
      setFormLunarMonth(lc.lunarMonth);
      setFormLunarDay(lc.lunarDay);
      setFormLunarIsLeap(lc.lunarIsLeap);
    }
    setFormCategory(item.category);
    setFormRepeatMode(item.repeatMode);
    setFormThemeColor(item.themeColor || defaultMorandiForCategory(item.category));
    setFormPinned(Boolean(item.isPinned));
    setFormSyncToCalendar(Boolean(item.syncToCalendar));
    setFormNotes(item.notes || '');
    setIsFormOpen(true);
  }, []);

  // Dual Calendar Form Date Handlers
  const handleSwitchFormCalendarType = useCallback(
    (nextType: CountdownCalendarType) => {
      if (nextType === formCalendarType) return;
      if (nextType === 'lunar') {
        const lc = getLunarCoordsFromSolarYmd(formSolarYmd);
        setFormLunarYear(lc.lunarYear);
        setFormLunarMonth(lc.lunarMonth);
        setFormLunarDay(lc.lunarDay);
        setFormLunarIsLeap(lc.lunarIsLeap);
      } else {
        const solar = getSolarYmdFromLunar(
          formLunarYear,
          formLunarMonth,
          formLunarDay,
          formLunarIsLeap
        );
        setFormSolarYmd(solar);
      }
      setFormCalendarType(nextType);
    },
    [formCalendarType, formSolarYmd, formLunarYear, formLunarMonth, formLunarDay, formLunarIsLeap]
  );

  const handleSolarDateInputChange = useCallback(
    (rawVal: string) => {
      if (!rawVal) return;
      const parsed = parseYmdParts(rawVal);
      if (!parsed) return;
      const clampedY = Math.max(MIN_CALC_YEAR, Math.min(MAX_CALC_YEAR, parsed.y));
      const clampedM = Math.max(1, Math.min(12, parsed.m));
      const maxD = daysInGregorianMonth(clampedY, clampedM);
      const clampedD = Math.max(1, Math.min(maxD, parsed.d));
      setFormSolarYmd(formatYmdParts({ y: clampedY, m: clampedM, d: clampedD }));
    },
    []
  );

  const leapMonthForFormLunarYear = useMemo(
    () => getLunarLeapMonth(formLunarYear),
    [formLunarYear]
  );

  const lunarMonthSelectOptions = useMemo(() => {
    const opts: Array<{ value: string; month: number; isLeap: boolean; label: string }> = [];
    for (let m = 1; m <= 12; m += 1) {
      opts.push({
        value: `m-${m}-0`,
        month: m,
        isLeap: false,
        label: LUNAR_MONTH_NAMES[m - 1],
      });
      if (leapMonthForFormLunarYear === m) {
        opts.push({
          value: `m-${m}-1`,
          month: m,
          isLeap: true,
          label: `闰${LUNAR_MONTH_NAMES[m - 1]}`,
        });
      }
    }
    return opts;
  }, [leapMonthForFormLunarYear]);

  const maxLunarDayForForm = useMemo(() => {
    const validLeap = Boolean(formLunarIsLeap && leapMonthForFormLunarYear === formLunarMonth);
    return getLunarMonthLength(formLunarYear, formLunarMonth, validLeap) || 29;
  }, [formLunarYear, formLunarMonth, formLunarIsLeap, leapMonthForFormLunarYear]);

  const updateLunarCoords = useCallback(
    (patch: Partial<{ y: number; m: number; d: number; isLeap: boolean }>) => {
      const nextY = Math.max(MIN_CALC_YEAR, Math.min(MAX_CALC_YEAR, patch.y ?? formLunarYear));
      const nextM = Math.max(1, Math.min(12, patch.m ?? formLunarMonth));
      const nextLeapM = getLunarLeapMonth(nextY);
      const nextIsLeap = Boolean((patch.isLeap ?? formLunarIsLeap) && nextLeapM === nextM);
      const maxD = getLunarMonthLength(nextY, nextM, nextIsLeap) || 29;
      const nextD = Math.max(1, Math.min(maxD, patch.d ?? formLunarDay));
      setFormLunarYear(nextY);
      setFormLunarMonth(nextM);
      setFormLunarIsLeap(nextIsLeap);
      setFormLunarDay(nextD);
    },
    [formLunarYear, formLunarMonth, formLunarIsLeap, formLunarDay]
  );

  const formLiveSolarPreview = useMemo(() => {
    if (formCalendarType === 'solar') return formSolarYmd;
    return getSolarYmdFromLunar(formLunarYear, formLunarMonth, formLunarDay, formLunarIsLeap);
  }, [formCalendarType, formSolarYmd, formLunarYear, formLunarMonth, formLunarDay, formLunarIsLeap]);

  const formLiveLunarPreview = useMemo(() => {
    if (formCalendarType === 'lunar') {
      return formatLunarDateText(
        formLunarYear,
        formLunarMonth,
        formLunarDay,
        formLunarIsLeap && leapMonthForFormLunarYear === formLunarMonth,
        true
      );
    }
    const lc = getLunarCoordsFromSolarYmd(formSolarYmd);
    return `${lc.lunarYear}年${lc.lunarLabel}`;
  }, [
    formCalendarType,
    formLunarYear,
    formLunarMonth,
    formLunarDay,
    formLunarIsLeap,
    leapMonthForFormLunarYear,
    formSolarYmd,
  ]);

  // Save Form
  const handleSaveForm = useCallback(
    (e: React.FormEvent) => {
      e.preventDefault();
      const trimmedTitle = formTitle.trim();
      if (!trimmedTitle) {
        showToast('请输入纪念日标题');
        return;
      }

      const nowTs = Date.now();
      const finalTargetDate =
        formCalendarType === 'lunar'
          ? getSolarYmdFromLunar(formLunarYear, formLunarMonth, formLunarDay, formLunarIsLeap)
          : formSolarYmd;

      const existing = editingItemId
        ? countdowns.find((c) => c.id === editingItemId)
        : undefined;

      const itemToSave: CountdownItem = {
        id: existing ? existing.id : `cd-${nowTs}-${Math.random().toString(36).slice(2, 6)}`,
        title: trimmedTitle,
        targetDate: finalTargetDate,
        calendarType: formCalendarType,
        lunarYear: formCalendarType === 'lunar' ? formLunarYear : undefined,
        lunarMonth: formCalendarType === 'lunar' ? formLunarMonth : undefined,
        lunarDay: formCalendarType === 'lunar' ? formLunarDay : undefined,
        lunarIsLeap:
          formCalendarType === 'lunar'
            ? Boolean(formLunarIsLeap && getLunarLeapMonth(formLunarYear) === formLunarMonth)
            : undefined,
        category: formCategory,
        isPinned: formPinned,
        themeColor: formThemeColor,
        syncToCalendar: formSyncToCalendar,
        notes: formNotes.trim() || undefined,
        repeatMode: formRepeatMode,
        createdAt: existing ? existing.createdAt : nowTs,
        updatedAt: nowTs,
      };

      // Single hero spotlight pin invariant: pinning one unpins any others
      let nextList: CountdownItem[];
      if (existing) {
        nextList = countdowns.map((c) => {
          if (c.id === existing.id) return itemToSave;
          if (formPinned && c.isPinned) return { ...c, isPinned: false, updatedAt: nowTs };
          return c;
        });
      } else {
        const cleaned = formPinned
          ? countdowns.map((c) => (c.isPinned ? { ...c, isPinned: false, updatedAt: nowTs } : c))
          : countdowns;
        nextList = [itemToSave, ...cleaned];
      }

      onUpdateCountdowns(nextList);
      closeFormSheet();
      showToast(existing ? '已更新纪念日' : '已添加纪念日');
    },
    [
      formTitle,
      formCalendarType,
      formLunarYear,
      formLunarMonth,
      formLunarDay,
      formLunarIsLeap,
      formSolarYmd,
      editingItemId,
      countdowns,
      formCategory,
      formPinned,
      formThemeColor,
      formSyncToCalendar,
      formNotes,
      formRepeatMode,
      onUpdateCountdowns,
      closeFormSheet,
      showToast,
    ]
  );

  // Actions inside Detail Sheet
  const handleTogglePin = useCallback(
    (id: string) => {
      const nowTs = Date.now();
      const target = countdowns.find((c) => c.id === id);
      if (!target) return;
      const nextPin = !target.isPinned;
      const nextList = countdowns.map((c) => {
        if (c.id === id) return { ...c, isPinned: nextPin, updatedAt: nowTs };
        if (nextPin && c.isPinned) return { ...c, isPinned: false, updatedAt: nowTs };
        return c;
      });
      onUpdateCountdowns(nextList);
      showToast(nextPin ? '已设为首页置顶焦点' : '已取消置顶');
    },
    [countdowns, onUpdateCountdowns, showToast]
  );

  const handleToggleSyncToCalendar = useCallback(
    (id: string) => {
      const nowTs = Date.now();
      const target = countdowns.find((c) => c.id === id);
      if (!target) return;
      const nextSync = !target.syncToCalendar;
      const nextList = countdowns.map((c) =>
        c.id === id ? { ...c, syncToCalendar: nextSync, updatedAt: nowTs } : c
      );
      onUpdateCountdowns(nextList);
      showToast(nextSync ? '已开启主日历纪念日徽章同步' : '已关闭主日历同步');
    },
    [countdowns, onUpdateCountdowns, showToast]
  );

  const handleDelete = useCallback(
    (id: string) => {
      onUpdateCountdowns(countdowns.filter((c) => c.id !== id));
      closeDetailSheet();
      showToast('已删除，可在底部横幅撤销');
    },
    [countdowns, onUpdateCountdowns, closeDetailSheet, showToast]
  );

  const renderInsetGroup = (groupTitle: string, rows: CountdownComputation[], isPastGroup: boolean) => {
    if (rows.length === 0) return null;
    return (
      <section className="space-y-1.5">
        <div className="flex items-center justify-between px-4">
          <h3 className="text-[13px] font-semibold text-neutral-500 dark:text-neutral-400 tracking-tight">
            {groupTitle}
          </h3>
          <span className="text-[12px] font-medium tabular-nums text-neutral-400 dark:text-neutral-500">
            {rows.length}
          </span>
        </div>

        <div className="rounded-2xl bg-white dark:bg-[#1C1C1E] [.amoled-mode_&]:bg-[#0E0E10] border border-black/[0.06] dark:border-white/[0.08] shadow-[0_1px_3px_rgba(0,0,0,0.03)] overflow-hidden ios-list-cv">
          {rows.map((comp, idx) => {
            const { item } = comp;
            const theme = getMorandiTheme(item.themeColor);
            const absDays = Math.abs(comp.diffDays);

            return (
              <div key={item.id}>
                {idx > 0 && (
                  <div className="ms-[62px] border-t border-black/[0.08] dark:border-white/[0.1]" />
                )}
                <button
                  type="button"
                  onClick={() => {
                    setConfirmDeleteId(null);
                    setSelectedDetailId(item.id);
                  }}
                  className="w-full flex items-center gap-3 px-4 py-3 text-start transition-colors hover:bg-black/[0.025] dark:hover:bg-white/[0.04] active:bg-black/[0.05] dark:active:bg-white/[0.08] cursor-pointer"
                >
                  <span
                    className={`w-[38px] h-[38px] rounded-[11px] flex items-center justify-center shrink-0 ${theme.iconBgClass} ${theme.iconTextClass}`}
                  >
                    {getCategoryIcon(item.category, 'w-[18px] h-[18px]')}
                  </span>

                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-1.5 min-w-0">
                      <span className="text-[15px] font-semibold text-neutral-950 dark:text-white truncate">
                        {item.title}
                      </span>
                      {item.isPinned && (
                        <Pin className={`w-3 h-3 shrink-0 ${theme.accentTextClass}`} />
                      )}
                      {item.syncToCalendar && (
                        <CalendarCheck2 className="w-3 h-3 shrink-0 text-neutral-400 dark:text-neutral-500" />
                      )}
                    </div>

                    <div className="text-[12px] text-neutral-500 dark:text-neutral-400 truncate mt-0.5 tabular-nums">
                      <span>{comp.effectiveSolarYmd}</span>
                      <span> · {item.calendarType === 'lunar' ? `农历${comp.effectiveLunarLabel}` : comp.effectiveLunarLabel}</span>
                      {item.repeatMode !== 'none' && <span> · {getRepeatLabel(item.repeatMode)}</span>}
                      {isPastGroup && comp.naturalSpanFromOrigin && (
                        <span>
                          {' '}
                          · {comp.naturalSpanFromOrigin.years > 0 ? `${comp.naturalSpanFromOrigin.years}年 ` : ''}
                          {comp.naturalSpanFromOrigin.months > 0 ? `${comp.naturalSpanFromOrigin.months}个月 ` : ''}
                          {comp.naturalSpanFromOrigin.days}天
                        </span>
                      )}
                    </div>
                  </div>

                  <div className="flex items-center gap-1.5 shrink-0">
                    <div className="text-end tabular-nums">
                      {comp.isToday ? (
                        <span className={`text-[15px] font-bold ${theme.accentTextClass}`}>
                          就在今天
                        </span>
                      ) : (
                        <div className="flex items-baseline justify-end gap-1">
                          <span className="text-[11px] font-medium text-neutral-400 dark:text-neutral-500">
                            {comp.isFuture ? '还有' : '已过'}
                          </span>
                          <span
                            className={`text-[18px] font-bold tracking-tight ${
                              comp.isFuture ? theme.accentTextClass : 'text-neutral-700 dark:text-neutral-200'
                            }`}
                          >
                            {absDays.toLocaleString()}
                          </span>
                          <span className="text-[11px] font-medium text-neutral-400 dark:text-neutral-500">
                            天
                          </span>
                        </div>
                      )}
                    </div>
                    <ChevronRight className="w-4 h-4 text-neutral-300 dark:text-neutral-600 shrink-0 rtl:rotate-180" />
                  </div>
                </button>
              </div>
            );
          })}
        </div>
      </section>
    );
  };

  return (
    <div
      dir={isRtl ? 'rtl' : 'ltr'}
      className="relative flex-1 flex flex-col h-full min-h-0 bg-[#F2F2F7] dark:bg-black [.amoled-mode_&]:bg-black text-neutral-950 dark:text-white select-none overflow-hidden"
    >
      {/* Inline Toast Feedback */}
      {toastMsg && (
        <div className="fixed top-[max(1rem,var(--safe-top,env(safe-area-inset-top)))] left-1/2 -translate-x-1/2 z-[75] px-4 py-2 rounded-full bg-white/88 dark:bg-[#2C2C2E]/88 text-neutral-900 dark:text-[#F5F5F7] shadow-[0_10px_30px_rgba(0,0,0,0.12),inset_0_1px_0_rgba(255,255,255,0.75)] dark:shadow-[0_12px_36px_rgba(0,0,0,0.5),inset_0_1px_0_rgba(255,255,255,0.16)] backdrop-blur-2xl backdrop-saturate-[180%] border border-black/[0.08] dark:border-white/[0.14] text-xs font-semibold animate-fade-in pointer-events-none">
          {toastMsg}
        </div>
      )}

      {/* iOS Collapsing Sticky Top Nav Bar */}
      <header
        className={`sticky top-0 z-20 shrink-0 transition-all duration-200 ${
          isHeaderCollapsed
            ? 'bg-[#F2F2F7]/85 dark:bg-black/80 [.amoled-mode_&]:bg-black/85 backdrop-blur-2xl backdrop-saturate-180 border-b border-black/[0.06] dark:border-white/[0.08]'
            : 'bg-transparent border-b border-transparent'
        }`}
      >
        <div className="max-w-5xl mx-auto px-4 sm:px-6 h-12 flex items-center justify-between gap-2 relative">
          <div className="w-9 shrink-0" />

          {/* Collapsed Center Title */}
          <span
            className={`absolute left-1/2 -translate-x-1/2 text-[16px] font-semibold tracking-tight text-neutral-950 dark:text-white transition-all duration-200 pointer-events-none whitespace-nowrap ${
              isHeaderCollapsed ? 'opacity-100 translate-y-0' : 'opacity-0 translate-y-1'
            }`}
          >
            {ui.toolTabCountdown || '倒数纪念日'}
          </span>

          {/* Top-Right Minimal Close */}
          <div className="flex items-center gap-2 shrink-0 z-10">
            {onClose && (
              <CircleCloseButton
                onClick={onClose}
                ariaLabel="关闭"
                dataBack={!hasAnySheetOpen}
              />
            )}
          </div>
        </div>
      </header>

      {/* Main Scroll View */}
      <div
        ref={scrollContainerRef}
        onScroll={handleScroll}
        className="flex-1 min-h-0 overflow-y-auto overscroll-contain"
      >
        <div className="max-w-5xl mx-auto px-4 sm:px-6 pb-[max(6rem,calc(env(safe-area-inset-bottom)+5rem))] space-y-4">
          {/* iOS Large Title + Summary */}
          <div
            className={`transition-all duration-200 origin-left ${
              isHeaderCollapsed ? 'opacity-25 scale-[0.97]' : 'opacity-100 scale-100'
            }`}
          >
            <div className="flex items-baseline justify-between gap-3">
              <h1 className="text-[30px] sm:text-[34px] font-bold tracking-tight leading-tight text-neutral-950 dark:text-white">
                {ui.toolTabCountdown || '倒数纪念日'}
              </h1>
              {countdowns.length > 0 && (
                <span className="text-[12px] font-medium text-neutral-500 dark:text-neutral-400 tabular-nums shrink-0">
                  共 {countdowns.length} 项 · 日历同步 {syncedCount} 项
                </span>
              )}
            </div>
          </div>

          {/* Search Capsule + History */}
          {countdowns.length > 0 && (
            <div className="space-y-2">
              <div className="flex items-center gap-2">
                <div className="relative flex-1 min-w-0">
                  <Search className="w-4 h-4 text-neutral-400 absolute start-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="text"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    onBlur={() => {
                      if (searchQuery.trim()) addSearchHistory(searchQuery.trim());
                    }}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' && searchQuery.trim()) {
                        addSearchHistory(searchQuery.trim());
                      }
                    }}
                    placeholder="搜索纪念日、农历日期或备注"
                    className="w-full ps-9 pe-8 py-2 rounded-2xl bg-white dark:bg-[#1C1C1E] border border-black/[0.06] dark:border-white/[0.08] focus:border-[var(--ios-accent)] text-base sm:text-[14px] text-neutral-950 dark:text-white placeholder:text-neutral-400 outline-none transition-colors"
                  />
                  {searchQuery && (
                    <button
                      type="button"
                      onClick={() => setSearchQuery('')}
                      aria-label="清空搜索"
                      className="absolute end-2.5 top-1/2 -translate-y-1/2 text-neutral-400 hover:text-neutral-700 dark:hover:text-neutral-200 cursor-pointer"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>

                <button
                  type="button"
                  onClick={() => setSortMode((prev) => (prev === 'soonest' ? 'newest' : 'soonest'))}
                  className="px-3 py-2 rounded-2xl bg-white dark:bg-[#1C1C1E] border border-black/[0.06] dark:border-white/[0.08] text-[12px] font-semibold text-neutral-700 dark:text-neutral-200 whitespace-nowrap shrink-0 cursor-pointer active:scale-95 transition-transform"
                >
                  {sortMode === 'soonest' ? '按近期' : '按创建'}
                </button>
              </div>

              {countdownSearchHistory.length > 0 && (
                <SearchHistoryBar
                  history={countdownSearchHistory}
                  language={settings.language}
                  onSelectQuery={(q) => setSearchQuery(q)}
                  onRemoveQuery={removeSearchHistory}
                  onClearHistory={clearSearchHistory}
                  compact
                />
              )}

              {/* Single-Row Horizontally Scrollable Filter Strip with Right Fade */}
              <div className="relative">
                <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar mask-fade-x pe-8 py-0.5">
                  {(
                    [
                      { id: 'all', label: '全部' },
                      { id: 'anniversary', label: '纪念日' },
                      { id: 'birthday', label: '生日' },
                      { id: 'exam', label: '考试' },
                      { id: 'holiday', label: '节日' },
                      { id: 'life', label: '生活' },
                    ] as Array<{ id: CategoryFilter; label: string }>
                  ).map((tab) => {
                    const active = filterCat === tab.id;
                    return (
                      <button
                        key={tab.id}
                        type="button"
                        onClick={() => setFilterCat(tab.id)}
                        className={`px-3.5 py-1.5 rounded-full text-[13px] font-semibold whitespace-nowrap shrink-0 transition-all cursor-pointer ${
                          active
                            ? 'bg-[var(--ios-accent)] text-white shadow-[0_2px_8px_var(--ios-accent-ring)]'
                            : 'bg-white/90 dark:bg-[#1C1C1E] text-neutral-600 dark:text-neutral-300 border border-black/[0.06] dark:border-white/[0.08] hover:text-neutral-900 dark:hover:text-white'
                        }`}
                      >
                        {tab.label}
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>
          )}

          {/* Cold-Start Empty State */}
          {countdowns.length === 0 ? (
            <div className="pt-4 space-y-5">
              <div className="rounded-[22px] bg-white dark:bg-[#1C1C1E] [.amoled-mode_&]:bg-[#0E0E10] border border-black/[0.06] dark:border-white/[0.08] p-6 sm:p-8 text-center space-y-4 shadow-[0_6px_24px_rgba(0,0,0,0.04)]">
                <div className="w-14 h-14 mx-auto rounded-2xl bg-[#6B8CAE]/15 dark:bg-[#6B8CAE]/25 text-[#4B6B8D] dark:text-[#9BB8D6] flex items-center justify-center">
                  <Clock className="w-7 h-7" />
                </div>
                <div className="space-y-1.5">
                  <h2 className="text-lg font-bold text-neutral-950 dark:text-white">
                    记录值得期盼与回味的日子
                  </h2>
                  <p className="text-[13px] text-neutral-500 dark:text-neutral-400 max-w-md mx-auto leading-relaxed">
                    支持公历与农历双历法、闰月与闰日自动顺延、自然年月日拆解，并可同步至主日历视图。
                  </p>
                </div>

                <div className="pt-1">
                  <button
                    type="button"
                    onClick={() => openCreateForm()}
                    className="inline-flex items-center gap-1.5 min-h-[44px] px-5 py-2.5 rounded-full bg-[var(--ios-accent)] text-white text-[14px] font-semibold shadow-sm active:scale-95 transition-transform cursor-pointer"
                  >
                    <Plus className="w-4 h-4" />
                    <span>新建倒数纪念日</span>
                  </button>
                </div>
              </div>

              <div className="space-y-2">
                <div className="text-[13px] font-semibold text-neutral-500 dark:text-neutral-400 px-2">
                  一键从常用模板创建
                </div>
                <div className="flex flex-wrap gap-2">
                  {coldStartTemplates.map((tpl) => {
                    const theme = getMorandiTheme(tpl.themeColor);
                    return (
                      <button
                        key={tpl.key}
                        type="button"
                        onClick={() => openCreateForm(tpl)}
                        className="inline-flex items-center gap-2 px-3.5 py-2 rounded-2xl bg-white dark:bg-[#1C1C1E] border border-black/[0.05] dark:border-white/[0.08] text-[13px] font-semibold text-neutral-800 dark:text-neutral-100 hover:border-black/15 dark:hover:border-white/20 active:scale-95 transition-all cursor-pointer shadow-2xs"
                      >
                        <span
                          className={`w-6 h-6 rounded-lg flex items-center justify-center ${theme.iconBgClass} ${theme.iconTextClass}`}
                        >
                          {getCategoryIcon(tpl.category, 'w-3.5 h-3.5')}
                        </span>
                        <span>{tpl.label}</span>
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>
          ) : (
            /* Responsive iPadOS & Landscape Split Layout */
            <div className="grid grid-cols-1 md:grid-cols-12 [@media(orientation:landscape)_and_(min-width:560px)]:grid-cols-12 gap-5 items-start">
              {/* LEFT COLUMN: 22px Hero Lock-Screen Spotlight Widget + Overview */}
              <div className="md:col-span-5 [@media(orientation:landscape)_and_(min-width:560px)]:col-span-5 md:sticky md:top-14 space-y-4">
                {heroItem && (() => {
                  const theme = getMorandiTheme(heroItem.item.themeColor);
                  const absDays = Math.abs(heroItem.diffDays);
                  return (
                    <button
                      type="button"
                      onClick={() => {
                        setConfirmDeleteId(null);
                        setSelectedDetailId(heroItem.item.id);
                      }}
                      className={`w-full text-start rounded-[22px] relative overflow-hidden p-5 border border-white/80 dark:border-white/12 shadow-[0_12px_32px_rgba(0,0,0,0.06)] dark:shadow-[0_14px_36px_rgba(0,0,0,0.45)] bg-gradient-to-br ${theme.heroGradientClass} backdrop-blur-2xl transition-transform active:scale-[0.985] cursor-pointer`}
                    >
                      {/* Top Optical Highlight Border */}
                      <span
                        aria-hidden="true"
                        className="pointer-events-none absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-white/95 dark:via-white/30 to-transparent"
                      />

                      <div className="space-y-4">
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex items-center gap-2 min-w-0">
                            <span
                              className={`w-7 h-7 rounded-xl flex items-center justify-center shrink-0 ${theme.iconBgClass} ${theme.iconTextClass}`}
                            >
                              {getCategoryIcon(heroItem.item.category, 'w-4 h-4')}
                            </span>
                            <span className="text-[12px] font-semibold text-neutral-600 dark:text-neutral-300 truncate">
                              {heroItem.item.isPinned ? '焦点置顶' : '最近焦点'} · {getCategoryLabel(heroItem.item.category)}
                              {heroItem.item.repeatMode !== 'none'
                                ? ` · ${getRepeatLabel(heroItem.item.repeatMode)}`
                                : ''}
                            </span>
                          </div>
                          {heroItem.item.calendarType === 'lunar' && (
                            <span className="text-[11px] font-semibold text-neutral-500 dark:text-neutral-400 shrink-0">
                              农历历法
                            </span>
                          )}
                        </div>

                        <div className="space-y-1">
                          <h2 className="text-[20px] sm:text-[22px] font-bold tracking-tight text-neutral-950 dark:text-white leading-snug truncate">
                            {heroItem.item.title}
                          </h2>
                          <p className="text-[12.5px] font-medium text-neutral-600 dark:text-neutral-300 tabular-nums">
                            {heroItem.effectiveSolarYmd} · 农历{heroItem.effectiveLunarLabel}
                          </p>
                        </div>

                        <div className="pt-1 flex items-baseline justify-between gap-2">
                          {heroItem.isToday ? (
                            <div className={`text-4xl font-black tracking-tight ${theme.accentTextClass}`}>
                              就在今天
                            </div>
                          ) : (
                            <div className="flex items-baseline gap-1.5 tabular-nums">
                              <span className="text-[13px] font-semibold text-neutral-500 dark:text-neutral-400">
                                {heroItem.isFuture ? '还有' : '已经'}
                              </span>
                              <span className="text-[46px] leading-none font-black tracking-tight text-neutral-950 dark:text-white">
                                {absDays.toLocaleString()}
                              </span>
                              <span className="text-[14px] font-semibold text-neutral-600 dark:text-neutral-300">
                                天
                              </span>
                            </div>
                          )}

                          {heroItem.isPast && heroItem.naturalSpanFromOrigin && (
                            <span className="text-[12px] font-semibold text-neutral-500 dark:text-neutral-400 tabular-nums text-end">
                              {heroItem.naturalSpanFromOrigin.years > 0
                                ? `${heroItem.naturalSpanFromOrigin.years}年`
                                : ''}
                              {heroItem.naturalSpanFromOrigin.months > 0
                                ? `${heroItem.naturalSpanFromOrigin.months}个月`
                                : ''}
                              {heroItem.naturalSpanFromOrigin.days}天
                            </span>
                          )}
                        </div>

                        {/* Progress Track */}
                        <div className="space-y-1.5 pt-1">
                          <div className="h-1.5 w-full rounded-full bg-black/[0.08] dark:bg-white/[0.12] overflow-hidden">
                            <div
                              className={`h-full rounded-full transition-all duration-500 ${theme.progressBarClass}`}
                              style={{ width: `${heroItem.progressPct}%` }}
                            />
                          </div>
                          <div className="flex items-center justify-between text-[11px] font-medium text-neutral-500 dark:text-neutral-400 tabular-nums">
                            <span>
                              {heroItem.isPast && heroItem.nextHundredMilestone
                                ? `距离第 ${heroItem.nextHundredMilestone.targetDay} 天还有 ${heroItem.nextHundredMilestone.daysRemaining} 天`
                                : heroItem.isToday
                                ? '里程碑达成时刻'
                                : '周期进度'}
                            </span>
                            <span>{heroItem.progressPct}%</span>
                          </div>
                        </div>
                      </div>
                    </button>
                  );
                })()}

                {/* Tablet / Landscape Quick Overview Card */}
                <div className="hidden md:block [@media(orientation:landscape)_and_(min-width:560px)]:block rounded-2xl bg-white dark:bg-[#1C1C1E] [.amoled-mode_&]:bg-[#0E0E10] border border-black/[0.04] dark:border-white/[0.08] p-4 space-y-3">
                  <div className="flex items-center justify-between text-[13px] font-semibold text-neutral-700 dark:text-neutral-200">
                    <span>日程概览</span>
                    <button
                      type="button"
                      onClick={() => openCreateForm()}
                      className="text-[12px] font-semibold text-[#4E6F91] dark:text-[#8FB0D2] hover:underline cursor-pointer"
                    >
                      + 新建一项
                    </button>
                  </div>
                  <div className="grid grid-cols-3 gap-2 text-center tabular-nums">
                    <div className="py-2 rounded-xl bg-black/[0.03] dark:bg-white/[0.05]">
                      <div className="text-[18px] font-bold text-neutral-950 dark:text-white">
                        {upcomingRows.length}
                      </div>
                      <div className="text-[11px] text-neutral-500 dark:text-neutral-400">即将到来</div>
                    </div>
                    <div className="py-2 rounded-xl bg-black/[0.03] dark:bg-white/[0.05]">
                      <div className="text-[18px] font-bold text-neutral-950 dark:text-white">
                        {pastRows.length}
                      </div>
                      <div className="text-[11px] text-neutral-500 dark:text-neutral-400">时光累计</div>
                    </div>
                    <div className="py-2 rounded-xl bg-black/[0.03] dark:bg-white/[0.05]">
                      <div className="text-[18px] font-bold text-neutral-950 dark:text-white">
                        {syncedCount}
                      </div>
                      <div className="text-[11px] text-neutral-500 dark:text-neutral-400">日历同步</div>
                    </div>
                  </div>
                </div>
              </div>

              {/* RIGHT COLUMN: Inset Grouped Lists */}
              <div className="md:col-span-7 [@media(orientation:landscape)_and_(min-width:560px)]:col-span-7 space-y-5">
                {upcomingRows.length === 0 && pastRows.length === 0 ? (
                  <div className="rounded-2xl bg-white dark:bg-[#1C1C1E] border border-black/[0.04] dark:border-white/[0.08] p-8 text-center space-y-2">
                    <p className="text-[14px] font-semibold text-neutral-700 dark:text-neutral-200">
                      未找到匹配的纪念日
                    </p>
                    <p className="text-[12px] text-neutral-400 dark:text-neutral-500">
                      试试更换筛选条件或清除搜索关键词
                    </p>
                  </div>
                ) : (
                  <>
                    {renderInsetGroup('即将到来（倒数）', upcomingRows, false)}
                    {renderInsetGroup('时光累计（正数）', pastRows, true)}
                  </>
                )}
              </div>
            </div>
          )}
        </div>
      </div>

      {/* ================= PORTAL BOTTOM SHEET 1: DETAIL SHEET ================= */}
      {typeof document !== 'undefined' &&
        isDetailOpen &&
        detailComputed &&
        createPortal(
          <div
            dir={isRtl ? 'rtl' : 'ltr'}
            className={`${detailTheme.isDark ? 'dark' : ''} ${
              detailTheme.isAmoled ? 'amoled-mode' : ''
            } fixed inset-0 z-[60] flex items-end sm:items-center justify-center`}
          >
            {/* Backdrop */}
            <div
              onClick={closeDetailSheet}
              className={`absolute inset-0 bg-black/45 backdrop-blur-sm transition-opacity duration-200 ${
                detailSwipe.isClosing ? 'opacity-0' : 'opacity-100'
              }`}
            />

            {/* Sheet Container */}
            <div
              role="dialog"
              aria-modal="true"
              aria-label={detailComputed.item.title}
              style={detailSwipe.panelStyle}
              className={`relative w-full sm:max-w-lg max-h-[90dvh] flex flex-col rounded-t-[26px] sm:rounded-[26px] bg-[#F2F2F7]/95 dark:bg-[#1C1C1E]/95 [.amoled-mode_&]:bg-[#0D0D0F]/95 backdrop-blur-2xl backdrop-saturate-180 text-neutral-950 dark:text-white shadow-2xl border border-black/[0.06] dark:border-white/[0.12] overflow-hidden will-change-transform ${
                detailSwipe.isClosing ? 'opacity-0 transition-opacity duration-200' : 'animate-modal-sheet'
              }`}
            >
              {/* Grab Handle + Swipeable Header */}
              <div
                {...detailSwipe.handleTouchHandlers}
                className="shrink-0 pt-2.5 pb-2 px-5 flex flex-col items-center border-b border-black/[0.06] dark:border-white/[0.08] touch-none select-none"
              >
                <div className="w-9 h-1 rounded-full bg-black/20 dark:bg-white/25 mb-2.5" />
                <div className="w-full flex items-center justify-between gap-2">
                  <span className="text-[13px] font-semibold text-neutral-500 dark:text-neutral-400">
                    纪念日详情
                  </span>
                  <CircleCloseButton
                    onClick={closeDetailSheet}
                    ariaLabel="关闭"
                    dataBack={isDetailOpen && !isFormOpen}
                  />
                </div>
              </div>

              {/* Scrollable Sheet Body */}
              <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain p-4 sm:p-5 space-y-4">
                {(() => {
                  const { item } = detailComputed;
                  const theme = getMorandiTheme(item.themeColor);
                  const absDays = Math.abs(detailComputed.diffDays);

                  return (
                    <>
                      {/* Hero Summary Banner */}
                      <div
                        className={`rounded-[20px] p-5 bg-gradient-to-br ${theme.heroGradientClass} border border-white/80 dark:border-white/10 space-y-3`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex items-center gap-2">
                            <span
                              className={`w-8 h-8 rounded-xl flex items-center justify-center ${theme.iconBgClass} ${theme.iconTextClass}`}
                            >
                              {getCategoryIcon(item.category, 'w-4 h-4')}
                            </span>
                            <span className="text-[12.5px] font-semibold text-neutral-600 dark:text-neutral-300">
                              {getCategoryLabel(item.category)} ·{' '}
                              {item.calendarType === 'lunar' ? '农历' : '公历'} ·{' '}
                              {getRepeatLabel(item.repeatMode)}
                            </span>
                          </div>
                        </div>

                        <h2 className="text-[22px] font-bold tracking-tight text-neutral-950 dark:text-white leading-snug">
                          {item.title}
                        </h2>

                        <div className="flex items-baseline gap-2 tabular-nums pt-1">
                          {detailComputed.isToday ? (
                            <span className={`text-4xl font-black ${theme.accentTextClass}`}>
                              就在今天
                            </span>
                          ) : (
                            <>
                              <span className="text-[13px] font-semibold text-neutral-500 dark:text-neutral-400">
                                {detailComputed.isFuture ? '距离目标还有' : '起始日至今已过'}
                              </span>
                              <span className="text-4xl font-black tracking-tight text-neutral-950 dark:text-white">
                                {absDays.toLocaleString()}
                              </span>
                              <span className="text-[14px] font-semibold text-neutral-600 dark:text-neutral-300">
                                天
                              </span>
                            </>
                          )}
                        </div>

                        <div className="text-[12.5px] text-neutral-600 dark:text-neutral-300 space-y-0.5 tabular-nums">
                          <div>
                            目标日期：{detailComputed.effectiveSolarYmd} · 农历
                            {detailComputed.effectiveLunarLabel}
                          </div>
                          {item.repeatMode !== 'none' && (
                            <div className="text-neutral-500 dark:text-neutral-400">
                              起始记录：{detailComputed.originSolarYmd} · 农历
                              {detailComputed.originLunarLabel}
                            </div>
                          )}
                        </div>

                        {(detailComputed.usedFeb28Fallback ||
                          detailComputed.usedLunarDay29Fallback ||
                          detailComputed.usedLunarLeapFallback) && (
                          <div className="text-[11.5px] font-medium text-neutral-600 dark:text-neutral-300 pt-1 border-t border-black/[0.06] dark:border-white/[0.1]">
                            {detailComputed.usedFeb28Fallback &&
                              '今年非闰年，已按 2 月 28 日计算纪念日'}
                            {detailComputed.usedLunarDay29Fallback &&
                              ' 目标农历月为小月（29天），已按廿九顺延计算'}
                            {detailComputed.usedLunarLeapFallback &&
                              ' 目标农历年份不含该闰月，已自动按对应平月计算'}
                          </div>
                        )}
                      </div>

                      {/* Natural Calendar Span + Milestones */}
                      {(detailComputed.naturalSpanFromOrigin ||
                        detailComputed.nextHundredMilestone ||
                        detailComputed.nextThousandMilestone) && (
                        <div className="rounded-2xl bg-white dark:bg-white/[0.06] border border-black/[0.04] dark:border-white/[0.08] overflow-hidden">
                          {detailComputed.naturalSpanFromOrigin && (
                            <div className="px-4 py-3 flex items-center justify-between gap-3">
                              <span className="text-[13px] text-neutral-500 dark:text-neutral-400">
                                自然年月拆解
                              </span>
                              <span className="text-[14px] font-bold text-neutral-950 dark:text-white tabular-nums">
                                {detailComputed.naturalSpanFromOrigin.years}年{' '}
                                {detailComputed.naturalSpanFromOrigin.months}个月{' '}
                                {detailComputed.naturalSpanFromOrigin.days}天
                              </span>
                            </div>
                          )}

                          {detailComputed.nextHundredMilestone && (
                            <>
                              {detailComputed.naturalSpanFromOrigin && (
                                <div className="ms-4 border-t border-black/[0.06] dark:border-white/[0.08]" />
                              )}
                              <div className="px-4 py-3 flex items-center justify-between gap-3">
                                <span className="text-[13px] text-neutral-500 dark:text-neutral-400">
                                  下一个整百日（第 {detailComputed.nextHundredMilestone.targetDay} 天）
                                </span>
                                <span className="text-[14px] font-semibold text-neutral-800 dark:text-neutral-100 tabular-nums">
                                  还有 {detailComputed.nextHundredMilestone.daysRemaining} 天
                                </span>
                              </div>
                            </>
                          )}

                          {detailComputed.nextThousandMilestone && (
                            <>
                              <div className="ms-4 border-t border-black/[0.06] dark:border-white/[0.08]" />
                              <div className="px-4 py-3 flex items-center justify-between gap-3">
                                <span className="text-[13px] text-neutral-500 dark:text-neutral-400">
                                  下一个整千日（第 {detailComputed.nextThousandMilestone.targetDay} 天）
                                </span>
                                <span className="text-[14px] font-semibold text-neutral-800 dark:text-neutral-100 tabular-nums">
                                  还有 {detailComputed.nextThousandMilestone.daysRemaining} 天
                                </span>
                              </div>
                            </>
                          )}
                        </div>
                      )}

                      {/* Notes */}
                      {item.notes && (
                        <div className="rounded-2xl bg-white dark:bg-white/[0.06] border border-black/[0.04] dark:border-white/[0.08] px-4 py-3 space-y-1">
                          <div className="text-[12px] font-semibold text-neutral-400 dark:text-neutral-500">
                            备注
                          </div>
                          <p className="text-[14px] text-neutral-800 dark:text-neutral-200 whitespace-pre-wrap leading-relaxed">
                            {item.notes}
                          </p>
                        </div>
                      )}

                      {/* Inset Action Controls */}
                      <div className="rounded-2xl bg-white dark:bg-white/[0.06] border border-black/[0.04] dark:border-white/[0.08] overflow-hidden">
                        <button
                          type="button"
                          onClick={() => handleTogglePin(item.id)}
                          className="w-full px-4 py-3.5 flex items-center justify-between gap-3 hover:bg-black/[0.025] dark:hover:bg-white/[0.04] cursor-pointer"
                        >
                          <span className="flex items-center gap-2.5 text-[15px] font-medium">
                            {item.isPinned ? (
                              <PinOff className="w-4 h-4 text-neutral-500" />
                            ) : (
                              <Pin className="w-4 h-4 text-neutral-500" />
                            )}
                            <span>{item.isPinned ? '取消首页焦点置顶' : '设为首页焦点置顶'}</span>
                          </span>
                          <span
                            className={`w-11 h-6 rounded-full p-0.5 transition-colors flex items-center ${
                              item.isPinned
                                ? 'bg-emerald-500 justify-end'
                                : 'bg-black/15 dark:bg-white/20 justify-start'
                            }`}
                          >
                            <span className="w-5 h-5 rounded-full bg-white shadow-xs" />
                          </span>
                        </button>

                        <div className="ms-4 border-t border-black/[0.06] dark:border-white/[0.08]" />

                        <button
                          type="button"
                          onClick={() => handleToggleSyncToCalendar(item.id)}
                          className="w-full px-4 py-3.5 flex items-center justify-between gap-3 hover:bg-black/[0.025] dark:hover:bg-white/[0.04] cursor-pointer"
                        >
                          <span className="flex items-center gap-2.5 text-[15px] font-medium">
                            <CalendarCheck2 className="w-4 h-4 text-neutral-500" />
                            <span>同步显示在主日历</span>
                          </span>
                          <span
                            className={`w-11 h-6 rounded-full p-0.5 transition-colors flex items-center ${
                              item.syncToCalendar
                                ? 'bg-emerald-500 justify-end'
                                : 'bg-black/15 dark:bg-white/20 justify-start'
                            }`}
                          >
                            <span className="w-5 h-5 rounded-full bg-white shadow-xs" />
                          </span>
                        </button>

                        <div className="ms-4 border-t border-black/[0.06] dark:border-white/[0.08]" />

                        <button
                          type="button"
                          onClick={() => openEditForm(item)}
                          className="w-full px-4 py-3.5 flex items-center justify-between gap-3 hover:bg-black/[0.025] dark:hover:bg-white/[0.04] text-[#007AFF] dark:text-[#0A84FF] cursor-pointer"
                        >
                          <span className="flex items-center gap-2.5 text-[15px] font-semibold">
                            <Pencil className="w-4 h-4" />
                            <span>编辑此纪念日</span>
                          </span>
                          <ChevronRight className="w-4 h-4 opacity-50 rtl:rotate-180" />
                        </button>

                        <div className="ms-4 border-t border-black/[0.06] dark:border-white/[0.08]" />

                        {confirmDeleteId === item.id ? (
                          <div className="px-4 py-3 flex items-center justify-between gap-2 bg-rose-500/[0.06]">
                            <span className="text-[13px] font-semibold text-rose-600 dark:text-rose-400">
                              确认删除此条记录？
                            </span>
                            <div className="flex items-center gap-2">
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteId(null)}
                                className="px-3 py-1 rounded-full bg-black/[0.06] dark:bg-white/[0.1] text-[12px] font-semibold cursor-pointer"
                              >
                                取消
                              </button>
                              <button
                                type="button"
                                onClick={() => handleDelete(item.id)}
                                className="px-3 py-1 rounded-full bg-rose-600 text-white text-[12px] font-semibold cursor-pointer"
                              >
                                删除
                              </button>
                            </div>
                          </div>
                        ) : (
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteId(item.id)}
                            className="w-full px-4 py-3.5 flex items-center gap-2.5 text-[15px] font-semibold text-rose-600 dark:text-rose-400 hover:bg-rose-500/[0.05] cursor-pointer"
                          >
                            <Trash2 className="w-4 h-4" />
                            <span>删除纪念日</span>
                          </button>
                        )}
                      </div>
                    </>
                  );
                })()}
              </div>

              {/* Safe Area Bottom Padding */}
              <div className="shrink-0 h-[max(0.75rem,env(safe-area-inset-bottom))]" />
            </div>
          </div>,
          document.body
        )}

      {/* ================= PORTAL BOTTOM SHEET 2: CREATE / EDIT FORM SHEET ================= */}
      {typeof document !== 'undefined' &&
        isFormOpen &&
        createPortal(
          <div
            dir={isRtl ? 'rtl' : 'ltr'}
            className={`${formTheme.isDark ? 'dark' : ''} ${
              formTheme.isAmoled ? 'amoled-mode' : ''
            } fixed inset-0 z-[60] flex items-end sm:items-center justify-center`}
          >
            {/* Backdrop */}
            <div
              onClick={closeFormSheet}
              className={`absolute inset-0 bg-black/45 backdrop-blur-sm transition-opacity duration-200 ${
                formSwipe.isClosing ? 'opacity-0' : 'opacity-100'
              }`}
            />

            <form
              onSubmit={handleSaveForm}
              role="dialog"
              aria-modal="true"
              aria-label={editingItemId ? '编辑纪念日' : '新建纪念日'}
              style={formSwipe.panelStyle}
              className={`relative w-full sm:max-w-lg max-h-[92dvh] flex flex-col rounded-t-[26px] sm:rounded-[26px] bg-[#F2F2F7]/95 dark:bg-[#1C1C1E]/95 [.amoled-mode_&]:bg-[#0D0D0F]/95 backdrop-blur-2xl backdrop-saturate-180 text-neutral-950 dark:text-white shadow-2xl border border-black/[0.06] dark:border-white/[0.12] overflow-hidden will-change-transform ${
                formSwipe.isClosing ? 'opacity-0 transition-opacity duration-200' : 'animate-modal-sheet'
              }`}
            >
              {/* Grab Handle + Swipeable Header */}
              <div
                {...formSwipe.handleTouchHandlers}
                className="shrink-0 pt-2.5 pb-2.5 px-5 flex flex-col items-center border-b border-black/[0.06] dark:border-white/[0.08] touch-none select-none"
              >
                <div className="w-9 h-1 rounded-full bg-black/20 dark:bg-white/25 mb-2.5" />
                <div className="w-full flex items-center justify-between gap-2">
                  <span className="text-[16px] font-bold tracking-tight">
                    {editingItemId ? '编辑倒数纪念日' : '新建倒数纪念日'}
                  </span>
                  <CircleCloseButton
                    onClick={closeFormSheet}
                    ariaLabel="关闭"
                    dataBack={isFormOpen}
                  />
                </div>
              </div>

              {/* Scrollable Form Fields */}
              <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain p-4 sm:p-5 space-y-4">
                {/* Title Input */}
                <div className="rounded-2xl bg-white dark:bg-white/[0.06] border border-black/[0.04] dark:border-white/[0.08] px-4 py-3">
                  <label className="block text-[12px] font-semibold text-neutral-400 dark:text-neutral-500 mb-1">
                    标题
                  </label>
                  <input
                    type="text"
                    value={formTitle}
                    onChange={(e) => setFormTitle(e.target.value)}
                    placeholder="例如：结婚纪念日、考研、2027 春节"
                    maxLength={80}
                    className="w-full bg-transparent text-[16px] font-semibold text-neutral-950 dark:text-white placeholder:text-neutral-400 outline-none"
                  />
                </div>

                {/* iOS Segmented Controls: Calendar Type & Repeat Mode */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div className="space-y-1.5">
                    <div className="text-[12px] font-semibold text-neutral-500 dark:text-neutral-400 px-1 flex items-center gap-1">
                      <Calendar className="w-3.5 h-3.5" />
                      <span>历法选择</span>
                    </div>
                    <div className="grid grid-cols-2 p-1 rounded-xl bg-black/[0.06] dark:bg-white/[0.08]">
                      {(
                        [
                          { id: 'solar', label: '公历' },
                          { id: 'lunar', label: '农历' },
                        ] as Array<{ id: CountdownCalendarType; label: string }>
                      ).map((opt) => (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() => handleSwitchFormCalendarType(opt.id)}
                          className={`py-1.5 rounded-[9px] text-[13px] font-semibold transition-all cursor-pointer ${
                            formCalendarType === opt.id
                              ? 'bg-white text-neutral-950 dark:bg-[#3A3A3C] dark:text-white shadow-[0_1px_4px_rgba(0,0,0,0.08),0_0_0_0.5px_rgba(0,0,0,0.04)] dark:shadow-[0_1px_4px_rgba(0,0,0,0.35),inset_0_1px_0_rgba(255,255,255,0.12)] font-bold'
                              : 'text-neutral-500 dark:text-neutral-400 hover:text-neutral-900 dark:hover:text-neutral-100'
                          }`}
                        >
                          {opt.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="space-y-1.5">
                    <div className="text-[12px] font-semibold text-neutral-500 dark:text-neutral-400 px-1 flex items-center gap-1">
                      <Repeat className="w-3.5 h-3.5" />
                      <span>周期模式</span>
                    </div>
                    <div className="grid grid-cols-3 p-1 rounded-xl bg-black/[0.06] dark:bg-white/[0.08]">
                      {(
                        [
                          { id: 'none', label: '单次' },
                          { id: 'yearly', label: '每年循环' },
                          { id: 'monthly', label: '每月' },
                        ] as Array<{ id: CountdownRepeatMode; label: string }>
                      ).map((opt) => (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() => setFormRepeatMode(opt.id)}
                          className={`py-1.5 rounded-[9px] text-[12.5px] font-semibold transition-all cursor-pointer whitespace-nowrap ${
                            formRepeatMode === opt.id
                              ? 'bg-white text-neutral-950 dark:bg-[#3A3A3C] dark:text-white shadow-[0_1px_4px_rgba(0,0,0,0.08),0_0_0_0.5px_rgba(0,0,0,0.04)] dark:shadow-[0_1px_4px_rgba(0,0,0,0.35),inset_0_1px_0_rgba(255,255,255,0.12)] font-bold'
                              : 'text-neutral-500 dark:text-neutral-400 hover:text-neutral-900 dark:hover:text-neutral-100'
                          }`}
                        >
                          {opt.label}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>

                {/* Linked Date Selector (Solar Native YYYY-MM-DD OR Lunar Year/Month/Day) */}
                <div className="rounded-2xl bg-white dark:bg-white/[0.06] border border-black/[0.04] dark:border-white/[0.08] p-4 space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[13px] font-semibold text-neutral-700 dark:text-neutral-200">
                      {formCalendarType === 'solar' ? '公历日期 (YYYY-MM-DD)' : '农历日期选择'}
                    </span>
                    <span className="text-[12px] font-mono tabular-nums text-neutral-500 dark:text-neutral-400">
                      {formCalendarType === 'solar' ? formSolarYmd : formLiveLunarPreview}
                    </span>
                  </div>

                  {formCalendarType === 'solar' ? (
                    <input
                      type="date"
                      aria-label="公历日期"
                      min={`${MIN_CALC_YEAR}-01-01`}
                      max={`${MAX_CALC_YEAR}-12-31`}
                      value={formSolarYmd}
                      onChange={(e) => handleSolarDateInputChange(e.target.value)}
                      className="w-full min-h-[42px] px-3 py-2 rounded-xl bg-[#F2F2F7] dark:bg-[#2C2C2E] border border-black/[0.06] dark:border-white/[0.08] text-base sm:text-[14px] font-mono font-semibold tabular-nums text-neutral-950 dark:text-white outline-none focus:border-[var(--ios-accent)] cursor-pointer"
                    />
                  ) : (
                    <div className="grid grid-cols-3 gap-2">
                      <select
                        aria-label="农历年份"
                        value={formLunarYear}
                        onChange={(e) => updateLunarCoords({ y: Number(e.target.value) })}
                        className="px-2.5 py-2 rounded-xl bg-[#F2F2F7] dark:bg-[#2C2C2E] text-base sm:text-[14px] font-semibold tabular-nums outline-none cursor-pointer"
                      >
                        {YEAR_OPTIONS.map((y) => (
                          <option key={y} value={y}>
                            {y} 年
                          </option>
                        ))}
                      </select>

                      <select
                        aria-label="农历月份"
                        value={`m-${formLunarMonth}-${
                          formLunarIsLeap && leapMonthForFormLunarYear === formLunarMonth ? 1 : 0
                        }`}
                        onChange={(e) => {
                          const [, mStr, leapStr] = e.target.value.split('-');
                          updateLunarCoords({
                            m: Number(mStr),
                            isLeap: leapStr === '1',
                          });
                        }}
                        className="px-2.5 py-2 rounded-xl bg-[#F2F2F7] dark:bg-[#2C2C2E] text-base sm:text-[14px] font-semibold outline-none cursor-pointer"
                      >
                        {lunarMonthSelectOptions.map((opt) => (
                          <option key={opt.value} value={opt.value}>
                            {opt.label}
                          </option>
                        ))}
                      </select>

                      <select
                        aria-label="农历日期"
                        value={Math.min(formLunarDay, maxLunarDayForForm)}
                        onChange={(e) => updateLunarCoords({ d: Number(e.target.value) })}
                        className="px-2.5 py-2 rounded-xl bg-[#F2F2F7] dark:bg-[#2C2C2E] text-base sm:text-[14px] font-semibold outline-none cursor-pointer"
                      >
                        {Array.from({ length: maxLunarDayForForm }, (_, i) => i + 1).map((d) => (
                          <option key={d} value={d}>
                            {LUNAR_DAY_NAMES[d - 1]}
                          </option>
                        ))}
                      </select>
                    </div>
                  )}

                  <div className="text-[12px] text-neutral-500 dark:text-neutral-400 tabular-nums">
                    {formCalendarType === 'solar'
                      ? `对应农历：${formLiveLunarPreview}`
                      : `对应公历：${formLiveSolarPreview}`}
                  </div>
                </div>

                {/* Category Selection */}
                <div className="space-y-1.5">
                  <div className="text-[12px] font-semibold text-neutral-500 dark:text-neutral-400 px-1">
                    分类标签
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {(
                      [
                        'anniversary',
                        'birthday',
                        'exam',
                        'holiday',
                        'life',
                      ] as CountdownCategory[]
                    ).map((cat) => {
                      const active = formCategory === cat;
                      return (
                        <button
                          key={cat}
                          type="button"
                          onClick={() => {
                            setFormCategory(cat);
                            if (!editingItemId) {
                              setFormThemeColor(defaultMorandiForCategory(cat));
                            }
                          }}
                          className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full text-[13px] font-semibold transition-all cursor-pointer ${
                            active
                              ? 'bg-[var(--ios-accent)] text-white shadow-[0_2px_8px_var(--ios-accent-ring)]'
                              : 'bg-white dark:bg-[#2C2C2E] text-neutral-600 dark:text-neutral-300 border border-black/[0.05] dark:border-white/[0.08]'
                          }`}
                        >
                          {getCategoryIcon(cat, 'w-3.5 h-3.5')}
                          <span>{getCategoryLabel(cat)}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* 6 Low-Saturation Morandi Color Swatches (No Image Upload) */}
                <div className="rounded-2xl bg-white dark:bg-white/[0.06] border border-black/[0.04] dark:border-white/[0.08] p-4 space-y-2.5">
                  <div className="flex items-center justify-between text-[13px] font-semibold text-neutral-700 dark:text-neutral-200">
                    <span>莫兰迪主题色</span>
                    <span className="text-[12px] text-neutral-400">
                      {getMorandiTheme(formThemeColor).label}
                    </span>
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    {MORANDI_THEMES.map((swatch) => {
                      const selected = formThemeColor === swatch.id;
                      return (
                        <button
                          key={swatch.id}
                          type="button"
                          aria-label={swatch.label}
                          title={swatch.label}
                          onClick={() => setFormThemeColor(swatch.id)}
                          className={`w-9 h-9 rounded-full flex items-center justify-center transition-transform cursor-pointer ${
                            selected ? 'scale-110 ring-2 ring-offset-2 ring-[var(--ios-accent)] dark:ring-offset-[#1C1C1E]' : 'hover:scale-105'
                          }`}
                          style={{ backgroundColor: swatch.hex }}
                        >
                          {selected && <Check className="w-4 h-4 text-white stroke-[2.6]" />}
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Pin & Sync to Calendar Toggles */}
                <div className="rounded-2xl bg-white dark:bg-white/[0.06] border border-black/[0.04] dark:border-white/[0.08] overflow-hidden">
                  <button
                    type="button"
                    onClick={() => setFormPinned((v) => !v)}
                    className="w-full px-4 py-3 flex items-center justify-between gap-3 cursor-pointer"
                  >
                    <span className="text-[14px] font-medium">置顶为首页大卡片</span>
                    <span
                      className={`w-11 h-6 rounded-full p-0.5 transition-colors flex items-center ${
                        formPinned
                          ? 'bg-emerald-500 justify-end'
                          : 'bg-black/15 dark:bg-white/20 justify-start'
                      }`}
                    >
                      <span className="w-5 h-5 rounded-full bg-white shadow-xs" />
                    </span>
                  </button>

                  <div className="ms-4 border-t border-black/[0.06] dark:border-white/[0.08]" />

                  <button
                    type="button"
                    onClick={() => setFormSyncToCalendar((v) => !v)}
                    className="w-full px-4 py-3 flex items-center justify-between gap-3 cursor-pointer"
                  >
                    <span className="text-[14px] font-medium">同步显示在主日历格子</span>
                    <span
                      className={`w-11 h-6 rounded-full p-0.5 transition-colors flex items-center ${
                        formSyncToCalendar
                          ? 'bg-emerald-500 justify-end'
                          : 'bg-black/15 dark:bg-white/20 justify-start'
                      }`}
                    >
                      <span className="w-5 h-5 rounded-full bg-white shadow-xs" />
                    </span>
                  </button>
                </div>

                {/* Optional Notes */}
                <div className="rounded-2xl bg-white dark:bg-white/[0.06] border border-black/[0.04] dark:border-white/[0.08] px-4 py-3">
                  <label className="block text-[12px] font-semibold text-neutral-400 dark:text-neutral-500 mb-1">
                    备注（可选）
                  </label>
                  <textarea
                    value={formNotes}
                    onChange={(e) => setFormNotes(e.target.value)}
                    rows={2}
                    maxLength={500}
                    placeholder="写点纪念意义或准备事项..."
                    className="w-full bg-transparent text-base sm:text-[14px] text-neutral-900 dark:text-white placeholder:text-neutral-400 outline-none resize-none"
                  />
                </div>
              </div>

              {/* Safe-Area Sticky Footer (Never covered by soft keyboard) */}
              <div className="shrink-0 px-4 sm:px-5 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] bg-[#F2F2F7]/95 dark:bg-[#1C1C1E]/95 backdrop-blur-2xl border-t border-black/[0.06] dark:border-white/[0.08] flex items-center gap-2.5">
                <button
                  type="button"
                  onClick={closeFormSheet}
                  className="min-h-[44px] px-5 py-2.5 rounded-full bg-black/[0.06] dark:bg-white/[0.1] text-[15px] font-semibold text-neutral-700 dark:text-neutral-200 cursor-pointer active:scale-95 transition-transform"
                >
                  取消
                </button>
                <button
                  type="submit"
                  className="flex-1 min-h-[44px] py-2.5 rounded-full bg-[var(--ios-accent)] text-white text-[15px] font-bold shadow-sm cursor-pointer active:scale-[0.985] transition-transform"
                >
                  {editingItemId ? '保存修改' : '保存倒数日'}
                </button>
              </div>
            </form>
          </div>,
          document.body
        )}

      {/* Floating "+" Action Button */}
      <button
        type="button"
        onClick={() => openCreateForm()}
        aria-label="新建倒数纪念日"
        title="新建倒数纪念日"
        className="absolute bottom-[max(0.75rem,env(safe-area-inset-bottom))] end-3 sm:end-4 z-20 min-w-[44px] min-h-[44px] w-11 h-11 rounded-full bg-[var(--ios-accent)] hover:opacity-95 text-white shadow-lg flex items-center justify-center active:scale-95 transition-all cursor-pointer"
      >
        <Plus className="w-5 h-5" />
      </button>
    </div>
  );
};
