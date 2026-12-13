import { CalendarEvent, EventCategory, AppSettings, Language } from '../types/calendar';
import { detectSystemLanguage } from './i18n';

const STORAGE_KEYS = {
  EVENTS: 'smart_calendar_events_v2',
  CATEGORIES: 'smart_calendar_categories_v2',
  SETTINGS: 'smart_calendar_settings_v2',
  LAST_BACKUP_AT: 'smart_calendar_last_backup_at',
  FIRST_SEEN_AT: 'smart_calendar_first_seen_at',
};

const UNSAFE_JSON_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

function safeParseJson<T = unknown>(raw: string): T | null {
  try {
    return JSON.parse(raw, (key, value) => (UNSAFE_JSON_KEYS.has(key) ? undefined : value)) as T;
  } catch {
    return null;
  }
}

export function readStorageJson<T>(key: string, validator?: (val: unknown) => val is T): T | null {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return null;
    const parsed = safeParseJson<unknown>(raw);
    if (parsed === null) return null;
    if (validator && !validator(parsed)) return null;
    return parsed as T;
  } catch {
    return null;
  }
}

export function writeStorageJson(key: string, value: unknown): boolean {
  try {
    localStorage.setItem(key, JSON.stringify(value));
    return true;
  } catch {
    return false;
  }
}

export const DEFAULT_ACCENT_COLOR = '#F57C00';

export const ACCENT_PALETTES = [
  { name: 'System Blue', color: '#007AFF', bgClass: 'bg-[#007AFF]' },
  { name: 'Warm Orange', color: '#F57C00', bgClass: 'bg-orange-500' },
  { name: 'Emerald Green', color: '#059669', bgClass: 'bg-emerald-600' },
  { name: 'Ocean Blue', color: '#2563EB', bgClass: 'bg-blue-600' },
  { name: 'Royal Purple', color: '#7C3AED', bgClass: 'bg-purple-600' },
  { name: 'Rose Red', color: '#E11D48', bgClass: 'bg-rose-600' },
  { name: 'Teal Mint', color: '#0D9488', bgClass: 'bg-teal-600' },
  { name: 'Amber Gold', color: '#D97706', bgClass: 'bg-amber-600' },
  { name: 'Slate Gray', color: '#475569', bgClass: 'bg-slate-600' },
];

export const DEFAULT_CATEGORIES: EventCategory[] = [
  { id: 'cat-personal', name: 'Personal', color: '#2563EB', isDefault: true },
  { id: 'cat-work', name: 'Work', color: '#F57C00', isDefault: true },
  { id: 'cat-family', name: 'Family', color: '#059669', isDefault: true },
  { id: 'cat-health', name: 'Health & Fitness', color: '#E11D48', isDefault: true },
  { id: 'cat-reminder', name: 'Reminders', color: '#7C3AED', isDefault: true },
  { id: 'cat-birthday', name: 'Birthdays', color: '#DB2777', isDefault: true },
];

export function getCategoryDisplayName(cat: EventCategory, lang: Language): string {
  if (!cat.isDefault) return cat.name;
  if (lang === 'zh-CN') {
    switch (cat.id) {
      case 'cat-personal': return '个人与生活';
      case 'cat-work': return '工作与办公';
      case 'cat-family': return '家庭与亲友';
      case 'cat-health': return '运动与健康';
      case 'cat-reminder': return '待办提醒';
      case 'cat-birthday': return '生日纪念';
    }
  }
  if (lang === 'zh-TW') {
    switch (cat.id) {
      case 'cat-personal': return '個人與生活';
      case 'cat-work': return '工作與辦公';
      case 'cat-family': return '家庭與親友';
      case 'cat-health': return '運動與健康';
      case 'cat-reminder': return '待辦提醒';
      case 'cat-birthday': return '生日紀念';
    }
  }
  return cat.name;
}

export const DEFAULT_SETTINGS: AppSettings = {
  language: detectSystemLanguage(),
  themeMode: 'system',
  accentColor: DEFAULT_ACCENT_COLOR,
  firstDayOfWeek: 1, // Monday
  use24HourFormat: true,
  defaultView: 'month',
  enableSoundAlerts: true,
  showHolidays: true,
  tvMode: false,
  enableChineseWorkdays: true,
  autoQueryOnlineHolidays: true,
  showWeekNumbers: true,
  enableHaptics: true,
  offlineMode: false,
  enableHolidayMorningReminder: true,
  enableSystemNotifications: true,
  worldClockMode: 'flip',
  calendarPageLayout: 'split',
  bgImagePosition: 'bottom',
};

