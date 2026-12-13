import React from 'react';
import { CalendarEvent, EventCategory, AppSettings } from '../types/calendar';
import {
  toDateString,
  getEventsForDate,
  sortEventsForDay,
  getWeekdayNames,
  getISOWeekInfo,
  formatISOWeekCode,
  formatWeekNumber,
} from '../utils/dateUtils';
import { isChineseLocale } from '../utils/i18n';
import { getLunarInfo } from '../utils/lunarCalendar';
import { getKnownDayWeather } from '../utils/weatherService';
import { WeatherLocation } from '../types/weather';

interface WeekViewProps {
  currentDate: Date;
  events: CalendarEvent[];
  categories: EventCategory[];
  settings: AppSettings;
  location?: WeatherLocation;
  onSelectEvent: (event: CalendarEvent) => void;
  onDateClick: (dateStr: string) => void;
}

export const WeekView: React.FC<WeekViewProps> = ({
  currentDate,
  events,
  categories,
  settings,
  location,
  onSelectEvent,
  onDateClick,
}) => {
  const isChinese = isChineseLocale(settings.language);

  // Generate 7 days of the week containing currentDate
  const currDay = currentDate.getDay();
  const diff = (currDay - settings.firstDayOfWeek + 7) % 7;
  const startOfWeek = new Date(currentDate);
  startOfWeek.setDate(currentDate.getDate() - diff);

  const weekDays: Date[] = [];
  for (let i = 0; i < 7; i++) {
    const d = new Date(startOfWeek);
    d.setDate(startOfWeek.getDate() + i);
    weekDays.push(d);
  }

  const todayStr = toDateString(new Date());
  const weekdayNames = getWeekdayNames(settings.language, settings.firstDayOfWeek);

  const categoryMap = new Map<string, EventCategory>();
  categories.forEach((cat) => categoryMap.set(cat.id, cat));

  const firstDayIso = getISOWeekInfo(weekDays[0]);
  const lastDayIso = getISOWeekInfo(weekDays[6]);
  const spansMultipleIsoWeeks =
    firstDayIso.year !== lastDayIso.year || firstDayIso.week !== lastDayIso.week;

  return (
    <div className="flex-1 flex flex-col h-full overflow-y-auto select-none px-3 sm:px-5 pt-2.5 sm:pt-4 max-w-7xl mx-auto w-full pb-[calc(env(safe-area-inset-bottom)+88px)] space-y-3 bg-[#F2F2F7] dark:bg-black">
      {settings.showWeekNumbers !== false && (
        <div className="flex items-center justify-between px-3.5 py-2 rounded-2xl bg-white dark:bg-[#1C1C1E] border border-black/[0.06] dark:border-white/[0.08] text-xs">
          <div className="flex items-center gap-2 font-mono tabular-nums text-neutral-700 dark:text-neutral-200 font-bold">
            <span className="text-[11px] uppercase tracking-wider text-neutral-400 dark:text-neutral-500 font-sans font-semibold">
              ISO 8601
            </span>
            <span className="text-neutral-300 dark:text-neutral-700">·</span>
            <span>
              {spansMultipleIsoWeeks
                ? `${formatISOWeekCode(firstDayIso)} / ${formatISOWeekCode(lastDayIso)}`
                : formatISOWeekCode(firstDayIso)}
            </span>
          </div>
          <div className="text-[11px] font-medium text-neutral-500 dark:text-neutral-400 tabular-nums">
            {spansMultipleIsoWeeks
              ? `${formatWeekNumber(firstDayIso.week, settings.language)} – ${formatWeekNumber(lastDayIso.week, settings.language)}`
              : formatWeekNumber(firstDayIso.week, settings.language)}
          </div>
        </div>
      )}

      {/* 7 Columns for the week */}
      <div className="grid grid-cols-1 sm:grid-cols-7 gap-2.5 flex-1 min-h-[420px]">
        {weekDays.map((dayDate, idx) => {
          const dateStr = toDateString(dayDate);
          const isToday = dateStr === todayStr;
          const dayEvents = sortEventsForDay(getEventsForDate(events, dateStr));
          const lunar = isChinese ? getLunarInfo(dayDate) : null;
          const weather =
            settings.showWeatherIcon !== false ? getKnownDayWeather(dateStr, location) : null;

          return (
            <div
              key={dateStr}
              onClick={() => onDateClick(dateStr)}
              className={`flex flex-col rounded-2xl p-3 border min-w-0 transition-all cursor-pointer active:scale-[0.99] ${
                isToday
                  ? 'bg-[var(--ios-accent-soft)] border-[var(--ios-accent)]/40 ring-1 ring-[var(--ios-accent)]/35'
                  : 'bg-white dark:bg-[#1C1C1E] border-black/[0.06] dark:border-white/[0.08] hover:border-black/15 dark:hover:border-white/15'
              }`}
            >
              {/* Header */}
              <div className="flex items-center justify-between border-b border-black/[0.05] dark:border-white/[0.08] pb-2">
                <div>
                  <div className="text-xs font-bold text-neutral-500 dark:text-neutral-400">
                    {weekdayNames[idx]}
                  </div>
                  <div className="flex items-center gap-1.5 mt-0.5">
                    <span
                      className={`text-lg font-extrabold tabular-nums ${
                        isToday ? 'text-[var(--ios-accent)] dark:text-[#64D2FF] font-black' : 'text-neutral-900 dark:text-[#F5F5F7]'
                      }`}
                    >
                      {dayDate.getDate()}
                    </span>
                    {isChinese && lunar && (
                      <span className="text-[10px] text-neutral-400 font-medium">
                        {lunar.lunarDayName}
                      </span>
                    )}
                  </div>
                </div>

                <div className="flex items-center gap-1.5">
                  {settings.showWeekNumbers !== false && (spansMultipleIsoWeeks ? dayDate.getDay() === 1 || idx === 0 : idx === 0) && (
                    <span
                      className="text-[9px] font-mono tabular-nums px-1.5 py-0.5 rounded bg-[#F2F2F7] dark:bg-[#2C2C2E] text-neutral-500 dark:text-neutral-400 border border-black/[0.05] dark:border-white/[0.08]"
                      title={`${formatISOWeekCode(getISOWeekInfo(dayDate))} (ISO 8601)`}
                    >
                      W{String(getISOWeekInfo(dayDate).week).padStart(2, '0')}
                    </span>
                  )}
                  {weather && (
                    <span className="text-sm">
                      {weather.weatherIcon === 'sun'
                        ? '☀️'
                        : weather.weatherIcon === 'cloud-rain'
                        ? '🌧️'
                        : '⛅'}
                    </span>
                  )}
                </div>
              </div>

              {/* Day Events Stack */}
              <div className="flex-1 py-2 space-y-1.5 overflow-y-auto">
                {dayEvents.map((evt) => {
                  const cat = categoryMap.get(evt.categoryId);
                  const color = evt.color || cat?.color || settings.accentColor;

                  return (
                    <div
                      key={evt.id}
                      onClick={(e) => {
                        e.stopPropagation();
                        onSelectEvent(evt);
                      }}
                      className={`p-2 rounded-xl text-xs font-semibold border-s-3 transition-opacity hover:opacity-85 ${
                        evt.isCompleted ? 'line-through opacity-50' : ''
                      }`}
                      style={{
                        backgroundColor: `${color}1A`,
                        borderInlineStartColor: color,
                        color,
                      }}
                    >
                      {!evt.isAllDay && evt.startTime && (
                        <div className="text-[9px] font-mono tabular-nums opacity-75">{evt.startTime}</div>
                      )}
                      <div className="truncate">{evt.title}</div>
                    </div>
                  );
                })}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
};
