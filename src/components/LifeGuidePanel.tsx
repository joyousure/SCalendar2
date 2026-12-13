import React, { useState, useEffect, useMemo, useRef, useCallback } from 'react';
import {
  Compass,
  Search,
  CheckCircle2,
  CircleDot,
  Bookmark,
  Copy,
  Check,
  HardDrive,
  SlidersHorizontal,
  ClipboardCheck,
  BookOpen,
  ListTodo,
  ArrowRight,
  ExternalLink,
  RefreshCw,
  Info,
  RotateCcw,
  X,
} from 'lucide-react';
import {
  LifeGuideChapter,
  LifeGuideCorpusPack,
  LifeGuideDocsPack,
  LifeGuideEntry,
  LifeGuideGrade,
  LifeGuideMoney,
  LifeGuideRatio,
  LifeGuideTime,
  LifeGuideWill,
  SelfCheckModule,
  SelfCheckProfile,
  SelfCheckQuestion,
  SELFCHECK_GROUPS,
  SELFCHECK_MODS,
  cleanLifeGuideMarkdown,
  extractLifeGuideCrossRefs,
  extractSafeHttpUrls,
  getSelfCheckQuestionId,
  isSelfCheckProfileDone,
  isValidSelfCheckAge,
} from '../data/lifeGuideData';
import {
  OfflineStorageReport,
  getOfflineStorageReport,
  loadLifeGuideUserStateIdb,
  saveLifeGuideUserStateIdb,
  syncAndLoadLifeGuideCorpusIdb,
  syncAndLoadLifeGuideDocsIdb,
} from '../utils/offlineDb';
import { CircleBackButton } from './IosNavChrome';

interface LifeGuidePanelProps {
  closeButton: React.ReactNode;
  onToast: (msg: string) => void;
  initialEntryRequest?: { id: string; seq: number } | null;
}

type GuideMode = 'explore' | 'selfcheck' | 'docs' | 'saved';
type SavedSubTab = 'todo' | 'done' | 'bookmark';

const RATIO_ORDER: Record<LifeGuideRatio, number> = { 极高: 0, 高: 1, 一般: 2 };
const LEVEL_ORDER: Record<'大' | '中' | '小', number> = { 大: 0, 中: 1, 小: 2 };
const WILL_ORDER: Record<LifeGuideWill, number> = { 否: 0, 些: 1, 是: 2 };
const GRADE_ORDER: Record<LifeGuideGrade, number> = { A: 0, B: 1, C: 2 };

