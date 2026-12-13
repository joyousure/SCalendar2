import React from 'react';
import { ActiveNotification, Language } from '../types/calendar';
import { getTranslation } from '../utils/i18n';
import { Bell, X } from 'lucide-react';

interface NotificationToastProps {
  notifications: ActiveNotification[];
  onDismiss: (id: string) => void;
  onOpenEvent: (eventId: string) => void;
  language: Language;
}

let sharedReminderCtx: AudioContext | null = null;

function getReminderAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  if (sharedReminderCtx) return sharedReminderCtx;
  const AudioCtx = window.AudioContext || window.webkitAudioContext;
  if (!AudioCtx) return null;
  sharedReminderCtx = new AudioCtx();
  return sharedReminderCtx;
}

export function playReminderSound(): void {
  try {
    const ctx = getReminderAudioContext();
    if (!ctx) return;
    if (ctx.state === 'suspended') {
      ctx.resume().catch(() => {});
    }
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(587.33, ctx.currentTime);
    osc.frequency.exponentialRampToValueAtTime(880, ctx.currentTime + 0.15);
    gain.gain.setValueAtTime(0.2, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.01, ctx.currentTime + 0.35);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.onended = () => {
      osc.disconnect();
      gain.disconnect();
    };
    osc.start();
    osc.stop(ctx.currentTime + 0.35);
  } catch {}
}

export const NotificationToast: React.FC<NotificationToastProps> = ({
  notifications,
  onDismiss,
  onOpenEvent,
  language,
}) => {
  const t = getTranslation(language);

  if (notifications.length === 0) return null;

  return (
    <div className="fixed top-[calc(env(safe-area-inset-top)+12px)] left-1/2 -translate-x-1/2 z-[120] flex flex-col gap-2 w-[min(92vw,390px)] pointer-events-none">
      {notifications.map((n) => (
        <div
          key={n.id}
          className="pointer-events-auto p-3.5 rounded-2xl bg-white/86 dark:bg-[#1C1C1E]/88 text-neutral-900 dark:text-[#F5F5F7] border border-black/10 dark:border-white/15 shadow-[0_14px_38px_rgba(0,0,0,0.18),inset_0_1px_0_rgba(255,255,255,0.75)] dark:shadow-[0_16px_44px_rgba(0,0,0,0.55),inset_0_1px_0_rgba(255,255,255,0.16)] backdrop-blur-2xl backdrop-saturate-180 flex items-start justify-between gap-3 animate-fade-in"
        >
          <div
            onClick={() => onOpenEvent(n.eventId)}
            className="flex items-start gap-3 cursor-pointer flex-1 min-w-0"
          >
            <div className="p-2 rounded-xl bg-[var(--ios-accent)] text-white shrink-0">
              <Bell className="w-4 h-4 animate-bounce" />
            </div>
            <div className="space-y-0.5 min-w-0">
              <div className="text-xs font-bold truncate">{n.title}</div>
              <div className="text-[11px] text-neutral-600 dark:text-neutral-300 line-clamp-2">{n.message}</div>
              <div className="text-[10px] text-neutral-400 font-mono tabular-nums">{n.timeString}</div>
            </div>
          </div>

          <button
            type="button"
            onClick={() => onDismiss(n.id)}
            aria-label={t.done}
            title={t.done}
            className="p-1 text-neutral-400 hover:text-neutral-900 dark:hover:text-white cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      ))}
    </div>
  );
};
