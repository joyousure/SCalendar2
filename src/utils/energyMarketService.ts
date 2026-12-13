/**
 * Standalone Energy Industry Chain Market Engine
 * (Crude Oil & Cracking / Natural Gas & LPG / Coal-Coke-Power Cycle / New Energy & Storage Materials).
 * Completely independent from news/articles modules.
 *
 * Transport:
 * - Primary single-batch Sina Finance channel via CapacitorHttp.request (`responseType: 'arraybuffer'`,
 *   `Referer: https://finance.sina.com.cn/`, `TextDecoder('gb18030')`) with AbortController support.
 * - GFEX fallback via Tencent Finance (`qt.gtimg.cn/q=r_LC0,r_SI0`) when primary channel lacks >0 price.
 * - Async 3000ms Yahoo Finance 15m intraday curve for foreign contracts with instant OHLC fallback trajectory.
 * - Isolated `market_quotes` store (`keyPath: 'symbol'`) in unified `openAppDB()`, zero-overwrite guard (`price > 0`).
 */

import {
  loadEnergyPackIdb,
  saveEnergyPackIdb,
  loadAllMarketQuotesStoreIdb,
  saveMarketQuotesBatchStoreIdb,
} from './offlineDb';

export type EnergySubCategory = 'crude' | 'gas' | 'coal_power' | 'new_energy';
export type EnergyProtocol = 'sina_hf' | 'sina_gb' | 'sina_nf' | 'sina_stock' | 'yahoo';

export interface EnergyInstrumentConfig {
  symbol: string;
  subCategory: EnergySubCategory;
  name: string;
  tagLabel?: string;
  exchange: string;
  contractUnit: string;
  sinaCode?: string;
  yahooSymbol?: string;
  tencentFallbackCode?: string;
  protocol: EnergyProtocol;
  unit: string;
  currency: 'USD' | 'CNY';
  decimals: number;
  isCustom?: boolean;
}

export interface EnergyIntradayPoint {
  timeLabel: string;
  price: number;
}

export interface EnergyQuoteRecord {
  symbol: string;
  price: number;
  open: number;
  high: number;
  low: number;
  prevClose: number;
  change: number;
  changePct: number;
  updatedAt: string;
  fetchedAtMs: number;
  isLive: boolean;
  intradayPoints?: EnergyIntradayPoint[];
}

export interface EnergyQuoteItem extends EnergyInstrumentConfig, EnergyQuoteRecord {}

export const ENERGY_SUBCATEGORY_TABS: { id: EnergySubCategory; label: string }[] = [
  { id: 'crude', label: '原油与裂解' },
  { id: 'gas', label: '天然气与液化气' },
  { id: 'coal_power', label: '煤焦钢电周期' },
  { id: 'new_energy', label: '新能源与储能材料' },
];

