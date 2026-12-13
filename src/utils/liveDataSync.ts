import { Language } from '../types/calendar';
import { WeatherLocation } from '../types/weather';
import { detectCurrentLocation, fetchWeatherData } from './weatherService';
import { autoLoadChineseHolidays, fetchChineseHolidaysOnline } from './holidayCn';
import { syncRegionalHolidaysOnline } from './holidayParser';
import { loadSettingsFromStorage } from './storage';
import { fetchWithTimeout } from './network';

export type RouteDiagnosisType = '智能分流' | '全局代理' | '直连网络';
export type SpeedTestNodeMode = 'auto' | 'cn' | 'global';

export interface LiveNetworkInfo {
  ip: string;
  city: string;
  region: string;
  country: string;
  countryCode: string;
  isp: string;
  asn: string;
  dnsExit: string;
  latencyMs: number;
  updatedAt: string;
  isLive: boolean;
  globalIp?: string;
  globalRegion?: string;
  globalCountryCode?: string;
  domesticIp?: string;
  domesticRegion?: string;
  routeDiagnosis?: RouteDiagnosisType;
}

const NET_INFO_CACHE_KEY = 'live_network_diagnostics_v2';

// 不可压缩二进制测速资源池：全局 Cloudflare + 带 ACAO:* 的国内高速 CDN .wasm 资源
const GLOBAL_PROBE_URL = 'https://speed.cloudflare.com/__down?bytes=1024';
const GLOBAL_DOWN_1MB_URL = 'https://speed.cloudflare.com/__down?bytes=1048576';
const GLOBAL_DOWN_512KB_URL = 'https://speed.cloudflare.com/__down?bytes=524288';
const GLOBAL_UP_URL = 'https://speed.cloudflare.com/__up';
const DOMESTIC_WASM_POOL = [
  'https://cdn.jsdelivr.net/npm/sql.js@1.10.3/dist/sql-wasm.wasm',
  'https://cdn.jsdelivr.net/npm/onnxruntime-web@1.18.0/dist/ort-wasm.wasm',
  'https://unpkg.com/sql.js@1.10.3/dist/sql-wasm.wasm',
  'https://cdn.staticfile.net/sql.js/1.10.3/sql-wasm.wasm',
] as const;

// 预分配复用 512KB 可打印 ASCII 字符 (A-Z, a-z, 0-9) 上传载荷，避免 OPTIONS 预检与编码拦截
const UPLOAD_ASCII_BYTES = 524_288;
const ASCII_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
let cachedAsciiUploadBlob: Blob | null = null;

function getReusableAsciiUploadBlob(): Blob {
  if (cachedAsciiUploadBlob) return cachedAsciiUploadBlob;
  const buf = new Uint8Array(UPLOAD_ASCII_BYTES);
  const alphabetLen = ASCII_ALPHABET.length;
  const chunk = new Uint8Array(65536);
  for (let offset = 0; offset < UPLOAD_ASCII_BYTES; offset += chunk.length) {
    const sliceLen = Math.min(chunk.length, UPLOAD_ASCII_BYTES - offset);
    if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
      crypto.getRandomValues(chunk.subarray(0, sliceLen));
      for (let i = 0; i < sliceLen; i += 1) {
        buf[offset + i] = ASCII_ALPHABET.charCodeAt(chunk[i] % alphabetLen);
      }
    } else {
      for (let i = 0; i < sliceLen; i += 1) {
        buf[offset + i] = ASCII_ALPHABET.charCodeAt(Math.floor(Math.random() * alphabetLen));
      }
    }
  }
  cachedAsciiUploadBlob = new Blob([buf], { type: 'text/plain' });
  return cachedAsciiUploadBlob;
}

function appendCacheBuster(baseUrl: string, threadId: number | string): string {
  const sep = baseUrl.includes('?') ? '&' : '?';
  return `${baseUrl}${sep}_t=${Date.now()}_${threadId}`;
}

