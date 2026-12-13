import {
  RichFlightItem,
  RichTrainItem,
  SeatClassOption,
  TELECODE_TO_STATION_NAME,
  addDaysToDateStr,
  computeArrivalDayOffset,
  resolveDualCodeHub,
} from '../data/travelData';
import { Language } from '../types/calendar';
import { fetchWithTimeout } from './network';

export interface LiveTravelSyncSnapshot {
  syncedAt: string;
  fetchedAtUtc: number;
  utcIso: string;
  sourceName: string;
  isLive: boolean;
  clockOffsetMs: number;
}

const TRAVEL_SYNC_CACHE_KEY = 'live_travel_operations_sync_v1';

const DEFAULT_TRAVEL_SYNC: LiveTravelSyncSnapshot = {
  syncedAt: '',
  fetchedAtUtc: 0,
  utcIso: '',
  sourceName: '12306 时刻 · 民航运行动态参考',
  isLive: false,
  clockOffsetMs: 0,
};

interface CapacitorHttpResponseLike {
  status: number;
  data: unknown;
  headers?: Record<string, string>;
}

interface CapacitorHttpWindowLike {
  Capacitor?: {
    isNativePlatform?: () => boolean;
    Plugins?: {
      CapacitorHttp?: {
        request: (opts: {
          url: string;
          method?: string;
          headers?: Record<string, string>;
          params?: Record<string, string>;
          connectTimeout?: number;
          readTimeout?: number;
          responseType?: string;
        }) => Promise<CapacitorHttpResponseLike>;
      };
    };
  };
}

function getCapacitorHttpRequest() {
  if (typeof window === 'undefined') return null;
  const w = window as unknown as CapacitorHttpWindowLike;
  const isNative = Boolean(w.Capacitor?.isNativePlatform?.());
  const req = w.Capacitor?.Plugins?.CapacitorHttp?.request;
  return isNative && typeof req === 'function' ? req : null;
}

export function loadCachedTravelSync(): LiveTravelSyncSnapshot {
  try {
    const raw = localStorage.getItem(TRAVEL_SYNC_CACHE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (typeof parsed?.syncedAt === 'string') {
        return { ...DEFAULT_TRAVEL_SYNC, ...parsed };
      }
    }
  } catch {}
  return DEFAULT_TRAVEL_SYNC;
}

function saveTravelSync(snapshot: LiveTravelSyncSnapshot) {
  try {
    localStorage.setItem(TRAVEL_SYNC_CACHE_KEY, JSON.stringify(snapshot));
  } catch {}
}

/**
 * Synchronizes travel operational status against official UTC network clock feeds.
 */
export async function fetchLiveTravelSync(
  forceRefresh: boolean = false
): Promise<LiveTravelSyncSnapshot> {
  const cached = loadCachedTravelSync();
  const localNow = Date.now();
  if (!forceRefresh && cached.fetchedAtUtc && localNow - cached.fetchedAtUtc < 5 * 60 * 1000) {
    return cached;
  }

  let serverUtcMs = localNow;
  let isLive = false;

  try {
    const res = await fetchWithTimeout(
      `https://www.cloudflare.com/cdn-cgi/trace?_utc=${localNow}`,
      { cache: 'no-store' },
      3200
    );
    if (res.ok) {
      const text = await res.text();
      const tsMatch = text.match(/^ts=([0-9.]+)$/m);
      if (tsMatch) {
        const parsedMs = Math.round(parseFloat(tsMatch[1]) * 1000);
        if (Number.isFinite(parsedMs) && parsedMs > 1_700_000_000_000) {
          serverUtcMs = parsedMs;
          isLive = true;
        }
      }
    }
  } catch {}

  if (!isLive) {
    try {
      const res = await fetchWithTimeout(
        `https://worldtimeapi.org/api/timezone/Etc/UTC?_utc=${localNow}`,
        { cache: 'no-store' },
        3200
      );
      if (res.ok) {
        const json = await res.json();
        const unixMs = typeof json?.unixtime === 'number' ? json.unixtime * 1000 : NaN;
        if (Number.isFinite(unixMs) && unixMs > 1_700_000_000_000) {
          serverUtcMs = unixMs;
          isLive = true;
        }
      }
    } catch {}
  }

  const syncedTimeStr = new Date(serverUtcMs).toLocaleTimeString([], {
    hour12: false,
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });

  const snapshot: LiveTravelSyncSnapshot = {
    syncedAt: syncedTimeStr,
    fetchedAtUtc: localNow,
    utcIso: new Date(serverUtcMs).toISOString(),
    sourceName: isLive ? '官方路网/民航运行钟表已校准' : '12306 时刻 · 民航运行动态参考',
    isLive,
    clockOffsetMs: serverUtcMs - localNow,
  };
  saveTravelSync(snapshot);
  return snapshot;
}