export const DEFAULT_ENERGY_INSTRUMENTS: EnergyInstrumentConfig[] = [
  // 1. 原油与裂解
  {
    symbol: 'hf_CL',
    subCategory: 'crude',
    name: 'WTI 纽约原油',
    exchange: 'NYMEX',
    contractUnit: '1000桶/手',
    sinaCode: 'hf_CL',
    yahooSymbol: 'CL=F',
    protocol: 'sina_hf',
    unit: '美元/桶',
    currency: 'USD',
    decimals: 2,
  },
  {
    symbol: 'hf_OIL',
    subCategory: 'crude',
    name: '布伦特原油',
    exchange: 'ICE',
    contractUnit: '1000桶/手',
    sinaCode: 'hf_OIL',
    yahooSymbol: 'BZ=F',
    protocol: 'sina_hf',
    unit: '美元/桶',
    currency: 'USD',
    decimals: 2,
  },
  {
    symbol: 'nf_SC0',
    subCategory: 'crude',
    name: '上海 INE 原油主连',
    exchange: 'INE',
    contractUnit: '1000桶/手',
    sinaCode: 'nf_SC0',
    tencentFallbackCode: 'r_SC0',
    protocol: 'sina_nf',
    unit: '元/桶',
    currency: 'CNY',
    decimals: 1,
  },
  {
    symbol: 'hf_RB',
    subCategory: 'crude',
    name: 'NYMEX RBOB 汽油',
    exchange: 'NYMEX',
    contractUnit: '42000加仑/手',
    sinaCode: 'hf_RB',
    yahooSymbol: 'RB=F',
    protocol: 'sina_hf',
    unit: '美元/加仑',
    currency: 'USD',
    decimals: 4,
  },
  {
    symbol: 'hf_HO',
    subCategory: 'crude',
    name: 'NYMEX 取暖油',
    exchange: 'NYMEX',
    contractUnit: '42000加仑/手',
    sinaCode: 'hf_HO',
    yahooSymbol: 'HO=F',
    protocol: 'sina_hf',
    unit: '美元/加仑',
    currency: 'USD',
    decimals: 4,
  },

  // 2. 天然气与液化气
  {
    symbol: 'hf_NG',
    subCategory: 'gas',
    name: 'NYMEX 天然气',
    exchange: 'NYMEX',
    contractUnit: '10000百万英热/手',
    sinaCode: 'hf_NG',
    yahooSymbol: 'NG=F',
    protocol: 'sina_hf',
    unit: '美元/百万英热',
    currency: 'USD',
    decimals: 3,
  },
  {
    symbol: 'gb_ung',
    subCategory: 'gas',
    name: '美国天然气基金',
    exchange: 'NYSE Arca',
    contractUnit: '1份 (ETF份额)',
    sinaCode: 'gb_ung',
    yahooSymbol: 'UNG',
    protocol: 'sina_gb',
    unit: '美元/份',
    currency: 'USD',
    decimals: 2,
  },
  {
    symbol: 'nf_PG0',
    subCategory: 'gas',
    name: '大商所液化石油气主连',
    exchange: 'DCE',
    contractUnit: '20吨/手',
    sinaCode: 'nf_PG0',
    tencentFallbackCode: 'r_PG0',
    protocol: 'sina_nf',
    unit: '元/吨',
    currency: 'CNY',
    decimals: 0,
  },

  // 3. 煤焦钢电周期
  {
    symbol: 'nf_JM0',
    subCategory: 'coal_power',
    name: '大商所焦煤主连',
    exchange: 'DCE',
    contractUnit: '60吨/手',
    sinaCode: 'nf_JM0',
    tencentFallbackCode: 'r_JM0',
    protocol: 'sina_nf',
    unit: '元/吨',
    currency: 'CNY',
    decimals: 1,
  },
  {
    symbol: 'nf_J0',
    subCategory: 'coal_power',
    name: '大商所焦炭主连',
    exchange: 'DCE',
    contractUnit: '100吨/手',
    sinaCode: 'nf_J0',
    tencentFallbackCode: 'r_J0',
    protocol: 'sina_nf',
    unit: '元/吨',
    currency: 'CNY',
    decimals: 1,
  },
  {
    symbol: 'sh601088',
    subCategory: 'coal_power',
    name: '中国神华',
    tagLabel: '动力煤定价锚',
    exchange: 'SSE',
    contractUnit: '100股/手',
    sinaCode: 'sh601088',
    tencentFallbackCode: 'sh601088',
    protocol: 'sina_stock',
    unit: '元/股',
    currency: 'CNY',
    decimals: 2,
  },
  {
    symbol: 'sh600900',
    subCategory: 'coal_power',
    name: '长江电力',
    tagLabel: '基荷水电锚',
    exchange: 'SSE',
    contractUnit: '100股/手',
    sinaCode: 'sh600900',
    tencentFallbackCode: 'sh600900',
    protocol: 'sina_stock',
    unit: '元/股',
    currency: 'CNY',
    decimals: 2,
  },

  // 4. 新能源与储能材料
  {
    symbol: 'nf_LC0',
    subCategory: 'new_energy',
    name: '广期所碳酸锂主连',
    exchange: 'GFEX',
    contractUnit: '1吨/手',
    sinaCode: 'nf_LC0',
    tencentFallbackCode: 'r_LC0',
    protocol: 'sina_nf',
    unit: '元/吨',
    currency: 'CNY',
    decimals: 0,
  },
  {
    symbol: 'nf_SI0',
    subCategory: 'new_energy',
    name: '广期所工业硅主连',
    exchange: 'GFEX',
    contractUnit: '5吨/手',
    sinaCode: 'nf_SI0',
    tencentFallbackCode: 'r_SI0',
    protocol: 'sina_nf',
    unit: '元/吨',
    currency: 'CNY',
    decimals: 0,
  },
  {
    symbol: 'nf_NI0',
    subCategory: 'new_energy',
    name: '上期所沪镍主连',
    exchange: 'SHFE',
    contractUnit: '1吨/手',
    sinaCode: 'nf_NI0',
    tencentFallbackCode: 'r_NI0',
    protocol: 'sina_nf',
    unit: '元/吨',
    currency: 'CNY',
    decimals: 0,
  },
];

