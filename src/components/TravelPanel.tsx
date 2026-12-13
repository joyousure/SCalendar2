import React, { useState, useEffect, useMemo, useRef, useCallback } from 'react';
import { createPortal } from 'react-dom';
import {
  Train,
  Plane,
  Bus,
  ArrowRightLeft,
  CalendarPlus,
  RefreshCw,
  Star,
  ChevronDown,
  ChevronUp,
  Plus,
  Search,
  X,
  Check,
  AlertTriangle,
  Sparkles,
  Clock,
  Bookmark,
  Trash2,
  History,
} from 'lucide-react';
import { AppSettings, CalendarEvent, Language } from '../types/calendar';
import { isChineseLocale } from '../utils/i18n';
import { normalizeSearchText } from '../data/worldCities';
import { readStorageJson, writeStorageJson } from '../utils/storage';
import {
  loadTravelRouteCacheIdb,
  saveTravelRouteCacheIdb,
  loadTravelUserVaultIdb,
  saveTravelUserVaultIdb,
  upsertCalendarEventIdb,
  TravelSavedRouteRecord,
  TravelCustomTripRecord,
  TravelRecentRouteRecord,
} from '../utils/offlineDb';
import { BACK_PRIORITY, useSystemBackLayer } from '../utils/systemBack';
import { CircleCloseButton } from './IosNavChrome';
import {
  TravelTopTab,
  TravelCategoryFilter,
  TravelSortOption,
  TransitRegionTag,
  RichTrainItem,
  RichFlightItem,
  TransitTransferOption,
  TravelDirectoryHub,
  RAIL_HUB_STATIONS,
  AIRPORT_HUB_DIRECTORY,
  getTravelProLabels,
  getRichTrainList,
  getRichFlightList,
  getTransitTransfers,
  resolveDualCodeHub,
  queryDynamic12306Trains,
  queryDynamicGlobalFlights,
  matchTransfersForArrivalHub,
  computeArrivalDayOffset,
} from '../data/travelData';
import {
  LiveTravelSyncSnapshot,
  loadCachedTravelSync,
  fetchLiveTravelSync,
  evaluate12306BookingWindow,
  fetchLive12306ForRoute,
  fetchLiveFlightsForRoute,
  parseTravelSmsText,
} from '../utils/travelLiveSync';

interface TravelPanelProps {
  settings: AppSettings;
  todayStr: string;
  events: CalendarEvent[];
  onUpdateEvent: (event: CalendarEvent) => void;
  showToast: (msg: string) => void;
  onClose: () => void;
}

type UnifiedIntercityItem =
  | {
      kind: 'train';
      id: string;
      code: string;
      depart: string;
      arrive: string;
      arrivalDayOffset: number;
      durationMinutes: number;
      minPrice: number;
      isCustom?: boolean;
      customTripId?: string;
      customNote?: string;
      train: RichTrainItem;
    }
  | {
      kind: 'flight';
      id: string;
      code: string;
      depart: string;
      arrive: string;
      arrivalDayOffset: number;
      durationMinutes: number;
      minPrice: number;
      isCustom?: boolean;
      customTripId?: string;
      customNote?: string;
      flight: RichFlightItem;
    };

interface ConflictMatch {
  id: string;
  title: string;
  startTime: string;
  endTime: string;
}

const HHMM_24H_REGEX = /^([01]\d|2[0-3]):[0-5]\d$/;