function formatBytesCompact(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 KB';
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function toggleInArray<T>(arr: T[], item: T): T[] {
  return arr.includes(item) ? arr.filter((x) => x !== item) : [...arr, item];
}

export const LifeGuidePanel: React.FC<LifeGuidePanelProps> = ({
  closeButton,
  onToast,
  initialEntryRequest = null,
}) => {
  const [corpus, setCorpus] = useState<LifeGuideCorpusPack | null>(null);
  const [docsPack, setDocsPack] = useState<LifeGuideDocsPack | null>(null);
  const [storageReport, setStorageReport] = useState<OfflineStorageReport | null>(null);
  const [isLoadingCorpus, setIsLoadingCorpus] = useState(true);
  const [isWritingIdb, setIsWritingIdb] = useState(false);

  const [mode, setMode] = useState<GuideMode>('explore');
  const [mobilePane, setMobilePane] = useState<'list' | 'reader'>('list');

  // Explore filters (modeled after HowToLiveBetter index.html)
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedSec, setSelectedSec] = useState<number | 'all'>('all');
  const [ratioFilters, setRatioFilters] = useState<LifeGuideRatio[]>([]);
  const [gradeFilters, setGradeFilters] = useState<LifeGuideGrade[]>([]);
  const [lensFilters, setLensFilters] = useState<string[]>([]);
  const [moneyFilters, setMoneyFilters] = useState<LifeGuideMoney[]>([]);
  const [timeFilters, setTimeFilters] = useState<LifeGuideTime[]>([]);
  const [willFilters, setWillFilters] = useState<LifeGuideWill[]>([]);
  const [hideDisputed, setHideDisputed] = useState(false);
  const [showFiltersBar, setShowFiltersBar] = useState(false);
  const [exploreResultsOpen, setExploreResultsOpen] = useState(false);

  const [selectedEntryId, setSelectedEntryId] = useState<string | null>(null);
  const [selectedDocId, setSelectedDocId] = useState<string | null>(null);
  const [savedSubTab, setSavedSubTab] = useState<SavedSubTab>('todo');
  const [showStorageDrawer, setShowStorageDrawer] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [activeTermMeaning, setActiveTermMeaning] = useState<{ term: string; meaning: string } | null>(null);

  // User progress persisted in IndexedDB
  const [doneEntryIds, setDoneEntryIds] = useState<string[]>([]);
  const [todoEntryIds, setTodoEntryIds] = useState<string[]>([]);
  const [bookmarkedIds, setBookmarkedIds] = useState<string[]>([]);

  // Self-check state persisted in IndexedDB
  const [selfcheckProfile, setSelfcheckProfile] = useState<SelfCheckProfile>({});
  const [selfcheckDisabledMods, setSelfcheckDisabledMods] = useState<SelfCheckModule[]>([]);
  const [selfcheckAnswers, setSelfcheckAnswers] = useState<Record<string, 'y' | 'n' | 's'>>({});
  const [selfcheckView, setSelfcheckView] = useState<'questions' | 'report'>('questions');

  const hydratedRef = useRef(false);
  const appliedEntrySeqRef = useRef<number | null>(null);

  // Hydrate offline corpus, docs, and user progress strictly from IndexedDB (auto-seeding if first open)
  useEffect(() => {
    let active = true;
    (async () => {
      setIsLoadingCorpus(true);
      try {
        const [loadedCorpus, loadedDocs, userState, report] = await Promise.all([
          syncAndLoadLifeGuideCorpusIdb(false),
          syncAndLoadLifeGuideDocsIdb(false),
          loadLifeGuideUserStateIdb(),
          getOfflineStorageReport(),
        ]);
        if (!active) return;
        if (loadedCorpus) {
          setCorpus(loadedCorpus);
          const firstEntry = loadedCorpus.chapters[0]?.entries[0]?.id || null;
          setSelectedEntryId((prev) => prev || userState?.lastEntryId || firstEntry);
        }
        if (loadedDocs) {
          setDocsPack(loadedDocs);
          setSelectedDocId((prev) => prev || userState?.lastDocId || loadedDocs.docs[0]?.id || null);
        }
        if (userState) {
          setDoneEntryIds(userState.doneEntryIds || []);
          setTodoEntryIds(userState.todoEntryIds || []);
          setBookmarkedIds(userState.bookmarkedIds || []);
          setSelfcheckProfile(userState.selfcheckProfile || {});
          setSelfcheckDisabledMods(userState.selfcheckDisabledMods || []);
          setSelfcheckAnswers(userState.selfcheckAnswers || {});
          if (userState.lastMode) setMode(userState.lastMode);
          if (typeof userState.lastChapterSec === 'number') {
            setSelectedSec(userState.lastChapterSec);
          }
        }
        if (report) setStorageReport(report);
        // Refresh report after initial IndexedDB seed
        const refreshedReport = await getOfflineStorageReport();
        if (active && refreshedReport) setStorageReport(refreshedReport);
      } finally {
        if (active) {
          hydratedRef.current = true;
          setIsLoadingCorpus(false);
        }
      }
    })();
    return () => {
      active = false;
    };
  }, []);

  // Persist user progress & selfcheck answers cleanly to IndexedDB
  useEffect(() => {
    if (!hydratedRef.current) return;
    const timer = window.setTimeout(() => {
      void saveLifeGuideUserStateIdb({
        doneEntryIds,
        todoEntryIds,
        bookmarkedIds,
        selfcheckProfile,
        selfcheckDisabledMods,
        selfcheckAnswers,
        lastMode: mode,
        lastChapterSec: selectedSec === 'all' ? undefined : selectedSec,
        lastEntryId: selectedEntryId,
        lastDocId: selectedDocId,
      });
    }, 220);
    return () => window.clearTimeout(timer);
  }, [
    doneEntryIds,
    todoEntryIds,
    bookmarkedIds,
    selfcheckProfile,
    selfcheckDisabledMods,
    selfcheckAnswers,
    mode,
    selectedSec,
    selectedEntryId,
    selectedDocId,
  ]);

  const chapters: LifeGuideChapter[] = useMemo(() => corpus?.chapters || [], [corpus]);

  const allEntries = useMemo(() => {
    const out: LifeGuideEntry[] = [];
    for (const ch of chapters) {
      for (const e of ch.entries) out.push(e);
    }
    return out;
  }, [chapters]);

  const entryById = useMemo(() => {
    const map = new Map<string, LifeGuideEntry>();
    for (const e of allEntries) map.set(e.id, e);
    return map;
  }, [allEntries]);

  useEffect(() => {
    if (!initialEntryRequest?.id || appliedEntrySeqRef.current === initialEntryRequest.seq) return;
    const target = entryById.get(initialEntryRequest.id);
    if (!target) return;
    appliedEntrySeqRef.current = initialEntryRequest.seq;
    setMode('explore');
    setExploreResultsOpen(true);
    setSelectedEntryId(target.id);
    setMobilePane('reader');
    setActiveTermMeaning(null);
  }, [initialEntryRequest, entryById]);

  const entryBySecAndN = useMemo(() => {
    const map = new Map<string, LifeGuideEntry>();
    for (const e of allEntries) map.set(`${e.sec}-${e.n}`, e);
    return map;
  }, [allEntries]);

  const chapterBySec = useMemo(() => {
    const map = new Map<number, LifeGuideChapter>();
    for (const ch of chapters) map.set(ch.n, ch);
    return map;
  }, [chapters]);

  const ratioCounts = useMemo(() => {
    let ultra = 0;
    let high = 0;
    let gradeA = 0;
    for (const e of allEntries) {
      if (e.ratio === '极高') ultra += 1;
      else if (e.ratio === '高') high += 1;
      if (e.grade === 'A') gradeA += 1;
    }
    return { total: allEntries.length, ultra, high, gradeA };
  }, [allEntries]);

  const filteredEntries = useMemo(() => {
    const rawQ = searchQuery.trim().toLowerCase();
    const tokens = rawQ ? rawQ.split(/\s+/).filter(Boolean) : [];
    const matched: Array<{ entry: LifeGuideEntry; score: number }> = [];

    for (const e of allEntries) {
      if (selectedSec !== 'all' && e.sec !== selectedSec) continue;
      if (ratioFilters.length > 0 && !ratioFilters.includes(e.ratio)) continue;
      if (gradeFilters.length > 0 && !gradeFilters.includes(e.grade)) continue;
      if (lensFilters.length > 0 && !lensFilters.includes(e.lens)) continue;
      if (moneyFilters.length > 0 && !moneyFilters.includes(e.money)) continue;
      if (timeFilters.length > 0 && !timeFilters.includes(e.time)) continue;
      if (willFilters.length > 0 && !willFilters.includes(e.will)) continue;
      if (hideDisputed && e.dispute) continue;

      if (tokens.length === 0) {
        matched.push({ entry: e, score: 0 });
        continue;
      }

      const chTitle = chapterBySec.get(e.sec)?.title || '';
      const titleLow = e.title.toLowerCase();
      const humanLow = e.human.toLowerCase();
      const chLow = chTitle.toLowerCase();
      const hay = `${e.sec}节 ${e.n}条 ${chLow} ${titleLow} ${humanLow} ${e.cost} ${e.gain} ${e.note} ${e.src} ${e.lens}`.toLowerCase();

      if (!tokens.every((tk) => hay.includes(tk))) continue;

      let score = 0;
      if (titleLow === rawQ) score += 200;
      else if (titleLow.includes(rawQ)) score += 100;
      if (humanLow.includes(rawQ)) score += 45;
      for (const tk of tokens) {
        if (titleLow.includes(tk)) score += 30;
        if (humanLow.includes(tk)) score += 14;
        if (chLow.includes(tk)) score += 10;
      }
      matched.push({ entry: e, score });
    }

    if (tokens.length > 0) {
      matched.sort(
        (a, b) =>
          b.score - a.score ||
          RATIO_ORDER[a.entry.ratio] - RATIO_ORDER[b.entry.ratio] ||
          GRADE_ORDER[a.entry.grade] - GRADE_ORDER[b.entry.grade] ||
          a.entry.sec - b.entry.sec ||
          a.entry.n - b.entry.n
      );
    }

    return matched.map((m) => m.entry);
  }, [
    allEntries,
    chapterBySec,
    selectedSec,
    ratioFilters,
    gradeFilters,
    lensFilters,
    moneyFilters,
    timeFilters,
    willFilters,
    hideDisputed,
    searchQuery,
  ]);

  const activeEntry = useMemo(() => {
    return (
      (selectedEntryId ? entryById.get(selectedEntryId) : null) ||
      filteredEntries[0] ||
      allEntries[0] ||
      null
    );
  }, [selectedEntryId, entryById, filteredEntries, allEntries]);

  const activeDoc = useMemo(() => {
    const list = docsPack?.docs || [];
    return list.find((d) => d.id === selectedDocId) || list[0] || null;
  }, [docsPack, selectedDocId]);

  const hasStructuredExploreFilters =
    selectedSec !== 'all' ||
    ratioFilters.length > 0 ||
    gradeFilters.length > 0 ||
    lensFilters.length > 0 ||
    moneyFilters.length > 0 ||
    timeFilters.length > 0 ||
    willFilters.length > 0 ||
    hideDisputed;

  const hasActiveExploreFilters =
    hasStructuredExploreFilters || searchQuery.trim().length > 0;

  const showGoogleLanding =
    mode === 'explore' &&
    !exploreResultsOpen &&
    !showFiltersBar &&
    !hasStructuredExploreFilters;

  const resetExploreFilters = useCallback(() => {
    setSearchQuery('');
    setSelectedSec('all');
    setRatioFilters([]);
    setGradeFilters([]);
    setLensFilters([]);
    setMoneyFilters([]);
    setTimeFilters([]);
    setWillFilters([]);
    setHideDisputed(false);
  }, []);

  const submitGoogleSearch = useCallback(
    (overrideQuery?: string) => {
      if (typeof overrideQuery === 'string') {
        setSearchQuery(overrideQuery);
      }
      setExploreResultsOpen(true);
      setMobilePane('list');
      setActiveTermMeaning(null);
      if (filteredEntries.length > 0) {
        setSelectedEntryId(filteredEntries[0].id);
      }
    },
    [filteredEntries]
  );

  const jumpToEntry = useCallback(
    (sec: number, n: number) => {
      const target = entryBySecAndN.get(`${sec}-${n}`);
      if (!target) {
        onToast(`未找到第 ${sec} 节第 ${n} 条`);
        return;
      }
      setMode('explore');
      setExploreResultsOpen(true);
      setSelectedEntryId(target.id);
      setMobilePane('reader');
      setActiveTermMeaning(null);
      if (selectedSec !== 'all' && selectedSec !== sec) {
        setSelectedSec(sec);
      }
    },
    [entryBySecAndN, selectedSec, onToast]
  );

  const findEntryForQuestion = useCallback(
    (sec: number, key: string): LifeGuideEntry | null => {
      const ch = chapterBySec.get(sec);
      if (!ch) return null;
      return ch.entries.find((e) => e.title.includes(key)) || null;
    },
    [chapterBySec]
  );

  // Self-check computations (faithful to selfcheck.html)
  const profileReady = isSelfCheckProfileDone(selfcheckProfile);

  const activeSelfCheckGroups = useMemo(() => {
    return SELFCHECK_GROUPS.map((g) => {
      const modEnabled = !selfcheckDisabledMods.includes(g.mod);
      if (!modEnabled) return { group: g, items: [] as Array<{ q: SelfCheckQuestion; entry: LifeGuideEntry }> };
      const items: Array<{ q: SelfCheckQuestion; entry: LifeGuideEntry }> = [];
      for (const q of g.qs) {
        if (q.when && (!profileReady || !q.when(selfcheckProfile))) continue;
        const entry = findEntryForQuestion(q.sec, q.key);
        if (entry) items.push({ q, entry });
      }
      return { group: g, items };
    }).filter((x) => x.items.length > 0);
  }, [selfcheckDisabledMods, profileReady, selfcheckProfile, findEntryForQuestion]);

  const selfcheckStats = useMemo(() => {
    const flat = activeSelfCheckGroups.flatMap((g) =>
      g.items.map((it) => ({ ...it, groupName: g.group.name }))
    );
    const answeredCount = flat.filter((it) => Boolean(selfcheckAnswers[getSelfCheckQuestionId(it.q)])).length;
    const yesList = flat.filter((it) => selfcheckAnswers[getSelfCheckQuestionId(it.q)] === 'y');
    const noList = flat
      .filter((it) => selfcheckAnswers[getSelfCheckQuestionId(it.q)] === 'n')
      .sort(
        (a, b) =>
          RATIO_ORDER[a.entry.ratio] - RATIO_ORDER[b.entry.ratio] ||
          LEVEL_ORDER[a.entry.level] - LEVEL_ORDER[b.entry.level] ||
          WILL_ORDER[a.entry.will] - WILL_ORDER[b.entry.will] ||
          GRADE_ORDER[a.entry.grade] - GRADE_ORDER[b.entry.grade] ||
          a.entry.cs - b.entry.cs
      );
    const validTotal = yesList.length + noList.length;
    const pctDone = validTotal > 0 ? Math.round((yesList.length / validTotal) * 100) : 0;
    const highRoiCount = noList.filter((it) => it.entry.ratio !== '一般').length;
    const oneTimeCount = noList.filter((it) => it.entry.will === '否').length;
    const freeOneTimeCount = noList.filter((it) => it.entry.will === '否' && it.entry.money === '0').length;
    const disputedCount = noList.filter((it) => it.entry.dispute).length;

    const groupBars = activeSelfCheckGroups
      .map((g) => {
        const y = g.items.filter((it) => selfcheckAnswers[getSelfCheckQuestionId(it.q)] === 'y').length;
        const n = g.items.filter((it) => selfcheckAnswers[getSelfCheckQuestionId(it.q)] === 'n').length;
        const t = y + n;
        return { name: g.group.name, y, t, pct: t > 0 ? y / t : 1 };
      })
      .filter((r) => r.t > 0)
      .sort((a, b) => a.pct - b.pct || b.t - a.t);

    const weakestGroup = groupBars.find((r) => r.t >= 2 && r.pct < 1) || null;

    return {
      totalQuestions: flat.length,
      answeredCount,
      validTotal,
      yesCount: yesList.length,
      noList,
      pctDone,
      highRoiCount,
      oneTimeCount,
      freeOneTimeCount,
      disputedCount,
      groupBars,
      weakestGroup,
    };
  }, [activeSelfCheckGroups, selfcheckAnswers]);

  const handleToggleTodo = useCallback((id: string) => {
    setTodoEntryIds((prev) => toggleInArray(prev, id));
  }, []);

  const handleToggleDone = useCallback((id: string) => {
    setDoneEntryIds((prev) => {
      const next = toggleInArray(prev, id);
      if (!prev.includes(id)) {
        setTodoEntryIds((t) => t.filter((x) => x !== id));
      }
      return next;
    });
  }, []);

  const handleToggleBookmark = useCallback((id: string) => {
    setBookmarkedIds((prev) => toggleInArray(prev, id));
  }, []);

  const handleCopyEntry = useCallback(
    async (e: LifeGuideEntry) => {
      const ch = chapterBySec.get(e.sec);
      const lines = [
        `【高性价比人生指南 · 第 ${e.sec} 节 ${ch?.title || ''} · 第 ${e.n} 条】`,
        cleanLifeGuideMarkdown(e.title),
        `标签：性价比 ${e.ratio} · 证据 ${e.grade} 级 · 收益${e.level}${e.lens ? ` · 口径 ${e.lens}` : ''} · 钱=${e.money} 时间=${e.time} 毅力=${e.will}`,
        e.human ? `说人话：${cleanLifeGuideMarkdown(e.human)}` : '',
        e.cost ? `成本：${cleanLifeGuideMarkdown(e.cost)}` : '',
        e.gain ? `收益：${cleanLifeGuideMarkdown(e.gain)}` : '',
        e.note ? `备注：${cleanLifeGuideMarkdown(e.note)}` : '',
      ].filter(Boolean);
      try {
        await navigator.clipboard.writeText(lines.join('\n'));
        setCopiedId(e.id);
        window.setTimeout(() => setCopiedId((prev) => (prev === e.id ? null : prev)), 1800);
        onToast('条目内容已复制');
      } catch {
        onToast('复制失败，请手动选中复制');
      }
    },
    [chapterBySec, onToast]
  );

  const handleRewriteIdb = async () => {
    setIsWritingIdb(true);
    try {
      const [c, d] = await Promise.all([
        syncAndLoadLifeGuideCorpusIdb(true),
        syncAndLoadLifeGuideDocsIdb(true),
      ]);
      if (c) setCorpus(c);
      if (d) setDocsPack(d);
      const rep = await getOfflineStorageReport();
      if (rep) setStorageReport(rep);
      onToast(
        `已将全书 ${c?.chapters.length || 35} 节（${allEntries.length || 785} 条）及 ${d?.docs.length || 9} 篇专题完整写入本地 IndexedDB`
      );
    } finally {
      setIsWritingIdb(false);
    }
  };

  // Glossary matching for active entry
  const matchedGlossaryTerms = useMemo(() => {
    if (!activeEntry || !corpus?.glossary?.length) return [];
    const hay = `${activeEntry.gain} ${activeEntry.human} ${activeEntry.note}`;
    const hits: Array<{ term: string; meaning: string }> = [];
    const seen = new Set<string>();
    for (const g of corpus.glossary) {
      if (seen.has(g.meaning)) continue;
      if (g.latin) {
        const esc = g.term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        const re = new RegExp(`(?<![A-Za-z0-9])${esc}(?![A-Za-z0-9])`);
        if (re.test(hay)) {
          seen.add(g.meaning);
          hits.push({ term: g.term, meaning: g.meaning });
        }
      } else if (hay.includes(g.term)) {
        seen.add(g.meaning);
        hits.push({ term: g.term, meaning: g.meaning });
      }
      if (hits.length >= 6) break;
    }
    return hits;
  }, [activeEntry, corpus]);

  const savedEntries = useMemo(() => {
    const ids =
      savedSubTab === 'todo' ? todoEntryIds : savedSubTab === 'done' ? doneEntryIds : bookmarkedIds;
    return ids.map((id) => entryById.get(id)).filter((x): x is LifeGuideEntry => Boolean(x));
  }, [savedSubTab, todoEntryIds, doneEntryIds, bookmarkedIds, entryById]);

  const activeCrossRefs = useMemo(() => {
    if (!activeEntry) return [];
    const combined = `${activeEntry.human} ${activeEntry.cost} ${activeEntry.gain} ${activeEntry.note}`;
    return extractLifeGuideCrossRefs(combined, activeEntry.sec).filter(
      (r) => !(r.sec === activeEntry.sec && r.n === activeEntry.n) && entryBySecAndN.has(`${r.sec}-${r.n}`)
    );
  }, [activeEntry, entryBySecAndN]);

  const activeSourceUrls = useMemo(() => {
    if (!activeEntry) return [];
    return extractSafeHttpUrls(activeEntry.src);
  }, [activeEntry]);

  return (
    <div className="h-full flex flex-col overflow-hidden gap-2.5">
      {/* Top Header Bar */}
      <div className="flex items-center justify-between gap-2 border-b border-stone-200/80 dark:border-white/10 pb-2 shrink-0">
        <div className="flex items-center gap-2.5 min-w-0">
          <h2 className="text-base sm:text-lg font-bold tracking-tight text-stone-900 dark:text-stone-50 flex items-center gap-2 whitespace-nowrap shrink-0">
            <Compass className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
            <span>人生指南</span>
          </h2>
          <span className="hidden md:inline text-xs text-stone-500 dark:text-stone-400 truncate tabular-nums">
            高性价比循证生活手册 · {chapters.length || 35} 节 {ratioCounts.total || 785} 条 · 离线存档可用
          </span>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => setShowStorageDrawer((v) => !v)}
            className="hidden sm:inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-stone-200 dark:border-white/12 text-stone-700 dark:text-stone-200 hover:bg-stone-100 dark:hover:bg-white/10 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <HardDrive className="w-3.5 h-3.5" />
            <span className="tabular-nums">
              离线库 {formatBytesCompact(storageReport?.lifeGuideBytes || 0)}
            </span>
          </button>

          {closeButton}
        </div>
      </div>

      {/* On-Demand IndexedDB Archive Inspector */}
      {showStorageDrawer && (
        <div className="shrink-0 rounded-xl border border-stone-200 dark:border-white/12 bg-stone-50/90 dark:bg-neutral-900/80 p-3 text-xs flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2 text-stone-600 dark:text-stone-300 tabular-nums">
            <span>全书正文 {chapters.length} 节 · {ratioCounts.total} 条</span>
            <span aria-hidden="true">·</span>
            <span>极高性价比 {ratioCounts.ultra} 条</span>
            <span aria-hidden="true">·</span>
            <span>A级强证据 {ratioCounts.gradeA} 条</span>
            <span aria-hidden="true">·</span>
            <span>专题长文 {docsPack?.docs.length || 9} 篇</span>
            <span aria-hidden="true">·</span>
            <span>
              IndexedDB：{formatBytesCompact(storageReport?.lifeGuideBytes || 0)}（{storageReport?.persisted ? '持久化保护' : '本地离线就绪'}）
            </span>
          </div>
          <button
            type="button"
            onClick={handleRewriteIdb}
            disabled={isWritingIdb}
            className="inline-flex items-center gap-1.5 px-3 py-1 text-xs font-medium rounded-full bg-[var(--ios-accent)] text-white hover:opacity-90 transition-all whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-60"
          >
            <RefreshCw className={`w-3 h-3 ${isWritingIdb ? 'animate-spin' : ''}`} />
            <span>{isWritingIdb ? '写入中...' : '校验并写入离线库'}</span>
          </button>
        </div>
      )}

      {/* Mode Switcher Bar (4 Modes) */}
      <div className="flex flex-wrap items-center justify-between gap-2 shrink-0">
        <div className="flex items-center gap-1 p-1 bg-[#F2F2F7] dark:bg-[#2C2C2E] rounded-xl overflow-x-auto no-scrollbar mask-fade-x max-w-full">
          {(
            [
              { id: 'explore', label: `高性价比检索 (${ratioCounts.total || 785})`, icon: Search },
              { id: 'selfcheck', label: '生活自查', icon: ClipboardCheck },
              { id: 'docs', label: `专题清单 (${docsPack?.docs.length || 9})`, icon: BookOpen },
              { id: 'saved', label: `待办与收藏 (${todoEntryIds.length + bookmarkedIds.length})`, icon: ListTodo },
            ] as Array<{ id: GuideMode; label: string; icon: React.ComponentType<{ className?: string }> }>
          ).map((tab) => {
            const Icon = tab.icon;
            const active = mode === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => {
                  setMode(tab.id);
                  setMobilePane('list');
                }}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg transition-colors whitespace-nowrap shrink-0 tabular-nums cursor-pointer ${
                  active
                    ? 'bg-white dark:bg-[#1C1C1E] text-stone-900 dark:text-stone-50 shadow-xs'
                    : 'text-stone-600 dark:text-stone-400 hover:text-stone-900 dark:hover:text-stone-100'
                }`}
              >
                <Icon className="w-3.5 h-3.5 shrink-0" />
                <span>{tab.label}</span>
              </button>
            );
          })}
        </div>

        {mode === 'explore' && !showGoogleLanding && (
          <div className="flex items-center gap-1.5 flex-1 sm:flex-initial min-w-[210px]">
            <form
              onSubmit={(e) => {
                e.preventDefault();
                submitGoogleSearch();
              }}
              className="relative flex-1 sm:w-64"
            >
              <Search className="w-3.5 h-3.5 text-stone-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="搜关键词（支持多词空格组合）..."
                className="w-full pl-8 pr-7 py-1.5 text-base sm:text-xs rounded-full bg-white dark:bg-[#1C1C1E] border border-black/[0.08] dark:border-white/[0.12] text-stone-900 dark:text-stone-100 placeholder:text-stone-400 shadow-xs focus:outline-none focus:border-[var(--ios-accent)]"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  aria-label="清空搜索"
                  className="absolute right-2 top-1/2 -translate-y-1/2 text-stone-400 hover:text-stone-700 dark:hover:text-stone-200 cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </form>

            <button
              type="button"
              onClick={() => setShowFiltersBar((v) => !v)}
              className={`inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium rounded-full border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                showFiltersBar || hasActiveExploreFilters
                  ? 'border-emerald-600/40 bg-emerald-500/10 text-emerald-800 dark:text-emerald-300'
                  : 'border-stone-200 dark:border-white/12 text-stone-700 dark:text-stone-200 hover:bg-stone-100 dark:hover:bg-white/10'
              }`}
            >
              <SlidersHorizontal className="w-3.5 h-3.5" />
              <span>筛选</span>
            </button>

            <button
              type="button"
              onClick={() => {
                resetExploreFilters();
                setShowFiltersBar(false);
                setExploreResultsOpen(false);
              }}
              className="inline-flex items-center px-2.5 py-1.5 text-xs font-medium rounded-full border border-stone-200 dark:border-white/12 text-stone-600 dark:text-stone-300 hover:bg-stone-100 dark:hover:bg-white/10 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              搜索首页
            </button>
          </div>
        )}
      </div>

      {isLoadingCorpus ? (
        <div className="flex-1 min-h-0 flex items-center justify-center text-xs text-stone-500 dark:text-stone-400">
          正在从本地 IndexedDB 加载《高性价比人生指南》离线库...
        </div>
      ) : (
        <>
          {/* ================= MODE 1: HIGH-ROI EXPLORER (GOOGLE-STYLE SEARCH + READER) ================= */}
          {mode === 'explore' && showGoogleLanding && (
            <div className="flex-1 min-h-0 flex flex-col items-center justify-center px-4 sm:px-6 pt-6 pb-24 overflow-y-auto">
              <div className="w-full max-w-xl flex flex-col items-center">
                {/* Clean Centered Subtitle (avoids duplicate header title) */}
                <div className="text-center mb-5 sm:mb-6 select-none space-y-1">
                  <p className="text-lg sm:text-2xl font-semibold tracking-tight text-stone-900 dark:text-stone-50">
                    循证生活百科检索
                  </p>
                  <p className="text-xs text-stone-500 dark:text-stone-400">
                    输入生活问题或点击下方精选专题，直达循证建议与研究出处
                  </p>
                </div>

                {/* Centered Rounded Search Pill + Live Autocomplete Suggestions */}
                <div className="relative w-full">
                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      submitGoogleSearch();
                    }}
                    className="w-full rounded-full bg-white dark:bg-[#1C1C1E] border border-black/[0.08] dark:border-white/[0.12] shadow-sm hover:shadow-md focus-within:shadow-md focus-within:border-[var(--ios-accent)] px-4 sm:px-5 py-2.5 sm:py-3 flex items-center gap-3 transition-all"
                  >
                    <Search className="w-4 h-4 sm:w-5 sm:h-5 text-stone-400 shrink-0" />
                    <input
                      type="text"
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
                      placeholder="搜任何生活问题：睡眠、低钠盐、裁员、买房防坑..."
                      className="flex-1 min-w-0 bg-transparent text-base text-stone-900 dark:text-stone-100 placeholder:text-stone-400 focus:outline-none"
                    />
                    {searchQuery && (
                      <button
                        type="button"
                        onClick={() => setSearchQuery('')}
                        aria-label="清空搜索"
                        className="w-7 h-7 rounded-full flex items-center justify-center text-stone-400 hover:text-stone-700 dark:hover:text-stone-200 hover:bg-stone-100 dark:hover:bg-white/10 cursor-pointer shrink-0"
                      >
                        <X className="w-4 h-4" />
                      </button>
                    )}
                  </form>

                  {/* Instant Google-style Search Suggestions while typing */}
                  {searchQuery.trim().length > 0 && (
                    <div className="mt-2 rounded-2xl bg-white dark:bg-neutral-900 border border-stone-200 dark:border-white/15 shadow-xl overflow-hidden divide-y divide-stone-100 dark:divide-white/8">
                      {filteredEntries.length === 0 ? (
                        <div className="px-4 py-3 text-xs text-stone-500 dark:text-stone-400">
                          未找到与 “{searchQuery.trim()}” 匹配的条目，试试更换关键词或空格分隔多词
                        </div>
                      ) : (
                        <>
                          {filteredEntries.slice(0, 6).map((entry) => (
                            <button
                              key={entry.id}
                              type="button"
                              onClick={() => {
                                setSelectedEntryId(entry.id);
                                setExploreResultsOpen(true);
                                setMobilePane('reader');
                                setActiveTermMeaning(null);
                              }}
                              className="w-full text-left px-4 py-2.5 hover:bg-stone-50 dark:hover:bg-white/[0.06] flex items-center justify-between gap-3 transition-colors cursor-pointer"
                            >
                              <div className="flex items-center gap-2.5 min-w-0">
                                <Search className="w-3.5 h-3.5 text-stone-400 shrink-0" />
                                <span className="text-xs sm:text-sm text-stone-800 dark:text-stone-100 truncate">
                                  {cleanLifeGuideMarkdown(entry.title)}
                                </span>
                              </div>
                              <span className="text-[11px] text-stone-400 dark:text-stone-500 shrink-0 tabular-nums">
                                第{entry.sec}节 · {entry.ratio}
                              </span>
                            </button>
                          ))}
                          <button
                            type="button"
                            onClick={() => submitGoogleSearch()}
                            className="w-full px-4 py-2 text-center text-xs font-medium text-emerald-700 dark:text-emerald-400 hover:bg-stone-50 dark:hover:bg-white/[0.06] cursor-pointer tabular-nums"
                          >
                            查看全部 {filteredEntries.length} 条结果 →
                          </button>
                        </>
                      )}
                    </div>
                  )}
                </div>

                {/* Clean Google Search Button */}
                <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
                  <button
                    type="button"
                    onClick={() => submitGoogleSearch()}
                    className="px-5 py-2 text-xs sm:text-sm font-medium rounded-lg bg-stone-100 dark:bg-white/[0.08] hover:bg-stone-200/80 dark:hover:bg-white/[0.14] border border-transparent hover:border-stone-300/70 dark:hover:border-white/15 text-stone-800 dark:text-stone-100 transition-colors cursor-pointer"
                  >
                    指南搜索
                  </button>
                </div>

                {/* Quiet Quick Topic Links (Zero pill clutter) */}
                <div className="mt-7 flex flex-wrap items-center justify-center gap-x-4 gap-y-2 text-xs text-stone-500 dark:text-stone-400">
                  {[
                    { label: '省钱防坑', apply: () => setSelectedSec(5) },
                    { label: '急救保命', apply: () => setSelectedSec(13) },
                    { label: '慢病长寿', apply: () => setSelectedSec(2) },
                    { label: '职场工伤', apply: () => setSelectedSec(19) },
                    {
                      label: '不花钱一次办完',
                      apply: () => {
                        setMoneyFilters(['0']);
                        setWillFilters(['否']);
                      },
                    },
                    {
                      label: 'A级强证据',
                      apply: () => setGradeFilters(['A']),
                    },
                    { label: `全部 ${ratioCounts.total || 785} 条`, apply: () => {} },
                  ].map((item) => (
                    <button
                      key={item.label}
                      type="button"
                      onClick={() => {
                        resetExploreFilters();
                        item.apply();
                        setExploreResultsOpen(true);
                        setMobilePane('list');
                      }}
                      className="hover:text-stone-900 dark:hover:text-stone-100 hover:underline underline-offset-4 transition-colors cursor-pointer"
                    >
                      {item.label}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          )}

          {mode === 'explore' && !showGoogleLanding && (
            <div className="flex-1 min-h-0 flex flex-col gap-2 overflow-hidden">
              {/* Quick Presets Row */}
              <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5 no-scrollbar mask-fade-x shrink-0">
                <button
                  type="button"
                  onClick={() => {
                    resetExploreFilters();
                    setRatioFilters(['极高']);
                  }}
                  className={`px-2.5 py-1 text-xs font-medium rounded-full border whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                    ratioFilters.length === 1 && ratioFilters[0] === '极高' && selectedSec === 'all' && gradeFilters.length === 0
                      ? 'bg-[var(--ios-accent)] text-white border-[var(--ios-accent)]'
                      : 'border-black/[0.08] dark:border-white/12 text-stone-600 dark:text-stone-300 hover:bg-black/[0.04] dark:hover:bg-white/10'
                  }`}
                >
                  性价比极高 ({ratioCounts.ultra})
                </button>
                <button
                  type="button"
                  onClick={() => {
                    resetExploreFilters();
                    setGradeFilters(['A']);
                  }}
                  className={`px-2.5 py-1 text-xs font-medium rounded-full border whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                    gradeFilters.length === 1 && gradeFilters[0] === 'A' && ratioFilters.length === 0
                      ? 'bg-[var(--ios-accent)] text-white border-[var(--ios-accent)]'
                      : 'border-black/[0.08] dark:border-white/12 text-stone-600 dark:text-stone-300 hover:bg-black/[0.04] dark:hover:bg-white/10'
                  }`}
                >
                  A 级强证据 ({ratioCounts.gradeA})
                </button>
                <button
                  type="button"
                  onClick={() => {
                    resetExploreFilters();
                    setMoneyFilters(['0']);
                    setWillFilters(['否']);
                  }}
                  className={`px-2.5 py-1 text-xs font-medium rounded-full border whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                    moneyFilters.includes('0') && willFilters.includes('否')
                      ? 'bg-[var(--ios-accent)] text-white border-[var(--ios-accent)]'
                      : 'border-black/[0.08] dark:border-white/12 text-stone-600 dark:text-stone-300 hover:bg-black/[0.04] dark:hover:bg-white/10'
                  }`}
                >
                  不花钱 · 一次办完
                </button>
                {[
                  { sec: 5, label: '第5节 省钱防坑' },
                  { sec: 13, label: '第13节 急救保命' },
                  { sec: 8, label: '第8节 别搭进去' },
                  { sec: 19, label: '第19节 职场工伤' },
                  { sec: 2, label: '第2节 慢病长寿' },
                ].map((preset) => (
                  <button
                    key={preset.sec}
                    type="button"
                    onClick={() => {
                      resetExploreFilters();
                      setSelectedSec(preset.sec);
                    }}
                    className={`px-2.5 py-1 text-xs font-medium rounded-full border whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                      selectedSec === preset.sec
                        ? 'bg-[var(--ios-accent)] text-white border-[var(--ios-accent)]'
                        : 'border-black/[0.08] dark:border-white/12 text-stone-600 dark:text-stone-300 hover:bg-black/[0.04] dark:hover:bg-white/10'
                    }`}
                  >
                    {preset.label}
                  </button>
                ))}
                {hasActiveExploreFilters && (
                  <button
                    type="button"
                    onClick={resetExploreFilters}
                    className="px-2.5 py-1 text-xs font-medium rounded-full text-stone-600 dark:text-stone-300 hover:underline whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    清空筛选
                  </button>
                )}
              </div>

              {/* Multi-Dimensional Filter Panel (Money / Time / Will / Ratio / Lens / Grade / Chapter) */}
              {showFiltersBar && (
                <div className="shrink-0 rounded-2xl border border-black/[0.06] dark:border-white/[0.08] bg-white dark:bg-[#1C1C1E] p-3 text-xs space-y-2.5">
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
                    <label className="flex items-center gap-2">
                      <span className="text-stone-500 dark:text-stone-400 shrink-0 w-14">所属章节</span>
                      <select
                        value={selectedSec}
                        onChange={(e) =>
                          setSelectedSec(e.target.value === 'all' ? 'all' : Number(e.target.value))
                        }
                        className="flex-1 min-w-0 px-2 py-1 rounded-lg bg-[#F2F2F7] dark:bg-[#2C2C2E] border border-black/[0.06] dark:border-white/[0.08] text-stone-900 dark:text-stone-100 text-base sm:text-xs"
                      >
                        <option value="all">全部 35 节</option>
                        {chapters.map((ch) => (
                          <option key={ch.n} value={ch.n}>
                            第 {ch.n} 节 · {ch.title} ({ch.entries.length})
                          </option>
                        ))}
                      </select>
                    </label>

                    <div className="flex items-center gap-1.5 flex-wrap">
                      <span className="text-stone-500 dark:text-stone-400 shrink-0 w-12">性价比</span>
                      {(['极高', '高', '一般'] as LifeGuideRatio[]).map((r) => (
                        <button
                          key={r}
                          type="button"
                          onClick={() => setRatioFilters((prev) => toggleInArray(prev, r))}
                          className={`px-2 py-0.5 rounded-md border text-xs cursor-pointer ${
                            ratioFilters.includes(r)
                              ? 'bg-[var(--ios-accent)] text-white border-[var(--ios-accent)]'
                              : 'border-black/[0.08] dark:border-white/15 text-stone-600 dark:text-stone-300'
                          }`}
                        >
                          {r}
                        </button>
                      ))}
                    </div>

                    <div className="flex items-center gap-1.5 flex-wrap">
                      <span className="text-stone-500 dark:text-stone-400 shrink-0 w-12">证据级</span>
                      {(['A', 'B', 'C'] as LifeGuideGrade[]).map((g) => (
                        <button
                          key={g}
                          type="button"
                          onClick={() => setGradeFilters((prev) => toggleInArray(prev, g))}
                          className={`px-2 py-0.5 rounded-md border text-xs cursor-pointer ${
                            gradeFilters.includes(g)
                              ? 'bg-[var(--ios-accent)] text-white border-[var(--ios-accent)]'
                              : 'border-black/[0.08] dark:border-white/15 text-stone-600 dark:text-stone-300'
                          }`}
                        >
                          {g} 级
                        </button>
                      ))}
                    </div>

                    <div className="flex items-center gap-1.5 flex-wrap">
                      <span className="text-stone-500 dark:text-stone-400 shrink-0 w-14">换回什么</span>
                      {['死亡率', '金钱', '时间', '自由'].map((lens) => (
                        <button
                          key={lens}
                          type="button"
                          onClick={() => setLensFilters((prev) => toggleInArray(prev, lens))}
                          className={`px-2 py-0.5 rounded-md border text-xs cursor-pointer ${
                            lensFilters.includes(lens)
                              ? 'bg-[var(--ios-accent)] text-white border-[var(--ios-accent)]'
                              : 'border-black/[0.08] dark:border-white/15 text-stone-600 dark:text-stone-300'
                          }`}
                        >
                          {lens}
                        </button>
                      ))}
                    </div>

                    <div className="flex items-center gap-1.5 flex-wrap">
                      <span className="text-stone-500 dark:text-stone-400 shrink-0 w-12">花钱</span>
                      {(
                        [
                          { id: '0', label: '不花钱' },
                          { id: '少', label: '少' },
                          { id: '多', label: '多' },
                        ] as Array<{ id: LifeGuideMoney; label: string }>
                      ).map((m) => (
                        <button
                          key={m.id}
                          type="button"
                          onClick={() => setMoneyFilters((prev) => toggleInArray(prev, m.id))}
                          className={`px-2 py-0.5 rounded-md border text-xs cursor-pointer ${
                            moneyFilters.includes(m.id)
                              ? 'bg-[var(--ios-accent)] text-white border-[var(--ios-accent)]'
                              : 'border-black/[0.08] dark:border-white/15 text-stone-600 dark:text-stone-300'
                          }`}
                        >
                          {m.label}
                        </button>
                      ))}
                    </div>

                    <div className="flex items-center gap-1.5 flex-wrap">
                      <span className="text-stone-500 dark:text-stone-400 shrink-0 w-12">毅力</span>
                      {(
                        [
                          { id: '否', label: '不用改' },
                          { id: '些', label: '改小习惯' },
                          { id: '是', label: '长期坚持' },
                        ] as Array<{ id: LifeGuideWill; label: string }>
                      ).map((w) => (
                        <button
                          key={w.id}
                          type="button"
                          onClick={() => setWillFilters((prev) => toggleInArray(prev, w.id))}
                          className={`px-2 py-0.5 rounded-md border text-xs cursor-pointer ${
                            willFilters.includes(w.id)
                              ? 'bg-[var(--ios-accent)] text-white border-[var(--ios-accent)]'
                              : 'border-black/[0.08] dark:border-white/15 text-stone-600 dark:text-stone-300'
                          }`}
                        >
                          {w.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2 pt-1.5 border-t border-black/[0.06] dark:border-white/10">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="text-stone-500 dark:text-stone-400">时间成本：</span>
                      {(
                        [
                          { id: '少', label: '省时间' },
                          { id: '中', label: '中等' },
                          { id: '多', label: '耗时多' },
                        ] as Array<{ id: LifeGuideTime; label: string }>
                      ).map((tm) => (
                        <button
                          key={tm.id}
                          type="button"
                          onClick={() => setTimeFilters((prev) => toggleInArray(prev, tm.id))}
                          className={`px-2 py-0.5 rounded-md border text-xs cursor-pointer ${
                            timeFilters.includes(tm.id)
                              ? 'bg-[var(--ios-accent)] text-white border-[var(--ios-accent)]'
                              : 'border-black/[0.08] dark:border-white/15 text-stone-600 dark:text-stone-300'
                          }`}
                        >
                          {tm.label}
                        </button>
                      ))}
                    </div>
                    <label className="inline-flex items-center gap-1.5 cursor-pointer text-stone-600 dark:text-stone-300">
                      <input
                        type="checkbox"
                        checked={hideDisputed}
                        onChange={(e) => setHideDisputed(e.target.checked)}
                        className="rounded border-stone-300"
                      />
                      <span>隐藏有争议条目</span>
                    </label>
                  </div>
                </div>
              )}

              {/* Split List & Evidence Reader */}
              <div className="flex-1 min-h-0 grid grid-cols-1 lg:grid-cols-12 gap-3 overflow-hidden">
                {/* Left Catalog List */}
                <div
                  className={`lg:col-span-5 min-h-0 flex flex-col border border-black/[0.06] dark:border-white/[0.08] rounded-2xl bg-white dark:bg-[#1C1C1E] overflow-hidden ${
                    mobilePane === 'reader' ? 'hidden lg:flex' : 'flex'
                  }`}
                >
                  <div className="px-3.5 py-2 border-b border-black/[0.06] dark:border-white/10 flex items-center justify-between text-xs text-stone-500 dark:text-stone-400 shrink-0 tabular-nums">
                    <span>
                      {selectedSec === 'all'
                        ? `匹配 ${filteredEntries.length} 条`
                        : `第 ${selectedSec} 节 · ${chapterBySec.get(selectedSec)?.title || ''} (${filteredEntries.length})`}
                    </span>
                    <span>已做到 {doneEntryIds.length} · 待办 {todoEntryIds.length}</span>
                  </div>

                  <div className="flex-1 min-h-0 overflow-y-auto pb-24 divide-y divide-black/[0.06] dark:divide-white/10">
                    {filteredEntries.length === 0 ? (
                      <div className="p-8 text-center text-xs text-stone-500 dark:text-stone-400 space-y-2">
                        <p>当前筛选条件下没有匹配条目。</p>
                        <button
                          type="button"
                          onClick={resetExploreFilters}
                          className="px-3 py-1 rounded-md border border-black/[0.08] dark:border-white/15 text-stone-700 dark:text-stone-200 hover:bg-black/[0.04] dark:hover:bg-white/10 cursor-pointer"
                        >
                          重置所有筛选
                        </button>
                      </div>
                    ) : (
                      filteredEntries.map((entry) => {
                        const isSelected = activeEntry?.id === entry.id;
                        const isDone = doneEntryIds.includes(entry.id);
                        const isTodo = todoEntryIds.includes(entry.id);
                        return (
                          <button
                            key={entry.id}
                            type="button"
                            onClick={() => {
                              setSelectedEntryId(entry.id);
                              setMobilePane('reader');
                              setActiveTermMeaning(null);
                            }}
                            className={`w-full text-left px-3.5 py-2.5 ios-list-cv transition-colors cursor-pointer block ${
                              isSelected
                                ? 'bg-[var(--ios-accent-soft)]'
                                : 'hover:bg-black/[0.025] dark:hover:bg-white/[0.04]'
                            }`}
                          >
                            {/* Clean unboxed typographic metadata row — zero pills */}
                            <div className="flex items-center justify-between gap-2 text-[11px] text-stone-500 dark:text-stone-400 mb-1 tabular-nums">
                              <div className="flex items-center gap-1.5 min-w-0 truncate">
                                <span>第 {entry.sec} 节第 {entry.n} 条</span>
                                <span aria-hidden="true">·</span>
                                <span
                                  className={
                                    entry.ratio === '极高'
                                      ? 'font-semibold text-emerald-700 dark:text-emerald-400'
                                      : entry.ratio === '高'
                                      ? 'font-semibold text-blue-700 dark:text-blue-400'
                                      : ''
                                  }
                                >
                                  性价比 {entry.ratio}
                                </span>
                                <span aria-hidden="true">·</span>
                                <span
                                  className={
                                    entry.grade === 'A'
                                      ? 'font-semibold text-stone-800 dark:text-stone-200'
                                      : ''
                                  }
                                >
                                  证据 {entry.grade}
                                </span>
                              </div>
                              <div className="flex items-center gap-1.5 shrink-0">
                                {entry.lens && <span>{entry.lens}</span>}
                                {isDone && (
                                  <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                                )}
                                {!isDone && isTodo && (
                                  <CircleDot className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400" />
                                )}
                              </div>
                            </div>

                            <h3 className="text-[13.5px] font-semibold text-stone-900 dark:text-stone-50 leading-snug mb-1">
                              {cleanLifeGuideMarkdown(entry.title)}
                            </h3>

                            {entry.human && (
                              <p className="text-xs text-stone-600 dark:text-stone-400 line-clamp-2 leading-relaxed">
                                {cleanLifeGuideMarkdown(entry.human)}
                              </p>
                            )}
                          </button>
                        );
                      })
                    )}
                  </div>
                </div>

                {/* Right Detail Reader */}
                <div
                  className={`lg:col-span-7 min-h-0 flex flex-col border border-black/[0.06] dark:border-white/[0.08] rounded-2xl bg-white dark:bg-[#1C1C1E] overflow-hidden ${
                    mobilePane === 'list' ? 'hidden lg:flex' : 'flex'
                  }`}
                >
                  {!activeEntry ? (
                    <div className="flex-1 flex items-center justify-center p-8 text-xs text-stone-500 dark:text-stone-400">
                      从左侧目录选择一条人生指南查看详情与循证来源。
                    </div>
                  ) : (
                    <>
                      {/* Reader Action Toolbar */}
                      <div className="px-4 py-2 border-b border-stone-200/80 dark:border-white/10 flex items-center justify-between gap-2 shrink-0">
                        <div className="flex items-center gap-2 min-w-0">
                          <CircleBackButton
                            onClick={() => setMobilePane('list')}
                            ariaLabel="返回目录"
                            className="lg:hidden"
                          />
                          <span className="text-xs text-stone-500 dark:text-stone-400 truncate tabular-nums">
                            第 {activeEntry.sec} 节 · {chapterBySec.get(activeEntry.sec)?.title} · 第 {activeEntry.n} 条
                          </span>
                        </div>

                        <div className="flex items-center gap-1.5 shrink-0">
                          <button
                            type="button"
                            onClick={() => handleToggleTodo(activeEntry.id)}
                            className={`inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                              todoEntryIds.includes(activeEntry.id)
                                ? 'border-amber-600/40 bg-amber-500/10 text-amber-800 dark:text-amber-300'
                                : 'border-stone-200 dark:border-white/15 text-stone-700 dark:text-stone-200 hover:bg-stone-100 dark:hover:bg-white/10'
                            }`}
                          >
                            <CircleDot className="w-3.5 h-3.5" />
                            <span>{todoEntryIds.includes(activeEntry.id) ? '在待办' : '加待办'}</span>
                          </button>

                          <button
                            type="button"
                            onClick={() => handleToggleDone(activeEntry.id)}
                            className={`inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                              doneEntryIds.includes(activeEntry.id)
                                ? 'border-emerald-600/40 bg-emerald-500/10 text-emerald-800 dark:text-emerald-300'
                                : 'border-stone-200 dark:border-white/15 text-stone-700 dark:text-stone-200 hover:bg-stone-100 dark:hover:bg-white/10'
                            }`}
                          >
                            <CheckCircle2 className="w-3.5 h-3.5" />
                            <span>{doneEntryIds.includes(activeEntry.id) ? '已做到' : '标做到'}</span>
                          </button>

                          <button
                            type="button"
                            onClick={() => handleToggleBookmark(activeEntry.id)}
                            aria-label="收藏条目"
                            className={`inline-flex items-center gap-1 px-2 py-1 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                              bookmarkedIds.includes(activeEntry.id)
                                ? 'border-amber-600/40 bg-amber-500/10 text-amber-800 dark:text-amber-300'
                                : 'border-stone-200 dark:border-white/15 text-stone-700 dark:text-stone-200 hover:bg-stone-100 dark:hover:bg-white/10'
                            }`}
                          >
                            <Bookmark
                              className={`w-3.5 h-3.5 ${
                                bookmarkedIds.includes(activeEntry.id) ? 'fill-current' : ''
                              }`}
                            />
                          </button>

                          <button
                            type="button"
                            onClick={() => handleCopyEntry(activeEntry)}
                            aria-label="复制条目"
                            className="inline-flex items-center gap-1 px-2 py-1 text-xs font-medium rounded-lg border border-stone-200 dark:border-white/15 text-stone-700 dark:text-stone-200 hover:bg-stone-100 dark:hover:bg-white/10 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                          >
                            {copiedId === activeEntry.id ? (
                              <Check className="w-3.5 h-3.5 text-emerald-600" />
                            ) : (
                              <Copy className="w-3.5 h-3.5" />
                            )}
                          </button>
                        </div>
                      </div>

                      {/* Prose Area */}
                      <div className="flex-1 min-h-0 overflow-y-auto px-5 sm:px-7 pt-5 pb-24">
                        <article className="max-w-prose mx-auto space-y-4">
                          {/* Quiet Typographic Metadata Line (Zero Pills) */}
                          <div className="flex flex-wrap items-center gap-2 text-xs text-stone-500 dark:text-stone-400 tabular-nums">
                            <span
                              className={
                                activeEntry.ratio === '极高'
                                  ? 'font-semibold text-emerald-700 dark:text-emerald-400'
                                  : activeEntry.ratio === '高'
                                  ? 'font-semibold text-blue-700 dark:text-blue-400'
                                  : 'font-semibold text-stone-700 dark:text-stone-300'
                              }
                            >
                              性价比 {activeEntry.ratio}
                            </span>
                            <span aria-hidden="true">·</span>
                            <span className="font-semibold text-stone-800 dark:text-stone-200">
                              证据 {activeEntry.grade} 级
                            </span>
                            <span aria-hidden="true">·</span>
                            <span>收益量级 {activeEntry.level}</span>
                            {activeEntry.lens && (
                              <>
                                <span aria-hidden="true">·</span>
                                <span>口径 {activeEntry.lens}</span>
                              </>
                            )}
                            <span aria-hidden="true">·</span>
                            <span>
                              钱={activeEntry.money} / 时间={activeEntry.time} / 毅力={activeEntry.will}
                            </span>
                            {activeEntry.dispute && (
                              <>
                                <span aria-hidden="true">·</span>
                                <span className="font-semibold text-amber-700 dark:text-amber-400">
                                  证据存在争议
                                </span>
                              </>
                            )}
                          </div>

                          <h1 className="text-lg sm:text-xl font-bold text-stone-900 dark:text-stone-50 leading-snug text-balance">
                            {cleanLifeGuideMarkdown(activeEntry.title)}
                          </h1>

                          {/* Say-In-Plain-Chinese (说人话) — separated by hairline top/bottom borders */}
                          {activeEntry.human && (
                            <div className="py-3.5 border-y border-stone-200 dark:border-white/12 space-y-1">
                              <div className="text-xs font-semibold text-stone-500 dark:text-stone-400">
                                说人话
                              </div>
                              <p className="text-[14.5px] sm:text-[15px] text-stone-900 dark:text-stone-100 leading-relaxed font-medium">
                                {cleanLifeGuideMarkdown(activeEntry.human)}
                              </p>
                            </div>
                          )}

                          {/* Cost */}
                          {activeEntry.cost && (
                            <div className="space-y-1">
                              <div className="text-xs font-semibold text-stone-500 dark:text-stone-400">
                                要花的成本
                              </div>
                              <p className="text-sm text-stone-800 dark:text-stone-200 leading-relaxed">
                                {cleanLifeGuideMarkdown(activeEntry.cost)}
                              </p>
                            </div>
                          )}

                          {/* Detailed Evidence & Stats */}
                          {activeEntry.gain && (
                            <div className="space-y-1">
                              <div className="text-xs font-semibold text-stone-500 dark:text-stone-400">
                                收益与原始研究数字
                              </div>
                              <p className="text-[13.5px] text-stone-700 dark:text-stone-300 leading-[1.75]">
                                {cleanLifeGuideMarkdown(activeEntry.gain)}
                              </p>
                            </div>
                          )}

                          {/* Glossary Term Helper (读懂数字) */}
                          {matchedGlossaryTerms.length > 0 && (
                            <div className="rounded-lg border border-stone-200/80 dark:border-white/10 bg-white/70 dark:bg-white/[0.03] p-3 space-y-2">
                              <div className="flex items-center gap-1.5 text-xs font-medium text-stone-600 dark:text-stone-300">
                                <Info className="w-3.5 h-3.5 shrink-0" />
                                <span>读懂数字（点击术语查看通俗解释）：</span>
                              </div>
                              <div className="flex flex-wrap gap-1.5">
                                {matchedGlossaryTerms.map((g) => (
                                  <button
                                    key={g.term}
                                    type="button"
                                    onClick={() =>
                                      setActiveTermMeaning((prev) =>
                                        prev?.term === g.term ? null : g
                                      )
                                    }
                                    className={`px-2 py-0.5 text-xs rounded border cursor-pointer transition-colors ${
                                      activeTermMeaning?.term === g.term
                                        ? 'bg-[var(--ios-accent)] text-white border-[var(--ios-accent)] font-semibold'
                                        : 'border-black/[0.08] dark:border-white/15 text-stone-700 dark:text-stone-300 hover:bg-black/[0.04] dark:hover:bg-white/10'
                                    }`}
                                  >
                                    {g.term}
                                  </button>
                                ))}
                              </div>
                              {activeTermMeaning && (
                                <p className="text-xs text-stone-700 dark:text-stone-200 leading-relaxed pt-1 border-t border-stone-200/60 dark:border-white/10">
                                  <strong className="font-semibold">{activeTermMeaning.term}：</strong>
                                  {activeTermMeaning.meaning}
                                </p>
                              )}
                            </div>
                          )}

                          {/* Caution / Notes */}
                          {activeEntry.note && (
                            <div className="rounded-lg border border-amber-500/25 bg-amber-500/[0.06] p-3.5 space-y-1">
                              <div className="text-xs font-semibold text-amber-800 dark:text-amber-300">
                                适用条件与备注
                              </div>
                              <p className="text-xs sm:text-[13px] text-stone-700 dark:text-stone-300 leading-relaxed">
                                {cleanLifeGuideMarkdown(activeEntry.note)}
                              </p>
                            </div>
                          )}

                          {/* Cross-References */}
                          {activeCrossRefs.length > 0 && (
                            <div className="space-y-1.5 pt-2 border-t border-stone-200/70 dark:border-white/10">
                              <div className="text-xs font-semibold text-stone-500 dark:text-stone-400">
                                相关条目指路
                              </div>
                              <div className="flex flex-wrap gap-2">
                                {activeCrossRefs.map((ref) => {
                                  const target = entryBySecAndN.get(`${ref.sec}-${ref.n}`);
                                  if (!target) return null;
                                  return (
                                    <button
                                      key={`${ref.sec}-${ref.n}`}
                                      type="button"
                                      onClick={() => jumpToEntry(ref.sec, ref.n)}
                                      className="inline-flex items-center gap-1 text-xs text-emerald-700 dark:text-emerald-400 hover:underline cursor-pointer text-left"
                                    >
                                      <span>
                                        第 {ref.sec} 节第 {ref.n} 条：{cleanLifeGuideMarkdown(target.title)}
                                      </span>
                                      <ArrowRight className="w-3 h-3 shrink-0" />
                                    </button>
                                  );
                                })}
                              </div>
                            </div>
                          )}

                          {/* Sources */}
                          {activeEntry.src && (
                            <div className="space-y-1.5 pt-2 border-t border-stone-200/70 dark:border-white/10">
                              <div className="text-xs font-semibold text-stone-500 dark:text-stone-400">
                                证据来源
                              </div>
                              <p className="text-xs text-stone-600 dark:text-stone-400 leading-relaxed break-words">
                                {cleanLifeGuideMarkdown(activeEntry.src)}
                              </p>
                              {activeSourceUrls.length > 0 && (
                                <div className="flex flex-wrap gap-3 pt-1">
                                  {activeSourceUrls.slice(0, 4).map((url, idx) => (
                                    <a
                                      key={url}
                                      href={url}
                                      target="_blank"
                                      rel="noopener noreferrer"
                                      className="inline-flex items-center gap-1 text-xs text-stone-700 dark:text-stone-300 hover:underline"
                                    >
                                      <span>原始文献链接 {idx + 1}</span>
                                      <ExternalLink className="w-3 h-3" />
                                    </a>
                                  ))}
                                </div>
                              )}
                            </div>
                          )}
                        </article>
                      </div>
                    </>
                  )}
                </div>
              </div>
            </div>
          )}

          {/* ================= MODE 2: SELF-CHECK (生活自查 · PORTED FROM selfcheck.html) ================= */}
          {mode === 'selfcheck' && (
            <div className="flex-1 min-h-0 flex flex-col border border-black/[0.06] dark:border-white/[0.08] rounded-2xl bg-white dark:bg-[#1C1C1E] overflow-hidden">
              {/* Sub-header */}
              <div className="px-4 py-2.5 border-b border-black/[0.06] dark:border-white/10 flex flex-wrap items-center justify-between gap-2 shrink-0">
                <div className="flex items-center gap-2 text-xs text-stone-600 dark:text-stone-300 tabular-nums">
                  <span>
                    {profileReady
                      ? `已答 ${selfcheckStats.answeredCount} / ${selfcheckStats.totalQuestions} 题`
                      : '先填写基本情况（决定哪些题目适用）'}
                  </span>
                  {selfcheckStats.validTotal > 0 && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span>做到 {selfcheckStats.pctDone}%</span>
                    </>
                  )}
                </div>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setSelfcheckProfile({});
                      setSelfcheckDisabledMods([]);
                      setSelfcheckAnswers({});
                      setSelfcheckView('questions');
                      onToast('已重置自查答案');
                    }}
                    className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium rounded-full border border-black/[0.08] dark:border-white/15 text-stone-600 dark:text-stone-300 hover:bg-black/[0.04] dark:hover:bg-white/10 cursor-pointer"
                  >
                    <RotateCcw className="w-3 h-3" />
                    <span>重填</span>
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      setSelfcheckView((v) => (v === 'questions' ? 'report' : 'questions'))
                    }
                    className="px-3.5 py-1 text-xs font-semibold rounded-full bg-[var(--ios-accent)] text-white hover:opacity-90 active:scale-[0.98] transition-all cursor-pointer"
                  >
                    {selfcheckView === 'questions' ? '查看差距分析' : '返回继续答题'}
                  </button>
                </div>
              </div>

              <div className="flex-1 min-h-0 overflow-y-auto px-4 sm:px-7 pt-5 pb-24">
                {selfcheckView === 'questions' ? (
                  <div className="max-w-3xl mx-auto space-y-6">
                    {/* Profile Setup */}
                    <section className="space-y-3">
                      <h3 className="text-sm font-bold text-stone-900 dark:text-stone-50">
                        基本情况
                        <span className="ml-2 text-xs font-normal text-stone-500 dark:text-stone-400">
                          仅保存在本地 IndexedDB，决定筛查年龄/性别/育儿题目
                        </span>
                      </h3>

                      <div className="divide-y divide-black/[0.06] dark:divide-white/10 border border-black/[0.06] dark:border-white/10 rounded-2xl bg-[#F2F2F7]/65 dark:bg-[#2C2C2E]/65 px-4">
                        <div className="py-3 flex items-center justify-between gap-4">
                          <label htmlFor="selfcheck-age" className="text-xs sm:text-sm text-stone-800 dark:text-stone-200">
                            你的周岁年龄
                          </label>
                          <input
                            id="selfcheck-age"
                            type="number"
                            inputMode="numeric"
                            min={0}
                            max={120}
                            step={1}
                            placeholder="如 30"
                            value={selfcheckProfile.ageYears || ''}
                            onChange={(e) =>
                              setSelfcheckProfile((p) => ({ ...p, ageYears: e.target.value }))
                            }
                            className={`w-24 px-2.5 py-1 text-base sm:text-sm rounded-lg border bg-white dark:bg-[#1C1C1E] text-stone-900 dark:text-stone-100 tabular-nums ${
                              selfcheckProfile.ageYears && !isValidSelfCheckAge(selfcheckProfile.ageYears)
                                ? 'border-rose-500'
                                : 'border-black/[0.08] dark:border-white/15'
                            }`}
                          />
                        </div>

                        <div className="py-3 flex items-center justify-between gap-4">
                          <span className="text-xs sm:text-sm text-stone-800 dark:text-stone-200">你的性别</span>
                          <div className="inline-flex rounded-lg border border-black/[0.08] dark:border-white/15 overflow-hidden">
                            {(
                              [
                                { v: 'm', label: '男' },
                                { v: 'f', label: '女' },
                              ] as const
                            ).map((opt) => (
                              <button
                                key={opt.v}
                                type="button"
                                onClick={() => setSelfcheckProfile((p) => ({ ...p, sex: opt.v }))}
                                className={`px-3.5 py-1 text-xs cursor-pointer transition-colors ${
                                  selfcheckProfile.sex === opt.v
                                    ? 'bg-[var(--ios-accent)] text-white font-semibold'
                                    : 'text-stone-600 dark:text-stone-300 hover:bg-black/[0.04] dark:hover:bg-white/10'
                                }`}
                              >
                                {opt.label}
                              </button>
                            ))}
                          </div>
                        </div>

                        <div className="py-3 flex items-center justify-between gap-4">
                          <span className="text-xs sm:text-sm text-stone-800 dark:text-stone-200">
                            家里有 4 岁以下的孩子吗
                          </span>
                          <div className="inline-flex rounded-lg border border-black/[0.08] dark:border-white/15 overflow-hidden">
                            {(
                              [
                                { v: 'y', label: '有' },
                                { v: 'n', label: '没有' },
                              ] as const
                            ).map((opt) => (
                              <button
                                key={opt.v}
                                type="button"
                                onClick={() => setSelfcheckProfile((p) => ({ ...p, kid: opt.v }))}
                                className={`px-3.5 py-1 text-xs cursor-pointer transition-colors ${
                                  selfcheckProfile.kid === opt.v
                                    ? 'bg-[var(--ios-accent)] text-white font-semibold'
                                    : 'text-stone-600 dark:text-stone-300 hover:bg-black/[0.04] dark:hover:bg-white/10'
                                }`}
                              >
                                {opt.label}
                              </button>
                            ))}
                          </div>
                        </div>

                        <div className="py-3 flex flex-wrap items-center justify-between gap-3">
                          <div>
                            <div className="text-xs sm:text-sm text-stone-800 dark:text-stone-200">自查模块开关</div>
                            <div className="text-[11px] text-stone-500 dark:text-stone-400">点击取消不需要检查的模块</div>
                          </div>
                          <div className="flex flex-wrap gap-1.5">
                            {SELFCHECK_MODS.map((m) => {
                              const enabled = !selfcheckDisabledMods.includes(m);
                              return (
                                <button
                                  key={m}
                                  type="button"
                                  onClick={() =>
                                    setSelfcheckDisabledMods((prev) => toggleInArray(prev, m))
                                  }
                                  className={`px-2.5 py-1 text-xs rounded-md border cursor-pointer transition-colors ${
                                    enabled
                                      ? 'border-[var(--ios-accent)] bg-[var(--ios-accent)] text-white font-medium'
                                      : 'border-black/[0.08] dark:border-white/15 text-stone-400 line-through'
                                  }`}
                                >
                                  {m}
                                </button>
                              );
                            })}
                          </div>
                        </div>
                      </div>
                    </section>

                    {/* Grouped Questions */}
                    {activeSelfCheckGroups.map(({ group, items }) => (
                      <section key={group.name} className="space-y-2 pt-3 border-t border-stone-200/80 dark:border-white/10">
                        <h3 className="text-sm font-bold text-stone-900 dark:text-stone-50">
                          {group.name}
                        </h3>
                        <div className="divide-y divide-stone-200/60 dark:divide-white/10">
                          {items.map(({ q, entry }) => {
                            const qid = getSelfCheckQuestionId(q);
                            const ans = selfcheckAnswers[qid];
                            return (
                              <div
                                key={qid}
                                className="py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5"
                              >
                                <div className="min-w-0 flex-1 space-y-0.5">
                                  <div className="text-xs sm:text-[13.5px] text-stone-800 dark:text-stone-100 leading-snug">
                                    {q.text}
                                  </div>
                                  {q.hint && (
                                    <div className="text-[11px] text-stone-500 dark:text-stone-400">
                                      {q.hint}
                                    </div>
                                  )}
                                  <button
                                    type="button"
                                    onClick={() => jumpToEntry(entry.sec, entry.n)}
                                    className="text-[11px] text-stone-500 dark:text-stone-400 hover:text-emerald-700 dark:hover:text-emerald-400 hover:underline cursor-pointer"
                                  >
                                    依据：第 {entry.sec} 节第 {entry.n} 条（性价比 {entry.ratio} · 证据 {entry.grade} 级）
                                  </button>
                                </div>

                                <div className="inline-flex self-start sm:self-center rounded-lg border border-stone-200 dark:border-white/15 overflow-hidden shrink-0">
                                  {(
                                    [
                                      { v: 'y', label: '做到了', activeCls: 'bg-emerald-600 text-white' },
                                      { v: 'n', label: '没做到', activeCls: 'bg-rose-600 text-white' },
                                      { v: 's', label: '跳过', activeCls: 'bg-stone-700 text-white' },
                                    ] as const
                                  ).map((btn) => (
                                    <button
                                      key={btn.v}
                                      type="button"
                                      onClick={() =>
                                        setSelfcheckAnswers((prev) => ({ ...prev, [qid]: btn.v }))
                                      }
                                      className={`px-3 py-1 text-xs cursor-pointer transition-colors ${
                                        ans === btn.v
                                          ? `${btn.activeCls} font-medium`
                                          : 'text-stone-600 dark:text-stone-300 hover:bg-stone-100 dark:hover:bg-white/10'
                                      }`}
                                    >
                                      {btn.label}
                                    </button>
                                  ))}
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      </section>
                    ))}
                  </div>
                ) : (
                  /* Self-Check Gap Report */
                  <div className="max-w-3xl mx-auto space-y-6">
                    {/* Verdict */}
                    <p className="text-sm sm:text-[15px] text-stone-800 dark:text-stone-100 leading-relaxed">
                      你已作答 <strong className="tabular-nums">{selfcheckStats.validTotal}</strong> 项有效问题，做到{' '}
                      <strong className="text-emerald-700 dark:text-emerald-400 tabular-nums">
                        {selfcheckStats.yesCount}
                      </strong>{' '}
                      项，还没做到{' '}
                      <strong className="text-rose-700 dark:text-rose-400 tabular-nums">
                        {selfcheckStats.noList.length}
                      </strong>{' '}
                      项。
                      {selfcheckStats.weakestGroup &&
                        ` 漏得最多的是「${selfcheckStats.weakestGroup.name}」（${selfcheckStats.weakestGroup.y}/${selfcheckStats.weakestGroup.t}）。`}
                      {selfcheckStats.oneTimeCount > 0 &&
                        ` 没做到的条目里有 ${selfcheckStats.oneTimeCount} 项「一次办完就行」，不用长期咬牙改习惯${
                          selfcheckStats.freeOneTimeCount > 0
                            ? `（其中 ${selfcheckStats.freeOneTimeCount} 项完全不花钱）`
                            : ''
                        }。`}
                    </p>

                    {/* 4 Tabular KPI Tiles */}
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                      <div className="rounded-xl border border-stone-200 dark:border-white/12 bg-white/80 dark:bg-white/[0.04] p-3.5">
                        <div className="text-2xl font-bold text-stone-900 dark:text-stone-50 tabular-nums">
                          {selfcheckStats.pctDone}%
                        </div>
                        <div className="text-xs text-stone-500 dark:text-stone-400 mt-0.5">答过题做到比例</div>
                      </div>
                      <div className="rounded-xl border border-stone-200 dark:border-white/12 bg-white/80 dark:bg-white/[0.04] p-3.5">
                        <div className="text-2xl font-bold text-rose-700 dark:text-rose-400 tabular-nums">
                          {selfcheckStats.noList.length}
                        </div>
                        <div className="text-xs text-stone-500 dark:text-stone-400 mt-0.5">还没做到</div>
                      </div>
                      <div className="rounded-xl border border-stone-200 dark:border-white/12 bg-white/80 dark:bg-white/[0.04] p-3.5">
                        <div className="text-2xl font-bold text-emerald-700 dark:text-emerald-400 tabular-nums">
                          {selfcheckStats.highRoiCount}
                        </div>
                        <div className="text-xs text-stone-500 dark:text-stone-400 mt-0.5">其中高/极高性价比</div>
                      </div>
                      <div className="rounded-xl border border-stone-200 dark:border-white/12 bg-white/80 dark:bg-white/[0.04] p-3.5">
                        <div className="text-2xl font-bold text-blue-700 dark:text-blue-400 tabular-nums">
                          {selfcheckStats.oneTimeCount}
                        </div>
                        <div className="text-xs text-stone-500 dark:text-stone-400 mt-0.5">其中一次办完就行</div>
                      </div>
                    </div>

                    {/* Completion Bars */}
                    {selfcheckStats.groupBars.length > 0 && (
                      <div className="space-y-2 border-y border-stone-200/80 dark:border-white/10 py-4">
                        {selfcheckStats.groupBars.map((b) => (
                          <div key={b.name} className="flex items-center gap-3 text-xs tabular-nums">
                            <span className="w-28 text-stone-700 dark:text-stone-300 truncate">{b.name}</span>
                            <div className="flex-1 h-2 rounded-full bg-stone-200 dark:bg-white/10 overflow-hidden">
                              <div
                                className="h-full bg-emerald-600 dark:bg-emerald-400 rounded-full"
                                style={{ width: `${Math.round(b.pct * 100)}%` }}
                              />
                            </div>
                            <span className="w-14 text-right text-stone-500 dark:text-stone-400">
                              {b.y} / {b.t}
                            </span>
                          </div>
                        ))}
                      </div>
                    )}

                    {/* Top 3 Highest-ROI Priorities */}
                    {selfcheckStats.noList.length > 0 && (
                      <div className="space-y-3">
                        <h4 className="text-sm font-bold text-stone-900 dark:text-stone-50">
                          先做这{Math.min(3, selfcheckStats.noList.length)}件
                          <span className="ml-2 text-xs font-normal text-stone-500 dark:text-stone-400">
                            按性价比、收益量级、改习惯难度与证据等级排序
                          </span>
                        </h4>
                        {selfcheckStats.noList.slice(0, 3).map(({ entry }) => (
                          <div
                            key={entry.id}
                            className="rounded-xl border border-stone-200 dark:border-white/12 bg-white/85 dark:bg-white/[0.04] p-4 space-y-2"
                          >
                            <div className="flex items-center justify-between gap-2 text-xs text-stone-500 dark:text-stone-400 tabular-nums">
                              <span>
                                性价比 {entry.ratio} · 证据 {entry.grade} 级 · 收益 {entry.level} ·{' '}
                                {entry.will === '否' ? '一次办完就行' : entry.will === '些' ? '改一个小习惯' : '需长期坚持'}
                              </span>
                              <button
                                type="button"
                                onClick={() => jumpToEntry(entry.sec, entry.n)}
                                className="text-emerald-700 dark:text-emerald-400 hover:underline shrink-0 cursor-pointer"
                              >
                                第 {entry.sec} 节第 {entry.n} 条 →
                              </button>
                            </div>
                            <div className="text-sm font-bold text-stone-900 dark:text-stone-50">
                              {cleanLifeGuideMarkdown(entry.title)}
                            </div>
                            {entry.human && (
                              <p className="text-xs sm:text-[13px] text-stone-700 dark:text-stone-300 leading-relaxed">
                                {cleanLifeGuideMarkdown(entry.human)}
                              </p>
                            )}
                            <div className="flex items-center justify-between gap-2 text-xs text-stone-500 dark:text-stone-400 pt-1">
                              <span className="truncate">要花的：{cleanLifeGuideMarkdown(entry.cost)}</span>
                              <button
                                type="button"
                                onClick={() => handleToggleTodo(entry.id)}
                                className="px-2.5 py-1 rounded-md border border-stone-200 dark:border-white/15 text-stone-700 dark:text-stone-200 hover:bg-stone-100 dark:hover:bg-white/10 shrink-0 cursor-pointer"
                              >
                                {todoEntryIds.includes(entry.id) ? '已在待办' : '+ 加入待办'}
                              </button>
                            </div>
                          </div>
                        ))}
                      </div>
                    )}

                    {/* Remaining Buckets by Habit Friction */}
                    {(
                      [
                        { will: '否', title: '一次办完就行', desc: '做一次或者记住就够，不用改习惯' },
                        { will: '些', title: '要改一个小习惯', desc: '忍一点不适，坚持几周就成自然' },
                        { will: '是', title: '要长期坚持', desc: '难度最高，每次挑一件慢慢来' },
                      ] as const
                    ).map((bucket) => {
                      const items = selfcheckStats.noList.filter((x) => x.entry.will === bucket.will);
                      if (items.length === 0) return null;
                      return (
                        <div key={bucket.will} className="space-y-2 pt-2 border-t border-stone-200/80 dark:border-white/10">
                          <h4 className="text-sm font-bold text-stone-900 dark:text-stone-50">
                            {bucket.title}（{items.length}）
                            <span className="ml-2 text-xs font-normal text-stone-500 dark:text-stone-400">
                              {bucket.desc}
                            </span>
                          </h4>
                          <div className="divide-y divide-stone-200/60 dark:divide-white/10">
                            {items.map(({ entry }) => (
                              <div key={entry.id} className="py-2.5 flex items-center justify-between gap-3">
                                <div className="min-w-0">
                                  <div className="text-xs sm:text-[13.5px] font-medium text-stone-800 dark:text-stone-100 truncate">
                                    {cleanLifeGuideMarkdown(entry.title)}
                                  </div>
                                  <div className="text-[11px] text-stone-500 dark:text-stone-400 tabular-nums">
                                    性价比 {entry.ratio} · 证据 {entry.grade} 级 · {cleanLifeGuideMarkdown(entry.cost)}
                                  </div>
                                </div>
                                <div className="flex items-center gap-2 shrink-0">
                                  <button
                                    type="button"
                                    onClick={() => handleToggleTodo(entry.id)}
                                    className="px-2 py-1 text-[11px] rounded border border-stone-200 dark:border-white/15 text-stone-600 dark:text-stone-300 hover:bg-stone-100 dark:hover:bg-white/10 cursor-pointer"
                                  >
                                    {todoEntryIds.includes(entry.id) ? '已加待办' : '加待办'}
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => jumpToEntry(entry.sec, entry.n)}
                                    className="text-xs text-emerald-700 dark:text-emerald-400 hover:underline cursor-pointer"
                                  >
                                    看条目 →
                                  </button>
                                </div>
                              </div>
                            ))}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>
          )}

          {/* ================= MODE 3: 9 SPECIAL PRACTICAL DOCS (docs/*.md) ================= */}
          {mode === 'docs' && (
            <div className="flex-1 min-h-0 grid grid-cols-1 lg:grid-cols-12 gap-3 overflow-hidden">
              <div
                className={`lg:col-span-4 min-h-0 flex flex-col border border-black/[0.06] dark:border-white/[0.08] rounded-2xl bg-white dark:bg-[#1C1C1E] overflow-hidden ${
                  mobilePane === 'reader' ? 'hidden lg:flex' : 'flex'
                }`}
              >
                <div className="px-3.5 py-2 border-b border-black/[0.06] dark:border-white/10 text-xs text-stone-500 dark:text-stone-400 shrink-0 tabular-nums">
                  实战情景专题 · 共 {docsPack?.docs.length || 0} 篇
                </div>
                <div className="flex-1 min-h-0 overflow-y-auto pb-24 divide-y divide-black/[0.06] dark:divide-white/10">
                  {(docsPack?.docs || []).map((doc) => {
                    const selected = activeDoc?.id === doc.id;
                    return (
                      <button
                        key={doc.id}
                        type="button"
                        onClick={() => {
                          setSelectedDocId(doc.id);
                          setMobilePane('reader');
                        }}
                        className={`w-full text-left px-3.5 py-3 ios-list-cv transition-colors cursor-pointer block ${
                          selected
                            ? 'bg-[var(--ios-accent-soft)]'
                            : 'hover:bg-black/[0.025] dark:hover:bg-white/[0.04]'
                        }`}
                      >
                        <div className="text-[11px] text-stone-500 dark:text-stone-400 mb-1 tabular-nums">
                          {doc.sections.length} 个行动阶段 · 离线全文存档
                        </div>
                        <h3 className="text-[14px] font-semibold text-stone-900 dark:text-stone-50 leading-snug mb-1">
                          {doc.title}
                        </h3>
                        <p className="text-xs text-stone-600 dark:text-stone-400 line-clamp-2 leading-relaxed">
                          {cleanLifeGuideMarkdown(doc.lead)}
                        </p>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div
                className={`lg:col-span-8 min-h-0 flex flex-col border border-black/[0.06] dark:border-white/[0.08] rounded-2xl bg-white dark:bg-[#1C1C1E] overflow-hidden ${
                  mobilePane === 'list' ? 'hidden lg:flex' : 'flex'
                }`}
              >
                {activeDoc && (
                  <>
                    <div className="px-4 py-2 border-b border-black/[0.06] dark:border-white/10 flex items-center justify-between gap-2 shrink-0">
                      <CircleBackButton
                        onClick={() => setMobilePane('list')}
                        ariaLabel="返回专题目录"
                        className="lg:hidden"
                      />
                      <span className="text-xs text-stone-500 dark:text-stone-400 truncate">
                        按时间先后与操作场景整理 · 点击条目指路可直达循证依据
                      </span>
                    </div>

                    <div className="flex-1 min-h-0 overflow-y-auto px-5 sm:px-8 pt-5 pb-24">
                      <article className="max-w-prose mx-auto space-y-5">
                        <h1 className="text-xl font-bold text-stone-900 dark:text-stone-50 leading-snug">
                          {activeDoc.title}
                        </h1>
                        {activeDoc.lead && (
                          <p className="text-sm text-stone-700 dark:text-stone-300 leading-relaxed pb-3 border-b border-black/[0.06] dark:border-white/10">
                            {cleanLifeGuideMarkdown(activeDoc.lead)}
                          </p>
                        )}
                        {activeDoc.sections.map((sec) => (
                          <section key={sec.heading} className="space-y-2.5">
                            <h2 className="text-base font-bold text-stone-900 dark:text-stone-100">
                              {sec.heading}
                            </h2>
                            <div className="space-y-2.5">
                              {sec.items.map((item, idx) => {
                                const refs = extractLifeGuideCrossRefs(item, 0);
                                return (
                                  <div
                                    key={idx}
                                    className="text-[13.5px] sm:text-sm text-stone-800 dark:text-stone-200 leading-relaxed space-y-1"
                                  >
                                    <p>{cleanLifeGuideMarkdown(item)}</p>
                                    {refs.length > 0 && (
                                      <div className="flex flex-wrap gap-2">
                                        {refs.map((r) =>
                                          entryBySecAndN.has(`${r.sec}-${r.n}`) ? (
                                            <button
                                              key={`${r.sec}-${r.n}`}
                                              type="button"
                                              onClick={() => jumpToEntry(r.sec, r.n)}
                                              className="inline-flex items-center gap-1 text-xs text-emerald-700 dark:text-emerald-400 hover:underline cursor-pointer"
                                            >
                                              <span>查阅第 {r.sec} 节第 {r.n} 条正文</span>
                                              <ArrowRight className="w-3 h-3" />
                                            </button>
                                          ) : null
                                        )}
                                      </div>
                                    )}
                                  </div>
                                );
                              })}
                            </div>
                          </section>
                        ))}
                      </article>
                    </div>
                  </>
                )}
              </div>
            </div>
          )}

          {/* ================= MODE 4: SAVED TODOS, DONE & BOOKMARKS ================= */}
          {mode === 'saved' && (
            <div className="flex-1 min-h-0 flex flex-col border border-black/[0.06] dark:border-white/[0.08] rounded-2xl bg-white dark:bg-[#1C1C1E] overflow-hidden">
              <div className="px-4 py-2.5 border-b border-black/[0.06] dark:border-white/10 flex flex-wrap items-center justify-between gap-2 shrink-0">
                <div className="flex items-center gap-1 p-1 bg-[#F2F2F7] dark:bg-[#2C2C2E] rounded-lg">
                  {(
                    [
                      { id: 'todo', label: `我的待办 (${todoEntryIds.length})` },
                      { id: 'done', label: `已做到 (${doneEntryIds.length})` },
                      { id: 'bookmark', label: `已收藏 (${bookmarkedIds.length})` },
                    ] as Array<{ id: SavedSubTab; label: string }>
                  ).map((st) => (
                    <button
                      key={st.id}
                      type="button"
                      onClick={() => setSavedSubTab(st.id)}
                      className={`px-3 py-1 text-xs font-medium rounded-md transition-colors tabular-nums cursor-pointer ${
                        savedSubTab === st.id
                          ? 'bg-white dark:bg-[#1C1C1E] text-stone-900 dark:text-stone-50 shadow-xs'
                          : 'text-stone-600 dark:text-stone-400 hover:text-stone-900 dark:hover:text-stone-100'
                      }`}
                    >
                      {st.label}
                    </button>
                  ))}
                </div>
                <span className="text-xs text-stone-500 dark:text-stone-400">
                  全部记录自动实时同步至本地 IndexedDB
                </span>
              </div>

              <div className="flex-1 min-h-0 overflow-y-auto pb-24 divide-y divide-black/[0.06] dark:divide-white/10 px-4">
                {savedEntries.length === 0 ? (
                  <div className="p-10 text-center text-xs text-stone-500 dark:text-stone-400 space-y-2">
                    <p>
                      {savedSubTab === 'todo'
                        ? '待办清单为空。可在「高性价比检索」或「生活自查分析」中将高收益条目加入待办。'
                        : savedSubTab === 'done'
                        ? '还没有标记「已做到」的条目。'
                        : '还没有收藏的条目。'}
                    </p>
                    <button
                      type="button"
                      onClick={() => setMode('explore')}
                      className="px-3 py-1 rounded-md border border-stone-300 dark:border-white/15 text-stone-700 dark:text-stone-200 hover:bg-stone-100 dark:hover:bg-white/10 cursor-pointer"
                    >
                      去浏览高性价比条目
                    </button>
                  </div>
                ) : (
                  savedEntries.map((entry) => (
                    <div
                      key={entry.id}
                      className="py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2"
                    >
                      <div className="min-w-0 flex-1 space-y-0.5">
                        <div className="text-[11px] text-stone-500 dark:text-stone-400 tabular-nums">
                          第 {entry.sec} 节第 {entry.n} 条 · 性价比 {entry.ratio} · 证据 {entry.grade} 级 ·{' '}
                          {cleanLifeGuideMarkdown(entry.cost)}
                        </div>
                        <div className="text-sm font-semibold text-stone-900 dark:text-stone-50">
                          {cleanLifeGuideMarkdown(entry.title)}
                        </div>
                        {entry.human && (
                          <p className="text-xs text-stone-600 dark:text-stone-400 line-clamp-2">
                            {cleanLifeGuideMarkdown(entry.human)}
                          </p>
                        )}
                      </div>

                      <div className="flex items-center gap-2 shrink-0">
                        <button
                          type="button"
                          onClick={() => handleToggleDone(entry.id)}
                          className={`px-2.5 py-1 text-xs rounded-md border cursor-pointer ${
                            doneEntryIds.includes(entry.id)
                              ? 'border-emerald-600/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
                              : 'border-stone-200 dark:border-white/15 text-stone-600 dark:text-stone-300'
                          }`}
                        >
                          {doneEntryIds.includes(entry.id) ? '已做到' : '标做到'}
                        </button>
                        <button
                          type="button"
                          onClick={() => jumpToEntry(entry.sec, entry.n)}
                          className="inline-flex items-center gap-1 text-xs text-emerald-700 dark:text-emerald-400 hover:underline cursor-pointer"
                        >
                          <span>详情</span>
                          <ArrowRight className="w-3 h-3" />
                        </button>
                      </div>
                    </div>
                  ))
                )}
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
};