export const OPTIONAL_ENERGY_PRESETS: EnergyInstrumentConfig[] = [
  {
    symbol: 'nf_FU0',
    subCategory: 'crude',
    name: '上期所燃料油主连',
    exchange: 'SHFE',
    contractUnit: '10吨/手',
    sinaCode: 'nf_FU0',
    tencentFallbackCode: 'r_FU0',
    protocol: 'sina_nf',
    unit: '元/吨',
    currency: 'CNY',
    decimals: 0,
    isCustom: true,
  },
  {
    symbol: 'nf_LU0',
    subCategory: 'crude',
    name: '上期能源低硫燃料油主连',
    exchange: 'INE',
    contractUnit: '10吨/手',
    sinaCode: 'nf_LU0',
    tencentFallbackCode: 'r_LU0',
    protocol: 'sina_nf',
    unit: '元/吨',
    currency: 'CNY',
    decimals: 0,
    isCustom: true,
  },
  {
    symbol: 'nf_BU0',
    subCategory: 'crude',
    name: '上期所石油沥青主连',
    exchange: 'SHFE',
    contractUnit: '10吨/手',
    sinaCode: 'nf_BU0',
    tencentFallbackCode: 'r_BU0',
    protocol: 'sina_nf',
    unit: '元/吨',
    currency: 'CNY',
    decimals: 0,
    isCustom: true,
  },
  {
    symbol: 'sh600938',
    subCategory: 'crude',
    name: '中国海油',
    tagLabel: '海上油气锚',
    exchange: 'SSE',
    contractUnit: '100股/手',
    sinaCode: 'sh600938',
    tencentFallbackCode: 'sh600938',
    protocol: 'sina_stock',
    unit: '元/股',
    currency: 'CNY',
    decimals: 2,
    isCustom: true,
  },
  {
    symbol: 'sh601857',
    subCategory: 'crude',
    name: '中国石油',
    tagLabel: '油气全产业链',
    exchange: 'SSE',
    contractUnit: '100股/手',
    sinaCode: 'sh601857',
    tencentFallbackCode: 'sh601857',
    protocol: 'sina_stock',
    unit: '元/股',
    currency: 'CNY',
    decimals: 2,
    isCustom: true,
  },
  {
    symbol: 'gb_uso',
    subCategory: 'crude',
    name: '美国原油基金 ETF',
    exchange: 'NYSE Arca',
    contractUnit: '1份 (ETF份额)',
    sinaCode: 'gb_uso',
    yahooSymbol: 'USO',
    protocol: 'sina_gb',
    unit: '美元/份',
    currency: 'USD',
    decimals: 2,
    isCustom: true,
  },
  {
    symbol: 'gb_xle',
    subCategory: 'gas',
    name: '美国能源指数 ETF',
    exchange: 'NYSE Arca',
    contractUnit: '1份 (ETF份额)',
    sinaCode: 'gb_xle',
    yahooSymbol: 'XLE',
    protocol: 'sina_gb',
    unit: '美元/份',
    currency: 'USD',
    decimals: 2,
    isCustom: true,
  },
  {
    symbol: 'gb_xom',
    subCategory: 'crude',
    name: '埃克森美孚',
    exchange: 'NYSE',
    contractUnit: '1股',
    sinaCode: 'gb_xom',
    yahooSymbol: 'XOM',
    protocol: 'sina_gb',
    unit: '美元/股',
    currency: 'USD',
    decimals: 2,
    isCustom: true,
  },
  {
    symbol: 'sz300750',
    subCategory: 'new_energy',
    name: '宁德时代',
    tagLabel: '动力电池龙头',
    exchange: 'SZSE',
    contractUnit: '100股/手',
    sinaCode: 'sz300750',
    tencentFallbackCode: 'sz300750',
    protocol: 'sina_stock',
    unit: '元/股',
    currency: 'CNY',
    decimals: 2,
    isCustom: true,
  },
  {
    symbol: 'sz002594',
    subCategory: 'new_energy',
    name: '比亚迪',
    tagLabel: '新能源汽车龙头',
    exchange: 'SZSE',
    contractUnit: '100股/手',
    sinaCode: 'sz002594',
    tencentFallbackCode: 'sz002594',
    protocol: 'sina_stock',
    unit: '元/股',
    currency: 'CNY',
    decimals: 2,
    isCustom: true,
  },
  {
    symbol: 'sh601985',
    subCategory: 'coal_power',
    name: '中国核电',
    tagLabel: '核电基荷锚',
    exchange: 'SSE',
    contractUnit: '100股/手',
    sinaCode: 'sh601985',
    tencentFallbackCode: 'sh601985',
    protocol: 'sina_stock',
    unit: '元/股',
    currency: 'CNY',
    decimals: 2,
    isCustom: true,
  },
];

const PRIMARY_SINA_BATCH_CODES = [
  'hf_CL',
  'hf_OIL',
  'hf_NG',
  'hf_RB',
  'hf_HO',
  'gb_ung',
  'nf_SC0',
  'nf_PG0',
  'nf_JM0',
  'nf_J0',
  'nf_LC0',
  'nf_SI0',
  'nf_NI0',
  'sh601088',
  'sh600900',
] as const;

const ENERGY_CUSTOM_WATCHLIST_PACK_ID = 'energy_custom_watchlist_v2';
const STANDARD_BROWSER_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

interface CapacitorHttpResponseLike {
  status?: number;
  data?: unknown;
  headers?: Record<string, string>;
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

export function isMarketWeekendNow(now: Date = new Date()): boolean {
  const day = now.getDay();
  return day === 0 || day === 6;
}

export function formatEnergyTick(val: number, decimals: number): string {
  if (!Number.isFinite(val) || val <= 0) return '--';
  if (decimals <= 0) {
    return Math.round(val).toLocaleString('en-US', {
      maximumFractionDigits: 0,
    });
  }
  return val.toLocaleString('en-US', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  });
}