function formatLocalDateYmd(dt: Date): string {
  const y = dt.getFullYear();
  const m = String(dt.getMonth() + 1).padStart(2, '0');
  const d = String(dt.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function getLocalTodayStr(): string {
  return formatLocalDateYmd(new Date());
}

function parseLocalDateParts(dateStr: string): { y: number; m: number; d: number } | null {
  const match = dateStr.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!match) return null;
  const y = Number(match[1]);
  const m = Number(match[2]);
  const d = Number(match[3]);
  if (!Number.isInteger(y) || y < 1970 || y > 2100) return null;
  if (!Number.isInteger(m) || m < 1 || m > 12) return null;
  if (!Number.isInteger(d) || d < 1 || d > 31) return null;
  const dt = new Date(y, m - 1, d);
  if (dt.getFullYear() !== y || dt.getMonth() !== m - 1 || dt.getDate() !== d) return null;
  return { y, m, d };
}

function sanitizeValidYmdDate(raw: string, fallback?: string): string {
  if (raw && parseLocalDateParts(raw)) return raw;
  if (fallback && parseLocalDateParts(fallback)) return fallback;
  return getLocalTodayStr();
}

function addLocalDaysToDateStr(dateStr: string, daysDelta: number): string {
  const parts = parseLocalDateParts(dateStr);
  if (!parts) return getLocalTodayStr();
  const dt = new Date(parts.y, parts.m - 1, parts.d + daysDelta);
  return formatLocalDateYmd(dt);
}

function toLocalTimestampMs(dateStr: string, hhmm: string): number {
  const dm = parseLocalDateParts(dateStr);
  const tm = hhmm.match(/^([01]?\d|2[0-3]):([0-5]\d)$/);
  if (!dm || !tm) return 0;
  return new Date(dm.y, dm.m - 1, dm.d, Number(tm[1]), Number(tm[2]), 0, 0).getTime();
}

function addLocalMinutesWithDate(
  dateStr: string,
  hhmm: string,
  addMins: number
): { dateStr: string; hhmm: string } {
  const dm = parseLocalDateParts(dateStr);
  const tm = hhmm.match(/^([01]?\d|2[0-3]):([0-5]\d)$/);
  if (!dm || !tm) return { dateStr, hhmm };
  const dt = new Date(dm.y, dm.m - 1, dm.d, Number(tm[1]), Number(tm[2]) + addMins, 0, 0);
  return {
    dateStr: formatLocalDateYmd(dt),
    hhmm: `${String(dt.getHours()).padStart(2, '0')}:${String(dt.getMinutes()).padStart(2, '0')}`,
  };
}

function computeLocalCrossDayRecommendation(
  travelDateStr: string,
  departHHMM: string,
  offsetMinutes: number,
  lang: Language
): {
  dateStr: string;
  hhmm: string;
  isPrevDay: boolean;
  dayDelta: number;
  shortDateLabel: string;
  displayLabel: string;
} {
  const dm = parseLocalDateParts(travelDateStr);
  const tm = departHHMM.match(/^([01]?\d|2[0-3]):([0-5]\d)$/);
  if (!dm || !tm) {
    return {
      dateStr: travelDateStr,
      hhmm: departHHMM,
      isPrevDay: false,
      dayDelta: 0,
      shortDateLabel: travelDateStr.slice(5),
      displayLabel: departHHMM,
    };
  }

  const baseDt = new Date(dm.y, dm.m - 1, dm.d, Number(tm[1]), Number(tm[2]), 0, 0);
  const recDt = new Date(baseDt.getTime() - offsetMinutes * 60_000);
  const recDateStr = formatLocalDateYmd(recDt);
  const hhmm = `${String(recDt.getHours()).padStart(2, '0')}:${String(recDt.getMinutes()).padStart(2, '0')}`;

  const baseMid = new Date(dm.y, dm.m - 1, dm.d).getTime();
  const recMid = new Date(recDt.getFullYear(), recDt.getMonth(), recDt.getDate()).getTime();
  const dayDelta = Math.round((recMid - baseMid) / 86_400_000);
  const isPrevDay = dayDelta < 0;
  const shortDateLabel = recDateStr.slice(5);

  const isTw = lang === 'zh-TW';
  const isZh = isChineseLocale(lang);
  const displayLabel = isPrevDay
    ? isTw
      ? `前一日 ${shortDateLabel} ${hhmm}`
      : isZh
      ? `前一日 ${shortDateLabel} ${hhmm}`
      : `Prev day ${shortDateLabel} ${hhmm}`
    : hhmm;

  return {
    dateStr: recDateStr,
    hhmm,
    isPrevDay,
    dayDelta,
    shortDateLabel,
    displayLabel,
  };
}

function getLocalDepartureUrgency(
  travelDate: string,
  departHHMM: string,
  recDateStr: string,
  recHHMM: string,
  nowMs: number,
  lang: Language
): { tone: 'neutral' | 'amber' | 'urgent'; label: string } | null {
  if (travelDate !== getLocalTodayStr()) return null;
  const depMs = toLocalTimestampMs(travelDate, departHHMM);
  const recMs = toLocalTimestampMs(recDateStr, recHHMM);
  if (!depMs || !recMs) return null;

  const isTw = lang === 'zh-TW';
  const isZh = isChineseLocale(lang);

  if (nowMs > depMs) {
    return {
      tone: 'neutral',
      label: isTw ? '今日已發車' : isZh ? '今日已发车' : 'Departed',
    };
  }
  if (nowMs >= recMs) {
    return {
      tone: 'urgent',
      label: isTw ? '建議立即進站' : isZh ? '请立即进站' : 'Board Now',
    };
  }
  const diffMins = Math.ceil((recMs - nowMs) / 60_000);
  if (diffMins > 0 && diffMins <= 120) {
    const h = Math.floor(diffMins / 60);
    const m = diffMins % 60;
    const spanText = isTw
      ? h > 0
        ? `${h}時${m}分`
        : `${m}分`
      : isZh
      ? h > 0
        ? `${h}时${m}分`
        : `${m}分`
      : h > 0
      ? `${h}h${m}m`
      : `${m}m`;
    return {
      tone: 'amber',
      label: isTw
        ? `距進站 ${spanText}`
        : isZh
        ? `距进站 ${spanText}`
        : `In ${spanText}`,
    };
  }
  return null;
}

function findTimeConflictsForRange(
  events: CalendarEvent[],
  startDate: string,
  startTime: string,
  endDate: string,
  endTime: string,
  excludeIdPrefix: string
): ConflictMatch[] {
  const startMs = toLocalTimestampMs(startDate, startTime);
  let endMs = toLocalTimestampMs(endDate, endTime);
  if (!startMs || !endMs) return [];
  if (endMs <= startMs) endMs += 86_400_000;

  const hits: ConflictMatch[] = [];
  for (const evt of events) {
    if (evt.isAllDay || evt.isDeleted || evt.isInTrash) continue;
    if (excludeIdPrefix && evt.id.startsWith(excludeIdPrefix)) continue;
    const evtStartDate = evt.startDate;
    const evtEndDate = evt.endDate || evt.startDate;
    if (evtEndDate < startDate || evtStartDate > endDate) continue;
    const sTime = evt.startTime || '00:00';
    const eTime = evt.endTime || sTime;
    const eStartMs = toLocalTimestampMs(evtStartDate, sTime);
    let eEndMs = toLocalTimestampMs(evtEndDate, eTime);
    if (!eStartMs) continue;
    if (eEndMs <= eStartMs) eEndMs += 30 * 60_000;
    if (startMs < eEndMs && endMs > eStartMs) {
      hits.push({
        id: evt.id,
        title: evt.title,
        startTime: sTime,
        endTime: eTime,
      });
    }
  }
  return hits.slice(0, 2);
}

function splitSmartTokens(raw: string): string[] {
  return raw
    .trim()
    .split(/[\s,，→\->/|]+/)
    .map((t) => normalizeSearchText(t))
    .filter(Boolean);
}

function looksLikeScheduleCode(raw: string): boolean {
  const clean = raw.trim().toUpperCase();
  return /^[GDCZTKYL]\d{1,4}$/.test(clean) || /^[A-Z0-9]{2}\d{3,4}$/.test(clean);
}

function makeRoutePairId(origin: string, dest: string): string {
  return `${normalizeSearchText(origin)}->${normalizeSearchText(dest)}`;
}

function formatDurationMinutes(mins: number, lang: Language): string {
  const isTw = lang === 'zh-TW';
  const isZh = isChineseLocale(lang);
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  if (!isZh) return h > 0 ? `${h}h${String(m).padStart(2, '0')}m` : `${m}m`;
  if (h === 0) return `${m}分`;
  return `${h}${isTw ? '時' : '时'}${m}分`;
}

export const TravelPanel: React.FC<TravelPanelProps> = ({
  settings,
  todayStr,
  events,
  onUpdateEvent,
  showToast,
  onClose,
}) => {
  const lang = settings.language;
  const isTw = lang === 'zh-TW';
  const isZh = isChineseLocale(lang);
  const travelPro = useMemo(() => getTravelProLabels(lang), [lang]);
  const safeLocalToday = useMemo(() => sanitizeValidYmdDate(todayStr, getLocalTodayStr()), [todayStr]);

  // Top Dual-Tab State
  const [topTab, setTopTab] = useState<TravelTopTab>('intercity');
  const [categoryFilter, setCategoryFilter] = useState<TravelCategoryFilter>('all');
  const [sortOption, setSortOption] = useState<TravelSortOption>('default');
  const [showFavsOnly, setShowFavsOnly] = useState(false);

  // Unified Origin / Destination + YYYY-MM-DD Date
  const [originInput, setOriginInput] = useState('');
  const [destInput, setDestInput] = useState('');
  const [debouncedOrigin, setDebouncedOrigin] = useState('');
  const [debouncedDest, setDebouncedDest] = useState('');
  const [travelDate, setTravelDate] = useState(() => sanitizeValidYmdDate(todayStr, getLocalTodayStr()));
  const [focusedEndpoint, setFocusedEndpoint] = useState<'origin' | 'dest' | null>(null);
  const [isSwapRotated, setIsSwapRotated] = useState(false);

  const originInputRef = useRef<HTMLInputElement | null>(null);
  const destInputRef = useRef<HTMLInputElement | null>(null);
  const rightListScrollRef = useRef<HTMLDivElement | null>(null);

  // Hub Transit Tab Filters
  const [transitQuery, setTransitQuery] = useState('');
  const [transitRegionFilter, setTransitRegionFilter] = useState<'all' | TransitRegionTag>('all');

  // Card-Isolated State (`routeId::date`)
  const [expandedKeys, setExpandedKeys] = useState<Record<string, boolean>>({});
  const [lastExpandedKey, setLastExpandedKey] = useState<string | null>(null);
  const cardRefsMap = useRef<Record<string, HTMLDivElement | null>>({});
  const [includeTransferMap, setIncludeTransferMap] = useState<Record<string, boolean>>({});
  const [addedSessionMap, setAddedSessionMap] = useState<Record<string, boolean>>({});
  const [transferDirtyMap, setTransferDirtyMap] = useState<Record<string, boolean>>({});
  const addingLockRef = useRef<Record<string, boolean>>({});

  // Persisted Travel Vault State (openAppDB + app-data-restored hot sync)
  const [favIds, setFavIds] = useState<string[]>(() =>
    readStorageJson<string[]>(
      'tools_travel_favs_v1',
      (v): v is string[] => Array.isArray(v) && v.every((item) => typeof item === 'string')
    ) ?? []
  );
  const [savedRoutes, setSavedRoutes] = useState<TravelSavedRouteRecord[]>([]);
  const [customTrips, setCustomTrips] = useState<TravelCustomTripRecord[]>([]);
  const [recentRoutes, setRecentRoutes] = useState<TravelRecentRouteRecord[]>([]);
  const vaultHydratedRef = useRef(false);
  const vaultSnapshotRef = useRef({
    savedRoutes: [] as TravelSavedRouteRecord[],
    customTrips: [] as TravelCustomTripRecord[],
    recentRoutes: [] as TravelRecentRouteRecord[],
    favCodes: favIds,
  });
  vaultSnapshotRef.current = {
    savedRoutes,
    customTrips,
    recentRoutes,
    favCodes: favIds,
  };

  // Live minute ticker for today's departure urgency micro-badges
  const [nowMs, setNowMs] = useState<number>(() => Date.now());
  useEffect(() => {
    const id = window.setInterval(() => setNowMs(Date.now()), 30_000);
    return () => window.clearInterval(id);
  }, []);

  // Portal dark-mode observer (watches html & body synchronously + MutationObserver)
  const [portalDarkClass, setPortalDarkClass] = useState<boolean>(() => {
    if (typeof document === 'undefined') return false;
    return (
      document.documentElement.classList.contains('dark') ||
      document.documentElement.classList.contains('amoled-mode') ||
      document.body.classList.contains('dark')
    );
  });

  useEffect(() => {
    if (typeof document === 'undefined') return;
    const checkDark = () => {
      const dark =
        document.documentElement.classList.contains('dark') ||
        document.documentElement.classList.contains('amoled-mode') ||
        document.body.classList.contains('dark');
      setPortalDarkClass(dark);
    };
    checkDark();
    const obs = new MutationObserver(checkDark);
    obs.observe(document.documentElement, { attributes: true, attributeFilter: ['class'] });
    obs.observe(document.body, { attributes: true, attributeFilter: ['class'] });
    return () => obs.disconnect();
  }, []);

  // Hydrate & migrate Travel Vault from openAppDB() and listen for global restore
  const hydrateTravelVault = useCallback(async () => {
    const idbVault = await loadTravelUserVaultIdb();
    if (idbVault) {
      setSavedRoutes(idbVault.savedRoutes);
      setCustomTrips(idbVault.customTrips);
      setRecentRoutes(idbVault.recentRoutes);
      const nextFavs =
        idbVault.favCodes.length > 0 || vaultSnapshotRef.current.favCodes.length === 0
          ? idbVault.favCodes
          : vaultSnapshotRef.current.favCodes;
      setFavIds(nextFavs);
      writeStorageJson('tools_travel_favs_v1', nextFavs);
      vaultSnapshotRef.current = {
        savedRoutes: idbVault.savedRoutes,
        customTrips: idbVault.customTrips,
        recentRoutes: idbVault.recentRoutes,
        favCodes: nextFavs,
      };
      vaultHydratedRef.current = true;
      return;
    }

    const legacyFavs =
      readStorageJson<string[]>(
        'tools_travel_favs_v1',
        (v): v is string[] => Array.isArray(v) && v.every((item) => typeof item === 'string')
      ) ?? [];
    setFavIds(legacyFavs);
    vaultSnapshotRef.current = {
      savedRoutes: [],
      customTrips: [],
      recentRoutes: [],
      favCodes: legacyFavs,
    };
    await saveTravelUserVaultIdb(vaultSnapshotRef.current);
    vaultHydratedRef.current = true;
  }, []);

  useEffect(() => {
    void hydrateTravelVault();
    const onRestored = () => {
      void hydrateTravelVault();
    };
    window.addEventListener('app-data-restored', onRestored);
    return () => window.removeEventListener('app-data-restored', onRestored);
  }, [hydrateTravelVault]);

  const persistVault = useCallback(
    (next: {
      savedRoutes?: TravelSavedRouteRecord[];
      customTrips?: TravelCustomTripRecord[];
      recentRoutes?: TravelRecentRouteRecord[];
      favCodes?: string[];
    }) => {
      const curr = vaultSnapshotRef.current;
      const mergedPayload = {
        savedRoutes: next.savedRoutes ?? curr.savedRoutes,
        customTrips: next.customTrips ?? curr.customTrips,
        recentRoutes: next.recentRoutes ?? curr.recentRoutes,
        favCodes: next.favCodes ?? curr.favCodes,
      };
      vaultSnapshotRef.current = mergedPayload;
      writeStorageJson('tools_travel_favs_v1', mergedPayload.favCodes);
      void saveTravelUserVaultIdb(mergedPayload);
    },
    []
  );

  // Reset right list scrollTop = 0 when switching between 城际班次 and 枢纽接驳
  useEffect(() => {
    if (rightListScrollRef.current) {
      rightListScrollRef.current.scrollTop = 0;
    }
  }, [topTab]);

  // Scroll newly expanded card into view smoothly via requestAnimationFrame
  useEffect(() => {
    if (!lastExpandedKey) return;
    const targetEl = cardRefsMap.current[lastExpandedKey];
    if (!targetEl) return;
    const rafId = window.requestAnimationFrame(() => {
      try {
        targetEl.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
      } catch {}
    });
    return () => window.cancelAnimationFrame(rafId);
  }, [lastExpandedKey]);

  // Live Sync & Route Cache State
  const [clockSync, setClockSync] = useState<LiveTravelSyncSnapshot>(() => loadCachedTravelSync());
  const [isQuerySyncing, setIsQuerySyncing] = useState(false);
  const [liveTrains, setLiveTrains] = useState<RichTrainItem[] | null>(null);
  const [liveFlights, setLiveFlights] = useState<RichFlightItem[] | null>(null);
  const [liveRouteSource, setLiveRouteSource] = useState<'none' | 'live' | 'cache'>('none');
  const [liveUpdatedHHMM, setLiveUpdatedHHMM] = useState<string>('');
  const requestSeqRef = useRef(0);

  // Portal Modals State
  const [isCustomModalOpen, setIsCustomModalOpen] = useState(false);
  const [isSavedRoutesModalOpen, setIsSavedRoutesModalOpen] = useState(false);
  const [smsRawText, setSmsRawText] = useState('');
  const [customMode, setCustomMode] = useState<'train' | 'flight'>('train');
  const [customCode, setCustomCode] = useState('');
  const [customDate, setCustomDate] = useState(() => sanitizeValidYmdDate(todayStr, getLocalTodayStr()));
  const [customFrom, setCustomFrom] = useState('');
  const [customTo, setCustomTo] = useState('');
  const [customDepart, setCustomDepart] = useState('09:00');
  const [customArrive, setCustomArrive] = useState('12:30');
  const [customNote, setCustomNote] = useState('');
  const [customIsIntl, setCustomIsIntl] = useState(false);

  const isAnyModalOpen = isCustomModalOpen || isSavedRoutesModalOpen;

  // Safe background scroll lock when Portal modal is open
  useEffect(() => {
    if (!isAnyModalOpen || typeof document === 'undefined') return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prevOverflow;
    };
  }, [isAnyModalOpen]);

  // Register system hardware back for Portal Modals
  useSystemBackLayer(
    isCustomModalOpen,
    () => setIsCustomModalOpen(false),
    BACK_PRIORITY.MODAL + 2,
    'travel-custom-sms-modal'
  );
  useSystemBackLayer(
    isSavedRoutesModalOpen,
    () => setIsSavedRoutesModalOpen(false),
    BACK_PRIORITY.MODAL + 1,
    'travel-saved-routes-modal'
  );

  // Sync network clock once on mount
  useEffect(() => {
    let cancelled = false;
    fetchLiveTravelSync(false).then((snap) => {
      if (!cancelled) setClockSync(snap);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  // 420ms Debounce on Origin & Destination inputs
  useEffect(() => {
    const timer = globalThis.setTimeout(() => {
      setDebouncedOrigin(originInput.trim());
      setDebouncedDest(destInput.trim());
    }, 420);
    return () => globalThis.clearTimeout(timer);
  }, [originInput, destInput]);

  // Record recent distinct route pair after user settles query
  useEffect(() => {
    if (!vaultHydratedRef.current) return;
    if (!debouncedOrigin || !debouncedDest) return;
    if (normalizeSearchText(debouncedOrigin) === normalizeSearchText(debouncedDest)) return;
    const oHub = resolveDualCodeHub(debouncedOrigin);
    const dHub = resolveDualCodeHub(debouncedDest);
    if (!oHub.railHub && !oHub.airportHub && !dHub.railHub && !dHub.airportHub) return;
    const id = makeRoutePairId(debouncedOrigin, debouncedDest);
    const prev = vaultSnapshotRef.current.recentRoutes;
    const next: TravelRecentRouteRecord[] = (
      [
        {
          recordType: 'travel_recent_route' as const,
          id,
          origin: debouncedOrigin,
          dest: debouncedDest,
          usedAt: Date.now(),
        },
        ...prev.filter((r) => r.id !== id),
      ] satisfies TravelRecentRouteRecord[]
    ).slice(0, 6);
    setRecentRoutes(next);
    persistVault({ recentRoutes: next });
  }, [debouncedOrigin, debouncedDest, persistVault]);

  // Evaluate 12306 Presale & Beijing Time Maintenance Window
  const bookingWindow = useMemo(
    () => evaluate12306BookingWindow(travelDate, clockSync.clockOffsetMs, lang),
    [travelDate, clockSync.clockOffsetMs, lang]
  );

  const originHubRes = useMemo(() => resolveDualCodeHub(debouncedOrigin), [debouncedOrigin]);
  const destHubRes = useMemo(() => resolveDualCodeHub(debouncedDest), [debouncedDest]);

  const executeLiveRouteSync = useCallback(
    async (forceClockRefresh = false) => {
      const seq = ++requestSeqRef.current;

      if (forceClockRefresh) {
        fetchLiveTravelSync(true).then((snap) => {
          if (requestSeqRef.current === seq) setClockSync(snap);
        });
      }

      const fromRes = resolveDualCodeHub(debouncedOrigin);
      const toRes = resolveDualCodeHub(debouncedDest);

      const railFrom = fromRes.railCode;
      const railTo = toRes.railCode;
      const airFrom = fromRes.iataCode;
      const airTo = toRes.iataCode;

      if (!railFrom && !railTo && !airFrom && !airTo) {
        setLiveTrains(null);
        setLiveFlights(null);
        setLiveRouteSource('none');
        setIsQuerySyncing(false);
        return;
      }

      const routeKey = `${railFrom || airFrom || debouncedOrigin}->${railTo || airTo || debouncedDest}:${travelDate}`;

      const cached = await loadTravelRouteCacheIdb(routeKey);
      const cachedPayload = (cached?.payload || {}) as {
        trains?: RichTrainItem[];
        flights?: RichFlightItem[];
      };
      if (requestSeqRef.current !== seq) return;
      if (cached && (Array.isArray(cachedPayload.trains) || Array.isArray(cachedPayload.flights))) {
        if (Array.isArray(cachedPayload.trains) && cachedPayload.trains.length > 0) {
          setLiveTrains(cachedPayload.trains);
        }
        if (Array.isArray(cachedPayload.flights) && cachedPayload.flights.length > 0) {
          setLiveFlights(cachedPayload.flights);
        }
        setLiveRouteSource('cache');
        const dt = new Date(cached.updatedAt);
        setLiveUpdatedHHMM(
          `${String(dt.getHours()).padStart(2, '0')}:${String(dt.getMinutes()).padStart(2, '0')}`
        );
      } else {
        setLiveTrains(null);
        setLiveFlights(null);
        setLiveRouteSource('none');
      }

      const win = evaluate12306BookingWindow(travelDate, clockSync.clockOffsetMs, lang);
      if (win.beyondPresale || win.isMaintenance || win.isPastDate) {
        setIsQuerySyncing(false);
        return;
      }

      if (!railFrom || !railTo) {
        setIsQuerySyncing(false);
        return;
      }

      setIsQuerySyncing(true);
      try {
        const [railRes, flightRes] = await Promise.all([
          railFrom && railTo && railFrom !== railTo
            ? fetchLive12306ForRoute({
                fromCode: railFrom,
                toCode: railTo,
                travelDate,
                lang,
              })
            : Promise.resolve({ ok: false, trains: [] as RichTrainItem[], source: 'offline' as const }),
          airFrom && airTo && airFrom !== airTo
            ? fetchLiveFlightsForRoute({
                fromIata: airFrom,
                toIata: airTo,
                travelDate,
                lang,
              })
            : Promise.resolve({ ok: false, flights: [] as RichFlightItem[], source: 'offline' as const }),
        ]);

        if (requestSeqRef.current !== seq) return;

        let gotLive = false;
        if (railRes.ok && railRes.trains.length > 0) {
          setLiveTrains(railRes.trains);
          gotLive = true;
        }
        if (flightRes.ok && flightRes.flights.length > 0) {
          setLiveFlights(flightRes.flights);
          gotLive = true;
        }

        if (gotLive) {
          const now = new Date();
          setLiveUpdatedHHMM(
            `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`
          );
          setLiveRouteSource('live');
          await saveTravelRouteCacheIdb(routeKey, {
            trains: railRes.ok ? railRes.trains : cachedPayload.trains || [],
            flights: flightRes.ok ? flightRes.flights : cachedPayload.flights || [],
          });
        }
      } finally {
        if (requestSeqRef.current === seq) {
          setIsQuerySyncing(false);
        }
      }
    },
    [debouncedOrigin, debouncedDest, travelDate, clockSync.clockOffsetMs, lang]
  );

  useEffect(() => {
    if (topTab !== 'intercity') return;
    void executeLiveRouteSync(false);
  }, [topTab, executeLiveRouteSync]);

  // Built-in rich static datasets
  const staticTrains = useMemo(() => getRichTrainList(lang), [lang]);
  const staticFlights = useMemo(() => getRichFlightList(lang), [lang]);
  const hubRoutes = useMemo(() => getTransitTransfers(lang), [lang]);

  // High-frequency hub city quick chips (focused state)
  const quickHubCities = useMemo(
    () =>
      isZh
        ? ['北京', '上海', '广州', '深圳', '成都', '杭州', '香港']
        : ['Beijing', 'Shanghai', 'Guangzhou', 'Shenzhen', 'Chengdu', 'Hangzhou', 'Hong Kong'],
    [isZh]
  );

  // Popular corridors (Row 2: includes 全部线路 + corridors)
  const corridorChips = useMemo(
    () => [
      {
        id: 'all-routes',
        label: isTw ? '全部線路' : isZh ? '全部线路' : 'All Routes',
        origin: '',
        dest: '',
      },
      {
        id: 'bj-sh',
        label: isTw ? '京滬快線' : isZh ? '京沪快线' : 'BJ ⇄ SH',
        origin: isZh ? '北京' : 'Beijing',
        dest: isZh ? '上海' : 'Shanghai',
      },
      {
        id: 'bj-gz',
        label: isTw ? '京廣深' : isZh ? '京广深' : 'BJ ⇄ GZ',
        origin: isZh ? '北京' : 'Beijing',
        dest: isZh ? '广州' : 'Guangzhou',
      },
      {
        id: 'sh-cd',
        label: isTw ? '滬蓉/成渝' : isZh ? '沪蓉/成渝' : 'SH ⇄ CD',
        origin: isZh ? '上海' : 'Shanghai',
        dest: isZh ? '成都' : 'Chengdu',
      },
      {
        id: 'hk-intl',
        label: isTw ? '港澳台/國際' : isZh ? '港澳台/国际' : 'HK & Intl',
        origin: isZh ? '北京' : 'Beijing',
        dest: isZh ? '香港' : 'Hong Kong',
      },
    ],
    [isTw, isZh]
  );

  // Real-time match state of current origin -> dest route star
  const activeRoutePairId = useMemo(() => {
    const o = originInput.trim();
    const d = destInput.trim();
    if (!o || !d) return null;
    return makeRoutePairId(o, d);
  }, [originInput, destInput]);

  const isCurrentRouteSaved = useMemo(() => {
    if (!activeRoutePairId) return false;
    return savedRoutes.some((r) => r.id === activeRoutePairId);
  }, [activeRoutePairId, savedRoutes]);

  // Build unified filtered + merged intercity items (Trains + Flights + Saved Custom Trips)
  const unifiedItems = useMemo<UnifiedIntercityItem[]>(() => {
    const oTokens = splitSmartTokens(debouncedOrigin);
    const dTokens = splitSmartTokens(debouncedDest);
    const oCityAliases = originHubRes.cityAliases;
    const dCityAliases = destHubRes.cityAliases;

    const matchesEndpoint = (
      name: string,
      keys: string[],
      tokens: string[],
      resolvedAliases: string[],
      extraFields: string[] = []
    ): boolean => {
      if (tokens.length === 0) return true;
      const normalizedKeys = [
        normalizeSearchText(name),
        ...keys.map(normalizeSearchText),
        ...extraFields.filter(Boolean).map(normalizeSearchText),
      ];
      return tokens.every((tok) => {
        if (normalizedKeys.some((f) => f.includes(tok))) return true;
        if (resolvedAliases.length > 0) {
          return normalizedKeys.some((f) =>
            resolvedAliases.some((al) => al.length >= 2 && (f.includes(al) || al.includes(f)))
          );
        }
        return false;
      });
    };

    const isOriginCodeOnly = oTokens.length === 1 && looksLikeScheduleCode(debouncedOrigin);
    const isDestCodeOnly = dTokens.length === 1 && looksLikeScheduleCode(debouncedDest);

    // --- 1) Collect Trains ---
    let candidateTrains: RichTrainItem[] = [];
    if (categoryFilter === 'all' || categoryFilter === 'train') {
      const staticMatchedTrains = staticTrains.filter((tr) => {
        if (showFavsOnly && !favIds.includes(tr.trainNo)) return false;
        const stopFields = tr.stops.map((s) => s.station);
        const sharedFields = [tr.trainNo, tr.trainTag, tr.fromCode || '', tr.toCode || '', ...stopFields];
        const matchO = matchesEndpoint(tr.from, tr.fromKeys, oTokens, oCityAliases, sharedFields);
        const matchD = matchesEndpoint(tr.to, tr.toKeys, dTokens, dCityAliases, sharedFields);
        if (!matchO || !matchD) return false;
        if (oTokens.length === 1 && dTokens.length === 1) {
          const oi = tr.stops.findIndex((s) =>
            normalizeSearchText(s.station).includes(oTokens[0])
          );
          const di = tr.stops.findIndex((s) =>
            normalizeSearchText(s.station).includes(dTokens[0])
          );
          if (oi !== -1 && di !== -1 && oi >= di) return false;
        }
        return true;
      });

      const merged = new Map<string, RichTrainItem>();
      if (liveTrains && liveTrains.length > 0 && !showFavsOnly) {
        liveTrains.forEach((tr) => merged.set(tr.trainNo, tr));
      }
      staticMatchedTrains.forEach((tr) => {
        const existing = merged.get(tr.trainNo);
        if (existing) {
          merged.set(tr.trainNo, {
            ...tr,
            seats: existing.seats,
            isLive: true,
            from: existing.from || tr.from,
            to: existing.to || tr.to,
            depart: existing.depart || tr.depart,
            arrive: existing.arrive || tr.arrive,
          });
        } else {
          merged.set(tr.trainNo, tr);
        }
      });

      const canSynthRail =
        !showFavsOnly &&
        merged.size < 2 &&
        (debouncedOrigin || debouncedDest) &&
        !isOriginCodeOnly &&
        !isDestCodeOnly &&
        (Boolean(originHubRes.railHub) || Boolean(destHubRes.railHub));
      if (canSynthRail) {
        const effO =
          debouncedOrigin ||
          (destHubRes.railHub && destHubRes.railHub.code !== 'BJP' ? '北京南' : '上海虹桥');
        const effD =
          debouncedDest ||
          (originHubRes.railHub && originHubRes.railHub.code !== 'BJP'
            ? originHubRes.railHub.region === 'international'
              ? '昆明南'
              : '北京南'
            : '上海虹桥');
        queryDynamic12306Trains(effO, effD, lang).forEach((dyn) => {
          if (!merged.has(dyn.trainNo)) merged.set(dyn.trainNo, dyn);
        });
      }
      candidateTrains = Array.from(merged.values());
    }

    // --- 2) Collect Flights ---
    let candidateFlights: RichFlightItem[] = [];
    if (categoryFilter === 'all' || categoryFilter === 'flight') {
      const staticMatchedFlights = staticFlights.filter((fl) => {
        if (showFavsOnly && !favIds.includes(fl.flightNo)) return false;
        const sharedFields = [fl.flightNo, fl.airline, fl.aircraft, fl.fromCode || '', fl.toCode || ''];
        const matchO = matchesEndpoint(fl.from, fl.fromKeys, oTokens, oCityAliases, sharedFields);
        const matchD = matchesEndpoint(fl.to, fl.toKeys, dTokens, dCityAliases, sharedFields);
        return matchO && matchD;
      });

      const merged = new Map<string, RichFlightItem>();
      if (liveFlights && liveFlights.length > 0 && !showFavsOnly) {
        liveFlights.forEach((fl) => merged.set(fl.flightNo, fl));
      }
      staticMatchedFlights.forEach((fl) => {
        if (!merged.has(fl.flightNo)) merged.set(fl.flightNo, fl);
      });

      const canSynthFlight =
        !showFavsOnly &&
        merged.size < 2 &&
        (debouncedOrigin || debouncedDest) &&
        !isOriginCodeOnly &&
        !isDestCodeOnly &&
        (Boolean(originHubRes.airportHub) || Boolean(destHubRes.airportHub));
      if (canSynthFlight) {
        const effO =
          debouncedOrigin ||
          (destHubRes.airportHub && destHubRes.airportHub.code !== 'PEK' ? 'PEK' : 'PVG');
        const effD =
          debouncedDest ||
          (originHubRes.airportHub && originHubRes.airportHub.code !== 'PEK' ? 'PEK' : 'HKG');
        queryDynamicGlobalFlights(effO, effD, lang).forEach((dyn) => {
          if (!merged.has(dyn.flightNo)) merged.set(dyn.flightNo, dyn);
        });
      }
      candidateFlights = Array.from(merged.values());
    }

    // --- 3) Collect User Custom Trips (persisted in openAppDB) ---
    const customItems: UnifiedIntercityItem[] = [];
    customTrips.forEach((ct) => {
      if (categoryFilter !== 'all' && ct.mode !== categoryFilter) return;
      if (ct.date && ct.date !== travelDate) return;
      const codeUpper = (ct.code || (ct.mode === 'flight' ? 'CUSTOM' : '自填')).toUpperCase();
      if (showFavsOnly && !favIds.includes(codeUpper) && !favIds.includes(ct.id)) return;
      const fRes = resolveDualCodeHub(ct.from);
      const tRes = resolveDualCodeHub(ct.to);
      const shared = [ct.code, ct.note];
      const matchO = matchesEndpoint(ct.from, fRes.cityAliases, oTokens, oCityAliases, shared);
      const matchD = matchesEndpoint(ct.to, tRes.cityAliases, dTokens, dCityAliases, shared);
      if (!matchO || !matchD) return;

      const depMin =
        Number(ct.depart.slice(0, 2)) * 60 + Number(ct.depart.slice(3, 5));
      const arrMin =
        Number(ct.arrive.slice(0, 2)) * 60 + Number(ct.arrive.slice(3, 5));
      const offset = ct.arrivalDayOffset || (arrMin < depMin ? 1 : 0);
      const durMins = Math.max(15, arrMin + offset * 1440 - depMin);
      const durText = formatDurationMinutes(durMins, lang);

      if (ct.mode === 'flight') {
        const flightObj: RichFlightItem = {
          flightNo: codeUpper,
          airline: isTw ? '自填行程' : isZh ? '自填行程' : 'Custom Flight',
          aircraft: ct.note || (isZh ? '用户自填航班' : 'Custom'),
          cabinNote: ct.note || '',
          from: ct.from,
          to: ct.to,
          fromCode: fRes.iataCode || undefined,
          toCode: tRes.iataCode || undefined,
          fromKeys: fRes.cityAliases,
          toKeys: tRes.cityAliases,
          depart: ct.depart,
          arrive: ct.arrive,
          arrivalDayOffset: offset,
          duration: durText,
          durationMinutes: durMins,
          punctuality: '',
          minPrice: 0,
          isInternational: ct.isIntl,
          meal: isZh ? '以出票为准' : 'Per ticket',
          baggage: isZh ? '以出票为准' : 'Per ticket',
          checkinGateOffsetMin: ct.isIntl ? 120 : 60,
          seats: [{ name: isZh ? '自填' : 'Custom', price: isZh ? '已录入' : 'Saved', numericPrice: 0, left: isZh ? '自填' : 'Custom' }],
        };
        customItems.push({
          kind: 'flight',
          id: `custom-${ct.id}`,
          code: codeUpper,
          depart: ct.depart,
          arrive: ct.arrive,
          arrivalDayOffset: offset,
          durationMinutes: durMins,
          minPrice: 0,
          isCustom: true,
          customTripId: ct.id,
          customNote: ct.note,
          flight: flightObj,
        });
      } else {
        const trainObj: RichTrainItem = {
          trainNo: codeUpper,
          trainTag: ct.note || (isTw ? '自填車次' : isZh ? '自填车次' : 'Custom Rail'),
          from: ct.from,
          to: ct.to,
          fromCode: fRes.railCode || undefined,
          toCode: tRes.railCode || undefined,
          fromKeys: fRes.cityAliases,
          toKeys: tRes.cityAliases,
          depart: ct.depart,
          arrive: ct.arrive,
          arrivalDayOffset: offset,
          duration: durText,
          durationMinutes: durMins,
          punctuality: '',
          minPrice: 0,
          amenities: ct.note ? [ct.note] : [],
          stops: [
            { station: ct.from, arrive: '--', depart: ct.depart, stay: isZh ? '出发' : 'Depart' },
            { station: ct.to, arrive: ct.arrive, depart: '--', stay: isZh ? '到达' : 'Arrive' },
          ],
          seats: [{ name: isZh ? '自填' : 'Custom', price: isZh ? '已录入' : 'Saved', numericPrice: 0, left: isZh ? '自填' : 'Custom' }],
        };
        customItems.push({
          kind: 'train',
          id: `custom-${ct.id}`,
          code: codeUpper,
          depart: ct.depart,
          arrive: ct.arrive,
          arrivalDayOffset: offset,
          durationMinutes: durMins,
          minPrice: 0,
          isCustom: true,
          customTripId: ct.id,
          customNote: ct.note,
          train: trainObj,
        });
      }
    });

    // --- 4) Combine Unified Cards ---
    const allItems: UnifiedIntercityItem[] = [
      ...customItems,
      ...candidateTrains.map((tr) => ({
        kind: 'train' as const,
        id: `train-${tr.trainNo}`,
        code: tr.trainNo,
        depart: tr.depart,
        arrive: tr.arrive,
        arrivalDayOffset:
          typeof tr.arrivalDayOffset === 'number'
            ? tr.arrivalDayOffset
            : computeArrivalDayOffset(tr.depart, tr.arrive, tr.durationMinutes),
        durationMinutes: tr.durationMinutes,
        minPrice: tr.minPrice,
        train: tr,
      })),
      ...candidateFlights.map((fl) => ({
        kind: 'flight' as const,
        id: `flight-${fl.flightNo}`,
        code: fl.flightNo,
        depart: fl.depart,
        arrive: fl.arrive,
        arrivalDayOffset:
          typeof fl.arrivalDayOffset === 'number'
            ? fl.arrivalDayOffset
            : computeArrivalDayOffset(fl.depart, fl.arrive, fl.durationMinutes),
        durationMinutes: fl.durationMinutes,
        minPrice: fl.minPrice,
        flight: fl,
      })),
    ];

    if (sortOption === 'earliest') {
      return allItems.sort((a, b) => a.depart.localeCompare(b.depart));
    }
    if (sortOption === 'fastest') {
      return allItems.sort((a, b) => a.durationMinutes - b.durationMinutes);
    }
    if (sortOption === 'cheapest') {
      return allItems.sort((a, b) => {
        if (a.isCustom && !b.isCustom) return -1;
        if (!a.isCustom && b.isCustom) return 1;
        return a.minPrice - b.minPrice;
      });
    }
    return allItems.sort((a, b) => {
      if (a.isCustom && !b.isCustom) return -1;
      if (!a.isCustom && b.isCustom) return 1;
      return a.depart.localeCompare(b.depart);
    });
  }, [
    categoryFilter,
    debouncedOrigin,
    debouncedDest,
    originHubRes,
    destHubRes,
    staticTrains,
    staticFlights,
    liveTrains,
    liveFlights,
    customTrips,
    travelDate,
    showFavsOnly,
    favIds,
    sortOption,
    lang,
    isTw,
    isZh,
  ]);

  // Filtered Hub Transfers for Tab 2 (`枢纽接驳`)
  const filteredTransitList = useMemo(() => {
    const tokens = splitSmartTokens(transitQuery);
    return hubRoutes.filter((item) => {
      if (showFavsOnly && !favIds.includes(item.id)) return false;
      if (transitRegionFilter !== 'all' && item.regionTag !== transitRegionFilter) return false;
      if (tokens.length === 0) return true;
      const pool = [
        normalizeSearchText(item.city),
        normalizeSearchText(item.hubPair),
        normalizeSearchText(item.modeLabel),
        normalizeSearchText(item.notes),
        normalizeSearchText(item.airportCode || ''),
        normalizeSearchText(item.railHub || ''),
        ...item.cityKeys.map(normalizeSearchText),
      ];
      return tokens.every((tok) => pool.some((f) => f.includes(tok)));
    });
  }, [hubRoutes, transitQuery, transitRegionFilter, showFavsOnly, favIds]);

  const blurActiveKeyboard = () => {
    try {
      if (document.activeElement instanceof HTMLElement) {
        document.activeElement.blur();
      }
    } catch {}
  };

  const toggleFavoriteCode = (codeOrId: string) => {
    const prev = vaultSnapshotRef.current.favCodes;
    const next = prev.includes(codeOrId)
      ? prev.filter((item) => item !== codeOrId)
      : [...prev, codeOrId];
    setFavIds(next);
    persistVault({ favCodes: next });
    showToast(travelPro.routeFavoritedToast);
  };

  const toggleCurrentRouteSave = () => {
    const o = originInput.trim();
    const d = destInput.trim();
    if (!o || !d) {
      blurActiveKeyboard();
      setIsCustomModalOpen(false);
      setIsSavedRoutesModalOpen(true);
      return;
    }
    const id = makeRoutePairId(o, d);
    const exists = savedRoutes.some((r) => r.id === id);
    const now = Date.now();
    const next: TravelSavedRouteRecord[] = exists
      ? savedRoutes.filter((r) => r.id !== id)
      : [
          {
            recordType: 'travel_saved_route',
            id,
            origin: o,
            dest: d,
            createdAt: now,
            updatedAt: now,
          },
          ...savedRoutes,
        ];
    setSavedRoutes(next);
    persistVault({ savedRoutes: next });
    showToast(
      exists
        ? isTw
          ? `已取消收藏路線「${o} → ${d}」`
          : isZh
          ? `已取消收藏路线「${o} → ${d}」`
          : `Removed route "${o} → ${d}"`
        : isTw
        ? `已收藏路線「${o} → ${d}」`
        : isZh
        ? `已收藏路线「${o} → ${d}」`
        : `Saved route "${o} → ${d}"`
    );
  };

  const handleRemoveSavedRoute = (id: string) => {
    const next = savedRoutes.filter((r) => r.id !== id);
    setSavedRoutes(next);
    persistVault({ savedRoutes: next });
  };

  const handleDeleteCustomTrip = (customTripId: string) => {
    const next = customTrips.filter((t) => t.id !== customTripId);
    setCustomTrips(next);
    persistVault({ customTrips: next });
    showToast(isZh ? '已删除该自填行程' : 'Custom trip deleted');
  };

  const handleSwapEndpoints = () => {
    const prevO = originInput;
    const prevD = destInput;
    setIsSwapRotated((r) => !r);
    setOriginInput(prevD);
    setDestInput(prevO);
    setDebouncedOrigin(prevD.trim());
    setDebouncedDest(prevO.trim());
  };

  const handleApplyRoutePair = (origin: string, dest: string) => {
    setOriginInput(origin);
    setDestInput(dest);
    setDebouncedOrigin(origin.trim());
    setDebouncedDest(dest.trim());
    setTopTab('intercity');
  };

  const handleQuickCityPick = (city: string) => {
    if (focusedEndpoint === 'dest') {
      setDestInput(city);
      setDebouncedDest(city);
      destInputRef.current?.blur();
    } else {
      setOriginInput(city);
      setDebouncedOrigin(city);
      originInputRef.current?.blur();
    }
    setFocusedEndpoint(null);
  };

  const handleKeyDownEnterBlur = (e: React.KeyboardEvent<HTMLInputElement>) => {
    const nativeEvt = e.nativeEvent as KeyboardEvent;
    if (e.key === 'Enter' && !nativeEvt.isComposing && e.keyCode !== 229) {
      e.currentTarget.blur();
      setFocusedEndpoint(null);
    }
  };

  const isEventAlreadyInCalendar = useCallback(
    (id: string) => events.some((e) => e.id === id && !e.isDeleted && !e.isInTrash),
    [events]
  );

  // Open Custom Trip Modal cleanly (blurs residual keyboard first & supports smart pre-fill)
  const openCustomTripModal = (options?: { prefillCurrent?: boolean }) => {
    blurActiveKeyboard();
    setIsSavedRoutesModalOpen(false);
    setCustomDate(travelDate);
    if (options?.prefillCurrent) {
      setCustomFrom(originInput.trim());
      setCustomTo(destInput.trim());
      if (categoryFilter === 'flight') setCustomMode('flight');
      else if (categoryFilter === 'train') setCustomMode('train');
    } else {
      if (originInput.trim() && !customFrom.trim()) setCustomFrom(originInput.trim());
      if (destInput.trim() && !customTo.trim()) setCustomTo(destInput.trim());
    }
    setIsCustomModalOpen(true);
  };

  const openSavedRoutesModal = () => {
    blurActiveKeyboard();
    setIsCustomModalOpen(false);
    setIsSavedRoutesModalOpen(true);
  };

  // Add Unified Intercity Trip (+ optional linked Hub Transfer) to openAppDB `events` + React state
  const handleAddIntercityToCalendar = async (
    item: UnifiedIntercityItem,
    linkedTransfer?: TransitTransferOption | null
  ) => {
    const cardKey = `${item.id}::${travelDate}`;
    if (addingLockRef.current[cardKey]) return;
    addingLockRef.current[cardKey] = true;

    try {
      const isFlight = item.kind === 'flight';
      const endDate =
        item.arrivalDayOffset > 0
          ? addLocalDaysToDateStr(travelDate, item.arrivalDayOffset)
          : travelDate;
      const baseEventId = `evt-travel-${item.kind}-${item.code.toLowerCase()}-${travelDate}-${item.depart.replace(':', '')}`;

      const fromName = isFlight ? item.flight.from : item.train.from;
      const toName = isFlight ? item.flight.to : item.train.to;
      const modeTag = isFlight
        ? isTw
          ? '[航班]'
          : isZh
          ? '[航班]'
          : '[Flight]'
        : isTw
        ? '[高鐵]'
        : isZh
        ? '[高铁]'
        : '[Rail]';
      const icon = isFlight ? '✈️' : '🚄';

      let recNote = '';
      if (isFlight) {
        const isIntl =
          item.flight.isInternational ||
          resolveDualCodeHub(fromName).isCrossBorderOrIntl ||
          resolveDualCodeHub(toName).isCrossBorderOrIntl;
        const offsetMin = isIntl ? 120 : 60;
        const rec = computeLocalCrossDayRecommendation(travelDate, item.depart, offsetMin, lang);
        recNote = `${travelPro.recommendCheckinAt}: ${rec.displayLabel} · ${item.flight.baggage} · ${item.flight.meal}`;
      } else {
        const rec = computeLocalCrossDayRecommendation(travelDate, item.depart, 25, lang);
        recNote = `${travelPro.recommendArriveAt}: ${rec.displayLabel} · ${item.train.trainTag}`;
      }

      const nowTs = Date.now();
      const tripEvent: CalendarEvent = {
        id: baseEventId,
        title: `${modeTag} ${icon} ${item.code} ${fromName} ➔ ${toName}`,
        startDate: travelDate,
        endDate,
        startTime: item.depart,
        endTime: item.arrive,
        isAllDay: false,
        categoryId: 'travel',
        recurrence: 'none',
        location: fromName,
        description: `${item.code} · ${isFlight ? item.flight.duration : item.train.duration} · ${recNote}`,
        reminder: '1h',
        createdAt: nowTs,
        updatedAt: nowTs,
      };

      await upsertCalendarEventIdb(tripEvent);
      onUpdateEvent(tripEvent);

      const shouldAddTransfer = Boolean(
        linkedTransfer && (includeTransferMap[cardKey] ?? true)
      );
      if (shouldAddTransfer && linkedTransfer) {
        const transferStart = addLocalMinutesWithDate(endDate, item.arrive, 20);
        const transferEnd = addLocalMinutesWithDate(transferStart.dateStr, transferStart.hhmm, 45);
        const transferTag = isTw ? '[接駁]' : isZh ? '[接驳]' : '[Transfer]';
        const transferEvent: CalendarEvent = {
          id: `${baseEventId}-transfer`,
          title: `${transferTag} 🧭 ${linkedTransfer.hubPair}`,
          startDate: transferStart.dateStr,
          endDate: transferEnd.dateStr,
          startTime: transferStart.hhmm,
          endTime: transferEnd.hhmm,
          isAllDay: false,
          categoryId: 'travel',
          recurrence: 'none',
          location: linkedTransfer.city,
          description: `${linkedTransfer.modeLabel} · ${linkedTransfer.duration} · ${linkedTransfer.fare}`,
          reminder: '30m',
          createdAt: nowTs,
          updatedAt: nowTs,
        };
        await upsertCalendarEventIdb(transferEvent);
        onUpdateEvent(transferEvent);
      }

      try {
        window.dispatchEvent(new CustomEvent('events-updated'));
        window.dispatchEvent(new CustomEvent('calendar-events-updated'));
      } catch {}
      try {
        navigator.vibrate?.(10);
      } catch {}

      setAddedSessionMap((prev) => ({ ...prev, [cardKey]: true }));
      setTransferDirtyMap((prev) => ({ ...prev, [cardKey]: false }));

      showToast(
        shouldAddTransfer && linkedTransfer
          ? isTw
            ? `已將 ${item.code} 與接駁「${linkedTransfer.modeLabel}」寫入日曆`
            : isZh
            ? `已将 ${item.code} 与接驳「${linkedTransfer.modeLabel}」写入日历`
            : `Added ${item.code} + hub transfer to calendar`
          : isTw
          ? `已將 ${travelDate} ${item.depart} ${item.code} 寫入主日曆`
          : isZh
          ? `已将 ${travelDate} ${item.depart} ${item.code} 写入主日历`
          : `Added ${item.code} (${travelDate} ${item.depart}) to calendar`
      );
    } catch {
      showToast(isZh ? '写入主日历失败，请重试' : 'Failed to save calendar event');
    } finally {
      window.setTimeout(() => {
        addingLockRef.current[cardKey] = false;
      }, 400);
    }
  };

  const handleAddStandaloneTransit = async (tr: TransitTransferOption) => {
    const lockKey = `transit::${tr.id}::${travelDate}`;
    if (addingLockRef.current[lockKey]) return;
    addingLockRef.current[lockKey] = true;

    try {
      const id = `evt-transit-${tr.id}-${travelDate}`;
      const nowTs = Date.now();
      const transferTag = isTw ? '[接駁]' : isZh ? '[接驳]' : '[Transfer]';
      const evt: CalendarEvent = {
        id,
        title: `${transferTag} 🧭 ${tr.hubPair}`,
        startDate: travelDate,
        endDate: travelDate,
        startTime: '09:00',
        endTime: '10:00',
        isAllDay: false,
        categoryId: 'travel',
        recurrence: 'none',
        location: tr.city,
        description: `${tr.modeLabel} · ${tr.duration} · ${tr.fare} · ${tr.notes}`,
        reminder: '30m',
        createdAt: nowTs,
        updatedAt: nowTs,
      };
      await upsertCalendarEventIdb(evt);
      onUpdateEvent(evt);
      try {
        window.dispatchEvent(new CustomEvent('events-updated'));
        window.dispatchEvent(new CustomEvent('calendar-events-updated'));
      } catch {}
      try {
        navigator.vibrate?.(10);
      } catch {}
      setAddedSessionMap((prev) => ({ ...prev, [lockKey]: true }));
      showToast(travelPro.addedTransitToast.replace('{title}', tr.hubPair));
    } catch {
      showToast(isZh ? '接驳写入日历失败，请重试' : 'Failed to add transfer');
    } finally {
      window.setTimeout(() => {
        addingLockRef.current[lockKey] = false;
      }, 400);
    }
  };

  // SMS Recognition & Custom Modal Handlers
  const handleParseSms = () => {
    const parsed = parseTravelSmsText(smsRawText, travelDate);
    if (!parsed.matched) {
      showToast(
        isTw
          ? '未識別到明確車次/航班或時刻，請檢查簡訊文本或手動補全'
          : isZh
          ? '未识别到明确车次/航班或时刻，请检查文本或手动补全'
          : 'No structured train/flight pattern detected'
      );
      return;
    }
    setCustomMode(parsed.mode);
    if (parsed.code) setCustomCode(parsed.code);
    if (parsed.date) setCustomDate(sanitizeValidYmdDate(parsed.date, travelDate));
    if (parsed.from) setCustomFrom(parsed.from);
    if (parsed.to) setCustomTo(parsed.to);
    if (parsed.depart && HHMM_24H_REGEX.test(parsed.depart)) setCustomDepart(parsed.depart);
    if (parsed.arrive && HHMM_24H_REGEX.test(parsed.arrive)) setCustomArrive(parsed.arrive);
    if (parsed.seatNote) setCustomNote(parsed.seatNote);
    setCustomIsIntl(parsed.isInternational);
    showToast(
      isTw
        ? '已自動識別簡訊關鍵資訊，請核對後寫入日曆'
        : isZh
        ? '已自动识别短信行程信息，请核对后写入日历'
        : 'Extracted itinerary from SMS'
    );
  };

  const customTimesValid =
    HHMM_24H_REGEX.test(customDepart) && HHMM_24H_REGEX.test(customArrive);

  const customConflictList = useMemo(() => {
    if (!isCustomModalOpen || !customFrom.trim() || !customTo.trim() || !customTimesValid) return [];
    const arrOffset = computeArrivalDayOffset(customDepart, customArrive);
    const endDate = arrOffset > 0 ? addLocalDaysToDateStr(customDate, arrOffset) : customDate;
    const prefix = `evt-travel-${customMode}-${(customCode || 'custom').toLowerCase()}-${customDate}-${customDepart.replace(':', '')}`;
    return findTimeConflictsForRange(events, customDate, customDepart, endDate, customArrive, prefix);
  }, [isCustomModalOpen, customFrom, customTo, customTimesValid, customMode, customCode, customDate, customDepart, customArrive, events]);

  const customRecPreview = useMemo(() => {
    const offset = customMode === 'flight' ? (customIsIntl ? 120 : 60) : 25;
    return computeLocalCrossDayRecommendation(customDate, customDepart, offset, lang);
  }, [customMode, customIsIntl, customDate, customDepart, lang]);

  const customIsCrossNight = useMemo(() => {
    if (!customTimesValid) return false;
    return computeArrivalDayOffset(customDepart, customArrive) > 0;
  }, [customTimesValid, customDepart, customArrive]);

  const handleSubmitCustomTrip = async () => {
    const fromVal = customFrom.trim();
    const toVal = customTo.trim();
    if (!fromVal || !toVal) {
      showToast(isZh ? '请填写出发地和目的地' : 'Please enter origin and destination');
      return;
    }
    if (!HHMM_24H_REGEX.test(customDepart) || !HHMM_24H_REGEX.test(customArrive)) {
      showToast(isZh ? '请使用合法 24 小时制时刻（如 08:30）' : 'Invalid 24h time (HH:MM)');
      return;
    }

    const safeCustomDate = sanitizeValidYmdDate(customDate, travelDate);
    const codeVal = customCode.trim().toUpperCase();
    const arrOffset = computeArrivalDayOffset(customDepart, customArrive);
    const endDate = arrOffset > 0 ? addLocalDaysToDateStr(safeCustomDate, arrOffset) : safeCustomDate;
    const modeTag = customMode === 'flight' ? (isZh ? '[航班]' : '[Flight]') : isZh ? '[高铁]' : '[Rail]';
    const icon = customMode === 'flight' ? '✈️' : '🚄';
    const id = `evt-travel-${customMode}-${(codeVal || 'custom').toLowerCase()}-${safeCustomDate}-${customDepart.replace(':', '')}`;
    const routeTitle = `${modeTag} ${icon} ${codeVal ? `${codeVal} ` : ''}${fromVal} ➔ ${toVal}`;
    const recLabel =
      customMode === 'flight' ? travelPro.recommendCheckinAt : travelPro.recommendArriveAt;
    const nowTs = Date.now();

    try {
      const customRecord: TravelCustomTripRecord = {
        recordType: 'travel_custom_trip',
        id: `ct-${nowTs}-${Math.random().toString(36).slice(2, 6)}`,
        mode: customMode,
        code: codeVal || (customMode === 'flight' ? 'FLIGHT' : 'RAIL'),
        from: fromVal,
        to: toVal,
        date: safeCustomDate,
        depart: customDepart,
        arrive: customArrive,
        arrivalDayOffset: arrOffset,
        isIntl: customIsIntl,
        note: customNote.trim(),
        createdAt: nowTs,
        updatedAt: nowTs,
      };
      const nextCustomTrips = [customRecord, ...customTrips];
      setCustomTrips(nextCustomTrips);
      persistVault({ customTrips: nextCustomTrips });

      const evt: CalendarEvent = {
        id,
        title: routeTitle,
        startDate: safeCustomDate,
        endDate,
        startTime: customDepart,
        endTime: customArrive,
        isAllDay: false,
        categoryId: 'travel',
        recurrence: 'none',
        location: fromVal,
        description: `${codeVal ? `${codeVal} · ` : ''}${recLabel}: ${customRecPreview.displayLabel}${customNote.trim() ? ` · ${customNote.trim()}` : ''}`,
        reminder: '1h',
        createdAt: nowTs,
        updatedAt: nowTs,
      };
      await upsertCalendarEventIdb(evt);
      onUpdateEvent(evt);
      try {
        window.dispatchEvent(new CustomEvent('events-updated'));
        window.dispatchEvent(new CustomEvent('calendar-events-updated'));
      } catch {}
      try {
        navigator.vibrate?.(10);
      } catch {}

      if (safeCustomDate !== travelDate) {
        setTravelDate(safeCustomDate);
      }
      showToast(travelPro.customTripAddedToast.replace('{title}', routeTitle));
      setIsCustomModalOpen(false);
      setSmsRawText('');
    } catch {
      showToast(isZh ? '保存自定义行程失败，请重试' : 'Failed to save custom trip');
    }
  };

  // Sync Status Pill Text (compact dot + label in Row 1)
  const syncStatusUi = useMemo(() => {
    if (bookingWindow.beyondPresale) {
      return {
        dotClass: 'bg-amber-500',
        textClass: 'text-amber-700 dark:text-amber-400',
        label: isTw
          ? `未到預售期(${bookingWindow.openSaleLabel}) · 時刻參考`
          : isZh
          ? `未到预售期(${bookingWindow.openSaleLabel}) · 时刻参考`
          : `Presale ${bookingWindow.openSaleLabel}`,
      };
    }
    if (bookingWindow.isMaintenance) {
      return {
        dotClass: 'bg-neutral-400',
        textClass: 'text-neutral-500 dark:text-neutral-400',
        label: isTw ? '夜間維護(01-05時) · 離線參考' : isZh ? '夜间维护 · 离线时刻参考' : 'Offline Ref',
      };
    }
    if (isQuerySyncing) {
      return {
        dotClass: 'bg-sky-500 animate-pulse',
        textClass: 'text-sky-600 dark:text-sky-400',
        label: isTw ? '同步實時班次...' : isZh ? '实时同步中...' : 'Syncing...',
      };
    }
    if (liveRouteSource === 'live' && liveUpdatedHHMM) {
      return {
        dotClass: 'bg-emerald-500',
        textClass: 'text-emerald-700 dark:text-emerald-400',
        label: isTw
          ? `實時已同步 · ${liveUpdatedHHMM}`
          : isZh
          ? `实时已同步 · ${liveUpdatedHHMM}`
          : `Live · ${liveUpdatedHHMM}`,
      };
    }
    if (liveRouteSource === 'cache' && liveUpdatedHHMM) {
      return {
        dotClass: 'bg-teal-500',
        textClass: 'text-teal-700 dark:text-teal-400',
        label: isTw
          ? `緩存時刻 · ${liveUpdatedHHMM}`
          : isZh
          ? `缓存时刻 · ${liveUpdatedHHMM}`
          : `Cached · ${liveUpdatedHHMM}`,
      };
    }
    return {
      dotClass: 'bg-neutral-400 dark:bg-neutral-500',
      textClass: 'text-neutral-500 dark:text-neutral-400',
      label: isTw ? '離線時刻參考' : isZh ? '离线时刻参考' : 'Offline Ref',
    };
  }, [bookingWindow, isQuerySyncing, liveRouteSource, liveUpdatedHHMM, isTw, isZh]);

  const stationDatalistSuggestions = useMemo<TravelDirectoryHub[]>(
    () => [...RAIL_HUB_STATIONS.slice(0, 32), ...AIRPORT_HUB_DIRECTORY.slice(0, 24)],
    []
  );

  // Reusable Search + Date + Mode-First Filters + Corridors + Saved/Recent Quick Strip
  const renderControlsBlock = () => (
    <div className="space-y-2 shrink-0">
      {topTab === 'intercity' ? (
        <>
          {/* Query Card: Row 1 [Origin ⇄ Dest] (flex-1 min-w-0), Row 2 [Full-Width Date Picker] */}
          <div className="p-2.5 rounded-2xl bg-white dark:bg-[#1C1C1E] border border-black/[0.06] dark:border-white/[0.08] shadow-xs space-y-1.5">
            <div className="flex items-center gap-1.5">
              <div className="relative flex-1 min-w-0">
                <input
                  ref={originInputRef}
                  type="text"
                  list="travel-dual-hubs"
                  value={originInput}
                  onChange={(e) => setOriginInput(e.target.value)}
                  onFocus={() => setFocusedEndpoint('origin')}
                  onBlur={() => setFocusedEndpoint(null)}
                  onKeyDown={handleKeyDownEnterBlur}
                  placeholder={isTw ? '出發站/車次/航班' : isZh ? '出发站/车次/航班' : 'Origin / Code'}
                  className="w-full min-h-[38px] px-2.5 pr-7 py-1.5 rounded-xl bg-[#F2F2F7] dark:bg-[#2C2C2E] border border-black/[0.06] dark:border-white/[0.08] text-base sm:text-[12.5px] font-semibold text-neutral-900 dark:text-neutral-100 placeholder:text-neutral-400 focus:outline-none focus:ring-2 focus:ring-sky-500/35"
                />
                {originInput && (
                  <button
                    type="button"
                    onPointerDown={(e) => e.preventDefault()}
                    onClick={() => {
                      setOriginInput('');
                      setDebouncedOrigin('');
                    }}
                    aria-label="清空出发地"
                    className="absolute right-1.5 top-1/2 -translate-y-1/2 w-5 h-5 rounded-full text-neutral-400 hover:text-neutral-700 dark:hover:text-neutral-200 flex items-center justify-center cursor-pointer"
                  >
                    <X className="w-3 h-3" />
                  </button>
                )}
              </div>

              <button
                type="button"
                onClick={handleSwapEndpoints}
                aria-label={isZh ? '互换起终点' : 'Swap'}
                className="w-9 h-9 rounded-xl bg-[#F2F2F7] dark:bg-[#2C2C2E] border border-black/[0.06] dark:border-white/[0.08] text-sky-600 dark:text-sky-400 hover:bg-sky-50 dark:hover:bg-sky-900/20 flex items-center justify-center transition-colors active:scale-95 cursor-pointer shrink-0"
              >
                <ArrowRightLeft
                  className={`w-3.5 h-3.5 transition-transform duration-300 ease-out ${
                    isSwapRotated ? 'rotate-180' : 'rotate-0'
                  }`}
                />
              </button>

              <div className="relative flex-1 min-w-0">
                <input
                  ref={destInputRef}
                  type="text"
                  list="travel-dual-hubs"
                  value={destInput}
                  onChange={(e) => setDestInput(e.target.value)}
                  onFocus={() => setFocusedEndpoint('dest')}
                  onBlur={() => setFocusedEndpoint(null)}
                  onKeyDown={handleKeyDownEnterBlur}
                  placeholder={isTw ? '到達站/機場/代碼' : isZh ? '到达站/机场/代码' : 'Dest / Code'}
                  className="w-full min-h-[38px] px-2.5 pr-7 py-1.5 rounded-xl bg-[#F2F2F7] dark:bg-[#2C2C2E] border border-black/[0.06] dark:border-white/[0.08] text-base sm:text-[12.5px] font-semibold text-neutral-900 dark:text-neutral-100 placeholder:text-neutral-400 focus:outline-none focus:ring-2 focus:ring-sky-500/35"
                />
                {destInput && (
                  <button
                    type="button"
                    onPointerDown={(e) => e.preventDefault()}
                    onClick={() => {
                      setDestInput('');
                      setDebouncedDest('');
                    }}
                    aria-label="清空目的地"
                    className="absolute right-1.5 top-1/2 -translate-y-1/2 w-5 h-5 rounded-full text-neutral-400 hover:text-neutral-700 dark:hover:text-neutral-200 flex items-center justify-center cursor-pointer"
                  >
                    <X className="w-3 h-3" />
                  </button>
                )}
              </div>
            </div>

            {/* Focus-Triggered One-Hand Hub City Quick Pills (prevent blur flicker via onPointerDown) */}
            {focusedEndpoint && (
              <div className="pt-0.5 space-y-1 animate-fade-in">
                <div className="text-[10px] font-semibold text-sky-700 dark:text-sky-300 px-0.5">
                  {focusedEndpoint === 'origin'
                    ? isTw
                      ? '點選快捷填入出發站：'
                      : isZh
                      ? '点选快捷填入出发站：'
                      : 'Tap to fill origin:'
                    : isTw
                    ? '點選快捷填入到達站：'
                    : isZh
                    ? '点选快捷填入到达站：'
                    : 'Tap to fill destination:'}
                </div>
                <div className="flex items-center gap-1.5 overflow-x-auto scrollbar-none mask-fade-x pr-4 pb-0.5">
                  {quickHubCities.map((city) => (
                    <button
                      key={city}
                      type="button"
                      onPointerDown={(e) => e.preventDefault()}
                      onClick={() => handleQuickCityPick(city)}
                      className="min-h-[32px] px-2.5 py-1 rounded-xl bg-[#F2F2F7] dark:bg-[#2C2C2E] border border-sky-200/80 dark:border-sky-700/50 text-[11.5px] font-bold text-neutral-800 dark:text-neutral-100 hover:bg-sky-50 dark:hover:bg-sky-900/30 whitespace-nowrap shrink-0 cursor-pointer active:scale-95 transition-transform"
                    >
                      {city}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {/* Row 2: Full-width Date Picker with native Android clear-protection & quick Today reset */}
            <div className="flex items-center gap-1.5">
              <input
                type="date"
                value={travelDate}
                onChange={(e) => {
                  const nextDate = sanitizeValidYmdDate(e.target.value, safeLocalToday);
                  setTravelDate(nextDate);
                }}
                aria-label={isZh ? '出行日期' : 'Travel date'}
                className="w-full min-h-[38px] px-2.5 py-1.5 rounded-xl bg-[#F2F2F7] dark:bg-[#2C2C2E] border border-black/[0.06] dark:border-white/[0.08] text-base sm:text-[12px] font-bold font-mono tabular-nums text-neutral-800 dark:text-neutral-200 focus:outline-none focus:ring-2 focus:ring-sky-500/35"
              />
              {travelDate !== safeLocalToday && (
                <button
                  type="button"
                  onClick={() => setTravelDate(safeLocalToday)}
                  className="min-h-[38px] px-2.5 rounded-xl bg-[#F2F2F7] dark:bg-[#2C2C2E] border border-black/[0.06] dark:border-white/[0.08] text-[11px] font-bold text-sky-600 dark:text-sky-400 whitespace-nowrap shrink-0 cursor-pointer active:scale-95"
                >
                  {isZh ? '今天' : 'Today'}
                </button>
              )}
            </div>
          </div>

          <datalist id="travel-dual-hubs">
            {stationDatalistSuggestions.map((h) => (
              <option key={`${h.kind}-${h.code}`} value={isTw ? h.nameTw : isZh ? h.nameZh : h.nameEn}>
                {h.code} · {isZh ? h.cityZh : h.cityEn}
              </option>
            ))}
          </datalist>

          {/* Filter Row 1 (Primary Position): Core Transport Modes + Compact Sort Pills (Zero Clipping) */}
          <div className="flex flex-wrap items-center justify-between gap-1.5">
            <div className="inline-flex items-center p-0.5 rounded-xl bg-[#F2F2F7] dark:bg-[#2C2C2E] border border-black/[0.06] dark:border-white/[0.08] shrink-0">
              {(
                [
                  { id: 'all', label: isZh ? '全部' : 'All' },
                  { id: 'train', label: isTw ? '高鐵動車' : isZh ? '高铁动车' : 'Rail' },
                  { id: 'flight', label: isTw ? '民航航班' : isZh ? '民航航班' : 'Flights' },
                ] as const
              ).map((cat) => (
                <button
                  key={cat.id}
                  type="button"
                  onClick={() => setCategoryFilter(cat.id)}
                  className={`px-2.5 py-1.5 rounded-[10px] text-[11.5px] font-bold whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                    categoryFilter === cat.id
                      ? 'bg-[var(--ios-accent)] text-white shadow-2xs'
                      : 'text-neutral-600 dark:text-neutral-400 hover:text-neutral-950 dark:hover:text-neutral-100'
                  }`}
                >
                  {cat.label}
                </button>
              ))}
            </div>

            <div className="flex items-center gap-1 flex-wrap">
              {(
                [
                  { id: 'default', label: isTw ? '綜合' : isZh ? '综合' : 'Top' },
                  { id: 'earliest', label: isZh ? '最早' : 'Earliest' },
                  { id: 'fastest', label: isTw ? '耗時短' : isZh ? '耗时短' : 'Fastest' },
                  { id: 'cheapest', label: isTw ? '低價' : isZh ? '低价' : 'Lowest' },
                ] as const
              ).map((s) => (
                <button
                  key={s.id}
                  type="button"
                  onClick={() => setSortOption(s.id)}
                  className={`px-2 py-1 rounded-lg text-[11px] font-semibold whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                    sortOption === s.id
                      ? 'bg-emerald-600 text-white'
                      : 'bg-[#F2F2F7] dark:bg-[#2C2C2E] text-neutral-600 dark:text-neutral-400 hover:text-neutral-900 dark:hover:text-neutral-100'
                  }`}
                >
                  {s.label}
                </button>
              ))}
            </div>
          </div>

          {/* Filter Row 2: Popular Corridors Horizontal Strip with Soft Edge Fade */}
          <div className="flex items-center gap-1.5 overflow-x-auto scrollbar-none mask-fade-x pr-6 py-0.5">
            {corridorChips.map((chip) => {
              const active =
                chip.id === 'all-routes'
                  ? !originInput.trim() && !destInput.trim()
                  : originInput.trim() === chip.origin && destInput.trim() === chip.dest;
              return (
                <button
                  key={chip.id}
                  type="button"
                  onClick={() => handleApplyRoutePair(chip.origin, chip.dest)}
                  className={`px-2.5 py-1 rounded-xl text-[11px] font-bold whitespace-nowrap transition-colors cursor-pointer border shrink-0 ${
                    active
                      ? 'bg-sky-600 text-white border-sky-600'
                      : 'bg-white dark:bg-[#1C1C1E] border-black/[0.06] dark:border-white/[0.08] text-neutral-700 dark:text-neutral-300 hover:border-sky-400/50'
                  }`}
                >
                  {chip.label}
                </button>
              );
            })}
          </div>

          {/* Saved & Recent Route Quick Capsules */}
          {(savedRoutes.length > 0 || recentRoutes.length > 0) && (
            <div className="flex items-center gap-1.5 overflow-x-auto scrollbar-none mask-fade-x pr-6 py-0.5">
              {savedRoutes.map((sr) => {
                const active = activeRoutePairId === sr.id;
                return (
                  <button
                    key={`saved-${sr.id}`}
                    type="button"
                    onClick={() => handleApplyRoutePair(sr.origin, sr.dest)}
                    className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-xl text-[11px] font-bold whitespace-nowrap border shrink-0 transition-colors cursor-pointer ${
                      active
                        ? 'bg-amber-500/15 border-amber-400/60 text-amber-700 dark:text-amber-300'
                        : 'bg-amber-500/[0.06] border-amber-400/25 text-neutral-700 dark:text-neutral-200 hover:border-amber-400/50'
                    }`}
                  >
                    <Star className="w-3 h-3 text-amber-500 fill-current shrink-0" />
                    <span>
                      {sr.origin} → {sr.dest}
                    </span>
                  </button>
                );
              })}
              {recentRoutes
                .filter((rr) => !savedRoutes.some((sr) => sr.id === rr.id))
                .slice(0, 4)
                .map((rr) => {
                  const active = activeRoutePairId === rr.id;
                  return (
                    <button
                      key={`recent-${rr.id}`}
                      type="button"
                      onClick={() => handleApplyRoutePair(rr.origin, rr.dest)}
                      className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-xl text-[11px] font-semibold whitespace-nowrap border shrink-0 transition-colors cursor-pointer ${
                        active
                          ? 'bg-sky-500/12 border-sky-400/50 text-sky-700 dark:text-sky-300'
                          : 'bg-white dark:bg-[#1C1C1E] border-black/[0.06] dark:border-white/[0.08] text-neutral-600 dark:text-neutral-300'
                      }`}
                    >
                      <History className="w-3 h-3 text-neutral-400 shrink-0" />
                      <span>
                        {rr.origin} → {rr.dest}
                      </span>
                    </button>
                  );
                })}
            </div>
          )}
        </>
      ) : (
        /* Hub Transit Controls */
        <>
          <div className="p-2.5 rounded-2xl bg-white dark:bg-[#1C1C1E] border border-black/[0.06] dark:border-white/[0.08] shadow-xs space-y-1.5">
            <div className="relative w-full">
              <Search className="w-3.5 h-3.5 text-neutral-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={transitQuery}
                onChange={(e) => setTransitQuery(e.target.value)}
                onKeyDown={handleKeyDownEnterBlur}
                placeholder={
                  isTw
                    ? '搜尋城市/機場/高鐵站...'
                    : isZh
                    ? '搜索城市/机场/高铁站 (如 PKX / 虹桥 / 东京)'
                    : 'Filter city or hub'
                }
                className="w-full min-h-[38px] pl-8 pr-7 py-1.5 rounded-xl bg-[#F2F2F7] dark:bg-[#2C2C2E] border border-black/[0.06] dark:border-white/[0.08] text-base sm:text-[12.5px] font-semibold text-neutral-900 dark:text-neutral-100 placeholder:text-neutral-400 focus:outline-none focus:ring-2 focus:ring-emerald-500/35"
              />
              {transitQuery && (
                <button
                  type="button"
                  onClick={() => setTransitQuery('')}
                  aria-label="清空枢纽筛选"
                  className="absolute right-2 top-1/2 -translate-y-1/2 w-5 h-5 rounded-full text-neutral-400 hover:text-neutral-700 dark:hover:text-neutral-200 flex items-center justify-center cursor-pointer"
                >
                  <X className="w-3 h-3" />
                </button>
              )}
            </div>

            <input
              type="date"
              value={travelDate}
              onChange={(e) => setTravelDate(sanitizeValidYmdDate(e.target.value, safeLocalToday))}
              aria-label={isZh ? '出行日期' : 'Travel date'}
              className="w-full min-h-[38px] px-2.5 py-1.5 rounded-xl bg-[#F2F2F7] dark:bg-[#2C2C2E] border border-black/[0.06] dark:border-white/[0.08] text-base sm:text-[12px] font-bold font-mono tabular-nums text-neutral-800 dark:text-neutral-200"
            />
          </div>

          <div className="flex items-center gap-1.5 overflow-x-auto scrollbar-none mask-fade-x pr-4 pb-0.5 [@media(orientation:landscape)_and_(min-width:560px)]:flex-wrap [@media(orientation:landscape)_and_(min-width:560px)]:[mask-image:none] md:flex-wrap md:[mask-image:none]">
            {(
              [
                {
                  id: 'all',
                  label: isTw
                    ? `全部樞紐 (${hubRoutes.length})`
                    : isZh
                    ? `全部枢纽 (${hubRoutes.length})`
                    : `All Hubs (${hubRoutes.length})`,
                },
                {
                  id: 'municipality_capital',
                  label: isTw ? '省會與主要城市' : isZh ? '直辖市/省会及核心枢纽' : 'Mainland Capitals',
                },
                { id: 'hk_mo_tw', label: isZh ? '港澳台' : 'HK/MO/TW' },
                { id: 'intl_hub', label: isTw ? '國際機場' : isZh ? '国际枢纽' : 'International' },
              ] as const
            ).map((rg) => (
              <button
                key={rg.id}
                type="button"
                onClick={() => setTransitRegionFilter(rg.id)}
                className={`px-2.5 py-1 rounded-xl text-[11px] font-bold whitespace-nowrap transition-colors cursor-pointer shrink-0 tabular-nums ${
                  transitRegionFilter === rg.id
                    ? 'bg-emerald-600 text-white'
                    : 'bg-[#F2F2F7] dark:bg-[#2C2C2E] text-neutral-600 dark:text-neutral-400'
                }`}
              >
                {rg.label}
              </button>
            ))}
          </div>
        </>
      )}
    </div>
  );

  // Portal Modal 1: 【自填 / 短信识别行程】
  const customTripModalNode = isCustomModalOpen ? (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={isTw ? '自填 / 簡訊識別行程' : isZh ? '自填 / 短信识别行程' : 'Custom Itinerary'}
      onClick={(e) => {
        if (e.target === e.currentTarget) setIsCustomModalOpen(false);
      }}
      className={`${
        portalDarkClass ? 'dark' : ''
      } fixed inset-0 z-[60] bg-black/55 backdrop-blur-xs flex items-end md:items-center justify-center md:p-4 animate-fade-in`}
    >
      <div className="w-full md:max-w-lg max-h-[90dvh] flex flex-col overflow-hidden rounded-t-3xl md:rounded-2xl bg-white/95 dark:bg-[#1C1C1E]/95 backdrop-blur-2xl backdrop-saturate-180 border border-black/[0.06] dark:border-white/[0.12] shadow-2xl">
        {/* Sticky Modal Header */}
        <div className="shrink-0 flex items-center justify-between gap-2 px-4 sm:px-5 py-3.5 border-b border-black/[0.06] dark:border-white/[0.08]">
          <div className="flex items-center gap-2 min-w-0">
            <Sparkles className="w-4 h-4 text-sky-500 shrink-0" />
            <h3 className="text-sm font-black text-neutral-900 dark:text-neutral-100 truncate">
              {isTw ? '自填 / 簡訊識別行程' : isZh ? '自填 / 短信识别行程' : 'Custom / SMS Itinerary'}
            </h3>
          </div>
          <CircleCloseButton
            dataBack
            ariaLabel="关闭"
            onClick={() => setIsCustomModalOpen(false)}
          />
        </div>

        {/* Scrollable Modal Body */}
        <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain px-4 sm:px-5 py-3.5 space-y-3.5">
          {/* SMS Auto-Parse Box */}
          <div className="p-2.5 rounded-2xl bg-sky-500/[0.06] border border-sky-500/20 space-y-2">
            <textarea
              rows={2}
              value={smsRawText}
              onChange={(e) => setSmsRawText(e.target.value)}
              placeholder={
                isTw
                  ? '貼上 12306 購票簡訊或航司出票通知，自動識別車次、時間與站點...'
                  : isZh
                  ? '粘贴 12306 购票短信或航司通知（如：12月10日G1次 北京南站07:00开，11:28到上海虹桥站）...'
                  : 'Paste 12306 or airline confirmation SMS to auto-fill...'
              }
              className="w-full rounded-xl bg-white dark:bg-[#1C1C1E] border border-black/[0.06] dark:border-white/[0.08] p-2 text-base sm:text-xs text-neutral-900 dark:text-neutral-100 placeholder:text-neutral-400 focus:outline-none focus:ring-2 focus:ring-sky-500/35"
            />
            <div className="flex justify-end">
              <button
                type="button"
                onClick={handleParseSms}
                disabled={!smsRawText.trim()}
                className="px-3 py-1.5 rounded-full bg-sky-600 hover:bg-sky-700 disabled:opacity-45 text-white text-xs font-bold cursor-pointer"
              >
                {isTw ? '智慧識別填入' : isZh ? '智能识别填充' : 'Auto-Parse SMS'}
              </button>
            </div>
          </div>

          {/* Structured Manual Form */}
          <div className="space-y-2.5 text-xs">
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setCustomMode('train')}
                className={`flex-1 py-2 rounded-xl font-bold flex items-center justify-center gap-1.5 border cursor-pointer ${
                  customMode === 'train'
                    ? 'bg-sky-600 text-white border-sky-600'
                    : 'bg-[#F2F2F7] dark:bg-[#2C2C2E] border-black/[0.06] dark:border-white/[0.08] text-neutral-600 dark:text-neutral-300'
                }`}
              >
                <Train className="w-3.5 h-3.5" />
                <span>{isTw ? '高鐵動車' : isZh ? '高铁动车' : 'Rail'}</span>
              </button>
              <button
                type="button"
                onClick={() => setCustomMode('flight')}
                className={`flex-1 py-2 rounded-xl font-bold flex items-center justify-center gap-1.5 border cursor-pointer ${
                  customMode === 'flight'
                    ? 'bg-indigo-600 text-white border-indigo-600'
                    : 'bg-[#F2F2F7] dark:bg-[#2C2C2E] border-black/[0.06] dark:border-white/[0.08] text-neutral-600 dark:text-neutral-300'
                }`}
              >
                <Plane className="w-3.5 h-3.5" />
                <span>{isZh ? '民航航班' : 'Flight'}</span>
              </button>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <input
                type="text"
                value={customCode}
                onChange={(e) => setCustomCode(e.target.value)}
                onKeyDown={handleKeyDownEnterBlur}
                placeholder={customMode === 'flight' ? '航班号 (如 CA1501)' : '车次号 (如 G101)'}
                className="px-3 py-2 rounded-xl bg-[#F2F2F7] dark:bg-[#2C2C2E] border border-black/[0.06] dark:border-white/[0.08] text-base sm:text-xs font-bold uppercase tabular-nums text-neutral-900 dark:text-neutral-100"
              />
              <input
                type="date"
                value={customDate}
                onChange={(e) => setCustomDate(sanitizeValidYmdDate(e.target.value, travelDate))}
                className="px-3 py-2 rounded-xl bg-[#F2F2F7] dark:bg-[#2C2C2E] border border-black/[0.06] dark:border-white/[0.08] text-base sm:text-xs font-mono font-bold tabular-nums text-neutral-900 dark:text-neutral-100"
              />
            </div>

            <div className="grid grid-cols-2 gap-2">
              <input
                type="text"
                value={customFrom}
                onChange={(e) => setCustomFrom(e.target.value)}
                onKeyDown={handleKeyDownEnterBlur}
                placeholder={travelPro.customTripFromPh}
                className="px-3 py-2 rounded-xl bg-[#F2F2F7] dark:bg-[#2C2C2E] border border-black/[0.06] dark:border-white/[0.08] text-base sm:text-xs font-semibold text-neutral-900 dark:text-neutral-100"
              />
              <input
                type="text"
                value={customTo}
                onChange={(e) => setCustomTo(e.target.value)}
                onKeyDown={handleKeyDownEnterBlur}
                placeholder={travelPro.customTripToPh}
                className="px-3 py-2 rounded-xl bg-[#F2F2F7] dark:bg-[#2C2C2E] border border-black/[0.06] dark:border-white/[0.08] text-base sm:text-xs font-semibold text-neutral-900 dark:text-neutral-100"
              />
            </div>

            <div className="grid grid-cols-2 gap-2">
              <label className="flex items-center justify-between px-3 py-2 rounded-xl bg-[#F2F2F7] dark:bg-[#2C2C2E] border border-black/[0.06] dark:border-white/[0.08]">
                <span className="text-neutral-400">{isZh ? '出发' : 'Depart'}</span>
                <input
                  type="time"
                  value={customDepart}
                  onChange={(e) => setCustomDepart(e.target.value)}
                  className="text-base sm:text-xs font-mono font-bold tabular-nums bg-transparent text-neutral-900 dark:text-neutral-100"
                />
              </label>
              <label className="flex items-center justify-between px-3 py-2 rounded-xl bg-[#F2F2F7] dark:bg-[#2C2C2E] border border-black/[0.06] dark:border-white/[0.08]">
                <span className="text-neutral-400 flex items-center gap-1">
                  <span>{isZh ? '到达' : 'Arrive'}</span>
                  {customIsCrossNight && (
                    <span className="text-[10px] font-black text-amber-600 dark:text-amber-400 tabular-nums">
                      +1{isZh ? '天' : 'd'}
                    </span>
                  )}
                </span>
                <input
                  type="time"
                  value={customArrive}
                  onChange={(e) => setCustomArrive(e.target.value)}
                  className="text-base sm:text-xs font-mono font-bold tabular-nums bg-transparent text-neutral-900 dark:text-neutral-100"
                />
              </label>
            </div>

            {customMode === 'flight' && (
              <label className="flex items-center gap-2 text-[11px] font-semibold text-neutral-600 dark:text-neutral-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={customIsIntl}
                  onChange={(e) => setCustomIsIntl(e.target.checked)}
                  className="rounded accent-indigo-600"
                />
                <span>
                  {isZh
                    ? '国际 / 港澳台航班（按提前 120 分钟值机计算）'
                    : 'International / HK-MO-TW (120m check-in)'}
                </span>
              </label>
            )}

            <input
              type="text"
              value={customNote}
              onChange={(e) => setCustomNote(e.target.value)}
              onKeyDown={handleKeyDownEnterBlur}
              placeholder={isZh ? '座位/航站楼/检票口备注（可选）' : 'Seat / Terminal / Gate note (optional)'}
              className="w-full px-3 py-2 rounded-xl bg-[#F2F2F7] dark:bg-[#2C2C2E] border border-black/[0.06] dark:border-white/[0.08] text-base sm:text-xs text-neutral-900 dark:text-neutral-100"
            />

            <div className="text-[11px] text-neutral-500 dark:text-neutral-400 tabular-nums">
              {customMode === 'flight' ? travelPro.recommendCheckinAt : travelPro.recommendArriveAt}:{' '}
              <span className="font-mono font-bold text-neutral-800 dark:text-neutral-200">
                {customRecPreview.displayLabel}
              </span>
            </div>

            {customConflictList.length > 0 && (
              <div className="px-3 py-2 rounded-xl bg-amber-500/12 border border-amber-500/25 text-[11px] text-amber-800 dark:text-amber-200 flex items-center gap-1.5">
                <AlertTriangle className="w-3.5 h-3.5 shrink-0 text-amber-600" />
                <span>
                  {isZh
                    ? `时间冲突提醒：与当日「${customConflictList[0].title}」(${customConflictList[0].startTime}-${customConflictList[0].endTime}) 重叠`
                    : `Conflicts with "${customConflictList[0].title}"`}
                </span>
              </div>
            )}
          </div>
        </div>

        {/* Sticky Modal Footer (always visible above mobile soft keyboard) */}
        <div className="shrink-0 px-4 sm:px-5 pt-2.5 pb-[calc(1rem+env(safe-area-inset-bottom))] border-t border-black/[0.06] dark:border-white/[0.08] bg-white/95 dark:bg-[#1C1C1E]/95 backdrop-blur-2xl backdrop-saturate-180 flex items-center justify-end gap-2">
          <button
            type="button"
            onClick={() => setIsCustomModalOpen(false)}
            className="min-h-[44px] px-4 py-2 rounded-full bg-[#F2F2F7] dark:bg-[#2C2C2E] text-xs font-bold text-neutral-700 dark:text-neutral-200 cursor-pointer"
          >
            {isZh ? '取消' : 'Cancel'}
          </button>
          <button
            type="button"
            disabled={!customFrom.trim() || !customTo.trim() || !customTimesValid}
            onClick={() => void handleSubmitCustomTrip()}
            className="min-h-[44px] px-5 py-2 rounded-full bg-[var(--ios-accent)] hover:brightness-110 disabled:opacity-45 text-white text-xs font-bold cursor-pointer active:scale-[0.98]"
          >
            {travelPro.customTripAddBtn}
          </button>
        </div>
      </div>
    </div>
  ) : null;

  // Portal Modal 2: 【收藏路线与班次收藏夹】
  const savedRoutesModalNode = isSavedRoutesModalOpen ? (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={isTw ? '收藏路線與班次' : isZh ? '收藏路线与班次' : 'Saved Routes & Schedules'}
      onClick={(e) => {
        if (e.target === e.currentTarget) setIsSavedRoutesModalOpen(false);
      }}
      className={`${
        portalDarkClass ? 'dark' : ''
      } fixed inset-0 z-[60] bg-black/55 backdrop-blur-xs flex items-end md:items-center justify-center md:p-4 animate-fade-in`}
    >
      <div className="w-full md:max-w-lg max-h-[90dvh] flex flex-col overflow-hidden rounded-t-3xl md:rounded-2xl bg-white/95 dark:bg-[#1C1C1E]/95 backdrop-blur-2xl backdrop-saturate-180 border border-black/[0.06] dark:border-white/[0.12] shadow-2xl">
        {/* Sticky Header */}
        <div className="shrink-0 flex items-center justify-between gap-2 px-4 sm:px-5 py-3.5 border-b border-black/[0.06] dark:border-white/[0.08]">
          <div className="flex items-center gap-2 min-w-0">
            <Bookmark className="w-4 h-4 text-amber-500 shrink-0" />
            <h3 className="text-sm font-black text-neutral-900 dark:text-neutral-100 truncate">
              {isTw ? '收藏路線與班次' : isZh ? '收藏路线与班次' : 'Saved Routes & Schedules'}
            </h3>
          </div>
          <CircleCloseButton
            dataBack={!isCustomModalOpen}
            ariaLabel="关闭"
            onClick={() => setIsSavedRoutesModalOpen(false)}
          />
        </div>

        {/* Scrollable Content */}
        <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain px-4 sm:px-5 py-3.5 space-y-4">
          {/* Quick filter toggle */}
          <div className="flex items-center justify-between p-3 rounded-2xl bg-neutral-50 dark:bg-neutral-800/70 border border-neutral-200/75 dark:border-neutral-700/70">
            <div>
              <div className="text-xs font-bold text-neutral-900 dark:text-neutral-100">
                {isTw ? '僅顯示已收藏班次/接駁' : isZh ? '仅显示已收藏班次/接驳' : 'Show Saved Only'}
              </div>
              <div className="text-[11px] text-neutral-500 dark:text-neutral-400">
                {isZh ? '开启后主列表仅展示星标收藏项' : 'Filter lists to starred items only'}
              </div>
            </div>
            <button
              type="button"
              onClick={() => setShowFavsOnly((prev) => !prev)}
              className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-colors cursor-pointer ${
                showFavsOnly
                  ? 'bg-amber-500 text-white'
                  : 'bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-700 text-neutral-700 dark:text-neutral-200'
              }`}
            >
              {showFavsOnly ? (isZh ? '已开启' : 'On') : isZh ? '已关闭' : 'Off'}
            </button>
          </div>

          {/* Saved Origin -> Dest Routes */}
          <div className="space-y-2">
            <div className="flex items-center justify-between text-xs font-bold text-neutral-700 dark:text-neutral-200">
              <span>{isTw ? '常走收藏路線' : isZh ? '常走收藏路线' : 'Saved Routes'}</span>
              <span className="font-mono tabular-nums text-neutral-400">{savedRoutes.length}</span>
            </div>
            {savedRoutes.length === 0 ? (
              <div className="p-4 rounded-2xl bg-neutral-50 dark:bg-neutral-800/50 border border-dashed border-neutral-200 dark:border-neutral-700 text-center text-xs text-neutral-500">
                {isZh
                  ? '输入起终点后点击顶部星标即可收藏常走路线'
                  : 'Enter origin & destination, then tap top star to save'}
              </div>
            ) : (
              <div className="space-y-2">
                {savedRoutes.map((sr) => (
                  <div
                    key={sr.id}
                    className="flex items-center justify-between gap-2 p-2.5 rounded-xl bg-neutral-50 dark:bg-neutral-800/60 border border-neutral-200/80 dark:border-neutral-700/70"
                  >
                    <button
                      type="button"
                      onClick={() => {
                        handleApplyRoutePair(sr.origin, sr.dest);
                        setIsSavedRoutesModalOpen(false);
                      }}
                      className="flex-1 min-w-0 text-left flex items-center gap-2 cursor-pointer"
                    >
                      <Star className="w-3.5 h-3.5 text-amber-500 fill-current shrink-0" />
                      <span className="text-xs font-bold text-neutral-900 dark:text-neutral-100 truncate">
                        {sr.origin} ➔ {sr.dest}
                      </span>
                    </button>
                    <button
                      type="button"
                      onClick={() => handleRemoveSavedRoute(sr.id)}
                      aria-label={isZh ? '删除收藏路线' : 'Delete saved route'}
                      className="w-8 h-8 rounded-lg text-neutral-400 hover:text-rose-600 dark:hover:text-rose-400 flex items-center justify-center cursor-pointer shrink-0"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Saved Codes / Transfers */}
          <div className="space-y-2">
            <div className="flex items-center justify-between text-xs font-bold text-neutral-700 dark:text-neutral-200">
              <span>{isTw ? '收藏車次 / 航班 / 接駁' : isZh ? '收藏车次 / 航班 / 接驳' : 'Starred Codes'}</span>
              <span className="font-mono tabular-nums text-neutral-400">{favIds.length}</span>
            </div>
            {favIds.length === 0 ? (
              <div className="p-3 rounded-2xl bg-neutral-50 dark:bg-neutral-800/50 text-center text-xs text-neutral-500">
                {isZh ? '暂无收藏的车次、航班或接驳方案' : 'No starred schedules yet'}
              </div>
            ) : (
              <div className="flex flex-wrap gap-1.5">
                {favIds.map((code) => (
                  <span
                    key={code}
                    className="inline-flex items-center gap-1 pl-2.5 pr-1 py-1 rounded-xl bg-amber-500/10 border border-amber-400/30 text-xs font-bold text-amber-700 dark:text-amber-300 tabular-nums"
                  >
                    <button
                      type="button"
                      onClick={() => {
                        setOriginInput(code);
                        setDebouncedOrigin(code);
                        setDestInput('');
                        setDebouncedDest('');
                        setTopTab('intercity');
                        setIsSavedRoutesModalOpen(false);
                      }}
                      className="cursor-pointer"
                    >
                      {code}
                    </button>
                    <button
                      type="button"
                      onClick={() => toggleFavoriteCode(code)}
                      aria-label={travelPro.unfavoriteRouteLabel}
                      className="w-5 h-5 rounded-md hover:bg-amber-500/20 flex items-center justify-center cursor-pointer"
                    >
                      <X className="w-3 h-3" />
                    </button>
                  </span>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* Sticky Footer */}
        <div className="shrink-0 px-4 sm:px-5 pt-2.5 pb-[calc(1rem+env(safe-area-inset-bottom))] border-t border-black/[0.06] dark:border-white/[0.08] bg-white/95 dark:bg-[#1C1C1E]/95 backdrop-blur-2xl backdrop-saturate-180 flex items-center justify-end">
          <button
            type="button"
            onClick={() => setIsSavedRoutesModalOpen(false)}
            className="min-h-[44px] px-5 py-2 rounded-full bg-[var(--ios-accent)] text-white text-xs font-bold cursor-pointer active:scale-[0.98]"
          >
            {isZh ? '完成' : 'Done'}
          </button>
        </div>
      </div>
    </div>
  ) : null;

  return (
    <div className="relative h-full max-h-[100dvh] flex flex-col max-w-7xl mx-auto w-full min-h-0 overflow-hidden">
      {/* Row 1: Compact Single-Line Header + Dual-Tab Switcher + Actions */}
      <div className="flex items-center justify-between gap-2 pb-2 border-b border-black/[0.06] dark:border-white/[0.08] shrink-0">
        <div className="flex items-center gap-2 min-w-0">
          <div className="w-8 h-8 rounded-xl bg-sky-500/12 text-sky-600 dark:text-sky-400 flex items-center justify-center shrink-0">
            <Train className="w-4 h-4" />
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <h2 className="text-[15px] font-black text-neutral-900 dark:text-neutral-100 truncate">
                {isTw ? '交通出行' : isZh ? '交通出行' : 'Transit'}
              </h2>
              <span className={`inline-flex items-center gap-1 text-[10.5px] font-semibold tabular-nums truncate ${syncStatusUi.textClass}`}>
                <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${syncStatusUi.dotClass}`} />
                <span className="truncate">{syncStatusUi.label}</span>
              </span>
            </div>
          </div>
        </div>

        {/* Dual-Tab Segmented Control (>= sm) */}
        <div className="hidden sm:flex items-center p-0.5 rounded-xl bg-[#F2F2F7] dark:bg-[#2C2C2E] border border-black/[0.06] dark:border-white/[0.08] shrink-0">
          <button
            type="button"
            onClick={() => setTopTab('intercity')}
            className={`px-3 py-1.5 rounded-[10px] text-xs font-bold whitespace-nowrap transition-all cursor-pointer ${
              topTab === 'intercity'
                ? 'bg-white dark:bg-[#1C1C1E] text-neutral-950 dark:text-white shadow-2xs'
                : 'text-neutral-500 dark:text-neutral-400'
            }`}
          >
            {isTw ? '城際班次' : isZh ? '城际班次' : 'Intercity'}
          </button>
          <button
            type="button"
            onClick={() => setTopTab('transit')}
            className={`px-3 py-1.5 rounded-[10px] text-xs font-bold whitespace-nowrap tabular-nums transition-all cursor-pointer ${
              topTab === 'transit'
                ? 'bg-white dark:bg-[#1C1C1E] text-neutral-950 dark:text-white shadow-2xs'
                : 'text-neutral-500 dark:text-neutral-400'
            }`}
          >
            {isTw
              ? `樞紐接駁 (${hubRoutes.length})`
              : isZh
              ? `枢纽接驳 (${hubRoutes.length})`
              : `Transfers (${hubRoutes.length})`}
          </button>
        </div>

        {/* Right Actions: Route Star, Saved Modal, + 自填, Refresh, Close X */}
        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={toggleCurrentRouteSave}
            title={
              activeRoutePairId
                ? isCurrentRouteSaved
                  ? isZh
                    ? '取消收藏当前路线'
                    : 'Unsave route'
                  : isZh
                  ? '收藏当前路线'
                  : 'Save route'
                : isZh
                ? '打开收藏夹'
                : 'Saved routes'
            }
            aria-label={isZh ? '路线收藏星标' : 'Route star'}
            className={`w-9 h-9 rounded-xl border flex items-center justify-center transition-colors cursor-pointer ${
              isCurrentRouteSaved || (activeRoutePairId === null && showFavsOnly)
                ? 'bg-amber-500/15 border-amber-400/50 text-amber-500'
                : 'bg-white dark:bg-[#1C1C1E] border-black/[0.06] dark:border-white/[0.08] text-neutral-500 dark:text-neutral-400'
            }`}
          >
            <Star
              className={`w-4 h-4 ${
                isCurrentRouteSaved || (activeRoutePairId === null && showFavsOnly) ? 'fill-current' : ''
              }`}
            />
          </button>

          <button
            type="button"
            onClick={openSavedRoutesModal}
            aria-label={isZh ? '收藏路线列表' : 'Saved routes list'}
            title={isZh ? '收藏路线' : 'Saved Routes'}
            className={`relative w-9 h-9 rounded-xl border flex items-center justify-center transition-colors cursor-pointer ${
              showFavsOnly
                ? 'bg-amber-500/15 border-amber-400/50 text-amber-600 dark:text-amber-400'
                : 'bg-white dark:bg-[#1C1C1E] border-black/[0.06] dark:border-white/[0.08] text-neutral-500 dark:text-neutral-400'
            }`}
          >
            <Bookmark className="w-4 h-4" />
            {savedRoutes.length + favIds.length > 0 && (
              <span className="absolute -top-1 -right-1 min-w-[16px] h-4 px-1 rounded-full bg-amber-500 text-white text-[9px] font-black tabular-nums flex items-center justify-center leading-none">
                {savedRoutes.length + favIds.length}
              </span>
            )}
          </button>

          <button
            type="button"
            onClick={() => {
              if (topTab === 'intercity') {
                void executeLiveRouteSync(true);
              } else {
                void fetchLiveTravelSync(true).then(setClockSync);
              }
            }}
            disabled={isQuerySyncing}
            aria-label={isZh ? '刷新班次' : 'Refresh'}
            className="w-9 h-9 rounded-xl bg-white dark:bg-[#1C1C1E] border border-black/[0.06] dark:border-white/[0.08] text-neutral-600 dark:text-neutral-300 flex items-center justify-center transition-colors cursor-pointer disabled:opacity-50"
          >
            <RefreshCw className={`w-4 h-4 ${isQuerySyncing ? 'animate-spin text-sky-500' : ''}`} />
          </button>

          <CircleCloseButton
            dataBack={!isAnyModalOpen}
            ariaLabel="关闭"
            title={isZh ? '关闭' : 'Close'}
            onClick={onClose}
          />
        </div>
      </div>

      {/* Ultra-narrow mobile dual-tab switcher (< 640px) */}
      <div className="sm:hidden flex items-center p-0.5 mt-1.5 rounded-xl bg-[#F2F2F7] dark:bg-[#2C2C2E] border border-black/[0.06] dark:border-white/[0.08] shrink-0">
        <button
          type="button"
          onClick={() => setTopTab('intercity')}
          className={`flex-1 py-1.5 rounded-[10px] text-xs font-bold whitespace-nowrap transition-all cursor-pointer ${
            topTab === 'intercity'
              ? 'bg-white dark:bg-[#1C1C1E] text-neutral-950 dark:text-white shadow-2xs'
              : 'text-neutral-500 dark:text-neutral-400'
          }`}
        >
          {isTw ? '城際班次 (高鐵 + 航班)' : isZh ? '城际班次 (高铁 + 航班)' : 'Intercity'}
        </button>
        <button
          type="button"
          onClick={() => setTopTab('transit')}
          className={`flex-1 py-1.5 rounded-[10px] text-xs font-bold whitespace-nowrap tabular-nums transition-all cursor-pointer ${
            topTab === 'transit'
              ? 'bg-white dark:bg-[#1C1C1E] text-neutral-950 dark:text-white shadow-2xs'
              : 'text-neutral-500 dark:text-neutral-400'
          }`}
        >
          {isTw
            ? `樞紐接駁 (${hubRoutes.length})`
            : isZh
            ? `枢纽接驳 (${hubRoutes.length})`
            : `Transfers (${hubRoutes.length})`}
        </button>
      </div>

      {/* Main Content Area: Single column on mobile portrait (never mis-triggered by keyboard!), Split Panel on (orientation: landscape && width >= 560) or >= md (768px) */}
      <div className="flex-1 min-h-0 mt-2 flex flex-col [@media(orientation:landscape)_and_(min-width:560px)]:grid [@media(orientation:landscape)_and_(min-width:560px)]:grid-cols-[296px_minmax(0,1fr)] md:grid md:grid-cols-[310px_minmax(0,1fr)] lg:grid-cols-[320px_minmax(0,1fr)] gap-3 overflow-hidden">
        {/* Left/Top Control Pane */}
        <div className="shrink-0 [@media(orientation:landscape)_and_(min-width:560px)]:h-full [@media(orientation:landscape)_and_(min-width:560px)]:overflow-y-auto [@media(orientation:landscape)_and_(min-width:560px)]:overscroll-contain [@media(orientation:landscape)_and_(min-width:560px)]:pb-[calc(7rem+env(safe-area-inset-bottom))] md:h-full md:overflow-y-auto md:overscroll-contain md:pb-[calc(7rem+env(safe-area-inset-bottom))] space-y-2.5">
          {renderControlsBlock()}

          {/* Split-Screen Info Card (Tablet / Landscape / Desktop only) */}
          <div className="hidden [@media(orientation:landscape)_and_(min-width:560px)]:block md:block p-3 rounded-2xl bg-white dark:bg-[#1C1C1E] border border-black/[0.06] dark:border-white/[0.08] shadow-xs space-y-1.5">
            <div className="flex items-center justify-between text-[11px] font-bold text-neutral-700 dark:text-neutral-200">
              <span>{topTab === 'intercity' ? (isZh ? '当前匹配班次' : 'Matches') : (isZh ? '枢纽接驳方案' : 'Hub Transfers')}</span>
              <span className="font-mono tabular-nums text-sky-600 dark:text-sky-400">
                {topTab === 'intercity' ? unifiedItems.length : `${filteredTransitList.length} / ${hubRoutes.length}`}
              </span>
            </div>
            <p className="text-[11px] leading-relaxed text-neutral-500 dark:text-neutral-400">
              {topTab === 'intercity'
                ? isTw
                  ? '展開任意班次「經停與接駁」可連動匹配目的地末公里軌道交通，並一鍵合併寫入主日曆。'
                  : isZh
                  ? '展开任意班次「经停与接驳」可自动匹配目的地末公里接驳方案，勾选后一键合并写入主日历。'
                  : 'Expand any card to view matched destination hub transfers and add both to calendar.'
                : travelPro.transitHintTitle}
            </p>
          </div>
        </div>

        {/* Right/Bottom Scrollable List Area (pb-[calc(7rem+env(safe-area-inset-bottom))] ensures last card clears BottomDock) */}
        <div
          ref={rightListScrollRef}
          className="flex-1 min-h-0 h-full overflow-y-auto overscroll-contain pb-[calc(7rem+env(safe-area-inset-bottom))] pr-0.5 space-y-2.5"
        >
          {topTab === 'intercity' ? (
            unifiedItems.length === 0 ? (
              <div className="p-6 rounded-2xl bg-white dark:bg-[#1C1C1E] border border-black/[0.06] dark:border-white/[0.08] shadow-xs text-center space-y-3">
                <p className="text-sm font-bold text-neutral-700 dark:text-neutral-200">
                  {isTw ? '暫無符合條件的班次' : isZh ? '暂无符合筛选条件的班次' : 'No matching schedules'}
                </p>
                <p className="text-xs text-neutral-500 dark:text-neutral-400">
                  {isTw
                    ? '可嘗試更換城市/車站/車次，或直接錄入您的自訂行程。'
                    : isZh
                    ? '可尝试输入城市/车站/车次航班号（如 虹桥、G87、CA1502），或直接录入自定义行程。'
                    : 'Try another city/station/code or add a custom itinerary below.'}
                </p>
                <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => openCustomTripModal({ prefillCurrent: true })}
                    className="px-4 py-2 rounded-xl bg-sky-600 hover:bg-sky-700 text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer active:scale-95 transition-transform"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>
                      {isTw
                        ? `錄入「${originInput.trim() || '出發站'} → ${destInput.trim() || '到達站'}」自訂行程`
                        : isZh
                        ? `录入「${originInput.trim() || '出发站'} → ${destInput.trim() || '到达站'}」自定义行程`
                        : `Add "${originInput.trim() || 'Origin'} → ${destInput.trim() || 'Dest'}" Custom Trip`}
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setOriginInput('');
                      setDestInput('');
                      setDebouncedOrigin('');
                      setDebouncedDest('');
                      setCategoryFilter('all');
                      setShowFavsOnly(false);
                      setSortOption('default');
                    }}
                    className="px-3.5 py-2 rounded-xl bg-neutral-100 dark:bg-neutral-800 text-xs font-bold text-neutral-700 dark:text-neutral-200 cursor-pointer"
                  >
                    {travelPro.resetFilterBtn}
                  </button>
                </div>
              </div>
            ) : (
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 items-start">
                {unifiedItems.map((item) => {
                  const isFlight = item.kind === 'flight';
                  const cardKey = `${item.id}::${travelDate}`;
                  const isExpanded = Boolean(expandedKeys[cardKey]);
                  const isSaved = favIds.includes(item.code) || (item.customTripId ? favIds.includes(item.customTripId) : false);
                  const fromName = isFlight ? item.flight.from : item.train.from;
                  const toName = isFlight ? item.flight.to : item.train.to;
                  const durationStr = isFlight ? item.flight.duration : item.train.duration;
                  const endDate =
                    item.arrivalDayOffset > 0
                      ? addLocalDaysToDateStr(travelDate, item.arrivalDayOffset)
                      : travelDate;
                  const baseEventId = `evt-travel-${item.kind}-${item.code.toLowerCase()}-${travelDate}-${item.depart.replace(':', '')}`;
                  const alreadyAdded =
                    (isEventAlreadyInCalendar(baseEventId) || Boolean(addedSessionMap[cardKey])) &&
                    !transferDirtyMap[cardKey];

                  // Local timezone cross-day recommendation & urgency micro-badge
                  const isFlightIntl =
                    isFlight &&
                    (item.flight.isInternational ||
                      resolveDualCodeHub(fromName).isCrossBorderOrIntl ||
                      resolveDualCodeHub(toName).isCrossBorderOrIntl);
                  const offsetMin = isFlight ? (isFlightIntl ? 120 : 60) : 25;
                  const rec = computeLocalCrossDayRecommendation(travelDate, item.depart, offsetMin, lang);
                  const urgencyBadge = getLocalDepartureUrgency(
                    travelDate,
                    item.depart,
                    rec.dateStr,
                    rec.hhmm,
                    nowMs,
                    lang
                  );

                  // Conflict detection against existing user calendar events
                  const conflicts = findTimeConflictsForRange(
                    events,
                    travelDate,
                    item.depart,
                    endDate,
                    item.arrive,
                    baseEventId
                  );

                  // Inline matched last-mile transfers for destination hub
                  const matchedTransfers = matchTransfersForArrivalHub(
                    (isFlight ? item.flight.toCode : item.train.toCode) || toName,
                    lang,
                    2
                  );
                  const primaryTransfer = matchedTransfers[0] || null;
                  const linkTransferChecked = includeTransferMap[cardKey] ?? true;

                  const seats = isFlight ? item.flight.seats : item.train.seats;

                  return (
                    <div
                      key={cardKey}
                      ref={(el) => {
                        cardRefsMap.current[cardKey] = el;
                      }}
                      className="rounded-2xl bg-white dark:bg-[#1C1C1E] border border-black/[0.06] dark:border-white/[0.08] p-3.5 flex flex-col gap-2.5 shadow-2xs ios-list-cv"
                    >
                      {/* Top Header Line: Mode Tag + Code + Meta + Price + Star */}
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-1.5 min-w-0">
                          <span
                            className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md text-[10px] font-bold shrink-0 ${
                              isFlight
                                ? 'bg-indigo-500/12 text-indigo-700 dark:text-indigo-300'
                                : 'bg-sky-500/12 text-sky-700 dark:text-sky-300'
                            }`}
                          >
                            {isFlight ? <Plane className="w-3 h-3" /> : <Train className="w-3 h-3" />}
                            <span>
                              {isFlight
                                ? isTw
                                  ? '民航'
                                  : isZh
                                  ? '航班'
                                  : 'Flight'
                                : isTw
                                ? '高鐵動車'
                                : isZh
                                ? '高铁'
                                : 'HSR'}
                            </span>
                          </span>
                          <span className="text-[13px] font-black font-mono tabular-nums text-neutral-950 dark:text-white shrink-0">
                            {item.code}
                          </span>
                          {item.isCustom && (
                            <span className="text-[10px] font-bold text-sky-600 dark:text-sky-400 shrink-0">
                              · {isZh ? '自填' : 'Custom'}
                            </span>
                          )}
                          <span className="text-[11px] text-neutral-500 dark:text-neutral-400 truncate">
                            {isFlight
                              ? `${item.flight.airline} · ${item.flight.aircraft}`
                              : item.train.trainTag}
                          </span>
                        </div>

                        <div className="flex items-center gap-1.5 shrink-0">
                          <span className="text-[13px] font-black font-mono tabular-nums text-rose-600 dark:text-rose-400">
                            {seats[0]?.price || `¥${item.minPrice}`}
                          </span>
                          {item.isCustom && item.customTripId && (
                            <button
                              type="button"
                              onClick={() => handleDeleteCustomTrip(item.customTripId!)}
                              aria-label={isZh ? '删除自填行程' : 'Delete custom trip'}
                              className="w-7 h-7 rounded-lg text-neutral-400 hover:text-rose-600 dark:hover:text-rose-400 flex items-center justify-center cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => toggleFavoriteCode(item.code)}
                            aria-label={isSaved ? travelPro.unfavoriteRouteLabel : travelPro.favoriteRouteLabel}
                            className={`w-7 h-7 rounded-lg flex items-center justify-center transition-colors cursor-pointer ${
                              isSaved
                                ? 'text-amber-500 bg-amber-500/10'
                                : 'text-neutral-400 hover:text-amber-500'
                            }`}
                          >
                            <Star className={`w-3.5 h-3.5 ${isSaved ? 'fill-current' : ''}`} />
                          </button>
                        </div>
                      </div>

                      {/* Middle Timeline Row: Depart -> Duration -> Arrive (+1天) */}
                      <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-2">
                        <div className="min-w-0">
                          <div className="text-lg font-black font-mono tabular-nums text-neutral-950 dark:text-white leading-none">
                            {item.depart}
                          </div>
                          <div className="text-[11.5px] font-semibold text-neutral-600 dark:text-neutral-300 mt-1 truncate">
                            {fromName}
                          </div>
                        </div>

                        <div className="flex flex-col items-center px-2">
                          <span className="text-[10.5px] font-bold tabular-nums text-neutral-500 dark:text-neutral-400">
                            {durationStr}
                          </span>
                          <div className="w-16 sm:w-20 h-px bg-neutral-300 dark:bg-neutral-700 my-1 relative">
                            <span className="absolute right-0 -top-[3px] w-1.5 h-1.5 rounded-full bg-neutral-400 dark:bg-neutral-500" />
                          </div>
                          <span className="text-[10px] text-neutral-400 tabular-nums">
                            {isFlight
                              ? isFlightIntl
                                ? isZh
                                  ? '国际线'
                                  : 'Intl'
                                : isZh
                                ? '直飞'
                                : 'Direct'
                              : isZh
                              ? `${item.train.stops.length}站`
                              : `${item.train.stops.length} stops`}
                          </span>
                        </div>

                        <div className="min-w-0 text-right">
                          <div className="inline-flex items-baseline justify-end gap-1">
                            <span className="text-lg font-black font-mono tabular-nums text-neutral-950 dark:text-white leading-none">
                              {item.arrive}
                            </span>
                            {item.arrivalDayOffset > 0 && (
                              <span className="text-[10px] font-black text-amber-600 dark:text-amber-400 tabular-nums">
                                +{item.arrivalDayOffset}{isZh ? '天' : 'd'}
                              </span>
                            )}
                          </div>
                          <div className="text-[11.5px] font-semibold text-neutral-600 dark:text-neutral-300 mt-1 truncate">
                            {toName}
                          </div>
                        </div>
                      </div>

                      {/* Cross-Day Recommendation + Today's Urgency Micro-Badge + Seat Stock Summary */}
                      <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] pt-1.5 border-t border-neutral-100 dark:border-neutral-800/80">
                        <div className="flex items-center gap-1.5 min-w-0 flex-wrap">
                          <div
                            className={`flex items-center gap-1 min-w-0 font-semibold tabular-nums ${
                              rec.isPrevDay
                                ? 'text-amber-700 dark:text-amber-300'
                                : 'text-neutral-500 dark:text-neutral-400'
                            }`}
                          >
                            <Clock className="w-3 h-3 shrink-0" />
                            <span className="truncate">
                              {isFlight ? travelPro.recommendCheckinAt : travelPro.recommendArriveAt}{' '}
                              <span className="font-mono font-bold">{rec.displayLabel}</span>
                            </span>
                          </div>
                          {urgencyBadge && (
                            <span
                              className={`text-[10px] font-bold tabular-nums px-1.5 py-0.5 rounded-md whitespace-nowrap ${
                                urgencyBadge.tone === 'neutral'
                                  ? 'bg-neutral-100 dark:bg-neutral-800 text-neutral-500 dark:text-neutral-400'
                                  : urgencyBadge.tone === 'urgent'
                                  ? 'bg-amber-500/15 text-amber-700 dark:text-amber-300'
                                  : 'bg-amber-500/12 text-amber-700 dark:text-amber-300'
                              }`}
                            >
                              {urgencyBadge.label}
                            </span>
                          )}
                        </div>

                        <div className="flex items-center gap-2 shrink-0 text-neutral-600 dark:text-neutral-300 font-medium tabular-nums">
                          {seats.slice(0, 2).map((s) => (
                            <span key={s.name} className="whitespace-nowrap">
                              {s.name}:{' '}
                              <span
                                className={
                                  /候补|候補|Waitlist|0/.test(s.left)
                                    ? 'text-amber-600 dark:text-amber-400 font-bold'
                                    : 'text-emerald-600 dark:text-emerald-400 font-bold'
                                }
                              >
                                {s.left}
                              </span>
                            </span>
                          ))}
                        </div>
                      </div>

                      {/* Lightweight Overlap Warning against Existing Calendar Events */}
                      {conflicts.length > 0 && (
                        <div className="px-2.5 py-1.5 rounded-xl bg-amber-500/10 border border-amber-500/25 text-[11px] text-amber-800 dark:text-amber-200 flex items-center gap-1.5">
                          <AlertTriangle className="w-3.5 h-3.5 shrink-0 text-amber-600 dark:text-amber-400" />
                          <span className="truncate tabular-nums">
                            {isTw
                              ? `與日程「${conflicts[0].title}」(${conflicts[0].startTime}-${conflicts[0].endTime}) 重疊`
                              : isZh
                              ? `与日程「${conflicts[0].title}」(${conflicts[0].startTime}-${conflicts[0].endTime}) 重叠`
                              : `Overlaps "${conflicts[0].title}" (${conflicts[0].startTime}-${conflicts[0].endTime})`}
                          </span>
                        </div>
                      )}

                      {/* Footer Action Bar: 经停与接驳 ▾ + 写入日历 */}
                      <div className="flex items-center justify-between gap-2 pt-0.5">
                        <button
                          type="button"
                          onClick={() => {
                            const nextOpen = !isExpanded;
                            setExpandedKeys((prev) => ({
                              ...prev,
                              [cardKey]: nextOpen,
                            }));
                            if (nextOpen) {
                              setLastExpandedKey(cardKey);
                            }
                          }}
                          className="min-h-[38px] px-2.5 rounded-xl bg-neutral-100 dark:bg-neutral-800/80 hover:bg-neutral-200/80 dark:hover:bg-neutral-800 text-[11.5px] font-bold text-neutral-700 dark:text-neutral-200 flex items-center gap-1 transition-colors cursor-pointer"
                        >
                          <span>
                            {isTw ? '經停與接駁' : isZh ? '经停与接驳' : 'Stops & Transfer'}
                          </span>
                          {isExpanded ? (
                            <ChevronUp className="w-3.5 h-3.5" />
                          ) : (
                            <ChevronDown className="w-3.5 h-3.5" />
                          )}
                        </button>

                        <button
                          type="button"
                          onClick={() => void handleAddIntercityToCalendar(item, primaryTransfer)}
                          className={`min-h-[38px] px-3.5 rounded-xl text-[11.5px] font-bold flex items-center gap-1.5 transition-all active:scale-95 cursor-pointer ${
                            alreadyAdded
                              ? 'bg-emerald-600/12 text-emerald-700 dark:text-emerald-300 border border-emerald-500/30'
                              : conflicts.length > 0
                              ? 'bg-amber-600 hover:bg-amber-700 text-white'
                              : 'bg-sky-600 hover:bg-sky-700 text-white'
                          }`}
                        >
                          {alreadyAdded ? (
                            <>
                              <Check className="w-3.5 h-3.5" />
                              <span>{isTw ? '已加入日曆' : isZh ? '已加入日历' : 'Added'}</span>
                            </>
                          ) : (
                            <>
                              <CalendarPlus className="w-3.5 h-3.5" />
                              <span>
                                {conflicts.length > 0
                                  ? isZh
                                    ? '仍写入日历'
                                    : 'Add Anyway'
                                  : isTw
                                  ? '寫入日曆'
                                  : isZh
                                  ? '写入日历'
                                  : 'Add to Cal'}
                              </span>
                            </>
                          )}
                        </button>
                      </div>

                      {/* Inline Expandable Drawer: Stops/Cabin + Isolated Destination Hub Transfers */}
                      {isExpanded && (
                        <div className="pt-2.5 border-t border-neutral-200/75 dark:border-neutral-800 space-y-2.5 text-[11.5px]">
                          {isFlight ? (
                            <div className="grid grid-cols-2 gap-2 text-neutral-600 dark:text-neutral-300">
                              <div>
                                <span className="text-neutral-400">{travelPro.baggageLabel}: </span>
                                <span className="font-semibold">{item.flight.baggage}</span>
                              </div>
                              <div>
                                <span className="text-neutral-400">{travelPro.mealLabel}: </span>
                                <span className="font-semibold">{item.flight.meal}</span>
                              </div>
                            </div>
                          ) : (
                            <div className="space-y-1">
                              <div className="text-[10.5px] font-bold text-neutral-400 tracking-wider">
                                {travelPro.stopsTitle}
                              </div>
                              <div className="flex items-center gap-1.5 overflow-x-auto scrollbar-none mask-fade-x pr-4 py-0.5">
                                {item.train.stops.map((st, idx) => (
                                  <div
                                    key={`${st.station}-${idx}`}
                                    className="px-2 py-1 rounded-lg bg-neutral-50 dark:bg-neutral-800/70 border border-neutral-200/60 dark:border-neutral-700/60 shrink-0 tabular-nums"
                                  >
                                    <div className="font-bold text-neutral-800 dark:text-neutral-100">
                                      {st.station}
                                    </div>
                                    <div className="text-[10px] text-neutral-500 font-mono">
                                      {st.arrive === '--' ? st.depart : `${st.arrive}/${st.depart}`}
                                    </div>
                                  </div>
                                ))}
                              </div>
                            </div>
                          )}

                          {matchedTransfers.length > 0 && (
                            <div className="p-2.5 rounded-xl bg-emerald-500/[0.06] dark:bg-emerald-500/[0.08] border border-emerald-500/20 space-y-2">
                              <div className="flex items-center justify-between gap-2">
                                <span className="text-[11px] font-bold text-emerald-700 dark:text-emerald-300 flex items-center gap-1">
                                  <Bus className="w-3.5 h-3.5" />
                                  <span>
                                    {isTw ? '到達樞紐末公里接駁' : isZh ? '到达枢纽末公里接驳' : 'Arrival Transfers'}
                                  </span>
                                </span>
                                <label className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-neutral-700 dark:text-neutral-200 cursor-pointer select-none">
                                  <input
                                    type="checkbox"
                                    checked={linkTransferChecked}
                                    onChange={(e) => {
                                      const checked = e.target.checked;
                                      setIncludeTransferMap((prev) => ({
                                        ...prev,
                                        [cardKey]: checked,
                                      }));
                                      setTransferDirtyMap((prev) => ({
                                        ...prev,
                                        [cardKey]: true,
                                      }));
                                    }}
                                    className="rounded accent-emerald-600 w-3.5 h-3.5"
                                  />
                                  <span>
                                    {isTw ? '連同接駁寫入日曆' : isZh ? '连同接驳一起写入主日历' : 'Include in calendar'}
                                  </span>
                                </label>
                              </div>

                              {matchedTransfers.map((tr) => (
                                <div
                                  key={tr.id}
                                  className="text-[11px] text-neutral-700 dark:text-neutral-300 space-y-0.5"
                                >
                                  <div className="font-bold text-neutral-900 dark:text-neutral-100">
                                    {tr.modeLabel} · <span className="font-mono tabular-nums">{tr.duration}</span> ·{' '}
                                    <span className="font-mono tabular-nums text-emerald-700 dark:text-emerald-400">
                                      {tr.fare}
                                    </span>
                                  </div>
                                  <div className="text-[10.5px] text-neutral-500 dark:text-neutral-400">
                                    {tr.frequency} · {tr.operatingHours} · {tr.notes}
                                  </div>
                                </div>
                              ))}
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )
          ) : /* Tab 2: Hub Transfers (动态真实数量) */
          filteredTransitList.length === 0 ? (
            <div className="p-6 rounded-2xl bg-white dark:bg-[#1C1C1E] border border-black/[0.06] dark:border-white/[0.08] text-center text-xs text-neutral-500">
              {isZh ? '未找到匹配的枢纽接驳方案' : 'No matching transfers'}
            </div>
          ) : (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 items-start">
              {filteredTransitList.map((tr) => {
                const isSaved = favIds.includes(tr.id);
                const trEventId = `evt-transit-${tr.id}-${travelDate}`;
                const trSessionKey = `transit::${tr.id}::${travelDate}`;
                const added = isEventAlreadyInCalendar(trEventId) || Boolean(addedSessionMap[trSessionKey]);
                return (
                  <div
                    key={`${tr.id}::${travelDate}`}
                    className="rounded-2xl bg-white dark:bg-[#1C1C1E] border border-black/[0.06] dark:border-white/[0.08] p-3.5 flex flex-col justify-between gap-2.5 shadow-2xs ios-list-cv"
                  >
                    <div className="space-y-1">
                      <div className="flex items-start justify-between gap-2">
                        <div className="text-[13px] font-black text-neutral-900 dark:text-neutral-100 leading-snug">
                          {tr.hubPair}
                        </div>
                        <button
                          type="button"
                          onClick={() => toggleFavoriteCode(tr.id)}
                          aria-label={travelPro.favoriteRouteLabel}
                          className={`w-7 h-7 rounded-lg flex items-center justify-center shrink-0 cursor-pointer ${
                            isSaved ? 'text-amber-500 bg-amber-500/10' : 'text-neutral-400'
                          }`}
                        >
                          <Star className={`w-3.5 h-3.5 ${isSaved ? 'fill-current' : ''}`} />
                        </button>
                      </div>

                      <div className="text-[11.5px] font-bold text-emerald-700 dark:text-emerald-400 flex items-center gap-1.5 flex-wrap tabular-nums">
                        <Bus className="w-3.5 h-3.5 shrink-0" />
                        <span>{tr.modeLabel}</span>
                        <span className="text-neutral-300 dark:text-neutral-700">·</span>
                        <span>{tr.duration}</span>
                        <span className="text-neutral-300 dark:text-neutral-700">·</span>
                        <span>{tr.fare}</span>
                      </div>

                      <p className="text-[11px] text-neutral-500 dark:text-neutral-400 leading-relaxed">
                        {tr.frequency} · {tr.operatingHours} · {tr.notes}
                      </p>
                    </div>

                    <div className="flex justify-end pt-1.5 border-t border-neutral-100 dark:border-neutral-800">
                      <button
                        type="button"
                        onClick={() => void handleAddStandaloneTransit(tr)}
                        className={`min-h-[36px] px-3.5 rounded-xl text-[11.5px] font-bold flex items-center gap-1.5 cursor-pointer active:scale-95 transition-all ${
                          added
                            ? 'bg-emerald-600/12 text-emerald-700 dark:text-emerald-300 border border-emerald-500/30'
                            : 'bg-emerald-600 hover:bg-emerald-700 text-white'
                        }`}
                      >
                        {added ? <Check className="w-3.5 h-3.5" /> : <CalendarPlus className="w-3.5 h-3.5" />}
                        <span>{added ? (isTw ? '已加入日曆' : isZh ? '已加入日历' : 'Added') : travelPro.addTransitBtn}</span>
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {/* Floating "+" Action Button */}
      <button
        type="button"
        onClick={() => openCustomTripModal({ prefillCurrent: Boolean(originInput.trim() || destInput.trim()) })}
        aria-label={isTw ? '自填 / 簡訊識別行程' : isZh ? '自填 / 短信识别行程' : 'Custom Itinerary'}
        title={isTw ? '自填 / 簡訊識別行程' : isZh ? '自填 / 短信识别行程' : 'Custom Itinerary'}
        className="absolute bottom-[max(0.75rem,env(safe-area-inset-bottom))] end-3 z-20 min-w-[44px] min-h-[44px] w-11 h-11 rounded-full bg-[var(--ios-accent)] hover:opacity-95 text-white shadow-lg flex items-center justify-center active:scale-95 transition-all cursor-pointer"
      >
        <Plus className="w-5 h-5" />
      </button>

      {/* Portal Modals mounted directly to document.body at z-[60] */}
      {typeof document !== 'undefined' && customTripModalNode
        ? createPortal(customTripModalNode, document.body)
        : customTripModalNode}
      {typeof document !== 'undefined' && savedRoutesModalNode
        ? createPortal(savedRoutesModalNode, document.body)
        : savedRoutesModalNode}
    </div>
  );
};
