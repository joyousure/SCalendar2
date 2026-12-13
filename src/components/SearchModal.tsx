import React, { useState, useMemo, useEffect } from 'react';
import { CalendarEvent, EventCategory, AppSettings, Language } from '../types/calendar';
import { getTranslation, getExtraLabels, isRtlLanguage } from '../utils/i18n';
import { getLawsI18n } from '../utils/fabModalI18n';
import { getCategoryDisplayName } from '../utils/storage';
import { toDateString } from '../utils/dateUtils';
import { normalizeSearchText } from '../data/worldCities';
import {
  LAW_DOCUMENTS,
  JUDICIAL_CASES,
  LawCategory,
  LawDocument,
  LawArticle,
  JudicialCase,
  matchesArticleNumberQuery,
} from '../data/lawsData';
import { syncAndLoadLifeGuideCorpusIdb } from '../utils/offlineDb';
import { LifeGuideCorpusPack, cleanLifeGuideMarkdown } from '../data/lifeGuideData';
import { useSearchHistory } from '../utils/searchHistory';
import { SearchHistoryBar } from './SearchHistoryBar';
import { LawsInitialTarget } from './LawsModal';
import type { ToolSubTab } from './ToolsView';
import { CircleCloseButton } from './IosNavChrome';
import {
  Search,
  X,
  Calendar,
  Clock,
  MapPin,
  Bell,
  BellOff,
  Tag,
  Scale,
  Gavel,
  BookOpen,
  ChevronRight,
  Compass,
  Wrench,
} from 'lucide-react';

export type SpotlightToolTarget = 'worldclock' | ToolSubTab;

interface SearchModalProps {
  isOpen: boolean;
  onClose: () => void;
  events: CalendarEvent[];
  categories: EventCategory[];
  settings: AppSettings;
  onSelectEvent: (event: CalendarEvent) => void;
  onSelectLawResult?: (target: Omit<LawsInitialTarget, 'seq'>) => void;
  onSelectLifeGuideResult?: (entryId: string) => void;
  onSelectToolResult?: (target: SpotlightToolTarget) => void;
}

type DateRangePreset = 'all' | 'today' | 'week' | 'month' | 'custom';
type ReminderFilter = 'all' | 'with' | 'none';
type SearchScopeTab = 'all' | 'events' | 'laws' | 'lifeguide' | 'tools';

interface SpotlightToolItem {
  target: SpotlightToolTarget;
  zhCN: string;
  zhTW: string;
  en: string;
  keywords: string;
}

const SPOTLIGHT_TOOLS: SpotlightToolItem[] = [
  { target: 'stocks', zhCN: '股市与能源行情', zhTW: '股市與能源行情', en: 'Markets & Energy', keywords: 'stock equity market gold oil copper wind polymarket 股市 能源 黄金 原油 金属 套利 风向' },
  { target: 'macro', zhCN: '主要宏观经济指标', zhTW: '主要宏觀經濟指標', en: 'Macro Economy Heatmap', keywords: 'macro cpi pmi gdp inflation 宏观 经济 热力图 指标' },
  { target: 'forex', zhCN: '实时汇率换算', zhTW: '即時匯率換算', en: 'Live Forex Converter', keywords: 'forex fx currency exchange usd cny eur jpy 汇率 外汇 美元 人民币' },
  { target: 'speedtest', zhCN: '网络测速', zhTW: '網路測速', en: 'Network Speed Test', keywords: 'speed test ping latency download upload dns ip 网络 测速 延迟 网速' },
  { target: 'rates', zhCN: '存贷测算', zhTW: '存貸測算', en: 'Loan & Deposit Calculator', keywords: 'loan mortgage deposit rate lpr 房贷 存贷 利率 公积金 组合贷 提前还贷' },
  { target: 'opinions', zhCN: '权威观点荟萃', zhTW: '權威觀點薈萃', en: 'Opinions Hub', keywords: 'opinions editorial economist ft bloomberg wsj 观点 评论 财经 外刊' },
  { target: 'life_guide', zhCN: '循证人生指南', zhTW: '循證人生指南', en: 'Life Guide', keywords: 'life guide health wealth habits 人生指南 手册 循证' },
  { target: 'explore', zhCN: '探索学习中心', zhTW: '探索學習中心', en: 'Explore Learning Studio', keywords: 'explore study k12 math physics chemistry 探索 学习 课程 数学 物理' },
  { target: 'english', zhCN: '雅思英语精研库', zhTW: '雅思英語精研庫', en: 'IELTS English Studio', keywords: 'english ielts vocab nce listening reading 英语 雅思 单词 新概念' },
  { target: 'laws', zhCN: '法律法规与案例库', zhTW: '法律法規與案例庫', en: 'Laws & Judicial Cases', keywords: 'law statute legal case civil criminal 法律 法规 案例 民法典 刑法' },
  { target: 'countdowns', zhCN: '倒数纪念日', zhTW: '倒數紀念日', en: 'Countdowns & Anniversaries', keywords: 'countdown anniversary birthday xmas 倒数日 纪念日 圣诞' },
  { target: 'calc', zhCN: '日期与生辰计算', zhTW: '日期與生辰計算', en: 'Date & Age Calculator', keywords: 'date calc age zodiac offset 日期 计算 推算 年龄 生辰' },
  { target: 'travel', zhCN: '交通出行查询', zhTW: '交通出行查詢', en: 'Travel & Transit', keywords: 'travel train flight metro transfer 高铁 航班 交通 出行' },
  { target: 'worldclock', zhCN: '精密世界时钟', zhTW: '精密世界時鐘', en: 'World Clock', keywords: 'world clock timezone dst city 时钟 时区 夏令时 世界时钟' },
];

const FILTER_LABELS: Record<
  Language,
  {
    anyDate: string;
    next7d: string;
    thisMonth: string;
    range: string;
    allRem: string;
    reminded: string;
    muted: string;
    scopeAll: string;
    scopeEvents: string;
    scopeLaws: string;
    scopeLifeGuide: string;
    scopeTools: string;
    lawBranchLabel: string;
    lawsSectionHeading: string;
    eventsSectionHeading: string;
    lifeGuideSectionHeading: string;
    toolsSectionHeading: string;
    searchAllPlaceholder: string;
  }