export function formatEnergySignedChange(change: number, decimals: number): string {
  if (!Number.isFinite(change) || Math.abs(change) < Math.pow(10, -decimals - 1) / 2) {
    return decimals <= 0 ? '0' : (0).toFixed(decimals);
  }
  const sign = change > 0 ? '+' : '-';
  const absVal = Math.abs(change);
  const formatted =
    decimals <= 0
      ? Math.round(absVal).toLocaleString('en-US', { maximumFractionDigits: 0 })
      : absVal.toLocaleString('en-US', {
          minimumFractionDigits: decimals,
          maximumFractionDigits: decimals,
        });
  return `${sign}${formatted}`;
}

export function computeSelfConsistentQuote(
  rawPrice: number,
  rawOpen: number,
  rawHigh: number,
  rawLow: number,
  rawPrevClose: number,
  decimals: number,
  updatedAt: string,
  fetchedAtMs: number,
  symbol: string,
  intradayPoints?: EnergyIntradayPoint[]
): EnergyQuoteRecord | null {
  if (!Number.isFinite(rawPrice) || rawPrice <= 0) {
    return null;
  }
  const d = Math.max(0, decimals);
  const price = Number(rawPrice.toFixed(d));
  const hasValidBaseline = Number.isFinite(rawPrevClose) && rawPrevClose > 0;
  const prevClose = hasValidBaseline ? Number(rawPrevClose.toFixed(d)) : 0;
  const validOpen = Number.isFinite(rawOpen) && rawOpen > 0 ? rawOpen : prevClose > 0 ? prevClose : price;
  const open = Number(validOpen.toFixed(d));

  const finalHigh = Math.max(Number.isFinite(rawHigh) ? rawHigh : 0, price);
  const finalLow = Number.isFinite(rawLow) && rawLow > 0 ? Math.min(rawLow, price) : price;

  let change = 0;
  let changePct = 0;
  if (hasValidBaseline && prevClose > 0 && price !== prevClose) {
    const rawDelta = price - prevClose;
    change = Number(rawDelta.toFixed(d));
    if (Object.is(change, -0) || change === 0) {
      change = 0;
      changePct = 0;
    } else {
      changePct = Number(((rawDelta / prevClose) * 100).toFixed(2));
      if (Object.is(changePct, -0) || !Number.isFinite(changePct)) {
        changePct = 0;
      }
    }
  }

  return {
    symbol,
    price,
    open,
    high: Number(finalHigh.toFixed(d)),
    low: Number(finalLow.toFixed(d)),
    prevClose,
    change,
    changePct,
    updatedAt,
    fetchedAtMs,
    isLive: true,
    ...(intradayPoints && intradayPoints.length > 0 ? { intradayPoints } : {}),
  };
}

function base64ToUint8Array(base64: string): Uint8Array | null {
  try {
    const binStr = atob(base64.replace(/\s+/g, ''));
    const bytes = new Uint8Array(binStr.length);
    for (let i = 0; i < binStr.length; i += 1) {
      bytes[i] = binStr.charCodeAt(i);
    }
    return bytes;
  } catch {
    return null;
  }
}

function decodeBytes(bytes: Uint8Array, charset: 'gb18030' | 'utf-8'): string {
  try {
    return new TextDecoder(charset, { fatal: false }).decode(bytes);
  } catch {
    return new TextDecoder('utf-8', { fatal: false }).decode(bytes);
  }
}

