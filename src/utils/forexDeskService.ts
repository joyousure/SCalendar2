/**
 * Professional Multi-Source FX Desk Pricing Engine
 *
 * 4 Authoritative Channels (concurrent native CapacitorHttp or /api/forex/desk-snapshot):
 * 1) Sina FX Real-time Stream (Onshore CNY & Offshore CNH + major CNY crosses; positional index parsing)
 * 2) CFETS Official Central Parity Mid-Rate (ChinaMoney CcprHisNew records[0], graceful fallback to Sina spot)
 * 3) Bank of China Spot FX Quotes (www.boc.cn/sourcedb/whpj/ dynamic header index parsing, graceful hide if missing)
 * 4) ExchangeRate-API Cross Fallback (open.er-api.com/v6/latest/CNY for TWD, KRW & all cross pairs)
 *
 * Strict Unit Normalization (`1 foreign currency = X CNY`):
 * - Sina `fx_sjpycny`: normalizes both per-100-JPY (>0.5 -> /100) and per-1-JPY
 * - CFETS `100JPY/CNY`: /100; CFETS `CNY/KRW` (reverse quote): 1 / rate
 * - BOC `whpj` table: /100 across all rows (`buy > 0 && sell > 0`)
 * - Unified `openAppDB()` offline snapshot cache (only persisted when all rates > 0 & finite)
 */

import { fetchWithTimeout } from './network';
import {
  kvCacheGet,
  kvCacheSet,
  loadForexDeskSnapshotIdb,
  saveForexDeskSnapshotIdb,
} from './offlineDb';

export interface BocQuoteEntry {
  spotBuy: number;  // 1 foreign unit = X CNY
  spotSell: number; // 1 foreign unit = X CNY
}

export interface ForexDeskMeta {
  usdcnh: number;
  usdcny: number;
  bilateralValid?: boolean;
  bilateralIsCached?: boolean;
  sinaCnySpot: Record<string, number>;
  cfetsMidCny: Record<string, number>;
  cfetsDate: string;
  cfetsIsFallback: boolean;
  bocQuotes: Record<string, BocQuoteEntry>;
  erApiCny: Record<string, number>;
  activeChannels: {
    sina: boolean;
    cfets: boolean;
    boc: boolean;
    erApi: boolean;
  };
  isOfflineSnapshot: boolean;
  snapshotTimestamp: number;
}

export interface ForexMarketSessionStatus {
  isOpen: boolean;
  nyWeekday: string;
  nyHour: number;
}

export type BilateralSpreadDirection = 'premium' | 'discount' | 'parity';

export interface CanonicalPairDeskInfo {
  pairLabel: string;        // e.g. 'USD/CNY'
  pairBase: string;
  pairQuote: string;
  spotRate: number;
  involvesCny: boolean;
  cnhRate: number | null;
  cfetsMidRate: number | null;
  cfetsIsFallback: boolean;
  pipsDiff: number | null;
  pipUnit: number;
  bocForeignCode: string | null;
  bocBuy: number | null;
  bocSell: number | null;
  usdCnyOnshore: number;
  usdCnhOffshore: number;
  usdCnyPips: number | null;
  usdCnyDirection: BilateralSpreadDirection | null;
  usdCnyCfets: number | null;
}

const FX_BILATERAL_CACHE_KEY = 'fx_bilateral_cny_cache_v1';

export interface BilateralCnySnapshot {
  usdcny: number;
  usdcnh: number;
  cfetsUsdMid: number | null;
  quoteDate: string;
  updatedAt: number;
}

export function isValidBilateralUsdCnyPair(
  cny: number | null | undefined,
  cnh: number | null | undefined
): boolean {
  return (
    typeof cny === 'number' &&
    typeof cnh === 'number' &&
    Number.isFinite(cny) &&
    Number.isFinite(cnh) &&
    cny > 4 &&
    cny < 12 &&
    cnh > 4 &&
    cnh < 12 &&
    Math.abs(cnh - cny) < 0.5
  );
}

export const SINA_FX_URL =
  'https://hq.sinajs.cn/list=fx_susdcnh,fx_susdcny,fx_seurcny,fx_sgbpcny,fx_sjpycny,fx_shkdcny,fx_saudcny,fx_scadcny,fx_schfcny,fx_ssgdcny';
export const CFETS_CCPR_URL =
  'https://www.chinamoney.com.cn/ags/ms/cm-u-bk-ccpr/CcprHisNew';
