import React from 'react';
import { CalendarEvent, EventCategory, AppSettings } from '../types/calendar';
import { toDateString, formatTimeDisplay, getEventsForDate } from '../utils/dateUtils';
import { getTranslation, getExtraLabels, getLocaleCode, isChineseLocale } from '../utils/i18n';
import { getLunarInfo, formatGanzhiFull } from '../utils/lunarCalendar';
import { getKnownDayWeather, getCachedWeatherData, getLocalizedWeatherText } from '../utils/weatherService';
import { WeatherLocation, HourlyWeather } from '../types/weather';
import { Calendar as CalendarIcon } from 'lucide-react';

interface DayViewProps {
  currentDate: Date;
  events: CalendarEvent[];
  categories: EventCategory[];
  settings: AppSettings;
  location?: WeatherLocation;
  onSelectEvent: (event: CalendarEvent) => void;
  onOpenWeather?: (dateStr: string) => void;
}

export const DayView: React.FC<DayViewProps> = ({
  currentDate,
  events,
  categories,
  settings,
  location,
  onSelectEvent,
  onOpenWeather,
}) => {
  const t = getTranslation(settings.language);
  const ui = getExtraLabels(settings.language);
  const localeCode = getLocaleCode(settings.language);
  const isChinese = isChineseLocale(settings.language);

  const dateStr = toDateString(currentDate);
  const dayEvents = getEventsForDate(events, dateStr);
  const lunar = isChinese ? getLunarInfo(currentDate) : null;
  const weather =
    settings.showWeatherIcon !== false ? getKnownDayWeather(dateStr, location) : null;
  const cachedWeather = getCachedWeatherData();
  const hourlyData: HourlyWeather[] = cachedWeather?.hourly || [];

  const categoryMap = new Map<string, EventCategory>();
  categories.forEach((cat) => categoryMap.set(cat.id, cat));

  // 24 Hour Slots
  const hours = Array.from({ length: 24 }).map((_, i) => i);

  return (
    <div className="flex-1 flex flex-col h-full overflow-y-auto select-none px-3 sm:px-5 pt-2.5 sm:pt-4 max-w-5xl mx-auto w-full pb-[calc(env(safe-area-inset-bottom)+88px)] space-y-3 bg-[#F2F2F7] dark:bg-black">
      {/* Top Banner */}
      <div className="p-4 sm:p-5 rounded-2xl bg-white dark:bg-[#1C1C1E] border border-black/[0.06] dark:border-white/[0.08] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <h2 className="text-xl sm:text-2xl font-black text-neutral-900 dark:text-[#F5F5F7] tabular-nums">
              {currentDate.toLocaleDateString(localeCode, {
                month: 'short',
                day: 'numeric',
                weekday: 'short',
              })}
            </h2>
            {isChinese && lunar && (
              <span className="text-xs px-2 py-0.5 rounded-lg bg-black/[0.05] dark:bg-white/[0.08] text-neutral-700 dark:text-neutral-200 font-bold">
                {lunar.lunarMonthName}{lunar.lunarDayName}
              </span>
            )}
          </div>
          {isChinese && lunar && (
            <p className="text-xs text-neutral-600 dark:text-neutral-300 font-medium">
              {formatGanzhiFull(lunar)} · {t.almanacYiLabel}: {lunar.yi.slice(0, 3).join(' ')}
            </p>
          )}
        </div>

        {weather && (
          <div className="flex flex-col sm:flex-row items-start sm:items-center gap-3">
            <button
              type="button"
              onClick={() => onOpenWeather?.(dateStr)}
              className="flex items-center gap-2 px-3.5 py-2 rounded-2xl bg-[#F2F2F7] dark:bg-[#2C2C2E] border border-black/[0.06] dark:border-white/[0.08] text-neutral-900 dark:text-white text-xs font-bold hover:bg-black/[0.08] dark:hover:bg-white/[0.12] transition-transform active:scale-[0.98] cursor-pointer"
              title={ui.weatherBtnTooltip}
            >
              <span className="text-base">{weather.weatherIcon === 'sun' ? '☀️' : weather.weatherIcon === 'cloud-rain' ? '🌧️' : '⛅'}</span>
              <span className="tabular-nums">{getLocalizedWeatherText(weather.weatherCode, settings.language)} · {weather.maxTemp}° / {weather.minTemp}°</span>
              <span className="text-[10px] text-neutral-500 dark:text-neutral-400 font-normal">{ui.weatherAirGood}</span>
            </button>
          </div>
        )}
      </div>

      {/* Hourly Weather Forecast Bar */}
      {hourlyData.length > 0 && (
        <div className="p-3 rounded-2xl bg-white dark:bg-[#1C1C1E] border border-black/[0.06] dark:border-white/[0.08] flex items-center gap-2 overflow-x-auto mask-fade-x select-none">
          <span className="text-[11px] font-bold text-neutral-400 shrink-0 px-1">{ui.weatherHourlyTrend}</span>
          <div className="flex items-center gap-2 flex-1">
            {hourlyData.filter((_, i) => i % 3 === 0).map((h: HourlyWeather) => (
              <div key={h.time} className="flex flex-col items-center min-w-[52px] p-1.5 rounded-xl bg-[#F2F2F7] dark:bg-[#2C2C2E] border border-transparent dark:border-white/[0.08] text-[10px] tabular-nums">
                <span className="text-neutral-500 dark:text-neutral-400 font-mono">{h.time}</span>
                <span className="text-sm my-0.5">{h.weatherIcon === 'sun' ? '☀️' : h.weatherIcon === 'cloud-rain' ? '🌧️' : '⛅'}</span>
                <span className="font-bold text-neutral-800 dark:text-neutral-200">{h.temp}°</span>
              </div>
            ))}
          </div>
        </div>
      )}

      {dayEvents.length === 0 && (
        <div className="px-4 py-3 rounded-2xl bg-white dark:bg-[#1C1C1E] border border-black/[0.06] dark:border-white/[0.08] flex items-center gap-2 text-xs text-neutral-500 dark:text-neutral-400">
          <CalendarIcon className="w-4 h-4 text-neutral-400 shrink-0 stroke-[1.75]" />
          <span>{ui.emptyDayNoEvents}</span>
        </div>
      )}

      {/* 24-Hour Timeline */}
      <div className="rounded-2xl bg-white dark:bg-[#1C1C1E] border border-black/[0.06] dark:border-white/[0.08] divide-y divide-black/[0.05] dark:divide-white/[0.08] overflow-hidden">
        {hours.map((hour) => {
          const hourStr = `${String(hour).padStart(2, '0')}:00`;
          const hourEvents = dayEvents.filter((e) => {
            if (e.isAllDay) return hour === 0;
            if (!e.startTime) return false;
            const h = parseInt(e.startTime.split(':')[0], 10);
            return h === hour;
          });

          return (
            <div
              key={hour}
              className="flex items-start min-h-[54px] p-2.5 transition-colors"
            >
              <div className="w-16 sm:w-20 font-mono tabular-nums text-xs font-semibold text-neutral-400 shrink-0 pt-0.5">
                {settings.use24HourFormat ? hourStr : formatTimeDisplay(hourStr, false)}
              </div>

              <div className="flex-1 flex flex-wrap gap-2">
                {hourEvents.map((evt) => {
                  const cat = categoryMap.get(evt.categoryId);
                  const color = evt.color || cat?.color || settings.accentColor;

                  return (
                    <div
                      key={evt.id}
                      onClick={() => onSelectEvent(evt)}
                      className="px-3 py-1.5 rounded-xl text-xs font-semibold flex items-center gap-2 cursor-pointer hover:opacity-90"
                      style={{
                        backgroundColor: `${color}1A`,
                        borderInlineStart: `3px solid ${color}`,
                        color,
                      }}
                    >
                      <span>{evt.title}</span>
                      {evt.location && <span className="text-[10px] opacity-70">📍 {evt.location}</span>}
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