async function fetchDirectText(
  url: string,
  options: {
    referer?: string;
    userAgent?: string;
    charset?: 'gb18030' | 'utf-8';
    timeoutMs?: number;
    signal?: AbortSignal;
  } = {}
): Promise<string> {
  const {
    referer,
    userAgent = STANDARD_BROWSER_UA,
    charset = 'gb18030',
    timeoutMs = 7500,
    signal,
  } = options;
  if (signal?.aborted) {
    throw new DOMException('Aborted', 'AbortError');
  }

  const capWin =
    typeof window !== 'undefined' ? (window as unknown as CapacitorWindowLike) : null;
  const capHttpRequest = capWin?.Capacitor?.Plugins?.CapacitorHttp?.request;
  const isNative = Boolean(capWin?.Capacitor?.isNativePlatform?.() && capHttpRequest);

  if (isNative && capHttpRequest) {
    return new Promise<string>((resolve, reject) => {
      let settled = false;
      const cleanup = () => {
        globalThis.clearTimeout(timer);
        if (signal) signal.removeEventListener('abort', onAbort);
      };
      const onAbort = () => {
        if (settled) return;
        settled = true;
        cleanup();
        reject(new DOMException('Aborted', 'AbortError'));
      };
      if (signal) {
        signal.addEventListener('abort', onAbort, { once: true });
      }
      const timer = globalThis.setTimeout(() => {
        if (settled) return;
        settled = true;
        cleanup();
        reject(new Error(`Native timeout (${timeoutMs}ms): ${url}`));
      }, timeoutMs + 300);

      capHttpRequest({
        method: 'GET',
        url,
        headers: {
          ...(referer ? { Referer: referer } : {}),
          'User-Agent': userAgent,
          Accept: '*/*',
          'Cache-Control': 'no-cache',
        },
        responseType: 'arraybuffer',
        connectTimeout: timeoutMs,
        readTimeout: timeoutMs,
      })
        .then((res) => {
          if (settled) return;
          settled = true;
          cleanup();
          const status = typeof res.status === 'number' ? res.status : 0;
          if (status === 0 || status >= 400) {
            reject(new Error(`Native HTTP ${status}: ${url}`));
            return;
          }
          const data = res.data;
          if (data instanceof ArrayBuffer) {
            resolve(decodeBytes(new Uint8Array(data), charset));
            return;
          }
          if (ArrayBuffer.isView(data)) {
            resolve(
              decodeBytes(new Uint8Array(data.buffer, data.byteOffset, data.byteLength), charset)
            );
            return;
          }
          if (typeof data === 'string') {
            const trimmed = data.trimStart();
            if (
              trimmed.startsWith('var ') ||
              trimmed.startsWith('v_') ||
              trimmed.startsWith('{') ||
              trimmed.startsWith('[')
            ) {
              resolve(data);
              return;
            }
            const bytes = base64ToUint8Array(data);
            if (bytes && bytes.length > 0) {
              resolve(decodeBytes(bytes, charset));
              return;
            }
            resolve(data);
            return;
          }
          if (data && typeof data === 'object') {
            resolve(JSON.stringify(data));
            return;
          }
          resolve('');
        })
        .catch((err) => {
          if (settled) return;
          settled = true;
          cleanup();
          reject(err);
        });
    });
  }

  const controller = new AbortController();
  const onExternalAbort = () => controller.abort();
  if (signal) {
    if (signal.aborted) controller.abort();
    else signal.addEventListener('abort', onExternalAbort, { once: true });
  }
  const timer = globalThis.setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      cache: 'no-store',
      signal: controller.signal,
      ...(referer ? { referrerPolicy: 'no-referrer' as ReferrerPolicy } : {}),
    });
    if (!res.ok) {
      throw new Error(`HTTP ${res.status}: ${url}`);
    }
    const buf = await res.arrayBuffer();
    return decodeBytes(new Uint8Array(buf), charset);
  } finally {
    globalThis.clearTimeout(timer);
    if (signal) signal.removeEventListener('abort', onExternalAbort);
  }
}

export function parseSinaQuoteLine(
  code: string,
  payloadStr: string,
  instrument: EnergyInstrumentConfig,
  updatedAt: string,
  nowMs: number
): EnergyQuoteRecord | null {
  if (!payloadStr || !payloadStr.trim()) return null;
  const fields = payloadStr.split(',');

  // 外盘期货 (hf_*)
  if (code.startsWith('hf_')) {
    const price =
      [fields[0], fields[2], fields[7]]
        .map(Number)
        .find((v) => Number.isFinite(v) && v > 0) || 0;
    const prevClose =
      [fields[7], fields[8]]
        .map(Number)
        .find((v) => Number.isFinite(v) && v > 0) || 0;
    const high = Number(fields[4]) || 0;
    const low = Number(fields[5]) || 0;
    const open = Number(fields[8]) || 0;
    return computeSelfConsistentQuote(
      price,
      open,
      high,
      low,
      prevClose,
      instrument.decimals,
      updatedAt,
      nowMs,
      instrument.symbol
    );
  }

  // 美股 ETF (gb_*)
  if (code.startsWith('gb_')) {
    const f1 = Number(fields[1]);
    const f26 = Number(fields[26]);
    const f5 = Number(fields[5]);
    const price =
      Number.isFinite(f1) && f1 > 0
        ? f1
        : Number.isFinite(f26) && f26 > 0
        ? f26
        : 0;
    const prevClose =
      Number.isFinite(f26) && f26 > 0
        ? f26
        : Number.isFinite(f5) && f5 > 0
        ? f5
        : 0;
    const open = Number(fields[5]) || 0;
    const high = Number(fields[6]) || 0;
    const low = Number(fields[7]) || 0;
    return computeSelfConsistentQuote(
      price,
      open,
      high,
      low,
      prevClose,
      instrument.decimals,
      updatedAt,
      nowMs,
      instrument.symbol
    );
  }

  // 内盘期货 (nf_*)
  if (code.startsWith('nf_')) {
    const price =
      [fields[8], fields[10], fields[5]]
        .map(Number)
        .find((v) => Number.isFinite(v) && v > 0) || 0;
    const prevClose =
      [fields[10], fields[5], fields[2]]
        .map(Number)
        .find((v) => Number.isFinite(v) && v > 0) || 0;
    const open = Number(fields[2]) || 0;
    const high = Number(fields[3]) || 0;
    const low = Number(fields[4]) || 0;
    return computeSelfConsistentQuote(
      price,
      open,
      high,
      low,
      prevClose,
      instrument.decimals,
      updatedAt,
      nowMs,
      instrument.symbol
    );
  }

  // A股能源权重 (sh* / sz*)
  if (code.startsWith('sh') || code.startsWith('sz')) {
    const price =
      [fields[3], fields[2]]
        .map(Number)
        .find((v) => Number.isFinite(v) && v > 0) || 0;
    const prevClose =
      [fields[2], fields[1]]
        .map(Number)
        .find((v) => Number.isFinite(v) && v > 0) || 0;
    const open = Number(fields[1]) || 0;
    const high = Number(fields[4]) || 0;
    const low = Number(fields[5]) || 0;
    return computeSelfConsistentQuote(
      price,
      open,
      high,
      low,
      prevClose,
      instrument.decimals,
      updatedAt,
      nowMs,
      instrument.symbol
    );
  }

  return null;
}