export const BOC_WHPJ_URL = 'https://www.boc.cn/sourcedb/whpj/';
export const ER_API_CNY_URL = 'https://open.er-api.com/v6/latest/CNY';

const STANDARD_BROWSER_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

interface CapacitorHttpResponseLike {
  status?: number;
  data?: unknown;
}

interface CapacitorWindowLike {
  Capacitor?: {
    isNativePlatform?: () => boolean;
    Plugins?: {
      CapacitorHttp?: {
        request?: (options: {
          method: string;
          url: string;
          headers?: Record<string, string>;
          responseType?: 'arraybuffer' | 'text' | 'json' | 'blob';
          connectTimeout?: number;
          readTimeout?: number;
        }) => Promise<CapacitorHttpResponseLike>;
      };
    };
  };
}

function isNativeCapacitor(): boolean {
  if (typeof window === 'undefined') return false;
  const w = window as unknown as CapacitorWindowLike;
  return Boolean(
    w.Capacitor?.isNativePlatform?.() &&
      typeof w.Capacitor?.Plugins?.CapacitorHttp?.request === 'function'
  );
}

function decodeBuffer(bytes: Uint8Array, preferred: 'utf-8' | 'gb18030'): string {
  try {
    return new TextDecoder(preferred, { fatal: false }).decode(bytes);
  } catch {
    return new TextDecoder('utf-8', { fatal: false }).decode(bytes);
  }
}

function base64ToBytes(b64: string): Uint8Array | null {
  try {
    const bin = atob(b64.replace(/\s+/g, ''));
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i += 1) {
      out[i] = bin.charCodeAt(i);
    }
    return out;
  } catch {
    return null;
  }
}

async function nativeGetText(
  url: string,
  options: { referer?: string; charset?: 'utf-8' | 'gb18030'; timeoutMs?: number } = {}
): Promise<string> {
  const { referer, charset = 'utf-8', timeoutMs = 6000 } = options;
  const capReq = (window as unknown as CapacitorWindowLike).Capacitor?.Plugins?.CapacitorHttp
    ?.request;
  if (!capReq) throw new Error('CapacitorHttp unavailable');

  const res = await Promise.race([
    capReq({
      method: 'GET',
      url,
      headers: {
        ...(referer ? { Referer: referer } : {}),
        'User-Agent': STANDARD_BROWSER_UA,
        Accept: '*/*',
        'Cache-Control': 'no-cache',
      },
      responseType: 'arraybuffer',
      connectTimeout: timeoutMs,
      readTimeout: timeoutMs,
    }),
    new Promise<never>((_, reject) =>
      globalThis.setTimeout(() => reject(new Error(`Native timeout: ${url}`)), timeoutMs + 300)
    ),
  ]);

  const status = typeof res.status === 'number' ? res.status : 0;
  if (status === 0 || status >= 400) {
    throw new Error(`HTTP ${status}`);
  }
  const data = res.data;
  if (data instanceof ArrayBuffer) {
    return decodeBuffer(new Uint8Array(data), charset);
  }
  if (ArrayBuffer.isView(data)) {
    return decodeBuffer(new Uint8Array(data.buffer, data.byteOffset, data.byteLength), charset);
  }
  if (typeof data === 'string') {
    const t = data.trimStart();
    if (t.startsWith('var ') || t.startsWith('{') || t.startsWith('[') || t.startsWith('<')) {
      return data;
    }
    const bytes = base64ToBytes(data);
    if (bytes && bytes.length > 0) {
      return decodeBuffer(bytes, charset);
    }
    return data;
  }
  if (data && typeof data === 'object') {
    return JSON.stringify(data);
  }
  return '';
}

function toValidPositive(val: unknown): number | null {
  if (val === null || val === undefined || val === '') return null;
  const n = typeof val === 'number' ? val : Number(String(val).replace(/,/g, '').trim());
  return Number.isFinite(n) && n > 0 ? n : null;
}

// -----------------------------------------------------------------------------
// 1. Parsers for Sina FX / CFETS / BOC / ER-API (Strict Unit Normalization)
// -----------------------------------------------------------------------------

const SINA_SYMBOL_TO_CUR: Record<string, string> = {
  fx_susdcny: 'USD',
  fx_seurcny: 'EUR',
  fx_sgbpcny: 'GBP',
  fx_sjpycny: 'JPY',
  fx_shkdcny: 'HKD',
  fx_saudcny: 'AUD',
  fx_scadcny: 'CAD',
  fx_schfcny: 'CHF',
  fx_ssgdcny: 'SGD',
};