export interface LiveDepartureStatusBadge {
  tone: 'emerald' | 'amber' | 'sky' | 'neutral';
  label: string;
}

export function getLiveDepartureStatusBadge(
  departHHMM: string,
  travelDate: string,
  todayStr: string,
  clockOffsetMs: number,
  language: Language
): LiveDepartureStatusBadge {
  const isTw = language === 'zh-TW';
  const isZh = language === 'zh-CN' || isTw;

  if (travelDate > todayStr) {
    return {
      tone: 'sky',
      label: isTw ? '可預訂待發' : isZh ? '可预订待发' : 'Scheduled',
    };
  }
  if (travelDate < todayStr) {
    return {
      tone: 'neutral',
      label: isTw ? '歷史班次' : isZh ? '历史班次' : 'Past Date',
    };
  }

  const now = new Date(Date.now() + (Number.isFinite(clockOffsetMs) ? clockOffsetMs : 0));
  const nowMin = now.getHours() * 60 + now.getMinutes();
  const [dh, dm] = departHHMM.split(':').map(Number);
  const depMin = (Number.isFinite(dh) ? dh : 0) * 60 + (Number.isFinite(dm) ? dm : 0);
  const diffMin = depMin - nowMin;

  if (diffMin < -5) {
    return {
      tone: 'neutral',
      label: isTw ? '今日已發' : isZh ? '今日已发' : 'Departed',
    };
  }
  if (diffMin <= 45) {
    return {
      tone: 'amber',
      label: isTw ? '即將檢票' : isZh ? '即将检票' : 'Boarding Soon',
    };
  }
  return {
    tone: 'emerald',
    label: isTw ? '按點計劃' : isZh ? '按点计划' : 'Scheduled',
  };
}

// =====================================================================
// Strict Asia/Shanghai Clock + 12306 15-Day Presale & Maintenance Guard
// =====================================================================

export interface BeijingClockParts {
  dateStr: string;
  hours: number;
  minutes: number;
  hhmm: string;
}

export function getBeijingClockParts(clockOffsetMs = 0): BeijingClockParts {
  const safeOffset = Number.isFinite(clockOffsetMs) ? clockOffsetMs : 0;
  const dt = new Date(Date.now() + safeOffset);
  try {
    const formatter = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Asia/Shanghai',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    });
    const parts = formatter.formatToParts(dt);
    const getPart = (type: string) => parts.find((p) => p.type === type)?.value || '';
    const y = getPart('year');
    const m = getPart('month');
    const d = getPart('day');
    let hNum = Number(getPart('hour'));
    if (hNum === 24) hNum = 0;
    const minNum = Number(getPart('minute'));
    const hours = Number.isFinite(hNum) ? hNum : dt.getUTCHours();
    const minutes = Number.isFinite(minNum) ? minNum : dt.getUTCMinutes();
    const dateStr = `${y}-${m}-${d}`;
    if (/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) {
      return {
        dateStr,
        hours,
        minutes,
        hhmm: `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}`,
      };
    }
  } catch {}
  // Fallback manual UTC+8
  const bj = new Date(dt.getTime() + 8 * 3600_000);
  const y = bj.getUTCFullYear();
  const m = String(bj.getUTCMonth() + 1).padStart(2, '0');
  const d = String(bj.getUTCDate()).padStart(2, '0');
  const hours = bj.getUTCHours();
  const minutes = bj.getUTCMinutes();
  return {
    dateStr: `${y}-${m}-${d}`,
    hours,
    minutes,
    hhmm: `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}`,
  };
}

export interface BookingWindowEvaluation {
  beijingTodayStr: string;
  beijingHHMM: string;
  isMaintenance: boolean;
  beyondPresale: boolean;
  isPastDate: boolean;
  diffDays: number;
  openSaleDateStr: string | null;
  openSaleLabel: string;
}

