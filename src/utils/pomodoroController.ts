import { useEffect, useState } from 'react';
import { ambientAudio } from './ambientAudio';
import { toDateString } from './dateUtils';
import {
  FOCUS_UPDATED_EVENT,
  loadFocusPrefs,
  loadFocusSessions,
  recordFocusSession,
} from './focusStorage';
import {
  ACTIVE_POMODORO_STATE_ID,
  ActivePomodoroTimerState,
  loadActivePomodoroTimerIdb,
  saveActivePomodoroTimerIdb,
} from './offlineDb';
import { AmbientSoundType } from '../types/calendar';

export type PomoMode = 'work' | 'short_break' | 'long_break';

export interface PomodoroSnapshot {
  mode: PomoMode;
  isRunning: boolean;
  endTime: number | null;
  durationSeconds: number;
  remainingSeconds: number;
  taskId?: string;
  taskTitle?: string;
  customWorkMinutes: number;
  ambientSound: AmbientSoundType;
  ambientVolume: number;
  strictMode: boolean;
  todayMinutes: number;
  todayCount: number;
}

const listeners = new Set<() => void>();
const completionHandlers = new Set<(taskId?: string) => void>();

let initialized = false;
let hydratingPromise: Promise<void> | null = null;
let tickIntervalId: number | null = null;
let lastSettledToken: number | null = null;

function computeTodayFocusTotals(): { todayMinutes: number; todayCount: number } {
  const todayStr = toDateString(new Date());
  const workToday = loadFocusSessions().filter(
    (s) => s.mode === 'work' && toDateString(new Date(s.completedAt)) === todayStr
  );
  return {
    todayMinutes: workToday.reduce((sum, s) => sum + (s.durationMinutes || 0), 0),
    todayCount: workToday.length,
  };
}

function createInitialSnapshot(): PomodoroSnapshot {
  const prefs = loadFocusPrefs();
  const workMins = prefs.workDuration || 25;
  const { todayMinutes, todayCount } = computeTodayFocusTotals();
  return {
    mode: 'work',
    isRunning: false,
    endTime: null,
    durationSeconds: workMins * 60,
    remainingSeconds: workMins * 60,
    taskId: undefined,
    taskTitle: undefined,
    customWorkMinutes: workMins,
    ambientSound: prefs.ambientSound || 'none',
    ambientVolume: prefs.ambientVolume || 0.5,
    strictMode: Boolean(prefs.strictMode),
    todayMinutes,
    todayCount,
  };
}

let state: PomodoroSnapshot = createInitialSnapshot();

function emit() {
  listeners.forEach((fn) => {
    try {
      fn();
    } catch {}
  });
}

function getDurationForMode(mode: PomoMode, customWorkMins: number): number {
  const prefs = loadFocusPrefs();
  if (mode === 'work') return Math.max(1, customWorkMins) * 60;
  if (mode === 'short_break') return Math.max(1, prefs.shortBreakDuration || 5) * 60;
  return Math.max(1, prefs.longBreakDuration || 15) * 60;
}

function persistStateToIdb(next: PomodoroSnapshot, settledEndTime?: number | null) {
  const payload: ActivePomodoroTimerState = {
    id: ACTIVE_POMODORO_STATE_ID,
    recordType: 'timer_state',
    endTime: next.endTime,
    mode: next.mode,
    durationSeconds: next.durationSeconds,
    remainingOnPauseSeconds: next.remainingSeconds,
    isRunning: next.isRunning,
    taskId: next.taskId,
    taskTitle: next.taskTitle,
    customWorkMinutes: next.customWorkMinutes,
    settledEndTime: settledEndTime ?? lastSettledToken,
    updatedAt: Date.now(),
  };
  void saveActivePomodoroTimerIdb(payload);
}

function syncAudio(next: PomodoroSnapshot) {
  if (next.isRunning && next.ambientSound !== 'none') {
    ambientAudio.setSound(next.ambientSound, next.ambientVolume);
  } else {
    ambientAudio.stop();
  }
}