> = {
  'zh-CN': {
    anyDate: '全部日期',
    next7d: '近7天',
    thisMonth: '本月',
    range: '区间',
    allRem: '全部提醒',
    reminded: '有提醒',
    muted: '无提醒',
    scopeAll: '全部',
    scopeEvents: '日程专注',
    scopeLaws: '法律法规',
    scopeLifeGuide: '人生指南',
    scopeTools: '工具',
    lawBranchLabel: '法规门类',
    lawsSectionHeading: '法律法规与典型案例',
    eventsSectionHeading: '日程与专注事项',
    lifeGuideSectionHeading: '人生指南条款',
    toolsSectionHeading: '实用工具与功能直达',
    searchAllPlaceholder: '聚焦搜索日程、法条、人生指南或工具...',
  },
  'zh-TW': {
    anyDate: '全部日期',
    next7d: '近7天',
    thisMonth: '本月',
    range: '區間',
    allRem: '全部提醒',
    reminded: '有提醒',
    muted: '無提醒',
    scopeAll: '全部',
    scopeEvents: '日程專注',
    scopeLaws: '法律法規',
    scopeLifeGuide: '人生指南',
    scopeTools: '工具',
    lawBranchLabel: '法規門類',
    lawsSectionHeading: '法律法規與典型案例',
    eventsSectionHeading: '日程與專注事項',
    lifeGuideSectionHeading: '人生指南條款',
    toolsSectionHeading: '實用工具與功能直達',
    searchAllPlaceholder: '聚焦搜尋日程、法條、人生指南或工具...',
  },
  en: {
    anyDate: 'Any date',
    next7d: 'Next 7d',
    thisMonth: 'This month',
    range: 'Range',
    allRem: 'All',
    reminded: 'Reminded',
    muted: 'Muted',
    scopeAll: 'All',
    scopeEvents: 'Events',
    scopeLaws: 'Laws',
    scopeLifeGuide: 'Life Guide',
    scopeTools: 'Tools',
    lawBranchLabel: 'Law Branch',
    lawsSectionHeading: 'Statutes & Judicial Cases',
    eventsSectionHeading: 'Calendar Events',
    lifeGuideSectionHeading: 'Life Guide Entries',
    toolsSectionHeading: 'Tools & Quick Jump',
    searchAllPlaceholder: 'Spotlight search events, laws, life guide or tools...',
  },
  ja: {
    anyDate: '全期間',
    next7d: '今後7日',
    thisMonth: '今月',
    range: '範囲指定',
    allRem: 'すべて',
    reminded: '通知あり',
    muted: '通知なし',
    scopeAll: 'すべて',
    scopeEvents: '予定',
    scopeLaws: '法令・判例',
    scopeLifeGuide: '人生ガイド',
    scopeTools: 'ツール',
    lawBranchLabel: '法分野',
    lawsSectionHeading: '法令・判例',
    eventsSectionHeading: 'カレンダー予定',
    lifeGuideSectionHeading: '人生ガイド',
    toolsSectionHeading: 'ツール',
    searchAllPlaceholder: '予定・法令・人生ガイド・ツールを検索...',
  },
  ko: {
    anyDate: '전체 기간',
    next7d: '향후 7일',
    thisMonth: '이번 달',
    range: '기간 선택',
    allRem: '전체',
    reminded: '알림 있음',
    muted: '알림 없음',
    scopeAll: '전체',
    scopeEvents: '일정',
    scopeLaws: '법령·판례',
    scopeLifeGuide: '인생 가이드',
    scopeTools: '도구',
    lawBranchLabel: '법령 분류',
    lawsSectionHeading: '법령 및 판례',
    eventsSectionHeading: '캘린더 일정',
    lifeGuideSectionHeading: '인생 가이드',
    toolsSectionHeading: '도구 바로가기',
    searchAllPlaceholder: '일정, 법령, 인생 가이드 또는 도구 검색...',
  },
  fr: {
    anyDate: 'Toute date',
    next7d: '7 proch. j.',
    thisMonth: 'Ce mois',
    range: 'Plage',
    allRem: 'Tout',
    reminded: 'Avec rappel',
    muted: 'Sans rappel',
    scopeAll: 'Tout',
    scopeEvents: 'Agenda',
    scopeLaws: 'Lois & Arrêts',
    scopeLifeGuide: 'Guide de vie',
    scopeTools: 'Outils',
    lawBranchLabel: 'Branche',
    lawsSectionHeading: 'Lois et Jurisprudence',
    eventsSectionHeading: 'Événements',
    lifeGuideSectionHeading: 'Guide de vie',
    toolsSectionHeading: 'Outils',
    searchAllPlaceholder: 'Rechercher événements, lois, guide ou outils...',
  },
  fa: {
    anyDate: 'همه تاریخ‌ها',
    next7d: '۷ روز آینده',
    thisMonth: 'این ماه',
    range: 'بازه',
    allRem: 'همه',
    reminded: 'با یادآور',
    muted: 'بدون یادآور',
    scopeAll: 'همه',
    scopeEvents: 'رویدادها',
    scopeLaws: 'قوانین و آرا',
    scopeLifeGuide: 'راهنمای زندگی',
    scopeTools: 'ابزارها',
    lawBranchLabel: 'شاخه حقوقی',
    lawsSectionHeading: 'قوانین و آرای قضایی',
    eventsSectionHeading: 'رویدادهای تقویم',
    lifeGuideSectionHeading: 'راهنمای زندگی',
    toolsSectionHeading: 'ابزارها',
    searchAllPlaceholder: 'جستجو در رویدادها، قوانین، راهنمای زندگی یا ابزارها...',
  },
  mn: {
    anyDate: 'Бүх огноо',
    next7d: 'Дараах 7 хоног',
    thisMonth: 'Энэ сар',
    range: 'Муж',
    allRem: 'Бүгд',
    reminded: 'Сануулгатай',
    muted: 'Сануулгагүй',
    scopeAll: 'Бүгд',
    scopeEvents: 'Хуваарь',
    scopeLaws: 'Хууль, жишиг',
    scopeLifeGuide: 'Амьдралын гарын авлага',
    scopeTools: 'Хэрэгсэл',
    lawBranchLabel: 'Хуулийн салбар',
    lawsSectionHeading: 'Хууль тогтоомж ба жишиг хэрэг',
    eventsSectionHeading: 'Хуанлийн үйл явдал',
    lifeGuideSectionHeading: 'Амьдралын гарын авлага',
    toolsSectionHeading: 'Хэрэгслүүд',
    searchAllPlaceholder: 'Үйл явдал, хууль, гарын авлага, хэрэгсэл хайх...',
  },
  ru: {
    anyDate: 'Любая дата',
    next7d: 'След. 7 дн.',
    thisMonth: 'Этот месяц',
    range: 'Период',
    allRem: 'Все',
    reminded: 'С напом.',
    muted: 'Без напом.',
    scopeAll: 'Все',
    scopeEvents: 'События',
    scopeLaws: 'Законы и дела',
    scopeLifeGuide: 'Гид по жизни',
    scopeTools: 'Инструменты',
    lawBranchLabel: 'Отрасль',
    lawsSectionHeading: 'Законы и судебная практика',
    eventsSectionHeading: 'События календаря',
    lifeGuideSectionHeading: 'Гид по жизни',
    toolsSectionHeading: 'Инструменты',
    searchAllPlaceholder: 'Поиск событий, законов, гида и инструментов...',
  },
  ug: {
    anyDate: 'بارلىق كۈن',
    next7d: 'كېلەر 7 كۈن',
    thisMonth: 'بۇ ئاي',
    range: 'ئارىلىق',
    allRem: 'ھەممە',
    reminded: 'ئەسكەرتىش بار',
    muted: 'ئەسكەرتىش يوق',
    scopeAll: 'ھەممىسى',
    scopeEvents: 'كۈنتەرتىپ',
    scopeLaws: 'قانۇن-دېلو',
    scopeLifeGuide: 'تۇرمۇش قوللانمىسى',
    scopeTools: 'قوراللار',
    lawBranchLabel: 'قانۇن تۈرى',
    lawsSectionHeading: 'قانۇن-نىزام ۋە تىپىك دېلولار',
    eventsSectionHeading: 'كۈنتەرتىپ ۋە ۋەزىپىلەر',
    lifeGuideSectionHeading: 'تۇرمۇش قوللانمىسى',
    toolsSectionHeading: 'قوراللار',
    searchAllPlaceholder: 'كۈنتەرتىپ، قانۇن، قوللانما ياكى قورال ئىزدەڭ...',
  },
};