export function evaluate12306BookingWindow(
  travelDateStr: string,
  clockOffsetMs = 0,
  lang: Language = 'zh-CN'
): BookingWindowEvaluation {
  const bj = getBeijingClockParts(clockOffsetMs);
  const isMaintenance = bj.hours >= 1 && bj.hours < 5;

  const parseUtcMidnight = (s: string): number | null => {
    const m = s.match(/^(\d{4})-(\d{2})-(\d{2})$/);
    if (!m) return null;
    return Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  };

  const todayMs = parseUtcMidnight(bj.dateStr);
  const targetMs = parseUtcMidnight(travelDateStr);
  const diffDays =
    todayMs !== null && targetMs !== null ? Math.round((targetMs - todayMs) / 86_400_000) : 0;

  const beyondPresale = diffDays > 14;
  const isPastDate = diffDays < 0;
  let openSaleDateStr: string | null = null;
  let openSaleLabel = '';

  if (beyondPresale) {
    openSaleDateStr = addDaysToDateStr(travelDateStr, -14);
    const om = openSaleDateStr.match(/^(\d{4})-(\d{2})-(\d{2})$/);
    const mo = om ? Number(om[2]) : 1;
    const da = om ? Number(om[3]) : 1;
    if (lang === 'zh-TW') {
      openSaleLabel = `${mo}月${da}日開售`;
    } else if (lang === 'zh-CN') {
      openSaleLabel = `${mo}月${da}日开售`;
    } else {
      openSaleLabel = `Opens ${mo}/${da}`;
    }
  }

  return {
    beijingTodayStr: bj.dateStr,
    beijingHHMM: bj.hhmm,
    isMaintenance,
    beyondPresale,
    isPastDate,
    diffDays,
    openSaleDateStr,
    openSaleLabel,
  };
}

// =====================================================================
// 12306 Pipe-Delimited Response Parser
// =====================================================================

function formatTrainDurationText(mins: number, lang: Language): string {
  const isTw = lang === 'zh-TW';
  const isZh = lang === 'zh-CN' || isTw;
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  if (!isZh) return h > 0 ? `${h}h${String(m).padStart(2, '0')}m` : `${m}m`;
  if (h === 0) return `${m}分`;
  return `${h}${isTw ? '時' : '时'}${m}分`;
}

function normalize12306StockToken(raw: string | undefined, lang: Language): string {
  const val = (raw || '').trim();
  const isTw = lang === 'zh-TW';
  const isZh = lang === 'zh-CN' || isTw;
  if (!val || val === '--' || val === '*') return '';
  if (val === '无') return isTw ? '候補' : isZh ? '候补' : 'Waitlist';
  if (val === '有') return isTw ? '有票' : isZh ? '有' : 'Avail';
  if (/^\d+$/.test(val)) {
    return isTw ? `${val}張` : isZh ? `${val}张` : `${val} left`;
  }
  return val;
}

