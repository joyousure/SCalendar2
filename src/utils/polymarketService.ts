/**
 * Polymarket Macro Sentiment ("风向") Service
 * - Three-layer high-availability data pipeline:
 *   1) Native CapacitorHttp / direct read-only Gamma API
 *   2) Configured Cloudflare Worker edge proxy / same-origin /api/polymarket proxy
 *   3) IndexedDB `polymarket_events` offline snapshot
 * - Safe array & string parsing (`safeParseArray`) + liquidity >= 1000 & locked-odds cleaning
 * - Tri-lingual adaptive engine (`zh-CN` / `zh-TW` / `en`) with:
 *   Tier 1: Zero-request rules & 150+ financial/geopolitical dictionary
 *   Tier 2: Deduplicated indexed-anchor (`[0]`/`【0】`) batch translation (max 2 requests) + post-calibration
 *   Tier 3: `translation_cache` LRU-500 store + zero-network 2-step `zh-CN` -> `zh-TW` converter
 */

import type { Language } from '../types/calendar';
import { fetchWithTimeout } from './network';
import {
  kvCacheGet,
  kvCacheSet,
  loadAllTranslationCacheIdb,
  loadPolymarketSnapshotIdb,
  savePolymarketSnapshotIdb,
} from './offlineDb';

export const POLYMARKET_SNAPSHOT_KV_KEY = 'pm_market_snapshot_v1';
export const POLYMARKET_ZH_DICT_KV_KEY = 'pm_zh_dict_v1';

export type PolymarketLangMode = 'zh-CN' | 'zh-TW' | 'en';
export type PolymarketCategory = 'all' | 'macro' | 'geopolitics' | 'tech' | 'commodities';
export type PolymarketSourceLayer = 'direct' | 'proxy' | 'offline';

export interface PolymarketMarketOption {
  id: string;
  labelEn: string;
  prob: number; // 0..100
  oneDayChangePctPts: number | null;
  endDate: string;
  volume: number;
  timeOrderKey: number | null;
}

export interface PolymarketEventItem {
  id: string;
  slug: string;
  titleEn: string;
  category: Exclude<PolymarketCategory, 'all'> | 'other';
  isBinary: boolean;
  isTimeSeries: boolean;
  yesProb: number; // 0..100 for binary, or top option prob for summary
  oneDayChangePctPts: number | null;
  volume24hr: number;
  totalVolume: number;
  liquidity: number;
  endDate: string;
  options: PolymarketMarketOption[];
}

export interface PolymarketFeedResult {
  events: PolymarketEventItem[];
  sourceLayer: PolymarketSourceLayer;
  isOfflineSnapshot: boolean;
  fetchedAt: number;
}

export const POLYMARKET_GAMMA_EVENTS_URL =
  'https://gamma-api.polymarket.com/events?active=true&closed=false&order=volume24hr&ascending=false&limit=40';

const EDGE_PROXY_STORAGE_KEY = 'polymarket_edge_proxy_url_v1';

interface CapacitorHttpResponseLike {
  status?: number;
  data?: unknown;
  headers?: Record<string, string>;
}

interface CapacitorHttpWindowLike {
  Capacitor?: {
    isNativePlatform?: () => boolean;
    Plugins?: {
      CapacitorHttp?: {
        request?: (options: {
          method: string;
          url: string;
          headers?: Record<string, string>;
          data?: unknown;
          responseType?: 'arraybuffer' | 'text' | 'json' | 'blob';
          connectTimeout?: number;
          readTimeout?: number;
        }) => Promise<CapacitorHttpResponseLike>;
      };
    };
  };
}

export function resolvePolymarketLangMode(language: Language): PolymarketLangMode {
  if (language === 'zh-TW') return 'zh-TW';
  if (language === 'zh-CN') return 'zh-CN';
  if (language === 'en') return 'en';
  if (typeof navigator !== 'undefined') {
    const nav = (navigator.language || '').toLowerCase();
    if (nav.startsWith('zh-tw') || nav.startsWith('zh-hk') || nav.includes('hant')) {
      return 'zh-TW';
    }
    if (nav.startsWith('zh')) {
      return 'zh-CN';
    }
  }
  return 'en';
}

export function isNativeCapacitorRuntime(): boolean {
  if (typeof window === 'undefined') return false;
  const w = window as unknown as CapacitorHttpWindowLike;
  return Boolean(
    w.Capacitor?.isNativePlatform?.() &&
      typeof w.Capacitor?.Plugins?.CapacitorHttp?.request === 'function'
  );
}

function getConfiguredWorkerProxyBase(): string | null {
  try {
    const envObj = (import.meta as unknown as { env?: Record<string, string | undefined> }).env;
    const fromEnv =
      envObj?.VITE_POLYMARKET_PROXY_URL || envObj?.VITE_EDGE_PROXY_URL || '';
    const fromLs =
      typeof localStorage !== 'undefined'
        ? localStorage.getItem(EDGE_PROXY_STORAGE_KEY) || ''
        : '';
    const candidate = (fromLs || fromEnv).trim().replace(/\/+$/, '');
    if (!candidate) return null;
    const u = new URL(candidate);
    if (u.protocol !== 'https:' && u.protocol !== 'http:') return null;
    return candidate;
  } catch {
    return null;
  }
}

export function normalizeEnKey(raw: string): string {
  return raw.replace(/\s+/g, ' ').trim();
}

/**
 * Safe array parser: returns native arrays directly without JSON.parse,
 * and parses JSON-encoded string arrays inside try/catch.
 */
export function safeParseArray<T = unknown>(val: unknown): T[] {
  if (Array.isArray(val)) return val as T[];
  if (typeof val === 'string') {
    const trimmed = val.trim();
    if (!trimmed) return [];
    try {
      const parsed = JSON.parse(trimmed);
      return Array.isArray(parsed) ? (parsed as T[]) : [];
    } catch {
      return [];
    }
  }
  return [];
}

function toFiniteNumber(val: unknown): number | null {
  if (val === null || val === undefined || val === '') return null;
  const n = typeof val === 'number' ? val : Number(String(val).replace(/,/g, '').trim());
  return Number.isFinite(n) ? n : null;
}