export function parseSinaFxStream(rawText: string): {
  usdcnh: number | null;
  spotCny: Record<string, number>;
  quoteDate: string;
} {
  const spotCny: Record<string, number> = {};
  let usdcnh: number | null = null;
  let quoteDate = '';

  if (!rawText || typeof rawText !== 'string') {
    return { usdcnh, spotCny, quoteDate };
  }

  const lineRe = /var\s+hq_str_(fx_s[a-z0-9_]+)\s*=\s*"([^"]*)"/gi;
  let match: RegExpExecArray | null;

  while ((match = lineRe.exec(rawText)) !== null) {
    const sym = match[1].toLowerCase();
    const payload = match[2];
    if (!payload) continue;
    const fields = payload.split(',');

    // Extract solely by numeric field positions `[8, 1, 3, 2]` — zero dependency on Chinese text encoding
    const rawPrice =
      [fields[8], fields[1], fields[3], fields[2]]
        .map(toValidPositive)
        .find((v): v is number => v !== null) ?? null;

    if (rawPrice === null) continue;

    if (!quoteDate && fields[17] && /^\d{4}-\d{2}-\d{2}$/.test(fields[17].trim())) {
      quoteDate = fields[17].trim();
    }

    if (sym === 'fx_susdcnh') {
      usdcnh = rawPrice;
      continue;
    }

    const cur = SINA_SYMBOL_TO_CUR[sym];
    if (!cur) continue;

    // Normalize JPY strictly to 1 JPY = X CNY (handles both per-100-JPY >0.5 and per-1-JPY <=0.5)
    if (cur === 'JPY') {
      spotCny.JPY = rawPrice > 0.5 ? rawPrice / 100 : rawPrice;
    } else {
      spotCny[cur] = rawPrice;
    }
  }

  return { usdcnh, spotCny, quoteDate };
}

export function parseCfetsCcprJson(rawJson: unknown): {
  midCny: Record<string, number>;
  date: string;
} {
  const midCny: Record<string, number> = {};
  let date = '';

  if (!rawJson || typeof rawJson !== 'object') {
    return { midCny, date };
  }
  const obj = rawJson as {
    data?: { head?: unknown[]; endDate?: unknown };
    records?: Array<{ date?: unknown; values?: unknown[] }>;
  };
  const head = Array.isArray(obj.data?.head) ? obj.data!.head : [];
  const rec0 = Array.isArray(obj.records) && obj.records.length > 0 ? obj.records[0] : null;
  if (!rec0 || !Array.isArray(rec0.values)) {
    return { midCny, date };
  }

  if (typeof rec0.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(rec0.date.trim())) {
    date = rec0.date.trim();
  } else if (typeof obj.data?.endDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(obj.data.endDate.trim())) {
    date = obj.data.endDate.trim();
  }

  for (let i = 0; i < head.length && i < rec0.values.length; i += 1) {
    const label = String(head[i] || '').trim().toUpperCase();
    const val = toValidPositive(rec0.values[i]);
    if (!label || val === null) continue;

    if (label === '100JPY/CNY') {
      midCny.JPY = val / 100;
    } else if (label.endsWith('/CNY')) {
      const cur = label.slice(0, -4).replace(/^\d+/, '');
      if (cur) midCny[cur] = val;
    } else if (label.startsWith('CNY/')) {
      const cur = label.slice(4).replace(/^\d+/, '');
      if (cur) midCny[cur] = 1 / val;
    }
  }

  return { midCny, date };
}

const BOC_NAME_TO_CODE: Record<string, string> = {
  美元: 'USD',
  欧元: 'EUR',
  英镑: 'GBP',
  日元: 'JPY',
  港币: 'HKD',
  澳大利亚元: 'AUD',
  澳元: 'AUD',
  加拿大元: 'CAD',
  瑞士法郎: 'CHF',
  新加坡元: 'SGD',
  韩国元: 'KRW',
  韩元: 'KRW',
  新台币: 'TWD',
  新西兰元: 'NZD',
  泰国铢: 'THB',
  林吉特: 'MYR',
  卢布: 'RUB',
};