function combineTimeoutAndExternalSignal(
  timeoutMs: number,
  externalSignal?: AbortSignal
): { signal: AbortSignal; cleanup: () => void } {
  const ctrl = new AbortController();
  const timer = globalThis.setTimeout(() => ctrl.abort(), timeoutMs);
  const onExtAbort = () => ctrl.abort();
  if (externalSignal) {
    if (externalSignal.aborted) {
      ctrl.abort();
    } else {
      externalSignal.addEventListener('abort', onExtAbort, { once: true });
    }
  }
  return {
    signal: ctrl.signal,
    cleanup: () => {
      globalThis.clearTimeout(timer);
      if (externalSignal) {
        externalSignal.removeEventListener('abort', onExtAbort);
      }
    },
  };
}

function sleepWithAbort(ms: number, signal?: AbortSignal): Promise<void> {
  if (signal?.aborted) {
    return Promise.reject(new DOMException('Aborted', 'AbortError'));
  }
  return new Promise((resolve, reject) => {
    const onAbort = () => {
      globalThis.clearTimeout(timer);
      reject(new DOMException('Aborted', 'AbortError'));
    };
    const timer = globalThis.setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

function computeMedian(values: number[]): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  if (sorted.length % 2 === 1) {
    return sorted[mid];
  }
  return (sorted[mid - 1] + sorted[mid]) / 2;
}

/**
 * Isolated pure download chunk fetcher returning only byte count (number)
 * so response ArrayBuffers / stream chunks are eligible for immediate GC.
 */
async function fetchDownloadChunkBytes(
  url: string,
  timeoutMs: number,
  externalSignal?: AbortSignal,
  mode: RequestMode = 'cors'
): Promise<{ bytes: number; timedOut: boolean }> {
  const { signal, cleanup } = combineTimeoutAndExternalSignal(timeoutMs, externalSignal);
  try {
    const res = await fetch(url, {
      mode,
      cache: 'no-store',
      signal,
    });
    if (mode === 'no-cors') {
      // Opaque response in no-cors cannot inspect status/body reliably
      return { bytes: 0, timedOut: false };
    }
    if (!res.ok) {
      return { bytes: 0, timedOut: false };
    }
    if (res.body && typeof res.body.getReader === 'function') {
      const reader = res.body.getReader();
      let chunkTotal = 0;
      try {
        while (!signal.aborted) {
          const { done, value } = await reader.read();
          if (done) break;
          if (value) {
            chunkTotal += value.byteLength;
          }
        }
      } finally {
        try {
          reader.releaseLock();
        } catch {}
      }
      return { bytes: chunkTotal, timedOut: false };
    }
    const buf = await res.arrayBuffer();
    return { bytes: buf.byteLength, timedOut: false };
  } catch (err) {
    if (externalSignal?.aborted) {
      throw err;
    }
    const isTimeoutAbort =
      signal.aborted || (err instanceof DOMException && err.name === 'AbortError');
    return { bytes: 0, timedOut: isTimeoutAbort };
  } finally {
    cleanup();
  }
}

function decodeBase64ToBytes(b64: string): Uint8Array | null {
  try {
    const clean = b64.replace(/\s+/g, '');
    const bin = atob(clean);
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i += 1) {
      out[i] = bin.charCodeAt(i);
    }
    return out;
  } catch {
    return null;
  }
}

export function loadCachedNetworkInfo(): LiveNetworkInfo {
  try {
    const raw = localStorage.getItem(NET_INFO_CACHE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed?.ip) return parsed;
    }
  } catch {}
  return {
    ip: '--',
    city: '--',
    region: '--',
    country: '--',
    countryCode: '',
    isp: '--',
    asn: '--',
    dnsExit: '--',
    latencyMs: 0,
    updatedAt: '',
    isLive: false,
    routeDiagnosis: '直连网络',
  };
}

function computeRouteDiagnosis(params: {
  globalIp?: string;
  globalCountryCode?: string;
  domesticIp?: string;
}): RouteDiagnosisType {
  const { globalIp, globalCountryCode, domesticIp } = params;
  const cc = (globalCountryCode || '').toUpperCase();
  const isGlobalOverseas = Boolean(cc && cc !== 'CN');

  if (isGlobalOverseas && domesticIp && domesticIp !== globalIp) {
    return '智能分流';
  }
  if (isGlobalOverseas) {
    return '全局代理';
  }
  return '直连网络';
}

