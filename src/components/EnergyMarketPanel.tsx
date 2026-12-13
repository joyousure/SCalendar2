import React, { useState, useEffect, useMemo, useRef, useCallback } from 'react';
import { createPortal } from 'react-dom';
import {
  Plus,
  Search,
  Trash2,
  RefreshCw,
  ArrowUp,
  ArrowDown,
  Check,
  TrendingUp,
  Layers,
} from 'lucide-react';
import type { Language } from '../types/calendar';
import { getMarketTrendTheme } from '../utils/financeService';
import { BACK_PRIORITY, useSystemBackLayer } from '../utils/systemBack';
import { CircleCloseButton } from './IosNavChrome';
import {
  type EnergySubCategory,
  type EnergyInstrumentConfig,
  type EnergyQuoteRecord,
  type EnergyQuoteItem,
  type EnergyIntradayPoint,
  type EnergyProtocol,
  ENERGY_SUBCATEGORY_TABS,
  DEFAULT_ENERGY_INSTRUMENTS,
  OPTIONAL_ENERGY_PRESETS,
  isMarketWeekendNow,
  formatEnergyTick,
  formatEnergySignedChange,
  computeSelfConsistentQuote,
  loadCachedEnergyQuotesIdb,
  loadCustomEnergyWatchlistIdb,
  saveCustomEnergyWatchlistIdb,
  fetchAllEnergyMarketQuotes,
  fetchYahooIntradayFast,
  buildIntradayRangePoints,
} from '../utils/energyMarketService';

interface EnergyMarketPanelProps {
  language: Language;
  refreshTrigger: number;
  onSyncMetaChange?: (isSyncing: boolean, lastUpdatedAt?: string) => void;
  onOverlayVisibilityChange?: (isOpen: boolean) => void;
  onToast?: (msg: string) => void;
}

function inferProtocolFromCode(rawCode: string): {
  symbol: string;
  protocol: EnergyProtocol;
  exchange: string;
  contractUnit: string;
  sinaCode?: string;
  yahooSymbol?: string;
  tencentFallbackCode?: string;
  currency: 'USD' | 'CNY';
  defaultUnit: string;
} {
  const code = rawCode.trim();
  if (code.startsWith('hf_')) {
    return {
      symbol: code,
      protocol: 'sina_hf',
      exchange: 'NYMEX / ICE',
      contractUnit: '1手',
      sinaCode: code,
      currency: 'USD',
      defaultUnit: '美元/桶',
    };
  }
  if (code.startsWith('nf_')) {
    const inner = code.slice(3).toUpperCase();
    return {
      symbol: `nf_${inner}`,
      protocol: 'sina_nf',
      exchange: '国内期交所',
      contractUnit: '1手',
      sinaCode: `nf_${inner}`,
      tencentFallbackCode: `r_${inner}`,
      currency: 'CNY',
      defaultUnit: '元/吨',
    };
  }
  if (code.toLowerCase().startsWith('gb_')) {
    const norm = code.toLowerCase();
    const ticker = norm.slice(3).toUpperCase();
    return {
      symbol: norm,
      protocol: 'sina_gb',
      exchange: 'US Equity / ETF',
      contractUnit: '1股/份',
      sinaCode: norm,
      yahooSymbol: ticker,
      currency: 'USD',
      defaultUnit: '美元/股',
    };
  }
  if (/^(sh|sz)\d{6}$/i.test(code)) {
    const norm = code.toLowerCase();
    return {
      symbol: norm,
      protocol: 'sina_stock',
      exchange: norm.startsWith('sh') ? 'SSE' : 'SZSE',
      contractUnit: '100股/手',
      sinaCode: norm,
      tencentFallbackCode: norm,
      currency: 'CNY',
      defaultUnit: '元/股',
    };
  }
  const upperTicker = code.toUpperCase();
  const isCleanUsTicker = /^[A-Z]{1,6}$/.test(upperTicker);
  if (isCleanUsTicker) {
    const gbCode = `gb_${upperTicker.toLowerCase()}`;
    return {
      symbol: gbCode,
      protocol: 'sina_gb',
      exchange: 'US Equity / ETF',
      contractUnit: '1股/份',
      sinaCode: gbCode,
      yahooSymbol: upperTicker,
      currency: 'USD',
      defaultUnit: '美元/份',
    };
  }
  return {
    symbol: upperTicker,
    protocol: 'yahoo',
    exchange: 'GLOBAL',
    contractUnit: '1手',
    yahooSymbol: upperTicker,
    currency: 'USD',
    defaultUnit: '美元/份',
  };
}

