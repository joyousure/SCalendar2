import React, { useState, useMemo, useEffect } from 'react';
import { CalendarEvent, EventCategory, AppSettings } from '../types/calendar';
import { CountdownItem } from '../types/countdown';
import {
  generateMonthGrid,
  getEventsForDate,
  sortEventsForDay,
  formatTimeDisplay,
  getHolidaysForYear,
  getWeekdayNames,
  getISOWeekInfo,
  formatISOWeekCode,
  formatWeekNumber,
  toDateString,
  parseDate,
} from '../utils/dateUtils';
import { getTranslation, getExtraLabels, getLocaleCode, isChineseLocale } from '../utils/i18n';
import { getHolidayForDate, getParsedHolidaysForYear } from '../utils/holidayParser';
import { getLunarInfo, getUpcomingSolarTerms } from '../utils/lunarCalendar';
import { getKnownDayWeather, getCachedWeatherData, analyzeFutureWeatherTrend, getLocalizedWeatherText } from '../utils/weatherService';
import { WeatherLocation } from '../types/weather';
import { getDailyQuote, getBilingualQuote, DAILY_QUOTES } from '../utils/quotes';
import { ZodiacEmblem } from './ZodiacEmblem';
import { triggerHaptic } from '../utils/haptics';
import {
  Plus,
  RefreshCw,
  TrendingUp,
  TrendingDown,
  Minus,
  Sun,
  Cloud,
  CloudSun,
  CloudRain,
  CloudSnow,
  CloudLightning,
  AlertTriangle,
  ChevronRight,
  Calendar as CalendarIcon,
  Gift,
} from 'lucide-react';
import {
  computeCountdownStatus,
  getCountdownsForCalendarDate,
  getMorandiTheme,
} from '../utils/countdownEngine';
import {
  loadStudyPlan7dIdb,
  StudyPlan7dRecord,
  StudyPlanDayItem,
} from '../utils/offlineDb';

interface MonthViewProps {
  currentDate: Date;
  events: CalendarEvent[];
  categories: EventCategory[];
  countdowns?: CountdownItem[];
  settings: AppSettings;
  location?: WeatherLocation;
  onSelectEvent: (event: CalendarEvent) => void;
  onSelectDate?: (date: Date) => void;
  onDateClick: (dateStr: string) => void;
  onShowMoreEvents?: (dateStr: string) => void;
  onOpenWorldClock?: (city?: string) => void;
  onOpenWeather?: (dateStr?: string) => void;
  onOpenCountdowns?: () => void;
  onUpdateSettings?: (settings: AppSettings) => void;
  onOpenOpinionArticle?: (articleId: string) => void;
  onPrev?: () => void;
  onNext?: () => void;
}