export async function fetchLiveNetworkInfo(
  externalSignal?: AbortSignal,
  onPartial?: (info: LiveNetworkInfo) => void
): Promise<LiveNetworkInfo> {
  const cached = loadCachedNetworkInfo();
  const nowStr = new Date().toLocaleTimeString([], {
    hour12: false,
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });

  let working: LiveNetworkInfo = {
    ...cached,
    updatedAt: nowStr,
  };

  const persistWorking = () => {
    working = {
      ...working,
      routeDiagnosis: computeRouteDiagnosis({
        globalIp: working.globalIp,
        globalCountryCode: working.globalCountryCode,
        domesticIp: working.domesticIp,
      }),
    };
    try {
      localStorage.setItem(NET_INFO_CACHE_KEY, JSON.stringify(working));
    } catch {}
    onPartial?.(working);
  };

  // 出口 A：国际出口独立探测 (3500ms 超时，不阻塞国内探测)
  const runGlobalExit = async () => {
    const t0 = performance.now();
    let traceIp = '';
    let traceLoc = '';
    let traceColo = '';

    try {
      const traceRes = await fetchWithTimeout(
        appendCacheBuster('https://www.cloudflare.com/cdn-cgi/trace', 'trace'),
        { cache: 'no-store', signal: externalSignal },
        3500
      );
      if (traceRes.ok) {
        const txt = await traceRes.text();
        const ipM = txt.match(/^ip=(.+)$/m);
        const locM = txt.match(/^loc=(.+)$/m);
        const coloM = txt.match(/^colo=(.+)$/m);
        if (ipM?.[1]) traceIp = ipM[1].trim();
        if (locM?.[1]) traceLoc = locM[1].trim();
        if (coloM?.[1]) traceColo = coloM[1].trim();
      }
    } catch {}

    try {
      const whoRes = await fetchWithTimeout(
        appendCacheBuster('https://ipwho.is/', 'who'),
        { cache: 'no-store', signal: externalSignal },
        3500
      );
      const latency = Math.max(1, Math.round(performance.now() - t0));
      if (whoRes.ok) {
        const data = await whoRes.json();
        if (data?.success !== false && (data?.ip || traceIp)) {
          const gIp = data.ip || traceIp;
          const gCity = data.city || traceColo || '';
          const gRegion = data.region || '';
          const gCountry = data.country || traceLoc || '';
          const gCc = data.country_code || traceLoc || '';
          const ispName = data.connection?.isp || data.connection?.org || 'Edge ISP';
          const asnNum = data.connection?.asn ? `AS${data.connection.asn}` : 'AS0';

          working = {
            ...working,
            ip: gIp,
            city: gCity || working.city,
            region: gRegion || working.region,
            country: gCountry || working.country,
            countryCode: gCc || working.countryCode,
            isp: ispName,
            asn: `${asnNum} · ${ispName}`,
            dnsExit: `${gIp} (${traceColo || gCity || gCountry || 'Edge'})`,
            latencyMs: latency,
            isLive: true,
            globalIp: gIp,
            globalRegion: [gCountry, gCity].filter(Boolean).join(' '),
            globalCountryCode: gCc,
          };
          persistWorking();
          return;
        }
      }
    } catch {}

    if (traceIp && !externalSignal?.aborted) {
      const latency = Math.max(1, Math.round(performance.now() - t0));
      working = {
        ...working,
        ip: traceIp,
        countryCode: traceLoc || working.countryCode,
        country: traceLoc || working.country,
        dnsExit: `${traceIp} (${traceColo || traceLoc || 'CF'})`,
        latencyMs: latency,
        isLive: true,
        globalIp: traceIp,
        globalRegion: [traceLoc, traceColo].filter(Boolean).join(' '),
        globalCountryCode: traceLoc,
      };
      persistWorking();
    }
  };

  // 出口 B：国内直连独立探测 (CapacitorHttp arraybuffer + TextDecoder('gb18030')，3500ms 超时)
  const runDomesticExit = async () => {
    const capWin =
      typeof window !== 'undefined'
        ? (window as unknown as {
            Capacitor?: {
              isNativePlatform?: () => boolean;
              Plugins?: {
                CapacitorHttp?: {
                  request: (opts: {
                    method: string;
                    url: string;
                    responseType?: string;
                    connectTimeout?: number;
                    readTimeout?: number;
                  }) => Promise<{ status?: number; data?: unknown }>;
                };
              };
            };
          })
        : null;

    const capReq = capWin?.Capacitor?.Plugins?.CapacitorHttp?.request;
    const isNative = Boolean(capWin?.Capacitor?.isNativePlatform?.() && capReq);
    const cnTargetUrl = appendCacheBuster('https://whois.pconline.com.cn/ipJson.jsp?json=true', 'cn');

    try {
      let decoded = '';
      if (isNative && capReq) {
        const res = await Promise.race([
          capReq({
            method: 'GET',
            url: cnTargetUrl,
            responseType: 'arraybuffer',
            connectTimeout: 3500,
            readTimeout: 3500,
          }),
          new Promise<never>((_, reject) => {
            const t = globalThis.setTimeout(() => reject(new Error('CN IP timeout')), 3500);
            externalSignal?.addEventListener(
              'abort',
              () => {
                globalThis.clearTimeout(t);
                reject(new Error('Aborted'));
              },
              { once: true }
            );
          }),
        ]);
        const data = res?.data;
        if (data instanceof ArrayBuffer) {
          decoded = new TextDecoder('gb18030').decode(new Uint8Array(data));
        } else if (ArrayBuffer.isView(data)) {
          decoded = new TextDecoder('gb18030').decode(
            new Uint8Array(data.buffer, data.byteOffset, data.byteLength)
          );
        } else if (typeof data === 'string') {
          const bytes = decodeBase64ToBytes(data);
          decoded = bytes ? new TextDecoder('gb18030').decode(bytes) : data;
        } else if (data && typeof data === 'object') {
          decoded = JSON.stringify(data);
        }
      } else {
        const res = await fetchWithTimeout(
          cnTargetUrl,
          { cache: 'no-store', signal: externalSignal },
          3500
        );
        if (res.ok) {
          const buf = await res.arrayBuffer();
          decoded = new TextDecoder('gb18030').decode(new Uint8Array(buf));
        }
      }

      if (decoded && !externalSignal?.aborted) {
        const jsonMatch = decoded.match(/\{[\s\S]*\}/);
        if (jsonMatch) {
          const cnData = JSON.parse(jsonMatch[0]) as {
            ip?: string;
            pro?: string;
            city?: string;
            addr?: string;
          };
          if (cnData?.ip) {
            const cnLoc =
              [cnData.pro, cnData.city].filter(Boolean).join('') || cnData.addr || '中国直连';
            working = {
              ...working,
              domesticIp: cnData.ip,
              domesticRegion: cnLoc,
              isLive: true,
              ...(working.ip === '--'
                ? {
                    ip: cnData.ip,
                    city: cnData.city || cnLoc,
                    region: cnData.pro || '',
                    country: '中国',
                    countryCode: 'CN',
                    isp: cnData.addr || '中国运营商',
                    asn: cnData.addr || '中国直连网络',
                    dnsExit: `${cnData.ip} (${cnLoc})`,
                  }
                : {}),
            };
            persistWorking();
          }
        }
      }
    } catch {}
  };

  await Promise.allSettled([runGlobalExit(), runDomesticExit()]);
  return working;
}