export function parseTencentQuotePayload(
  payloadStr: string,
  instrument: EnergyInstrumentConfig,
  updatedAt: string,
  nowMs: number
): EnergyQuoteRecord | null {
  if (!payloadStr || !payloadStr.includes('~')) return null;
  const parts = payloadStr.split('~');
  const price = Number(parts[3]) || 0;
  const prevClose = Number(parts[4]) || 0;
  const open = Number(parts[5]) || 0;
  const high = Number(parts[33]) || 0;
  const low = Number(parts[34]) || 0;
  return computeSelfConsistentQuote(
    price,
    open,
    high,
    low,
    prevClose,
    instrument.decimals,
    updatedAt,
    nowMs,
    instrument.symbol
  );
}

interface YahooChartResponseJson {
  chart?: {
    result?: Array<{
      meta?: {
        regularMarketPrice?: number;
        previousClose?: number;
        chartPreviousClose?: number;
        regularMarketDayHigh?: number;
        regularMarketDayLow?: number;
        regularMarketOpen?: number;
      };
      timestamp?: number[];
      indicators?: {
        quote?: Array<{
          open?: Array<number | null>;
          high?: Array<number | null>;
          low?: Array<number | null>;
          close?: Array<number | null>;
        }>;
      };
    }>;
  };
}

/**
 * Fast async intraday 15m chart fetcher for foreign instruments (3000ms timeout, standard User-Agent,
 * encodeURIComponent symbol). Falls back gracefully to [] without blocking UI.
 */
export async function fetchYahooIntradayFast(
  yahooSymbol: string,
  decimals: number,
  signal?: AbortSignal
): Promise<{
  points: EnergyIntradayPoint[];
  fallbackQuote: EnergyQuoteRecord | null;
}> {
  if (!yahooSymbol) return { points: [], fallbackQuote: null };
  const url = `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(yahooSymbol)}?interval=15m&range=1d`;
  try {
    const text = await fetchDirectText(url, {
      userAgent: STANDARD_BROWSER_UA,
      charset: 'utf-8',
      timeoutMs: 3000,
      signal,
    });
    const parsed = JSON.parse(text) as YahooChartResponseJson;
    const res = parsed?.chart?.result?.[0];
    if (!res) return { points: [], fallbackQuote: null };

    const meta = res.meta || {};
    const timestamps = Array.isArray(res.timestamp) ? res.timestamp : [];
    const qData = res.indicators?.quote?.[0];
    const closes = qData?.close || [];
    const highs = qData?.high || [];
    const lows = qData?.low || [];
    const opens = qData?.open || [];

    const points: EnergyIntradayPoint[] = [];
    let barHigh = 0;
    let barLow = Infinity;
    let firstOpen = 0;

    for (let i = 0; i < timestamps.length; i += 1) {
      const c = closes[i];
      const h = highs[i];
      const l = lows[i];
      const o = opens[i];
      if (typeof o === 'number' && o > 0 && firstOpen === 0) firstOpen = o;
      if (typeof h === 'number' && h > barHigh) barHigh = h;
      if (typeof l === 'number' && l > 0 && l < barLow) barLow = l;
      if (typeof c === 'number' && Number.isFinite(c) && c > 0) {
        const d = new Date(timestamps[i] * 1000);
        const hh = String(d.getHours()).padStart(2, '0');
        const mm = String(d.getMinutes()).padStart(2, '0');
        points.push({
          timeLabel: `${hh}:${mm}`,
          price: Number(c.toFixed(Math.max(0, decimals))),
        });
      }
    }

    const lastClose = points.length > 0 ? points[points.length - 1].price : 0;
    const rawPrice =
      typeof meta.regularMarketPrice === 'number' && meta.regularMarketPrice > 0
        ? meta.regularMarketPrice
        : lastClose;
    const rawPrev =
      typeof meta.previousClose === 'number' && meta.previousClose > 0
        ? meta.previousClose
        : typeof meta.chartPreviousClose === 'number' && meta.chartPreviousClose > 0
        ? meta.chartPreviousClose
        : 0;
    const rawOpen =
      typeof meta.regularMarketOpen === 'number' && meta.regularMarketOpen > 0
        ? meta.regularMarketOpen
        : firstOpen;
    const rawHigh =
      typeof meta.regularMarketDayHigh === 'number' && meta.regularMarketDayHigh > 0
        ? meta.regularMarketDayHigh
        : barHigh;
    const rawLow =
      typeof meta.regularMarketDayLow === 'number' && meta.regularMarketDayLow > 0
        ? meta.regularMarketDayLow
        : barLow < Infinity
        ? barLow
        : 0;

    const nowMs = Date.now();
    const updatedAt = new Date(nowMs).toLocaleTimeString([], {
      hour12: false,
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    });

    const fallbackQuote = computeSelfConsistentQuote(
      rawPrice,
      rawOpen,
      rawHigh,
      rawLow,
      rawPrev,
      decimals,
      updatedAt,
      nowMs,
      yahooSymbol,
      points
    );

    return { points, fallbackQuote };
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') {
      throw err;
    }
    return { points: [], fallbackQuote: null };
  }
}

