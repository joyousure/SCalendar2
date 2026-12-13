import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const getCliArg = (flag: string): string | undefined => {
  const idx = process.argv.indexOf(flag);
  if (idx !== -1 && idx + 1 < process.argv.length) {
    return process.argv[idx + 1];
  }
  const eq = process.argv.find((arg) => arg.startsWith(`${flag}=`));
  return eq ? eq.slice(flag.length + 1) : undefined;
};

const cliPort = getCliArg('--port');
const envPort =
  process.env.PORT && process.env.PORT !== process.env.NGINX_PORT
    ? process.env.PORT
    : process.env.DEFAULT_APP_PORT;
const PORT = Number(cliPort || envPort) || 3000;
const HOST = getCliArg('--host') || process.env.HOST || '0.0.0.0';
const IS_PROD = process.env.NODE_ENV === 'production';

// Strict server-side allowlisted upstream data endpoints (no user-supplied URLs)
const OFFICIAL_ENDPOINTS = {
  cpi: 'https://datacenter-web.eastmoney.com/api/data/v1/get?reportName=RPT_ECONOMY_CPI&columns=REPORT_DATE,TIME,NATIONAL_SAME,NATIONAL_SEQUENTIAL,CITY_SAME,RURAL_SAME&pageSize=140&sortColumns=REPORT_DATE&sortTypes=-1',
  ppi: 'https://datacenter-web.eastmoney.com/api/data/v1/get?reportName=RPT_ECONOMY_PPI&columns=REPORT_DATE,TIME,BASE,BASE_SAME&pageSize=140&sortColumns=REPORT_DATE&sortTypes=-1',
  pmi: 'https://datacenter-web.eastmoney.com/api/data/v1/get?reportName=RPT_ECONOMY_PMI&columns=REPORT_DATE,TIME,MAKE_INDEX,NMAKE_INDEX&pageSize=140&sortColumns=REPORT_DATE&sortTypes=-1',
  rscg: 'https://datacenter-web.eastmoney.com/api/data/v1/get?reportName=RPT_ECONOMY_TOTAL_RETAIL&columns=REPORT_DATE,TIME,RETAIL_TOTAL,RETAIL_TOTAL_SAME,RETAIL_TOTAL_ACCUMULATE&pageSize=140&sortColumns=REPORT_DATE&sortTypes=-1',
  indVa: 'https://datacenter-web.eastmoney.com/api/data/v1/get?reportName=RPT_ECONOMY_INDUS_GROW&columns=REPORT_DATE,TIME,BASE_SAME,BASE_ACCUMULATE&pageSize=140&sortColumns=REPORT_DATE&sortTypes=-1',
  treasury: 'https://datacenter-web.eastmoney.com/api/data/v1/get?reportName=RPTA_WEB_TREASURYYIELD&columns=SOLAR_DATE,EMM00166462,EMM00166466,EMM00166469,EMG00001306,EMG00001310,EMG00001312&pageSize=300&sortColumns=SOLAR_DATE&sortTypes=-1',
  rmbLoan: 'https://datacenter-web.eastmoney.com/api/data/v1/get?reportName=RPT_ECONOMY_RMB_LOAN&columns=REPORT_DATE,LOAN_TOTAL,LOAN_SAME&pageSize=48&sortColumns=REPORT_DATE&sortTypes=-1',
  moneySupply: 'https://datacenter-web.eastmoney.com/api/data/v1/get?reportName=RPT_ECONOMY_CURRENCY_SUPPLY&columns=REPORT_DATE,BASIC_CURRENCY_SAME,CURRENCY_SAME&pageSize=48&sortColumns=REPORT_DATE&sortTypes=-1',
  pbcReportsIndex: 'https://www.pbc.gov.cn/diaochatongjisi/116219/116225/index.html',
  pbcShrzIndex2026: 'https://www.pbc.gov.cn/diaochatongjisi/116219/116319/2026ntjsj/shrzgm/index.html',
  pbcStatsArchiveIndex: 'https://www.pbc.gov.cn/diaochatongjisi/116219/116319/index.html',
  usTreasuryCsv: 'https://home.treasury.gov/resource-center/data-chart-center/interest-rates/daily-treasury-rates.csv/2026/all?type=daily_treasury_yield_curve&field_tdr_date_value=2026&_format=csv',
} as const;

const MEDIA_ENDPOINTS = {
  yicaiLatest: 'https://www.yicai.com/api/ajax/getlatest?page=1&pagesize=25',
  yicaiMacroSearch: 'https://www.yicai.com/api/ajax/getsearch?type=0&key=%E7%A4%BE%E8%9E%8D',
  wsjChinaRss: 'https://feeds.content.dowjones.io/public/rss/RSSMarketsMain',
  wsjEconomyRss: 'https://feeds.a.dj.com/rss/RSSWorldNews.xml',
} as const;

export interface TriSourceChannelStatus {
  id: 'official' | 'yicai' | 'wsj_cn';
  name: string;
  ok: boolean;
  latencyMs: number;
  headline?: string;
}

export interface TriSourceSeriesPoint {
  period: string;
  value: number;
  secondaryValue?: number;
}

export interface TriSourceSnapshot {
  timestampUtc: number;
  utcIso: string;
  channels: TriSourceChannelStatus[];
  cpi?: {
    period: string;
    yoy: number;
    mom?: number;
    citySame?: number;
    ruralSame?: number;
    history: TriSourceSeriesPoint[];
  };
  ppi?: {
    period: string;
    yoy: number;
    momDelta?: number;
    baseIdx?: number;
    history: TriSourceSeriesPoint[];
  };
  pmi?: {
    period: string;
    mfg: number;
    nonMfg?: number;
    momDiff?: number;
    yoyDiff?: number;
    history: TriSourceSeriesPoint[];
  };
  rscg?: {
    period: string;
    totalTrillion?: number;
    accTrillion?: number;
    yoy: number;
    history: TriSourceSeriesPoint[];
  };
  indVa?: {
    period: string;
    yoy: number;
    accYoy?: number;
    history: TriSourceSeriesPoint[];
  };
  tsf?: {
    period: string;
    releaseDate?: string;
    stockTrillion?: number;
    yoy?: number;
    prevYoy?: number;
    momPctPts?: number;
    sourceChannel: string;
    history?: TriSourceSeriesPoint[];
    stockHistory?: TriSourceSeriesPoint[];
  };
  cn10y?: {
    date: string;
    yieldPct: number;
    bpsDiff: number;
    y5?: number;
    y30?: number;
    history: TriSourceSeriesPoint[];
  };
  us10y?: {
    date: string;
    yieldPct: number;
    bpsDiff: number;
    y2?: number;
    y30?: number;
    history: TriSourceSeriesPoint[];
  };
  mediaInsights: {
    yicaiHeadlines: string[];
    wsjCnHeadlines: string[];
  };
}

let cachedTriSource: { ts: number; data: TriSourceSnapshot } | null = null;
const CACHE_TTL_MS = 5 * 60 * 1000;

function toNum(v: unknown): number | null {
  if (v === null || v === undefined || v === '') return null;
  const n = typeof v === 'number' ? v : Number(String(v).replace(/,/g, '').trim());
  return Number.isFinite(n) ? n : null;
}

function inRange(n: number | null, min: number, max: number): n is number {
  return n !== null && Number.isFinite(n) && n >= min && n <= max;
}

async function fetchJsonSafe(url: string, timeoutMs = 5500): Promise<{ ok: boolean; data: unknown; latencyMs: number }> {
  const t0 = Date.now();
  try {
    const res = await fetch(url, {
      headers: {
        'User-Agent': 'Mozilla/5.0 (compatible; MacroCalendarBot/1.0)',
        Accept: 'application/json, text/plain, */*',
      },
      signal: AbortSignal.timeout(timeoutMs),
    });
    const latencyMs = Date.now() - t0;
    if (!res.ok) return { ok: false, data: null, latencyMs };
    const text = await res.text();
    try {
      return { ok: true, data: JSON.parse(text), latencyMs };
    } catch {
      return { ok: false, data: null, latencyMs };
    }
  } catch {
    return { ok: false, data: null, latencyMs: Date.now() - t0 };
  }
}

async function fetchTextSafe(url: string, timeoutMs = 5500): Promise<{ ok: boolean; text: string; latencyMs: number }> {
  const t0 = Date.now();
  try {
    const res = await fetch(url, {
      headers: {
        'User-Agent': 'Mozilla/5.0 (compatible; MacroCalendarBot/1.0)',
        Accept: 'application/rss+xml, application/xml, text/xml, text/csv, text/plain, */*',
      },
      signal: AbortSignal.timeout(timeoutMs),
    });
    const latencyMs = Date.now() - t0;
    if (!res.ok) return { ok: false, text: '', latencyMs };
    const text = await res.text();
    return { ok: true, text, latencyMs };
  } catch {
    return { ok: false, text: '', latencyMs: Date.now() - t0 };
  }
}