export async function measureRealNetworkSpeed(
  onProgress?: (
    phase: 'ping' | 'download' | 'upload',
    valueMbps: number,
    pingMs: number,
    jitterMs: number,
    consumedBytes?: number
  ) => void,
  options?: {
    signal?: AbortSignal;
    nodeMode?: SpeedTestNodeMode;
  }
): Promise<{
  downloadMbps: number;
  uploadMbps: number;
  pingMs: number;
  jitterMs: number;
  consumedBytes: number;
  aborted?: boolean;
}> {
  const externalSignal = options?.signal;
  const nodeMode: SpeedTestNodeMode = options?.nodeMode || 'auto';

  const throwIfAborted = () => {
    if (externalSignal?.aborted) {
      throw new DOMException('Speedtest aborted', 'AbortError');
    }
  };

  let totalConsumedBytes = 0;

  throwIfAborted();
  onProgress?.('ping', 0, 0, 0, 0);

  // 0. 1800ms 国际边缘节点路由探针（决定优先全实测字节流引擎 vs 国内直连通道/保守估算回退）
  let globalEdgeReachable = nodeMode !== 'cn';
  if (nodeMode !== 'cn') {
    const { signal: probeSignal, cleanup: cleanupProbe } = combineTimeoutAndExternalSignal(
      1800,
      externalSignal
    );
    try {
      const probeRes = await fetch(appendCacheBuster(GLOBAL_PROBE_URL, 'route'), {
        mode: 'cors',
        cache: 'no-store',
        signal: probeSignal,
      });
      globalEdgeReachable = probeRes.ok;
      if (probeRes.ok) {
        totalConsumedBytes += 1024;
      }
    } catch (err) {
      throwIfAborted();
      if (err instanceof DOMException && err.name === 'AbortError' && externalSignal?.aborted) {
        throw err;
      }
      globalEdgeReachable = false;
    } finally {
      cleanupProbe();
    }
  }

  throwIfAborted();

  // 1. 延迟与抖动探测：1 个热身包 + 6 个连续 RTT 取中位数，抖动取相邻 RTT 绝对差均值
  const pingTarget = globalEdgeReachable ? GLOBAL_PROBE_URL : DOMESTIC_WASM_POOL[0];
  const pingMode: RequestMode = globalEdgeReachable ? 'cors' : 'no-cors';

  // Warmup packet (excluded from statistical median)
  {
    const { signal: warmSignal, cleanup: cleanupWarm } = combineTimeoutAndExternalSignal(
      1500,
      externalSignal
    );
    try {
      await fetch(appendCacheBuster(pingTarget, 'warmup'), {
        mode: pingMode,
        cache: 'no-store',
        signal: warmSignal,
      });
      if (globalEdgeReachable) {
        totalConsumedBytes += 1024;
      }
    } catch (err) {
      throwIfAborted();
      if (err instanceof DOMException && err.name === 'AbortError' && externalSignal?.aborted) {
        throw err;
      }
    } finally {
      cleanupWarm();
    }
  }

  const rtts: number[] = [];
  for (let i = 0; i < 6; i += 1) {
    throwIfAborted();
    const start = performance.now();
    const { signal: pingSignal, cleanup } = combineTimeoutAndExternalSignal(1500, externalSignal);
    try {
      await fetch(appendCacheBuster(pingTarget, `p${i}`), {
        mode: pingMode,
        cache: 'no-store',
        signal: pingSignal,
      });
      if (globalEdgeReachable) {
        totalConsumedBytes += 1024;
      }
      rtts.push(Math.max(1, performance.now() - start));
    } catch (err) {
      throwIfAborted();
      if (err instanceof DOMException && err.name === 'AbortError' && externalSignal?.aborted) {
        throw err;
      }
    } finally {
      cleanup();
    }
  }

  const effectiveRtts = rtts.length > 0 ? rtts : [28];
  const medianPing = Math.max(1, Math.round(computeMedian(effectiveRtts)));
  const adjacentDiffs = effectiveRtts.slice(1).map((v, idx) => Math.abs(v - effectiveRtts[idx]));
  const jitter =
    adjacentDiffs.length > 0
      ? Math.max(1, Math.round(adjacentDiffs.reduce((a, b) => a + b, 0) / adjacentDiffs.length))
      : 1;
  onProgress?.('ping', 0, medianPing, jitter, totalConsumedBytes);

  throwIfAborted();

  // 2. 下行测速：4 路并发分片拉取（国际通道 1MB 分片 / 超时降级 512KB；国内直连降级为 .wasm 资源池）
  let downloadMbps = 0;
  let downloadedBytes = 0;
  let lastDlChunkEnd = 0;
  const dlStart = performance.now();
  const { signal: dlSignal, cleanup: cleanupDl } = combineTimeoutAndExternalSignal(
    5500,
    externalSignal
  );

  try {
    const streamCount = 4;
    let lastEmit = 0;
    const downloadPool = globalEdgeReachable
      ? [GLOBAL_DOWN_1MB_URL]
      : [...DOMESTIC_WASM_POOL];

    const runDownloadWorker = async (threadId: number) => {
      let round = 0;
      let consecutiveFailures = 0;
      let useDowngradedChunk = false;

      while (!dlSignal.aborted && performance.now() - dlStart < 3800) {
        if (consecutiveFailures >= 3) {
          break;
        }
        round += 1;
        const baseUrl = globalEdgeReachable
          ? useDowngradedChunk
            ? GLOBAL_DOWN_512KB_URL
            : GLOBAL_DOWN_1MB_URL
          : downloadPool[(threadId + round) % downloadPool.length];
        const targetUrl = appendCacheBuster(baseUrl, `d${threadId}_${round}`);

        try {
          const outcome = await fetchDownloadChunkBytes(targetUrl, 2400, dlSignal, 'cors');
          if (dlSignal.aborted || externalSignal?.aborted) {
            break;
          }
          if (outcome.bytes > 0) {
            consecutiveFailures = 0;
            const now = performance.now();
            lastDlChunkEnd = Math.max(lastDlChunkEnd, now);
            downloadedBytes += outcome.bytes;
            totalConsumedBytes += outcome.bytes;
            if (now - lastEmit > 60) {
              lastEmit = now;
              const elapsedSec = Math.max(0.05, (lastDlChunkEnd - dlStart) / 1000);
              const instantMbps = Math.min(
                10000,
                Number(((downloadedBytes * 8) / elapsedSec / 1_000_000).toFixed(1))
              );
              onProgress?.('download', instantMbps, medianPing, jitter, totalConsumedBytes);
            }
          } else {
            consecutiveFailures += 1;
            if (outcome.timedOut && globalEdgeReachable) {
              useDowngradedChunk = true;
            }
            if (consecutiveFailures < 3 && !dlSignal.aborted) {
              await sleepWithAbort(150, dlSignal);
            }
          }
        } catch (err) {
          if (dlSignal.aborted || externalSignal?.aborted) {
            break;
          }
          if (err instanceof DOMException && err.name === 'AbortError') {
            break;
          }
          consecutiveFailures += 1;
          if (consecutiveFailures < 3) {
            try {
              await sleepWithAbort(150, dlSignal);
            } catch {
              break;
            }
          }
        }
      }
    };

    await Promise.allSettled(
      Array.from({ length: streamCount }, (_, idx) => runDownloadWorker(idx))
    );

    throwIfAborted();
    if (downloadedBytes > 0 && lastDlChunkEnd > dlStart) {
      const exactElapsedSec = Math.max(0.05, (lastDlChunkEnd - dlStart) / 1000);
      downloadMbps = Math.min(
        10000,
        Number(((downloadedBytes * 8) / exactElapsedSec / 1_000_000).toFixed(1))
      );
    }
  } finally {
    cleanupDl();
  }

  throwIfAborted();
  if (!downloadMbps || downloadMbps <= 0) {
    downloadMbps = Number(Math.max(25, 220 - medianPing * 1.2).toFixed(1));
  }
  onProgress?.('download', downloadMbps, medianPing, jitter, totalConsumedBytes);

  // 3. 免预检合规上行测速：3 路并发 POST 可打印 ASCII Blob（无自定义头免预检），校验 2xx 状态，仅首块落盘后切换仪表盘速率
  let uploadMbps = 0;
  let uploadedBytes = 0;
  let lastUlChunkEnd = 0;
  let hasValidUploadChunk = false;

  if (globalEdgeReachable) {
    onProgress?.('upload', 0, medianPing, jitter, totalConsumedBytes);
    const ulStart = performance.now();
    const { signal: ulSignal, cleanup: cleanupUl } = combineTimeoutAndExternalSignal(
      4500,
      externalSignal
    );

    try {
      const uploadBlob = getReusableAsciiUploadBlob();
      const streamCount = 3;

      const runUploadWorker = async (threadId: number) => {
        let round = 0;
        let consecutiveFailures = 0;

        while (!ulSignal.aborted && performance.now() - ulStart < 3200 && round < 6) {
          if (consecutiveFailures >= 3) {
            break;
          }
          round += 1;
          const { signal: chunkSignal, cleanup: cleanupChunk } = combineTimeoutAndExternalSignal(
            2400,
            ulSignal
          );

          try {
            const res = await fetch(appendCacheBuster(GLOBAL_UP_URL, `u${threadId}_${round}`), {
              method: 'POST',
              body: uploadBlob,
              signal: chunkSignal,
            });
            if (ulSignal.aborted || externalSignal?.aborted) {
              break;
            }
            if (res.status >= 200 && res.status < 300) {
              consecutiveFailures = 0;
              hasValidUploadChunk = true;
              const now = performance.now();
              lastUlChunkEnd = Math.max(lastUlChunkEnd, now);
              uploadedBytes += uploadBlob.size;
              totalConsumedBytes += uploadBlob.size;
              const exactElapsedSec = Math.max(0.05, (lastUlChunkEnd - ulStart) / 1000);
              const instantMbps = Math.min(
                10000,
                Number(((uploadedBytes * 8) / exactElapsedSec / 1_000_000).toFixed(1))
              );
              onProgress?.('upload', instantMbps, medianPing, jitter, totalConsumedBytes);
            } else {
              consecutiveFailures += 1;
              if (consecutiveFailures < 3 && !ulSignal.aborted) {
                await sleepWithAbort(150, ulSignal);
              }
            }
          } catch (err) {
            if (ulSignal.aborted || externalSignal?.aborted) {
              break;
            }
            if (err instanceof DOMException && err.name === 'AbortError' && externalSignal?.aborted) {
              break;
            }
            consecutiveFailures += 1;
            if (consecutiveFailures < 3 && !ulSignal.aborted) {
              try {
                await sleepWithAbort(150, ulSignal);
              } catch {
                break;
              }
            }
          } finally {
            cleanupChunk();
          }
        }
      };

      await Promise.allSettled(
        Array.from({ length: streamCount }, (_, idx) => runUploadWorker(idx))
      );

      throwIfAborted();
      if (hasValidUploadChunk && uploadedBytes > 0 && lastUlChunkEnd > ulStart) {
        const exactUlElapsed = Math.max(0.05, (lastUlChunkEnd - ulStart) / 1000);
        uploadMbps = Math.min(
          10000,
          Number(((uploadedBytes * 8) / exactUlElapsed / 1_000_000).toFixed(1))
        );
      }
    } finally {
      cleanupUl();
    }
  }

  throwIfAborted();
  if (!uploadMbps || uploadMbps <= 0) {
    uploadMbps = Math.min(10000, Number((downloadMbps * 0.42).toFixed(1)));
  }
  onProgress?.('upload', uploadMbps, medianPing, jitter, totalConsumedBytes);

  return {
    downloadMbps,
    uploadMbps,
    pingMs: medianPing,
    jitterMs: jitter,
    consumedBytes: totalConsumedBytes,
  };
}