export function parse12306PipeRow(
  rawPipeStr: string,
  stationMap: Record<string, string>,
  lang: Language = 'zh-CN'
): RichTrainItem | null {
  if (!rawPipeStr || typeof rawPipeStr !== 'string') return null;
  const cols = rawPipeStr.split('|');
  if (cols.length < 33) return null;

  const trainNo = (cols[3] || '').trim().toUpperCase();
  if (!trainNo) return null;

  const fromCode = (cols[6] || '').trim().toUpperCase();
  const toCode = (cols[7] || '').trim().toUpperCase();
  const depart = (cols[8] || '').trim();
  const arrive = (cols[9] || '').trim();
  const durationRaw = (cols[10] || '').trim();

  if (!/^\d{2}:\d{2}$/.test(depart) || !/^\d{2}:\d{2}$/.test(arrive)) {
    return null;
  }

  let durationMinutes = 120;
  const dm = durationRaw.match(/^(\d{1,2}):(\d{2})$/);
  if (dm) {
    durationMinutes = Number(dm[1]) * 60 + Number(dm[2]);
  }
  const arrivalDayOffset = computeArrivalDayOffset(depart, arrive, durationMinutes);

  const fromName = stationMap[fromCode] || TELECODE_TO_STATION_NAME[fromCode] || fromCode;
  const toName = stationMap[toCode] || TELECODE_TO_STATION_NAME[toCode] || toCode;

  const isTw = lang === 'zh-TW';
  const isZh = lang === 'zh-CN' || isTw;

  // Estimate realistic reference fare tier from train prefix + duration if ticketPrice endpoint is not queried
  const prefix = trainNo.charAt(0);
  const kmEstimate = Math.max(80, Math.round((durationMinutes / 60) * (prefix === 'G' ? 255 : prefix === 'C' ? 215 : prefix === 'D' ? 175 : 95)));
  const est2nd = Math.max(28, Math.round(kmEstimate * (prefix === 'G' ? 0.46 : prefix === 'C' ? 0.43 : prefix === 'D' ? 0.34 : 0.24)));
  const est1st = Math.round(est2nd * 1.6);
  const estBiz = Math.round(est2nd * 3.1);

  const stock2nd = normalize12306StockToken(cols[30], lang);
  const stock1st = normalize12306StockToken(cols[31], lang);
  const stockBiz = normalize12306StockToken(cols[32], lang);
  const stockHardSleeper = normalize12306StockToken(cols[28], lang);
  const stockSoftSleeper = normalize12306StockToken(cols[23], lang);
  const stockHardSeat = normalize12306StockToken(cols[29], lang);

  const seats: SeatClassOption[] = [];
  if (stock2nd) {
    seats.push({
      name: isZh ? '二等座' : '2nd Class',
      price: `~¥${est2nd}`,
      numericPrice: est2nd,
      left: stock2nd,
    });
  }
  if (stock1st) {
    seats.push({
      name: isZh ? '一等座' : '1st Class',
      price: `~¥${est1st}`,
      numericPrice: est1st,
      left: stock1st,
    });
  }
  if (stockBiz) {
    seats.push({
      name: isTw ? '商務座' : isZh ? '商务座' : 'Business',
      price: `~¥${estBiz}`,
      numericPrice: estBiz,
      left: stockBiz,
    });
  }
  if (seats.length === 0) {
    if (stockHardSleeper) {
      const sleeperPrice = Math.max(95, Math.round(est2nd * 1.15));
      seats.push({
        name: isTw ? '硬臥' : isZh ? '硬卧' : 'Hard Sleeper',
        price: `~¥${sleeperPrice}`,
        numericPrice: sleeperPrice,
        left: stockHardSleeper,
      });
    }
    if (stockSoftSleeper) {
      const softPrice = Math.max(150, Math.round(est2nd * 1.75));
      seats.push({
        name: isTw ? '軟臥' : isZh ? '软卧' : 'Soft Sleeper',
        price: `~¥${softPrice}`,
        numericPrice: softPrice,
        left: stockSoftSleeper,
      });
    }
    if (stockHardSeat) {
      const hsPrice = Math.max(24, Math.round(est2nd * 0.65));
      seats.push({
        name: isZh ? '硬座' : 'Hard Seat',
        price: `~¥${hsPrice}`,
        numericPrice: hsPrice,
        left: stockHardSeat,
      });
    }
  }
  if (seats.length === 0) {
    seats.push({
      name: isZh ? '候补/无余票' : 'Waitlist',
      price: `~¥${est2nd}`,
      numericPrice: est2nd,
      left: isTw ? '候補' : isZh ? '候补' : 'Waitlist',
    });
  }

  const fromRes = resolveDualCodeHub(fromName);
  const toRes = resolveDualCodeHub(toName);

  const tagLabel =
    prefix === 'G'
      ? isTw
        ? '高鐵動車 · 12306 實時'
        : isZh
        ? '高铁 · 12306 实时'
        : 'HSR · 12306 Live'
      : prefix === 'D' || prefix === 'C'
      ? isTw
        ? '動車組 · 12306 實時'
        : isZh
        ? '动车/城际 · 12306 实时'
        : 'EMU · 12306 Live'
      : isTw
      ? '普速列車 · 12306 實時'
      : isZh
      ? '普速列车 · 12306 实时'
      : 'Express Rail · Live';

  return {
    trainNo,
    trainTag: tagLabel,
    from: fromName,
    to: toName,
    fromCode,
    toCode,
    fromKeys: fromRes.cityAliases.length > 0 ? fromRes.cityAliases : [fromName.toLowerCase(), fromCode.toLowerCase()],
    toKeys: toRes.cityAliases.length > 0 ? toRes.cityAliases : [toName.toLowerCase(), toCode.toLowerCase()],
    depart,
    arrive,
    arrivalDayOffset,
    duration: formatTrainDurationText(durationMinutes, lang),
    durationMinutes,
    punctuality: '',
    minPrice: seats[0].numericPrice,
    isLive: true,
    amenities:
      prefix === 'G' || prefix === 'C'
        ? isTw
          ? ['12306 實時餘票', '充電口', '車廂Wi-Fi']
          : isZh
          ? ['12306 实时余票', '充电口', '车厢Wi-Fi']
          : ['12306 Live Stock', 'Power Outlets', 'Wi-Fi']
        : isZh
        ? ['12306 实时余票', '空调车厢']
        : ['12306 Live Stock', 'A/C'],
    stops: [
      { station: fromName, arrive: '--', depart, stay: isTw ? '始發/出發' : isZh ? '出发' : 'Depart' },
      { station: toName, arrive, depart: '--', stay: isTw ? '到達' : isZh ? '到达' : 'Arrive' },
    ],
    seats,
  };
}

