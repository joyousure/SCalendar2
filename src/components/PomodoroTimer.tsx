import React, { useEffect, useState } from 'react';
import { CalendarEvent, AppSettings, AmbientSoundType } from '../types/calendar';
import { getTranslation } from '../utils/i18n';
import { getTodoFocusLabels } from '../utils/todoFocusI18n';
import {
  pomodoroController,
  usePomodoroTimerState,
} from '../utils/pomodoroController';
import {
  Play,
  Pause,
  RotateCcw,
  SkipForward,
  Volume2,
  ListTodo,
  ShieldAlert,
  ArrowUpRight,
} from 'lucide-react';
import { CircleCloseButton } from './IosNavChrome';

interface PomodoroTimerProps {
  events: CalendarEvent[];
  onUpdateEvent: (event: CalendarEvent) => void;
  settings: AppSettings;
  activeTaskId?: string;
  onSelectTask?: (taskId: string) => void;
  onOpenFullFocus?: (taskId?: string) => void;
  onCloseSheet?: () => void;
  isTopBackLayer?: boolean;
  compactSheet?: boolean;
  headerTouchHandlers?: {
    onTouchStart: (e: React.TouchEvent<HTMLElement>) => void;
    onTouchMove: (e: React.TouchEvent<HTMLElement>) => void;
    onTouchEnd: (e: React.TouchEvent<HTMLElement>) => void;
    onTouchCancel: () => void;
  };
}

