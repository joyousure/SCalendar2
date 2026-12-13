import React, { useState, useEffect, useMemo, useRef, useCallback } from 'react';
import {
  Newspaper,
  RefreshCw,
  Search,
  Bookmark,
  Copy,
  Check,
  ExternalLink,
  ChevronLeft,
  ChevronRight,
  HardDrive,
  PanelLeftClose,
  PanelLeftOpen,
  Maximize2,
  Minimize2,
  SlidersHorizontal,
  Download,
  Upload,
  Trash2,
  ArrowUp,
  X,
  Volume2,
  Square,
} from 'lucide-react';
import {
  OpinionArticle,
  OpinionSourceId,
  OPINION_SOURCES,
  OPINION_SOURCE_MAP,
  OFFLINE_ARCHIVED_OPINIONS,
  OpinionsLiveCachePack,
} from '../data/opinionsArchivePack';
import {
  syncAndLoadOpinionsArchiveIdb,
  loadOpinionsLiveCacheIdb,
  loadOpinionsFullTextsMapIdb,
  harvestLiveOpinionsIdb,
  fetchAndCacheOpinionDetailIdb,
  cleanHtmlToParagraphs,
  loadOpinionsUserStateIdb,
  saveOpinionsUserStateIdb,
  clearOpinionsCacheIdb,
  exportOpinionsBackupBlob,
  importOpinionsBackup,
  getOfflineStorageReport,
  OfflineStorageReport,
  OpinionFullTextEntry,
} from '../utils/offlineDb';
import { saveFileToDevice, pickFileFromDevice } from '../utils/fileTransfer';
import { CircleBackButton } from './IosNavChrome';

interface OpinionsHubPanelProps {
  closeButton: React.ReactNode;
  onToast: (msg: string) => void;
  requestedArticleId?: { id: string; seq: number } | null;
  onMobileReaderOpenChange?: (isOpen: boolean) => void;
}

type TierFilter = 'all' | 'offline_archive' | 'live_cache' | 'bookmarks';
type YearFilter = 'all' | '2026' | '2025';
type ReaderFontSize = 16 | 18 | 20 | 22;
type ReaderMeasure = 'standard' | 'wide';
type ReaderPaperTone = 'default' | 'sepia' | 'sage';
type ReaderFontStyle = 'sans' | 'serif';

interface ReaderPrefs {
  fontSize: ReaderFontSize;
  measure: ReaderMeasure;
  paperTone: ReaderPaperTone;
  fontStyle: ReaderFontStyle;
  indentParagraphs: boolean;
}

const READER_PREFS_KEY = 'opinions_reader_prefs_v2';

const SOURCE_ACCENT_CLASS: Record<OpinionSourceId, string> = {
  qiushi: 'text-[#991B1B] dark:text-[#FCA5A5]',
  zjxc: 'text-[#1E40AF] dark:text-[#93C5FD]',
  zaobao: 'text-[#0E7490] dark:text-[#67E8F9]',
  lifeweek: 'text-[#9A3412] dark:text-[#FDBA74]',
  liaowang: 'text-[#0F766E] dark:text-[#5EEAD4]',
  yicai: 'text-[#1D4ED8] dark:text-[#93C5FD]',
};

const SOURCE_SHORT_LABEL: Record<OpinionSourceId, string> = {
  qiushi: '求是',
  zjxc: '浙江宣传',
  zaobao: '联合早报',
  lifeweek: '三联生活周刊',
  liaowang: '瞭望',
  yicai: '第一财经',
};

function loadReaderPrefs(): ReaderPrefs {
  try {
    const raw = localStorage.getItem(READER_PREFS_KEY);
    if (raw) {
      const p = JSON.parse(raw) as Partial<ReaderPrefs>;
      return {
        fontSize:
          p.fontSize === 16 || p.fontSize === 18 || p.fontSize === 20 || p.fontSize === 22
            ? p.fontSize
            : 18,
        measure: p.measure === 'wide' ? 'wide' : 'standard',
        paperTone: p.paperTone === 'sepia' || p.paperTone === 'sage' ? p.paperTone : 'default',
        fontStyle: p.fontStyle === 'serif' ? 'serif' : 'sans',
        indentParagraphs: Boolean(p.indentParagraphs),
      };
    }
  } catch {}
  return {
    fontSize: 18,
    measure: 'standard',
    paperTone: 'default',
    fontStyle: 'sans',
    indentParagraphs: false,
  };
}