export interface Live12306FetchResult {
  ok: boolean;
  trains: RichTrainItem[];
  source: '12306_live' | 'offline';
  error?: string;
}

export async function fetchLive12306ForRoute(params: {
  fromCode: string;
  toCode: string;
  travelDate: string;
  lang: Language;
}): Promise<Live12306FetchResult> {
  const fromCode = params.fromCode.trim().toUpperCase();
  const toCode = params.toCode.trim().toUpperCase();
  const travelDate = params.travelDate.trim();
  if (!/^[A-Z]{3}$/.test(fromCode) || !/^[A-Z]{3}$/.test(toCode) || !/^\d{4}-\d{2}-\d{2}$/.test(travelDate)) {
    return { ok: false, trains: [], source: 'offline', error: 'Invalid 12306 route params' };
  }

  const parseRawResultPayload = (payload: unknown): Live12306FetchResult => {
    const obj = payload as { data?: { result?: unknown[]; map?: Record<string, string> }; result?: unknown[]; map?: Record<string, string> };
    const resultArr = Array.isArray(obj?.data?.result)
      ? obj.data.result
      : Array.isArray(obj?.result)
      ? obj.result
      : null;
    const stationMap: Record<string, string> = obj?.data?.map || obj?.map || {};
    if (!resultArr || resultArr.length === 0) {
      return { ok: false, trains: [], source: 'offline', error: 'Empty 12306 result' };
    }
    const trains = resultArr
      .map((row) => (typeof row === 'string' ? parse12306PipeRow(row, stationMap, params.lang) : null))
      .filter((t): t is RichTrainItem => t !== null);
    if (trains.length === 0) {
      return { ok: false, trains: [], source: 'offline', error: 'Unparseable 12306 rows' };
    }
    return { ok: true, trains, source: '12306_live' };
  };

  // Path 1: Native Android CapacitorHttp direct request to kyfw.12306.cn
  const capReq = getCapacitorHttpRequest();
  if (capReq) {
    try {
      let queryPath = 'leftTicket/queryZ';
      let cookieHeader = '';
      try {
        const initRes = await capReq({
          url: 'https://kyfw.12306.cn/otn/leftTicket/init?linktypeid=dc',
          method: 'GET',
          headers: {
            'User-Agent': 'Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 Chrome/126.0.0.0 Mobile Safari/537.36',
            Referer: 'https://kyfw.12306.cn/otn/index/index.html',
          },
          connectTimeout: 4000,
          readTimeout: 4000,
        });
        const initText = typeof initRes.data === 'string' ? initRes.data : '';
        const match = initText.match(/var\s+CLeftTicketUrl\s*=\s*'([^']+)'/);
        if (match && /^leftTicket\/query[A-Z]?$/i.test(match[1])) {
          queryPath = match[1];
        }
        const setCookie = initRes.headers?.['set-cookie'] || initRes.headers?.['Set-Cookie'] || '';
        if (setCookie) {
          cookieHeader = setCookie
            .split(/,(?=\s*[^;=]+=)/)
            .map((seg) => seg.split(';')[0].trim())
            .filter(Boolean)
            .join('; ');
        }
      } catch {}

      const candidatePaths = Array.from(
        new Set([queryPath, 'leftTicket/queryZ', 'leftTicket/queryA', 'leftTicket/query'])
      );
      for (const candidate of candidatePaths) {
        try {
          const headers: Record<string, string> = {
            Referer: 'https://kyfw.12306.cn/otn/leftTicket/init',
            'X-Requested-With': 'XMLHttpRequest',
            Accept: 'application/json, text/javascript, */*; q=0.01',
            'User-Agent': 'Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 Chrome/126.0.0.0 Mobile Safari/537.36',
          };
          if (cookieHeader) headers.Cookie = cookieHeader;

          const qRes = await capReq({
            url: `https://kyfw.12306.cn/otn/${candidate}`,
            method: 'GET',
            headers,
            params: {
              'leftTicketDTO.train_date': travelDate,
              'leftTicketDTO.from_station': fromCode,
              'leftTicketDTO.to_station': toCode,
              purpose_codes: 'ADULT',
            },
            connectTimeout: 4500,
            readTimeout: 4500,
          });
          if (qRes.status >= 200 && qRes.status < 300) {
            const parsedPayload =
              typeof qRes.data === 'string' ? JSON.parse(qRes.data) : qRes.data;
            const parsed = parseRawResultPayload(parsedPayload);
            if (parsed.ok) return parsed;
          }
        } catch {}
      }
    } catch {}
  }

  return { ok: false, trains: [], source: 'offline', error: '12306 live unavailable' };
}