export function parseBocWhpjHtml(html: string): Record<string, BocQuoteEntry> {
  const quotes: Record<string, BocQuoteEntry> = {};
  if (!html || typeof html !== 'string') return quotes;

  const trMatches = [...html.matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/gi)];
  let nameIdx = -1;
  let buyIdx = -1;
  let sellIdx = -1;

  for (const m of trMatches) {
    const cells = [...m[1].matchAll(/<t[hd][^>]*>([\s\S]*?)<\/t[hd]>/gi)].map((c) =>
      c[1]
        .replace(/<[^>]+>/g, '')
        .replace(/&nbsp;/gi, ' ')
        .replace(/\s+/g, ' ')
        .trim()
    );
    if (cells.length < 4) continue;

    if (nameIdx === -1) {
      const foundName = cells.findIndex((t) => t.includes('货币名称'));
      const foundBuy = cells.findIndex((t) => t.includes('现汇买入价'));
      const foundSell = cells.findIndex((t) => t.includes('现汇卖出价'));
      if (foundName !== -1 && foundBuy !== -1 && foundSell !== -1) {
        nameIdx = foundName;
        buyIdx = foundBuy;
        sellIdx = foundSell;
      }
      continue;
    }

    const name = cells[nameIdx] || '';
    const code = BOC_NAME_TO_CODE[name];
    if (!code) continue;

    const rawBuy = toValidPositive(cells[buyIdx]);
    const rawSell = toValidPositive(cells[sellIdx]);
    if (rawBuy === null || rawSell === null) continue;

    // BOC table is strictly quoted per 100 units of foreign currency -> normalize to 1 unit = X CNY
    quotes[code] = {
      spotBuy: rawBuy / 100,
      spotSell: rawSell / 100,
    };
  }

  return quotes;
}

export function parseErApiCnyJson(rawJson: unknown): {
  cnySpot: Record<string, number>;
  rateDate: string;
} {
  const cnySpot: Record<string, number> = {};
  let rateDate = '';
  if (!rawJson || typeof rawJson !== 'object') {
    return { cnySpot, rateDate };
  }
  const obj = rawJson as {
    result?: unknown;
    rates?: Record<string, unknown>;
    time_last_update_utc?: unknown;
  };
  if (typeof obj.time_last_update_utc === 'string' && obj.time_last_update_utc.trim()) {
    const d = new Date(obj.time_last_update_utc);
    if (!Number.isNaN(d.getTime())) {
      rateDate = d.toISOString().slice(0, 10);
    }
  }
  if (!obj.rates || typeof obj.rates !== 'object') {
    return { cnySpot, rateDate };
  }
  for (const [code, raw] of Object.entries(obj.rates)) {
    const val = toValidPositive(raw);
    if (val !== null) {
      // open.er-api.com/v6/latest/CNY gives X foreign per 1 CNY -> 1 foreign = (1 / X) CNY
      cnySpot[code.toUpperCase()] = code.toUpperCase() === 'CNY' ? 1 : 1 / val;
    }
  }
  cnySpot.CNY = 1;
  return { cnySpot, rateDate };
}

// -----------------------------------------------------------------------------
// 2. Unified Snapshot Synthesizer & Validator
// -----------------------------------------------------------------------------

export interface UnifiedForexDeskPayload {
  usdRates: Record<string, number>;
  cnyRates: Record<string, number>;
  deskMeta: ForexDeskMeta;
  quoteDate: string;
  updatedAt: string;
  sourceName: string;
  providerCode: 'er_api' | 'ecb' | 'fawaz' | 'cache';
  isLive: boolean;
}

function areAllPositiveFinite(obj: Record<string, number>): boolean {
  const entries = Object.entries(obj);
  if (entries.length < 4) return false;
  for (const [, val] of entries) {
    if (!Number.isFinite(val) || val <= 0) return false;
  }
  return true;
}