export async function loadCachedEnergyQuotesIdb(): Promise<Record<string, EnergyQuoteRecord>> {
  const rows = await loadAllMarketQuotesStoreIdb<EnergyQuoteRecord>();
  const map: Record<string, EnergyQuoteRecord> = {};
  for (const row of rows) {
    if (row && typeof row.symbol === 'string' && typeof row.price === 'number' && row.price > 0) {
      map[row.symbol] = row;
    }
  }
  return map;
}

export async function saveCachedEnergyQuotesIdb(
  quotesMap: Record<string, EnergyQuoteRecord>
): Promise<void> {
  const validRecords = Object.values(quotesMap).filter(
    (q) => q && typeof q.symbol === 'string' && typeof q.price === 'number' && q.price > 0
  );
  if (validRecords.length === 0) return;
  await saveMarketQuotesBatchStoreIdb(validRecords);
}

export async function loadCustomEnergyWatchlistIdb(): Promise<EnergyInstrumentConfig[]> {
  const saved = await loadEnergyPackIdb<EnergyInstrumentConfig[]>(ENERGY_CUSTOM_WATCHLIST_PACK_ID);
  if (!Array.isArray(saved)) return [];
  return saved.filter((item) => item && typeof item.symbol === 'string' && typeof item.name === 'string');
}

export async function saveCustomEnergyWatchlistIdb(
  list: EnergyInstrumentConfig[]
): Promise<void> {
  await saveEnergyPackIdb(ENERGY_CUSTOM_WATCHLIST_PACK_ID, '2.0.0', list.length, list);
}

