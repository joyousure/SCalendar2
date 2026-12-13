import React, { useState, useMemo, useRef, useEffect } from 'react';
import {
  CalendarEvent,
  EventCategory,
  Language,
  TaskSection,
} from '../types/calendar';
import { addDaysToDateStr, getTickTickLabels } from '../utils/ticktickEngine';
import { getCategoryDisplayName } from '../utils/storage';
import { parseDate } from '../utils/dateUtils';
import {
  CheckCircle2,
  Circle,
  Plus,
  ChevronLeft,
  ChevronRight,
  Clock,
  Calendar,
  ArrowUpRight,
  Inbox,
  Trash2,
  MoveRight,
} from 'lucide-react';

export type KanbanGroupMode = 'section' | 'priority' | 'date' | 'category';

interface TickTickKanbanBoardProps {
  tasks: CalendarEvent[];
  categories: EventCategory[];
  sections: TaskSection[];
  language: Language;
  todayStr: string;
  tomorrowStr: string;
  groupBy: KanbanGroupMode;
  onChangeGroupBy: (mode: KanbanGroupMode) => void;
  onAddSection: (name: string) => void;
  onDeleteSection: (sectionId: string) => void;
  onMoveTask: (taskId: string, patch: Partial<CalendarEvent>) => void;
  onToggleComplete: (evt: CalendarEvent) => void;
  onInspectTask: (evt: CalendarEvent) => void;
  onQuickAddInColumn: (title: string, patch: Partial<CalendarEvent>) => void;
}

