import { fetchWithTimeout } from '../../utils/network';
import type { CapacitorHttpWindowLike, NativeFetchOptions } from './types';

export const DEFAULT_NATIVE_UA =
  'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36';
export const IPHONE_SAFARI_UA =
  'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15';
export const DESKTOP_NATIVE_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

/**
 * Checks whether the host URL is safe to fetch (HTTPS/HTTP public network, no private/local SSRF targets).
 */
export function isSafeRemoteHttpUrl(rawUrl: string): boolean {
  if (!rawUrl || typeof rawUrl !== 'string') return false;
  try {
    const u = new URL(rawUrl.trim());
    if (u.protocol !== 'https:' && u.protocol !== 'http:') return false;
    const host = u.hostname.toLowerCase();
    if (
      !host ||
      host === 'localhost' ||
      host.endsWith('.local') ||
      host === '127.0.0.1' ||
      host === '0.0.0.0' ||
      host === '::1' ||
      host.startsWith('10.') ||
      host.startsWith('192.168.') ||
      host.startsWith('169.254.') ||
      /^172\.(1[6-9]|2\d|3[01])\./.test(host)
    ) {
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

export function normalizeSourceUrlKey(rawUrl?: string): string {
  if (!rawUrl) return '';
  try {
    const u = new URL(rawUrl.trim());
    const host = u.hostname
      .toLowerCase()
      .replace(/^www\./, '')
      .replace(/^m\./, '')
      .replace(/zaobao\.com\.sg$/, 'zaobao.com');
    const path = u.pathname.replace(/\/+$/, '') || '/';
    return `${host}${path}`;
  } catch {
    return rawUrl.trim().split('#')[0].split('?')[0].replace(/^https?:\/\//i, '').toLowerCase();
  }
}

export function normalizeTitleKey(rawTitle?: string): string {
  if (!rawTitle) return '';
  return rawTitle
    .replace(/^(?:早报社论|社论|【?瞭望评】?|一财社论|编者按|浙江宣传|卷首语|专栏|新华网评)[:：\s]*/i, '')
    .replace(/[\s\-—:：·,，.。!！?？“”"‘’'《》()（）[\]【】、/]+/g, '')
    .trim()
    .toLowerCase();
}

export function appendCacheBust(url: string, ts: number): string {
  if (!url) return url;
  const sep = url.includes('?') ? '&' : '?';
  return `${url}${sep}_t=${ts}`;
}

export function upgradeToHttpsIfKnownDomain(url: string): string {
  if (!url.startsWith('http://')) return url;
  if (
    /^http:\/\/([^/]+\.)?(qstheory\.cn|zjol\.com\.cn|lifeweek\.com\.cn|news\.cn|xinhuanet\.com|yicai\.com|zaobao\.com(\.sg)?)/i.test(
      url
    ) &&
    !/^http:\/\/qc\.wa\.news\.cn/i.test(url)
  ) {
    return `https://${url.slice(7)}`;
  }
  return url;
}

export function isNativeCapacitorRuntime(): boolean {
  if (typeof window === 'undefined') return false;
  const capWin = window as unknown as CapacitorHttpWindowLike;
  return Boolean(
    capWin.Capacitor?.isNativePlatform?.() &&
      typeof capWin.Capacitor?.Plugins?.CapacitorHttp?.request === 'function'
  );
}

function base64ToUint8Array(base64: string): Uint8Array | null {
  try {
    const cleaned = base64.replace(/\s+/g, '');
    const binStr = atob(cleaned);
    const len = binStr.length;
    const bytes = new Uint8Array(len);
    for (let i = 0; i < len; i += 1) {
      bytes[i] = binStr.charCodeAt(i);
    }
    return bytes;
  } catch {
    return null;
  }
}

function readHeaderCaseInsensitive(
  headers: Record<string, string> | undefined,
  targetKey: string
): string {
  if (!headers) return '';
  const lower = targetKey.toLowerCase();
  for (const [k, v] of Object.entries(headers)) {
    if (k.toLowerCase() === lower) return String(v || '');
  }
  return '';
}

function decodeBytesAutoCharset(bytes: Uint8Array, contentTypeHeader = ''): string {
  const sampleLen = Math.min(bytes.length, 2400);
  let headAscii = '';
  for (let i = 0; i < sampleLen; i += 1) {
    const b = bytes[i];
    headAscii += b >= 32 && b < 127 ? String.fromCharCode(b) : ' ';
  }
  const charsetMatch = `${contentTypeHeader} ${headAscii}`.match(
    /charset=["']?\s*([a-z0-9_-]+)/i
  );
  const declared = charsetMatch?.[1]?.toLowerCase() || '';
  const wantsGb = declared === 'gbk' || declared === 'gb2312' || declared === 'gb18030';

  const decodeWith = (enc: string): string => {
    try {
      return new TextDecoder(enc, { fatal: false }).decode(bytes);
    } catch {
      return new TextDecoder('utf-8').decode(bytes);
    }
  };

  if (wantsGb) {
    return decodeWith('gb18030');
  }

  const utf8Text = decodeWith('utf-8');
  const replacementCount = (utf8Text.slice(0, 4000).match(/\uFFFD/g) || []).length;
  if (replacementCount >= 4) {
    const gbText = decodeWith('gb18030');
    const gbReplacements = (gbText.slice(0, 4000).match(/\uFFFD/g) || []).length;
    if (gbReplacements < replacementCount) {
      return gbText;
    }
  }
  return utf8Text;
}

/**
 * Executes a native GET request via `CapacitorHttp.request` inside Android APK
 * (supporting custom User-Agent, Referer, Origin, ArrayBuffer decoding, and strict timeout),
 * with browser `fetchWithTimeout` fallback when running outside native Capacitor.
 */
export async function nativeFetchText(
  rawUrl: string,
  options: NativeFetchOptions = {}
): Promise<string> {
  const targetUrl = upgradeToHttpsIfKnownDomain(rawUrl.trim());
  if (!isSafeRemoteHttpUrl(targetUrl)) {
    throw new Error(`Unsafe or invalid URL blocked: ${rawUrl}`);
  }

  const timeoutMs = options.timeoutMs ?? 12000;
  const userAgent = options.userAgent || DESKTOP_NATIVE_UA;
  const accept =
    options.accept ||
    'text/html,application/xhtml+xml,application/xml;q=0.9,application/json,*/*;q=0.8';

  const capWin =
    typeof window !== 'undefined' ? (window as unknown as CapacitorHttpWindowLike) : null;
  const capHttpRequest = capWin?.Capacitor?.Plugins?.CapacitorHttp?.request;
  const useNative = Boolean(capWin?.Capacitor?.isNativePlatform?.() && capHttpRequest);

  if (useNative && capHttpRequest) {
    const headers: Record<string, string> = {
      'User-Agent': userAgent,
      Accept: accept,
      'Accept-Language': 'zh-CN,zh;q=0.9,en;q=0.8',
      'Cache-Control': 'no-cache',
      ...(options.referer ? { Referer: options.referer } : {}),
      ...(options.origin ? { Origin: options.origin } : {}),
      ...(options.headers || {}),
    };

    const res = await Promise.race([
      capHttpRequest({
        method: 'GET',
        url: targetUrl,
        headers,
        responseType: 'arraybuffer',
        connectTimeout: timeoutMs,
        readTimeout: timeoutMs,
      }),
      new Promise<never>((_, reject) => {
        globalThis.setTimeout(() => {
          reject(new Error(`CapacitorHttp timeout (${timeoutMs}ms): ${targetUrl}`));
        }, timeoutMs + 500);
      }),
    ]);

    const status = typeof res.status === 'number' ? res.status : 0;
    if (status === 0 || status >= 400) {
      throw new Error(`Native HTTP ${status}: ${targetUrl}`);
    }

    const ct = readHeaderCaseInsensitive(res.headers, 'content-type');
    const data = res.data;

    if (data instanceof ArrayBuffer) {
      return decodeBytesAutoCharset(new Uint8Array(data), ct);
    }
    if (ArrayBuffer.isView(data)) {
      return decodeBytesAutoCharset(
        new Uint8Array(data.buffer, data.byteOffset, data.byteLength),
        ct
      );
    }
    if (typeof data === 'string') {
      const trimmed = data.trimStart();
      if (trimmed.startsWith('<') || trimmed.startsWith('{') || trimmed.startsWith('[')) {
        return data;
      }
      const bytes = base64ToUint8Array(data);
      if (bytes && bytes.length > 0) {
        return decodeBytesAutoCharset(bytes, ct);
      }
      return data;
    }
    if (data !== null && typeof data === 'object') {
      return JSON.stringify(data);
    }
    return '';
  }

  const response = await fetchWithTimeout(
    targetUrl,
    {
      cache: 'no-store',
      headers: {
        Accept: accept,
      },
    },
    timeoutMs
  );
  if (!response.ok) {
    throw new Error(`HTTP ${response.status}: ${targetUrl}`);
  }
  const buf = await response.arrayBuffer();
  return decodeBytesAutoCharset(
    new Uint8Array(buf),
    response.headers.get('content-type') || ''
  );
}

export async function mapWithConcurrency<T, R>(
  items: T[],
  limit: number,
  worker: (item: T) => Promise<R>
): Promise<R[]> {
  const results: R[] = [];
  let index = 0;
  const runners = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (index < items.length) {
      const i = index++;
      results[i] = await worker(items[i]);
    }
  });
  await Promise.all(runners);
  return results;
}
