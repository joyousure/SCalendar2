import React, { useState, useMemo, useRef, useEffect, useCallback } from 'react';
import { createPortal } from 'react-dom';
import {
  CalendarEvent,
  EventCategory,
  AppSettings,
  HabitItem,
  HabitLogEntry,
  SmartFilterRule,
  TaskFolder,
  TaskKind,
  TaskTemplate,
} from '../types/calendar';
import { toDateString, getEventsForDate } from '../utils/dateUtils';
import { getLocaleCode, isRtlLanguage } from '../utils/i18n';
import { getCategoryDisplayName, ACCENT_PALETTES } from '../utils/storage';
import { triggerHaptic } from '../utils/haptics';
import { normalizeSearchText } from '../data/worldCities';
import { PomodoroTimer } from './PomodoroTimer';
import { useSearchHistory } from '../utils/searchHistory';
import { SearchHistoryBar } from './SearchHistoryBar';
import {
  FOCUS_UPDATED_EVENT,
  loadFocusSessions,
} from '../utils/focusStorage';
import {
  AgendaSortMode,
  FocusPreferenceMode,
  buildFocusProfileContext,
  sortAgendaTasks,
} from '../utils/taskSorting';
import {
  TickTickWorkspaceState,
  TICKTICK_UPDATED_EVENT,
  addDaysToDateStr,
  advanceRecurringTaskOnComplete,
  deleteFolderSafely,
  getHabitLogForDate,
  getLocalTodayStr,
  getTickTickLabels,
  hydrateTickTickStateFromIdb,
  isHabitScheduledOnDate,
  loadTickTickState,
  matchesSmartFilter,
  parseNaturalTaskInput,
  saveTickTickState,
} from '../utils/ticktickEngine';
import { usePomodoroTimerState } from '../utils/pomodoroController';
import { BACK_PRIORITY, useSystemBackLayer } from '../utils/systemBack';
import {
  blurActiveElement,
  consumeBackThrottle,
  useBodyScrollLock,
  usePortalThemeSync,
  useSheetSwipeDownClose,
} from '../utils/portalLayer';
import { TaskInspectorModal } from './TaskInspectorModal';
import { HabitTrackerPanel } from './HabitTrackerPanel';
import { TickTickStatsPanel } from './TickTickStatsPanel';
import { CircleCloseButton } from './IosNavChrome';
import {
  KanbanGroupMode,
  TickTickKanbanBoard,
  TickTickTimelineView,
} from './TickTickTimelineView';
import {
  CheckCircle2,
  Circle,
  Plus,
  Calendar,
  AlertCircle,
  CheckSquare,
  Search,
  ChevronDown,
  ChevronRight,
  RotateCcw,
  ArrowUpDown,
  Zap,
  Target,
  LayoutList,
  LayoutGrid,
  Columns3,
  GanttChart,
  Pin,
  Trash2,
  Timer,
  Check,
  Inbox,
  Sun,
  CalendarDays,
  Filter,
  Folder,
  FolderPlus,
  ListPlus,
  Tag,
  Ban,
  Flame,
  Sparkles,
  FileText,
  BookTemplate,
  SlidersHorizontal,
  X,
  Menu,
  Send,
} from 'lucide-react';

interface AgendaViewProps {
  currentDate: Date;
  events: CalendarEvent[];
  categories: EventCategory[];
  settings: AppSettings;
  onSelectEvent: (event: CalendarEvent) => void;
  onUpdateEvents?: React.Dispatch<React.SetStateAction<CalendarEvent[]>>;
  onUpdateEventsDirect?: React.Dispatch<React.SetStateAction<CalendarEvent[]>>;
  onUpdateCategories?: (categories: EventCategory[]) => void;
  onNavigateToDate?: (dateStr: string) => void;
  onStartFocusInTab?: (taskId: string) => void;
  miniFocusRequest?: { taskId?: string; seq: number } | null;
  quickAddFocusSeq?: number;
  onKeyboardOpenChange?: (isOpen: boolean) => void;
}

type WorkspaceMode = 'focus' | 'tasks' | 'habits' | 'stats';
type TaskViewMode = 'list' | 'kanban' | 'timeline' | 'matrix';
type SmartNavSelection =
  | {
      type: 'smart';
      key:
        | 'inbox'
        | 'today'
        | 'tomorrow'
        | 'next7'
        | 'all'
        | 'overdue'
        | 'completed'
        | 'wontdo'
        | 'trash';
    }
  | { type: 'category'; categoryId: string }
  | { type: 'filter'; filterId: string }
  | { type: 'tag'; tag: string };

interface UndoSnapshotState {
  id: number;
  label: string;
  snapshot: CalendarEvent[];
  remainingSec: number;
}

const DEFAULT_PROTECTED_CAT_IDS = new Set([
  'cat-personal',
  'cat-work',
  'cat-family',
  'cat-health',
  'cat-birthday',
]);

