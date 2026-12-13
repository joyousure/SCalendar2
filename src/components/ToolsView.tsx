import React, { useState, useEffect, useRef, useMemo, useCallback, lazy, Suspense } from 'react';
import { AppSettings, CalendarEvent } from '../types/calendar';
import { CountdownItem } from '../types/countdown';
import { getExtraLabels, getTranslation, isChineseLocale, isRtlLanguage } from '../utils/i18n';
import { toDateString } from '../utils/dateUtils';
import { runSharedTransition, sharedTransitionStyle } from '../utils/viewTransitions';
import {
  LiveMarketQuote,
  MarketCategory,
  MarketRegion,
  LiveForexSnapshot,
  ForexPairSeries,
  ForexPairTimeframe,
  LiveBenchmarkRates,
  Big4DepositRatesSnapshot,
  MacroIndicator,
  fetchAllLiveMarketQuotes,
  loadCachedMarketQuotes,
  fetchLiveForexRates,
  loadCachedForexRates,
  loadOfflineCachedForexSnapshot,
  fetchForexPairSeries,
  fetchLiveBenchmarkRates,
  loadCachedBenchmarkRates,
  fetchLiveBig4DepositRates,
  loadCachedBig4DepositRates,
  fetchLiveMacroIndicators,
  loadCachedMacroIndicators,
  fetchLiveMajorMacroMatrix,
  getQuoteShortName,
  getMarketTrendTheme,
} from '../utils/financeService';
import {
  getNewYorkFxMarketStatus,
  computeCanonicalPairDeskInfo,
} from '../utils/forexDeskService';
import { BACK_PRIORITY, useSystemBackLayer } from '../utils/systemBack';
import { resolvePolymarketLangMode } from '../utils/polymarketService';

const MarketAnalysisModal = lazy(() =>
  import('./MarketAnalysisModal').then((m) => ({ default: m.MarketAnalysisModal }))
);
const MajorMacroMatrixModal = lazy(() =>
  import('./MajorMacroMatrixModal').then((m) => ({ default: m.MajorMacroMatrixModal }))
);
const OpinionsHubPanel = lazy(() =>
  import('./OpinionsHubPanel').then((m) => ({ default: m.OpinionsHubPanel }))
);
const LifeGuidePanel = lazy(() =>
  import('./LifeGuidePanel').then((m) => ({ default: m.LifeGuidePanel }))
);
const MetalArbitrageTerminal = lazy(() =>
  import('./MetalArbitrageTerminal').then((m) => ({ default: m.MetalArbitrageTerminal }))
);
const EnergyMarketPanel = lazy(() =>
  import('./EnergyMarketPanel').then((m) => ({ default: m.EnergyMarketPanel }))
);
const PolymarketPulsePanel = lazy(() =>
  import('./PolymarketPulsePanel').then((m) => ({ default: m.PolymarketPulsePanel }))
);
const TravelPanel = lazy(() =>
  import('./TravelPanel').then((m) => ({ default: m.TravelPanel }))
);
const RatesPanel = lazy(() =>
  import('./RatesPanel').then((m) => ({ default: m.RatesPanel }))
);
const SpeedTestPanel = lazy(() =>
  import('./SpeedTestPanel').then((m) => ({ default: m.SpeedTestPanel }))
);
const DateCalcPanel = lazy(() =>
  import('./DateCalcPanel').then((m) => ({ default: m.DateCalcPanel }))
);
const ExploreLearningView = lazy(() =>
  import('./ExploreLearningView').then((m) => ({ default: m.ExploreLearningView }))
);
const ExploreEnglishModal = lazy(() =>
  import('./ExploreEnglishModal').then((m) => ({ default: m.ExploreEnglishModal }))
);
const LawsModal = lazy(() =>
  import('./LawsModal').then((m) => ({ default: m.LawsModal }))
);
import type { LawsInitialTarget } from './LawsModal';
import { CountdownView } from './CountdownView';
import {
  Activity,
  Sparkles,
  RefreshCw,
  ArrowRightLeft,
  Award,
  Leaf,
  Copy,
  Check,
  TrendingUp,
} from 'lucide-react';
import { CircleCloseButton } from './IosNavChrome';
import { ShimmerSkeleton } from './ShimmerSkeleton';

interface ToolsViewProps {
  settings: AppSettings;
  events?: CalendarEvent[];
  countdowns?: CountdownItem[];
  onUpdateEvent?: (event: CalendarEvent) => void;
  onUpdateCountdowns?: (items: CountdownItem[]) => void;
  onOpenWeather: () => void;
  onNavigateToCalendar: () => void;
  onOpenSettings: () => void;
  requestedSubTab?: {
    tab: ToolSubTab;
    seq: number;
    articleId?: string;
    lifeGuideEntryId?: string;
    lawsTarget?: Omit<LawsInitialTarget, 'seq'>;
  } | null;
  toolsResetSeq?: number;
  onSuppressFabChange?: (hidden: boolean) => void;
  onDetailModeChange?: (isDetail: boolean) => void;
}

// 13 Tools categorized by Financial, Learning, Legal, and Utilities
export type ToolSubTab =
  | 'stocks'      // 📈 股市能源 (原股指金属)
  | 'macro'       // 📊 经济指标 (原宏观经济)
  | 'rates'       // 💰 存贷测算 (商贷/公积金/组合贷 + 提前还贷 + 分期明细)
  | 'forex'       // 💱 实时汇率 (原极简汇率)
  | 'travel'      // 🚄 交通出行 (高铁/航班/接驳 + 排序 + 经停)
  | 'speedtest'   // ⚡ 网络测速 (全球网测体系)
  | 'countdowns'  // ⏱️ 倒数日
  | 'calc'        // 🔢 日期计算 (原日期推算：恢复偏移及生辰年龄精算)
  | 'opinions'    // 📰 观点荟萃 (5大权威媒体评论实时采集 + 离线备份)
  | 'life_guide'  // 🧭 人生指南 (高性价比循证生活手册 · 全离线IndexedDB存档)
  | 'explore'     // 📚 探索学习中心
  | 'english'     // 🎓 雅思英语精研库
  | 'laws';       // ⚖️ 法律法规与案例库

type StockSubTab = MarketRegion | 'wind';