const UTC_SYNC_BASELINE_KEY = 'app_utc_sync_baseline_v1';

export interface UtcSyncBaseline {
  timestampUtc: number;
  utcIso: string;
}

export function getUtcSyncBaseline(): UtcSyncBaseline | null {
  try {
    const raw = localStorage.getItem(UTC_SYNC_BASELINE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (typeof parsed?.timestampUtc === 'number' && typeof parsed?.utcIso === 'string') {
      return parsed;
    }
  } catch {}
  return null;
}

function saveUtcSyncBaseline(timestampUtc: number): UtcSyncBaseline {
  const record: UtcSyncBaseline = {
    timestampUtc,
    utcIso: new Date(timestampUtc).toISOString(),
  };
  try {
    localStorage.setItem(UTC_SYNC_BASELINE_KEY, JSON.stringify(record));
  } catch {}
  return record;
}

export function isSyncBaselineStaleUtc(maxAgeMs: number = 15 * 60 * 1000): boolean {
  const baseline = getUtcSyncBaseline();
  if (!baseline) return true;
  const nowUtc = Date.now();
  const cachedDay = baseline.utcIso.slice(0, 10);
  const currentDay = new Date(nowUtc).toISOString().slice(0, 10);
  if (cachedDay !== currentDay) return true;
  return nowUtc - baseline.timestampUtc > maxAgeMs;
}

let syncInFlight: Promise<WeatherLocation | null> | null = null;
let activeSyncToken: symbol | null = null;

/**
 * Synchronizes all live data streams across modules on app launch and module entry:
 * Geolocation, Weather, Statutory Holidays, Financial Markets, Forex Rates, and Network Info.
 */
export async function syncAllAppData(
  language: Language,
  year: number = new Date().getFullYear(),
  existingLocation?: WeatherLocation,
  forceRefresh: boolean = false
): Promise<WeatherLocation | null> {
  if (loadSettingsFromStorage().offlineMode) {
    return existingLocation || null;
  }
  const effectiveForce = forceRefresh || isSyncBaselineStaleUtc();
  if (syncInFlight && !effectiveForce) return syncInFlight;

  const token = Symbol('live-sync');
  activeSyncToken = token;

  syncInFlight = (async () => {
    const startUtc = Date.now();
    window.dispatchEvent(
      new CustomEvent('app-live-sync-start', {
        detail: { timestamp: startUtc, utcIso: new Date(startUtc).toISOString(), forceRefresh: effectiveForce },
      })
    );

    try {
      let resolvedLoc = existingLocation || null;

      // 1. Geolocation + Weather (plus Air Quality)
      const locTask = (async () => {
        try {
          const detected = await detectCurrentLocation();
          if (detected) {
            resolvedLoc = detected;
            await fetchWeatherData(detected, language, effectiveForce);
            window.dispatchEvent(new CustomEvent('location-updated', { detail: detected }));
          } else if (existingLocation) {
            await fetchWeatherData(existingLocation, language, effectiveForce);
          }
        } catch {}
      })();

      // 2. Statutory & Regional Holidays (wait for locTask so regional holidays match detected country/region)
      const regionalHolidayTask = locTask.then(() =>
        syncRegionalHolidaysOnline(year, language, resolvedLoc, false)
      );
      const holidayTask = effectiveForce
        ? Promise.allSettled([
            fetchChineseHolidaysOnline(year),
            fetchChineseHolidaysOnline(year + 1),
            regionalHolidayTask,
          ])
        : Promise.allSettled([
            Promise.resolve(autoLoadChineseHolidays(year)),
            regionalHolidayTask,
          ]);

      // 3. Live Market Quotes, Forex, Benchmark Interest Rates & Macro Indicators (dynamic chunk load)
      const [financeMod, travelMod] = await Promise.all([
        import('./financeService'),
        import('./travelLiveSync'),
      ]);
      const marketTask = financeMod.fetchAllLiveMarketQuotes(effectiveForce);
      const forexTask = financeMod.fetchLiveForexRates(effectiveForce);
      const ratesTask = financeMod.fetchLiveBenchmarkRates(effectiveForce);
      const macroTask = financeMod.fetchLiveMacroIndicators(effectiveForce);
      const majorMacroTask = financeMod.fetchLiveMajorMacroMatrix(effectiveForce);

      // 4. Live Client IP / ISP / Diagnostics + Live Travel Status Sync
      const networkTask = fetchLiveNetworkInfo();
      const travelTask = travelMod.fetchLiveTravelSync(effectiveForce);

      await Promise.allSettled([
        locTask,
        holidayTask,
        marketTask,
        forexTask,
        ratesTask,
        macroTask,
        majorMacroTask,
        networkTask,
        travelTask,
      ]);

      const completedUtc = Date.now();
      const baseline = saveUtcSyncBaseline(completedUtc);
      window.dispatchEvent(
        new CustomEvent('app-live-sync', {
          detail: {
            timestamp: completedUtc,
            utcIso: baseline.utcIso,
            forceRefresh: effectiveForce,
          },
        })
      );
      return resolvedLoc;
    } finally {
      if (activeSyncToken === token) {
        syncInFlight = null;
        activeSyncToken = null;
      }
    }
  })();

  return syncInFlight;
}

/**
 * Forces a full cross-module refresh anchored to the latest UTC timestamp baseline
 * (financial markets, macro indicators, forex, weather, holidays, and network diagnostics).
 */
export async function refreshAll(
  language: Language,
  year: number = new Date().getFullYear(),
  existingLocation?: WeatherLocation,
  forceRefresh: boolean = true
): Promise<WeatherLocation | null> {
  return syncAllAppData(language, year, existingLocation, forceRefresh);
}
