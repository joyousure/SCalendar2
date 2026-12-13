import React, { useState, useRef, useEffect, useCallback } from 'react';
import { AppSettings } from '../types/calendar';
import { getTranslation, isRtlLanguage } from '../utils/i18n';
import { triggerHaptic } from '../utils/haptics';

export type MainNavTab = 'calendar' | 'agenda' | 'tools' | 'settings';

interface BottomDockProps {
  currentTab: MainNavTab;
  onTabChange: (tab: MainNavTab) => void;
  hideDock?: boolean;
  settings: AppSettings;
}

interface DockIconProps {
  active: boolean;
  className?: string;
}

const CalendarDockIcon: React.FC<DockIconProps> = ({ active, className = '' }) => (
  <svg
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth={active ? 2 : 1.75}
    strokeLinecap="round"
    strokeLinejoin="round"
    aria-hidden="true"
    className={className}
  >
    <rect x="3.5" y="5" width="17" height="15.5" rx="3" />
    <path d="M8 3.2V6.2" />
    <path d="M16 3.2V6.2" />
    <path d="M3.5 9.5H20.5" />
    <circle cx="8" cy="13" r="0.85" fill="currentColor" stroke="none" />
    <circle cx="12" cy="13" r="0.85" fill="currentColor" stroke="none" />
    <circle cx="16" cy="13" r="0.85" fill="currentColor" stroke="none" />
    <circle cx="8" cy="16.5" r="0.85" fill="currentColor" stroke="none" />
    <circle cx="12" cy="16.5" r="0.85" fill="currentColor" stroke="none" />
    <circle cx="16" cy="16.5" r="0.85" fill="currentColor" stroke="none" />
  </svg>
);

const FocusTargetDockIcon: React.FC<DockIconProps> = ({ active, className = '' }) => (
  <svg
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth={active ? 2 : 1.75}
    strokeLinecap="round"
    strokeLinejoin="round"
    aria-hidden="true"
    className={className}
  >
    <circle cx="12" cy="12" r="8.5" />
    <circle cx="12" cy="12" r="4.5" />
    <circle cx="12" cy="12" r="1.4" fill="currentColor" stroke="none" />
  </svg>
);

const ToolsDockIcon: React.FC<DockIconProps> = ({ active, className = '' }) => (
  <svg
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth={active ? 2 : 1.75}
    strokeLinecap="round"
    strokeLinejoin="round"
    aria-hidden="true"
    className={className}
  >
    <path d="M12 4L4.2 8.2L12 12.4L19.8 8.2L12 4Z" />
    <path d="M4.2 12.2L12 16.4L19.8 12.2" />
    <path d="M4.2 16L12 20.2L19.8 16" />
  </svg>
);