export async function fetchFourSourceForexDesk(
  forceRefresh = false,
  fallbackRates: Record<string, number>
): Promise<UnifiedForexDeskPayload | null> {
  let sinaText = '';
  let cfetsJson: unknown = null;
  let bocHtml = '';
  let erApiJson: unknown = null;

  if (isNativeCapacitor()) {
    const [sinaRes, cfetsRes, bocRes, erRes] = await Promise.allSettled([
      nativeGetText(SINA_FX_URL, {
        referer: 'https://finance.sina.com.cn',
        charset: 'gb18030',
        timeoutMs: 6000,
      }),
      nativeGetText(CFETS_CCPR_URL, { charset: 'utf-8', timeoutMs: 6000 }).then((t) =>
        JSON.parse(t)
      ),
      nativeGetText(BOC_WHPJ_URL, { charset: 'utf-8', timeoutMs: 6500 }),
      nativeGetText(ER_API_CNY_URL, { charset: 'utf-8', timeoutMs: 5500 }).then((t) =>
        JSON.parse(t)
      ),
    ]);
    if (sinaRes.status === 'fulfilled') sinaText = sinaRes.value;
    if (cfetsRes.status === 'fulfilled') cfetsJson = cfetsRes.value;
    if (bocRes.status === 'fulfilled') bocHtml = bocRes.value;
    if (erRes.status === 'fulfilled') erApiJson = erRes.value;
  } else {
    // Browser/Preview: fetch direct CORS-enabled ER-API JSON (native CapacitorHttp handles Sina/CFETS/BOC directly)
    try {
      const cb = forceRefresh ? `?_t=${Date.now()}` : '';
      const res = await fetchWithTimeout(`${ER_API_CNY_URL}${cb}`, { cache: 'no-store' }, 5500);
      if (res.ok) erApiJson = await res.json();
    } catch {}
  }

  const parsedSina = parseSinaFxStream(sinaText);
  const parsedCfets = parseCfetsCcprJson(cfetsJson);
  const parsedBoc = parseBocWhpjHtml(bocHtml);
  const parsedErApi = parseErApiCnyJson(erApiJson);

  const hasSina = Object.keys(parsedSina.spotCny).length > 0 && (parsedSina.spotCny.USD ?? 0) > 0;
  const hasCfets = Object.keys(parsedCfets.midCny).length > 0;
  const hasBoc = Object.keys(parsedBoc).length > 0;
  const hasErApi = Object.keys(parsedErApi.cnySpot).length > 2;

  if (!hasSina && !hasCfets && !hasErApi) {
    return null;
  }

  // Fallback baseline normalized to 1 CUR = X CNY
  const fallbackUsdCny = fallbackRates.CNY || 6.6757;
  const cnyRates: Record<string, number> = { CNY: 1 };
  for (const [code, usdRate] of Object.entries(fallbackRates)) {
    if (code === 'CNY') {
      cnyRates.CNY = 1;
    } else if (Number.isFinite(usdRate) && usdRate > 0) {
      cnyRates[code] = fallbackUsdCny / usdRate;
    }
  }

  // Merge strictly by desk authority order: ER-API cross -> CFETS Mid -> Sina Real-Time FX Spot
  for (const [cur, val] of Object.entries(parsedErApi.cnySpot)) {
    if (Number.isFinite(val) && val > 0) cnyRates[cur] = val;
  }
  for (const [cur, val] of Object.entries(parsedCfets.midCny)) {
    if (Number.isFinite(val) && val > 0) cnyRates[cur] = val;
  }
  for (const [cur, val] of Object.entries(parsedSina.spotCny)) {
    if (Number.isFinite(val) && val > 0) cnyRates[cur] = val;
  }
  cnyRates.CNY = 1;

  const converterUsdCny =
    parsedSina.spotCny.USD || parsedCfets.midCny.USD || parsedErApi.cnySpot.USD || fallbackUsdCny;

  if (!Number.isFinite(converterUsdCny) || converterUsdCny <= 0 || !areAllPositiveFinite(cnyRates)) {
    return null;
  }

  const now = Date.now();
  const updatedAt = new Date(now).toLocaleTimeString([], {
    hour12: false,
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
  const quoteDate =
    parsedSina.quoteDate ||
    parsedErApi.rateDate ||
    parsedCfets.date ||
    new Date(now).toISOString().slice(0, 10);

  // Strict bilateral Onshore CNY (fx_susdcny) vs Offshore CNH (fx_susdcnh) circuit-breaker
  const liveSinaUsdcny = parsedSina.spotCny.USD ?? null;
  const liveSinaUsdcnh = parsedSina.usdcnh ?? null;
  let bilateralUsdcny = converterUsdCny;
  let bilateralUsdcnh = 0;
  let bilateralValid = false;
  let bilateralIsCached = false;

  if (isValidBilateralUsdCnyPair(liveSinaUsdcny, liveSinaUsdcnh)) {
    bilateralUsdcny = liveSinaUsdcny!;
    bilateralUsdcnh = liveSinaUsdcnh!;
    bilateralValid = true;
    bilateralIsCached = false;
    void kvCacheSet<BilateralCnySnapshot>(FX_BILATERAL_CACHE_KEY, {
      usdcny: bilateralUsdcny,
      usdcnh: bilateralUsdcnh,
      cfetsUsdMid: parsedCfets.midCny.USD ?? null,
      quoteDate,
      updatedAt: now,
    });
  } else {
    const cachedBi = await kvCacheGet<BilateralCnySnapshot>(FX_BILATERAL_CACHE_KEY);
    if (cachedBi && isValidBilateralUsdCnyPair(cachedBi.usdcny, cachedBi.usdcnh)) {
      bilateralUsdcny = cachedBi.usdcny;
      bilateralUsdcnh = cachedBi.usdcnh;
      bilateralValid = true;
      bilateralIsCached = true;
    }
  }

  // Convert 1 CUR = X CNY back into USD-anchored rates map (`USD: 1.0`, `CNY: converterUsdCny`, etc.)
  const usdRates: Record<string, number> = { USD: 1, CNY: converterUsdCny };
  for (const [cur, cnyPerUnit] of Object.entries(cnyRates)) {
    if (cur === 'USD' || cur === 'CNY') continue;
    if (Number.isFinite(cnyPerUnit) && cnyPerUnit > 0) {
      usdRates[cur] = converterUsdCny / cnyPerUnit;
    }
  }

  // Graceful CFETS fallback: use Sina onshore spot if CFETS request timed out
  const cfetsIsFallback = !hasCfets;
  const cfetsMidCny = hasCfets ? parsedCfets.midCny : { ...parsedSina.spotCny };

  const deskMeta: ForexDeskMeta = {
    usdcnh: bilateralUsdcnh,
    usdcny: bilateralUsdcny,
    bilateralValid,
    bilateralIsCached,
    sinaCnySpot: parsedSina.spotCny,
    cfetsMidCny,
    cfetsDate: parsedCfets.date || quoteDate,
    cfetsIsFallback,
    bocQuotes: parsedBoc,
    erApiCny: parsedErApi.cnySpot,
    activeChannels: {
      sina: hasSina,
      cfets: hasCfets,
      boc: hasBoc,
      erApi: hasErApi,
    },
    isOfflineSnapshot: false,
    snapshotTimestamp: now,
  };

  const activeLabels: string[] = [];
  if (hasSina) activeLabels.push('新浪FX');
  if (hasCfets) activeLabels.push('CFETS');
  if (hasBoc) activeLabels.push('中行牌价');
  if (hasErApi) activeLabels.push('ER-API');

  const result: UnifiedForexDeskPayload = {
    usdRates,
    cnyRates,
    deskMeta,
    quoteDate,
    updatedAt,
    sourceName:
      activeLabels.length > 0
        ? activeLabels.join(' · ')
        : 'ExchangeRate-API (国际银行间中间价)',
    providerCode: 'er_api',
    isLive: true,
  };

  // Persist to unified `openAppDB()` ONLY when all rates are positive & finite
  if (areAllPositiveFinite(usdRates) && areAllPositiveFinite(cnyRates)) {
    void saveForexDeskSnapshotIdb(result);
  }

  return result;
}

export async function loadOfflineForexDeskSnapshot(): Promise<UnifiedForexDeskPayload | null> {
  const snap = await loadForexDeskSnapshotIdb<UnifiedForexDeskPayload>();
  if (
    !snap ||
    !snap.usdRates ||
    !snap.cnyRates ||
    !areAllPositiveFinite(snap.usdRates) ||
    !areAllPositiveFinite(snap.cnyRates)
  ) {
    return null;
  }
  return {
    ...snap,
    isLive: false,
    deskMeta: {
      ...snap.deskMeta,
      isOfflineSnapshot: true,
    },
  };
}

// -----------------------------------------------------------------------------
// 3. New York 17:00 Global FX Session Detector (DST Auto-Aware)
// -----------------------------------------------------------------------------

export function getNewYorkFxMarketStatus(now: Date = new Date()): ForexMarketSessionStatus {
  try {
    const parts = new Intl.DateTimeFormat('en-US', {
      timeZone: 'America/New_York',
      weekday: 'short',
      hour: 'numeric',
      hour12: false,
    }).formatToParts(now);

    const weekday = parts.find((p) => p.type === 'weekday')?.value || 'Mon';
    const rawHour = Number(parts.find((p) => p.type === 'hour')?.value ?? '12');
    const hour = rawHour === 24 ? 0 : rawHour;

    // Global FX trading week: Sun 17:00 NY -> Fri 17:00 NY
    const isClosed =
      weekday === 'Sat' ||
      (weekday === 'Sun' && hour < 17) ||
      (weekday === 'Fri' && hour >= 17);

    return {
      isOpen: !isClosed,
      nyWeekday: weekday,
      nyHour: hour,
    };
  } catch {
    const day = now.getDay();
    return {
      isOpen: day !== 0 && day !== 6,
      nyWeekday: ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][day] || 'Mon',
      nyHour: now.getHours(),
    };
  }
}

// -----------------------------------------------------------------------------
// 4. Canonical FX Quoting Priority & Pips Spread Calculator
// -----------------------------------------------------------------------------

const FX_PRIORITY_ORDER = [
  'EUR',
  'GBP',
  'AUD',
  'USD',
  'CAD',
  'CHF',
  'SGD',
  'HKD',
  'CNY',
  'TWD',
  'JPY',
  'KRW',
];

function getCurrencyPriorityRank(code: string): number {
  const idx = FX_PRIORITY_ORDER.indexOf(code);
  return idx === -1 ? 999 : idx;
}

export function computeCanonicalPairDeskInfo(
  baseCurrency: string,
  targetCurrency: string,
  usdRates: Record<string, number>,
  deskMeta?: ForexDeskMeta
): CanonicalPairDeskInfo {
  const rBase = getCurrencyPriorityRank(baseCurrency);
  const rTarget = getCurrencyPriorityRank(targetCurrency);
  const canonicalOrder = rBase <= rTarget;
  const pairBase = canonicalOrder ? baseCurrency : targetCurrency;
  const pairQuote = canonicalOrder ? targetCurrency : baseCurrency;
  const pairLabel = `${pairBase}/${pairQuote}`;

  const getCnyPerUnit = (code: string): number => {
    if (code === 'CNY') return 1;
    if (deskMeta?.sinaCnySpot?.[code] && deskMeta.sinaCnySpot[code] > 0) {
      return deskMeta.sinaCnySpot[code];
    }
    if (deskMeta?.cfetsMidCny?.[code] && deskMeta.cfetsMidCny[code] > 0) {
      return deskMeta.cfetsMidCny[code];
    }
    if (deskMeta?.erApiCny?.[code] && deskMeta.erApiCny[code] > 0) {
      return deskMeta.erApiCny[code];
    }
    const usdCny = usdRates.CNY || 6.6757;
    const u = usdRates[code] || 1;
    return usdCny / u;
  };

  const getPairRate = (b: string, q: string): number => {
    if (b === q) return 1;
    const bCny = getCnyPerUnit(b);
    const qCny = getCnyPerUnit(q);
    return qCny > 0 ? bCny / qCny : 0;
  };

  const spotRate = getPairRate(pairBase, pairQuote);
  const pipUnit = pairQuote === 'JPY' || pairQuote === 'KRW' ? 0.01 : 0.0001;
  const involvesCny = pairBase === 'CNY' || pairQuote === 'CNY';

  const hasBilateral = Boolean(
    deskMeta &&
      deskMeta.bilateralValid !== false &&
      (deskMeta.bilateralValid === true ||
        deskMeta.activeChannels?.sina ||
        deskMeta.usdcnh !== deskMeta.usdcny) &&
      isValidBilateralUsdCnyPair(deskMeta.usdcny, deskMeta.usdcnh)
  );
  const usdCnyOnshore = hasBilateral ? deskMeta!.usdcny : deskMeta?.usdcny || getCnyPerUnit('USD');
  const usdCnhOffshore = hasBilateral ? deskMeta!.usdcnh : 0;
  const usdCnyPips = hasBilateral
    ? Math.round(Math.abs(usdCnhOffshore - usdCnyOnshore) * 10000)
    : null;
  const usdCnyDirection: BilateralSpreadDirection | null =
    hasBilateral && usdCnyPips !== null
      ? usdCnyPips === 0
        ? 'parity'
        : usdCnhOffshore < usdCnyOnshore
        ? 'premium'
        : 'discount'
      : null;
  const usdCnyCfets = deskMeta?.cfetsMidCny?.USD ?? null;

  const cnhRatio =
    hasBilateral && usdCnhOffshore > 0 && usdCnyOnshore > 0 ? usdCnhOffshore / usdCnyOnshore : 1;

  let cnhRate: number | null = null;
  let pipsDiff: number | null = null;
  if (involvesCny && hasBilateral && spotRate > 0) {
    if (pairQuote === 'CNY') {
      cnhRate = pairBase === 'USD' ? usdCnhOffshore : spotRate * cnhRatio;
    } else {
      cnhRate = spotRate / cnhRatio;
    }
    pipsDiff = Math.round(Math.abs(cnhRate - spotRate) / pipUnit);
  }

  let cfetsMidRate: number | null = null;
  if (involvesCny && deskMeta) {
    const foreign = pairBase === 'CNY' ? pairQuote : pairBase;
    const cfetsForeignCny = deskMeta.cfetsMidCny?.[foreign];
    if (cfetsForeignCny && cfetsForeignCny > 0) {
      cfetsMidRate = pairQuote === 'CNY' ? cfetsForeignCny : 1 / cfetsForeignCny;
    }
  }

  const foreignCode = involvesCny ? (pairBase === 'CNY' ? pairQuote : pairBase) : 'USD';
  const bocEntry = deskMeta?.bocQuotes?.[foreignCode];
  const hasValidBoc =
    Boolean(bocEntry) &&
    Number.isFinite(bocEntry!.spotBuy) &&
    bocEntry!.spotBuy > 0 &&
    Number.isFinite(bocEntry!.spotSell) &&
    bocEntry!.spotSell > 0;

  return {
    pairLabel,
    pairBase,
    pairQuote,
    spotRate,
    involvesCny,
    cnhRate,
    cfetsMidRate,
    cfetsIsFallback: deskMeta?.cfetsIsFallback ?? false,
    pipsDiff,
    pipUnit,
    bocForeignCode: hasValidBoc ? foreignCode : null,
    bocBuy: hasValidBoc ? bocEntry!.spotBuy : null,
    bocSell: hasValidBoc ? bocEntry!.spotSell : null,
    usdCnyOnshore,
    usdCnhOffshore,
    usdCnyPips,
    usdCnyDirection,
    usdCnyCfets,
  };
}

// -----------------------------------------------------------------------------
// 5. Historical Series: ECB (`api.frankfurter.app`) + Max 16-Point AllSettled Mirror
// -----------------------------------------------------------------------------

export function buildSampledIsoDates(
  startDt: Date,
  endDt: Date,
  maxPoints: number = 16
): string[] {
  const startMs = startDt.getTime();
  const endMs = endDt.getTime();
  if (endMs <= startMs) return [endDt.toISOString().slice(0, 10)];

  const count = Math.max(2, Math.min(16, maxPoints));
  const seen = new Set<string>();
  const dates: string[] = [];

  for (let i = 0; i < count; i += 1) {
    const t = i / (count - 1);
    const d = new Date(startMs + (endMs - startMs) * t);
    const iso = d.toISOString().slice(0, 10);
    if (!seen.has(iso)) {
      seen.add(iso);
      dates.push(iso);
    }
  }
  return dates;
}

export async function fetchFawazSampledHistoryPoints(
  fromCode: string,
  toCode: string,
  startDt: Date,
  endDt: Date,
  timeframe: '7D' | '1M' | '3M' | '1Y'
): Promise<Array<{ date: string; timeLabel: string; rate: number }>> {
  const maxNodes = timeframe === '7D' ? 7 : 16;
  const sampleDates = buildSampledIsoDates(startDt, endDt, maxNodes);
  const fromLower = fromCode.toLowerCase();
  const toLower = toCode.toLowerCase();

  const settled = await Promise.allSettled(
    sampleDates.map(async (dateStr) => {
      const url = `https://cdn.jsdelivr.net/npm/@fawazahmed0/currency-api@${dateStr}/v1/currencies/cny.json`;
      const res = await fetchWithTimeout(url, { cache: 'no-store' }, 4800);
      if (!res.ok) return null;
      const json = (await res.json()) as { date?: string; cny?: Record<string, number> };
      const cnyMap = json?.cny;
      if (!cnyMap || typeof cnyMap !== 'object') return null;

      const cnyToFrom = fromCode === 'CNY' ? 1 : Number(cnyMap[fromLower]);
      const cnyToTo = toCode === 'CNY' ? 1 : Number(cnyMap[toLower]);
      if (
        !Number.isFinite(cnyToFrom) ||
        cnyToFrom <= 0 ||
        !Number.isFinite(cnyToTo) ||
        cnyToTo <= 0
      ) {
        return null;
      }

      const crossRate = cnyToTo / cnyToFrom;
      if (!Number.isFinite(crossRate) || crossRate <= 0) return null;

      const resolvedDate =
        typeof json.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(json.date)
          ? json.date
          : dateStr;

      return {
        date: resolvedDate,
        timeLabel: timeframe === '1Y' ? resolvedDate.slice(2, 7) : resolvedDate.slice(5),
        rate: crossRate,
      };
    })
  );

  const byDate = new Map<string, { date: string; timeLabel: string; rate: number }>();
  for (const item of settled) {
    if (item.status === 'fulfilled' && item.value) {
      byDate.set(item.value.date, item.value);
    }
  }

  return Array.from(byDate.values()).sort((a, b) => a.date.localeCompare(b.date));
}