export const EnergyMarketPanel: React.FC<EnergyMarketPanelProps> = ({
  language,
  refreshTrigger,
  onSyncMetaChange,
  onOverlayVisibilityChange,
  onToast,
}) => {
  const [subCategory, setSubCategory] = useState<EnergySubCategory>('crude');
  const [customInstruments, setCustomInstruments] = useState<EnergyInstrumentConfig[]>([]);
  const [quotesMap, setQuotesMap] = useState<Record<string, EnergyQuoteRecord>>({});
  const [isLoading, setIsLoading] = useState(false);
  const [selectedSymbol, setSelectedSymbol] = useState<string | null>(null);
  const [isAddModalOpen, setIsAddModalOpen] = useState(false);

  const quotesMapRef = useRef<Record<string, EnergyQuoteRecord>>(quotesMap);
  quotesMapRef.current = quotesMap;

  const abortControllerRef = useRef<AbortController | null>(null);
  const isMountedRef = useRef(true);

  const allInstruments = useMemo(
    () => [...DEFAULT_ENERGY_INSTRUMENTS, ...customInstruments],
    [customInstruments]
  );
  const allInstrumentsRef = useRef<EnergyInstrumentConfig[]>(allInstruments);
  allInstrumentsRef.current = allInstruments;

  const isWeekend = isMarketWeekendNow();

  // Notify ToolsView when a nested drawer or watchlist modal covers the screen so only 1 visible data-back="true" button exists
  useEffect(() => {
    onOverlayVisibilityChange?.(Boolean(selectedSymbol || isAddModalOpen));
  }, [selectedSymbol, isAddModalOpen, onOverlayVisibilityChange]);

  useEffect(() => {
    return () => {
      onOverlayVisibilityChange?.(false);
    };
  }, [onOverlayVisibilityChange]);

  const runEnergyFetch = useCallback(
    async (targetInstruments?: EnergyInstrumentConfig[]) => {
      abortControllerRef.current?.abort();
      const controller = new AbortController();
      abortControllerRef.current = controller;

      setIsLoading(true);
      onSyncMetaChange?.(true);

      try {
        const list = targetInstruments || allInstrumentsRef.current;
        const nextMap = await fetchAllEnergyMarketQuotes(
          list,
          quotesMapRef.current,
          controller.signal
        );
        if (!isMountedRef.current || controller.signal.aborted) return;
        setQuotesMap(nextMap);
        const latestUpdate = Object.values(nextMap)
          .filter((q) => q.isLive && q.updatedAt)
          .sort((a, b) => b.fetchedAtMs - a.fetchedAtMs)[0]?.updatedAt;
        onSyncMetaChange?.(false, latestUpdate);
      } catch (err) {
        if (err instanceof DOMException && err.name === 'AbortError') {
          return;
        }
        if (isMountedRef.current) {
          onSyncMetaChange?.(false);
        }
      } finally {
        if (isMountedRef.current && abortControllerRef.current === controller) {
          setIsLoading(false);
        }
      }
    },
    [onSyncMetaChange]
  );

  // Hydrate unified openAppDB() cache + custom watchlist on mount, then perform single-batch direct fetch
  useEffect(() => {
    isMountedRef.current = true;
    let active = true;
    (async () => {
      const [cachedQuotes, savedWatchlist] = await Promise.all([
        loadCachedEnergyQuotesIdb(),
        loadCustomEnergyWatchlistIdb(),
      ]);
      if (!active) return;
      if (Object.keys(cachedQuotes).length > 0) {
        setQuotesMap(cachedQuotes);
        quotesMapRef.current = cachedQuotes;
      }
      if (savedWatchlist.length > 0) {
        setCustomInstruments(savedWatchlist);
      }
      const mergedList = [...DEFAULT_ENERGY_INSTRUMENTS, ...savedWatchlist];
      await runEnergyFetch(mergedList);
    })();

    return () => {
      active = false;
      isMountedRef.current = false;
      abortControllerRef.current?.abort();
    };
  }, [runEnergyFetch]);

  // Trigger fresh fetch whenever user switches energy track (cancelling stale request via AbortController)
  const prevSubCatRef = useRef<EnergySubCategory>(subCategory);
  useEffect(() => {
    if (prevSubCatRef.current !== subCategory) {
      prevSubCatRef.current = subCategory;
      void runEnergyFetch();
    }
  }, [subCategory, runEnergyFetch]);

  // Trigger fresh fetch whenever user taps header Refresh
  const prevRefreshTriggerRef = useRef<number>(refreshTrigger);
  useEffect(() => {
    if (refreshTrigger !== prevRefreshTriggerRef.current) {
      prevRefreshTriggerRef.current = refreshTrigger;
      void runEnergyFetch();
    }
  }, [refreshTrigger, runEnergyFetch]);

  // Build normalized, self-consistent EnergyQuoteItem objects keyed by symbol
  const resolvedItemsMap = useMemo(() => {
    const map = new Map<string, EnergyQuoteItem>();
    for (const inst of allInstruments) {
      const cached = quotesMap[inst.symbol];
      if (cached && cached.price > 0) {
        const consistent = computeSelfConsistentQuote(
          cached.price,
          cached.open,
          cached.high,
          cached.low,
          cached.prevClose,
          inst.decimals,
          cached.updatedAt,
          cached.fetchedAtMs,
          inst.symbol,
          cached.intradayPoints
        );
        if (consistent) {
          map.set(inst.symbol, { ...inst, ...consistent });
          continue;
        }
      }
      map.set(inst.symbol, {
        ...inst,
        price: 0,
        open: 0,
        high: 0,
        low: 0,
        prevClose: 0,
        change: 0,
        changePct: 0,
        updatedAt: '',
        fetchedAtMs: 0,
        isLive: false,
      });
    }
    return map;
  }, [allInstruments, quotesMap]);

  const visibleItems = useMemo(
    () =>
      allInstruments
        .filter((inst) => inst.subCategory === subCategory)
        .map((inst) => resolvedItemsMap.get(inst.symbol)!)
        .filter(Boolean),
    [allInstruments, subCategory, resolvedItemsMap]
  );

  // Crude Track Derivative Arbitrage Cards (strictly bilateral price > 0, else '--')
  const brentQuote = resolvedItemsMap.get('hf_OIL');
  const wtiQuote = resolvedItemsMap.get('hf_CL');
  const rbobQuote = resolvedItemsMap.get('hf_RB');

  const brentWtiSpread = useMemo(() => {
    if (!brentQuote || !wtiQuote || brentQuote.price <= 0 || wtiQuote.price <= 0) {
      return { ready: false, value: 0, text: '--' };
    }
    const spread = Number((brentQuote.price - wtiQuote.price).toFixed(2));
    const sign = spread > 0 ? '+' : '';
    return {
      ready: true,
      value: spread,
      text: `${sign}${spread.toFixed(2)} 美元/桶`,
    };
  }, [brentQuote, wtiQuote]);

  const gasolineCrackSpread = useMemo(() => {
    if (!rbobQuote || !wtiQuote || rbobQuote.price <= 0 || wtiQuote.price <= 0) {
      return { ready: false, value: 0, text: '--' };
    }
    // Crack Spread: RBOB汽油现价 × 42 - WTI现价（美元/桶，2位小数）
    const crack = Number((rbobQuote.price * 42 - wtiQuote.price).toFixed(2));
    const sign = crack > 0 ? '+' : '';
    return {
      ready: true,
      value: crack,
      text: `${sign}${crack.toFixed(2)} 美元/桶`,
    };
  }, [rbobQuote, wtiQuote]);

  // Coal-Coke-Power Cycle Derivative Card: J / JM Ratio (strictly both > 0, else '--')
  const cokeQuote = resolvedItemsMap.get('nf_J0');
  const cokingCoalQuote = resolvedItemsMap.get('nf_JM0');

  const cokeCoalRatio = useMemo(() => {
    if (!cokeQuote || !cokingCoalQuote || cokeQuote.price <= 0 || cokingCoalQuote.price <= 0) {
      return { ready: false, ratio: 0, text: '--', isPressured: false };
    }
    const ratio = Number((cokeQuote.price / cokingCoalQuote.price).toFixed(2));
    return {
      ready: true,
      ratio,
      text: ratio.toFixed(2),
      isPressured: ratio < 1.35,
    };
  }, [cokeQuote, cokingCoalQuote]);

  const selectedItem = useMemo(
    () => (selectedSymbol ? resolvedItemsMap.get(selectedSymbol) || null : null),
    [selectedSymbol, resolvedItemsMap]
  );

  const handleUpdateIntradayPoints = useCallback(
    (symbol: string, points: EnergyIntradayPoint[]) => {
      if (points.length < 4) return;
      setQuotesMap((prev) => {
        const cur = prev[symbol];
        if (!cur) return prev;
        return {
          ...prev,
          [symbol]: {
            ...cur,
            intradayPoints: points,
          },
        };
      });
    },
    []
  );

  const handleAddCustomInstrument = useCallback(
    async (inst: EnergyInstrumentConfig) => {
      if (allInstrumentsRef.current.some((x) => x.symbol === inst.symbol)) {
        onToast?.('该品种已在自选列表中');
        return;
      }
      const nextCustom = [...customInstruments, { ...inst, isCustom: true }];
      setCustomInstruments(nextCustom);
      await saveCustomEnergyWatchlistIdb(nextCustom);
      onToast?.(`已添加自选：${inst.name}`);
      void runEnergyFetch([...DEFAULT_ENERGY_INSTRUMENTS, ...nextCustom]);
    },
    [customInstruments, onToast, runEnergyFetch]
  );

  const handleRemoveCustomInstrument = useCallback(
    async (symbol: string) => {
      const nextCustom = customInstruments.filter((x) => x.symbol !== symbol);
      setCustomInstruments(nextCustom);
      await saveCustomEnergyWatchlistIdb(nextCustom);
      if (selectedSymbol === symbol) setSelectedSymbol(null);
      onToast?.('已移除自选能源品种');
    },
    [customInstruments, selectedSymbol, onToast]
  );

  return (
    <div className="relative flex-1 min-h-0 flex flex-col gap-2.5 overflow-hidden">
      {/* 4-Track Energy Industry Chain Segmented Switcher */}
      <div className="mask-fade-x flex sm:grid sm:grid-cols-4 gap-1 p-1 rounded-full bg-[#E5E5EA]/75 dark:bg-[#1C1C1E] border border-black/[0.06] dark:border-white/[0.08] w-full shrink-0 overflow-x-auto no-scrollbar">
        {ENERGY_SUBCATEGORY_TABS.map((tab) => {
          const isActive = subCategory === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setSubCategory(tab.id)}
              className={`shrink-0 whitespace-nowrap px-3 sm:px-2 py-1.5 rounded-full text-xs sm:text-[13px] transition-all text-center cursor-pointer border min-w-0 ${
                isActive
                  ? 'bg-white dark:bg-[#3A3A3C] border-black/[0.06] dark:border-white/15 text-neutral-950 dark:text-white font-bold shadow-sm'
                  : 'bg-transparent border-transparent text-neutral-600 dark:text-neutral-400 hover:text-neutral-900 dark:hover:text-neutral-200 hover:bg-white/60 dark:hover:bg-white/[0.06] font-medium'
              }`}
            >
              {tab.label}
            </button>
          );
        })}
      </div>

      {/* Scrollable Energy Instrument List */}
      <div className="flex-1 min-h-0 overflow-y-auto space-y-2.5 py-0.5 pb-[calc(env(safe-area-inset-bottom)+80px)] pe-0.5">
        {/* Crude Track: 2 Derivative Arbitrage Metric Cards (Brent-WTI + US Gasoline Crack Spread) */}
        {subCategory === 'crude' && (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            {/* 1. 布伦特-WTI 跨区价差 */}
            <div className="w-full px-3.5 py-2.5 rounded-2xl bg-white dark:bg-[#1C1C1E] border border-black/[0.06] dark:border-white/[0.08] flex items-center justify-between gap-2.5 shadow-2xs">
              <div className="min-w-0 space-y-0.5">
                <div className="flex items-center gap-1.5 text-xs sm:text-[13px] font-bold text-neutral-900 dark:text-neutral-50 truncate">
                  <TrendingUp className="w-3.5 h-3.5 text-sky-500 shrink-0" />
                  <span className="truncate">布伦特-WTI 跨区价差</span>
                </div>
                <div className="text-[11px] font-mono tabular-nums text-neutral-500 dark:text-neutral-400 truncate">
                  Brent {brentQuote && brentQuote.price > 0 ? brentQuote.price.toFixed(2) : '--'}
                  {' · '}
                  WTI {wtiQuote && wtiQuote.price > 0 ? wtiQuote.price.toFixed(2) : '--'}
                </div>
              </div>
              <div
                className={`text-sm sm:text-[15px] font-extrabold font-mono tabular-nums shrink-0 ${
                  !brentWtiSpread.ready
                    ? 'text-neutral-400 dark:text-neutral-500'
                    : getMarketTrendTheme(language, brentWtiSpread.value >= 0).textClass
                }`}
              >
                {brentWtiSpread.text}
              </div>
            </div>

            {/* 2. 美国汽油裂解价差（Crack Spread） */}
            <div className="w-full px-3.5 py-2.5 rounded-2xl bg-white dark:bg-[#1C1C1E] border border-black/[0.06] dark:border-white/[0.08] flex items-center justify-between gap-2.5 shadow-2xs">
              <div className="min-w-0 space-y-0.5">
                <div className="flex items-center gap-1.5 text-xs sm:text-[13px] font-bold text-neutral-900 dark:text-neutral-50 truncate">
                  <Layers className="w-3.5 h-3.5 text-amber-500 shrink-0" />
                  <span className="truncate">美国汽油裂解价差（Crack Spread）</span>
                </div>
                <div className="text-[11px] text-neutral-500 dark:text-neutral-400 truncate">
                  反映北美炼厂加工利润
                </div>
              </div>
              <div
                className={`text-sm sm:text-[15px] font-extrabold font-mono tabular-nums shrink-0 ${
                  !gasolineCrackSpread.ready
                    ? 'text-neutral-400 dark:text-neutral-500'
                    : getMarketTrendTheme(language, gasolineCrackSpread.value >= 0).textClass
                }`}
              >
                {gasolineCrackSpread.text}
              </div>
            </div>
          </div>
        )}

        {/* Coal-Coke-Power Track: J/JM Ratio Card */}
        {subCategory === 'coal_power' && (
          <div className="w-full px-3.5 sm:px-4 py-2.5 rounded-2xl bg-white dark:bg-[#1C1C1E] border border-black/[0.06] dark:border-white/[0.08] flex items-center justify-between gap-3 shadow-2xs">
            <div className="min-w-0 space-y-0.5">
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="text-xs sm:text-[13px] font-bold text-neutral-900 dark:text-neutral-50 truncate">
                  焦炭/焦煤比值（J/JM Ratio）
                </span>
                {cokeCoalRatio.ready && cokeCoalRatio.isPressured && (
                  <span className="px-1.5 py-0.5 rounded bg-amber-500/15 text-amber-700 dark:text-amber-300 border border-amber-500/30 text-[10px] font-bold shrink-0">
                    焦企利润承压
                  </span>
                )}
              </div>
              <div className="text-[11px] font-mono tabular-nums text-neutral-500 dark:text-neutral-400 truncate">
                焦炭 {cokeQuote && cokeQuote.price > 0 ? cokeQuote.price.toFixed(1) : '--'}
                {' / '}
                焦煤 {cokingCoalQuote && cokingCoalQuote.price > 0 ? cokingCoalQuote.price.toFixed(1) : '--'}
                {' · '}
                警戒线 1.35
              </div>
            </div>
            <div
              className={`text-base sm:text-[17px] font-extrabold font-mono tabular-nums shrink-0 ${
                !cokeCoalRatio.ready
                  ? 'text-neutral-400 dark:text-neutral-500'
                  : cokeCoalRatio.isPressured
                  ? 'text-amber-600 dark:text-amber-400'
                  : 'text-neutral-900 dark:text-neutral-50'
              }`}
            >
              {cokeCoalRatio.text}
            </div>
          </div>
        )}

        {visibleItems.map((item) => {
          const hasPrice = item.price > 0;
          const isFlat = hasPrice && item.change === 0;
          const isUp = item.change > 0;
          const trendTheme = getMarketTrendTheme(language, isUp);

          const pricePrefix = item.currency === 'USD' ? '$' : '¥';
          const priceStr = hasPrice
            ? `${pricePrefix}${formatEnergyTick(item.price, item.decimals)}`
            : '--';
          const highStr = hasPrice
            ? `${pricePrefix}${formatEnergyTick(item.high, item.decimals)}`
            : '--';
          const lowStr = hasPrice
            ? `${pricePrefix}${formatEnergyTick(item.low, item.decimals)}`
            : '--';

          const changeStr = hasPrice
            ? formatEnergySignedChange(item.change, item.decimals)
            : '--';
          const pctStr = !hasPrice
            ? '--'
            : isFlat
            ? '0.00%'
            : `${isUp ? '▲ +' : '▼ '}${item.changePct.toFixed(2)}%`;

          const pctBadgeClass =
            !hasPrice || isFlat
              ? 'bg-neutral-200/70 dark:bg-white/10 text-neutral-600 dark:text-neutral-300 border border-neutral-300/60 dark:border-white/15'
              : trendTheme.badgeClass;

          const changeTextClass =
            !hasPrice || isFlat
              ? 'text-neutral-500 dark:text-neutral-400'
              : trendTheme.textClass;

          return (
            <button
              key={item.symbol}
              type="button"
              onClick={() => setSelectedSymbol(item.symbol)}
              className="ios-list-cv w-full text-start px-3.5 sm:px-4 py-3 sm:py-3.5 rounded-2xl bg-white dark:bg-[#1C1C1E] border border-black/[0.06] dark:border-white/[0.08] hover:border-blue-400/60 dark:hover:border-blue-400/50 hover:bg-white dark:hover:bg-[#2C2C2E]/80 transition-all cursor-pointer group flex items-center justify-between gap-2.5 shadow-2xs"
            >
              {/* Left Segment: Name + Code/Exchange/Unit/Status + High/Low */}
              <div className="min-w-0 flex-1 space-y-1">
                <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
                  <span className="font-bold text-sm sm:text-[15px] text-neutral-900 dark:text-neutral-50 leading-snug group-hover:text-blue-600 dark:group-hover:text-blue-400 transition-colors truncate">
                    {item.name}
                  </span>
                  {item.tagLabel && (
                    <span className="text-[11px] font-medium text-neutral-500 dark:text-neutral-400 shrink-0">
                      {item.tagLabel}
                    </span>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[11px] font-mono text-neutral-500 dark:text-neutral-400 leading-snug">
                  <span className="truncate">{item.symbol}</span>
                  <span aria-hidden="true">·</span>
                  <span className="shrink-0">{item.exchange}</span>
                  <span aria-hidden="true">·</span>
                  <span className="shrink-0">{item.unit}</span>
                  {isWeekend && (
                    <span className="px-1.5 py-[1px] rounded bg-neutral-200/80 dark:bg-white/10 text-neutral-600 dark:text-neutral-300 text-[10px] font-sans font-semibold shrink-0">
                      周末休市
                    </span>
                  )}
                  {item.isCustom && (
                    <span className="px-1.5 py-[1px] rounded bg-sky-500/12 text-sky-700 dark:text-sky-300 text-[10px] font-sans font-semibold shrink-0">
                      自选
                    </span>
                  )}
                </div>

                <div className="flex items-center gap-2.5 text-[11px] font-mono tabular-nums font-medium text-neutral-500 dark:text-neutral-400 leading-snug">
                  <span className="whitespace-nowrap">最高 {highStr}</span>
                  <span className="whitespace-nowrap">最低 {lowStr}</span>
                </div>
              </div>

              {/* Middle & Right Segments: Bold Tabular Price + Change + Rounded Pct Capsule */}
              <div className="flex items-center gap-2 sm:gap-2.5 shrink-0 font-mono tabular-nums">
                <div className="text-end">
                  <div className="text-[15px] sm:text-base font-extrabold tracking-tight text-neutral-950 dark:text-white leading-tight">
                    {priceStr}
                  </div>
                  <div
                    className={`text-[11.5px] font-bold tracking-tight leading-tight mt-0.5 ${changeTextClass}`}
                  >
                    {changeStr}
                  </div>
                </div>
                <span
                  className={`min-w-[78px] sm:min-w-[84px] px-2 sm:px-2.5 text-center py-1.5 rounded-xl text-[11.5px] sm:text-xs font-extrabold tracking-tight ${pctBadgeClass}`}
                >
                  {pctStr}
                </span>
              </div>
            </button>
          );
        })}
      </div>

      {/* Bottom-Right Floating '+' Custom Watchlist Button */}
      <button
        type="button"
        onClick={() => setIsAddModalOpen(true)}
        aria-label="添加自选能源品种"
        title="添加或管理自选能源品种"
        className="absolute bottom-3 end-3 z-20 min-w-[44px] min-h-[44px] w-11 h-11 rounded-full bg-[var(--ios-accent)] hover:opacity-95 text-white shadow-lg flex items-center justify-center active:scale-95 transition-all cursor-pointer"
      >
        <Plus className="w-5 h-5 stroke-[2.5]" />
      </button>

      {/* Pure Trader-Grade Energy Detail Drawer (Conditional Mount) */}
      {selectedItem && (
        <EnergyDetailDrawer
          item={selectedItem}
          language={language}
          isWeekend={isWeekend}
          isLoading={isLoading}
          onClose={() => setSelectedSymbol(null)}
          onRefresh={() => void runEnergyFetch()}
          onUpdateIntradayPoints={handleUpdateIntradayPoints}
          onRemoveCustom={
            selectedItem.isCustom
              ? () => void handleRemoveCustomInstrument(selectedItem.symbol)
              : undefined
          }
        />
      )}

      {/* Custom Energy Watchlist Modal (Conditional Mount) */}
      {isAddModalOpen && (
        <EnergyWatchlistModal
          existingSymbols={new Set(allInstruments.map((i) => i.symbol))}
          customInstruments={customInstruments}
          defaultSubCategory={subCategory}
          onAdd={handleAddCustomInstrument}
          onRemove={handleRemoveCustomInstrument}
          onClose={() => setIsAddModalOpen(false)}
        />
      )}
    </div>
  );
};