export const ToolsView: React.FC<ToolsViewProps> = ({
  settings,
  events = [],
  countdowns = [],
  onUpdateEvent = () => {},
  onUpdateCountdowns = () => {},
  requestedSubTab = null,
  toolsResetSeq = 0,
  onSuppressFabChange,
  onDetailModeChange,
}) => {
  const t = getTranslation(settings.language);
  const ui = getExtraLabels(settings.language);
  const isChinese = isChineseLocale(settings.language);
  const isRtl = isRtlLanguage(settings.language);
  const todayStr = toDateString(new Date());

  const [activeTab, setActiveTab] = useState<ToolSubTab>(() => requestedSubTab?.tab || 'stocks');
  const [viewMode, setViewMode] = useState<'hub' | 'detail'>(() => (requestedSubTab?.tab ? 'detail' : 'hub'));
  const [toastMessage, setToastMessage] = useState<string | null>(null);
  const [opinionsRequestedArticle, setOpinionsRequestedArticle] = useState<{
    id: string;
    seq: number;
  } | null>(() =>
    requestedSubTab?.articleId
      ? { id: requestedSubTab.articleId, seq: requestedSubTab.seq }
      : null
  );
  const [lifeGuideRequestedEntry, setLifeGuideRequestedEntry] = useState<{
    id: string;
    seq: number;
  } | null>(() =>
    requestedSubTab?.lifeGuideEntryId
      ? { id: requestedSubTab.lifeGuideEntryId, seq: requestedSubTab.seq }
      : null
  );
  const [lawsInitialTarget, setLawsInitialTarget] = useState<LawsInitialTarget | null>(() =>
    requestedSubTab?.lawsTarget
      ? { ...requestedSubTab.lawsTarget, seq: requestedSubTab.seq }
      : null
  );

  const openToolDetail = useCallback((tab: ToolSubTab) => {
    runSharedTransition(
      () => {
        setActiveTab(tab);
        setViewMode('detail');
      },
      { direction: 'forward', sharedName: `hero-tool-${tab}` }
    );
  }, []);

  const closeToolDetail = useCallback(() => {
    runSharedTransition(
      () => {
        setViewMode('hub');
      },
      { direction: 'back', sharedName: `hero-tool-${activeTab}` }
    );
  }, [activeTab]);

  useEffect(() => {
    if (requestedSubTab?.tab) {
      if (requestedSubTab.articleId) {
        setOpinionsRequestedArticle({ id: requestedSubTab.articleId, seq: requestedSubTab.seq });
      }
      if (requestedSubTab.lifeGuideEntryId) {
        setLifeGuideRequestedEntry({ id: requestedSubTab.lifeGuideEntryId, seq: requestedSubTab.seq });
      }
      if (requestedSubTab.lawsTarget) {
        setLawsInitialTarget({ ...requestedSubTab.lawsTarget, seq: requestedSubTab.seq });
      } else {
        setLawsInitialTarget(null);
      }
      openToolDetail(requestedSubTab.tab);
    }
  }, [requestedSubTab, openToolDetail]);

  const prevToolsResetSeqRef = useRef(toolsResetSeq);
  const viewModeRef = useRef(viewMode);
  viewModeRef.current = viewMode;

  useEffect(() => {
    if (toolsResetSeq !== prevToolsResetSeqRef.current) {
      prevToolsResetSeqRef.current = toolsResetSeq;
      if (toolsResetSeq > 0 && viewModeRef.current === 'detail') {
        closeToolDetail();
      }
    }
  }, [toolsResetSeq, closeToolDetail]);

  useSystemBackLayer(
    viewMode === 'detail',
    closeToolDetail,
    BACK_PRIORITY.SUB_VIEW,
    'tools-detail'
  );

  const showToast = useCallback((msg: string) => {
    setToastMessage(msg);
    setTimeout(() => setToastMessage(null), 3000);
  }, []);

  // -------------------------------------------------------------
  // Tool 1: 📈 股市能源 (实时直连行情 + Google财经交互分析弹窗)
  // -------------------------------------------------------------
  const [liveQuotes, setLiveQuotes] = useState<LiveMarketQuote[]>(() => loadCachedMarketQuotes());
  const [selectedQuote, setSelectedQuote] = useState<LiveMarketQuote | null>(null);
  const [marketCategoryTab, setMarketCategoryTab] = useState<MarketCategory>('index');
  const [marketRegionTab, setMarketRegionTab] = useState<StockSubTab>('cn');
  const [isStockRefreshing, setIsStockRefreshing] = useState(false);
  const [isEnergySyncing, setIsEnergySyncing] = useState(false);
  const [isEnergyOverlayOpen, setIsEnergyOverlayOpen] = useState(false);
  const [energyRefreshSeq, setEnergyRefreshSeq] = useState(0);
  const [lastEnergyUpdateTime, setLastEnergyUpdateTime] = useState<string>('');
  const [isPolymarketSyncing, setIsPolymarketSyncing] = useState(false);
  const [isPolymarketOverlayOpen, setIsPolymarketOverlayOpen] = useState(false);
  const [polymarketRefreshSeq, setPolymarketRefreshSeq] = useState(0);
  const [lastPolymarketUpdateTime, setLastPolymarketUpdateTime] = useState<string>('');
  const [isMetalDrawerOpen, setIsMetalDrawerOpen] = useState(false);
  const [isOpinionsMobileReaderOpen, setIsOpinionsMobileReaderOpen] = useState(false);
  const [metalRefreshSeq, setMetalRefreshSeq] = useState(0);
  const [lastMetalUpdateTime, setLastMetalUpdateTime] = useState<string>('');
  useEffect(() => {
    if (viewMode !== 'detail' || activeTab !== 'stocks' || marketCategoryTab !== 'energy') {
      setIsEnergyOverlayOpen(false);
    }
    if (viewMode !== 'detail' || activeTab !== 'stocks' || marketCategoryTab !== 'metal') {
      setIsMetalDrawerOpen(false);
    }
  }, [viewMode, activeTab, marketCategoryTab]);
  useEffect(() => {
    if (
      viewMode !== 'detail' ||
      activeTab !== 'stocks' ||
      marketCategoryTab !== 'index' ||
      marketRegionTab !== 'wind'
    ) {
      setIsPolymarketOverlayOpen(false);
    }
  }, [viewMode, activeTab, marketCategoryTab, marketRegionTab]);
  useEffect(() => {
    const isDetail = viewMode === 'detail';
    onSuppressFabChange?.(isDetail);
    onDetailModeChange?.(isDetail);
  }, [viewMode, onSuppressFabChange, onDetailModeChange]);
  useEffect(() => {
    return () => {
      onSuppressFabChange?.(false);
      onDetailModeChange?.(false);
    };
  }, [onSuppressFabChange, onDetailModeChange]);
  const [isGlobalSyncing, setIsGlobalSyncing] = useState(false);
  const [lastStockUpdateTime, setLastStockUpdateTime] = useState<string>(() => {
    const cached = loadCachedMarketQuotes();
    return (
      cached[0]?.updatedAt ||
      new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false })
    );
  });

  const refreshLiveMarkets = useCallback(async (manual = false) => {
    if (manual) setIsStockRefreshing(true);
    try {
      const updated = await fetchAllLiveMarketQuotes(manual);
      if (manual) {
        fetchLiveForexRates(true).then(setForexSnapshot);
      }
      setLiveQuotes(updated);
      const ts =
        updated.find((q) => q.isLive && q.updatedAt)?.updatedAt ||
        new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false });
      setLastStockUpdateTime(ts);
      setSelectedQuote((prev) => (prev ? updated.find((u) => u.id === prev.id) || prev : null));
      if (manual) {
        showToast(ui.toolToastMarketsSynced);
      }
    } finally {
      if (manual) setIsStockRefreshing(false);
    }
  }, [showToast, ui.toolToastMarketsSynced]);

  const handleRefreshStockMarket = () => {
    if (marketCategoryTab === 'energy') {
      setEnergyRefreshSeq((seq) => seq + 1);
      return;
    }
    if (marketCategoryTab === 'metal') {
      setMetalRefreshSeq((seq) => seq + 1);
      return;
    }
    if (marketCategoryTab === 'index' && marketRegionTab === 'wind') {
      setPolymarketRefreshSeq((seq) => seq + 1);
      return;
    }
    refreshLiveMarkets(true);
  };

  const [benchmarkRates, setBenchmarkRates] = useState<LiveBenchmarkRates>(() => loadCachedBenchmarkRates());
  const [big4RatesSnapshot, setBig4RatesSnapshot] = useState<Big4DepositRatesSnapshot>(() => loadCachedBig4DepositRates());
  const [isRatesRefreshing, setIsRatesRefreshing] = useState(false);

  const refreshBenchmarkRates = useCallback(async (manual = false, forceSync = false) => {
    const shouldForce = manual || forceSync;
    if (shouldForce) setIsRatesRefreshing(true);
    try {
      const [updated, big4Updated] = await Promise.all([
        fetchLiveBenchmarkRates(shouldForce),
        fetchLiveBig4DepositRates(shouldForce),
      ]);
      setBenchmarkRates(updated);
      setBig4RatesSnapshot(big4Updated);
      if (manual) {
        showToast(
          ui.toolToastRatesSynced
            .replace('{lpr1}', updated.lpr1Y.toFixed(2))
            .replace('{lpr5}', updated.lpr5Y.toFixed(2))
        );
      }
    } finally {
      if (shouldForce) setIsRatesRefreshing(false);
    }
  }, [showToast, ui.toolToastRatesSynced]);

  // -------------------------------------------------------------
  // Tool 2: 📊 经济指标 (直达主要宏观经济指标第一屏)
  // -------------------------------------------------------------
  const [macroIndicators, setMacroIndicators] = useState<MacroIndicator[]>(() => loadCachedMacroIndicators());

  const refreshLiveMacro = useCallback(async (manual = false, forceSync = false) => {
    const shouldForce = manual || forceSync;
    const [updated] = await Promise.all([
      fetchLiveMacroIndicators(shouldForce),
      fetchLiveMajorMacroMatrix(shouldForce),
    ]);
    if (manual) {
      fetchAllLiveMarketQuotes(true).then(setLiveQuotes);
      fetchLiveForexRates(true).then(setForexSnapshot);
    }
    setMacroIndicators(updated);
    if (manual) {
      showToast(ui.toolToastMacroSynced);
    }
  }, [showToast, ui.toolToastMacroSynced]);

  // Sync live feeds on mount, on tab entry, and on global app-live-sync
  useEffect(() => {
    refreshLiveMarkets(false);
    refreshBenchmarkRates(false);
    refreshLiveMacro(false);
    fetchLiveForexRates().then(setForexSnapshot);
    let syncTimeoutId: number | null = null;
    const onGlobalSyncStart = () => {
      setIsGlobalSyncing(true);
      if (syncTimeoutId) window.clearTimeout(syncTimeoutId);
      syncTimeoutId = window.setTimeout(() => setIsGlobalSyncing(false), 12000);
    };
    const onGlobalSync = () => {
      if (syncTimeoutId) {
        window.clearTimeout(syncTimeoutId);
        syncTimeoutId = null;
      }
      setIsGlobalSyncing(false);
      setLiveQuotes(loadCachedMarketQuotes());
      setMacroIndicators(loadCachedMacroIndicators());
      setForexSnapshot(loadCachedForexRates());
      const latestRates = loadCachedBenchmarkRates();
      const latestBig4 = loadCachedBig4DepositRates();
      setBenchmarkRates(latestRates);
      setBig4RatesSnapshot(latestBig4);
    };
    window.addEventListener('app-live-sync-start', onGlobalSyncStart);
    window.addEventListener('app-live-sync', onGlobalSync);
    return () => {
      if (syncTimeoutId) window.clearTimeout(syncTimeoutId);
      window.removeEventListener('app-live-sync-start', onGlobalSyncStart);
      window.removeEventListener('app-live-sync', onGlobalSync);
    };
  }, [refreshLiveMarkets, refreshBenchmarkRates, refreshLiveMacro]);

  useEffect(() => {
    let cancelled = false;
    if (activeTab === 'stocks') {
      refreshLiveMarkets(false);
      fetchLiveForexRates().then((snap) => {
        if (!cancelled) setForexSnapshot(snap);
      });
    } else if (activeTab === 'macro') {
      refreshLiveMacro(false, true);
      refreshLiveMarkets(false);
      fetchLiveForexRates().then((snap) => {
        if (!cancelled) setForexSnapshot(snap);
      });
    } else if (activeTab === 'rates') {
      refreshBenchmarkRates(false, true);
    } else if (activeTab === 'forex') {
      loadOfflineCachedForexSnapshot().then((offlineSnap) => {
        if (!cancelled && offlineSnap && !forexSnapshotRef.current?.deskMeta) {
          setForexSnapshot(offlineSnap);
        }
      });
      fetchLiveForexRates().then((snap) => {
        if (!cancelled) setForexSnapshot(snap);
      });
    }
    return () => {
      cancelled = true;
    };
  }, [activeTab, viewMode, refreshLiveMarkets, refreshBenchmarkRates, refreshLiveMacro]);

  // Periodic live polling every 15s while viewing stocks
  useEffect(() => {
    if (activeTab !== 'stocks') return;
    const timer = setInterval(() => {
      refreshLiveMarkets(false);
    }, 15000);
    return () => clearInterval(timer);
  }, [activeTab, refreshLiveMarkets]);

  const handleEnergySyncMetaChange = useCallback((syncing: boolean, updatedAt?: string) => {
    setIsEnergySyncing(syncing);
    if (updatedAt) {
      setLastEnergyUpdateTime(updatedAt);
    }
  }, []);

  const handlePolymarketSyncMetaChange = useCallback((syncing: boolean, updatedAt?: string) => {
    setIsPolymarketSyncing(syncing);
    if (updatedAt) {
      setLastPolymarketUpdateTime(updatedAt);
    }
  }, []);

  // Tool 3: 💰 存贷测算 now powered by RatesPanel

  // -------------------------------------------------------------
  // Tool 4: 💱 实时汇率 (四路交易台定价矩阵 + 防吞小数点双向换算 + 历史走势)
  // -------------------------------------------------------------
  const [forexSnapshot, setForexSnapshot] = useState<LiveForexSnapshot>(() => loadCachedForexRates());
  const forexSnapshotRef = useRef<LiveForexSnapshot>(forexSnapshot);
  forexSnapshotRef.current = forexSnapshot;
  const TROY_OZ_GRAMS = 31.1034768;
  const usdToCny = forexSnapshot.cnyRates?.USD || forexSnapshot.rates.CNY || 6.6757;
  const [forexBaseCurrency, setForexBaseCurrency] = useState('CNY');
  const [forexTargetCurrency, setForexTargetCurrency] = useState('USD');
  const [forexInputStr, setForexInputStr] = useState('100');
  const [forexTargetStr, setForexTargetStr] = useState('');
  const [forexActiveSide, setForexActiveSide] = useState<'base' | 'quote'>('base');
  const [isForexRefreshing, setIsForexRefreshing] = useState(false);
  const [forexPairTimeframe, setForexPairTimeframe] = useState<ForexPairTimeframe>('1M');
  const [forexPairSeries, setForexPairSeries] = useState<ForexPairSeries | null>(null);
  const [isForexHistoryLoading, setIsForexHistoryLoading] = useState(false);
  const [forexPairHoverIdx, setForexPairHoverIdx] = useState<number | null>(null);
  const [isForexChartInverted, setIsForexChartInverted] = useState(false);
  const [forexCopied, setForexCopied] = useState(false);
  const forexSvgRef = useRef<SVGSVGElement | null>(null);
  const forexChartSeqRef = useRef(0);

  const forexPro = useMemo(() => {
    const map: Record<
      string,
      {
        fromLabel: string;
        toLabel: string;
        swapLabel: string;
        copyLabel: string;
        copiedLabel: string;
        sourcePrefix: string;
        quoteDateLabel: string;
        trendTitle: string;
        chartSourceLabel: string;
        highLabel: string;
        lowLabel: string;
        baseBadge: string;
        targetBadge: string;
        disclaimer: string;
        marketOpen: string;
        marketClosed: string;
        offlineBadge: string;
        cnhSpotLabel: string;
        cfetsMidLabel: string;
        spreadPipsLabel: string;
        bocSpotLabel: string;
        cnhLabel: string;
        cnyLabel: string;
        spreadLabel: string;
        cnhPremiumLabel: string;
        cnhDiscountLabel: string;
        cnhParityLabel: string;
        cnySpotSubLabel: string;
        cfetsSubPrefix: string;
        crossRateLabel: string;
        dailyChangeLabel: string;
        amplitudeLabel: string;
        dailyMoveSubLabel: string;
        amplitudeSubSuffix: string;
        invertLabel: string;
        offlineRefLabel: string;
        percentilePrefix: string;
        percentileSuffix: string;
        tfLabels: Record<ForexPairTimeframe, string>;
        providers: Record<'er_api' | 'ecb' | 'fawaz' | 'cache', string>;
      }
    > = {
      'zh-CN': {
        fromLabel: '持有币种',
        toLabel: '目标币种',
        swapLabel: '互换币种',
        copyLabel: '复制换算结果',
        copiedLabel: '已复制',
        sourcePrefix: '数据来源',
        quoteDateLabel: '报价日期',
        trendTitle: '汇率走势',
        chartSourceLabel: '走势源',
        highLabel: '区间最高',
        lowLabel: '区间最低',
        baseBadge: '基准',
        targetBadge: '目标',
        disclaimer: '融合新浪在岸/离岸、CFETS中间价、中行现汇牌价及交叉盘参考，实际结售汇以银行牌价为准',
        marketOpen: '交易中',
        marketClosed: '周末休市 · 周五收盘',
        offlineBadge: '离线快照',
        cnhSpotLabel: '离岸CNH即期',
        cfetsMidLabel: 'CFETS中间价',
        spreadPipsLabel: '两地汇差',
        bocSpotLabel: '中行现汇买/卖',
        cnhLabel: '离岸 CNH',
        cnyLabel: '在岸 CNY',
        spreadLabel: '两地汇差',
        cnhPremiumLabel: '离岸升水',
        cnhDiscountLabel: '离岸贴水',
        cnhParityLabel: '两地平价',
        cnySpotSubLabel: '在岸即期',
        cfetsSubPrefix: '中间价 ',
        crossRateLabel: '当前汇率',
        dailyChangeLabel: '24H 涨跌',
        amplitudeLabel: '区间振幅',
        dailyMoveSubLabel: '最新日波动',
        amplitudeSubSuffix: '振幅',
        invertLabel: '反向',
        offlineRefLabel: '离线参考',
        percentilePrefix: '当前处于区间 ',
        percentileSuffix: '% 分位',
        tfLabels: { '7D': '7天', '1M': '1个月', '3M': '3个月', '1Y': '1年' },
        providers: {
          er_api: 'ExchangeRate-API（国际银行间中间价）',
          ecb: '欧洲央行 ECB（Frankfurter 参考汇率）',
          fawaz: 'CurrencyAPI 全球实时汇率源',
          cache: '本地离线汇率快照',
        },
      },
      'zh-TW': {
        fromLabel: '持有幣種',
        toLabel: '目標幣種',
        swapLabel: '互換幣種',
        copyLabel: '複製換算結果',
        copiedLabel: '已複製',
        sourcePrefix: '數據來源',
        quoteDateLabel: '報價日期',
        trendTitle: '匯率走勢',
        chartSourceLabel: '走勢源',
        highLabel: '區間最高',
        lowLabel: '區間最低',
        baseBadge: '基準',
        targetBadge: '目標',
        disclaimer: '融合新浪在岸/離岸、CFETS中間價、中行現匯牌價及交叉盤參考，實際交易以銀行牌價為準',
        marketOpen: '交易中',
        marketClosed: '週末休市 · 週五收盤',
        offlineBadge: '離線快照',
        cnhSpotLabel: '離岸CNH即期',
        cfetsMidLabel: 'CFETS中間價',
        spreadPipsLabel: '兩地匯差',
        bocSpotLabel: '中行現匯買/賣',
        cnhLabel: '離岸 CNH',
        cnyLabel: '在岸 CNY',
        spreadLabel: '兩地匯差',
        cnhPremiumLabel: '離岸升水',
        cnhDiscountLabel: '離岸貼水',
        cnhParityLabel: '兩地平價',
        cnySpotSubLabel: '在岸即期',
        cfetsSubPrefix: '中間價 ',
        crossRateLabel: '當前匯率',
        dailyChangeLabel: '24H 漲跌',
        amplitudeLabel: '區間振幅',
        dailyMoveSubLabel: '最新日波動',
        amplitudeSubSuffix: '振幅',
        invertLabel: '反向',
        offlineRefLabel: '離線參考',
        percentilePrefix: '當前處於區間 ',
        percentileSuffix: '% 分位',
        tfLabels: { '7D': '7天', '1M': '1個月', '3M': '3個月', '1Y': '1年' },
        providers: {
          er_api: 'ExchangeRate-API（國際銀行間中間價）',
          ecb: '歐洲央行 ECB（Frankfurter 參考匯率）',
          fawaz: 'CurrencyAPI 全球即時匯率源',
          cache: '本地離線匯率快照',
        },
      },
      ja: {
        fromLabel: '換算元',
        toLabel: '換算先',
        swapLabel: '通貨入替',
        copyLabel: '結果をコピー',
        copiedLabel: 'コピー済',
        sourcePrefix: 'データ出典',
        quoteDateLabel: '基準日',
        trendTitle: '為替推移',
        chartSourceLabel: '推移出典',
        highLabel: '高値',
        lowLabel: '安値',
        baseBadge: '基準',
        targetBadge: '対象',
        disclaimer: '銀行間仲値および主要銀行参考レート（実取引は各金融機関レートをご確認ください）',
        marketOpen: '取引中',
        marketClosed: '週末休場 · 金曜終値',
        offlineBadge: 'オフライン',
        cnhSpotLabel: 'オフショアCNH',
        cfetsMidLabel: 'CFETS仲値',
        spreadPipsLabel: 'CNY/CNH差',
        bocSpotLabel: 'BOC 買/売',
        cnhLabel: 'オフショア CNH',
        cnyLabel: 'オンショア CNY',
        spreadLabel: '内外差',
        cnhPremiumLabel: 'CNHプレミアム',
        cnhDiscountLabel: 'CNHディスカウント',
        cnhParityLabel: '同水準',
        cnySpotSubLabel: '直物仲値',
        cfetsSubPrefix: '基準値 ',
        crossRateLabel: '現在レート',
        dailyChangeLabel: '24H 騰落',
        amplitudeLabel: 'レンジ幅',
        dailyMoveSubLabel: '直近変動',
        amplitudeSubSuffix: '振幅',
        invertLabel: '反転',
        offlineRefLabel: 'オフライン参照',
        percentilePrefix: 'レンジ内 ',
        percentileSuffix: '% 水準',
        tfLabels: { '7D': '7日', '1M': '1ヶ月', '3M': '3ヶ月', '1Y': '1年' },
        providers: {
          er_api: 'ExchangeRate-API (銀行間仲値)',
          ecb: '欧州中央銀行 ECB (Frankfurter)',
          fawaz: 'CurrencyAPI 為替フィード',
          cache: 'オフラインスナップショット',
        },
      },
      ko: {
        fromLabel: '보유 통화',
        toLabel: '목표 통화',
        swapLabel: '통화 전환',
        copyLabel: '결과 복사',
        copiedLabel: '복사됨',
        sourcePrefix: '데이터 출처',
        quoteDateLabel: '기준일',
        trendTitle: '환율 추이',
        chartSourceLabel: '차트 출처',
        highLabel: '최고',
        lowLabel: '최저',
        baseBadge: '기준',
        targetBadge: '목표',
        disclaimer: '국제 매매기준율 참고치이며 실제 거래 시 은행 고시 환율을 확인하세요',
        marketOpen: '거래 중',
        marketClosed: '주말 휴장 · 금요일 종가',
        offlineBadge: '오프라인',
        cnhSpotLabel: '역외 CNH',
        cfetsMidLabel: 'CFETS 기준율',
        spreadPipsLabel: '역내외 스프레드',
        bocSpotLabel: 'BOC 매수/매도',
        cnhLabel: '역외 CNH',
        cnyLabel: '역내 CNY',
        spreadLabel: '역내외 차',
        cnhPremiumLabel: '역외 강세',
        cnhDiscountLabel: '역외 약세',
        cnhParityLabel: '동일 수준',
        cnySpotSubLabel: '현물 환율',
        cfetsSubPrefix: '기준율 ',
        crossRateLabel: '현재 환율',
        dailyChangeLabel: '24H 등락',
        amplitudeLabel: '구간 진폭',
        dailyMoveSubLabel: '일일 변동',
        amplitudeSubSuffix: '진폭',
        invertLabel: '반전',
        offlineRefLabel: '오프라인 참고',
        percentilePrefix: '구간 내 ',
        percentileSuffix: '% 분위',
        tfLabels: { '7D': '7일', '1M': '1개월', '3M': '3개월', '1Y': '1년' },
        providers: {
          er_api: 'ExchangeRate-API (은행간 기준율)',
          ecb: '유럽중앙은행 ECB (Frankfurter)',
          fawaz: 'CurrencyAPI 글로벌 환율',
          cache: '오프라인 스냅샷',
        },
      },
      en: {
        fromLabel: 'From',
        toLabel: 'To',
        swapLabel: 'Swap Currencies',
        copyLabel: 'Copy Result',
        copiedLabel: 'Copied',
        sourcePrefix: 'Source',
        quoteDateLabel: 'Quote Date',
        trendTitle: 'Pair Trend',
        chartSourceLabel: 'Chart Source',
        highLabel: 'High',
        lowLabel: 'Low',
        baseBadge: 'Base',
        targetBadge: 'Target',
        disclaimer: 'Multi-source FX desk reference (Sina/CFETS/BOC/Cross); check bank execution quotes',
        marketOpen: 'Trading',
        marketClosed: 'Weekend Closed · Fri Close',
        offlineBadge: 'Offline Snapshot',
        cnhSpotLabel: 'Offshore CNH',
        cfetsMidLabel: 'CFETS Mid',
        spreadPipsLabel: 'CNY/CNH Spread',
        bocSpotLabel: 'BOC Bid/Ask',
        cnhLabel: 'Offshore CNH',
        cnyLabel: 'Onshore CNY',
        spreadLabel: 'Spread',
        cnhPremiumLabel: 'CNH Premium',
        cnhDiscountLabel: 'CNH Discount',
        cnhParityLabel: 'Parity',
        cnySpotSubLabel: 'Onshore Spot',
        cfetsSubPrefix: 'Mid ',
        crossRateLabel: 'Spot Rate',
        dailyChangeLabel: '24H Change',
        amplitudeLabel: 'Range Amp',
        dailyMoveSubLabel: 'Latest Move',
        amplitudeSubSuffix: 'Range',
        invertLabel: 'Invert',
        offlineRefLabel: 'Offline Ref',
        percentilePrefix: 'At ',
        percentileSuffix: '% of period range',
        tfLabels: { '7D': '7D', '1M': '1M', '3M': '3M', '1Y': '1Y' },
        providers: {
          er_api: 'ExchangeRate-API (Mid-Market)',
          ecb: 'European Central Bank (Frankfurter)',
          fawaz: 'CurrencyAPI Global FX Feed',
          cache: 'Offline Snapshot',
        },
      },
    };
    return map[settings.language] || map.en;
  }, [settings.language]);

  const sanitizeForexDecimal = (raw: string): string => {
    const cleaned = raw.replace(/[^\d.]/g, '');
    const firstDot = cleaned.indexOf('.');
    const normalized =
      firstDot === -1
        ? cleaned
        : `${cleaned.slice(0, firstDot + 1)}${cleaned.slice(firstDot + 1).replace(/\./g, '')}`;
    return normalized.slice(0, 14);
  };

  const formatAdaptiveFx = (val: number): string => {
    if (!Number.isFinite(val) || val <= 0) return '0.0000';
    const dec = val < 0.1 ? 5 : val < 10 ? 4 : 2;
    return val.toFixed(dec);
  };

  const formatForexNumericInput = (val: number): string => {
    if (!Number.isFinite(val) || val <= 0) return '0.00';
    if (val < 0.01) return val.toFixed(4);
    return val.toFixed(2);
  };

  const currencyMatrix: Record<
    string,
    { name: string; nameTw: string; nameEn: string; symbol: string; flag: string; rateToUsd: number }
  > = useMemo(
    () => ({
      CNY: { name: '人民币', nameTw: '人民幣', nameEn: 'CNY', symbol: '¥', flag: '🇨🇳', rateToUsd: forexSnapshot.rates.CNY || 6.6757 },
      USD: { name: '美元', nameTw: '美元', nameEn: 'USD', symbol: '$', flag: '🇺🇸', rateToUsd: 1.0 },
      EUR: { name: '欧元', nameTw: '歐元', nameEn: 'EUR', symbol: '€', flag: '🇪🇺', rateToUsd: forexSnapshot.rates.EUR || 0.9145 },
      JPY: { name: '日元', nameTw: '日圓', nameEn: 'JPY', symbol: '¥', flag: '🇯🇵', rateToUsd: forexSnapshot.rates.JPY || 159.32 },
      HKD: { name: '港币', nameTw: '港幣', nameEn: 'HKD', symbol: 'HK$', flag: '🇭🇰', rateToUsd: forexSnapshot.rates.HKD || 7.838 },
      GBP: { name: '英镑', nameTw: '英鎊', nameEn: 'GBP', symbol: '£', flag: '🇬🇧', rateToUsd: forexSnapshot.rates.GBP || 0.7657 },
      TWD: { name: '新台币', nameTw: '新台幣', nameEn: 'TWD', symbol: 'NT$', flag: '🇹🇼', rateToUsd: forexSnapshot.rates.TWD || 31.85 },
      KRW: { name: '韩元', nameTw: '韓元', nameEn: 'KRW', symbol: '₩', flag: '🇰🇷', rateToUsd: forexSnapshot.rates.KRW || 1345.4 },
      SGD: { name: '新加坡元', nameTw: '新加坡幣', nameEn: 'SGD', symbol: 'S$', flag: '🇸🇬', rateToUsd: forexSnapshot.rates.SGD || 1.326 },
      AUD: { name: '澳元', nameTw: '澳幣', nameEn: 'AUD', symbol: 'A$', flag: '🇦🇺', rateToUsd: forexSnapshot.rates.AUD || 1.5221 },
      CAD: { name: '加拿大元', nameTw: '加幣', nameEn: 'CAD', symbol: 'C$', flag: '🇨🇦', rateToUsd: forexSnapshot.rates.CAD || 1.4258 },
      CHF: { name: '瑞士法郎', nameTw: '瑞士法郎', nameEn: 'CHF', symbol: 'Fr', flag: '🇨🇭', rateToUsd: forexSnapshot.rates.CHF || 0.8308 },
    }),
    [forexSnapshot.rates]
  );

  const getUnitExchangeRate = useCallback(
    (fromCode: string, toCode: string): number => {
      if (fromCode === toCode) return 1;
      const cnyRates = forexSnapshot.cnyRates;
      if (cnyRates) {
        const fromCny = fromCode === 'CNY' ? 1 : cnyRates[fromCode];
        const toCny = toCode === 'CNY' ? 1 : cnyRates[toCode];
        if (
          typeof fromCny === 'number' &&
          Number.isFinite(fromCny) &&
          fromCny > 0 &&
          typeof toCny === 'number' &&
          Number.isFinite(toCny) &&
          toCny > 0
        ) {
          const directRes = fromCny / toCny;
          if (Number.isFinite(directRes) && directRes > 0) return directRes;
        }
      }
      const baseItem = currencyMatrix[fromCode];
      const targetItem = currencyMatrix[toCode];
      if (!baseItem || !targetItem || baseItem.rateToUsd <= 0) return 0;
      const res = targetItem.rateToUsd / baseItem.rateToUsd;
      return Number.isFinite(res) ? res : 0;
    },
    [currencyMatrix, forexSnapshot.cnyRates]
  );

  const forexDirectUnitRate = getUnitExchangeRate(forexBaseCurrency, forexTargetCurrency);

  const forexInputAmount = useMemo(() => {
    if (forexActiveSide === 'base') {
      const parsed = parseFloat(forexInputStr);
      return Number.isFinite(parsed) && parsed > 0 ? parsed : 0;
    }
    const parsedTarget = parseFloat(forexTargetStr);
    if (!Number.isFinite(parsedTarget) || parsedTarget <= 0 || forexDirectUnitRate <= 0) return 0;
    return parsedTarget / forexDirectUnitRate;
  }, [forexActiveSide, forexInputStr, forexTargetStr, forexDirectUnitRate]);

  const getConvertedRate = useCallback(
    (targetCode: string) => {
      try {
        const unitRate = getUnitExchangeRate(forexBaseCurrency, targetCode);
        const res = forexInputAmount * unitRate;
        return Number.isFinite(res) ? res : 0;
      } catch {
        return 0;
      }
    },
    [forexBaseCurrency, forexInputAmount, getUnitExchangeRate]
  );

  const displayBaseStr =
    forexActiveSide === 'base'
      ? forexInputStr
      : forexTargetStr.trim() === ''
      ? ''
      : formatForexNumericInput(forexInputAmount);

  const displayTargetStr =
    forexActiveSide === 'quote'
      ? forexTargetStr
      : forexInputStr.trim() === ''
      ? ''
      : formatForexNumericInput(getConvertedRate(forexTargetCurrency));

  const handleForexInputChange = (raw: string) => {
    setForexActiveSide('base');
    setForexInputStr(sanitizeForexDecimal(raw));
  };

  const handleForexTargetInputChange = (raw: string) => {
    setForexActiveSide('quote');
    setForexTargetStr(sanitizeForexDecimal(raw));
  };

  const handleApplyQuickForexAmount = (amt: number) => {
    setForexActiveSide('base');
    setForexInputStr(String(amt));
  };

  const handleSwapForexPair = () => {
    const nextBase = forexTargetCurrency;
    const nextTarget = forexBaseCurrency;
    const anchorStr = forexActiveSide === 'quote' ? forexTargetStr : forexInputStr;
    setForexBaseCurrency(nextBase);
    setForexTargetCurrency(nextTarget);
    setForexActiveSide('base');
    setForexInputStr(anchorStr);
    setForexPairHoverIdx(null);
    setIsForexChartInverted(false);
  };

  const handleCopyForexResult = () => {
    const outVal = displayTargetStr || '0.00';
    const copyText = `${outVal} ${forexTargetCurrency}`;
    const notifyCopied = () => {
      setForexCopied(true);
      showToast(`${forexPro.copiedLabel} ${outVal} ${forexTargetCurrency}`);
      window.setTimeout(() => setForexCopied(false), 1800);
    };
    const fallbackExecCopy = () => {
      try {
        const ta = document.createElement('textarea');
        ta.value = copyText;
        ta.setAttribute('readonly', '');
        ta.style.position = 'fixed';
        ta.style.opacity = '0';
        document.body.appendChild(ta);
        ta.select();
        const ok = document.execCommand('copy');
        document.body.removeChild(ta);
        if (ok) notifyCopied();
      } catch {}
    };
    if (navigator.clipboard?.writeText) {
      navigator.clipboard.writeText(copyText).then(notifyCopied).catch(fallbackExecCopy);
    } else {
      fallbackExecCopy();
    }
  };

  const handleRefreshForex = async () => {
    setIsForexRefreshing(true);
    try {
      const snap = await fetchLiveForexRates(true);
      setForexSnapshot(snap);
      showToast(`${ui.toolLastUpdated} ${snap.updatedAt}`);
    } finally {
      setIsForexRefreshing(false);
    }
  };

  useEffect(() => {
    if (activeTab !== 'forex') return;
    let active = true;
    const seq = ++forexChartSeqRef.current;
    const spot = getUnitExchangeRate(forexBaseCurrency, forexTargetCurrency);
    setIsForexHistoryLoading(true);
    setForexPairHoverIdx(null);
    fetchForexPairSeries(forexBaseCurrency, forexTargetCurrency, forexPairTimeframe, spot)
      .then((res) => {
        if (active && seq === forexChartSeqRef.current) {
          setForexPairSeries(res);
        }
      })
      .finally(() => {
        if (active && seq === forexChartSeqRef.current) {
          setIsForexHistoryLoading(false);
        }
      });
    return () => {
      active = false;
    };
  }, [activeTab, forexBaseCurrency, forexTargetCurrency, forexPairTimeframe, getUnitExchangeRate]);

  // Tool 9: 🔢 日期计算 now powered by DateCalcPanel (UTC DST-safe engine + statutory workdays + dual birthdays)

  // Tools ordered logically: Market & Finance Suite -> Commentary, Learning, Legal, Time & Utilities
  const allToolTiles = useMemo(
    () => [
      { id: 'stocks' as ToolSubTab, icon: '📈', label: ui.toolTabStocks },
      { id: 'macro' as ToolSubTab, icon: '📊', label: ui.toolTabMacro },
      { id: 'forex' as ToolSubTab, icon: '💱', label: ui.toolTabForex },
      { id: 'rates' as ToolSubTab, icon: '💰', label: ui.toolTabRates },
      { id: 'opinions' as ToolSubTab, icon: '📰', label: ui.toolTabOpinions },
      { id: 'life_guide' as ToolSubTab, icon: '🧭', label: ui.toolTabLifeGuide },
      { id: 'explore' as ToolSubTab, icon: '📚', label: t.navFocus || '探索' },
      { id: 'english' as ToolSubTab, icon: '🎓', label: ui.fabExplore },
      { id: 'laws' as ToolSubTab, icon: '⚖️', label: ui.fabLaws },
      { id: 'countdowns' as ToolSubTab, icon: '⏱️', label: ui.toolTabCountdown },
      { id: 'calc' as ToolSubTab, icon: '🔢', label: ui.toolTabDateCalc },
      { id: 'travel' as ToolSubTab, icon: '🚄', label: ui.toolTabTravel },
      { id: 'speedtest' as ToolSubTab, icon: '⚡', label: ui.toolTabSpeedtest },
    ],
    [ui, t]
  );

  const stocksSyncActive =
    (marketCategoryTab === 'energy'
      ? isEnergySyncing
      : marketCategoryTab === 'index' && marketRegionTab === 'wind'
      ? isPolymarketSyncing
      : isStockRefreshing) || isGlobalSyncing;

  const suppressToolCloseDataBack =
    activeTab === 'travel' ||
    activeTab === 'rates' ||
    activeTab === 'speedtest' ||
    activeTab === 'calc' ||
    activeTab === 'countdowns' ||
    activeTab === 'explore' ||
    activeTab === 'english' ||
    activeTab === 'laws' ||
    Boolean(selectedQuote) ||
    (activeTab === 'opinions' && isOpinionsMobileReaderOpen) ||
    (activeTab === 'stocks' &&
      ((marketCategoryTab === 'energy' && isEnergyOverlayOpen) ||
        (marketCategoryTab === 'metal' && isMetalDrawerOpen) ||
        (marketCategoryTab === 'index' && marketRegionTab === 'wind' && isPolymarketOverlayOpen)));

  const polymarketLangMode = resolvePolymarketLangMode(settings.language);
  const windTabLabel =
    polymarketLangMode === 'zh-TW' ? '風向' : polymarketLangMode === 'zh-CN' ? '风向' : 'Pulse';

  const toolCloseBtn = (
    <CircleCloseButton
      onClick={closeToolDetail}
      ariaLabel="关闭"
      dataBack={!suppressToolCloseDataBack}
    />
  );

  const isOpinionsDetail = viewMode === 'detail' && activeTab === 'opinions';
  const isSpeedtestDetail = viewMode === 'detail' && activeTab === 'speedtest';
  const isFullWidthEmbeddedDetail =
    viewMode === 'detail' &&
    (activeTab === 'explore' || activeTab === 'english' || activeTab === 'laws');
  const isEdgeToEdgeDetail =
    viewMode === 'detail' &&
    (activeTab === 'speedtest' || activeTab === 'countdowns' || isFullWidthEmbeddedDetail);

  return (
    <div
      dir={isRtl ? 'rtl' : 'ltr'}
      className={`flex-1 flex flex-col h-dvh overflow-hidden relative mx-auto w-full gap-1.5 sm:gap-2 ${
        isEdgeToEdgeDetail
          ? `pt-0 px-0 pb-0 bg-[#F2F2F7] dark:bg-black [.amoled-mode_&]:bg-black ${
              isFullWidthEmbeddedDetail ? 'max-w-none' : 'max-w-7xl'
            } select-none`
          : `pt-[max(0.9rem,calc(var(--safe-top,env(safe-area-inset-top))+0.45rem))] sm:pt-[max(1.25rem,calc(var(--safe-top,env(safe-area-inset-top))+0.65rem))] [@media(max-height:560px)]:pt-[max(0.45rem,var(--safe-top,env(safe-area-inset-top)))] px-3 pb-1.5 sm:px-5 sm:pb-3 [@media(max-height:560px)]:px-2.5 [@media(max-height:560px)]:pb-1 bg-[#F2F2F7] dark:bg-black [.amoled-mode_&]:bg-black ${
              isOpinionsDetail ? 'max-w-[1440px] select-text' : 'max-w-7xl select-none'
            }`
      }`}
    >
      {/* Toast Feedback */}
      {toastMessage && (
        <div className="fixed top-[max(1rem,var(--safe-top,env(safe-area-inset-top)))] left-1/2 -translate-x-1/2 z-50 px-4 py-2 rounded-full bg-white/88 dark:bg-[#1C1C1E]/88 [.amoled-mode_&]:bg-[#1C1C1E]/95 text-neutral-900 dark:text-white border border-black/[0.08] dark:border-white/[0.12] shadow-xl backdrop-blur-2xl backdrop-saturate-180 text-xs font-bold animate-fade-in flex items-center gap-2">
          <Sparkles className="w-4 h-4 text-[var(--ios-accent)]" strokeWidth={1.75} />
          <span>{toastMessage}</span>
        </div>
      )}

      {viewMode === 'hub' ? (
        /* Single-Viewport 12-Tile Solid Surface Hub */
        <div className="flex-1 min-h-0 flex flex-col pb-[calc(env(safe-area-inset-bottom)+84px)] [@media(max-height:560px)]:pb-[64px] overflow-y-auto">
          <div className="grid grid-cols-3 sm:grid-cols-4 [@media(max-height:560px)]:grid-cols-4 auto-rows-[minmax(88px,1fr)] sm:auto-rows-[minmax(108px,1fr)] [@media(max-height:560px)]:auto-rows-[minmax(68px,1fr)] gap-2.5 sm:gap-3.5 [@media(max-height:560px)]:gap-2 my-auto py-1">
            {allToolTiles.map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => openToolDetail(tab.id)}
                style={sharedTransitionStyle(`hero-tool-${tab.id}`)}
                className="group relative h-full min-h-0 rounded-2xl sm:rounded-3xl bg-white dark:bg-[#1C1C1E] [.amoled-mode_&]:bg-[#1C1C1E] border border-black/[0.06] dark:border-white/[0.08] hover:border-[var(--ios-accent)] p-2 sm:p-5 [@media(max-height:560px)]:p-1.5 flex flex-col items-center justify-center gap-1.5 sm:gap-3 [@media(max-height:560px)]:gap-1 text-center transition-colors duration-150 active:scale-[0.97] cursor-pointer overflow-hidden"
              >
                <span className="relative text-[24px] sm:text-[36px] [@media(max-height:560px)]:text-[22px] leading-none select-none">
                  {tab.icon}
                </span>
                <span className="relative text-[12px] sm:text-[15px] [@media(max-height:560px)]:text-[11px] font-bold text-neutral-900 dark:text-neutral-50 tracking-tight truncate max-w-full">
                  {tab.label}
                </span>
              </button>
            ))}
          </div>
        </div>
      ) : (
        /* Detail Mode: Zero Outer Wrapper Nesting — Direct Fullscreen Canvas */
        <div
          key={activeTab}
          className={`flex-1 min-h-0 flex flex-col animate-tool-expand ${
            activeTab === 'macro'
              ? 'pb-[max(0.25rem,env(safe-area-inset-bottom))] [@media(max-height:600px)]:pb-0'
              : activeTab === 'travel' ||
                activeTab === 'countdowns' ||
                isSpeedtestDetail ||
                isFullWidthEmbeddedDetail
              ? 'pb-0'
              : 'pb-[calc(env(safe-area-inset-bottom)+84px)] [@media(max-height:560px)]:pb-[calc(64px+env(safe-area-inset-bottom))]'
          }`}
        >
          <div
            style={sharedTransitionStyle(`hero-tool-${activeTab}`)}
            className="flex-1 min-h-0 overflow-hidden flex flex-col"
          >
        {/* ================= TAB 1: 📈 股市能源 (3大独立分类卡片 + 点击展开Google财经交互图表) ================= */}
        {activeTab === 'stocks' && (
          <div className="h-full flex flex-col justify-between overflow-hidden gap-2">
            {/* Compact Header + Merged Landscape Level-1 Category Switcher */}
            <div className="flex flex-col [@media(orientation:landscape)_and_(max-height:600px)]:flex-row [@media(orientation:landscape)_and_(max-height:600px)]:items-center [@media(orientation:landscape)_and_(max-height:600px)]:justify-between gap-2 border-b border-black/[0.06] dark:border-white/[0.08] pb-2 shrink-0">
              <div className="flex items-center justify-between gap-2 min-w-0">
                <div className="flex items-center gap-2 min-w-0">
                  <h2 className="text-base font-black text-neutral-900 dark:text-neutral-100 flex items-center gap-2 truncate">
                    <Activity className="w-4 h-4 text-[var(--ios-accent)] shrink-0" strokeWidth={1.75} />
                    <span className="truncate">{ui.toolTabStocks}</span>
                  </h2>
                  <button
                    type="button"
                    onClick={handleRefreshStockMarket}
                    disabled={stocksSyncActive}
                    title={ui.toolRefreshLive}
                    aria-label={ui.toolRefreshLive}
                    className="relative w-7 h-7 rounded-xl bg-[var(--ios-accent)]/12 hover:bg-[var(--ios-accent)]/20 text-[var(--ios-accent)] border border-[var(--ios-accent)]/20 flex items-center justify-center active:scale-95 transition-all cursor-pointer shrink-0"
                  >
                    {stocksSyncActive && (
                      <span
                        aria-hidden="true"
                        className="pointer-events-none absolute -inset-1 rounded-2xl border border-[var(--ios-accent)]/55 animate-sync-halo"
                      />
                    )}
                    <RefreshCw className={`w-3.5 h-3.5 ${stocksSyncActive ? 'animate-spin' : ''}`} strokeWidth={1.75} />
                  </button>
                </div>

                <div className="flex items-center gap-2 shrink-0 [@media(orientation:landscape)_and_(max-height:600px)]:hidden">
                  <span className="text-[11px] font-mono tabular-nums text-neutral-500 dark:text-neutral-400 font-semibold">
                    {ui.toolLastUpdated}{' '}
                    {marketCategoryTab === 'energy' && lastEnergyUpdateTime
                      ? lastEnergyUpdateTime
                      : marketCategoryTab === 'metal' && lastMetalUpdateTime
                      ? lastMetalUpdateTime
                      : marketCategoryTab === 'index' && marketRegionTab === 'wind' && lastPolymarketUpdateTime
                      ? lastPolymarketUpdateTime
                      : lastStockUpdateTime}
                  </span>
                  {toolCloseBtn}
                </div>
              </div>

              {/* 3-Segment Category Switcher (股市 | 能源 | 贵金属) */}
              <div className="grid grid-cols-3 gap-1 p-1 rounded-full bg-[#E5E5EA]/75 dark:bg-[#1C1C1E] border border-black/[0.06] dark:border-white/[0.08] w-full [@media(orientation:landscape)_and_(max-height:600px)]:w-auto [@media(orientation:landscape)_and_(max-height:600px)]:min-w-[260px] shrink-0">
                <button
                  type="button"
                  onClick={() => {
                    setMarketCategoryTab('index');
                    if (marketRegionTab === 'wind') setMarketRegionTab('cn');
                  }}
                  className={`flex items-center justify-center gap-1.5 py-1.5 px-2 sm:px-3 rounded-full text-xs sm:text-sm transition-all cursor-pointer min-w-0 ${
                    marketCategoryTab === 'index' && marketRegionTab !== 'wind'
                      ? 'bg-white text-neutral-950 dark:bg-[#3A3A3C] dark:text-white shadow-[0_1px_4px_rgba(0,0,0,0.08),0_0_0_0.5px_rgba(0,0,0,0.04)] dark:shadow-[0_1px_4px_rgba(0,0,0,0.35),inset_0_1px_0_rgba(255,255,255,0.12)] font-bold'
                      : 'text-neutral-600 dark:text-neutral-400 hover:text-neutral-900 dark:hover:text-neutral-100 font-semibold'
                  }`}
                >
                  <Activity className="w-3.5 h-3.5 sm:w-4 sm:h-4 shrink-0" strokeWidth={1.75} />
                  <span className="truncate">{ui.toolStocksCategory}</span>
                </button>
                <button
                  type="button"
                  onClick={() => setMarketCategoryTab('energy')}
                  className={`flex items-center justify-center gap-1.5 py-1.5 px-2 sm:px-3 rounded-full text-xs sm:text-sm transition-all cursor-pointer min-w-0 ${
                    marketCategoryTab === 'energy'
                      ? 'bg-white text-neutral-950 dark:bg-[#3A3A3C] dark:text-white shadow-[0_1px_4px_rgba(0,0,0,0.08),0_0_0_0.5px_rgba(0,0,0,0.04)] dark:shadow-[0_1px_4px_rgba(0,0,0,0.35),inset_0_1px_0_rgba(255,255,255,0.12)] font-bold'
                      : 'text-neutral-600 dark:text-neutral-400 hover:text-neutral-900 dark:hover:text-neutral-100 font-semibold'
                  }`}
                >
                  <Leaf className="w-3.5 h-3.5 sm:w-4 sm:h-4 shrink-0" strokeWidth={1.75} />
                  <span className="truncate">{ui.toolEnergyCategory}</span>
                </button>
                <button
                  type="button"
                  onClick={() => setMarketCategoryTab('metal')}
                  className={`flex items-center justify-center gap-1.5 py-1.5 px-2 sm:px-3 rounded-full text-xs sm:text-sm transition-all cursor-pointer min-w-0 ${
                    marketCategoryTab === 'metal'
                      ? 'bg-white text-neutral-950 dark:bg-[#3A3A3C] dark:text-white shadow-[0_1px_4px_rgba(0,0,0,0.08),0_0_0_0.5px_rgba(0,0,0,0.04)] dark:shadow-[0_1px_4px_rgba(0,0,0,0.35),inset_0_1px_0_rgba(255,255,255,0.12)] font-bold'
                      : 'text-neutral-600 dark:text-neutral-400 hover:text-neutral-900 dark:hover:text-neutral-100 font-semibold'
                  }`}
                >
                  <Award className="w-3.5 h-3.5 sm:w-4 sm:h-4 shrink-0" strokeWidth={1.75} />
                  <span className="truncate">{ui.toolMetalsCategory}</span>
                </button>
              </div>

              <div className="hidden [@media(orientation:landscape)_and_(max-height:600px)]:flex items-center gap-2 shrink-0">
                <span className="text-[11px] font-mono tabular-nums text-neutral-500 dark:text-neutral-400 font-semibold">
                  {marketCategoryTab === 'energy' && lastEnergyUpdateTime
                    ? lastEnergyUpdateTime
                    : marketCategoryTab === 'metal' && lastMetalUpdateTime
                    ? lastMetalUpdateTime
                    : marketCategoryTab === 'index' && marketRegionTab === 'wind' && lastPolymarketUpdateTime
                    ? lastPolymarketUpdateTime
                    : lastStockUpdateTime}
                </span>
                {toolCloseBtn}
              </div>
            </div>

            {/* Regional Filter Row + Wind Macro Sentiment Tab for Stocks */}
            {marketCategoryTab === 'index' && (
              <div className="grid grid-cols-5 gap-1 p-1 rounded-full bg-[#E5E5EA]/75 dark:bg-[#1C1C1E] border border-black/[0.06] dark:border-white/[0.08] w-full shrink-0">
                {(
                  [
                    { id: 'cn', label: ui.marketRegionCn },
                    { id: 'us', label: ui.marketRegionUs },
                    { id: 'asia', label: ui.marketRegionAsia },
                    { id: 'eu', label: ui.marketRegionEu },
                    { id: 'wind', label: windTabLabel },
                  ] as { id: StockSubTab; label: string }[]
                ).map((reg) => {
                  const isActive = marketRegionTab === reg.id;
                  return (
                    <button
                      key={reg.id}
                      type="button"
                      onClick={() => setMarketRegionTab(reg.id)}
                      className={`px-1 sm:px-3 py-1.5 rounded-full text-xs sm:text-[13px] transition-all text-center truncate cursor-pointer border min-w-0 ${
                        isActive
                          ? 'bg-white text-neutral-950 dark:bg-[#3A3A3C] dark:text-white border-transparent shadow-[0_1px_4px_rgba(0,0,0,0.08),0_0_0_0.5px_rgba(0,0,0,0.04)] dark:shadow-[0_1px_4px_rgba(0,0,0,0.35),inset_0_1px_0_rgba(255,255,255,0.12)] font-bold'
                          : 'bg-transparent border-transparent text-neutral-600 dark:text-neutral-400 hover:text-neutral-900 dark:hover:text-neutral-200 hover:bg-white/60 dark:hover:bg-white/[0.06] font-medium'
                      }`}
                    >
                      {reg.label}
                    </button>
                  );
                })}
              </div>
            )}

            {/* Clean Stacked Quote Cards / Wind Macro Pulse / Energy Pro Panel / Cross-Market Metal Arbitrage Terminal */}
            {marketCategoryTab === 'metal' ? (
              <div className="flex-1 min-h-0 overflow-y-auto py-0.5 pb-[calc(env(safe-area-inset-bottom)+80px)] pe-0.5">
                <Suspense fallback={<ShimmerSkeleton variant="card-grid" count={4} className="py-2" />}>
                  <MetalArbitrageTerminal
                    onDrawerOpenChange={setIsMetalDrawerOpen}
                    refreshTrigger={metalRefreshSeq}
                    onUpdatedTimeChange={setLastMetalUpdateTime}
                  />
                </Suspense>
              </div>
            ) : marketCategoryTab === 'energy' ? (
              <Suspense fallback={<ShimmerSkeleton variant="card-grid" count={4} className="py-2" />}>
                <EnergyMarketPanel
                  language={settings.language}
                  refreshTrigger={energyRefreshSeq}
                  onSyncMetaChange={handleEnergySyncMetaChange}
                  onOverlayVisibilityChange={setIsEnergyOverlayOpen}
                  onToast={showToast}
                />
              </Suspense>
            ) : marketRegionTab === 'wind' ? (
              <Suspense fallback={<ShimmerSkeleton variant="list" count={5} className="py-2" />}>
                <PolymarketPulsePanel
                  language={settings.language}
                  refreshTrigger={polymarketRefreshSeq}
                  onSyncMetaChange={handlePolymarketSyncMetaChange}
                  onOverlayVisibilityChange={setIsPolymarketOverlayOpen}
                  onToast={showToast}
                />
              </Suspense>
            ) : (
            <div className="flex-1 min-h-0 overflow-y-auto space-y-2.5 py-0.5 pb-[calc(env(safe-area-inset-bottom)+80px)] pe-0.5">
              {liveQuotes
                .filter(
                  (q) =>
                    q.category === 'index' &&
                    ((q.region || 'cn') === marketRegionTab || Boolean(q.regions?.includes(marketRegionTab)))
                )
                .map((item) => {
                const isUp = item.change >= 0;
                const trendTheme = getMarketTrendTheme(settings.language, isUp);
                const isUsdCommodity = item.category === 'energy' || item.category === 'metal';
                const dec = item.category === 'energy' && item.price < 20 ? 3 : 2;
                const prefix = isUsdCommodity ? '$' : '';
                const priceStr = `${prefix}${item.price.toLocaleString('en-US', {
                  minimumFractionDigits: dec,
                  maximumFractionDigits: dec,
                })}`;
                const highStr = `${prefix}${item.high.toLocaleString('en-US', {
                  minimumFractionDigits: 2,
                  maximumFractionDigits: 2,
                })}`;
                const lowStr = `${prefix}${item.low.toLocaleString('en-US', {
                  minimumFractionDigits: 2,
                  maximumFractionDigits: 2,
                })}`;
                const changeStr = `${isUp ? '+' : ''}${item.change.toFixed(dec)}`;
                const pctStr = `${isUp ? '▲ +' : '▼ '}${item.changePct.toFixed(2)}%`;
                const shortName = getQuoteShortName(item, settings.language);

                const gramUnitMap: Record<string, string> = {
                  'zh-CN': '克',
                  'zh-TW': '克',
                  ja: 'g',
                  ko: 'g',
                  ru: 'г',
                  mn: 'г',
                  fa: 'گرم',
                  ug: 'گ',
                  en: 'g',
                  fr: 'g',
                };
                const bblUnitMap: Record<string, string> = {
                  'zh-CN': '桶',
                  'zh-TW': '桶',
                  ja: 'バレル',
                  ko: '배럴',
                  ru: 'барр.',
                  mn: 'баррель',
                  fa: 'بشکه',
                  ug: 'تۇڭ',
                  en: 'bbl',
                  fr: 'bbl',
                };
                const tonUnitMap: Record<string, string> = {
                  'zh-CN': '吨',
                  'zh-TW': '噸',
                  ja: 'トン',
                  ko: '톤',
                  ru: 'т',
                  mn: 'тн',
                  fa: 'تن',
                  ug: 'توننا',
                  en: 't',
                  fr: 't',
                };
                const gramUnit = gramUnitMap[settings.language] || 'g';
                const tonUnit = tonUnitMap[settings.language] || 't';
                const mmbtuUnit =
                  settings.language === 'zh-TW'
                    ? '百萬英熱'
                    : settings.language === 'zh-CN'
                    ? '百万英热'
                    : 'MMBtu';
                const bblUnit = bblUnitMap[settings.language] || 'bbl';
                const isTonMetal = item.unit === '$/t';

                const rmbNote =
                  item.category === 'metal'
                    ? isTonMetal
                      ? `≈ ¥${Math.round(item.price * usdToCny).toLocaleString('en-US')}/${tonUnit}`
                      : `≈ ¥${((item.price * usdToCny) / TROY_OZ_GRAMS).toFixed(item.id === 'silver' ? 2 : 1)}/${gramUnit}`
                    : item.category === 'energy'
                    ? `≈ ¥${(item.price * usdToCny).toFixed(2)}/${item.id === 'natgas' ? mmbtuUnit : bblUnit}`
                    : null;

                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setSelectedQuote(item)}
                    className="ios-list-cv w-full text-start px-3.5 sm:px-4 py-3 sm:py-3.5 rounded-2xl bg-white dark:bg-[#1C1C1E] border border-black/[0.06] dark:border-white/[0.08] hover:border-blue-400/60 dark:hover:border-blue-400/50 hover:bg-white dark:hover:bg-[#2C2C2E]/80 transition-all cursor-pointer group flex items-center justify-between gap-2.5 shadow-2xs"
                  >
                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
                        <span className="font-bold text-sm sm:text-[15px] text-neutral-900 dark:text-neutral-50 leading-snug group-hover:text-blue-600 dark:group-hover:text-blue-400 transition-colors truncate">
                          {shortName}
                        </span>
                        {rmbNote && (
                          <span className="text-[11px] font-mono tabular-nums font-semibold text-amber-600 dark:text-amber-400 shrink-0">
                            {rmbNote}
                          </span>
                        )}
                      </div>
                      <div className="space-y-0.5 text-[11px] font-mono tabular-nums font-medium text-neutral-500 dark:text-neutral-400 leading-snug">
                        <div className="whitespace-nowrap">
                          {ui.gfHigh} {highStr}
                        </div>
                        <div className="whitespace-nowrap">
                          {ui.gfLow} {lowStr}
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center gap-2 sm:gap-2.5 shrink-0 font-mono tabular-nums">
                      <div className="text-end">
                        <div className="text-[15px] sm:text-base font-extrabold tracking-tight text-neutral-950 dark:text-white leading-tight">
                          {priceStr}
                        </div>
                        <div className={`text-[11.5px] font-bold tracking-tight leading-tight mt-0.5 ${trendTheme.textClass}`}>
                          {changeStr}
                        </div>
                      </div>
                      <span
                        className={`min-w-[78px] sm:min-w-[84px] px-2 sm:px-2.5 text-center py-1.5 rounded-xl text-[11.5px] sm:text-xs font-extrabold tracking-tight ${trendTheme.badgeClass}`}
                      >
                        {pctStr}
                      </span>
                    </div>
                  </button>
                );
              })}
            </div>
            )}
          </div>
        )}

        {/* ================= TAB 2: 📊 经济指标 (直接展示主要宏观经济指标第一屏) ================= */}
        {activeTab === 'macro' && (
          <Suspense fallback={<ShimmerSkeleton variant="card-grid" count={6} className="p-3" />}>
            <MajorMacroMatrixModal
              open={true}
              embedded={true}
              language={settings.language}
              liveIndicators={macroIndicators}
              onRefreshMacro={() => refreshLiveMacro(true)}
              onClose={closeToolDetail}
            />
          </Suspense>
        )}

        {/* ================= TAB 3: 💰 存贷测算 (国有大行/招行核心账务精算重构版) ================= */}
        {activeTab === 'rates' && (
          <Suspense fallback={<ShimmerSkeleton variant="card-grid" count={4} className="p-3" />}>
            <RatesPanel
              settings={settings}
              todayStr={todayStr}
              events={events}
              onUpdateEvent={onUpdateEvent}
              showToast={showToast}
              onClose={closeToolDetail}
              benchmarkRates={benchmarkRates}
              big4RatesSnapshot={big4RatesSnapshot}
              isRatesRefreshing={isRatesRefreshing}
              isGlobalSyncing={isGlobalSyncing}
              onRefreshRates={() => refreshBenchmarkRates(true)}
            />
          </Suspense>
        )}

        {/* ================= TAB 4: 💱 实时汇率 (Apple HIG 双精度双向换算 + iOS Inset Grouped 三栏汇差条 + Apple Stocks 趋势图) ================= */}
        {activeTab === 'forex' && (() => {
          const providerCode = forexSnapshot.providerCode || (forexSnapshot.isLive ? 'er_api' : 'cache');
          const providerDisplay = forexSnapshot.sourceName || forexPro.providers[providerCode];
          const unitRateDirect = forexDirectUnitRate;
          const unitRateInverse = getUnitExchangeRate(forexTargetCurrency, forexBaseCurrency);

          const rawPts = (forexPairSeries?.points || []).filter(
            (p) => p && typeof p.rate === 'number' && Number.isFinite(p.rate) && p.rate > 0
          );
          const pairPts = isForexChartInverted
            ? rawPts.map((p) => ({ ...p, rate: 1 / p.rate }))
            : rawPts;

          const activeFxPt =
            forexPairHoverIdx !== null && pairPts[forexPairHoverIdx]
              ? pairPts[forexPairHoverIdx]
              : pairPts[pairPts.length - 1] || null;
          const fxVals = pairPts.map((p) => p.rate);
          const chartSpotRef = isForexChartInverted ? unitRateInverse : unitRateDirect;
          const fxMin = fxVals.length > 0 ? Math.min(...fxVals) : chartSpotRef;
          const fxMax = fxVals.length > 0 ? Math.max(...fxVals) : chartSpotRef;
          const fxRawDiff = fxMax - fxMin;
          const isFxFlat = !Number.isFinite(fxRawDiff) || fxRawDiff <= 1e-8;
          const fxPlotMin = isFxFlat ? fxMin - 1 : fxMin - fxRawDiff * 0.15;
          const fxPlotMax = isFxFlat ? fxMax + 1 : fxMax + fxRawDiff * 0.15;
          const fxPlotSpan = Math.max(fxPlotMax - fxPlotMin, 1e-8);

          const effectiveChangePct =
            pairPts.length >= 2 && pairPts[0].rate > 0
              ? Number(
                  (((pairPts[pairPts.length - 1].rate - pairPts[0].rate) / pairPts[0].rate) * 100).toFixed(2)
                )
              : 0;
          const daily24hPct =
            pairPts.length >= 2 && pairPts[pairPts.length - 2].rate > 0
              ? ((pairPts[pairPts.length - 1].rate - pairPts[pairPts.length - 2].rate) /
                  pairPts[pairPts.length - 2].rate) *
                100
              : 0;
          const amplitudePct =
            fxMin > 0 && fxMax >= fxMin ? ((fxMax - fxMin) / fxMin) * 100 : 0;

          const FX_W = 480;
          const FX_H = 112;
          const FX_PX = 10;
          const FX_PY = 24;
          const mapFxX = (idx: number) =>
            pairPts.length <= 1 ? FX_PX : FX_PX + (idx / (pairPts.length - 1)) * (FX_W - FX_PX * 2);
          const mapFxY = (r: number) =>
            isFxFlat
              ? FX_H / 2
              : FX_PY + ((fxPlotMax - r) / fxPlotSpan) * (FX_H - FX_PY * 2);
          const fxPolyline = pairPts
            .map((p, idx) => `${mapFxX(idx).toFixed(1)},${mapFxY(p.rate).toFixed(1)}`)
            .join(' ');
          const fxAreaPath =
            pairPts.length >= 2
              ? `M ${mapFxX(0).toFixed(1)} ${(FX_H - FX_PY).toFixed(1)} ${pairPts
                  .map((p, idx) => `L ${mapFxX(idx).toFixed(1)} ${mapFxY(p.rate).toFixed(1)}`)
                  .join(' ')} L ${mapFxX(pairPts.length - 1).toFixed(1)} ${(FX_H - FX_PY).toFixed(1)} Z`
              : '';
          const fxUp = effectiveChangePct >= 0;
          const fxTheme = getMarketTrendTheme(settings.language, fxUp);

          const nySession = getNewYorkFxMarketStatus();
          const isOfflineSnapshot = Boolean(forexSnapshot.deskMeta?.isOfflineSnapshot || !forexSnapshot.isLive);
          const deskInfo = computeCanonicalPairDeskInfo(
            forexBaseCurrency,
            forexTargetCurrency,
            forexSnapshot.rates,
            forexSnapshot.deskMeta
          );

          const rangePctRaw = isFxFlat
            ? 50
            : Math.max(0, Math.min(100, ((chartSpotRef - fxMin) / fxRawDiff) * 100));
          const rangePct = Math.round(rangePctRaw);

          const hoverPt =
            forexPairHoverIdx !== null && pairPts[forexPairHoverIdx]
              ? pairPts[forexPairHoverIdx]
              : null;
          const hoverBaseRate = pairPts.length > 0 ? pairPts[0].rate : 0;
          const hoverDeltaPct =
            hoverPt && hoverBaseRate > 0 ? ((hoverPt.rate - hoverBaseRate) / hoverBaseRate) * 100 : 0;
          const hoverLeftPct =
            forexPairHoverIdx !== null && pairPts.length > 1
              ? (forexPairHoverIdx / (pairPts.length - 1)) * 100
              : 50;

          const updateHoverFromClientX = (clientX: number) => {
            if (!forexSvgRef.current || pairPts.length < 2) return;
            const rect = forexSvgRef.current.getBoundingClientRect();
            if (!rect.width || rect.width <= 0) return;
            const ratio = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
            const clampedIdx = Math.max(
              0,
              Math.min(pairPts.length - 1, Math.round(ratio * (pairPts.length - 1)))
            );
            setForexPairHoverIdx(clampedIdx);
          };

          const releaseChartPointer = (el: SVGSVGElement, pointerId: number) => {
            try {
              if (el.hasPointerCapture?.(pointerId)) {
                el.releasePointerCapture?.(pointerId);
              }
            } catch {}
            setForexPairHoverIdx(null);
          };

          const chartPairLabel = isForexChartInverted
            ? `${forexTargetCurrency}/${forexBaseCurrency}`
            : `${forexBaseCurrency}/${forexTargetCurrency}`;

          const cnySpreadBadgeColor =
            deskInfo.usdCnyDirection === 'premium'
              ? 'text-emerald-600 dark:text-emerald-400'
              : deskInfo.usdCnyDirection === 'discount'
              ? 'text-amber-600 dark:text-amber-400'
              : 'text-neutral-500 dark:text-neutral-400';

          const cnySpreadDirectionText =
            deskInfo.usdCnyDirection === 'premium'
              ? forexPro.cnhPremiumLabel
              : deskInfo.usdCnyDirection === 'discount'
              ? forexPro.cnhDiscountLabel
              : deskInfo.usdCnyDirection === 'parity'
              ? forexPro.cnhParityLabel
              : '--';

          return (
            <div className="max-w-6xl mx-auto w-full h-full flex flex-col overflow-hidden gap-1.5">
              {/* Header Bar */}
              <div className="flex items-center justify-between gap-2 border-b border-black/[0.06] dark:border-white/[0.08] pb-1.5 shrink-0">
                <div className="flex-1 min-w-0 space-y-0.5">
                  <div className="flex items-center gap-2 min-w-0">
                    <h2 className="text-sm sm:text-base font-black text-neutral-900 dark:text-neutral-100 flex items-center gap-1.5 truncate">
                      <ArrowRightLeft className="w-4 h-4 text-[var(--ios-accent)] shrink-0" strokeWidth={1.75} />
                      <span className="truncate">{ui.toolTabForex}</span>
                    </h2>
                    <button
                      type="button"
                      onClick={handleRefreshForex}
                      disabled={isForexRefreshing}
                      title={ui.toolRefreshLive}
                      aria-label={ui.toolRefreshLive}
                      className="relative w-7 h-7 rounded-xl bg-[var(--ios-accent)]/12 hover:bg-[var(--ios-accent)]/20 text-[var(--ios-accent)] border border-[var(--ios-accent)]/20 flex items-center justify-center active:scale-95 transition-all cursor-pointer shrink-0"
                    >
                      {isForexRefreshing && (
                        <span
                          aria-hidden="true"
                          className="pointer-events-none absolute -inset-1 rounded-2xl border border-[var(--ios-accent)]/55 animate-sync-halo"
                        />
                      )}
                      <RefreshCw className={`w-3.5 h-3.5 ${isForexRefreshing ? 'animate-spin' : ''}`} strokeWidth={1.75} />
                    </button>
                    <span
                      className={`hidden sm:inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold border truncate max-w-[230px] ${
                        forexSnapshot.isLive
                          ? 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 border-emerald-500/25'
                          : 'bg-neutral-500/10 text-neutral-600 dark:text-neutral-300 border-neutral-500/20'
                      }`}
                      title={`${forexPro.sourcePrefix}: ${providerDisplay}`}
                    >
                      <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${forexSnapshot.isLive ? 'bg-emerald-500' : 'bg-amber-500'}`} />
                      <span className="truncate">{forexPro.sourcePrefix}：{providerDisplay}</span>
                    </span>
                  </div>
                  <div className="text-[10px] font-mono tabular-nums text-neutral-500 dark:text-neutral-400 flex flex-wrap items-center gap-x-2 gap-y-0.5 ps-5.5">
                    <span>
                      {forexPro.quoteDateLabel}：{forexSnapshot.rateDate || toDateString(new Date())}
                      {forexSnapshot.updatedAt ? ` · ${forexSnapshot.updatedAt}` : ''}
                    </span>
                    <span
                      className={`inline-flex items-center gap-1 font-sans font-semibold ${
                        nySession.isOpen
                          ? 'text-emerald-600 dark:text-emerald-400'
                          : 'text-neutral-500 dark:text-neutral-400'
                      }`}
                    >
                      {nySession.isOpen && (
                        <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 shrink-0" aria-hidden="true" />
                      )}
                      <span>{nySession.isOpen ? forexPro.marketOpen : forexPro.marketClosed}</span>
                    </span>
                    {isOfflineSnapshot && (
                      <span className="px-1.5 py-0 rounded bg-amber-500/12 text-amber-700 dark:text-amber-300 border border-amber-500/25 font-sans text-[9.5px] font-semibold">
                        {forexPro.offlineBadge}
                      </span>
                    )}
                  </div>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  {toolCloseBtn}
                </div>
              </div>

              {/* Responsive 2-Column Trading Desk Split (>=768px & Landscape Short Viewports) */}
              <div className="flex-1 min-h-0 flex flex-col md:grid md:grid-cols-12 md:grid-rows-[minmax(0,1fr)] [@media(max-height:560px)]:grid [@media(max-height:560px)]:grid-cols-12 [@media(max-height:560px)]:grid-rows-[minmax(0,1fr)] gap-2.5 py-0.5 overflow-y-auto md:overflow-hidden [@media(max-height:560px)]:overflow-hidden pb-6 md:pb-1 [@media(max-height:560px)]:pb-1">
                {/* Left Column: Bidirectional Converter + iOS Inset Grouped Strip + Trend Chart */}
                <div className="shrink-0 md:shrink [@media(max-height:560px)]:shrink md:col-span-6 [@media(max-height:560px)]:col-span-6 flex flex-col gap-2 md:min-h-0 [@media(max-height:560px)]:min-h-0 md:h-full [@media(max-height:560px)]:h-full md:overflow-y-auto [@media(max-height:560px)]:overflow-y-auto md:pb-6 [@media(max-height:560px)]:pb-6 pe-0.5">
                  {/* Bidirectional Dual-Currency Converter Card */}
                  <div className="rounded-2xl bg-white dark:bg-[#1C1C1E] [.amoled-mode_&]:bg-[#1C1C1E] border border-black/[0.06] dark:border-white/[0.08] p-2.5 space-y-2 shadow-2xs shrink-0">
                    <div className="grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-1 sm:gap-1.5">
                      {/* From Side (Clean Decimal Input without Inner Crowded Icons) */}
                      <div
                        className={`rounded-xl bg-[#F2F2F7] dark:bg-[#2C2C2E] border px-2.5 py-2 space-y-1 transition-all min-w-0 overflow-hidden ${
                          forexActiveSide === 'base'
                            ? 'border-[var(--ios-accent)] ring-1 ring-[var(--ios-accent)]/20'
                            : 'border-black/[0.06] dark:border-white/[0.08]'
                        } focus-within:border-[var(--ios-accent)] focus-within:ring-2 focus-within:ring-[var(--ios-accent)]/20`}
                      >
                        <div className="flex items-center gap-1 min-w-0 overflow-hidden">
                          <span className="text-sm leading-none shrink-0" aria-hidden="true">
                            {currencyMatrix[forexBaseCurrency]?.flag}
                          </span>
                          <select
                            value={forexBaseCurrency}
                            onChange={(e) => {
                              const next = e.target.value;
                              if (next === forexTargetCurrency) setForexTargetCurrency(forexBaseCurrency);
                              setForexBaseCurrency(next);
                              setForexPairHoverIdx(null);
                              setIsForexChartInverted(false);
                            }}
                            aria-label={forexPro.fromLabel}
                            className="w-full min-w-0 bg-transparent text-base sm:text-xs font-bold text-neutral-900 dark:text-neutral-100 focus:outline-none cursor-pointer truncate"
                          >
                            {Object.keys(currencyMatrix).map((code) => (
                              <option key={code} value={code}>
                                {code} · {settings.language === 'zh-TW' ? currencyMatrix[code].nameTw : isChinese ? currencyMatrix[code].name : currencyMatrix[code].nameEn}
                              </option>
                            ))}
                          </select>
                        </div>

                        <div className="flex items-center gap-1.5 min-w-0">
                          <span className="text-xs font-black font-mono text-[var(--ios-accent)] shrink-0">
                            {currencyMatrix[forexBaseCurrency]?.symbol}
                          </span>
                          <input
                            type="text"
                            inputMode="decimal"
                            value={displayBaseStr}
                            onFocus={() => {
                              if (forexActiveSide !== 'base') {
                                setForexInputStr(displayBaseStr);
                                setForexActiveSide('base');
                              }
                            }}
                            onChange={(e) => handleForexInputChange(e.target.value)}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') e.currentTarget.blur();
                            }}
                            placeholder="100"
                            className="flex-1 bg-transparent text-end font-black font-mono tabular-nums text-base sm:text-lg text-neutral-950 dark:text-white focus:outline-none min-w-0"
                          />
                        </div>
                      </div>

                      {/* Center Swap Button */}
                      <div className="flex items-center justify-center shrink-0">
                        <button
                          type="button"
                          onClick={handleSwapForexPair}
                          title={forexPro.swapLabel}
                          aria-label={forexPro.swapLabel}
                          className="w-7 h-7 sm:w-8 sm:h-8 rounded-full bg-[#F2F2F7] dark:bg-[#2C2C2E] border border-black/[0.06] dark:border-white/[0.08] hover:bg-[var(--ios-accent)] hover:text-white hover:border-[var(--ios-accent)] text-[var(--ios-accent)] flex items-center justify-center active:scale-95 transition-all cursor-pointer shrink-0"
                        >
                          <ArrowRightLeft className="w-3.5 h-3.5" strokeWidth={1.75} />
                        </button>
                      </div>

                      {/* To Side (Copy Micro-Button Cleanly Beside Header Currency Label) */}
                      <div
                        className={`rounded-xl bg-[#F2F2F7] dark:bg-[#2C2C2E] border px-2.5 py-2 space-y-1 transition-all min-w-0 overflow-hidden ${
                          forexActiveSide === 'quote'
                            ? 'border-[#34C759] dark:border-[#32D74B] ring-1 ring-[#34C759]/20'
                            : 'border-black/[0.06] dark:border-white/[0.08]'
                        } focus-within:border-[var(--ios-accent)] focus-within:ring-2 focus-within:ring-[var(--ios-accent)]/20`}
                      >
                        <div className="flex items-center justify-between gap-1 min-w-0">
                          <div className="flex items-center gap-1 min-w-0 flex-1 overflow-hidden">
                            <span className="text-sm leading-none shrink-0" aria-hidden="true">
                              {currencyMatrix[forexTargetCurrency]?.flag}
                            </span>
                            <select
                              value={forexTargetCurrency}
                              onChange={(e) => {
                                const next = e.target.value;
                                if (next === forexBaseCurrency) setForexBaseCurrency(forexTargetCurrency);
                                setForexTargetCurrency(next);
                                setForexPairHoverIdx(null);
                                setIsForexChartInverted(false);
                              }}
                              aria-label={forexPro.toLabel}
                              className="w-full min-w-0 bg-transparent text-base sm:text-xs font-bold text-neutral-900 dark:text-neutral-100 focus:outline-none cursor-pointer truncate"
                            >
                              {Object.keys(currencyMatrix).map((code) => (
                                <option key={code} value={code}>
                                  {code} · {settings.language === 'zh-TW' ? currencyMatrix[code].nameTw : isChinese ? currencyMatrix[code].name : currencyMatrix[code].nameEn}
                                </option>
                              ))}
                            </select>
                          </div>
                          <button
                            type="button"
                            onClick={handleCopyForexResult}
                            title={forexPro.copyLabel}
                            aria-label={forexPro.copyLabel}
                            className="w-5 h-5 rounded-md bg-black/[0.05] dark:bg-white/[0.08] hover:bg-black/[0.09] dark:hover:bg-white/[0.14] text-neutral-700 dark:text-neutral-200 flex items-center justify-center cursor-pointer shrink-0 active:scale-95 transition-all"
                          >
                            {forexCopied ? <Check className="w-3 h-3 text-[#34C759] dark:text-[#32D74B]" strokeWidth={1.75} /> : <Copy className="w-3 h-3" strokeWidth={1.75} />}
                          </button>
                        </div>

                        <div className="flex items-center gap-1.5 min-w-0">
                          <span className="text-xs font-black font-mono text-[#34C759] dark:text-[#32D74B] shrink-0">
                            {currencyMatrix[forexTargetCurrency]?.symbol}
                          </span>
                          <input
                            type="text"
                            inputMode="decimal"
                            value={displayTargetStr}
                            onFocus={() => {
                              if (forexActiveSide !== 'quote') {
                                setForexTargetStr(displayTargetStr);
                                setForexActiveSide('quote');
                              }
                            }}
                            onChange={(e) => handleForexTargetInputChange(e.target.value)}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') e.currentTarget.blur();
                            }}
                            placeholder="0.00"
                            className="flex-1 bg-transparent text-end font-black font-mono tabular-nums text-base sm:text-lg text-neutral-950 dark:text-white focus:outline-none min-w-0"
                          />
                        </div>
                      </div>
                    </div>

                    {/* One-Handed Quick Amount Row + Adaptive Precision Quote */}
                    <div className="flex flex-wrap items-center justify-between gap-1.5">
                      <div className="flex flex-wrap items-center gap-1">
                        {[100, 1000, 5000, 10000].map((amt) => {
                          const activeMatch =
                            forexActiveSide === 'base' && displayBaseStr === String(amt);
                          return (
                            <button
                              key={amt}
                              type="button"
                              onClick={() => handleApplyQuickForexAmount(amt)}
                              className={`px-2 py-0.5 rounded-lg text-[10.5px] font-mono tabular-nums font-bold border transition-colors cursor-pointer ${
                                activeMatch
                                  ? 'bg-[var(--ios-accent)] text-white border-transparent shadow-[0_2px_8px_var(--ios-accent-ring)]'
                                  : 'bg-[#F2F2F7] dark:bg-[#2C2C2E] text-neutral-700 dark:text-neutral-300 border-black/[0.06] dark:border-white/[0.08] hover:border-black/20 dark:hover:border-white/25'
                              }`}
                            >
                              {amt.toLocaleString('en-US')}
                            </button>
                          );
                        })}
                      </div>

                      <div className="text-[10.5px] font-mono tabular-nums font-semibold text-neutral-600 dark:text-neutral-300 text-end">
                        <span className="font-black text-neutral-900 dark:text-white me-1.5">
                          {deskInfo.pairLabel} {formatAdaptiveFx(deskInfo.spotRate)}
                        </span>
                        <span className="opacity-85 hidden sm:inline">
                          · 1 {forexBaseCurrency} = {formatAdaptiveFx(unitRateDirect)} {forexTargetCurrency} · 1 {forexTargetCurrency} = {formatAdaptiveFx(unitRateInverse)} {forexBaseCurrency}
                        </span>
                      </div>
                    </div>

                    {/* iOS Inset Grouped 3-Equal-Column Spread / Cross Reference Strip */}
                    <div className="rounded-xl bg-[#F2F2F7] dark:bg-[#2C2C2E] border border-black/[0.06] dark:border-white/[0.08] grid grid-cols-3 divide-x divide-black/[0.06] dark:divide-white/[0.08] overflow-hidden">
                      {deskInfo.involvesCny ? (
                        <>
                          <div className="px-2 py-1.5 min-w-0">
                            <div className="text-[9.5px] font-semibold text-neutral-500 dark:text-neutral-400 truncate">
                              {forexPro.cnhLabel}
                            </div>
                            <div className="text-xs sm:text-[13px] font-mono tabular-nums font-bold text-neutral-950 dark:text-white truncate">
                              {deskInfo.usdCnhOffshore > 0 ? deskInfo.usdCnhOffshore.toFixed(4) : '--'}
                            </div>
                            <div className="text-[9px] font-mono tabular-nums text-neutral-400 dark:text-neutral-500 truncate">
                              USD/CNH
                            </div>
                          </div>

                          <div className="px-2 py-1.5 min-w-0">
                            <div className="text-[9.5px] font-semibold text-neutral-500 dark:text-neutral-400 truncate">
                              {forexPro.cnyLabel}
                            </div>
                            <div className="text-xs sm:text-[13px] font-mono tabular-nums font-bold text-neutral-950 dark:text-white truncate">
                              {deskInfo.usdCnyOnshore > 0 ? deskInfo.usdCnyOnshore.toFixed(4) : '--'}
                            </div>
                            <div className="text-[9px] font-mono tabular-nums text-neutral-400 dark:text-neutral-500 truncate">
                              {deskInfo.usdCnyCfets && deskInfo.usdCnyCfets > 0
                                ? `${forexPro.cfetsSubPrefix}${deskInfo.usdCnyCfets.toFixed(4)}`
                                : forexPro.cnySpotSubLabel}
                            </div>
                          </div>

                          <div className="px-2 py-1.5 min-w-0">
                            <div className="text-[9.5px] font-semibold text-neutral-500 dark:text-neutral-400 truncate">
                              {forexPro.spreadLabel}
                            </div>
                            <div className="text-xs sm:text-[13px] font-mono tabular-nums font-bold text-neutral-950 dark:text-white truncate">
                              {deskInfo.usdCnyPips !== null ? `${deskInfo.usdCnyPips} pips` : '--'}
                            </div>
                            <div className={`text-[9px] font-semibold truncate ${cnySpreadBadgeColor}`}>
                              {cnySpreadDirectionText}
                            </div>
                          </div>
                        </>
                      ) : (
                        <>
                          <div className="px-2 py-1.5 min-w-0">
                            <div className="text-[9.5px] font-semibold text-neutral-500 dark:text-neutral-400 truncate">
                              {forexPro.crossRateLabel}
                            </div>
                            <div className="text-xs sm:text-[13px] font-mono tabular-nums font-bold text-neutral-950 dark:text-white truncate">
                              {formatAdaptiveFx(chartSpotRef)}
                            </div>
                            <div className="text-[9px] font-mono tabular-nums text-neutral-400 dark:text-neutral-500 truncate">
                              {chartPairLabel}
                            </div>
                          </div>

                          <div className="px-2 py-1.5 min-w-0">
                            <div className="text-[9.5px] font-semibold text-neutral-500 dark:text-neutral-400 truncate">
                              {forexPro.dailyChangeLabel}
                            </div>
                            <div
                              className={`text-xs sm:text-[13px] font-mono tabular-nums font-bold truncate ${
                                pairPts.length >= 2
                                  ? daily24hPct >= 0
                                    ? 'text-emerald-600 dark:text-emerald-400'
                                    : 'text-rose-600 dark:text-rose-400'
                                  : 'text-neutral-500 dark:text-neutral-400'
                              }`}
                            >
                              {pairPts.length >= 2
                                ? `${daily24hPct >= 0 ? '+' : ''}${daily24hPct.toFixed(2)}%`
                                : '--'}
                            </div>
                            <div className="text-[9px] text-neutral-400 dark:text-neutral-500 truncate">
                              {forexPro.dailyMoveSubLabel}
                            </div>
                          </div>

                          <div className="px-2 py-1.5 min-w-0">
                            <div className="text-[9.5px] font-semibold text-neutral-500 dark:text-neutral-400 truncate">
                              {forexPro.amplitudeLabel}
                            </div>
                            <div className="text-xs sm:text-[13px] font-mono tabular-nums font-bold text-neutral-950 dark:text-white truncate">
                              {amplitudePct.toFixed(2)}%
                            </div>
                            <div className="text-[9px] text-neutral-400 dark:text-neutral-500 truncate">
                              {forexPro.tfLabels[forexPairTimeframe]}{forexPro.amplitudeSubSuffix}
                            </div>
                          </div>
                        </>
                      )}
                    </div>
                  </div>

                  {/* Interactive Apple Stocks-Grade Pair Trend + Touch Scrub + Range Watermark Bar */}
                  <div className="rounded-2xl bg-white dark:bg-[#1C1C1E] [.amoled-mode_&]:bg-[#1C1C1E] border border-black/[0.06] dark:border-white/[0.08] p-2.5 flex flex-col justify-between gap-2 shrink-0">
                    <div className="flex flex-wrap items-center justify-between gap-1.5 shrink-0">
                      <div className="flex items-center gap-1.5 min-w-0">
                        <TrendingUp className="w-3.5 h-3.5 text-[var(--ios-accent)] shrink-0" strokeWidth={1.75} />
                        <span className="text-xs font-extrabold text-neutral-900 dark:text-neutral-100 truncate">
                          {chartPairLabel} {forexPro.trendTitle}
                        </span>
                        {forexPairSeries && (
                          <span className={`px-1.5 py-0.5 rounded-md text-[10px] font-mono tabular-nums font-bold ${fxTheme.badgeClass}`}>
                            {effectiveChangePct > 0 ? '+' : ''}
                            {effectiveChangePct.toFixed(2)}%
                          </span>
                        )}
                        {forexPairSeries?.isOfflineFallback && (
                          <span className="px-1.5 py-0.5 rounded-md text-[9.5px] font-semibold bg-amber-500/12 text-amber-700 dark:text-amber-300 border border-amber-500/25 shrink-0">
                            {forexPro.offlineRefLabel}
                          </span>
                        )}
                        {activeFxPt && (
                          <span className="text-[10px] font-mono tabular-nums text-neutral-500 dark:text-neutral-400 truncate">
                            {activeFxPt.date} · {formatAdaptiveFx(activeFxPt.rate)}
                          </span>
                        )}
                      </div>

                      <div className="flex items-center gap-1.5 shrink-0">
                        <div className="grid grid-cols-4 gap-0.5 p-0.5 rounded-full bg-[#F2F2F7] dark:bg-[#2C2C2E] border border-black/[0.06] dark:border-white/[0.08]">
                          {(['7D', '1M', '3M', '1Y'] as ForexPairTimeframe[]).map((tf) => (
                            <button
                              key={tf}
                              type="button"
                              onClick={() => setForexPairTimeframe(tf)}
                              className={`px-2 py-0.5 rounded-full text-[10px] font-semibold cursor-pointer transition-colors ${
                                forexPairTimeframe === tf
                                  ? 'bg-white text-neutral-950 dark:bg-[#3A3A3C] dark:text-white shadow-[0_1px_4px_rgba(0,0,0,0.08),0_0_0_0.5px_rgba(0,0,0,0.04)] dark:shadow-[0_1px_4px_rgba(0,0,0,0.35),inset_0_1px_0_rgba(255,255,255,0.12)] font-bold'
                                  : 'text-neutral-600 dark:text-neutral-400 hover:text-neutral-900 dark:hover:text-white'
                              }`}
                            >
                              {forexPro.tfLabels[tf]}
                            </button>
                          ))}
                        </div>
                        <button
                          type="button"
                          onClick={() => {
                            setIsForexChartInverted((prev) => !prev);
                            setForexPairHoverIdx(null);
                          }}
                          aria-pressed={isForexChartInverted}
                          className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold border transition-colors cursor-pointer whitespace-nowrap ${
                            isForexChartInverted
                              ? 'bg-[var(--ios-accent)] text-white border-transparent shadow-[0_2px_8px_var(--ios-accent-ring)]'
                              : 'bg-[#F2F2F7] dark:bg-[#2C2C2E] text-neutral-600 dark:text-neutral-300 border-black/[0.06] dark:border-white/[0.08] hover:border-black/20 dark:hover:border-white/25'
                          }`}
                        >
                          <ArrowRightLeft className="w-2.5 h-2.5 shrink-0" strokeWidth={1.75} />
                          <span>{forexPro.invertLabel}</span>
                        </button>
                      </div>
                    </div>

                    <div className="relative mt-3 w-full flex items-center min-h-[120px] overflow-hidden touch-pan-y">
                      {hoverPt && (
                        <div
                          className="pointer-events-none absolute top-1 z-10 px-2 py-1 rounded-lg bg-white/92 dark:bg-[#2C2C2E]/92 text-neutral-900 dark:text-white border border-black/[0.08] dark:border-white/[0.14] shadow-lg backdrop-blur-xl text-[10px] font-mono tabular-nums whitespace-nowrap"
                          style={{
                            left: `${Math.max(18, Math.min(82, hoverLeftPct))}%`,
                            transform: 'translateX(-50%)',
                          }}
                        >
                          <span>{hoverPt.date}</span>
                          <span className="mx-1.5 font-bold">{formatAdaptiveFx(hoverPt.rate)}</span>
                          <span className={hoverDeltaPct >= 0 ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'}>
                            {hoverDeltaPct >= 0 ? '+' : ''}
                            {hoverDeltaPct.toFixed(2)}%
                          </span>
                        </div>
                      )}

                      {isForexHistoryLoading && pairPts.length === 0 ? (
                        <div className="h-28 w-full flex items-center justify-center text-xs text-neutral-400 gap-1.5">
                          <RefreshCw className="w-3.5 h-3.5 animate-spin text-[var(--ios-accent)]" strokeWidth={1.75} />
                          <span>{ui.gfSyncing}</span>
                        </div>
                      ) : pairPts.length < 2 ? (
                        <div className="h-28 w-full flex flex-col items-center justify-center text-[11px] font-mono tabular-nums text-neutral-400 gap-1">
                          <div className="w-full h-px bg-neutral-300/70 dark:bg-white/15" />
                          <span>{formatAdaptiveFx(chartSpotRef)}</span>
                        </div>
                      ) : (
                        <svg
                          ref={forexSvgRef}
                          viewBox={`0 0 ${FX_W} ${FX_H}`}
                          className="w-full h-28 sm:h-32 touch-pan-y cursor-crosshair select-none"
                          onPointerDown={(e) => {
                            e.currentTarget.setPointerCapture?.(e.pointerId);
                            updateHoverFromClientX(e.clientX);
                          }}
                          onPointerMove={(e) => updateHoverFromClientX(e.clientX)}
                          onPointerUp={(e) => releaseChartPointer(e.currentTarget, e.pointerId)}
                          onPointerCancel={(e) => releaseChartPointer(e.currentTarget, e.pointerId)}
                          onLostPointerCapture={() => setForexPairHoverIdx(null)}
                          onMouseLeave={() => setForexPairHoverIdx(null)}
                        >
                          <defs>
                            <linearGradient id="forexTrendFill" x1="0" y1="0" x2="0" y2="1">
                              <stop offset="0%" stopColor={fxTheme.strokeHex} stopOpacity="0.22" />
                              <stop offset="100%" stopColor={fxTheme.strokeHex} stopOpacity="0" />
                            </linearGradient>
                          </defs>
                          <path d={fxAreaPath} fill="url(#forexTrendFill)" />
                          <polyline
                            fill="none"
                            stroke={fxTheme.strokeHex}
                            strokeWidth="2"
                            strokeLinecap="round"
                            strokeLinejoin="round"
                            points={fxPolyline}
                          />
                          {forexPairHoverIdx !== null && pairPts[forexPairHoverIdx] && (
                            <g>
                              <line
                                x1={mapFxX(forexPairHoverIdx)}
                                x2={mapFxX(forexPairHoverIdx)}
                                y1={FX_PY}
                                y2={FX_H - FX_PY}
                                stroke="currentColor"
                                className="text-neutral-400/80"
                                strokeDasharray="2 3"
                              />
                              <circle
                                cx={mapFxX(forexPairHoverIdx)}
                                cy={mapFxY(pairPts[forexPairHoverIdx].rate)}
                                r="4"
                                fill={fxTheme.strokeHex}
                                stroke="#ffffff"
                                strokeWidth="1.5"
                              />
                            </g>
                          )}
                        </svg>
                      )}
                    </div>

                    {/* Range Watermark Progress Bar */}
                    {forexPairSeries && (
                      <div className="space-y-1.5 shrink-0">
                        <div className="space-y-1">
                          <div className="flex items-center justify-between text-[10px] font-mono tabular-nums text-neutral-500 dark:text-neutral-400">
                            <span>
                              {forexPro.lowLabel} {formatAdaptiveFx(fxMin)}
                            </span>
                            <span className="font-sans font-semibold text-[var(--ios-accent)]">
                              {forexPro.percentilePrefix}
                              <span className="font-mono tabular-nums">{rangePct}</span>
                              {forexPro.percentileSuffix}
                            </span>
                            <span>
                              {forexPro.highLabel} {formatAdaptiveFx(fxMax)}
                            </span>
                          </div>
                          <div className="relative h-1.5 rounded-full bg-black/[0.08] dark:bg-white/[0.12] overflow-visible">
                            <div
                              className="h-full rounded-full bg-[var(--ios-accent)]"
                              style={{ width: `${rangePctRaw}%` }}
                            />
                            <div
                              className="absolute top-1/2 -translate-y-1/2 -translate-x-1/2 w-2.5 h-2.5 rounded-full bg-white dark:bg-[#1C1C1E] border-2 border-[var(--ios-accent)] shadow-2xs"
                              style={{ left: `${rangePctRaw}%` }}
                            />
                          </div>
                        </div>

                        <div className="flex items-center justify-between gap-2 text-[10px] text-neutral-400 dark:text-neutral-500">
                          <span className="font-mono tabular-nums whitespace-nowrap shrink-0">
                            {pairPts[0]?.timeLabel || ''}
                          </span>
                          <span className="truncate px-1 text-center">
                            {forexPro.chartSourceLabel}：{forexPairSeries.sourceName}
                          </span>
                          <span className="font-mono tabular-nums whitespace-nowrap shrink-0">
                            {pairPts[pairPts.length - 1]?.timeLabel || ''}
                          </span>
                        </div>
                      </div>
                    )}
                  </div>
                </div>

                {/* Right Column: Clean 2-Column Multi-Currency Grid (Tap-to-Target + Anti-Self-Exchange Swap) + Attribution */}
                <div className="shrink-0 md:shrink [@media(max-height:560px)]:shrink md:col-span-6 [@media(max-height:560px)]:col-span-6 flex flex-col gap-2 md:min-h-0 [@media(max-height:560px)]:min-h-0 md:h-full [@media(max-height:560px)]:h-full md:overflow-y-auto [@media(max-height:560px)]:overflow-y-auto md:pb-6 [@media(max-height:560px)]:pb-6 pe-0.5">
                  <div className="grid grid-cols-2 gap-1.5">
                    {Object.keys(currencyMatrix).map((code) => {
                      const item = currencyMatrix[code];
                      const isBase = code === forexBaseCurrency;
                      const isTarget = code === forexTargetCurrency;
                      const converted = getConvertedRate(code);
                      const unitRate = getUnitExchangeRate(forexBaseCurrency, code);
                      const displayDecimals = converted > 0 && converted < 0.01 ? 4 : code === 'JPY' || code === 'KRW' ? 0 : 2;

                      return (
                        <button
                          type="button"
                          key={code}
                          onClick={() => {
                            if (isBase) {
                              handleSwapForexPair();
                            } else {
                              setForexTargetCurrency(code);
                              setForexPairHoverIdx(null);
                              setIsForexChartInverted(false);
                            }
                          }}
                          className={`text-start px-2.5 py-2 rounded-xl border cursor-pointer transition-all flex flex-col justify-between gap-0.5 min-w-0 overflow-hidden bg-white dark:bg-[#1C1C1E] [.amoled-mode_&]:bg-[#1C1C1E] ${
                            isBase
                              ? 'border-[var(--ios-accent)] shadow-xs ring-1 ring-[var(--ios-accent)]/35'
                              : isTarget
                              ? 'border-[#34C759] dark:border-[#32D74B] shadow-xs ring-1 ring-[#34C759]/30'
                              : 'border-black/[0.06] dark:border-white/[0.08] hover:border-black/20 dark:hover:border-white/25 dark:hover:bg-[#2C2C2E]'
                          }`}
                        >
                          <div className="flex items-center justify-between text-[11px] font-bold text-neutral-600 dark:text-neutral-300 gap-1">
                            <span className="flex items-center gap-1 min-w-0">
                              <span className="shrink-0">{item.flag}</span>
                              <span className="font-black text-neutral-900 dark:text-white">{code}</span>
                              {isBase && (
                                <span className="px-1 py-0 rounded bg-[var(--ios-accent)] text-white text-[8.5px] font-bold leading-tight">
                                  {forexPro.baseBadge}
                                </span>
                              )}
                              {isTarget && (
                                <span className="px-1 py-0 rounded bg-[#34C759] dark:bg-[#32D74B] text-white dark:text-black text-[8.5px] font-bold leading-tight">
                                  {forexPro.targetBadge}
                                </span>
                              )}
                            </span>
                            <span className="text-[9.5px] text-neutral-400 truncate">
                              {settings.language === 'zh-TW' ? item.nameTw : isChinese ? item.name : item.nameEn}
                            </span>
                          </div>

                          <div className="text-xs sm:text-sm font-black font-mono tabular-nums text-neutral-950 dark:text-neutral-50 truncate">
                            {item.symbol} {converted.toLocaleString('en-US', { minimumFractionDigits: displayDecimals, maximumFractionDigits: displayDecimals })}
                          </div>

                          <div className="text-[9.5px] font-mono tabular-nums text-neutral-400 truncate">
                            1 {forexBaseCurrency} = {formatAdaptiveFx(unitRate)} {code}
                          </div>
                        </button>
                      );
                    })}
                  </div>

                  {/* Authoritative Attribution Strip inside scrollable bottom clearance */}
                  <div className="text-[10px] text-neutral-500 dark:text-neutral-400 flex flex-wrap items-center justify-between gap-x-2 gap-y-0.5 pt-1.5 px-1 border-t border-black/[0.06] dark:border-white/[0.08]">
                    <span className="leading-relaxed">
                      {forexPro.sourcePrefix}：{providerDisplay} · {forexPro.disclaimer}
                    </span>
                    <span className="font-mono tabular-nums shrink-0 font-semibold">
                      {isOfflineSnapshot ? 'OFFLINE' : 'LIVE'}
                    </span>
                  </div>
                </div>
              </div>
            </div>
          );
        })()}

        {/* ================= TAB 5: 📚 探索学习中心 ================= */}
        {activeTab === 'explore' && (
          <Suspense fallback={<ShimmerSkeleton variant="card-grid" count={4} className="p-4" />}>
            <ExploreLearningView
              settings={settings}
              onBack={closeToolDetail}
            />
          </Suspense>
        )}

        {/* ================= TAB 6: 🎓 雅思英语精研库 ================= */}
        {activeTab === 'english' && (
          <Suspense fallback={<ShimmerSkeleton variant="card-grid" count={4} className="p-4" />}>
            <ExploreEnglishModal
              isOpen
              onClose={closeToolDetail}
              settings={settings}
              embedded
            />
          </Suspense>
        )}

        {/* ================= TAB 7: ⚖️ 法律法规与案例库 ================= */}
        {activeTab === 'laws' && (
          <Suspense fallback={<ShimmerSkeleton variant="list" count={6} className="p-4" />}>
            <LawsModal
              isOpen
              onClose={closeToolDetail}
              settings={settings}
              initialTarget={lawsInitialTarget}
              embedded
            />
          </Suspense>
        )}

        {/* ================= TAB 6: 🚄 交通出行 (3页整合双页签 + 12306/民航双轨引擎 + 内嵌接驳 + 短信识别) ================= */}
        {activeTab === 'travel' && (
          <Suspense fallback={<ShimmerSkeleton variant="list" count={5} className="p-2" />}>
            <TravelPanel
              settings={settings}
              todayStr={todayStr}
              events={events}
              onUpdateEvent={onUpdateEvent}
              showToast={showToast}
              onClose={closeToolDetail}
            />
          </Suspense>
        )}

        {/* ================= TAB 7: ⚡ 网络测速 (Apple HIG 极简仪器仪表盘 + 2×3 节点单测矩阵) ================= */}
        {activeTab === 'speedtest' && (
          <Suspense fallback={<ShimmerSkeleton variant="card-grid" count={4} className="p-2" />}>
            <SpeedTestPanel
              isActive={activeTab === 'speedtest' && viewMode === 'detail'}
              onClose={closeToolDetail}
              showToast={showToast}
              toastDoneLabel={ui.toolTabSpeedtest}
            />
          </Suspense>
        )}

        {/* ================= TAB 8: ⏱️ 倒数日 ================= */}
        {activeTab === 'countdowns' && (
          <div className="h-full overflow-hidden flex flex-col justify-between">
            <CountdownView
              countdowns={countdowns}
              onUpdateCountdowns={onUpdateCountdowns}
              onAddToCalendar={onUpdateEvent}
              settings={settings}
              onClose={closeToolDetail}
            />
          </div>
        )}

        {/* ================= TAB 9: 🔢 日期计算 (DateCalcPanel：统一YYYY-MM-DD + UTC历法 + 法定调休 + 双历生日) ================= */}
        {activeTab === 'calc' && (
          <Suspense fallback={<ShimmerSkeleton variant="card-grid" count={4} className="p-2" />}>
            <DateCalcPanel
              settings={settings}
              onUpdateEvent={onUpdateEvent}
              showToast={showToast}
              onClose={closeToolDetail}
            />
          </Suspense>
        )}

        {/* ================= TAB 10: 📰 观点荟萃 ================= */}
        {activeTab === 'opinions' && (
          <Suspense fallback={<ShimmerSkeleton variant="article" className="p-2" />}>
            <OpinionsHubPanel
              closeButton={toolCloseBtn}
              onToast={showToast}
              requestedArticleId={opinionsRequestedArticle}
              onMobileReaderOpenChange={setIsOpinionsMobileReaderOpen}
            />
          </Suspense>
        )}
        {/* ================= TAB 12: 🧭 人生指南 ================= */}
        {activeTab === 'life_guide' && (
          <Suspense fallback={<ShimmerSkeleton variant="list" count={6} className="p-2" />}>
            <LifeGuidePanel
              closeButton={toolCloseBtn}
              onToast={showToast}
              initialEntryRequest={lifeGuideRequestedEntry}
            />
          </Suspense>
        )}
          </div>
        </div>
      )}

      {/* ================= GOOGLE FINANCE STYLE INTERACTIVE MARKET MODAL ================= */}
      <Suspense fallback={null}>
        {selectedQuote && (
          <MarketAnalysisModal
            quote={selectedQuote}
            language={settings.language}
            usdToCny={usdToCny}
            onClose={() => setSelectedQuote(null)}
            onRefreshQuote={handleRefreshStockMarket}
          />
        )}
      </Suspense>
    </div>
  );
};
