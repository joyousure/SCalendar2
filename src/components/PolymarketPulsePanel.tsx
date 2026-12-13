import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  Activity,
  ChevronRight,
  Clock,
  Info,
  Search,
  Sparkles,
  TrendingUp,
  WifiOff,
  X,
} from 'lucide-react';
import type { Language } from '../types/calendar';
import { getMarketTrendTheme } from '../utils/financeService';
import { BACK_PRIORITY, useSystemBackLayer } from '../utils/systemBack';
import { CircleCloseButton } from './IosNavChrome';
import {
  type PolymarketCategory,
  type PolymarketEventItem,
  type PolymarketLangMode,
  type PolymarketSourceLayer,
  convertZhCnToZhTw,
  fetchPolymarketMacroPulse,
  formatPolymarketVolume,
  loadPolymarketSnapshotSafe,
  localizePolymarketText,
  normalizeEnKey,
  resetPolymarketTranslateBreaker,
  resolvePolymarketLangMode,
  resolveSimplifiedTranslations,
  translateWithLocalFinanceDict,
} from '../utils/polymarketService';

interface PolymarketPulsePanelProps {
  language: Language;
  refreshTrigger: number;
  onSyncMetaChange?: (isSyncing: boolean, updatedAt?: string) => void;
  onOverlayVisibilityChange?: (isOpen: boolean) => void;
  onToast?: (msg: string) => void;
}

interface UiDictionary {
  cats: Array<{ id: PolymarketCategory; label: string }>;
  catLabels: Record<Exclude<PolymarketCategory, 'all'> | 'other', string>;
  searchPlaceholder: string;
  clearSearchLabel: string;
  offlineBadge: string;
  liveBadge: string;
  proxyBadge: string;
  translatingHint: string;
  eventsCount: (n: number) => string;
  yesLabel: string;
  noLabel: string;
  vol24hLabel: string;
  totalVolLabel: string;
  liqLabel: string;
  endLabel: string;
  moreOptionsCue: (total: number) => string;
  emptyTitle: string;
  emptyDesc: string;
  loadingText: string;
  disclaimer: string;
  drawerTitle: string;
  drawerCloseLabel: string;
  drawerOutcomesTitle: (n: number) => string;
  drawerDisclaimer: string;
  syncedToast: string;
  syncedOfflineToast: string;
  enOriginalPrefix: string;
  timeSeriesTag: string;
}

const UI_TEXT: Record<PolymarketLangMode, UiDictionary> = {
  'zh-CN': {
    cats: [
      { id: 'all', label: '全部热门' },
      { id: 'macro', label: '美联储/宏观' },
      { id: 'geopolitics', label: '地缘/政经' },
      { id: 'tech', label: 'AI/科技' },
      { id: 'commodities', label: '大宗/资产' },
    ],
    catLabels: {
      macro: '美联储/宏观',
      geopolitics: '地缘/政经',
      tech: 'AI/科技',
      commodities: '大宗/资产',
      other: '宏观热点',
    },
    searchPlaceholder: '搜索议题或关键词',
    clearSearchLabel: '清空搜索',
    offlineBadge: '离线快照',
    liveBadge: '实时风向',
    proxyBadge: '边缘节点',
    translatingHint: '译文同步中...',
    eventsCount: (n) => `共 ${n} 项追踪议题`,
    yesLabel: '是 (Yes)',
    noLabel: '否 (No)',
    vol24hLabel: '24h量',
    totalVolLabel: '总成交',
    liqLabel: '流动性',
    endLabel: '截至',
    moreOptionsCue: (total) => `查看全部 ${total} 项隐含概率分布`,
    emptyTitle: '暂无匹配的宏观风向议题',
    emptyDesc: '尝试切换顶部分类、清空搜索词或点击右上角刷新重试。',
    loadingText: '正在采集 Polymarket 全球宏观风向...',
    disclaimer:
      '只读宏观研究参考 · 数据源自 Polymarket 公开隐含概率（Implied Probability），不构成任何投资或交易建议。',
    drawerTitle: '议题概率全景拆解',
    drawerCloseLabel: '关闭',
    drawerOutcomesTitle: (n) => `全部分项隐含概率（${n} 项）`,
    drawerDisclaimer:
      '本页面为纯只读宏观情绪观察终端，仅展示公开市场概率与成交量，不提供任何下单或钱包交互功能。',
    syncedToast: '全球宏观风向已同步',
    syncedOfflineToast: '直连超时，已展示最近离线快照',
    enOriginalPrefix: '原文',
    timeSeriesTag: '时间序列',
  },
  'zh-TW': {
    cats: [
      { id: 'all', label: '全部熱門' },
      { id: 'macro', label: '聯準會/宏觀' },
      { id: 'geopolitics', label: '地緣/政經' },
      { id: 'tech', label: 'AI/科技' },
      { id: 'commodities', label: '大宗/資產' },
    ],
    catLabels: {
      macro: '聯準會/宏觀',
      geopolitics: '地緣/政經',
      tech: 'AI/科技',
      commodities: '大宗/資產',
      other: '宏觀熱點',
    },
    searchPlaceholder: '搜尋議題或關鍵字',
    clearSearchLabel: '清除搜尋',
    offlineBadge: '離線快照',
    liveBadge: '即時風向',
    proxyBadge: '邊緣節點',
    translatingHint: '翻譯同步中...',
    eventsCount: (n) => `共 ${n} 項追蹤議題`,
    yesLabel: '是 (Yes)',
    noLabel: '否 (No)',
    vol24hLabel: '24h量',
    totalVolLabel: '總成交',
    liqLabel: '流動性',
    endLabel: '截至',
    moreOptionsCue: (total) => `查看全部 ${total} 項隱含機率分佈`,
    emptyTitle: '暫無符合的宏觀風向議題',
    emptyDesc: '請嘗試切換分類、清除搜尋關鍵字或點擊重新整理。',
    loadingText: '正在同步 Polymarket 全球宏觀風向...',
    disclaimer:
      '純唯讀宏觀研究參考 · 數據源自 Polymarket 公開隱含機率（Implied Probability），不構成任何投資或交易建議。',
    drawerTitle: '議題機率全景拆解',
    drawerCloseLabel: '關閉',
    drawerOutcomesTitle: (n) => `全部分項隱含機率（${n} 項）`,
    drawerDisclaimer:
      '本頁面為純唯讀宏觀情緒觀察終端，僅展示公開市場機率與成交量，不提供任何下單或錢包互動功能。',
    syncedToast: '全球宏觀風向已同步',
    syncedOfflineToast: '連線逾時，已載入最近離線快照',
    enOriginalPrefix: '原文',
    timeSeriesTag: '時間序列',
  },
  en: {
    cats: [
      { id: 'all', label: 'All' },
      { id: 'macro', label: 'Fed & Macro' },
      { id: 'geopolitics', label: 'Geopolitics' },
      { id: 'tech', label: 'AI & Tech' },
      { id: 'commodities', label: 'Commodities' },
    ],
    catLabels: {
      macro: 'Fed & Macro',
      geopolitics: 'Geopolitics',
      tech: 'AI & Tech',
      commodities: 'Commodities',
      other: 'Macro Pulse',
    },
    searchPlaceholder: 'Search topics or keywords',
    clearSearchLabel: 'Clear Search',
    offlineBadge: 'Offline Snapshot',
    liveBadge: 'Live Odds',
    proxyBadge: 'Edge Relay',
    translatingHint: 'Updating...',
    eventsCount: (n) => `${n} active markets`,
    yesLabel: 'Yes',
    noLabel: 'No',
    vol24hLabel: '24h Vol',
    totalVolLabel: 'Total',
    liqLabel: 'Liq',
    endLabel: 'Ends',
    moreOptionsCue: (total) => `View all ${total} outcomes`,
    emptyTitle: 'No matching macro sentiment markets',
    emptyDesc: 'Try switching categories, clearing search, or refreshing.',
    loadingText: 'Loading Polymarket macro sentiment...',
    disclaimer:
      'Read-only research reference powered by Polymarket implied probabilities. Not financial or trading advice.',
    drawerTitle: 'Full Outcome Distribution',
    drawerCloseLabel: 'Close',
    drawerOutcomesTitle: (n) => `All Active Outcomes (${n})`,
    drawerDisclaimer:
      'Strictly read-only macro sentiment terminal. No betting, order entry, or wallet connections.',
    syncedToast: 'Macro sentiment synced',
    syncedOfflineToast: 'Network timeout — showing cached snapshot',
    enOriginalPrefix: 'Original',
    timeSeriesTag: 'Timeline',
  },
};