export const PomodoroTimer: React.FC<PomodoroTimerProps> = ({
  events,
  onUpdateEvent,
  settings,
  activeTaskId,
  onSelectTask,
  onOpenFullFocus,
  onCloseSheet,
  isTopBackLayer = false,
  compactSheet = false,
  headerTouchHandlers,
}) => {
  const t = getTranslation(settings.language);
  const tf = getTodoFocusLabels(settings.language);
  const isZh = settings.language === 'zh-CN' || settings.language === 'zh-TW';

  const snap = usePomodoroTimerState();
  const [customInput, setCustomInput] = useState<string>(String(snap.customWorkMinutes));

  useEffect(() => {
    setCustomInput(String(snap.customWorkMinutes));
  }, [snap.customWorkMinutes]);

  useEffect(() => {
    if (activeTaskId) {
      const target = events.find((e) => e.id === activeTaskId);
      pomodoroController.bindTask(activeTaskId, target?.title);
    }
  }, [activeTaskId, events]);

  useEffect(() => {
    return pomodoroController.onWorkSessionComplete((completedTaskId) => {
      if (!completedTaskId) return;
      const target = events.find((e) => e.id === completedTaskId);
      if (target) {
        onUpdateEvent({
          ...target,
          completedPomodoros: (target.completedPomodoros || 0) + 1,
          updatedAt: Date.now(),
        });
      }
    });
  }, [events, onUpdateEvent]);

  const activeTask = events.find((e) => e.id === snap.taskId);
  const minutes = Math.floor(snap.remainingSeconds / 60);
  const seconds = snap.remainingSeconds % 60;
  const timeFormatted = `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;
  const progressPercent =
    ((snap.durationSeconds - snap.remainingSeconds) / Math.max(1, snap.durationSeconds)) * 100;

  const incompleteTasks = events.filter(
    (e) =>
      (!e.recordType || e.recordType === 'task') &&
      !e.isCompleted &&
      !e.isInTrash &&
      !e.isDeleted &&
      !e.isWontDo &&
      e.kind !== 'note' &&
      !e.id.startsWith('evt-acc-') &&
      e.categoryId !== 'cat-expense' &&
      e.categoryId !== 'cat-income'
  );

  const applyCustomMinutes = () => {
    const parsed = parseInt(customInput, 10);
    if (Number.isFinite(parsed) && parsed >= 1 && parsed <= 120) {
      pomodoroController.setCustomWorkMinutes(parsed);
    }
  };

  return (
    <div
      className={`relative transition-all duration-300 ${
        compactSheet
          ? 'rounded-t-3xl sm:rounded-3xl flex flex-col max-h-[90dvh] overflow-hidden'
          : 'rounded-3xl p-5 sm:p-6'
      } bg-white/95 dark:bg-[#1C1C1E]/95 [.amoled-mode_&]:bg-black backdrop-blur-2xl border border-black/[0.08] dark:border-white/[0.08] shadow-xl`}
    >
      {/* Grab Handle & Header Bar (Exclusive Swipe-Down Region in Sheet Mode) */}
      <div
        {...(compactSheet ? headerTouchHandlers : {})}
        className={
          compactSheet
            ? 'shrink-0 px-4 pt-3 sm:px-5 sm:pt-4 select-none cursor-grab active:cursor-grabbing'
            : ''
        }
      >
        {compactSheet && (
          <div className="w-10 h-1 rounded-full bg-neutral-300 dark:bg-neutral-700 mx-auto mb-3" />
        )}

        {/* Top Header */}
        <div className="w-full flex items-center justify-between gap-2 pb-3 border-b border-neutral-200/70 dark:border-white/10">
          <div className="flex items-center gap-2.5 min-w-0">
            <h2 className="text-sm sm:text-base font-bold text-neutral-900 dark:text-neutral-100 flex items-center gap-2 truncate">
              <span>🍅 {t.pomodoroTitle}</span>
              <span className="text-xs text-rose-600 dark:text-rose-400 font-mono tabular-nums">
                {snap.todayMinutes}m · {snap.todayCount}
              </span>
            </h2>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            {onOpenFullFocus && (
              <button
                type="button"
                onClick={() => onOpenFullFocus(snap.taskId)}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-neutral-100 dark:bg-white/[0.08] hover:bg-neutral-200 dark:hover:bg-white/[0.14] text-xs font-semibold text-neutral-700 dark:text-neutral-200 transition-colors cursor-pointer whitespace-nowrap"
              >
                <span>{tf.openFocusStudio}</span>
                <ArrowUpRight className="w-3.5 h-3.5" />
              </button>
            )}
            {onCloseSheet && (
              <CircleCloseButton
                onClick={onCloseSheet}
                ariaLabel="关闭"
                dataBack={isTopBackLayer}
              />
            )}
          </div>
        </div>
      </div>

      {/* Scrollable Body (Isolated from Swipe-Down Close, Safe-Area Bottom Clearance) */}
      <div
        className={
          compactSheet
            ? 'flex-1 min-h-0 overflow-y-auto overscroll-contain px-4 pt-3.5 pb-[calc(1.25rem+env(safe-area-inset-bottom))] sm:px-5 sm:pb-5'
            : ''
        }
      >
        {/* Mode Switcher Tabs (Clean Single-Word Labels, Centered Zero-Ellipsis) */}
        <div className={`flex items-center justify-center gap-2 ${compactSheet ? 'mb-3.5' : 'my-3.5'}`}>
          <div className="grid grid-cols-3 p-1 rounded-xl bg-neutral-100 dark:bg-white/[0.06] border border-neutral-200/70 dark:border-white/10 w-full max-w-md">
            <button
              type="button"
              onClick={() => pomodoroController.switchMode('work')}
              className={`px-1.5 sm:px-2.5 py-1.5 rounded-lg text-xs text-center whitespace-nowrap transition-colors cursor-pointer ${
                snap.mode === 'work'
                  ? 'bg-white dark:bg-neutral-800 text-rose-600 dark:text-rose-400 font-bold shadow-xs'
                  : 'text-neutral-600 dark:text-neutral-400 hover:text-neutral-900 dark:hover:text-neutral-100 font-semibold'
              }`}
            >
              {t.pomoWork}
            </button>
            <button
              type="button"
              onClick={() => pomodoroController.switchMode('short_break')}
              className={`px-1.5 sm:px-2.5 py-1.5 rounded-lg text-xs text-center whitespace-nowrap transition-colors cursor-pointer ${
                snap.mode === 'short_break'
                  ? 'bg-white dark:bg-neutral-800 text-emerald-600 dark:text-emerald-400 font-bold shadow-xs'
                  : 'text-neutral-600 dark:text-neutral-400 hover:text-neutral-900 dark:hover:text-neutral-100 font-semibold'
              }`}
            >
              {t.pomoShortBreak}
            </button>
            <button
              type="button"
              onClick={() => pomodoroController.switchMode('long_break')}
              className={`px-1.5 sm:px-2.5 py-1.5 rounded-lg text-xs text-center whitespace-nowrap transition-colors cursor-pointer ${
                snap.mode === 'long_break'
                  ? 'bg-white dark:bg-neutral-800 text-blue-600 dark:text-blue-400 font-bold shadow-xs'
                  : 'text-neutral-600 dark:text-neutral-400 hover:text-neutral-900 dark:hover:text-neutral-100 font-semibold'
              }`}
            >
              {t.pomoLongBreak}
            </button>
          </div>
        </div>

      {/* Custom Focus Duration Presets */}
      {!snap.isRunning && snap.mode === 'work' && (
        <div className="flex items-center justify-center gap-1.5 flex-wrap mb-3">
          {[15, 25, 45, 60].map((mins) => (
            <button
              key={mins}
              type="button"
              onClick={() => pomodoroController.setCustomWorkMinutes(mins)}
              className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold border tabular-nums cursor-pointer transition-colors ${
                snap.customWorkMinutes === mins
                  ? 'bg-orange-500/15 border-orange-500/40 text-orange-600 dark:text-orange-300'
                  : 'border-neutral-200/80 dark:border-white/10 text-neutral-600 dark:text-neutral-300 hover:bg-neutral-100 dark:hover:bg-white/10'
              }`}
            >
              {mins}m
            </button>
          ))}
          <div className="inline-flex items-center gap-1">
            <input
              type="number"
              min={1}
              max={120}
              value={customInput}
              onChange={(e) => setCustomInput(e.target.value)}
              onBlur={applyCustomMinutes}
              onKeyDown={(e) => {
                if (e.key === 'Enter') applyCustomMinutes();
              }}
              aria-label={isZh ? '自定义专注分钟数' : 'Custom focus minutes'}
              className="w-14 rounded-lg border border-black/[0.08] dark:border-white/[0.08] bg-[#F2F2F7] dark:bg-[#2C2C2E] px-1.5 py-1 text-center text-base sm:text-xs font-semibold tabular-nums text-neutral-800 dark:text-neutral-200 focus:outline-none focus:border-[var(--ios-accent)]"
            />
            <span className="text-[11px] text-neutral-400">{isZh ? '分' : 'm'}</span>
          </div>
        </div>
      )}

      {/* Linked Task Selector */}
      <div className="w-full max-w-md mx-auto mb-3">
        <div className="flex items-center gap-2 p-2 px-3 rounded-xl bg-neutral-50 dark:bg-neutral-800/60 border border-neutral-200/80 dark:border-neutral-700/60 text-xs">
          <ListTodo className="w-4 h-4 text-orange-500 shrink-0" />
          <select
            value={snap.taskId || ''}
            onChange={(e) => {
              const val = e.target.value || undefined;
              const found = events.find((item) => item.id === val);
              pomodoroController.bindTask(val, found?.title);
              if (onSelectTask && val) onSelectTask(val);
            }}
            className="flex-1 bg-transparent text-neutral-800 dark:text-neutral-200 focus:outline-none truncate font-medium"
          >
            <option value="">{t.pomoNoTask}</option>
            {incompleteTasks.map((tItem) => (
              <option key={tItem.id} value={tItem.id}>
                {tItem.title} {tItem.completedPomodoros ? `(${tItem.completedPomodoros}🍅)` : ''}
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* Main Circular Countdown Display */}
      <div className="relative my-2 flex flex-col items-center justify-center">
        <div className="relative w-44 sm:w-52 h-44 sm:h-52 rounded-full flex items-center justify-center">
          <svg className="w-full h-full -rotate-90" viewBox="0 0 100 100">
            <circle
              cx="50"
              cy="50"
              r="44"
              className="text-neutral-200 dark:text-neutral-800"
              strokeWidth="5"
              stroke="currentColor"
              fill="transparent"
            />
            <circle
              cx="50"
              cy="50"
              r="44"
              className={`transition-all duration-500 ${
                snap.mode === 'work'
                  ? 'text-rose-600'
                  : snap.mode === 'short_break'
                  ? 'text-emerald-600'
                  : 'text-blue-600'
              }`}
              strokeWidth="5"
              strokeDasharray={276.46}
              strokeDashoffset={276.46 - (276.46 * progressPercent) / 100}
              strokeLinecap="round"
              stroke="currentColor"
              fill="transparent"
            />
          </svg>

          <div className="absolute inset-0 flex flex-col items-center justify-center text-center px-4">
            <span className="text-4xl font-bold font-mono tracking-tight text-neutral-900 dark:text-neutral-100 tabular-nums">
              {timeFormatted}
            </span>
            <span className="text-[11px] font-semibold text-neutral-500 dark:text-neutral-400 mt-1">
              {snap.mode === 'work'
                ? t.pomoWork
                : snap.mode === 'short_break'
                ? t.pomoShortBreak
                : t.pomoLongBreak}
            </span>
            {activeTask && (
              <span className="text-[11px] font-semibold text-rose-600 dark:text-rose-400 max-w-[140px] truncate mt-0.5">
                {activeTask.title}
              </span>
            )}
          </div>
        </div>

        {/* Primary Controls */}
        <div className="flex items-center gap-3 mt-3">
          <button
            type="button"
            onClick={() => pomodoroController.reset()}
            className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl bg-neutral-100 dark:bg-neutral-800 text-neutral-600 dark:text-neutral-300 hover:bg-neutral-200 dark:hover:bg-neutral-700 transition-colors cursor-pointer"
            title={t.pomoReset}
          >
            <RotateCcw className="w-4.5 h-4.5" />
          </button>

          <button
            type="button"
            onClick={() => pomodoroController.toggleStartPause()}
            className={`min-h-[44px] px-7 py-2.5 rounded-xl text-white font-bold flex items-center gap-2 transition-transform active:scale-[0.98] text-sm cursor-pointer ${
              snap.isRunning
                ? 'bg-amber-600 hover:bg-amber-700'
                : snap.mode === 'work'
                ? 'bg-rose-600 hover:bg-rose-700'
                : 'bg-emerald-600 hover:bg-emerald-700'
            }`}
          >
            {snap.isRunning ? (
              <>
                <Pause className="w-4.5 h-4.5" />
                <span>{t.pomoPause}</span>
              </>
            ) : (
              <>
                <Play className="w-4.5 h-4.5 fill-white" />
                <span>{t.pomoStart}</span>
              </>
            )}
          </button>

          <button
            type="button"
            onClick={() => pomodoroController.completeNow()}
            disabled={snap.isRunning && snap.strictMode}
            className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl bg-neutral-100 dark:bg-neutral-800 text-neutral-600 dark:text-neutral-300 hover:bg-neutral-200 dark:hover:bg-neutral-700 transition-colors cursor-pointer disabled:opacity-40"
            title={t.done}
          >
            <SkipForward className="w-4.5 h-4.5" />
          </button>
        </div>
      </div>

      {/* Ambient Sound & Strict Mode Controls */}
      <div className="w-full pt-3 mt-3 border-t border-neutral-200/70 dark:border-white/10 flex flex-col sm:flex-row items-center justify-between gap-2.5 text-xs">
        <div className="flex items-center gap-1.5 overflow-x-auto max-w-full pb-1 sm:pb-0">
          <span className="text-neutral-500 font-medium shrink-0">{t.ambientSoundLabel}:</span>
          {[
            { id: 'none' as AmbientSoundType, label: t.priorityNone || 'Off' },
            { id: 'rain' as AmbientSoundType, label: t.ambientRain || 'Rain' },
            { id: 'waves' as AmbientSoundType, label: t.ambientWaves || 'Waves' },
            { id: 'forest' as AmbientSoundType, label: t.ambientForest || 'Forest' },
            { id: 'cafe' as AmbientSoundType, label: t.ambientCafe || 'Cafe' },
            { id: 'campfire' as AmbientSoundType, label: t.ambientCampfire || 'Campfire' },
            { id: 'whitenoise' as AmbientSoundType, label: t.ambientWhiteNoise || 'White' },
          ].map((snd) => (
            <button
              key={snd.id}
              type="button"
              onClick={() => pomodoroController.setAmbientSound(snd.id)}
              className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold whitespace-nowrap transition-colors cursor-pointer ${
                snap.ambientSound === snd.id
                  ? 'bg-[var(--ios-accent)] text-white shadow-xs'
                  : 'bg-[#F2F2F7] dark:bg-[#2C2C2E] text-neutral-600 dark:text-neutral-300 hover:bg-neutral-200 dark:hover:bg-[#3A3A3C]'
              }`}
            >
              {snd.label}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-3 shrink-0">
          {snap.ambientSound !== 'none' && (
            <div className="flex items-center gap-1.5">
              <Volume2 className="w-3.5 h-3.5 text-neutral-400" />
              <input
                type="range"
                min="0.05"
                max="1"
                step="0.05"
                value={snap.ambientVolume}
                onChange={(e) => pomodoroController.setAmbientVolume(parseFloat(e.target.value))}
                className="w-16 accent-rose-600"
              />
            </div>
          )}

          <button
            type="button"
            onClick={() => pomodoroController.setStrictMode(!snap.strictMode)}
            className={`flex items-center gap-1 px-2.5 py-1 rounded-lg font-semibold transition-colors cursor-pointer ${
              snap.strictMode
                ? 'bg-rose-500/15 text-rose-600 dark:text-rose-400 border border-rose-500/30'
                : 'text-neutral-500 hover:text-neutral-900 dark:hover:text-neutral-100'
            }`}
          >
            <ShieldAlert className="w-3.5 h-3.5" />
            <span>{t.strictModeLabel}</span>
          </button>
        </div>
      </div>
      </div>
    </div>
  );
};
