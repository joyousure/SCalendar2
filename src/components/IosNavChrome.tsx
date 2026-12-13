import React from 'react';
import { ChevronLeft, X } from 'lucide-react';

interface CircleBackButtonProps {
  onClick: () => void;
  ariaLabel?: string;
  title?: string;
  dataBack?: boolean;
  tone?: 'default' | 'overlay';
  className?: string;
}

/**
 * iOS 27.2 HIG ultra-minimal icon-only back button (zero background circle at rest, 44x44 hit target).
 */
export const CircleBackButton: React.FC<CircleBackButtonProps> = ({
  onClick,
  ariaLabel = '返回',
  title,
  dataBack = false,
  tone = 'default',
  className = '',
}) => {
  const posClass = /\b(absolute|fixed|sticky)\b/.test(className) ? '' : 'relative';
  return (
    <button
      type="button"
      data-back={dataBack ? 'true' : undefined}
      aria-label={ariaLabel}
      title={title || ariaLabel}
      onClick={onClick}
      className={`${posClass} w-8 h-8 rounded-full bg-transparent flex items-center justify-center transition-all active:scale-90 cursor-pointer shrink-0 after:content-[''] after:absolute after:-inset-[6px] after:rounded-full ${
        tone === 'overlay'
          ? 'text-white/85 hover:bg-white/[0.10] active:bg-white/[0.16]'
          : 'text-[#3A3A3C] dark:text-white/85 hover:bg-black/[0.04] dark:hover:bg-white/[0.08] active:bg-black/[0.06] dark:active:bg-white/[0.10]'
      } ${className}`}
    >
      <ChevronLeft className="w-[18px] h-[18px] stroke-[1.8] rtl:rotate-180" />
    </button>
  );
};

interface CircleCloseButtonProps {
  onClick: () => void;
  ariaLabel?: string;
  title?: string;
  dataBack?: boolean;
  tone?: 'default' | 'overlay';
  className?: string;
}

/**
 * iOS 27.2 HIG ultra-minimal icon-only close button (zero background circle at rest, 44x44 hit target).
 */
export const CircleCloseButton: React.FC<CircleCloseButtonProps> = ({
  onClick,
  ariaLabel = '关闭',
  title,
  dataBack = false,
  tone = 'default',
  className = '',
}) => {
  const posClass = /\b(absolute|fixed|sticky)\b/.test(className) ? '' : 'relative';
  return (
    <button
      type="button"
      data-back={dataBack ? 'true' : undefined}
      aria-label={ariaLabel}
      title={title || ariaLabel}
      onClick={onClick}
      className={`${posClass} w-8 h-8 rounded-full bg-transparent flex items-center justify-center transition-all active:scale-90 cursor-pointer shrink-0 after:content-[''] after:absolute after:-inset-[6px] after:rounded-full ${
        tone === 'overlay'
          ? 'text-white/85 hover:bg-white/[0.10] active:bg-white/[0.16]'
          : 'text-[#3A3A3C] dark:text-white/85 hover:bg-black/[0.04] dark:hover:bg-white/[0.08] active:bg-black/[0.06] dark:active:bg-white/[0.10]'
      } ${className}`}
    >
      <X className="w-[18px] h-[18px] stroke-[1.8]" />
    </button>
  );
};

interface PushHeaderProps {
  title: string;
  onBack: () => void;
  backAriaLabel?: string;
  backDataBack?: boolean;
  rightSlot?: React.ReactNode;
  subHeader?: React.ReactNode;
  className?: string;
}

/**
 * iOS 27.2 unified Push sub-page Liquid Glass sticky header.
 * Uses ultra-minimal `<` back icon (no "返回" label), 17px bold centered title, and flexible right slot.
 */
export const PushHeader: React.FC<PushHeaderProps> = ({
  title,
  onBack,
  backAriaLabel = '返回',
  backDataBack = false,
  rightSlot,
  subHeader,
  className = '',
}) => (
  <header
    className={`sticky top-0 z-30 shrink-0 pt-[var(--safe-top,env(safe-area-inset-top))] bg-[#F2F2F7]/78 dark:bg-black/78 backdrop-blur-2xl backdrop-saturate-[180%] border-b border-black/[0.06] dark:border-white/[0.08] transition-colors select-none ${className}`}
  >
    <div className="max-w-7xl mx-auto w-full px-3 sm:px-5 h-[48px] flex items-center justify-between gap-2">
      <div className="min-w-[32px] flex items-center justify-start shrink-0">
        <CircleBackButton
          onClick={onBack}
          ariaLabel={backAriaLabel}
          dataBack={backDataBack}
        />
      </div>

      <h1 className="flex-1 min-w-0 text-center text-[17px] font-bold tracking-tight text-neutral-950 dark:text-white truncate px-1">
        {title}
      </h1>

      <div className="min-w-[32px] flex items-center justify-end gap-1.5 shrink-0">
        {rightSlot}
      </div>
    </div>
    {subHeader && (
      <div className="max-w-7xl mx-auto w-full px-3 sm:px-5 pb-2.5">
        {subHeader}
      </div>
    )}
  </header>
);
