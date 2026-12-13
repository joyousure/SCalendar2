import React from 'react';
import { AppSettings } from '../types/calendar';
import { getTranslation, getExtraLabels } from '../utils/i18n';
import { ShieldCheck, HardDrive, WifiOff, EyeOff } from 'lucide-react';
import { CircleCloseButton } from './IosNavChrome';

interface PrivacyBadgeModalProps {
  isOpen: boolean;
  onClose: () => void;
  settings: AppSettings;
  eventCount: number;
}

export const PrivacyBadgeModal: React.FC<PrivacyBadgeModalProps> = ({
  isOpen,
  onClose,
  settings,
  eventCount,
}) => {
  const t = getTranslation(settings.language);
  const ui = getExtraLabels(settings.language);

  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-3 pt-[max(0.75rem,env(safe-area-inset-top))] pb-[max(0.75rem,env(safe-area-inset-bottom))] sm:p-5 bg-black/60 backdrop-blur-md select-none overflow-y-auto animate-modal-backdrop"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-full max-w-md max-h-[calc(100dvh-1.5rem-env(safe-area-inset-top)-env(safe-area-inset-bottom))] overflow-y-auto rounded-3xl bg-white dark:bg-[#1C1C1E] border border-black/[0.06] dark:border-white/[0.12] shadow-2xl p-5 sm:p-6 space-y-5 animate-modal-sheet" role="dialog" aria-modal="true">
        <div className="flex items-center justify-between border-b border-black/[0.06] dark:border-white/[0.08] pb-3">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-2xl bg-emerald-500/12 text-emerald-600 dark:text-emerald-400 flex items-center justify-center shrink-0">
              <ShieldCheck className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-base font-bold text-neutral-900 dark:text-neutral-100">
                {t.privacyGuaranteeTitle}
              </h3>
              <p className="text-[11px] text-emerald-600 dark:text-emerald-400 font-semibold">
                {t.privacyGuaranteeSubtitle}
              </p>
            </div>
          </div>
          <CircleCloseButton onClick={onClose} ariaLabel={t.cancel} dataBack />
        </div>

        <div className="space-y-3 text-xs text-neutral-600 dark:text-neutral-300">
          <div className="flex items-start gap-3 p-3.5 rounded-2xl bg-[#F2F2F7] dark:bg-[#2C2C2E]">
            <WifiOff className="w-4 h-4 text-neutral-600 dark:text-neutral-300 shrink-0 mt-0.5" />
            <div>
              <div className="font-bold text-neutral-900 dark:text-neutral-100">{t.privacyZeroRequestsTitle}</div>
              <div className="text-[11px] text-neutral-500 mt-0.5">{t.privacyZeroRequestsDesc}</div>
            </div>
          </div>

          <div className="flex items-start gap-3 p-3.5 rounded-2xl bg-[#F2F2F7] dark:bg-[#2C2C2E]">
            <HardDrive className="w-4 h-4 text-neutral-600 dark:text-neutral-300 shrink-0 mt-0.5" />
            <div>
              <div className="font-bold text-neutral-900 dark:text-neutral-100">{t.privacyLocalStorageTitle}</div>
              <div className="text-[11px] text-neutral-500 mt-0.5">
                {t.privacyLocalStorageDesc} ({ui.storedRecordsLabel.replace('{count}', String(eventCount))})
              </div>
            </div>
          </div>

          <div className="flex items-start gap-3 p-3.5 rounded-2xl bg-[#F2F2F7] dark:bg-[#2C2C2E]">
            <EyeOff className="w-4 h-4 text-neutral-600 dark:text-neutral-300 shrink-0 mt-0.5" />
            <div>
              <div className="font-bold text-neutral-900 dark:text-neutral-100">{t.privacyNoTrackingTitle}</div>
              <div className="text-[11px] text-neutral-500 mt-0.5">{t.privacyNoTrackingDesc}</div>
            </div>
          </div>
        </div>

        <button
          type="button"
          onClick={onClose}
          className="w-full min-h-[44px] py-2.5 rounded-full bg-[var(--ios-accent)] text-white text-xs font-bold shadow-md hover:brightness-110 active:scale-[0.98] transition-all cursor-pointer"
        >
          {t.privacyUnderstood}
        </button>
      </div>
    </div>
  );
};