export function loadEventsFromStorage(): CalendarEvent[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEYS.EVENTS);
    if (!raw) return [];
    const parsed = safeParseJson<unknown>(raw);
    return Array.isArray(parsed) ? (parsed as CalendarEvent[]) : [];
  } catch (e) {
    console.error('Failed to load events:', e);
    return [];
  }
}

export function saveEventsToStorage(events: CalendarEvent[]): boolean {
  try {
    localStorage.setItem(STORAGE_KEYS.EVENTS, JSON.stringify(events));
    return true;
  } catch (e) {
    console.error('Failed to save events:', e);
    return false;
  }
}

export function loadCategoriesFromStorage(): EventCategory[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEYS.CATEGORIES);
    if (!raw) return DEFAULT_CATEGORIES;
    const parsed = safeParseJson<unknown>(raw);
    return Array.isArray(parsed) && parsed.length > 0 ? (parsed as EventCategory[]) : DEFAULT_CATEGORIES;
  } catch (e) {
    console.error('Failed to load categories:', e);
    return DEFAULT_CATEGORIES;
  }
}

export function saveCategoriesToStorage(categories: EventCategory[]): boolean {
  try {
    localStorage.setItem(STORAGE_KEYS.CATEGORIES, JSON.stringify(categories));
    return true;
  } catch (e) {
    console.error('Failed to save categories:', e);
    return false;
  }
}

export function loadSettingsFromStorage(): AppSettings {
  try {
    const raw = localStorage.getItem(STORAGE_KEYS.SETTINGS);
    const systemLang = detectSystemLanguage();
    if (!raw) return { ...DEFAULT_SETTINGS, language: systemLang };
    const parsed = safeParseJson<Record<string, unknown>>(raw);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return { ...DEFAULT_SETTINGS, language: systemLang };
    }
    return {
      ...DEFAULT_SETTINGS,
      ...(parsed as Partial<AppSettings>),
      language: (parsed.language as Language) || systemLang,
    };
  } catch (e) {
    console.error('Failed to load settings:', e);
    return DEFAULT_SETTINGS;
  }
}

export function saveSettingsToStorage(settings: AppSettings): boolean {
  try {
    localStorage.setItem(STORAGE_KEYS.SETTINGS, JSON.stringify(settings));
    return true;
  } catch (e) {
    console.error('Failed to save settings:', e);
    return false;
  }
}

export function getFirstSeenTimestamp(): number {
  try {
    const raw = localStorage.getItem(STORAGE_KEYS.FIRST_SEEN_AT);
    if (raw) {
      const parsed = Number(raw);
      if (Number.isFinite(parsed) && parsed > 0) return parsed;
    }
    const now = Date.now();
    localStorage.setItem(STORAGE_KEYS.FIRST_SEEN_AT, String(now));
    return now;
  } catch {
    return Date.now();
  }
}

export function getLastBackupTimestamp(): number | null {
  try {
    const raw = localStorage.getItem(STORAGE_KEYS.LAST_BACKUP_AT);
    if (!raw) return null;
    const parsed = Number(raw);
    return Number.isFinite(parsed) && parsed > 0 ? parsed : null;
  } catch {
    return null;
  }
}

export function recordBackupTimestamp(ts: number = Date.now()): void {
  try {
    localStorage.setItem(STORAGE_KEYS.LAST_BACKUP_AT, String(ts));
  } catch {}
}

export function exportDatabaseBackup(): string {
  const nowTs = Date.now();
  recordBackupTimestamp(nowTs);
  const backup = {
    app: 'Calendar & Tasks',
    version: '2.0.0',
    exportedAt: new Date(nowTs).toISOString(),
    events: loadEventsFromStorage(),
    categories: loadCategoriesFromStorage(),
    settings: loadSettingsFromStorage(),
  };
  return JSON.stringify(backup, null, 2);
}

