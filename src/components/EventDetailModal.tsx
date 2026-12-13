import React from 'react';
import { CalendarEvent, EventCategory, AppSettings } from '../types/calendar';
import { getTranslation } from '../utils/i18n';
import { getCategoryDisplayName } from '../utils/storage';
import {
  Calendar,
  Clock,
  MapPin,
  Copy,
  Trash2,
  CheckCircle2,
  Circle,
  Flag,
  Flame,
  Bell,
  Repeat,
  CheckSquare,
} from 'lucide-react';
import { CircleCloseButton } from './IosNavChrome';

interface EventDetailModalProps {
  event: CalendarEvent | null;
  categories: EventCategory[];
  settings: AppSettings;
  onClose: () => void;
  onDelete: (id: string) => void;
  onDuplicate: (event: CalendarEvent) => void;
  onUpdateEvent: (event: CalendarEvent) => void;
  onStartFocus?: (eventId: string) => void;
}

export const EventDetailModal: React.FC<EventDetailModalProps> = ({
  event,
  categories,
  settings,
  onClose,
  onDelete,
  onDuplicate,
  onUpdateEvent,
  onStartFocus,
}) => {
  const t = getTranslation(settings.language);

  if (!event) return null;

  const cat = categories.find((c) => c.id === event.categoryId);
  const color = event.color || cat?.color || settings.accentColor;

  const toggleChecklistItem = (itemId: string) => {
    if (!event.checklist) return;
    const updatedChecklist = event.checklist.map((item) =>
      item.id === itemId ? { ...item, completed: !item.completed } : item
    );
    onUpdateEvent({ ...event, checklist: updatedChecklist });
  };

  const toggleTaskCompletion = () => {
    const next = !event.isCompleted;
    onUpdateEvent({
      ...event,
      isCompleted: next,
      completedAt: next ? Date.now() : undefined,
    });
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-3 pt-[max(0.75rem,env(safe-area-inset-top))] pb-[max(0.75rem,env(safe-area-inset-bottom))] sm:p-5 bg-black/55 backdrop-blur-md select-none overflow-y-auto animate-modal-backdrop"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-full max-w-lg max-h-[calc(100dvh-1.5rem-env(safe-area-inset-top)-env(safe-area-inset-bottom))] overflow-y-auto rounded-3xl bg-white dark:bg-[#1C1C1E] border border-black/[0.08] dark:border-white/[0.12] shadow-2xl p-5 sm:p-6 space-y-5 animate-modal-sheet" role="dialog" aria-modal="true">
        {/* Top Header */}
        <div className="flex items-center justify-between border-b border-black/[0.06] dark:border-white/[0.08] pb-3">
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={toggleTaskCompletion}
              className="text-neutral-400 hover:text-emerald-500 cursor-pointer"
            >
              {event.isCompleted ? (
                <CheckCircle2 className="w-5 h-5 text-emerald-500 animate-check-pop" />
              ) : (
                <Circle className="w-5 h-5" />
              )}
            </button>
            <span
              className="inline-flex items-center gap-1.5 text-xs px-3 py-1 rounded-full font-bold bg-[#F2F2F7] dark:bg-[#2C2C2E] text-neutral-800 dark:text-neutral-100"
            >
              <span className="w-2 h-2 rounded-full shrink-0" style={{ backgroundColor: color }} />
              <span>{cat ? getCategoryDisplayName(cat, settings.language) : t.allCategories}</span>
            </span>
          </div>

          <CircleCloseButton onClick={onClose} ariaLabel={t.backButton} dataBack />
        </div>

        {/* Title */}
        <div>
          <h2 className={`text-lg sm:text-xl font-extrabold text-neutral-900 dark:text-[#F5F5F7] ${event.isCompleted ? 'line-through opacity-60' : ''}`}>
            {event.title}
          </h2>
          {event.priority && event.priority !== 'none' && (
            <div className="flex items-center gap-1 mt-1 text-xs text-orange-500 font-semibold">
              <Flag className="w-3.5 h-3.5 fill-current text-orange-500" />
              <span>{t.priorityLabel}: {event.priority}</span>
            </div>
          )}
        </div>

        {/* Date and Time Details */}
        <div className="space-y-2 p-3.5 rounded-2xl bg-[#F2F2F7] dark:bg-[#2C2C2E] border border-transparent dark:border-white/[0.08] text-xs tabular-nums">
          <div className="flex items-center gap-2 text-neutral-700 dark:text-neutral-300 font-medium">
            <Calendar className="w-4 h-4 text-blue-500 shrink-0" />
            <span>{event.startDate} {event.endDate !== event.startDate && `– ${event.endDate}`}</span>
          </div>

          {!event.isAllDay && event.startTime && (
            <div className="flex items-center gap-2 text-neutral-600 dark:text-neutral-400 font-mono">
              <Clock className="w-4 h-4 text-indigo-500 shrink-0" />
              <span>{event.startTime} - {event.endTime}</span>
            </div>
          )}

          {event.location && (
            <div className="flex items-center gap-2 text-neutral-600 dark:text-neutral-400">
              <MapPin className="w-4 h-4 text-rose-500 shrink-0" />
              <span>{event.location}</span>
            </div>
          )}

          {event.reminder && event.reminder !== 'none' && (
            <div className="flex items-center gap-2 text-neutral-600 dark:text-neutral-400">
              <Bell className="w-4 h-4 text-amber-500 shrink-0" />
              <span>
                {t.reminderAlert}:{' '}
                {event.reminder === 'at_time'
                  ? t.reminderAtTime
                  : event.reminder === '10m'
                  ? t.reminder10m
                  : event.reminder === '30m'
                  ? t.reminder30m
                  : event.reminder === '1h'
                  ? t.reminder1h
                  : event.reminder === '1d'
                  ? t.reminder1d
                  : event.reminder}
              </span>
            </div>
          )}

          {event.recurrence && event.recurrence !== 'none' && (
            <div className="flex items-center gap-2 text-neutral-600 dark:text-neutral-400">
              <Repeat className="w-4 h-4 text-teal-500 shrink-0" />
              <span>
                {t.repeat}:{' '}
                {event.recurrence === 'daily'
                  ? t.repeatDaily
                  : event.recurrence === 'weekly'
                  ? t.repeatWeekly
                  : event.recurrence === 'monthly'
                  ? t.repeatMonthly
                  : event.recurrence === 'yearly'
                  ? t.repeatYearly
                  : event.recurrence}
              </span>
            </div>
          )}
        </div>

        {/* Notes */}
        {event.description && (
          <div className="text-xs text-neutral-700 dark:text-neutral-300 whitespace-pre-wrap leading-relaxed p-3.5 rounded-2xl bg-[#F2F2F7] dark:bg-[#2C2C2E] border border-transparent dark:border-white/[0.08]">
            {event.description}
          </div>
        )}

        {/* Checklist */}
        {event.checklist && event.checklist.length > 0 && (
          <div className="space-y-1.5">
            <div className="text-xs font-bold text-neutral-500 flex items-center gap-1.5">
              <CheckSquare className="w-3.5 h-3.5 text-neutral-500" />
              <span>{t.checklist}</span>
            </div>
            <div className="space-y-1">
              {event.checklist.map((item) => (
                <div
                  key={item.id}
                  onClick={() => toggleChecklistItem(item.id)}
                  className="flex items-center gap-2 p-2.5 rounded-xl bg-[#F2F2F7] dark:bg-[#2C2C2E] text-xs cursor-pointer hover:opacity-90"
                >
                  {item.completed ? (
                    <CheckCircle2 className="w-4 h-4 text-emerald-500" />
                  ) : (
                    <Circle className="w-4 h-4 text-neutral-400" />
                  )}
                  <span className={item.completed ? 'line-through text-neutral-400' : 'text-neutral-800 dark:text-neutral-200'}>
                    {item.text}
                  </span>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Action Buttons */}
        <div className="flex items-center justify-between pt-3 border-t border-black/[0.06] dark:border-white/[0.08]">
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => {
                onDelete(event.id);
                onClose();
              }}
              className="w-9 h-9 rounded-full flex items-center justify-center bg-[#F2F2F7] dark:bg-[#2C2C2E] text-[#FF3B30] hover:opacity-85 cursor-pointer"
              title={t.deleteEvent}
              aria-label={t.deleteEvent}
            >
              <Trash2 className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => {
                onDuplicate(event);
                onClose();
              }}
              className="w-9 h-9 rounded-full flex items-center justify-center bg-[#F2F2F7] dark:bg-[#2C2C2E] text-neutral-600 dark:text-neutral-300 hover:opacity-85 cursor-pointer"
              title={t.duplicateEvent}
              aria-label={t.duplicateEvent}
            >
              <Copy className="w-4 h-4" />
            </button>
          </div>

          <div className="flex items-center gap-2">
            {onStartFocus && !event.isCompleted && (
              <button
                type="button"
                onClick={() => {
                  onStartFocus(event.id);
                  onClose();
                }}
                className="flex items-center gap-1.5 px-5 h-11 rounded-full bg-[var(--ios-accent)] text-white text-xs font-bold shadow-[inset_0_1px_0_rgba(255,255,255,0.22)] active:scale-[0.98] transition-all cursor-pointer"
              >
                <Flame className="w-3.5 h-3.5" />
                <span>{t.pomoStart}</span>
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