export async function fetchAllEnergyMarketQuotes(
  instruments: EnergyInstrumentConfig[],
  existingCache: Record<string, EnergyQuoteRecord>,
  signal?: AbortSignal
): Promise<Record<string, EnergyQuoteRecord>> {
  if (signal?.aborted) {
    throw new DOMException('Aborted', 'AbortError');
  }

  const nowMs = Date.now();
  const updatedAt = new Date(nowMs).toLocaleTimeString([], {
    hour12: false,
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });

  const merged: Record<string, EnergyQuoteRecord> = { ...existingCache };
  const bySinaCode = new Map<string, EnergyInstrumentConfig>();
  const customSinaCodes: string[] = [];

  for (const inst of instruments) {
    if (inst.sinaCode) {
      bySinaCode.set(inst.sinaCode, inst);
      if (
        !PRIMARY_SINA_BATCH_CODES.includes(inst.sinaCode as (typeof PRIMARY_SINA_BATCH_CODES)[number])
      ) {
        customSinaCodes.push(inst.sinaCode);
      }
    }
  }

  let sinaSucceededCount = 0;

  // 1. Primary Single-Batch Direct Channel (Sina native /rn= path, NO trailing '&')
  const primaryUrl = `https://hq.sinajs.cn/rn=${Date.now()}/list=${PRIMARY_SINA_BATCH_CODES.join(',')}`;
  const sinaUrls = [primaryUrl];
  if (customSinaCodes.length > 0) {
    sinaUrls.push(`https://hq.sinajs.cn/rn=${Date.now()}/list=${customSinaCodes.join(',')}`);
  }

  await Promise.allSettled(
    sinaUrls.map(async (url) => {
      const text = await fetchDirectText(url, {
        referer: 'https://finance.sina.com.cn/',
        charset: 'gb18030',
        timeoutMs: 7500,
        signal,
      });
      if (!text) return;
      const lines = text.split(';');
      for (const rawLine of lines) {
        const match = rawLine.match(/var\s+hq_str_([a-zA-Z0-9_]+)\s*=\s*"([^"]*)"/);
        if (!match) continue;
        const code = match[1];
        const payload = match[2];
        const inst = bySinaCode.get(code);
        if (!inst) continue;
        const parsed = parseSinaQuoteLine(code, payload, inst, updatedAt, nowMs);
        if (parsed && parsed.price > 0) {
          sinaSucceededCount += 1;
          merged[inst.symbol] = {
            ...merged[inst.symbol],
            ...parsed,
          };
        }
      }
    })
  );

  if (signal?.aborted) {
    throw new DOMException('Aborted', 'AbortError');
  }

  // 2. GFEX Fallback (`LC0` / `SI0`): automatically degrade to Tencent Finance when Sina lacks >0 price
  const needsLcFallback =
    instruments.some((i) => i.symbol === 'nf_LC0') &&
    (!merged['nf_LC0'] || merged['nf_LC0'].fetchedAtMs !== nowMs || merged['nf_LC0'].price <= 0);
  const needsSiFallback =
    instruments.some((i) => i.symbol === 'nf_SI0') &&
    (!merged['nf_SI0'] || merged['nf_SI0'].fetchedAtMs !== nowMs || merged['nf_SI0'].price <= 0);

  const tencentCodesToQuery: string[] = [];
  if (needsLcFallback) tencentCodesToQuery.push('r_LC0');
  if (needsSiFallback) tencentCodesToQuery.push('r_SI0');

  if (sinaSucceededCount === 0) {
    for (const inst of instruments) {
      if (
        inst.tencentFallbackCode &&
        !tencentCodesToQuery.includes(inst.tencentFallbackCode)
      ) {
        tencentCodesToQuery.push(inst.tencentFallbackCode);
      }
    }
  }

  if (tencentCodesToQuery.length > 0) {
    try {
      const tencentText = await fetchDirectText(
        `https://qt.gtimg.cn/q=${tencentCodesToQuery.join(',')}`,
        {
          charset: 'gb18030',
          timeoutMs: 6500,
          signal,
        }
      );
      const tLines = tencentText.split(';');
      for (const line of tLines) {
        const match = line.match(/v_(?:r_)?([a-zA-Z0-9_]+)="([^"]+)"/);
        if (!match) continue;
        const rawCode = match[1];
        const inst = instruments.find(
          (i) =>
            i.tencentFallbackCode === rawCode ||
            i.tencentFallbackCode === `r_${rawCode}` ||
            i.sinaCode === rawCode
        );
        if (!inst) continue;
        const parsed = parseTencentQuotePayload(match[2], inst, updatedAt, nowMs);
        if (parsed && parsed.price > 0) {
          merged[inst.symbol] = {
            ...merged[inst.symbol],
            ...parsed,
          };
        }
      }
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') throw err;
    }
  }

  if (signal?.aborted) {
    throw new DOMException('Aborted', 'AbortError');
  }

  // 3. Yahoo fallback ONLY for custom Yahoo-only tickers or foreign instruments missed by Sina
  const yahooFallbackTargets = instruments.filter(
    (inst) =>
      Boolean(inst.yahooSymbol) &&
      (inst.protocol === 'yahoo' ||
        !merged[inst.symbol] ||
        merged[inst.symbol].fetchedAtMs !== nowMs ||
        merged[inst.symbol].price <= 0)
  );

  if (yahooFallbackTargets.length > 0) {
    await Promise.allSettled(
      yahooFallbackTargets.map(async (inst) => {
        if (!inst.yahooSymbol) return;
        const { fallbackQuote } = await fetchYahooIntradayFast(
          inst.yahooSymbol,
          inst.decimals,
          signal
        );
        if (fallbackQuote && fallbackQuote.price > 0) {
          merged[inst.symbol] = {
            ...merged[inst.symbol],
            ...fallbackQuote,
            symbol: inst.symbol,
          };
        }
      })
    );
  }

  // Write ONLY records with price > 0 to unified openAppDB() market_quotes store
  await saveCachedEnergyQuotesIdb(merged);
  return merged;
}

/**
 * Builds deterministic intraday trajectory points from Open / High / Low / Price
 * for instant rendering when real 15m tick series is unavailable or timed out.
 */
export function buildIntradayRangePoints(quote: EnergyQuoteItem): EnergyIntradayPoint[] {
  if (quote.intradayPoints && quote.intradayPoints.length >= 4) {
    return quote.intradayPoints;
  }
  if (quote.price <= 0) return [];
  const open = quote.open > 0 ? quote.open : quote.prevClose > 0 ? quote.prevClose : quote.price;
  const high = Math.max(quote.high || 0, quote.price, open);
  const low = quote.low > 0 ? Math.min(quote.low, quote.price, open) : Math.min(quote.price, open);
  const close = quote.price;

  const wentUpFirst = close >= open;
  const mid1 = wentUpFirst ? low : high;
  const mid2 = wentUpFirst ? high : low;
  const midAvg = (open + close + high + low) / 4;

  const rawValues = [
    open,
    open + (mid1 - open) * 0.55,
    mid1,
    (mid1 + midAvg) / 2,
    midAvg,
    (midAvg + mid2) / 2,
    mid2,
    mid2 + (close - mid2) * 0.65,
    close,
  ];
  const labels = [
    '09:00',
    '10:00',
    '11:00',
    '13:30',
    '14:30',
    '15:00',
    '21:00',
    '22:30',
    quote.updatedAt ? quote.updatedAt.slice(0, 5) : '最新',
  ];

  return rawValues.map((v, idx) => ({
    timeLabel: labels[idx] || '',
    price: Number(v.toFixed(Math.max(0, quote.decimals))),
  }));
}