const LAW_CATEGORY_ORDER: LawCategory[] = [
  'all',
  'constitution',
  'civil_commercial',
  'criminal',
  'administrative',
  'economic_social',
  'procedural',
  'cases',
];

const LAW_TAG_TONE: Record<Exclude<LawCategory, 'all'>, string> = {
  constitution: 'bg-black/[0.06] dark:bg-white/[0.10] text-neutral-700 dark:text-neutral-200 border-transparent',
  civil_commercial: 'bg-black/[0.06] dark:bg-white/[0.10] text-neutral-700 dark:text-neutral-200 border-transparent',
  criminal: 'bg-black/[0.06] dark:bg-white/[0.10] text-neutral-700 dark:text-neutral-200 border-transparent',
  administrative: 'bg-black/[0.06] dark:bg-white/[0.10] text-neutral-700 dark:text-neutral-200 border-transparent',
  economic_social: 'bg-black/[0.06] dark:bg-white/[0.10] text-neutral-700 dark:text-neutral-200 border-transparent',
  procedural: 'bg-black/[0.06] dark:bg-white/[0.10] text-neutral-700 dark:text-neutral-200 border-transparent',
  cases: 'bg-black/[0.06] dark:bg-white/[0.10] text-neutral-700 dark:text-neutral-200 border-transparent',
};