export const MonthView: React.FC<MonthViewProps> = ({
  currentDate,
  events,
  countdowns = [],
  settings,
  location,
  onSelectDate,
  onDateClick,
  onOpenWeather,
  onOpenCountdowns,
  onPrev,
  onNext,
}) => {
  const t = getTranslation(settings.language);
  const ui = getExtraLabels(settings.language);
  const localeCode = getLocaleCode(settings.language);
  const isChinese = isChineseLocale(settings.language);
  const hapticsEnabled = settings.enableHaptics !== false;

  const touchStartX = React.useRef<number | null>(null);
  const touchStartY = React.useRef<number | null>(null);
  const pointerStartX = React.useRef<number | null>(null);
  const pointerStartY = React.useRef<number | null>(null);
  const didSwipeGridRef = React.useRef<boolean>(false);
  const scrollContainerRef = React.useRef<HTMLDivElement | null>(null);
  const prevMonthKeyRef = React.useRef<string>(`${currentDate.getFullYear()}-${currentDate.getMonth()}`);

  // Default collapsed week strip, swipe/drag down to expand full Month Grid
  const [isMonthExpanded, setIsMonthExpanded] = useState(false);
  const [quoteOffset, setQuoteOffset] = useState(0);
  const [isQuoteRefreshing, setIsQuoteRefreshing] = useState(false);
  const [showAllYiJi, setShowAllYiJi] = useState(false);
  const [weatherRevision, setWeatherRevision] = useState(0);
  const [tappedDateStr, setTappedDateStr] = useState<string | null>(null);
  const [swipeDragX, setSwipeDragX] = useState(0);
  const [monthTransitionDir, setMonthTransitionDir] = useState<'next' | 'prev' | null>(null);
  const [scrollParallaxY, setScrollParallaxY] = useState(0);
  const [studyPlan7d, setStudyPlan7d] = useState<StudyPlan7dRecord | null>(null);

  useEffect(() => {
    let active = true;
    const refreshStudyPlan = async () => {
      const plan = await loadStudyPlan7dIdb();
      if (active) setStudyPlan7d(plan);
    };
    void refreshStudyPlan();

    const handleWeatherUpdate = () => setWeatherRevision((prev) => prev + 1);
    const handleStudyPlanUpdated = () => void refreshStudyPlan();
    window.addEventListener('weather-updated', handleWeatherUpdate);
    window.addEventListener('holiday-cn-updated', handleWeatherUpdate);
    window.addEventListener('app-live-sync', handleWeatherUpdate);
    window.addEventListener('study-plan-updated', handleStudyPlanUpdated);
    return () => {
      active = false;
      window.removeEventListener('weather-updated', handleWeatherUpdate);
      window.removeEventListener('holiday-cn-updated', handleWeatherUpdate);
      window.removeEventListener('app-live-sync', handleWeatherUpdate);
      window.removeEventListener('study-plan-updated', handleStudyPlanUpdated);
    };
  }, []);

  const [todayStr, setTodayStr] = useState<string>(() => toDateString(new Date()));

  useEffect(() => {
    const refreshToday = () => {
      const next = toDateString(new Date());
      setTodayStr((prev) => (prev === next ? prev : next));
    };
    const timer = window.setInterval(refreshToday, 60000);
    const onVis = () => {
      if (document.visibilityState === 'visible') refreshToday();
    };
    document.addEventListener('visibilitychange', onVis);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', onVis);
    };
  }, []);

  const year = currentDate.getFullYear();
  const month = currentDate.getMonth();
  const selectedDateStr = toDateString(currentDate);
  const todayDate = useMemo(() => parseDate(todayStr), [todayStr]);

  const studyPlanDayMap = useMemo(() => {
    const map = new Map<string, StudyPlanDayItem>();
    if (!studyPlan7d?.days) return map;
    for (const day of studyPlan7d.days) {
      if (day?.dateStr) map.set(day.dateStr, day);
    }
    return map;
  }, [studyPlan7d]);

  const monthGrid = useMemo(
    () => generateMonthGrid(year, month, settings.firstDayOfWeek),
    [year, month, settings.firstDayOfWeek]
  );

  const monthRows = useMemo(() => {
    const rows: typeof monthGrid[] = [];
    for (let i = 0; i < monthGrid.length; i += 7) {
      rows.push(monthGrid.slice(i, i + 7));
    }
    return rows;
  }, [monthGrid]);

  const activeWeekRowIdx = useMemo(() => {
    const found = monthRows.findIndex((row) =>
      row.some((cell) => cell.dateString === selectedDateStr)
    );
    return found >= 0 ? found : 0;
  }, [monthRows, selectedDateStr]);

  const weekdayNames = getWeekdayNames(settings.language, settings.firstDayOfWeek);
  const compactWeekdayNames = useMemo(
    () =>
      weekdayNames.map((name) =>
        isChinese ? name.replace(/^周|^週/, '') : name
      ),
    [weekdayNames, isChinese]
  );

  const publicHolidays = useMemo(
    () => getHolidaysForYear(year, settings.language),
    [year, settings.language]
  );

  const regionalHolidays = useMemo(
    () => getParsedHolidaysForYear(year, settings.language, location),
    [year, settings.language, location, weatherRevision]
  );

  // Track month transitions for subtle parallax entrance animation
  useEffect(() => {
    const currKey = `${year}-${month}`;
    const prevKey = prevMonthKeyRef.current;
    if (currKey !== prevKey) {
      const [py, pm] = prevKey.split('-').map(Number);
      const isForward = year > py || (year === py && month > pm);
      setMonthTransitionDir(isForward ? 'next' : 'prev');
      prevMonthKeyRef.current = currKey;
      const timer = window.setTimeout(() => setMonthTransitionDir(null), 320);
      return () => window.clearTimeout(timer);
    }
  }, [year, month]);

  const handleContainerScroll = () => {
    const el = scrollContainerRef.current;
    if (!el) return;
    const top = Math.min(120, Math.max(0, el.scrollTop));
    setScrollParallaxY(Number((top * 0.035).toFixed(2)));
  };

  const applyCalendarSwipeGesture = (diffX: number, diffY: number) => {
    // Vertical swipe/drag: down expands full month, up collapses back to week strip
    if (Math.abs(diffY) > 32 && Math.abs(diffY) > Math.abs(diffX) * 1.1) {
      didSwipeGridRef.current = true;
      if (diffY > 0 && !isMonthExpanded) {
        triggerHaptic('selection', hapticsEnabled);
        setIsMonthExpanded(true);
      } else if (diffY < 0 && isMonthExpanded) {
        triggerHaptic('selection', hapticsEnabled);
        setIsMonthExpanded(false);
      }
      return;
    }

    // Horizontal swipe: prev/next month in expanded mode (or prev/next week in compact strip)
    if (Math.abs(diffX) > 45 && Math.abs(diffX) > Math.abs(diffY)) {
      didSwipeGridRef.current = true;
      triggerHaptic('monthSwipe', hapticsEnabled);
      if (diffX < 0) {
        setMonthTransitionDir('next');
        if (isMonthExpanded) {
          onNext?.();
        } else {
          const nextWeek = new Date(currentDate);
          nextWeek.setDate(currentDate.getDate() + 7);
          onSelectDate?.(nextWeek);
        }
      } else {
        setMonthTransitionDir('prev');
        if (isMonthExpanded) {
          onPrev?.();
        } else {
          const prevWeek = new Date(currentDate);
          prevWeek.setDate(currentDate.getDate() - 7);
          onSelectDate?.(prevWeek);
        }
      }
    }
  };

  const handleGridTouchStart = (e: React.TouchEvent) => {
    didSwipeGridRef.current = false;
    touchStartX.current = e.touches[0].clientX;
    touchStartY.current = e.touches[0].clientY;
  };

  const handleGridTouchMove = (e: React.TouchEvent) => {
    if (touchStartX.current === null || touchStartY.current === null) return;
    const dx = e.touches[0].clientX - touchStartX.current;
    const dy = e.touches[0].clientY - touchStartY.current;
    if (Math.abs(dx) > Math.abs(dy) && Math.abs(dx) > 8) {
      setSwipeDragX(Math.max(-44, Math.min(44, dx * 0.25)));
    }
  };

  const handleGridTouchEnd = (e: React.TouchEvent) => {
    if (touchStartX.current === null || touchStartY.current === null) return;
    const diffX = e.changedTouches[0].clientX - touchStartX.current;
    const diffY = e.changedTouches[0].clientY - touchStartY.current;
    setSwipeDragX(0);
    applyCalendarSwipeGesture(diffX, diffY);
    touchStartX.current = null;
    touchStartY.current = null;
  };

  const handleCalendarPointerDown = (e: React.PointerEvent) => {
    if (e.pointerType === 'touch') return;
    didSwipeGridRef.current = false;
    pointerStartX.current = e.clientX;
    pointerStartY.current = e.clientY;
  };

  const handleCalendarPointerMove = (e: React.PointerEvent) => {
    if (e.pointerType === 'touch') return;
    if (pointerStartX.current === null || pointerStartY.current === null) return;
    const dx = e.clientX - pointerStartX.current;
    const dy = e.clientY - pointerStartY.current;
    if (Math.abs(dx) > Math.abs(dy) && Math.abs(dx) > 10) {
      setSwipeDragX(Math.max(-44, Math.min(44, dx * 0.25)));
    }
  };

  const handleCalendarPointerUp = (e: React.PointerEvent) => {
    if (e.pointerType === 'touch') return;
    if (pointerStartX.current === null || pointerStartY.current === null) return;
    const diffX = e.clientX - pointerStartX.current;
    const diffY = e.clientY - pointerStartY.current;
    setSwipeDragX(0);
    applyCalendarSwipeGesture(diffX, diffY);
    pointerStartX.current = null;
    pointerStartY.current = null;
  };

  const handleDaySelect = (date: Date, dateStr: string) => {
    if (didSwipeGridRef.current) {
      didSwipeGridRef.current = false;
      return;
    }
    triggerHaptic('cellTap', hapticsEnabled);
    setTappedDateStr(dateStr);
    window.setTimeout(() => {
      setTappedDateStr((prev) => (prev === dateStr ? null : prev));
    }, 260);
    if (dateStr === selectedDateStr) {
      onDateClick(dateStr);
    } else {
      onSelectDate?.(date);
    }
  };

  // Lunar & Daily Wisdom for the currently selected date
  const selectedLunar = useMemo(() => getLunarInfo(currentDate), [currentDate]);
  const defaultQuote = useMemo(() => getDailyQuote(currentDate), [currentDate]);
  const currentQuoteIndex =
    (DAILY_QUOTES.findIndex((q) => q.id === defaultQuote.id) + quoteOffset) % DAILY_QUOTES.length;
  const activeQuote = DAILY_QUOTES[currentQuoteIndex >= 0 ? currentQuoteIndex : 0];
  const bilingualQuote = useMemo(
    () => getBilingualQuote(activeQuote, settings.language),
    [activeQuote, settings.language]
  );

  // Weather forecast summary & enhanced multi-horizon trend calculation
  const weatherBundle = useMemo(() => {
    const cached = getCachedWeatherData();
    const daily = cached?.daily || [];
    const tomorrowObj = new Date(currentDate);
    tomorrowObj.setDate(currentDate.getDate() + 1);
    const tomorrowStr = toDateString(tomorrowObj);

    const tomorrowWeather =
      daily.find((d) => d.date === tomorrowStr) || getKnownDayWeather(tomorrowStr, location);

    const trendAnalysis = analyzeFutureWeatherTrend(selectedDateStr, settings.language);

    return {
      tomorrowWeather,
      tomorrowLabel:
        selectedDateStr === todayStr
          ? t.tomorrow
          : isChinese
          ? `${tomorrowObj.getMonth() + 1}月${tomorrowObj.getDate()}日`
          : `${tomorrowObj.getMonth() + 1}/${tomorrowObj.getDate()}`,
      trendDirection: trendAnalysis.direction,
      trendText: trendAnalysis.text,
      advisory: trendAnalysis.advisory,
    };
  }, [currentDate, selectedDateStr, todayStr, isChinese, settings.language, t.tomorrow, weatherRevision, location]);

  const renderWeatherLucideIcon = (iconName?: string, sizeClass = 'w-4 h-4') => {
    switch (iconName) {
      case 'sun':
        return <Sun className={`${sizeClass} text-amber-500 shrink-0`} />;
      case 'cloud':
        return <Cloud className={`${sizeClass} text-neutral-400 shrink-0`} />;
      case 'cloud-rain':
        return <CloudRain className={`${sizeClass} text-sky-500 shrink-0`} />;
      case 'cloud-snow':
        return <CloudSnow className={`${sizeClass} text-cyan-400 shrink-0`} />;
      case 'cloud-lightning':
        return <CloudLightning className={`${sizeClass} text-amber-500 shrink-0`} />;
      default:
        return <CloudSun className={`${sizeClass} text-amber-500 shrink-0`} />;
    }
  };

  // Integrated Countdowns + Upcoming 24 Solar Terms (only populated once user adds their own countdowns)
  const upcomingCountdowns = useMemo(() => {
    if (countdowns.length === 0) {
      return [];
    }

    const baseOnly = new Date(todayDate.getFullYear(), todayDate.getMonth(), todayDate.getDate());
    const localizedWeekdays = getWeekdayNames(settings.language, 0);

    const formatDateWithWeekday = (d: Date) => {
      if (isChinese) {
        return `${d.getMonth() + 1}月${d.getDate()}日(${localizedWeekdays[d.getDay()]})`;
      }
      const wk = new Intl.DateTimeFormat(localeCode, { weekday: 'short' }).format(d);
      return `${d.getMonth() + 1}/${d.getDate()} (${wk})`;
    };

    const items: {
      id: string;
      title: string;
      dateLabel: string;
      daysAway: number;
      isSolarTerm?: boolean;
    }[] = [];

    const todayYmd = toDateString(todayDate);
    countdowns.forEach((c) => {
      const status = computeCountdownStatus(c, todayYmd);
      if (status.diffDays >= 0) {
        const target = parseDate(status.effectiveSolarYmd);
        const targetOnly = new Date(target.getFullYear(), target.getMonth(), target.getDate());
        items.push({
          id: c.id,
          title: c.title,
          dateLabel: formatDateWithWeekday(targetOnly),
          daysAway: status.diffDays,
        });
      }
    });

    if (isChinese) {
      const terms = getUpcomingSolarTerms(baseOnly, 4);
      terms.forEach((term) => {
        if (!items.some((i) => i.title === term.name && i.daysAway === term.daysAway)) {
          items.push({
            id: `term_${term.dateString}`,
            title: term.name,
            dateLabel: formatDateWithWeekday(term.date),
            daysAway: term.daysAway,
            isSolarTerm: true,
          });
        }
      });
    }

    return items.sort((a, b) => a.daysAway - b.daysAway).slice(0, 3);
  }, [countdowns, todayDate, isChinese, localeCode, settings.language]);

  return (
    <div
      ref={scrollContainerRef}
      onScroll={handleContainerScroll}
      className="flex-1 flex flex-col h-full overflow-y-auto relative select-none pb-[calc(env(safe-area-inset-bottom)+88px)] bg-[#F2F2F7] dark:bg-black transition-colors"
    >
      <div className="max-w-7xl mx-auto w-full px-3 sm:px-5 pt-2.5 sm:pt-3.5 space-y-3">
        {/* ==================== SECTION 1: WEEK STRIP / SMOOTH CSS GRID EXPAND MONTH ==================== */}
        <section
          onTouchStart={handleGridTouchStart}
          onTouchMove={handleGridTouchMove}
          onTouchEnd={handleGridTouchEnd}
          onPointerDown={handleCalendarPointerDown}
          onPointerMove={handleCalendarPointerMove}
          onPointerUp={handleCalendarPointerUp}
          className="rounded-2xl bg-white dark:bg-[#1C1C1E] border border-black/[0.06] dark:border-white/[0.08] overflow-hidden touch-pan-y"
        >
          {/* Weekday Headers */}
          <div className="grid grid-cols-7 text-center pt-2.5 pb-1.5 px-1 sm:px-2 border-b border-black/[0.05] dark:border-white/[0.08]">
            {compactWeekdayNames.map((name, idx) => {
              const isWeekend =
                settings.firstDayOfWeek === 1 ? idx >= 5 : idx === 0 || idx === 6;
              return (
                <div
                  key={`${name}_${idx}`}
                  className={`text-xs font-bold tracking-wider ${
                    isWeekend
                      ? 'text-neutral-600 dark:text-neutral-300'
                      : 'text-neutral-500 dark:text-neutral-400'
                  }`}
                >
                  {name}
                </div>
              );
            })}
          </div>

          {/* Smooth CSS Grid Accordion Rows: active week stays anchored, other weeks glide 0fr <-> 1fr */}
          <div
            className={`px-1 sm:px-2 pt-1.5 pb-2 ${
              monthTransitionDir === 'next'
                ? 'animate-month-next'
                : monthTransitionDir === 'prev'
                ? 'animate-month-prev'
                : ''
            }`}
          >
            {monthRows.map((row, rowIdx) => {
              const isActiveRow = rowIdx === activeWeekRowIdx;
              const isRowVisible = isMonthExpanded || isActiveRow;

              const renderRowCells = () =>
                row.map((cell, colIdx) => {
                  const dateStr = cell.dateString;
                  const isSelected = dateStr === selectedDateStr;
                  const isToday = dateStr === todayStr;
                  const isTapped = tappedDateStr === dateStr;
                  const cellParallaxX = swipeDragX !== 0 ? swipeDragX * (0.65 + colIdx * 0.08) : 0;
                  const cellParallaxY =
                    scrollParallaxY > 0 ? -Math.min(5, scrollParallaxY * (0.25 + rowIdx * 0.12)) : 0;

              const dayEvents = sortEventsForDay(getEventsForDate(events, dateStr)).filter(
                (e) => !e.isInTrash && !e.isCompleted
              );
              const pubHoliday = publicHolidays.get(dateStr);
              const parsedHoliday =
                settings.showHolidays !== false
                  ? getHolidayForDate(
                      dateStr,
                      settings.language,
                      location,
                      settings.enableChineseWorkdays !== false
                    ) || regionalHolidays.get(dateStr) || null
                  : null;
              const isStatutoryOff = Boolean(parsedHoliday?.isOffDay);
              const lunar =
                isChinese && settings.showLunarCalendar !== false
                  ? getLunarInfo(cell.date)
                  : null;
              const weather =
                settings.showWeatherIcon !== false ? getKnownDayWeather(dateStr, location) : null;

              const isIsoWeekAnchor = cell.date.getDay() === 1;
              const isoWeek = getISOWeekInfo(cell.date);
              const isoYearDiffers = isoWeek.year !== cell.date.getFullYear();

              // Sub-label under date: statutory holiday -> ISO week on Monday -> solar term / festival / lunar day
              let subLabel = '';
              let isAccentSubLabel = false;
              if (parsedHoliday && parsedHoliday.isOffDay) {
                subLabel = parsedHoliday.localName;
                isAccentSubLabel = true;
              } else if (settings.showWeekNumbers !== false && isIsoWeekAnchor && !isMonthExpanded) {
                subLabel = formatWeekNumber(
                  isoWeek.week,
                  settings.language,
                  isoYearDiffers ? isoWeek.year : undefined
                );
              } else if (lunar) {
                if (lunar.solarTerm) {
                  subLabel = lunar.solarTerm;
                  isAccentSubLabel = true;
                } else if (lunar.lunarFestival) {
                  subLabel = lunar.lunarFestival;
                  isAccentSubLabel = true;
                } else if (lunar.lunarDayName === '初一') {
                  subLabel = lunar.lunarMonthName;
                  isAccentSubLabel = true;
                } else {
                  subLabel = lunar.lunarDayName;
                }
              } else if (pubHoliday) {
                subLabel = pubHoliday;
                isAccentSubLabel = true;
              }

              const firstTimedEvent = dayEvents.find((e) => !e.isAllDay && Boolean(e.startTime));
              const hasDayFinanceReminder = dayEvents.some(
                (e) => e.categoryId === 'finance' || e.id.startsWith('evt-rates-')
              );
              const firstFinanceTimed = dayEvents.find(
                (e) => !e.isAllDay && Boolean(e.startTime) && (e.categoryId === 'finance' || e.id.startsWith('evt-rates-'))
              );
              const displayTimedEvent = firstFinanceTimed || firstTimedEvent;
              const firstTimeChip = displayTimedEvent?.startTime
                ? formatTimeDisplay(displayTimedEvent.startTime, settings.use24HourFormat)
                : null;
              const isFinanceChip = Boolean(firstFinanceTimed);
              const studyPlanDay = studyPlanDayMap.get(dateStr) || null;
              const daySyncedCountdowns = getCountdownsForCalendarDate(
                countdowns,
                cell.date,
                dateStr,
                lunar
              );

              return (
                <button
                  key={dateStr}
                  type="button"
                  onClick={() => handleDaySelect(cell.date, dateStr)}
                  style={{
                    transform:
                      cellParallaxX !== 0 || cellParallaxY !== 0
                        ? `translate3d(${cellParallaxX.toFixed(1)}px, ${cellParallaxY.toFixed(1)}px, 0)`
                        : undefined,
                  }}
                  className={`group relative flex flex-col items-center justify-start py-1 px-0.5 rounded-2xl transition-all duration-200 ease-out active:-translate-y-1 active:scale-[1.04] cursor-pointer min-w-0 ${
                    isTapped ? 'z-10' : isSelected ? 'z-10' : ''
                  } ${
                    isMonthExpanded ? 'min-h-[62px] sm:min-h-[74px]' : 'min-h-[66px] sm:min-h-[72px]'
                  } ${
                    !cell.isCurrentMonth && isMonthExpanded
                      ? 'opacity-40'
                      : isStatutoryOff && !isSelected
                      ? 'bg-amber-500/[0.06] dark:bg-amber-400/[0.08] hover:bg-amber-500/[0.11]'
                      : 'hover:bg-neutral-100/80 dark:hover:bg-neutral-800/60'
                  }`}
                >

                  {/* Top-right daily micro weather icon */}
                  {weather && (
                    <span
                      className="absolute top-0.5 end-0.5 sm:end-1 z-10 pointer-events-none"
                      title={`${getLocalizedWeatherText(weather.weatherCode, settings.language)} · ${weather.minTemp}°~${weather.maxTemp}°`}
                    >
                      {renderWeatherLucideIcon(weather.weatherIcon, 'w-3 h-3')}
                    </span>
                  )}

                  {/* Selected Circle vs Today Luminous Ring vs Normal Date Cell */}
                  {isSelected ? (
                    <div
                      className={`w-10 h-10 sm:w-11 sm:h-11 rounded-full text-white flex flex-col items-center justify-center shrink-0 mt-1.5 month-cell-selected-lift ${
                        isTapped ? 'animate-cell-tap' : ''
                      }`}
                      style={{
                        backgroundColor: 'var(--ios-accent)',
                        boxShadow:
                          '0 8px 18px -2px var(--ios-accent-ring), 0 3px 8px -2px rgba(0, 0, 0, 0.16)',
                      }}
                    >
                      <span className="text-[15px] sm:text-base font-bold font-mono tabular-nums leading-none">
                        {cell.date.getDate()}
                      </span>
                      {isChinese && lunar && (
                        <span className="text-[9.5px] leading-tight text-white/95 mt-0.5 font-medium truncate max-w-[38px]">
                          {parsedHoliday?.isOffDay
                            ? parsedHoliday.localName
                            : lunar.solarTerm || lunar.lunarFestival || lunar.lunarDayName}
                        </span>
                      )}
                    </div>
                  ) : (
                    <>
                      <div className="relative flex items-center justify-center mt-1.5">
                        <span
                          style={
                            isToday
                              ? {
                                  color: 'var(--ios-accent)',
                                  borderColor: 'var(--ios-accent)',
                                  boxShadow: '0 0 0 3px var(--ios-accent-soft)',
                                }
                              : undefined
                          }
                          className={`text-base sm:text-lg font-semibold font-mono tabular-nums leading-none transition-all ${
                            isToday
                              ? 'w-8 h-8 sm:w-9 sm:h-9 rounded-full border-2 flex items-center justify-center font-black bg-white dark:bg-[#2C2C2E]'
                              : isStatutoryOff
                              ? 'text-amber-700 dark:text-amber-300 font-bold'
                              : 'text-neutral-900 dark:text-[#F5F5F7]'
                          }`}
                        >
                          {cell.date.getDate()}
                        </span>

                        {/* Statutory Holiday (休/班 or Regional Badge) */}
                        {parsedHoliday && (
                          <span
                            className={`ml-0.5 text-[9px] w-3.5 h-3.5 rounded-full flex items-center justify-center font-black text-white shrink-0 ${
                              parsedHoliday.isOffDay
                                ? parsedHoliday.region === 'CN' || parsedHoliday.region === 'TW'
                                  ? 'bg-[#7CB342] dark:bg-emerald-600'
                                  : 'bg-amber-500 dark:bg-amber-500'
                                : 'bg-rose-600 dark:bg-rose-500'
                            }`}
                            title={parsedHoliday.localName}
                          >
                            {isChinese && (parsedHoliday.region === 'CN' || parsedHoliday.region === 'TW')
                              ? parsedHoliday.isOffDay
                                ? '休'
                                : '班'
                              : parsedHoliday.isOffDay
                              ? '★'
                              : 'W'}
                          </span>
                        )}
                      </div>

                      {/* Sub-label: Holiday / Week Number / Solar Term / Lunar Day */}
                      {subLabel && (
                        <span
                          className={`mt-1 text-[10px] leading-tight truncate max-w-full px-0.5 ${
                            parsedHoliday?.isOffDay
                              ? 'text-amber-700 dark:text-amber-300 font-bold'
                              : isAccentSubLabel
                              ? 'text-[#558B2F] dark:text-emerald-400 font-bold'
                              : 'text-neutral-500 dark:text-neutral-400 font-normal'
                          }`}
                        >
                          {subLabel}
                        </span>
                      )}
                    </>
                  )}

                  {/* Synced Countdown Anniversary Badge */}
                  {daySyncedCountdowns.length > 0 && (() => {
                    const firstCd = daySyncedCountdowns[0];
                    const cdTheme = getMorandiTheme(firstCd.themeColor);
                    return (
                      <span
                        onClick={(e) => {
                          e.stopPropagation();
                          onDateClick(dateStr);
                        }}
                        className={`mt-0.5 inline-flex items-center gap-0.5 px-1.5 py-[1px] rounded text-[9px] font-bold leading-tight truncate max-w-full ${
                          isSelected ? 'bg-white/25 text-white' : cdTheme.calendarBadgeClass
                        }`}
                        title={daySyncedCountdowns.map((cd) => `纪念日：${cd.title}`).join(' · ')}
                      >
                        <Gift className="w-2.5 h-2.5 shrink-0" />
                        <span className="truncate">
                          {daySyncedCountdowns.length > 1
                            ? `${firstCd.title} +${daySyncedCountdowns.length - 1}`
                            : firstCd.title}
                        </span>
                      </span>
                    );
                  })()}

                  {/* Event Time Chip & Note/Event/StudyPlan/Finance Dot Indicators */}
                  {firstTimeChip ? (
                    <div className="mt-1 flex items-center justify-center gap-1 max-w-full">
                      <span
                        onClick={(e) => {
                          e.stopPropagation();
                          onDateClick(dateStr);
                        }}
                        className={`px-1.5 py-[1px] rounded text-white text-[9px] font-mono tabular-nums font-bold leading-tight truncate max-w-full shadow-2xs ${
                          isFinanceChip
                            ? 'bg-emerald-600 dark:bg-emerald-500 ring-1 ring-emerald-400/50'
                            : 'bg-[#E08A3C] dark:bg-amber-600'
                        }`}
                      >
                        {isFinanceChip ? `¥ ${firstTimeChip}` : firstTimeChip}
                      </span>
                      {hasDayFinanceReminder && !isFinanceChip && (
                        <span
                          className="w-1.5 h-1.5 rounded-full bg-emerald-600 dark:bg-emerald-400 shrink-0 ring-2 ring-emerald-400/35"
                          title="含金融存贷提醒"
                        />
                      )}
                      {studyPlanDay && (
                        <span
                          className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                            studyPlanDay.completed
                              ? 'bg-[#15803D] dark:bg-[#10B981] ring-2 ring-emerald-400/50'
                              : 'bg-[#15803D] dark:bg-[#10B981]'
                          }`}
                          title={`7天补漏打卡：${studyPlanDay.topicNames.join('、')}${
                            studyPlanDay.completed ? '（已完成）' : ''
                          }`}
                        />
                      )}
                    </div>
                  ) : (dayEvents.length > 0 && !isSelected) || hasDayFinanceReminder || Boolean(studyPlanDay) ? (
                    <div className="mt-1.5 flex items-center justify-center gap-1">
                      {hasDayFinanceReminder && (
                        <span
                          className={`w-2 h-2 rounded-full ${
                            isSelected
                              ? 'bg-emerald-200 ring-2 ring-white/90'
                              : 'bg-emerald-600 dark:bg-emerald-400 ring-2 ring-emerald-400/35'
                          }`}
                          title="含金融存贷提醒"
                        />
                      )}
                      {dayEvents.length > 0 && !isSelected && !hasDayFinanceReminder && (
                        <span className="w-1.5 h-1.5 rounded-full bg-[#689F38] dark:bg-emerald-400" />
                      )}
                      {studyPlanDay && (
                        <span
                          className={`w-1.5 h-1.5 rounded-full ${
                            isSelected
                              ? 'bg-emerald-200 ring-1 ring-white/90'
                              : studyPlanDay.completed
                              ? 'bg-[#15803D] dark:bg-[#10B981] ring-2 ring-emerald-400/50'
                              : 'bg-[#15803D] dark:bg-[#10B981]'
                          }`}
                          title={`7天补漏打卡：${studyPlanDay.topicNames.join('、')}${
                            studyPlanDay.completed ? '（已完成）' : ''
                          }`}
                        />
                      )}
                    </div>
                  ) : null}

                  {/* Expanded month ISO week micro badge on Mondays */}
                  {isMonthExpanded && settings.showWeekNumbers !== false && isIsoWeekAnchor && (
                    <span
                      className="mt-0.5 text-[8px] font-mono tabular-nums text-neutral-400 dark:text-neutral-500"
                      title={`${formatISOWeekCode(isoWeek)} (ISO 8601)`}
                    >
                      {formatWeekNumber(isoWeek.week, settings.language)}
                    </span>
                  )}
                </button>
              );
            });

              return (
                <div
                  key={`week_row_${rowIdx}`}
                  className={`grid transition-[grid-template-rows,opacity] duration-[320ms] ease-[cubic-bezier(0.32,0.72,0,1)] ${
                    isRowVisible ? 'grid-rows-[1fr] opacity-100' : 'grid-rows-[0fr] opacity-0 pointer-events-none'
                  }`}
                >
                  <div className="overflow-hidden">
                    <div className="grid grid-cols-7 gap-x-0.5 sm:gap-x-1.5 py-0.5">
                      {renderRowCells()}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </section>

        {/* ==================== SECTION 2: RESPONSIVE BENTO DASHBOARD (3 CORE CARDS) ==================== */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-3 items-stretch">
          {/* CARD 1: Almanac, Zodiac, Live Weather Trend & Bilingual Quote */}
          <section className="lg:col-span-7 rounded-2xl bg-white dark:bg-[#1C1C1E] border border-black/[0.06] dark:border-white/[0.08] p-3.5 sm:p-5 flex flex-col justify-between gap-3">
            {/* Top Header Split: Left Zodiac + Lunar / Right Live Weather Trend & Advisory */}
            <div className="flex items-start justify-between gap-2.5 sm:gap-3">
              <div
                onClick={() => onDateClick(selectedDateStr)}
                className="flex items-center gap-2.5 sm:gap-3 min-w-0 flex-1 cursor-pointer group"
              >
                <ZodiacEmblem zodiac={selectedLunar.zodiac} className="w-12 h-12 sm:w-14 sm:h-14" />
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1.5 sm:gap-2 flex-wrap">
                    <h2 className="text-lg sm:text-xl font-black tracking-tight text-neutral-900 dark:text-neutral-50 group-hover:text-[#558B2F] dark:group-hover:text-emerald-400 transition-colors">
                      {isChinese
                        ? `${selectedLunar.lunarMonthName.replace(/^正/, '正')}${selectedLunar.lunarDayName}`
                        : `${currentDate.toLocaleDateString(localeCode, { month: 'short', day: 'numeric', weekday: 'short' })}`}
                    </h2>
                    {selectedLunar.solarTerm && isChinese && (
                      <span className="text-[11px] font-bold px-2 py-0.5 rounded-lg bg-[#689F38]/12 text-[#558B2F] dark:text-emerald-400">
                        {selectedLunar.solarTerm}
                      </span>
                    )}
                  </div>
                  <p className="text-[11px] sm:text-xs text-neutral-500 dark:text-neutral-400 mt-0.5 whitespace-nowrap truncate tracking-tight">
                    {isChinese
                      ? selectedLunar.fullGanZhi
                      : `ISO ${formatISOWeekCode(getISOWeekInfo(currentDate))}`}
                  </p>
                </div>
              </div>

              {/* Right: Tomorrow Forecast + Multi-Day Trend + Dynamic Weather Advisory */}
              <div
                onClick={() => onOpenWeather?.(selectedDateStr)}
                className="flex flex-col items-end text-right shrink-0 cursor-pointer group"
              >
                {weatherBundle.tomorrowWeather ? (
                  <>
                    <div className="flex items-center gap-1.5">
                      {renderWeatherLucideIcon(weatherBundle.tomorrowWeather.weatherIcon, 'w-5 h-5')}
                      <div className="text-left">
                        <div className="text-[10px] font-medium text-neutral-400 leading-none">
                          {weatherBundle.tomorrowLabel}
                        </div>
                        <div className="text-[11px] font-bold font-mono tabular-nums text-neutral-800 dark:text-neutral-200 leading-tight mt-0.5">
                          {weatherBundle.tomorrowWeather.maxTemp}°/{weatherBundle.tomorrowWeather.minTemp}°{' '}
                          <span className="font-sans font-medium text-neutral-500 dark:text-neutral-400">
                            {getLocalizedWeatherText(weatherBundle.tomorrowWeather.weatherCode, settings.language)}
                          </span>
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center gap-1 text-[10px] text-neutral-500 dark:text-neutral-400 mt-1">
                      {weatherBundle.trendDirection === 'up' ? (
                        <TrendingUp className="w-3 h-3 text-amber-500" />
                      ) : weatherBundle.trendDirection === 'down' ? (
                        <TrendingDown className="w-3 h-3 text-sky-500" />
                      ) : (
                        <Minus className="w-3 h-3 text-neutral-400" />
                      )}
                      <span>{weatherBundle.trendText}</span>
                    </div>

                    {weatherBundle.advisory && (
                      <div className="mt-1.5 inline-flex items-center gap-1.5 px-2 py-0.5 rounded-lg bg-neutral-100/90 dark:bg-neutral-800/80 group-hover:bg-neutral-200/80 dark:group-hover:bg-neutral-700/80 transition-colors">
                        <span
                          className={`w-4 h-4 rounded flex items-center justify-center ${
                            weatherBundle.advisory.isAlert
                              ? 'bg-rose-600 text-white'
                              : 'bg-[#689F38] text-white'
                          }`}
                        >
                          <AlertTriangle className="w-2.5 h-2.5" />
                        </span>
                        <span className="text-[11px] font-bold text-neutral-800 dark:text-neutral-200">
                          {weatherBundle.advisory.label}
                        </span>
                      </div>
                    )}
                  </>
                ) : (
                  <span className="text-xs font-semibold text-neutral-400">
                    {ui.weatherBtnTooltip}
                  </span>
                )}
              </div>
            </div>

            {/* Middle: 宜 / 忌 Rows (Chinese Locale) */}
            {isChinese && (
              <div
                onClick={() => setShowAllYiJi((prev) => !prev)}
                className="space-y-1.5 pt-2 border-t border-neutral-100 dark:border-neutral-800/80 cursor-pointer"
              >
                <div className="flex items-start gap-2 text-xs">
                  <span className="px-1.5 py-0.5 rounded bg-[#689F38]/15 text-[#558B2F] dark:text-emerald-400 font-black text-[10px] shrink-0">
                    宜
                  </span>
                  <span
                    className={`text-neutral-700 dark:text-neutral-300 leading-relaxed ${
                      showAllYiJi ? '' : 'truncate'
                    }`}
                  >
                    {selectedLunar.yi.join(' · ')}
                  </span>
                </div>
                <div className="flex items-start gap-2 text-xs">
                  <span className="px-1.5 py-0.5 rounded bg-neutral-200/80 dark:bg-neutral-800 text-neutral-600 dark:text-neutral-400 font-black text-[10px] shrink-0">
                    忌
                  </span>
                  <span
                    className={`text-neutral-500 dark:text-neutral-400 leading-relaxed ${
                      showAllYiJi ? '' : 'truncate'
                    }`}
                  >
                    {selectedLunar.ji.join(' · ')}
                  </span>
                </div>
              </div>
            )}

            {/* Bottom: Misty Offline-Safe Bilingual Quote Strip */}
            <div
              onClick={() => {
                triggerHaptic('selection', hapticsEnabled);
                setQuoteOffset((prev) => prev + 1);
                setIsQuoteRefreshing(true);
                window.setTimeout(() => setIsQuoteRefreshing(false), 320);
              }}
              className="relative overflow-hidden rounded-2xl bg-gradient-to-br from-stone-100 via-neutral-100/90 to-emerald-50/70 dark:from-neutral-800/90 dark:via-neutral-900/90 dark:to-emerald-950/30 border border-neutral-200/70 dark:border-neutral-700/60 px-4 py-3.5 cursor-pointer group"
            >
              {/* Subtle Offline Atmospheric Botanical Silhouette SVG */}
              <svg
                aria-hidden="true"
                viewBox="0 0 320 90"
                className="absolute inset-0 w-full h-full object-cover opacity-20 dark:opacity-15 pointer-events-none text-neutral-500 dark:text-emerald-300"
                preserveAspectRatio="none"
              >
                <path
                  d="M0 90 L0 64 Q45 48 80 62 T165 56 T245 44 T320 58 L320 90 Z"
                  fill="currentColor"
                  fillOpacity="0.22"
                />
                <path
                  d="M28 90 L28 32 M28 46 L16 36 M28 52 L40 42 M286 90 L286 24 M286 38 L272 28 M286 45 L300 34"
                  stroke="currentColor"
                  strokeWidth="2"
                  strokeLinecap="round"
                  fill="none"
                  opacity="0.35"
                />
              </svg>

              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  triggerHaptic('selection', hapticsEnabled);
                  setQuoteOffset((prev) => prev + 1);
                  setIsQuoteRefreshing(true);
                  window.setTimeout(() => setIsQuoteRefreshing(false), 320);
                }}
                className="absolute top-2 right-2 z-20 p-1.5 rounded-lg text-neutral-500 hover:text-neutral-900 dark:hover:text-neutral-100 hover:bg-white/75 dark:hover:bg-neutral-700/75 transition-colors cursor-pointer"
                title={t.refreshQuoteTooltip}
                aria-label={t.refreshQuoteTooltip}
              >
                <RefreshCw className={`w-3.5 h-3.5 transition-transform duration-300 ${isQuoteRefreshing ? 'rotate-180' : ''}`} />
              </button>

              <div className="relative z-10 pr-7 space-y-1">
                <p className="text-sm sm:text-[15px] font-bold text-neutral-900 dark:text-neutral-100 leading-snug">
                  “{bilingualQuote.primaryText}”
                </p>
                <div className="text-right text-xs font-semibold text-neutral-600 dark:text-neutral-300">
                  —— {bilingualQuote.primaryAuthor}
                </div>
                {bilingualQuote.secondaryText && (
                  <p className="text-[11px] sm:text-xs italic text-neutral-500 dark:text-neutral-400 leading-snug pt-0.5">
                    "{bilingualQuote.secondaryText}"
                  </p>
                )}
              </div>
            </div>
          </section>

          {/* RIGHT STACK ON DESKTOP / BOTTOM ON MOBILE */}
          <div className="lg:col-span-5 flex flex-col gap-3 justify-between">
            {/* CARD 3: 最近的倒数日 */}
            <section className="rounded-2xl bg-white dark:bg-[#1C1C1E] border border-black/[0.06] dark:border-white/[0.08] p-4 flex-1 flex flex-col justify-between">
              {upcomingCountdowns.length === 0 ? (
                <div className="flex flex-col gap-2.5">
                  <div className="flex items-center justify-between gap-2 text-xs text-neutral-500 dark:text-neutral-400">
                    <span>{t.emptyCountdownsTitle}</span>
                    {onOpenCountdowns && (
                      <button
                        type="button"
                        onClick={onOpenCountdowns}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-full bg-[var(--ios-accent-soft)] text-[var(--ios-accent)] dark:text-[#64D2FF] text-[11px] font-bold transition-transform active:scale-[0.98] cursor-pointer shrink-0"
                      >
                        <Plus className="w-3 h-3 stroke-[1.75]" />
                        <span>{t.add}</span>
                      </button>
                    )}
                  </div>
                  {onOpenCountdowns && (
                    <div className="flex justify-end border-t border-black/[0.05] dark:border-white/[0.08] pt-2">
                      <button
                        type="button"
                        onClick={onOpenCountdowns}
                        className="inline-flex items-center gap-0.5 text-[11px] font-bold text-[var(--ios-accent)] dark:text-[#64D2FF] hover:underline cursor-pointer shrink-0"
                      >
                        <span>{isChinese ? '查看全部倒数日' : t.countdownsTitle}</span>
                        <ChevronRight className="w-3.5 h-3.5 stroke-[1.75] rtl:rotate-180" />
                      </button>
                    </div>
                  )}
                </div>
              ) : (
                <>
                  <div className="flex items-center justify-between mb-2">
                    <button
                      type="button"
                      onClick={() => onOpenCountdowns?.()}
                      className="text-xs font-extrabold text-[var(--ios-accent)] dark:text-[#64D2FF] hover:underline cursor-pointer flex items-center gap-1"
                    >
                      <span>{ui.recentCountdownsTitle}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => onOpenCountdowns?.()}
                      className="text-[11px] text-neutral-400 hover:text-neutral-700 dark:hover:text-neutral-200 flex items-center gap-0.5 cursor-pointer"
                    >
                      <CalendarIcon className="w-3.5 h-3.5 stroke-[1.75]" />
                      <ChevronRight className="w-3.5 h-3.5 stroke-[1.75] rtl:rotate-180" />
                    </button>
                  </div>

                  <div className="space-y-2.5">
                    {upcomingCountdowns.map((item) => (
                      <div
                        key={item.id}
                        onClick={() => onOpenCountdowns?.()}
                        className="flex items-center justify-between gap-2 py-1 px-1.5 -mx-1.5 rounded-xl hover:bg-neutral-50 dark:hover:bg-neutral-800/60 transition-colors cursor-pointer"
                      >
                        <div className="flex items-baseline gap-2.5 min-w-0">
                          <span className="text-sm font-bold text-neutral-900 dark:text-neutral-100 truncate">
                            {item.title}
                          </span>
                          <span className="text-xs text-neutral-400 dark:text-neutral-500 font-mono tabular-nums shrink-0">
                            {item.dateLabel}
                          </span>
                        </div>

                        <div className="text-right shrink-0 font-mono tabular-nums">
                          {item.daysAway === 0 ? (
                            <span className="text-sm font-black text-[#558B2F] dark:text-emerald-400">
                              {t.today}
                            </span>
                          ) : (
                            <span className="text-base font-black text-neutral-900 dark:text-neutral-100">
                              {item.daysAway}
                              <span className="text-[11px] font-sans font-normal text-neutral-500 dark:text-neutral-400 ml-0.5">
                                {ui.daysLaterSuffix}
                              </span>
                            </span>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                </>
              )}
            </section>
          </div>
        </div>
      </div>

    </div>
  );
};