function formatBytesCompact(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 KB';
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function isSafeArticleUrl(raw?: string): boolean {
  if (!raw) return false;
  try {
    const u = new URL(raw);
    return u.protocol === 'https:' || u.protocol === 'http:';
  } catch {
    return false;
  }
}

function detectSplitLayout(): boolean {
  if (typeof window === 'undefined') return false;
  return window.innerWidth >= 768 || (window.innerWidth > window.innerHeight && window.innerWidth >= 560);
}

function splitTextToTtsChunks(text: string, maxLen = 300): string[] {
  const cleaned = text.replace(/\s+/g, ' ').trim();
  if (!cleaned) return [];
  const sentences = cleaned
    .split(/(?<=[。！？；.!?\n])/)
    .map((s) => s.trim())
    .filter(Boolean);
  const chunks: string[] = [];
  let buf = '';
  for (const s of sentences) {
    if (s.length > maxLen) {
      if (buf) {
        chunks.push(buf);
        buf = '';
      }
      for (let i = 0; i < s.length; i += maxLen) {
        chunks.push(s.slice(i, i + maxLen));
      }
      continue;
    }
    if ((buf + s).length > maxLen && buf) {
      chunks.push(buf);
      buf = s;
    } else {
      buf = buf ? `${buf} ${s}` : s;
    }
  }
  if (buf) chunks.push(buf);
  return chunks;
}

const ZAOBAO_DISPLAY_TAIL_STOP_RE =
  /^(?:延伸阅读|相关阅读|相关新闻|热门|早报俱乐部|订阅热线|新报业媒体|MDDI\s*\(P\)|提醒：新加坡网络业者|在中国的用户请游览)[:：]?/i;
const ZAOBAO_DISPLAY_TRAILING_TAG_RE =
  /^(?:社论|早报社论|言论|标签[:：]?\s*社论|栏目[:：]?\s*社论|关键词[:：]?\s*社论)$/i;

function renderCleanHtmlNodes(
  cleanHtml: string,
  indentParagraphs: boolean,
  onRegisterHeadingId?: (headingText: string) => string,
  sourceId?: OpinionSourceId
): React.ReactNode[] | null {
  if (!cleanHtml || typeof DOMParser === 'undefined') return null;
  try {
    const doc = new DOMParser().parseFromString(cleanHtml, 'text/html');
    let hitZaobaoTailStop = false;
    const convertChildren = (parent: ParentNode, keyPrefix: string): React.ReactNode[] => {
      const out: React.ReactNode[] = [];
      const childList = Array.from(parent.childNodes);
      for (let idx = 0; idx < childList.length; idx += 1) {
        if (hitZaobaoTailStop) break;
        const node = childList[idx];
        const key = `${keyPrefix}-${idx}`;
        if (node.nodeType === Node.TEXT_NODE) {
          const txt = node.textContent;
          if (txt) out.push(txt);
          continue;
        }
        if (node.nodeType !== Node.ELEMENT_NODE) continue;
        const el = node as Element;
        const tag = el.tagName.toLowerCase();
        const rawText = (el.textContent || '').replace(/\s+/g, ' ').trim();

        if (sourceId === 'zaobao' && tag === 'p') {
          if (ZAOBAO_DISPLAY_TAIL_STOP_RE.test(rawText)) {
            hitZaobaoTailStop = true;
            break;
          }
          if (ZAOBAO_DISPLAY_TRAILING_TAG_RE.test(rawText)) {
            continue;
          }
          const anchors = el.querySelectorAll('a');
          const firstAnchor = el.querySelector('a');
          if (anchors.length === 1 && firstAnchor && rawText.length > 0) {
            const aLen = (firstAnchor.textContent || '').replace(/\s+/g, '').length;
            const pLen = rawText.replace(/\s+/g, '').length;
            if (pLen > 0 && aLen / pLen >= 0.8) {
              hitZaobaoTailStop = true;
              break;
            }
          }
        }

        const children = convertChildren(el, key);

        if (tag === 'p') {
          if (children.length === 0 && !rawText) continue;
          out.push(
            <p key={key} className={indentParagraphs ? 'indent-[2em]' : undefined}>
              {children}
            </p>
          );
        } else if (tag === 'h2') {
          const text = (el.textContent || '').trim();
          const anchorId = text && onRegisterHeadingId ? onRegisterHeadingId(text) : undefined;
          out.push(
            <h2
              key={key}
              id={anchorId}
              className="text-[1.12em] sm:text-[1.18em] font-serif font-bold text-stone-950 dark:text-stone-50 pt-5 pb-1 leading-snug scroll-mt-4"
            >
              {children}
            </h2>
          );
        } else if (tag === 'h3') {
          out.push(
            <h3
              key={key}
              className="text-[1.03em] font-serif font-bold text-stone-900 dark:text-stone-100 pt-3.5 pb-0.5 leading-snug"
            >
              {children}
            </h3>
          );
        } else if (tag === 'blockquote') {
          out.push(
            <blockquote
              key={key}
              className="my-4 py-3 px-4 border-y border-stone-300/65 dark:border-white/12 text-stone-700 dark:text-stone-300 italic bg-black/[0.02] dark:bg-white/[0.03] space-y-2"
            >
              {children}
            </blockquote>
          );
        } else if (tag === 'ul') {
          out.push(
            <ul key={key} className="list-disc pl-6 space-y-1.5">
              {children}
            </ul>
          );
        } else if (tag === 'ol') {
          out.push(
            <ol key={key} className="list-decimal pl-6 space-y-1.5">
              {children}
            </ol>
          );
        } else if (tag === 'li') {
          out.push(<li key={key}>{children}</li>);
        } else if (tag === 'strong' || tag === 'b') {
          out.push(
            <strong key={key} className="font-semibold text-stone-950 dark:text-stone-50">
              {children}
            </strong>
          );
        } else if (tag === 'em' || tag === 'i') {
          out.push(
            <em key={key} className="italic">
              {children}
            </em>
          );
        } else if (tag === 'br') {
          out.push(<br key={key} />);
        } else if (tag === 'img') {
          const src = el.getAttribute('src') || '';
          if (isSafeArticleUrl(src)) {
            const alt = el.getAttribute('alt') || '';
            out.push(
              <figure key={key} className="my-5 space-y-1.5">
                <img
                  src={src}
                  alt={alt}
                  loading="lazy"
                  referrerPolicy="no-referrer"
                  className="max-w-full h-auto rounded-lg border border-stone-200/70 dark:border-white/10"
                />
                {alt && (
                  <figcaption className="text-xs font-serif text-stone-500 dark:text-stone-400 italic">
                    {alt}
                  </figcaption>
                )}
              </figure>
            );
          }
        } else if (children.length > 0) {
          out.push(<React.Fragment key={key}>{children}</React.Fragment>);
        }
      }
      return out;
    };
    const nodes = convertChildren(doc.body, 'ch');
    return nodes.length > 0 ? nodes : null;
  } catch {
    return null;
  }
}

export const OpinionsHubPanel: React.FC<OpinionsHubPanelProps> = ({
  closeButton,
  onToast,
  requestedArticleId = null,
  onMobileReaderOpenChange,
}) => {
  const [archivedArticles, setArchivedArticles] = useState<OpinionArticle[]>(OFFLINE_ARCHIVED_OPINIONS);
  const [livePack, setLivePack] = useState<OpinionsLiveCachePack | null>(null);
  const [fullTextsMap, setFullTextsMap] = useState<Record<string, OpinionFullTextEntry>>({});
  const [storageReport, setStorageReport] = useState<OfflineStorageReport | null>(null);

  const [selectedSource, setSelectedSource] = useState<'all' | OpinionSourceId>('all');
  const [tierFilter, setTierFilter] = useState<TierFilter>('all');
  const [yearFilter, setYearFilter] = useState<YearFilter>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedArticleId, setSelectedArticleId] = useState<string>(
    OFFLINE_ARCHIVED_OPINIONS[0]?.id || ''
  );
  const [mobilePane, setMobilePane] = useState<'list' | 'reader'>('list');
  const [isSplitLayout, setIsSplitLayout] = useState<boolean>(() => detectSplitLayout());

  // Editorial workspace & reader controls
  const [isCatalogCollapsed, setIsCatalogCollapsed] = useState(false);
  const [isZenReading, setIsZenReading] = useState(false);
  const [showTypographyPopover, setShowTypographyPopover] = useState(false);
  const [readerPrefs, setReaderPrefs] = useState<ReaderPrefs>(() => loadReaderPrefs());
  const [readProgressPct, setReadProgressPct] = useState(0);
  const [showBackToTop, setShowBackToTop] = useState(false);
  const [isSpeaking, setIsSpeaking] = useState(false);

  const [bookmarkedIds, setBookmarkedIds] = useState<string[]>([]);
  const [readIds, setReadIds] = useState<string[]>([]);
  const [isSyncingLive, setIsSyncingLive] = useState(false);
  const [loadingArticleId, setLoadingArticleId] = useState<string | null>(null);
  const [latestAddedIds, setLatestAddedIds] = useState<string[]>([]);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [showChannelBoard, setShowChannelBoard] = useState(false);
  const [confirmClearCache, setConfirmClearCache] = useState(false);
  const [isBackupBusy, setIsBackupBusy] = useState(false);

  const hydratedRef = useRef(false);
  const readerScrollRef = useRef<HTMLDivElement | null>(null);
  const handledRequestedArticleSeqRef = useRef<number>(-1);
  const syncSeqRef = useRef(0);
  const detailSeqRef = useRef(0);
  const ttsSessionRef = useRef(0);
  const isComposingRef = useRef(false);
  const swipeStartRef = useRef<{ x: number; y: number } | null>(null);

  const stopTts = useCallback(() => {
    ttsSessionRef.current += 1;
    setIsSpeaking(false);
    try {
      if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
        window.speechSynthesis.cancel();
      }
    } catch {}
  }, []);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const onResize = () => setIsSplitLayout(detectSplitLayout());
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  useEffect(() => {
    if (typeof document === 'undefined') return;
    const onVisibilityChange = () => {
      if (document.visibilityState === 'hidden') {
        stopTts();
      }
    };
    document.addEventListener('visibilitychange', onVisibilityChange);
    return () => {
      document.removeEventListener('visibilitychange', onVisibilityChange);
      stopTts();
    };
  }, [stopTts]);

  // Persist reading typography preferences
  useEffect(() => {
    try {
      localStorage.setItem(READER_PREFS_KEY, JSON.stringify(readerPrefs));
    } catch {}
  }, [readerPrefs]);

  // Hydrate archived corpus, live cache, fulltexts & user state from IndexedDB
  useEffect(() => {
    let active = true;
    const mySyncSeq = ++syncSeqRef.current;
    (async () => {
      const [arch, live, ftMap, userState, report] = await Promise.all([
        syncAndLoadOpinionsArchiveIdb(),
        loadOpinionsLiveCacheIdb(),
        loadOpinionsFullTextsMapIdb(),
        loadOpinionsUserStateIdb(),
        getOfflineStorageReport(),
      ]);
      if (!active || syncSeqRef.current !== mySyncSeq) return;
      if (arch?.articles) setArchivedArticles(arch.articles);
      if (live) setLivePack(live);
      if (ftMap) setFullTextsMap(ftMap);
      if (report) setStorageReport(report);
      if (userState) {
        setBookmarkedIds(userState.bookmarkedIds || []);
        setReadIds(userState.readIds || []);
        setSelectedSource(
          userState.selectedSource &&
            (userState.selectedSource === 'all' || OPINION_SOURCE_MAP[userState.selectedSource])
            ? userState.selectedSource
            : 'all'
        );
        setTierFilter(userState.tierFilter || 'all');
        setYearFilter(userState.yearFilter || 'all');
        if (userState.selectedArticleId) {
          setSelectedArticleId(userState.selectedArticleId);
        }
      }
      hydratedRef.current = true;

      // Silent 3-tier sync (./data/opinions.json -> kv_cache -> mirror fallback)
      const res = await harvestLiveOpinionsIdb(false);
      if (!active || syncSeqRef.current !== mySyncSeq) return;
      if (res.archivePack?.articles) setArchivedArticles(res.archivePack.articles);
      if (res.livePack) setLivePack(res.livePack);
      const [updatedFtMap, updatedReport] = await Promise.all([
        loadOpinionsFullTextsMapIdb(),
        getOfflineStorageReport(),
      ]);
      if (!active || syncSeqRef.current !== mySyncSeq) return;
      if (updatedFtMap) setFullTextsMap(updatedFtMap);
      if (updatedReport) setStorageReport(updatedReport);
    })();
    return () => {
      active = false;
    };
  }, []);

  // Persist user reading state & bookmarks cleanly in IndexedDB
  useEffect(() => {
    if (!hydratedRef.current) return;
    const timer = window.setTimeout(() => {
      void saveOpinionsUserStateIdb({
        bookmarkedIds,
        readIds,
        selectedSource,
        tierFilter,
        yearFilter,
        selectedArticleId: selectedArticleId || null,
      });
    }, 240);
    return () => window.clearTimeout(timer);
  }, [bookmarkedIds, readIds, selectedSource, tierFilter, yearFilter, selectedArticleId]);

  const allArticles = useMemo(() => {
    const map = new Map<string, OpinionArticle>();
    archivedArticles.forEach((a) => map.set(a.id, { ...a, tier: 'offline_archive' }));
    (livePack?.articles || []).forEach((a) => {
      const prev = map.get(a.id);
      map.set(a.id, {
        ...prev,
        ...a,
        paragraphs:
          a.paragraphs && a.paragraphs.length > 0
            ? a.paragraphs
            : prev?.paragraphs || [],
      });
    });
    // Merge any cached full-texts (and cleanHtml) from IndexedDB
    Array.from(map.values()).forEach((art) => {
      const cachedFt = fullTextsMap[art.id];
      if (cachedFt) {
        const nextParagraphs =
          cachedFt.paragraphs.length > art.paragraphs.length
            ? cachedFt.paragraphs
            : art.paragraphs;
        const nextCleanHtml = cachedFt.cleanHtml || art.cleanHtml;
        if (nextParagraphs !== art.paragraphs || nextCleanHtml !== art.cleanHtml) {
          map.set(art.id, {
            ...art,
            paragraphs: nextParagraphs,
            ...(nextCleanHtml ? { cleanHtml: nextCleanHtml } : {}),
          });
        }
      }
    });
    const newIdSet = new Set(latestAddedIds);
    return Array.from(map.values()).sort((a, b) => {
      const aNew = newIdSet.has(a.id) ? 1 : 0;
      const bNew = newIdSet.has(b.id) ? 1 : 0;
      if (aNew !== bNew) return bNew - aNew;
      const dateCmp = b.publishedAt.localeCompare(a.publishedAt);
      if (dateCmp !== 0) return dateCmp;
      return (b.cachedAt || 0) - (a.cachedAt || 0);
    });
  }, [archivedArticles, livePack, fullTextsMap, latestAddedIds]);

  const counts = useMemo(() => {
    let archived = 0;
    let live = 0;
    const bySource: Record<OpinionSourceId, number> = {
      qiushi: 0,
      zjxc: 0,
      zaobao: 0,
      lifeweek: 0,
      liaowang: 0,
      yicai: 0,
    };
    allArticles.forEach((a) => {
      if (a.tier === 'offline_archive') archived += 1;
      else live += 1;
      if (bySource[a.sourceId] !== undefined) bySource[a.sourceId] += 1;
    });
    return {
      total: allArticles.length,
      archived,
      live,
      bookmarks: bookmarkedIds.length,
      bySource,
    };
  }, [allArticles, bookmarkedIds.length]);

  const filteredArticles = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return allArticles.filter((art) => {
      if (selectedSource !== 'all' && art.sourceId !== selectedSource) return false;
      if (tierFilter === 'offline_archive' && art.tier !== 'offline_archive') return false;
      if (tierFilter === 'live_cache' && art.tier !== 'live_cache') return false;
      if (tierFilter === 'bookmarks' && !bookmarkedIds.includes(art.id)) return false;
      if (yearFilter !== 'all' && !art.publishedAt.startsWith(yearFilter)) return false;
      if (q) {
        const plainHtml = art.cleanHtml ? art.cleanHtml.replace(/<[^>]+>/g, ' ') : '';
        const hay = `${art.title} ${art.sourceName} ${art.column} ${art.summary} ${art.paragraphs.join(' ')} ${plainHtml}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [allArticles, selectedSource, tierFilter, yearFilter, searchQuery, bookmarkedIds]);

  const activeArticleIndex = useMemo(
    () => filteredArticles.findIndex((a) => a.id === selectedArticleId),
    [filteredArticles, selectedArticleId]
  );

  const activeArticle = useMemo(() => {
    return (
      (activeArticleIndex >= 0 ? filteredArticles[activeArticleIndex] : null) ||
      allArticles.find((a) => a.id === selectedArticleId) ||
      filteredArticles[0] ||
      null
    );
  }, [filteredArticles, activeArticleIndex, allArticles, selectedArticleId]);

  const hydrateArticleFullText = useCallback(
    async (art: OpinionArticle, forceRefresh = false) => {
      if (!art.sourceUrl) return;
      const alreadyRich =
        !forceRefresh &&
        ((fullTextsMap[art.id]?.paragraphs?.length ?? 0) >= 3 ||
          (Boolean(art.cleanHtml) && art.paragraphs.length >= 3));
      if (alreadyRich) return;

      const myDetailSeq = ++detailSeqRef.current;
      setLoadingArticleId(art.id);
      try {
        const res = await fetchAndCacheOpinionDetailIdb(art, forceRefresh);
        if (detailSeqRef.current !== myDetailSeq) return;
        if (res.ok && res.fullTextMap) {
          setFullTextsMap(res.fullTextMap);
          if (res.updatedArticle) {
            setLivePack((prev) => {
              if (!prev) return prev;
              const exists = prev.articles.some((x) => x.id === res.updatedArticle!.id);
              if (!exists) return prev;
              return {
                ...prev,
                articles: prev.articles.map((x) =>
                  x.id === res.updatedArticle!.id ? res.updatedArticle! : x
                ),
              };
            });
          }
          const updatedReport = await getOfflineStorageReport();
          if (detailSeqRef.current !== myDetailSeq) return;
          if (updatedReport) setStorageReport(updatedReport);
          if (forceRefresh) {
            onToast('已重新抓取并去噪完整原文');
          }
        } else if (forceRefresh) {
          onToast('原文直连抓取暂不可用，保留当前离线正文');
        }
      } finally {
        setLoadingArticleId((prev) => (prev === art.id ? null : prev));
      }
    },
    [fullTextsMap, onToast]
  );

  const handleSelectArticle = useCallback(
    (art: OpinionArticle) => {
      stopTts();
      setSelectedArticleId(art.id);
      setMobilePane('reader');
      setShowTypographyPopover(false);
      setReadIds((prev) => (prev.includes(art.id) ? prev : [...prev, art.id]));
      void hydrateArticleFullText(art, false);
    },
    [hydrateArticleFullText, stopTts]
  );

  // Deep-link jump from Calendar or Note sourceArticle card
  useEffect(() => {
    if (!requestedArticleId || !requestedArticleId.id) return;
    if (handledRequestedArticleSeqRef.current === requestedArticleId.seq) return;
    const found = allArticles.find((a) => a.id === requestedArticleId.id);
    if (found) {
      handledRequestedArticleSeqRef.current = requestedArticleId.seq;
      handleSelectArticle(found);
    } else if (hydratedRef.current) {
      // Even if filters/archive mismatch temporarily, set selectedArticleId & mobilePane
      handledRequestedArticleSeqRef.current = requestedArticleId.seq;
      setSelectedArticleId(requestedArticleId.id);
      setMobilePane('reader');
    }
  }, [requestedArticleId, allArticles, handleSelectArticle]);

  // Reset scroll cleanly & cancel speech when switching articles
  useEffect(() => {
    stopTts();
    if (readerScrollRef.current) {
      readerScrollRef.current.scrollTop = 0;
    }
    setReadProgressPct(0);
    setShowBackToTop(false);
  }, [activeArticle?.id, stopTts]);

  // Keyboard reading navigation (Esc exits Zen mode / popover; [ / ] steps prev/next article)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const isInputFocused =
        target?.tagName === 'INPUT' ||
        target?.tagName === 'TEXTAREA' ||
        target?.isContentEditable;
      if (e.key === 'Escape') {
        if (showTypographyPopover) {
          setShowTypographyPopover(false);
          return;
        }
        if (isZenReading) {
          setIsZenReading(false);
          setIsCatalogCollapsed(false);
          return;
        }
      }
      if (isInputFocused || filteredArticles.length === 0) return;
      if (e.key === '[' && activeArticleIndex > 0) {
        handleSelectArticle(filteredArticles[activeArticleIndex - 1]);
      } else if (
        e.key === ']' &&
        activeArticleIndex >= 0 &&
        activeArticleIndex + 1 < filteredArticles.length
      ) {
        handleSelectArticle(filteredArticles[activeArticleIndex + 1]);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    isZenReading,
    showTypographyPopover,
    filteredArticles,
    activeArticleIndex,
    handleSelectArticle,
  ]);

  const handleToggleBookmark = useCallback((id: string) => {
    setBookmarkedIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  }, []);

  const handleManualSyncLive = async () => {
    const mySyncSeq = ++syncSeqRef.current;
    setIsSyncingLive(true);
    try {
      const res = await harvestLiveOpinionsIdb(true);
      if (syncSeqRef.current !== mySyncSeq) return;
      if (res.archivePack?.articles) setArchivedArticles(res.archivePack.articles);
      if (res.livePack) setLivePack(res.livePack);
      if (res.engineSummary?.newlyAddedIds?.length) {
        const added = res.engineSummary.newlyAddedIds;
        setLatestAddedIds((prev) => [...added, ...prev.filter((id) => !added.includes(id))]);
      }
      const [updatedFtMap, report] = await Promise.all([
        loadOpinionsFullTextsMapIdb(),
        getOfflineStorageReport(),
      ]);
      if (syncSeqRef.current !== mySyncSeq) return;
      if (updatedFtMap) setFullTextsMap(updatedFtMap);
      if (report) setStorageReport(report);
      if (res.ok) {
        const page = res.engineSummary?.page || 1;
        const newAdded = res.engineSummary?.newAddedCount ?? 0;
        const total = res.livePack?.articles?.length || 0;
        onToast(
          newAdded > 0
            ? `第 ${page} 页增量同步完成：新增 ${newAdded} 篇不重复评论，共 ${total} 篇离线可读`
            : `第 ${page} 页已去重核验，当前共 ${total} 篇最新评论离线可读`
        );
      } else if (res.livePack?.articles?.length) {
        onToast(
          `网络受限，已读取本地${res.usedFallback === 'localStorage' ? '备用' : '离线'}缓存（${res.livePack.articles.length} 篇）`
        );
      } else {
        onToast('未能连接到远程数据源，请检查网络后重试或导入本地离线备份');
      }
    } finally {
      if (syncSeqRef.current === mySyncSeq) {
        setIsSyncingLive(false);
      }
    }
  };

  const handleExportOpinionsBackup = async (compress: boolean) => {
    setIsBackupBusy(true);
    try {
      const { blob, articleCount } = await exportOpinionsBackupBlob({ compress });
      const dateStr = new Date().toISOString().slice(0, 10);
      const filename = compress
        ? `opinions-backup-${dateStr}.json.gz`
        : `opinions-backup-${dateStr}.json`;
      const saved = await saveFileToDevice(
        filename,
        blob,
        compress ? 'application/gzip' : 'application/json'
      );
      if (saved.ok) {
        onToast(`已导出 ${articleCount} 篇观点文章离线备份`);
      } else if (saved.error !== 'cancelled') {
        onToast('导出离线备份失败');
      }
    } finally {
      setIsBackupBusy(false);
    }
  };

  const handleImportOpinionsBackup = async () => {
    const file = await pickFileFromDevice({
      accept: '.json,.gz,.json.gz',
      description: '观点荟萃离线备份文件',
    });
    if (!file) return;
    setIsBackupBusy(true);
    try {
      const res = await importOpinionsBackup(file);
      if (res.ok) {
        const [arch, live, ftMap, userState, report] = await Promise.all([
          syncAndLoadOpinionsArchiveIdb(),
          loadOpinionsLiveCacheIdb(),
          loadOpinionsFullTextsMapIdb(),
          loadOpinionsUserStateIdb(),
          getOfflineStorageReport(),
        ]);
        if (arch?.articles) setArchivedArticles(arch.articles);
        if (live) setLivePack(live);
        if (ftMap) setFullTextsMap(ftMap);
        if (report) setStorageReport(report);
        if (userState?.bookmarkedIds) setBookmarkedIds(userState.bookmarkedIds);
        onToast(res.message || `已从备份恢复 ${res.importedCount} 篇文章`);
      } else {
        onToast(res.message || '恢复备份失败');
      }
    } finally {
      setIsBackupBusy(false);
    }
  };

  const handleClearOpinionsCache = async () => {
    if (!confirmClearCache) {
      setConfirmClearCache(true);
      window.setTimeout(() => setConfirmClearCache(false), 3500);
      return;
    }
    setConfirmClearCache(false);
    setIsBackupBusy(true);
    try {
      await clearOpinionsCacheIdb();
      setArchivedArticles([]);
      setLivePack(null);
      setFullTextsMap({});
      setLatestAddedIds([]);
      setSelectedArticleId('');
      const report = await getOfflineStorageReport();
      if (report) setStorageReport(report);
      onToast('已清空观点荟萃本地文章缓存');
    } finally {
      setIsBackupBusy(false);
    }
  };

  const handleCopyArticle = async (art: OpinionArticle) => {
    const htmlParas = art.cleanHtml ? cleanHtmlToParagraphs(art.cleanHtml) : [];
    const paras = htmlParas.length > art.paragraphs.length ? htmlParas : art.paragraphs;
    const cleanBody = paras.map((p) => p.replace(/^##\s*/, '')).join('\n\n');
    const content = [
      art.title,
      `${art.sourceName} · ${art.column} · ${art.author} · ${art.publishedAt}（${art.issueLabel}）`,
      '',
      cleanBody || art.summary,
      ...(art.summary
        ? [
            '',
            '— 导读摘要 —',
            art.summary,
          ]
        : []),
      ...(art.keyTakeaways?.map((k, i) => `${i + 1}. ${k}`) || []),
    ].join('\n');
    try {
      await navigator.clipboard.writeText(content);
      setCopiedId(art.id);
      window.setTimeout(() => setCopiedId((prev) => (prev === art.id ? null : prev)), 2000);
      onToast('完整原文已复制');
    } catch {
      onToast('复制失败，请直接在正文区长按拖选文本复制');
    }
  };

  const handleReaderScroll = () => {
    const el = readerScrollRef.current;
    if (!el) return;
    const maxScroll = el.scrollHeight - el.clientHeight;
    setShowBackToTop(el.scrollTop > 300);
    if (maxScroll <= 10 || !Number.isFinite(el.scrollTop / maxScroll)) {
      setReadProgressPct(0);
      return;
    }
    setReadProgressPct(Math.min(100, Math.max(0, Math.round((el.scrollTop / maxScroll) * 100))));
  };

  const scrollReaderToTop = () => {
    readerScrollRef.current?.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const scrollToSectionHeading = (anchorId: string) => {
    const el = document.getElementById(anchorId);
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  };

  const toggleZenReading = () => {
    const next = !isZenReading;
    setIsZenReading(next);
    setIsCatalogCollapsed(next);
  };

  const handleToggleTts = useCallback(
    (art: OpinionArticle) => {
      if (isSpeaking) {
        stopTts();
        return;
      }
      if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
        onToast('当前设备暂不支持系统语音朗读');
        return;
      }
      const htmlParas = art.cleanHtml ? cleanHtmlToParagraphs(art.cleanHtml) : [];
      const paras = htmlParas.length > art.paragraphs.length ? htmlParas : art.paragraphs;
      const bodyText = paras.length > 0 ? paras.map((p) => p.replace(/^##\s*/, '')).join('。') : art.summary;
      const chunks = splitTextToTtsChunks(`${art.title}。${bodyText}`, 300);
      if (chunks.length === 0) {
        onToast('暂无可朗读的正文内容');
        return;
      }
      const session = ++ttsSessionRef.current;
      try {
        window.speechSynthesis.cancel();
      } catch {}
      setIsSpeaking(true);

      let idx = 0;
      const speakNext = () => {
        if (ttsSessionRef.current !== session) return;
        if (idx >= chunks.length) {
          setIsSpeaking(false);
          return;
        }
        try {
          const utter = new SpeechSynthesisUtterance(chunks[idx]);
          utter.lang = 'zh-CN';
          utter.rate = 1.02;
          idx += 1;
          utter.onend = () => {
            if (ttsSessionRef.current === session) speakNext();
          };
          utter.onerror = () => {
            if (ttsSessionRef.current === session) {
              setIsSpeaking(false);
            }
          };
          window.speechSynthesis.speak(utter);
        } catch {
          if (ttsSessionRef.current === session) {
            setIsSpeaking(false);
          }
        }
      };
      speakNext();
    },
    [isSpeaking, onToast, stopTts]
  );

  const isMobileFullscreenReader = !isSplitLayout && mobilePane === 'reader' && Boolean(activeArticle);

  const handleExitMobileReader = useCallback(() => {
    stopTts();
    setMobilePane('list');
  }, [stopTts]);

  useEffect(() => {
    onMobileReaderOpenChange?.(isMobileFullscreenReader);
    return () => {
      onMobileReaderOpenChange?.(false);
    };
  }, [isMobileFullscreenReader, onMobileReaderOpenChange]);

  const stepMobileFontSize = (delta: -1 | 1) => {
    const mobileSizes: ReaderFontSize[] = [16, 18, 20];
    setReaderPrefs((p) => {
      const curIdx = mobileSizes.indexOf(p.fontSize);
      const baseIdx = curIdx >= 0 ? curIdx : 1;
      const nextIdx = Math.min(mobileSizes.length - 1, Math.max(0, baseIdx + delta));
      return { ...p, fontSize: mobileSizes[nextIdx] };
    });
  };

  const activeSourceMeta = activeArticle ? OPINION_SOURCE_MAP[activeArticle.sourceId] : null;
  const cachedArticleTextCount = Object.keys(fullTextsMap).length;
  const liveSyncedAtLabel = livePack?.syncedAt
    ? new Date(livePack.syncedAt).toLocaleString('zh-CN', {
        month: '2-digit',
        day: '2-digit',
        hour: '2-digit',
        minute: '2-digit',
        hour12: false,
      })
    : '尚未同步';

  // Extract section headings for long-form article quick jump + deterministic anchor IDs
  const { renderedCleanHtml, sectionAnchors } = useMemo(() => {
    const anchors: Array<{ id: string; text: string }> = [];
    const registerHeading = (text: string) => {
      const id = `op-sec-${anchors.length + 1}`;
      anchors.push({ id, text });
      return id;
    };

    if (activeArticle?.cleanHtml) {
      const nodes = renderCleanHtmlNodes(
        activeArticle.cleanHtml,
        readerPrefs.indentParagraphs,
        registerHeading,
        activeArticle.sourceId
      );
      return { renderedCleanHtml: nodes, sectionAnchors: anchors };
    }

    if (activeArticle?.paragraphs?.length) {
      activeArticle.paragraphs.forEach((p) => {
        if (p.startsWith('## ')) {
          registerHeading(p.replace(/^##\s*/, '').trim());
        }
      });
    }

    return { renderedCleanHtml: null, sectionAnchors: anchors };
  }, [
    activeArticle?.cleanHtml,
    activeArticle?.paragraphs,
    activeArticle?.sourceId,
    readerPrefs.indentParagraphs,
  ]);

  // Compute word count, reading time & whether article body is available locally
  const activeArticleMetrics = useMemo(() => {
    if (!activeArticle) return { charCount: 0, readMinutes: 1, hasCachedFullText: false };
    const htmlParas = activeArticle.cleanHtml
      ? cleanHtmlToParagraphs(activeArticle.cleanHtml)
      : [];
    const paras =
      htmlParas.length > activeArticle.paragraphs.length
        ? htmlParas
        : activeArticle.paragraphs;
    const text = paras.length > 0 ? paras.join('') : activeArticle.summary;
    const charCount = text.replace(/\s+/g, '').length;
    const readMinutes = Math.max(1, Math.round(charCount / 420));
    const hasCachedFullText =
      Boolean(fullTextsMap[activeArticle.id]) ||
      Boolean(activeArticle.cleanHtml) ||
      paras.length >= 2;
    return { charCount, readMinutes, hasCachedFullText };
  }, [activeArticle, fullTextsMap]);

  const prevArticle =
    activeArticleIndex > 0 ? filteredArticles[activeArticleIndex - 1] : null;
  const nextArticle =
    activeArticleIndex >= 0 && activeArticleIndex + 1 < filteredArticles.length
      ? filteredArticles[activeArticleIndex + 1]
      : null;

  const paperThemeClass =
    readerPrefs.paperTone === 'sepia'
      ? 'bg-[#F5EFE2] dark:bg-[#191612]'
      : readerPrefs.paperTone === 'sage'
      ? 'bg-[#EEF3EC] dark:bg-[#111713]'
      : 'bg-[#FBF9F5] dark:bg-[#141312]';

  const measureClass =
    readerPrefs.measure === 'wide' ? 'max-w-[76ch]' : 'max-w-[65ch]';

  const bodyFontClass = readerPrefs.fontStyle === 'serif' ? 'font-serif' : 'font-sans';

  const hideSidebarDesktop = isCatalogCollapsed || isZenReading;
  const hasActiveFilters =
    selectedSource !== 'all' ||
    tierFilter !== 'all' ||
    yearFilter !== 'all' ||
    searchQuery.trim().length > 0;

  const resetAllFilters = () => {
    setSelectedSource('all');
    setTierFilter('all');
    setYearFilter('all');
    setSearchQuery('');
  };

  // Broadsheet Empty Showcase (shared between mobile list empty state & desktop reading canvas when 0 articles cached)
  const renderEmptyEditionShowcase = () => (
    <div className="flex-1 min-h-0 overflow-y-auto px-5 sm:px-10 py-8 sm:py-12">
      <div className="max-w-2xl mx-auto space-y-8">
        <div className="space-y-2.5 pb-6 border-b border-stone-200/80 dark:border-white/10">
          <div className="text-xs font-medium tracking-wide text-stone-500 dark:text-stone-400">
            思想评论专刊 · 六大权威媒体纯静态原文同步
          </div>
          <h3 className="text-2xl sm:text-[28px] font-serif font-bold text-stone-950 dark:text-stone-50 leading-snug text-balance">
            欢迎使用观点荟萃
          </h3>
          <p className="text-sm text-stone-600 dark:text-stone-300 leading-relaxed">
            支持从《求是》《浙江宣传》《联合早报》《三联生活周刊》《瞭望》与《第一财经》六大刊源直连同步去噪原文并缓存离线阅读，亦可随时导出或恢复个人离线备份包。
          </p>
          <div className="flex flex-wrap items-center gap-2.5 pt-2">
            <button
              type="button"
              onClick={handleManualSyncLive}
              disabled={isSyncingLive}
              className="inline-flex items-center gap-2 px-4 py-2 min-h-[40px] text-xs font-semibold rounded-full bg-[var(--ios-accent)] text-white hover:opacity-90 active:scale-[0.98] transition-all cursor-pointer disabled:opacity-60 whitespace-nowrap"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${isSyncingLive ? 'animate-spin' : ''}`} />
              <span>{isSyncingLive ? '正在同步六大信源...' : '立即同步最新评论'}</span>
            </button>
            <button
              type="button"
              onClick={handleImportOpinionsBackup}
              disabled={isBackupBusy}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium rounded-lg border border-stone-300 dark:border-white/15 text-stone-800 dark:text-stone-200 hover:bg-stone-100 dark:hover:bg-white/10 transition-colors cursor-pointer whitespace-nowrap"
            >
              <Upload className="w-3.5 h-3.5" />
              <span>恢复离线备份</span>
            </button>
          </div>
        </div>

        <div className="divide-y divide-stone-200/80 dark:divide-white/10">
          {OPINION_SOURCES.map((src, idx) => (
            <div key={src.id} className="py-3.5 flex items-baseline justify-between gap-4">
              <div className="min-w-0 space-y-1">
                <div className="flex flex-wrap items-center gap-x-2 text-xs">
                  <span className="tabular-nums text-stone-400 font-medium">
                    0{idx + 1}.
                  </span>
                  <span className={`font-serif font-bold text-sm ${SOURCE_ACCENT_CLASS[src.id]}`}>
                    {src.name}
                  </span>
                  <span aria-hidden="true" className="text-stone-300 dark:text-stone-600">
                    ·
                  </span>
                  <span className="text-stone-600 dark:text-stone-300 font-medium">
                    {src.columnLabel}
                  </span>
                </div>
                <p className="text-xs text-stone-500 dark:text-stone-400 leading-relaxed pl-6">
                  {src.description}
                </p>
              </div>
              <span className="hidden sm:inline text-[11px] text-stone-400 dark:text-stone-500 shrink-0 whitespace-nowrap">
                {src.cadence}
              </span>
            </div>
          ))}
        </div>
      </div>
    </div>
  );

  return (
    <div className="h-full flex flex-col overflow-hidden select-text">
      {/* 1. Editorial Masthead Header (Single Clean Row, Hidden in Zen Reading Mode) */}
      {!isZenReading && (
        <header className="flex items-center justify-between gap-3 border-b border-stone-200/85 dark:border-white/10 pb-2.5 shrink-0">
          <div className="flex items-baseline gap-3 min-w-0">
            <h2 className="text-lg sm:text-xl font-serif font-bold tracking-tight text-stone-950 dark:text-stone-50 flex items-center gap-2 whitespace-nowrap shrink-0">
              <Newspaper className="w-4 h-4 text-[#991B1B] dark:text-[#FCA5A5] shrink-0" />
              <span>观点荟萃</span>
            </h2>
            <span className="hidden lg:inline text-xs text-stone-500 dark:text-stone-400 truncate tabular-nums">
              六刊原文专版 · 收录 {counts.total} 篇 · 已读 {readIds.length} 篇
            </span>
          </div>

          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setShowChannelBoard((v) => !v)}
              aria-label="离线备份"
              title={`离线备份与信源统计（当前占用 ${formatBytesCompact(storageReport?.opinionsBytes || 0)}）`}
              className={`inline-flex items-center justify-center gap-1.5 px-3 py-2 landscape:py-1.5 landscape:px-3 lg:py-1.5 lg:px-3 text-xs font-medium rounded-full border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                showChannelBoard
                  ? 'border-[var(--ios-accent)] bg-[var(--ios-accent)] text-white'
                  : 'border-black/[0.08] dark:border-white/[0.12] bg-white dark:bg-[#1C1C1E] text-stone-700 dark:text-stone-200 hover:bg-black/[0.04] dark:hover:bg-white/10'
              }`}
            >
              <HardDrive className="w-4 h-4 landscape:w-3.5 landscape:h-3.5 lg:w-3.5 lg:h-3.5 shrink-0" />
              <span className="hidden landscape:inline lg:inline">备份</span>
            </button>

            <button
              type="button"
              onClick={handleManualSyncLive}
              disabled={isSyncingLive}
              aria-label="更新评论"
              title={isSyncingLive ? '正在同步六大信源...' : '从六大权威媒体同步最新评论'}
              className="inline-flex items-center justify-center gap-1.5 px-3 py-2 landscape:py-1.5 landscape:px-3 lg:py-1.5 lg:px-3 text-xs font-semibold rounded-full bg-[var(--ios-accent)] text-white hover:opacity-90 active:scale-[0.98] transition-all whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-60"
            >
              <RefreshCw
                className={`w-4 h-4 landscape:w-3.5 landscape:h-3.5 lg:w-3.5 lg:h-3.5 shrink-0 ${
                  isSyncingLive ? 'animate-spin' : ''
                }`}
              />
              <span className="hidden landscape:inline lg:inline">
                {isSyncingLive ? '更新中...' : '更新'}
              </span>
            </button>

            {closeButton}
          </div>
        </header>
      )}

      {/* Expandable 6-Source Overview & Offline Backup Drawer */}
      {showChannelBoard && !isZenReading && (
        <div className="shrink-0 py-3 border-b border-stone-200/85 dark:border-white/10 text-xs space-y-3">
          {/* 6 Source Counts Matrix */}
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2">
            {OPINION_SOURCES.map((src) => {
              const count = counts.bySource[src.id] || 0;
              return (
                <button
                  key={src.id}
                  type="button"
                  onClick={() => {
                    setSelectedSource(src.id);
                    setShowChannelBoard(false);
                  }}
                  className="px-2.5 py-2 rounded-lg bg-stone-100/75 dark:bg-white/[0.04] border border-stone-200/60 dark:border-white/10 hover:border-stone-400/70 text-left space-y-0.5 transition-colors cursor-pointer"
                >
                  <div className="flex items-center justify-between gap-1">
                    <span className={`font-semibold truncate ${SOURCE_ACCENT_CLASS[src.id]}`}>
                      {SOURCE_SHORT_LABEL[src.id]}
                    </span>
                    <span className="tabular-nums text-[11px] text-stone-500 dark:text-stone-400 shrink-0">
                      {count} 篇
                    </span>
                  </div>
                  <div className="text-[11px] text-stone-500 dark:text-stone-400 truncate">
                    {src.columnLabel}
                  </div>
                </button>
              );
            })}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-stone-200/60 dark:border-white/10">
            <div className="flex flex-wrap items-center gap-2 text-stone-600 dark:text-stone-300 tabular-nums">
              <span>总收录 {counts.total} 篇</span>
              <span aria-hidden="true">·</span>
              <span>离线存档 {counts.archived} 篇</span>
              <span aria-hidden="true">·</span>
              <span>实时缓存 {counts.live} 篇</span>
              <span aria-hidden="true">·</span>
              <span>已缓全文 {cachedArticleTextCount} 篇</span>
              <span aria-hidden="true">·</span>
              <span>占用 {formatBytesCompact(storageReport?.opinionsBytes || 0)}</span>
              <span aria-hidden="true">·</span>
              <span className="text-stone-500 dark:text-stone-400">
                {livePack?.syncedAt ? `最近采集 ${liveSyncedAtLabel}` : '尚未在线采集'}
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={() => handleExportOpinionsBackup(false)}
                disabled={isBackupBusy}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-stone-200 dark:border-white/12 bg-white dark:bg-neutral-800 text-stone-700 dark:text-stone-200 hover:bg-stone-100 dark:hover:bg-white/10 transition-colors cursor-pointer disabled:opacity-50 whitespace-nowrap"
              >
                <Download className="w-3.5 h-3.5" />
                <span>导出 (.json)</span>
              </button>
              <button
                type="button"
                onClick={() => handleExportOpinionsBackup(true)}
                disabled={isBackupBusy}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-stone-200 dark:border-white/12 bg-white dark:bg-neutral-800 text-stone-700 dark:text-stone-200 hover:bg-stone-100 dark:hover:bg-white/10 transition-colors cursor-pointer disabled:opacity-50 whitespace-nowrap"
              >
                <Download className="w-3.5 h-3.5" />
                <span>压缩 (.gz)</span>
              </button>
              <button
                type="button"
                onClick={handleImportOpinionsBackup}
                disabled={isBackupBusy}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-stone-200 dark:border-white/12 bg-white dark:bg-neutral-800 text-stone-700 dark:text-stone-200 hover:bg-stone-100 dark:hover:bg-white/10 transition-colors cursor-pointer disabled:opacity-50 whitespace-nowrap"
              >
                <Upload className="w-3.5 h-3.5" />
                <span>恢复备份</span>
              </button>
              <button
                type="button"
                onClick={handleClearOpinionsCache}
                disabled={isBackupBusy}
                className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border transition-colors cursor-pointer disabled:opacity-50 whitespace-nowrap ${
                  confirmClearCache
                    ? 'border-red-600 bg-red-600 text-white'
                    : 'border-stone-200 dark:border-white/12 text-stone-600 dark:text-stone-300 hover:bg-stone-100 dark:hover:bg-white/10'
                }`}
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>{confirmClearCache ? '确认清空' : '清空缓存'}</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* 2. Unified Publication Masthead Tabs & Compact Search/Filter Strip */}
      {!isZenReading && (
        <div
          className={`shrink-0 border-b border-stone-200/80 dark:border-white/10 ${
            mobilePane === 'reader' ? 'hidden md:block' : 'block'
          }`}
        >
          <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-2 py-1.5">
            {/* Editorial Section Nav (Clean underline publication tabs) */}
            <nav
              aria-label="权威媒体专栏导航"
              className="flex items-center gap-4 sm:gap-5 overflow-x-auto no-scrollbar mask-fade-x border-b lg:border-b-0 border-black/[0.06] dark:border-white/[0.06] pb-1 lg:pb-0"
            >
              <button
                type="button"
                onClick={() => setSelectedSource('all')}
                className={`relative py-1.5 text-xs sm:text-[13px] transition-colors whitespace-nowrap shrink-0 cursor-pointer tabular-nums ${
                  selectedSource === 'all'
                    ? 'font-bold text-[var(--ios-accent)] border-b-2 border-[var(--ios-accent)]'
                    : 'font-medium text-stone-500 dark:text-stone-400 hover:text-stone-900 dark:hover:text-stone-100'
                }`}
              >
                全部刊源 ({counts.total})
              </button>
              {OPINION_SOURCES.map((src) => {
                const cnt = counts.bySource[src.id] || 0;
                const active = selectedSource === src.id;
                return (
                  <button
                    key={src.id}
                    type="button"
                    onClick={() => setSelectedSource(src.id)}
                    title={`${src.publisher} · ${src.columnLabel}`}
                    className={`relative py-1.5 text-xs sm:text-[13px] transition-colors whitespace-nowrap shrink-0 cursor-pointer tabular-nums ${
                      active
                        ? 'font-bold text-[var(--ios-accent)] border-b-2 border-[var(--ios-accent)]'
                        : 'font-medium text-stone-500 dark:text-stone-400 hover:text-stone-900 dark:hover:text-stone-100'
                    }`}
                  >
                    {SOURCE_SHORT_LABEL[src.id]}
                    {cnt > 0 ? ` (${cnt})` : ''}
                  </button>
                );
              })}
            </nav>

            {/* Right: Search + Tier + Year Inline Controls */}
            <div className="flex items-center gap-1.5 sm:gap-2 overflow-x-auto no-scrollbar mask-fade-x shrink-0">
              <div className="relative flex-1 min-w-[140px] sm:w-44 md:w-48">
                <Search className="w-3.5 h-3.5 text-stone-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  onCompositionStart={() => {
                    isComposingRef.current = true;
                  }}
                  onCompositionEnd={() => {
                    isComposingRef.current = false;
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && !isComposingRef.current) {
                      e.currentTarget.blur();
                    }
                  }}
                  placeholder="检索标题或正文..."
                  className="w-full pl-8 pr-6 py-1.5 text-base sm:text-xs rounded-xl bg-[#F2F2F7] dark:bg-[#2C2C2E] border border-black/[0.06] dark:border-white/[0.08] text-stone-900 dark:text-stone-100 placeholder:text-stone-400 focus:outline-none focus:border-[var(--ios-accent)]"
                />
                {searchQuery && (
                  <button
                    type="button"
                    onClick={() => setSearchQuery('')}
                    aria-label="清空搜索"
                    className="absolute right-1.5 top-1/2 -translate-y-1/2 p-0.5 text-stone-400 hover:text-stone-700 dark:hover:text-stone-200 cursor-pointer"
                  >
                    <X className="w-3 h-3" />
                  </button>
                )}
              </div>

              <div className="flex items-center gap-0.5 p-0.5 bg-[#F2F2F7] dark:bg-[#2C2C2E] rounded-lg shrink-0">
                {(
                  [
                    { id: 'all', label: '全部' },
                    ...(counts.archived > 0
                      ? [{ id: 'offline_archive' as TierFilter, label: '存档' }]
                      : []),
                    { id: 'live_cache', label: '实采' },
                    { id: 'bookmarks', label: `收藏${counts.bookmarks > 0 ? ` ${counts.bookmarks}` : ''}` },
                  ] as Array<{ id: TierFilter; label: string }>
                ).map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setTierFilter(item.id)}
                    className={`px-2 py-1 text-[11px] font-medium rounded-md transition-colors whitespace-nowrap shrink-0 tabular-nums cursor-pointer ${
                      tierFilter === item.id
                        ? 'bg-white dark:bg-[#1C1C1E] text-stone-950 dark:text-white shadow-2xs font-semibold'
                        : 'text-stone-600 dark:text-stone-400 hover:text-stone-900 dark:hover:text-stone-100'
                    }`}
                  >
                    {item.label}
                  </button>
                ))}
              </div>

              <div className="flex items-center gap-0.5 p-0.5 bg-[#F2F2F7] dark:bg-[#2C2C2E] rounded-lg shrink-0">
                {(
                  (allArticles.some((a) => a.publishedAt.startsWith('2025'))
                    ? ['all', '2026', '2025']
                    : ['all', '2026']) as YearFilter[]
                ).map((yr) => (
                  <button
                    key={yr}
                    type="button"
                    onClick={() => setYearFilter(yr)}
                    className={`px-2 py-1 text-[11px] font-medium rounded-md whitespace-nowrap shrink-0 tabular-nums cursor-pointer ${
                      yearFilter === yr
                        ? 'bg-white dark:bg-[#1C1C1E] text-stone-950 dark:text-white shadow-2xs font-semibold'
                        : 'text-stone-600 dark:text-stone-400 hover:text-stone-900 dark:hover:text-stone-100'
                    }`}
                  >
                    {yr === 'all' ? '不限年' : yr}
                  </button>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* 3. Main Split Broadsheet Workspace (Hairline Divided, Zero Nested Card Borders) */}
      <div className={`flex-1 min-h-0 flex ${isSplitLayout ? 'divide-x' : ''} divide-black/[0.06] dark:divide-white/10 overflow-hidden pt-1`}>
        {/* Left Editorial Catalog Column */}
        <aside
          className={`min-h-0 flex flex-col overflow-hidden transition-all ${
            !isSplitLayout && mobilePane === 'reader' ? 'hidden' : 'flex'
          } ${
            isSplitLayout
              ? hideSidebarDesktop
                ? 'hidden'
                : 'w-[240px] sm:w-[270px] lg:w-[310px] xl:w-[340px] shrink-0 pr-3'
              : 'w-full'
          }`}
        >
          <div className="px-2 py-1.5 border-b border-stone-200/70 dark:border-white/10 flex items-center justify-between text-[11px] text-stone-500 dark:text-stone-400 shrink-0 tabular-nums">
            <span>
              {selectedSource === 'all'
                ? '版面篇目'
                : `${SOURCE_SHORT_LABEL[selectedSource]}专栏`}{' '}
              · {filteredArticles.length} 篇
            </span>
            <div className="flex items-center gap-2">
              {hasActiveFilters && (
                <button
                  type="button"
                  onClick={resetAllFilters}
                  className="text-stone-700 dark:text-stone-200 hover:underline font-medium cursor-pointer"
                >
                  重置筛选
                </button>
              )}
              <span>{livePack?.syncedAt ? liveSyncedAtLabel : '待同步'}</span>
            </div>
          </div>

          <div className="flex-1 min-h-0 overflow-y-auto pb-24 divide-y divide-stone-200/70 dark:divide-white/[0.08]">
            {filteredArticles.length === 0 ? (
              counts.total === 0 ? (
                <div className="md:hidden h-full flex flex-col">{renderEmptyEditionShowcase()}</div>
              ) : (
                <div className="p-8 text-center space-y-3">
                  <p className="text-xs text-stone-500 dark:text-stone-400 leading-relaxed">
                    当前筛选条件下暂无匹配文章。
                  </p>
                  {hasActiveFilters && (
                    <button
                      type="button"
                      onClick={resetAllFilters}
                      className="px-3 py-1.5 text-xs font-medium rounded-lg border border-stone-300 dark:border-white/15 text-stone-700 dark:text-stone-200 hover:bg-stone-100 dark:hover:bg-white/10 cursor-pointer"
                    >
                      查看全部收录文章
                    </button>
                  )}
                </div>
              )
            ) : (
              filteredArticles.map((art, idx) => {
                const isSelected = activeArticle?.id === art.id;
                const isLead = idx === 0 && !searchQuery;
                const isBookmarked = bookmarkedIds.includes(art.id);
                const isRead = readIds.includes(art.id);
                const isFullCached =
                  Boolean(fullTextsMap[art.id]) ||
                  Boolean(art.cleanHtml) ||
                  art.paragraphs.length >= 4;

                return (
                  <div
                    key={art.id}
                    className={`group relative ios-list-cv transition-colors ${
                      isSelected
                        ? 'bg-[var(--ios-accent-soft)]'
                        : 'hover:bg-black/[0.025] dark:hover:bg-white/[0.04]'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => handleSelectArticle(art)}
                      className="w-full text-left px-2.5 sm:px-3 py-3.5 cursor-pointer block"
                    >
                      {/* Unboxed Publication Kicker & Date Line */}
                      <div className="flex items-center justify-between gap-2 text-[11px] mb-1.5 tabular-nums">
                        <div className="flex items-center gap-1.5 min-w-0 truncate">
                          <span
                            className={`font-semibold shrink-0 ${
                              SOURCE_ACCENT_CLASS[art.sourceId] || 'text-stone-800 dark:text-stone-200'
                            }`}
                          >
                            {SOURCE_SHORT_LABEL[art.sourceId] || art.sourceName}
                          </span>
                          <span aria-hidden="true" className="text-stone-300 dark:text-stone-600">
                            ·
                          </span>
                          <span className="text-stone-500 dark:text-stone-400 truncate">
                            {art.column}
                          </span>
                        </div>
                        <span className="text-stone-400 dark:text-stone-500 shrink-0">
                          {art.publishedAt}
                        </span>
                      </div>

                      {/* Headline: Salient Lead Story vs Crisp Archive Item */}
                      <h3
                        className={`font-serif tracking-tight text-stone-950 dark:text-stone-50 leading-[1.38] mb-1.5 pr-6 ${
                          isLead
                            ? 'text-[16px] sm:text-[17px] font-bold'
                            : 'text-[14px] font-semibold'
                        } ${isRead && !isSelected ? 'opacity-70' : ''}`}
                      >
                        {art.title}
                      </h3>

                      <p
                        className={`text-xs text-stone-600 dark:text-stone-400 leading-relaxed ${
                          isLead ? 'line-clamp-3' : 'line-clamp-2'
                        }`}
                      >
                        {art.summary}
                      </p>

                      {/* Quiet Footnote Metadata */}
                      <div className="mt-2 flex items-center gap-2 text-[11px] text-stone-400 dark:text-stone-500 tabular-nums">
                        <span>{isFullCached ? '全文已离线' : '摘要导读'}</span>
                        <span aria-hidden="true">·</span>
                        <span>{art.tier === 'offline_archive' ? '存档' : '精选'}</span>
                        {isBookmarked && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className="text-amber-700 dark:text-amber-400 font-medium">
                              已收藏
                            </span>
                          </>
                        )}
                      </div>
                    </button>

                    {/* Quick Bookmark Affordance */}
                    <button
                      type="button"
                      onClick={() => handleToggleBookmark(art.id)}
                      aria-label={isBookmarked ? '取消收藏' : '收藏文章'}
                      title={isBookmarked ? '取消收藏' : '收藏文章'}
                      className={`absolute right-2 top-8 p-1.5 rounded-md transition-opacity cursor-pointer ${
                        isBookmarked
                          ? 'opacity-100 text-amber-700 dark:text-amber-400'
                          : 'opacity-0 group-hover:opacity-100 text-stone-400 hover:text-stone-800 dark:hover:text-stone-200'
                      }`}
                    >
                      <Bookmark className={`w-3.5 h-3.5 ${isBookmarked ? 'fill-current' : ''}`} />
                    </button>
                  </div>
                );
              })
            )}

            {/* Mobile Desktop/Fallback hint when 0 archived in desktop hidden state */}
            {counts.total === 0 && filteredArticles.length === 0 && (
              <div className="hidden md:block p-6 text-xs text-stone-500 dark:text-stone-400 leading-relaxed">
                当前本地库为空，请从右侧直接同步六大权威刊源或导入本地离线备份。
              </div>
            )}
          </div>
        </aside>

        {/* Right Broadsheet Full-Text Reading Canvas */}
        <section
          onTouchStart={(e) => {
            if (!isMobileFullscreenReader || e.touches.length !== 1) {
              swipeStartRef.current = null;
              return;
            }
            const t = e.touches[0];
            if (t.clientX <= 28) {
              swipeStartRef.current = null;
              return;
            }
            swipeStartRef.current = { x: t.clientX, y: t.clientY };
          }}
          onTouchEnd={(e) => {
            if (!isMobileFullscreenReader || !swipeStartRef.current || e.changedTouches.length !== 1) {
              swipeStartRef.current = null;
              return;
            }
            const t = e.changedTouches[0];
            const dx = t.clientX - swipeStartRef.current.x;
            const dy = t.clientY - swipeStartRef.current.y;
            swipeStartRef.current = null;
            if (dx > 64 && Math.abs(dx) > Math.abs(dy) * 1.3) {
              handleExitMobileReader();
            }
          }}
          className={`flex-1 min-w-0 min-h-0 flex flex-col overflow-hidden transition-colors ${
            isMobileFullscreenReader
              ? 'fixed inset-0 z-30 touch-pan-y bg-[#FBF9F5] dark:bg-[#141312]'
              : isSplitLayout
              ? 'relative pl-3 flex'
              : 'hidden'
          }`}
        >
          <div
            className={`flex-1 min-h-0 flex flex-col ${
              isMobileFullscreenReader ? 'rounded-none' : 'rounded-2xl'
            } overflow-hidden relative transition-colors ${paperThemeClass}`}
          >
            {!activeArticle ? (
              counts.total === 0 ? (
                renderEmptyEditionShowcase()
              ) : (
                <div className="flex-1 flex flex-col items-center justify-center p-8 text-center space-y-2">
                  <p className="text-sm font-serif font-semibold text-stone-700 dark:text-stone-200">
                    请从左侧目录选择一篇评论文章展开原文阅读
                  </p>
                  <p className="text-xs text-stone-500 dark:text-stone-400">
                    支持按键 [ / ] 切换上下篇，或点击上方「阅读排版」调整字号与纸张底色
                  </p>
                </div>
              )
            ) : (
              <>
                {/* Sticky Compact Reader Action & Typography Bar */}
                <div
                  className={`px-3 sm:px-6 py-2 border-b border-black/[0.06] dark:border-white/10 flex items-center justify-between gap-2 shrink-0 bg-white/80 dark:bg-[#1C1C1E]/80 backdrop-blur-2xl backdrop-saturate-180 ${
                    isMobileFullscreenReader ? 'pt-[calc(0.5rem+var(--safe-top,env(safe-area-inset-top)))]' : ''
                  }`}
                >
                  <div className="flex items-center gap-2 min-w-0">
                    {/* Mobile Fullscreen Back to Directory */}
                    {isMobileFullscreenReader && (
                      <CircleBackButton
                        dataBack
                        ariaLabel="返回目录"
                        onClick={handleExitMobileReader}
                      />
                    )}

                    {/* Split/Desktop Catalog Collapse Toggle */}
                    {isSplitLayout && !isZenReading && (
                      <button
                        type="button"
                        onClick={() => setIsCatalogCollapsed((v) => !v)}
                        title={isCatalogCollapsed ? '展开文章目录' : '收起目录专注阅读'}
                        className="inline-flex items-center gap-1 px-2 py-1 text-xs font-medium rounded-lg border border-black/[0.08] dark:border-white/12 text-stone-700 dark:text-stone-200 hover:bg-black/[0.04] dark:hover:bg-white/10 shrink-0 cursor-pointer"
                      >
                        {isCatalogCollapsed ? (
                          <PanelLeftOpen className="w-3.5 h-3.5" />
                        ) : (
                          <PanelLeftClose className="w-3.5 h-3.5" />
                        )}
                        <span className="hidden xl:inline">
                          {isCatalogCollapsed ? '展开目录' : '收起目录'}
                        </span>
                      </button>
                    )}

                    <span className="text-xs text-stone-500 dark:text-stone-400 truncate tabular-nums">
                      {activeSourceMeta?.publisher || activeArticle.sourceName} · {activeArticle.issueLabel}
                      {readProgressPct > 0 ? ` · 已读 ${readProgressPct}%` : ''}
                    </span>
                  </div>

                  <div className="flex items-center gap-1 sm:gap-1.5 shrink-0 relative">
                    {!isSplitLayout && (
                      <div className="flex items-center rounded-lg border border-black/[0.08] dark:border-white/15 overflow-hidden">
                        <button
                          type="button"
                          onClick={() => stepMobileFontSize(-1)}
                          disabled={readerPrefs.fontSize <= 16}
                          aria-label="缩小字号"
                          className="px-2 py-1 text-[11px] font-bold text-stone-700 dark:text-stone-200 disabled:opacity-40 cursor-pointer"
                        >
                          A-
                        </button>
                        <span className="w-px h-3.5 bg-black/[0.08] dark:bg-white/15" />
                        <button
                          type="button"
                          onClick={() => stepMobileFontSize(1)}
                          disabled={readerPrefs.fontSize >= 20}
                          aria-label="放大字号"
                          className="px-2 py-1 text-[11px] font-bold text-stone-700 dark:text-stone-200 disabled:opacity-40 cursor-pointer"
                        >
                          A+
                        </button>
                      </div>
                    )}

                    {isSplitLayout && (
                      <button
                        type="button"
                        onClick={() => setShowTypographyPopover((v) => !v)}
                        className={`inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                          showTypographyPopover
                            ? 'border-[var(--ios-accent)] bg-[var(--ios-accent)] text-white'
                            : 'border-black/[0.08] dark:border-white/15 text-stone-700 dark:text-stone-200 hover:bg-black/[0.04] dark:hover:bg-white/10'
                        }`}
                        title="排版与阅读设置"
                      >
                        <SlidersHorizontal className="w-3.5 h-3.5" />
                        <span className="hidden sm:inline">排版</span>
                      </button>
                    )}

                    {isSplitLayout && (
                      <button
                        type="button"
                        onClick={toggleZenReading}
                        title={isZenReading ? '退出专注阅读 (Esc)' : '全屏专注阅读'}
                        className={`inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                          isZenReading
                            ? 'border-[var(--ios-accent)] bg-[var(--ios-accent)] text-white'
                            : 'border-black/[0.08] dark:border-white/15 text-stone-700 dark:text-stone-200 hover:bg-black/[0.04] dark:hover:bg-white/10'
                        }`}
                      >
                        {isZenReading ? (
                          <Minimize2 className="w-3.5 h-3.5" />
                        ) : (
                          <Maximize2 className="w-3.5 h-3.5" />
                        )}
                        <span>{isZenReading ? '退出全屏' : '专注'}</span>
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={() => handleToggleTts(activeArticle)}
                      aria-label={isSpeaking ? '停止语音朗读' : '语音朗读全文'}
                      title={isSpeaking ? '停止朗读' : '朗读全文'}
                      className={`inline-flex items-center gap-1 px-2 py-1 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                        isSpeaking
                          ? 'border-rose-500/40 bg-rose-500/12 text-rose-700 dark:text-rose-300'
                          : 'border-stone-200 dark:border-white/15 text-stone-700 dark:text-stone-200 hover:bg-stone-100 dark:hover:bg-white/10'
                      }`}
                    >
                      {isSpeaking ? (
                        <Square className="w-3.5 h-3.5 fill-current" />
                      ) : (
                        <Volume2 className="w-3.5 h-3.5" />
                      )}
                      <span className="hidden sm:inline">{isSpeaking ? '停止' : '朗读'}</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => handleToggleBookmark(activeArticle.id)}
                      aria-label="收藏文章"
                      className={`inline-flex items-center gap-1 px-2 py-1 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                        bookmarkedIds.includes(activeArticle.id)
                          ? 'border-amber-700/40 bg-amber-500/10 text-amber-800 dark:text-amber-300'
                          : 'border-stone-200 dark:border-white/15 text-stone-700 dark:text-stone-200 hover:bg-stone-100 dark:hover:bg-white/10'
                      }`}
                    >
                      <Bookmark
                        className={`w-3.5 h-3.5 ${
                          bookmarkedIds.includes(activeArticle.id) ? 'fill-current' : ''
                        }`}
                      />
                      <span className="hidden sm:inline">
                        {bookmarkedIds.includes(activeArticle.id) ? '已藏' : '收藏'}
                      </span>
                    </button>

                    {isSplitLayout && (
                      <button
                        type="button"
                        onClick={() => handleCopyArticle(activeArticle)}
                        className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium rounded-lg border border-stone-200 dark:border-white/15 text-stone-700 dark:text-stone-200 hover:bg-stone-100 dark:hover:bg-white/10 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                      >
                        {copiedId === activeArticle.id ? (
                          <Check className="w-3.5 h-3.5 text-emerald-600" />
                        ) : (
                          <Copy className="w-3.5 h-3.5" />
                        )}
                        <span className="hidden sm:inline">
                          {copiedId === activeArticle.id ? '已复制' : '复制'}
                        </span>
                      </button>
                    )}

                    {isZenReading && closeButton}

                    {/* Typography Settings Popover */}
                    {showTypographyPopover && (
                      <div className="absolute right-0 top-full mt-2 z-30 w-72 rounded-2xl bg-white/95 dark:bg-[#1C1C1E]/95 backdrop-blur-2xl backdrop-saturate-180 border border-black/[0.08] dark:border-white/15 shadow-xl p-4 space-y-3.5 text-xs">
                        <div className="space-y-1.5">
                          <div className="font-semibold text-stone-600 dark:text-stone-300">
                            字号大小
                          </div>
                          <div className="grid grid-cols-4 gap-1.5">
                            {([16, 18, 20, 22] as ReaderFontSize[]).map((sz) => (
                              <button
                                key={sz}
                                type="button"
                                onClick={() => setReaderPrefs((p) => ({ ...p, fontSize: sz }))}
                                className={`py-1.5 rounded-lg border font-semibold tabular-nums cursor-pointer ${
                                  readerPrefs.fontSize === sz
                                    ? 'bg-[var(--ios-accent)] text-white border-[var(--ios-accent)]'
                                    : 'border-black/[0.08] dark:border-white/12 text-stone-700 dark:text-stone-300'
                                }`}
                              >
                                {sz}px
                              </button>
                            ))}
                          </div>
                        </div>

                        <div className="space-y-1.5">
                          <div className="font-semibold text-stone-600 dark:text-stone-300">
                            正文字体与栏宽
                          </div>
                          <div className="grid grid-cols-2 gap-1.5">
                            <button
                              type="button"
                              onClick={() => setReaderPrefs((p) => ({ ...p, fontStyle: 'sans' }))}
                              className={`py-1.5 rounded-lg border font-medium cursor-pointer ${
                                readerPrefs.fontStyle === 'sans'
                                  ? 'bg-[var(--ios-accent)] text-white border-[var(--ios-accent)]'
                                  : 'border-black/[0.08] dark:border-white/12 text-stone-700 dark:text-stone-300'
                              }`}
                            >
                              现代黑体
                            </button>
                            <button
                              type="button"
                              onClick={() => setReaderPrefs((p) => ({ ...p, fontStyle: 'serif' }))}
                              className={`py-1.5 rounded-lg border font-serif font-medium cursor-pointer ${
                                readerPrefs.fontStyle === 'serif'
                                  ? 'bg-[var(--ios-accent)] text-white border-[var(--ios-accent)]'
                                  : 'border-black/[0.08] dark:border-white/12 text-stone-700 dark:text-stone-300'
                              }`}
                            >
                              书刊宋体
                            </button>
                            <button
                              type="button"
                              onClick={() => setReaderPrefs((p) => ({ ...p, measure: 'standard' }))}
                              className={`py-1.5 rounded-lg border font-medium cursor-pointer ${
                                readerPrefs.measure === 'standard'
                                  ? 'bg-[var(--ios-accent)] text-white border-[var(--ios-accent)]'
                                  : 'border-black/[0.08] dark:border-white/12 text-stone-700 dark:text-stone-300'
                              }`}
                            >
                              标准窄栏 (65字)
                            </button>
                            <button
                              type="button"
                              onClick={() => setReaderPrefs((p) => ({ ...p, measure: 'wide' }))}
                              className={`py-1.5 rounded-lg border font-medium cursor-pointer ${
                                readerPrefs.measure === 'wide'
                                  ? 'bg-[var(--ios-accent)] text-white border-[var(--ios-accent)]'
                                  : 'border-black/[0.08] dark:border-white/12 text-stone-700 dark:text-stone-300'
                              }`}
                            >
                              宽屏舒展 (76字)
                            </button>
                          </div>
                        </div>

                        <div className="space-y-1.5">
                          <div className="font-semibold text-stone-600 dark:text-stone-300">
                            纸张底色
                          </div>
                          <div className="grid grid-cols-3 gap-1.5">
                            {(
                              [
                                { id: 'default', label: '象牙纸' },
                                { id: 'sepia', label: '暖宣纸' },
                                { id: 'sage', label: '护眼绿' },
                              ] as const
                            ).map((tone) => (
                              <button
                                key={tone.id}
                                type="button"
                                onClick={() =>
                                  setReaderPrefs((p) => ({ ...p, paperTone: tone.id }))
                                }
                                className={`py-1.5 rounded-lg border font-medium cursor-pointer ${
                                  readerPrefs.paperTone === tone.id
                                    ? 'bg-[var(--ios-accent)] text-white border-[var(--ios-accent)]'
                                    : 'border-black/[0.08] dark:border-white/12 text-stone-700 dark:text-stone-300'
                                }`}
                              >
                                {tone.label}
                              </button>
                            ))}
                          </div>
                        </div>

                        <label className="flex items-center justify-between pt-2 border-t border-black/[0.06] dark:border-white/10 cursor-pointer">
                          <span className="font-medium text-stone-700 dark:text-stone-300">
                            正文段落首行缩进两字
                          </span>
                          <input
                            type="checkbox"
                            checked={readerPrefs.indentParagraphs}
                            onChange={(e) =>
                              setReaderPrefs((p) => ({
                                ...p,
                                indentParagraphs: e.target.checked,
                              }))
                            }
                            className="accent-[var(--ios-accent)] w-4 h-4 cursor-pointer"
                          />
                        </label>
                      </div>
                    )}
                  </div>
                </div>

                {/* Hairline Reading Depth Progress Indicator */}
                <div className="h-[2px] w-full bg-stone-200/45 dark:bg-white/[0.06] shrink-0">
                  <div
                    className="h-full bg-[#991B1B] dark:bg-[#FCA5A5] transition-[width] duration-150"
                    style={{ width: `${readProgressPct}%` }}
                  />
                </div>

                {/* Spacious Editorial Broadsheet Reading Viewport */}
                <div
                  ref={readerScrollRef}
                  onScroll={handleReaderScroll}
                  onClick={() => {
                    if (showTypographyPopover) setShowTypographyPopover(false);
                  }}
                  className="flex-1 min-h-0 overflow-y-auto px-5 sm:px-9 md:px-14 lg:px-16 pt-6 sm:pt-9 md:pt-11 pb-24 select-text"
                >
                  <article className={`${measureClass} mx-auto space-y-6`}>
                    {/* 1. Editorial Kicker, Balanced Headline & Reading Telemetry */}
                    <header className="space-y-3 pb-5 border-b border-stone-300/65 dark:border-white/12">
                      <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-stone-500 dark:text-stone-400 tabular-nums">
                        <span
                          className={`font-bold ${
                            SOURCE_ACCENT_CLASS[activeArticle.sourceId] ||
                            'text-stone-800 dark:text-stone-200'
                          }`}
                        >
                          {activeArticle.sourceName}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span>{activeArticle.column}</span>
                        <span aria-hidden="true">·</span>
                        <span>{activeArticle.author}</span>
                        <span aria-hidden="true">·</span>
                        <span>{activeArticle.publishedAt}</span>
                        <span aria-hidden="true">·</span>
                        <span>约 {activeArticleMetrics.charCount} 字</span>
                        <span aria-hidden="true">·</span>
                        <span>阅读 {activeArticleMetrics.readMinutes} 分钟</span>
                      </div>

                      <h1 className="text-[22px] sm:text-[26px] md:text-[31px] font-serif font-bold text-stone-950 dark:text-stone-50 leading-[1.32] tracking-tight text-balance">
                        {activeArticle.title}
                      </h1>

                      {/* Inline Section Index for Long Essays */}
                      {sectionAnchors.length >= 2 && (
                        <nav
                          aria-label="文章小节索引"
                          className="pt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-stone-500 dark:text-stone-400"
                        >
                          <span className="font-medium text-stone-600 dark:text-stone-300 shrink-0">
                            本篇小节：
                          </span>
                          {sectionAnchors.map((sec, idx) => (
                            <button
                              key={sec.id}
                              type="button"
                              onClick={() => scrollToSectionHeading(sec.id)}
                              className="hover:text-stone-950 dark:hover:text-white hover:underline text-left cursor-pointer"
                            >
                              0{idx + 1}. {sec.text}
                            </button>
                          ))}
                        </nav>
                      )}
                    </header>

                    {/* 2. ORIGINAL FULL-TEXT ARTICLE BODY (DIRECTLY RENDERED FROM CLEAN CACHE / NATIVE FETCH) */}
                    {loadingArticleId === activeArticle.id && (
                      <div className="flex items-center gap-2 text-xs text-stone-500 dark:text-stone-400 py-1.5 px-3 rounded-lg bg-stone-100/80 dark:bg-white/[0.05]">
                        <RefreshCw className="w-3.5 h-3.5 animate-spin shrink-0" />
                        <span>正在直连采编并去噪完整原文，抓取后将自动缓存离线阅读...</span>
                      </div>
                    )}
                    <div
                      style={{ fontSize: `${readerPrefs.fontSize}px` }}
                      className={`space-y-5 text-stone-800 dark:text-stone-200 leading-[1.88] tracking-[0.01em] font-normal select-text ${bodyFontClass}`}
                    >
                      {renderedCleanHtml ? (
                        renderedCleanHtml
                      ) : activeArticle.paragraphs.length > 0 ? (
                        (() => {
                          let h2Counter = 0;
                          const displayParas: string[] = [];
                          for (const rawPara of activeArticle.paragraphs) {
                            const trimmedPara = rawPara.trim();
                            if (activeArticle.sourceId === 'zaobao') {
                              if (ZAOBAO_DISPLAY_TAIL_STOP_RE.test(trimmedPara)) break;
                              if (ZAOBAO_DISPLAY_TRAILING_TAG_RE.test(trimmedPara)) continue;
                            }
                            displayParas.push(rawPara);
                          }
                          return displayParas.map((para, idx) => {
                            if (para.startsWith('## ')) {
                              h2Counter += 1;
                              const headingText = para.replace(/^##\s*/, '');
                              return (
                                <h2
                                  key={idx}
                                  id={`op-sec-${h2Counter}`}
                                  className="text-[1.12em] sm:text-[1.18em] font-serif font-bold text-stone-950 dark:text-stone-50 pt-5 pb-1 leading-snug scroll-mt-4"
                                >
                                  {headingText}
                                </h2>
                              );
                            }
                            if (para.startsWith('> ')) {
                              return (
                                <blockquote
                                  key={idx}
                                  className="my-4 py-3 px-4 border-y border-stone-300/65 dark:border-white/12 text-stone-700 dark:text-stone-300 italic bg-black/[0.02] dark:bg-white/[0.03]"
                                >
                                  {para.replace(/^>\s*/, '')}
                                </blockquote>
                              );
                            }
                            return (
                              <p
                                key={idx}
                                className={
                                  readerPrefs.indentParagraphs ? 'indent-[2em]' : undefined
                                }
                              >
                                {para}
                              </p>
                            );
                          });
                        })()
                      ) : (
                        <div className="space-y-4">
                          <p>{activeArticle.summary}</p>
                        </div>
                      )}
                    </div>

                    {/* 3. POST-ARTICLE EDITORIAL SUMMARY & KEY TAKEAWAYS (STRICTLY BELOW FULL TEXT) */}
                    {(activeArticle.summary ||
                      (activeArticle.keyTakeaways &&
                        activeArticle.keyTakeaways.length > 0)) && (
                      <aside
                        aria-label="原文末编者导读与核心评论要点"
                        className="mt-12 pt-6 border-t border-stone-300/80 dark:border-white/15 space-y-5"
                      >
                        <div className="flex items-center justify-between text-xs text-stone-500 dark:text-stone-400">
                          <span className="font-serif font-bold text-sm text-stone-800 dark:text-stone-100">
                            全文终 · 编者导读与评论要点
                          </span>
                          <span className="tabular-nums">
                            {activeArticleMetrics.hasCachedFullText
                              ? '全文已离线缓存'
                              : activeArticle.tier === 'offline_archive'
                              ? '本地离线存档'
                              : '在线实时采集'}
                          </span>
                        </div>

                        {activeArticle.summary && (
                          <div className="space-y-1.5">
                            <div className="text-xs font-semibold text-stone-600 dark:text-stone-300">
                              导读评述
                            </div>
                            <p className="text-xs sm:text-[13.5px] text-stone-700 dark:text-stone-300 leading-relaxed">
                              {activeArticle.summary}
                            </p>
                          </div>
                        )}

                        {activeArticle.keyTakeaways &&
                          activeArticle.keyTakeaways.length > 0 && (
                            <div className="pt-4 border-t border-stone-200/80 dark:border-white/10 space-y-2">
                              <div className="text-xs font-semibold text-stone-600 dark:text-stone-300">
                                核心立论梳理
                              </div>
                              <ul className="space-y-2 text-xs sm:text-[13.5px] text-stone-700 dark:text-stone-300 leading-relaxed">
                                {activeArticle.keyTakeaways.map((pt, i) => (
                                  <li key={i} className="flex items-start gap-2.5">
                                    <span className="tabular-nums text-stone-400 font-semibold shrink-0">
                                      0{i + 1}.
                                    </span>
                                    <span>{pt}</span>
                                  </li>
                                ))}
                              </ul>
                            </div>
                          )}
                      </aside>
                    )}

                    {/* 4. Provenance & Continuous Prev/Next Navigation */}
                    <footer className="pt-5 border-t border-stone-200/80 dark:border-white/10 space-y-4">
                      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-stone-500 dark:text-stone-400">
                        <span>
                          信源归属：{activeSourceMeta?.publisher || activeArticle.sourceName} ·{' '}
                          {activeSourceMeta?.cadence || activeArticle.issueLabel}
                        </span>
                        {isSafeArticleUrl(activeArticle.sourceUrl) && (
                          <div className="flex items-center gap-3">
                            <button
                              type="button"
                              onClick={() => void hydrateArticleFullText(activeArticle, true)}
                              disabled={loadingArticleId === activeArticle.id}
                              className="inline-flex items-center gap-1 text-stone-700 dark:text-stone-300 hover:underline font-medium cursor-pointer disabled:opacity-50"
                            >
                              <RefreshCw
                                className={`w-3 h-3 ${
                                  loadingArticleId === activeArticle.id ? 'animate-spin' : ''
                                }`}
                              />
                              <span>重新抓取正文</span>
                            </button>
                            <a
                              href={activeArticle.sourceUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1 text-stone-800 dark:text-stone-200 hover:underline font-medium"
                            >
                              <span>查看原始发布页</span>
                              <ExternalLink className="w-3 h-3" />
                            </a>
                          </div>
                        )}
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2">
                        {prevArticle ? (
                          <button
                            type="button"
                            onClick={() => handleSelectArticle(prevArticle)}
                            className="p-3 rounded-lg border border-stone-200/90 dark:border-white/12 hover:bg-black/[0.03] dark:hover:bg-white/[0.05] text-left transition-colors cursor-pointer"
                          >
                            <div className="flex items-center gap-1 text-[11px] text-stone-400 mb-0.5">
                              <ChevronLeft className="w-3.5 h-3.5" />
                              <span>上一篇 · {SOURCE_SHORT_LABEL[prevArticle.sourceId]}</span>
                            </div>
                            <div className="text-xs font-serif font-semibold text-stone-900 dark:text-stone-100 truncate">
                              {prevArticle.title}
                            </div>
                          </button>
                        ) : (
                          <div />
                        )}

                        {nextArticle && (
                          <button
                            type="button"
                            onClick={() => handleSelectArticle(nextArticle)}
                            className="p-3 rounded-lg border border-stone-200/90 dark:border-white/12 hover:bg-black/[0.03] dark:hover:bg-white/[0.05] text-right transition-colors cursor-pointer"
                          >
                            <div className="flex items-center justify-end gap-1 text-[11px] text-stone-400 mb-0.5">
                              <span>{SOURCE_SHORT_LABEL[nextArticle.sourceId]} · 下一篇</span>
                              <ChevronRight className="w-3.5 h-3.5" />
                            </div>
                            <div className="text-xs font-serif font-semibold text-stone-900 dark:text-stone-100 truncate">
                              {nextArticle.title}
                            </div>
                          </button>
                        )}
                      </div>
                    </footer>
                  </article>
                </div>

                {/* Subtle Back-to-Top Control on Long Articles */}
                {showBackToTop && (
                  <button
                    type="button"
                    onClick={scrollReaderToTop}
                    aria-label="回到正文顶部"
                    title="回到顶部"
                    className="absolute right-4 bottom-4 z-20 inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-white/90 dark:bg-neutral-900/90 border border-stone-200/90 dark:border-white/15 text-xs font-medium text-stone-700 dark:text-stone-200 shadow-sm hover:bg-white dark:hover:bg-neutral-800 transition-opacity cursor-pointer"
                  >
                    <ArrowUp className="w-3.5 h-3.5" />
                    <span className="hidden sm:inline">顶部</span>
                  </button>
                )}
              </>
            )}
          </div>
        </section>
      </div>
    </div>
  );
};