function settleCompletionIdempotent(settlementToken: number, fromUserSkip = false) {
  if (lastSettledToken === settlementToken && !fromUserSkip) {
    return;
  }
  lastSettledToken = settlementToken;

  const finishedMode = state.mode;
  const finishedMins = Math.max(1, Math.round(state.durationSeconds / 60));
  const finishedTaskId = state.taskId;
  const finishedTaskTitle = state.taskTitle;

  ambientAudio.playGong();

  if (finishedMode === 'work') {
    recordFocusSession({
      taskId: finishedTaskId,
      taskTitle: finishedTaskTitle,
      durationMinutes: finishedMins,
      mode: 'work',
      kind: 'pomodoro',
      completedAt: fromUserSkip ? Date.now() : settlementToken,
    });
    completionHandlers.forEach((cb) => {
      try {
        cb(finishedTaskId);
      } catch {}
    });
  }

  const prefs = loadFocusPrefs();
  const { todayMinutes, todayCount } = computeTodayFocusTotals();
  let nextMode: PomoMode = 'work';
  if (finishedMode === 'work') {
    nextMode =
      todayCount > 0 && todayCount % (prefs.longBreakInterval || 4) === 0
        ? 'long_break'
        : 'short_break';
  }
  const nextDur = getDurationForMode(nextMode, state.customWorkMinutes);
  state = {
    ...state,
    mode: nextMode,
    isRunning: false,
    endTime: null,
    durationSeconds: nextDur,
    remainingSeconds: nextDur,
    todayMinutes,
    todayCount,
  };
  stopTicker();
  syncAudio(state);
  persistStateToIdb(state, settlementToken);
  emit();
}

function recomputeInMemory() {
  if (!state.isRunning || !state.endTime) return;
  const rem = Math.max(0, Math.ceil((state.endTime - Date.now()) / 1000));
  if (rem <= 0) {
    settleCompletionIdempotent(state.endTime, false);
    return;
  }
  if (rem !== state.remainingSeconds) {
    state = { ...state, remainingSeconds: rem };
    emit();
  }
}

function ensureTicker() {
  if (typeof window === 'undefined') return;
  if (tickIntervalId !== null) return;
  tickIntervalId = window.setInterval(() => {
    recomputeInMemory();
  }, 1000);
}

function stopTicker() {
  if (typeof window === 'undefined') return;
  if (tickIntervalId !== null) {
    window.clearInterval(tickIntervalId);
    tickIntervalId = null;
  }
}

export async function ensurePomodoroInitialized(): Promise<void> {
  if (initialized) return;
  if (hydratingPromise) return hydratingPromise;

  hydratingPromise = (async () => {
    if (typeof window !== 'undefined') {
      window.addEventListener(FOCUS_UPDATED_EVENT, () => {
        const totals = computeTodayFocusTotals();
        if (
          totals.todayMinutes !== state.todayMinutes ||
          totals.todayCount !== state.todayCount
        ) {
          state = { ...state, ...totals };
          emit();
        }
      });
      const onVisibility = () => {
        if (document.visibilityState === 'visible') {
          const totals = computeTodayFocusTotals();
          state = { ...state, ...totals };
          recomputeInMemory();
          emit();
        }
      };
      document.addEventListener('visibilitychange', onVisibility);
      window.addEventListener('focus', onVisibility);
      window.addEventListener('app-data-restored', () => {
        const totals = computeTodayFocusTotals();
        state = { ...state, ...totals };
        emit();
      });
    }

    try {
      const saved = await loadActivePomodoroTimerIdb();
      if (saved) {
        lastSettledToken = saved.settledEndTime ?? null;
        const customMins = Math.min(120, Math.max(1, saved.customWorkMinutes || state.customWorkMinutes));
        const mode = saved.mode || 'work';
        const dur = Math.max(60, saved.durationSeconds || getDurationForMode(mode, customMins));
        if (saved.isRunning && typeof saved.endTime === 'number' && saved.endTime > 0) {
          if (saved.endTime <= Date.now()) {
            state = {
              ...state,
              mode,
              durationSeconds: dur,
              customWorkMinutes: customMins,
              taskId: saved.taskId,
              taskTitle: saved.taskTitle,
              endTime: saved.endTime,
              isRunning: true,
              remainingSeconds: 0,
            };
            if (saved.settledEndTime !== saved.endTime) {
              settleCompletionIdempotent(saved.endTime, false);
            } else {
              state = {
                ...state,
                isRunning: false,
                endTime: null,
                remainingSeconds: dur,
              };
            }
          } else {
            const rem = Math.max(1, Math.ceil((saved.endTime - Date.now()) / 1000));
            state = {
              ...state,
              mode,
              durationSeconds: dur,
              remainingSeconds: rem,
              endTime: saved.endTime,
              isRunning: true,
              customWorkMinutes: customMins,
              taskId: saved.taskId,
              taskTitle: saved.taskTitle,
            };
            ensureTicker();
            syncAudio(state);
          }
        } else {
          const rem = Math.max(
            0,
            Math.min(dur, saved.remainingOnPauseSeconds || dur)
          );
          state = {
            ...state,
            mode,
            durationSeconds: dur,
            remainingSeconds: rem,
            endTime: null,
            isRunning: false,
            customWorkMinutes: customMins,
            taskId: saved.taskId,
            taskTitle: saved.taskTitle,
          };
        }
      }
    } catch {
      // ignore hydration errors
    } finally {
      const totals = computeTodayFocusTotals();
      state = { ...state, ...totals };
      initialized = true;
      emit();
    }
  })();

  return hydratingPromise;
}

