import React, { useState, useEffect, useMemo, useCallback, useRef } from 'react';
import {
  Compass,
  BookOpen,
  GitBranch,
  Target,
  BookmarkX,
  GraduationCap,
  ChevronRight,
  ChevronDown,
  ChevronUp,
  CheckCircle2,
  Circle,
  Flame,
  Trophy,
  Volume2,
  Search,
  Lightbulb,
  ArrowRight,
  X,
  Layers,
  AlertTriangle,
  Undo2,
  Download,
  Upload,
  CalendarCheck2,
  Play,
  ShieldCheck,
  Sparkles,
} from 'lucide-react';
import { AppSettings } from '../types/calendar';
import { CircleCloseButton } from './IosNavChrome';
import { ShimmerSkeleton } from './ShimmerSkeleton';
import { BACK_PRIORITY, useSystemBackLayer } from '../utils/systemBack';
import {
  exportGlobalLearningAndNotesBackupJson,
  importGlobalLearningAndNotesBackupJson,
} from '../utils/offlineDb';
import {
  buildCalendarBackupFilename,
  copyTextToClipboardSafe,
  exportJsonBackupSafe,
  pickJsonFileText,
} from '../utils/safeBackup';
import {
  TaxonomySubject,
  EducationStage,
  MasteryLevel,
  TaxonomyTopic,
  TaxonomyDependency,
  TaxonomyQuestion,
  CoreTaxonomyDataset,
  ExploreLearningProgress,
  DiagnosticMode,
  DiagnosticSessionState,
  DiagnosticBattleReport,
  HujiaoMathVolumeGroup,
  HujiaoMathUnitEntry,
  MAX_DIAGNOSTIC_QUESTIONS,
  SUBJECT_CATALOG,
  SUBJECT_MAP,
  createDefaultLearningProgress,
  getTopicStage,
  getStageLabel,
  formatGradeLabel,
  loadExploreCoreDataset,
  loadSubjectQuestions,
  loadHujiaoMathVolumes,
  loadLearningProgressFromIdb,
  persistLearningProfileIdb,
  persistTopicMasteryIdb,
  persistDiagnosticReportIdb,
  persistMistakeIdb,
  removeMistakeIdb,
  clearAllMistakesIdb,
  persistEnglishCheckedDaysIdb,
  persistStudyPlan7dIdb,
  toggleStudyPlanDayIdb,
  computeUpdatedStreak,
  computeMasteryLevel,
  checkQuestionAnswer,
  formatMathExpression,
  sanitizeInlineSvgFigure,
  buildLocalPrerequisiteGraph,
  createDiagnosticSession,
  submitDiagnosticAnswer,
  undoDiagnosticAnswer,
  buildDiagnosticBattleReport,
  build7DayStudyPlanFromReport,
} from '../utils/exploreLearningEngine';
import { CircleBackButton } from './IosNavChrome';

interface ExploreLearningViewProps {
  settings: AppSettings;
  onBack?: () => void;
}

type ExploreStudioTab = 'learn' | 'diagnose' | 'mistakes' | 'english_standards';
type TopicDetailTab = 'lesson' | 'practice';
type MathEdition = 'renjiao' | 'hujiao';

const MASTERY_META: Record<
  MasteryLevel,
  { label: string; dotClass: string; textClass: string }
> = {
  unstarted: {
    label: '未开始',
    dotClass: 'bg-slate-300 dark:bg-slate-700',
    textClass: 'text-slate-500 dark:text-slate-400',
  },
  familiar: {
    label: '初识',
    dotClass: 'bg-amber-500',
    textClass: 'text-amber-700 dark:text-amber-400',
  },
  proficient: {
    label: '熟练',
    dotClass: 'bg-teal-600',
    textClass: 'text-teal-700 dark:text-teal-400',
  },
  mastered: {
    label: '精通',
    dotClass: 'bg-[#15803D] dark:bg-[#10B981]',
    textClass: 'text-[#15803D] dark:text-[#10B981]',
  },
};