function sanitizeImportedEvent(raw: unknown): CalendarEvent | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const r = raw as Record<string, unknown>;
  const id = typeof r.id === 'string' && r.id.trim() ? r.id.trim().slice(0, 120) : '';
  const title = typeof r.title === 'string' ? r.title.trim().slice(0, 300) : '';
  const startDate = typeof r.startDate === 'string' && /^\d{4}-\d{2}-\d{2}/.test(r.startDate.trim())
    ? r.startDate.trim().slice(0, 10)
    : '';
  if (!id || !title || !startDate) return null;

  const endDate = typeof r.endDate === 'string' && /^\d{4}-\d{2}-\d{2}/.test(r.endDate.trim())
    ? r.endDate.trim().slice(0, 10)
    : startDate;

  const validRecurrence =
    r.recurrence === 'daily' ||
    r.recurrence === 'weekly' ||
    r.recurrence === 'monthly' ||
    r.recurrence === 'yearly'
      ? r.recurrence
      : 'none';
  const validReminder =
    r.reminder === 'at_time' ||
    r.reminder === '10m' ||
    r.reminder === '30m' ||
    r.reminder === '1h' ||
    r.reminder === '1d'
      ? r.reminder
      : 'none';

  const clean: CalendarEvent = {
    ...(r as unknown as CalendarEvent),
    id,
    title,
    startDate,
    endDate,
    categoryId:
      typeof r.categoryId === 'string' && r.categoryId.trim()
        ? r.categoryId.trim().slice(0, 80)
        : 'cat-personal',
    isAllDay: typeof r.isAllDay === 'boolean' ? r.isAllDay : Boolean(r.allDay),
    recurrence: validRecurrence,
    reminder: validReminder,
    createdAt: typeof r.createdAt === 'number' && Number.isFinite(r.createdAt) ? r.createdAt : Date.now(),
    updatedAt: typeof r.updatedAt === 'number' && Number.isFinite(r.updatedAt) ? r.updatedAt : Date.now(),
  };
  if (typeof r.description === 'string') clean.description = r.description.slice(0, 10000);
  if (typeof r.location === 'string') clean.location = r.location.slice(0, 400);
  if (Array.isArray(r.checklist)) {
    clean.checklist = r.checklist
      .filter((it): it is { id?: string; text?: string; completed?: boolean } =>
        Boolean(it && typeof it === 'object' && typeof (it as { text?: unknown }).text === 'string')
      )
      .slice(0, 100)
      .map((it, idx) => ({
        id: typeof it.id === 'string' && it.id.trim() ? it.id.trim().slice(0, 80) : `${id}_chk_${idx}`,
        text: (it.text || '').trim().slice(0, 300),
        completed: Boolean(it.completed),
      }));
  }
  return clean;
}

function sanitizeImportedCategory(raw: unknown): EventCategory | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const r = raw as Record<string, unknown>;
  const id = typeof r.id === 'string' && r.id.trim() ? r.id.trim().slice(0, 80) : '';
  const name = typeof r.name === 'string' && r.name.trim() ? r.name.trim().slice(0, 60) : '';
  const color = typeof r.color === 'string' && /^#[0-9a-fA-F]{3,8}$/.test(r.color.trim()) ? r.color.trim() : '#2563EB';
  if (!id || !name) return null;
  return {
    id,
    name,
    color,
    isDefault: Boolean(r.isDefault),
  };
}

export function importDatabaseBackup(jsonString: string): { success: boolean; eventCount: number; error?: string } {
  try {
    const data = safeParseJson<Record<string, unknown>>(jsonString);
    if (!data || typeof data !== 'object' || Array.isArray(data) || !Array.isArray(data.events)) {
      return { success: false, eventCount: 0, error: '无效的备份格式或缺少日程数组。' };
    }

    const sanitizedEvents: CalendarEvent[] = [];
    for (const rawEv of data.events) {
      const clean = sanitizeImportedEvent(rawEv);
      if (clean) sanitizedEvents.push(clean);
    }

    const savedEvents = saveEventsToStorage(sanitizedEvents);
    if (!savedEvents) {
      return {
        success: false,
        eventCount: 0,
        error: '浏览器本地存储空间不足，请尝试清理旧日程或使用全量离线压缩备份。',
      };
    }

    if (Array.isArray(data.categories) && data.categories.length > 0) {
      const sanitizedCats = data.categories
        .map(sanitizeImportedCategory)
        .filter((c): c is EventCategory => Boolean(c));
      if (sanitizedCats.length > 0) {
        saveCategoriesToStorage(sanitizedCats);
      }
    }

    if (data.settings && typeof data.settings === 'object' && !Array.isArray(data.settings)) {
      const current = loadSettingsFromStorage();
      const safeIncoming = data.settings as Partial<AppSettings>;
      saveSettingsToStorage({
        ...current,
        ...safeIncoming,
        language: safeIncoming.language || current.language,
      });
    }

    if (typeof window !== 'undefined') {
      try {
        window.dispatchEvent(new CustomEvent('app-data-restored'));
      } catch {}
    }

    return { success: true, eventCount: sanitizedEvents.length };
  } catch (e: unknown) {
    return {
      success: false,
      eventCount: 0,
      error: e instanceof Error ? e.message : 'Parse error',
    };
  }
}