const tokenizeText = (text: string): string[] => {
  const normalized = normalizeSearchText(text);
  if (!normalized) return [];
  const tokens = new Set<string>();
  const words = normalized.split(/[\s,.;:!?()[\]{}<>/\\|"'`~@#$%^&*+=_-]+/).filter(Boolean);
  for (const w of words) {
    tokens.add(w);
    if (/[\u4e00-\u9fff\u3040-\u30ff\uac00-\ud7af]/.test(w)) {
      for (let i = 0; i < w.length; i++) {
        tokens.add(w[i]);
        if (i + 1 < w.length) tokens.add(w.slice(i, i + 2));
      }
    }
  }
  return Array.from(tokens);
};

function inferCaseBranch(caseCategory: string): Exclude<LawCategory, 'all' | 'cases'> {
  if (caseCategory.includes('刑')) return 'criminal';
  if (caseCategory.includes('行政')) return 'administrative';
  if (caseCategory.includes('劳动') || caseCategory.includes('工伤') || caseCategory.includes('消费')) {
    return 'economic_social';
  }
  if (caseCategory.includes('程序') || caseCategory.includes('执行') || caseCategory.includes('诉讼')) {
    return 'procedural';
  }
  return 'civil_commercial';
}

type LawSearchHit =
  | {
      kind: 'statute';
      id: string;
      law: LawDocument;
      matchedArticle: LawArticle | null;
      branch: Exclude<LawCategory, 'all' | 'cases'>;
    }
  | {
      kind: 'case';
      id: string;
      judicialCase: JudicialCase;
      branch: Exclude<LawCategory, 'all' | 'cases'>;
    };

export const SearchModal: React.FC<SearchModalProps> = ({
  isOpen,
  onClose,
  events,
  categories,
  settings,
  onSelectEvent,
  onSelectLawResult,
  onSelectLifeGuideResult,
  onSelectToolResult,
}) => {
  const t = getTranslation(settings.language);
  const ui = getExtraLabels(settings.language);
  const lawsUi = getLawsI18n(settings.language);
  const isRtl = isRtlLanguage(settings.language);
  const fl = FILTER_LABELS[settings.language] || FILTER_LABELS.en;
  const todayStr = toDateString(new Date());

  const { history, recordQuery, removeQuery, clearHistory } = useSearchHistory('global_search');

  const [query, setQuery] = useState('');
  const [searchScope, setSearchScope] = useState<SearchScopeTab>('all');
  const [lawCategoryFilter, setLawCategoryFilter] = useState<LawCategory>('all');
  const [selectedCatId, setSelectedCatId] = useState<string>('all');
  const [datePreset, setDatePreset] = useState<DateRangePreset>('all');
  const [customFromDate, setCustomFromDate] = useState<string>(todayStr);
  const [customToDate, setCustomToDate] = useState<string>(todayStr);
  const [reminderFilter, setReminderFilter] = useState<ReminderFilter>('all');

  const [lifeGuidePack, setLifeGuidePack] = useState<LifeGuideCorpusPack | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    let cancelled = false;
    void syncAndLoadLifeGuideCorpusIdb()
      .then((res) => {
        if (!cancelled && res) setLifeGuidePack(res);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [isOpen]);

  const categoryMap = useMemo(() => {
    const map = new Map<string, EventCategory>();
    categories.forEach((c) => map.set(c.id, c));
    return map;
  }, [categories]);

  // Full-text inverted index across title, notes, location, tags, checklist, category name, and dates
  const fullTextIndex = useMemo(() => {
    const index = new Map<string, Set<string>>();
    const docTextMap = new Map<string, string>();

    events.forEach((evt) => {
      if (evt.isInTrash) return;
      const cat = categoryMap.get(evt.categoryId);
      const catName = cat ? getCategoryDisplayName(cat, settings.language) : '';
      const checklistText = (evt.checklist || []).map((c) => c.text).join(' ');
      const tagsText = (evt.tags || []).join(' ');
      const combined = normalizeSearchText(
        [
          evt.title,
          evt.description || '',
          evt.location || '',
          checklistText,
          tagsText,
          catName,
          evt.priority || '',
          evt.startDate || '',
          evt.endDate || '',
        ].join(' ')
      );

      docTextMap.set(evt.id, combined);
      const tokens = tokenizeText(combined);
      tokens.forEach((tok) => {
        let bucket = index.get(tok);
        if (!bucket) {
          bucket = new Set<string>();
          index.set(tok, bucket);
        }
        bucket.add(evt.id);
      });
    });

    return { index, docTextMap };
  }, [events, categoryMap, settings.language]);

  const dateBounds = useMemo(() => {
    if (datePreset === 'all') return null;
    if (datePreset === 'today') return { from: todayStr, to: todayStr };
    if (datePreset === 'week') {
      const end = new Date();
      end.setDate(end.getDate() + 7);
      return { from: todayStr, to: toDateString(end) };
    }
    if (datePreset === 'month') {
      const now = new Date();
      const first = new Date(now.getFullYear(), now.getMonth(), 1);
      const last = new Date(now.getFullYear(), now.getMonth() + 1, 0);
      return { from: toDateString(first), to: toDateString(last) };
    }
    return {
      from: customFromDate || '',
      to: customToDate || '',
    };
  }, [datePreset, todayStr, customFromDate, customToDate]);

  const hasEventSpecificFilters =
    selectedCatId !== 'all' || datePreset !== 'all' || reminderFilter !== 'all';

  const hasActiveFilter =
    Boolean(query.trim()) ||
    hasEventSpecificFilters ||
    lawCategoryFilter !== 'all' ||
    searchScope !== 'all';

  const filteredEvents = useMemo(() => {
    if (
      !hasActiveFilter ||
      (searchScope !== 'all' && searchScope !== 'events') ||
      lawCategoryFilter !== 'all'
    ) {
      return [];
    }

    const q = normalizeSearchText(query);
    let candidateIds: Set<string> | null = null;

    if (q) {
      const qTokens = tokenizeText(q);
      for (const tok of qTokens) {
        const matched = fullTextIndex.index.get(tok);
        if (!matched || matched.size === 0) {
          candidateIds = new Set<string>();
          break;
        }
        if (candidateIds === null) {
          candidateIds = new Set(matched);
        } else {
          const nextSet = new Set<string>();
          candidateIds.forEach((id) => {
            if (matched.has(id)) nextSet.add(id);
          });
          candidateIds = nextSet;
        }
      }
    }

    const qTerms = q.split(/\s+/).filter(Boolean);

    return events
      .filter((e) => {
        if (e.isInTrash) return false;
        if (selectedCatId !== 'all' && e.categoryId !== selectedCatId) return false;

        if (reminderFilter === 'with' && (!e.reminder || e.reminder === 'none')) return false;
        if (reminderFilter === 'none' && e.reminder && e.reminder !== 'none') return false;

        if (dateBounds) {
          if (dateBounds.from && (e.endDate || e.startDate) < dateBounds.from) return false;
          if (dateBounds.to && e.startDate > dateBounds.to) return false;
        }

        if (!q) return true;

        const docText = fullTextIndex.docTextMap.get(e.id) || normalizeSearchText(e.title);
        if (candidateIds !== null && candidateIds.has(e.id)) {
          return qTerms.every((term) => docText.includes(term));
        }
        return docText.includes(q) || qTerms.every((term) => docText.includes(term));
      })
      .sort((a, b) => (a.startDate || '').localeCompare(b.startDate || ''));
  }, [
    hasActiveFilter,
    searchScope,
    lawCategoryFilter,
    query,
    fullTextIndex,
    events,
    selectedCatId,
    reminderFilter,
    dateBounds,
  ]);

  const filteredLawHits = useMemo<LawSearchHit[]>(() => {
    if (!hasActiveFilter || (searchScope !== 'all' && searchScope !== 'laws')) return [];
    if (!query.trim() && lawCategoryFilter === 'all' && searchScope === 'all' && hasEventSpecificFilters) {
      return [];
    }

    const q = query.trim().toLowerCase();
    const hits: LawSearchHit[] = [];

    if (lawCategoryFilter !== 'cases') {
      for (const doc of LAW_DOCUMENTS) {
        if (lawCategoryFilter !== 'all' && doc.category !== lawCategoryFilter) continue;
        const branchLabel = lawsUi.categories[doc.category].toLowerCase();
        const matchedArticle = q
          ? doc.articles.find(
              (art) =>
                matchesArticleNumberQuery(art.number, q) ||
                art.chapter.toLowerCase().includes(q) ||
                art.summary.toLowerCase().includes(q) ||
                art.content.toLowerCase().includes(q)
            ) ?? null
          : doc.articles[0] ?? null;

        if (!q) {
          hits.push({
            kind: 'statute',
            id: `law-${doc.id}`,
            law: doc,
            matchedArticle,
            branch: doc.category,
          });
          continue;
        }

        const docMatches =
          doc.title.toLowerCase().includes(q) ||
          doc.shortTitle.toLowerCase().includes(q) ||
          branchLabel.includes(q) ||
          doc.tags.some((tg) => tg.toLowerCase().includes(q)) ||
          Boolean(matchedArticle);

        if (docMatches) {
          hits.push({
            kind: 'statute',
            id: `law-${doc.id}`,
            law: doc,
            matchedArticle,
            branch: doc.category,
          });
        }
      }
    }

    for (const c of JUDICIAL_CASES) {
      const inferredBranch = inferCaseBranch(c.category);
      if (
        lawCategoryFilter !== 'all' &&
        lawCategoryFilter !== 'cases' &&
        inferredBranch !== lawCategoryFilter
      ) {
        continue;
      }

      if (
        !q ||
        c.title.toLowerCase().includes(q) ||
        c.caseNumber.toLowerCase().includes(q) ||
        c.category.toLowerCase().includes(q) ||
        c.tags.some((tg) => tg.toLowerCase().includes(q)) ||
        c.facts.toLowerCase().includes(q) ||
        c.holding.toLowerCase().includes(q) ||
        c.relatedArticles.some((ra) => ra.toLowerCase().includes(q))
      ) {
        hits.push({
          kind: 'case',
          id: `case-${c.id}`,
          judicialCase: c,
          branch: inferredBranch,
        });
      }
    }

    return hits;
  }, [hasActiveFilter, searchScope, query, lawCategoryFilter, hasEventSpecificFilters, lawsUi.categories]);

  const filteredLifeGuideHits = useMemo(() => {
    if (!hasActiveFilter || (searchScope !== 'all' && searchScope !== 'lifeguide')) return [];
    if (!lifeGuidePack) return [];
    if (!query.trim() && searchScope === 'all' && (hasEventSpecificFilters || lawCategoryFilter !== 'all')) {
      return [];
    }
    const q = normalizeSearchText(query);
    const hits: Array<{ id: string; title: string; chapterTitle: string; summary: string; grade: string }> = [];
    for (const chapter of lifeGuidePack.chapters) {
      for (const entry of chapter.entries) {
        const cleanTitle = cleanLifeGuideMarkdown(entry.title);
        const cleanGain = cleanLifeGuideMarkdown(entry.gain || '');
        const cleanNote = cleanLifeGuideMarkdown(entry.note || '');
        if (!q) {
          hits.push({
            id: entry.id,
            title: cleanTitle,
            chapterTitle: chapter.title,
            summary: cleanGain || cleanNote,
            grade: entry.grade,
          });
        } else {
          const hay = normalizeSearchText(
            `${cleanTitle} ${cleanGain} ${cleanNote} ${entry.src} ${entry.lens} ${chapter.title}`
          );
          if (hay.includes(q)) {
            hits.push({
              id: entry.id,
              title: cleanTitle,
              chapterTitle: chapter.title,
              summary: cleanGain || cleanNote,
              grade: entry.grade,
            });
          }
        }
        if (hits.length >= (searchScope === 'lifeguide' ? 40 : 12)) return hits;
      }
    }
    return hits;
  }, [hasActiveFilter, searchScope, lifeGuidePack, query, hasEventSpecificFilters, lawCategoryFilter]);

  const filteredToolHits = useMemo(() => {
    if (!hasActiveFilter || (searchScope !== 'all' && searchScope !== 'tools')) return [];
    if (!query.trim() && searchScope === 'all' && (hasEventSpecificFilters || lawCategoryFilter !== 'all')) {
      return [];
    }
    const q = normalizeSearchText(query);
    return SPOTLIGHT_TOOLS.filter((tool) => {
      if (!q) return true;
      const hay = normalizeSearchText(`${tool.zhCN} ${tool.zhTW} ${tool.en} ${tool.keywords}`);
      return hay.includes(q);
    });
  }, [hasActiveFilter, searchScope, query, hasEventSpecificFilters, lawCategoryFilter]);

  const getLawTagLabel = (cat: LawCategory): string => {
    if (cat === 'cases') return lawsUi.modes.cases;
    return lawsUi.categories[cat];
  };

  const commitHistoryIfValid = (raw: string) => {
    const clean = raw.trim();
    if (clean.length >= 2) {
      recordQuery(clean);
    }
  };

  const renderHighlightedTitle = (title: string) => {
    const q = query.trim();
    if (!q) return title;
    const terms = q
      .split(/\s+/)
      .filter(Boolean)
      .map((s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
    if (terms.length === 0) return title;

    const regex = new RegExp(`(${terms.join('|')})`, 'gi');
    const parts = title.split(regex);
    return parts.map((part, idx) =>
      idx % 2 === 1 ? (
        <mark
          key={idx}
          className="bg-amber-300/65 dark:bg-amber-500/35 text-neutral-950 dark:text-amber-100 rounded px-0.5 font-extrabold"
        >
          {part}
        </mark>
      ) : (
        <React.Fragment key={idx}>{part}</React.Fragment>
      )
    );
  };

  if (!isOpen) return null;

  const totalResultsCount =
    filteredEvents.length +
    filteredLawHits.length +
    filteredLifeGuideHits.length +
    filteredToolHits.length;

  const getToolLabel = (tool: SpotlightToolItem) => {
    if (settings.language === 'zh-CN') return tool.zhCN;
    if (settings.language === 'zh-TW') return tool.zhTW;
    return tool.en;
  };

  return (
    <div
      dir={isRtl ? 'rtl' : 'ltr'}
      className="fixed inset-0 z-50 flex items-start sm:items-center justify-center p-3 pt-[max(2.5rem,env(safe-area-inset-top))] pb-[max(0.75rem,env(safe-area-inset-bottom))] sm:p-5 sm:pt-5 bg-black/55 backdrop-blur-md select-none overflow-y-auto animate-modal-backdrop"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        className="w-full max-w-2xl rounded-3xl bg-white dark:bg-[#1C1C1E] border border-black/[0.08] dark:border-white/[0.12] shadow-2xl p-4 sm:p-5 space-y-3 max-h-[calc(100dvh-3.25rem-env(safe-area-inset-top)-env(safe-area-inset-bottom))] flex flex-col animate-modal-sheet"
        role="dialog"
        aria-modal="true"
      >
        {/* Search Input Bar */}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            commitHistoryIfValid(query);
          }}
          className="relative"
        >
          <Search className="w-4 h-4 text-neutral-500 dark:text-neutral-400 absolute start-3.5 top-1/2 -translate-y-1/2 pointer-events-none stroke-[1.75]" />
          <input
            type="text"
            autoFocus
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onBlur={() => commitHistoryIfValid(query)}
            placeholder={fl.searchAllPlaceholder || t.searchPlaceholder}
            className="w-full ps-10 pe-20 py-3 rounded-2xl bg-[#F2F2F7] dark:bg-[#2C2C2E] border border-transparent dark:border-white/[0.08] text-base sm:text-sm font-semibold text-neutral-900 dark:text-[#F5F5F7] focus:outline-none focus:ring-2 focus:ring-[var(--ios-accent)]"
          />
          {query ? (
            <button
              type="button"
              onClick={() => setQuery('')}
              className="absolute end-12 top-1/2 -translate-y-1/2 w-7 h-7 rounded-full flex items-center justify-center text-neutral-400 hover:text-neutral-700 dark:hover:text-white cursor-pointer"
              aria-label="Clear search"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          ) : null}
          <CircleCloseButton
            onClick={onClose}
            ariaLabel={t.backButton}
            dataBack
            className="absolute end-1.5 top-1/2 -translate-y-1/2"
          />
        </form>

        {/* Global Recent Search History */}
        <SearchHistoryBar
          history={history}
          language={settings.language}
          onSelectQuery={(q) => {
            setQuery(q);
            recordQuery(q);
          }}
          onRemoveQuery={removeQuery}
          onClearHistory={clearHistory}
          compact
        />

        {/* Spotlight Scope Switcher */}
        <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar mask-fade-x pe-4 p-1 rounded-full bg-black/[0.05] dark:bg-white/[0.08] text-xs">
          {(
            [
              { id: 'all', label: fl.scopeAll },
              { id: 'events', label: fl.scopeEvents },
              { id: 'laws', label: fl.scopeLaws },
              { id: 'lifeguide', label: fl.scopeLifeGuide },
              { id: 'tools', label: fl.scopeTools },
            ] as const
          ).map((sc) => (
            <button
              key={sc.id}
              type="button"
              onClick={() => {
                setSearchScope(sc.id);
                if (sc.id !== 'laws' && sc.id !== 'all') setLawCategoryFilter('all');
              }}
              className={`py-1.5 px-3 rounded-full font-bold transition-all cursor-pointer whitespace-nowrap shrink-0 ${
                searchScope === sc.id
                  ? 'bg-white text-neutral-950 dark:bg-[#3A3A3C] dark:text-white shadow-[0_1px_4px_rgba(0,0,0,0.08),0_0_0_0.5px_rgba(0,0,0,0.04)] dark:shadow-[0_1px_4px_rgba(0,0,0,0.35),inset_0_1px_0_rgba(255,255,255,0.12)]'
                  : 'text-neutral-600 dark:text-neutral-300 hover:text-neutral-950 dark:hover:text-white'
              }`}
            >
              {sc.label}
            </button>
          ))}
        </div>

        {/* Law Category Filter Tags */}
        {(searchScope === 'all' || searchScope === 'laws') && (
          <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5 scrollbar-none mask-fade-x pe-4 text-[11px]">
            <Scale className="w-3.5 h-3.5 text-neutral-500 dark:text-neutral-400 shrink-0 me-0.5" />
            <span className="text-[10.5px] font-bold text-neutral-400 shrink-0">
              {fl.lawBranchLabel}:
            </span>
            {LAW_CATEGORY_ORDER.map((cat) => {
              const active = lawCategoryFilter === cat;
              return (
                <button
                  key={cat}
                  type="button"
                  onClick={() => {
                    setLawCategoryFilter(cat);
                    if (cat !== 'all' && searchScope === 'all') {
                      setSearchScope('laws');
                    }
                  }}
                  className={`px-2.5 py-1 rounded-full font-bold transition-all shrink-0 cursor-pointer ${
                    active
                      ? 'bg-[var(--ios-accent)] text-white shadow-[0_2px_8px_var(--ios-accent-ring)]'
                      : 'bg-black/[0.05] dark:bg-white/[0.08] text-neutral-700 dark:text-neutral-200 hover:bg-black/[0.09] dark:hover:bg-white/[0.12]'
                  }`}
                >
                  {getLawTagLabel(cat)}
                </button>
              );
            })}
          </div>
        )}

        {/* Event Category & Date Filters */}
        {(searchScope === 'all' || searchScope === 'events') && (
          <>
            <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5 scrollbar-none mask-fade-x pe-4 text-xs">
              <Tag className="w-3.5 h-3.5 text-neutral-500 dark:text-neutral-400 shrink-0 me-0.5" />
              <button
                type="button"
                onClick={() => setSelectedCatId('all')}
                className={`px-3 py-1 rounded-full font-bold transition-all shrink-0 cursor-pointer ${
                  selectedCatId === 'all'
                    ? 'bg-[var(--ios-accent)] text-white shadow-[0_2px_8px_var(--ios-accent-ring)]'
                    : 'bg-black/[0.05] dark:bg-white/[0.08] text-neutral-700 dark:text-neutral-200 hover:bg-black/[0.09] dark:hover:bg-white/[0.12]'
                }`}
              >
                {t.allCategories}
              </button>
              {categories.map((cat) => (
                <button
                  key={cat.id}
                  type="button"
                  onClick={() => setSelectedCatId(cat.id)}
                  className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full font-semibold transition-all shrink-0 cursor-pointer ${
                    selectedCatId === cat.id
                      ? 'bg-[var(--ios-accent)] text-white font-bold shadow-[0_2px_8px_var(--ios-accent-ring)]'
                      : 'bg-black/[0.05] dark:bg-white/[0.08] text-neutral-700 dark:text-neutral-200 hover:bg-black/[0.09] dark:hover:bg-white/[0.12]'
                  }`}
                >
                  <span className="w-2 h-2 rounded-full shrink-0" style={{ backgroundColor: cat.color }} />
                  <span>{getCategoryDisplayName(cat, settings.language)}</span>
                </button>
              ))}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
              <div className="flex items-center gap-1 flex-wrap">
                <Calendar className="w-3.5 h-3.5 text-neutral-500 dark:text-neutral-400 shrink-0 me-0.5" />
                {(
                  [
                    { id: 'all', label: fl.anyDate },
                    { id: 'today', label: t.today },
                    { id: 'week', label: fl.next7d },
                    { id: 'month', label: fl.thisMonth },
                    { id: 'custom', label: fl.range },
                  ] as const
                ).map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setDatePreset(item.id)}
                    className={`px-2.5 py-1 rounded-full font-bold transition-all cursor-pointer ${
                      datePreset === item.id
                        ? 'bg-[var(--ios-accent)] text-white shadow-[0_2px_8px_var(--ios-accent-ring)]'
                        : 'bg-black/[0.05] dark:bg-white/[0.08] text-neutral-700 dark:text-neutral-200 hover:bg-black/[0.09] dark:hover:bg-white/[0.12]'
                    }`}
                  >
                    {item.label}
                  </button>
                ))}
              </div>

              <div className="flex items-center gap-1">
                <Bell className="w-3.5 h-3.5 text-neutral-500 dark:text-neutral-400 shrink-0 me-0.5" />
                {(
                  [
                    { id: 'all', label: fl.allRem },
                    { id: 'with', label: fl.reminded },
                    { id: 'none', label: fl.muted },
                  ] as const
                ).map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setReminderFilter(item.id)}
                    className={`px-2.5 py-1 rounded-full font-bold transition-all cursor-pointer ${
                      reminderFilter === item.id
                        ? 'bg-[var(--ios-accent)] text-white shadow-[0_2px_8px_var(--ios-accent-ring)]'
                        : 'bg-black/[0.05] dark:bg-white/[0.08] text-neutral-700 dark:text-neutral-200 hover:bg-black/[0.09] dark:hover:bg-white/[0.12]'
                    }`}
                  >
                    {item.label}
                  </button>
                ))}
              </div>
            </div>

            {datePreset === 'custom' && (
              <div className="flex items-center gap-2 text-xs p-2 rounded-2xl bg-[#F2F2F7] dark:bg-[#2C2C2E] border border-transparent dark:border-white/[0.08]">
                <input
                  type="date"
                  value={customFromDate}
                  onChange={(e) => setCustomFromDate(e.target.value)}
                  className="flex-1 px-2.5 py-1.5 rounded-xl bg-white dark:bg-[#1C1C1E] border border-black/[0.06] dark:border-white/[0.1] font-mono tabular-nums text-base sm:text-xs"
                />
                <ChevronRight className="w-4 h-4 text-neutral-400 shrink-0 stroke-[1.75]" />
                <input
                  type="date"
                  value={customToDate}
                  onChange={(e) => setCustomToDate(e.target.value)}
                  className="flex-1 px-2.5 py-1.5 rounded-xl bg-white dark:bg-[#1C1C1E] border border-black/[0.06] dark:border-white/[0.1] font-mono tabular-nums text-base sm:text-xs"
                />
              </div>
            )}
          </>
        )}

        {/* Results List */}
        <div className="flex-1 overflow-y-auto space-y-3 pt-0.5">
          {hasActiveFilter ? (
            totalResultsCount === 0 ? (
              <div className="py-12 text-center text-xs text-neutral-400">
                {t.noEventsFound}
              </div>
            ) : (
              <>
                {/* Tools & Modules Quick Jump */}
                {filteredToolHits.length > 0 && (
                  <div className="space-y-2">
                    <div className="flex items-center justify-between text-[11px] font-bold text-neutral-500 dark:text-neutral-400 px-0.5">
                      <span className="inline-flex items-center gap-1.5">
                        <Wrench className="w-3.5 h-3.5" strokeWidth={1.75} />
                        <span>{fl.toolsSectionHeading}</span>
                      </span>
                      <span className="tabular-nums">{filteredToolHits.length}</span>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      {filteredToolHits.map((tool) => (
                        <button
                          key={tool.target}
                          type="button"
                          onClick={() => {
                            commitHistoryIfValid(query);
                            onSelectToolResult?.(tool.target);
                            onClose();
                          }}
                          className="p-3 rounded-2xl bg-[#F2F2F7] dark:bg-[#2C2C2E] border border-black/[0.06] dark:border-white/[0.08] cursor-pointer flex items-center justify-between gap-2 text-start transition-colors hover:bg-black/[0.06] dark:hover:bg-white/[0.10]"
                        >
                          <span className="text-xs font-bold text-neutral-900 dark:text-neutral-100 truncate">
                            {renderHighlightedTitle(getToolLabel(tool))}
                          </span>
                          <ChevronRight className="w-4 h-4 text-neutral-400 shrink-0 rtl:rotate-180" strokeWidth={1.75} />
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                {/* Life Guide Spotlight Hits */}
                {filteredLifeGuideHits.length > 0 && (
                  <div className="space-y-2">
                    <div className="flex items-center justify-between text-[11px] font-bold text-neutral-500 dark:text-neutral-400 px-0.5">
                      <span className="inline-flex items-center gap-1.5">
                        <Compass className="w-3.5 h-3.5" strokeWidth={1.75} />
                        <span>{fl.lifeGuideSectionHeading}</span>
                      </span>
                      <span className="tabular-nums">{filteredLifeGuideHits.length}</span>
                    </div>
                    {filteredLifeGuideHits.map((entry) => (
                      <button
                        key={entry.id}
                        type="button"
                        onClick={() => {
                          commitHistoryIfValid(query);
                          onSelectLifeGuideResult?.(entry.id);
                          onClose();
                        }}
                        className="w-full p-3.5 rounded-2xl bg-[#F2F2F7] dark:bg-[#2C2C2E] border border-black/[0.06] dark:border-white/[0.08] cursor-pointer flex items-start justify-between gap-3 text-start transition-colors hover:bg-black/[0.06] dark:hover:bg-white/[0.10]"
                      >
                        <div className="space-y-1 min-w-0 flex-1">
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-black/[0.06] dark:bg-white/[0.10] text-neutral-700 dark:text-neutral-200">
                              {entry.chapterTitle}
                            </span>
                            <span className="text-[10.5px] font-bold text-[var(--ios-accent)]">
                              {entry.grade}
                            </span>
                          </div>
                          <div className="text-xs sm:text-[13px] font-bold text-neutral-900 dark:text-neutral-100">
                            {renderHighlightedTitle(entry.title)}
                          </div>
                          {entry.summary && (
                            <p className="text-[11px] text-neutral-600 dark:text-neutral-300 line-clamp-2 leading-relaxed">
                              {renderHighlightedTitle(entry.summary)}
                            </p>
                          )}
                        </div>
                        <ChevronRight className="w-4 h-4 text-neutral-400 shrink-0 mt-1 rtl:rotate-180" strokeWidth={1.75} />
                      </button>
                    ))}
                  </div>
                )}

                {/* Laws & Judicial Cases Results */}
                {filteredLawHits.length > 0 && (
                  <div className="space-y-2">
                    <div className="flex items-center justify-between text-[11px] font-bold text-neutral-500 dark:text-neutral-400 px-0.5">
                      <span className="inline-flex items-center gap-1.5">
                        <Scale className="w-3.5 h-3.5" strokeWidth={1.75} />
                        <span>{fl.lawsSectionHeading}</span>
                      </span>
                      <span className="tabular-nums">{filteredLawHits.length}</span>
                    </div>

                    {filteredLawHits.map((hit) => {
                      if (hit.kind === 'statute') {
                        const doc = hit.law;
                        const branchTone = LAW_TAG_TONE[hit.branch];
                        return (
                          <div
                            key={hit.id}
                            onClick={() => {
                              commitHistoryIfValid(query);
                              onSelectLawResult?.({
                                lawId: doc.id,
                                articleId: hit.matchedArticle?.id,
                              });
                              onClose();
                            }}
                            role="button"
                            tabIndex={0}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter' || e.key === ' ') {
                                e.preventDefault();
                                commitHistoryIfValid(query);
                                onSelectLawResult?.({
                                  lawId: doc.id,
                                  articleId: hit.matchedArticle?.id,
                                });
                                onClose();
                              }
                            }}
                            className="p-3.5 rounded-2xl bg-[#F2F2F7] dark:bg-[#2C2C2E] border border-black/[0.06] dark:border-white/[0.08] cursor-pointer flex items-start justify-between gap-3 transition-colors hover:bg-black/[0.06] dark:hover:bg-white/[0.10]"
                          >
                            <div className="space-y-1.5 min-w-0 flex-1">
                              <div className="flex items-center gap-1.5 flex-wrap">
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    setLawCategoryFilter(hit.branch);
                                    setSearchScope('laws');
                                  }}
                                  className={`px-2 py-0.5 rounded-full text-[10px] font-bold border cursor-pointer transition-all inline-flex items-center gap-1 ${branchTone}`}
                                >
                                  <BookOpen className="w-2.5 h-2.5" />
                                  <span>{lawsUi.categories[hit.branch]}</span>
                                </button>
                                <span className="text-[10.5px] text-neutral-400 tabular-nums">
                                  {doc.articlesCountHint}
                                </span>
                              </div>
                              <div className="text-xs sm:text-[13px] font-bold text-neutral-900 dark:text-neutral-100">
                                {renderHighlightedTitle(doc.title)}
                              </div>
                              {hit.matchedArticle && (
                                <p className="text-[11px] text-neutral-600 dark:text-neutral-300 line-clamp-2 leading-relaxed">
                                  <span className="font-bold text-[var(--ios-accent)] me-1">
                                    {hit.matchedArticle.number}
                                  </span>
                                  {renderHighlightedTitle(hit.matchedArticle.content)}
                                </p>
                              )}
                            </div>
                            <ChevronRight className="w-4 h-4 text-neutral-400 shrink-0 mt-1 rtl:rotate-180" strokeWidth={1.75} />
                          </div>
                        );
                      }

                      const jc = hit.judicialCase;
                      return (
                        <div
                          key={hit.id}
                          onClick={() => {
                            commitHistoryIfValid(query);
                            onSelectLawResult?.({ caseId: jc.id });
                            onClose();
                          }}
                          role="button"
                          tabIndex={0}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter' || e.key === ' ') {
                              e.preventDefault();
                              commitHistoryIfValid(query);
                              onSelectLawResult?.({ caseId: jc.id });
                              onClose();
                            }
                          }}
                          className="p-3.5 rounded-2xl bg-[#F2F2F7] dark:bg-[#2C2C2E] border border-black/[0.06] dark:border-white/[0.08] cursor-pointer flex items-start justify-between gap-3 transition-colors hover:bg-black/[0.06] dark:hover:bg-white/[0.10]"
                        >
                          <div className="space-y-1.5 min-w-0 flex-1">
                            <div className="flex items-center gap-1.5 flex-wrap">
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  setLawCategoryFilter('cases');
                                  setSearchScope('laws');
                                }}
                                className={`px-2 py-0.5 rounded-full text-[10px] font-bold border cursor-pointer transition-all inline-flex items-center gap-1 ${LAW_TAG_TONE.cases}`}
                              >
                                <Gavel className="w-2.5 h-2.5" />
                                <span>{lawsUi.modes.cases}</span>
                              </button>
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  setLawCategoryFilter(hit.branch);
                                  setSearchScope('laws');
                                }}
                                className={`px-2 py-0.5 rounded-full text-[10px] font-bold border cursor-pointer transition-all ${LAW_TAG_TONE[hit.branch]}`}
                              >
                                {lawsUi.categories[hit.branch]}
                              </button>
                              <span className="text-[10.5px] text-neutral-400 tabular-nums">
                                {jc.decisionDate}
                              </span>
                            </div>
                            <div className="text-xs sm:text-[13px] font-bold text-neutral-900 dark:text-neutral-100">
                              {renderHighlightedTitle(jc.title)}
                            </div>
                            <p className="text-[11px] text-neutral-600 dark:text-neutral-300 line-clamp-2 leading-relaxed">
                              {renderHighlightedTitle(jc.holding)}
                            </p>
                          </div>
                          <ChevronRight className="w-4 h-4 text-neutral-400 shrink-0 mt-1 rtl:rotate-180" strokeWidth={1.75} />
                        </div>
                      );
                    })}
                  </div>
                )}

                {/* Calendar Events Results */}
                {filteredEvents.length > 0 && (
                  <div className="space-y-2">
                    <div className="flex items-center justify-between text-[11px] font-bold text-neutral-500 dark:text-neutral-400 px-0.5">
                      <span className="inline-flex items-center gap-1.5">
                        <Calendar className="w-3.5 h-3.5" strokeWidth={1.75} />
                        <span>{fl.eventsSectionHeading}</span>
                      </span>
                      <span className="tabular-nums">{filteredEvents.length}</span>
                    </div>

                    {filteredEvents.map((evt) => {
                      const cat = categoryMap.get(evt.categoryId);
                      const color = evt.color || cat?.color || settings.accentColor;
                      const hasReminder = evt.reminder && evt.reminder !== 'none';

                      return (
                        <div
                          key={evt.id}
                          onClick={() => {
                            commitHistoryIfValid(query);
                            onSelectEvent(evt);
                            onClose();
                          }}
                          className="p-3.5 rounded-2xl bg-[#F2F2F7] dark:bg-[#2C2C2E] border border-black/[0.06] dark:border-white/[0.08] cursor-pointer hover:bg-black/[0.06] dark:hover:bg-white/[0.10] flex items-center justify-between gap-3 transition-colors"
                        >
                          <div className="space-y-1 min-w-0 flex-1">
                            <div className="text-xs sm:text-[13px] font-bold text-neutral-900 dark:text-neutral-100 truncate">
                              {renderHighlightedTitle(evt.title)}
                            </div>
                            <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-[10.5px] text-neutral-500 dark:text-neutral-400 font-mono tabular-nums">
                              <span className="inline-flex items-center gap-1 text-[var(--ios-accent)] font-semibold">
                                <Calendar className="w-3 h-3 shrink-0" />
                                <span>{evt.startDate}</span>
                              </span>
                              {!evt.isAllDay && evt.startTime && (
                                <span className="inline-flex items-center gap-1">
                                  <Clock className="w-3 h-3 shrink-0" />
                                  <span>{evt.startTime}</span>
                                </span>
                              )}
                              {evt.location && (
                                <span className="inline-flex items-center gap-1 font-sans">
                                  <MapPin className="w-3 h-3 shrink-0" />
                                  <span className="truncate max-w-[140px]">{evt.location}</span>
                                </span>
                              )}
                              {hasReminder ? (
                                <span className="inline-flex items-center gap-0.5 font-sans">
                                  <Bell className="w-3 h-3 shrink-0" />
                                  <span>{evt.reminder}</span>
                                </span>
                              ) : (
                                <span className="inline-flex items-center gap-0.5 text-neutral-400 font-sans">
                                  <BellOff className="w-3 h-3 shrink-0" />
                                </span>
                              )}
                            </div>
                          </div>

                          {cat && (
                            <span
                              className="inline-flex items-center gap-1.5 text-[10px] px-2.5 py-1 rounded-full font-bold shrink-0 bg-white dark:bg-[#1C1C1E] border border-black/[0.06] dark:border-white/[0.08] text-neutral-700 dark:text-neutral-200"
                            >
                              <span className="w-2 h-2 rounded-full shrink-0" style={{ backgroundColor: color }} />
                              <span>{getCategoryDisplayName(cat, settings.language)}</span>
                            </span>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </>
            )
          ) : (
            <div className="py-12 text-center text-xs text-neutral-400">
              {ui.searchEmptyPrompt}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
