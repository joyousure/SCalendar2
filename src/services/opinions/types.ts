import type { OpinionArticle, OpinionSourceId } from '../../data/opinionsArchivePack';

export type { OpinionArticle, OpinionSourceId };

export interface NativeFetchOptions {
  userAgent?: string;
  referer?: string;
  origin?: string;
  accept?: string;
  headers?: Record<string, string>;
  timeoutMs?: number;
}

export interface CapacitorHttpResponseLike {
  status?: number;
  data?: unknown;
  headers?: Record<string, string>;
  url?: string;
}

export interface CapacitorHttpWindowLike {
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

export interface DiscoveredLink {
  url: string;
  title: string;
  publishedAt?: string;
  author?: string;
  summaryHint?: string;
}

export interface QiushiScrapeResult {
  articles: OpinionArticle[];
  scannedCatalogKeys: string[];
  didResetCatalogs: boolean;
}

export interface LifeweekApiCandidate {
  id: string;
  url: string;
  title?: string;
  tagName?: string;
  author?: string;
  summary?: string;
  publishedAt?: string;
  priority?: number;
}

export interface YicaiRowCandidate {
  id: string;
  title: string;
  notes?: string;
  author?: string;
  channelName?: string;
  publishedAt?: string;
  url: string;
  fromCommentChannelPage?: boolean;
  fromCid102?: boolean;
}

export interface NativeScrapeChannelStatus {
  sourceId: OpinionSourceId;
  sourceName: string;
  ok: boolean;
  fetchedCount: number;
  latencyMs: number;
}

export interface NativeScrapeAllResult {
  articles: OpinionArticle[];
  channelStatuses: NativeScrapeChannelStatus[];
  qiushiCatalogMeta?: {
    scannedCatalogKeys: string[];
    didResetCatalogs: boolean;
  };
}

export interface ScrapeAllOpinionsOptions {
  page?: number;
  sourcePages?: Partial<Record<OpinionSourceId, number>>;
  zjxcPage?: number;
  yicaiPage?: number;
  scannedQiushiCatalogs?: string[];
  knownUrlKeys?: Set<string>;
  timestamp?: number;
  includeLifeweekJinaFallback?: boolean;
}