interface EnergyDetailDrawerProps {
  item: EnergyQuoteItem;
  language: Language;
  isWeekend: boolean;
  isLoading: boolean;
  onClose: () => void;
  onRefresh: () => void;
  onUpdateIntradayPoints: (symbol: string, points: EnergyIntradayPoint[]) => void;
  onRemoveCustom?: () => void;
}

const EnergyDetailDrawer: React.FC<EnergyDetailDrawerProps> = ({
  item,
  language,
  isWeekend,
  isLoading,
  onClose,
  onRefresh,
  onUpdateIntradayPoints,
  onRemoveCustom,
}) => {
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);
  const [asyncCurvePoints, setAsyncCurvePoints] = useState<EnergyIntradayPoint[] | null>(null);
  const svgRef = useRef<SVGSVGElement | null>(null);
  const onUpdateIntradayPointsRef = useRef(onUpdateIntradayPoints);
  onUpdateIntradayPointsRef.current = onUpdateIntradayPoints;

  useSystemBackLayer(true, onClose, BACK_PRIORITY.NESTED_MODAL, 'energy-detail-drawer');

  // Non-blocking async Yahoo 15m curve hydration for foreign contracts (3000ms timeout, zero loading spinner)
  useEffect(() => {
    setHoverIdx(null);
    setAsyncCurvePoints(null);

    if (!item.yahooSymbol) return;
    const controller = new AbortController();
    let active = true;

    fetchYahooIntradayFast(item.yahooSymbol, item.decimals, controller.signal)
      .then(({ points }) => {
        if (!active || controller.signal.aborted) return;
        if (points.length >= 4) {
          setAsyncCurvePoints(points);
          onUpdateIntradayPointsRef.current(item.symbol, points);
        }
      })
      .catch(() => {
        // Silent graceful fallback to OHLC trajectory
      });

    return () => {
      active = false;
      controller.abort();
    };
  }, [item.symbol, item.yahooSymbol, item.decimals]);

  const effectiveItem = useMemo<EnergyQuoteItem>(() => {
    if (asyncCurvePoints && asyncCurvePoints.length >= 4) {
      return { ...item, intradayPoints: asyncCurvePoints };
    }
    return item;
  }, [item, asyncCurvePoints]);

  const points = useMemo(() => buildIntradayRangePoints(effectiveItem), [effectiveItem]);
  const hasReal15mSeries = Boolean(
    effectiveItem.intradayPoints && effectiveItem.intradayPoints.length >= 4
  );

  const hasPrice = item.price > 0;
  const isFlat = hasPrice && item.change === 0;
  const isUp = item.change > 0;
  const trendTheme = getMarketTrendTheme(language, isUp);
  const strokeColor = !hasPrice || isFlat ? '#64748B' : trendTheme.strokeHex;

  const activePoint = hoverIdx !== null && points[hoverIdx] ? points[hoverIdx] : null;
  const displayPrice = activePoint ? activePoint.price : item.price;
  const pricePrefix = item.currency === 'USD' ? '$' : '¥';

  // Self-consistent OHLC Range & Zero-Division Guarded Range Bar Position + Day Amplitude
  const finalHigh = hasPrice ? Math.max(item.high || 0, item.price) : 0;
  const finalLow = hasPrice ? (item.low > 0 ? Math.min(item.low, item.price) : item.price) : 0;

  const rangePosPct = useMemo(() => {
    if (!hasPrice || finalHigh <= finalLow) return 50;
    const pct = ((item.price - finalLow) / (finalHigh - finalLow)) * 100;
    return Number(Math.max(0, Math.min(100, pct)).toFixed(2));
  }, [hasPrice, item.price, finalHigh, finalLow]);

  const amplitudePct = useMemo(() => {
    if (!hasPrice) return 0;
    const basePrice = item.prevClose > 0 ? item.prevClose : finalLow;
    if (basePrice <= 0) return 0;
    const amp = ((finalHigh - finalLow) / basePrice) * 100;
    return Number.isFinite(amp) && amp >= 0 ? Number(amp.toFixed(2)) : 0;
  }, [hasPrice, item.prevClose, finalHigh, finalLow]);

  // SVG Chart Geometry
  const VB_W = 540;
  const VB_H = 172;
  const PAD_L = 56;
  const PAD_R = 76;
  const PAD_T = 16;
  const PAD_B = 22;
  const PLOT_W = VB_W - PAD_L - PAD_R;
  const PLOT_H = VB_H - PAD_T - PAD_B;

  const vals = points.map((p) => p.price);
  if (item.prevClose > 0) vals.push(item.prevClose);
  const rawMin = vals.length > 0 ? Math.min(...vals) : 0;
  const rawMax = vals.length > 0 ? Math.max(...vals) : 1;
  const rawSpan = Math.max(rawMax - rawMin, Math.abs(displayPrice || 1) * 0.004);
  const yMin = rawMin - rawSpan * 0.14;
  const yMax = rawMax + rawSpan * 0.14;
  const ySpan = Math.max(yMax - yMin, 0.0001);

  const mapY = (val: number) => PAD_T + ((yMax - val) / ySpan) * PLOT_H;
  const mapX = (idx: number) =>
    points.length <= 1 ? PAD_L : PAD_L + (idx / (points.length - 1)) * PLOT_W;

  const polylineStr = points
    .map((p, idx) => `${mapX(idx).toFixed(1)},${mapY(p.price).toFixed(1)}`)
    .join(' ');
  const areaPathStr =
    points.length >= 2
      ? `M ${mapX(0).toFixed(1)} ${(PAD_T + PLOT_H).toFixed(1)} ${points
          .map((p, idx) => `L ${mapX(idx).toFixed(1)} ${mapY(p.price).toFixed(1)}`)
          .join(' ')} L ${mapX(points.length - 1).toFixed(1)} ${(PAD_T + PLOT_H).toFixed(1)} Z`
      : '';

  const yTicks = [yMax - ySpan * 0.08, (yMax + yMin) / 2, yMin + ySpan * 0.08];
  const prevCloseY = mapY(item.prevClose);
  const showPrevCloseLine =
    item.prevClose > 0 && prevCloseY >= PAD_T && prevCloseY <= PAD_T + PLOT_H;
  const lastPt = points.length > 0 ? points[points.length - 1] : null;
  const safeGradId = `energyArea_${item.symbol.replace(/[^a-zA-Z0-9_-]/g, '_')}`;

  const handlePointerMove = (clientX: number) => {
    if (!svgRef.current || points.length < 2) return;
    const rect = svgRef.current.getBoundingClientRect();
    const relX = ((clientX - rect.left) / rect.width) * VB_W;
    let closestIdx = 0;
    let bestDist = Infinity;
    for (let i = 0; i < points.length; i += 1) {
      const dist = Math.abs(mapX(i) - relX);
      if (dist < bestDist) {
        bestDist = dist;
        closestIdx = i;
      }
    }
    setHoverIdx(closestIdx);
  };

  const modalContent = (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center overflow-y-auto px-2.5 sm:px-5 pt-[max(1rem,calc(env(safe-area-inset-top)+0.5rem))] pb-[max(1rem,calc(env(safe-area-inset-bottom)+0.5rem))] bg-black/55 backdrop-blur-md select-none animate-modal-backdrop"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={item.name}
        className="my-auto w-full max-w-xl sm:max-w-2xl max-h-[calc(100dvh-2rem-env(safe-area-inset-top)-env(safe-area-inset-bottom))] flex flex-col overflow-hidden rounded-[22px] bg-white dark:bg-[#1C1C1E] [.amoled-mode_&]:bg-black border border-black/[0.08] dark:border-white/[0.08] shadow-2xl p-3 sm:p-4 gap-3 animate-modal-sheet"
      >
        {/* Top Bar with Top-Right Close Button (`data-back="true"`) */}
        <div className="shrink-0 flex items-center justify-between gap-2">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <h2 className="text-base sm:text-lg font-extrabold text-neutral-950 dark:text-white truncate">
                {item.name}
              </h2>
              {isWeekend && (
                <span className="px-1.5 py-0.5 rounded bg-neutral-200/80 dark:bg-white/10 text-neutral-600 dark:text-neutral-300 text-[10px] font-semibold shrink-0">
                  周末休市
                </span>
              )}
            </div>
            <p className="text-[11px] font-mono text-neutral-500 dark:text-neutral-400 truncate">
              {item.exchange} · {item.symbol} · {item.unit}
            </p>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            {onRemoveCustom && (
              <button
                type="button"
                onClick={onRemoveCustom}
                className="min-w-[36px] min-h-[36px] w-9 h-9 rounded-xl bg-rose-500/10 hover:bg-rose-500/20 text-rose-600 dark:text-rose-400 flex items-center justify-center cursor-pointer transition-colors"
                title="移除自选"
                aria-label="移除自选"
              >
                <Trash2 className="w-4 h-4" />
              </button>
            )}
            <button
              type="button"
              onClick={onRefresh}
              disabled={isLoading}
              className="min-w-[36px] min-h-[36px] w-9 h-9 rounded-xl bg-neutral-100 dark:bg-white/[0.08] hover:bg-neutral-200 dark:hover:bg-white/15 text-neutral-600 dark:text-neutral-300 flex items-center justify-center cursor-pointer transition-colors"
              title="刷新实时行情"
              aria-label="刷新实时行情"
            >
              <RefreshCw className={`w-4 h-4 ${isLoading ? 'animate-spin' : ''}`} />
            </button>
            <CircleCloseButton
              dataBack
              ariaLabel="关闭"
              onClick={onClose}
            />
          </div>
        </div>

        {/* Pure Trader-Grade Drawer Body */}
        <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain space-y-3 pe-0.5">
          {/* 1. Quote Hero & Intraday Trajectory Curve */}
          <div className="rounded-2xl bg-[#F2F2F7] dark:bg-[#2C2C2E] border border-black/[0.06] dark:border-white/[0.08] p-3 sm:p-4 space-y-3">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <div className="flex flex-wrap items-baseline gap-2.5">
                <span className="text-2xl sm:text-3xl font-black tracking-tight text-neutral-950 dark:text-white font-mono tabular-nums leading-none">
                  {hasPrice ? `${pricePrefix}${formatEnergyTick(displayPrice, item.decimals)}` : '--'}
                </span>
                {hasPrice && (
                  <span
                    className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-lg text-xs font-extrabold font-mono tabular-nums ${
                      isFlat
                        ? 'bg-neutral-200/80 dark:bg-white/10 text-neutral-600 dark:text-neutral-300'
                        : trendTheme.badgeClass
                    }`}
                  >
                    {!isFlat &&
                      (isUp ? (
                        <ArrowUp className="w-3 h-3 stroke-[2.75]" />
                      ) : (
                        <ArrowDown className="w-3 h-3 stroke-[2.75]" />
                      ))}
                    <span>{formatEnergySignedChange(item.change, item.decimals)}</span>
                    <span>({isFlat ? '0.00%' : `${isUp ? '+' : ''}${item.changePct.toFixed(2)}%`})</span>
                  </span>
                )}
              </div>
              <span className="text-[11px] font-mono tabular-nums text-neutral-500 dark:text-neutral-400">
                {activePoint
                  ? `分时 ${activePoint.timeLabel}`
                  : hasReal15mSeries
                  ? '15分钟分时走势'
                  : '日内高低轨迹'}
              </span>
            </div>

            {/* Instant OHLC Trajectory -> Smoothly Upgraded to 15m Yahoo Intraday Curve */}
            <div className="relative w-full h-[160px] sm:h-[176px] flex items-center justify-center overflow-hidden">
              {points.length < 2 ? (
                <div className="text-xs text-neutral-400 dark:text-neutral-500">
                  暂无有效盘口价格轨迹
                </div>
              ) : (
                <svg
                  ref={svgRef}
                  viewBox={`0 0 ${VB_W} ${VB_H}`}
                  preserveAspectRatio="xMidYMid meet"
                  className="w-full h-full touch-none cursor-crosshair"
                  onMouseMove={(e) => handlePointerMove(e.clientX)}
                  onMouseLeave={() => setHoverIdx(null)}
                  onTouchMove={(e) => {
                    if (e.touches[0]) handlePointerMove(e.touches[0].clientX);
                  }}
                  onTouchEnd={() => setHoverIdx(null)}
                >
                  <defs>
                    <linearGradient id={safeGradId} x1="0" y1="0" x2="0" y2="1">
                      <stop offset="0%" stopColor={strokeColor} stopOpacity="0.24" />
                      <stop offset="100%" stopColor={strokeColor} stopOpacity="0.0" />
                    </linearGradient>
                  </defs>

                  {yTicks.map((tickVal, idx) => {
                    const yPos = mapY(tickVal);
                    return (
                      <g key={idx}>
                        <line
                          x1={PAD_L}
                          x2={VB_W - PAD_R}
                          y1={yPos}
                          y2={yPos}
                          stroke="currentColor"
                          className="text-neutral-300/70 dark:text-neutral-700/60"
                          strokeWidth="1"
                        />
                        <text
                          x={PAD_L - 8}
                          y={yPos + 4}
                          textAnchor="end"
                          className="fill-neutral-500 dark:fill-neutral-400 text-[10.5px] font-mono tabular-nums"
                        >
                          {formatEnergyTick(tickVal, item.decimals)}
                        </text>
                      </g>
                    );
                  })}

                  {showPrevCloseLine && (
                    <g>
                      <line
                        x1={PAD_L}
                        x2={VB_W - PAD_R + 4}
                        y1={prevCloseY}
                        y2={prevCloseY}
                        stroke="currentColor"
                        className="text-neutral-400 dark:text-neutral-500"
                        strokeWidth="1.25"
                        strokeDasharray="3 5"
                      />
                      <text
                        x={VB_W - PAD_R + 8}
                        y={prevCloseY - 5}
                        className="fill-neutral-500 dark:fill-neutral-400 text-[11px]"
                      >
                        昨结/昨收
                      </text>
                      <text
                        x={VB_W - PAD_R + 8}
                        y={prevCloseY + 8}
                        className="fill-neutral-700 dark:fill-neutral-200 text-[10.5px] font-mono font-semibold tabular-nums"
                      >
                        {formatEnergyTick(item.prevClose, item.decimals)}
                      </text>
                    </g>
                  )}

                  {areaPathStr && <path d={areaPathStr} fill={`url(#${safeGradId})`} />}
                  <polyline
                    fill="none"
                    stroke={strokeColor}
                    strokeWidth="2.4"
                    strokeLinejoin="round"
                    strokeLinecap="round"
                    points={polylineStr}
                  />

                  {lastPt && (
                    <circle
                      cx={mapX(points.length - 1)}
                      cy={mapY(lastPt.price)}
                      r="4"
                      fill={strokeColor}
                      className="stroke-white dark:stroke-neutral-900"
                      strokeWidth="1.5"
                    />
                  )}

                  <line
                    x1={PAD_L}
                    x2={VB_W - PAD_R}
                    y1={PAD_T + PLOT_H}
                    y2={PAD_T + PLOT_H}
                    stroke="currentColor"
                    className="text-neutral-400 dark:text-neutral-600"
                    strokeWidth="1"
                  />

                  <text
                    x={PAD_L + 4}
                    y={PAD_T + PLOT_H + 15}
                    textAnchor="start"
                    className="fill-neutral-500 dark:fill-neutral-400 text-[10px] font-mono tabular-nums"
                  >
                    {points[0]?.timeLabel}
                  </text>
                  <text
                    x={PAD_L + PLOT_W / 2}
                    y={PAD_T + PLOT_H + 15}
                    textAnchor="middle"
                    className="fill-neutral-500 dark:fill-neutral-400 text-[10px] font-mono tabular-nums"
                  >
                    {points[Math.floor(points.length / 2)]?.timeLabel}
                  </text>
                  <text
                    x={VB_W - PAD_R}
                    y={PAD_T + PLOT_H + 15}
                    textAnchor="end"
                    className="fill-neutral-500 dark:fill-neutral-400 text-[10px] font-mono tabular-nums"
                  >
                    {points[points.length - 1]?.timeLabel}
                  </text>

                  {hoverIdx !== null && points[hoverIdx] && (
                    <g>
                      <line
                        x1={mapX(hoverIdx)}
                        x2={mapX(hoverIdx)}
                        y1={PAD_T}
                        y2={PAD_T + PLOT_H}
                        stroke="currentColor"
                        className="text-neutral-400 dark:text-neutral-500"
                        strokeWidth="1"
                        strokeDasharray="2 3"
                      />
                      <circle
                        cx={mapX(hoverIdx)}
                        cy={mapY(points[hoverIdx].price)}
                        r="5"
                        fill={strokeColor}
                        stroke="#ffffff"
                        strokeWidth="2"
                      />
                    </g>
                  )}
                </svg>
              )}
            </div>
          </div>

          {/* 2. Intraday Range Bar (日内波幅刻度条 & 当日振幅) */}
          <div className="rounded-2xl bg-[#F2F2F7] dark:bg-[#2C2C2E] border border-black/[0.06] dark:border-white/[0.08] p-3 sm:p-4 space-y-2.5">
            <div className="flex items-center justify-between gap-2 text-xs">
              <span className="font-bold text-neutral-800 dark:text-neutral-200">
                日内波幅区间（Range Bar）
              </span>
              <span className="font-mono tabular-nums font-bold text-sky-700 dark:text-sky-300">
                当日振幅 {hasPrice ? `${amplitudePct.toFixed(2)}%` : '0.00%'}
              </span>
            </div>

            <div className="relative pt-1 pb-0.5">
              <div className="relative h-2 w-full rounded-full bg-neutral-200 dark:bg-neutral-700/80 overflow-hidden">
                <div
                  className="h-full rounded-full transition-all duration-300"
                  style={{
                    width: `${rangePosPct}%`,
                    backgroundColor: strokeColor,
                  }}
                />
              </div>
              <div
                aria-hidden="true"
                className="absolute top-[2px] -translate-x-1/2 w-3.5 h-3.5 rounded-full border-2 border-white dark:border-neutral-900 shadow-sm transition-all duration-300"
                style={{
                  left: `${rangePosPct}%`,
                  backgroundColor: strokeColor,
                }}
              />
            </div>

            <div className="flex items-center justify-between gap-2 text-[11px] font-mono tabular-nums text-neutral-600 dark:text-neutral-300">
              <span>
                日低 {hasPrice ? `${pricePrefix}${formatEnergyTick(finalLow, item.decimals)}` : '--'}
              </span>
              <span className="font-bold text-neutral-900 dark:text-white">
                分位 {rangePosPct.toFixed(0)}%
              </span>
              <span>
                日高 {hasPrice ? `${pricePrefix}${formatEnergyTick(finalHigh, item.decimals)}` : '--'}
              </span>
            </div>
          </div>

          {/* 3. Contract Core Specs & Complete Board Data Table */}
          <div className="rounded-2xl bg-[#F2F2F7] dark:bg-[#2C2C2E] border border-black/[0.06] dark:border-white/[0.08] p-3 sm:p-4 space-y-2.5">
            <div className="text-xs font-bold text-neutral-800 dark:text-neutral-200">
              核心合约规格与盘口参数
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 text-xs">
              <div className="rounded-xl bg-white dark:bg-[#1C1C1E] border border-black/[0.06] dark:border-white/[0.08] px-2.5 py-2 flex flex-col gap-0.5">
                <span className="text-[11px] text-neutral-500 dark:text-neutral-400">交易所</span>
                <span className="font-mono font-bold text-neutral-900 dark:text-neutral-100 truncate">
                  {item.exchange}
                </span>
              </div>
              <div className="rounded-xl bg-white dark:bg-[#1C1C1E] border border-black/[0.06] dark:border-white/[0.08] px-2.5 py-2 flex flex-col gap-0.5">
                <span className="text-[11px] text-neutral-500 dark:text-neutral-400">合约代码</span>
                <span className="font-mono font-bold text-neutral-900 dark:text-neutral-100 truncate">
                  {item.symbol}
                </span>
              </div>
              <div className="rounded-xl bg-white dark:bg-[#1C1C1E] border border-black/[0.06] dark:border-white/[0.08] px-2.5 py-2 flex flex-col gap-0.5">
                <span className="text-[11px] text-neutral-500 dark:text-neutral-400">计价单位</span>
                <span className="font-bold text-neutral-900 dark:text-neutral-100 truncate">
                  {item.unit}
                </span>
              </div>
              <div className="col-span-2 sm:col-span-3 rounded-xl bg-white dark:bg-[#1C1C1E] border border-black/[0.06] dark:border-white/[0.08] px-2.5 py-2 flex items-center justify-between gap-2">
                <span className="text-[11px] text-neutral-500 dark:text-neutral-400">
                  合约乘数 / 交易单位
                </span>
                <span className="font-mono font-bold text-neutral-900 dark:text-neutral-100">
                  {item.contractUnit}
                </span>
              </div>
            </div>

            <div className="pt-2 border-t border-neutral-200/80 dark:border-neutral-700/70 grid grid-cols-2 sm:grid-cols-3 gap-x-4 gap-y-1.5 text-xs">
              <div className="flex items-center justify-between gap-2">
                <span className="text-neutral-500 dark:text-neutral-400">开盘</span>
                <span className="font-mono tabular-nums font-bold text-neutral-900 dark:text-neutral-100">
                  {hasPrice ? `${pricePrefix}${formatEnergyTick(item.open, item.decimals)}` : '--'}
                </span>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-neutral-500 dark:text-neutral-400">昨结/昨收</span>
                <span className="font-mono tabular-nums font-bold text-neutral-900 dark:text-neutral-100">
                  {hasPrice ? `${pricePrefix}${formatEnergyTick(item.prevClose, item.decimals)}` : '--'}
                </span>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-neutral-500 dark:text-neutral-400">最高</span>
                <span className="font-mono tabular-nums font-bold text-neutral-900 dark:text-neutral-100">
                  {hasPrice ? `${pricePrefix}${formatEnergyTick(finalHigh, item.decimals)}` : '--'}
                </span>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-neutral-500 dark:text-neutral-400">最低</span>
                <span className="font-mono tabular-nums font-bold text-neutral-900 dark:text-neutral-100">
                  {hasPrice ? `${pricePrefix}${formatEnergyTick(finalLow, item.decimals)}` : '--'}
                </span>
              </div>
              <div className="col-span-2 sm:col-span-2 flex items-center justify-between gap-2">
                <span className="text-neutral-500 dark:text-neutral-400">更新时刻</span>
                <span className="font-mono tabular-nums font-semibold text-neutral-600 dark:text-neutral-300">
                  {item.updatedAt || '--'}
                </span>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );

  return typeof document !== 'undefined' ? createPortal(modalContent, document.body) : modalContent;
};

