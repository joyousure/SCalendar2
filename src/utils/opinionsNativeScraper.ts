export type {
  NativeFetchOptions,
  NativeScrapeChannelStatus,
  NativeScrapeAllResult,
  ScrapeAllOpinionsOptions,
} from '../services/opinions/types';

export {
  DEFAULT_NATIVE_UA,
  IPHONE_SAFARI_UA,
  DESKTOP_NATIVE_UA,
  isSafeRemoteHttpUrl,
  normalizeSourceUrlKey,
  normalizeTitleKey,
  isNativeCapacitorRuntime,
  nativeFetchText,
} from '../services/opinions/http';

export {
  parseDateToYmd,
  isYear2026OrLater,
  isYear2025OrLater,
} from '../services/opinions/interceptor';

export {
  paragraphsToSafeCleanHtml,
  extractDenoisedParagraphs,
} from '../services/opinions/parser';

export {
  NATIVE_SCRAPE_SOURCES,
  scrapeLifeweekJinaFallback,
  scrapeAllOpinionsConcurrent,
  fetchOpinionDetailNative,
} from '../services/opinions/scraper';
