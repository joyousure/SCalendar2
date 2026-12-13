import React, { useState, useMemo, useEffect, useRef } from 'react';
import {
  Scale,
  Search,
  X,
  Bookmark,
  Copy,
  Check,
  ChevronRight,
  BookOpen,
  Gavel,
  DownloadCloud,
  Clock,
  ArrowUpRight,
  Database,
  RefreshCw,
  HardDrive,
  PanelLeftClose,
  PanelLeftOpen,
  ArrowUp,
} from 'lucide-react';
import { CircleBackButton, CircleCloseButton } from './IosNavChrome';
import { AppSettings } from '../types/calendar';
import { isRtlLanguage } from '../utils/i18n';
import { getLawsI18n } from '../utils/fabModalI18n';
import { getLawsExtraI18n } from '../utils/lawsExploreExtraI18n';
import { useSearchHistory } from '../utils/searchHistory';
import { SearchHistoryBar } from './SearchHistoryBar';
import { triggerHaptic } from '../utils/haptics';
import { readStorageJson, writeStorageJson } from '../utils/storage';
import {
  syncAndLoadLawsPackIdb,
  saveFullLawsCorpusIdb,
  loadFullLawsCorpusIdb,
  loadRemoteLawsPackIdb,
  harvestAndCacheLawsIdb,
  fetchSingleLawTextWithFallback,
  saveLawFullTextIdb,
  getAllLawFullTextsIdb,
  loadLawsBookmarksIdb,
  saveLawsBookmarksIdb,
  loadLawsRecentIdb,
  saveLawsRecentIdb,
  loadLawsUiStateIdb,
  saveLawsUiStateIdb,
  requestPersistentStorage,
  getOfflineStorageReport,
  OfflineStorageReport,
  LawsFullCorpusPayload,
} from '../utils/offlineDb';
import { BACK_PRIORITY, useSystemBackLayer } from '../utils/systemBack';
import {
  LEGAL_SCENARIOS,
  LawCategory,
  LawScenarioId,
  LawDocument,
  LawArticle,
  JudicialCase,
  matchesArticleNumberQuery,
  arabicToChineseNumeral,
  parseLawMarkdownBlocks,
} from '../data/lawsData';
import {
  COMPLETE_LAW_DOCUMENTS,
  COMPLETE_JUDICIAL_CASES,
  COMPLETE_LEGAL_TIMEFRAMES,
  HarvestedLawsPack,
} from '../data/lawsExpandedPack';

function formatLawBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 KB';
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export interface LawsInitialTarget {
  lawId?: string;
  articleId?: string;
  caseId?: string;
  category?: Exclude<LawCategory, 'cases'>;
  seq: number;
}

interface LawsModalProps {
  isOpen: boolean;
  onClose: () => void;
  settings: AppSettings;
  initialTarget?: LawsInitialTarget | null;
  embedded?: boolean;
}

type LawsModeTab = 'statutes' | 'cases' | 'timeframes' | 'bookmarks';
type LawFontScale = 14 | 16 | 18;

const BOOKMARKS_KEY = 'laws_bookmarks_v1';
const RECENT_STATUTES_KEY = 'laws_recent_statutes_v1';
const FULL_TEXT_CACHE_KEY = 'laws_fulltext_cache_v1';
const FONT_SCALE_KEY = 'laws_reader_font_scale_v1';

interface SavedLawBookmarks {
  statuteIds: string[];
  articleKeys: string[]; // `${lawId}:${articleId}`
  caseIds: string[];
}

interface CachedFullTextEntry {
  text: string;
  cachedAt: number;
}

const DEFAULT_BOOKMARKS: SavedLawBookmarks = {
  statuteIds: [],
  articleKeys: [],
  caseIds: [],
};

function highlightMatch(text: string, query: string): React.ReactNode {
  const clean = query.trim();
  if (!clean) return text;
  const escaped = clean.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const re = new RegExp(`(${escaped})`, 'gi');
  const parts = text.split(re);
  if (parts.length <= 1) return text;
  return parts.map((part, idx) =>
    part.toLowerCase() === clean.toLowerCase() ? (
      <mark
        key={idx}
        className="px-0.5 rounded bg-amber-300/60 dark:bg-amber-400/35 text-stone-950 dark:text-amber-100 font-semibold"
      >
        {part}
      </mark>
    ) : (
      <React.Fragment key={idx}>{part}</React.Fragment>
    )
  );
}