function safeFinite(val: unknown, fallback = 0): number {
  return typeof val === 'number' && Number.isFinite(val) ? val : fallback;
}

function clampPercent(val: unknown, min = 0, max = 100): number {
  return Math.max(min, Math.min(max, safeFinite(val, 0)));
}

function formatProbPct(val: unknown): string {
  return `${clampPercent(val, 0, 100).toFixed(1)}%`;
}

function formatTimeHHMMSS(ts: number): string {
  const d = new Date(ts);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleTimeString([], {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  });
}

function formatDeltaBadge(deltaPctPts: number | null): string | null {
  if (deltaPctPts === null || !Number.isFinite(deltaPctPts)) return null;
  if (Math.abs(deltaPctPts) < 0.05) return '0.0%';
  return `${deltaPctPts > 0 ? '+' : ''}${deltaPctPts.toFixed(1)}%`;
}

export const PolymarketPulsePanel: React.FC<PolymarketPulsePanelProps> = ({
  language,
  refreshTrigger,
  onSyncMetaChange,
  onOverlayVisibilityChange,
  onToast,
}) => {
  const langMode = useMemo(() => resolvePolymarketLangMode(language), [language]);
  const copy = UI_TEXT[langMode];

  const [events, setEvents] = useState<PolymarketEventItem[]>([]);
  const [sourceLayer, setSourceLayer] = useState<PolymarketSourceLayer>('offline');
  const [isOfflineSnapshot, setIsOfflineSnapshot] = useState(false);
  const [isInitialLoading, setIsInitialLoading] = useState(true);
  const [isTranslating, setIsTranslating] = useState(false);
  const [activeCategory, setActiveCategory] = useState<PolymarketCategory>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [zhCnMap, setZhCnMap] = useState<Map<string, string>>(() => new Map());
  const [selectedEvent, setSelectedEvent] = useState<PolymarketEventItem | null>(null);

  // Direction-locked swipe-back state for fullscreen detail page
  const [swipeOffsetX, setSwipeOffsetX] = useState(0);
  const [isSwipingHorizontal, setIsSwipingHorizontal] = useState(false);

  const feedSeqRef = useRef(0);
  const sessionRef = useRef(0);
  const hasHydratedRef = useRef(false);
  const lastRefreshTriggerRef = useRef(refreshTrigger);
  const lastManualSyncAtRef = useRef(0);
  const detailScrollRef = useRef<HTMLDivElement | null>(null);

  const swipeGestureRef = useRef<{
    active: boolean;
    startX: number;
    startY: number;
    lastDx: number;
    lock: 'horizontal' | 'vertical' | null;
  }>({
    active: false,
    startX: 0,
    startY: 0,
    lastDx: 0,
    lock: null,
  });

  // Sync overlay visibility with parent ToolsView (`suppressToolCloseDataBack`)
  useEffect(() => {
    onOverlayVisibilityChange?.(Boolean(selectedEvent));
  }, [selectedEvent, onOverlayVisibilityChange]);

  // Strict lifecycle cleanup on unmount: reset selectedEvent & abort active requests
  useEffect(() => {
    return () => {
      feedSeqRef.current += 1;
      sessionRef.current += 1;
      setSelectedEvent(null);
      onOverlayVisibilityChange?.(false);
    };
  }, [onOverlayVisibilityChange]);

  // Reset detail scroll position to top cleanly on open
  useEffect(() => {
    if (!selectedEvent) {
      setSwipeOffsetX(0);
      setIsSwipingHorizontal(false);
      return;
    }
    const rafId = window.requestAnimationFrame(() => {
      if (detailScrollRef.current) {
        detailScrollRef.current.scrollTop = 0;
      }
    });
    return () => window.cancelAnimationFrame(rafId);
  }, [selectedEvent]);

  // System Back layer for full-outcomes detail layer
  useSystemBackLayer(
    Boolean(selectedEvent),
    () => setSelectedEvent(null),
    BACK_PRIORITY.MODAL,
    'polymarket-wind-detail'
  );

  // Sync feed fetcher with request token & rapid-tap throttle
  const syncFeed = useCallback(
    async (manual: boolean) => {
      if (manual) {
        const now = Date.now();
        if (now - lastManualSyncAtRef.current < 1200) {
          return;
        }
        lastManualSyncAtRef.current = now;
        resetPolymarketTranslateBreaker();
      }

      const seq = ++feedSeqRef.current;
      onSyncMetaChange?.(true);
      try {
        // Hydrate instant snapshot from openAppDB() kv_cache on first mount
        if (!hasHydratedRef.current) {
          hasHydratedRef.current = true;
          const cachedSnap = await loadPolymarketSnapshotSafe();
          if (seq !== feedSeqRef.current) return;
          if (cachedSnap && cachedSnap.events.length > 0) {
            setEvents(cachedSnap.events);
            setSourceLayer('offline');
            setIsOfflineSnapshot(true);
            setIsInitialLoading(false);
            onSyncMetaChange?.(true, formatTimeHHMMSS(cachedSnap.updatedAt));
          }
        }

        const result = await fetchPolymarketMacroPulse(manual);
        if (seq !== feedSeqRef.current) return;

        if (result.events.length > 0) {
          setEvents(result.events);
          setSourceLayer(result.sourceLayer);
          setIsOfflineSnapshot(result.isOfflineSnapshot);
          setSelectedEvent((prev) =>
            prev ? result.events.find((e) => e.id === prev.id) || prev : null
          );
          onSyncMetaChange?.(false, formatTimeHHMMSS(result.fetchedAt));
          if (manual) {
            onToast?.(result.isOfflineSnapshot ? copy.syncedOfflineToast : copy.syncedToast);
          }
        } else {
          setIsOfflineSnapshot(result.isOfflineSnapshot);
          onSyncMetaChange?.(false, formatTimeHHMMSS(result.fetchedAt));
        }
      } catch {
        if (seq === feedSeqRef.current) {
          onSyncMetaChange?.(false);
        }
      } finally {
        if (seq === feedSeqRef.current) {
          setIsInitialLoading(false);
        }
      }
    },
    [copy.syncedOfflineToast, copy.syncedToast, onSyncMetaChange, onToast]
  );

  // Initial mount fetch
  useEffect(() => {
    void syncFeed(false);
  }, [syncFeed]);

  // Respond to parent refresh button
  useEffect(() => {
    if (refreshTrigger !== lastRefreshTriggerRef.current) {
      lastRefreshTriggerRef.current = refreshTrigger;
      if (refreshTrigger > 0) {
        void syncFeed(true);
      }
    }
  }, [refreshTrigger, syncFeed]);

  // Circuit-breaking concurrency-limited translation queue; aborts old batch on category/detail switch or unmount
  const activeDetailId = selectedEvent?.id ?? null;
  useEffect(() => {
    sessionRef.current += 1;
    const mySession = sessionRef.current;

    if (langMode === 'en' || events.length === 0) {
      setIsTranslating(false);
      return;
    }

    const targetEvents = activeDetailId
      ? events.filter((ev) => ev.id === activeDetailId)
      : activeCategory === 'all'
      ? events
      : events.filter((ev) => ev.category === activeCategory);

    const queueEvents = targetEvents.length > 0 ? targetEvents : events;

    let cancelled = false;
    setIsTranslating(true);

    // Hard 6000ms convergence guard: never hang on `译文同步中...`
    const hardStopTimer = window.setTimeout(() => {
      if (!cancelled && sessionRef.current === mySession) {
        setIsTranslating(false);
      }
    }, 6000);

    void resolveSimplifiedTranslations(queueEvents, {
      sessionValid: () => !cancelled && sessionRef.current === mySession,
      maxTotalMs: 6000,
      onPartialUpdate: (partialMap) => {
        if (!cancelled && sessionRef.current === mySession) {
          setZhCnMap((prev) => {
            if (prev.size === 0) return partialMap;
            const merged = new Map(prev);
            for (const [k, v] of partialMap.entries()) {
              merged.set(k, v);
            }
            return merged;
          });
        }
      },
    })
      .then((finalMap) => {
        if (!cancelled && sessionRef.current === mySession) {
          setZhCnMap((prev) => {
            if (prev.size === 0) return finalMap;
            const merged = new Map(prev);
            for (const [k, v] of finalMap.entries()) {
              merged.set(k, v);
            }
            return merged;
          });
          setIsTranslating(false);
        }
      })
      .catch(() => {
        if (!cancelled && sessionRef.current === mySession) {
          setIsTranslating(false);
        }
      })
      .finally(() => {
        window.clearTimeout(hardStopTimer);
      });

    return () => {
      cancelled = true;
      window.clearTimeout(hardStopTimer);
    };
  }, [events, langMode, activeCategory, activeDetailId, refreshTrigger]);

  // Global cross-category tri-lingual search (EN original + translated ZH + 0ms local dictionary reverse keywords)
  const filteredEvents = useMemo(() => {
    const q = searchQuery.trim().toLowerCase().replace(/\s+/g, ' ');
    return events.filter((ev) => {
      // Cross all categories when user enters a search query; restore category filter when cleared
      if (!q && activeCategory !== 'all' && ev.category !== activeCategory) {
        return false;
      }
      if (!q) return true;

      const titleKey = normalizeEnKey(ev.titleEn);
      const titleCn = zhCnMap.get(titleKey) || '';
      const titleTw = titleCn ? convertZhCnToZhTw(titleCn) : '';
      const titleLocalCn = translateWithLocalFinanceDict(titleKey);
      const titleLocalTw = convertZhCnToZhTw(titleLocalCn);

      if (
        titleKey.toLowerCase().includes(q) ||
        titleCn.toLowerCase().includes(q) ||
        titleTw.toLowerCase().includes(q) ||
        titleLocalCn.toLowerCase().includes(q) ||
        titleLocalTw.toLowerCase().includes(q)
      ) {
        return true;
      }

      for (const opt of ev.options) {
        const optKey = normalizeEnKey(opt.labelEn);
        const optCn = zhCnMap.get(optKey) || '';
        const optTw = optCn ? convertZhCnToZhTw(optCn) : '';
        const optLocalCn = translateWithLocalFinanceDict(optKey);
        const optLocalTw = convertZhCnToZhTw(optLocalCn);
        if (
          optKey.toLowerCase().includes(q) ||
          optCn.toLowerCase().includes(q) ||
          optTw.toLowerCase().includes(q) ||
          optLocalCn.toLowerCase().includes(q) ||
          optLocalTw.toLowerCase().includes(q)
        ) {
          return true;
        }
      }

      return false;
    });
  }, [events, activeCategory, searchQuery, zhCnMap]);

  const getLocalized = useCallback(
    (rawEn: string) => localizePolymarketText(rawEn, langMode, zhCnMap),
    [langMode, zhCnMap]
  );

  // Direction-locked swipe-back handlers for detail view
  const handleDetailTouchStart = (e: React.TouchEvent<HTMLDivElement>) => {
    if (e.touches.length !== 1) return;
    const t = e.touches[0];
    // Avoid Android system leading-edge back gesture hotzone (<= 28px)
    if (t.clientX <= 28) {
      swipeGestureRef.current.active = false;
      return;
    }
    swipeGestureRef.current = {
      active: true,
      startX: t.clientX,
      startY: t.clientY,
      lastDx: 0,
      lock: null,
    };
  };

  const handleDetailTouchMove = (e: React.TouchEvent<HTMLDivElement>) => {
    const g = swipeGestureRef.current;
    if (!g.active || e.touches.length !== 1) return;
    const t = e.touches[0];
    const dx = t.clientX - g.startX;
    const dy = t.clientY - g.startY;
    g.lastDx = dx;

    if (g.lock === null) {
      if (Math.abs(dx) <= 10 && Math.abs(dy) <= 10) return;
      if (Math.abs(dx) > Math.abs(dy) * 1.5 && dx > 0) {
        g.lock = 'horizontal';
        setIsSwipingHorizontal(true);
      } else {
        g.lock = 'vertical';
        return;
      }
    }

    if (g.lock === 'horizontal') {
      const damped = Math.max(0, Math.min(dx * 0.55, 220));
      setSwipeOffsetX(damped);
    }
  };

  const handleDetailTouchEndOrCancel = () => {
    const g = swipeGestureRef.current;
    if (!g.active) return;
    const shouldExit = g.lock === 'horizontal' && g.lastDx > 70;
    swipeGestureRef.current.active = false;
    swipeGestureRef.current.lock = null;
    setIsSwipingHorizontal(false);
    setSwipeOffsetX(0);
    if (shouldExit) {
      setSelectedEvent(null);
    }
  };

  // Fullscreen Layered Secondary Detail Page (Independent Safe-Area Isolation + Scroll Container)
  const detailLayer = selectedEvent
    ? (() => {
        const localizedTitle = getLocalized(selectedEvent.titleEn);
        const showEnSubline =
          langMode !== 'en' &&
          normalizeEnKey(localizedTitle) !== normalizeEnKey(selectedEvent.titleEn);
        const yesProbSafe = clampPercent(selectedEvent.yesProb, 0, 100);
        const noProbSafe = clampPercent(100 - yesProbSafe, 0, 100);

        const layerNode = (
          <div
            role="dialog"
            aria-modal="true"
            aria-label={localizedTitle}
            onTouchStart={handleDetailTouchStart}
            onTouchMove={handleDetailTouchMove}
            onTouchEnd={handleDetailTouchEndOrCancel}
            onTouchCancel={handleDetailTouchEndOrCancel}
            style={
              swipeOffsetX > 0
                ? {
                    transform: `translateX(${swipeOffsetX}px)`,
                    transition: isSwipingHorizontal ? 'none' : 'transform 200ms ease-out',
                  }
                : !isSwipingHorizontal
                ? { transition: 'transform 200ms ease-out' }
                : undefined
            }
            className="fixed inset-0 z-30 flex flex-col bg-[#F2F2F7] dark:bg-black touch-pan-y select-none"
          >
            {/* Fixed Non-Scrolling Safe-Area Header (`data-back="true"` Exclusively Mounted Here) */}
            <div className="shrink-0 pt-[env(safe-area-inset-top)] bg-white/85 dark:bg-[#1C1C1E]/88 backdrop-blur-2xl backdrop-saturate-180 border-b border-black/[0.06] dark:border-white/[0.08]">
              <div className="max-w-5xl mx-auto px-3 sm:px-5 py-2.5 sm:py-3 space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center justify-start gap-1.5 min-w-0">
                    <span className="px-2 py-0.5 rounded-md bg-blue-500/12 text-blue-700 dark:text-blue-300 text-[10.5px] font-bold">
                      {copy.catLabels[selectedEvent.category]}
                    </span>
                    {selectedEvent.isTimeSeries && (
                      <span className="px-2 py-0.5 rounded-md bg-amber-500/12 text-amber-700 dark:text-amber-300 text-[10.5px] font-bold">
                        {copy.timeSeriesTag}
                      </span>
                    )}
                    <span className="text-[11px] font-mono tabular-nums text-neutral-500 dark:text-neutral-400">
                      {copy.endLabel} {selectedEvent.endDate}
                    </span>
                  </div>

                  <CircleCloseButton
                    dataBack
                    ariaLabel={copy.drawerCloseLabel}
                    title={copy.drawerCloseLabel}
                    onClick={() => setSelectedEvent(null)}
                  />
                </div>

                <div className="space-y-1">
                  <h3 className="text-base sm:text-lg font-extrabold text-neutral-950 dark:text-white leading-snug">
                    {localizedTitle}
                  </h3>
                  {showEnSubline && (
                    <p className="text-[11.5px] text-neutral-500 dark:text-neutral-400 leading-snug select-text">
                      {copy.enOriginalPrefix}: {selectedEvent.titleEn}
                    </p>
                  )}
                </div>

                {/* Research Volume & Liquidity Summary (Locked single-line tabular-nums) */}
                <div className="grid grid-cols-3 gap-2">
                  <div className="rounded-2xl bg-[#F2F2F7] dark:bg-[#2C2C2E] border border-black/[0.06] dark:border-white/[0.08] px-2.5 sm:px-3 py-2 min-w-0">
                    <div className="text-[10.5px] font-semibold text-neutral-500 dark:text-neutral-400 truncate">
                      {copy.vol24hLabel}
                    </div>
                    <div className="text-base sm:text-lg font-semibold font-mono tabular-nums truncate text-neutral-950 dark:text-white mt-0.5">
                      {formatPolymarketVolume(selectedEvent.volume24hr, langMode)}
                    </div>
                  </div>
                  <div className="rounded-2xl bg-[#F2F2F7] dark:bg-[#2C2C2E] border border-black/[0.06] dark:border-white/[0.08] px-2.5 sm:px-3 py-2 min-w-0">
                    <div className="text-[10.5px] font-semibold text-neutral-500 dark:text-neutral-400 truncate">
                      {copy.totalVolLabel}
                    </div>
                    <div className="text-base sm:text-lg font-semibold font-mono tabular-nums truncate text-neutral-950 dark:text-white mt-0.5">
                      {formatPolymarketVolume(selectedEvent.totalVolume, langMode)}
                    </div>
                  </div>
                  <div className="rounded-2xl bg-[#F2F2F7] dark:bg-[#2C2C2E] border border-black/[0.06] dark:border-white/[0.08] px-2.5 sm:px-3 py-2 min-w-0">
                    <div className="text-[10.5px] font-semibold text-neutral-500 dark:text-neutral-400 truncate">
                      {copy.liqLabel}
                    </div>
                    <div className="text-base sm:text-lg font-semibold font-mono tabular-nums truncate text-neutral-950 dark:text-white mt-0.5">
                      {formatPolymarketVolume(selectedEvent.liquidity, langMode)}
                    </div>
                  </div>
                </div>
              </div>
            </div>

            {/* Independent Scrollable Outcomes Body (`overscroll-contain` + `pb-28` Bottom Clearance) */}
            <div
              ref={detailScrollRef}
              className="flex-1 overflow-y-auto overscroll-contain pb-28"
            >
              <div className="max-w-5xl mx-auto px-3 sm:px-5 py-3 space-y-3">
                <div className="text-xs font-bold text-neutral-600 dark:text-neutral-300 px-0.5">
                  {copy.drawerOutcomesTitle(
                    selectedEvent.isBinary ? 2 : selectedEvent.options.length
                  )}
                </div>

                {selectedEvent.isBinary ? (
                  <div className="grid grid-cols-1 md:grid-cols-2 [@media(max-height:560px)]:grid-cols-2 gap-3">
                    {[
                      {
                        key: 'yes',
                        label: copy.yesLabel,
                        prob: yesProbSafe,
                        delta: selectedEvent.oneDayChangePctPts,
                        barClass: 'bg-emerald-500/85 dark:bg-emerald-400/85',
                      },
                      {
                        key: 'no',
                        label: copy.noLabel,
                        prob: noProbSafe,
                        delta:
                          selectedEvent.oneDayChangePctPts !== null &&
                          Number.isFinite(selectedEvent.oneDayChangePctPts)
                            ? Number((-selectedEvent.oneDayChangePctPts).toFixed(1))
                            : null,
                        barClass: 'bg-slate-400/80 dark:bg-slate-500/80',
                      },
                    ].map((row) => {
                      const deltaStr = formatDeltaBadge(row.delta);
                      const isPos = (row.delta ?? 0) >= 0;
                      const trend = getMarketTrendTheme(language, isPos);
                      const widthPct = clampPercent(row.prob, 0, 100);
                      return (
                        <div
                          key={row.key}
                          className="rounded-2xl bg-white dark:bg-[#1C1C1E] border border-black/[0.06] dark:border-white/[0.08] px-3.5 py-3 space-y-2 shadow-2xs"
                        >
                          <div className="flex items-start justify-between gap-2">
                            <span className="flex-1 min-w-0 pr-2 text-xs sm:text-sm font-bold text-neutral-900 dark:text-neutral-100 leading-snug">
                              {row.label}
                            </span>
                            <div className="flex items-center gap-2 shrink-0 font-mono tabular-nums">
                              {deltaStr && (
                                <span
                                  className={`px-1.5 py-0.5 rounded text-[10.5px] font-bold ${
                                    Math.abs(row.delta ?? 0) < 0.05
                                      ? 'bg-neutral-200/80 dark:bg-white/10 text-neutral-600 dark:text-neutral-300'
                                      : trend.badgeClass
                                  }`}
                                >
                                  {deltaStr}
                                </span>
                              )}
                              <span className="text-sm sm:text-base font-black text-neutral-950 dark:text-white min-w-[54px] text-end">
                                {formatProbPct(row.prob)}
                              </span>
                            </div>
                          </div>
                          <div className="h-2 rounded-full bg-slate-200/85 dark:bg-white/10 overflow-hidden">
                            <div
                              className={`h-full rounded-full ${row.barClass} transition-all`}
                              style={{ width: `${widthPct}%` }}
                            />
                          </div>
                        </div>
                      );
                    })}
                  </div>
                ) : (
                  <div className="grid grid-cols-1 md:grid-cols-2 [@media(max-height:560px)]:grid-cols-2 gap-3">
                    {selectedEvent.options.map((opt, idx) => {
                      const localizedOpt = getLocalized(opt.labelEn);
                      const showOptEn =
                        langMode !== 'en' &&
                        normalizeEnKey(localizedOpt) !== normalizeEnKey(opt.labelEn);
                      const deltaStr = formatDeltaBadge(opt.oneDayChangePctPts);
                      const trend = getMarketTrendTheme(
                        language,
                        (opt.oneDayChangePctPts ?? 0) >= 0
                      );
                      const probSafe = clampPercent(opt.prob, 0, 100);

                      return (
                        <div
                          key={opt.id}
                          className="rounded-2xl bg-white dark:bg-[#1C1C1E] border border-black/[0.06] dark:border-white/[0.08] px-3.5 py-3 space-y-2 shadow-2xs"
                        >
                          <div className="flex items-start justify-between gap-2">
                            <div className="flex-1 min-w-0 pr-2">
                              <div className="flex items-baseline gap-1.5">
                                <span className="text-[10.5px] font-mono tabular-nums font-bold text-neutral-400 shrink-0">
                                  #{idx + 1}
                                </span>
                                <span className="text-xs sm:text-sm font-bold text-neutral-900 dark:text-neutral-100 leading-snug break-words">
                                  {localizedOpt}
                                </span>
                              </div>
                              {showOptEn && (
                                <div className="text-[10.5px] text-neutral-500 dark:text-neutral-400 break-words ps-5 mt-0.5">
                                  {opt.labelEn}
                                </div>
                              )}
                            </div>

                            <div className="flex items-center gap-2 shrink-0 font-mono tabular-nums">
                              {deltaStr && (
                                <span
                                  className={`px-1.5 py-0.5 rounded text-[10.5px] font-bold ${
                                    Math.abs(opt.oneDayChangePctPts ?? 0) < 0.05
                                      ? 'bg-neutral-200/80 dark:bg-white/10 text-neutral-600 dark:text-neutral-300'
                                      : trend.badgeClass
                                  }`}
                                >
                                  {deltaStr}
                                </span>
                              )}
                              <span className="text-sm sm:text-base font-black text-neutral-950 dark:text-white min-w-[54px] text-end">
                                {formatProbPct(probSafe)}
                              </span>
                            </div>
                          </div>

                          <div className="h-2 rounded-full bg-slate-200/85 dark:bg-white/10 overflow-hidden">
                            <div
                              className={`h-full rounded-full transition-all ${
                                idx === 0
                                  ? 'bg-blue-500 dark:bg-blue-400'
                                  : idx === 1
                                  ? 'bg-indigo-400 dark:bg-indigo-400/80'
                                  : 'bg-slate-400 dark:bg-slate-500'
                              }`}
                              style={{ width: `${probSafe}%` }}
                            />
                          </div>

                          {safeFinite(opt.volume, 0) > 0 && (
                            <div className="text-[10.5px] font-mono tabular-nums text-neutral-400 dark:text-neutral-500 text-end">
                              {copy.totalVolLabel} {formatPolymarketVolume(opt.volume, langMode)}
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}

                {/* Pure Read-Only Compliance Footer */}
                <div className="rounded-2xl bg-white dark:bg-[#1C1C1E] border border-black/[0.06] dark:border-white/[0.08] px-3.5 py-2.5 flex items-start gap-2 text-[11px] text-neutral-500 dark:text-neutral-400 leading-relaxed">
                  <Info className="w-3.5 h-3.5 text-[var(--ios-accent)] shrink-0 mt-0.5" />
                  <span>{copy.drawerDisclaimer}</span>
                </div>
              </div>
            </div>
          </div>
        );

        return typeof document !== 'undefined'
          ? createPortal(layerNode, document.body)
          : layerNode;
      })()
    : null;

  return (
    <div className="flex-1 min-h-0 flex flex-col gap-2 overflow-hidden">
      {/* Compact Header Controls: Stacked on Portrait, Single-Row Integrated on >=768px / Short Landscape */}
      <div className="shrink-0 flex flex-col md:flex-row md:items-center md:justify-between [@media(max-height:560px)]:flex-row [@media(max-height:560px)]:items-center [@media(max-height:560px)]:justify-between gap-2">
        {/* Scrollable Macro Sentiment Category Bar with Soft Edge Fade */}
        <div className="relative min-w-0 md:flex-1 [@media(max-height:560px)]:flex-1">
          <div className="mask-fade-x flex items-center gap-1.5 overflow-x-auto no-scrollbar whitespace-nowrap py-0.5 pe-6">
            {copy.cats.map((cat) => {
              const isActive = !searchQuery.trim() && activeCategory === cat.id;
              return (
                <button
                  key={cat.id}
                  type="button"
                  onClick={() => {
                    setActiveCategory(cat.id);
                    setSearchQuery('');
                    setSelectedEvent(null);
                  }}
                  className={`px-3 py-1.5 rounded-full text-xs transition-all cursor-pointer shrink-0 border active:scale-[0.98] ${
                    isActive
                      ? 'bg-[var(--ios-accent)] text-white border-transparent font-bold shadow-xs'
                      : 'bg-white dark:bg-[#1C1C1E] text-neutral-600 dark:text-neutral-300 border-black/[0.06] dark:border-white/[0.08] hover:bg-neutral-50 dark:hover:bg-[#2C2C2E] font-medium'
                  }`}
                >
                  {cat.label}
                </button>
              );
            })}
          </div>
        </div>

        {/* Search & Status Strip (Full Placeholder Fit on 360px-412px + Blur on Enter) */}
        <div className="flex items-center gap-1.5 shrink-0 [@media(max-height:560px)]:w-[290px] md:w-[340px] lg:w-[390px]">
          <div className="relative flex-1 min-w-0">
            <Search className="w-3.5 h-3.5 text-neutral-400 absolute start-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              onKeyDown={(e) => {
                if (e.nativeEvent.isComposing || e.keyCode === 229) return;
                if (e.key === 'Enter') {
                  e.currentTarget.blur();
                }
              }}
              placeholder={copy.searchPlaceholder}
              aria-label={copy.searchPlaceholder}
              className="w-full ps-8 pe-8 py-1.5 rounded-xl bg-white dark:bg-[#1C1C1E] border border-black/[0.06] dark:border-white/[0.08] text-base sm:text-xs text-neutral-900 dark:text-neutral-100 placeholder:text-neutral-400 focus:outline-none focus:ring-2 focus:ring-[var(--ios-accent-ring)]"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                aria-label={copy.clearSearchLabel}
                title={copy.clearSearchLabel}
                className="absolute end-2 top-1/2 -translate-y-1/2 w-5 h-5 rounded-full hover:bg-neutral-200/80 dark:hover:bg-white/15 flex items-center justify-center text-neutral-500 dark:text-neutral-400 cursor-pointer"
              >
                <X className="w-3 h-3" />
              </button>
            )}
          </div>

          <div className="flex items-center gap-1.5 text-[11px] shrink-0">
            {isOfflineSnapshot ? (
              <span className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-amber-500/12 text-amber-700 dark:text-amber-300 border border-amber-500/20 font-semibold">
                <WifiOff className="w-3 h-3" />
                <span>{copy.offlineBadge}</span>
              </span>
            ) : (
              <span className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 border border-emerald-500/20 font-semibold">
                <TrendingUp className="w-3 h-3" />
                <span>{sourceLayer === 'proxy' ? copy.proxyBadge : copy.liveBadge}</span>
              </span>
            )}
            {isTranslating && langMode !== 'en' ? (
              <span className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-blue-500/10 text-blue-600 dark:text-blue-300 font-medium">
                <Sparkles className="w-3 h-3 animate-pulse" />
                <span className="hidden sm:inline">{copy.translatingHint}</span>
              </span>
            ) : (
              <span className="text-neutral-500 dark:text-neutral-400 font-medium tabular-nums hidden sm:inline">
                {copy.eventsCount(filteredEvents.length)}
              </span>
            )}
          </div>
        </div>
      </div>

      {/* Main Scrollable Macro Sentiment Cards (List Position Preserved Under Detail Overlay) */}
      <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain py-0.5 pb-[calc(env(safe-area-inset-bottom)+80px)] pe-0.5 space-y-3">
        {isInitialLoading && events.length === 0 ? (
          <div className="py-14 flex flex-col items-center justify-center gap-2 text-xs text-neutral-400">
            <Activity className="w-5 h-5 text-[var(--ios-accent)] animate-pulse" />
            <span>{copy.loadingText}</span>
          </div>
        ) : filteredEvents.length === 0 ? (
          <div className="rounded-2xl bg-white dark:bg-[#1C1C1E] border border-black/[0.06] dark:border-white/[0.08] p-8 text-center space-y-2.5">
            <div className="text-sm font-bold text-neutral-800 dark:text-neutral-200">
              {copy.emptyTitle}
            </div>
            <p className="text-xs text-neutral-500 dark:text-neutral-400">{copy.emptyDesc}</p>
            {searchQuery.trim() && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                className="inline-flex items-center justify-center gap-1.5 min-h-[44px] px-4 rounded-full bg-[var(--ios-accent)] text-white text-xs font-bold active:scale-[0.98] transition-transform cursor-pointer shadow-xs"
              >
                <X className="w-3.5 h-3.5" />
                <span>{copy.clearSearchLabel}</span>
              </button>
            )}
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 [@media(max-height:560px)]:grid-cols-2 gap-3">
            {filteredEvents.map((ev) => {
              const localizedTitle = getLocalized(ev.titleEn);
              const deltaStr = formatDeltaBadge(ev.oneDayChangePctPts);
              const trendTheme = getMarketTrendTheme(language, (ev.oneDayChangePctPts ?? 0) >= 0);
              const yesProbSafe = clampPercent(ev.yesProb, 0, 100);
              const noProbSafe = clampPercent(100 - yesProbSafe, 0, 100);

              return (
                <button
                  key={ev.id}
                  type="button"
                  onClick={() => setSelectedEvent(ev)}
                  className="ios-list-cv w-full text-start rounded-2xl bg-white dark:bg-[#1C1C1E] border border-black/[0.06] dark:border-white/[0.08] hover:border-[var(--ios-accent-ring)] hover:bg-neutral-50/60 dark:hover:bg-[#2C2C2E]/70 active:scale-[0.98] transition-all cursor-pointer group p-3.5 sm:p-4 space-y-2.5 shadow-2xs flex flex-col justify-between"
                >
                  <div className="space-y-2.5 w-full">
                    {/* Card Top Meta Row */}
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-1.5 min-w-0">
                        <span className="px-2 py-0.5 rounded-md bg-neutral-100 dark:bg-white/[0.08] text-neutral-600 dark:text-neutral-300 text-[10.5px] font-bold shrink-0">
                          {copy.catLabels[ev.category]}
                        </span>
                        {ev.isTimeSeries && (
                          <span className="px-1.5 py-0.5 rounded-md bg-amber-500/10 text-amber-700 dark:text-amber-300 text-[10px] font-semibold shrink-0">
                            {copy.timeSeriesTag}
                          </span>
                        )}
                      </div>

                      <div className="flex items-center gap-1.5 shrink-0 font-mono tabular-nums">
                        {ev.isBinary && deltaStr && (
                          <span
                            className={`px-2 py-0.5 rounded-md text-[10.5px] font-bold ${
                              Math.abs(ev.oneDayChangePctPts ?? 0) < 0.05
                                ? 'bg-neutral-100 dark:bg-white/10 text-neutral-500 dark:text-neutral-400'
                                : trendTheme.badgeClass
                            }`}
                          >
                            24h {deltaStr}
                          </span>
                        )}
                        <span className="inline-flex items-center gap-1 text-[11px] text-neutral-400 dark:text-neutral-500">
                          <Clock className="w-3 h-3" />
                          <span>{ev.endDate}</span>
                        </span>
                      </div>
                    </div>

                    {/* Event Title */}
                    <div className="text-sm sm:text-[15px] font-extrabold text-neutral-900 dark:text-neutral-50 leading-snug group-hover:text-blue-600 dark:group-hover:text-blue-400 transition-colors">
                      {localizedTitle}
                    </div>

                    {/* Probability Visualization: Binary vs Multi-Option */}
                    {ev.isBinary ? (
                      <div className="space-y-1.5 pt-0.5">
                        <div className="flex items-baseline justify-between gap-2 font-mono tabular-nums">
                          <div className="flex items-baseline gap-1.5">
                            <span className="text-xl sm:text-2xl font-black text-emerald-600 dark:text-emerald-400">
                              {formatProbPct(yesProbSafe)}
                            </span>
                            <span className="text-[11px] font-sans font-bold text-neutral-500 dark:text-neutral-400">
                              {copy.yesLabel}
                            </span>
                          </div>
                          <span className="text-xs font-bold text-neutral-500 dark:text-neutral-400">
                            {copy.noLabel} {formatProbPct(noProbSafe)}
                          </span>
                        </div>
                        <div className="h-2 rounded-full bg-slate-200/85 dark:bg-white/10 overflow-hidden flex">
                          <div
                            className="h-full bg-emerald-500 dark:bg-emerald-400 transition-all"
                            style={{ width: `${clampPercent(yesProbSafe, 0, 100)}%` }}
                          />
                        </div>
                      </div>
                    ) : (
                      <div className="space-y-1.5 pt-0.5">
                        {ev.options.slice(0, 3).map((opt, idx) => {
                          const localizedOpt = getLocalized(opt.labelEn);
                          const optDeltaStr = formatDeltaBadge(opt.oneDayChangePctPts);
                          const optTrend = getMarketTrendTheme(
                            language,
                            (opt.oneDayChangePctPts ?? 0) >= 0
                          );
                          const optProbSafe = clampPercent(opt.prob, 0, 100);

                          return (
                            <div key={opt.id} className="space-y-1">
                              <div className="flex items-start justify-between gap-2 text-xs">
                                <span className="flex-1 min-w-0 pr-2 font-semibold text-neutral-700 dark:text-neutral-200 leading-snug break-words">
                                  {localizedOpt}
                                </span>
                                <div className="flex items-center gap-1.5 shrink-0 font-mono tabular-nums">
                                  {optDeltaStr && Math.abs(opt.oneDayChangePctPts ?? 0) >= 0.1 && (
                                    <span className={`text-[10px] font-bold ${optTrend.textClass}`}>
                                      {optDeltaStr}
                                    </span>
                                  )}
                                  <span className="font-extrabold text-neutral-950 dark:text-white min-w-[46px] text-end">
                                    {formatProbPct(optProbSafe)}
                                  </span>
                                </div>
                              </div>
                              <div className="h-1.5 rounded-full bg-slate-200/85 dark:bg-white/10 overflow-hidden">
                                <div
                                  className={`h-full rounded-full transition-all ${
                                    idx === 0
                                      ? 'bg-blue-500 dark:bg-blue-400'
                                      : idx === 1
                                      ? 'bg-indigo-400/90 dark:bg-indigo-400/75'
                                      : 'bg-slate-400/80 dark:bg-slate-500/80'
                                  }`}
                                  style={{ width: `${optProbSafe}%` }}
                                />
                              </div>
                            </div>
                          );
                        })}

                        {ev.options.length > 3 && (
                          <div className="inline-flex items-center gap-0.5 text-[11px] font-semibold text-[var(--ios-accent)] pt-0.5">
                            <span>{copy.moreOptionsCue(ev.options.length)}</span>
                            <ChevronRight className="w-3.5 h-3.5" strokeWidth={1.75} />
                          </div>
                        )}
                      </div>
                    )}
                  </div>

                  {/* Card Footer Metrics */}
                  <div className="w-full pt-1.5 border-t border-black/[0.05] dark:border-white/[0.06] flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono tabular-nums text-neutral-500 dark:text-neutral-400">
                    <div className="flex items-center gap-3">
                      <span>
                        {copy.vol24hLabel} {formatPolymarketVolume(ev.volume24hr, langMode)}
                      </span>
                      <span>
                        {copy.totalVolLabel} {formatPolymarketVolume(ev.totalVolume, langMode)}
                      </span>
                    </div>
                    <span>
                      {copy.liqLabel} {formatPolymarketVolume(ev.liquidity, langMode)}
                    </span>
                  </div>
                </button>
              );
            })}
          </div>
        )}

        {/* Read-Only Implied Probability Disclaimer */}
        <div className="rounded-2xl bg-white dark:bg-[#1C1C1E] border border-black/[0.06] dark:border-white/[0.08] px-3.5 py-2.5 flex items-start gap-2 text-[11px] text-neutral-500 dark:text-neutral-400 leading-relaxed">
          <Info className="w-3.5 h-3.5 text-[var(--ios-accent)] shrink-0 mt-0.5" />
          <span>{copy.disclaimer}</span>
        </div>
      </div>

      {detailLayer}
    </div>
  );
};

export default PolymarketPulsePanel;