export const AgendaView: React.FC<AgendaViewProps> = ({
  events,
  categories,
  settings,
  onSelectEvent,
  onUpdateEvents,
  onUpdateEventsDirect,
  onUpdateCategories,
  onNavigateToDate,
  miniFocusRequest,
  quickAddFocusSeq,
  onKeyboardOpenChange,
}) => {
  const tt = getTickTickLabels(settings.language);
  const isRtl = isRtlLanguage(settings.language);
  const isZh = settings.language === 'zh-CN' || settings.language === 'zh-TW';
  const _localeCode = getLocaleCode(settings.language);
  void _localeCode;
  const hapticsEnabled = settings.enableHaptics !== false;

  const eventsMutator = onUpdateEventsDirect || onUpdateEvents;

  // Live clock + Midnight rollover via visibilitychange
  const [nowMinuteTick, setNowMinuteTick] = useState<number>(() => Date.now());
  const todayStr = getLocalTodayStr(new Date(nowMinuteTick));
  const tomorrowStr = useMemo(() => addDaysToDateStr(todayStr, 1), [todayStr]);
  const next7DateStr = useMemo(() => addDaysToDateStr(todayStr, 7), [todayStr]);

  useEffect(() => {
    const id = window.setInterval(() => setNowMinuteTick(Date.now()), 60_000);
    const onVis = () => {
      if (document.visibilityState === 'visible') {
        setNowMinuteTick(Date.now());
      }
    };
    document.addEventListener('visibilitychange', onVis);
    return () => {
      window.clearInterval(id);
      document.removeEventListener('visibilitychange', onVis);
    };
  }, []);

  // TickTick Pro Workspace State
  const [ttState, setTtState] = useState<TickTickWorkspaceState>(() =>
    loadTickTickState(settings.language)
  );

  useEffect(() => {
    let active = true;
    void hydrateTickTickStateFromIdb(ttState).then((hydrated) => {
      if (active && hydrated) setTtState(hydrated);
    });
    const onExternalUpdate = () => {
      setTtState(loadTickTickState(settings.language));
    };
    window.addEventListener(TICKTICK_UPDATED_EVENT, onExternalUpdate);
    window.addEventListener('app-data-restored', onExternalUpdate);
    return () => {
      active = false;
      window.removeEventListener(TICKTICK_UPDATED_EVENT, onExternalUpdate);
      window.removeEventListener('app-data-restored', onExternalUpdate);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [settings.language]);

  const updateTickTick = useCallback(
    (updater: (prev: TickTickWorkspaceState) => TickTickWorkspaceState) => {
      setTtState((prev) => {
        const next = updater(prev);
        saveTickTickState(next);
        return next;
      });
    },
    []
  );

  // Focus sessions & drift-free global Pomodoro snapshot
  const [focusSessions, setFocusSessions] = useState(() => loadFocusSessions());
  const pomoSnap = usePomodoroTimerState();

  useEffect(() => {
    const syncFocus = () => {
      setFocusSessions(loadFocusSessions());
    };
    syncFocus();
    window.addEventListener(FOCUS_UPDATED_EVENT, syncFocus);
    window.addEventListener('app-data-restored', syncFocus);
    return () => {
      window.removeEventListener(FOCUS_UPDATED_EVENT, syncFocus);
      window.removeEventListener('app-data-restored', syncFocus);
    };
  }, []);

  // Workspace Modes & View State
  const [workspaceMode, setWorkspaceMode] = useState<WorkspaceMode>('focus');
  const [navSelection, setNavSelection] = useState<SmartNavSelection>({
    type: 'smart',
    key: 'today',
  });
  const [taskViewMode, setTaskViewMode] = useState<TaskViewMode>(() => {
    try {
      const saved = localStorage.getItem('ticktick_task_view_mode_v1');
      if (saved === 'list' || saved === 'kanban' || saved === 'timeline' || saved === 'matrix') {
        return saved;
      }
    } catch {}
    return 'list';
  });
  const [kanbanGroupBy, setKanbanGroupBy] = useState<KanbanGroupMode>('section');
  const [isMobileSidebarOpen, setIsMobileSidebarOpen] = useState(false);
  const [showMiniFocusSheet, setShowMiniFocusSheet] = useState(false);
  const [miniFocusTaskId, setMiniFocusTaskId] = useState<string | undefined>(undefined);

  useEffect(() => {
    if (miniFocusRequest && miniFocusRequest.seq > 0) {
      setWorkspaceMode('focus');
      if (miniFocusRequest.taskId) {
        setMiniFocusTaskId(miniFocusRequest.taskId);
      }
    }
  }, [miniFocusRequest]);

  useEffect(() => {
    try {
      localStorage.setItem('ticktick_task_view_mode_v1', taskViewMode);
    } catch {}
  }, [taskViewMode]);

  // Header controls: Search expand, Sort, Habit strip collapse, Batch selection
  const [sortMode, setSortMode] = useState<AgendaSortMode>('smart');
  const [focusPreference, setFocusPreference] = useState<FocusPreferenceMode>('balanced');
  const [isSearchExpanded, setIsSearchExpanded] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [isSearchFocused, setIsSearchFocused] = useState(false);
  const searchInputRef = useRef<HTMLInputElement>(null);

  const [batchMode, setBatchMode] = useState(false);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [expandedSubtaskIds, setExpandedSubtaskIds] = useState<Set<string>>(new Set());

  const [isHabitStripCollapsed, setIsHabitStripCollapsed] = useState(false);
  const [isOverdueCollapsed, setIsOverdueCollapsed] = useState(false);
  const [isCompletedCollapsed, setIsCompletedCollapsed] = useState(true); // Collapsed by default!

  const {
    history: agendaSearchHistory,
    recordQuery: addAgendaSearchHistory,
    removeQuery: removeAgendaSearchHistory,
    clearHistory: clearAgendaSearchHistory,
  } = useSearchHistory('agenda');

  // Floating NLP Quick Add + Keyboard Detection
  const [quickInput, setQuickInput] = useState('');
  const [quickKind, setQuickKind] = useState<TaskKind>('task');
  const [showTemplatesDrawer, setShowTemplatesDrawer] = useState(false);
  const [isQuickInputFocused, setIsQuickInputFocused] = useState(false);
  const quickAddRef = useRef<HTMLInputElement>(null);
  const isQuickComposingRef = useRef<boolean>(false);
  const baselineViewportHeightRef = useRef<number>(
    typeof window !== 'undefined' ? window.innerHeight : 0
  );

  useEffect(() => {
    onKeyboardOpenChange?.(isQuickInputFocused);
  }, [isQuickInputFocused, onKeyboardOpenChange]);

  useEffect(() => {
    return () => {
      onKeyboardOpenChange?.(false);
    };
  }, [onKeyboardOpenChange]);

  useEffect(() => {
    if (quickAddFocusSeq && quickAddFocusSeq > 0) {
      setWorkspaceMode('tasks');
      if (taskViewMode !== 'list' && taskViewMode !== 'timeline') {
        setTaskViewMode('list');
      }
      window.setTimeout(() => quickAddRef.current?.focus(), 60);
    }
  }, [quickAddFocusSeq, taskViewMode]);

  // Android soft-keyboard hide detection via window.visualViewport
  useEffect(() => {
    if (typeof window === 'undefined' || !window.visualViewport) return;
    const vv = window.visualViewport;
    if (!isQuickInputFocused) {
      baselineViewportHeightRef.current = Math.max(window.innerHeight, vv.height);
      return;
    }

    let maxSeenHeight = Math.max(baselineViewportHeightRef.current, vv.height);
    let minSeenHeight = vv.height;

    const checkKeyboardState = () => {
      if (vv.height > maxSeenHeight) maxSeenHeight = vv.height;
      if (vv.height < minSeenHeight) minSeenHeight = vv.height;
      // If keyboard opened (height dipped > 120px) and then rebounded back near full height -> dismissed
      const hadKeyboard = maxSeenHeight - minSeenHeight > 120;
      const rebounded = maxSeenHeight - vv.height < 60;
      if (hadKeyboard && rebounded && document.activeElement !== quickAddRef.current) {
        setIsQuickInputFocused(false);
        onKeyboardOpenChange?.(false);
      }
    };

    vv.addEventListener('resize', checkKeyboardState);
    vv.addEventListener('scroll', checkKeyboardState);
    return () => {
      vv.removeEventListener('resize', checkKeyboardState);
      vv.removeEventListener('scroll', checkKeyboardState);
    };
  }, [isQuickInputFocused, onKeyboardOpenChange]);

  // 3-Second Atomic Snapshot Undo
  const [undoSnapshot, setUndoSnapshot] = useState<UndoSnapshotState | null>(null);
  const undoTimerRef = useRef<number | null>(null);
  const undoTickRef = useRef<number | null>(null);

  const clearUndoTimer = useCallback(() => {
    if (undoTimerRef.current !== null) {
      window.clearTimeout(undoTimerRef.current);
      undoTimerRef.current = null;
    }
    if (undoTickRef.current !== null) {
      window.clearInterval(undoTickRef.current);
      undoTickRef.current = null;
    }
  }, []);

  useEffect(() => {
    return () => clearUndoTimer();
  }, [clearUndoTimer]);

  const pushSnapshotUndo = useCallback(
    (label: string, snapshotEvents: CalendarEvent[]) => {
      clearUndoTimer();
      const cloned: CalendarEvent[] = JSON.parse(JSON.stringify(snapshotEvents));
      const id = Date.now();
      setUndoSnapshot({ id, label, snapshot: cloned, remainingSec: 3 });

      undoTickRef.current = window.setInterval(() => {
        setUndoSnapshot((curr) =>
          curr && curr.id === id
            ? { ...curr, remainingSec: Math.max(1, curr.remainingSec - 1) }
            : curr
        );
      }, 1000);

      undoTimerRef.current = window.setTimeout(() => {
        clearUndoTimer();
        setUndoSnapshot((curr) => (curr && curr.id === id ? null : curr));
      }, 3000);
    },
    [clearUndoTimer]
  );

  const handleRestoreSnapshotUndo = useCallback(() => {
    if (!undoSnapshot || !eventsMutator) return;
    triggerHaptic('selection', hapticsEnabled);
    const snap = undoSnapshot.snapshot;
    clearUndoTimer();
    setUndoSnapshot(null);
    eventsMutator(snap);
  }, [undoSnapshot, eventsMutator, hapticsEnabled, clearUndoTimer]);

  // Modals: Task Inspector, New Filter, New List/Folder
  const [inspectedEventId, setInspectedEventId] = useState<string | null>(null);
  const [isFilterModalOpen, setIsFilterModalOpen] = useState(false);
  const [isListModalOpen, setIsListModalOpen] = useState<'list' | 'folder' | null>(null);

  // Filter Builder state
  const [filterName, setFilterName] = useState('');
  const [filterColor, setFilterColor] = useState('#E11D48');
  const [filterDateRange, setFilterDateRange] = useState<SmartFilterRule['dateRange']>('any');
  const [filterKind, setFilterKind] = useState<SmartFilterRule['kind']>('all');
  const [filterPriorities, setFilterPriorities] = useState<
    Array<'high' | 'medium' | 'low' | 'none'>
  >([]);
  const [filterTagText, setFilterTagText] = useState('');

  // List / Folder Creator state
  const [newListName, setNewListName] = useState('');
  const [newListColor, setNewListColor] = useState('#2563EB');
  const [newFolderName, setNewFolderName] = useState('');

  // Matrix Drag & Drop state
  const [matrixDraggedId, setMatrixDraggedId] = useState<string | null>(null);

  // Clean task filtering (exclude deleted & non-task recordTypes & accounting entries)
  const allTaskEvents = useMemo(
    () =>
      events.filter(
        (e) =>
          (!e.recordType || e.recordType === 'task') &&
          !e.isDeleted &&
          !e.id.startsWith('evt-acc-') &&
          e.categoryId !== 'cat-expense' &&
          e.categoryId !== 'cat-income'
      ),
    [events]
  );

  const inspectedEvent = useMemo(
    () => (inspectedEventId ? allTaskEvents.find((e) => e.id === inspectedEventId) || null : null),
    [inspectedEventId, allTaskEvents]
  );

  const portalTheme = usePortalThemeSync(
    isMobileSidebarOpen || showMiniFocusSheet || isFilterModalOpen || Boolean(isListModalOpen)
  );
  useBodyScrollLock(isMobileSidebarOpen);
  useBodyScrollLock(showMiniFocusSheet);

  useEffect(() => {
    if (isMobileSidebarOpen || showMiniFocusSheet) {
      blurActiveElement();
    }
  }, [isMobileSidebarOpen, showMiniFocusSheet]);

  const closeMobileDrawer = useCallback(() => {
    if (!consumeBackThrottle(150)) return;
    setIsMobileSidebarOpen(false);
  }, []);

  const closeMiniFocusSheet = useCallback(() => {
    if (!consumeBackThrottle(150)) return;
    setShowMiniFocusSheet(false);
  }, []);

  const closeInspectorLayer = useCallback(() => {
    if (!consumeBackThrottle(150)) return;
    setInspectedEventId(null);
  }, []);

  const miniFocusSwipe = useSheetSwipeDownClose(showMiniFocusSheet, () => {
    setShowMiniFocusSheet(false);
  });

  // Register overlay layers strictly into System Back LIFO stack & determine single topmost data-back="true"
  useSystemBackLayer(
    isMobileSidebarOpen,
    closeMobileDrawer,
    BACK_PRIORITY.MODAL,
    'agenda-list-drawer'
  );
  useSystemBackLayer(
    showMiniFocusSheet,
    closeMiniFocusSheet,
    BACK_PRIORITY.MODAL + 1,
    'agenda-mini-pomo'
  );
  useSystemBackLayer(
    isFilterModalOpen || Boolean(isListModalOpen),
    () => {
      if (!consumeBackThrottle(150)) return;
      setIsFilterModalOpen(false);
      setIsListModalOpen(null);
    },
    BACK_PRIORITY.MODAL + 2,
    'agenda-filter-list-modal'
  );
  useSystemBackLayer(
    Boolean(inspectedEvent),
    closeInspectorLayer,
    BACK_PRIORITY.MODAL + 3,
    'agenda-task-inspector'
  );

  const topBackLayer: 'inspector' | 'modal' | 'pomodoro' | 'drawer' | null = inspectedEvent
    ? 'inspector'
    : isFilterModalOpen || isListModalOpen
    ? 'modal'
    : showMiniFocusSheet
    ? 'pomodoro'
    : isMobileSidebarOpen
    ? 'drawer'
    : null;

  const parsedPreview = useMemo(
    () => (quickInput.trim() ? parseNaturalTaskInput(quickInput, todayStr) : null),
    [quickInput, todayStr]
  );

  const categoryMap = useMemo(() => {
    const m = new Map<string, EventCategory>();
    categories.forEach((c) => m.set(c.id, c));
    return m;
  }, [categories]);

  // Aggregated Tags & Smart Counts
  const tagCounts = useMemo(() => {
    const counts = new Map<string, number>();
    allTaskEvents.forEach((evt) => {
      if (evt.isInTrash || evt.isCompleted || evt.isWontDo) return;
      (evt.tags || []).forEach((tg) => {
        counts.set(tg, (counts.get(tg) || 0) + 1);
      });
    });
    return Array.from(counts.entries()).sort((a, b) => b[1] - a[1]);
  }, [allTaskEvents]);

  const allExistingTags = useMemo(() => tagCounts.map(([tg]) => tg), [tagCounts]);

  const smartCounts = useMemo(() => {
    const active = allTaskEvents.filter((e) => !e.isInTrash && !e.isCompleted && !e.isWontDo);
    const todayRecurrenceIds = new Set(getEventsForDate(active, todayStr).map((e) => e.id));
    const tomorrowRecurrenceIds = new Set(getEventsForDate(active, tomorrowStr).map((e) => e.id));

    return {
      inbox: active.filter((e) => !e.startDate).length,
      today: active.filter(
        (e) => (e.startDate && e.startDate <= todayStr) || todayRecurrenceIds.has(e.id)
      ).length,
      tomorrow: active.filter(
        (e) => e.startDate === tomorrowStr || tomorrowRecurrenceIds.has(e.id)
      ).length,
      next7: active.filter(
        (e) => e.startDate && e.startDate >= todayStr && e.startDate <= next7DateStr
      ).length,
      all: active.length,
      overdue: active.filter((e) => e.startDate && e.startDate < todayStr).length,
      completed: allTaskEvents.filter((e) => !e.isInTrash && e.isCompleted).length,
      wontdo: allTaskEvents.filter((e) => !e.isInTrash && e.isWontDo).length,
      trash: allTaskEvents.filter((e) => e.isInTrash).length,
    };
  }, [allTaskEvents, todayStr, tomorrowStr, next7DateStr]);

  const isTrashTab = navSelection.type === 'smart' && navSelection.key === 'trash';
  const isWontDoTab = navSelection.type === 'smart' && navSelection.key === 'wontdo';
  const isCompletedTab = navSelection.type === 'smart' && navSelection.key === 'completed';
  const isArchivedView = isTrashTab || isWontDoTab || isCompletedTab;

  // Filter active tasks according to navSelection & searchQuery
  const filteredTasks = useMemo(() => {
    let base: CalendarEvent[] = [];

    if (navSelection.type === 'smart') {
      const k = navSelection.key;
      if (k === 'trash') {
        base = allTaskEvents.filter((e) => e.isInTrash);
      } else if (k === 'wontdo') {
        base = allTaskEvents.filter((e) => !e.isInTrash && e.isWontDo);
      } else if (k === 'completed') {
        base = allTaskEvents.filter((e) => !e.isInTrash && e.isCompleted);
      } else {
        const active = allTaskEvents.filter((e) => !e.isInTrash && !e.isCompleted && !e.isWontDo);
        if (k === 'inbox') {
          base = active.filter((e) => !e.startDate);
        } else if (k === 'today') {
          const todayMatchIds = new Set(getEventsForDate(active, todayStr).map((e) => e.id));
          base = active.filter(
            (e) => (e.startDate && e.startDate <= todayStr) || todayMatchIds.has(e.id)
          );
        } else if (k === 'tomorrow') {
          const tomIds = new Set(getEventsForDate(active, tomorrowStr).map((e) => e.id));
          base = active.filter((e) => e.startDate === tomorrowStr || tomIds.has(e.id));
        } else if (k === 'next7') {
          base = active.filter(
            (e) => e.startDate && e.startDate >= todayStr && e.startDate <= next7DateStr
          );
        } else if (k === 'overdue') {
          base = active.filter((e) => e.startDate && e.startDate < todayStr);
        } else {
          base = active;
        }
      }
    } else if (navSelection.type === 'category') {
      base = allTaskEvents.filter(
        (e) =>
          !e.isInTrash &&
          !e.isCompleted &&
          !e.isWontDo &&
          e.categoryId === navSelection.categoryId
      );
    } else if (navSelection.type === 'tag') {
      base = allTaskEvents.filter(
        (e) =>
          !e.isInTrash &&
          !e.isCompleted &&
          !e.isWontDo &&
          (e.tags || []).includes(navSelection.tag)
      );
    } else if (navSelection.type === 'filter') {
      const rule = ttState.filters.find((f) => f.id === navSelection.filterId);
      base = rule
        ? allTaskEvents.filter((e) =>
            matchesSmartFilter(e, rule, todayStr, tomorrowStr, next7DateStr)
          )
        : [];
    }

    const q = normalizeSearchText(searchQuery);
    if (q) {
      base = base.filter((e) => {
        const cat = categoryMap.get(e.categoryId);
        const catName = cat ? getCategoryDisplayName(cat, settings.language) : '';
        const text = normalizeSearchText(
          `${e.title} ${e.description || ''} ${catName} ${(e.tags || []).join(' ')} ${(
            e.subtasks ||
            e.checklist ||
            []
          )
            .map((c) => c.text)
            .join(' ')}`
        );
        return text.includes(q);
      });
    }

    const focusCtx = buildFocusProfileContext(
      allTaskEvents,
      todayStr,
      focusPreference,
      new Date(nowMinuteTick)
    );

    return sortAgendaTasks(base, sortMode, focusCtx, isArchivedView).map((r) => r.event);
  }, [
    allTaskEvents,
    navSelection,
    todayStr,
    tomorrowStr,
    next7DateStr,
    ttState.filters,
    searchQuery,
    categoryMap,
    settings.language,
    focusPreference,
    nowMinuteTick,
    sortMode,
    isArchivedView,
  ]);

  // Split active tasks into Overdue + Pending, plus Completed items matching current context (collapsed by default)
  const { overdueTasks, pendingTasks, completedInViewTasks } = useMemo(() => {
    if (isArchivedView) {
      return {
        overdueTasks: [] as CalendarEvent[],
        pendingTasks: filteredTasks,
        completedInViewTasks: [] as CalendarEvent[],
      };
    }

    const overdue: CalendarEvent[] = [];
    const pending: CalendarEvent[] = [];
    for (const evt of filteredTasks) {
      if (evt.startDate && evt.startDate < todayStr) {
        overdue.push(evt);
      } else {
        pending.push(evt);
      }
    }

    const q = normalizeSearchText(searchQuery);
    const donePool = allTaskEvents.filter((e) => {
      if (e.isInTrash || e.isWontDo || !e.isCompleted) return false;
      if (q) {
        const cat = categoryMap.get(e.categoryId);
        const catName = cat ? getCategoryDisplayName(cat, settings.language) : '';
        const text = normalizeSearchText(
          `${e.title} ${e.description || ''} ${catName} ${(e.tags || []).join(' ')}`
        );
        if (!text.includes(q)) return false;
      }
      if (navSelection.type === 'smart') {
        const k = navSelection.key;
        const doneDate = e.completedAt ? toDateString(new Date(e.completedAt)) : '';
        if (k === 'today') return e.startDate === todayStr || doneDate === todayStr;
        if (k === 'tomorrow') return e.startDate === tomorrowStr;
        if (k === 'inbox') return !e.startDate;
        if (k === 'next7') return Boolean(e.startDate && e.startDate >= todayStr && e.startDate <= next7DateStr);
        if (k === 'overdue') return false;
        return true;
      }
      if (navSelection.type === 'category') return e.categoryId === navSelection.categoryId;
      if (navSelection.type === 'tag') return (e.tags || []).includes(navSelection.tag);
      return false;
    });

    donePool.sort((a, b) => (b.completedAt || b.updatedAt || 0) - (a.completedAt || a.updatedAt || 0));

    return {
      overdueTasks: overdue,
      pendingTasks: pending,
      completedInViewTasks: donePool.slice(0, 40),
    };
  }, [
    isArchivedView,
    filteredTasks,
    todayStr,
    tomorrowStr,
    next7DateStr,
    allTaskEvents,
    searchQuery,
    categoryMap,
    settings.language,
    navSelection,
  ]);

  const todayHabits = useMemo(
    () => ttState.habits.filter((h) => !h.archived && isHabitScheduledOnDate(h, todayStr)),
    [ttState.habits, todayStr]
  );

  // ============================================================================
  // Task Mutations (with 3-Second Deep-Clone Snapshot Undo)
  // ============================================================================

  const handleToggleComplete = (evt: CalendarEvent) => {
    if (!eventsMutator) return;
    triggerHaptic('success', hapticsEnabled);
    const snapshotBefore = events;
    const { completedSnapshot, updatedEvent } = advanceRecurringTaskOnComplete(evt, todayStr);
    eventsMutator((prev) => {
      const mapped = prev.map((e) => (e.id === evt.id ? updatedEvent : e));
      return completedSnapshot ? [completedSnapshot, ...mapped] : mapped;
    });
    if (!evt.isCompleted) {
      pushSnapshotUndo(
        isZh ? `已完成「${evt.title}」` : `Completed "${evt.title}"`,
        snapshotBefore
      );
    }
  };

  const handleSaveInspected = (updated: CalendarEvent) => {
    if (!eventsMutator) return;
    eventsMutator((prev) => prev.map((e) => (e.id === updated.id ? updated : e)));
  };

  const handleMoveToTrash = (id: string) => {
    if (!eventsMutator) return;
    triggerHaptic('warning', hapticsEnabled);
    const snapshotBefore = events;
    const target = events.find((e) => e.id === id);
    eventsMutator((prev) =>
      prev.map((e) =>
        e.id === id ? { ...e, isInTrash: true, trashedAt: Date.now(), updatedAt: Date.now() } : e
      )
    );
    if (target) {
      pushSnapshotUndo(
        isZh ? `已移入垃圾桶「${target.title}」` : `Moved "${target.title}" to Trash`,
        snapshotBefore
      );
    }
  };

  const handleRestoreFromTrash = (id: string) => {
    if (!eventsMutator) return;
    eventsMutator((prev) =>
      prev.map((e) =>
        e.id === id
          ? { ...e, isInTrash: false, isDeleted: false, trashedAt: undefined, updatedAt: Date.now() }
          : e
      )
    );
  };

  const handlePermanentDelete = (id: string) => {
    if (!eventsMutator) return;
    const snapshotBefore = events;
    const target = events.find((e) => e.id === id);
    eventsMutator((prev) => prev.filter((e) => e.id !== id));
    if (target) {
      pushSnapshotUndo(
        isZh ? `已彻底删除「${target.title}」` : `Deleted "${target.title}"`,
        snapshotBefore
      );
    }
  };

  const handleEmptyTrash = () => {
    if (!eventsMutator) return;
    triggerHaptic('warning', hapticsEnabled);
    const snapshotBefore = events;
    eventsMutator((prev) => prev.filter((e) => !e.isInTrash));
    pushSnapshotUndo(isZh ? '已清空垃圾桶' : 'Emptied Trash', snapshotBefore);
  };

  const handleToggleWontDo = (evt: CalendarEvent) => {
    if (!eventsMutator) return;
    const nextWontDo = !evt.isWontDo;
    eventsMutator((prev) =>
      prev.map((e) =>
        e.id === evt.id
          ? {
              ...e,
              isWontDo: nextWontDo,
              wontDoAt: nextWontDo ? Date.now() : undefined,
              isCompleted: false,
              completedAt: undefined,
              updatedAt: Date.now(),
            }
          : e
      )
    );
  };

  const handleDuplicateTask = (evt: CalendarEvent) => {
    if (!eventsMutator) return;
    const now = Date.now();
    const copy: CalendarEvent = {
      ...evt,
      id: `evt_copy_${now}_${Math.random().toString(36).slice(2, 6)}`,
      title: `${evt.title} (${isZh ? '副本' : 'Copy'})`,
      isCompleted: false,
      completedAt: undefined,
      isWontDo: false,
      isInTrash: false,
      createdAt: now,
      updatedAt: now,
    };
    eventsMutator((prev) => [copy, ...prev]);
  };

  const handleSaveAsTemplate = (evt: CalendarEvent) => {
    const subs = evt.subtasks || evt.checklist || [];
    const tpl: TaskTemplate = {
      id: `tpl_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      name: evt.title.slice(0, 28),
      title: evt.title,
      description: evt.description,
      categoryId: evt.categoryId,
      priority: evt.priority,
      tags: evt.tags,
      estimatedPomodoros: evt.estimatedPomodoros,
      estimatedMinutes: evt.estimatedMinutes,
      checklist: subs.map((c) => c.text),
      kind: evt.kind || 'task',
      createdAt: Date.now(),
    };
    updateTickTick((prev) => ({
      ...prev,
      templates: [tpl, ...prev.templates],
    }));
  };

  const handleCreateTask = (rawText: string, overrides: Partial<CalendarEvent> = {}) => {
    if (!eventsMutator || !rawText.trim()) return;
    triggerHaptic('selection', hapticsEnabled);
    const parsed = parseNaturalTaskInput(rawText, todayStr);
    const now = Date.now();

    let defaultDate = parsed.startDate;
    if (!defaultDate && navSelection.type === 'smart') {
      if (navSelection.key === 'today') defaultDate = todayStr;
      else if (navSelection.key === 'tomorrow') defaultDate = tomorrowStr;
    }

    const defaultCategoryId =
      navSelection.type === 'category'
        ? navSelection.categoryId
        : categories[0]?.id || 'cat-personal';

    const mergedTags = Array.from(
      new Set([
        ...parsed.tags,
        ...(navSelection.type === 'tag' ? [navSelection.tag] : []),
        ...(overrides.tags || []),
      ])
    );

    const effectiveDate = overrides.startDate !== undefined ? overrides.startDate : defaultDate;
    const effectiveKind =
      overrides.kind || (parsed.tokens.some((tk) => tk.type === 'kind') ? parsed.kind : quickKind);

    const newEvent: CalendarEvent = {
      id: `evt_${now}_${Math.random().toString(36).slice(2, 7)}`,
      recordType: 'task',
      title: parsed.title,
      categoryId: overrides.categoryId || defaultCategoryId,
      startDate: effectiveDate,
      endDate: overrides.endDate !== undefined ? overrides.endDate : effectiveDate,
      startTime: overrides.startTime ?? parsed.startTime,
      isAllDay: overrides.isAllDay ?? (parsed.startTime ? false : true),
      recurrence: overrides.recurrence ?? parsed.recurrence,
      customRepeatRule: overrides.customRepeatRule ?? parsed.customRepeatRule,
      reminder: overrides.reminder ?? parsed.reminder,
      multipleReminders: parsed.reminder !== 'none' ? [parsed.reminder] : undefined,
      priority: overrides.priority ?? parsed.priority,
      tags: mergedTags.length > 0 ? mergedTags : undefined,
      estimatedMinutes: overrides.estimatedMinutes ?? parsed.estimatedMinutes,
      estimatedPomodoros: overrides.estimatedPomodoros ?? parsed.estimatedPomodoros ?? 1,
      kind: effectiveKind,
      sectionId: overrides.sectionId,
      checklist: overrides.checklist,
      subtasks: overrides.subtasks ?? overrides.checklist,
      description: overrides.description,
      isCompleted: false,
      createdAt: now,
      updatedAt: now,
    };

    eventsMutator((prev) => [newEvent, ...prev]);
  };

  const handleApplyTemplate = (tpl: TaskTemplate) => {
    if (!eventsMutator) return;
    triggerHaptic('selection', hapticsEnabled);
    const now = Date.now();
    const targetDate =
      navSelection.type === 'smart' && navSelection.key === 'tomorrow'
        ? tomorrowStr
        : navSelection.type === 'smart' && navSelection.key === 'inbox'
        ? ''
        : todayStr;

    const subs = (tpl.checklist || []).map((txt, idx) => ({
      id: `sub_${now}_${idx}`,
      text: txt,
      completed: false,
    }));

    const newEvent: CalendarEvent = {
      id: `evt_tpl_${now}_${Math.random().toString(36).slice(2, 6)}`,
      recordType: 'task',
      title: tpl.title,
      description: tpl.description,
      categoryId: tpl.categoryId || categories[0]?.id || 'cat-personal',
      startDate: targetDate,
      endDate: targetDate,
      isAllDay: true,
      recurrence: 'none',
      reminder: 'none',
      priority: tpl.priority || 'medium',
      tags: tpl.tags,
      estimatedPomodoros: tpl.estimatedPomodoros || 1,
      estimatedMinutes: tpl.estimatedMinutes,
      kind: tpl.kind || 'task',
      checklist: subs,
      subtasks: subs,
      isCompleted: false,
      createdAt: now,
      updatedAt: now,
    };
    eventsMutator((prev) => [newEvent, ...prev]);
    setShowTemplatesDrawer(false);
    setInspectedEventId(newEvent.id);
  };

  // Safe Folder & List Deletion (orphan transfer to Inbox / ungrouped)
  const handleDeleteFolder = (folderId: string) => {
    triggerHaptic('warning', hapticsEnabled);
    updateTickTick((prev) => deleteFolderSafely(prev, folderId));
    if (eventsMutator) {
      eventsMutator((prev) =>
        prev.map((e) =>
          (e as CalendarEvent & { folderId?: string }).folderId === folderId
            ? { ...e, folderId: undefined, updatedAt: Date.now() }
            : e
        )
      );
    }
  };

  const handleDeleteCustomList = (catId: string) => {
    if (!onUpdateCategories || DEFAULT_PROTECTED_CAT_IDS.has(catId)) return;
    triggerHaptic('warning', hapticsEnabled);
    const fallbackCatId =
      categories.find((c) => c.id !== catId && c.id === 'cat-personal')?.id ||
      categories.find((c) => c.id !== catId)?.id ||
      'cat-personal';

    if (eventsMutator) {
      eventsMutator((prev) =>
        prev.map((e) =>
          e.categoryId === catId ? { ...e, categoryId: fallbackCatId, updatedAt: Date.now() } : e
        )
      );
    }
    updateTickTick((prev) => ({
      ...prev,
      folders: prev.folders.map((f) => ({
        ...f,
        categoryIds: f.categoryIds.filter((id) => id !== catId),
      })),
    }));
    onUpdateCategories(categories.filter((c) => c.id !== catId));
    if (navSelection.type === 'category' && navSelection.categoryId === catId) {
      setNavSelection({ type: 'smart', key: 'today' });
    }
  };

  // Batch Bar Handlers
  const handleToggleSelectId = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const handleBatchPatch = (patch: Partial<CalendarEvent>) => {
    if (!eventsMutator || selectedIds.size === 0) return;
    const now = Date.now();
    eventsMutator((prev) =>
      prev.map((e) => (selectedIds.has(e.id) ? { ...e, ...patch, updatedAt: now } : e))
    );
    setSelectedIds(new Set());
  };

  // Habit Handlers
  const handleUpsertHabit = (habit: HabitItem) => {
    updateTickTick((prev) => {
      const exists = prev.habits.some((h) => h.id === habit.id);
      return {
        ...prev,
        habits: exists
          ? prev.habits.map((h) => (h.id === habit.id ? habit : h))
          : [...prev.habits, habit],
      };
    });
  };

  const handleDeleteHabit = (habitId: string) => {
    updateTickTick((prev) => ({
      ...prev,
      habits: prev.habits.filter((h) => h.id !== habitId),
      habitLogs: prev.habitLogs.filter((l) => l.habitId !== habitId),
    }));
  };

  const handleLogHabit = (entry: HabitLogEntry) => {
    updateTickTick((prev) => {
      const idx = prev.habitLogs.findIndex(
        (l) => l.habitId === entry.habitId && l.date === entry.date
      );
      const nextLogs = [...prev.habitLogs];
      if (idx >= 0) nextLogs[idx] = entry;
      else nextLogs.push(entry);
      return { ...prev, habitLogs: nextLogs };
    });
  };

  // Title for Current Nav Selection
  const currentNavTitle = useMemo(() => {
    if (navSelection.type === 'smart') {
      const map: Record<string, string> = {
        inbox: tt.inbox,
        today: tt.today,
        tomorrow: tt.tomorrow,
        next7: tt.next7,
        all: tt.allTasks,
        overdue: tt.overdue,
        completed: tt.completed,
        wontdo: tt.wontDo,
        trash: tt.trash,
      };
      return map[navSelection.key] || tt.today;
    }
    if (navSelection.type === 'category') {
      const cat = categoryMap.get(navSelection.categoryId);
      return cat ? getCategoryDisplayName(cat, settings.language) : tt.allTasks;
    }
    if (navSelection.type === 'tag') return `#${navSelection.tag}`;
    const flt = ttState.filters.find((f) => f.id === navSelection.filterId);
    return flt?.name || tt.customFilters;
  }, [navSelection, tt, categoryMap, settings.language, ttState.filters]);

  // Helper to insert NLP token cleanly without losing input focus on Android/iOS
  const insertQuickToken = (token: string) => {
    triggerHaptic('selection', hapticsEnabled);
    setQuickInput((prev) => {
      const trimmed = prev.trimEnd();
      if (!trimmed) return `${token} `;
      return `${trimmed} ${token} `;
    });
    quickAddRef.current?.focus();
  };

  // ============================================================================
  // Apple iOS Inset Row Renderer (Hairline dividers, Spring checkbox, Single metadata line)
  // ============================================================================
  const renderInsetTaskItem = (evt: CalendarEvent, isFirst: boolean, compact = false) => {
    const cat = categoryMap.get(evt.categoryId);
    const catColor = cat?.color || '#F57C00';
    const catName = cat ? getCategoryDisplayName(cat, settings.language) : '';
    const isOverdue = Boolean(
      !evt.isCompleted && !evt.isWontDo && evt.startDate && evt.startDate < todayStr
    );
    const subs = evt.subtasks || evt.checklist || [];
    const checklistTotal = subs.length;
    const checklistDone = subs.filter((c) => c.completed).length;
    const isSubExpanded = expandedSubtaskIds.has(evt.id);
    const isSelected = selectedIds.has(evt.id);

    const priorityRing =
      evt.priority === 'high'
        ? 'border-rose-500 text-rose-500'
        : evt.priority === 'medium'
        ? 'border-amber-500 text-amber-500'
        : evt.priority === 'low'
        ? 'border-blue-500 text-blue-500'
        : 'border-neutral-300 dark:border-neutral-600 text-neutral-400';

    const metaParts: string[] = [];
    if (evt.kind === 'note') metaParts.push(tt.taskKindNote);
    if (catName) metaParts.push(catName);
    if (evt.startDate) {
      metaParts.push(
        evt.startDate === todayStr
          ? tt.today
          : evt.startDate === tomorrowStr
          ? tt.tomorrow
          : evt.startDate
      );
    }
    if (evt.startTime && !evt.isAllDay) metaParts.push(evt.startTime);
    if (evt.estimatedMinutes) metaParts.push(`${evt.estimatedMinutes}m`);
    if (evt.recurrence && evt.recurrence !== 'none') {
      metaParts.push(
        evt.customRepeatRule?.repeatBy === 'completion'
          ? tt.repeatByCompletion
          : isZh
          ? '重复'
          : 'Repeat'
      );
    }
    if ((evt.tags || []).length > 0) {
      metaParts.push((evt.tags || []).map((tg) => `#${tg}`).join(' '));
    }

    return (
      <div
        key={evt.id}
        className={`relative transition-colors ${
          isSelected ? 'bg-orange-500/[0.06]' : 'hover:bg-neutral-50/70 dark:hover:bg-white/[0.02]'
        }`}
      >
        {!isFirst && (
          <div className="ml-11 mr-3 border-t border-neutral-200/70 dark:border-white/[0.08]" />
        )}
        <div className={`flex items-start gap-2.5 ${compact ? 'px-2.5 py-2.5' : 'px-3.5 py-3'}`}>
          {batchMode && (
            <button
              type="button"
              onClick={() => handleToggleSelectId(evt.id)}
              className="mt-0.5 text-orange-500 cursor-pointer shrink-0"
              aria-label="Select item"
            >
              {isSelected ? (
                <CheckSquare className="w-4 h-4" />
              ) : (
                <Circle className="w-4 h-4 text-neutral-400" />
              )}
            </button>
          )}

          {/* Circular Priority Checkbox with Apple Spring Curve */}
          {!evt.isInTrash && !evt.isWontDo && (
            <button
              type="button"
              onClick={() => handleToggleComplete(evt)}
              aria-label={isZh ? '完成任务' : 'Toggle complete'}
              className={`mt-0.5 w-5 h-5 rounded-full border-2 flex items-center justify-center shrink-0 cursor-pointer transition-all duration-200 ease-[cubic-bezier(0.32,0.72,0,1)] active:scale-90 ${
                evt.isCompleted
                  ? 'bg-emerald-500 border-emerald-500 text-white scale-100'
                  : `${priorityRing} hover:bg-orange-500/10`
              }`}
            >
              {evt.isCompleted && <Check className="w-3 h-3 stroke-[2.5]" />}
            </button>
          )}
          {evt.isWontDo && <Ban className="w-4 h-4 text-neutral-400 mt-1 shrink-0" />}

          {/* Main Task Text */}
          <div className="flex-1 min-w-0">
            <div className="flex items-center gap-1.5">
              {evt.isPinned && <Pin className="w-3.5 h-3.5 text-amber-500 shrink-0" />}
              {evt.kind === 'note' && <FileText className="w-3.5 h-3.5 text-purple-500 shrink-0" />}
              <button
                type="button"
                onClick={() => setInspectedEventId(evt.id)}
                className={`text-left text-sm font-semibold leading-snug truncate cursor-pointer flex-1 ${
                  evt.isCompleted || evt.isWontDo
                    ? 'line-through text-neutral-400 dark:text-neutral-500'
                    : 'text-neutral-900 dark:text-neutral-100'
                }`}
              >
                {evt.title}
              </button>
            </div>

            {(metaParts.length > 0 || checklistTotal > 0) && (
              <div className="mt-1 flex items-center gap-2 flex-wrap text-xs text-neutral-500 dark:text-neutral-400 tabular-nums">
                <span className="inline-flex items-center gap-1.5 truncate max-w-full">
                  <span
                    className="w-2 h-2 rounded-full shrink-0"
                    style={{ backgroundColor: catColor }}
                  />
                  <span className={isOverdue ? 'text-rose-600 dark:text-rose-400 font-semibold' : ''}>
                    {metaParts.join(' · ')}
                  </span>
                </span>
                {checklistTotal > 0 && (
                  <button
                    type="button"
                    onClick={() =>
                      setExpandedSubtaskIds((prev) => {
                        const next = new Set(prev);
                        if (next.has(evt.id)) next.delete(evt.id);
                        else next.add(evt.id);
                        return next;
                      })
                    }
                    className="inline-flex items-center gap-0.5 text-xs font-semibold text-neutral-600 dark:text-neutral-300 hover:text-orange-500 cursor-pointer"
                  >
                    {isSubExpanded ? (
                      <ChevronDown className="w-3 h-3" />
                    ) : (
                      <ChevronRight className="w-3 h-3" />
                    )}
                    <span>
                      {checklistDone}/{checklistTotal}
                    </span>
                  </button>
                )}
              </div>
            )}

            {/* Inline Expandable Subtasks */}
            {isSubExpanded && subs.length > 0 && (
              <div className="mt-2 pt-2 border-t border-neutral-200/60 dark:border-white/[0.08] space-y-1">
                {subs.map((sub) => (
                  <button
                    key={sub.id}
                    type="button"
                    onClick={() => {
                      if (!eventsMutator) return;
                      eventsMutator((prev) =>
                        prev.map((e) => {
                          if (e.id !== evt.id) return e;
                          const nextSubs = (e.subtasks || e.checklist || []).map((c) =>
                            c.id === sub.id ? { ...c, completed: !c.completed } : c
                          );
                          return {
                            ...e,
                            checklist: nextSubs,
                            subtasks: nextSubs,
                            updatedAt: Date.now(),
                          };
                        })
                      );
                    }}
                    className="w-full flex items-center gap-2 text-left text-xs py-0.5 cursor-pointer"
                  >
                    {sub.completed ? (
                      <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
                    ) : (
                      <Circle className="w-3.5 h-3.5 text-neutral-400 shrink-0" />
                    )}
                    <span
                      className={
                        sub.completed
                          ? 'line-through text-neutral-400'
                          : 'text-neutral-700 dark:text-neutral-300'
                      }
                    >
                      {sub.text}
                    </span>
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* Right Quick Actions */}
          <div className="flex items-center gap-0.5 shrink-0">
            {isTrashTab ? (
              <>
                <button
                  type="button"
                  onClick={() => handleRestoreFromTrash(evt.id)}
                  title={tt.restoreTask}
                  className="p-1.5 rounded-lg text-emerald-600 hover:bg-emerald-500/10 cursor-pointer"
                >
                  <RotateCcw className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={() => handlePermanentDelete(evt.id)}
                  title={isZh ? '彻底删除' : 'Delete Forever'}
                  className="p-1.5 rounded-lg text-rose-600 hover:bg-rose-500/10 cursor-pointer"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </>
            ) : isWontDoTab ? (
              <>
                <button
                  type="button"
                  onClick={() => handleToggleWontDo(evt)}
                  title={tt.reopenTask}
                  className="p-1.5 rounded-lg text-emerald-600 hover:bg-emerald-500/10 cursor-pointer"
                >
                  <RotateCcw className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={() => handleMoveToTrash(evt.id)}
                  title={isZh ? '移至垃圾桶' : 'Move to Trash'}
                  className="p-1.5 rounded-lg text-neutral-400 hover:text-rose-500 cursor-pointer"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </>
            ) : (
              <>
                {!evt.isCompleted && (
                  <button
                    type="button"
                    onClick={() => {
                      setMiniFocusTaskId(evt.id);
                      setShowMiniFocusSheet(true);
                    }}
                    title={isZh ? '番茄专注' : 'Focus'}
                    className="p-1.5 rounded-lg text-neutral-400 hover:text-rose-500 hover:bg-rose-500/10 cursor-pointer"
                  >
                    <Timer className="w-4 h-4" />
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => onSelectEvent(evt)}
                  title={isZh ? '日历详情' : 'Calendar Detail'}
                  className="p-1.5 rounded-lg text-neutral-400 hover:text-orange-500 hover:bg-orange-500/10 cursor-pointer hidden sm:inline-flex"
                >
                  <Calendar className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={() => handleMoveToTrash(evt.id)}
                  title={isZh ? '移至垃圾桶' : 'Trash'}
                  className="p-1.5 rounded-lg text-neutral-400 hover:text-rose-500 hover:bg-rose-500/10 cursor-pointer"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </>
            )}
          </div>
        </div>
      </div>
    );
  };

  // ============================================================================
  // Sidebar Content (Shared between Desktop Rail & Left Slide-Over Drawer)
  // ============================================================================
  const sidebarContent = (
    <div className="space-y-5 text-xs pb-24">
      {/* Smart Lists */}
      <div className="space-y-1">
        <div className="px-2.5 text-[11px] font-bold uppercase tracking-wider text-neutral-400">
          {tt.smartLists}
        </div>
        {(
          [
            {
              key: 'inbox',
              label: tt.inbox,
              count: smartCounts.inbox,
              icon: Inbox,
              color: 'text-blue-500',
            },
            {
              key: 'today',
              label: tt.today,
              count: smartCounts.today,
              icon: Sun,
              color: 'text-orange-500',
            },
            {
              key: 'tomorrow',
              label: tt.tomorrow,
              count: smartCounts.tomorrow,
              icon: Calendar,
              color: 'text-indigo-500',
            },
            {
              key: 'next7',
              label: tt.next7,
              count: smartCounts.next7,
              icon: CalendarDays,
              color: 'text-emerald-500',
            },
            {
              key: 'all',
              label: tt.allTasks,
              count: smartCounts.all,
              icon: CheckSquare,
              color: 'text-neutral-500',
            },
            {
              key: 'overdue',
              label: tt.overdue,
              count: smartCounts.overdue,
              icon: AlertCircle,
              color: 'text-rose-500',
            },
          ] as const
        ).map((item) => {
          const Icon = item.icon;
          const active =
            workspaceMode === 'tasks' &&
            navSelection.type === 'smart' &&
            navSelection.key === item.key;
          return (
            <button
              key={item.key}
              type="button"
              onClick={() => {
                setWorkspaceMode('tasks');
                setNavSelection({ type: 'smart', key: item.key });
                setIsMobileSidebarOpen(false);
              }}
              className={`w-full min-h-[40px] px-2.5 py-2 rounded-xl flex items-center justify-between gap-2 font-semibold transition-colors cursor-pointer ${
                active
                  ? 'bg-orange-500/12 text-orange-600 dark:text-orange-300'
                  : 'text-neutral-700 dark:text-neutral-200 hover:bg-neutral-100 dark:hover:bg-white/5'
              }`}
            >
              <span className="flex items-center gap-2 truncate">
                <Icon className={`w-4 h-4 shrink-0 ${item.color}`} />
                <span className="truncate">{item.label}</span>
              </span>
              {item.count > 0 && (
                <span className="text-[11px] font-bold text-neutral-400 tabular-nums">
                  {item.count}
                </span>
              )}
            </button>
          );
        })}
      </div>

      {/* Custom Smart Filters */}
      <div className="space-y-1">
        <div className="px-2.5 flex items-center justify-between">
          <span className="text-[11px] font-bold uppercase tracking-wider text-neutral-400">
            {tt.customFilters}
          </span>
          <button
            type="button"
            onClick={() => setIsFilterModalOpen(true)}
            title={tt.newFilter}
            className="p-1.5 rounded-lg text-neutral-400 hover:text-orange-500 hover:bg-neutral-100 dark:hover:bg-white/10 cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
          </button>
        </div>
        {ttState.filters.map((flt) => {
          const active =
            workspaceMode === 'tasks' &&
            navSelection.type === 'filter' &&
            navSelection.filterId === flt.id;
          const cnt = allTaskEvents.filter((e) =>
            matchesSmartFilter(e, flt, todayStr, tomorrowStr, next7DateStr)
          ).length;

          return (
            <div key={flt.id} className="group flex items-center gap-1">
              <button
                type="button"
                onClick={() => {
                  setWorkspaceMode('tasks');
                  setNavSelection({ type: 'filter', filterId: flt.id });
                  setIsMobileSidebarOpen(false);
                }}
                className={`flex-1 min-h-[38px] px-2.5 py-1.5 rounded-xl flex items-center justify-between gap-2 font-semibold transition-colors cursor-pointer min-w-0 ${
                  active
                    ? 'bg-orange-500/12 text-orange-600 dark:text-orange-300'
                    : 'text-neutral-700 dark:text-neutral-200 hover:bg-neutral-100 dark:hover:bg-white/5'
                }`}
              >
                <span className="flex items-center gap-2 truncate">
                  <Filter className="w-3.5 h-3.5 shrink-0" style={{ color: flt.color }} />
                  <span className="truncate">{flt.name}</span>
                </span>
                <span className="text-[11px] font-bold text-neutral-400 tabular-nums">{cnt}</span>
              </button>
              <button
                type="button"
                onClick={() =>
                  updateTickTick((prev) => ({
                    ...prev,
                    filters: prev.filters.filter((x) => x.id !== flt.id),
                  }))
                }
                aria-label="Delete filter"
                className="p-1.5 text-neutral-400 hover:text-rose-500 opacity-80 sm:opacity-0 sm:group-hover:opacity-100 cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          );
        })}
      </div>

      {/* Folders & Lists */}
      <div className="space-y-1.5">
        <div className="px-2.5 flex items-center justify-between">
          <span className="text-[11px] font-bold uppercase tracking-wider text-neutral-400">
            {tt.foldersAndLists}
          </span>
          <div className="flex items-center gap-0.5">
            {onUpdateCategories && (
              <button
                type="button"
                onClick={() => setIsListModalOpen('list')}
                title={tt.newList}
                className="p-1.5 rounded-lg text-neutral-400 hover:text-orange-500 hover:bg-neutral-100 dark:hover:bg-white/10 cursor-pointer"
              >
                <ListPlus className="w-3.5 h-3.5" />
              </button>
            )}
            <button
              type="button"
              onClick={() => setIsListModalOpen('folder')}
              title={tt.newFolder}
              className="p-1.5 rounded-lg text-neutral-400 hover:text-orange-500 hover:bg-neutral-100 dark:hover:bg-white/10 cursor-pointer"
            >
              <FolderPlus className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>

        {/* Folders */}
        {ttState.folders.map((folder) => {
          const folderCats = categories.filter((c) => folder.categoryIds.includes(c.id));
          return (
            <div key={folder.id} className="space-y-0.5">
              <div className="group flex items-center gap-1">
                <button
                  type="button"
                  onClick={() =>
                    updateTickTick((prev) => ({
                      ...prev,
                      folders: prev.folders.map((f) =>
                        f.id === folder.id ? { ...f, collapsed: !f.collapsed } : f
                      ),
                    }))
                  }
                  className="flex-1 min-h-[38px] px-2.5 py-1.5 rounded-xl flex items-center justify-between text-neutral-600 dark:text-neutral-300 hover:bg-neutral-100 dark:hover:bg-white/5 font-bold cursor-pointer min-w-0"
                >
                  <span className="flex items-center gap-1.5 truncate">
                    {folder.collapsed ? (
                      <ChevronRight className="w-3.5 h-3.5 text-neutral-400 shrink-0" />
                    ) : (
                      <ChevronDown className="w-3.5 h-3.5 text-neutral-400 shrink-0" />
                    )}
                    <Folder
                      className="w-3.5 h-3.5 shrink-0"
                      style={{ color: folder.color || '#F57C00' }}
                    />
                    <span className="truncate">{folder.name}</span>
                  </span>
                  <span className="text-[11px] text-neutral-400 tabular-nums">
                    {folderCats.length}
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => handleDeleteFolder(folder.id)}
                  title={isZh ? '删除文件夹（清单保留）' : 'Delete Folder (keep lists)'}
                  className="p-1.5 text-neutral-400 hover:text-rose-500 opacity-80 sm:opacity-0 sm:group-hover:opacity-100 cursor-pointer"
                >
                  <Trash2 className="w-3 h-3" />
                </button>
              </div>
              {!folder.collapsed && (
                <div className="pl-4 space-y-0.5">
                  {folderCats.map((cat) => {
                    const active =
                      workspaceMode === 'tasks' &&
                      navSelection.type === 'category' &&
                      navSelection.categoryId === cat.id;
                    const cnt = allTaskEvents.filter(
                      (e) =>
                        !e.isInTrash && !e.isCompleted && !e.isWontDo && e.categoryId === cat.id
                    ).length;
                    const isDeletable =
                      onUpdateCategories && !DEFAULT_PROTECTED_CAT_IDS.has(cat.id);
                    return (
                      <div key={cat.id} className="group flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => {
                            setWorkspaceMode('tasks');
                            setNavSelection({ type: 'category', categoryId: cat.id });
                            setIsMobileSidebarOpen(false);
                          }}
                          className={`flex-1 min-h-[38px] px-2.5 py-1.5 rounded-xl flex items-center justify-between font-medium transition-colors cursor-pointer min-w-0 ${
                            active
                              ? 'bg-orange-500/12 text-orange-600 dark:text-orange-300 font-semibold'
                              : 'text-neutral-700 dark:text-neutral-300 hover:bg-neutral-100 dark:hover:bg-white/5'
                          }`}
                        >
                          <span className="flex items-center gap-2 truncate">
                            <span
                              className="w-2.5 h-2.5 rounded-full shrink-0"
                              style={{ backgroundColor: cat.color }}
                            />
                            <span className="truncate">
                              {getCategoryDisplayName(cat, settings.language)}
                            </span>
                          </span>
                          {cnt > 0 && (
                            <span className="text-[11px] text-neutral-400 tabular-nums">{cnt}</span>
                          )}
                        </button>
                        {isDeletable && (
                          <button
                            type="button"
                            onClick={() => handleDeleteCustomList(cat.id)}
                            title={isZh ? '删除清单（任务移入收集箱）' : 'Delete list'}
                            className="p-1.5 text-neutral-400 hover:text-rose-500 opacity-80 sm:opacity-0 sm:group-hover:opacity-100 cursor-pointer"
                          >
                            <X className="w-3 h-3" />
                          </button>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          );
        })}

        {/* Ungrouped Lists */}
        {categories
          .filter((cat) => !ttState.folders.some((f) => f.categoryIds.includes(cat.id)))
          .map((cat) => {
            const active =
              workspaceMode === 'tasks' &&
              navSelection.type === 'category' &&
              navSelection.categoryId === cat.id;
            const cnt = allTaskEvents.filter(
              (e) => !e.isInTrash && !e.isCompleted && !e.isWontDo && e.categoryId === cat.id
            ).length;
            const isDeletable = onUpdateCategories && !DEFAULT_PROTECTED_CAT_IDS.has(cat.id);
            return (
              <div key={cat.id} className="group flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => {
                    setWorkspaceMode('tasks');
                    setNavSelection({ type: 'category', categoryId: cat.id });
                    setIsMobileSidebarOpen(false);
                  }}
                  className={`flex-1 min-h-[38px] px-2.5 py-1.5 rounded-xl flex items-center justify-between font-medium transition-colors cursor-pointer min-w-0 ${
                    active
                      ? 'bg-orange-500/12 text-orange-600 dark:text-orange-300 font-semibold'
                      : 'text-neutral-700 dark:text-neutral-300 hover:bg-neutral-100 dark:hover:bg-white/5'
                  }`}
                >
                  <span className="flex items-center gap-2 truncate">
                    <span
                      className="w-2.5 h-2.5 rounded-full shrink-0"
                      style={{ backgroundColor: cat.color }}
                    />
                    <span className="truncate">
                      {getCategoryDisplayName(cat, settings.language)}
                    </span>
                  </span>
                  {cnt > 0 && (
                    <span className="text-[11px] text-neutral-400 tabular-nums">{cnt}</span>
                  )}
                </button>
                {isDeletable && (
                  <button
                    type="button"
                    onClick={() => handleDeleteCustomList(cat.id)}
                    title={isZh ? '删除清单（任务移入收集箱）' : 'Delete list'}
                    className="p-1.5 text-neutral-400 hover:text-rose-500 opacity-80 sm:opacity-0 sm:group-hover:opacity-100 cursor-pointer"
                  >
                    <X className="w-3 h-3" />
                  </button>
                )}
              </div>
            );
          })}
      </div>

      {/* Tags Index */}
      {tagCounts.length > 0 && (
        <div className="space-y-1">
          <div className="px-2.5 text-[11px] font-bold uppercase tracking-wider text-neutral-400">
            {tt.tagsIndex}
          </div>
          <div className="flex flex-wrap gap-1.5 px-2">
            {tagCounts.map(([tg, cnt]) => {
              const active =
                workspaceMode === 'tasks' &&
                navSelection.type === 'tag' &&
                navSelection.tag === tg;
              return (
                <button
                  key={tg}
                  type="button"
                  onClick={() => {
                    setWorkspaceMode('tasks');
                    setNavSelection({ type: 'tag', tag: tg });
                    setIsMobileSidebarOpen(false);
                  }}
                  className={`px-2 py-1 rounded-lg border text-[11px] font-semibold flex items-center gap-1 cursor-pointer ${
                    active
                      ? 'bg-teal-500/15 border-teal-500/40 text-teal-700 dark:text-teal-300'
                      : 'border-neutral-200/80 dark:border-white/10 text-neutral-600 dark:text-neutral-300 hover:bg-neutral-100 dark:hover:bg-white/10'
                  }`}
                >
                  <Tag className="w-3 h-3 text-teal-500" />
                  <span>{tg}</span>
                  <span className="text-neutral-400 tabular-nums">{cnt}</span>
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* Archives: Completed, Won't Do, Trash */}
      <div className="space-y-1 pt-2 border-t border-neutral-200/70 dark:border-white/10">
        <div className="px-2.5 text-[11px] font-bold uppercase tracking-wider text-neutral-400">
          {tt.archives}
        </div>
        {(
          [
            {
              key: 'completed',
              label: tt.completed,
              count: smartCounts.completed,
              icon: CheckCircle2,
              color: 'text-emerald-500',
            },
            {
              key: 'wontdo',
              label: tt.wontDo,
              count: smartCounts.wontdo,
              icon: Ban,
              color: 'text-neutral-400',
            },
            {
              key: 'trash',
              label: tt.trash,
              count: smartCounts.trash,
              icon: Trash2,
              color: 'text-rose-500',
            },
          ] as const
        ).map((item) => {
          const Icon = item.icon;
          const active =
            workspaceMode === 'tasks' &&
            navSelection.type === 'smart' &&
            navSelection.key === item.key;
          return (
            <button
              key={item.key}
              type="button"
              onClick={() => {
                setWorkspaceMode('tasks');
                setNavSelection({ type: 'smart', key: item.key });
                setIsMobileSidebarOpen(false);
              }}
              className={`w-full min-h-[40px] px-2.5 py-2 rounded-xl flex items-center justify-between font-semibold transition-colors cursor-pointer ${
                active
                  ? 'bg-orange-500/12 text-orange-600 dark:text-orange-300'
                  : 'text-neutral-600 dark:text-neutral-300 hover:bg-neutral-100 dark:hover:bg-white/5'
              }`}
            >
              <span className="flex items-center gap-2">
                <Icon className={`w-3.5 h-3.5 ${item.color}`} />
                <span>{item.label}</span>
              </span>
              {item.count > 0 && (
                <span className="text-[11px] text-neutral-400 tabular-nums">{item.count}</span>
              )}
            </button>
          );
        })}
      </div>
    </div>
  );

  // Format live Pomodoro timer pill text
  const pomoMM = String(Math.floor(pomoSnap.remainingSeconds / 60)).padStart(2, '0');
  const pomoSS = String(pomoSnap.remainingSeconds % 60).padStart(2, '0');

  const showFloatingQuickAdd =
    workspaceMode === 'tasks' &&
    !isArchivedView &&
    (taskViewMode === 'list' || taskViewMode === 'timeline');

  return (
    <div
      dir={isRtl ? 'rtl' : 'ltr'}
      className="flex-1 overflow-y-auto px-3 sm:px-6 pt-[max(0.75rem,var(--safe-top,env(safe-area-inset-top)))] pb-[calc(112px+env(safe-area-inset-bottom))] max-w-6xl mx-auto w-full space-y-3 bg-[#F2F2F7] dark:bg-black"
    >
      {/* Apple HIG Zero-Squeeze Compact Header (directly on canvas, zero outer box) */}
      <header className="px-0.5 py-1 space-y-2.5">
        {/* Row 1: Left [≡ Drawer Trigger] + Title (Count) | Right Compact Live 🍅 Pill */}
        <div className="flex items-center justify-between gap-2 min-w-0">
          <div className="flex items-center gap-2 min-w-0">
            {workspaceMode === 'tasks' && (
              <button
                type="button"
                onClick={() => {
                  triggerHaptic('selection', hapticsEnabled);
                  setIsMobileSidebarOpen(true);
                }}
                aria-label={isZh ? '打开清单抽屉' : 'Open Lists Drawer'}
                className="md:hidden w-9 h-9 rounded-xl border border-neutral-200/80 dark:border-white/10 bg-neutral-50/80 dark:bg-white/5 flex items-center justify-center text-neutral-700 dark:text-neutral-200 active:scale-95 transition-transform cursor-pointer shrink-0"
              >
                <Menu className="w-4 h-4" />
              </button>
            )}
            <h1 className="text-base sm:text-lg font-extrabold text-neutral-900 dark:text-neutral-100 truncate">
              {workspaceMode === 'focus'
                ? tt.workspaceFocus
                : workspaceMode === 'tasks'
                ? currentNavTitle
                : workspaceMode === 'habits'
                ? tt.workspaceHabits
                : tt.workspaceStats}
            </h1>
            {workspaceMode === 'tasks' && (
              <span className="text-xs font-bold text-neutral-400 tabular-nums shrink-0">
                ({filteredTasks.length})
              </span>
            )}
          </div>

          {workspaceMode !== 'focus' && (
            <button
              type="button"
              onClick={() => {
                triggerHaptic('tab', hapticsEnabled);
                setShowMiniFocusSheet(true);
              }}
              aria-label={isZh ? '番茄专注时钟' : 'Mini Pomodoro Timer'}
              className={`inline-flex items-center gap-1.5 h-8 px-2.5 rounded-full border text-xs font-bold tabular-nums shrink-0 transition-all active:scale-95 cursor-pointer ${
                pomoSnap.isRunning
                  ? 'bg-rose-500/12 border-rose-500/40 text-rose-600 dark:text-rose-300'
                  : 'bg-neutral-100/80 dark:bg-white/[0.06] border-neutral-200/80 dark:border-white/10 text-neutral-700 dark:text-neutral-200 hover:border-orange-400/50'
              }`}
            >
              {pomoSnap.isRunning && (
                <span className="w-2 h-2 rounded-full bg-rose-500 animate-pulse shrink-0" />
              )}
              <span>🍅</span>
              {pomoSnap.isRunning ? (
                <span>
                  {pomoMM}:{pomoSS}
                </span>
              ) : (
                <span>
                  {pomoSnap.todayMinutes}m · {pomoSnap.todayCount}
                </span>
              )}
            </button>
          )}
        </div>

        {/* Row 2: Left iOS Segmented Control (专注 | 任务清单 | 习惯打卡 | 统计) | Right Equal-Height Icon Tools */}
        <div className="flex items-center justify-between gap-2">
          <div className="inline-flex rounded-xl bg-neutral-100/90 dark:bg-white/[0.06] border border-neutral-200/70 dark:border-white/10 p-0.5 flex-1 sm:flex-initial overflow-x-auto no-scrollbar">
            {(
              [
                { id: 'focus', label: tt.workspaceFocus },
                { id: 'tasks', label: tt.workspaceTasks },
                { id: 'habits', label: tt.workspaceHabits },
                { id: 'stats', label: tt.workspaceStats },
              ] as const
            ).map((tab) => {
              const active = workspaceMode === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => {
                    triggerHaptic('tab', hapticsEnabled);
                    setWorkspaceMode(tab.id);
                  }}
                  className={`flex-1 sm:flex-initial px-2.5 sm:px-3.5 py-1.5 rounded-[10px] text-xs font-bold transition-all cursor-pointer whitespace-nowrap ${
                    active
                      ? 'bg-white text-neutral-950 dark:bg-[#3A3A3C] dark:text-white shadow-[0_1px_4px_rgba(0,0,0,0.08),0_0_0_0.5px_rgba(0,0,0,0.04)] dark:shadow-[0_1px_4px_rgba(0,0,0,0.35),inset_0_1px_0_rgba(255,255,255,0.12)]'
                      : 'text-neutral-500 dark:text-neutral-400 hover:text-neutral-800 dark:hover:text-neutral-200'
                  }`}
                >
                  {tab.label}
                </button>
              );
            })}
          </div>

          {workspaceMode === 'tasks' && (
            <div className="flex items-center gap-1.5 shrink-0">
              {isTrashTab && smartCounts.trash > 0 && (
                <button
                  type="button"
                  onClick={handleEmptyTrash}
                  className="h-9 px-3 rounded-full bg-[#F2F2F7] dark:bg-[#2C2C2E] text-[#FF3B30] hover:opacity-85 text-xs font-bold cursor-pointer whitespace-nowrap"
                >
                  {tt.emptyTrash}
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  const next = !isSearchExpanded;
                  setIsSearchExpanded(next);
                  if (next) {
                    window.setTimeout(() => searchInputRef.current?.focus(), 40);
                  } else {
                    setSearchQuery('');
                  }
                }}
                aria-label={isZh ? '搜索任务' : 'Search tasks'}
                className={`w-9 h-9 rounded-full flex items-center justify-center transition-colors cursor-pointer ${
                  isSearchExpanded || searchQuery
                    ? 'bg-[var(--ios-accent)] text-white shadow-[0_2px_8px_var(--ios-accent-ring)]'
                    : 'bg-black/[0.05] dark:bg-white/[0.08] text-neutral-600 dark:text-neutral-300'
                }`}
              >
                <Search className="w-4 h-4 stroke-[1.75]" />
              </button>
              <button
                type="button"
                onClick={() => {
                  setBatchMode((b) => !b);
                  setSelectedIds(new Set());
                }}
                aria-label={isZh ? '批量选择' : 'Batch Select'}
                className={`w-9 h-9 rounded-full flex items-center justify-center transition-colors cursor-pointer ${
                  batchMode
                    ? 'bg-[var(--ios-accent)] text-white'
                    : 'bg-black/[0.05] dark:bg-white/[0.08] text-neutral-600 dark:text-neutral-300'
                }`}
              >
                <CheckSquare className="w-4 h-4 stroke-[1.75]" />
              </button>
            </div>
          )}
        </div>

        {/* Expandable Inline Single-Line Search Bar */}
        {workspaceMode === 'tasks' && isSearchExpanded && (
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-neutral-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              ref={searchInputRef}
              type="text"
              value={searchQuery}
              onFocus={() => setIsSearchFocused(true)}
              onBlur={() => window.setTimeout(() => setIsSearchFocused(false), 160)}
              onChange={(e) => setSearchQuery(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && searchQuery.trim()) {
                  addAgendaSearchHistory(searchQuery.trim());
                }
              }}
              placeholder={isZh ? '搜索任务、#标签、清单或笔记...' : 'Search tasks, #tags, lists...'}
              className="w-full rounded-xl border border-black/[0.06] dark:border-white/[0.08] bg-[#F2F2F7] dark:bg-[#2C2C2E] pl-8 pr-8 py-2 text-base sm:text-xs text-neutral-900 dark:text-neutral-100 focus:outline-none focus:ring-2 focus:ring-[var(--ios-accent)]"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                aria-label="Clear search"
                className="p-1 text-neutral-400 hover:text-neutral-700 absolute right-2 top-1/2 -translate-y-1/2 cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
            {isSearchFocused && agendaSearchHistory.length > 0 && !searchQuery && (
              <div className="absolute left-0 right-0 top-full mt-1 z-20">
                <SearchHistoryBar
                  history={agendaSearchHistory}
                  onSelectQuery={(q: string) => setSearchQuery(q)}
                  onRemoveQuery={removeAgendaSearchHistory}
                  onClearHistory={clearAgendaSearchHistory}
                  language={settings.language}
                />
              </div>
            )}
          </div>
        )}

        {/* Row 3 (Tasks Mode): 4-View Switcher + Smart Sort + Focus Strategy + Habit Strip Toggle */}
        {workspaceMode === 'tasks' && (
          <div className="space-y-2 pt-0.5">
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <div className="inline-flex rounded-xl border border-black/[0.06] dark:border-white/[0.08] bg-black/[0.04] dark:bg-white/[0.06] p-0.5">
                {(
                  [
                    { id: 'list', label: tt.viewList, icon: LayoutList },
                    { id: 'kanban', label: tt.viewKanban, icon: Columns3 },
                    { id: 'timeline', label: tt.viewTimeline, icon: GanttChart },
                    { id: 'matrix', label: tt.viewMatrix, icon: LayoutGrid },
                  ] as const
                ).map((v) => {
                  const Icon = v.icon;
                  const active = taskViewMode === v.id;
                  return (
                    <button
                      key={v.id}
                      type="button"
                      onClick={() => setTaskViewMode(v.id)}
                      className={`px-2 sm:px-2.5 py-1 rounded-lg text-[11px] sm:text-xs font-semibold flex items-center gap-1 transition-colors cursor-pointer whitespace-nowrap ${
                        active
                          ? 'bg-white text-neutral-950 dark:bg-[#3A3A3C] dark:text-white shadow-[0_1px_4px_rgba(0,0,0,0.08),0_0_0_0.5px_rgba(0,0,0,0.04)] dark:shadow-[0_1px_4px_rgba(0,0,0,0.35),inset_0_1px_0_rgba(255,255,255,0.12)]'
                          : 'text-neutral-500 dark:text-neutral-400 hover:text-neutral-800 dark:hover:text-neutral-200'
                      }`}
                    >
                      <Icon className="w-3.5 h-3.5 stroke-[1.75]" />
                      <span>{v.label}</span>
                    </button>
                  );
                })}
              </div>

              <div className="flex items-center gap-1.5">
                <div className="inline-flex items-center gap-1 rounded-xl border border-black/[0.06] dark:border-white/[0.08] bg-[#F2F2F7] dark:bg-[#2C2C2E] px-2 py-1 text-[11px] sm:text-xs">
                  <ArrowUpDown className="w-3 h-3 text-neutral-400 stroke-[1.75]" />
                  <select
                    value={sortMode}
                    onChange={(e) => setSortMode(e.target.value as AgendaSortMode)}
                    aria-label={isZh ? '排序方式' : 'Sort mode'}
                    className="bg-transparent font-semibold text-neutral-700 dark:text-neutral-200 focus:outline-none cursor-pointer"
                  >
                    <option value="smart">{isZh ? '智能排序' : 'Smart'}</option>
                    <option value="deadline">{isZh ? '按到期日' : 'Deadline'}</option>
                    <option value="priority">{isZh ? '按优先级' : 'Priority'}</option>
                  </select>
                </div>

                <div className="hidden sm:inline-flex items-center gap-1 rounded-xl border border-black/[0.06] dark:border-white/[0.08] bg-[#F2F2F7] dark:bg-[#2C2C2E] px-2 py-1 text-xs">
                  <Zap className="w-3 h-3 text-[var(--ios-accent)] stroke-[1.75]" />
                  <select
                    value={focusPreference}
                    onChange={(e) => setFocusPreference(e.target.value as FocusPreferenceMode)}
                    aria-label={isZh ? '策略偏好' : 'Focus strategy'}
                    className="bg-transparent font-semibold text-neutral-700 dark:text-neutral-200 focus:outline-none cursor-pointer"
                  >
                    <option value="balanced">{isZh ? '均衡' : 'Balanced'}</option>
                    <option value="quickWins">{isZh ? '速胜' : 'Quick Wins'}</option>
                    <option value="deepFocus">{isZh ? '深度' : 'Deep Focus'}</option>
                  </select>
                </div>

                {navSelection.type === 'smart' &&
                  navSelection.key === 'today' &&
                  ttState.showHabitsInToday &&
                  todayHabits.length > 0 &&
                  taskViewMode === 'list' && (
                    <button
                      type="button"
                      onClick={() => setIsHabitStripCollapsed((c) => !c)}
                      title={tt.todayHabitsStrip}
                      className="h-7 px-2 rounded-xl border border-black/[0.06] dark:border-white/[0.08] bg-[#F2F2F7] dark:bg-[#2C2C2E] flex items-center gap-1 text-[11px] font-semibold text-[var(--ios-accent)] cursor-pointer"
                    >
                      <Flame className="w-3 h-3 stroke-[1.75]" />
                      <span>{todayHabits.length}</span>
                      {isHabitStripCollapsed ? (
                        <ChevronRight className="w-3 h-3 stroke-[1.75]" />
                      ) : (
                        <ChevronDown className="w-3 h-3 stroke-[1.75]" />
                      )}
                    </button>
                  )}
              </div>
            </div>

            {/* Single-Row Horizontally Scrollable Today Habit Capsules */}
            {navSelection.type === 'smart' &&
              navSelection.key === 'today' &&
              ttState.showHabitsInToday &&
              todayHabits.length > 0 &&
              taskViewMode === 'list' &&
              !isHabitStripCollapsed && (
                <div className="flex items-center gap-2 overflow-x-auto no-scrollbar flex-nowrap pt-0.5 pb-0.5">
                  {todayHabits.map((h) => {
                    const log = getHabitLogForDate(ttState.habitLogs, h.id, todayStr);
                    const done = Boolean(log?.completed);
                    return (
                      <button
                        key={h.id}
                        type="button"
                        onClick={() => {
                          triggerHaptic('success', hapticsEnabled);
                          if (h.goalType === 'count') {
                            const nextVal = (log?.value || 0) + 1;
                            handleLogHabit({
                              habitId: h.id,
                              date: todayStr,
                              value: nextVal,
                              completed: nextVal >= h.targetValue,
                              updatedAt: Date.now(),
                            });
                          } else {
                            handleLogHabit({
                              habitId: h.id,
                              date: todayStr,
                              value: done ? 0 : 1,
                              completed: !done,
                              updatedAt: Date.now(),
                            });
                          }
                        }}
                        className={`shrink-0 whitespace-nowrap px-2.5 py-1 rounded-full border text-xs font-semibold flex items-center gap-1.5 transition-all duration-150 ease-[cubic-bezier(0.32,0.72,0,1)] active:scale-95 cursor-pointer ${
                          done
                            ? 'bg-emerald-500/12 border-emerald-500/40 text-emerald-700 dark:text-emerald-300'
                            : 'border-neutral-200/80 dark:border-white/10 bg-neutral-50/70 dark:bg-white/[0.04] text-neutral-700 dark:text-neutral-200 hover:border-orange-400/50'
                        }`}
                      >
                        <span>{h.icon}</span>
                        <span>{h.name}</span>
                        {h.goalType === 'count' && (
                          <span className="text-[11px] opacity-75 tabular-nums">
                            {log?.value || 0}/{h.targetValue}
                          </span>
                        )}
                        {done && <Check className="w-3 h-3 text-emerald-500 stroke-[2.5]" />}
                      </button>
                    );
                  })}
                  <button
                    type="button"
                    onClick={() => setWorkspaceMode('habits')}
                    className="shrink-0 whitespace-nowrap px-2.5 py-1 rounded-full text-[11px] font-semibold text-[var(--ios-accent)] hover:bg-[var(--ios-accent-soft)] cursor-pointer inline-flex items-center gap-0.5"
                  >
                    <span>{isZh ? '管理' : 'Manage'}</span>
                    <ChevronRight className="w-3 h-3 stroke-[1.75] rtl:rotate-180" />
                  </button>
                </div>
              )}
          </div>
        )}
      </header>

      {/* Workspace Mode 0: Inline Focus Timer (Pomodoro & Soundscapes) */}
      {workspaceMode === 'focus' && (
        <div className="max-w-2xl mx-auto w-full pt-0.5">
          <PomodoroTimer
            events={allTaskEvents}
            settings={settings}
            activeTaskId={miniFocusTaskId}
            onSelectTask={setMiniFocusTaskId}
            onUpdateEvent={handleSaveInspected}
          />
        </div>
      )}

      {/* Workspace Mode 2: Habits */}
      {workspaceMode === 'habits' && (
        <HabitTrackerPanel
          habits={ttState.habits}
          habitLogs={ttState.habitLogs}
          showHabitsInToday={ttState.showHabitsInToday}
          language={settings.language}
          hapticsEnabled={hapticsEnabled}
          onUpsertHabit={handleUpsertHabit}
          onDeleteHabit={handleDeleteHabit}
          onLogHabit={handleLogHabit}
          onToggleShowInToday={(val) =>
            updateTickTick((prev) => ({ ...prev, showHabitsInToday: val }))
          }
        />
      )}

      {/* Workspace Mode 3: Productivity Analytics, Heatmap & Summary */}
      {workspaceMode === 'stats' && (
        <TickTickStatsPanel
          events={allTaskEvents}
          categories={categories}
          habits={ttState.habits}
          habitLogs={ttState.habitLogs}
          focusSessions={focusSessions}
          language={settings.language}
          onSaveSummaryAsNote={(title, markdownBody) => {
            if (!eventsMutator) return;
            const now = Date.now();
            const noteEvt: CalendarEvent = {
              id: `evt_sum_${now}_${Math.random().toString(36).slice(2, 6)}`,
              recordType: 'task',
              title,
              description: markdownBody,
              categoryId: categories[0]?.id || 'cat-personal',
              startDate: '',
              endDate: '',
              isAllDay: true,
              recurrence: 'none',
              reminder: 'none',
              kind: 'note',
              tags: [isZh ? '复盘总结' : 'Review'],
              createdAt: now,
              updatedAt: now,
            };
            eventsMutator((prev) => [noteEvt, ...prev]);
          }}
        />
      )}

      {/* Workspace Mode 1: Tasks (Tablet Persistent Rail + Right Canvas) */}
      {workspaceMode === 'tasks' && (
        <div className="md:grid md:grid-cols-12 md:gap-4 items-start">
          {/* Tablet / Desktop Persistent Left Rail */}
          <aside className="hidden md:block md:col-span-4 lg:col-span-3 rounded-2xl bg-white dark:bg-[#1C1C1E] border border-black/[0.06] dark:border-white/[0.08] p-3.5 sticky top-3 max-h-[82vh] overflow-y-auto">
            {sidebarContent}
          </aside>

          {/* Main Task Workspace Canvas */}
          <section className="md:col-span-8 lg:col-span-9 space-y-3 min-w-0">
            {/* Multi-Select Batch Action Bar */}
            {batchMode && selectedIds.size > 0 && (
              <div className="rounded-2xl border border-black/[0.06] dark:border-white/[0.08] bg-white dark:bg-[#1C1C1E] p-3 flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-bold text-[var(--ios-accent)] tabular-nums">
                  {isZh ? `已选中 ${selectedIds.size} 项` : `${selectedIds.size} selected`}
                </span>
                <div className="flex items-center gap-1.5 flex-wrap text-xs">
                  <button
                    type="button"
                    onClick={() => handleBatchPatch({ isCompleted: true, completedAt: Date.now() })}
                    className="px-2.5 py-1 rounded-xl bg-emerald-500 text-white font-bold cursor-pointer"
                  >
                    {isZh ? '完成' : 'Complete'}
                  </button>
                  <button
                    type="button"
                    onClick={() => handleBatchPatch({ startDate: todayStr, endDate: todayStr })}
                    className="px-2.5 py-1 rounded-xl bg-white dark:bg-neutral-800 border border-neutral-200/80 dark:border-white/10 font-semibold cursor-pointer"
                  >
                    {tt.today}
                  </button>
                  <button
                    type="button"
                    onClick={() => handleBatchPatch({ startDate: tomorrowStr, endDate: tomorrowStr })}
                    className="px-2.5 py-1 rounded-xl bg-white dark:bg-neutral-800 border border-neutral-200/80 dark:border-white/10 font-semibold cursor-pointer"
                  >
                    {tt.tomorrow}
                  </button>
                  <button
                    type="button"
                    onClick={() => handleBatchPatch({ priority: 'high' })}
                    className="px-2.5 py-1 rounded-xl bg-white dark:bg-neutral-800 border border-neutral-200/80 dark:border-white/10 font-semibold text-rose-600 cursor-pointer"
                  >
                    {isZh ? '设为高优' : 'High'}
                  </button>
                  <button
                    type="button"
                    onClick={() => handleBatchPatch({ isWontDo: true, wontDoAt: Date.now() })}
                    className="px-2.5 py-1 rounded-xl bg-white dark:bg-neutral-800 border border-neutral-200/80 dark:border-white/10 font-semibold cursor-pointer"
                  >
                    {tt.markWontDo}
                  </button>
                  <button
                    type="button"
                    onClick={() => handleBatchPatch({ isInTrash: true, trashedAt: Date.now() })}
                    className="px-2.5 py-1 rounded-xl bg-rose-500 text-white font-bold cursor-pointer"
                  >
                    {tt.trash}
                  </button>
                </div>
              </div>
            )}

            {/* Main View 1: iOS Inset Grouped List */}
            {taskViewMode === 'list' && (
              <div className="space-y-3">
                {isArchivedView ? (
                  filteredTasks.length === 0 ? (
                    <div className="py-14 px-6 text-center space-y-2">
                      <Target className="w-8 h-8 text-neutral-300 dark:text-neutral-600 mx-auto stroke-[1.75]" />
                      <p className="text-sm font-bold text-neutral-600 dark:text-neutral-300">
                        {isZh ? '当前清单暂无事项' : 'No tasks in this view'}
                      </p>
                    </div>
                  ) : (
                    <div className="rounded-2xl bg-white dark:bg-[#1C1C1E] border border-black/[0.06] dark:border-white/[0.08] overflow-hidden">
                      {filteredTasks.map((evt, idx) => renderInsetTaskItem(evt, idx === 0))}
                    </div>
                  )
                ) : (
                  <>
                    {overdueTasks.length === 0 &&
                      pendingTasks.length === 0 &&
                      completedInViewTasks.length === 0 && (
                        <div className="py-14 px-6 text-center space-y-2">
                          <Target className="w-8 h-8 text-neutral-300 dark:text-neutral-600 mx-auto stroke-[1.75]" />
                          <p className="text-sm font-bold text-neutral-600 dark:text-neutral-300">
                            {isZh ? '当前清单暂无待办' : 'All clear in this list'}
                          </p>
                          <p className="text-xs text-neutral-400">
                            {isZh
                              ? '使用底部智能速记胶囊输入任务，支持「明天 14:00 !高 #工作」识别'
                              : 'Use the bottom NLP bar to add tasks with dates, #tags, or !priority'}
                          </p>
                        </div>
                      )}

                    {/* Group 1: Overdue */}
                    {overdueTasks.length > 0 && (
                      <div className="space-y-1.5">
                        <button
                          type="button"
                          onClick={() => setIsOverdueCollapsed((c) => !c)}
                          className="px-2 flex items-center gap-1.5 text-xs font-bold text-rose-600 dark:text-rose-400 cursor-pointer"
                        >
                          {isOverdueCollapsed ? (
                            <ChevronRight className="w-3.5 h-3.5" />
                          ) : (
                            <ChevronDown className="w-3.5 h-3.5" />
                          )}
                          <span>{isZh ? '已逾期' : 'Overdue'}</span>
                          <span className="tabular-nums opacity-80">({overdueTasks.length})</span>
                        </button>
                        {!isOverdueCollapsed && (
                          <div className="rounded-2xl bg-white dark:bg-[#1C1C1E] border border-rose-200/70 dark:border-rose-500/20 overflow-hidden">
                            {overdueTasks.map((evt, idx) => renderInsetTaskItem(evt, idx === 0))}
                          </div>
                        )}
                      </div>
                    )}

                    {/* Group 2: Pending */}
                    {pendingTasks.length > 0 && (
                      <div className="space-y-1.5">
                        {overdueTasks.length > 0 && (
                          <div className="px-2 text-xs font-bold text-neutral-500 dark:text-neutral-400">
                            {isZh ? '待处理' : 'Pending'} ({pendingTasks.length})
                          </div>
                        )}
                        <div className="rounded-2xl bg-white dark:bg-[#1C1C1E] border border-black/[0.06] dark:border-white/[0.08] overflow-hidden">
                          {pendingTasks.map((evt, idx) => renderInsetTaskItem(evt, idx === 0))}
                        </div>
                      </div>
                    )}

                    {/* Group 3: Completed (Collapsed by Default!) */}
                    {completedInViewTasks.length > 0 && (
                      <div className="space-y-1.5 pt-1">
                        <button
                          type="button"
                          onClick={() => setIsCompletedCollapsed((c) => !c)}
                          className="px-2 flex items-center gap-1.5 text-xs font-bold text-neutral-500 dark:text-neutral-400 cursor-pointer"
                        >
                          {isCompletedCollapsed ? (
                            <ChevronRight className="w-3.5 h-3.5" />
                          ) : (
                            <ChevronDown className="w-3.5 h-3.5" />
                          )}
                          <span>{tt.completed}</span>
                          <span className="tabular-nums">({completedInViewTasks.length})</span>
                        </button>
                        {!isCompletedCollapsed && (
                          <div className="rounded-2xl bg-white/85 dark:bg-[#1C1C1E]/80 border border-black/[0.06] dark:border-white/[0.08] overflow-hidden opacity-90">
                            {completedInViewTasks.map((evt, idx) =>
                              renderInsetTaskItem(evt, idx === 0)
                            )}
                          </div>
                        )}
                      </div>
                    )}
                  </>
                )}
              </div>
            )}

            {/* Main View 2: Kanban Pro */}
            {taskViewMode === 'kanban' && (
              <TickTickKanbanBoard
                tasks={filteredTasks}
                categories={categories}
                sections={ttState.sections}
                language={settings.language}
                todayStr={todayStr}
                tomorrowStr={tomorrowStr}
                groupBy={kanbanGroupBy}
                onChangeGroupBy={setKanbanGroupBy}
                onAddSection={(name) =>
                  updateTickTick((prev) => ({
                    ...prev,
                    sections: [
                      ...prev.sections,
                      {
                        id: `sec_${Date.now()}`,
                        name,
                        sortOrder: prev.sections.length,
                      },
                    ],
                  }))
                }
                onDeleteSection={(secId) =>
                  updateTickTick((prev) => ({
                    ...prev,
                    sections: prev.sections.filter((s) => s.id !== secId),
                  }))
                }
                onMoveTask={(taskId, patch) => {
                  if (!eventsMutator) return;
                  triggerHaptic('selection', hapticsEnabled);
                  eventsMutator((prev) =>
                    prev.map((e) =>
                      e.id === taskId ? { ...e, ...patch, updatedAt: Date.now() } : e
                    )
                  );
                }}
                onToggleComplete={handleToggleComplete}
                onInspectTask={(evt) => setInspectedEventId(evt.id)}
                onQuickAddInColumn={(title, patch) => handleCreateTask(title, patch)}
              />
            )}

            {/* Main View 3: 00:00 - 23:00 Hourly Timebox Timeline Scheduler */}
            {taskViewMode === 'timeline' && (
              <TickTickTimelineView
                tasks={allTaskEvents.filter((e) => !e.isInTrash && !e.isWontDo)}
                categories={categories}
                language={settings.language}
                todayStr={todayStr}
                onScheduleTask={(taskId, dateStr, startTime, estimatedMinutes) => {
                  if (!eventsMutator) return;
                  triggerHaptic('selection', hapticsEnabled);
                  eventsMutator((prev) =>
                    prev.map((e) =>
                      e.id === taskId
                        ? {
                            ...e,
                            startDate: dateStr,
                            endDate: dateStr,
                            startTime: startTime || e.startTime || '09:00',
                            isAllDay: false,
                            estimatedMinutes: estimatedMinutes || e.estimatedMinutes || 30,
                            updatedAt: Date.now(),
                          }
                        : e
                    )
                  );
                }}
                onUnscheduleTask={(taskId) => {
                  if (!eventsMutator) return;
                  eventsMutator((prev) =>
                    prev.map((e) =>
                      e.id === taskId
                        ? {
                            ...e,
                            startDate: '',
                            endDate: '',
                            startTime: undefined,
                            isAllDay: true,
                            updatedAt: Date.now(),
                          }
                        : e
                    )
                  );
                }}
                onToggleComplete={handleToggleComplete}
                onInspectTask={(evt) => setInspectedEventId(evt.id)}
                onNavigateToDate={onNavigateToDate}
              />
            )}

            {/* Main View 4: Eisenhower Matrix Pro (Drag & Drop Q1-Q4) */}
            {taskViewMode === 'matrix' &&
              (() => {
                const quadrants = [
                  {
                    id: 'q1',
                    title: isZh ? 'I · 重要且紧急' : 'Q1 · Urgent & Important',
                    sub: isZh ? '立即优先处理' : 'Do First',
                    accent: '#E11D48',
                    filter: (e: CalendarEvent) =>
                      e.priority === 'high' && Boolean(e.startDate && e.startDate <= tomorrowStr),
                    dropPatch: { priority: 'high' as const, startDate: todayStr, endDate: todayStr },
                  },
                  {
                    id: 'q2',
                    title: isZh ? 'II · 重要不紧急' : 'Q2 · Important, Not Urgent',
                    sub: isZh ? '战略规划推进' : 'Schedule',
                    accent: '#D97706',
                    filter: (e: CalendarEvent) =>
                      e.priority === 'high' && (!e.startDate || e.startDate > tomorrowStr),
                    dropPatch: {
                      priority: 'high' as const,
                      startDate: addDaysToDateStr(todayStr, 3),
                      endDate: addDaysToDateStr(todayStr, 3),
                    },
                  },
                  {
                    id: 'q3',
                    title: isZh ? 'III · 紧急不重要' : 'Q3 · Urgent, Not Important',
                    sub: isZh ? '快速推进或委派' : 'Delegate / Fast',
                    accent: '#2563EB',
                    filter: (e: CalendarEvent) =>
                      e.priority !== 'high' && Boolean(e.startDate && e.startDate <= tomorrowStr),
                    dropPatch: {
                      priority: 'medium' as const,
                      startDate: todayStr,
                      endDate: todayStr,
                    },
                  },
                  {
                    id: 'q4',
                    title: isZh ? 'IV · 不重要不紧急' : 'Q4 · Neither Urgent Nor Important',
                    sub: isZh ? '闲暇处理或暂存' : 'Backlog',
                    accent: '#64748B',
                    filter: (e: CalendarEvent) =>
                      e.priority !== 'high' && (!e.startDate || e.startDate > tomorrowStr),
                    dropPatch: { priority: 'low' as const, startDate: '', endDate: '' },
                  },
                ];

                return (
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
                    {quadrants.map((q) => {
                      const items = filteredTasks.filter((e) => !e.isCompleted && q.filter(e));
                      return (
                        <div
                          key={q.id}
                          onDragOver={(e) => e.preventDefault()}
                          onDrop={(e) => {
                            e.preventDefault();
                            if (matrixDraggedId && eventsMutator) {
                              eventsMutator((prev) =>
                                prev.map((item) =>
                                  item.id === matrixDraggedId
                                    ? { ...item, ...q.dropPatch, updatedAt: Date.now() }
                                    : item
                                )
                              );
                              setMatrixDraggedId(null);
                            }
                          }}
                          className="rounded-2xl bg-white dark:bg-[#1C1C1E] border border-black/[0.06] dark:border-white/[0.08] p-3.5 space-y-2.5 min-h-[220px]"
                        >
                          <div className="flex items-center justify-between">
                            <div className="flex items-center gap-2">
                              <span
                                className="w-2.5 h-2.5 rounded-full"
                                style={{ backgroundColor: q.accent }}
                              />
                              <div>
                                <h3 className="text-xs sm:text-sm font-extrabold text-neutral-900 dark:text-neutral-100">
                                  {q.title}
                                </h3>
                                <p className="text-[11px] text-neutral-400">{q.sub}</p>
                              </div>
                            </div>
                            <span className="text-xs font-bold text-neutral-400 tabular-nums">
                              {items.length}
                            </span>
                          </div>

                          <div className="rounded-2xl border border-neutral-200/70 dark:border-white/[0.08] overflow-hidden max-h-[320px] overflow-y-auto">
                            {items.length === 0 ? (
                              <p className="text-xs text-neutral-400 py-8 text-center">
                                {isZh ? '拖拽任务到此象限' : 'Drag tasks here'}
                              </p>
                            ) : (
                              items.map((evt, idx) => (
                                <div
                                  key={evt.id}
                                  draggable
                                  onDragStart={() => setMatrixDraggedId(evt.id)}
                                  onDragEnd={() => setMatrixDraggedId(null)}
                                  className="cursor-grab"
                                >
                                  {renderInsetTaskItem(evt, idx === 0, true)}
                                </div>
                              ))
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                );
              })()}
          </section>
        </div>
      )}

      {/* Left Slide-Over Drawer (Portal-mounted at z-[60], Safe Area Top & Bottom) */}
      {isMobileSidebarOpen &&
        (() => {
          const drawerNode = (
            <div
              className={`${portalTheme.isDark ? 'dark' : ''} ${portalTheme.isAmoled ? 'amoled-mode' : ''} fixed inset-0 z-[60] md:hidden flex`}
              onClick={(e) => {
                if (e.target === e.currentTarget) closeMobileDrawer();
              }}
            >
              <div
                onClick={closeMobileDrawer}
                className="fixed inset-0 bg-black/40 dark:bg-black/60 backdrop-blur-[2px] animate-modal-backdrop"
                aria-hidden="true"
              />
              <aside className="relative z-10 w-[82vw] max-w-[300px] h-full bg-white/95 dark:bg-neutral-900/95 [.amoled-mode_&]:bg-neutral-950 backdrop-blur-2xl border-r border-neutral-200/80 dark:border-white/10 shadow-2xl flex flex-col">
                <div className="px-4 pb-3.5 pt-[calc(0.75rem+env(safe-area-inset-top))] border-b border-neutral-200/70 dark:border-white/10 flex items-center justify-between shrink-0">
                  <span className="text-sm font-extrabold text-neutral-900 dark:text-neutral-100">
                    {tt.workspaceTasks}
                  </span>
                  <CircleCloseButton
                    onClick={closeMobileDrawer}
                    ariaLabel="关闭"
                    dataBack={topBackLayer === 'drawer'}
                  />
                </div>
                <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain p-3 pb-[calc(1.25rem+env(safe-area-inset-bottom))]">
                  {sidebarContent}
                </div>
              </aside>
            </div>
          );
          return typeof document !== 'undefined' ? createPortal(drawerNode, document.body) : drawerNode;
        })()}

      {/* 3-Second Snapshot Undo Floating Bar */}
      {undoSnapshot && (
        <div
          role="status"
          aria-live="polite"
          className={`fixed left-1/2 -translate-x-1/2 z-40 w-[min(92vw,380px)] px-3.5 py-2.5 rounded-2xl bg-white/88 dark:bg-[#2C2C2E]/88 text-neutral-900 dark:text-[#F5F5F7] backdrop-blur-2xl backdrop-saturate-[180%] shadow-[0_10px_30px_rgba(0,0,0,0.12),inset_0_1px_0_rgba(255,255,255,0.75)] dark:shadow-[0_12px_36px_rgba(0,0,0,0.5),inset_0_1px_0_rgba(255,255,255,0.16)] border border-black/[0.08] dark:border-white/[0.14] flex items-center justify-between gap-2.5 animate-fade-in ${
            showFloatingQuickAdd
              ? isQuickInputFocused
                ? 'bottom-[116px]'
                : 'bottom-[142px] sm:bottom-[152px]'
              : 'bottom-[86px] sm:bottom-[96px]'
          }`}
        >
          <span className="text-xs font-semibold truncate">{undoSnapshot.label}</span>
          <button
            type="button"
            onClick={handleRestoreSnapshotUndo}
            className="inline-flex items-center gap-1 px-3 py-1 rounded-full bg-orange-500 hover:bg-orange-400 text-white text-xs font-bold shrink-0 cursor-pointer active:scale-95 tabular-nums"
          >
            <RotateCcw className="w-3 h-3" />
            <span>
              {isZh ? `${undoSnapshot.remainingSec}秒撤销` : `Undo (${undoSnapshot.remainingSec}s)`}
            </span>
          </button>
        </div>
      )}

      {/* Bottom Floating Liquid Glass 2.0 NLP Quick-Add Capsule (12px above docked tab bar, docks above keyboard on focus) */}
      {showFloatingQuickAdd && (
        <div
          className={`fixed inset-x-0 z-30 px-3 sm:px-6 pointer-events-none transition-all duration-200 ease-[cubic-bezier(0.32,0.72,0,1)] ${
            isQuickInputFocused
              ? 'bottom-[max(0.75rem,env(safe-area-inset-bottom))]'
              : 'bottom-[calc(76px+env(safe-area-inset-bottom))] [@media(orientation:landscape)]:bottom-[calc(14px+env(safe-area-inset-bottom))] [@media(orientation:landscape)]:ps-[88px]'
          }`}
        >
          <div className="pointer-events-auto max-w-3xl mx-auto space-y-1.5">
            {/* Templates Popover Drawer Above Capsule */}
            {showTemplatesDrawer && (
              <div className="rounded-2xl bg-white/92 dark:bg-[#1C1C1E]/92 backdrop-blur-2xl backdrop-saturate-180 border border-black/10 dark:border-white/15 shadow-2xl p-3 grid grid-cols-1 sm:grid-cols-2 gap-2 max-h-56 overflow-y-auto">
                {ttState.templates.map((tpl) => (
                  <div
                    key={tpl.id}
                    className="rounded-xl border border-black/[0.06] dark:border-white/[0.08] bg-[#F2F2F7] dark:bg-[#2C2C2E] p-2 flex items-center justify-between gap-2"
                  >
                    <button
                      type="button"
                      onPointerDown={(e) => e.preventDefault()}
                      onClick={() => handleApplyTemplate(tpl)}
                      className="text-left min-w-0 flex-1 cursor-pointer"
                    >
                      <div className="text-xs font-bold text-neutral-900 dark:text-neutral-100 truncate">
                        {tpl.name}
                      </div>
                      <div className="text-[11px] text-neutral-500 truncate">
                        {tpl.title}
                        {tpl.checklist && tpl.checklist.length > 0
                          ? ` · ${tpl.checklist.length} ${isZh ? '步' : 'steps'}`
                          : ''}
                      </div>
                    </button>
                    <button
                      type="button"
                      onPointerDown={(e) => e.preventDefault()}
                      onClick={() =>
                        updateTickTick((prev) => ({
                          ...prev,
                          templates: prev.templates.filter((x) => x.id !== tpl.id),
                        }))
                      }
                      className="p-1 text-neutral-400 hover:text-rose-500 cursor-pointer shrink-0"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            )}

            {/* Liquid Glass 2.0 Capsule */}
            <div className="rounded-full bg-white/80 dark:bg-[#1C1C1E]/80 backdrop-blur-2xl backdrop-saturate-180 border border-black/10 dark:border-white/15 shadow-[0_12px_32px_rgba(0,0,0,0.14),inset_0_1px_0_rgba(255,255,255,0.75)] dark:shadow-[0_16px_40px_rgba(0,0,0,0.55),inset_0_1px_0_rgba(255,255,255,0.16)] px-3 py-1.5 space-y-1.5">
              {/* Live NLP Parsed Preview Line */}
              {parsedPreview && parsedPreview.tokens.length > 0 && (
                <div className="flex items-center gap-1.5 flex-wrap px-1 pt-0.5 text-[11px] text-[var(--ios-accent)] dark:text-[#64D2FF] font-semibold">
                  <Sparkles className="w-3 h-3 shrink-0" />
                  <span>{parsedPreview.tokens.map((tk) => tk.label).join(' · ')}</span>
                </div>
              )}

              {/* Focus-Expanded Shortcut Strip (preventDefault on onPointerDown keeps keyboard open!) */}
              {isQuickInputFocused && (
                <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar flex-nowrap pb-0.5">
                  {[
                    { label: isZh ? '今天' : 'Today', token: isZh ? '今天' : 'today' },
                    { label: isZh ? '明天' : 'Tomorrow', token: isZh ? '明天' : 'tomorrow' },
                    { label: '!高', token: '!高' },
                    { label: isZh ? '#工作' : '#work', token: isZh ? '#工作' : '#work' },
                  ].map((chip) => (
                    <button
                      key={chip.token}
                      type="button"
                      onPointerDown={(e) => e.preventDefault()}
                      onClick={() => insertQuickToken(chip.token)}
                      className="shrink-0 whitespace-nowrap px-2.5 py-1 rounded-lg bg-orange-500/10 hover:bg-orange-500/20 text-orange-600 dark:text-orange-300 text-[11px] font-bold cursor-pointer active:scale-95"
                    >
                      {chip.label}
                    </button>
                  ))}
                  <button
                    type="button"
                    onPointerDown={(e) => e.preventDefault()}
                    onClick={() => setShowTemplatesDrawer((s) => !s)}
                    className={`shrink-0 whitespace-nowrap px-2.5 py-1 rounded-lg text-[11px] font-bold flex items-center gap-1 cursor-pointer ${
                      showTemplatesDrawer
                        ? 'bg-[var(--ios-accent)] text-white shadow-xs'
                        : 'bg-[#F2F2F7] dark:bg-[#2C2C2E] text-neutral-700 dark:text-neutral-200'
                    }`}
                  >
                    <BookTemplate className="w-3 h-3" />
                    <span>{tt.templatesBtn}</span>
                  </button>
                </div>
              )}

              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  if (isQuickComposingRef.current || !quickInput.trim()) return;
                  handleCreateTask(quickInput);
                  setQuickInput('');
                }}
                className="flex items-center gap-2"
              >
                <button
                  type="button"
                  onPointerDown={(e) => e.preventDefault()}
                  onClick={() => setQuickKind((k) => (k === 'task' ? 'note' : 'task'))}
                  title={quickKind === 'task' ? tt.convertToNote : tt.convertToTask}
                  className={`w-9 h-9 rounded-xl border flex items-center justify-center shrink-0 cursor-pointer ${
                    quickKind === 'note'
                      ? 'bg-purple-500/12 border-purple-500/40 text-purple-600 dark:text-purple-300'
                      : 'border-neutral-200/80 dark:border-white/10 text-orange-500'
                  }`}
                >
                  {quickKind === 'note' ? (
                    <FileText className="w-4 h-4" />
                  ) : (
                    <Plus className="w-4 h-4" />
                  )}
                </button>

                <input
                  ref={quickAddRef}
                  type="text"
                  value={quickInput}
                  onFocus={() => setIsQuickInputFocused(true)}
                  onBlur={() => {
                    isQuickComposingRef.current = false;
                    window.setTimeout(() => {
                      if (document.activeElement !== quickAddRef.current) {
                        setIsQuickInputFocused(false);
                        setShowTemplatesDrawer(false);
                      }
                    }, 120);
                  }}
                  onCompositionStart={() => {
                    isQuickComposingRef.current = true;
                  }}
                  onCompositionEnd={() => {
                    isQuickComposingRef.current = false;
                  }}
                  onKeyDown={(e) => {
                    if (
                      e.key === 'Enter' &&
                      (e.nativeEvent.isComposing || e.keyCode === 229 || isQuickComposingRef.current)
                    ) {
                      e.preventDefault();
                    }
                  }}
                  onChange={(e) => setQuickInput(e.target.value)}
                  placeholder={tt.nlpPlaceholder}
                  className="flex-1 min-w-0 bg-transparent text-base sm:text-sm text-neutral-900 dark:text-[#F5F5F7] placeholder:text-neutral-400 focus:outline-none py-1.5"
                />

                <button
                  type="submit"
                  onPointerDown={(e) => e.preventDefault()}
                  disabled={!quickInput.trim()}
                  aria-label={quickKind === 'note' ? tt.addNote : tt.addTask}
                  className="w-9 h-9 rounded-full bg-[var(--ios-accent)] hover:brightness-110 disabled:opacity-40 text-white flex items-center justify-center shrink-0 cursor-pointer active:scale-95 transition-all"
                >
                  <Send className="w-4 h-4 stroke-[1.75]" />
                </button>
              </form>
            </div>
          </div>
        </div>
      )}

      {/* Frosted Mini Pomodoro Sheet (Portal-mounted at z-[60], Swipe-Down Header, Safe Area) */}
      {showMiniFocusSheet &&
        (() => {
          const pomoSheetNode = (
            <div
              className={`${portalTheme.isDark ? 'dark' : ''} ${portalTheme.isAmoled ? 'amoled-mode' : ''} fixed inset-0 z-[60] flex items-end sm:items-center justify-center bg-black/40 dark:bg-black/60 backdrop-blur-[2px] p-0 sm:p-4 ${
                miniFocusSwipe.isClosing ? 'pointer-events-none' : ''
              }`}
              onClick={(e) => {
                if (e.target === e.currentTarget && !miniFocusSwipe.isClosing) closeMiniFocusSheet();
              }}
            >
              <div
                style={miniFocusSwipe.panelStyle}
                className={`will-change-transform w-full max-w-md max-h-[90dvh] rounded-t-3xl sm:rounded-3xl overflow-hidden animate-modal-content ${
                  miniFocusSwipe.isClosing ? 'pointer-events-none' : ''
                }`}
              >
                <PomodoroTimer
                  events={allTaskEvents}
                  settings={settings}
                  activeTaskId={miniFocusTaskId}
                  onSelectTask={setMiniFocusTaskId}
                  onUpdateEvent={handleSaveInspected}
                  onCloseSheet={closeMiniFocusSheet}
                  isTopBackLayer={topBackLayer === 'pomodoro'}
                  compactSheet
                  headerTouchHandlers={miniFocusSwipe.handleTouchHandlers}
                />
              </div>
            </div>
          );
          return typeof document !== 'undefined' ? createPortal(pomoSheetNode, document.body) : pomoSheetNode;
        })()}

      {/* Deep Task & Note Inspector Drawer */}
      <TaskInspectorModal
        isOpen={Boolean(inspectedEvent)}
        event={inspectedEvent}
        categories={categories}
        sections={ttState.sections}
        allExistingTags={allExistingTags}
        language={settings.language}
        onClose={() => setInspectedEventId(null)}
        onSave={handleSaveInspected}
        onDeleteToTrash={handleMoveToTrash}
        onRestoreFromTrash={handleRestoreFromTrash}
        onPermanentDelete={handlePermanentDelete}
        onToggleWontDo={handleToggleWontDo}
        onDuplicate={handleDuplicateTask}
        onSaveAsTemplate={handleSaveAsTemplate}
        onStartFocus={(taskId) => {
          setMiniFocusTaskId(taskId);
          setInspectedEventId(null);
          setWorkspaceMode('focus');
        }}
        onNavigateToDate={onNavigateToDate}
        isTopBackLayer={topBackLayer === 'inspector'}
      />

      {/* Custom Smart Filter Builder Modal */}
      {isFilterModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 backdrop-blur-sm p-4"
          onClick={(e) => {
            if (e.target === e.currentTarget) setIsFilterModalOpen(false);
          }}
        >
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (!filterName.trim()) return;
              const rule: SmartFilterRule = {
                id: `filter_${Date.now()}`,
                name: filterName.trim(),
                color: filterColor,
                dateRange: filterDateRange,
                kind: filterKind,
                priorities: filterPriorities.length > 0 ? filterPriorities : undefined,
                tags: filterTagText.trim()
                  ? filterTagText
                      .split(/[,，\s]+/)
                      .map((s) => s.replace(/^#/, '').trim())
                      .filter(Boolean)
                  : undefined,
                status: 'active',
              };
              updateTickTick((prev) => ({ ...prev, filters: [...prev.filters, rule] }));
              setFilterName('');
              setFilterPriorities([]);
              setFilterTagText('');
              setIsFilterModalOpen(false);
            }}
            className="w-full max-w-md rounded-3xl bg-white dark:bg-[#1C1C1E] border border-black/[0.08] dark:border-white/[0.12] shadow-2xl p-5 space-y-3.5"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-extrabold flex items-center gap-2">
                <SlidersHorizontal className="w-4 h-4 text-[var(--ios-accent)] stroke-[1.75]" />
                <span>{tt.newFilter}</span>
              </h3>
              <CircleCloseButton
                onClick={() => setIsFilterModalOpen(false)}
                ariaLabel="关闭"
                dataBack={topBackLayer === 'modal'}
              />
            </div>

            <input
              type="text"
              required
              value={filterName}
              onChange={(e) => setFilterName(e.target.value)}
              placeholder={isZh ? '筛选名称（如：本周工作高优）' : 'Filter name...'}
              className="w-full rounded-xl border border-black/[0.06] dark:border-white/[0.08] bg-[#F2F2F7] dark:bg-[#2C2C2E] px-3 py-2 text-base sm:text-xs font-semibold"
            />

            <div className="flex items-center gap-2">
              {ACCENT_PALETTES.slice(0, 6).map((p) => (
                <button
                  key={p.color}
                  type="button"
                  onClick={() => setFilterColor(p.color)}
                  className={`w-6 h-6 rounded-full cursor-pointer ${
                    filterColor === p.color
                      ? 'ring-2 ring-offset-2 ring-neutral-900 dark:ring-white'
                      : ''
                  }`}
                  style={{ backgroundColor: p.color }}
                />
              ))}
            </div>

            <div className="grid grid-cols-2 gap-2">
              <select
                value={filterDateRange}
                onChange={(e) => setFilterDateRange(e.target.value as SmartFilterRule['dateRange'])}
                className="rounded-xl border border-neutral-200/80 dark:border-white/10 bg-neutral-50 dark:bg-neutral-800 px-2.5 py-1.5 text-xs font-semibold"
              >
                <option value="any">{isZh ? '任意时间' : 'Any date'}</option>
                <option value="today">{tt.today}</option>
                <option value="tomorrow">{tt.tomorrow}</option>
                <option value="next7">{tt.next7}</option>
                <option value="overdue">{tt.overdue}</option>
                <option value="unscheduled">{tt.inbox}</option>
              </select>

              <select
                value={filterKind}
                onChange={(e) => setFilterKind(e.target.value as SmartFilterRule['kind'])}
                className="rounded-xl border border-neutral-200/80 dark:border-white/10 bg-neutral-50 dark:bg-neutral-800 px-2.5 py-1.5 text-xs font-semibold"
              >
                <option value="all">{isZh ? '任务 + 笔记' : 'Tasks & Notes'}</option>
                <option value="task">{tt.taskKindTask}</option>
                <option value="note">{tt.taskKindNote}</option>
              </select>
            </div>

            <div>
              <span className="text-[11px] font-semibold text-neutral-500 block mb-1">
                {isZh ? '限定优先级' : 'Priorities'}
              </span>
              <div className="flex gap-1.5">
                {(['high', 'medium', 'low'] as const).map((p) => {
                  const active = filterPriorities.includes(p);
                  return (
                    <button
                      key={p}
                      type="button"
                      onClick={() =>
                        setFilterPriorities((prev) =>
                          prev.includes(p) ? prev.filter((x) => x !== p) : [...prev, p]
                        )
                      }
                      className={`px-3 py-1 rounded-full text-xs font-semibold cursor-pointer transition-colors ${
                        active
                          ? 'bg-[var(--ios-accent)] text-white shadow-[0_2px_8px_var(--ios-accent-ring)]'
                          : 'bg-[#F2F2F7] dark:bg-[#2C2C2E] text-neutral-600 dark:text-neutral-300'
                      }`}
                    >
                      {p === 'high'
                        ? isZh
                          ? '高'
                          : 'High'
                        : p === 'medium'
                        ? isZh
                          ? '中'
                          : 'Med'
                        : isZh
                        ? '低'
                        : 'Low'}
                    </button>
                  );
                })}
              </div>
            </div>

            <input
              type="text"
              value={filterTagText}
              onChange={(e) => setFilterTagText(e.target.value)}
              placeholder={isZh ? '包含标签（逗号分隔）' : 'Tags (comma separated)'}
              className="w-full rounded-xl border border-black/[0.06] dark:border-white/[0.08] bg-[#F2F2F7] dark:bg-[#2C2C2E] px-3 py-2 text-base sm:text-xs"
            />

            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setIsFilterModalOpen(false)}
                className="px-4 py-2 rounded-full bg-[#F2F2F7] dark:bg-[#2C2C2E] text-xs font-semibold cursor-pointer"
              >
                {isZh ? '取消' : 'Cancel'}
              </button>
              <button
                type="submit"
                className="px-5 py-2 rounded-full bg-[var(--ios-accent)] text-white text-xs font-bold cursor-pointer"
              >
                {isZh ? '创建筛选' : 'Save Filter'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Create Custom List or Folder Modal */}
      {isListModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 backdrop-blur-sm p-4"
          onClick={(e) => {
            if (e.target === e.currentTarget) setIsListModalOpen(null);
          }}
        >
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (isListModalOpen === 'list' && onUpdateCategories) {
                const name = newListName.trim();
                if (!name) return;
                const newCat: EventCategory = {
                  id: `cat_custom_${Date.now()}`,
                  name,
                  color: newListColor,
                };
                onUpdateCategories([...categories, newCat]);
                setNewListName('');
                setIsListModalOpen(null);
              } else if (isListModalOpen === 'folder') {
                const name = newFolderName.trim();
                if (!name) return;
                const folder: TaskFolder = {
                  id: `folder_${Date.now()}`,
                  name,
                  color: newListColor,
                  categoryIds: [],
                  sortOrder: ttState.folders.length,
                };
                updateTickTick((prev) => ({
                  ...prev,
                  folders: [...prev.folders, folder],
                }));
                setNewFolderName('');
                setIsListModalOpen(null);
              }
            }}
            className="w-full max-w-sm rounded-3xl bg-white dark:bg-[#1C1C1E] border border-black/[0.08] dark:border-white/[0.12] shadow-2xl p-5 space-y-3.5"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-extrabold">
                {isListModalOpen === 'list' ? tt.newList : tt.newFolder}
              </h3>
              <CircleCloseButton
                onClick={() => setIsListModalOpen(null)}
                ariaLabel="关闭"
                dataBack={topBackLayer === 'modal'}
              />
            </div>
            <input
              type="text"
              required
              value={isListModalOpen === 'list' ? newListName : newFolderName}
              onChange={(e) =>
                isListModalOpen === 'list'
                  ? setNewListName(e.target.value)
                  : setNewFolderName(e.target.value)
              }
              placeholder={
                isListModalOpen === 'list'
                  ? isZh
                    ? '清单名称...'
                    : 'List name...'
                  : isZh
                  ? '文件夹名称...'
                  : 'Folder name...'
              }
              className="w-full rounded-xl border border-black/[0.06] dark:border-white/[0.08] bg-[#F2F2F7] dark:bg-[#2C2C2E] px-3 py-2 text-base sm:text-xs font-semibold"
            />
            <div className="flex items-center gap-2">
              {ACCENT_PALETTES.slice(0, 6).map((p) => (
                <button
                  key={p.color}
                  type="button"
                  onClick={() => setNewListColor(p.color)}
                  className={`w-6 h-6 rounded-full cursor-pointer ${
                    newListColor === p.color
                      ? 'ring-2 ring-offset-2 ring-neutral-900 dark:ring-white'
                      : ''
                  }`}
                  style={{ backgroundColor: p.color }}
                />
              ))}
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setIsListModalOpen(null)}
                className="px-4 py-2 rounded-full bg-[#F2F2F7] dark:bg-[#2C2C2E] text-xs font-semibold cursor-pointer"
              >
                {isZh ? '取消' : 'Cancel'}
              </button>
              <button
                type="submit"
                className="px-5 py-2 rounded-full bg-[var(--ios-accent)] text-white text-xs font-bold cursor-pointer"
              >
                {isZh ? '创建' : 'Create'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
