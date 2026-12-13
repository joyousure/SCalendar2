import { kvCacheGet, kvCacheSet } from './offlineDb';

const ASSET_CACHE_PREFIX = 'asset_json_v1:';
const MAX_MEMORY_ENTRIES = 64;

const memoryCache = new Map<string, unknown>();
const inFlightRequests = new Map<string, Promise<unknown>>();

export interface LoadAssetOptions {
  /** Whether to persist and read from IndexedDB kv_cache (default: true). */
  useIndexedDb?: boolean;
  /** Whether to retain parsed JSON in bounded in-memory LRU cache (default: true). */
  useMemoryCache?: boolean;
  /** Bypass caches and force reload from local bundle/server. */
  forceReload?: boolean;
}

/**
 * Resolves asset paths relative to the current bundle base (`./data/...`, `./k12-data/...`)
 * so both Web root (`/`) and Capacitor Android/iOS WebView relative paths resolve safely.
 */
export function resolveRelativeAssetUrl(assetPath: string): string {
  const clean = assetPath.replace(/\\/g, '/').replace(/^\/+/, '').replace(/^\.\//, '');
  const base =
    typeof import.meta !== 'undefined' && import.meta.env?.BASE_URL
      ? import.meta.env.BASE_URL
      : './';

  if (base === './' || base === '') {
    return `./${clean}`;
  }
  const normalizedBase = base.endsWith('/') ? base : `${base}/`;
  return `${normalizedBase}${clean}`;
}

function setBoundedMemoryCache(key: string, value: unknown): void {
  if (memoryCache.has(key)) {
    memoryCache.delete(key);
  } else if (memoryCache.size >= MAX_MEMORY_ENTRIES) {
    const oldestKey = memoryCache.keys().next().value;
    if (oldestKey !== undefined) {
      memoryCache.delete(oldestKey);
    }
  }
  memoryCache.set(key, value);
}

/**
 * Reads a bundled local JSON asset using XMLHttpRequest first (which bypasses CapacitorHttp
 * interception and handles WebView status===0 cleanly) and falls back to fetch().
 */
async function readLocalJsonText(url: string): Promise<string> {
  if (typeof XMLHttpRequest !== 'undefined') {
    try {
      return await new Promise<string>((resolve, reject) => {
        const xhr = new XMLHttpRequest();
        xhr.open('GET', url, true);
        xhr.onreadystatechange = () => {
          if (xhr.readyState !== 4) return;
          const ok =
            xhr.status === 200 ||
            (xhr.status === 0 && typeof xhr.responseText === 'string' && xhr.responseText.length > 0);
          if (ok && typeof xhr.responseText === 'string' && xhr.responseText.length > 0) {
            resolve(xhr.responseText);
          } else {
            reject(new Error(`Asset HTTP ${xhr.status}: ${url}`));
          }
        };
        xhr.onerror = () => reject(new Error(`Asset read error: ${url}`));
        xhr.send();
      });
    } catch {
      // Fallback to fetch below
    }
  }

  const res = await fetch(url);
  if (!res.ok) {
    throw new Error(`Failed to fetch local asset (${res.status}): ${url}`);
  }
  return res.text();
}

/**
 * Concurrency-safe JSON asset loader with in-flight Promise deduplication + IndexedDB caching.
 * Multiple concurrent callers requesting the same path share one single fetch/parse Promise.
 */
export function loadJsonAsset<T>(
  assetPath: string,
  options: LoadAssetOptions = {}
): Promise<T> {
  const {
    useIndexedDb = true,
    useMemoryCache = true,
    forceReload = false,
  } = options;

  const url = resolveRelativeAssetUrl(assetPath);
  const cacheKey = url.replace(/^\.\//, '');

  if (!forceReload && useMemoryCache && memoryCache.has(cacheKey)) {
    return Promise.resolve(memoryCache.get(cacheKey) as T);
  }

  const existingFlight = inFlightRequests.get(cacheKey);
  if (existingFlight) {
    return existingFlight as Promise<T>;
  }

  const flight = (async () => {
    if (!forceReload && useIndexedDb) {
      try {
        const idbCached = await kvCacheGet<T>(`${ASSET_CACHE_PREFIX}${cacheKey}`);
        if (idbCached !== null && idbCached !== undefined) {
          if (useMemoryCache) {
            setBoundedMemoryCache(cacheKey, idbCached);
          }
          return idbCached;
        }
      } catch {
        // IndexedDB unavailable or private mode -> proceed to network/bundle read
      }
    }

    const rawText = await readLocalJsonText(url);
    const parsed = JSON.parse(rawText) as T;

    if (useMemoryCache) {
      setBoundedMemoryCache(cacheKey, parsed);
    }
    if (useIndexedDb) {
      void kvCacheSet(`${ASSET_CACHE_PREFIX}${cacheKey}`, parsed);
    }

    return parsed;
  })();

  inFlightRequests.set(cacheKey, flight as Promise<unknown>);

  return flight.finally(() => {
    if (inFlightRequests.get(cacheKey) === flight) {
      inFlightRequests.delete(cacheKey);
    }
  });
}

export function normalizeK12AssetPath(relPath: string): string {
  const clean = relPath
    .replace(/\\/g, '/')
    .replace(/^\.?\//, '')
    .replace(/^k12-data\//, '');
  return `k12-data/${clean}`;
}

export function loadK12JsonAsset<T>(
  relPath: string,
  options: LoadAssetOptions = {}
): Promise<T> {
  return loadJsonAsset<T>(normalizeK12AssetPath(relPath), options);
}

export function clearAssetMemoryCache(assetPath?: string): void {
  if (!assetPath) {
    memoryCache.clear();
    return;
  }
  const cacheKey = resolveRelativeAssetUrl(assetPath).replace(/^\.\//, '');
  memoryCache.delete(cacheKey);
}