interface EnergyWatchlistModalProps {
  existingSymbols: Set<string>;
  customInstruments: EnergyInstrumentConfig[];
  defaultSubCategory: EnergySubCategory;
  onAdd: (inst: EnergyInstrumentConfig) => void;
  onRemove: (symbol: string) => void;
  onClose: () => void;
}

const EnergyWatchlistModal: React.FC<EnergyWatchlistModalProps> = ({
  existingSymbols,
  customInstruments,
  defaultSubCategory,
  onAdd,
  onRemove,
  onClose,
}) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [customCode, setCustomCode] = useState('');
  const [customName, setCustomName] = useState('');
  const [customSubCat, setCustomSubCat] = useState<EnergySubCategory>(defaultSubCategory);
  const [customDecimals, setCustomDecimals] = useState<number>(2);
  const [customUnit, setCustomUnit] = useState('');

  useSystemBackLayer(true, onClose, BACK_PRIORITY.NESTED_MODAL + 1, 'energy-watchlist-modal');

  const filteredPresets = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return OPTIONAL_ENERGY_PRESETS;
    return OPTIONAL_ENERGY_PRESETS.filter(
      (item) =>
        item.name.toLowerCase().includes(q) ||
        item.symbol.toLowerCase().includes(q) ||
        item.exchange.toLowerCase().includes(q)
    );
  }, [searchQuery]);

  const handleSubmitCustom = () => {
    const rawCode = customCode.trim();
    const rawName = customName.trim();
    if (!rawCode || !rawName) return;

    const inferred = inferProtocolFromCode(rawCode);
    const newItem: EnergyInstrumentConfig = {
      symbol: inferred.symbol,
      subCategory: customSubCat,
      name: rawName,
      exchange: inferred.exchange,
      contractUnit: inferred.contractUnit,
      sinaCode: inferred.sinaCode,
      yahooSymbol: inferred.yahooSymbol,
      tencentFallbackCode: inferred.tencentFallbackCode,
      protocol: inferred.protocol,
      unit: customUnit.trim() || inferred.defaultUnit,
      currency: inferred.currency,
      decimals: customDecimals,
      isCustom: true,
    };

    onAdd(newItem);
    setCustomCode('');
    setCustomName('');
    setCustomUnit('');
  };

  const modalContent = (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center overflow-y-auto px-3 pt-[max(1rem,calc(env(safe-area-inset-top)+0.5rem))] pb-[max(1rem,calc(env(safe-area-inset-bottom)+0.5rem))] bg-black/55 backdrop-blur-md select-none animate-modal-backdrop"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="自选能源品种管理"
        className="my-auto w-full max-w-lg max-h-[calc(100dvh-2rem-env(safe-area-inset-top)-env(safe-area-inset-bottom))] flex flex-col overflow-hidden rounded-[22px] bg-white dark:bg-[#1C1C1E] [.amoled-mode_&]:bg-black border border-black/[0.08] dark:border-white/[0.08] shadow-2xl p-3.5 sm:p-4 gap-3 animate-modal-sheet"
      >
        <div className="shrink-0 flex items-center justify-between gap-2">
          <h3 className="text-base font-extrabold text-neutral-950 dark:text-white truncate">
            扩展自选能源品种
          </h3>
          <CircleCloseButton
            dataBack
            ariaLabel="关闭"
            onClick={onClose}
          />
        </div>

        <div className="flex-1 min-h-0 overflow-y-auto space-y-3 pe-0.5">
          {/* Search Presets */}
          <div className="relative">
            <Search className="w-4 h-4 text-neutral-400 absolute start-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              onKeyDown={(e) => {
                if (e.nativeEvent.isComposing || e.keyCode === 229) return;
              }}
              placeholder="搜索预设品种（如：海油、燃料油、宁德时代、USO...）"
              className="w-full ps-9 pe-3 py-2.5 rounded-xl bg-[#F2F2F7] dark:bg-[#2C2C2E] border border-black/[0.06] dark:border-white/[0.08] text-base sm:text-sm text-neutral-900 dark:text-neutral-100 placeholder:text-neutral-400 focus:outline-none focus:ring-2 focus:ring-[var(--ios-accent-ring)]"
            />
          </div>

          {/* Currently Added Custom Watchlist */}
          {customInstruments.length > 0 && (
            <div className="space-y-1.5">
              <div className="text-xs font-bold text-neutral-500 dark:text-neutral-400 px-0.5">
                已添加自选 ({customInstruments.length})
              </div>
              <div className="space-y-1.5">
                {customInstruments.map((inst) => (
                  <div
                    key={inst.symbol}
                    className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-sky-500/8 dark:bg-sky-500/12 border border-sky-500/20"
                  >
                    <div className="min-w-0">
                      <div className="text-xs font-bold text-neutral-900 dark:text-neutral-100 truncate">
                        {inst.name}
                      </div>
                      <div className="text-[11px] font-mono text-neutral-500 dark:text-neutral-400 truncate">
                        {inst.symbol} · {inst.exchange} · {inst.unit}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => onRemove(inst.symbol)}
                      className="min-w-[36px] min-h-[36px] px-2.5 py-1 rounded-lg bg-rose-500/12 hover:bg-rose-500/20 text-rose-600 dark:text-rose-400 text-xs font-bold cursor-pointer shrink-0"
                    >
                      移除
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Presets List */}
          <div className="space-y-1.5">
            <div className="text-xs font-bold text-neutral-500 dark:text-neutral-400 px-0.5">
              热门能源扩展标的
            </div>
            <div className="space-y-1.5">
              {filteredPresets.map((preset) => {
                const added = existingSymbols.has(preset.symbol);
                return (
                  <div
                    key={preset.symbol}
                    className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-neutral-100/80 dark:bg-neutral-800/70 border border-neutral-200/70 dark:border-white/10"
                  >
                    <div className="min-w-0">
                      <div className="text-xs font-bold text-neutral-900 dark:text-neutral-100 truncate">
                        {preset.name}
                      </div>
                      <div className="text-[11px] font-mono text-neutral-500 dark:text-neutral-400 truncate">
                        {preset.symbol} · {preset.exchange} · {preset.unit}
                      </div>
                    </div>
                    {added ? (
                      <span className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-neutral-200/80 dark:bg-white/10 text-neutral-500 dark:text-neutral-400 text-xs font-semibold shrink-0">
                        <Check className="w-3.5 h-3.5" />
                        已添加
                      </span>
                    ) : (
                      <button
                        type="button"
                        onClick={() => onAdd(preset)}
                        className="min-h-[36px] px-3 py-1.5 rounded-lg bg-sky-600 hover:bg-sky-700 text-white text-xs font-bold cursor-pointer shrink-0 transition-colors"
                      >
                        添加
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          </div>

          {/* Manual Custom Code Form */}
          <div className="rounded-xl bg-[#F2F2F7] dark:bg-[#2C2C2E] border border-black/[0.06] dark:border-white/[0.08] p-3 space-y-2.5">
            <div className="text-xs font-bold text-neutral-800 dark:text-neutral-200">
              手动录入代码（支持 nf_* / hf_* / gb_* / sh* / sz* / 美股代码）
            </div>
            <div className="grid grid-cols-2 gap-2">
              <input
                type="text"
                value={customCode}
                onChange={(e) => setCustomCode(e.target.value)}
                onKeyDown={(e) => {
                  if (e.nativeEvent.isComposing || e.keyCode === 229) return;
                  if (e.key === 'Enter') handleSubmitCustom();
                }}
                placeholder="代码如 nf_BU0 / CVX"
                className="px-2.5 py-2 rounded-lg bg-white dark:bg-[#1C1C1E] border border-black/[0.08] dark:border-white/[0.08] text-base sm:text-xs text-neutral-900 dark:text-neutral-100 focus:outline-none focus:ring-2 focus:ring-[var(--ios-accent-ring)]"
              />
              <input
                type="text"
                value={customName}
                onChange={(e) => setCustomName(e.target.value)}
                onKeyDown={(e) => {
                  if (e.nativeEvent.isComposing || e.keyCode === 229) return;
                  if (e.key === 'Enter') handleSubmitCustom();
                }}
                placeholder="名称如 沥青主连"
                className="px-2.5 py-2 rounded-lg bg-white dark:bg-[#1C1C1E] border border-black/[0.08] dark:border-white/[0.08] text-base sm:text-xs text-neutral-900 dark:text-neutral-100 focus:outline-none focus:ring-2 focus:ring-[var(--ios-accent-ring)]"
              />
            </div>
            <div className="grid grid-cols-3 gap-2">
              <select
                value={customSubCat}
                onChange={(e) => setCustomSubCat(e.target.value as EnergySubCategory)}
                className="px-2 py-2 rounded-lg bg-white dark:bg-[#1C1C1E] border border-black/[0.08] dark:border-white/[0.08] text-base sm:text-xs text-neutral-900 dark:text-neutral-100"
              >
                {ENERGY_SUBCATEGORY_TABS.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.label}
                  </option>
                ))}
              </select>
              <input
                type="text"
                value={customUnit}
                onChange={(e) => setCustomUnit(e.target.value)}
                placeholder="单位（可选）"
                className="px-2 py-2 rounded-lg bg-white dark:bg-[#1C1C1E] border border-black/[0.08] dark:border-white/[0.08] text-base sm:text-xs text-neutral-900 dark:text-neutral-100"
              />
              <select
                value={customDecimals}
                onChange={(e) => setCustomDecimals(Number(e.target.value))}
                className="px-2 py-2 rounded-lg bg-white dark:bg-[#1C1C1E] border border-black/[0.08] dark:border-white/[0.08] text-base sm:text-xs text-neutral-900 dark:text-neutral-100"
              >
                <option value={0}>整数位</option>
                <option value={1}>1 位小数</option>
                <option value={2}>2 位小数</option>
                <option value={3}>3 位小数</option>
                <option value={4}>4 位小数</option>
              </select>
            </div>
            <button
              type="button"
              disabled={!customCode.trim() || !customName.trim()}
              onClick={handleSubmitCustom}
              className="w-full min-h-[44px] py-2 rounded-full bg-[var(--ios-accent)] hover:opacity-95 disabled:opacity-45 text-white text-xs font-bold cursor-pointer transition-all active:scale-[0.98]"
            >
              添加至自选能源
            </button>
          </div>
        </div>
      </div>
    </div>
  );

  return typeof document !== 'undefined' ? createPortal(modalContent, document.body) : modalContent;
};

export default EnergyMarketPanel;