export const TickTickKanbanBoard: React.FC<TickTickKanbanBoardProps> = ({
  tasks,
  categories,
  sections,
  language,
  todayStr,
  tomorrowStr,
  groupBy,
  onChangeGroupBy,
  onAddSection,
  onDeleteSection,
  onMoveTask,
  onToggleComplete,
  onInspectTask,
  onQuickAddInColumn,
}) => {
  const tt = getTickTickLabels(language);
  const isZh = language === 'zh-CN' || language === 'zh-TW';

  const [draggedTaskId, setDraggedTaskId] = useState<string | null>(null);
  const [dragOverColId, setDragOverColId] = useState<string | null>(null);
  const [newSectionName, setNewSectionName] = useState('');
  const [columnInputs, setColumnInputs] = useState<Record<string, string>>({});
  const [mobileMoveTaskId, setMobileMoveTaskId] = useState<string | null>(null);

  const catMap = useMemo(() => {
    const m = new Map<string, EventCategory>();
    categories.forEach((c) => m.set(c.id, c));
    return m;
  }, [categories]);

  interface KanbanColumn {
    id: string;
    title: string;
    accentColor?: string;
    deletableSectionId?: string;
    patchOnDrop: Partial<CalendarEvent>;
    items: CalendarEvent[];
  }

  const columns: KanbanColumn[] = useMemo(() => {
    if (groupBy === 'section') {
      const cols: KanbanColumn[] = [
        {
          id: 'sec-none',
          title: isZh ? '未分组' : 'Unsectioned',
          patchOnDrop: { sectionId: undefined },
          items: tasks.filter((t) => !t.sectionId || !sections.some((s) => s.id === t.sectionId)),
        },
        ...sections.map((sec) => ({
          id: sec.id,
          title: sec.name,
          deletableSectionId: sec.id,
          patchOnDrop: { sectionId: sec.id },
          items: tasks.filter((t) => t.sectionId === sec.id),
        })),
      ];
      return cols;
    }

    if (groupBy === 'priority') {
      const defs: Array<{ id: 'high' | 'medium' | 'low' | 'none'; title: string; color: string }> = [
        { id: 'high', title: isZh ? 'P1 高优先级' : 'P1 High', color: '#E11D48' },
        { id: 'medium', title: isZh ? 'P2 中优先级' : 'P2 Medium', color: '#D97706' },
        { id: 'low', title: isZh ? 'P3 低优先级' : 'P3 Low', color: '#2563EB' },
        { id: 'none', title: isZh ? '无优先级' : 'No Priority', color: '#64748B' },
      ];
      return defs.map((d) => ({
        id: `prio-${d.id}`,
        title: d.title,
        accentColor: d.color,
        patchOnDrop: { priority: d.id },
        items: tasks.filter((t) => (t.priority || 'none') === d.id),
      }));
    }

    if (groupBy === 'date') {
      return [
        {
          id: 'date-inbox',
          title: isZh ? '待排期 / 收集箱' : 'Unscheduled',
          patchOnDrop: { startDate: '', endDate: '' },
          items: tasks.filter((t) => !t.startDate),
        },
        {
          id: 'date-overdue',
          title: isZh ? '已逾期' : 'Overdue',
          accentColor: '#E11D48',
          patchOnDrop: { startDate: todayStr, endDate: todayStr },
          items: tasks.filter((t) => t.startDate && t.startDate < todayStr),
        },
        {
          id: 'date-today',
          title: tt.today,
          accentColor: '#F57C00',
          patchOnDrop: { startDate: todayStr, endDate: todayStr },
          items: tasks.filter((t) => t.startDate === todayStr),
        },
        {
          id: 'date-tomorrow',
          title: tt.tomorrow,
          accentColor: '#2563EB',
          patchOnDrop: { startDate: tomorrowStr, endDate: tomorrowStr },
          items: tasks.filter((t) => t.startDate === tomorrowStr),
        },
        {
          id: 'date-later',
          title: isZh ? '未来日程' : 'Upcoming',
          patchOnDrop: { startDate: addDaysToDateStr(todayStr, 2), endDate: addDaysToDateStr(todayStr, 2) },
          items: tasks.filter((t) => t.startDate && t.startDate > tomorrowStr),
        },
      ];
    }

    // Group by category / list
    return categories.map((cat) => ({
      id: `cat-${cat.id}`,
      title: getCategoryDisplayName(cat, language),
      accentColor: cat.color,
      patchOnDrop: { categoryId: cat.id },
      items: tasks.filter((t) => t.categoryId === cat.id),
    }));
  }, [groupBy, tasks, sections, categories, language, todayStr, tomorrowStr, tt.today, tt.tomorrow, isZh]);

  const handleDropOnColumn = (col: KanbanColumn) => {
    if (!draggedTaskId) return;
    onMoveTask(draggedTaskId, col.patchOnDrop);
    setDraggedTaskId(null);
    setDragOverColId(null);
  };

  return (
    <div className="space-y-3">
      {/* Kanban Toolbar */}
      <div className="flex items-center justify-between flex-wrap gap-2 px-1">
        <div className="flex items-center gap-1.5 flex-wrap">
          <span className="text-xs font-semibold text-neutral-500 dark:text-neutral-400">
            {tt.groupBy}:
          </span>
          {(
            [
              { id: 'section', label: tt.groupSection },
              { id: 'priority', label: tt.groupPriority },
              { id: 'date', label: tt.groupDate },
              { id: 'category', label: tt.groupCategory },
            ] as const
          ).map((g) => (
            <button
              key={g.id}
              type="button"
              onClick={() => onChangeGroupBy(g.id)}
              className={`px-2.5 py-1 rounded-xl text-xs font-semibold border transition-colors cursor-pointer whitespace-nowrap ${
                groupBy === g.id
                  ? 'bg-orange-500/12 border-orange-500/40 text-orange-600 dark:text-orange-300'
                  : 'border-neutral-200/80 dark:border-white/10 text-neutral-600 dark:text-neutral-300 hover:bg-neutral-100 dark:hover:bg-white/10'
              }`}
            >
              {g.label}
            </button>
          ))}
        </div>

        {groupBy === 'section' && (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (!newSectionName.trim()) return;
              onAddSection(newSectionName.trim());
              setNewSectionName('');
            }}
            className="flex items-center gap-1.5"
          >
            <input
              type="text"
              value={newSectionName}
              onChange={(e) => setNewSectionName(e.target.value)}
              placeholder={isZh ? '+ 新增分组名称' : '+ New section'}
              className="w-36 rounded-xl border border-black/[0.08] dark:border-white/[0.08] bg-white dark:bg-[#2C2C2E] px-2.5 py-1.5 text-base sm:text-xs focus:outline-none focus:border-[var(--ios-accent)]"
            />
            <button
              type="submit"
              className="px-3.5 py-1.5 rounded-full bg-[var(--ios-accent)] text-white text-xs font-bold cursor-pointer whitespace-nowrap shadow-xs active:scale-[0.98] transition-transform"
            >
              {tt.newSection}
            </button>
          </form>
        )}
      </div>

      {/* Horizontal Columns */}
      <div className="flex gap-3.5 overflow-x-auto pb-4 items-start">
        {columns.map((col) => {
          const isDropTarget = dragOverColId === col.id;
          return (
            <div
              key={col.id}
              onDragOver={(e) => {
                e.preventDefault();
                setDragOverColId(col.id);
              }}
              onDragLeave={() => {
                if (dragOverColId === col.id) setDragOverColId(null);
              }}
              onDrop={(e) => {
                e.preventDefault();
                handleDropOnColumn(col);
              }}
              className={`w-[288px] sm:w-[304px] shrink-0 rounded-3xl border p-3.5 transition-colors flex flex-col gap-2.5 ${
                isDropTarget
                  ? 'border-orange-500 bg-orange-500/[0.05]'
                  : 'border-black/[0.06] dark:border-white/[0.08] bg-white dark:bg-[#1C1C1E] [.amoled-mode_&]:bg-neutral-950'
              }`}
            >
              <div className="flex items-center justify-between gap-2 px-1">
                <div className="flex items-center gap-2 min-w-0">
                  {col.accentColor && (
                    <span
                      className="w-2.5 h-2.5 rounded-full shrink-0"
                      style={{ backgroundColor: col.accentColor }}
                    />
                  )}
                  <h4 className="text-sm font-extrabold text-neutral-900 dark:text-neutral-100 truncate">
                    {col.title}
                  </h4>
                  <span className="text-xs font-bold text-neutral-400 tabular-nums shrink-0">
                    {col.items.length}
                  </span>
                </div>
                {col.deletableSectionId && (
                  <button
                    type="button"
                    onClick={() => onDeleteSection(col.deletableSectionId!)}
                    title={isZh ? '删除分组' : 'Delete Section'}
                    className="p-1 rounded-lg text-neutral-400 hover:text-rose-500 cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>

              {/* Cards */}
              <div className="space-y-2 max-h-[58vh] overflow-y-auto pr-0.5">
                {col.items.map((evt) => {
                  const cat = catMap.get(evt.categoryId);
                  const checklistTotal = evt.checklist?.length || 0;
                  const checklistDone = evt.checklist?.filter((c) => c.completed).length || 0;
                  const isMobileMoveOpen = mobileMoveTaskId === evt.id;

                  return (
                    <div
                      key={evt.id}
                      draggable
                      onDragStart={() => setDraggedTaskId(evt.id)}
                      onDragEnd={() => {
                        setDraggedTaskId(null);
                        setDragOverColId(null);
                      }}
                      className="rounded-2xl border border-neutral-200/80 dark:border-white/10 bg-neutral-50/60 dark:bg-white/[0.03] p-3 space-y-2 hover:border-orange-500/40 transition-colors cursor-grab active:cursor-grabbing"
                    >
                      <div className="flex items-start gap-2">
                        <button
                          type="button"
                          onClick={() => onToggleComplete(evt)}
                          className="mt-0.5 text-neutral-400 hover:text-orange-500 shrink-0 cursor-pointer"
                        >
                          {evt.isCompleted ? (
                            <CheckCircle2 className="w-4 h-4 text-emerald-500" />
                          ) : (
                            <Circle className="w-4 h-4" />
                          )}
                        </button>
                        <button
                          type="button"
                          onClick={() => onInspectTask(evt)}
                          className={`flex-1 text-left text-xs sm:text-sm font-semibold leading-snug cursor-pointer ${
                            evt.isCompleted
                              ? 'line-through text-neutral-400'
                              : 'text-neutral-900 dark:text-neutral-100'
                          }`}
                        >
                          {evt.kind === 'note' ? '📝 ' : ''}
                          {evt.title}
                        </button>
                      </div>

                      <div className="flex items-center justify-between gap-2 text-[11px] text-neutral-500 dark:text-neutral-400 tabular-nums">
                        <div className="truncate">
                          {[
                            cat ? getCategoryDisplayName(cat, language) : null,
                            evt.startDate || null,
                            checklistTotal > 0 ? `${checklistDone}/${checklistTotal}` : null,
                            evt.estimatedMinutes ? `${evt.estimatedMinutes}m` : null,
                          ]
                            .filter(Boolean)
                            .join(' · ')}
                        </div>
                        <button
                          type="button"
                          onClick={() =>
                            setMobileMoveTaskId((curr) => (curr === evt.id ? null : evt.id))
                          }
                          title={isZh ? '移动到其他列' : 'Move to column'}
                          className="p-1 rounded-lg hover:bg-neutral-200/70 dark:hover:bg-white/10 text-neutral-400 hover:text-neutral-700 shrink-0 cursor-pointer"
                        >
                          <MoveRight className="w-3.5 h-3.5" />
                        </button>
                      </div>

                      {isMobileMoveOpen && (
                        <div className="pt-1.5 border-t border-neutral-200/70 dark:border-white/10 flex flex-wrap gap-1">
                          {columns
                            .filter((targetCol) => targetCol.id !== col.id)
                            .map((targetCol) => (
                              <button
                                key={targetCol.id}
                                type="button"
                                onClick={() => {
                                  onMoveTask(evt.id, targetCol.patchOnDrop);
                                  setMobileMoveTaskId(null);
                                }}
                                className="px-2 py-1 rounded-lg bg-white dark:bg-neutral-800 border border-neutral-200/80 dark:border-white/10 text-[11px] font-semibold text-neutral-700 dark:text-neutral-200 hover:border-orange-500 cursor-pointer"
                              >
                                → {targetCol.title}
                              </button>
                            ))}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>

              {/* Quick Add Inside Column */}
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  const val = (columnInputs[col.id] || '').trim();
                  if (!val) return;
                  onQuickAddInColumn(val, col.patchOnDrop);
                  setColumnInputs((prev) => ({ ...prev, [col.id]: '' }));
                }}
                className="flex items-center gap-1.5 pt-1"
              >
                <input
                  type="text"
                  value={columnInputs[col.id] || ''}
                  onChange={(e) =>
                    setColumnInputs((prev) => ({ ...prev, [col.id]: e.target.value }))
                  }
                  placeholder={isZh ? '+ 添加卡片...' : '+ Add card...'}
                  className="flex-1 rounded-xl border border-black/[0.08] dark:border-white/[0.08] bg-[#F2F2F7] dark:bg-[#2C2C2E] px-2.5 py-1.5 text-base sm:text-xs focus:outline-none focus:border-[var(--ios-accent)]"
                />
                <button
                  type="submit"
                  className="p-1.5 rounded-xl bg-neutral-100 dark:bg-white/10 hover:bg-orange-500 hover:text-white text-neutral-600 dark:text-neutral-300 transition-colors cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                </button>
              </form>
            </div>
          );
        })}
      </div>
    </div>
  );
};

// ============================================================================
// TickTick Pro 7-Day Timebox Timeline Scheduler
// ============================================================================

interface TickTickTimelineViewProps {
  tasks: CalendarEvent[];
  categories: EventCategory[];
  language: Language;
  todayStr: string;
  onScheduleTask: (taskId: string, dateStr: string, startTime?: string, estimatedMinutes?: number) => void;
  onUnscheduleTask: (taskId: string) => void;
  onToggleComplete: (evt: CalendarEvent) => void;
  onInspectTask: (evt: CalendarEvent) => void;
  onNavigateToDate?: (dateStr: string) => void;
}

export const TickTickTimelineView: React.FC<TickTickTimelineViewProps> = ({
  tasks,
  categories,
  language,
  todayStr,
  onScheduleTask,
  onUnscheduleTask,
  onToggleComplete,
  onInspectTask,
  onNavigateToDate,
}) => {
  const tt = getTickTickLabels(language);
  const isZh = language === 'zh-CN' || language === 'zh-TW';

  const [timelineLayout, setTimelineLayout] = useState<'hourly' | 'week'>('hourly');
  const [weekAnchorStr, setWeekAnchorStr] = useState(todayStr);
  const [selectedSlotDate, setSelectedSlotDate] = useState(todayStr);
  const [selectedSlotHour, setSelectedSlotHour] = useState('09:00');
  const [draggedTaskId, setDraggedTaskId] = useState<string | null>(null);
  const hourlyScrollRef = useRef<HTMLDivElement>(null);
  const eightAmRowRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (timelineLayout !== 'hourly') return;
    const el = hourlyScrollRef.current;
    const row = eightAmRowRef.current;
    if (el && row) {
      el.scrollTop = Math.max(0, row.offsetTop - 8);
    }
  }, [timelineLayout, selectedSlotDate]);

  const catMap = useMemo(() => {
    const m = new Map<string, EventCategory>();
    categories.forEach((c) => m.set(c.id, c));
    return m;
  }, [categories]);

  const sevenDays = useMemo(
    () =>
      Array.from({ length: 7 }).map((_, i) => {
        const dStr = addDaysToDateStr(weekAnchorStr, i);
        const dObj = parseDate(dStr);
        const weekdayNames = isZh
          ? ['周日', '周一', '周二', '周三', '周四', '周五', '周六']
          : ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
        return {
          dateStr: dStr,
          dayNum: dStr.slice(8),
          monthDay: dStr.slice(5),
          weekday: weekdayNames[dObj.getDay()],
          isToday: dStr === todayStr,
        };
      }),
    [weekAnchorStr, todayStr, isZh]
  );

  const unscheduledTasks = useMemo(
    () => tasks.filter((t) => !t.isCompleted && !t.isWontDo && !t.startDate),
    [tasks]
  );

  const scheduledForDate = (dStr: string) =>
    tasks.filter((t) => !t.isWontDo && t.startDate === dStr);

  const selectedDayTasks = useMemo(
    () => scheduledForDate(selectedSlotDate),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [tasks, selectedSlotDate]
  );

  const allDaySelectedTasks = useMemo(
    () => selectedDayTasks.filter((t) => t.isAllDay || !t.startTime),
    [selectedDayTasks]
  );

  const tasksByHour = useMemo(() => {
    const map = new Map<number, CalendarEvent[]>();
    for (let h = 0; h < 24; h++) map.set(h, []);
    for (const item of selectedDayTasks) {
      if (item.isAllDay || !item.startTime) continue;
      const hourNum = Math.max(0, Math.min(23, parseInt(item.startTime.split(':')[0], 10) || 0));
      map.get(hourNum)!.push(item);
    }
    return map;
  }, [selectedDayTasks]);

  const hours24 = useMemo(() => Array.from({ length: 24 }, (_, i) => i), []);

  return (
    <div className="space-y-3.5">
      {/* Timeline Controls */}
      <div className="rounded-3xl bg-white dark:bg-[#1C1C1E] [.amoled-mode_&]:bg-neutral-950 border border-black/[0.06] dark:border-white/[0.08] p-3 sm:p-4 flex flex-wrap items-center justify-between gap-2.5">
        <div className="flex items-center gap-2 flex-wrap">
          <div className="inline-flex rounded-xl border border-neutral-200/80 dark:border-white/10 p-0.5 bg-neutral-100/80 dark:bg-white/5">
            <button
              type="button"
              onClick={() => setTimelineLayout('hourly')}
              className={`px-2.5 py-1 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                timelineLayout === 'hourly'
                  ? 'bg-white dark:bg-neutral-800 text-orange-600 dark:text-orange-400 shadow-xs'
                  : 'text-neutral-500 hover:text-neutral-900 dark:hover:text-white'
              }`}
            >
              {isZh ? '24h 日程轴' : '00–23h'}
            </button>
            <button
              type="button"
              onClick={() => setTimelineLayout('week')}
              className={`px-2.5 py-1 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                timelineLayout === 'week'
                  ? 'bg-white dark:bg-neutral-800 text-orange-600 dark:text-orange-400 shadow-xs'
                  : 'text-neutral-500 hover:text-neutral-900 dark:hover:text-white'
              }`}
            >
              {isZh ? '7日概览' : '7-Day'}
            </button>
          </div>

          <div className="inline-flex items-center rounded-xl border border-neutral-200/80 dark:border-white/10 p-0.5 bg-neutral-50/70 dark:bg-white/5">
            <button
              type="button"
              onClick={() => {
                if (timelineLayout === 'hourly') {
                  setSelectedSlotDate((d) => addDaysToDateStr(d, -1));
                } else {
                  setWeekAnchorStr((d) => addDaysToDateStr(d, -7));
                }
              }}
              className="p-1.5 rounded-lg hover:bg-white dark:hover:bg-white/10 cursor-pointer"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => {
                setWeekAnchorStr(todayStr);
                setSelectedSlotDate(todayStr);
              }}
              className="px-2.5 py-1 text-xs font-bold tabular-nums cursor-pointer"
            >
              {timelineLayout === 'hourly'
                ? selectedSlotDate === todayStr
                  ? `${isZh ? '今天' : 'Today'} · ${selectedSlotDate.slice(5)}`
                  : selectedSlotDate
                : `${sevenDays[0].monthDay} ~ ${sevenDays[6].monthDay}`}
            </button>
            <button
              type="button"
              onClick={() => {
                if (timelineLayout === 'hourly') {
                  setSelectedSlotDate((d) => addDaysToDateStr(d, 1));
                } else {
                  setWeekAnchorStr((d) => addDaysToDateStr(d, 7));
                }
              }}
              className="p-1.5 rounded-lg hover:bg-white dark:hover:bg-white/10 cursor-pointer"
            >
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>
        </div>

        <div className="flex items-center gap-2 text-xs">
          <input
            type="date"
            value={selectedSlotDate}
            onChange={(e) => setSelectedSlotDate(e.target.value)}
            className="rounded-xl border border-black/[0.08] dark:border-white/[0.08] bg-[#F2F2F7] dark:bg-[#2C2C2E] px-2.5 py-1 text-base sm:text-xs tabular-nums"
          />
          <input
            type="time"
            value={selectedSlotHour}
            onChange={(e) => setSelectedSlotHour(e.target.value)}
            className="rounded-xl border border-black/[0.08] dark:border-white/[0.08] bg-[#F2F2F7] dark:bg-[#2C2C2E] px-2 py-1 text-base sm:text-xs tabular-nums"
          />
        </div>
      </div>

      {timelineLayout === 'hourly' ? (
        <div className="rounded-3xl bg-white dark:bg-[#1C1C1E] [.amoled-mode_&]:bg-neutral-950 border border-black/[0.06] dark:border-white/[0.08] overflow-hidden">
          {/* All-Day & Unscheduled Quick Header */}
          <div className="px-4 py-2.5 border-b border-neutral-200/70 dark:border-white/10 flex items-center justify-between gap-2 bg-neutral-50/60 dark:bg-white/[0.02]">
            <span className="text-xs font-bold text-neutral-600 dark:text-neutral-300">
              {isZh ? '全天事项' : 'All-Day'} ({allDaySelectedTasks.length})
            </span>
            {onNavigateToDate && (
              <button
                type="button"
                onClick={() => onNavigateToDate(selectedSlotDate)}
                className="text-[11px] font-semibold text-orange-600 dark:text-orange-400 inline-flex items-center gap-1 cursor-pointer"
              >
                <span>{isZh ? '在日历查看' : 'Calendar'}</span>
                <ArrowUpRight className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
          {allDaySelectedTasks.length > 0 && (
            <div className="px-4 py-2 border-b border-neutral-200/70 dark:border-white/10 flex flex-col gap-1.5">
              {allDaySelectedTasks.map((evt) => {
                const cat = catMap.get(evt.categoryId);
                return (
                  <div
                    key={evt.id}
                    className="rounded-xl border border-neutral-200/80 dark:border-white/10 bg-neutral-50/70 dark:bg-white/[0.03] px-3 py-2 flex items-center justify-between gap-2"
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <button
                        type="button"
                        onClick={() => onToggleComplete(evt)}
                        className="text-neutral-400 hover:text-orange-500 shrink-0 cursor-pointer"
                      >
                        {evt.isCompleted ? (
                          <CheckCircle2 className="w-4 h-4 text-emerald-500" />
                        ) : (
                          <Circle className="w-4 h-4" />
                        )}
                      </button>
                      <button
                        type="button"
                        onClick={() => onInspectTask(evt)}
                        className={`text-xs font-semibold truncate text-left cursor-pointer ${
                          evt.isCompleted
                            ? 'line-through text-neutral-400'
                            : 'text-neutral-900 dark:text-neutral-100'
                        }`}
                      >
                        {evt.title}
                      </button>
                    </div>
                    <span
                      className="w-2 h-2 rounded-full shrink-0"
                      style={{ backgroundColor: cat?.color || '#F57C00' }}
                    />
                  </div>
                );
              })}
            </div>
          )}

          {/* 00:00 – 23:00 Hourly Vertical Scroll Timeline (Auto-scrolls to 08:00) */}
          <div
            ref={hourlyScrollRef}
            className="max-h-[460px] overflow-y-auto divide-y divide-neutral-100 dark:divide-white/[0.06]"
          >
            {hours24.map((hour) => {
              const hourLabel = `${String(hour).padStart(2, '0')}:00`;
              const slotItems = tasksByHour.get(hour) || [];
              const isEightAm = hour === 8;
              return (
                <div
                  key={hourLabel}
                  ref={isEightAm ? eightAmRowRef : undefined}
                  onDragOver={(e) => e.preventDefault()}
                  onDrop={(e) => {
                    e.preventDefault();
                    if (draggedTaskId) {
                      onScheduleTask(draggedTaskId, selectedSlotDate, hourLabel, 45);
                      setDraggedTaskId(null);
                    }
                  }}
                  className={`flex items-start gap-3 px-3.5 py-2.5 min-h-[52px] transition-colors ${
                    isEightAm ? 'bg-orange-500/[0.03]' : ''
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => setSelectedSlotHour(hourLabel)}
                    className={`w-12 shrink-0 text-left text-[11px] font-mono tabular-nums pt-0.5 cursor-pointer ${
                      selectedSlotHour.startsWith(String(hour).padStart(2, '0'))
                        ? 'font-bold text-orange-600 dark:text-orange-400'
                        : 'text-neutral-400 dark:text-neutral-500'
                    }`}
                  >
                    {hourLabel}
                  </button>

                  {/* Concurrent tasks in the same hour stack cleanly vertically via flex-col gap-1.5 */}
                  <div className="flex-1 min-w-0 flex flex-col gap-1.5">
                    {slotItems.map((evt) => {
                      const cat = catMap.get(evt.categoryId);
                      const dur = evt.estimatedMinutes || (evt.estimatedPomodoros || 1) * 25;
                      return (
                        <div
                          key={evt.id}
                          draggable
                          onDragStart={() => setDraggedTaskId(evt.id)}
                          onDragEnd={() => setDraggedTaskId(null)}
                          className="rounded-xl border border-neutral-200/80 dark:border-white/10 bg-neutral-50/90 dark:bg-white/[0.04] px-3 py-2 flex items-center justify-between gap-2 cursor-grab"
                        >
                          <div className="flex items-center gap-2 min-w-0">
                            <button
                              type="button"
                              onClick={() => onToggleComplete(evt)}
                              className="text-neutral-400 hover:text-orange-500 shrink-0 cursor-pointer"
                            >
                              {evt.isCompleted ? (
                                <CheckCircle2 className="w-4 h-4 text-emerald-500" />
                              ) : (
                                <Circle className="w-4 h-4" />
                              )}
                            </button>
                            <button
                              type="button"
                              onClick={() => onInspectTask(evt)}
                              className={`text-xs font-bold truncate text-left cursor-pointer ${
                                evt.isCompleted
                                  ? 'line-through text-neutral-400'
                                  : 'text-neutral-900 dark:text-neutral-100'
                              }`}
                            >
                              {evt.title}
                            </button>
                          </div>
                          <div className="flex items-center gap-2 text-[10px] text-neutral-500 tabular-nums shrink-0">
                            <span
                              className="w-2 h-2 rounded-full"
                              style={{ backgroundColor: cat?.color || '#F57C00' }}
                            />
                            <span>{evt.startTime} · {dur}m</span>
                            <button
                              type="button"
                              onClick={() => onUnscheduleTask(evt.id)}
                              className="text-neutral-400 hover:text-rose-500 cursor-pointer"
                            >
                              {isZh ? '撤回' : 'Unset'}
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      ) : (
        /* 7-Day Horizontal Timeline Grid */
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-7 gap-3">
          {sevenDays.map((day) => {
            const dayItems = scheduledForDate(day.dateStr).sort((a, b) =>
              (a.startTime || '23:59').localeCompare(b.startTime || '23:59')
            );
            const totalMinutes = dayItems.reduce(
              (sum, item) => sum + (item.estimatedMinutes || (item.estimatedPomodoros || 1) * 25),
              0
            );

            return (
              <div
                key={day.dateStr}
                onDragOver={(e) => e.preventDefault()}
                onDrop={(e) => {
                  e.preventDefault();
                  if (draggedTaskId) {
                    onScheduleTask(draggedTaskId, day.dateStr, selectedSlotHour, 45);
                    setDraggedTaskId(null);
                  }
                }}
                className={`rounded-3xl border p-3 flex flex-col gap-2.5 min-h-[200px] ${
                  day.isToday
                    ? 'border-orange-500/60 bg-orange-500/[0.03]'
                    : 'border-black/[0.06] dark:border-white/[0.08] bg-white dark:bg-[#1C1C1E] [.amoled-mode_&]:bg-neutral-950'
                }`}
              >
                <div className="flex items-center justify-between gap-1 pb-2 border-b border-neutral-200/70 dark:border-white/10">
                  <div>
                    <div className="text-xs font-extrabold text-neutral-900 dark:text-neutral-100 tabular-nums">
                      {day.weekday} · {day.monthDay}
                    </div>
                    <div className="text-[11px] text-neutral-400 tabular-nums">
                      {dayItems.length} {isZh ? '项' : 'tasks'} · {totalMinutes}m
                    </div>
                  </div>
                  {onNavigateToDate && (
                    <button
                      type="button"
                      onClick={() => onNavigateToDate(day.dateStr)}
                      title={isZh ? '打开日历当日视图' : 'Open in Calendar'}
                      className="p-1.5 rounded-lg text-neutral-400 hover:text-orange-500 hover:bg-neutral-100 dark:hover:bg-white/10 cursor-pointer"
                    >
                      <ArrowUpRight className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>

                <div className="flex-1 flex flex-col gap-1.5">
                  {dayItems.length === 0 ? (
                    <div className="py-8 text-center text-[11px] text-neutral-400">
                      {isZh ? '空闲时段' : 'Open slot'}
                    </div>
                  ) : (
                    dayItems.map((evt) => {
                      const cat = catMap.get(evt.categoryId);
                      const dur = evt.estimatedMinutes || (evt.estimatedPomodoros || 1) * 25;
                      return (
                        <div
                          key={evt.id}
                          draggable
                          onDragStart={() => setDraggedTaskId(evt.id)}
                          onDragEnd={() => setDraggedTaskId(null)}
                          className="rounded-2xl border border-neutral-200/80 dark:border-white/10 bg-neutral-50/70 dark:bg-white/[0.03] p-2.5 space-y-1.5 cursor-grab"
                        >
                          <div className="flex items-start gap-1.5">
                            <button
                              type="button"
                              onClick={() => onToggleComplete(evt)}
                              className="mt-0.5 text-neutral-400 hover:text-orange-500 shrink-0 cursor-pointer"
                            >
                              {evt.isCompleted ? (
                                <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500" />
                              ) : (
                                <Circle className="w-3.5 h-3.5" />
                              )}
                            </button>
                            <button
                              type="button"
                              onClick={() => onInspectTask(evt)}
                              className={`flex-1 text-left text-xs font-bold leading-snug cursor-pointer ${
                                evt.isCompleted
                                  ? 'line-through text-neutral-400'
                                  : 'text-neutral-900 dark:text-neutral-100'
                              }`}
                            >
                              {evt.title}
                            </button>
                          </div>

                          <div className="flex items-center justify-between text-[10px] text-neutral-500 tabular-nums">
                            <span className="inline-flex items-center gap-1">
                              <span
                                className="w-2 h-2 rounded-full"
                                style={{ backgroundColor: cat?.color || '#F57C00' }}
                              />
                              {evt.startTime || (isZh ? '全天' : 'All day')} · {dur}m
                            </span>
                            <button
                              type="button"
                              onClick={() => onUnscheduleTask(evt.id)}
                              title={isZh ? '移回收集箱' : 'Return to Inbox'}
                              className="text-neutral-400 hover:text-rose-500 cursor-pointer"
                            >
                              {isZh ? '撤回' : 'Unset'}
                            </button>
                          </div>
                        </div>
                      );
                    })
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Unscheduled Inbox Tray */}
      <div className="rounded-3xl bg-white dark:bg-[#1C1C1E] [.amoled-mode_&]:bg-neutral-950 border border-black/[0.06] dark:border-white/[0.08] p-4 space-y-3">
        <div className="flex items-center justify-between">
          <h3 className="text-xs font-extrabold text-neutral-800 dark:text-neutral-200 flex items-center gap-1.5">
            <Inbox className="w-4 h-4 text-orange-500" />
            <span>{tt.unscheduledTray}</span>
            <span className="text-neutral-400 tabular-nums">({unscheduledTasks.length})</span>
          </h3>
        </div>

        {unscheduledTasks.length === 0 ? (
          <p className="text-xs text-neutral-400 py-3">
            {isZh ? '所有任务均已安排日期，收集箱已清空。' : 'Inbox tasks are all scheduled!'}
          </p>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
            {unscheduledTasks.map((evt) => (
              <div
                key={evt.id}
                draggable
                onDragStart={() => setDraggedTaskId(evt.id)}
                onDragEnd={() => setDraggedTaskId(null)}
                className="rounded-2xl border border-neutral-200/80 dark:border-white/10 bg-neutral-50/60 dark:bg-white/[0.03] p-3 flex items-center justify-between gap-2 cursor-grab"
              >
                <button
                  type="button"
                  onClick={() => onInspectTask(evt)}
                  className="text-xs font-semibold text-neutral-800 dark:text-neutral-100 truncate text-left flex-1 cursor-pointer"
                >
                  {evt.title}
                </button>
                <button
                  type="button"
                  onClick={() =>
                    onScheduleTask(
                      evt.id,
                      selectedSlotDate,
                      selectedSlotHour,
                      evt.estimatedMinutes || 30
                    )
                  }
                  className="px-2.5 py-1 rounded-xl bg-orange-500/12 hover:bg-orange-500 hover:text-white text-orange-600 dark:text-orange-300 text-[11px] font-bold flex items-center gap-1 shrink-0 transition-colors cursor-pointer whitespace-nowrap"
                >
                  <Calendar className="w-3 h-3" />
                  <Clock className="w-3 h-3" />
                  <span>{selectedSlotDate.slice(5)}</span>
                </button>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};