export const BottomDock: React.FC<BottomDockProps> = ({
  currentTab,
  onTabChange,
  hideDock = false,
  settings,
}) => {
  const t = getTranslation(settings.language);
  const isRtl = isRtlLanguage(settings.language);
  const hapticsEnabled = settings.enableHaptics !== false;

  // Interactive iOS 27.2 tab-bar horizontal scrub & spring droplet state
  const trackRef = useRef<HTMLDivElement | null>(null);
  const scrubPointerIdRef = useRef<number | null>(null);
  const scrubStartRef = useRef<{ x: number; y: number } | null>(null);
  const isScrubbingRef = useRef(false);
  const suppressTabClickRef = useRef(false);
  const lastScrubIdxRef = useRef<number | null>(null);
  const [scrubFraction, setScrubFraction] = useState<number | null>(null);
  const [scrubHoverIdx, setScrubHoverIdx] = useState<number | null>(null);
  const [dropletSeq, setDropletSeq] = useState(0);
  const prevTabRef = useRef<MainNavTab>(currentTab);

  useEffect(() => {
    if (prevTabRef.current !== currentTab) {
      prevTabRef.current = currentTab;
      setDropletSeq((s) => s + 1);
    }
  }, [currentTab]);

  const tabs: {
    id: MainNavTab;
    label: string;
    icon: React.ComponentType<DockIconProps>;
  }[] = [
    { id: 'calendar', label: t.navCalendar, icon: CalendarDockIcon },
    { id: 'agenda', label: t.navAgenda, icon: FocusTargetDockIcon },
    { id: 'tools', label: t.navTools, icon: ToolsDockIcon },
  ];

  const activeIndex = tabs.findIndex((tab) => tab.id === currentTab);
  const displayIndex = scrubFraction !== null ? scrubFraction : activeIndex;
  const highlightedIndex = scrubHoverIdx !== null ? scrubHoverIdx : activeIndex;

  const computeScrubMetrics = useCallback(
    (clientX: number) => {
      const el = trackRef.current;
      if (!el) return null;
      const rect = el.getBoundingClientRect();
      if (rect.width <= 0) return null;
      const relX = (clientX - rect.left) / rect.width;
      const directional = isRtl ? 1 - relX : relX;
      const clampedFrac = Math.max(0, Math.min(tabs.length - 1, directional * tabs.length - 0.5));
      const nearestIdx = Math.max(0, Math.min(tabs.length - 1, Math.round(clampedFrac)));
      return { clampedFrac, nearestIdx };
    },
    [isRtl, tabs.length]
  );

  const handleTrackPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    scrubPointerIdRef.current = e.pointerId;
    scrubStartRef.current = { x: e.clientX, y: e.clientY };
    isScrubbingRef.current = false;
    suppressTabClickRef.current = false;
  };

  const handleTrackPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (scrubPointerIdRef.current !== e.pointerId || !scrubStartRef.current) return;
    const dx = e.clientX - scrubStartRef.current.x;
    const dy = e.clientY - scrubStartRef.current.y;

    if (!isScrubbingRef.current) {
      if (Math.abs(dx) < 8 || Math.abs(dy) > Math.abs(dx) * 1.3) return;
      isScrubbingRef.current = true;
      suppressTabClickRef.current = true;
      lastScrubIdxRef.current = activeIndex >= 0 ? activeIndex : 0;
      try {
        e.currentTarget.setPointerCapture(e.pointerId);
      } catch {}
    }

    const metrics = computeScrubMetrics(e.clientX);
    if (!metrics) return;
    setScrubFraction(metrics.clampedFrac);
    setScrubHoverIdx(metrics.nearestIdx);

    if (lastScrubIdxRef.current !== metrics.nearestIdx) {
      lastScrubIdxRef.current = metrics.nearestIdx;
      triggerHaptic('selection', hapticsEnabled);
    }
  };

  const finishScrub = (e: React.PointerEvent<HTMLDivElement>, commit: boolean) => {
    if (scrubPointerIdRef.current !== e.pointerId) return;
    const wasScrubbing = isScrubbingRef.current;
    const metrics = wasScrubbing && commit ? computeScrubMetrics(e.clientX) : null;

    scrubPointerIdRef.current = null;
    scrubStartRef.current = null;
    isScrubbingRef.current = false;
    lastScrubIdxRef.current = null;
    setScrubFraction(null);
    setScrubHoverIdx(null);

    try {
      if (e.currentTarget.hasPointerCapture(e.pointerId)) {
        e.currentTarget.releasePointerCapture(e.pointerId);
      }
    } catch {}

    if (wasScrubbing && metrics) {
      const targetTab = tabs[metrics.nearestIdx];
      if (targetTab) {
        onTabChange(targetTab.id);
      }
      window.setTimeout(() => {
        suppressTabClickRef.current = false;
      }, 60);
    } else {
      suppressTabClickRef.current = false;
    }
  };

  const scrollActiveViewToTop = () => {
    const mainEl = document.querySelector('main');
    if (mainEl) {
      const scrollable = mainEl.querySelector<HTMLElement>('.overflow-y-auto');
      if (scrollable && scrollable.scrollTop > 0) {
        scrollable.scrollTo({ top: 0, behavior: 'smooth' });
        return;
      }
    }
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleTabActivate = (tabId: MainNavTab) => {
    if (suppressTabClickRef.current) {
      suppressTabClickRef.current = false;
      return;
    }
    if (tabId === currentTab) {
      scrollActiveViewToTop();
    }
    onTabChange(tabId);
  };

  const isScrubbing = scrubFraction !== null;

  return (
    <nav
      aria-label="Bottom Navigation"
      aria-hidden={hideDock}
      className={`fixed inset-x-4 bottom-[calc(10px+env(safe-area-inset-bottom))] mx-auto max-w-[440px] z-40 select-none transition-all duration-240 ease-[cubic-bezier(0.32,0.72,0,1)] [@media(orientation:landscape)_and_(max-height:500px)]:inset-y-0 [@media(orientation:landscape)_and_(max-height:500px)]:inset-x-auto [@media(orientation:landscape)_and_(max-height:500px)]:start-0 [@media(orientation:landscape)_and_(max-height:500px)]:w-[76px] [@media(orientation:landscape)_and_(max-height:500px)]:h-[100dvh] [@media(orientation:landscape)_and_(max-height:500px)]:max-w-none [@media(orientation:landscape)_and_(max-height:500px)]:mx-0 ${
        hideDock
          ? 'pointer-events-none opacity-0 translate-y-[120%] [@media(orientation:landscape)_and_(max-height:500px)]:translate-y-0 [@media(orientation:landscape)_and_(max-height:500px)]:-translate-x-full'
          : 'pointer-events-auto opacity-100 translate-y-0 [@media(orientation:landscape)_and_(max-height:500px)]:translate-x-0'
      }`}
    >
      <div className="w-full h-full px-1.5 py-1.5 rounded-full bg-white/65 dark:bg-[#1C1C1E]/65 backdrop-blur-3xl backdrop-saturate-[200%] border border-white/70 dark:border-white/[0.14] shadow-[0_12px_36px_rgba(0,0,0,0.12),inset_0_1px_1px_rgba(255,255,255,0.9)] dark:shadow-[0_16px_42px_rgba(0,0,0,0.58),inset_0_1px_0_rgba(255,255,255,0.16)] [@media(orientation:landscape)_and_(max-height:500px)]:rounded-none [@media(orientation:landscape)_and_(max-height:500px)]:px-1.5 [@media(orientation:landscape)_and_(max-height:500px)]:py-3 [@media(orientation:landscape)_and_(max-height:500px)]:flex [@media(orientation:landscape)_and_(max-height:500px)]:flex-col [@media(orientation:landscape)_and_(max-height:500px)]:justify-center [@media(orientation:landscape)_and_(max-height:500px)]:border-0 [@media(orientation:landscape)_and_(max-height:500px)]:border-e [@media(orientation:landscape)_and_(max-height:500px)]:border-black/[0.08] [@media(orientation:landscape)_and_(max-height:500px)]:dark:border-white/[0.12] [@media(orientation:landscape)_and_(max-height:500px)]:shadow-none transition-colors">
        <div
          ref={trackRef}
          role="tablist"
          onPointerDown={handleTrackPointerDown}
          onPointerMove={handleTrackPointerMove}
          onPointerUp={(e) => finishScrub(e, true)}
          onPointerCancel={(e) => finishScrub(e, false)}
          className="relative w-full grid grid-cols-3 [@media(orientation:landscape)_and_(max-height:500px)]:grid-cols-1 [@media(orientation:landscape)_and_(max-height:500px)]:grid-rows-3 [@media(orientation:landscape)_and_(max-height:500px)]:h-full [@media(orientation:landscape)_and_(max-height:500px)]:max-h-[260px] [@media(orientation:landscape)_and_(max-height:500px)]:gap-1.5 items-center touch-pan-y"
        >
          {/* Floating Liquid-Glass Droplet Slider (Portrait Pill Dock) */}
          {displayIndex >= 0 && (
            <div
              aria-hidden="true"
              style={{
                transform: `translate3d(${(isRtl ? -1 : 1) * displayIndex * 100}%, 0, 0)`,
              }}
              className={`pointer-events-none absolute inset-y-0 [@media(orientation:landscape)_and_(max-height:500px)]:hidden ${
                isRtl ? 'right-0' : 'left-0'
              } w-1/3 ${
                isScrubbing
                  ? 'transition-none'
                  : 'transition-transform duration-[380ms] ease-[cubic-bezier(0.34,1.45,0.64,1)]'
              }`}
            >
              <div
                key={dropletSeq}
                className={`w-full h-full rounded-full transition-transform duration-150 ${
                  dropletSeq > 0 ? 'animate-dock-droplet' : ''
                } ${
                  isScrubbing
                    ? 'scale-[1.05] bg-black/[0.07] dark:bg-white/[0.14] border border-black/[0.06] dark:border-white/[0.18] shadow-[inset_0_1px_0_rgba(255,255,255,0.75)] dark:shadow-[inset_0_1px_0_rgba(255,255,255,0.16)]'
                    : 'scale-100 bg-black/[0.055] dark:bg-white/[0.11] border border-black/[0.04] dark:border-white/[0.12] shadow-[inset_0_1px_0_rgba(255,255,255,0.7)] dark:shadow-[inset_0_1px_0_rgba(255,255,255,0.14)]'
                }`}
              />
            </div>
          )}

          {tabs.map((tab, idx) => {
            const Icon = tab.icon;
            const isSelected = highlightedIndex === idx;

            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                tabIndex={hideDock ? -1 : 0}
                aria-selected={currentTab === tab.id}
                onClick={() => handleTabActivate(tab.id)}
                className={`relative z-10 group flex flex-col items-center justify-center min-h-[46px] [@media(orientation:landscape)_and_(max-height:500px)]:min-h-0 [@media(orientation:landscape)_and_(max-height:500px)]:h-full py-1 px-1.5 [@media(orientation:landscape)_and_(max-height:500px)]:px-1 rounded-full [@media(orientation:landscape)_and_(max-height:500px)]:rounded-2xl cursor-pointer active:scale-[0.94] transition-all duration-150 ${
                  isSelected
                    ? '[@media(orientation:landscape)_and_(max-height:500px)]:bg-black/[0.06] dark:[@media(orientation:landscape)_and_(max-height:500px)]:bg-white/[0.12]'
                    : ''
                }`}
              >
                <span
                  className={`flex items-center justify-center transition-transform duration-200 ease-[cubic-bezier(0.32,0.72,0,1)] ${
                    isSelected
                      ? 'scale-[1.06] text-[var(--ios-accent)]'
                      : 'text-[#636366] dark:text-[#98989D] group-hover:text-neutral-900 dark:group-hover:text-white'
                  }`}
                >
                  <Icon
                    active={isSelected}
                    className="w-[21px] h-[21px] [@media(orientation:landscape)_and_(max-height:500px)]:w-[19px] [@media(orientation:landscape)_and_(max-height:500px)]:h-[19px]"
                  />
                </span>
                <span
                  className={`text-[10.5px] [@media(orientation:landscape)_and_(max-height:500px)]:text-[10px] tracking-tight mt-0.5 leading-tight whitespace-nowrap truncate max-w-full transition-colors duration-150 ${
                    isSelected
                      ? 'font-semibold text-[var(--ios-accent)]'
                      : 'font-medium text-[#636366] dark:text-[#98989D] group-hover:text-neutral-900 dark:group-hover:text-white'
                  }`}
                >
                  {tab.label}
                </span>
              </button>
            );
          })}
        </div>
      </div>
    </nav>
  );
};