export const LawsModal: React.FC<LawsModalProps> = ({
  isOpen,
  onClose,
  settings,
  initialTarget,
  embedded = false,
}) => {
  const ui = getLawsI18n(settings.language);
  const extra = getLawsExtraI18n(settings.language);
  const isRtl = isRtlLanguage(settings.language);
  const hapticsEnabled = settings.enableHaptics !== false;
  const lawsSearchHistory = useSearchHistory('laws');

  const [modeTab, setModeTab] = useState<LawsModeTab>('statutes');
  const [category, setCategory] = useState<Exclude<LawCategory, 'cases'>>('all');
  const [scenario, setScenario] = useState<LawScenarioId>('all');
  const [searchQuery, setSearchQuery] = useState('');

  const [selectedLaw, setSelectedLaw] = useState<LawDocument | null>(null);
  const [selectedCase, setSelectedCase] = useState<JudicialCase | null>(null);
  const [inStatuteQuery, setInStatuteQuery] = useState('');
  const [selectedChapter, setSelectedChapter] = useState<string>('ALL');
  const [focusedArticleId, setFocusedArticleId] = useState<string | null>(null);

  // Archival reading UX state
  const [showVaultDrawer, setShowVaultDrawer] = useState(false);
  const [isChapterRailOpen, setIsChapterRailOpen] = useState(true);
  const [fontScale, setFontScale] = useState<LawFontScale>(() => {
    try {
      const raw = Number(localStorage.getItem(FONT_SCALE_KEY));
      if (raw === 14 || raw === 16 || raw === 18) return raw;
    } catch {}
    return 16;
  });
  const [showBackToTop, setShowBackToTop] = useState(false);

  const focusedArticleRef = useRef<HTMLDivElement | null>(null);
  const detailScrollRef = useRef<HTMLDivElement | null>(null);

  const [bookmarks, setBookmarks] = useState<SavedLawBookmarks>(() => {
    const saved = readStorageJson<SavedLawBookmarks>(
      BOOKMARKS_KEY,
      (val): val is SavedLawBookmarks =>
        Boolean(val) &&
        typeof val === 'object' &&
        Array.isArray((val as SavedLawBookmarks).statuteIds) &&
        Array.isArray((val as SavedLawBookmarks).articleKeys) &&
        Array.isArray((val as SavedLawBookmarks).caseIds)
    );
    return saved || DEFAULT_BOOKMARKS;
  });

  const [recentStatuteIds, setRecentStatuteIds] = useState<string[]>(() => {
    return (
      readStorageJson<string[]>(
        RECENT_STATUTES_KEY,
        (val): val is string[] =>
          Array.isArray(val) && val.every((item) => typeof item === 'string')
      ) ?? []
    );
  });

  const [fullTextCache, setFullTextCache] = useState<Record<string, CachedFullTextEntry>>(() => {
    return (
      readStorageJson<Record<string, CachedFullTextEntry>>(
        FULL_TEXT_CACHE_KEY,
        (val): val is Record<string, CachedFullTextEntry> =>
          Boolean(val) && typeof val === 'object' && !Array.isArray(val)
      ) ?? {}
    );
  });

  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [showFullMarkdown, setShowFullMarkdown] = useState(false);
  const [isLoadingFull, setIsLoadingFull] = useState(false);
  const [fullLoadNotice, setFullLoadNotice] = useState<string | null>(null);

  const [idbLawsCorpus, setIdbLawsCorpus] = useState<LawsFullCorpusPayload>(() => ({
    laws: COMPLETE_LAW_DOCUMENTS,
    cases: COMPLETE_JUDICIAL_CASES,
    timeframes: COMPLETE_LEGAL_TIMEFRAMES,
  }));
  const [remoteLawsPack, setRemoteLawsPack] = useState<HarvestedLawsPack | null>(null);
  const [storageReport, setStorageReport] = useState<OfflineStorageReport | null>(null);
  const [isBatchHarvesting, setIsBatchHarvesting] = useState(false);
  const [harvestProgress, setHarvestProgress] = useState<{
    done: number;
    total: number;
    title: string;
  } | null>(null);
  const [harvestBanner, setHarvestBanner] = useState<string | null>(null);

  const idbLawsHydratedRef = useRef(false);
  const isZh = settings.language === 'zh-CN' || settings.language === 'zh-TW';

  useEffect(() => {
    try {
      localStorage.setItem(FONT_SCALE_KEY, String(fontScale));
    } catch {}
  }, [fontScale]);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      await requestPersistentStorage();
      const baseCorpus: LawsFullCorpusPayload = {
        laws: COMPLETE_LAW_DOCUMENTS,
        cases: COMPLETE_JUDICIAL_CASES,
        timeframes: COMPLETE_LEGAL_TIMEFRAMES,
      };
      await Promise.all([
        syncAndLoadLawsPackIdb({
          laws: baseCorpus.laws,
          caseCount: baseCorpus.cases.length,
          timeframeCount: baseCorpus.timeframes.length,
        }),
        saveFullLawsCorpusIdb(baseCorpus),
      ]);

      // Migrate any legacy localStorage full texts into IndexedDB indefinitely
      for (const [legacyId, entry] of Object.entries(fullTextCache)) {
        if (entry?.text) {
          void saveLawFullTextIdb(legacyId, entry.text);
        }
      }

      const [
        cachedCorpus,
        cachedRemote,
        idbBookmarks,
        idbRecent,
        idbFullTexts,
        idbUiState,
        report,
      ] = await Promise.all([
        loadFullLawsCorpusIdb(),
        loadRemoteLawsPackIdb(),
        loadLawsBookmarksIdb(),
        loadLawsRecentIdb(),
        getAllLawFullTextsIdb(),
        loadLawsUiStateIdb(),
        getOfflineStorageReport(),
      ]);

      if (cancelled) return;
      const mergedCorpus: LawsFullCorpusPayload =
        cachedCorpus && cachedCorpus.laws?.length >= baseCorpus.laws.length
          ? cachedCorpus
          : baseCorpus;
      setIdbLawsCorpus(mergedCorpus);
      if (cachedRemote) {
        setRemoteLawsPack(cachedRemote);
      }

      if (idbBookmarks) {
        setBookmarks((prev) => ({
          statuteIds: Array.from(new Set([...prev.statuteIds, ...idbBookmarks.statuteIds])),
          articleKeys: Array.from(new Set([...prev.articleKeys, ...idbBookmarks.articleKeys])),
          caseIds: Array.from(new Set([...prev.caseIds, ...idbBookmarks.caseIds])),
        }));
      } else {
        void saveLawsBookmarksIdb(bookmarks);
      }
      if (idbRecent && idbRecent.length > 0) {
        setRecentStatuteIds((prev) =>
          Array.from(new Set([...prev, ...idbRecent])).slice(0, 6)
        );
      }
      if (Object.keys(idbFullTexts).length > 0) {
        setFullTextCache((prev) => ({ ...idbFullTexts, ...prev }));
      }
      if (idbUiState && !initialTarget) {
        setModeTab(idbUiState.modeTab);
        setCategory(idbUiState.category);
        setScenario(idbUiState.scenario);
        if (idbUiState.lastLawId) {
          const allDocs = [...mergedCorpus.laws, ...(cachedRemote?.extraDocuments || [])];
          const found = allDocs.find((d) => d.id === idbUiState.lastLawId);
          if (found) {
            setSelectedLaw(found);
            setShowFullMarkdown(Boolean(idbUiState.showFullMarkdown && idbFullTexts[found.id]));
          }
        }
      }
      setStorageReport(report);
      idbLawsHydratedRef.current = true;
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    writeStorageJson(BOOKMARKS_KEY, bookmarks);
    if (idbLawsHydratedRef.current) {
      void saveLawsBookmarksIdb(bookmarks);
    }
  }, [bookmarks]);

  useEffect(() => {
    writeStorageJson(RECENT_STATUTES_KEY, recentStatuteIds);
    if (idbLawsHydratedRef.current) {
      void saveLawsRecentIdb(recentStatuteIds);
    }
  }, [recentStatuteIds]);

  useEffect(() => {
    if (!idbLawsHydratedRef.current) return;
    const timer = window.setTimeout(() => {
      void saveLawsUiStateIdb({
        modeTab,
        category,
        scenario,
        lastLawId: selectedLaw?.id ?? null,
        showFullMarkdown,
      });
    }, 240);
    return () => window.clearTimeout(timer);
  }, [modeTab, category, scenario, selectedLaw, showFullMarkdown]);

  useEffect(() => {
    // Keep lightweight index in localStorage; IndexedDB holds all statute full texts indefinitely
    const keys = Object.keys(fullTextCache);
    if (keys.length <= 5) {
      writeStorageJson(FULL_TEXT_CACHE_KEY, fullTextCache);
    } else {
      const trimmed: Record<string, CachedFullTextEntry> = {};
      keys
        .sort((a, b) => fullTextCache[b].cachedAt - fullTextCache[a].cachedAt)
        .slice(0, 5)
        .forEach((k) => {
          trimmed[k] = fullTextCache[k];
        });
      writeStorageJson(FULL_TEXT_CACHE_KEY, trimmed);
    }
  }, [fullTextCache]);

  // Register inner detail layer so system Back returns from statute/case view to the list
  useSystemBackLayer(
    isOpen && Boolean(selectedLaw || selectedCase),
    () => {
      setSelectedLaw(null);
      setSelectedCase(null);
      setShowFullMarkdown(false);
      setFullLoadNotice(null);
      setFocusedArticleId(null);
    },
    BACK_PRIORITY.NESTED_MODAL,
    'laws-detail-view'
  );

  useEffect(() => {
    if (!isOpen) {
      setSelectedLaw(null);
      setSelectedCase(null);
      setShowFullMarkdown(false);
      setFullLoadNotice(null);
      setInStatuteQuery('');
      setSelectedChapter('ALL');
      setFocusedArticleId(null);
      setShowBackToTop(false);
    }
  }, [isOpen]);

  useEffect(() => {
    if (detailScrollRef.current) {
      detailScrollRef.current.scrollTop = 0;
    }
    setShowBackToTop(false);
  }, [selectedLaw?.id, selectedCase?.id, showFullMarkdown]);

  useEffect(() => {
    if (!focusedArticleId || !selectedLaw) return;
    const timer = window.setTimeout(() => {
      focusedArticleRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }, 60);
    return () => window.clearTimeout(timer);
  }, [focusedArticleId, selectedLaw]);

  const allLawDocuments = useMemo(() => {
    const seen = new Set<string>();
    const out: LawDocument[] = [];
    for (const d of [...idbLawsCorpus.laws, ...(remoteLawsPack?.extraDocuments || [])]) {
      if (seen.has(d.id)) continue;
      seen.add(d.id);
      out.push(d);
    }
    return out;
  }, [idbLawsCorpus.laws, remoteLawsPack]);

  const allJudicialCases = idbLawsCorpus.cases;
  const allLegalTimeframes = idbLawsCorpus.timeframes;

  useEffect(() => {
    if (!isOpen || !initialTarget) return;
    if (initialTarget.lawId) {
      const targetDoc = allLawDocuments.find((d) => d.id === initialTarget.lawId);
      if (targetDoc) {
        setModeTab('statutes');
        setSelectedCase(null);
        setSelectedLaw(targetDoc);
        setShowFullMarkdown(false);
        setFullLoadNotice(initialTarget.articleId ? extra.jumpToArticleLabel : null);
        setInStatuteQuery('');
        setSelectedChapter('ALL');
        setFocusedArticleId(initialTarget.articleId ?? null);
        setRecentStatuteIds((prev) =>
          [targetDoc.id, ...prev.filter((id) => id !== targetDoc.id)].slice(0, 4)
        );
        return;
      }
    }
    if (initialTarget.caseId) {
      const targetCase = allJudicialCases.find((c) => c.id === initialTarget.caseId);
      if (targetCase) {
        setModeTab('cases');
        setSelectedLaw(null);
        setSelectedCase(targetCase);
        setFocusedArticleId(null);
        return;
      }
    }
    if (initialTarget.category) {
      setSelectedLaw(null);
      setSelectedCase(null);
      setModeTab('statutes');
      setCategory(initialTarget.category);
    }
  }, [isOpen, initialTarget, extra.jumpToArticleLabel, allLawDocuments, allJudicialCases]);

  const recordSearchQuery = (q: string) => {
    const clean = q.trim();
    if (!clean || clean.length < 2) return;
    lawsSearchHistory.recordQuery(clean);
  };

  const openStatute = (doc: LawDocument, focusArticleId?: string | null) => {
    if (searchQuery.trim().length >= 2) {
      lawsSearchHistory.recordQuery(searchQuery);
    }
    setSelectedCase(null);
    setSelectedLaw(doc);
    setShowFullMarkdown(false);
    setFullLoadNotice(focusArticleId ? extra.jumpToArticleLabel : null);
    setInStatuteQuery('');
    setSelectedChapter('ALL');
    setFocusedArticleId(focusArticleId ?? null);
    setRecentStatuteIds((prev) => [doc.id, ...prev.filter((id) => id !== doc.id)].slice(0, 4));
  };

  const openCase = (c: JudicialCase) => {
    if (searchQuery.trim().length >= 2) {
      lawsSearchHistory.recordQuery(searchQuery);
    }
    setSelectedLaw(null);
    setSelectedCase(c);
    setFocusedArticleId(null);
  };

  const matchedStatutes = useMemo(() => {
    if (modeTab === 'bookmarks') {
      return allLawDocuments.filter(
        (doc) =>
          bookmarks.statuteIds.includes(doc.id) ||
          bookmarks.articleKeys.some((k) => k.startsWith(`${doc.id}:`))
      );
    }
    const cleanQ = searchQuery.trim().toLowerCase();
    const numMatch = cleanQ.match(/第?\s*(\d+)\s*条?/);
    const numeric = numMatch ? numMatch[1] : null;
    const zhNum = numeric ? arabicToChineseNumeral(numeric) : null;

    return allLawDocuments.filter((doc) => {
      if (category !== 'all' && doc.category !== category) return false;
      if (scenario !== 'all' && !doc.scenarios.includes(scenario)) return false;
      if (!cleanQ) return true;
      const hayDoc = `${doc.title} ${doc.shortTitle} ${doc.authority} ${doc.tags.join(' ')}`.toLowerCase();
      if (hayDoc.includes(cleanQ)) return true;
      if (
        doc.articles.some((art) => {
          const artText = `${art.chapter} ${art.number} ${art.summary} ${art.content}`.toLowerCase();
          if (artText.includes(cleanQ)) return true;
          if (numeric && (art.number.includes(numeric) || (zhNum && art.number.includes(zhNum)))) {
            return true;
          }
          return false;
        })
      ) {
        return true;
      }
      const cached = fullTextCache[doc.id];
      return Boolean(cached && cached.text.toLowerCase().includes(cleanQ));
    });
  }, [modeTab, bookmarks, searchQuery, category, scenario, allLawDocuments, fullTextCache]);

  const matchedCases = useMemo(() => {
    if (modeTab === 'bookmarks') {
      return allJudicialCases.filter((c) => bookmarks.caseIds.includes(c.id));
    }
    const clean = searchQuery.trim().toLowerCase();
    return allJudicialCases.filter((item) => {
      if (scenario !== 'all' && !item.scenarios.includes(scenario)) return false;
      if (!clean) return true;
      const hay = `${item.title} ${item.caseNumber} ${item.court} ${item.category} ${item.tags.join(' ')} ${item.facts} ${item.holding} ${item.relatedArticles.join(' ')}`.toLowerCase();
      return hay.includes(clean);
    });
  }, [modeTab, bookmarks, searchQuery, scenario, allJudicialCases]);

  const matchedTimeframes = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return allLegalTimeframes.filter((tf) => {
      if (scenario !== 'all' && tf.scenario !== scenario) return false;
      if (category !== 'all' && tf.category !== category) return false;
      if (!q) return true;
      return `${tf.title} ${tf.duration} ${tf.basisArticle} ${tf.detail}`.toLowerCase().includes(q);
    });
  }, [searchQuery, scenario, category, allLegalTimeframes]);

  const bookmarkedArticleEntries = useMemo(() => {
    const list: { key: string; law: LawDocument; article: LawArticle }[] = [];
    for (const key of bookmarks.articleKeys) {
      const [lawId, articleId] = key.split(':');
      const law = allLawDocuments.find((d) => d.id === lawId);
      const article = law?.articles.find((a) => a.id === articleId);
      if (law && article) {
        list.push({ key, law, article });
      }
    }
    return list;
  }, [bookmarks.articleKeys, allLawDocuments]);

  const recentStatutes = useMemo(
    () =>
      recentStatuteIds
        .map((id) => allLawDocuments.find((d) => d.id === id))
        .filter((d): d is LawDocument => Boolean(d)),
    [recentStatuteIds, allLawDocuments]
  );

  const selectedLawChapters = useMemo(() => {
    if (!selectedLaw) return [];
    const seen = new Set<string>();
    const chapters: string[] = [];
    for (const art of selectedLaw.articles) {
      if (!seen.has(art.chapter)) {
        seen.add(art.chapter);
        chapters.push(art.chapter);
      }
    }
    return chapters;
  }, [selectedLaw]);

  const filteredSelectedArticles = useMemo(() => {
    if (!selectedLaw) return [];
    const activeFilter = inStatuteQuery.trim() || searchQuery.trim();
    return selectedLaw.articles
      .filter((art) => {
        if (selectedChapter !== 'ALL' && art.chapter !== selectedChapter) return false;
        if (!inStatuteQuery.trim()) return true;
        const q = inStatuteQuery.trim().toLowerCase();
        return (
          matchesArticleNumberQuery(art.number, q) ||
          art.chapter.toLowerCase().includes(q) ||
          art.summary.toLowerCase().includes(q) ||
          art.content.toLowerCase().includes(q)
        );
      })
      .sort((a, b) => {
        if (!activeFilter) return 0;
        const aMatch = matchesArticleNumberQuery(a.number, activeFilter) ? 1 : 0;
        const bMatch = matchesArticleNumberQuery(b.number, activeFilter) ? 1 : 0;
        return bMatch - aMatch;
      });
  }, [selectedLaw, selectedChapter, inStatuteQuery, searchQuery]);

  const parsedMarkdownBlocks = useMemo(() => {
    if (!selectedLaw || !showFullMarkdown) return [];
    const entry = fullTextCache[selectedLaw.id];
    if (!entry) return [];
    return parseLawMarkdownBlocks(entry.text, inStatuteQuery || searchQuery);
  }, [selectedLaw, showFullMarkdown, fullTextCache, inStatuteQuery, searchQuery]);

  const markdownSectionLinks = useMemo(() => {
    if (!showFullMarkdown || parsedMarkdownBlocks.length === 0) return [];
    const out: Array<{ id: string; text: string }> = [];
    parsedMarkdownBlocks.forEach((b, idx) => {
      if (b.type === 'h2') {
        out.push({ id: `law-md-h2-${idx}`, text: b.text });
      }
    });
    return out;
  }, [showFullMarkdown, parsedMarkdownBlocks]);

  if (!isOpen) return null;

  const copyText = (id: string, text: string) => {
    if (typeof navigator !== 'undefined' && navigator.clipboard) {
      navigator.clipboard.writeText(text).catch(() => {});
    }
    triggerHaptic('success', hapticsEnabled);
    setCopiedId(id);
    window.setTimeout(() => {
      setCopiedId((prev) => (prev === id ? null : prev));
    }, 1800);
  };

  const toggleStatuteBookmark = (lawId: string) => {
    triggerHaptic('selection', hapticsEnabled);
    setBookmarks((prev) => {
      const exists = prev.statuteIds.includes(lawId);
      return {
        ...prev,
        statuteIds: exists
          ? prev.statuteIds.filter((id) => id !== lawId)
          : [...prev.statuteIds, lawId],
      };
    });
  };

  const toggleArticleBookmark = (lawId: string, articleId: string) => {
    const key = `${lawId}:${articleId}`;
    triggerHaptic('selection', hapticsEnabled);
    setBookmarks((prev) => {
      const exists = prev.articleKeys.includes(key);
      return {
        ...prev,
        articleKeys: exists
          ? prev.articleKeys.filter((k) => k !== key)
          : [...prev.articleKeys, key],
      };
    });
  };

  const toggleCaseBookmark = (caseId: string) => {
    triggerHaptic('selection', hapticsEnabled);
    setBookmarks((prev) => {
      const exists = prev.caseIds.includes(caseId);
      return {
        ...prev,
        caseIds: exists
          ? prev.caseIds.filter((id) => id !== caseId)
          : [...prev.caseIds, caseId],
      };
    });
  };

  const resolveCitationDynamic = (citation: string) => {
    const titleMatch = citation.match(/《([^》]+)》/);
    const targetTitle = titleMatch ? titleMatch[1] : citation;
    const lawDoc =
      allLawDocuments.find(
        (doc) =>
          doc.title === targetTitle ||
          doc.shortTitle === targetTitle ||
          doc.title.includes(targetTitle) ||
          targetTitle.includes(doc.shortTitle)
      ) || null;
    if (!lawDoc) return null;
    const artMatch = citation.match(
      /第([0-9一二三四五六七八九十百千万]+条(?:之[一二三四五六七八九十]+)?)/
    );
    const articleNumberHint = artMatch ? `第${artMatch[1]}` : null;
    const article = articleNumberHint
      ? lawDoc.articles.find(
          (a) =>
            a.number === articleNumberHint ||
            matchesArticleNumberQuery(a.number, articleNumberHint)
        ) || null
      : null;
    return { lawDoc, article, articleNumberHint };
  };

  const handleLoadFullLawRef = async (law: LawDocument) => {
    if (fullTextCache[law.id]) {
      setShowFullMarkdown(true);
      setFullLoadNotice(ui.fullTextLoadedLabel);
      return;
    }
    if (settings.offlineMode) {
      setFullLoadNotice(ui.offlineFullNotice);
      return;
    }
    setIsLoadingFull(true);
    setFullLoadNotice(null);
    try {
      const markdown = await fetchSingleLawTextWithFallback(law.lawRefPath);
      if (!markdown) throw new Error('Unavailable');
      await saveLawFullTextIdb(law.id, markdown);
      setFullTextCache((prev) => ({
        ...prev,
        [law.id]: { text: markdown, cachedAt: Date.now() },
      }));
      const rep = await getOfflineStorageReport();
      setStorageReport(rep);
      setShowFullMarkdown(true);
      setFullLoadNotice(ui.fullTextLoadedLabel);
    } catch {
      setFullLoadNotice(ui.fullTextFailedNotice);
    } finally {
      setIsLoadingFull(false);
    }
  };

  const handleBatchHarvestAllLaws = async () => {
    if (isBatchHarvesting) return;
    triggerHaptic('selection', hapticsEnabled);
    setIsBatchHarvesting(true);
    setHarvestBanner(null);
    setHarvestProgress({
      done: Object.keys(fullTextCache).length,
      total: allLawDocuments.length,
      title: '',
    });
    try {
      const res = await harvestAndCacheLawsIdb(
        idbLawsCorpus.laws,
        true,
        (done, total, title) => {
          setHarvestProgress({ done, total, title });
        }
      );
      if (Object.keys(res.newFullTexts).length > 0) {
        setFullTextCache(res.newFullTexts);
      }
      if (res.remotePack) {
        setRemoteLawsPack(res.remotePack);
      }
      const rep = await getOfflineStorageReport();
      setStorageReport(rep);
      triggerHaptic('success', hapticsEnabled);
      setHarvestBanner(
        isZh
          ? `已完成法库离线同步并写入 IndexedDB：共缓存 ${res.cachedCount} 部完整法规全文（含 ${res.remotePack?.extraDocuments.length ?? 0} 部 LawRefBook 新增法规）`
          : `Harvested & cached ${res.cachedCount} full statute texts into IndexedDB`
      );
    } catch {
      setHarvestBanner(
        isZh
          ? '当前处于离线或网络受限状态，已保留本地 IndexedDB 内现有法库全文与精选法条。'
          : 'Offline mode: existing IndexedDB full texts & core statutes remain available.'
      );
    } finally {
      setIsBatchHarvesting(false);
      setHarvestProgress(null);
    }
  };

  const handleCitationJump = (citationText: string) => {
    const resolved = resolveCitationDynamic(citationText);
    if (!resolved) return;
    triggerHaptic('selection', hapticsEnabled);
    openStatute(resolved.lawDoc, resolved.article?.id ?? null);
    if (!resolved.article && resolved.articleNumberHint) {
      setInStatuteQuery(resolved.articleNumberHint);
    }
  };

  const handleTimeframeJump = (lawId: string, basisArticle: string) => {
    const doc = allLawDocuments.find((d) => d.id === lawId);
    if (!doc) return;
    const match = doc.articles.find(
      (a) => a.number === basisArticle || matchesArticleNumberQuery(a.number, basisArticle)
    );
    triggerHaptic('selection', hapticsEnabled);
    openStatute(doc, match?.id ?? null);
  };

  const cycleFontScale = () => {
    triggerHaptic('selection', hapticsEnabled);
    setFontScale((prev) => (prev === 14 ? 16 : prev === 16 ? 18 : 14));
  };

  const handleDetailScroll = () => {
    const el = detailScrollRef.current;
    if (!el) return;
    setShowBackToTop(el.scrollTop > 320);
  };

  const scrollDetailToTop = () => {
    detailScrollRef.current?.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const scrollToMarkdownSection = (anchorId: string) => {
    const el = document.getElementById(anchorId);
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  };

  const isStatuteSaved = (lawId: string) => bookmarks.statuteIds.includes(lawId);
  const isArticleSaved = (lawId: string, articleId: string) =>
    bookmarks.articleKeys.includes(`${lawId}:${articleId}`);
  const isCaseSaved = (caseId: string) => bookmarks.caseIds.includes(caseId);

  const totalBookmarkCount =
    bookmarks.statuteIds.length + bookmarks.articleKeys.length + bookmarks.caseIds.length;
  const cachedFullTextCount = Object.keys(fullTextCache).length;
  const isDetailView = Boolean(selectedLaw || selectedCase);
  const hasActiveFilters = category !== 'all' || scenario !== 'all' || searchQuery.trim() !== '';

  const innerContent = (
    <div
      dir={isRtl ? 'rtl' : 'ltr'}
      onClick={embedded ? undefined : (e) => e.stopPropagation()}
      className={
        embedded
          ? 'flex-1 flex flex-col h-full min-h-0 bg-[#F2F2F7] dark:bg-black text-neutral-900 dark:text-neutral-100 overflow-hidden'
          : 'w-full sm:max-w-5xl lg:max-w-6xl h-[calc(100dvh-1rem-env(safe-area-inset-top)-env(safe-area-inset-bottom))] max-h-[calc(100dvh-1rem-env(safe-area-inset-top)-env(safe-area-inset-bottom))] sm:h-[90vh] sm:max-h-[calc(100dvh-2rem-env(safe-area-inset-top)-env(safe-area-inset-bottom))] flex flex-col bg-[#F2F2F7] dark:bg-black text-neutral-900 dark:text-neutral-100 rounded-t-3xl sm:rounded-2xl border border-black/[0.08] dark:border-white/[0.08] shadow-2xl overflow-hidden animate-modal-sheet'
      }
    >
        {/* 1. Liquid Glass Top Header */}
        <header
          className={`shrink-0 px-4 sm:px-6 pb-3 bg-white/80 dark:bg-[#1C1C1E]/85 backdrop-blur-2xl backdrop-saturate-180 border-b border-black/[0.06] dark:border-white/[0.08] flex items-center justify-between gap-3 ${
            embedded ? 'pt-[max(0.75rem,var(--safe-top,env(safe-area-inset-top)))]' : 'pt-3'
          }`}
        >
          <div className="flex items-center gap-2.5 min-w-0">
            {embedded && (
              <CircleBackButton
                onClick={onClose}
                ariaLabel={ui.close}
              />
            )}
            <div className="flex items-baseline gap-3 min-w-0">
              <h2 className="text-base sm:text-lg font-serif font-bold tracking-tight text-neutral-950 dark:text-neutral-50 flex items-center gap-2 min-w-0 truncate">
                <Scale className="w-4 h-4 text-[var(--ios-accent)] shrink-0 stroke-[1.75]" />
                <span className="truncate">{ui.title}</span>
              </h2>
              <span className="hidden md:inline text-xs text-neutral-500 dark:text-neutral-400 tabular-nums shrink-0">
                {allLawDocuments.length} {isZh ? '部法规' : 'statutes'} · {allJudicialCases.length}{' '}
                {isZh ? '宗判例' : 'cases'}
              </span>
            </div>
          </div>

          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
            {!isDetailView && (
              <button
                type="button"
                onClick={() => setShowVaultDrawer((v) => !v)}
                aria-label={isZh ? '离线法库存储' : 'Offline Statute Vault'}
                title={
                  isZh
                    ? `IndexedDB 离线法库 (${cachedFullTextCount}/${allLawDocuments.length})`
                    : `Offline Vault (${cachedFullTextCount}/${allLawDocuments.length})`
                }
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-full transition-colors cursor-pointer tabular-nums whitespace-nowrap ${
                  showVaultDrawer || isBatchHarvesting
                    ? 'bg-[var(--ios-accent)] text-white shadow-[0_2px_8px_var(--ios-accent-ring)]'
                    : 'bg-black/[0.05] dark:bg-white/[0.08] text-neutral-800 dark:text-neutral-100 hover:bg-black/[0.09] dark:hover:bg-white/[0.12]'
                }`}
              >
                <Database
                  className={`w-3.5 h-3.5 shrink-0 stroke-[1.75] ${isBatchHarvesting ? 'animate-pulse' : ''}`}
                />
                <span className="hidden sm:inline">{isZh ? '离线法库' : 'Vault'}</span>
                <span className="text-[11px] opacity-80">
                  {cachedFullTextCount}/{allLawDocuments.length}
                </span>
              </button>
            )}

            {!embedded && (
              <CircleCloseButton
                dataBack={!isDetailView}
                onClick={onClose}
                ariaLabel={ui.close}
              />
            )}
          </div>
        </header>

        {/* Expandable IndexedDB Offline Vault & LawRefBook Sync Drawer */}
        {!isDetailView && (showVaultDrawer || isBatchHarvesting || Boolean(harvestBanner)) && (
          <div className="shrink-0 px-4 sm:px-6 py-3 border-b border-black/[0.06] dark:border-white/[0.08] bg-white dark:bg-[#1C1C1E] text-xs space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2.5">
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-neutral-600 dark:text-neutral-300 tabular-nums">
                <span className="font-semibold text-neutral-900 dark:text-neutral-100">
                  {isZh
                    ? 'IndexedDB 离线法库与 LawRefBook 全文存储'
                    : 'IndexedDB Offline Statute Vault'}
                </span>
                <span>
                  {isZh ? '已缓存全文' : 'Full Texts'}:{' '}
                  <strong className="text-neutral-900 dark:text-neutral-100">
                    {cachedFullTextCount} / {allLawDocuments.length}
                  </strong>
                </span>
                <span>
                  {isZh ? '法库容量' : 'IDB Size'}:{' '}
                  <strong className="text-neutral-900 dark:text-neutral-100">
                    {formatLawBytes(
                      (storageReport?.lawsPackBytes ?? 0) + (storageReport?.lawsFullTextBytes ?? 0)
                    )}
                  </strong>
                </span>
                {remoteLawsPack && remoteLawsPack.catalogCount > 0 && (
                  <span>
                    LawRefBook {remoteLawsPack.catalogCount} {isZh ? '部索引' : 'indexed'}
                  </span>
                )}
                {storageReport?.persisted && (
                  <span className="text-emerald-700 dark:text-emerald-400 font-medium inline-flex items-center gap-1">
                    <HardDrive className="w-3 h-3 stroke-[1.75]" />
                    {isZh ? '持久化已保护' : 'Persistent'}
                  </span>
                )}
              </div>

              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={handleBatchHarvestAllLaws}
                  disabled={isBatchHarvesting}
                  className="px-3 py-1.5 rounded-full bg-[var(--ios-accent)] text-white hover:opacity-90 disabled:opacity-60 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
                >
                  <RefreshCw className={`w-3.5 h-3.5 stroke-[1.75] ${isBatchHarvesting ? 'animate-spin' : ''}`} />
                  <span>
                    {isBatchHarvesting
                      ? isZh
                        ? `采集中 ${harvestProgress?.done ?? 0}/${harvestProgress?.total ?? allLawDocuments.length}`
                        : `Syncing ${harvestProgress?.done ?? 0}/${harvestProgress?.total ?? allLawDocuments.length}`
                      : isZh
                      ? '全量采集法规全文入本地'
                      : 'Cache All Full Texts Offline'}
                  </span>
                </button>
                {!isBatchHarvesting && (
                  <button
                    type="button"
                    onClick={() => {
                      setShowVaultDrawer(false);
                      setHarvestBanner(null);
                    }}
                    className="px-2 py-1.5 text-neutral-500 hover:text-neutral-900 dark:hover:text-neutral-100 cursor-pointer"
                  >
                    {isZh ? '收起' : 'Hide'}
                  </button>
                )}
              </div>
            </div>

            {isBatchHarvesting && harvestProgress && (
              <div className="space-y-1">
                <div className="h-1 w-full rounded-full bg-black/[0.08] dark:bg-white/10 overflow-hidden">
                  <div
                    className="h-full bg-[var(--ios-accent)] transition-all duration-200"
                    style={{
                      width: `${
                        harvestProgress.total > 0
                          ? Math.min(
                              100,
                              Math.round((harvestProgress.done / harvestProgress.total) * 100)
                            )
                          : 0
                      }%`,
                    }}
                  />
                </div>
                {harvestProgress.title && (
                  <div className="text-[11px] text-neutral-500 dark:text-neutral-400 truncate tabular-nums">
                    {isZh
                      ? `正在解析写入：${harvestProgress.title}`
                      : `Parsing: ${harvestProgress.title}`}
                  </div>
                )}
              </div>
            )}

            {harvestBanner && (
              <p className="text-[11px] font-medium text-emerald-700 dark:text-emerald-300">
                {harvestBanner}
              </p>
            )}
          </div>
        )}

        {/* 2. Streamlined Underline Navigation + Search (Row 1 Fixed; Row 2 Filters Scroll With List) */}
        {!isDetailView && (
          <div className="shrink-0 px-4 sm:px-6 border-b border-black/[0.06] dark:border-white/[0.08] bg-white/85 dark:bg-[#1C1C1E]/85 backdrop-blur-xl">
            <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-2 pt-1.5 pb-2">
              <nav
                aria-label={ui.title}
                className="flex items-center gap-5 sm:gap-6 overflow-x-auto no-scrollbar mask-fade-x border-b lg:border-b-0 border-black/[0.06] dark:border-white/[0.06] pb-1 lg:pb-0"
              >
                {(
                  [
                    { id: 'statutes', label: ui.modes.statutes, icon: BookOpen },
                    { id: 'cases', label: ui.modes.cases, icon: Gavel },
                    { id: 'timeframes', label: extra.timeframesTab, icon: Clock },
                    { id: 'bookmarks', label: ui.modes.bookmarks, icon: Bookmark },
                  ] as const
                ).map((tab) => {
                  const Icon = tab.icon;
                  const active = modeTab === tab.id;
                  return (
                    <button
                      key={tab.id}
                      type="button"
                      onClick={() => {
                        triggerHaptic('selection', hapticsEnabled);
                        setModeTab(tab.id);
                      }}
                      className={`relative py-1.5 text-xs sm:text-[13px] inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer tabular-nums transition-colors ${
                        active
                          ? 'font-bold text-neutral-950 dark:text-white border-b-2 border-[var(--ios-accent)]'
                          : 'font-medium text-neutral-500 dark:text-neutral-400 hover:text-neutral-900 dark:hover:text-neutral-100'
                      }`}
                    >
                      <Icon className="w-3.5 h-3.5 shrink-0" />
                      <span>{tab.label}</span>
                      {tab.id === 'bookmarks' && totalBookmarkCount > 0 && (
                        <span className="text-[11px] opacity-75">({totalBookmarkCount})</span>
                      )}
                    </button>
                  );
                })}
              </nav>

              {modeTab !== 'bookmarks' && (
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    recordSearchQuery(searchQuery);
                  }}
                  className="flex items-center gap-2 bg-[#F2F2F7] dark:bg-[#2C2C2E] rounded-xl px-3 min-h-[38px] lg:w-80 border border-black/[0.06] dark:border-white/[0.08] focus-within:border-[var(--ios-accent)]"
                >
                  <Search className="w-3.5 h-3.5 text-neutral-400 shrink-0" />
                  <input
                    type="text"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    onBlur={() => recordSearchQuery(searchQuery)}
                    placeholder={ui.searchPlaceholder}
                    className="flex-1 bg-transparent text-base sm:text-xs text-neutral-900 dark:text-neutral-100 placeholder:text-neutral-400 focus:outline-none"
                  />
                  {searchQuery && (
                    <button
                      type="button"
                      onClick={() => setSearchQuery('')}
                      aria-label={ui.clearSearch}
                      className="p-1 text-neutral-400 hover:text-neutral-700 dark:hover:text-neutral-200 cursor-pointer"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  )}
                </form>
              )}
            </div>
          </div>
        )}

        {/* 3. Main Content Body: Split Archival Detail OR Clean Broadsheet Index */}
        {selectedLaw ? (
          /* STATUTE DETAIL VIEW — 2-Pane Split on Desktop, Focused Canvas on Mobile */
          <div className="flex-1 min-h-0 flex flex-col overflow-hidden relative">
            {/* Sticky Compact Statute Action Bar */}
            <div className="shrink-0 px-3 sm:px-6 py-2 border-b border-black/[0.06] dark:border-white/[0.08] flex items-center justify-between gap-2 bg-white/80 dark:bg-[#1C1C1E]/85 backdrop-blur-2xl backdrop-saturate-180">
              <div className="flex items-center gap-2 min-w-0">
                <CircleBackButton
                  dataBack={Boolean(selectedLaw)}
                  onClick={() => {
                    setSelectedLaw(null);
                    setShowFullMarkdown(false);
                    setFullLoadNotice(null);
                    setFocusedArticleId(null);
                  }}
                  ariaLabel={ui.backToList}
                />

                <button
                  type="button"
                  onClick={() => setIsChapterRailOpen((v) => !v)}
                  title={isZh ? '切换编章目录侧栏' : 'Toggle Chapter Outline'}
                  className="hidden lg:inline-flex items-center gap-1 px-2.5 py-1.5 rounded-full bg-[#F2F2F7] dark:bg-[#2C2C2E] text-xs font-medium text-neutral-700 dark:text-neutral-200 hover:bg-black/[0.07] dark:hover:bg-white/[0.12] cursor-pointer shrink-0"
                >
                  {isChapterRailOpen ? (
                    <PanelLeftClose className="w-3.5 h-3.5 stroke-[1.75]" />
                  ) : (
                    <PanelLeftOpen className="w-3.5 h-3.5 stroke-[1.75]" />
                  )}
                  <span>{isZh ? (isChapterRailOpen ? '收起目录' : '展开目录') : 'Outline'}</span>
                </button>

                <span className="hidden sm:inline text-xs font-serif font-semibold text-neutral-700 dark:text-neutral-300 truncate">
                  《{selectedLaw.shortTitle}》
                </span>
              </div>

              <div className="flex items-center gap-1.5 flex-wrap shrink-0">
                <button
                  type="button"
                  onClick={cycleFontScale}
                  title={isZh ? '调节条文字号' : 'Adjust Font Size'}
                  className="px-2.5 py-1.5 rounded-full bg-[#F2F2F7] dark:bg-[#2C2C2E] text-xs font-semibold tabular-nums text-neutral-700 dark:text-neutral-200 hover:bg-black/[0.07] dark:hover:bg-white/[0.12] cursor-pointer"
                >
                  A {fontScale}
                </button>

                <button
                  type="button"
                  onClick={() =>
                    copyText(
                      `law-${selectedLaw.id}`,
                      `《${selectedLaw.title}》（${selectedLaw.effectiveDate}，${selectedLaw.authority}）\n\n${selectedLaw.articles
                        .map((a) => `${a.number} ${a.content}`)
                        .join('\n\n')}`
                    )
                  }
                  className="px-2.5 py-1.5 rounded-full bg-[#F2F2F7] dark:bg-[#2C2C2E] text-xs font-medium text-neutral-700 dark:text-neutral-200 hover:bg-black/[0.07] dark:hover:bg-white/[0.12] inline-flex items-center gap-1 cursor-pointer"
                >
                  {copiedId === `law-${selectedLaw.id}` ? (
                    <Check className="w-3.5 h-3.5 text-emerald-600 stroke-[1.75]" />
                  ) : (
                    <Copy className="w-3.5 h-3.5 stroke-[1.75]" />
                  )}
                  <span className="hidden sm:inline">
                    {copiedId === `law-${selectedLaw.id}` ? ui.copiedToast : ui.copyCitation}
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() => toggleStatuteBookmark(selectedLaw.id)}
                  className={`px-2.5 py-1.5 rounded-full text-xs font-medium inline-flex items-center gap-1 cursor-pointer transition-colors ${
                    isStatuteSaved(selectedLaw.id)
                      ? 'bg-[var(--ios-accent)] text-white shadow-[0_2px_8px_var(--ios-accent-ring)]'
                      : 'bg-[#F2F2F7] dark:bg-[#2C2C2E] text-neutral-700 dark:text-neutral-200 hover:bg-black/[0.07] dark:hover:bg-white/[0.12]'
                  }`}
                >
                  <Bookmark
                    className={`w-3.5 h-3.5 stroke-[1.75] ${
                      isStatuteSaved(selectedLaw.id) ? 'fill-current text-white' : ''
                    }`}
                  />
                  <span className="hidden sm:inline">
                    {isStatuteSaved(selectedLaw.id) ? ui.bookmarkRemove : ui.bookmarkAdd}
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() =>
                    showFullMarkdown
                      ? setShowFullMarkdown(false)
                      : handleLoadFullLawRef(selectedLaw)
                  }
                  disabled={isLoadingFull}
                  className="px-3 py-1.5 rounded-full bg-[var(--ios-accent)] text-white hover:opacity-90 disabled:opacity-60 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <DownloadCloud className="w-3.5 h-3.5" />
                  <span>
                    {isLoadingFull
                      ? ui.loadingFullText
                      : showFullMarkdown
                      ? ui.showCoreOnlyBtn
                      : ui.loadFullLawRefBtn}
                  </span>
                </button>
              </div>
            </div>

            <div className="flex-1 min-h-0 flex lg:divide-x divide-black/[0.06] dark:divide-white/[0.08] overflow-hidden">
              {/* Desktop Left Chapter Navigator & In-Statute Search Rail */}
              {isChapterRailOpen && (
                <aside className="hidden lg:flex lg:w-72 xl:w-80 shrink-0 flex-col min-h-0 bg-white/50 dark:bg-[#1C1C1E]/60">
                  <div className="p-3.5 border-b border-black/[0.06] dark:border-white/[0.08] space-y-2.5 shrink-0">
                    <div className="flex items-center gap-2 bg-[#F2F2F7] dark:bg-[#2C2C2E] rounded-lg px-2.5 min-h-[36px] border border-black/[0.06] dark:border-white/[0.08]">
                      <Search className="w-3.5 h-3.5 text-neutral-400 shrink-0" />
                      <input
                        type="text"
                        value={inStatuteQuery}
                        onChange={(e) => setInStatuteQuery(e.target.value)}
                        placeholder={extra.inStatuteSearchPlaceholder}
                        className="flex-1 bg-transparent text-base sm:text-xs text-neutral-900 dark:text-neutral-100 placeholder:text-neutral-400 focus:outline-none"
                      />
                      {inStatuteQuery && (
                        <button
                          type="button"
                          onClick={() => setInStatuteQuery('')}
                          className="p-1 text-stone-400 hover:text-stone-700 dark:hover:text-stone-200 cursor-pointer"
                        >
                          <X className="w-3 h-3" />
                        </button>
                      )}
                    </div>

                    <div className="text-[11px] text-stone-500 dark:text-stone-400 space-y-1 tabular-nums">
                      <div>
                        <span className="font-semibold text-stone-700 dark:text-stone-300">
                          {ui.authorityLabel}:
                        </span>{' '}
                        {selectedLaw.authority}
                      </div>
                      <div className="flex items-center gap-2 flex-wrap">
                        <span>
                          {ui.effectiveLabel}: {selectedLaw.effectiveDate}
                        </span>
                        <span>·</span>
                        <span>{selectedLaw.articlesCountHint}</span>
                      </div>
                    </div>
                  </div>

                  <div className="flex-1 min-h-0 overflow-y-auto p-2 space-y-0.5">
                    {showFullMarkdown && markdownSectionLinks.length > 0 ? (
                      <>
                        <div className="px-2.5 py-1 text-[11px] font-semibold text-stone-400 uppercase tracking-wider">
                          {isZh ? '全文章节索引' : 'Full-Text Sections'}
                        </div>
                        {markdownSectionLinks.map((sec) => (
                          <button
                            key={sec.id}
                            type="button"
                            onClick={() => scrollToMarkdownSection(sec.id)}
                            className="w-full text-left px-2.5 py-1.5 rounded-lg text-xs text-stone-700 dark:text-stone-300 hover:bg-stone-200/70 dark:hover:bg-white/10 truncate cursor-pointer transition-colors"
                          >
                            {sec.text}
                          </button>
                        ))}
                      </>
                    ) : (
                      <>
                        <div className="px-2.5 py-1 text-[11px] font-semibold text-stone-400 uppercase tracking-wider">
                          {isZh ? '编章目录' : 'Chapters'}
                        </div>
                        <button
                          type="button"
                          onClick={() => setSelectedChapter('ALL')}
                          className={`w-full text-left px-2.5 py-1.5 rounded-lg text-xs cursor-pointer transition-colors ${
                            selectedChapter === 'ALL'
                              ? 'bg-[var(--ios-accent)] text-white font-semibold'
                              : 'text-neutral-700 dark:text-neutral-300 hover:bg-black/5 dark:hover:bg-white/10'
                          }`}
                        >
                          {extra.allChapters} ({selectedLaw.articles.length})
                        </button>
                        {selectedLawChapters.map((ch) => (
                          <button
                            key={ch}
                            type="button"
                            onClick={() => setSelectedChapter(ch)}
                            className={`w-full text-left px-2.5 py-1.5 rounded-lg text-xs truncate cursor-pointer transition-colors ${
                              selectedChapter === ch
                                ? 'bg-[var(--ios-accent)] text-white font-semibold'
                                : 'text-neutral-700 dark:text-neutral-300 hover:bg-black/5 dark:hover:bg-white/10'
                            }`}
                          >
                            {ch}
                          </button>
                        ))}
                      </>
                    )}
                  </div>
                </aside>
              )}

              {/* Primary Statute Archival Reading Viewport */}
              <div
                ref={detailScrollRef}
                onScroll={handleDetailScroll}
                className="flex-1 min-w-0 min-h-0 overflow-y-auto px-4 sm:px-8 md:px-12 py-5 sm:py-8 pb-[calc(env(safe-area-inset-bottom)+24px)] select-text"
              >
                <div className="max-w-[70ch] mx-auto space-y-6">
                  {/* Statute Masthead */}
                  <header className="space-y-2.5 pb-5 border-b border-black/[0.06] dark:border-white/[0.08]">
                    <div className="flex items-start justify-between gap-3">
                      <h3 className="text-xl sm:text-2xl font-serif font-bold text-neutral-950 dark:text-neutral-50 leading-snug text-balance">
                        {selectedLaw.title}
                      </h3>
                      {fullTextCache[selectedLaw.id] && (
                        <span className="text-[11px] font-semibold text-emerald-700 dark:text-emerald-300 shrink-0 pt-1">
                          {extra.offlineCachedBadge}
                        </span>
                      )}
                    </div>

                    <div className="flex flex-wrap gap-x-3 gap-y-1 text-xs text-neutral-500 dark:text-neutral-400 tabular-nums">
                      <span>
                        {ui.authorityLabel}: {selectedLaw.authority}
                      </span>
                      <span>·</span>
                      <span>
                        {ui.effectiveLabel}: {selectedLaw.effectiveDate}
                      </span>
                      <span>·</span>
                      <span>{selectedLaw.articlesCountHint}</span>
                    </div>

                    {fullLoadNotice && (
                      <p className="text-xs font-medium text-[var(--ios-accent)]">
                        {fullLoadNotice}
                      </p>
                    )}

                    {/* Mobile / Tablet Compact In-Statute Filter + Chapters */}
                    <div className="lg:hidden pt-2 space-y-2">
                      <div className="flex items-center gap-2 bg-[#F2F2F7] dark:bg-[#2C2C2E] rounded-lg px-3 min-h-[38px] border border-black/[0.06] dark:border-white/[0.08]">
                        <Search className="w-3.5 h-3.5 text-neutral-400 shrink-0" />
                        <input
                          type="text"
                          value={inStatuteQuery}
                          onChange={(e) => setInStatuteQuery(e.target.value)}
                          placeholder={extra.inStatuteSearchPlaceholder}
                          className="flex-1 bg-transparent text-base sm:text-xs text-neutral-900 dark:text-neutral-100 placeholder:text-neutral-400 focus:outline-none"
                        />
                        {inStatuteQuery && (
                          <button
                            type="button"
                            onClick={() => setInStatuteQuery('')}
                            className="p-1 text-stone-400 hover:text-stone-700 dark:hover:text-stone-200 cursor-pointer"
                          >
                            <X className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>

                      {!showFullMarkdown && selectedLawChapters.length > 1 && (
                        <div className="flex items-center gap-1.5 overflow-x-auto scrollbar-none mask-fade-x pr-4 pb-0.5">
                          <button
                            type="button"
                            onClick={() => setSelectedChapter('ALL')}
                            className={`px-2.5 py-1 rounded-md text-[11px] font-semibold whitespace-nowrap shrink-0 cursor-pointer ${
                              selectedChapter === 'ALL'
                                ? 'bg-[var(--ios-accent)] text-white shadow-xs'
                                : 'bg-[#F2F2F7] dark:bg-[#2C2C2E] text-stone-600 dark:text-stone-300'
                            }`}
                          >
                            {extra.allChapters}
                          </button>
                          {selectedLawChapters.map((ch) => (
                            <button
                              key={ch}
                              type="button"
                              onClick={() => setSelectedChapter(ch)}
                              className={`px-2.5 py-1 rounded-md text-[11px] font-semibold whitespace-nowrap shrink-0 cursor-pointer ${
                                selectedChapter === ch
                                  ? 'bg-[var(--ios-accent)] text-white shadow-xs'
                                  : 'bg-[#F2F2F7] dark:bg-[#2C2C2E] text-stone-600 dark:text-stone-300'
                              }`}
                            >
                              {ch}
                            </button>
                          ))}
                        </div>
                      )}
                    </div>
                  </header>

                  {/* Full Markdown LawRefBook Text OR Curated Core Articles */}
                  {showFullMarkdown && fullTextCache[selectedLaw.id] ? (
                    <div className="space-y-4">
                      <div className="flex items-center justify-between text-xs text-stone-500 dark:text-stone-400 tabular-nums">
                        <span>{ui.fullTextLoadedLabel}</span>
                        <span>{extra.matchedMarkdownCount(parsedMarkdownBlocks.length)}</span>
                      </div>

                      <div
                        style={{ fontSize: `${fontScale}px` }}
                        className="space-y-3 leading-[1.85]"
                      >
                        {parsedMarkdownBlocks.map((block, idx) => {
                          const activeFilter = inStatuteQuery.trim() || searchQuery.trim();
                          if (block.type === 'h1') {
                            return (
                              <h4
                                key={idx}
                                className="text-[1.12em] font-serif font-bold text-stone-950 dark:text-stone-50 pt-2"
                              >
                                {highlightMatch(block.text, activeFilter)}
                              </h4>
                            );
                          }
                          if (block.type === 'h2') {
                            return (
                              <h5
                                key={idx}
                                id={`law-md-h2-${idx}`}
                                className="text-[1.02em] font-serif font-bold text-[#9A3412] dark:text-[#FDBA74] pt-4 pb-1 border-t border-stone-200/80 dark:border-white/10 scroll-mt-4"
                              >
                                {highlightMatch(block.text, activeFilter)}
                              </h5>
                            );
                          }
                          if (block.type === 'h3') {
                            return (
                              <div
                                key={idx}
                                className="text-[0.94em] font-bold text-stone-700 dark:text-stone-300 pt-2"
                              >
                                {highlightMatch(block.text, activeFilter)}
                              </div>
                            );
                          }
                          if (block.type === 'article') {
                            return (
                              <p
                                key={idx}
                                className="py-2 border-b border-stone-200/50 dark:border-white/[0.06] text-stone-900 dark:text-stone-100"
                              >
                                {highlightMatch(block.text, activeFilter)}
                              </p>
                            );
                          }
                          return (
                            <p key={idx} className="text-stone-700 dark:text-stone-300">
                              {highlightMatch(block.text, activeFilter)}
                            </p>
                          );
                        })}
                      </div>
                    </div>
                  ) : (
                    <div className="space-y-2">
                      <div className="text-xs font-semibold tracking-wider text-stone-400 dark:text-stone-500 pb-1">
                        {ui.coreArticlesHeading}
                      </div>
                      <div className="divide-y divide-stone-200/75 dark:divide-white/10">
                        {filteredSelectedArticles.map((art) => {
                          const activeFilter = inStatuteQuery.trim() || searchQuery.trim();
                          const isMatched =
                            Boolean(activeFilter) &&
                            (matchesArticleNumberQuery(art.number, activeFilter) ||
                              art.content.toLowerCase().includes(activeFilter.toLowerCase()));
                          const isFocused = focusedArticleId === art.id;
                          const saved = isArticleSaved(selectedLaw.id, art.id);

                          return (
                            <article
                              key={art.id}
                              ref={isFocused ? focusedArticleRef : undefined}
                              className={`py-4 px-2 sm:px-3 -mx-2 sm:-mx-3 rounded-xl space-y-2 transition-colors ${
                                isFocused
                                  ? 'bg-[var(--ios-accent-soft)]'
                                  : isMatched
                                  ? 'bg-black/[0.04] dark:bg-white/[0.06]'
                                  : ''
                              }`}
                            >
                              <div className="flex items-center justify-between gap-2">
                                <div className="flex items-baseline gap-2.5 min-w-0">
                                  <span className="font-serif font-bold text-sm text-[var(--ios-accent)] shrink-0 tabular-nums">
                                    {art.number}
                                  </span>
                                  <span className="text-xs text-neutral-500 dark:text-neutral-400 truncate">
                                    {art.chapter}
                                  </span>
                                </div>

                                <div className="flex items-center gap-1 shrink-0">
                                  <button
                                    type="button"
                                    onClick={() =>
                                      copyText(
                                        art.id,
                                        `《${selectedLaw.title}》${art.number}：${art.content}`
                                      )
                                    }
                                    className="p-1.5 rounded-lg text-stone-400 hover:text-stone-800 dark:hover:text-stone-100 cursor-pointer"
                                    title={ui.copyCitation}
                                  >
                                    {copiedId === art.id ? (
                                      <Check className="w-3.5 h-3.5 text-emerald-600" />
                                    ) : (
                                      <Copy className="w-3.5 h-3.5" />
                                    )}
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => toggleArticleBookmark(selectedLaw.id, art.id)}
                                    className={`p-1.5 rounded-lg cursor-pointer ${
                                      saved
                                        ? 'text-amber-600 dark:text-amber-400'
                                        : 'text-stone-400 hover:text-stone-700 dark:hover:text-stone-200'
                                    }`}
                                    title={saved ? ui.bookmarkRemove : ui.bookmarkAdd}
                                  >
                                    <Bookmark
                                      className={`w-3.5 h-3.5 ${saved ? 'fill-current' : ''}`}
                                    />
                                  </button>
                                </div>
                              </div>

                              <p
                                style={{ fontSize: `${fontScale}px` }}
                                className="text-stone-900 dark:text-stone-100 leading-[1.85]"
                              >
                                {highlightMatch(art.content, activeFilter)}
                              </p>
                              <p className="text-xs text-stone-500 dark:text-stone-400 leading-relaxed">
                                {art.summary}
                              </p>
                            </article>
                          );
                        })}
                      </div>
                    </div>
                  )}
                </div>
              </div>
            </div>

            {showBackToTop && (
              <button
                type="button"
                onClick={scrollDetailToTop}
                aria-label={isZh ? '回到顶部' : 'Back to top'}
                className="absolute right-5 bottom-5 z-20 inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-white/95 dark:bg-neutral-900/95 border border-stone-200/90 dark:border-white/15 text-xs font-medium text-stone-700 dark:text-stone-200 shadow-sm cursor-pointer"
              >
                <ArrowUp className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">{isZh ? '顶部' : 'Top'}</span>
              </button>
            )}
          </div>
        ) : selectedCase ? (
          /* JUDICIAL CASE DETAIL VIEW — Archival Legal Dossier */
          <div className="flex-1 min-h-0 flex flex-col overflow-hidden relative">
            <div className="shrink-0 px-3 sm:px-6 py-2 border-b border-black/[0.06] dark:border-white/[0.08] flex items-center justify-between gap-2 bg-white/80 dark:bg-[#1C1C1E]/85 backdrop-blur-2xl backdrop-saturate-180">
              <CircleBackButton
                dataBack={Boolean(selectedCase)}
                onClick={() => setSelectedCase(null)}
                ariaLabel={ui.backToList}
              />

              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={cycleFontScale}
                  title={isZh ? '调节字号' : 'Font Size'}
                  className="px-2.5 py-1.5 rounded-full bg-[#F2F2F7] dark:bg-[#2C2C2E] text-xs font-semibold tabular-nums text-neutral-700 dark:text-neutral-200 cursor-pointer"
                >
                  A {fontScale}
                </button>
                <button
                  type="button"
                  onClick={() =>
                    copyText(
                      `case-${selectedCase.id}`,
                      `${selectedCase.title}（${selectedCase.caseNumber}）\n【裁判要旨】${selectedCase.holding}\n【关联法条】${selectedCase.relatedArticles.join('、')}`
                    )
                  }
                  className="px-2.5 py-1.5 rounded-full bg-[#F2F2F7] dark:bg-[#2C2C2E] text-xs font-medium text-neutral-700 dark:text-neutral-200 hover:bg-black/[0.07] dark:hover:bg-white/[0.12] inline-flex items-center gap-1 cursor-pointer"
                >
                  {copiedId === `case-${selectedCase.id}` ? (
                    <Check className="w-3.5 h-3.5 text-emerald-600 stroke-[1.75]" />
                  ) : (
                    <Copy className="w-3.5 h-3.5 stroke-[1.75]" />
                  )}
                  <span className="hidden sm:inline">
                    {copiedId === `case-${selectedCase.id}` ? ui.copiedToast : ui.copyCitation}
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => toggleCaseBookmark(selectedCase.id)}
                  className={`px-2.5 py-1.5 rounded-full text-xs font-medium inline-flex items-center gap-1 cursor-pointer transition-colors ${
                    isCaseSaved(selectedCase.id)
                      ? 'bg-[var(--ios-accent)] text-white shadow-[0_2px_8px_var(--ios-accent-ring)]'
                      : 'bg-[#F2F2F7] dark:bg-[#2C2C2E] text-neutral-700 dark:text-neutral-200 hover:bg-black/[0.07] dark:hover:bg-white/[0.12]'
                  }`}
                >
                  <Bookmark
                    className={`w-3.5 h-3.5 stroke-[1.75] ${isCaseSaved(selectedCase.id) ? 'fill-current text-white' : ''}`}
                  />
                  <span className="hidden sm:inline">
                    {isCaseSaved(selectedCase.id) ? ui.bookmarkRemove : ui.bookmarkAdd}
                  </span>
                </button>
              </div>
            </div>

            <div
              ref={detailScrollRef}
              onScroll={handleDetailScroll}
              className="flex-1 min-h-0 overflow-y-auto px-4 sm:px-9 py-6 sm:py-9 pb-[calc(env(safe-area-inset-bottom)+24px)] select-text"
            >
              <article className="max-w-[70ch] mx-auto space-y-6">
                <header className="space-y-2.5 pb-5 border-b border-black/[0.06] dark:border-white/[0.08]">
                  <div className="text-xs font-semibold text-[var(--ios-accent)] tabular-nums">
                    {selectedCase.category} · {selectedCase.caseNumber}
                  </div>
                  <h3 className="text-xl sm:text-2xl font-serif font-bold text-neutral-950 dark:text-neutral-50 leading-snug text-balance">
                    {selectedCase.title}
                  </h3>
                  <div className="flex flex-wrap gap-x-3 gap-y-1 text-xs text-neutral-500 dark:text-neutral-400 tabular-nums">
                    <span>
                      {ui.caseCourtLabel}: {selectedCase.court}
                    </span>
                    <span>·</span>
                    <span>
                      {ui.caseDateLabel}: {selectedCase.decisionDate}
                    </span>
                  </div>
                </header>

                <section className="space-y-2">
                  <div className="text-xs font-bold text-neutral-500 dark:text-neutral-400">
                    {ui.caseFactsLabel}
                  </div>
                  <p
                    style={{ fontSize: `${fontScale}px` }}
                    className="text-neutral-800 dark:text-neutral-200 leading-[1.85]"
                  >
                    {selectedCase.facts}
                  </p>
                </section>

                <section className="p-4 sm:p-5 rounded-2xl border border-black/[0.06] dark:border-white/[0.08] bg-white dark:bg-[#1C1C1E] space-y-2">
                  <div className="text-xs font-bold text-[var(--ios-accent)]">
                    {ui.caseHoldingLabel}
                  </div>
                  <p
                    style={{ fontSize: `${fontScale}px` }}
                    className="text-neutral-950 dark:text-neutral-50 leading-[1.85] font-medium"
                  >
                    {selectedCase.holding}
                  </p>
                </section>

                <section className="pt-2 border-t border-black/[0.06] dark:border-white/[0.08] space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <div className="text-xs font-bold text-neutral-600 dark:text-neutral-300">
                      {ui.caseRelatedLabel}
                    </div>
                    <div className="text-[11px] text-neutral-400">{extra.caseRelatedClickHint}</div>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {selectedCase.relatedArticles.map((art) => {
                      const resolved = resolveCitationDynamic(art);
                      return resolved ? (
                        <button
                          key={art}
                          type="button"
                          onClick={() => handleCitationJump(art)}
                          className="px-3 py-1.5 rounded-full border border-black/[0.08] dark:border-white/[0.12] bg-white dark:bg-[#1C1C1E] text-xs font-semibold text-[var(--ios-accent)] inline-flex items-center gap-1 cursor-pointer transition-colors"
                        >
                          <span>{art}</span>
                          <ArrowUpRight className="w-3.5 h-3.5 stroke-[1.75]" />
                        </button>
                      ) : (
                        <span
                          key={art}
                          className="px-2.5 py-1.5 rounded-full bg-[#F2F2F7] dark:bg-[#2C2C2E] text-xs font-medium text-neutral-700 dark:text-neutral-300"
                        >
                          {art}
                        </span>
                      );
                    })}
                  </div>
                </section>
              </article>
            </div>
          </div>
        ) : (
          /* ARCHIVAL DIRECTORY LISTS (Statutes / Cases / Timeframes / Bookmarks) */
          <div className="flex-1 min-h-0 overflow-y-auto px-4 sm:px-6 py-4 sm:py-5 pb-[calc(env(safe-area-inset-bottom)+84px)]">
            {modeTab !== 'bookmarks' && (
              <div className="mb-3 pb-2.5 border-b border-black/[0.06] dark:border-white/[0.08] space-y-1.5">
                <SearchHistoryBar
                  history={lawsSearchHistory.history}
                  language={settings.language}
                  onSelectQuery={(rq) => {
                    setSearchQuery(rq);
                    lawsSearchHistory.recordQuery(rq);
                  }}
                  onRemoveQuery={lawsSearchHistory.removeQuery}
                  onClearHistory={lawsSearchHistory.clearHistory}
                  compact
                />

                {modeTab === 'statutes' && (
                  <div className="flex items-center gap-3 sm:gap-4 overflow-x-auto no-scrollbar mask-fade-x text-xs pt-0.5">
                    {(
                      [
                        'all',
                        'constitution',
                        'civil_commercial',
                        'criminal',
                        'administrative',
                        'economic_social',
                        'procedural',
                      ] as const
                    ).map((cat) => {
                      const active = category === cat;
                      return (
                        <button
                          key={cat}
                          type="button"
                          onClick={() => {
                            triggerHaptic('selection', hapticsEnabled);
                            setCategory(cat);
                          }}
                          className={`py-1.5 whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                            active
                              ? 'font-bold text-neutral-950 dark:text-white border-b-2 border-[var(--ios-accent)]'
                              : 'font-medium text-neutral-500 dark:text-neutral-400 hover:text-neutral-900 dark:hover:text-neutral-100'
                          }`}
                        >
                          {ui.categories[cat]}
                        </button>
                      );
                    })}
                  </div>
                )}

                <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px]">
                  <div className="flex items-center gap-2 overflow-x-auto no-scrollbar mask-fade-x max-w-full">
                    <span className="font-semibold text-neutral-400 dark:text-neutral-500 shrink-0">
                      {extra.scenariosLabel}:
                    </span>
                    {(['all', ...LEGAL_SCENARIOS.map((s) => s.id)] as LawScenarioId[]).map(
                      (sid) => {
                        const active = scenario === sid;
                        return (
                          <button
                            key={sid}
                            type="button"
                            onClick={() => {
                              triggerHaptic('selection', hapticsEnabled);
                              setScenario(sid);
                            }}
                            className={`px-2.5 py-0.5 rounded-full whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                              active
                                ? 'bg-[var(--ios-accent)] text-white font-semibold shadow-[0_2px_8px_var(--ios-accent-ring)]'
                                : 'text-neutral-600 dark:text-neutral-300 hover:bg-black/5 dark:hover:bg-white/10'
                            }`}
                          >
                            {extra.scenarios[sid]}
                          </button>
                        );
                      }
                    )}
                  </div>

                  {!searchQuery && (
                    <div className="hidden sm:flex items-center gap-1.5 text-neutral-500 dark:text-neutral-400 flex-wrap">
                      <span className="text-neutral-300 dark:text-neutral-700">|</span>
                      <span className="text-neutral-400 font-medium">{ui.hotKeywordsLabel}:</span>
                      {ui.hotKeywords.map((kw) => (
                        <button
                          key={kw}
                          type="button"
                          onClick={() => {
                            setSearchQuery(kw);
                            recordSearchQuery(kw);
                          }}
                          className="text-[var(--ios-accent)] hover:underline cursor-pointer font-medium"
                        >
                          {kw}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            )}
            {modeTab === 'timeframes' ? (
              <div className="space-y-4">
                <div className="pb-3 border-b border-stone-200/80 dark:border-white/10">
                  <h3 className="text-sm sm:text-base font-serif font-bold text-stone-950 dark:text-stone-50">
                    {extra.timeframesHeading}
                  </h3>
                  <p className="text-xs text-stone-500 dark:text-stone-400 mt-0.5">
                    {extra.timeframesSubtitle}
                  </p>
                </div>

                {matchedTimeframes.length === 0 ? (
                  <div className="text-center py-12 space-y-1.5">
                    <p className="text-sm font-bold text-stone-700 dark:text-stone-200">
                      {ui.emptyTitle}
                    </p>
                    <p className="text-xs text-stone-500 dark:text-stone-400">{ui.emptyDesc}</p>
                  </div>
                ) : (
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-x-8 gap-y-1">
                    {matchedTimeframes.map((tf) => {
                      const basisDoc = allLawDocuments.find((d) => d.id === tf.basisLawId);
                      return (
                        <div
                          key={tf.id}
                          className="ios-list-cv py-3.5 border-b border-black/[0.06] dark:border-white/[0.08] flex flex-col justify-between gap-2"
                        >
                          <div className="space-y-1">
                            <div className="flex items-baseline justify-between gap-3">
                              <h4 className="text-sm font-serif font-bold text-stone-950 dark:text-stone-50">
                                {tf.title}
                              </h4>
                              <span className="text-xs sm:text-sm font-serif font-bold text-[#9A3412] dark:text-[#FDBA74] shrink-0 tabular-nums">
                                {tf.duration}
                              </span>
                            </div>
                            <p className="text-xs text-stone-600 dark:text-stone-300 leading-relaxed">
                              {tf.detail}
                            </p>
                          </div>

                          <div className="flex items-center justify-between gap-2 pt-1 text-[11px]">
                            <span className="text-stone-500 dark:text-stone-400 truncate">
                              {basisDoc ? `《${basisDoc.shortTitle}》` : ''}
                              {tf.basisArticle}
                            </span>
                            <button
                              type="button"
                              onClick={() => handleTimeframeJump(tf.basisLawId, tf.basisArticle)}
                              className="text-[#9A3412] dark:text-[#FDBA74] hover:underline font-semibold inline-flex items-center gap-0.5 cursor-pointer shrink-0"
                            >
                              <span>{extra.openBasisStatute}</span>
                              <ArrowUpRight className="w-3 h-3" />
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            ) : modeTab === 'bookmarks' ? (
              <div className="space-y-6 max-w-4xl">
                {totalBookmarkCount === 0 ? (
                  <div className="text-center py-14 space-y-1.5">
                    <p className="text-sm font-serif font-bold text-stone-700 dark:text-stone-200">
                      {ui.bookmarksEmptyTitle}
                    </p>
                    <p className="text-xs text-stone-500 dark:text-stone-400">
                      {ui.bookmarksEmptyDesc}
                    </p>
                  </div>
                ) : (
                  <>
                    {bookmarks.statuteIds.length > 0 && (
                      <section className="space-y-1">
                        <h4 className="text-xs font-bold text-stone-400 dark:text-stone-500 pb-1 border-b border-stone-200/75 dark:border-white/10">
                          {extra.bookmarkedStatutesSection}
                        </h4>
                        <div className="divide-y divide-stone-200/70 dark:divide-white/[0.08]">
                          {allLawDocuments
                            .filter((d) => bookmarks.statuteIds.includes(d.id))
                            .map((doc) => (
                              <div
                                key={doc.id}
                                onClick={() => openStatute(doc)}
                                role="button"
                                tabIndex={0}
                                onKeyDown={(e) => {
                                  if (e.key === 'Enter' || e.key === ' ') {
                                    e.preventDefault();
                                    openStatute(doc);
                                  }
                                }}
                                className="ios-list-cv py-3 flex items-center justify-between gap-3 hover:bg-black/[0.03] dark:hover:bg-white/[0.04] px-2 -mx-2 rounded-lg cursor-pointer transition-colors"
                              >
                                <div className="min-w-0 space-y-0.5">
                                  <div className="text-sm font-serif font-bold text-stone-950 dark:text-stone-50 truncate">
                                    {doc.title}
                                  </div>
                                  <div className="text-[11px] text-stone-500 dark:text-stone-400 tabular-nums">
                                    {ui.categories[doc.category]} · {doc.articlesCountHint}
                                  </div>
                                </div>
                                <div className="flex items-center gap-1.5 shrink-0">
                                  <button
                                    type="button"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      toggleStatuteBookmark(doc.id);
                                    }}
                                    title={ui.bookmarkRemove}
                                    className="p-1.5 rounded-lg text-amber-600 dark:text-amber-400 hover:bg-amber-500/10 cursor-pointer"
                                  >
                                    <Bookmark className="w-4 h-4 fill-current" />
                                  </button>
                                  <ChevronRight className="w-4 h-4 text-stone-400 shrink-0 rtl:rotate-180" />
                                </div>
                              </div>
                            ))}
                        </div>
                      </section>
                    )}

                    {bookmarkedArticleEntries.length > 0 && (
                      <section className="space-y-1">
                        <h4 className="text-xs font-bold text-stone-400 dark:text-stone-500 pb-1 border-b border-stone-200/75 dark:border-white/10">
                          {extra.bookmarkedArticlesSection}
                        </h4>
                        <div className="divide-y divide-stone-200/70 dark:divide-white/[0.08]">
                          {bookmarkedArticleEntries.map(({ key, law, article }) => (
                            <div key={key} className="py-3.5 space-y-1.5">
                              <div className="flex items-center justify-between gap-2">
                                <span className="text-xs font-serif font-bold text-[#9A3412] dark:text-[#FDBA74]">
                                  《{law.shortTitle}》{article.number}
                                </span>
                                <div className="flex items-center gap-1.5">
                                  <button
                                    type="button"
                                    onClick={() => openStatute(law, article.id)}
                                    className="px-2 py-1 rounded-md border border-stone-200 dark:border-white/12 text-[11px] font-semibold text-stone-700 dark:text-stone-200 hover:bg-stone-100 dark:hover:bg-white/10 inline-flex items-center gap-1 cursor-pointer"
                                  >
                                    <span>{extra.jumpToArticleBtn}</span>
                                    <ArrowUpRight className="w-3 h-3" />
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() =>
                                      copyText(
                                        key,
                                        `《${law.title}》${article.number}：${article.content}`
                                      )
                                    }
                                    className="p-1.5 rounded-lg text-stone-400 hover:text-stone-700 dark:hover:text-stone-200 cursor-pointer"
                                    title={ui.copyCitation}
                                  >
                                    {copiedId === key ? (
                                      <Check className="w-3.5 h-3.5 text-emerald-600" />
                                    ) : (
                                      <Copy className="w-3.5 h-3.5" />
                                    )}
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => toggleArticleBookmark(law.id, article.id)}
                                    className="p-1.5 rounded-lg text-amber-600 dark:text-amber-400 cursor-pointer"
                                    title={ui.bookmarkRemove}
                                  >
                                    <Bookmark className="w-3.5 h-3.5 fill-current" />
                                  </button>
                                </div>
                              </div>
                              <p className="text-xs sm:text-[13px] text-stone-700 dark:text-stone-300 leading-relaxed">
                                {article.content}
                              </p>
                            </div>
                          ))}
                        </div>
                      </section>
                    )}

                    {matchedCases.length > 0 && (
                      <section className="space-y-1">
                        <h4 className="text-xs font-bold text-stone-400 dark:text-stone-500 pb-1 border-b border-stone-200/75 dark:border-white/10">
                          {extra.bookmarkedCasesSection}
                        </h4>
                        <div className="divide-y divide-stone-200/70 dark:divide-white/[0.08]">
                          {matchedCases.map((c) => (
                            <div
                              key={c.id}
                              onClick={() => openCase(c)}
                              role="button"
                              tabIndex={0}
                              onKeyDown={(e) => {
                                if (e.key === 'Enter' || e.key === ' ') {
                                  e.preventDefault();
                                  openCase(c);
                                }
                              }}
                              className="py-3 flex items-center justify-between gap-3 hover:bg-stone-900/[0.02] dark:hover:bg-white/[0.03] px-2 -mx-2 rounded-lg cursor-pointer transition-colors"
                            >
                              <div className="min-w-0 space-y-0.5">
                                <div className="text-[11px] font-semibold text-[#991B1B] dark:text-[#FCA5A5] tabular-nums">
                                  {c.category} · {c.caseNumber}
                                </div>
                                <div className="text-sm font-serif font-bold text-stone-950 dark:text-stone-50 truncate">
                                  {c.title}
                                </div>
                              </div>
                              <div className="flex items-center gap-1.5 shrink-0">
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    toggleCaseBookmark(c.id);
                                  }}
                                  title={ui.bookmarkRemove}
                                  className="p-1.5 rounded-lg text-amber-600 dark:text-amber-400 hover:bg-amber-500/10 cursor-pointer"
                                >
                                  <Bookmark className="w-4 h-4 fill-current" />
                                </button>
                                <ChevronRight className="w-4 h-4 text-stone-400 shrink-0 rtl:rotate-180" />
                              </div>
                            </div>
                          ))}
                        </div>
                      </section>
                    )}
                  </>
                )}
              </div>
            ) : modeTab === 'cases' ? (
              /* CASES DOCKET INDEX */
              <div className="space-y-3">
                <div className="flex items-center justify-between text-xs text-stone-500 dark:text-stone-400 tabular-nums pb-2 border-b border-stone-200/75 dark:border-white/10">
                  <span>{ui.matchCountCases(matchedCases.length)}</span>
                  {hasActiveFilters && (
                    <button
                      type="button"
                      onClick={() => {
                        setCategory('all');
                        setScenario('all');
                        setSearchQuery('');
                      }}
                      className="font-medium text-stone-700 dark:text-stone-200 hover:underline cursor-pointer"
                    >
                      {isZh ? '重置筛选' : 'Reset'}
                    </button>
                  )}
                </div>

                {matchedCases.length === 0 ? (
                  <div className="text-center py-12 space-y-1.5">
                    <p className="text-sm font-bold text-stone-700 dark:text-stone-200">
                      {ui.emptyTitle}
                    </p>
                    <p className="text-xs text-stone-500 dark:text-stone-400">{ui.emptyDesc}</p>
                  </div>
                ) : (
                  <div className="grid grid-cols-1 lg:grid-cols-2 gap-x-8">
                    {matchedCases.map((item) => {
                      const saved = isCaseSaved(item.id);
                      return (
                        <div
                          key={item.id}
                          onClick={() => openCase(item)}
                          role="button"
                          tabIndex={0}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter' || e.key === ' ') {
                              e.preventDefault();
                              openCase(item);
                            }
                          }}
                          className="ios-list-cv group py-3.5 px-2 -mx-2 border-b border-black/[0.06] dark:border-white/[0.08] hover:bg-black/[0.03] dark:hover:bg-white/[0.04] text-start transition-colors space-y-1.5 cursor-pointer"
                        >
                          <div className="flex items-center justify-between gap-2 text-[11px]">
                            <span className="font-semibold text-[#991B1B] dark:text-[#FCA5A5] truncate">
                              {item.category} · {item.caseNumber}
                            </span>
                            <div className="flex items-center gap-1.5 shrink-0">
                              <span className="text-stone-400 dark:text-stone-500 tabular-nums">
                                {item.decisionDate}
                              </span>
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  toggleCaseBookmark(item.id);
                                }}
                                title={saved ? ui.bookmarkRemove : ui.bookmarkAdd}
                                className={`p-1 rounded-md cursor-pointer transition-colors ${
                                  saved
                                    ? 'text-amber-600 dark:text-amber-400'
                                    : 'text-stone-400 opacity-70 group-hover:opacity-100 hover:text-amber-600'
                                }`}
                              >
                                <Bookmark
                                  className={`w-3.5 h-3.5 ${saved ? 'fill-current' : ''}`}
                                />
                              </button>
                            </div>
                          </div>

                          <h3 className="text-sm sm:text-[15px] font-serif font-bold text-stone-950 dark:text-stone-50 leading-snug">
                            {highlightMatch(item.title, searchQuery)}
                          </h3>

                          <p className="text-xs text-stone-600 dark:text-stone-300 line-clamp-2 leading-relaxed">
                            {highlightMatch(item.holding, searchQuery)}
                          </p>

                          <div className="flex flex-wrap gap-2 pt-0.5 text-[11px] text-stone-500 dark:text-stone-400">
                            {item.relatedArticles.slice(0, 2).map((ra) => (
                              <span key={ra}>{ra}</span>
                            ))}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            ) : (
              /* STATUTES ARCHIVAL CATALOG INDEX */
              <div className="space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-stone-500 dark:text-stone-400 tabular-nums pb-2 border-b border-stone-200/75 dark:border-white/10">
                  <div className="flex items-center gap-3 flex-wrap">
                    <span className="font-medium">{ui.matchCountStatutes(matchedStatutes.length)}</span>
                    {!searchQuery &&
                      category === 'all' &&
                      scenario === 'all' &&
                      recentStatutes.length > 0 && (
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="text-stone-300 dark:text-stone-700">|</span>
                          <span className="text-stone-400">{extra.recentStatutesLabel}:</span>
                          {recentStatutes.map((rs, idx) => (
                            <React.Fragment key={rs.id}>
                              {idx > 0 && <span className="text-stone-300 dark:text-stone-600">·</span>}
                              <button
                                type="button"
                                onClick={() => openStatute(rs)}
                                className="font-medium text-stone-700 dark:text-stone-200 hover:text-[#9A3412] dark:hover:text-[#FDBA74] hover:underline cursor-pointer"
                              >
                                《{rs.shortTitle}》
                              </button>
                            </React.Fragment>
                          ))}
                        </div>
                      )}
                  </div>

                  {hasActiveFilters && (
                    <button
                      type="button"
                      onClick={() => {
                        setCategory('all');
                        setScenario('all');
                        setSearchQuery('');
                      }}
                      className="font-medium text-stone-700 dark:text-stone-200 hover:underline cursor-pointer"
                    >
                      {isZh ? '重置筛选' : 'Reset'}
                    </button>
                  )}
                </div>

                {matchedStatutes.length === 0 ? (
                  <div className="text-center py-12 space-y-1.5">
                    <p className="text-sm font-bold text-stone-700 dark:text-stone-200">
                      {ui.emptyTitle}
                    </p>
                    <p className="text-xs text-stone-500 dark:text-stone-400">{ui.emptyDesc}</p>
                  </div>
                ) : (
                  <div className="grid grid-cols-1 lg:grid-cols-2 gap-x-8">
                    {matchedStatutes.map((doc) => {
                      const previewArticle =
                        searchQuery.trim() !== ''
                          ? doc.articles.find(
                              (a) =>
                                matchesArticleNumberQuery(a.number, searchQuery) ||
                                a.content.toLowerCase().includes(searchQuery.trim().toLowerCase()) ||
                                a.summary.toLowerCase().includes(searchQuery.trim().toLowerCase())
                            ) || doc.articles[0]
                          : doc.articles[0];
                      const saved = isStatuteSaved(doc.id);

                      return (
                        <div
                          key={doc.id}
                          onClick={() =>
                            openStatute(
                              doc,
                              searchQuery.trim() ? previewArticle?.id ?? null : null
                            )
                          }
                          role="button"
                          tabIndex={0}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter' || e.key === ' ') {
                              e.preventDefault();
                              openStatute(
                                doc,
                                searchQuery.trim() ? previewArticle?.id ?? null : null
                              );
                            }
                          }}
                          className="ios-list-cv group py-3.5 px-2 -mx-2 border-b border-black/[0.06] dark:border-white/[0.08] hover:bg-black/[0.03] dark:hover:bg-white/[0.04] flex items-start justify-between gap-3 text-start transition-colors cursor-pointer"
                        >
                          <div className="min-w-0 space-y-1 flex-1">
                            <div className="flex items-center gap-2 flex-wrap text-[11px] tabular-nums">
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  triggerHaptic('selection', hapticsEnabled);
                                  setCategory(doc.category);
                                }}
                                className="font-semibold text-[#991B1B] dark:text-[#FCA5A5] hover:underline cursor-pointer"
                              >
                                {ui.categories[doc.category]}
                              </button>
                              <span className="text-stone-300 dark:text-stone-600">·</span>
                              <span className="text-stone-500 dark:text-stone-400">
                                {doc.articlesCountHint}
                              </span>
                              {fullTextCache[doc.id] && (
                                <>
                                  <span className="text-stone-300 dark:text-stone-600">·</span>
                                  <span className="text-emerald-700 dark:text-emerald-400 font-medium">
                                    {extra.offlineCachedBadge}
                                  </span>
                                </>
                              )}
                            </div>

                            <h3 className="text-sm sm:text-[15px] font-serif font-bold text-stone-950 dark:text-stone-50 leading-snug">
                              {highlightMatch(doc.title, searchQuery)}
                            </h3>

                            {previewArticle && (
                              <p className="text-xs text-stone-600 dark:text-stone-300 line-clamp-2 leading-relaxed">
                                <span className="font-semibold text-[#9A3412] dark:text-[#FDBA74] me-1 tabular-nums">
                                  {previewArticle.number}
                                </span>
                                {highlightMatch(previewArticle.content, searchQuery)}
                              </p>
                            )}
                          </div>

                          <div className="flex items-center gap-1 shrink-0 pt-1">
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                toggleStatuteBookmark(doc.id);
                              }}
                              title={saved ? ui.bookmarkRemove : ui.bookmarkAdd}
                              className={`p-1.5 rounded-lg cursor-pointer transition-colors ${
                                saved
                                  ? 'text-amber-600 dark:text-amber-400'
                                  : 'text-stone-400 opacity-70 group-hover:opacity-100 hover:text-amber-600'
                              }`}
                            >
                              <Bookmark
                                className={`w-3.5 h-3.5 ${saved ? 'fill-current' : ''}`}
                              />
                            </button>
                            <ChevronRight className="w-4 h-4 text-stone-400 shrink-0 rtl:rotate-180" />
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            )}
          </div>
        )}
    </div>
  );

  if (embedded) return innerContent;

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/50 backdrop-blur-md pt-[max(0.5rem,env(safe-area-inset-top))] pb-[max(0.5rem,env(safe-area-inset-bottom))] sm:p-4 animate-modal-backdrop"
      onClick={onClose}
    >
      {innerContent}
    </div>
  );
};

export default LawsModal;