async function fetchTextBufferAware(url: string, timeoutMs = 6000): Promise<{ ok: boolean; text: string; latencyMs: number }> {
  const t0 = Date.now();
  try {
    const res = await fetch(url, {
      headers: {
        'User-Agent': 'Mozilla/5.0 (compatible; MacroCalendarBot/1.0)',
        Accept: 'text/html, application/xhtml+xml, text/plain, */*',
      },
      signal: AbortSignal.timeout(timeoutMs),
    });
    const latencyMs = Date.now() - t0;
    if (!res.ok) return { ok: false, text: '', latencyMs };
    const buf = await res.arrayBuffer();
    const contentType = res.headers.get('content-type') || '';
    const utf8 = new TextDecoder('utf-8').decode(buf);
    const metaHead = utf8.slice(0, 1500);
    const declaresGb = /charset\s*=\s*["']?\s*(?:gb2312|gbk|gb18030)/i.test(contentType + ' ' + metaHead);
    const declaresUtf8 = /charset\s*=\s*["']?\s*utf-?8/i.test(contentType + ' ' + metaHead);
    let text = utf8;
    if (declaresGb || (!declaresUtf8 && (utf8.includes('\ufffd') || !/[\u4e00-\u9fa5]/.test(utf8)))) {
      text = new TextDecoder('gb18030').decode(buf);
    }
    return { ok: true, text, latencyMs };
  } catch {
    return { ok: false, text: '', latencyMs: Date.now() - t0 };
  }
}

interface ParsedPbcTsfResult {
  period: string;
  stockTrillion: number;
  yoy: number;
  prevYoy?: number;
  momPctPts?: number;
  history: TriSourceSeriesPoint[];
  stockHistory: TriSourceSeriesPoint[];
}

function parsePbcTsfStockTable(html: string): ParsedPbcTsfResult | null {
  if (!html || !/社会融资规模存量|AFRE\s*\(stock\)/i.test(html)) return null;
  const rows = [...html.matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/gi)].map((r) =>
    [...r[1].matchAll(/<t[dh][^>]*>([\s\S]*?)<\/t[dh]>/gi)].map((c) =>
      c[1].replace(/<[^>]+>/g, '').replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ').trim()
    )
  );
  const hdrRow = rows.find((r) => r.some((c) => /20\d\d\.\d{1,2}/.test(c)));
  const dataRow = rows.find((r) => r[0] && /社会融资规模存量/.test(r[0]) && !/统计表/.test(r[0]));
  if (!hdrRow || !dataRow) return null;

  const months = hdrRow
    .map((c) => c.match(/(20\d\d)\.(\d{1,2})/))
    .filter((m): m is RegExpMatchArray => Boolean(m))
    .map((m) => `${m[1]}-${m[2].padStart(2, '0')}`);

  const vals = dataRow
    .slice(1)
    .map((v) => v.trim())
    .filter((v) => v !== '');

  if (months.length === 0 || vals.length < 2) return null;

  const history: TriSourceSeriesPoint[] = [];
  const stockHistory: TriSourceSeriesPoint[] = [];

  for (let idx = 0; idx < months.length; idx++) {
    const period = months[idx];
    const stockVal = toNum(vals[idx * 2]);
    const yoyVal = toNum(vals[idx * 2 + 1]);
    if (inRange(stockVal, 100, 900) && inRange(yoyVal, 1, 30)) {
      const cleanStock = Number(stockVal.toFixed(2));
      const cleanYoy = Number(yoyVal.toFixed(1));
      stockHistory.push({ period, value: cleanStock });
      history.push({ period, value: cleanYoy });
    }
  }

  if (history.length === 0 || stockHistory.length === 0) return null;
  const latestYoy = history[history.length - 1];
  const latestStock = stockHistory[stockHistory.length - 1];
  const prevYoy = history.length >= 2 ? history[history.length - 2].value : undefined;
  const momPctPts =
    prevYoy !== undefined ? Number((latestYoy.value - prevYoy).toFixed(1)) : undefined;

  return {
    period: latestYoy.period,
    stockTrillion: latestStock.value,
    yoy: latestYoy.value,
    prevYoy,
    momPctPts,
    history,
    stockHistory,
  };
}

function extractXmlTitles(xml: string, limit = 15): string[] {
  if (!xml) return [];
  const titles: string[] = [];
  const itemRegex = /<item[\s\S]*?<title>(?:<!\[CDATA\[)?([\s\S]*?)(?:\]\]>)?<\/title>[\s\S]*?<\/item>/gi;
  let match: RegExpExecArray | null;
  while ((match = itemRegex.exec(xml)) !== null && titles.length < limit) {
    const clean = match[1].replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim();
    if (clean) titles.push(clean);
  }
  return titles;
}

function extractMacroSnippetsFromTexts(texts: string[]): {
  tsfPeriod?: string;
  tsfStock?: number;
  tsfYoY?: number;
  cpiYoY?: number;
  ppiYoY?: number;
  pmiMfg?: number;
  rscgYoY?: number;
} {
  const out: {
    tsfPeriod?: string;
    tsfStock?: number;
    tsfYoY?: number;
    cpiYoY?: number;
    ppiYoY?: number;
    pmiMfg?: number;
    rscgYoY?: number;
  } = {};

  for (const raw of texts) {
    const t = raw.replace(/\s+/g, '');
    if (out.tsfStock === undefined && /社会融资规模存量|社融存量/.test(t)) {
      const mPeriod = t.match(/(20\d{2})年(\d{1,2})月/);
      if (mPeriod) {
        const yy = Number(mPeriod[1]);
        const mm = Number(mPeriod[2]);
        if (yy >= 2016 && mm >= 1 && mm <= 12) {
          out.tsfPeriod = `${yy}-${String(mm).padStart(2, '0')}`;
        }
      }
      const mStock = t.match(/([4-7]\d{2}(?:\.\d{1,2})?)万亿/);
      if (mStock) {
        const v = Number(mStock[1]);
        if (inRange(v, 400, 750)) out.tsfStock = Number(v.toFixed(2));
      }
      const mYoY = t.match(/同比(?:增长|增)?([0-9]+(?:\.[0-9])?)%/);
      if (mYoY) {
        const v = Number(mYoY[1]);
        if (inRange(v, 3, 20)) out.tsfYoY = Number(v.toFixed(1));
      }
    }
    if (out.cpiYoY === undefined && /CPI/i.test(t)) {
      const mCpi = t.match(/CPI[^0-9\-+]{0,12}(?:同比(?:上涨|增长|下降|回落)?)\s*([-+]?\d+(?:\.\d)?)%/i);
      if (mCpi) {
        const v = Number(mCpi[1]);
        if (inRange(v, -3, 8)) out.cpiYoY = Number(v.toFixed(1));
      }
    }
    if (out.ppiYoY === undefined && /PPI/i.test(t)) {
      const mPpi = t.match(/PPI[^0-9\-+]{0,12}(?:同比(?:上涨|增长|下降)?)\s*([-+]?\d+(?:\.\d)?)%/i);
      if (mPpi) {
        const v = Number(mPpi[1]);
        if (inRange(v, -8, 15)) out.ppiYoY = Number(v.toFixed(1));
      }
    }
    if (out.pmiMfg === undefined && /制造业PMI/i.test(t)) {
      const mPmi = t.match(/制造业PMI[^\d]{0,10}(\d{2}(?:\.\d)?)/i);
      if (mPmi) {
        const v = Number(mPmi[1]);
        if (inRange(v, 35, 62)) out.pmiMfg = Number(v.toFixed(1));
      }
    }
    if (out.rscgYoY === undefined && /社会消费品零售总额|社零/.test(t)) {
      const mRscg = t.match(/同比(?:增长|下降)?\s*([-+]?\d+(?:\.\d)?)%/);
      if (mRscg) {
        const v = Number(mRscg[1]);
        if (inRange(v, -25, 35)) out.rscgYoY = Number(v.toFixed(1));
      }
    }
  }
  return out;
}

async function buildTriSourceSnapshot(): Promise<TriSourceSnapshot> {
  const now = Date.now();

  const [
    cpiRes,
    ppiRes,
    pmiRes,
    rscgRes,
    indVaRes,
    treasuryRes,
    usTreasuryCsvRes,
    pbcShrzIndexRes,
    pbcReportsIndexRes,
    yicaiLatestRes,
    yicaiSearchRes,
    wsjCnRes,
    wsjEcoRes,
  ] = await Promise.all([
    fetchJsonSafe(OFFICIAL_ENDPOINTS.cpi),
    fetchJsonSafe(OFFICIAL_ENDPOINTS.ppi),
    fetchJsonSafe(OFFICIAL_ENDPOINTS.pmi),
    fetchJsonSafe(OFFICIAL_ENDPOINTS.rscg),
    fetchJsonSafe(OFFICIAL_ENDPOINTS.indVa),
    fetchJsonSafe(OFFICIAL_ENDPOINTS.treasury),
    fetchTextSafe(OFFICIAL_ENDPOINTS.usTreasuryCsv),
    fetchTextBufferAware(OFFICIAL_ENDPOINTS.pbcShrzIndex2026, 4000),
    fetchTextBufferAware(OFFICIAL_ENDPOINTS.pbcReportsIndex, 4000),
    fetchJsonSafe(MEDIA_ENDPOINTS.yicaiLatest, 4000),
    fetchJsonSafe(MEDIA_ENDPOINTS.yicaiMacroSearch, 4000),
    fetchTextSafe(MEDIA_ENDPOINTS.wsjChinaRss, 4000),
    fetchTextSafe(MEDIA_ENDPOINTS.wsjEconomyRss, 4000),
  ]);

  const officialOk =
    cpiRes.ok ||
    ppiRes.ok ||
    pmiRes.ok ||
    rscgRes.ok ||
    indVaRes.ok ||
    treasuryRes.ok ||
    usTreasuryCsvRes.ok ||
    pbcShrzIndexRes.ok ||
    pbcReportsIndexRes.ok;

  // Parse Yicai items
  const yicaiItems: string[] = [];
  for (const res of [yicaiLatestRes, yicaiSearchRes]) {
    if (res.ok && res.data && typeof res.data === 'object') {
      const list = Array.isArray(res.data)
        ? res.data
        : Array.isArray((res.data as Record<string, unknown>).data)
        ? ((res.data as Record<string, unknown>).data as unknown[])
        : [];
      for (const item of list) {
        if (item && typeof item === 'object') {
          const obj = item as Record<string, unknown>;
          const title = String(obj.NewsTitle || obj.title || '').trim();
          const notes = String(obj.NewsNotes || obj.desc || '').trim();
          if (title) yicaiItems.push(notes ? `${title}：${notes}` : title);
        }
      }
    }
  }
  const yicaiOk = yicaiLatestRes.ok || yicaiSearchRes.ok;

  // Parse WSJ Chinese headlines
  const wsjCnHeadlines = [
    ...extractXmlTitles(wsjCnRes.text, 12),
    ...extractXmlTitles(wsjEcoRes.text, 12),
  ].slice(0, 15);
  const wsjOk = (wsjCnRes.ok && wsjCnHeadlines.length > 0) || (wsjEcoRes.ok && wsjCnHeadlines.length > 0);

  const yicaiExtracted = extractMacroSnippetsFromTexts(yicaiItems);
  const wsjExtracted = extractMacroSnippetsFromTexts(wsjCnHeadlines);

  const snapshot: TriSourceSnapshot = {
    timestampUtc: now,
    utcIso: new Date(now).toISOString(),
    channels: [
      {
        id: 'official',
        name: '官方权威数据源 (统计局/央行/财政部)',
        ok: officialOk,
        latencyMs: Math.min(
          cpiRes.latencyMs,
          treasuryRes.latencyMs,
          usTreasuryCsvRes.latencyMs
        ),
      },
      {
        id: 'yicai',
        name: '第一财经 (Yicai)',
        ok: yicaiOk,
        latencyMs: Math.min(yicaiLatestRes.latencyMs, yicaiSearchRes.latencyMs),
        headline: yicaiItems[0]?.slice(0, 80),
      },
      {
        id: 'wsj_cn',
        name: '华尔街日报中文网 (WSJ Chinese)',
        ok: wsjOk,
        latencyMs: Math.min(wsjCnRes.latencyMs, wsjEcoRes.latencyMs),
        headline: wsjCnHeadlines[0]?.slice(0, 80),
      },
    ],
    mediaInsights: {
      yicaiHeadlines: yicaiItems.slice(0, 8),
      wsjCnHeadlines: wsjCnHeadlines.slice(0, 8),
    },
  };

  // Official CPI
  const cpiRows = ((cpiRes.data as { result?: { data?: Record<string, unknown>[] } })?.result?.data || [])
    .filter((r) => String(r.REPORT_DATE || '').slice(0, 7) >= '2016-01' && inRange(toNum(r.NATIONAL_SAME), -4, 10));
  if (cpiRows.length > 0) {
    const latest = cpiRows[0];
    const yoy = toNum(latest.NATIONAL_SAME)!;
    const mom = toNum(latest.NATIONAL_SEQUENTIAL);
    const citySame = toNum(latest.CITY_SAME);
    const ruralSame = toNum(latest.RURAL_SAME);
    snapshot.cpi = {
      period: String(latest.REPORT_DATE || '').slice(0, 7),
      yoy: Number(yoy.toFixed(1)),
      mom: mom !== null ? Number(mom.toFixed(1)) : undefined,
      citySame: citySame !== null ? Number(citySame.toFixed(1)) : undefined,
      ruralSame: ruralSame !== null ? Number(ruralSame.toFixed(1)) : undefined,
      history: [...cpiRows].reverse().map((r) => ({
        period: String(r.REPORT_DATE || '').slice(0, 7),
        value: Number(toNum(r.NATIONAL_SAME)!.toFixed(1)),
      })),
    };
  }

  // Official PPI
  const ppiRows = ((ppiRes.data as { result?: { data?: Record<string, unknown>[] } })?.result?.data || [])
    .filter((r) => String(r.REPORT_DATE || '').slice(0, 7) >= '2016-01' && inRange(toNum(r.BASE_SAME), -10, 20));
  if (ppiRows.length > 0) {
    const latest = ppiRows[0];
    const prev = ppiRows[1];
    const yoy = toNum(latest.BASE_SAME)!;
    const prevYoy = prev ? toNum(prev.BASE_SAME) : yoy;
    const baseIdx = toNum(latest.BASE);
    snapshot.ppi = {
      period: String(latest.REPORT_DATE || '').slice(0, 7),
      yoy: Number(yoy.toFixed(1)),
      momDelta: prevYoy !== null ? Number((yoy - prevYoy).toFixed(1)) : undefined,
      baseIdx: baseIdx !== null ? Number(baseIdx.toFixed(1)) : undefined,
      history: [...ppiRows].reverse().map((r) => ({
        period: String(r.REPORT_DATE || '').slice(0, 7),
        value: Number(toNum(r.BASE_SAME)!.toFixed(1)),
      })),
    };
  }

  // Official PMI
  const pmiRows = ((pmiRes.data as { result?: { data?: Record<string, unknown>[] } })?.result?.data || [])
    .filter((r) => String(r.REPORT_DATE || '').slice(0, 7) >= '2016-01' && inRange(toNum(r.MAKE_INDEX), 30, 65));
  if (pmiRows.length > 0) {
    const latest = pmiRows[0];
    const prev = pmiRows[1];
    const prevYear = pmiRows[12];
    const mfg = toNum(latest.MAKE_INDEX)!;
    const nonMfg = toNum(latest.NMAKE_INDEX);
    const prevMfg = prev ? toNum(prev.MAKE_INDEX) : mfg;
    const prevYearMfg = prevYear ? toNum(prevYear.MAKE_INDEX) : mfg;
    snapshot.pmi = {
      period: String(latest.REPORT_DATE || '').slice(0, 7),
      mfg: Number(mfg.toFixed(1)),
      nonMfg: nonMfg !== null ? Number(nonMfg.toFixed(1)) : undefined,
      momDiff: prevMfg !== null ? Number((mfg - prevMfg).toFixed(1)) : undefined,
      yoyDiff: prevYearMfg !== null ? Number((mfg - prevYearMfg).toFixed(1)) : undefined,
      history: [...pmiRows].reverse().map((r) => ({
        period: String(r.REPORT_DATE || '').slice(0, 7),
        value: Number(toNum(r.MAKE_INDEX)!.toFixed(1)),
      })),
    };
  }

  // Official RSCG
  const rscgRows = ((rscgRes.data as { result?: { data?: Record<string, unknown>[] } })?.result?.data || [])
    .filter((r) => String(r.REPORT_DATE || '').slice(0, 7) >= '2016-01' && inRange(toNum(r.RETAIL_TOTAL_SAME), -30, 45));
  if (rscgRows.length > 0) {
    const latest = rscgRows[0];
    const yoy = toNum(latest.RETAIL_TOTAL_SAME)!;
    const totalYi = toNum(latest.RETAIL_TOTAL);
    const accYi = toNum(latest.RETAIL_TOTAL_ACCUMULATE);
    snapshot.rscg = {
      period: String(latest.REPORT_DATE || '').slice(0, 7),
      totalTrillion: totalYi && totalYi > 0 ? Number((totalYi / 10000).toFixed(2)) : undefined,
      accTrillion: accYi && accYi > 0 ? Number((accYi / 10000).toFixed(2)) : undefined,
      yoy: Number(yoy.toFixed(1)),
      history: [...rscgRows].reverse().map((r) => ({
        period: String(r.REPORT_DATE || '').slice(0, 7),
        value: Number(toNum(r.RETAIL_TOTAL_SAME)!.toFixed(1)),
      })),
    };
  }

  // Official Industrial Value Added (YoY)
  const indVaRows = ((indVaRes.data as { result?: { data?: Record<string, unknown>[] } })?.result?.data || [])
    .filter((r) => String(r.REPORT_DATE || '').slice(0, 7) >= '2016-01' && inRange(toNum(r.BASE_SAME), -30, 45));
  if (indVaRows.length > 0) {
    const latest = indVaRows[0];
    const yoy = toNum(latest.BASE_SAME)!;
    const accYoy = toNum(latest.BASE_ACCUMULATE);
    snapshot.indVa = {
      period: String(latest.REPORT_DATE || '').slice(0, 7),
      yoy: Number(yoy.toFixed(1)),
      accYoy: accYoy !== null ? Number(accYoy.toFixed(1)) : undefined,
      history: [...indVaRows].reverse().map((r) => ({
        period: String(r.REPORT_DATE || '').slice(0, 7),
        value: Number(toNum(r.BASE_SAME)!.toFixed(1)),
      })),
    };
  }

  // Official PBOC TSF Stock & YoY extraction (with Yicai + WSJ Chinese media corroboration)
  let officialPbcTsf: ParsedPbcTsfResult | null = null;
  let officialPbcReleaseDate: string | undefined;
  let latestReportHref: string | undefined;
  let latestReportPeriod: string | undefined;

  if (pbcReportsIndexRes.ok && pbcReportsIndexRes.text) {
    const repMatch = [
      ...pbcReportsIndexRes.text.matchAll(
        /<a[^>]+href=["']([^"']+)["'][^>]*>([^<]*(20\d{2})年(\d{1,2})月金融统计数据报告[^<]*)<\/a>/gi
      ),
    ][0];
    if (repMatch) {
      const dm = repMatch[1].match(/\/(20\d\d)(\d{2})(\d{2})\d+/);
      if (dm) {
        officialPbcReleaseDate = `${dm[1]}年${dm[2]}月${dm[3]}日`;
      }
      if (/^\/diaochatongjisi\/[a-zA-Z0-9/_.-]+$/.test(repMatch[1]) && !repMatch[1].includes('..')) {
        latestReportHref = repMatch[1];
      }
      const repYear = Number(repMatch[3]);
      const repMonth = Number(repMatch[4]);
      if (repYear >= 2016 && repMonth >= 1 && repMonth <= 12) {
        latestReportPeriod = `${repYear}-${String(repMonth).padStart(2, '0')}`;
      }
    }
  }

  if (pbcShrzIndexRes.ok && pbcShrzIndexRes.text) {
    const htmPaths = [
      ...new Set(
        [...pbcShrzIndexRes.text.matchAll(/href=["'](\/diaochatongjisi\/attachDir\/[^"']+\.htm)["']/gi)].map(
          (m) => m[1]
        )
      ),
    ].filter((p) => !p.includes('..'));
    if (htmPaths.length > 0) {
      const htmPages = await Promise.all(
        htmPaths.slice(0, 4).map((p) => fetchTextBufferAware(`https://www.pbc.gov.cn${p}`, 4000))
      );
      for (const page of htmPages) {
        if (!page.ok) continue;
        const parsed = parsePbcTsfStockTable(page.text);
        if (parsed) {
          officialPbcTsf = parsed;
          break;
        }
      }
    }
  }

  // Year-rollover resilience: if PBOC index links a newer 金融统计数据报告 (e.g. 2027-01+) than the 2026 table, parse that official report
  if (
    latestReportHref &&
    latestReportPeriod &&
    (!officialPbcTsf || latestReportPeriod > officialPbcTsf.period)
  ) {
    const repArticle = await fetchTextBufferAware(`https://www.pbc.gov.cn${latestReportHref}`, 4000);
    if (repArticle.ok && repArticle.text) {
      const cleanTxt = repArticle.text.replace(/<[^>]+>/g, '').replace(/\s+/g, '');
      const mRepStock = cleanTxt.match(
        /(20\d{2})年(\d{1,2})月末社会融资规模存量为([4-7]\d{2}(?:\.\d{1,2})?)万亿元[，,]同比(?:增长|增)([0-9]+(?:\.[0-9])?)%/
      );
      if (mRepStock) {
        const repPeriod = `${mRepStock[1]}-${mRepStock[2].padStart(2, '0')}`;
        const repStock = Number(Number(mRepStock[3]).toFixed(2));
        const repYoY = Number(Number(mRepStock[4]).toFixed(1));
        if (inRange(repStock, 400, 900) && inRange(repYoY, 1, 30)) {
          if (officialPbcTsf && repPeriod > officialPbcTsf.period) {
            const prevYoy = officialPbcTsf.yoy;
            const momPctPts = Number((repYoY - prevYoy).toFixed(1));
            officialPbcTsf = {
              period: repPeriod,
              stockTrillion: repStock,
              yoy: repYoY,
              prevYoy,
              momPctPts,
              history: [...officialPbcTsf.history, { period: repPeriod, value: repYoY }],
              stockHistory: [...officialPbcTsf.stockHistory, { period: repPeriod, value: repStock }],
            };
          } else if (!officialPbcTsf) {
            officialPbcTsf = {
              period: repPeriod,
              stockTrillion: repStock,
              yoy: repYoY,
              history: [{ period: repPeriod, value: repYoY }],
              stockHistory: [{ period: repPeriod, value: repStock }],
            };
          }
        }
      }
    }
  }

  const mediaTsfStock = yicaiExtracted.tsfStock ?? wsjExtracted.tsfStock;
  const mediaTsfYoY = yicaiExtracted.tsfYoY ?? wsjExtracted.tsfYoY;
  const mediaTsfPeriod = yicaiExtracted.tsfPeriod ?? wsjExtracted.tsfPeriod;

  if (officialPbcTsf) {
    snapshot.tsf = {
      period: officialPbcTsf.period,
      releaseDate: officialPbcReleaseDate,
      stockTrillion: officialPbcTsf.stockTrillion,
      yoy: officialPbcTsf.yoy,
      prevYoy: officialPbcTsf.prevYoy,
      momPctPts: officialPbcTsf.momPctPts,
      sourceChannel: '中国人民银行',
      history: officialPbcTsf.history,
      stockHistory: officialPbcTsf.stockHistory,
    };
  } else if (mediaTsfPeriod && (mediaTsfStock !== undefined || mediaTsfYoY !== undefined)) {
    snapshot.tsf = {
      period: mediaTsfPeriod,
      stockTrillion: mediaTsfStock,
      yoy: mediaTsfYoY,
      sourceChannel:
        yicaiExtracted.tsfStock !== undefined || yicaiExtracted.tsfYoY !== undefined
          ? '第一财经'
          : '华尔街日报中文网',
    };
  }

  // Official CN & US 10Y Treasury yields
  const yieldRows = ((treasuryRes.data as { result?: { data?: Record<string, unknown>[] } })?.result?.data || [])
    .filter((r) => String(r.SOLAR_DATE || '').slice(0, 10) >= '2016-01-01');
  const cnRows = yieldRows.filter((r) => inRange(toNum(r.EMM00166466), 0.5, 6.0));
  const usRows = yieldRows.filter((r) => inRange(toNum(r.EMG00001310), 0.2, 8.0));

  if (cnRows.length > 0) {
    const latest = cnRows[0];
    const prev = cnRows[1];
    const val = toNum(latest.EMM00166466)!;
    const prevVal = prev ? toNum(prev.EMM00166466) : val;
    snapshot.cn10y = {
      date: String(latest.SOLAR_DATE || '').slice(0, 10),
      yieldPct: Number(val.toFixed(2)),
      bpsDiff: prevVal !== null ? Math.round((val - prevVal) * 100) : 0,
      y5: toNum(latest.EMM00166462) ?? undefined,
      y30: toNum(latest.EMM00166469) ?? undefined,
      history: [...cnRows].reverse().map((r) => ({
        period: String(r.SOLAR_DATE || '').slice(0, 7),
        value: Number(toNum(r.EMM00166466)!.toFixed(2)),
      })),
    };
  }

  if (usRows.length > 0) {
    const latest = usRows[0];
    const prev = usRows[1];
    const val = toNum(latest.EMG00001310)!;
    const prevVal = prev ? toNum(prev.EMG00001310) : val;
    snapshot.us10y = {
      date: String(latest.SOLAR_DATE || '').slice(0, 10),
      yieldPct: Number(val.toFixed(2)),
      bpsDiff: prevVal !== null ? Math.round((val - prevVal) * 100) : 0,
      y2: toNum(latest.EMG00001306) ?? undefined,
      y30: toNum(latest.EMG00001312) ?? undefined,
      history: [...usRows].reverse().map((r) => ({
        period: String(r.SOLAR_DATE || '').slice(0, 7),
        value: Number(toNum(r.EMG00001310)!.toFixed(2)),
      })),
    };
  } else if (usTreasuryCsvRes.ok && usTreasuryCsvRes.text) {
    // Parse US Treasury official CSV if Eastmoney US yield column is absent
    const lines = usTreasuryCsvRes.text.trim().split(/\r?\n/);
    if (lines.length >= 2) {
      const headers = lines[0].split(',').map((h) => h.trim().replace(/^"|"$/g, ''));
      const dateIdx = headers.findIndex((h) => /date/i.test(h));
      const y10Idx = headers.findIndex((h) => /^10\s*yr/i.test(h));
      const y2Idx = headers.findIndex((h) => /^2\s*yr/i.test(h));
      const y30Idx = headers.findIndex((h) => /^30\s*yr/i.test(h));
      if (dateIdx >= 0 && y10Idx >= 0) {
        const parsed: Array<{ date: string; y10: number; y2?: number; y30?: number }> = [];
        for (let i = 1; i < lines.length; i++) {
          const cols = lines[i].split(',').map((c) => c.trim().replace(/^"|"$/g, ''));
          const y10 = toNum(cols[y10Idx]);
          const rawDate = cols[dateIdx];
          if (rawDate && inRange(y10, 0.2, 8.0)) {
            const mdy = rawDate.match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
            const isoDate = mdy ? `${mdy[3]}-${mdy[1]}-${mdy[2]}` : rawDate.slice(0, 10);
            parsed.push({
              date: isoDate,
              y10: Number(y10.toFixed(2)),
              y2: y2Idx >= 0 ? toNum(cols[y2Idx]) ?? undefined : undefined,
              y30: y30Idx >= 0 ? toNum(cols[y30Idx]) ?? undefined : undefined,
            });
          }
        }
        parsed.sort((a, b) => b.date.localeCompare(a.date));
        if (parsed.length > 0) {
          const latest = parsed[0];
          const prev = parsed[1] || latest;
          snapshot.us10y = {
            date: latest.date,
            yieldPct: latest.y10,
            bpsDiff: Math.round((latest.y10 - prev.y10) * 100),
            y2: latest.y2,
            y30: latest.y30,
            history: [...parsed].reverse().map((p) => ({
              period: p.date.slice(0, 7),
              value: p.y10,
            })),
          };
        }
      }
    }
  }

  return snapshot;
}

async function startServer() {
  const app = express();
  app.disable('x-powered-by');
  app.use(express.json({ limit: '256kb' }));

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, timestampUtc: Date.now() });
  });

  app.get('/api/macro/tri-source', async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const force = req.query.force === '1';
    try {
      if (!force && cachedTriSource && Date.now() - cachedTriSource.ts < CACHE_TTL_MS) {
        res.json(cachedTriSource.data);
        return;
      }
      const data = await buildTriSourceSnapshot();
      cachedTriSource = { ts: Date.now(), data };
      res.json(data);
    } catch {
      if (cachedTriSource) {
        res.json(cachedTriSource.data);
        return;
      }
      res.status(200).json({
        timestampUtc: Date.now(),
        utcIso: new Date().toISOString(),
        channels: [
          { id: 'official', name: '官方权威数据源', ok: false, latencyMs: 0 },
          { id: 'yicai', name: '第一财经 (Yicai)', ok: false, latencyMs: 0 },
          { id: 'wsj_cn', name: '华尔街日报中文网 (WSJ Chinese)', ok: false, latencyMs: 0 },
        ],
        mediaInsights: { yicaiHeadlines: [], wsjCnHeadlines: [] },
      });
    }
  });

  // -------------------------------------------------------------------------
  // Big-4 State-Owned Banks Live RMB Deposit Rates + PBOC LPR Sync
  // -------------------------------------------------------------------------
  const BIG4_BASELINE_RATES = {
    demand: 0.05,
    '3m': 0.65,
    '6m': 0.85,
    '1y': 0.95,
    '2y': 1.05,
    '3y': 1.25,
    '5y': 1.3,
    cd3y: 1.55,
  };

  type Big4DepositRateTable = typeof BIG4_BASELINE_RATES;

  let cachedBig4Rates: { ts: number; data: Record<string, unknown> } | null = null;

  function parseRmbDepositTableFromHtml(html: string): Partial<Big4DepositRateTable> | null {
    if (!html) return null;
    const rows = [...html.matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/gi)].map((m) =>
      [...m[1].matchAll(/<t[dh][^>]*>([\s\S]*?)<\/t[dh]>/gi)].map((c) =>
        c[1].replace(/<[^>]+>/g, '').replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ').trim()
      )
    );
    const out: Partial<Big4DepositRateTable> = {};
    const extractPct = (cells: string[]): number | null => {
      for (let i = 1; i < cells.length; i++) {
        const m = cells[i].match(/(\d+(?:\.\d{1,3})?)/);
        if (m) {
          const val = Number(m[1]);
          if (Number.isFinite(val) && val > 0 && val < 6) return Number(val.toFixed(2));
        }
      }
      return null;
    };

    for (const cells of rows) {
      if (cells.length < 2) continue;
      const joined = cells.join(' ');
      if (/活期/.test(cells[0]) && !/协定|通知/.test(joined)) {
        const v = extractPct(cells);
        if (inRange(v, 0.01, 1.0)) out.demand = v;
      } else if (/三个月|3个月/.test(cells[0]) && !/零存|通知/.test(joined)) {
        const v = extractPct(cells);
        if (inRange(v, 0.2, 2.5)) out['3m'] = v;
      } else if (/半年|六个月|6个月/.test(cells[0]) && !/零存/.test(joined)) {
        const v = extractPct(cells);
        if (inRange(v, 0.3, 3.0)) out['6m'] = v;
      } else if (/^一年|整存整取.*一年|1年/.test(cells[0]) && !/零存/.test(joined)) {
        const v = extractPct(cells);
        if (inRange(v, 0.4, 3.5)) out['1y'] = v;
      } else if (/^二年|两年|整存整取.*二年|2年/.test(cells[0]) && !/零存/.test(joined)) {
        const v = extractPct(cells);
        if (inRange(v, 0.5, 4.0)) out['2y'] = v;
      } else if (/^三年|整存整取.*三年|3年/.test(cells[0]) && !/零存|大额/.test(joined)) {
        const v = extractPct(cells);
        if (inRange(v, 0.6, 4.5)) out['3y'] = v;
      } else if (/^五年|整存整取.*五年|5年/.test(cells[0]) && !/零存/.test(joined)) {
        const v = extractPct(cells);
        if (inRange(v, 0.6, 4.5)) out['5y'] = v;
      }
    }

    // Fallback regex scan across stripped text if table cell layout uses paragraphs/divs
    if (out.demand === undefined && out['1y'] === undefined) {
      const plain = html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');
      const mDemand = plain.match(/活期(?:存款)?[^\d]{0,16}(0\.\d{2})/);
      const m3m = plain.match(/三个月[^\d]{0,16}(\d\.\d{2})/);
      const m6m = plain.match(/(?:半年|六个月)[^\d]{0,16}(\d\.\d{2})/);
      const m1y = plain.match(/一年(?:期)?[^\d]{0,16}(\d\.\d{2})/);
      const m2y = plain.match(/(?:二年|两年)(?:期)?[^\d]{0,16}(\d\.\d{2})/);
      const m3y = plain.match(/三年(?:期)?[^\d]{0,16}(\d\.\d{2})/);
      const m5y = plain.match(/五年(?:期)?[^\d]{0,16}(\d\.\d{2})/);
      if (mDemand && inRange(toNum(mDemand[1]), 0.01, 1.0)) out.demand = Number(mDemand[1]);
      if (m3m && inRange(toNum(m3m[1]), 0.2, 2.5)) out['3m'] = Number(m3m[1]);
      if (m6m && inRange(toNum(m6m[1]), 0.3, 3.0)) out['6m'] = Number(m6m[1]);
      if (m1y && inRange(toNum(m1y[1]), 0.4, 3.5)) out['1y'] = Number(m1y[1]);
      if (m2y && inRange(toNum(m2y[1]), 0.5, 4.0)) out['2y'] = Number(m2y[1]);
      if (m3y && inRange(toNum(m3y[1]), 0.6, 4.5)) out['3y'] = Number(m3y[1]);
      if (m5y && inRange(toNum(m5y[1]), 0.6, 4.5)) out['5y'] = Number(m5y[1]);
    }

    const hitCount = Object.keys(out).length;
    return hitCount >= 4 ? out : null;
  }

  function extractEffectiveDate(html: string): string | null {
    if (!html) return null;
    const m = html.match(/(202\d)[年\-./](\d{1,2})[月\-./](\d{1,2})/);
    if (!m) return null;
    return `${m[1]}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}`;
  }

  async function buildBig4DepositSnapshot() {
    const now = Date.now();
    const [bocRes, icbcRes, abcRes, ccbRes, lprRes] = await Promise.all([
      fetchTextBufferAware('https://www.boc.cn/fimarkets/lilv/fd31/', 5500),
      fetchTextBufferAware('https://www.icbc.com.cn/column/1438058341686722587.html', 5000),
      fetchTextBufferAware('https://www.abchina.com/cn/PersonalServices/SvcPara/DepositRate/', 5000),
      fetchTextBufferAware('https://www.ccb.com/cn/home/interest_rate.html', 5000),
      fetchJsonSafe('https://www.chinamoney.com.cn/ags/ms/cm-u-bk-currency/LprHis?lang=CN', 5000),
    ]);

    let lpr1Y = 3.0;
    let lpr5Y = 3.5;
    if (lprRes.ok && lprRes.data && typeof lprRes.data === 'object') {
      const records = Array.isArray((lprRes.data as { records?: unknown[] }).records)
        ? ((lprRes.data as { records: Array<Record<string, unknown>> }).records)
        : [];
      if (records.length > 0) {
        const r1 = toNum(records[0]['1Y']);
        const r5 = toNum(records[0]['5Y']);
        if (inRange(r1, 1.0, 8.0)) lpr1Y = Number(r1.toFixed(2));
        if (inRange(r5, 1.0, 8.0)) lpr5Y = Number(r5.toFixed(2));
      }
    }

    const parsedBoc = bocRes.ok ? parseRmbDepositTableFromHtml(bocRes.text) : null;
    const parsedIcbc = icbcRes.ok ? parseRmbDepositTableFromHtml(icbcRes.text) : null;
    const parsedAbc = abcRes.ok ? parseRmbDepositTableFromHtml(abcRes.text) : null;
    const parsedCcb = ccbRes.ok ? parseRmbDepositTableFromHtml(ccbRes.text) : null;

    const bocLiveSynced = Boolean(parsedBoc);

    const buildEntry = (
      bankCode: 'ICBC' | 'ABC' | 'CCB' | 'BOC',
      bankName: string,
      shortName: string,
      sourceUrl: string,
      parsed: Partial<Big4DepositRateTable> | null,
      rawHtml: string
    ) => {
      const mergedRates: Big4DepositRateTable = {
        ...BIG4_BASELINE_RATES,
        ...(parsedBoc || {}),
        ...(parsed || {}),
      };
      mergedRates.cd3y = Number(Math.max(mergedRates['3y'] + 0.3, BIG4_BASELINE_RATES.cd3y).toFixed(2));
      const cd1y = Number((mergedRates['1y'] + 0.25).toFixed(2));
      const cd2y = Number((mergedRates['2y'] + 0.25).toFixed(2));
      const effectiveDate = extractEffectiveDate(rawHtml) || '2026-11-27';
      return {
        bankCode,
        bankName,
        shortName,
        rates: mergedRates,
        cd1y,
        cd2y,
        cd3y: mergedRates.cd3y,
        isLive: Boolean(parsed) || (bankCode === 'BOC' && bocLiveSynced),
        sourceType: parsed ? 'live_html' : bocLiveSynced ? 'boc_sync' : 'verified_baseline',
        sourceUrl,
        effectiveDate,
      };
    };

    const banks = [
      buildEntry('ICBC', '中国工商银行', '工商银行', 'https://www.icbc.com.cn/', parsedIcbc, icbcRes.text),
      buildEntry('ABC', '中国农业银行', '农业银行', 'https://www.abchina.com/cn/', parsedAbc, abcRes.text),
      buildEntry('CCB', '中国建设银行', '建设银行', 'https://www.ccb.com/', parsedCcb, ccbRes.text),
      buildEntry('BOC', '中国银行', '中国银行', 'https://www.boc.cn/fimarkets/lilv/fd31/', parsedBoc, bocRes.text),
    ];

    const avgRate = (key: keyof Big4DepositRateTable) =>
      Number((banks.reduce((sum, b) => sum + b.rates[key], 0) / banks.length).toFixed(2));

    const consensusRates: Big4DepositRateTable = {
      demand: avgRate('demand'),
      '3m': avgRate('3m'),
      '6m': avgRate('6m'),
      '1y': avgRate('1y'),
      '2y': avgRate('2y'),
      '3y': avgRate('3y'),
      '5y': avgRate('5y'),
      cd3y: avgRate('cd3y'),
    };

    return {
      ok: true,
      banks,
      consensusRates,
      lpr1Y,
      lpr5Y,
      bocLiveSynced,
      syncedAt: now,
      utcIso: new Date(now).toISOString(),
    };
  }

  app.get('/api/rates/deposit-big4', async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const force = req.query.force === '1';
    try {
      if (!force && cachedBig4Rates && Date.now() - cachedBig4Rates.ts < CACHE_TTL_MS) {
        res.json(cachedBig4Rates.data);
        return;
      }
      const data = await buildBig4DepositSnapshot();
      cachedBig4Rates = { ts: Date.now(), data };
      res.json(data);
    } catch {
      if (cachedBig4Rates) {
        res.json(cachedBig4Rates.data);
        return;
      }
      const now = Date.now();
      res.status(200).json({
        ok: true,
        banks: [
          {
            bankCode: 'ICBC',
            bankName: '中国工商银行',
            shortName: '工商银行',
            rates: BIG4_BASELINE_RATES,
            cd1y: 1.2,
            cd2y: 1.3,
            cd3y: 1.55,
            isLive: false,
            sourceUrl: 'https://www.icbc.com.cn/',
            effectiveDate: '2026-11-27',
          },
          {
            bankCode: 'ABC',
            bankName: '中国农业银行',
            shortName: '农业银行',
            rates: BIG4_BASELINE_RATES,
            cd1y: 1.2,
            cd2y: 1.3,
            cd3y: 1.55,
            isLive: false,
            sourceUrl: 'https://www.abchina.com/cn/',
            effectiveDate: '2026-11-27',
          },
          {
            bankCode: 'CCB',
            bankName: '中国建设银行',
            shortName: '建设银行',
            rates: BIG4_BASELINE_RATES,
            cd1y: 1.2,
            cd2y: 1.3,
            cd3y: 1.55,
            isLive: false,
            sourceUrl: 'https://www.ccb.com/',
            effectiveDate: '2026-11-27',
          },
          {
            bankCode: 'BOC',
            bankName: '中国银行',
            shortName: '中国银行',
            rates: BIG4_BASELINE_RATES,
            cd1y: 1.2,
            cd2y: 1.3,
            cd3y: 1.55,
            isLive: false,
            sourceUrl: 'https://www.boc.cn/fimarkets/lilv/fd31/',
            effectiveDate: '2026-11-27',
          },
        ],
        consensusRates: BIG4_BASELINE_RATES,
        lpr1Y: 3.0,
        lpr5Y: 3.5,
        bocLiveSynced: false,
        syncedAt: now,
        utcIso: new Date(now).toISOString(),
      });
    }
  });

  // -------------------------------------------------------------------------
  // Strictly Allowlisted Offline Resource Collectors (English & LawRefBook)
  // -------------------------------------------------------------------------
  const GITHUB_HEADERS = {
    'User-Agent': 'SmartCal-OfflineCollector/1.0',
    Accept: 'application/vnd.github+json, text/plain, */*',
  };

  async function fetchGithubRaw(url: string, timeoutMs = 8500): Promise<{ ok: boolean; text: string; status: number }> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const resp = await fetch(url, { headers: GITHUB_HEADERS, signal: controller.signal });
      const text = await resp.text();
      return { ok: resp.ok, text, status: resp.status };
    } catch {
      return { ok: false, text: '', status: 0 };
    } finally {
      clearTimeout(timer);
    }
  }

  function sanitizeLawRelPath(raw: unknown): string | null {
    if (typeof raw !== 'string') return null;
    const trimmed = raw.trim().replace(/^\/+/, '');
    if (!trimmed || trimmed.length > 180 || trimmed.includes('..') || trimmed.includes('\\')) {
      return null;
    }
    if (!/^[\u4e00-\u9fa5A-Za-z0-9_\-()（）·./]+\.md$/.test(trimmed)) {
      return null;
    }
    return trimmed;
  }

  let cachedLawRefTree: { ts: number; paths: string[] } | null = null;
  const LAW_TREE_CACHE_TTL_MS = 30 * 60 * 1000;

  function isValidLawRefBlobPath(p: string): boolean {
    if (!p.endsWith('.md')) return false;
    const base = p.split('/').pop() || '';
    if (
      p.startsWith('scripts/') ||
      p.startsWith('DLC/') ||
      p.startsWith('.') ||
      p === '法律法规模版.md' ||
      base.startsWith('_') ||
      /README|LICENSE/i.test(base)
    ) {
      return false;
    }
    return true;
  }

  async function getLawRefTreePaths(): Promise<string[]> {
    if (cachedLawRefTree && Date.now() - cachedLawRefTree.ts < LAW_TREE_CACHE_TTL_MS) {
      return cachedLawRefTree.paths;
    }
    const treeRes = await fetchGithubRaw(
      'https://api.github.com/repos/LawRefBook/Laws/git/trees/master?recursive=1',
      9000
    );
    if (treeRes.ok) {
      try {
        const parsed = JSON.parse(treeRes.text) as { tree?: Array<{ path?: string; type?: string }> };
        const validPaths = (parsed.tree || [])
          .filter((node) => node.type === 'blob' && typeof node.path === 'string' && isValidLawRefBlobPath(node.path))
          .map((node) => node.path as string);
        if (validPaths.length > 0) {
          cachedLawRefTree = { ts: Date.now(), paths: validPaths };
          return validPaths;
        }
      } catch {}
    }
    return cachedLawRefTree?.paths || [];
  }

  async function fetchLawRefMarkdown(relPath: string): Promise<{ ok: boolean; markdown: string; resolvedPath: string }> {
    const folderAliases: Array<[string, string]> = [
      ['民商法/', '民法商法/'],
      ['民法商法/', '民商法/'],
      ['民法/', '民法典/'],
      ['行政法/', '社会法/'],
      ['诉讼与非诉讼程序法/', '程序法/'],
    ];
    const candidatePaths = [relPath];
    for (const [from, to] of folderAliases) {
      if (relPath.startsWith(from)) {
        candidatePaths.push(relPath.replace(from, to));
      }
    }

    // If direct path misses (e.g. dated filenames like 宪法/宪法(2018-03-11).md), match latest file in cached tree
    const baseName = (relPath.split('/').pop() || relPath).replace(/\.md$/i, '');
    const treePaths = await getLawRefTreePaths();
    if (treePaths.length > 0 && baseName) {
      const escaped = baseName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const exactOrDatedRe = new RegExp(`(?:^|/)${escaped}(?:\\([^)]+\\))?\\.md$`);
      const matched = treePaths
        .filter((p) => exactOrDatedRe.test(p))
        .sort((a, b) => b.localeCompare(a, 'zh-Hans-CN'));
      for (const m of matched.slice(0, 3)) {
        if (!candidatePaths.includes(m)) {
          candidatePaths.push(m);
        }
      }
    }

    const branches = ['master', 'main'];
    for (const cand of candidatePaths) {
      const encoded = cand.split('/').map((seg) => encodeURIComponent(seg)).join('/');
      for (const branch of branches) {
        const res = await fetchGithubRaw(`https://raw.githubusercontent.com/LawRefBook/Laws/${branch}/${encoded}`, 7500);
        if (res.ok && res.text.trim().length > 40) {
          return { ok: true, markdown: res.text, resolvedPath: cand };
        }
      }
    }
    return { ok: false, markdown: '', resolvedPath: relPath };
  }

  app.get('/api/offline-pack/law-text', async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const cleanPath = sanitizeLawRelPath(req.query.path);
    if (!cleanPath) {
      res.status(400).json({ ok: false, error: 'Invalid statute markdown path' });
      return;
    }
    const fetched = await fetchLawRefMarkdown(cleanPath);
    if (!fetched.ok) {
      res.status(200).json({ ok: false, path: cleanPath, markdown: '', bytes: 0 });
      return;
    }
    res.json({
      ok: true,
      path: fetched.resolvedPath,
      markdown: fetched.markdown,
      bytes: Buffer.byteLength(fetched.markdown, 'utf8'),
      fetchedAt: Date.now(),
    });
  });

  let cachedLawsHarvest: { ts: number; data: unknown } | null = null;
  let cachedEnglishHarvest: { ts: number; data: unknown } | null = null;
  const HARVEST_CACHE_TTL_MS = 10 * 60 * 1000;

  app.get('/api/offline-pack/laws-harvest', async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const force = req.query.force === '1';
    if (!force && cachedLawsHarvest && Date.now() - cachedLawsHarvest.ts < HARVEST_CACHE_TTL_MS) {
      res.json(cachedLawsHarvest.data);
      return;
    }

    const discoveredCatalog: Array<{ path: string; title: string; folder: string }> = [];
    const seenBaseTitles = new Map<string, { path: string; title: string; folder: string }>();
    const folderPriority: Record<string, number> = {
      宪法: 1,
      宪法相关法: 2,
      民法典: 3,
      民法商法: 4,
      经济法: 5,
      社会法: 6,
      行政法: 7,
      刑法: 8,
      诉讼与非诉讼程序法: 9,
      生态环境法: 10,
      行政法规: 11,
      司法解释: 12,
      法律解释: 13,
      有关法律问题和重大问题的决定: 14,
    };

    // Step 1: Discover core national statutes from LawRefBook/Laws tree (deduplicating older historical versions)
    const treePaths = await getLawRefTreePaths();
    for (const p of treePaths) {
      const parts = p.split('/');
      const folder = parts.length > 1 ? parts[0] : '法律汇编';
      const rawName = (parts[parts.length - 1] || p).replace(/\.md$/i, '');
      const baseTitle = rawName.replace(/\(\d{4}[-.]\d{2}[-.]\d{2}\)$/, '').trim();
      const dedupeKey = `${folder}::${baseTitle}`;
      const prev = seenBaseTitles.get(dedupeKey);
      // Prefer the undated canonical file or the latest dated revision alphabetically
      if (!prev || (!/\(\d{4}/.test(rawName) && /\(\d{4}/.test(prev.title)) || rawName > prev.title) {
        seenBaseTitles.set(dedupeKey, { path: p, title: baseTitle, folder });
      }
    }

    discoveredCatalog.push(
      ...Array.from(seenBaseTitles.values()).sort((a, b) => {
        const pa = folderPriority[a.folder] ?? 99;
        const pb = folderPriority[b.folder] ?? 99;
        if (pa !== pb) return pa - pb;
        return a.title.localeCompare(b.title, 'zh-Hans-CN');
      })
    );

    if (discoveredCatalog.length === 0) {
      const readmeRes = await fetchGithubRaw(
        'https://raw.githubusercontent.com/LawRefBook/Laws/master/README.md',
        7500
      );
      if (readmeRes.ok) {
        const seenReadme = new Set<string>();
        const linkRe = /\[([^\]]+)\]\(([^)]+\.md)\)/g;
        let m: RegExpExecArray | null;
        while ((m = linkRe.exec(readmeRes.text)) !== null) {
          const clean = sanitizeLawRelPath(decodeURIComponent(m[2].replace(/^\.\//, '')));
          if (clean && !seenReadme.has(clean)) {
            seenReadme.add(clean);
            const folder = clean.includes('/') ? clean.split('/')[0] : '法律汇编';
            discoveredCatalog.push({ path: clean, title: m[1].trim(), folder });
          }
        }
      }
    }

    // Step 2: Pull representative core statutes across diverse legal domains
    const pickedPerFolder = new Map<string, number>();
    const sampleTargets: Array<{ path: string; title: string; folder: string }> = [];
    for (const item of discoveredCatalog) {
      const count = pickedPerFolder.get(item.folder) || 0;
      if (count < 2 && sampleTargets.length < 14) {
        sampleTargets.push(item);
        pickedPerFolder.set(item.folder, count + 1);
      }
    }

    const fullTexts: Record<string, string> = {};
    for (let i = 0; i < sampleTargets.length; i += 4) {
      const slice = sampleTargets.slice(i, i + 4);
      const batch = await Promise.all(
        slice.map(async (entry) => ({ entry, res: await fetchLawRefMarkdown(entry.path) }))
      );
      for (const item of batch) {
        if (item.res.ok) {
          fullTexts[item.entry.path] = item.res.markdown;
        }
      }
    }

    const payload = {
      ok: discoveredCatalog.length > 0 || Object.keys(fullTexts).length > 0,
      source: 'github.com/LawRefBook/Laws',
      fetchedAt: Date.now(),
      catalogCount: discoveredCatalog.length,
      catalog: discoveredCatalog.slice(0, 260),
      fullTexts,
    };
    if (payload.ok) {
      cachedLawsHarvest = { ts: Date.now(), data: payload };
    }
    res.json(payload);
  });

  app.get('/api/offline-pack/english-harvest', async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const force = req.query.force === '1';
    if (!force && cachedEnglishHarvest && Date.now() - cachedEnglishHarvest.ts < HARVEST_CACHE_TTL_MS) {
      res.json(cachedEnglishHarvest.data);
      return;
    }

    const repoSpecs: Array<{
      repo: 'lilinji/English' | 'mcxiaoxiao/openIELTS' | 'hefengxian/my-ielts';
      ownerRepo: string;
      candidateFiles: string[];
    }> = [
      {
        repo: 'lilinji/English',
        ownerRepo: 'lilinji/English',
        candidateFiles: ['README.md'],
      },
      {
        repo: 'mcxiaoxiao/openIELTS',
        ownerRepo: 'mcxiaoxiao/openIELTS',
        candidateFiles: ['README.md'],
      },
      {
        repo: 'hefengxian/my-ielts',
        ownerRepo: 'hefengxian/my-ielts',
        candidateFiles: ['README.md'],
      },
    ];

    const files: Array<{
      repo: 'lilinji/English' | 'mcxiaoxiao/openIELTS' | 'hefengxian/my-ielts';
      filePath: string;
      url: string;
      ok: boolean;
      bytes: number;
      markdown: string;
    }> = [];

    for (const spec of repoSpecs) {
      // Discover additional markdown files in the repo tree (capped at 4 .md files per repo)
      let treePaths: string[] = [...spec.candidateFiles];
      for (const branch of ['main', 'master']) {
        const treeRes = await fetchGithubRaw(
          `https://api.github.com/repos/${spec.ownerRepo}/git/trees/${branch}?recursive=1`,
          7000
        );
        if (treeRes.ok) {
          try {
            const parsed = JSON.parse(treeRes.text) as { tree?: Array<{ path?: string; type?: string }> };
            const mdNodes = (parsed.tree || [])
              .filter(
                (n) =>
                  n.type === 'blob' &&
                  typeof n.path === 'string' &&
                  n.path.endsWith('.md') &&
                  !n.path.includes('..')
              )
              .map((n) => n.path as string);
            if (mdNodes.length > 0) {
              treePaths = Array.from(new Set([...spec.candidateFiles, ...mdNodes])).slice(0, 5);
              break;
            }
          } catch {}
        }
      }

      for (const fp of treePaths) {
        let fetchedOk = false;
        let fetchedText = '';
        let resolvedUrl = `https://raw.githubusercontent.com/${spec.ownerRepo}/main/${fp}`;
        const encoded = fp.split('/').map((s) => encodeURIComponent(s)).join('/');
        for (const branch of ['main', 'master']) {
          const url = `https://raw.githubusercontent.com/${spec.ownerRepo}/${branch}/${encoded}`;
          const r = await fetchGithubRaw(url, 7500);
          if (r.ok && r.text.trim().length > 30) {
            fetchedOk = true;
            fetchedText = r.text;
            resolvedUrl = url;
            break;
          }
        }
        files.push({
          repo: spec.repo,
          filePath: fp,
          url: resolvedUrl,
          ok: fetchedOk,
          bytes: Buffer.byteLength(fetchedText, 'utf8'),
          markdown: fetchedText,
        });
      }
    }

    const payload = {
      ok: files.some((f) => f.ok),
      fetchedAt: Date.now(),
      files: files.filter((f) => f.ok),
      repoSummary: repoSpecs.map((spec) => {
        const matching = files.filter((f) => f.repo === spec.repo && f.ok);
        return {
          repo: spec.repo,
          url: `https://github.com/${spec.ownerRepo}`,
          ok: matching.length > 0,
          bytes: matching.reduce((s, f) => s + f.bytes, 0),
          fileCount: matching.length,
        };
      }),
    };
    if (payload.ok) {
      cachedEnglishHarvest = { ts: Date.now(), data: payload };
    }
    res.json(payload);
  });

  // -------------------------------------------------------------------------
  // Strictly Allowlisted cn-math-taxonomy Sync Endpoints
  // -------------------------------------------------------------------------
  const TAXONOMY_OWNER_REPO = 'xiaoyang111222/cn-math-taxonomy';
  const TAXONOMY_FIXED_PATHS = new Set<string>([
    'data/topics.json',
    'data/dependencies.json',
    'data/cn-curriculum-standards.json',
    'data/id-aliases.json',
    'data/english/days.json',
    'data/questions/index.json',
    'data/questions/math.json',
    'data/questions/chinese.json',
    'data/questions/english.json',
    'data/questions/physics.json',
    'data/questions/chemistry.json',
    'data/questions/biology.json',
    'data/questions/history.json',
    'data/questions/geography.json',
    'data/questions/morality.json',
    'data/questions/science.json',
    'data/questions/politics.json',
  ]);

  function sanitizeTaxonomyRelPath(raw: unknown): string | null {
    if (typeof raw !== 'string') return null;
    const trimmed = raw.trim().replace(/^\/+/, '');
    if (TAXONOMY_FIXED_PATHS.has(trimmed)) return trimmed;
    if (/^data\/mappings\/[a-zA-Z0-9_-]+\.json$/.test(trimmed)) return trimmed;
    return null;
  }

  function sanitizeTaxonomyRef(raw: unknown): string {
    if (typeof raw !== 'string') return 'main';
    const trimmed = raw.trim();
    if (trimmed === 'main' || /^[0-9a-f]{7,40}$/i.test(trimmed)) return trimmed;
    return 'main';
  }

  let cachedTaxonomyManifest: { ts: number; data: Record<string, unknown> } | null = null;
  const TAXONOMY_MANIFEST_TTL_MS = 3 * 60 * 1000;

  app.get('/api/offline-pack/taxonomy-manifest', async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const force = req.query.force === '1';
    if (!force && cachedTaxonomyManifest && Date.now() - cachedTaxonomyManifest.ts < TAXONOMY_MANIFEST_TTL_MS) {
      res.json(cachedTaxonomyManifest.data);
      return;
    }

    const [commitRes, releasesRes, qIdxRes, mappingsListRes] = await Promise.all([
      fetchGithubRaw(`https://api.github.com/repos/${TAXONOMY_OWNER_REPO}/commits/main`, 8000),
      fetchGithubRaw(`https://api.github.com/repos/${TAXONOMY_OWNER_REPO}/releases?per_page=1`, 8000),
      fetchGithubRaw(`https://raw.githubusercontent.com/${TAXONOMY_OWNER_REPO}/main/data/questions/index.json`, 8000),
      fetchGithubRaw(`https://api.github.com/repos/${TAXONOMY_OWNER_REPO}/contents/data/mappings?ref=main`, 8000),
    ]);

    if (!commitRes.ok && !qIdxRes.ok) {
      res.status(502).json({ ok: false, error: '无法连接 GitHub 仓库检查最新版本' });
      return;
    }

    let commitSha = '';
    let commitDate = '';
    let commitMessage = '';
    if (commitRes.ok) {
      try {
        const c = JSON.parse(commitRes.text) as {
          sha?: string;
          commit?: { committer?: { date?: string }; author?: { date?: string }; message?: string };
        };
        commitSha = String(c.sha || '');
        commitDate = String(c.commit?.committer?.date || c.commit?.author?.date || '');
        commitMessage = String(c.commit?.message || '').split('\n')[0];
      } catch {}
    }

    let latestReleaseTag = '';
    let latestReleaseName = '';
    if (releasesRes.ok) {
      try {
        const arr = JSON.parse(releasesRes.text) as Array<{ tag_name?: string; name?: string }>;
        if (Array.isArray(arr) && arr[0]) {
          latestReleaseTag = String(arr[0].tag_name || '');
          latestReleaseName = String(arr[0].name || '');
        }
      } catch {}
    }

    let questionsTotal = 0;
    let questionsBySubject: Record<string, { file: string; count: number }> = {};
    if (qIdxRes.ok) {
      try {
        const idx = JSON.parse(qIdxRes.text) as {
          total?: number;
          subjects?: Record<string, { file: string; count: number }>;
        };
        questionsTotal = Number(idx.total || 0);
        if (idx.subjects && typeof idx.subjects === 'object') {
          questionsBySubject = idx.subjects;
        }
      } catch {}
    }

    let mappingFiles: string[] = [];
    if (mappingsListRes.ok) {
      try {
        const arr = JSON.parse(mappingsListRes.text) as Array<{ name?: string; type?: string }>;
        if (Array.isArray(arr)) {
          mappingFiles = arr
            .filter((item) => item.type === 'file' && typeof item.name === 'string' && /^[a-zA-Z0-9_-]+\.json$/.test(item.name))
            .map((item) => item.name as string);
        }
      } catch {}
    }

    const payload = {
      ok: Boolean(commitSha || questionsTotal > 0),
      repo: TAXONOMY_OWNER_REPO,
      branch: 'main',
      commitSha,
      shortSha: commitSha ? commitSha.slice(0, 7) : '',
      commitDate,
      commitMessage,
      latestReleaseTag,
      latestReleaseName,
      questionsTotal,
      questionsBySubject,
      mappingFiles,
      checkedAt: Date.now(),
    };
    if (payload.ok) {
      cachedTaxonomyManifest = { ts: Date.now(), data: payload };
    }
    res.json(payload);
  });

  app.get('/api/offline-pack/taxonomy-file', async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const cleanPath = sanitizeTaxonomyRelPath(req.query.path);
    if (!cleanPath) {
      res.status(400).json({ ok: false, error: 'Invalid taxonomy file path' });
      return;
    }
    const ref = sanitizeTaxonomyRef(req.query.ref);
    const url = `https://raw.githubusercontent.com/${TAXONOMY_OWNER_REPO}/${ref}/${cleanPath}`;
    const fetched = await fetchGithubRaw(url, 22000);
    if (!fetched.ok || !fetched.text) {
      res.status(502).json({ ok: false, error: `Upstream fetch failed (${fetched.status})`, path: cleanPath });
      return;
    }
    try {
      const parsed = JSON.parse(fetched.text);
      res.json(parsed);
    } catch {
      res.status(502).json({ ok: false, error: 'Invalid upstream JSON', path: cleanPath });
    }
  });

  // -------------------------------------------------------------------------
  // Strictly Allowlisted Polymarket Read-Only & Batch Translation Proxy Routes
  // -------------------------------------------------------------------------
  let cachedPolymarketEvents: { ts: number; data: unknown[] } | null = null;
  const POLYMARKET_CACHE_TTL_MS = 60 * 1000;

  app.get('/api/polymarket/events', async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const force = req.query.force === '1';
    if (!force && cachedPolymarketEvents && Date.now() - cachedPolymarketEvents.ts < POLYMARKET_CACHE_TTL_MS) {
      res.json(cachedPolymarketEvents.data);
      return;
    }
    try {
      const upstream = await fetch(
        'https://gamma-api.polymarket.com/events?active=true&closed=false&order=volume24hr&ascending=false&limit=40',
        {
          headers: {
            'User-Agent': 'Mozilla/5.0 (compatible; MacroPulseBot/1.0)',
            Accept: 'application/json',
          },
          signal: AbortSignal.timeout(9000),
        }
      );
      if (!upstream.ok) {
        if (cachedPolymarketEvents) {
          res.json(cachedPolymarketEvents.data);
          return;
        }
        res.status(502).json({ ok: false, error: `Upstream HTTP ${upstream.status}` });
        return;
      }
      const data = (await upstream.json()) as unknown;
      if (!Array.isArray(data)) {
        res.status(502).json({ ok: false, error: 'Unexpected Polymarket payload' });
        return;
      }
      cachedPolymarketEvents = { ts: Date.now(), data };
      res.json(data);
    } catch {
      if (cachedPolymarketEvents) {
        res.json(cachedPolymarketEvents.data);
        return;
      }
      res.status(502).json({ ok: false, error: 'Polymarket proxy request failed' });
    }
  });

  app.post('/api/polymarket/translate', async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const rawText = typeof req.body?.text === 'string' ? req.body.text : '';
    const trimmed = rawText.trim();
    if (!trimmed || trimmed.length > 12000) {
      res.status(400).json({ ok: false, error: 'Invalid translation payload' });
      return;
    }
    try {
      const formBody = new URLSearchParams({
        client: 'gtx',
        sl: 'en',
        tl: 'zh-CN',
        dt: 't',
        q: trimmed,
      });
      const upstream = await fetch('https://translate.googleapis.com/translate_a/single', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded;charset=UTF-8',
          'User-Agent': 'Mozilla/5.0 (compatible; MacroPulseBot/1.0)',
        },
        body: formBody.toString(),
        signal: AbortSignal.timeout(8000),
      });
      if (!upstream.ok) {
        res.status(502).json({ ok: false, error: `Translate HTTP ${upstream.status}` });
        return;
      }
      const json = (await upstream.json()) as unknown;
      let translatedText = '';
      if (Array.isArray(json) && Array.isArray(json[0])) {
        translatedText = (json[0] as Array<unknown>)
          .map((seg) => (Array.isArray(seg) && typeof seg[0] === 'string' ? seg[0] : ''))
          .join('');
      }
      if (!translatedText) {
        res.status(502).json({ ok: false, error: 'Empty translation output' });
        return;
      }
      res.json({ ok: true, translatedText });
    } catch {
      res.status(502).json({ ok: false, error: 'Translation proxy unavailable' });
    }
  });

  // -------------------------------------------------------------------------
  // Strictly Allowlisted 4-Source FX Desk Snapshot Route (Sina / CFETS / BOC / ER-API)
  // -------------------------------------------------------------------------
  let cachedFxDeskPayload: {
    ts: number;
    data: {
      sinaText: string;
      cfetsJson: unknown;
      bocHtml: string;
      erApiJson: unknown;
      fetchedAt: number;
    };
  } | null = null;
  const FX_DESK_CACHE_TTL_MS = 25 * 1000;

  app.get('/api/forex/desk-snapshot', async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const force = req.query.force === '1';
    if (!force && cachedFxDeskPayload && Date.now() - cachedFxDeskPayload.ts < FX_DESK_CACHE_TTL_MS) {
      res.json(cachedFxDeskPayload.data);
      return;
    }

    const fetchSinaFx = async (): Promise<string> => {
      try {
        const resp = await fetch(
          'https://hq.sinajs.cn/list=fx_susdcnh,fx_susdcny,fx_seurcny,fx_sgbpcny,fx_sjpycny,fx_shkdcny,fx_saudcny,fx_scadcny,fx_schfcny,fx_ssgdcny',
          {
            headers: {
              Referer: 'https://finance.sina.com.cn',
              'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36',
            },
            signal: AbortSignal.timeout(5500),
          }
        );
        if (!resp.ok) return '';
        const buf = await resp.arrayBuffer();
        return new TextDecoder('gb18030', { fatal: false }).decode(buf);
      } catch {
        return '';
      }
    };

    const [sinaText, cfetsRes, bocRes, erApiRes] = await Promise.all([
      fetchSinaFx(),
      fetchJsonSafe('https://www.chinamoney.com.cn/ags/ms/cm-u-bk-ccpr/CcprHisNew', 5500),
      fetchTextBufferAware('https://www.boc.cn/sourcedb/whpj/', 6000),
      fetchJsonSafe('https://open.er-api.com/v6/latest/CNY', 5500),
    ]);

    const payload = {
      sinaText,
      cfetsJson: cfetsRes.ok ? cfetsRes.data : null,
      bocHtml: bocRes.ok ? bocRes.text : '',
      erApiJson: erApiRes.ok ? erApiRes.data : null,
      fetchedAt: Date.now(),
    };

    if (sinaText || cfetsRes.ok || bocRes.ok || erApiRes.ok) {
      cachedFxDeskPayload = { ts: Date.now(), data: payload };
    }
    res.json(payload);
  });

  // -------------------------------------------------------------------------
  // Strictly Allowlisted Sina Metal & FX Live Quote Route (Referer Protected)
  // -------------------------------------------------------------------------
  const SINA_METAL_LIVE_URL =
    'https://hq.sinajs.cn/list=fx_susdcnh,nf_AU0,nf_AG0,nf_CU0,nf_AL0,nf_ZN0,nf_NI0,nf_SN0,hf_GC,hf_SI,hf_XPT,hf_HG,hf_CAD,hf_AHD,hf_ZSD,hf_NID,hf_SND';
  let cachedMetalLivePayload: {
    ts: number;
    data: { ok: boolean; sinaText: string; fetchedAt: number };
  } | null = null;
  const METAL_LIVE_CACHE_TTL_MS = 20 * 1000;

  app.get('/api/metal/live', async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const force = req.query.force === '1';
    if (!force && cachedMetalLivePayload && Date.now() - cachedMetalLivePayload.ts < METAL_LIVE_CACHE_TTL_MS) {
      res.json(cachedMetalLivePayload.data);
      return;
    }
    try {
      const upstream = await fetch(SINA_METAL_LIVE_URL, {
        headers: {
          Referer: 'https://finance.sina.com.cn',
          'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36',
          Accept: '*/*',
        },
        signal: AbortSignal.timeout(8000),
      });
      if (!upstream.ok) {
        if (cachedMetalLivePayload) {
          res.json(cachedMetalLivePayload.data);
          return;
        }
        res.status(502).json({ ok: false, sinaText: '', fetchedAt: Date.now() });
        return;
      }
      const buf = await upstream.arrayBuffer();
      const sinaText = new TextDecoder('gb18030', { fatal: false }).decode(buf);
      const payload = { ok: Boolean(sinaText.trim()), sinaText, fetchedAt: Date.now() };
      if (payload.ok) {
        cachedMetalLivePayload = { ts: Date.now(), data: payload };
      }
      res.json(payload);
    } catch {
      if (cachedMetalLivePayload) {
        res.json(cachedMetalLivePayload.data);
        return;
      }
      res.status(502).json({ ok: false, sinaText: '', fetchedAt: Date.now() });
    }
  });

  // -------------------------------------------------------------------------
  // Strictly Allowlisted 12306 & Civil Aviation Web Preview Proxy Routes
  // -------------------------------------------------------------------------
  app.get('/api/travel/12306', async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const fromCode = typeof req.query.from === 'string' ? req.query.from.trim().toUpperCase() : '';
    const toCode = typeof req.query.to === 'string' ? req.query.to.trim().toUpperCase() : '';
    const travelDate = typeof req.query.date === 'string' ? req.query.date.trim() : '';

    if (!/^[A-Z]{3}$/.test(fromCode) || !/^[A-Z]{3}$/.test(toCode) || !/^\d{4}-\d{2}-\d{2}$/.test(travelDate)) {
      res.status(400).json({ ok: false, error: 'Invalid station code or date format' });
      return;
    }

    const ua = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36';
    let queryPath = 'leftTicket/queryZ';
    let cookieHeader = '';

    try {
      const initRes = await fetch('https://kyfw.12306.cn/otn/leftTicket/init?linktypeid=dc', {
        headers: {
          'User-Agent': ua,
          Referer: 'https://kyfw.12306.cn/otn/index/index.html',
          Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
        },
        signal: AbortSignal.timeout(4000),
      });
      if (initRes.ok) {
        const html = await initRes.text();
        const m = html.match(/var\s+CLeftTicketUrl\s*=\s*'([^']+)'/);
        if (m && /^leftTicket\/query[A-Z]?$/i.test(m[1])) {
          queryPath = m[1];
        }
      }
      const getSetCookie = (initRes.headers as unknown as { getSetCookie?: () => string[] }).getSetCookie;
      const cookieArr = typeof getSetCookie === 'function' ? getSetCookie.call(initRes.headers) : [];
      if (Array.isArray(cookieArr) && cookieArr.length > 0) {
        cookieHeader = cookieArr.map((c) => c.split(';')[0].trim()).filter(Boolean).join('; ');
      } else {
        const rawCookie = initRes.headers.get('set-cookie');
        if (rawCookie) {
          cookieHeader = rawCookie
            .split(/,(?=\s*[^;=]+=)/)
            .map((seg) => seg.split(';')[0].trim())
            .filter(Boolean)
            .join('; ');
        }
      }
    } catch {
      // Proceed with fallback query paths
    }

    const candidatePaths = Array.from(
      new Set([queryPath, 'leftTicket/queryZ', 'leftTicket/queryA', 'leftTicket/query'])
    );

    for (const candidate of candidatePaths) {
      if (!/^leftTicket\/query[A-Z]?$/i.test(candidate)) continue;
      try {
        const qs = new URLSearchParams({
          'leftTicketDTO.train_date': travelDate,
          'leftTicketDTO.from_station': fromCode,
          'leftTicketDTO.to_station': toCode,
          purpose_codes: 'ADULT',
        });
        const headers: Record<string, string> = {
          'User-Agent': ua,
          Referer: 'https://kyfw.12306.cn/otn/leftTicket/init',
          'X-Requested-With': 'XMLHttpRequest',
          Accept: 'application/json, text/javascript, */*; q=0.01',
        };
        if (cookieHeader) headers.Cookie = cookieHeader;

        const qRes = await fetch(`https://kyfw.12306.cn/otn/${candidate}?${qs.toString()}`, {
          headers,
          signal: AbortSignal.timeout(4200),
        });
        if (!qRes.ok) continue;
        const json = (await qRes.json()) as {
          status?: boolean;
          data?: { result?: unknown[]; map?: Record<string, string> };
        };
        if (json?.status && Array.isArray(json.data?.result) && json.data.result.length > 0) {
          res.json({ ok: true, data: json.data });
          return;
        }
      } catch {
        // Try next candidate
      }
    }

    res.json({ ok: false, data: null, error: '12306 upstream unavailable' });
  });

  app.get('/api/travel/flights', async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const fromIata = typeof req.query.from === 'string' ? req.query.from.trim().toUpperCase() : '';
    const toIata = typeof req.query.to === 'string' ? req.query.to.trim().toUpperCase() : '';
    const travelDate = typeof req.query.date === 'string' ? req.query.date.trim() : '';

    if (!/^[A-Z]{3}$/.test(fromIata) || !/^[A-Z]{3}$/.test(toIata) || !/^\d{4}-\d{2}-\d{2}$/.test(travelDate)) {
      res.status(400).json({ ok: false, flights: [], error: 'Invalid IATA or date' });
      return;
    }

    // Read-only fallback hook when no unauthenticated public schedule feed returns live flights
    res.json({ ok: false, flights: [] });
  });

  if (!IS_PROD) {
    type ViteDevServer = import('vite').ViteDevServer;
    let viteInstance: ViteDevServer | null = null;
    const vitePromise: Promise<ViteDevServer> = import('vite')
      .then(({ createServer: createViteServer }) =>
        createViteServer({
          server: {
            middlewareMode: true,
            hmr: false,
            ws: false,
          },
          appType: 'custom',
        })
      )
      .then((vite) => {
        viteInstance = vite;
        return vite;
      })
      .catch((err) => {
        console.error('Failed to initialize Vite dev server:', err);
        throw err;
      });

    app.use(async (req, res, next) => {
      if (req.originalUrl.startsWith('/api/')) {
        next();
        return;
      }
      try {
        const vite = viteInstance ?? (await vitePromise);
        vite.middlewares(req, res, (err?: unknown) => {
          if (err) {
            next(err);
            return;
          }
          next();
        });
      } catch (err) {
        next(err);
      }
    });

    app.use(async (req, res, next) => {
      if (req.originalUrl.startsWith('/api/')) {
        next();
        return;
      }
      try {
        const vite = viteInstance ?? (await vitePromise);
        const indexPath = path.resolve(__dirname, 'index.html');
        let template = fs.readFileSync(indexPath, 'utf-8');
        template = await vite.transformIndexHtml(req.originalUrl, template);
        res.status(200).set({ 'Content-Type': 'text/html' }).end(template);
      } catch (err) {
        next(err);
      }
    });
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.use((req, res, next) => {
      if (req.originalUrl.startsWith('/api/')) {
        next();
        return;
      }
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  const httpServer = app.listen(PORT, HOST, () => {
    console.log(`Server listening on http://${HOST}:${PORT}`);
  });
  httpServer.on('error', (err) => {
    console.error(`Server failed to listen on ${HOST}:${PORT}:`, err);
    process.exitCode = 1;
  });
}

startServer();