export const pomodoroController = {
  getSnapshot(): PomodoroSnapshot {
    return state;
  },

  subscribe(listener: () => void): () => void {
    listeners.add(listener);
    void ensurePomodoroInitialized();
    return () => {
      listeners.delete(listener);
    };
  },

  onWorkSessionComplete(cb: (taskId?: string) => void): () => void {
    completionHandlers.add(cb);
    return () => {
      completionHandlers.delete(cb);
    };
  },

  start(taskOverride?: { id?: string; title?: string }) {
    const baseRem = state.remainingSeconds > 0 ? state.remainingSeconds : state.durationSeconds;
    const endTime = Date.now() + baseRem * 1000;
    state = {
      ...state,
      isRunning: true,
      endTime,
      remainingSeconds: baseRem,
      taskId: taskOverride?.id !== undefined ? taskOverride.id : state.taskId,
      taskTitle: taskOverride?.title !== undefined ? taskOverride.title : state.taskTitle,
    };
    ensureTicker();
    syncAudio(state);
    persistStateToIdb(state);
    emit();
  },

  pause() {
    if (!state.isRunning) return;
    const rem = state.endTime
      ? Math.max(0, Math.ceil((state.endTime - Date.now()) / 1000))
      : state.remainingSeconds;
    state = {
      ...state,
      isRunning: false,
      endTime: null,
      remainingSeconds: rem,
    };
    stopTicker();
    syncAudio(state);
    persistStateToIdb(state);
    emit();
  },

  toggleStartPause() {
    if (state.isRunning) this.pause();
    else this.start();
  },

  reset() {
    if (state.isRunning && state.strictMode) return;
    const dur = getDurationForMode(state.mode, state.customWorkMinutes);
    state = {
      ...state,
      isRunning: false,
      endTime: null,
      durationSeconds: dur,
      remainingSeconds: dur,
    };
    stopTicker();
    syncAudio(state);
    persistStateToIdb(state);
    emit();
  },

  switchMode(mode: PomoMode) {
    if (state.isRunning && state.strictMode) return;
    const dur = getDurationForMode(mode, state.customWorkMinutes);
    state = {
      ...state,
      mode,
      isRunning: false,
      endTime: null,
      durationSeconds: dur,
      remainingSeconds: dur,
    };
    stopTicker();
    syncAudio(state);
    persistStateToIdb(state);
    emit();
  },

  setCustomWorkMinutes(mins: number) {
    const clamped = Math.min(120, Math.max(1, Math.round(mins)));
    const nextDur = clamped * 60;
    state = {
      ...state,
      mode: 'work',
      isRunning: false,
      endTime: null,
      customWorkMinutes: clamped,
      durationSeconds: nextDur,
      remainingSeconds: nextDur,
    };
    stopTicker();
    syncAudio(state);
    persistStateToIdb(state);
    emit();
  },

  bindTask(taskId?: string, taskTitle?: string) {
    state = {
      ...state,
      taskId,
      taskTitle,
    };
    persistStateToIdb(state);
    emit();
  },

  setAmbientSound(sound: AmbientSoundType) {
    state = { ...state, ambientSound: sound };
    syncAudio(state);
    emit();
  },

  setAmbientVolume(vol: number) {
    state = { ...state, ambientVolume: Math.min(1, Math.max(0.05, vol)) };
    syncAudio(state);
    emit();
  },

  setStrictMode(strict: boolean) {
    state = { ...state, strictMode: strict };
    emit();
  },

  completeNow() {
    if (state.isRunning && state.strictMode) return;
    const token = state.endTime || Date.now();
    settleCompletionIdempotent(token, true);
  },
};

export function usePomodoroTimerState(): PomodoroSnapshot {
  const [snap, setSnap] = useState<PomodoroSnapshot>(() => pomodoroController.getSnapshot());
  useEffect(() => {
    setSnap(pomodoroController.getSnapshot());
    return pomodoroController.subscribe(() => {
      setSnap(pomodoroController.getSnapshot());
    });
  }, []);
  return snap;
}