function getTodayIso(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export const ExploreLearningView: React.FC<ExploreLearningViewProps> = ({ settings, onBack }) => {
  const [coreData, setCoreData] = useState<CoreTaxonomyDataset | null>(null);
  const [coreError, setCoreError] = useState<string | null>(null);
  const [subjectQuestions, setSubjectQuestions] = useState<TaxonomyQuestion[]>([]);
  const [isLoadingQuestions, setIsLoadingQuestions] = useState(false);

  const [progress, setProgress] = useState<ExploreLearningProgress>(() =>
    createDefaultLearningProgress()
  );
  const [progressReady, setProgressReady] = useState(false);

  // Studio Navigation
  const [studioTab, setStudioTab] = useState<ExploreStudioTab>('learn');
  const [selectedSubject, setSelectedSubject] = useState<TaxonomySubject>('math');
  const [mathEdition, setMathEdition] = useState<MathEdition>('renjiao');
  const [hujiaoVolumes, setHujiaoVolumes] = useState<HujiaoMathVolumeGroup[]>([]);
  const [hujiaoEntryByTopicId, setHujiaoEntryByTopicId] = useState<Map<string, HujiaoMathUnitEntry>>(
    new Map()
  );

  // Grade & Volume Quick Grid + Outline Filter
  const [isGradeGridOpen, setIsGradeGridOpen] = useState(true);
  const [stageFilter, setStageFilter] = useState<'all' | EducationStage>('all');
  const [gradeFilter, setGradeFilter] = useState<number | 'all'>('all');
  const [hujiaoVolumeKeyFilter, setHujiaoVolumeKeyFilter] = useState<string>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [expandedChapters, setExpandedChapters] = useState<Record<string, boolean>>({});
  const [selectedTopicId, setSelectedTopicId] = useState<string>('');
  const [topicDetailTab, setTopicDetailTab] = useState<TopicDetailTab>('lesson');
  const [mobilePane, setMobilePane] = useState<'outline' | 'stage'>('outline');
  const [showTopicDiagAnswer, setShowTopicDiagAnswer] = useState(false);

  // Inline Practice State
  const [practiceIndex, setPracticeIndex] = useState(0);
  const [practiceInput, setPracticeInput] = useState('');
  const [practiceFeedback, setPracticeFeedback] = useState<{
    submitted: boolean;
    isCorrect: boolean;
    xpGained: number;
  } | null>(null);
  const [showPracticeHint, setShowPracticeHint] = useState(false);

  // Diagnostic State
  const [diagMode, setDiagMode] = useState<DiagnosticMode>('grade_screen');
  const [diagSubject, setDiagSubject] = useState<TaxonomySubject>('math');
  const [diagGrade, setDiagGrade] = useState<number | 'all'>('all');
  const [diagTargetTopicId, setDiagTargetTopicId] = useState<string>('');
  const [diagQuestionsPool, setDiagQuestionsPool] = useState<TaxonomyQuestion[]>([]);
  const [diagSession, setDiagSession] = useState<DiagnosticSessionState | null>(null);
  const [diagInput, setDiagInput] = useState('');
  const [diagStepFeedback, setDiagStepFeedback] = useState<{
    isCorrect: boolean;
    explanation?: string;
    correctAnswer: string;
    triggeredPhase2: boolean;
    triggeredUpstream: boolean;
  } | null>(null);
  const [diagReport, setDiagReport] = useState<DiagnosticBattleReport | null>(null);
  const [expandedReportTopics, setExpandedReportTopics] = useState<Record<string, boolean>>({});
  const [planNotice, setPlanNotice] = useState<string | null>(null);

  // Mistakes View State
  const [mistakeSubjectFilter, setMistakeSubjectFilter] = useState<'all' | TaxonomySubject>('all');
  const [expandedMistakeId, setExpandedMistakeId] = useState<string | null>(null);

  // English & Standards State
  const [activeEnglishDay, setActiveEnglishDay] = useState<number>(1);
  const [stdSearch, setStdSearch] = useState('');

  // Prerequisite Topology Drawer (conditional render + hardware back)
  const [topologyDrawerTopicId, setTopologyDrawerTopicId] = useState<string | null>(null);
  const drawerContainerRef = useRef<HTMLDivElement | null>(null);
  const drawerNodeRefs = useRef<Record<string, HTMLButtonElement | null>>({});
  const [drawerEdgePaths, setDrawerEdgePaths] = useState<
    Array<{ key: string; d: string; strength: 'hard' | 'soft' }>
  >([]);

  // Global Backup Modal
  const [isBackupModalOpen, setIsBackupModalOpen] = useState(false);
  const [backupJsonText, setBackupJsonText] = useState('');
  const [restoreJsonText, setRestoreJsonText] = useState('');
  const [backupStatusMsg, setBackupStatusMsg] = useState<{
    type: 'ok' | 'err';
    text: string;
  } | null>(null);
  const [backupBusy, setBackupBusy] = useState(false);

  // Toast feedback
  const [toastMsg, setToastMsg] = useState<string | null>(null);
  const flashToast = useCallback((msg: string) => {
    setToastMsg(msg);
    window.setTimeout(() => {
      setToastMsg((prev) => (prev === msg ? null : prev));
    }, 3200);
  }, []);

  useSystemBackLayer(
    Boolean(topologyDrawerTopicId),
    () => setTopologyDrawerTopicId(null),
    BACK_PRIORITY.MODAL,
    'explore-topology-drawer'
  );

  useSystemBackLayer(
    isBackupModalOpen,
    () => setIsBackupModalOpen(false),
    BACK_PRIORITY.MODAL,
    'explore-backup-modal'
  );

  // Load core dataset & persisted openAppDB() learning state on mount
  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const [data, idbProgress] = await Promise.all([
          loadExploreCoreDataset(),
          loadLearningProgressFromIdb(),
        ]);
        if (!active) return;
        setCoreData(data);
        setProgress(idbProgress);
        setSelectedSubject(idbProgress.selectedSubject || 'math');
        setDiagSubject(idbProgress.selectedSubject || 'math');
        setProgressReady(true);
      } catch (err) {
        if (!active) return;
        setCoreError(
          err instanceof Error ? err.message : '本地离线知识库加载失败，请确认资源完整后重试。'
        );
      }
    })();
    return () => {
      active = false;
    };
  }, []);

  // Load active subject question shard exclusively from ./k12-data/questions/${subject}.json
  useEffect(() => {
    let active = true;
    setIsLoadingQuestions(true);
    loadSubjectQuestions(selectedSubject)
      .then((qs) => {
        if (active) setSubjectQuestions(qs);
      })
      .catch(() => {
        if (active) setSubjectQuestions([]);
      })
      .finally(() => {
        if (active) setIsLoadingQuestions(false);
      });
    return () => {
      active = false;
    };
  }, [selectedSubject]);

  // Fast topic & dependency indexes
  const { topicMap, topicsBySubject, prereqsByTopic, dependentsByTopic } = useMemo(() => {
    const tMap = new Map<string, TaxonomyTopic>();
    const bySub = new Map<TaxonomySubject, TaxonomyTopic[]>();
    const prereqs = new Map<string, TaxonomyDependency[]>();
    const dependents = new Map<string, TaxonomyDependency[]>();

    if (coreData) {
      for (const topic of coreData.topics) {
        tMap.set(topic.id, topic);
        const list = bySub.get(topic.subject) || [];
        list.push(topic);
        bySub.set(topic.subject, list);
      }
      for (const dep of coreData.dependencies) {
        const pList = prereqs.get(dep.topicId) || [];
        pList.push(dep);
        prereqs.set(dep.topicId, pList);

        const dList = dependents.get(dep.prerequisiteId) || [];
        dList.push(dep);
        dependents.set(dep.prerequisiteId, dList);
      }
    }

    return {
      topicMap: tMap,
      topicsBySubject: bySub,
      prereqsByTopic: prereqs,
      dependentsByTopic: dependents,
    };
  }, [coreData]);

  // Load 沪教版 mapping when Math + hujiao is chosen (or preload smoothly for Math)
  useEffect(() => {
    if (!coreData || selectedSubject !== 'math' || mathEdition !== 'hujiao') return;
    if (hujiaoVolumes.length > 0) return;
    let active = true;
    loadHujiaoMathVolumes(topicMap)
      .then(({ volumes, entryByTopicId }) => {
        if (!active) return;
        setHujiaoVolumes(volumes);
        setHujiaoEntryByTopicId(entryByTopicId);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [coreData, selectedSubject, mathEdition, hujiaoVolumes.length, topicMap]);

  const subjectTopics = useMemo(
    () => topicsBySubject.get(selectedSubject) || [],
    [topicsBySubject, selectedSubject]
  );

  // Grade / Volume overview cards for collapsible quick grid
  const gradeOverviewCards = useMemo(() => {
    const byGrade = new Map<number, { grade: number; total: number; mastered: number }>();
    for (const t of subjectTopics) {
      if (stageFilter !== 'all' && getTopicStage(t.grade) !== stageFilter) continue;
      const bucket = byGrade.get(t.grade) || { grade: t.grade, total: 0, mastered: 0 };
      bucket.total += 1;
      const m = progress.masteryMap[t.id]?.level;
      if (m === 'mastered' || m === 'proficient') bucket.mastered += 1;
      byGrade.set(t.grade, bucket);
    }
    return Array.from(byGrade.values()).sort((a, b) => a.grade - b.grade);
  }, [subjectTopics, stageFilter, progress.masteryMap]);

  // Filtered topics & chapters
  const filteredTopics = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return subjectTopics.filter((t) => {
      if (selectedSubject === 'math' && mathEdition === 'hujiao') {
        const entry = hujiaoEntryByTopicId.get(t.id);
        if (!entry) return false;
        if (hujiaoVolumeKeyFilter !== 'all' && `${entry.grade}-${entry.term}` !== hujiaoVolumeKeyFilter) {
          return false;
        }
      } else {
        if (stageFilter !== 'all' && getTopicStage(t.grade) !== stageFilter) return false;
        if (gradeFilter !== 'all' && t.grade !== gradeFilter) return false;
      }
      if (q) {
        const hay = `${t.name} ${t.chapter} ${t.domain} ${t.description}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [
    subjectTopics,
    selectedSubject,
    mathEdition,
    hujiaoEntryByTopicId,
    hujiaoVolumeKeyFilter,
    stageFilter,
    gradeFilter,
    searchQuery,
  ]);

  const chapterGroups = useMemo(() => {
    const groups: Array<{ chapterKey: string; grade: number; topics: TaxonomyTopic[] }> = [];
    const idxMap = new Map<string, number>();
    for (const t of filteredTopics) {
      let key = t.chapter || `${formatGradeLabel(selectedSubject, t.grade)} · ${t.domain}`;
      let grade = t.grade;
      if (selectedSubject === 'math' && mathEdition === 'hujiao') {
        const h = hujiaoEntryByTopicId.get(t.id);
        if (h) {
          key = `${h.grade}年级${h.term === 1 ? '上' : '下'}册 · ${h.unit}`;
          grade = h.grade;
        }
      }
      const existingIdx = idxMap.get(key);
      if (existingIdx !== undefined) {
        groups[existingIdx].topics.push(t);
      } else {
        idxMap.set(key, groups.length);
        groups.push({ chapterKey: key, grade, topics: [t] });
      }
    }
    return groups;
  }, [filteredTopics, selectedSubject, mathEdition, hujiaoEntryByTopicId]);

  // Ensure a valid selected topic when filters or subject change
  useEffect(() => {
    if (filteredTopics.length === 0) return;
    const stillValid = filteredTopics.some((t) => t.id === selectedTopicId);
    if (!stillValid) {
      setSelectedTopicId(filteredTopics[0].id);
      const firstChapter = chapterGroups[0]?.chapterKey;
      if (firstChapter) {
        setExpandedChapters((prev) => ({ ...prev, [firstChapter]: true }));
      }
    }
  }, [filteredTopics, selectedTopicId, chapterGroups]);

  const selectedTopic = useMemo(
    () => topicMap.get(selectedTopicId) || filteredTopics[0] || null,
    [topicMap, selectedTopicId, filteredTopics]
  );

  // Reset practice state when switching selected topic
  useEffect(() => {
    setPracticeIndex(0);
    setPracticeInput('');
    setPracticeFeedback(null);
    setShowPracticeHint(false);
    setShowTopicDiagAnswer(false);
  }, [selectedTopic?.id]);

  // Questions indexed by topicId for selected subject
  const subjectQuestionsByTopic = useMemo(() => {
    const map = new Map<string, TaxonomyQuestion[]>();
    for (const q of subjectQuestions) {
      const list = map.get(q.topicId) || [];
      list.push(q);
      map.set(q.topicId, list);
    }
    return map;
  }, [subjectQuestions]);

  const selectedTopicQuestions = useMemo(() => {
    if (!selectedTopic) return [];
    return subjectQuestionsByTopic.get(selectedTopic.id) || [];
  }, [selectedTopic, subjectQuestionsByTopic]);

  const currentPracticeQuestion = selectedTopicQuestions[practiceIndex] || null;

  const handleSelectSubject = useCallback(
    (subj: TaxonomySubject) => {
      setSelectedSubject(subj);
      setStageFilter('all');
      setGradeFilter('all');
      setHujiaoVolumeKeyFilter('all');
      setSearchQuery('');
      setMobilePane('outline');
      if (subj !== 'math') setMathEdition('renjiao');
      setProgress((prev) => {
        const next = { ...prev, selectedSubject: subj };
        if (progressReady) void persistLearningProfileIdb(next);
        return next;
      });
    },
    [progressReady]
  );

  const handlePickTopic = useCallback(
    (topicId: string) => {
      setSelectedTopicId(topicId);
      setTopicDetailTab('lesson');
      setMobilePane('stage');
      setProgress((prev) => {
        const recent = [topicId, ...prev.recentTopicIds.filter((id) => id !== topicId)].slice(0, 20);
        const next = { ...prev, recentTopicIds: recent };
        if (progressReady) void persistLearningProfileIdb(next);
        return next;
      });
    },
    [progressReady]
  );

  // Record practice attempt & persist immediately to openAppDB()
  const handleSubmitPractice = useCallback(
    (overrideAnswer?: string) => {
      if (!selectedTopic || !currentPracticeQuestion) return;
      const rawAns = overrideAnswer !== undefined ? overrideAnswer : practiceInput;
      const isSelf = currentPracticeQuestion.type === 'self';
      const isCorrect = isSelf
        ? rawAns === '__self_pass__'
        : checkQuestionAnswer(currentPracticeQuestion, rawAns);
      const xpGained = isCorrect ? 15 : 3;
      const now = Date.now();
      const todayIso = getTodayIso();

      setPracticeFeedback({ submitted: true, isCorrect, xpGained });

      setProgress((prev) => {
        const curEntry = prev.masteryMap[selectedTopic.id] || {
          level: 'unstarted' as MasteryLevel,
          attempts: 0,
          correct: 0,
          lastPracticedAt: now,
        };
        const nextAttempts = curEntry.attempts + 1;
        const nextCorrect = curEntry.correct + (isCorrect ? 1 : 0);
        const nextEntry = {
          level: computeMasteryLevel(nextAttempts, nextCorrect, curEntry.level),
          attempts: nextAttempts,
          correct: nextCorrect,
          lastPracticedAt: now,
        };
        const streak = computeUpdatedStreak(prev, todayIso);

        let nextMistakes = [...prev.mistakes];
        if (!isCorrect && !isSelf) {
          const idx = nextMistakes.findIndex((m) => m.questionId === currentPracticeQuestion.id);
          const updatedMistake = {
            questionId: currentPracticeQuestion.id,
            topicId: selectedTopic.id,
            subject: selectedTopic.subject,
            prompt: currentPracticeQuestion.prompt,
            userAnswer: rawAns || '未作答',
            correctAnswer: currentPracticeQuestion.answer,
            explanation: currentPracticeQuestion.explanation,
            wrongCount: idx >= 0 ? nextMistakes[idx].wrongCount + 1 : 1,
            lastWrongAt: now,
          };
          if (idx >= 0) nextMistakes[idx] = updatedMistake;
          else nextMistakes = [updatedMistake, ...nextMistakes];
          void persistMistakeIdb(updatedMistake);
        } else if (isCorrect) {
          nextMistakes = nextMistakes.filter((m) => m.questionId !== currentPracticeQuestion.id);
          void removeMistakeIdb(currentPracticeQuestion.id);
        }

        const nextProgress: ExploreLearningProgress = {
          ...prev,
          xp: prev.xp + xpGained,
          streakDays: streak.streakDays,
          lastStudyDate: streak.lastStudyDate,
          masteryMap: {
            ...prev.masteryMap,
            [selectedTopic.id]: nextEntry,
          },
          mistakes: nextMistakes,
        };

        void persistTopicMasteryIdb(selectedTopic.id, selectedTopic.subject, nextEntry);
        void persistLearningProfileIdb(nextProgress);
        return nextProgress;
      });
    },
    [selectedTopic, currentPracticeQuestion, practiceInput]
  );

  // -------------------------------------------------------------
  // Adaptive Diagnostic Execution (Grade / Topic Trace / Blind / Demo)
  // -------------------------------------------------------------

  const diagSubjectTopics = useMemo(
    () => topicsBySubject.get(diagSubject) || [],
    [topicsBySubject, diagSubject]
  );

  const diagAvailableGrades = useMemo(() => {
    const s = new Set<number>();
    diagSubjectTopics.forEach((t) => s.add(t.grade));
    return Array.from(s).sort((a, b) => a - b);
  }, [diagSubjectTopics]);

  const startDiagnostic = useCallback(
    async (opts?: {
      mode?: DiagnosticMode;
      subject?: TaxonomySubject;
      grade?: number | 'all';
      targetTopicId?: string;
      isDemoMode?: boolean;
    }) => {
      if (!coreData) return;
      const mode = opts?.mode || diagMode;
      const subject = opts?.subject || diagSubject;
      const grade = opts?.grade !== undefined ? opts.grade : diagGrade;
      const isDemoMode = Boolean(opts?.isDemoMode);

      const qs = await loadSubjectQuestions(subject);
      const qByTopic = new Map<string, TaxonomyQuestion[]>();
      for (const q of qs) {
        const list = qByTopic.get(q.topicId) || [];
        list.push(q);
        qByTopic.set(q.topicId, list);
      }

      const subjTopics = topicsBySubject.get(subject) || [];
      let seedIds: string[] = [];
      let scopeIds: string[] = [];

      if (mode === 'topic_trace') {
        const targetId = opts?.targetTopicId || diagTargetTopicId || subjTopics[0]?.id || '';
        const targetTopic = topicMap.get(targetId);
        if (targetTopic) {
          seedIds = [targetTopic.id];
          // Scope includes target + direct & indirect prerequisites
          const scopeSet = new Set<string>([targetTopic.id]);
          const bfs = [targetTopic.id];
          while (bfs.length > 0 && scopeSet.size < 40) {
            const cur = bfs.shift()!;
            for (const dep of prereqsByTopic.get(cur) || []) {
              if (topicMap.has(dep.prerequisiteId) && !scopeSet.has(dep.prerequisiteId)) {
                scopeSet.add(dep.prerequisiteId);
                bfs.push(dep.prerequisiteId);
              }
            }
          }
          scopeIds = Array.from(scopeSet);
        }
      } else if (mode === 'blind_review') {
        const mistakeTopicIds = progress.mistakes
          .filter((m) => m.subject === subject)
          .map((m) => m.topicId);
        const weakMasteryIds = subjTopics
          .filter((t) => {
            const lvl = progress.masteryMap[t.id]?.level;
            return lvl === 'familiar';
          })
          .map((t) => t.id);
        seedIds = Array.from(new Set([...mistakeTopicIds, ...weakMasteryIds])).filter(
          (id) => (qByTopic.get(id)?.length || 0) > 0
        );
        if (seedIds.length === 0) {
          seedIds = subjTopics
            .filter((t) => (qByTopic.get(t.id)?.length || 0) > 0)
            .slice(0, 8)
            .map((t) => t.id);
        }
        scopeIds = seedIds;
      } else {
        // grade_screen
        const scoped = subjTopics.filter((t) => grade === 'all' || t.grade === grade);
        scopeIds = scoped.map((t) => t.id);
        const withQs = scoped.filter((t) => (qByTopic.get(t.id)?.length || 0) > 0);
        // Sample representative checkpoints evenly across chapters
        const step = Math.max(1, Math.floor(withQs.length / 10));
        const sampled: string[] = [];
        for (let i = 0; i < withQs.length && sampled.length < 12; i += step) {
          sampled.push(withQs[i].id);
        }
        seedIds = sampled;
      }

      if (isDemoMode) {
        // Pick rich topic with prerequisites and multiple questions so demo showcases full tracing
        const demoCandidate =
          subjTopics.find(
            (t) =>
              (qByTopic.get(t.id)?.length || 0) >= 2 &&
              (prereqsByTopic.get(t.id)?.length || 0) >= 1 &&
              t.grade >= 3
          ) || subjTopics.find((t) => (qByTopic.get(t.id)?.length || 0) >= 1);
        if (demoCandidate) {
          const rest = seedIds.filter((id) => id !== demoCandidate.id);
          seedIds = [demoCandidate.id, ...rest.slice(0, 6)];
          if (scopeIds.length === 0) scopeIds = seedIds;
        }
      }

      const session = createDiagnosticSession({
        mode,
        subject,
        isDemoMode,
        seedTopicIds: seedIds,
        scopeTopicIds: scopeIds,
        questionsByTopic: qByTopic,
        topicMap,
      });

      if (session.finished || !session.currentQuestion) {
        flashToast('当前筛选范围内暂无可用诊断题，请切换分册或学科');
        return;
      }

      setDiagQuestionsPool(qs);
      setDiagSession(session);
      setDiagInput('');
      setDiagStepFeedback(null);
      setDiagReport(null);
      setPlanNotice(null);
      setStudioTab('diagnose');
    },
    [
      coreData,
      diagMode,
      diagSubject,
      diagGrade,
      diagTargetTopicId,
      topicsBySubject,
      topicMap,
      prereqsByTopic,
      progress.mistakes,
      progress.masteryMap,
      flashToast,
    ]
  );

  const diagQuestionsByTopic = useMemo(() => {
    const map = new Map<string, TaxonomyQuestion[]>();
    for (const q of diagQuestionsPool) {
      const list = map.get(q.topicId) || [];
      list.push(q);
      map.set(q.topicId, list);
    }
    return map;
  }, [diagQuestionsPool]);

  const finalizeDiagnosticReport = useCallback(
    (finalSession: DiagnosticSessionState) => {
      if (!coreData) return;
      const report = buildDiagnosticBattleReport(
        finalSession,
        topicMap,
        prereqsByTopic,
        coreData.idAliasesMap
      );
      setDiagReport(report);
      setDiagSession(null);
      setDiagStepFeedback(null);

      // Strict Sandbox Isolation: Demo mode NEVER persists to openAppDB() or local state
      if (finalSession.isDemoMode) return;

      const todayIso = getTodayIso();
      const xpBonus = Math.max(10, report.correctCount * 10);
      setProgress((prev) => {
        const streak = computeUpdatedStreak(prev, todayIso);
        const nextReports = [report, ...prev.diagnosticReports].slice(0, 15);
        const next: ExploreLearningProgress = {
          ...prev,
          xp: prev.xp + xpBonus,
          streakDays: streak.streakDays,
          lastStudyDate: streak.lastStudyDate,
          diagnosticReports: nextReports,
        };
        void persistLearningProfileIdb(next);
        void persistDiagnosticReportIdb(report);
        return next;
      });
    },
    [coreData, topicMap, prereqsByTopic]
  );

  const handleSubmitDiagAnswer = useCallback(
    (overrideAnswer?: string) => {
      if (!coreData || !diagSession || !diagSession.currentQuestion || !diagSession.currentTopicId) {
        return;
      }
      const userAns = (overrideAnswer !== undefined ? overrideAnswer : diagInput).trim();
      if (!userAns) return;

      const prevQ = diagSession.currentQuestion;
      const prevPhase = diagSession.currentPhase;
      const prevTopicId = diagSession.currentTopicId;

      const { nextSession, isCorrect } = submitDiagnosticAnswer({
        session: diagSession,
        userAnswer: userAns,
        questionsByTopic: diagQuestionsByTopic,
        topicMap,
        prereqsByTopic,
        idAliasesMap: coreData.idAliasesMap,
      });

      const triggeredPhase2 =
        prevPhase === 1 && !isCorrect && nextSession.currentTopicId === prevTopicId && nextSession.currentPhase === 2;
      const triggeredUpstream =
        !isCorrect && !triggeredPhase2 && nextSession.topicResults[prevTopicId]?.status === 'weak';

      // Persist mistake & mastery ONLY if NOT in sandbox Demo mode
      if (!diagSession.isDemoMode) {
        const now = Date.now();
        const subj = topicMap.get(prevTopicId)?.subject || diagSession.subject;
        setProgress((prev) => {
          const curEntry = prev.masteryMap[prevTopicId] || {
            level: 'unstarted' as MasteryLevel,
            attempts: 0,
            correct: 0,
            lastPracticedAt: now,
          };
          const nextAttempts = curEntry.attempts + 1;
          const nextCorrect = curEntry.correct + (isCorrect ? 1 : 0);
          const nextEntry = {
            level: computeMasteryLevel(nextAttempts, nextCorrect, curEntry.level),
            attempts: nextAttempts,
            correct: nextCorrect,
            lastPracticedAt: now,
          };
          let nextMistakes = [...prev.mistakes];
          if (!isCorrect) {
            const idx = nextMistakes.findIndex((m) => m.questionId === prevQ.id);
            const rec = {
              questionId: prevQ.id,
              topicId: prevTopicId,
              subject: subj,
              prompt: prevQ.prompt,
              userAnswer: userAns,
              correctAnswer: prevQ.answer,
              explanation: prevQ.explanation,
              wrongCount: idx >= 0 ? nextMistakes[idx].wrongCount + 1 : 1,
              lastWrongAt: now,
            };
            if (idx >= 0) nextMistakes[idx] = rec;
            else nextMistakes = [rec, ...nextMistakes];
            void persistMistakeIdb(rec);
          }
          void persistTopicMasteryIdb(prevTopicId, subj, nextEntry);
          return {
            ...prev,
            masteryMap: {
              ...prev.masteryMap,
              [prevTopicId]: nextEntry,
            },
            mistakes: nextMistakes,
          };
        });
      }

      setDiagSession(nextSession);
      setDiagInput('');
      setDiagStepFeedback({
        isCorrect,
        explanation: prevQ.explanation,
        correctAnswer: prevQ.answer,
        triggeredPhase2,
        triggeredUpstream,
      });

      if (nextSession.finished) {
        // Show final feedback briefly or allow instant click to report; finalize cleanly on click or auto if user clicks "查看战报"
      }
    },
    [coreData, diagSession, diagInput, diagQuestionsByTopic, topicMap, prereqsByTopic]
  );

  const handleUndoDiagStep = useCallback(() => {
    if (!diagSession || diagSession.historyStack.length === 0) return;
    const restored = undoDiagnosticAnswer(diagSession);
    setDiagSession(restored);
    setDiagStepFeedback(null);
    setDiagInput('');
  }, [diagSession]);

  const handleGenerate7DayPlan = useCallback(
    async (report: DiagnosticBattleReport) => {
      if (report.isDemoMode) {
        setPlanNotice('当前处于演示模式，不保存至本机数据库。退出演示后进行真实诊断即可生成日历补漏计划。');
        return;
      }
      const plan = build7DayStudyPlanFromReport(report, new Date());
      await persistStudyPlan7dIdb(plan);
      setProgress((prev) => ({ ...prev, studyPlan7d: plan }));
      setPlanNotice('已生成未来 7 天补漏学习计划并同步至【日历】翠绿学习打卡点！');
      flashToast('已生成 7 天补漏计划并同步至日历');
    },
    [flashToast]
  );

  const handleTogglePlanDay = useCallback(async (dateStr: string) => {
    const updated = await toggleStudyPlanDayIdb(dateStr);
    if (updated) {
      setProgress((prev) => ({ ...prev, studyPlan7d: updated }));
    }
  }, []);

  // -------------------------------------------------------------
  // Prerequisite Topology Drawer Graph & Responsive SVG Bezier Edges
  // -------------------------------------------------------------

  const drawerGraph = useMemo(() => {
    if (!topologyDrawerTopicId || topicMap.size === 0) return null;
    return buildLocalPrerequisiteGraph(
      topologyDrawerTopicId,
      topicMap,
      prereqsByTopic,
      dependentsByTopic,
      2,
      1
    );
  }, [topologyDrawerTopicId, topicMap, prereqsByTopic, dependentsByTopic]);

  const drawerLayers = useMemo(() => {
    if (!drawerGraph) return [];
    const byLayer = new Map<number, typeof drawerGraph.nodes>();
    for (const node of drawerGraph.nodes) {
      const arr = byLayer.get(node.layer) || [];
      arr.push(node);
      byLayer.set(node.layer, arr);
    }
    return Array.from(byLayer.entries())
      .sort((a, b) => a[0] - b[0])
      .map(([layer, nodes]) => ({
        layer,
        label:
          layer === -2
            ? '远端前置基础'
            : layer === -1
            ? '直接先修基础'
            : layer === 0
            ? '当前核心考点'
            : '后续解锁进阶',
        nodes: nodes.sort((a, b) => a.topic.grade - b.topic.grade),
      }));
  }, [drawerGraph]);

  const recomputeDrawerEdges = useCallback(() => {
    const container = drawerContainerRef.current;
    if (!container || !drawerGraph) {
      setDrawerEdgePaths([]);
      return;
    }
    const cRect = container.getBoundingClientRect();
    const paths: Array<{ key: string; d: string; strength: 'hard' | 'soft' }> = [];

    for (const edge of drawerGraph.edges) {
      const fromEl = drawerNodeRefs.current[edge.from];
      const toEl = drawerNodeRefs.current[edge.to];
      if (!fromEl || !toEl) continue;
      const fRect = fromEl.getBoundingClientRect();
      const tRect = toEl.getBoundingClientRect();

      const x1 = fRect.left - cRect.left + fRect.width / 2;
      const y1 = fRect.bottom - cRect.top;
      const x2 = tRect.left - cRect.left + tRect.width / 2;
      const y2 = tRect.top - cRect.top;
      const dy = Math.max(16, Math.abs(y2 - y1) * 0.55);
      const d = `M ${x1.toFixed(1)} ${y1.toFixed(1)} C ${x1.toFixed(1)} ${(y1 + dy).toFixed(
        1
      )}, ${x2.toFixed(1)} ${(y2 - dy).toFixed(1)}, ${x2.toFixed(1)} ${y2.toFixed(1)}`;
      paths.push({
        key: `${edge.from}->${edge.to}`,
        d,
        strength: edge.strength,
      });
    }
    setDrawerEdgePaths(paths);
  }, [drawerGraph]);

  useEffect(() => {
    if (!topologyDrawerTopicId || !drawerGraph) return;
    const raf = window.requestAnimationFrame(() => {
      recomputeDrawerEdges();
    });
    const onResize = () => recomputeDrawerEdges();
    window.addEventListener('resize', onResize);
    return () => {
      window.cancelAnimationFrame(raf);
      window.removeEventListener('resize', onResize);
    };
  }, [topologyDrawerTopicId, drawerGraph, recomputeDrawerEdges]);

  const drawerCenterTopic = topologyDrawerTopicId ? topicMap.get(topologyDrawerTopicId) || null : null;

  // -------------------------------------------------------------
  // Mistakes, English Days & Curriculum Standards Memos
  // -------------------------------------------------------------

  const filteredMistakes = useMemo(() => {
    if (mistakeSubjectFilter === 'all') return progress.mistakes;
    return progress.mistakes.filter((m) => m.subject === mistakeSubjectFilter);
  }, [progress.mistakes, mistakeSubjectFilter]);

  const currentEnglishLesson = useMemo(() => {
    if (!coreData?.englishDays?.length) return null;
    return coreData.englishDays.find((d) => d.day === activeEnglishDay) || coreData.englishDays[0];
  }, [coreData, activeEnglishDay]);

  const filteredStandards = useMemo(() => {
    if (!coreData) return [];
    const q = stdSearch.trim().toLowerCase();
    const list = q
      ? coreData.allStandards.filter((s) =>
          `${s.id} ${s.domain || ''} ${s.section || ''} ${s.text}`.toLowerCase().includes(q)
        )
      : coreData.allStandards;
    return list.slice(0, 50);
  }, [coreData, stdSearch]);

  const speakEnglish = useCallback((text: string) => {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
    try {
      window.speechSynthesis.cancel();
      const u = new SpeechSynthesisUtterance(text);
      u.lang = 'en-US';
      u.rate = 0.92;
      window.speechSynthesis.speak(u);
    } catch {}
  }, []);

  // -------------------------------------------------------------
  // Global Backup Modal Handlers (UTF-8 Chunked Base64 + Bidirectional)
  // -------------------------------------------------------------

  const openGlobalBackupModal = useCallback(async () => {
    setBackupStatusMsg(null);
    setRestoreJsonText('');
    setIsBackupModalOpen(true);
    try {
      const exp = await exportGlobalLearningAndNotesBackupJson();
      setBackupJsonText(exp.jsonText);
    } catch {
      setBackupJsonText('');
    }
  }, []);

  const handleExportGlobalBackup = useCallback(async () => {
    setBackupBusy(true);
    setBackupStatusMsg(null);
    try {
      const exp = await exportGlobalLearningAndNotesBackupJson();
      setBackupJsonText(exp.jsonText);
      const res = await exportJsonBackupSafe(exp.jsonText, buildCalendarBackupFilename());
      setBackupStatusMsg({
        type: res.ok ? 'ok' : 'err',
        text: `${res.message}（学习记录 ${exp.learningCount} · 错题 ${exp.mistakeCount}）`,
      });
    } finally {
      setBackupBusy(false);
    }
  }, []);

  const handleImportGlobalFromText = useCallback(
    async (rawText: string) => {
      if (!rawText.trim()) return;
      setBackupBusy(true);
      setBackupStatusMsg(null);
      try {
        const res = await importGlobalLearningAndNotesBackupJson(rawText);
        setBackupStatusMsg({ type: res.ok ? 'ok' : 'err', text: res.message });
        if (res.ok) {
          const reloaded = await loadLearningProgressFromIdb();
          setProgress(reloaded);
          flashToast(res.message);
        }
      } finally {
        setBackupBusy(false);
      }
    },
    [flashToast]
  );

  // Helper to render question figure cleanly in soft-white rounded card (never inverted!)
  const renderSafeQuestionFigure = (figure?: string, compact = false) => {
    const safeSvg = sanitizeInlineSvgFigure(figure);
    if (!safeSvg) return null;
    return (
      <div
        className={`bg-slate-100 text-slate-900 rounded-xl ${
          compact ? 'p-2' : 'p-3'
        } border border-slate-200/80 overflow-hidden`}
      >
        <div
          className="w-full flex items-center justify-center [&>svg]:max-w-full [&>svg]:h-auto [&>svg]:max-h-56"
          dangerouslySetInnerHTML={{ __html: safeSvg }}
        />
      </div>
    );
  };

  if (coreError) {
    return (
      <div className="flex-1 flex items-center justify-center p-6 bg-[#F2F2F7] dark:bg-black">
        <div className="max-w-md w-full rounded-2xl bg-white dark:bg-[#1C1C1E] border border-[#FF3B30]/30 p-6 text-center space-y-3">
          <AlertTriangle className="w-9 h-9 text-[#FF3B30] mx-auto" />
          <h2 className="text-base font-bold text-neutral-900 dark:text-white">
            本地离线数据包未能就绪
          </h2>
          <p className="text-xs text-neutral-500 dark:text-neutral-400">{coreError}</p>
        </div>
      </div>
    );
  }

  if (!coreData) {
    return (
      <div className="flex-1 p-4 sm:p-6 bg-[#F2F2F7] dark:bg-black overflow-y-auto">
        <div className="max-w-7xl mx-auto space-y-4">
          <div className="text-xs font-semibold text-neutral-500 dark:text-neutral-400">
            正在加载本地离线 K12 知识图谱...
          </div>
          <ShimmerSkeleton variant="card-grid" count={4} />
        </div>
      </div>
    );
  }

  const activeSubjectMeta = SUBJECT_MAP[selectedSubject];

  return (
    <div
      className={`flex-1 flex flex-col h-full overflow-y-auto bg-[#F2F2F7] dark:bg-black text-neutral-900 dark:text-neutral-100 ${
        onBack ? 'pb-[calc(env(safe-area-inset-bottom)+24px)]' : 'pb-[calc(env(safe-area-inset-bottom)+84px)]'
      }`}
    >
      {/* Toast Notification */}
      {toastMsg && (
        <div
          role="status"
          aria-live="polite"
          className="fixed top-[max(0.75rem,var(--safe-top,env(safe-area-inset-top)))] left-1/2 -translate-x-1/2 z-[90] px-4 py-2 rounded-full bg-white/85 dark:bg-[#1C1C1E]/90 backdrop-blur-2xl backdrop-saturate-180 border border-black/[0.08] dark:border-white/[0.1] text-neutral-900 dark:text-white text-xs font-bold shadow-lg whitespace-nowrap"
        >
          {toastMsg}
        </div>
      )}

      {/* ==================== COMPACT LIQUID GLASS HEADER ==================== */}
      <header className="sticky top-0 z-20 bg-[#F2F2F7]/80 dark:bg-black/80 backdrop-blur-2xl backdrop-saturate-180 border-b border-black/[0.06] dark:border-white/[0.08]">
        <div className="max-w-7xl mx-auto px-3 sm:px-6 pt-[max(0.65rem,var(--safe-top,env(safe-area-inset-top)))] pb-2.5 space-y-2">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              {onBack && (
                <CircleBackButton
                  onClick={onBack}
                  ariaLabel={settings.language === 'zh-TW' ? '返回' : settings.language.startsWith('zh') ? '返回' : 'Back'}
                />
              )}
              <div className="w-8 h-8 rounded-xl bg-black/[0.06] dark:bg-white/[0.10] text-neutral-800 dark:text-white flex items-center justify-center shrink-0">
                <Compass className="w-4 h-4 stroke-[1.75]" />
              </div>
              <div className="min-w-0">
                <h1 className="text-sm sm:text-base font-extrabold tracking-tight text-neutral-900 dark:text-white truncate">
                  {settings.language === 'zh-TW'
                    ? '學習中心'
                    : settings.language.startsWith('zh')
                    ? '学习中心'
                    : 'Learning Studio'}
                </h1>
              </div>
            </div>

            {/* Compact Right Micro-Badge + Global Backup Trigger */}
            <div className="flex items-center gap-1.5 shrink-0">
              <div className="hidden xs:flex items-center gap-2 px-2.5 py-1 rounded-full bg-white dark:bg-[#1C1C1E] border border-black/[0.06] dark:border-white/[0.08] text-[11px] font-mono tabular-nums">
                <span className="inline-flex items-center gap-1 text-neutral-700 dark:text-neutral-200 font-bold">
                  <Flame className="w-3 h-3" />
                  {progress.streakDays}d
                </span>
                <span className="text-neutral-300 dark:text-neutral-700">|</span>
                <span className="inline-flex items-center gap-1 text-[var(--ios-accent)] font-bold">
                  <Trophy className="w-3 h-3" />
                  {progress.xp}
                </span>
              </div>
              <span className="hidden md:inline-flex items-center gap-1 text-[11px] font-mono text-neutral-500 dark:text-neutral-400 px-2.5 py-1 rounded-full bg-black/[0.04] dark:bg-white/[0.07] tabular-nums">
                <ShieldCheck className="w-3.5 h-3.5 text-[#30D158]" />
                {coreData.topics.length} 考点 · {coreData.questionsIndex.total} 题
              </span>
              <button
                type="button"
                onClick={() => void openGlobalBackupModal()}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-full bg-white dark:bg-[#1C1C1E] hover:bg-black/[0.04] dark:hover:bg-white/[0.08] border border-black/[0.06] dark:border-white/[0.08] text-xs font-bold text-neutral-700 dark:text-neutral-200 cursor-pointer transition-colors"
                title="备份或恢复学习记录与错题本"
              >
                <Download className="w-3.5 h-3.5 stroke-[1.75]" />
                <span>备份</span>
              </button>
            </div>
          </div>

          {/* Primary Module Segmented Navigation */}
          <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar mask-fade-x pb-0.5">
            {(
              [
                { id: 'learn', label: '课程图谱', icon: BookOpen },
                { id: 'diagnose', label: '先修诊断', icon: Target },
                {
                  id: 'mistakes',
                  label:
                    progress.mistakes.length > 0
                      ? `错题本 (${progress.mistakes.length})`
                      : '错题本',
                  icon: BookmarkX,
                },
                { id: 'english_standards', label: '每日英语与课标', icon: GraduationCap },
              ] as const
            ).map((tab) => {
              const Icon = tab.icon;
              const active = studioTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setStudioTab(tab.id)}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-bold whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                    active
                      ? 'bg-[var(--ios-accent)] text-white shadow-[0_2px_8px_var(--ios-accent-ring)]'
                      : 'bg-white dark:bg-[#1C1C1E] text-neutral-600 dark:text-neutral-300 border border-black/[0.06] dark:border-white/[0.08]'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5 stroke-[1.75]" />
                  <span>{tab.label}</span>
                </button>
              );
            })}
          </div>
        </div>
      </header>

      <div className="max-w-7xl w-full mx-auto px-3 sm:px-6 pt-3 space-y-3">
        {/* ==================== TAB 1: LEARN (11 SUBJECTS + GRADE GRID + TEXTBOOK TOGGLE) ==================== */}
        {studioTab === 'learn' && (
          <>
            {/* 11-Subject Compact Switcher */}
            <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar mask-fade-x py-0.5">
              {SUBJECT_CATALOG.map((subj) => {
                const active = selectedSubject === subj.id;
                return (
                  <button
                    key={subj.id}
                    type="button"
                    onClick={() => handleSelectSubject(subj.id)}
                    className={`px-3 py-1.5 rounded-full text-xs font-bold whitespace-nowrap shrink-0 transition-all cursor-pointer ${
                      active
                        ? 'bg-[var(--ios-accent)] text-white shadow-[0_2px_8px_var(--ios-accent-ring)]'
                        : 'bg-white dark:bg-[#1C1C1E] text-neutral-600 dark:text-neutral-300 border border-black/[0.06] dark:border-white/[0.08]'
                    }`}
                  >
                    {subj.shortName}
                  </button>
                );
              })}
            </div>

            {/* Subject Toolbar: Textbook Edition Toggle (Math) + Collapsible Grade Strip + Quick Screen */}
            <section className="rounded-2xl bg-white dark:bg-[#1C1C1E] border border-black/[0.06] dark:border-white/[0.08] p-3 space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="text-sm font-extrabold text-neutral-900 dark:text-white">
                      {activeSubjectMeta.name}
                    </span>
                    <span className="text-xs text-neutral-500 dark:text-neutral-400 tabular-nums">
                      {subjectTopics.length} 考点 · {subjectQuestions.length} 题
                    </span>
                    {isLoadingQuestions && (
                      <span className="text-[11px] font-medium text-[var(--ios-accent)]">
                        分片题库加载中...
                      </span>
                    )}
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-1.5">
                  {selectedSubject === 'math' && (
                    <div className="inline-flex rounded-lg bg-black/[0.06] dark:bg-white/[0.08] p-0.5">
                      <button
                        type="button"
                        onClick={() => {
                          setMathEdition('renjiao');
                          setHujiaoVolumeKeyFilter('all');
                        }}
                        className={`px-2.5 py-1 rounded-md text-[11px] font-bold cursor-pointer transition-all ${
                          mathEdition === 'renjiao'
                            ? 'bg-white text-neutral-950 dark:bg-[#3A3A3C] dark:text-white shadow-[0_1px_4px_rgba(0,0,0,0.08),0_0_0_0.5px_rgba(0,0,0,0.04)] dark:shadow-[0_1px_4px_rgba(0,0,0,0.35),inset_0_1px_0_rgba(255,255,255,0.12)]'
                            : 'text-neutral-600 dark:text-neutral-400 hover:text-neutral-900 dark:hover:text-neutral-200'
                        }`}
                      >
                        人教版
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setMathEdition('hujiao');
                          setGradeFilter('all');
                          setStageFilter('all');
                        }}
                        className={`px-2.5 py-1 rounded-md text-[11px] font-bold cursor-pointer transition-all ${
                          mathEdition === 'hujiao'
                            ? 'bg-white text-neutral-950 dark:bg-[#3A3A3C] dark:text-white shadow-[0_1px_4px_rgba(0,0,0,0.08),0_0_0_0.5px_rgba(0,0,0,0.04)] dark:shadow-[0_1px_4px_rgba(0,0,0,0.35),inset_0_1px_0_rgba(255,255,255,0.12)]'
                            : 'text-neutral-600 dark:text-neutral-400 hover:text-neutral-900 dark:hover:text-neutral-200'
                        }`}
                      >
                        沪教版(小学数学)
                      </button>
                    </div>
                  )}

                  <button
                    type="button"
                    onClick={() => setIsGradeGridOpen((v) => !v)}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-full bg-black/[0.05] dark:bg-white/[0.08] text-neutral-700 dark:text-neutral-200 text-xs font-bold cursor-pointer"
                  >
                    <Layers className="w-3.5 h-3.5 stroke-[1.75]" />
                    <span>按年级/分册速览</span>
                    {isGradeGridOpen ? (
                      <ChevronUp className="w-3.5 h-3.5" />
                    ) : (
                      <ChevronDown className="w-3.5 h-3.5" />
                    )}
                  </button>

                  <button
                    type="button"
                    onClick={() =>
                      void startDiagnostic({
                        mode: 'grade_screen',
                        subject: selectedSubject,
                        grade: gradeFilter,
                      })
                    }
                    className="inline-flex items-center gap-1 px-3 py-1.5 rounded-full bg-[var(--ios-accent)] text-white text-xs font-extrabold cursor-pointer"
                  >
                    <Target className="w-3.5 h-3.5 stroke-[1.75]" />
                    <span>{gradeFilter === 'all' ? '学科筛查' : '本册筛查'}</span>
                  </button>
                </div>
              </div>

              {/* Collapsible Grade / Volume Single-Row Pill Strip */}
              {isGradeGridOpen && (
                <div className="pt-2 border-t border-black/[0.06] dark:border-white/[0.08] space-y-2">
                  {selectedSubject === 'math' && mathEdition === 'hujiao' ? (
                    <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar mask-fade-x py-0.5">
                      <button
                        type="button"
                        onClick={() => setHujiaoVolumeKeyFilter('all')}
                        className={`px-3 py-1.5 rounded-full text-xs font-bold whitespace-nowrap shrink-0 transition-colors cursor-pointer tabular-nums ${
                          hujiaoVolumeKeyFilter === 'all'
                            ? 'bg-[var(--ios-accent)] text-white shadow-[0_2px_8px_var(--ios-accent-ring)]'
                            : 'bg-[#F2F2F7] dark:bg-[#2C2C2E] text-neutral-700 dark:text-neutral-200'
                        }`}
                      >
                        全部映射 ({hujiaoEntryByTopicId.size})
                      </button>
                      {hujiaoVolumes.map((vol) => {
                        const key = `${vol.grade}-${vol.term}`;
                        const active = hujiaoVolumeKeyFilter === key;
                        const count = vol.units.reduce((s, u) => s + u.entries.length, 0);
                        return (
                          <button
                            key={key}
                            type="button"
                            onClick={() => setHujiaoVolumeKeyFilter(key)}
                            className={`px-3 py-1.5 rounded-full text-xs font-bold whitespace-nowrap shrink-0 transition-colors cursor-pointer tabular-nums ${
                              active
                                ? 'bg-[var(--ios-accent)] text-white shadow-[0_2px_8px_var(--ios-accent-ring)]'
                                : 'bg-[#F2F2F7] dark:bg-[#2C2C2E] text-neutral-700 dark:text-neutral-200'
                            }`}
                          >
                            {vol.label} · {count}
                          </button>
                        );
                      })}
                    </div>
                  ) : (
                    <>
                      {/* Stage Tabs + Single-Row Grade Pills */}
                      <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar mask-fade-x py-0.5">
                        {(
                          [
                            { id: 'all', label: '全学段' },
                            { id: 'primary', label: '小学' },
                            { id: 'junior', label: '初中' },
                            { id: 'senior', label: '高中' },
                          ] as const
                        ).map((st) => (
                          <button
                            key={st.id}
                            type="button"
                            onClick={() => {
                              setStageFilter(st.id);
                              setGradeFilter('all');
                            }}
                            className={`px-2.5 py-1 rounded-full text-[11px] font-bold whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                              stageFilter === st.id
                                ? 'bg-[var(--ios-accent)] text-white shadow-[0_2px_8px_var(--ios-accent-ring)]'
                                : 'bg-[#F2F2F7] dark:bg-[#2C2C2E] text-neutral-600 dark:text-neutral-300'
                            }`}
                          >
                            {st.label}
                          </button>
                        ))}
                      </div>

                      <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar mask-fade-x py-0.5">
                        {gradeOverviewCards.map((card) => {
                          const active = gradeFilter === card.grade;
                          const pct =
                            card.total > 0 ? Math.round((card.mastered / card.total) * 100) : 0;
                          return (
                            <button
                              key={card.grade}
                              type="button"
                              onClick={() =>
                                setGradeFilter((prev) =>
                                  prev === card.grade ? 'all' : card.grade
                                )
                              }
                              className={`px-3 py-1.5 rounded-full text-xs font-bold whitespace-nowrap shrink-0 inline-flex items-center gap-1.5 transition-colors cursor-pointer tabular-nums ${
                                active
                                  ? 'bg-[var(--ios-accent)] text-white shadow-[0_2px_8px_var(--ios-accent-ring)]'
                                  : 'bg-[#F2F2F7] dark:bg-[#2C2C2E] text-neutral-700 dark:text-neutral-200'
                              }`}
                            >
                              <span>{formatGradeLabel(selectedSubject, card.grade)}</span>
                              <span className="text-[10px] font-mono opacity-75">
                                {card.total}
                                {pct > 0 ? ` · ${pct}%` : ''}
                              </span>
                            </button>
                          );
                        })}
                      </div>
                    </>
                  )}
                </div>
              )}

              {/* Search Input + Mobile Pane Switcher */}
              <div className="flex items-center gap-2 pt-1">
                <div className="relative flex-1">
                  <Search className="w-3.5 h-3.5 text-neutral-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="text"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder={`在 ${activeSubjectMeta.name} 中搜索知识点、章节或概念...`}
                    className="w-full pl-8 pr-8 py-2 rounded-xl bg-[#F2F2F7] dark:bg-[#2C2C2E] border border-black/[0.06] dark:border-white/[0.08] text-base sm:text-xs focus:outline-none focus:ring-2 focus:ring-[var(--ios-accent)]"
                  />
                  {searchQuery && (
                    <button
                      type="button"
                      onClick={() => setSearchQuery('')}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 text-neutral-400 hover:text-neutral-700 cursor-pointer"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>

                <div className="flex lg:hidden rounded-lg bg-black/[0.06] dark:bg-white/[0.08] p-0.5 shrink-0">
                  <button
                    type="button"
                    onClick={() => setMobilePane('outline')}
                    className={`px-2.5 py-1.5 rounded-md text-xs font-bold cursor-pointer transition-all ${
                      mobilePane === 'outline'
                        ? 'bg-white text-neutral-950 dark:bg-[#3A3A3C] dark:text-white shadow-[0_1px_4px_rgba(0,0,0,0.08),0_0_0_0.5px_rgba(0,0,0,0.04)] dark:shadow-[0_1px_4px_rgba(0,0,0,0.35),inset_0_1px_0_rgba(255,255,255,0.12)]'
                        : 'text-neutral-600 dark:text-neutral-400'
                    }`}
                  >
                    目录
                  </button>
                  <button
                    type="button"
                    onClick={() => setMobilePane('stage')}
                    className={`px-2.5 py-1.5 rounded-md text-xs font-bold cursor-pointer transition-all ${
                      mobilePane === 'stage'
                        ? 'bg-white text-neutral-950 dark:bg-[#3A3A3C] dark:text-white shadow-[0_1px_4px_rgba(0,0,0,0.08),0_0_0_0.5px_rgba(0,0,0,0.04)] dark:shadow-[0_1px_4px_rgba(0,0,0,0.35),inset_0_1px_0_rgba(255,255,255,0.12)]'
                        : 'text-neutral-600 dark:text-neutral-400'
                    }`}
                  >
                    研习台
                  </button>
                </div>
              </div>
            </section>

            {/* Master-Detail Knowledge Browser & Practice Stage */}
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-3 items-start">
              {/* Left Outline */}
              <aside
                className={`lg:col-span-5 rounded-2xl bg-white dark:bg-[#1C1C1E] border border-black/[0.06] dark:border-white/[0.08] p-3 space-y-2 lg:max-h-[68vh] lg:overflow-y-auto ${
                  mobilePane === 'outline' ? 'block' : 'hidden lg:block'
                }`}
              >
                {chapterGroups.length === 0 ? (
                  <div className="py-10 text-center text-xs text-neutral-400">
                    当前筛选条件下未匹配到知识点
                  </div>
                ) : (
                  chapterGroups.map((group) => {
                    const isOpen =
                      Boolean(expandedChapters[group.chapterKey]) || Boolean(searchQuery.trim());
                    return (
                      <div
                        key={group.chapterKey}
                        className="ios-list-cv rounded-xl border border-black/[0.06] dark:border-white/[0.08] overflow-hidden"
                      >
                        <button
                          type="button"
                          onClick={() =>
                            setExpandedChapters((prev) => ({
                              ...prev,
                              [group.chapterKey]: !isOpen,
                            }))
                          }
                          className="w-full px-3 py-2.5 bg-[#F2F2F7]/80 dark:bg-[#2C2C2E]/80 flex items-center justify-between gap-2 text-left cursor-pointer"
                        >
                          <div className="min-w-0">
                            <div className="text-xs font-extrabold text-neutral-900 dark:text-neutral-100 truncate">
                              {group.chapterKey}
                            </div>
                            <div className="text-[11px] text-neutral-500 dark:text-neutral-400">
                              {group.topics.length} 个知识点
                            </div>
                          </div>
                          {isOpen ? (
                            <ChevronDown className="w-4 h-4 text-neutral-400 shrink-0" />
                          ) : (
                            <ChevronRight className="w-4 h-4 text-neutral-400 shrink-0" strokeWidth={1.75} />
                          )}
                        </button>

                        {isOpen && (
                          <div className="divide-y divide-black/[0.05] dark:divide-white/[0.06]">
                            {group.topics.map((t) => {
                              const active = selectedTopic?.id === t.id;
                              const mastery = progress.masteryMap[t.id]?.level || 'unstarted';
                              const qCount = subjectQuestionsByTopic.get(t.id)?.length || 0;
                              const hujiaoNote =
                                selectedSubject === 'math' && mathEdition === 'hujiao'
                                  ? hujiaoEntryByTopicId.get(t.id)?.note
                                  : undefined;
                              return (
                                <button
                                  key={t.id}
                                  type="button"
                                  onClick={() => handlePickTopic(t.id)}
                                    className={`ios-list-cv w-full px-3 py-2.5 text-left flex items-center justify-between gap-2 cursor-pointer transition-colors ${
                                      active
                                        ? 'bg-black/[0.05] dark:bg-white/[0.10]'
                                        : 'hover:bg-black/[0.02] dark:hover:bg-white/[0.03]'
                                    }`}
                                  >
                                    <div className="min-w-0 flex items-start gap-2">
                                      <span
                                        className={`w-2 h-2 rounded-full mt-1.5 shrink-0 ${MASTERY_META[mastery].dotClass}`}
                                      />
                                      <div className="min-w-0">
                                        <div
                                          className={`text-xs font-bold truncate ${
                                            active
                                              ? 'text-neutral-900 dark:text-white'
                                              : 'text-neutral-700 dark:text-neutral-200'
                                          }`}
                                        >
                                          {t.name}
                                        </div>
                                        <div className="text-[11px] text-neutral-400 truncate tabular-nums">
                                          {t.domain} · {qCount} 题
                                          {hujiaoNote ? ` · ${hujiaoNote}` : ''}
                                        </div>
                                      </div>
                                    </div>
                                    <ChevronRight className="w-3.5 h-3.5 text-neutral-400 shrink-0" strokeWidth={1.75} />
                                  </button>
                                );
                              })}
                            </div>
                          )}
                        </div>
                      );
                    })
                  )}
                </aside>

                {/* Right Study & Practice Stage */}
                <section
                  className={`lg:col-span-7 rounded-2xl bg-white dark:bg-[#1C1C1E] border border-black/[0.06] dark:border-white/[0.08] p-4 space-y-4 ${
                    mobilePane === 'stage' ? 'block' : 'hidden lg:block'
                  }`}
                >
                  {selectedTopic ? (
                    <>
                      <div className="flex flex-wrap items-start justify-between gap-2 pb-3 border-b border-black/[0.06] dark:border-white/[0.08]">
                        <div className="min-w-0 space-y-1">
                          <div className="flex items-center gap-2 text-[11px] font-semibold text-neutral-500 dark:text-neutral-400">
                            <span>{SUBJECT_MAP[selectedTopic.subject].name}</span>
                            <span>·</span>
                            <span>{formatGradeLabel(selectedTopic.subject, selectedTopic.grade)}</span>
                            {selectedTopic.semester && (
                              <>
                                <span>·</span>
                                <span>{selectedTopic.semester}册</span>
                              </>
                            )}
                            <span>·</span>
                            <span
                              className={
                                MASTERY_META[progress.masteryMap[selectedTopic.id]?.level || 'unstarted']
                                  .textClass
                              }
                            >
                              {
                                MASTERY_META[progress.masteryMap[selectedTopic.id]?.level || 'unstarted']
                                  .label
                              }
                            </span>
                          </div>
                          <h2 className="text-base sm:text-lg font-extrabold text-neutral-900 dark:text-white">
                            {selectedTopic.name}
                          </h2>
                          <p className="text-[11px] text-neutral-500 dark:text-neutral-400">
                            {selectedTopic.chapter}
                          </p>
                        </div>

                        <div className="flex items-center gap-1.5 shrink-0">
                          <button
                            type="button"
                            onClick={() => setTopologyDrawerTopicId(selectedTopic.id)}
                            className="inline-flex items-center gap-1 px-3 py-1.5 rounded-full bg-black/[0.05] dark:bg-white/[0.08] text-neutral-800 dark:text-white text-xs font-bold cursor-pointer"
                          >
                            <GitBranch className="w-3.5 h-3.5 stroke-[1.75]" />
                            <span>图谱</span>
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              void startDiagnostic({
                                mode: 'topic_trace',
                                subject: selectedTopic.subject,
                                targetTopicId: selectedTopic.id,
                              })
                            }
                            className="inline-flex items-center gap-1 px-3 py-1.5 rounded-full bg-[var(--ios-accent)] text-white text-xs font-bold cursor-pointer"
                          >
                            <Target className="w-3.5 h-3.5 stroke-[1.75]" />
                            <span>溯源诊断</span>
                          </button>
                        </div>
                      </div>

                      {/* Lesson vs Practice Tabs */}
                      <div className="flex items-center gap-2 border-b border-black/[0.06] dark:border-white/[0.08] pb-2">
                        <button
                          type="button"
                          onClick={() => setTopicDetailTab('lesson')}
                          className={`px-3 py-1.5 rounded-full text-xs font-bold cursor-pointer transition-colors ${
                            topicDetailTab === 'lesson'
                              ? 'bg-[var(--ios-accent)] text-white shadow-[0_2px_8px_var(--ios-accent-ring)]'
                              : 'bg-black/[0.05] dark:bg-white/[0.08] text-neutral-600 dark:text-neutral-300'
                          }`}
                        >
                          概念精讲与课标
                        </button>
                        <button
                          type="button"
                          onClick={() => setTopicDetailTab('practice')}
                          className={`px-3 py-1.5 rounded-full text-xs font-bold cursor-pointer tabular-nums transition-colors ${
                            topicDetailTab === 'practice'
                              ? 'bg-[var(--ios-accent)] text-white shadow-[0_2px_8px_var(--ios-accent-ring)]'
                              : 'bg-black/[0.05] dark:bg-white/[0.08] text-neutral-600 dark:text-neutral-300'
                          }`}
                        >
                          刷题过关 ({selectedTopicQuestions.length})
                        </button>
                      </div>

                      {topicDetailTab === 'lesson' && (
                        <div className="space-y-3.5">
                          <div className="rounded-xl bg-[#F2F2F7] dark:bg-[#2C2C2E] border border-black/[0.06] dark:border-white/[0.08] p-3.5 space-y-2">
                            <div className="text-xs font-bold text-neutral-500 dark:text-neutral-400">
                              核心概念阐述
                            </div>
                            <p className="text-sm leading-relaxed text-neutral-900 dark:text-neutral-100">
                              {formatMathExpression(selectedTopic.description)}
                            </p>
                          </div>

                          {selectedTopic.mastery_criteria && selectedTopic.mastery_criteria.length > 0 && (
                            <div className="space-y-1.5">
                              <div className="text-xs font-bold text-neutral-700 dark:text-neutral-200">
                                达标判定标准
                              </div>
                              <ul className="space-y-1.5">
                                {selectedTopic.mastery_criteria.map((c, idx) => (
                                  <li
                                    key={idx}
                                    className="flex items-start gap-2 text-xs text-neutral-600 dark:text-neutral-300"
                                  >
                                    <CheckCircle2 className="w-3.5 h-3.5 text-[#30D158] mt-0.5 shrink-0" />
                                    <span>{formatMathExpression(c)}</span>
                                  </li>
                                ))}
                              </ul>
                            </div>
                          )}

                          {selectedTopic.diagnostic_question && (
                            <div className="rounded-xl border border-black/[0.06] dark:border-white/[0.08] bg-[#F2F2F7] dark:bg-[#2C2C2E] p-3.5 space-y-2">
                              <div className="flex items-center justify-between">
                                <span className="text-xs font-bold text-neutral-800 dark:text-white">
                                  概念自检小题
                                </span>
                                <button
                                  type="button"
                                  onClick={() => setShowTopicDiagAnswer((v) => !v)}
                                  className="text-xs font-bold text-[var(--ios-accent)] hover:underline cursor-pointer"
                                >
                                  {showTopicDiagAnswer ? '隐藏答案' : '查看参考答案'}
                                </button>
                              </div>
                              <p className="text-xs font-medium text-neutral-800 dark:text-neutral-200">
                                {formatMathExpression(selectedTopic.diagnostic_question.question)}
                              </p>
                              {showTopicDiagAnswer && (
                                <div className="text-xs font-bold text-[#15803D] dark:text-[#32D74B] pt-1 border-t border-black/[0.06] dark:border-white/[0.08]">
                                  参考答案：{formatMathExpression(selectedTopic.diagnostic_question.answer)}
                                </div>
                              )}
                            </div>
                          )}

                          {/* Cross-Subject mathLinks for Physics / Science */}
                          {selectedTopic.mathLinks && selectedTopic.mathLinks.length > 0 && (
                            <div className="rounded-xl border border-black/[0.06] dark:border-white/[0.08] bg-[#F2F2F7] dark:bg-[#2C2C2E] p-3.5 space-y-2">
                              <div className="text-xs font-bold text-neutral-700 dark:text-neutral-200">
                                跨学科数学关联先修 (mathLinks)
                              </div>
                              <div className="space-y-1.5">
                                {selectedTopic.mathLinks.map((ml) => {
                                  const mathTopic = topicMap.get(ml.id);
                                  return (
                                    <button
                                      key={ml.id}
                                      type="button"
                                      onClick={() => setTopologyDrawerTopicId(selectedTopic.id)}
                                      className="w-full text-left p-2.5 rounded-lg bg-white dark:bg-[#1C1C1E] border border-black/[0.06] dark:border-white/[0.08] hover:border-[var(--ios-accent)] transition-colors cursor-pointer"
                                    >
                                      <div className="flex items-center justify-between gap-2">
                                        <span className="text-xs font-bold text-neutral-900 dark:text-white">
                                          {mathTopic?.name || ml.id}
                                        </span>
                                        <span className="inline-flex items-center gap-0.5 text-[11px] font-semibold text-[var(--ios-accent)]">
                                          <span>查看数学关联图谱</span>
                                          <ChevronRight className="w-3.5 h-3.5" strokeWidth={1.75} />
                                        </span>
                                      </div>
                                      {ml.reason && (
                                        <p className="text-[11px] text-neutral-500 dark:text-neutral-400 mt-0.5">
                                          {ml.reason}
                                        </p>
                                      )}
                                    </button>
                                  );
                                })}
                              </div>
                            </div>
                          )}

                        {selectedTopic.standards && selectedTopic.standards.length > 0 && (
                          <div className="space-y-1.5">
                            <div className="text-xs font-bold text-slate-700 dark:text-slate-200">
                              对应国家课程标准条文
                            </div>
                            <div className="space-y-1.5">
                              {selectedTopic.standards.map((stRef) => {
                                const std = coreData.standardsMap.get(stRef.id);
                                return (
                                  <div
                                    key={stRef.id}
                                    className="p-2.5 rounded-xl bg-slate-50 dark:bg-slate-900/60 border border-slate-200/70 dark:border-slate-800 text-xs"
                                  >
                                    <div className="font-mono text-[11px] font-bold text-[#15803D] dark:text-[#10B981]">
                                      {stRef.id}
                                      {std?.page_or_ref ? ` · ${std.page_or_ref}` : ''}
                                    </div>
                                    <p className="text-slate-600 dark:text-slate-300 mt-0.5 leading-relaxed">
                                      {std?.text || '对应新课标标准要求条目'}
                                    </p>
                                  </div>
                                );
                              })}
                            </div>
                          </div>
                        )}
                      </div>
                    )}

                    {topicDetailTab === 'practice' && (
                      <div className="space-y-3">
                        {!currentPracticeQuestion ? (
                          <div className="py-8 text-center text-xs text-slate-500 dark:text-slate-400">
                            该知识点暂未配置独立练习题，请在“概念精讲”完成自检或点击右上角“溯源诊断”。
                          </div>
                        ) : (
                          <div className="space-y-3">
                            <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
                              <span>
                                第 {practiceIndex + 1} / {selectedTopicQuestions.length} 题 ·{' '}
                                {currentPracticeQuestion.type === 'choice'
                                  ? '选择题'
                                  : currentPracticeQuestion.type === 'numeric'
                                  ? '数值填空'
                                  : '简答自测'}
                              </span>
                              <div className="flex items-center gap-1.5">
                                <button
                                  type="button"
                                  disabled={practiceIndex === 0}
                                  onClick={() => {
                                    setPracticeIndex((i) => Math.max(0, i - 1));
                                    setPracticeInput('');
                                    setPracticeFeedback(null);
                                  }}
                                  className="px-2 py-1 rounded-md bg-slate-100 dark:bg-slate-800 disabled:opacity-40 cursor-pointer"
                                >
                                  上一题
                                </button>
                                <button
                                  type="button"
                                  disabled={practiceIndex >= selectedTopicQuestions.length - 1}
                                  onClick={() => {
                                    setPracticeIndex((i) =>
                                      Math.min(selectedTopicQuestions.length - 1, i + 1)
                                    );
                                    setPracticeInput('');
                                    setPracticeFeedback(null);
                                  }}
                                  className="px-2 py-1 rounded-md bg-slate-100 dark:bg-slate-800 disabled:opacity-40 cursor-pointer"
                                >
                                  下一题
                                </button>
                              </div>
                            </div>

                            <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-900/70 border border-slate-200/80 dark:border-slate-800 space-y-3">
                              <p className="text-sm font-bold text-slate-900 dark:text-white leading-relaxed">
                                {formatMathExpression(currentPracticeQuestion.prompt)}
                              </p>
                              {renderSafeQuestionFigure(currentPracticeQuestion.figure)}

                              {currentPracticeQuestion.type === 'choice' &&
                              Array.isArray(currentPracticeQuestion.choices) ? (
                                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                                  {currentPracticeQuestion.choices.map((ch) => {
                                    const picked = practiceInput === ch.key;
                                    return (
                                      <button
                                        key={ch.key}
                                        type="button"
                                        disabled={Boolean(practiceFeedback?.submitted)}
                                        onClick={() => {
                                          setPracticeInput(ch.key);
                                          handleSubmitPractice(ch.key);
                                        }}
                                        className={`text-left p-2.5 rounded-xl border transition-colors cursor-pointer space-y-1.5 ${
                                          picked
                                            ? 'border-[#15803D] dark:border-[#10B981] bg-emerald-50/70 dark:bg-emerald-950/35'
                                            : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-[#111827] hover:border-emerald-400'
                                        }`}
                                      >
                                        <div className="flex items-center gap-2 text-xs font-bold">
                                          <span className="w-5 h-5 rounded-md bg-slate-100 dark:bg-slate-800 flex items-center justify-center shrink-0">
                                            {ch.key}
                                          </span>
                                          {!currentPracticeQuestion.hideChoiceText && (
                                            <span>{formatMathExpression(ch.text)}</span>
                                          )}
                                        </div>
                                        {renderSafeQuestionFigure(ch.figure, true)}
                                      </button>
                                    );
                                  })}
                                </div>
                              ) : currentPracticeQuestion.type === 'self' ? (
                                <div className="flex items-center gap-2">
                                  <button
                                    type="button"
                                    onClick={() => handleSubmitPractice('__self_pass__')}
                                    className="px-3.5 py-2 rounded-xl bg-[#15803D] dark:bg-[#10B981] text-white dark:text-slate-950 text-xs font-bold cursor-pointer"
                                  >
                                    我已独立完成
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => handleSubmitPractice('__self_miss__')}
                                    className="px-3.5 py-2 rounded-xl bg-rose-50 dark:bg-rose-950/40 text-rose-700 dark:text-rose-300 border border-rose-200 dark:border-rose-800 text-xs font-bold cursor-pointer"
                                  >
                                    思路卡住 · 记入错题本
                                  </button>
                                </div>
                              ) : (
                                <div className="flex items-center gap-2">
                                  <input
                                    type="text"
                                    inputMode={
                                      currentPracticeQuestion.type === 'numeric' ? 'decimal' : 'text'
                                    }
                                    value={practiceInput}
                                    onChange={(e) => setPracticeInput(e.target.value)}
                                    onKeyDown={(e) => {
                                      if (e.key === 'Enter' && practiceInput.trim()) {
                                        handleSubmitPractice();
                                      }
                                    }}
                                    placeholder={
                                      currentPracticeQuestion.percent
                                        ? '输入数值或百分比（如 50 或 50%）'
                                        : currentPracticeQuestion.type === 'numeric'
                                        ? '输入数值结果（支持小数/分数）'
                                        : '输入你的答案...'
                                    }
                                    className="flex-1 px-3 py-2 rounded-xl bg-[#F2F2F7] dark:bg-[#2C2C2E] border border-black/[0.06] dark:border-white/[0.08] text-base sm:text-sm font-mono focus:outline-none focus:border-[#15803D] dark:focus:border-[#10B981]"
                                  />
                              <button
                                type="button"
                                disabled={!practiceInput.trim()}
                                onClick={() => handleSubmitPractice()}
                                className="px-4 py-2 rounded-xl bg-[var(--ios-accent)] disabled:opacity-45 text-white text-xs font-extrabold cursor-pointer shrink-0"
                              >
                                提交核验
                              </button>
                            </div>
                          )}
                        </div>

                        {practiceFeedback?.submitted && (
                          <div
                            className={`p-3.5 rounded-xl border space-y-1.5 ${
                              practiceFeedback.isCorrect
                                ? 'bg-emerald-50/80 dark:bg-emerald-950/30 border-emerald-300 dark:border-emerald-800'
                                : 'bg-rose-50/80 dark:bg-rose-950/30 border-rose-300 dark:border-rose-800'
                            }`}
                          >
                            <div className="flex items-center justify-between text-xs font-extrabold">
                              <span
                                className={
                                  practiceFeedback.isCorrect
                                    ? 'text-[#15803D] dark:text-[#10B981]'
                                    : 'text-rose-700 dark:text-rose-300'
                                }
                              >
                                {practiceFeedback.isCorrect
                                  ? `回答正确 (+${practiceFeedback.xpGained} XP)`
                                  : `回答有误 · 标准答案：${formatMathExpression(
                                      currentPracticeQuestion.answer
                                    )}`}
                              </span>
                            </div>
                            {currentPracticeQuestion.explanation && (
                              <p className="text-xs text-neutral-600 dark:text-neutral-300 leading-relaxed">
                                {formatMathExpression(currentPracticeQuestion.explanation)}
                              </p>
                            )}
                          </div>
                        )}

                        <button
                          type="button"
                          onClick={() => setShowPracticeHint((v) => !v)}
                          className="inline-flex items-center gap-1 text-xs font-semibold text-neutral-500 hover:text-[var(--ios-accent)] cursor-pointer"
                        >
                          <Lightbulb className="w-3.5 h-3.5" />
                          <span>{showPracticeHint ? '收起解析提示' : '查看解析提示'}</span>
                        </button>
                        {showPracticeHint && currentPracticeQuestion.explanation && (
                          <div className="p-3 rounded-xl bg-[#F2F2F7] dark:bg-[#2C2C2E] border border-black/[0.06] dark:border-white/[0.08] text-xs text-neutral-700 dark:text-neutral-200">
                            {formatMathExpression(currentPracticeQuestion.explanation)}
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                )}
              </>
            ) : (
              <div className="py-12 text-center text-xs text-neutral-400">
                请从左侧目录选择一个知识点开始研习
              </div>
            )}
          </section>
        </div>
      </>
    )}

    {/* ==================== TAB 2: ADAPTIVE PREREQUISITE DIAGNOSTIC & BATTLE REPORT ==================== */}
    {studioTab === 'diagnose' && (
      <div className="space-y-3">
        {/* Demo Mode Sandbox Top Banner */}
        {(diagSession?.isDemoMode || diagReport?.isDemoMode) && (
          <div className="rounded-xl bg-white dark:bg-[#1C1C1E] border border-black/[0.08] dark:border-white/[0.10] px-3.5 py-2.5 flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-xs font-extrabold text-neutral-800 dark:text-neutral-200">
              <Sparkles className="w-4 h-4 shrink-0 text-[var(--ios-accent)]" />
              <span>演示模式（不保存进度）</span>
            </div>
            <button
              type="button"
              onClick={() => {
                setDiagSession(null);
                setDiagReport(null);
                setDiagStepFeedback(null);
              }}
              className="px-2.5 py-1 rounded-full bg-black/[0.06] dark:bg-white/[0.10] text-[#FF3B30] text-xs font-bold cursor-pointer shrink-0"
            >
              退出演示
            </button>
          </div>
        )}

        {/* SETUP PHASE */}
        {!diagSession && !diagReport && (
          <section className="rounded-2xl bg-white dark:bg-[#1C1C1E] border border-black/[0.06] dark:border-white/[0.08] p-4 sm:p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-base font-extrabold text-neutral-900 dark:text-white">
                  自适应先修溯源诊断引擎
                </h2>
                <p className="text-xs text-neutral-500 dark:text-neutral-400 mt-0.5">
                  首题失分自动复测同考点，双题失利即沿先修图谱向低年级逐级溯源定位根因（单轮封顶 {MAX_DIAGNOSTIC_QUESTIONS} 题）
                </p>
              </div>
              <button
                type="button"
                onClick={() =>
                  void startDiagnostic({
                    mode: 'grade_screen',
                    subject: diagSubject,
                    grade: diagGrade,
                    isDemoMode: true,
                  })
                }
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-full bg-black/[0.05] dark:bg-white/[0.08] text-neutral-800 dark:text-white text-xs font-extrabold cursor-pointer"
              >
                <Play className="w-3.5 h-3.5" />
                <span>演示模式</span>
              </button>
            </div>

            {/* 3 Diagnostic Modes */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
              {(
                [
                  {
                    id: 'grade_screen',
                    title: '当前分册快速筛查',
                    desc: '按学科与年级抽样筛查薄弱项并向上游溯源',
                  },
                  {
                    id: 'topic_trace',
                    title: '指定知识点溯源',
                    desc: '锁定单个疑难考点，深度追踪前置先修链路',
                  },
                  {
                    id: 'blind_review',
                    title: '本机盲区复测',
                    desc: '聚合错题本与低熟练度节点进行定向复测',
                  },
                ] as const
              ).map((m) => (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => setDiagMode(m.id)}
                  className={`text-left p-3 rounded-xl border transition-colors cursor-pointer ${
                    diagMode === m.id
                      ? 'bg-[var(--ios-accent)] text-white border-transparent shadow-[0_4px_12px_var(--ios-accent-ring)]'
                      : 'bg-[#F2F2F7] dark:bg-[#2C2C2E] border-black/[0.06] dark:border-white/[0.08] text-neutral-900 dark:text-white'
                  }`}
                >
                  <div className="text-xs font-extrabold">
                    {m.title}
                  </div>
                  <div className={`text-[11px] mt-0.5 ${diagMode === m.id ? 'opacity-80' : 'text-neutral-500 dark:text-neutral-400'}`}>
                    {m.desc}
                  </div>
                </button>
              ))}
            </div>

            {/* Subject & Grade / Topic Pickers */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <label className="text-xs font-bold text-neutral-600 dark:text-neutral-300">
                  诊断学科
                </label>
                <select
                  value={diagSubject}
                  onChange={(e) => {
                    setDiagSubject(e.target.value as TaxonomySubject);
                    setDiagGrade('all');
                    setDiagTargetTopicId('');
                  }}
                  className="w-full px-3 py-2 rounded-xl bg-[#F2F2F7] dark:bg-[#2C2C2E] border border-black/[0.06] dark:border-white/[0.08] text-base sm:text-xs font-bold"
                >
                  {SUBJECT_CATALOG.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name}
                    </option>
                  ))}
                </select>
              </div>

              {diagMode === 'grade_screen' && (
                <div className="space-y-1.5">
                  <label className="text-xs font-bold text-neutral-600 dark:text-neutral-300">
                    年级 / 分册范围
                  </label>
                  <select
                    value={diagGrade === 'all' ? 'all' : String(diagGrade)}
                    onChange={(e) =>
                      setDiagGrade(e.target.value === 'all' ? 'all' : Number(e.target.value))
                    }
                    className="w-full px-3 py-2 rounded-xl bg-[#F2F2F7] dark:bg-[#2C2C2E] border border-black/[0.06] dark:border-white/[0.08] text-base sm:text-xs font-bold"
                  >
                    <option value="all">全部年级（综合摸底）</option>
                    {diagAvailableGrades.map((g) => (
                      <option key={g} value={String(g)}>
                        {formatGradeLabel(diagSubject, g)}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              {diagMode === 'topic_trace' && (
                <div className="space-y-1.5">
                  <label className="text-xs font-bold text-neutral-600 dark:text-neutral-300">
                    目标溯源知识点
                  </label>
                  <select
                    value={diagTargetTopicId || diagSubjectTopics[0]?.id || ''}
                    onChange={(e) => setDiagTargetTopicId(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl bg-[#F2F2F7] dark:bg-[#2C2C2E] border border-black/[0.06] dark:border-white/[0.08] text-base sm:text-xs font-bold"
                  >
                    {diagSubjectTopics.map((t) => (
                      <option key={t.id} value={t.id}>
                        [{formatGradeLabel(diagSubject, t.grade)}] {t.name}
                      </option>
                    ))}
                  </select>
                </div>
              )}
            </div>

            <button
              type="button"
              onClick={() => void startDiagnostic()}
              className="w-full sm:w-auto px-5 py-2.5 rounded-full bg-[var(--ios-accent)] text-white text-xs font-extrabold inline-flex items-center justify-center gap-1.5 cursor-pointer"
            >
              <Target className="w-4 h-4 stroke-[1.75]" />
              <span>开始自适应诊断测评</span>
            </button>
          </section>
        )}

            {/* RUNNING DIAGNOSTIC QUESTION */}
            {diagSession && diagSession.currentQuestion && (
              <section className="rounded-2xl bg-white dark:bg-[#111827] border border-slate-200/90 dark:border-slate-800 p-4 sm:p-5 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-slate-100 dark:border-slate-800">
                  <div className="space-y-0.5 min-w-0">
                    <div className="flex items-center gap-2 text-xs font-bold">
                      <span className="text-[#15803D] dark:text-[#10B981] font-mono">
                        第 {diagSession.answers.length + (diagStepFeedback ? 0 : 1)} / 最多{' '}
                        {MAX_DIAGNOSTIC_QUESTIONS} 题
                      </span>
                      <span className="text-slate-300 dark:text-slate-700">·</span>
                      <span
                        className={
                          diagSession.currentPhase === 2
                            ? 'text-amber-600 dark:text-amber-400'
                            : 'text-slate-600 dark:text-slate-300'
                        }
                      >
                        {diagSession.currentPhase === 2 ? '同考点复测' : '考点首测'}
                      </span>
                    </div>
                    <div className="text-sm font-extrabold text-slate-900 dark:text-white truncate">
                      {topicMap.get(diagSession.currentTopicId || '')?.name || '考点诊断'}
                    </div>
                  </div>

                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      disabled={diagSession.historyStack.length === 0}
                      onClick={handleUndoDiagStep}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-slate-100 dark:bg-slate-800 disabled:opacity-40 text-xs font-bold text-slate-700 dark:text-slate-200 cursor-pointer"
                    >
                      <Undo2 className="w-3.5 h-3.5" />
                      <span>撤销上一题</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => finalizeDiagnosticReport(diagSession)}
                      className="px-2.5 py-1.5 rounded-lg bg-slate-100 dark:bg-slate-800 text-xs font-bold text-slate-600 dark:text-slate-300 cursor-pointer"
                    >
                      提前交卷
                    </button>
                  </div>
                </div>

                {/* Progress Bar */}
                <div className="h-1.5 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                  <div
                    className="h-full bg-[#15803D] dark:bg-[#10B981] transition-all duration-300"
                    style={{
                      width: `${Math.min(
                        100,
                        Math.round((diagSession.answers.length / MAX_DIAGNOSTIC_QUESTIONS) * 100)
                      )}%`,
                    }}
                  />
                </div>

                {/* Question Prompt + Safe Figure */}
                {!diagStepFeedback ? (
                  <div className="space-y-3">
                    <p className="text-sm sm:text-base font-bold text-slate-900 dark:text-white leading-relaxed">
                      {formatMathExpression(diagSession.currentQuestion.prompt)}
                    </p>
                    {renderSafeQuestionFigure(diagSession.currentQuestion.figure)}

                    {diagSession.currentQuestion.type === 'choice' &&
                    Array.isArray(diagSession.currentQuestion.choices) ? (
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                        {diagSession.currentQuestion.choices.map((ch) => (
                          <button
                            key={ch.key}
                            type="button"
                            onClick={() => handleSubmitDiagAnswer(ch.key)}
                            className="text-left p-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50/60 dark:bg-slate-900/60 hover:border-[#15803D] dark:hover:border-[#10B981] transition-colors cursor-pointer space-y-1.5"
                          >
                            <div className="flex items-center gap-2 text-xs font-bold text-slate-900 dark:text-slate-100">
                              <span className="w-6 h-6 rounded-md bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 flex items-center justify-center shrink-0">
                                {ch.key}
                              </span>
                              {!diagSession.currentQuestion?.hideChoiceText && (
                                <span>{formatMathExpression(ch.text)}</span>
                              )}
                            </div>
                            {renderSafeQuestionFigure(ch.figure, true)}
                          </button>
                        ))}
                      </div>
                    ) : (
                      <div className="flex items-center gap-2">
                        <input
                          type="text"
                          inputMode={
                            diagSession.currentQuestion.type === 'numeric' ? 'decimal' : 'text'
                          }
                          value={diagInput}
                          onChange={(e) => setDiagInput(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter' && diagInput.trim()) {
                              handleSubmitDiagAnswer();
                            }
                          }}
                          placeholder={
                            diagSession.currentQuestion.percent
                              ? '请输入数值或百分比（如 50 或 50%）'
                              : diagSession.currentQuestion.type === 'numeric'
                              ? '请输入数值（支持小数或分数）'
                              : '请输入答案...'
                          }
                          className="flex-1 px-3 py-2.5 rounded-xl bg-[#F2F2F7] dark:bg-[#2C2C2E] border border-black/[0.06] dark:border-white/[0.08] text-base sm:text-sm font-mono focus:outline-none focus:border-[#15803D] dark:focus:border-[#10B981]"
                        />
                        <button
                          type="button"
                          disabled={!diagInput.trim()}
                          onClick={() => handleSubmitDiagAnswer()}
                          className="px-4 py-2.5 rounded-xl bg-[#15803D] dark:bg-[#10B981] disabled:opacity-45 text-white dark:text-slate-950 text-xs font-extrabold cursor-pointer shrink-0"
                        >
                          提交
                        </button>
                      </div>
                    )}
                  </div>
                ) : (
                  /* Step Feedback Bar before proceeding or finishing */
                  <div
                    className={`p-4 rounded-xl border space-y-3 ${
                      diagStepFeedback.isCorrect
                        ? 'bg-emerald-50/80 dark:bg-emerald-950/30 border-emerald-300 dark:border-emerald-800'
                        : 'bg-rose-50/80 dark:bg-rose-950/30 border-rose-300 dark:border-rose-800'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span
                        className={`text-sm font-extrabold ${
                          diagStepFeedback.isCorrect
                            ? 'text-[#15803D] dark:text-[#10B981]'
                            : 'text-rose-700 dark:text-rose-300'
                        }`}
                      >
                        {diagStepFeedback.isCorrect
                          ? '回答正确！'
                          : `回答有误 · 正确答案：${formatMathExpression(
                              diagStepFeedback.correctAnswer
                            )}`}
                      </span>
                    </div>

                    {diagStepFeedback.triggeredPhase2 && (
                      <div className="text-xs font-bold text-amber-700 dark:text-amber-300">
                        已自动安排同考点复测第 2 题，以区分“偶发不稳”与“实质薄弱”。
                      </div>
                    )}
                    {diagStepFeedback.triggeredUpstream && (
                      <div className="text-xs font-bold text-rose-700 dark:text-rose-300">
                        该考点判定为【薄弱】，引擎已沿先修拓扑向上游低年级基础节点溯源！
                      </div>
                    )}

                    {diagStepFeedback.explanation && (
                      <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                        {formatMathExpression(diagStepFeedback.explanation)}
                      </p>
                    )}

                    <div className="flex items-center justify-end gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          if (diagSession.finished) {
                            finalizeDiagnosticReport(diagSession);
                          } else {
                            setDiagStepFeedback(null);
                          }
                        }}
                        className="px-4 py-2 rounded-xl bg-[#15803D] dark:bg-[#10B981] text-white dark:text-slate-950 text-xs font-extrabold inline-flex items-center gap-1 cursor-pointer"
                      >
                        <span>{diagSession.finished ? '生成五卡战报' : '下一题'}</span>
                        <ArrowRight className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                )}
              </section>
            )}

            {/* If diagSession finished cleanly without pending feedback */}
            {diagSession && diagSession.finished && !diagStepFeedback && (
              <div className="rounded-2xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 p-6 text-center space-y-3">
                <div className="text-sm font-extrabold">本轮自适应诊断已全部完成</div>
                <button
                  type="button"
                  onClick={() => finalizeDiagnosticReport(diagSession)}
                  className="px-5 py-2.5 rounded-xl bg-[#15803D] dark:bg-[#10B981] text-white dark:text-slate-950 text-xs font-extrabold cursor-pointer"
                >
                  查看五卡诊断战报
                </button>
              </div>
            )}

            {/* 5-CARD BATTLE REPORT */}
            {diagReport && (
              <section className="space-y-3">
                <div className="rounded-2xl bg-white dark:bg-[#111827] border border-slate-200/90 dark:border-slate-800 p-4 space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <h2 className="text-base font-extrabold text-slate-900 dark:text-white">
                        先修溯源诊断战报 · {SUBJECT_MAP[diagReport.subject].name}
                      </h2>
                      <p className="text-xs text-slate-500 dark:text-slate-400">
                        正确率 {diagReport.accuracyPct}% ({diagReport.correctCount}/
                        {diagReport.answeredCount} 题) · 定位 {diagReport.rootCauseTopics.length}{' '}
                        个源头根因
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => void handleGenerate7DayPlan(diagReport)}
                        className="inline-flex items-center gap-1 px-3 py-1.5 rounded-full bg-[var(--ios-accent)] text-white text-xs font-extrabold cursor-pointer"
                      >
                        <CalendarCheck2 className="w-3.5 h-3.5" />
                        <span>生成 7 天补漏计划</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => void openGlobalBackupModal()}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-slate-100 dark:bg-slate-800 text-xs font-bold text-slate-700 dark:text-slate-200 cursor-pointer"
                      >
                        <Download className="w-3.5 h-3.5" />
                        <span>备份导出</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setDiagReport(null)}
                        className="px-2.5 py-1.5 rounded-lg bg-slate-100 dark:bg-slate-800 text-xs font-bold text-slate-600 dark:text-slate-300 cursor-pointer"
                      >
                        重新诊断
                      </button>
                    </div>
                  </div>

                  {planNotice && (
                    <div className="p-3 rounded-xl bg-emerald-50 dark:bg-emerald-950/35 border border-emerald-200 dark:border-emerald-800 text-xs font-bold text-[#15803D] dark:text-[#10B981]">
                      {planNotice}
                    </div>
                  )}

                  {/* 5 Stat Cards */}
                  <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
                    {[
                      {
                        label: '已答题数',
                        value: diagReport.answeredCount,
                        tone: 'text-slate-900 dark:text-white bg-slate-50 dark:bg-slate-900/70 border-slate-200 dark:border-slate-800',
                      },
                      {
                        label: '薄弱',
                        value: diagReport.weakCount,
                        tone: 'text-rose-700 dark:text-rose-300 bg-rose-50/80 dark:bg-rose-950/30 border-rose-200 dark:border-rose-800/70',
                      },
                      {
                        label: '不稳',
                        value: diagReport.unstableCount,
                        tone: 'text-amber-700 dark:text-amber-300 bg-amber-50/80 dark:bg-amber-950/30 border-amber-200 dark:border-amber-800/70',
                      },
                      {
                        label: '已掌握',
                        value: diagReport.masteredCount,
                        tone: 'text-[#15803D] dark:text-[#10B981] bg-emerald-50/80 dark:bg-emerald-950/30 border-emerald-200 dark:border-emerald-800/70',
                      },
                      {
                        label: '未测',
                        value: diagReport.untestedCount,
                        tone: 'text-slate-600 dark:text-slate-300 bg-slate-50 dark:bg-slate-900/70 border-slate-200 dark:border-slate-800',
                      },
                    ].map((card) => (
                      <div
                        key={card.label}
                        className={`p-3 rounded-xl border text-center ${card.tone}`}
                      >
                        <div className="text-[11px] font-bold opacity-80">{card.label}</div>
                        <div className="text-xl font-black font-mono tabular-nums mt-0.5">
                          {card.value}
                        </div>
                      </div>
                    ))}
                  </div>

                  {/* Root-Cause & Remediation Path List (Expandable Details + Standards + Graph) */}
                  <div className="space-y-2">
                    <div className="text-xs font-extrabold text-slate-800 dark:text-slate-200">
                      按年级升序修复路径与根因定位
                    </div>
                    {diagReport.remediationPath.length === 0 ? (
                      <div className="p-4 rounded-xl bg-emerald-50/60 dark:bg-emerald-950/20 text-xs font-bold text-[#15803D] dark:text-[#10B981]">
                        本轮筛查考点全部一次性通过，基础稳固！
                      </div>
                    ) : (
                      <div className="space-y-2">
                        {diagReport.remediationPath.map((topic, idx) => {
                          const weakInfo = diagReport.weakTopics.find(
                            (w) => w.topic.id === topic.id
                          );
                          const isWeak = Boolean(weakInfo);
                          const isRootCause = Boolean(weakInfo?.isRootCause);
                          const expanded = Boolean(expandedReportTopics[topic.id]);
                          return (
                            <div
                              key={topic.id}
                              className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-900/50 overflow-hidden"
                            >
                              <div className="p-3 flex flex-wrap items-center justify-between gap-2">
                                <button
                                  type="button"
                                  onClick={() =>
                                    setExpandedReportTopics((prev) => ({
                                      ...prev,
                                      [topic.id]: !expanded,
                                    }))
                                  }
                                  className="flex items-center gap-2 text-left min-w-0 flex-1 cursor-pointer"
                                >
                                  <span className="w-5 h-5 rounded-md bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-[11px] font-mono font-bold flex items-center justify-center shrink-0">
                                    {idx + 1}
                                  </span>
                                  <div className="min-w-0 flex-1">
                                    <div className="flex items-center gap-1.5 flex-wrap">
                                      {isRootCause && (
                                        <span className="px-1.5 py-0.5 rounded bg-rose-600 text-white text-[10px] font-black shrink-0">
                                          根因
                                        </span>
                                      )}
                                      <span
                                        className={`px-1.5 py-0.5 rounded text-[10px] font-bold shrink-0 ${
                                          isWeak
                                            ? 'bg-rose-100 dark:bg-rose-950 text-rose-700 dark:text-rose-300'
                                            : 'bg-amber-100 dark:bg-amber-950 text-amber-700 dark:text-amber-300'
                                        }`}
                                      >
                                        {isWeak ? '薄弱' : '不稳'}
                                      </span>
                                      <span className="text-xs font-extrabold text-slate-900 dark:text-white truncate">
                                        {topic.name}
                                      </span>
                                    </div>
                                    <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                                      {formatGradeLabel(topic.subject, topic.grade)} · {topic.chapter}
                                    </div>
                                  </div>
                                </button>

                                <div className="flex items-center gap-1.5 shrink-0">
                                  <button
                                    type="button"
                                    onClick={() => setTopologyDrawerTopicId(topic.id)}
                                    className="px-2 py-1 rounded-lg bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-[11px] font-bold text-[#15803D] dark:text-[#10B981] cursor-pointer"
                                  >
                                    图谱
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setSelectedSubject(topic.subject);
                                      setSelectedTopicId(topic.id);
                                      setTopicDetailTab('practice');
                                      setStudioTab('learn');
                                    }}
                                    className="px-2 py-1 rounded-lg bg-[#15803D] dark:bg-[#10B981] text-white dark:text-slate-950 text-[11px] font-bold cursor-pointer"
                                  >
                                    去练习
                                  </button>
                                </div>
                              </div>

                              {expanded && (
                                <div className="px-3 pb-3 pt-2 border-t border-slate-200/70 dark:border-slate-800 space-y-2 text-xs">
                                  {weakInfo?.reason && (
                                    <p className="text-rose-700 dark:text-rose-300 font-semibold">
                                      {weakInfo.reason}
                                    </p>
                                  )}
                                  {topic.mastery_criteria && topic.mastery_criteria.length > 0 && (
                                    <div className="space-y-1">
                                      <div className="font-bold text-slate-700 dark:text-slate-300">
                                        掌握标准：
                                      </div>
                                      <ul className="list-disc pl-4 space-y-0.5 text-slate-600 dark:text-slate-400">
                                        {topic.mastery_criteria.map((c, ci) => (
                                          <li key={ci}>{formatMathExpression(c)}</li>
                                        ))}
                                      </ul>
                                    </div>
                                  )}
                                  {topic.standards && topic.standards.length > 0 && (
                                    <div className="space-y-1">
                                      <div className="font-bold text-slate-700 dark:text-slate-300">
                                        课标依据：
                                      </div>
                                      {topic.standards.map((st) => {
                                        const found = coreData.standardsMap.get(st.id);
                                        return (
                                          <div
                                            key={st.id}
                                            className="p-2 rounded-lg bg-white dark:bg-slate-950 border border-slate-200/70 dark:border-slate-800 text-[11px] text-slate-600 dark:text-slate-300"
                                          >
                                            <span className="font-mono font-bold text-[#15803D] dark:text-[#10B981]">
                                              {st.id}：
                                            </span>
                                            {found?.text || ''}
                                          </div>
                                        );
                                      })}
                                    </div>
                                  )}
                                </div>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                </div>
              </section>
            )}

            {/* Active 7-Day Study Plan Card (synced with MonthView green dots) */}
            {progress.studyPlan7d && (
              <section className="rounded-2xl bg-white dark:bg-[#111827] border border-slate-200/90 dark:border-slate-800 p-4 space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <CalendarCheck2 className="w-4 h-4 text-[#15803D] dark:text-[#10B981]" />
                    <h3 className="text-xs sm:text-sm font-extrabold">
                      7 天补漏日程（已关联日历翠绿打卡点）
                    </h3>
                  </div>
                  <span className="text-[11px] font-mono text-slate-500">
                    {progress.studyPlan7d.days.filter((d) => d.completed).length}/7 完成
                  </span>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2">
                  {progress.studyPlan7d.days.map((day) => (
                    <button
                      key={day.dateStr}
                      type="button"
                      onClick={() => void handleTogglePlanDay(day.dateStr)}
                      className={`text-left p-2.5 rounded-xl border transition-colors cursor-pointer ${
                        day.completed
                          ? 'bg-emerald-50 dark:bg-emerald-950/35 border-[#15803D] dark:border-[#10B981]'
                          : 'bg-slate-50 dark:bg-slate-900/60 border-slate-200 dark:border-slate-800'
                      }`}
                    >
                      <div className="flex items-center justify-between text-[11px] font-mono font-bold">
                        <span>
                          D{day.dayIndex} · {day.dateStr.slice(5)}
                        </span>
                        {day.completed ? (
                          <CheckCircle2 className="w-3.5 h-3.5 text-[#15803D] dark:text-[#10B981]" />
                        ) : (
                          <Circle className="w-3.5 h-3.5 text-slate-400" />
                        )}
                      </div>
                      <div className="text-xs font-bold text-slate-800 dark:text-slate-200 mt-1 line-clamp-2">
                        {day.topicNames.join(' · ') || '综合复盘'}
                      </div>
                    </button>
                  ))}
                </div>
              </section>
            )}
          </div>
        )}

        {/* ==================== TAB 3: MISTAKE BOOK ==================== */}
        {studioTab === 'mistakes' && (
          <section className="rounded-2xl bg-white dark:bg-[#1C1C1E] border border-black/[0.06] dark:border-white/[0.08] p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar mask-fade-x">
                <button
                  type="button"
                  onClick={() => setMistakeSubjectFilter('all')}
                  className={`px-3 py-1 rounded-full text-xs font-bold cursor-pointer shrink-0 transition-colors ${
                    mistakeSubjectFilter === 'all'
                      ? 'bg-[var(--ios-accent)] text-white shadow-[0_2px_8px_var(--ios-accent-ring)]'
                      : 'bg-black/[0.05] dark:bg-white/[0.08] text-neutral-600 dark:text-neutral-300'
                  }`}
                >
                  全部 ({progress.mistakes.length})
                </button>
                {SUBJECT_CATALOG.filter((s) =>
                  progress.mistakes.some((m) => m.subject === s.id)
                ).map((s) => (
                  <button
                    key={s.id}
                    type="button"
                    onClick={() => setMistakeSubjectFilter(s.id)}
                    className={`px-3 py-1 rounded-full text-xs font-bold cursor-pointer shrink-0 transition-colors ${
                      mistakeSubjectFilter === s.id
                        ? 'bg-[var(--ios-accent)] text-white shadow-[0_2px_8px_var(--ios-accent-ring)]'
                        : 'bg-black/[0.05] dark:bg-white/[0.08] text-neutral-600 dark:text-neutral-300'
                    }`}
                  >
                    {s.shortName}
                  </button>
                ))}
              </div>

              <div className="flex items-center gap-1.5 shrink-0">
                {progress.mistakes.length > 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      const rawSubj =
                        mistakeSubjectFilter === 'all'
                          ? progress.mistakes[0]?.subject
                          : mistakeSubjectFilter;
                      const safeSubj: TaxonomySubject =
                        rawSubj && rawSubj in SUBJECT_MAP
                          ? (rawSubj as TaxonomySubject)
                          : selectedSubject;
                      void startDiagnostic({
                        mode: 'blind_review',
                        subject: safeSubj,
                      });
                    }}
                    className="px-3 py-1.5 rounded-full bg-[var(--ios-accent)] text-white text-xs font-bold cursor-pointer"
                  >
                    盲区复测
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => void openGlobalBackupModal()}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-full bg-black/[0.05] dark:bg-white/[0.08] text-xs font-bold cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>JSON 备份</span>
                </button>
                {progress.mistakes.length > 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      void clearAllMistakesIdb();
                      setProgress((prev) => ({ ...prev, mistakes: [] }));
                      flashToast('已清空错题本');
                    }}
                    className="px-2.5 py-1.5 rounded-full bg-black/[0.05] dark:bg-white/[0.08] text-[#FF3B30] text-xs font-bold cursor-pointer"
                  >
                    清空
                  </button>
                )}
              </div>
            </div>

            {filteredMistakes.length === 0 ? (
              <div className="py-12 text-center space-y-1.5">
                <BookmarkX className="w-8 h-8 text-slate-300 dark:text-slate-700 mx-auto" />
                <div className="text-xs font-bold text-slate-500">暂无错题记录</div>
                <p className="text-[11px] text-slate-400">
                  练习或先修诊断中答错的题目会自动保存在本机 IndexedDB 错题本中
                </p>
              </div>
            ) : (
              <div className="space-y-2">
                {filteredMistakes.map((m) => {
                  const topic = topicMap.get(m.topicId);
                  const isExpanded = expandedMistakeId === m.questionId;
                  return (
                    <div
                      key={m.questionId}
                      className="ios-list-cv rounded-xl border border-black/[0.06] dark:border-white/[0.08] bg-[#F2F2F7]/70 dark:bg-[#2C2C2E]/70 p-3 space-y-2"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0 space-y-1">
                          <div className="text-[11px] font-bold text-slate-500 dark:text-slate-400">
                            {SUBJECT_MAP[(m.subject as TaxonomySubject) || 'math']?.shortName ||
                              '学科'}{' '}
                            · {topic?.name || m.topicId} · 错 {m.wrongCount} 次
                          </div>
                          <p className="text-xs sm:text-sm font-bold text-slate-900 dark:text-white">
                            {formatMathExpression(m.prompt)}
                          </p>
                        </div>

                        <div className="flex items-center gap-1.5 shrink-0">
                          <button
                            type="button"
                            onClick={() =>
                              setExpandedMistakeId(isExpanded ? null : m.questionId)
                            }
                            className="px-2 py-1 rounded-lg bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-[11px] font-bold cursor-pointer"
                          >
                            {isExpanded ? '收起' : '解析'}
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              void removeMistakeIdb(m.questionId);
                              setProgress((prev) => ({
                                ...prev,
                                mistakes: prev.mistakes.filter(
                                  (x) => x.questionId !== m.questionId
                                ),
                              }));
                            }}
                            className="px-2 py-1 rounded-lg bg-emerald-50 dark:bg-emerald-950/50 text-[#15803D] dark:text-[#10B981] text-[11px] font-bold cursor-pointer"
                          >
                            已掌握
                          </button>
                        </div>
                      </div>

                      {isExpanded && (
                        <div className="pt-2 border-t border-slate-200/70 dark:border-slate-800 space-y-1 text-xs">
                          <div>
                            <span className="text-rose-600 dark:text-rose-400 font-bold">
                              误答：{formatMathExpression(m.userAnswer)}
                            </span>
                            <span className="mx-2 text-slate-300">|</span>
                            <span className="text-[#15803D] dark:text-[#10B981] font-bold">
                              正解：{formatMathExpression(m.correctAnswer)}
                            </span>
                          </div>
                          {m.explanation && (
                            <p className="text-slate-600 dark:text-slate-300 leading-relaxed">
                              {formatMathExpression(m.explanation)}
                            </p>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        )}

        {/* ==================== TAB 4: DAILY ENGLISH 30 DAYS + CURRICULUM STANDARDS ==================== */}
        {studioTab === 'english_standards' && (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-3 items-start">
            {/* Daily English 30-Day Card */}
            <section className="lg:col-span-6 rounded-2xl bg-white dark:bg-[#1C1C1E] border border-black/[0.06] dark:border-white/[0.08] p-4 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <h2 className="text-sm font-extrabold text-slate-900 dark:text-white">
                    每日英语一句 · 30 天精读打卡
                  </h2>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">
                    已打卡 {progress.englishCheckedDays.length} / {coreData.englishDays.length} 天
                  </p>
                </div>
                {currentEnglishLesson && (
                  <button
                    type="button"
                    onClick={() => {
                      const day = currentEnglishLesson.day;
                      setProgress((prev) => {
                        const has = prev.englishCheckedDays.includes(day);
                        const nextDays = has
                          ? prev.englishCheckedDays.filter((d) => d !== day)
                          : [...prev.englishCheckedDays, day];
                        void persistEnglishCheckedDaysIdb(nextDays);
                        return { ...prev, englishCheckedDays: nextDays };
                      });
                    }}
                    className={`px-3 py-1.5 rounded-lg text-xs font-extrabold cursor-pointer ${
                      progress.englishCheckedDays.includes(currentEnglishLesson.day)
                        ? 'bg-[#15803D] dark:bg-[#10B981] text-white dark:text-slate-950'
                        : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200'
                    }`}
                  >
                    {progress.englishCheckedDays.includes(currentEnglishLesson.day)
                      ? '今日已打卡 ✓'
                      : '完成今日打卡'}
                  </button>
                )}
              </div>

              {/* 30-Day Grid */}
              <div className="grid grid-cols-6 sm:grid-cols-10 gap-1.5">
                {coreData.englishDays.map((d) => {
                  const active = d.day === activeEnglishDay;
                  const checked = progress.englishCheckedDays.includes(d.day);
                  return (
                    <button
                      key={d.day}
                      type="button"
                      onClick={() => setActiveEnglishDay(d.day)}
                      className={`py-1.5 rounded-lg text-xs font-mono font-bold cursor-pointer border transition-colors ${
                        active
                          ? 'bg-[#15803D] dark:bg-[#10B981] text-white dark:text-slate-950 border-transparent'
                          : checked
                          ? 'bg-emerald-50 dark:bg-emerald-950/40 text-[#15803D] dark:text-[#10B981] border-emerald-300 dark:border-emerald-800'
                          : 'bg-slate-50 dark:bg-slate-900 border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300'
                      }`}
                    >
                      D{d.day}
                    </button>
                  );
                })}
              </div>

              {currentEnglishLesson && (
                <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-900/70 border border-slate-200/80 dark:border-slate-800 space-y-3">
                  <div className="flex items-start justify-between gap-2">
                    <div className="space-y-1">
                      <div className="text-base font-extrabold text-slate-900 dark:text-white">
                        {currentEnglishLesson.sentence}
                      </div>
                      <div className="text-xs text-slate-600 dark:text-slate-300">
                        {currentEnglishLesson.translation}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => speakEnglish(currentEnglishLesson.sentence)}
                      className="p-2 rounded-lg bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-[#15803D] dark:text-[#10B981] cursor-pointer shrink-0"
                      title="离线朗读"
                    >
                      <Volume2 className="w-4 h-4" />
                    </button>
                  </div>

                  {/* Word-by-word glosses */}
                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-1.5">
                    {currentEnglishLesson.words.map((w, idx) => (
                      <div
                        key={idx}
                        className="px-2.5 py-1.5 rounded-lg bg-white dark:bg-slate-950 border border-slate-200/70 dark:border-slate-800 text-xs"
                      >
                        <div className="font-bold text-slate-900 dark:text-white">{w.en}</div>
                        <div className="text-[11px] text-slate-500 dark:text-slate-400">
                          {w.zh}
                        </div>
                      </div>
                    ))}
                  </div>

                  {currentEnglishLesson.tip && (
                    <div className="p-2.5 rounded-lg bg-emerald-50/70 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-800/60 text-xs text-slate-700 dark:text-slate-200">
                      <span className="font-extrabold text-[#15803D] dark:text-[#10B981]">
                        语法要点：
                      </span>
                      {currentEnglishLesson.tip}
                    </div>
                  )}

                  {currentEnglishLesson.variants && currentEnglishLesson.variants.length > 0 && (
                    <div className="space-y-1">
                      <div className="text-[11px] font-bold text-slate-500">举一反三句型替换</div>
                      {currentEnglishLesson.variants.map((v, idx) => (
                        <div
                          key={idx}
                          className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg bg-white dark:bg-slate-950 border border-slate-200/70 dark:border-slate-800 text-xs"
                        >
                          <span className="font-semibold text-slate-800 dark:text-slate-200">
                            {v.en}{' '}
                            <span className="text-slate-500 font-normal">· {v.zh}</span>
                          </span>
                          <button
                            type="button"
                            onClick={() => speakEnglish(v.en)}
                            className="text-[#15803D] dark:text-[#10B981] cursor-pointer shrink-0"
                          >
                            <Volume2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </section>

            {/* Curriculum Standards Search */}
            <section className="lg:col-span-6 rounded-2xl bg-white dark:bg-[#1C1C1E] border border-black/[0.06] dark:border-white/[0.08] p-4 space-y-3">
              <div>
                <h2 className="text-sm font-extrabold text-neutral-900 dark:text-white">
                  国家课程标准条文库（{coreData.allStandards.length} 条）
                </h2>
                <p className="text-[11px] text-neutral-500 dark:text-neutral-400">
                  支持按编号（如 cms-2022）、学段、领域或关键字检索课标原文
                </p>
              </div>

              <div className="relative">
                <Search className="w-3.5 h-3.5 text-neutral-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={stdSearch}
                  onChange={(e) => setStdSearch(e.target.value)}
                  placeholder="检索课标内容、编号或学科..."
                  className="w-full pl-8 pr-3 py-2 rounded-xl bg-[#F2F2F7] dark:bg-[#2C2C2E] border border-black/[0.06] dark:border-white/[0.08] text-base sm:text-xs focus:outline-none focus:border-[#15803D] dark:focus:border-[#10B981]"
                />
              </div>

              <div className="space-y-2 lg:max-h-[52vh] lg:overflow-y-auto pr-0.5">
                {filteredStandards.map((st) => (
                  <div
                    key={st.id}
                    className="ios-list-cv p-2.5 rounded-xl bg-[#F2F2F7] dark:bg-[#2C2C2E] border border-black/[0.06] dark:border-white/[0.08] space-y-1 text-xs"
                  >
                    <div className="flex items-center justify-between gap-2 text-[11px]">
                      <span className="font-mono font-bold text-[#15803D] dark:text-[#10B981]">
                        {st.id}
                      </span>
                      <span className="text-slate-400 truncate">
                        {[st.subject, st.domain, st.page_or_ref].filter(Boolean).join(' · ')}
                      </span>
                    </div>
                    <p className="text-slate-700 dark:text-slate-200 leading-relaxed">
                      {formatMathExpression(st.text)}
                    </p>
                  </div>
                ))}
              </div>
            </section>
          </div>
        )}
      </div>

      {/* ===================================================================== */}
      {/* MOBILE-ADAPTIVE PREREQUISITE TOPOLOGY DRAWER (data-back="true")        */}
      {/* ===================================================================== */}
      {topologyDrawerTopicId && drawerGraph && drawerCenterTopic && (
        <div
          className="fixed inset-0 z-[110] flex items-end sm:items-center justify-center bg-black/50 backdrop-blur-xs p-0 sm:p-4"
          onClick={() => setTopologyDrawerTopicId(null)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full sm:max-w-3xl max-h-[90vh] flex flex-col rounded-t-3xl sm:rounded-2xl bg-[#F2F2F7] dark:bg-black border border-black/[0.08] dark:border-white/[0.1] shadow-2xl overflow-hidden animate-modal-sheet"
          >
            <div className="px-4 py-3 bg-white dark:bg-[#1C1C1E] border-b border-black/[0.06] dark:border-white/[0.08] flex items-center justify-between gap-2 shrink-0">
              <div className="min-w-0">
                <div className="text-[11px] font-bold text-neutral-500 dark:text-neutral-400">
                  先修知识局部拓扑 · {SUBJECT_MAP[drawerCenterTopic.subject].name}
                </div>
                <h3 className="text-sm font-extrabold text-neutral-900 dark:text-white truncate">
                  {drawerCenterTopic.name}
                </h3>
              </div>
              <CircleCloseButton
                onClick={() => setTopologyDrawerTopicId(null)}
                ariaLabel="关闭"
                dataBack={!isBackupModalOpen}
              />
            </div>

            <div className="flex-1 overflow-y-auto p-4 space-y-4">
              {/* Responsive Layered Flex/Grid Graph + Measured SVG Bezier Connectors */}
              <div ref={drawerContainerRef} className="relative space-y-6 py-1">
                <svg
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-0 w-full h-full overflow-visible z-0"
                >
                  {drawerEdgePaths.map((ep) => (
                    <path
                      key={ep.key}
                      d={ep.d}
                      fill="none"
                      stroke="currentColor"
                      strokeWidth={ep.strength === 'hard' ? 2 : 1.5}
                      strokeDasharray={ep.strength === 'soft' ? '5 4' : undefined}
                      className={
                        ep.strength === 'hard'
                          ? 'text-[#15803D]/55 dark:text-[#10B981]/60'
                          : 'text-slate-400/70 dark:text-slate-500/70'
                      }
                    />
                  ))}
                </svg>

                {drawerLayers.map((layerGrp) => (
                  <div key={layerGrp.layer} className="relative z-10 space-y-2">
                    <div className="text-[11px] font-bold text-slate-500 dark:text-slate-400">
                      {layerGrp.label}
                    </div>
                    <div className="grid grid-cols-1 xs:grid-cols-2 sm:grid-cols-3 gap-2">
                      {layerGrp.nodes.map((node) => {
                        const mLevel = progress.masteryMap[node.id]?.level || 'unstarted';
                        return (
                          <button
                            key={node.id}
                            ref={(el) => {
                              drawerNodeRefs.current[node.id] = el;
                            }}
                            type="button"
                            onClick={() => setTopologyDrawerTopicId(node.id)}
                            className={`text-left p-2.5 rounded-xl border transition-colors cursor-pointer ${
                              node.isCenter
                                ? 'bg-[#15803D] dark:bg-[#10B981] text-white dark:text-slate-950 border-transparent shadow-sm'
                                : 'bg-white dark:bg-[#111827] border-slate-200 dark:border-slate-700 hover:border-[#15803D] dark:hover:border-[#10B981]'
                            }`}
                          >
                            <div className="flex items-center justify-between gap-1 text-[10px] opacity-80">
                              <span>
                                {formatGradeLabel(node.topic.subject, node.topic.grade)} ·{' '}
                                {getStageLabel(node.stage)}
                              </span>
                              <span>{MASTERY_META[mLevel].label}</span>
                            </div>
                            <div className="text-xs font-extrabold mt-0.5 line-clamp-2">
                              {node.topic.name}
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                ))}
              </div>

              <div className="flex items-center gap-4 text-[11px] text-slate-500 dark:text-slate-400 pt-1">
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-5 h-0.5 bg-[#15803D] dark:bg-[#10B981]" />
                  <span>强先修依赖 (hard)</span>
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-5 h-0.5 border-t-2 border-dashed border-slate-400" />
                  <span>关联参考 (soft)</span>
                </span>
              </div>

              {/* Cross-Subject mathLinks Pills inside Topology Drawer */}
              {drawerCenterTopic.mathLinks && drawerCenterTopic.mathLinks.length > 0 && (
                <div className="rounded-xl bg-white dark:bg-[#111827] border border-teal-200 dark:border-teal-800/70 p-3 space-y-2">
                  <div className="text-xs font-extrabold text-teal-800 dark:text-teal-300">
                    本物理/科学考点依赖的数学工具 (mathLinks)
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {drawerCenterTopic.mathLinks.map((ml) => {
                      const mt = topicMap.get(ml.id);
                      return (
                        <button
                          key={ml.id}
                          type="button"
                          onClick={() => {
                            setTopologyDrawerTopicId(ml.id);
                          }}
                          className="text-left px-3 py-1.5 rounded-lg bg-teal-50 dark:bg-teal-950/40 border border-teal-200 dark:border-teal-800 text-xs font-bold text-teal-800 dark:text-teal-200 cursor-pointer"
                        >
                          <div className="inline-flex items-center gap-1">{mt?.name || ml.id} <ChevronRight className="w-3.5 h-3.5 shrink-0" strokeWidth={1.75} /></div>
                          {ml.reason && (
                            <div className="text-[10px] font-normal opacity-80 mt-0.5">
                              {ml.reason}
                            </div>
                          )}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-200 dark:border-slate-800">
                <button
                  type="button"
                  onClick={() => {
                    const tid = drawerCenterTopic.id;
                    const subj = drawerCenterTopic.subject;
                    setTopologyDrawerTopicId(null);
                    void startDiagnostic({
                      mode: 'topic_trace',
                      subject: subj,
                      targetTopicId: tid,
                    });
                  }}
                  className="px-3.5 py-2 rounded-xl bg-emerald-50 dark:bg-emerald-950/50 text-[#15803D] dark:text-[#10B981] border border-emerald-200 dark:border-emerald-800 text-xs font-bold cursor-pointer"
                >
                  针对此点溯源诊断
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const tid = drawerCenterTopic.id;
                    const subj = drawerCenterTopic.subject;
                    setTopologyDrawerTopicId(null);
                    setSelectedSubject(subj);
                    setSelectedTopicId(tid);
                    setTopicDetailTab('lesson');
                    setMobilePane('stage');
                    setStudioTab('learn');
                  }}
                  className="px-3.5 py-2 rounded-xl bg-[#15803D] dark:bg-[#10B981] text-white dark:text-slate-950 text-xs font-extrabold cursor-pointer"
                >
                  跳转研习该知识点
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ===================================================================== */}
      {/* GLOBAL JSON BACKUP & RESTORE MODAL (UTF-8 Chunked Base64 + Import)    */}
      {/* ===================================================================== */}
      {isBackupModalOpen && (
        <div
          className="fixed inset-0 z-[120] flex items-end sm:items-center justify-center bg-black/50 backdrop-blur-xs p-0 sm:p-4"
          onClick={() => setIsBackupModalOpen(false)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full sm:max-w-lg max-h-[90vh] overflow-y-auto rounded-t-3xl sm:rounded-2xl bg-white dark:bg-[#1C1C1E] border border-black/[0.08] dark:border-white/[0.1] p-4 sm:p-5 space-y-4 shadow-2xl animate-modal-sheet"
          >
            <div className="flex items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-extrabold text-neutral-900 dark:text-white">
                  全局数据 JSON 备份与恢复
                </h3>
                <p className="text-[11px] text-neutral-500 dark:text-neutral-400">
                  含学习中心进度、诊断战报与错题本（Android 9–15 UTF-8 分块安全导出）
                </p>
              </div>
              <CircleCloseButton
                onClick={() => setIsBackupModalOpen(false)}
                ariaLabel="关闭"
                dataBack
              />
            </div>

            {backupStatusMsg && (
              <div
                className={`p-3 rounded-xl text-xs font-bold border ${
                  backupStatusMsg.type === 'ok'
                    ? 'bg-emerald-50 dark:bg-emerald-950/35 border-emerald-300 dark:border-emerald-800 text-[#15803D] dark:text-[#32D74B]'
                    : 'bg-rose-50 dark:bg-rose-950/35 border-rose-300 dark:border-rose-800 text-rose-700 dark:text-rose-300'
                }`}
              >
                {backupStatusMsg.text}
              </div>
            )}

            <div className="space-y-2">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <button
                  type="button"
                  disabled={backupBusy}
                  onClick={() => void handleExportGlobalBackup()}
                  className="py-2.5 px-3 rounded-full bg-[var(--ios-accent)] text-white text-xs font-extrabold inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
                >
                  <Download className="w-4 h-4 stroke-[1.75]" />
                  <span>导出全局 .json 备份</span>
                </button>
                <button
                  type="button"
                  disabled={!backupJsonText}
                  onClick={async () => {
                    const ok = await copyTextToClipboardSafe(backupJsonText);
                    setBackupStatusMsg({
                      type: ok ? 'ok' : 'err',
                      text: ok ? '已复制完整全局备份 JSON 到剪贴板' : '复制失败，请手动全选下方复制',
                    });
                  }}
                  className="py-2.5 px-3 rounded-full bg-black/[0.05] dark:bg-white/[0.08] text-neutral-800 dark:text-neutral-100 text-xs font-bold cursor-pointer disabled:opacity-50"
                >
                  复制 JSON 到剪贴板
                </button>
              </div>
              <textarea
                readOnly
                rows={3}
                value={backupJsonText}
                onFocus={(e) => e.currentTarget.select()}
                className="w-full p-2.5 rounded-xl bg-[#F2F2F7] dark:bg-[#2C2C2E] border border-black/[0.06] dark:border-white/[0.08] text-base sm:text-[11px] font-mono text-neutral-600 dark:text-neutral-300"
              />
            </div>

            <div className="space-y-2 pt-3 border-t border-black/[0.06] dark:border-white/[0.08]">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-bold text-neutral-700 dark:text-neutral-200">
                  从本地 .json 文件或粘贴文本恢复
                </span>
                <button
                  type="button"
                  disabled={backupBusy}
                  onClick={async () => {
                    const picked = await pickJsonFileText();
                    if (!picked) return;
                    setRestoreJsonText(picked.text);
                    await handleImportGlobalFromText(picked.text);
                  }}
                  className="px-3 py-1.5 rounded-full bg-black/[0.05] dark:bg-white/[0.08] text-neutral-900 dark:text-white text-xs font-bold inline-flex items-center gap-1 cursor-pointer"
                >
                  <Upload className="w-3.5 h-3.5" />
                  <span>选择 .json 文件</span>
                </button>
              </div>
              <textarea
                rows={4}
                value={restoreJsonText}
                onChange={(e) => setRestoreJsonText(e.target.value)}
                placeholder="或者在此粘贴导出的 JSON 备份文本..."
                className="w-full p-2.5 rounded-xl bg-[#F2F2F7] dark:bg-[#2C2C2E] border border-black/[0.06] dark:border-white/[0.08] text-base sm:text-xs font-mono"
              />
              <button
                type="button"
                disabled={backupBusy || !restoreJsonText.trim()}
                onClick={() => void handleImportGlobalFromText(restoreJsonText)}
                className="w-full py-2.5 rounded-full bg-[var(--ios-accent)] disabled:opacity-45 text-white text-xs font-extrabold cursor-pointer"
              >
                校验 Schema 并导入恢复
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
