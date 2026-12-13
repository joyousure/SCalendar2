import React, { useCallback, useEffect, useRef, useState } from 'react';

// -----------------------------------------------------------------------------
// 1. Dual-Target Portal Theme Sync (Synchronous Frame-1 Probe + MutationObserver)
// -----------------------------------------------------------------------------

export interface PortalThemeFlags {
  isDark: boolean;
  isAmoled: boolean;
}

export function detectPortalThemeFlags(): PortalThemeFlags {
  if (typeof document === 'undefined') {
    return { isDark: false, isAmoled: false };
  }
  const html = document.documentElement;
  const body = document.body;
  const isDark =
    html.classList.contains('dark') ||
    (body ? body.classList.contains('dark') : false) ||
    Boolean(document.querySelector('.dark'));
  const isAmoled =
    html.classList.contains('amoled-mode') ||
    (body ? body.classList.contains('amoled-mode') : false) ||
    Boolean(document.querySelector('.amoled-mode'));
  return { isDark, isAmoled };
}

export function usePortalThemeSync(active: boolean = true): PortalThemeFlags {
  const [flags, setFlags] = useState<PortalThemeFlags>(() => detectPortalThemeFlags());

  useEffect(() => {
    if (!active || typeof document === 'undefined') return;

    const sync = () => {
      const next = detectPortalThemeFlags();
      setFlags((prev) =>
        prev.isDark === next.isDark && prev.isAmoled === next.isAmoled ? prev : next
      );
    };

    sync();

    const observer = new MutationObserver(sync);
    observer.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ['class'],
    });
    if (document.body) {
      observer.observe(document.body, {
        attributes: true,
        attributeFilter: ['class'],
      });
    }

    return () => {
      observer.disconnect();
    };
  }, [active]);

  return flags;
}

// -----------------------------------------------------------------------------
// 2. Symmetric Reference-Counted Body Scroll Lock + Active Keyboard Blur
// -----------------------------------------------------------------------------

let activeScrollLocks = 0;
let savedBodyOverflow: string | null = null;
let savedHtmlOverflow: string | null = null;

function acquireBodyScrollLock(): void {
  if (typeof document === 'undefined') return;
  if (activeScrollLocks === 0) {
    savedBodyOverflow = document.body ? document.body.style.overflow : null;
    savedHtmlOverflow = document.documentElement.style.overflow;
    if (document.body) {
      document.body.style.overflow = 'hidden';
    }
    document.documentElement.style.overflow = 'hidden';
  }
  activeScrollLocks += 1;
}

function releaseBodyScrollLock(): void {
  if (typeof document === 'undefined') return;
  if (activeScrollLocks <= 0) {
    activeScrollLocks = 0;
    return;
  }
  activeScrollLocks -= 1;
  if (activeScrollLocks === 0) {
    if (document.body) {
      document.body.style.overflow = savedBodyOverflow ?? '';
    }
    document.documentElement.style.overflow = savedHtmlOverflow ?? '';
    savedBodyOverflow = null;
    savedHtmlOverflow = null;
  }
}

export function useBodyScrollLock(locked: boolean): void {
  const hasLockedRef = useRef(false);

  useEffect(() => {
    if (locked) {
      if (!hasLockedRef.current) {
        hasLockedRef.current = true;
        acquireBodyScrollLock();
      }
      return () => {
        if (hasLockedRef.current) {
          hasLockedRef.current = false;
          releaseBodyScrollLock();
        }
      };
    }

    if (hasLockedRef.current) {
      hasLockedRef.current = false;
      releaseBodyScrollLock();
    }
    return undefined;
  }, [locked]);
}

export function blurActiveElement(): void {
  if (typeof document === 'undefined') return;
  try {
    const el = document.activeElement as HTMLElement | null;
    if (el && typeof el.blur === 'function') {
      el.blur();
    }
  } catch {
    // ignore focus/blur edge cases
  }
}

// -----------------------------------------------------------------------------
// 3. Global 150ms Back-Action Throttle (Prevents single press closing 2 layers)
// -----------------------------------------------------------------------------

let lastBackActionTs = 0;

export function consumeBackThrottle(cooldownMs: number = 150): boolean {
  const now = Date.now();
  if (now - lastBackActionTs < cooldownMs) {
    return false;
  }
  lastBackActionTs = now;
  return true;
}

// -----------------------------------------------------------------------------
// 4. Single-Finger Touch Swipe-Down Sheet Hook (12px Deadzone + Non-Blocking Exit)
// -----------------------------------------------------------------------------

const SWIPE_DEADZONE_PX = 12;
const SWIPE_CLOSE_DISTANCE_PX = 80;
const SWIPE_FLICK_DISTANCE_PX = 36;
const SWIPE_FLICK_MAX_MS = 260;
const SWIPE_EXIT_DURATION_MS = 190;

export interface SheetSwipeDownResult {
  dragY: number;
  isDragging: boolean;
  isClosing: boolean;
  handleTouchHandlers: {
    onTouchStart: (e: React.TouchEvent<HTMLElement>) => void;
    onTouchMove: (e: React.TouchEvent<HTMLElement>) => void;
    onTouchEnd: (e: React.TouchEvent<HTMLElement>) => void;
    onTouchCancel: () => void;
  };
  panelStyle: React.CSSProperties;
}

function findTouchById(list: React.TouchList, id: number): React.Touch | null {
  for (let i = 0; i < list.length; i++) {
    const item = list.item(i);
    if (item && item.identifier === id) return item;
  }
  return null;
}