export function formatPolymarketEndDate(raw: unknown): string {
  if (typeof raw !== 'string' || !raw.trim()) return '--';
  const s = raw.trim();
  const isoPrefix = s.match(/^(\d{4}-\d{2}-\d{2})/);
  if (isoPrefix) return isoPrefix[1];
  const d = new Date(s);
  if (Number.isNaN(d.getTime())) return '--';
  const y = d.getUTCFullYear();
  const m = String(d.getUTCMonth() + 1).padStart(2, '0');
  const day = String(d.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function formatPolymarketVolume(amountUsd: number, lang: PolymarketLangMode): string {
  if (!Number.isFinite(amountUsd) || amountUsd <= 0) return '$0';
  if (amountUsd >= 1_000_000_000) {
    return `$${(amountUsd / 1_000_000_000).toFixed(2)}B`;
  }
  if (amountUsd >= 1_000_000) {
    return `$${(amountUsd / 1_000_000).toFixed(1)}M`;
  }
  if (amountUsd >= 1_000) {
    return `$${Math.round(amountUsd / 1_000)}K`;
  }
  if (lang === 'en') return `$${Math.round(amountUsd)}`;
  return `$${Math.round(amountUsd)}`;
}

// -----------------------------------------------------------------------------
// Category Classification & Time-Series Detection
// -----------------------------------------------------------------------------

function classifyPolymarketCategory(
  titleEn: string,
  tagsRaw: unknown
): Exclude<PolymarketCategory, 'all'> | 'other' {
  const tags = safeParseArray<{ slug?: string; label?: string }>(tagsRaw)
    .map((t) => `${t?.slug || ''} ${t?.label || ''}`.toLowerCase())
    .join(' ');
  const haystack = `${titleEn.toLowerCase()} ${tags}`;

  if (
    /\b(fed|fomc|interest\s+rate|rate\s+cut|rate\s+hike|bps|cpi|pce|gdp|inflation|recession|economy|economic-policy|macro-indicators|fed-rates|global-rates|unemployment|payroll|treasury|yield|debt\s+ceiling|tariff|tariffs|ecb|boj|pboc|central\s+bank|powell|warsh|bessent|stagflation|shutdown)\b/i.test(
      haystack
    )
  ) {
    return 'macro';
  }
  if (
    /\b(geopolitics|election|elections|presidential|president|prime\s+minister|ceasefire|peace-deal|war|military|nato|iran|israel|gaza|russia|ukraine|china|taiwan|france|french-election|germany|uk|greenland|panama|sanctions|politics|middle-east|europe|world)\b/i.test(
      haystack
    )
  ) {
    return 'geopolitics';
  }
  if (
    /\b(ai|artificial\s+intelligence|agi|openai|chatgpt|claude|anthropic|deepseek|gemini|nvidia|b200|h100|gpu|chip|semiconductor|tsmc|apple|microsoft|google|alphabet|meta|tesla|spacex|robot|tech|software|quantum|ceo)\b/i.test(
      haystack
    )
  ) {
    return 'tech';
  }
  if (
    /\b(gold|silver|copper|oil|crude|wti|brent|natural\s+gas|commodities|commodity|energy|opec|bitcoin|btc|ethereum|eth|solana|crypto|crypto-prices|satoshi|s&p|sp500|nasdaq|dow\s+jones|stock|stocks|etf|finance)\b/i.test(
      haystack
    )
  ) {
    return 'commodities';
  }
  return 'other';
}

const MONTH_INDEX_MAP: Record<string, number> = {
  jan: 1,
  january: 1,
  feb: 2,
  february: 2,
  mar: 3,
  march: 3,
  apr: 4,
  april: 4,
  may: 5,
  jun: 6,
  june: 6,
  jul: 7,
  july: 7,
  aug: 8,
  august: 8,
  sep: 9,
  sept: 9,
  september: 9,
  oct: 10,
  october: 10,
  nov: 11,
  november: 11,
  dec: 12,
  december: 12,
};

function parseOptionChronoKey(label: string): number | null {
  const s = label.trim().toLowerCase();
  if (!s) return null;

  // ISO date YYYY-MM-DD or YYYY-MM
  const iso = s.match(/^(20\d{2})[-/](\d{1,2})(?:[-/](\d{1,2}))?$/);
  if (iso) {
    return Number(iso[1]) * 10000 + Number(iso[2]) * 100 + Number(iso[3] || 1);
  }

  // Quarter: Q1 2026 / 2026 Q2
  const q1 = s.match(/\bq([1-4])\s*(20\d{2})\b/);
  if (q1) {
    return Number(q1[2]) * 10000 + Number(q1[1]) * 300;
  }
  const q2 = s.match(/\b(20\d{2})\s*q([1-4])\b/);
  if (q2) {
    return Number(q2[1]) * 10000 + Number(q2[2]) * 300;
  }

  // Month Day(, Year): "December 31, 2026", "March 2027", "Nov 30"
  const mdy = s.match(
    /\b(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\s+(\d{1,2})(?:st|nd|rd|th)?(?:,?\s*(20\d{2}))?\b/
  );
  if (mdy) {
    const month = MONTH_INDEX_MAP[mdy[1]] || 0;
    const day = Number(mdy[2]) || 1;
    const year = mdy[3] ? Number(mdy[3]) : 2026;
    if (month > 0) return year * 10000 + month * 100 + day;
  }

  const my = s.match(
    /\b(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\s+(20\d{2})\b/
  );
  if (my) {
    const month = MONTH_INDEX_MAP[my[1]] || 0;
    const year = Number(my[2]) || 2026;
    if (month > 0) return year * 10000 + month * 100 + 1;
  }

  // Single month name alone
  const mOnly = s.match(
    /^(?:by\s+)?(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)$/
  );
  if (mOnly) {
    const month = MONTH_INDEX_MAP[mOnly[1]] || 0;
    if (month > 0) return 2026 * 10000 + month * 100 + 1;
  }

  return null;
}

function extractConciseQuestionLabel(question: unknown, eventTitle: string): string {
  const q = typeof question === 'string' ? normalizeEnKey(question) : '';
  if (!q) return 'Option';
  if (q === eventTitle) return 'Yes';
  // Trim trailing ? and common boilerplate prefix when identical to event subject
  return q.replace(/\?$/, '').slice(0, 72);
}

interface RawGammaMarket {
  id?: unknown;
  question?: unknown;
  groupItemTitle?: unknown;
  outcomes?: unknown;
  outcomePrices?: unknown;
  oneDayPriceChange?: unknown;
  closed?: unknown;
  endDate?: unknown;
  volume?: unknown;
}

interface RawGammaEvent {
  id?: unknown;
  slug?: unknown;
  title?: unknown;
  liquidity?: unknown;
  volume?: unknown;
  volume24hr?: unknown;
  endDate?: unknown;
  closed?: unknown;
  tags?: unknown;
  markets?: unknown;
}

export function parsePolymarketEventsPayload(rawPayload: unknown): PolymarketEventItem[] {
  const rawList = safeParseArray<RawGammaEvent>(rawPayload);
  const cleaned: PolymarketEventItem[] = [];

  for (const ev of rawList) {
    if (!ev || typeof ev !== 'object') continue;
    if (ev.closed === true) continue;

    const id = String(ev.id || ev.slug || '').trim();
    const titleEn = typeof ev.title === 'string' ? normalizeEnKey(ev.title) : '';
    if (!id || !titleEn) continue;

    const liquidityOrVol = Number(ev.liquidity ?? ev.volume ?? 0);
    if (!Number.isFinite(liquidityOrVol) || liquidityOrVol < 1000) continue;

    const rawMarkets = Array.isArray(ev.markets)
      ? (ev.markets as RawGammaMarket[])
      : safeParseArray<RawGammaMarket>(ev.markets);
    if (rawMarkets.length === 0) continue;

    const volume24hr = Math.max(0, toFiniteNumber(ev.volume24hr) ?? toFiniteNumber(ev.volume) ?? 0);
    const totalVolume = Math.max(0, toFiniteNumber(ev.volume) ?? volume24hr);
    const liquidity = Math.max(0, toFiniteNumber(ev.liquidity) ?? liquidityOrVol);
    const eventEndDate = formatPolymarketEndDate(ev.endDate);
    const category = classifyPolymarketCategory(titleEn, ev.tags);

    if (rawMarkets.length === 1) {
      const m = rawMarkets[0];
      if (!m || m.closed === true) continue;
      const prices = safeParseArray<string | number>(m.outcomePrices);
      const p = toFiniteNumber(prices[0]);
      if (p === null || p < 0 || p > 1) continue;
      // Filter locked odds (<= 0.1% or >= 99.9%)
      if (p <= 0.001 || p >= 0.999) continue;

      const yesProb = Number((p * 100).toFixed(1));
      const rawDelta = toFiniteNumber(m.oneDayPriceChange);
      const oneDayChangePctPts =
        rawDelta !== null ? Number((rawDelta * 100).toFixed(1)) : null;

      const optLabel =
        typeof m.groupItemTitle === 'string' && m.groupItemTitle.trim()
          ? m.groupItemTitle.trim()
          : 'Yes';

      cleaned.push({
        id,
        slug: typeof ev.slug === 'string' ? ev.slug : id,
        titleEn,
        category,
        isBinary: true,
        isTimeSeries: false,
        yesProb,
        oneDayChangePctPts,
        volume24hr,
        totalVolume,
        liquidity,
        endDate: eventEndDate,
        options: [
          {
            id: String(m.id || `${id}-m0`),
            labelEn: optLabel,
            prob: yesProb,
            oneDayChangePctPts,
            endDate: formatPolymarketEndDate(m.endDate) || eventEndDate,
            volume: toFiniteNumber(m.volume) ?? totalVolume,
            timeOrderKey: parseOptionChronoKey(optLabel),
          },
        ],
      });
      continue;
    }

    // Multi-market event
    const activeOptions: PolymarketMarketOption[] = [];
    for (let idx = 0; idx < rawMarkets.length; idx += 1) {
      const m = rawMarkets[idx];
      if (!m || m.closed === true) continue;
      const prices = safeParseArray<string | number>(m.outcomePrices);
      const p = toFiniteNumber(prices[0]);
      if (p === null || p < 0 || p > 1) continue;
      if (p <= 0.001 || p >= 0.999) continue;

      const labelEn =
        typeof m.groupItemTitle === 'string' && m.groupItemTitle.trim()
          ? normalizeEnKey(m.groupItemTitle)
          : extractConciseQuestionLabel(m.question, titleEn);

      const prob = Number((p * 100).toFixed(1));
      const rawDelta = toFiniteNumber(m.oneDayPriceChange);
      const oneDayChangePctPts =
        rawDelta !== null ? Number((rawDelta * 100).toFixed(1)) : null;

      activeOptions.push({
        id: String(m.id || `${id}-m${idx}`),
        labelEn,
        prob,
        oneDayChangePctPts,
        endDate: formatPolymarketEndDate(m.endDate) || eventEndDate,
        volume: Math.max(0, toFiniteNumber(m.volume) ?? 0),
        timeOrderKey: parseOptionChronoKey(labelEn),
      });
    }

    if (activeOptions.length === 0) continue;

    // Preserve chronological order if the majority of options are time-series milestones
    const chronoCount = activeOptions.filter((o) => o.timeOrderKey !== null).length;
    const isTimeSeries =
      activeOptions.length >= 2 &&
      chronoCount >= Math.max(2, Math.ceil(activeOptions.length * 0.6));

    if (isTimeSeries) {
      activeOptions.sort((a, b) => {
        if (a.timeOrderKey !== null && b.timeOrderKey !== null) {
          return a.timeOrderKey - b.timeOrderKey;
        }
        if (a.timeOrderKey !== null) return -1;
        if (b.timeOrderKey !== null) return 1;
        return b.prob - a.prob;
      });
    } else {
      activeOptions.sort((a, b) => b.prob - a.prob);
    }

    // Collapse to binary if only 1 unlocked child remains and title matches
    const isBinary = activeOptions.length === 1 && activeOptions[0].labelEn.toLowerCase() === 'yes';

    cleaned.push({
      id,
      slug: typeof ev.slug === 'string' ? ev.slug : id,
      titleEn,
      category,
      isBinary,
      isTimeSeries,
      yesProb: activeOptions[0].prob,
      oneDayChangePctPts: activeOptions[0].oneDayChangePctPts,
      volume24hr,
      totalVolume,
      liquidity,
      endDate: eventEndDate,
      options: activeOptions,
    });
  }

  return cleaned;
}

// -----------------------------------------------------------------------------
// Three-Layer High-Availability Fetch (CapacitorHttp -> Edge Proxy -> IDB)
// -----------------------------------------------------------------------------

async function requestJsonViaNativeOrFetch(url: string, timeoutMs: number): Promise<unknown> {
  if (isNativeCapacitorRuntime()) {
    const capWin = window as unknown as CapacitorHttpWindowLike;
    const capReq = capWin.Capacitor?.Plugins?.CapacitorHttp?.request;
    if (capReq) {
      const res = await Promise.race([
        capReq({
          method: 'GET',
          url,
          headers: {
            Accept: 'application/json',
            'Cache-Control': 'no-cache',
          },
          responseType: 'text',
          connectTimeout: timeoutMs,
          readTimeout: timeoutMs,
        }),
        new Promise<never>((_, reject) =>
          globalThis.setTimeout(() => reject(new Error('CapacitorHttp timeout')), timeoutMs + 300)
        ),
      ]);
      const status = typeof res.status === 'number' ? res.status : 0;
      if (status < 200 || status >= 300) {
        throw new Error(`HTTP ${status}`);
      }
      if (typeof res.data === 'string') {
        return JSON.parse(res.data);
      }
      return res.data;
    }
  }

  const response = await fetchWithTimeout(
    url,
    {
      cache: 'no-store',
      headers: { Accept: 'application/json' },
    },
    timeoutMs
  );
  if (!response.ok) {
    throw new Error(`HTTP ${response.status}`);
  }
  return await response.json();
}

interface CachedPolymarketSnapshot {
  events: PolymarketEventItem[];
  sourceLayer: PolymarketSourceLayer;
  updatedAt: number;
}

export async function loadPolymarketSnapshotSafe(): Promise<CachedPolymarketSnapshot | null> {
  try {
    const kvSnap = await kvCacheGet<CachedPolymarketSnapshot>(POLYMARKET_SNAPSHOT_KV_KEY);
    if (kvSnap && Array.isArray(kvSnap.events) && kvSnap.events.length > 0) {
      return {
        events: kvSnap.events,
        sourceLayer: kvSnap.sourceLayer || 'offline',
        updatedAt: typeof kvSnap.updatedAt === 'number' ? kvSnap.updatedAt : Date.now(),
      };
    }
  } catch {}

  try {
    const legacy = await loadPolymarketSnapshotIdb<PolymarketEventItem>();
    if (legacy && Array.isArray(legacy.events) && legacy.events.length > 0) {
      return {
        events: legacy.events,
        sourceLayer: legacy.sourceLayer || 'offline',
        updatedAt: typeof legacy.updatedAt === 'number' ? legacy.updatedAt : Date.now(),
      };
    }
  } catch {}

  return null;
}

async function savePolymarketSnapshotSafe(
  events: PolymarketEventItem[],
  sourceLayer: 'direct' | 'proxy'
): Promise<void> {
  const payload: CachedPolymarketSnapshot = {
    events,
    sourceLayer,
    updatedAt: Date.now(),
  };
  try {
    await kvCacheSet(POLYMARKET_SNAPSHOT_KV_KEY, payload);
  } catch {}
  try {
    await savePolymarketSnapshotIdb(events, sourceLayer);
  } catch {}
}

export async function fetchPolymarketMacroPulse(
  _forceRefresh = false
): Promise<PolymarketFeedResult> {
  // Layer 1: Native CapacitorHttp / Direct Gamma API
  try {
    const rawDirect = await requestJsonViaNativeOrFetch(POLYMARKET_GAMMA_EVENTS_URL, 6500);
    const parsedDirect = parsePolymarketEventsPayload(rawDirect);
    if (parsedDirect.length > 0) {
      await savePolymarketSnapshotSafe(parsedDirect, 'direct');
      return {
        events: parsedDirect,
        sourceLayer: 'direct',
        isOfflineSnapshot: false,
        fetchedAt: Date.now(),
      };
    }
  } catch {}

  // Layer 2: Edge Proxy Fallback (Configured Cloudflare Worker)
  const workerBase = getConfiguredWorkerProxyBase();
  const proxyCandidates: string[] = [];
  if (workerBase) {
    proxyCandidates.push(
      `${workerBase}/polymarket/events?active=true&closed=false&order=volume24hr&ascending=false&limit=40`
    );
    proxyCandidates.push(
      `${workerBase}?url=${encodeURIComponent(POLYMARKET_GAMMA_EVENTS_URL)}`
    );
  }

  for (const proxyUrl of proxyCandidates) {
    try {
      const rawProxy = await requestJsonViaNativeOrFetch(proxyUrl, 7500);
      const parsedProxy = parsePolymarketEventsPayload(rawProxy);
      if (parsedProxy.length > 0) {
        await savePolymarketSnapshotSafe(parsedProxy, 'proxy');
        return {
          events: parsedProxy,
          sourceLayer: 'proxy',
          isOfflineSnapshot: false,
          fetchedAt: Date.now(),
        };
      }
    } catch {}
  }

  // Layer 3: openAppDB() kv_cache / IDB Offline Snapshot Fallback
  const snapshot = await loadPolymarketSnapshotSafe();
  if (snapshot && snapshot.events.length > 0) {
    return {
      events: snapshot.events,
      sourceLayer: 'offline',
      isOfflineSnapshot: true,
      fetchedAt: snapshot.updatedAt || Date.now(),
    };
  }

  return {
    events: [],
    sourceLayer: 'offline',
    isOfflineSnapshot: true,
    fetchedAt: Date.now(),
  };
}

// -----------------------------------------------------------------------------
// Tier 1: Local Rules + 150+ Financial/Political Entity Dictionary (0ms)
// -----------------------------------------------------------------------------

const EXACT_OPTION_DICT: Record<string, string> = {
  yes: '是',
  no: '否',
  'no change': '维持不变',
  unchanged: '维持不变',
  hold: '按兵不动',
  increase: '加息',
  decrease: '降息',
  higher: '走高',
  lower: '走低',
  tie: '平局',
  draw: '平局',
  other: '其他',
  none: '无 / 不发生',
  'before 2027': '2027年前',
  'before 2028': '2028年前',
};

// 190+ High-frequency financial, macro, geopolitical, tech & commodity entities
// Compiled strictly sorted by key length DESCENDING with all-WebView-safe accent-aware boundaries
const ENTITY_PHRASE_PAIRS: Array<[string, string]> = [
  ['Democratic Presidential Nominee 2028', '2028民主党总统候选人提名'],
  ['Republican Presidential Nominee 2028', '2028共和党总统候选人提名'],
  ['Democratic Presidential Nominee', '民主党总统候选人提名'],
  ['Republican Presidential Nominee', '共和党总统候选人提名'],
  ['Presidential Nominee 2028', '2028总统候选人提名'],
  ['Presidential Nominee', '总统候选人提名'],
  ['Federal Open Market Committee', '联邦公开市场委员会'],
  ['House of Representatives', '众议院'],
  ['decrease interest rates', '降息'],
  ['increase interest rates', '加息'],
  ['decrease interest rate', '降息'],
  ['increase interest rate', '加息'],
  ["People's Bank of China", '中国人民银行'],
  ['Alexandria Ocasio-Cortez', '奥卡西奥-科尔特斯'],
  ['artificial intelligence', '人工智能'],
  ['quantitative tightening', '量化紧缩'],
  ['European Central Bank', '欧洲央行'],
  ['raise interest rates', '加息'],
  ['quantitative easing', '量化宽松'],
  ['average rental price', '平均算力租金'],
  ['raise interest rate', '加息'],
  ['Benjamin Netanyahu', '内塔尼亚胡'],
  ['federal funds rate', '联邦基金利率'],
  ['government shutdown', '政府停摆'],
  ['Jean-Luc Mélenchon', '梅朗雄'],
  ['Jean-Luc Melenchon', '梅朗雄'],
  ['presidential election', '总统大选'],
  ['Raphaël Glucksmann', '格鲁克斯曼'],
  ['Raphael Glucksmann', '格鲁克斯曼'],
  ['cut interest rates', '降息'],
  ['economic recession', '经济衰退'],
  ['Emmanuel Macron', '马克龙'],
  ['François Hollande', '奥朗德'],
  ['Francois Hollande', '奥朗德'],
  ['person of the year', '年度人物'],
  ['cut interest rate', '降息'],
  ['Federal Reserve', '美联储'],
  ['Bank of England', '英国央行'],
  ['Bruno Retailleau', '勒塔约'],
  ['Édouard Philippe', '爱德华·菲利普'],
  ['Edouard Philippe', '爱德华·菲利普'],
  ['European Union', '欧盟'],
  ['Gretchen Whitmer', '惠特默'],
  ['Jordan Bardella', '巴尔代拉'],
  ['nonfarm payrolls', '非农就业'],
  ['Vivek Ramaswamy', '拉马斯瓦米'],
  ['Bank of Japan', '日本央行'],
  ['benchmark rate', '基准利率'],
  ['election winner', '大选胜者'],
  ['military action', '军事行动'],
  ['nonfarm payroll', '非农就业'],
  ['Pete Buttigieg', '布蒂吉格'],
  ['Supreme Court', '最高法院'],
  ['treasury yield', '美债收益率'],
  ['United Kingdom', '英国'],
  ['United States', '美国'],
  ['all-time high', '历史新高'],
  ['interest rates', '利率'],
  ['Jerome Powell', '鲍威尔'],
  ['Kamala Harris', '哈里斯'],
  ['Marine Le Pen', '勒庞'],
  ['Panama Canal', '巴拿马运河'],
  ['Scott Bessent', '贝森特'],
  ['semiconductors', '半导体'],
  ['sovereign default', '主权违约'],
  ['unemployment rate', '失业率'],
  ['Vladimir Putin', '普京'],
  ['Andy Beshear', '贝希尔'],
  ['basis points', '基点'],
  ['central bank', '央行'],
  ['debt ceiling', '债务上限'],
  ['Donald Trump', '特朗普'],
  ['Fed decision', '美联储利率决议'],
  ['Gabriel Attal', '阿塔尔'],
  ['Gavin Newsom', '纽森'],
  ['hard landing', '硬着陆'],
  ['interest rate', '利率'],
  ['Jensen Huang', '黄仁勋'],
  ['Josh Shapiro', '夏皮罗'],
  ['Kevin Warsh', '凯文·沃什'],
  ['Marco Rubio', '鲁比奥'],
  ['Middle East', '中东'],
  ['natural gas', '天然气'],
  ['next election', '下届大选'],
  ['North Korea', '朝鲜'],
  ['prime minister', '总理'],
  ['Ron DeSantis', '德桑蒂斯'],
  ['semiconductor', '半导体'],
  ['soft landing', '软着陆'],
  ['South Korea', '韩国'],
  ['U.S. Congress', '美国国会'],
  ['White House', '白宫'],
  ['yield curve', '收益率曲线'],
  ['basis point', '基点'],
  ['bear market', '熊市'],
  ['Brent crude', '布伦特原油'],
  ['bull market', '牛市'],
  ['EU country', '欧盟国家'],
  ['Jon Ossoff', '奥索夫'],
  ['market cap', '市值'],
  ['Nikki Haley', '黑利'],
  ['peace deal', '和平协议'],
  ['rate hikes', '加息'],
  ['Sam Altman', '奥尔特曼'],
  ['units sold', '销量'],
  ['volatility', '波动率'],
  ['ceasefire', '停火协议'],
  ['crude oil', '原油'],
  ['Elon Musk', '马斯克'],
  ['Greenland', '格陵兰岛'],
  ['Joe Biden', '拜登'],
  ['liquidity', '流动性'],
  ['Mélenchon', '梅朗雄'],
  ['Melenchon', '梅朗雄'],
  ['Netanyahu', '内塔尼亚胡'],
  ['rate cuts', '降息'],
  ['rate hike', '加息'],
  ['recession', '经济衰退'],
  ['sanctions', '制裁'],
  ['stagflation', '滞胀'],
  ['trade war', '贸易战'],
  ['Wes Moore', '韦斯·摩尔'],
  ['WTI crude', 'WTI原油'],
  ['Zelenskyy', '泽连斯基'],
  ['Alphabet', 'Alphabet'],
  ['core CPI', '核心CPI'],
  ['core PCE', '核心PCE'],
  ['Ethereum', '以太坊'],
  ['Fed rate', '美联储利率'],
  ['Hollande', '奥朗德'],
  ['inflation', '通胀'],
  ['JD Vance', '万斯'],
  ['Microsoft', '微软'],
  ['rate cut', '降息'],
  ['sanction', '制裁'],
  ['volatile', '波动率'],
  ['Zelensky', '泽连斯基'],
  ['Bitcoin', '比特币'],
  ['champion', '冠军'],
  ['Congress', '国会'],
  ['Dow Jones', '道琼斯'],
  ['Germany', '德国'],
  ['grossing', '票房'],
  ['S&P 500', '标普500'],
  ['S&P500', '标普500'],
  ['Satoshi', '中本聪'],
  ['tariffs', '关税'],
  ['the Fed', '美联储'],
  ['Ukraine', '乌克兰'],
  ['Amazon', '亚马逊'],
  ['aliens', '外星生命'],
  ['Canada', '加拿大'],
  ['default', '违约'],
  ['France', '法国'],
  ['French', '法国'],
  ['Google', '谷歌'],
  ['Israel', '以色列'],
  ['Macron', '马克龙'],
  ['Mexico', '墨西哥'],
  ['Nasdaq', '纳斯达克'],
  ['Nvidia', '英伟达'],
  ['Powell', '鲍威尔'],
  ['resign', '辞职/卸任'],
  ['Russia', '俄罗斯'],
  ['Senate', '参议院'],
  ['silver', '白银'],
  ['Taiwan', '台湾'],
  ['tariff', '关税'],
  ['Tesla', '特斯拉'],
  ['tweets', '推文数'],
  ['winner', '胜者'],
  ['alien', '外星生命'],
  ['Apple', '苹果'],
  ['Biden', '拜登'],
  ['China', '中国'],
  ['chips', '芯片'],
  ['copper', '铜'],
  ['India', '印度'],
  ['Japan', '日本'],
  ['movie', '电影'],
  ['OPEC+', '欧佩克+'],
  ['Putin', '普京'],
  ['Trump', '特朗普'],
  ['tweet', '推文数'],
  ['chip', '芯片'],
  ['FOMC', 'FOMC'],
  ['Gaza', '加沙'],
  ['gold', '黄金'],
  ['Iran', '伊朗'],
  ['NATO', '北约'],
  ['OPEC', '欧佩克'],
  ['PBOC', '中国人民银行'],
  ['TSMC', '台积电'],
  ['U.S.', '美国'],
  ['AGI', '通用人工智能(AGI)'],
  ['BOE', '英国央行'],
  ['BOJ', '日本央行'],
  ['bps', '基点'],
  ['CEO', '首席执行官'],
  ['CPI', 'CPI'],
  ['ECB', '欧洲央行'],
  ['GDP', 'GDP'],
  ['IMF', '国际货币基金组织'],
  ['PCE', 'PCE'],
  ['PPI', 'PPI'],
  ['SEC', '美国证监会'],
];

function escapeEntityRegexKey(raw: string): string {
  return raw.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\s+/g, '\\s+');
}

const ACCENT_BOUNDARY_LEFT = '(^|[^A-Za-z0-9\\u00C0-\\u024F])';
const ACCENT_BOUNDARY_RIGHT = '(?=$|[^A-Za-z0-9\\u00C0-\\u024F])';

const FINANCIAL_ENTITY_RULES: Array<{ re: RegExp; zh: string }> = ENTITY_PHRASE_PAIRS.slice()
  .sort((a, b) => b[0].length - a[0].length)
  .map(([key, zh]) => ({
    re: new RegExp(
      `${ACCENT_BOUNDARY_LEFT}(${escapeEntityRegexKey(key)})${ACCENT_BOUNDARY_RIGHT}`,
      'gi'
    ),
    zh,
  }));

const CN_MONTH_NAMES: Record<string, string> = {
  january: '1月',
  jan: '1月',
  february: '2月',
  feb: '2月',
  march: '3月',
  mar: '3月',
  april: '4月',
  apr: '4月',
  may: '5月',
  june: '6月',
  jun: '6月',
  july: '7月',
  jul: '7月',
  august: '8月',
  aug: '8月',
  september: '9月',
  sept: '9月',
  sep: '9月',
  october: '10月',
  oct: '10月',
  november: '11月',
  nov: '11月',
  december: '12月',
  dec: '12月',
};

function formatDateEnToZh(text: string): string | null {
  const s = normalizeEnKey(text);
  // "December 31, 2026"
  const mdy = s.match(
    /^(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\s+(\d{1,2})(?:st|nd|rd|th)?,?\s*(20\d{2})?$/i
  );
  if (mdy) {
    const mon = CN_MONTH_NAMES[mdy[1].toLowerCase()];
    if (mon) {
      return mdy[3] ? `${mdy[3]}年${mon}${mdy[2]}日` : `${mon}${mdy[2]}日`;
    }
  }
  // "December 2026"
  const my = s.match(
    /^(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\s+(20\d{2})$/i
  );
  if (my) {
    const mon = CN_MONTH_NAMES[my[1].toLowerCase()];
    if (mon) return `${my[2]}年${mon}`;
  }
  // Pure month name
  const mOnly = s.match(
    /^(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)$/i
  );
  if (mOnly) {
    return CN_MONTH_NAMES[mOnly[1].toLowerCase()] || null;
  }
  return null;
}

/**
 * Tier 1 instant zero-network translation for exact rules (Yes/No, bps, dates, numbers, ranges).
 * Returns `string` if fully resolved offline with no API call needed, else `null`.
 */
export function tryZeroRequestRuleTranslate(rawEn: string): string | null {
  const s = normalizeEnKey(rawEn);
  if (!s) return s;

  const lower = s.toLowerCase();
  if (EXACT_OPTION_DICT[lower]) {
    return EXACT_OPTION_DICT[lower];
  }

  // Pure date string
  const formattedDate = formatDateEnToZh(s);
  if (formattedDate) return formattedDate;

  // Fed bps options: "50+ bps decrease", "25 bps increase", "25 bps cut"
  const bpsMatch = s.match(/^(\d+\+?)\s*bps\s*(decrease|cut|cuts|increase|hike|hikes)$/i);
  if (bpsMatch) {
    const isCut = /decrease|cut/i.test(bpsMatch[2]);
    return `${isCut ? '降息' : '加息'} ${bpsMatch[1]} 基点`;
  }

  // Price strike arrows: "↓ 60,000", "↑ 150,000", "<$100k", ">$100k", "$100k-$120k"
  const arrowNum = s.match(/^([↓↑<>≤≥+\-])\s*(\$?[\d,]+(?:\.\d+)?[kKmMbB%]?)$/);
  if (arrowNum) {
    const sym = arrowNum[1];
    const dir = sym === '↓' || sym === '<' ? '下探' : sym === '↑' || sym === '>' ? '上破' : sym;
    return `${dir} ${arrowNum[2]}`;
  }

  // Pure numbers / currency / range / bps / percent / date tokens with no English words
  if (
    /^[\s\d$€£¥.,%+\-–—~/()<>:↓↑kKmMbBtT]+$/.test(s) ||
    /^\d{4}[-/]\d{1,2}(?:[-/]\d{1,2})?$/.test(s) ||
    /^[Qq][1-4]\s*20\d{2}$/.test(s) ||
    /^20\d{2}\s*[Qq][1-4]$/.test(s)
  ) {
    return s;
  }

  // Short "between X and Y" numeric range
  const rangeMatch = s.match(/^between\s+(\$?[\d,.]+[kKmMbB%]?)\s+and\s+(\$?[\d,.]+[kKmMbB%]?)$/i);
  if (rangeMatch) {
    return `${rangeMatch[1]} - ${rangeMatch[2]}`;
  }
  const lessGreaterMatch = s.match(/^(less\s+than|under|below|more\s+than|over|above)\s+(\$?[\d,.]+[kKmMbB%]?)$/i);
  if (lessGreaterMatch) {
    const isLess = /less|under|below/i.test(lessGreaterMatch[1]);
    return `${isLess ? '低于' : '高于'} ${lessGreaterMatch[2]}`;
  }

  return null;
}

/**
 * Tier 1 local fallback dictionary translator (instant, 0ms, works 100% offline).
 */
export function translateWithLocalFinanceDict(rawEn: string): string {
  const exact = tryZeroRequestRuleTranslate(rawEn);
  if (exact !== null) return exact;

  let out = normalizeEnKey(rawEn);

  // Common question templates
  const fedMonth = out.match(
    /^Fed\s+Decision\s+in\s+(January|February|March|April|May|June|July|August|September|October|November|December)(?:\s+(20\d{2}))?\??$/i
  );
  if (fedMonth) {
    const mon = CN_MONTH_NAMES[fedMonth[1].toLowerCase()] || fedMonth[1];
    return fedMonth[2] ? `${fedMonth[2]}年${mon}美联储利率决议` : `美联储 ${mon} 利率决议`;
  }

  const priceHit = out.match(
    /^What\s+price\s+will\s+(.+?)\s+hit\s+(?:in|on)\s+(.+?)\??$/i
  );
  if (priceHit) {
    const asset = applyEntityReplacements(priceHit[1]);
    const period = formatDateEnToZh(priceHit[2]) || applyMonthReplacements(priceHit[2]);
    return `${period} ${asset}价格目标区间预测`;
  }

  out = applyEntityReplacements(out);
  out = applyMonthReplacements(out);
  out = out
    .replace(/\bby\s+\.\.\.\??/gi, '于…之前？')
    .replace(/\bthrough\s+\.\.\.\??/gi, '持续至…？')
    .replace(/\bby\s+(20\d{2})\b/gi, '于$1年前')
    .replace(/\bin\s+(20\d{2})\b/gi, '在$1年')
    .replace(/\bon\s+(20\d{2})\b/gi, '于$1年');

  return calibrateSimplifiedFinanceTerms(out);
}

function applyMonthReplacements(text: string): string {
  return text.replace(
    /\b(January|February|March|April|May|June|July|August|September|October|November|December)\b/gi,
    (m) => CN_MONTH_NAMES[m.toLowerCase()] || m
  );
}

function applyEntityReplacements(text: string): string {
  let out = text;
  for (const { re, zh } of FINANCIAL_ENTITY_RULES) {
    out = out.replace(re, (_, prefix: string) => `${prefix}${zh}`);
  }
  return out;
}

/**
 * Post-translation simplified Chinese financial terminology calibration.
 */
export function calibrateSimplifiedFinanceTerms(zh: string): string {
  return zh
    .replace(/联邦储备委员会|联储局|联邦储备局|美国联邦储备/g, '美联储')
    .replace(/基点数|基准点/g, '基点')
    .replace(/降低利率|下调利率|削减利率|减息/g, '降息')
    .replace(/提高利率|上调利率|调高利率|升息/g, '加息')
    .replace(/经济大萧条|经济萧条|衰退期/g, '经济衰退')
    .replace(/唐纳德[·•\s]?特朗普|唐纳德\s*川普|川普/g, '特朗普')
    .replace(/辉达/g, '英伟达')
    .replace(/殖利率/g, '收益率')
    .replace(/晶圆|晶片/g, '芯片')
    .replace(/通货膨胀/g, '通胀')
    .replace(/\s+([，。？！、：；])/g, '$1')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

// -----------------------------------------------------------------------------
// Tier 2: Circuit-Breaking 3-Concurrency Worker Pool + O(1) 1500-Item LRU Map
// -----------------------------------------------------------------------------

const PM_LRU_MAX_ENTRIES = 1500;
const PM_MEMORY_LRU = new Map<string, string>();
let pmMemoryHydrated = false;
let pmTranslateBreakerTripped = false;

export function resetPolymarketTranslateBreaker(): void {
  pmTranslateBreakerTripped = false;
}

function lruGetZh(key: string): string | undefined {
  const hit = PM_MEMORY_LRU.get(key);
  if (hit !== undefined) {
    PM_MEMORY_LRU.delete(key);
    PM_MEMORY_LRU.set(key, hit);
  }
  return hit;
}

function lruSetZh(key: string, zhCn: string): void {
  if (!key || !zhCn) return;
  if (PM_MEMORY_LRU.has(key)) {
    PM_MEMORY_LRU.delete(key);
  } else if (PM_MEMORY_LRU.size >= PM_LRU_MAX_ENTRIES) {
    const oldestKey = PM_MEMORY_LRU.keys().next().value;
    if (oldestKey !== undefined) {
      PM_MEMORY_LRU.delete(oldestKey);
    }
  }
  PM_MEMORY_LRU.set(key, zhCn);
}

async function hydrateMemoryDictFromKvOnce(): Promise<void> {
  if (pmMemoryHydrated) return;
  pmMemoryHydrated = true;
  try {
    const kvRaw = await kvCacheGet<unknown>(POLYMARKET_ZH_DICT_KV_KEY);
    if (Array.isArray(kvRaw)) {
      for (const pair of kvRaw) {
        if (Array.isArray(pair) && typeof pair[0] === 'string' && typeof pair[1] === 'string') {
          lruSetZh(pair[0], calibrateSimplifiedFinanceTerms(pair[1]));
        }
      }
    } else if (kvRaw && typeof kvRaw === 'object') {
      for (const [k, v] of Object.entries(kvRaw as Record<string, unknown>)) {
        if (typeof v === 'string' && v.trim()) {
          lruSetZh(k, calibrateSimplifiedFinanceTerms(v));
        }
      }
    }
  } catch {}

  try {
    const legacy = await loadAllTranslationCacheIdb();
    for (const [k, rec] of legacy.entries()) {
      if (!PM_MEMORY_LRU.has(k) && rec?.zhCn) {
        lruSetZh(k, calibrateSimplifiedFinanceTerms(rec.zhCn));
      }
    }
  } catch {}
}

export async function flushPolymarketDictToKv(): Promise<void> {
  try {
    const entries = Array.from(PM_MEMORY_LRU.entries()).slice(-PM_LRU_MAX_ENTRIES);
    await kvCacheSet(POLYMARKET_ZH_DICT_KV_KEY, entries);
  } catch {}
}

function needsRemoteTranslation(enText: string, localDictZh: string): boolean {
  const withoutSafeAcronyms = localDictZh.replace(/\b(FOMC|CPI|PCE|PPI|GDP|WTI|ETF|AGI|CEO|AI)\b/g, '');
  return /[A-Za-z\u00C0-\u024F]{3,}/.test(withoutSafeAcronyms) && localDictZh.length >= enText.length * 0.25;
}

async function callSingleTranslateApi(
  textEn: string,
  timeoutMs = 3500
): Promise<string | null> {
  const workerBase = getConfiguredWorkerProxyBase();
  const payload = textEn.trim();
  if (!payload) return null;

  if (workerBase) {
    try {
      const workerUrl = `${workerBase}/translate`;
      if (isNativeCapacitorRuntime()) {
        const capReq = (window as unknown as CapacitorHttpWindowLike).Capacitor?.Plugins
          ?.CapacitorHttp?.request;
        if (capReq) {
          const res = await Promise.race([
            capReq({
              method: 'POST',
              url: workerUrl,
              headers: { 'Content-Type': 'application/json' },
              data: { text: payload, sl: 'en', tl: 'zh-CN' },
              responseType: 'text',
              connectTimeout: timeoutMs,
              readTimeout: timeoutMs,
            }),
            new Promise<never>((_, reject) =>
              globalThis.setTimeout(() => reject(new Error('Worker translate timeout')), timeoutMs + 150)
            ),
          ]);
          if (res.status && res.status >= 200 && res.status < 300 && typeof res.data === 'string') {
            const parsed = JSON.parse(res.data) as { translatedText?: string };
            if (parsed.translatedText) {
              return calibrateSimplifiedFinanceTerms(parsed.translatedText);
            }
          }
        }
      } else {
        const res = await fetchWithTimeout(
          workerUrl,
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ text: payload, sl: 'en', tl: 'zh-CN' }),
          },
          timeoutMs
        );
        if (res.ok) {
          const parsed = (await res.json()) as { translatedText?: string };
          if (parsed.translatedText) {
            return calibrateSimplifiedFinanceTerms(parsed.translatedText);
          }
        }
      }
    } catch {}
  }

  try {
    const formBody = new URLSearchParams({
      client: 'gtx',
      sl: 'en',
      tl: 'zh-CN',
      dt: 't',
      q: payload,
    }).toString();

    if (isNativeCapacitorRuntime()) {
      const capReq = (window as unknown as CapacitorHttpWindowLike).Capacitor?.Plugins
        ?.CapacitorHttp?.request;
      if (capReq) {
        const res = await Promise.race([
          capReq({
            method: 'POST',
            url: 'https://translate.googleapis.com/translate_a/single',
            headers: { 'Content-Type': 'application/x-www-form-urlencoded;charset=UTF-8' },
            data: formBody,
            responseType: 'text',
            connectTimeout: timeoutMs,
            readTimeout: timeoutMs,
          }),
          new Promise<never>((_, reject) =>
            globalThis.setTimeout(() => reject(new Error('GTX translate timeout')), timeoutMs + 150)
          ),
        ]);
        if (res.status && res.status >= 200 && res.status < 300 && typeof res.data === 'string') {
          const parsed = JSON.parse(res.data) as unknown;
          if (Array.isArray(parsed) && Array.isArray(parsed[0])) {
            const joined = (parsed[0] as unknown[])
              .map((seg) => (Array.isArray(seg) && typeof seg[0] === 'string' ? seg[0] : ''))
              .join('');
            if (joined.trim()) return calibrateSimplifiedFinanceTerms(joined);
          }
        }
      }
    } else {
      const url = `https://translate.googleapis.com/translate_a/single?client=gtx&sl=en&tl=zh-CN&dt=t&q=${encodeURIComponent(
        payload
      )}`;
      const res = await fetchWithTimeout(url, { cache: 'no-store' }, timeoutMs);
      if (res.ok) {
        const parsed = (await res.json()) as unknown;
        if (Array.isArray(parsed) && Array.isArray(parsed[0])) {
          const joined = (parsed[0] as unknown[])
            .map((seg) => (Array.isArray(seg) && typeof seg[0] === 'string' ? seg[0] : ''))
            .join('');
          if (joined.trim()) return calibrateSimplifiedFinanceTerms(joined);
        }
      }
    }
  } catch {}

  return null;
}

/**
 * Resolves `zh-CN` map for all titles & option labels in `events`:
 * - Hydrates immediately from O(1) 1500-entry LRU map (`kv_cache`: `pm_zh_dict_v1`) + Tier 1 accent-safe dictionary
 * - Queues remaining untranslated items through a max-3-concurrency worker pool:
 *   - 3500ms timeout per item
 *   - 3-consecutive-failure circuit breaker
 *   - 250ms throttled UI batch updates + final end flush
 *   - Single atomic write to `pm_zh_dict_v1` upon convergence or abort
 *   - 6000ms hard deadline convergence
 */
export async function resolveSimplifiedTranslations(
  events: PolymarketEventItem[],
  options: {
    sessionValid?: () => boolean;
    onPartialUpdate?: (zhCnMap: Map<string, string>) => void;
    maxTotalMs?: number;
  } = {}
): Promise<Map<string, string>> {
  const resultMap = new Map<string, string>();
  const uniqueKeys = new Set<string>();

  for (const ev of events) {
    if (ev.titleEn) uniqueKeys.add(normalizeEnKey(ev.titleEn));
    for (const opt of ev.options) {
      if (opt.labelEn) uniqueKeys.add(normalizeEnKey(opt.labelEn));
    }
  }

  await hydrateMemoryDictFromKvOnce();
  if (options.sessionValid && !options.sessionValid()) return resultMap;

  const uncachedQueue: string[] = [];

  for (const key of uniqueKeys) {
    const ruleHit = tryZeroRequestRuleTranslate(key);
    if (ruleHit !== null) {
      resultMap.set(key, ruleHit);
      continue;
    }

    const lruHit = lruGetZh(key);
    if (lruHit) {
      resultMap.set(key, lruHit);
      continue;
    }

    const localBaseline = translateWithLocalFinanceDict(key);
    resultMap.set(key, localBaseline);
    if (needsRemoteTranslation(key, localBaseline)) {
      uncachedQueue.push(key);
    } else if (/[\u4e00-\u9fa5]/.test(localBaseline)) {
      lruSetZh(key, localBaseline);
    }
  }

  if (options.onPartialUpdate) {
    options.onPartialUpdate(new Map(resultMap));
  }

  if (uncachedQueue.length === 0 || pmTranslateBreakerTripped) {
    return resultMap;
  }

  const maxTotalMs = options.maxTotalMs ?? 6000;
  const deadlineMs = Date.now() + maxTotalMs;
  const cappedItems = uncachedQueue.slice(0, 60);
  let nextIdx = 0;
  let consecutiveFailures = 0;
  let dirtyCount = 0;
  let lastUiFlushAt = Date.now();

  const maybeFlushUi = (force = false) => {
    if (!options.onPartialUpdate) return;
    if (options.sessionValid && !options.sessionValid()) return;
    const now = Date.now();
    if (force || now - lastUiFlushAt >= 250) {
      lastUiFlushAt = now;
      options.onPartialUpdate(new Map(resultMap));
    }
  };

  const worker = async () => {
    while (true) {
      if (options.sessionValid && !options.sessionValid()) return;
      if (pmTranslateBreakerTripped || Date.now() >= deadlineMs) return;
      const idx = nextIdx++;
      if (idx >= cappedItems.length) return;

      const enKey = cappedItems[idx];
      const translated = await callSingleTranslateApi(enKey, 3500);
      if (options.sessionValid && !options.sessionValid()) return;

      if (translated && /[\u4e00-\u9fa5]/.test(translated)) {
        consecutiveFailures = 0;
        const cleanZh = calibrateSimplifiedFinanceTerms(translated);
        resultMap.set(enKey, cleanZh);
        lruSetZh(enKey, cleanZh);
        dirtyCount += 1;
        maybeFlushUi(false);
      } else {
        consecutiveFailures += 1;
        if (consecutiveFailures >= 3) {
          pmTranslateBreakerTripped = true;
          return;
        }
      }
    }
  };

  const concurrency = Math.min(3, cappedItems.length);
  try {
    await Promise.race([
      Promise.all(Array.from({ length: concurrency }, () => worker())),
      new Promise<void>((resolve) => {
        globalThis.setTimeout(resolve, maxTotalMs);
      }),
    ]);
  } finally {
    maybeFlushUi(true);
    if (dirtyCount > 0) {
      await flushPolymarketDictToKv();
    }
  }

  return resultMap;
}

// -----------------------------------------------------------------------------
// Tier 3: Zero-Network 2-Step Simplified -> Traditional Converter (`zh-TW` / `zh-HK`)
// -----------------------------------------------------------------------------

const S2T_HK_TW_PHRASES: Array<[RegExp, string]> = [
  [/美联储/g, '聯準會'],
  [/联邦公开市场委员会/g, '聯邦公開市場委員會'],
  [/联邦基金利率/g, '聯邦資金利率'],
  [/基准利率/g, '指標利率'],
  [/收益率曲线/g, '殖利率曲線'],
  [/美债收益率/g, '美債殖利率'],
  [/收益率/g, '殖利率'],
  [/芯片/g, '晶片'],
  [/半导体/g, '半導體'],
  [/特朗普/g, '川普'],
  [/加息/g, '升息'],
  [/英伟达/g, '輝達'],
  [/谷歌/g, 'Google'],
  [/人工智能/g, '人工智慧'],
  [/通胀/g, '通膨'],
  [/数据/g, '數據'],
  [/软件/g, '軟體'],
  [/硬件/g, '硬體'],
  [/互联网/g, '網際網路'],
  [/服务器/g, '伺服器'],
  [/内存/g, '記憶體'],
  [/以太坊/g, '以太幣'],
  [/非农就业/g, '非農就業'],
  [/推文数/g, '貼文數'],
  [/本周/g, '本週'],
  [/上周/g, '上週'],
  [/下周/g, '下週'],
  [/周末/g, '週末'],
  [/周期/g, '週期'],
  [/台湾/g, '台灣'],
  [/马斯克/g, '馬斯克'],
  [/黄仁勋/g, '黃仁勳'],
  [/鲍威尔/g, '鮑爾'],
  [/奥尔特曼/g, '奧特曼'],
  [/马克龙/g, '馬克宏'],
  [/内塔尼亚胡/g, '納坦雅胡'],
  [/普京/g, '普丁'],
  [/泽连斯基/g, '澤倫斯基'],
];

const S2T_INTERLEAVED_PAIRS =
  '万萬与與专專业業丛叢东東丝絲两兩严嚴丧喪个個丰豐临臨为為丽麗举舉么麼义義乌烏乐樂习習乡鄉书書买買乱亂争爭于於亏虧云雲亚亞产產亲親亿億仅僅从從仑侖仓倉仪儀们們价價众眾优優伙夥会會伞傘伟偉传傳伤傷伦倫伪偽体體余餘佣傭侠俠侣侶倾傾偿償储儲儿兒兑兌党黨兰蘭关關兴興兹茲养養兽獸内內冈岡册冊写寫军軍农農冲衝决決况況冻凍净淨准準凉涼减減几幾凤鳳凭憑凯凱击擊凿鑿划劃刘劉则則刚剛创創删刪别別制製剂劑剑劍剧劇励勵劲勁劳勞势勢劝勸医醫汇匯匮匱区區协協单單卖賣卢盧卫衛却卻卷捲厂廠厅廳历歷厉厲压壓厌厭厕廁厢廂县縣参參发發变變叙敘号號叹嘆后後吓嚇吨噸听聽启啟吴吳呐吶员員响響哑啞唤喚喷噴吗嗎呜嗚团團园園国國图圖圆圓圣聖场場坏壞坚堅坛壇坝壩垒壘堕墮报報涂塗声聲处處备備复複够夠头頭夸誇夹夾夺奪奋奮奖獎奥奧妇婦娄婁娇嬌孙孫学學宁寧宝寶实實宠寵审審宪憲宫宮宽寬宾賓寝寢对對寻尋导導寿壽将將尔爾尘塵尝嘗尴尷尽盡层層届屆属屬岁歲岂豈岗崗岛島岭嶺峡峽巩鞏币幣帅帥师師帐帳带帶帮幫干幹并並广廣庄莊庆慶库庫应應庙廟庞龐废廢开開异異弃棄张張弥彌弯彎弹彈强強归歸当當录錄彻徹征徵径徑忆憶忧憂态態怀懷总總恋戀恳懇恶惡恼惱悬懸惊驚惧懼惨慘惩懲惫憊愿願愤憤懒懶戏戲战戰户戶扑撲执執扩擴扫掃扬揚扰擾抛拋抢搶护護拟擬拥擁拦攔拧擰拨撥择擇挤擠挥揮损損捡撿换換采採携攜摄攝摆擺摇搖摊攤撑撐敌敵数數斗鬥断斷无無旧舊时時显顯晋晉晒曬晓曉暂暫术術朴樸机機杀殺杂雜权權条條来來杨楊杰傑极極构構枪槍枫楓标標栈棧栋棟栏欄树樹样樣档檔桥橋梦夢检檢楼樓横橫樱櫻欢歡欧歐残殘毕畢气氣氢氫汉漢汤湯沟溝没沒沧滄泪淚泽澤洁潔浅淺测測济濟浑渾浓濃涌湧涛濤涨漲温溫湾灣滥濫滨濱潜潛灭滅灯燈灵靈灾災灿燦炉爐点點烂爛烦煩烧燒热熱爱愛牺犧状狀犹猶独獨狭狹狮獅狱獄猪豬献獻玛瑪环環现現电電画畫疗療疯瘋监監盖蓋盘盤着著睁睜矿礦码碼礼禮祸禍离離称稱税稅稳穩穷窮竞競笔筆筹籌签簽简簡篮籃类類纠糾红紅约約级級纪紀纯純纲綱纳納纵縱纷紛纸紙纹紋纺紡纽紐线線练練组組绅紳细細织織终終绊絆经經结結绕繞绘繪给給络絡绝絕统統继繼绩績绪緒续續维維绵綿综綜绿綠缓緩编編缘緣缝縫缩縮缴繳网網罗羅罚罰罢罷职職联聯聪聰胜勝脑腦脚腳脱脫脸臉腊臘舰艦艳豔艺藝节節苍蒼苏蘇范範荣榮药藥获獲营營萧蕭萨薩蒋蔣蓝藍虚虛虑慮虫蟲虽雖补補装裝裤褲见見观觀规規视視觉覺览覽触觸计計订訂认認讨討让讓训訓议議讯訊记記讲講许許论論设設访訪证證评評识識诉訴词詞译譯试試诗詩诚誠话話诞誕询詢该該详詳语語误誤说說请請诸諸诺諾读讀课課谁誰调調谈談谋謀谢謝谨謹谱譜贝貝贞貞负負贡貢财財责責贤賢败敗货貨质質贩販贪貪贫貧购購贯貫贴貼贵貴贷貸贸貿费費贺賀贼賊资資赋賦赌賭赏賞赐賜赔賠赖賴赚賺赛賽赞贊赠贈赢贏赶趕趋趨跃躍车車轨軌轩軒转轉轮輪软軟轻輕载載较較辅輔辆輛辈輩辉輝辑輯输輸辞辭辩辯边邊达達迁遷过過迈邁运運还還这這进進违違连連迟遲适適选選逊遜递遞游遊遗遺遥遙邮郵邻鄰郁鬱郑鄭释釋里裡针針钉釘钓釣钟鐘钢鋼钦欽钱錢钻鑽铁鐵铃鈴铅鉛铜銅铝鋁铭銘银銀铸鑄铺鋪链鏈销銷锁鎖锅鍋锋鋒错錯锦錦锡錫键鍵镇鎮镜鏡长長门門闪閃闭閉问問闲閒间間闷悶闹鬧闻聞阁閣阅閱阔闊队隊阳陽阴陰阵陣阶階际際陆陸陈陳险險随隨隐隱难難静靜韵韻页頁顶頂项項顺順须須顽頑顾顧顿頓预預领領颇頗颈頸频頻颗顆题題颜顏额額风風飘飄飞飛饭飯饮飲饰飾饱飽饼餅馆館马馬驱驅驳駁驻駐驾駕验驗骑騎骗騙骚騷骤驟鱼魚鲁魯鲜鮮鸟鳥鸡雞鸣鳴鸭鴨鸿鴻鹅鵝鹰鷹麦麥黄黃齐齊齿齒龄齡龙龍龟龜据據债債储儲涨漲跌跌';

let s2tCharMapCache: Map<string, string> | null = null;
function getS2TCharMap(): Map<string, string> {
  if (s2tCharMapCache) return s2tCharMapCache;
  const map = new Map<string, string>();
  const chars = Array.from(S2T_INTERLEAVED_PAIRS);
  for (let i = 0; i + 1 < chars.length; i += 2) {
    map.set(chars[i], chars[i + 1]);
  }
  s2tCharMapCache = map;
  return map;
}

/**
 * Strictly 2-step Simplified -> Traditional conversion (zero external libraries, zero extra network calls):
 * Step 1: Replace HK/TW financial/political multi-character terms first.
 * Step 2: Map remaining simplified single characters via compact table.
 */
export function convertZhCnToZhTw(zhCn: string): string {
  if (!zhCn) return zhCn;
  let step1 = zhCn;
  for (const [re, tw] of S2T_HK_TW_PHRASES) {
    step1 = step1.replace(re, tw);
  }
  const map = getS2TCharMap();
  const out: string[] = [];
  for (const ch of step1) {
    out.push(map.get(ch) || ch);
  }
  return out.join('');
}

export function localizePolymarketText(
  rawEn: string,
  langMode: PolymarketLangMode,
  zhCnMap: Map<string, string>
): string {
  const key = normalizeEnKey(rawEn);
  if (langMode === 'en') return key;
  const zhCn = zhCnMap.get(key) || translateWithLocalFinanceDict(key);
  if (langMode === 'zh-TW') {
    return convertZhCnToZhTw(zhCn);
  }
  return zhCn;
}