export interface LiveFlightsFetchResult {
  ok: boolean;
  flights: RichFlightItem[];
  source: 'flight_live' | 'offline';
}

export async function fetchLiveFlightsForRoute(params: {
  fromIata: string;
  toIata: string;
  travelDate: string;
  lang: Language;
}): Promise<LiveFlightsFetchResult> {
  const fromIata = params.fromIata.trim().toUpperCase();
  const toIata = params.toIata.trim().toUpperCase();
  const travelDate = params.travelDate.trim();
  if (!/^[A-Z]{3}$/.test(fromIata) || !/^[A-Z]{3}$/.test(toIata) || !/^\d{4}-\d{2}-\d{2}$/.test(travelDate)) {
    return { ok: false, flights: [], source: 'offline' };
  }

  return { ok: false, flights: [], source: 'offline' };
}

// =====================================================================
// 12306 & Airline Confirmation SMS Auto-Parser
// =====================================================================

export interface ParsedTravelSmsResult {
  matched: boolean;
  mode: 'train' | 'flight';
  code: string;
  date: string;
  from: string;
  to: string;
  depart: string;
  arrive: string;
  seatNote: string;
  isInternational: boolean;
}

export function parseTravelSmsText(
  rawText: string,
  defaultDateStr: string
): ParsedTravelSmsResult {
  const clean = rawText.replace(/\s+/g, ' ').trim();
  const fallback: ParsedTravelSmsResult = {
    matched: false,
    mode: 'train',
    code: '',
    date: defaultDateStr,
    from: '',
    to: '',
    depart: '09:00',
    arrive: '12:00',
    seatNote: '',
    isInternational: false,
  };
  if (!clean) return fallback;

  // 1) Detect Train vs Flight number
  const trainMatch = clean.match(/\b([GDCZTKYL]\d{1,4})\s*次?/i);
  const flightMatch = clean.match(/\b([A-Z]{2}\d{3,4}|3U\d{3,4}|9C\d{3,4}|8L\d{3,4}|GJ\d{3,4})\b/);
  const hasFlightCue = /航班|起飞|起飛|航站楼|航廈|机场|機場|登机|登機|值机|報到/.test(clean);

  const mode: 'train' | 'flight' =
    flightMatch && (!trainMatch || hasFlightCue) ? 'flight' : trainMatch ? 'train' : hasFlightCue ? 'flight' : 'train';
  const code = (mode === 'flight' ? flightMatch?.[1] : trainMatch?.[1])?.toUpperCase() || '';

  // 2) Detect date
  let date = defaultDateStr;
  const fullDateMatch = clean.match(/(20\d{2})[-年./](\d{1,2})[-月./](\d{1,2})[日号]?/);
  const mdMatch = clean.match(/(\d{1,2})[月/-](\d{1,2})[日号]?/);
  if (fullDateMatch) {
    date = `${fullDateMatch[1]}-${fullDateMatch[2].padStart(2, '0')}-${fullDateMatch[3].padStart(2, '0')}`;
  } else if (mdMatch) {
    const defYear = Number(defaultDateStr.slice(0, 4)) || new Date().getFullYear();
    const defMonth = Number(defaultDateStr.slice(5, 7)) || 1;
    const mNum = Number(mdMatch[1]);
    const dNum = Number(mdMatch[2]);
    const year = mNum < defMonth - 6 ? defYear + 1 : defYear;
    if (mNum >= 1 && mNum <= 12 && dNum >= 1 && dNum <= 31) {
      date = `${year}-${String(mNum).padStart(2, '0')}-${String(dNum).padStart(2, '0')}`;
    }
  }

  // 3) Detect times (supports 08:20, 08:20开, 13:55到, 08:00-11:15)
  const timeMatches = [...clean.matchAll(/\b([01]?\d|2[0-3]):([0-5]\d)\b/g)].map(
    (m) => `${m[1].padStart(2, '0')}:${m[2]}`
  );
  const depart = timeMatches[0] || '09:00';
  const arrive = timeMatches[1] || (mode === 'train' ? '12:30' : '11:30');

  // 4) Detect Origin & Destination stations/airports
  let from = '';
  let to = '';
  const patternArrow = clean.match(
    /([^\s，,。；;、()（）【】\d]{2,12}?)\s*(?:->|→|—|－|-|至|到)\s*([^\s，,。；;、()（）【】\d]{2,12}?)(?=[\s，,。；;]|$|\d)/
  );
  const patternKaiDao = clean.match(
    /([^\s，,。；;()（）\d]{2,10}?)\s*(?:\d{1,2}:\d{2}\s*[开起飞出发]|从)\s*[,，\s]*.*?(?:\d{1,2}:\d{2}\s*(?:到|到达|抵達|抵达)\s*([^\s，,。；;()（）\d]{2,10})|至\s*([^\s，,。；;()（）\d]{2,10}))/
  );
  const patternFromTo = clean.match(
    /从\s*([^\s，,。；;()（）\d]{2,12}?)\s*(?:起飞|出发|开).*?(?:抵达|到达|飞往|到)\s*([^\s，,。；;()（）\d]{2,12})/
  );

  if (patternFromTo) {
    from = patternFromTo[1].replace(/[站机场]$/, '').trim();
    to = patternFromTo[2].replace(/[站机场]$/, '').trim();
  } else if (patternArrow) {
    from = patternArrow[1].replace(/[站次]$/, '').trim();
    to = patternArrow[2].replace(/[站次]$/, '').trim();
  } else if (patternKaiDao) {
    from = patternKaiDao[1].trim();
    to = (patternKaiDao[2] || patternKaiDao[3] || '').trim();
  }

  // Fallback station capture inside 12306 SMS: "北京南站07:00开，11:28到上海虹桥站"
  if (!from || !to) {
    const depStation = clean.match(/([一-龥]{2,8}站?)\s*\d{1,2}:\d{2}\s*开/);
    const arrStation = clean.match(/\d{1,2}:\d{2}\s*(?:到|抵)\s*([一-龥]{2,8}站?)/);
    if (depStation) from = depStation[1];
    if (arrStation) to = arrStation[1];
  }

  const seatMatch = clean.match(/(\d{1,2}车\s*\d{1,3}[A-F]号?(?:[上下中]铺)?|\d{1,3}[A-K]座)/i);
  const seatNote = seatMatch ? seatMatch[1].replace(/\s+/g, '') : '';

  const fromRes = resolveDualCodeHub(from);
  const toRes = resolveDualCodeHub(to);
  const isInternational =
    fromRes.isCrossBorderOrIntl ||
    toRes.isCrossBorderOrIntl ||
    /国际|香港|澳门|澳門|台北|臺北|东京|東京|首尔|新加坡|曼谷|伦敦|巴黎|纽约/.test(clean);

  const matched = Boolean(code || (from && to) || timeMatches.length >= 2);
  return {
    matched,
    mode,
    code,
    date,
    from,
    to,
    depart,
    arrive,
    seatNote,
    isInternational,
  };
}