export function useSheetSwipeDownClose(
  isOpen: boolean,
  onClose: () => void
): SheetSwipeDownResult {
  const [dragY, setDragY] = useState(0);
  const [isDragging, setIsDragging] = useState(false);
  const [isClosing, setIsClosing] = useState(false);

  const activeTouchIdRef = useRef<number | null>(null);
  const startYRef = useRef(0);
  const startXRef = useRef(0);
  const startTsRef = useRef(0);
  const lockedVerticalRef = useRef(false);
  const currentDragRef = useRef(0);
  const closeTimerRef = useRef<number | null>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  const clearCloseTimer = useCallback(() => {
    if (closeTimerRef.current !== null && typeof window !== 'undefined') {
      window.clearTimeout(closeTimerRef.current);
      closeTimerRef.current = null;
    }
  }, []);

  useEffect(() => {
    if (!isOpen) {
      clearCloseTimer();
      activeTouchIdRef.current = null;
      lockedVerticalRef.current = false;
      currentDragRef.current = 0;
      setDragY(0);
      setIsDragging(false);
      setIsClosing(false);
    }
    return () => {
      clearCloseTimer();
    };
  }, [isOpen, clearCloseTimer]);

  const resetGesture = useCallback(() => {
    activeTouchIdRef.current = null;
    lockedVerticalRef.current = false;
    currentDragRef.current = 0;
    setIsDragging(false);
    setDragY(0);
  }, []);

  const onTouchStart = useCallback(
    (e: React.TouchEvent<HTMLElement>) => {
      if (!isOpen || isClosing) return;
      if (activeTouchIdRef.current !== null || e.touches.length > 1) return;

      const target = e.target as HTMLElement | null;
      if (target?.closest('button, a, input, select, textarea, [data-no-sheet-drag="true"]')) {
        return;
      }

      const touch = e.changedTouches[0];
      if (!touch) return;

      activeTouchIdRef.current = touch.identifier;
      startYRef.current = touch.clientY;
      startXRef.current = touch.clientX;
      startTsRef.current = Date.now();
      lockedVerticalRef.current = false;
      currentDragRef.current = 0;
    },
    [isOpen, isClosing]
  );

  const onTouchMove = useCallback(
    (e: React.TouchEvent<HTMLElement>) => {
      const touchId = activeTouchIdRef.current;
      if (touchId === null || isClosing) return;

      const touch =
        findTouchById(e.changedTouches, touchId) || findTouchById(e.touches, touchId);
      if (!touch) return;

      const deltaY = touch.clientY - startYRef.current;
      const deltaX = Math.abs(touch.clientX - startXRef.current);

      if (!lockedVerticalRef.current) {
        if (deltaY < -6 || (deltaX > SWIPE_DEADZONE_PX && deltaX > deltaY)) {
          resetGesture();
          return;
        }
        if (deltaY > SWIPE_DEADZONE_PX && deltaY > deltaX * 1.15) {
          lockedVerticalRef.current = true;
          setIsDragging(true);
        } else {
          return;
        }
      }

      const damped = Math.max(0, (deltaY - SWIPE_DEADZONE_PX) * 0.88);
      currentDragRef.current = damped;
      setDragY(damped);
    },
    [isClosing, resetGesture]
  );

  const onTouchEnd = useCallback(
    (e: React.TouchEvent<HTMLElement>) => {
      const touchId = activeTouchIdRef.current;
      if (touchId === null) return;

      const endedTouch = findTouchById(e.changedTouches, touchId);
      if (!endedTouch && findTouchById(e.touches, touchId)) {
        // Another finger lifted; keep tracking the locked finger
        return;
      }

      const wasLocked = lockedVerticalRef.current;
      const finalDragY = currentDragRef.current;
      const elapsed = Date.now() - startTsRef.current;

      activeTouchIdRef.current = null;
      lockedVerticalRef.current = false;
      setIsDragging(false);

      const shouldClose =
        wasLocked &&
        (finalDragY >= SWIPE_CLOSE_DISTANCE_PX ||
          (finalDragY >= SWIPE_FLICK_DISTANCE_PX && elapsed <= SWIPE_FLICK_MAX_MS));

      if (shouldClose && consumeBackThrottle(150)) {
        currentDragRef.current = 0;
        setIsClosing(true);
        clearCloseTimer();
        closeTimerRef.current = window.setTimeout(() => {
          closeTimerRef.current = null;
          onCloseRef.current();
        }, SWIPE_EXIT_DURATION_MS);
        return;
      }

      currentDragRef.current = 0;
      setDragY(0);
    },
    [clearCloseTimer]
  );

  const onTouchCancel = useCallback(() => {
    if (activeTouchIdRef.current === null && !lockedVerticalRef.current) return;
    resetGesture();
  }, [resetGesture]);

  const panelStyle: React.CSSProperties = isClosing
    ? {
        transform: 'translate3d(0, 100%, 0)',
        transition: `transform ${SWIPE_EXIT_DURATION_MS}ms cubic-bezier(0.32, 0.72, 0, 1)`,
      }
    : isDragging && dragY > 0
    ? {
        transform: `translate3d(0, ${dragY}px, 0)`,
        transition: 'none',
      }
    : {
        transform: 'translate3d(0, 0, 0)',
        transition: 'transform 180ms cubic-bezier(0.32, 0.72, 0, 1)',
      };

  return {
    dragY,
    isDragging,
    isClosing,
    handleTouchHandlers: {
      onTouchStart,
      onTouchMove,
      onTouchEnd,
      onTouchCancel,
    },
    panelStyle,
  };
}
