import React, { useState, useMemo, useEffect, useCallback, useRef } from 'react';
import { AppSettings, EventCategory, CalendarEvent, Language } from '../types/calendar';
import { getTranslation, getExtraLabels, isChineseLocale, isRtlLanguage } from '../utils/i18n';
import { toDateString } from '../utils/dateUtils';
import {
  DEFAULT_ACCENT_COLOR,
  ACCENT_PALETTES,
  exportDatabaseBackup,
  importDatabaseBackup,
  loadEventsFromStorage,
  loadCategoriesFromStorage,
  loadSettingsFromStorage,
  getFirstSeenTimestamp,
  getLastBackupTimestamp,
  recordBackupTimestamp,
  getCategoryDisplayName,
} from '../utils/storage';
import {
  autoLoadChineseHolidays,
  fetchChineseHolidaysOnline,
  getLatestAvailableHolidayYear,
} from '../utils/holidayCn';
import { syncRegionalHolidaysOnline } from '../utils/holidayParser';
import { triggerHaptic } from '../utils/haptics';
import { BACK_PRIORITY, useSystemBackLayer } from '../utils/systemBack';
import {
  saveFileToDevice,
  saveFileToChosenDirectory,
  pickFileFromDevice,
  formatLocalBackupFilename,
} from '../utils/fileTransfer';
import { copyTextToClipboardSafe } from '../utils/safeBackup';
import { generateIcsCalendar, parseIcsCalendar } from '../utils/icsExportImport';
import {
  getSystemNotificationPermission,
  requestSystemNotificationPermission,
  sendTestSystemNotification,
  getSystemNotifUi,
  SystemNotificationPermission,
} from '../utils/systemNotifications';
import {
  getOfflineStorageReport,
  requestPersistentStorage,
  exportFullVaultBackupBlob,
  importFullVaultBackup,
  OfflineStorageReport,
} from '../utils/offlineDb';
import {
  Palette,
  Globe,
  Sliders,
  FolderSync,
  Tag,
  Shield,
  WifiOff,
  Check,
  RefreshCw,
  Trash2,
  ChevronLeft,
  ChevronRight,
  ChevronDown,
  CalendarDays,
  Bell,
  Download,
  FolderDown,
  Upload,
  RotateCcw,
  Plus,
  AlertCircle,
  CheckSquare,
  Square,
  HardDrive,
} from 'lucide-react';
import { PushHeader, CircleCloseButton } from './IosNavChrome';

interface SettingsViewProps {
  settings: AppSettings;
  onUpdateSettings: (settings: AppSettings) => void;
  categories: EventCategory[];
  onUpdateCategories: (categories: EventCategory[]) => void;
  events: CalendarEvent[];
  onUpdateEvents: (events: CalendarEvent[]) => void;
  onResetSampleEvents: () => void;
  currentYear?: number;
  onBack?: () => void;
  onRefreshAll?: () => void;
  isRefreshingAll?: boolean;
}

type SettingsSection = 'preferences' | 'appearance' | 'language' | 'categories' | 'backup';
type MobileSettingsPanel = 'home' | SettingsSection;
type NoticeTone = 'success' | 'warning';

const LANGUAGES_LIST: { id: Language; label: string; nativeName: string; code: string }[] = [
  { id: 'zh-CN', label: '简体中文', nativeName: '简体中文', code: 'ZH-CN' },
  { id: 'zh-TW', label: '繁體中文', nativeName: '繁體中文', code: 'ZH-TW' },
  { id: 'en', label: 'English', nativeName: 'English', code: 'EN' },
  { id: 'ja', label: '日本語', nativeName: '日本語', code: 'JA' },
  { id: 'ko', label: '한국어', nativeName: '한국어', code: 'KO' },
  { id: 'fr', label: 'Français', nativeName: 'Français', code: 'FR' },
  { id: 'fa', label: 'فارسی', nativeName: 'فارسی', code: 'FA' },
  { id: 'mn', label: 'Монгол хэл', nativeName: 'Монгол', code: 'MN' },
  { id: 'ru', label: 'Русский', nativeName: 'Русский', code: 'RU' },
  { id: 'ug', label: 'ئۇيغۇرچە', nativeName: 'ئۇيغۇر تىلى', code: 'UG' },
];

export const SettingsView: React.FC<SettingsViewProps> = ({
  settings,
  onUpdateSettings,
  categories,
  onUpdateCategories,
  events,
  onUpdateEvents,
  onResetSampleEvents,
  currentYear = new Date().getFullYear(),
  onBack,
  onRefreshAll,
  isRefreshingAll = false,
}) => {
  const t = getTranslation(settings.language);
  const ui = getExtraLabels(settings.language);
  const hapticsEnabled = settings.enableHaptics !== false;
  const isRtl = isRtlLanguage(settings.language);
  const showChineseWorkdaysOption = isChineseLocale(settings.language);
  const holidaysEnabled = settings.showHolidays !== false;

  const [activeSection, setActiveSection] = useState<SettingsSection>('preferences');
  const [mobilePanel, setMobilePanel] = useState<MobileSettingsPanel>('home');
  const [isDesktopMd, setIsDesktopMd] = useState<boolean>(() =>
    typeof window !== 'undefined' && typeof window.matchMedia === 'function'
      ? window.matchMedia('(min-width: 768px)').matches
      : true
  );

  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return;
    const mq = window.matchMedia('(min-width: 768px)');
    const sync = () => setIsDesktopMd(mq.matches);
    sync();
    mq.addEventListener('change', sync);
    return () => mq.removeEventListener('change', sync);
  }, []);

  // Category editing state
  const [newCatName, setNewCatName] = useState('');
  const [newCatColor, setNewCatColor] = useState(DEFAULT_ACCENT_COLOR);

  // Notice banner state with timer cleanup
  const [notice, setNotice] = useState<{ text: string; tone: NoticeTone } | null>(null);
  const noticeTimerRef = useRef<number | null>(null);
  const [isSyncingHolidays, setIsSyncingHolidays] = useState(false);
  const [dismissedBackupBanner, setDismissedBackupBanner] = useState(false);
  const [sysPerm, setSysPerm] = useState<SystemNotificationPermission>('default');
  const sysUi = useMemo(() => getSystemNotifUi(settings.language), [settings.language]);
  const [latestHolidayYear, setLatestHolidayYear] = useState<number>(() =>
    getLatestAvailableHolidayYear(currentYear)
  );

  useEffect(() => {
    getSystemNotificationPermission().then(setSysPerm).catch(() => {});
  }, []);

  useEffect(() => {
    setLatestHolidayYear(getLatestAvailableHolidayYear(currentYear));
    if (!settings.offlineMode) {
      autoLoadChineseHolidays(currentYear);
    }
    const handleHolidayUpdated = () => {
      setLatestHolidayYear(getLatestAvailableHolidayYear(currentYear));
    };
    window.addEventListener('holiday-cn-updated', handleHolidayUpdated);
    return () => window.removeEventListener('holiday-cn-updated', handleHolidayUpdated);
  }, [currentYear, settings.offlineMode]);

  // Batch Data Cleanup state
  type CleanupRangePreset = '1y' | '6m' | '3m' | 'all' | 'custom';
  const [cleanupRange, setCleanupRange] = useState<CleanupRangePreset>('1y');
  const [cleanupCategoryId, setCleanupCategoryId] = useState<string>('all');
  const [cleanupOnlyCompleted, setCleanupOnlyCompleted] = useState<boolean>(true);
  const [cleanupStartDate, setCleanupStartDate] = useState<string>('');
  const [cleanupEndDate, setCleanupEndDate] = useState<string>(() => {
    const d = new Date();
    d.setFullYear(d.getFullYear() - 1);
    return toDateString(d);
  });
  const [selectedCleanupIds, setSelectedCleanupIds] = useState<Set<string>>(new Set());

  const [offlineReport, setOfflineReport] = useState<OfflineStorageReport | null>(null);
  const [vaultProgressText, setVaultProgressText] = useState<string | null>(null);
  const [showPasteBackupModal, setShowPasteBackupModal] = useState(false);
  const [pasteBackupText, setPasteBackupText] = useState('');
  const [isVaultBusy, setIsVaultBusy] = useState(false);
  const [showJsonExportMenu, setShowJsonExportMenu] = useState(false);
  const [showVaultExportMenu, setShowVaultExportMenu] = useState(false);
  const jsonExportMenuRef = useRef<HTMLDivElement | null>(null);
  const vaultExportMenuRef = useRef<HTMLDivElement | null>(null);

  const showNotice = useCallback((text: string, tone: NoticeTone = 'success', durationMs = 3200) => {
    if (noticeTimerRef.current !== null) {
      window.clearTimeout(noticeTimerRef.current);
    }
    setNotice({ text, tone });
    noticeTimerRef.current = window.setTimeout(() => {
      setNotice(null);
      noticeTimerRef.current = null;
    }, durationMs);
  }, []);

  const refreshOfflineStorage = useCallback(async () => {
    try {
      const rep = await getOfflineStorageReport();
      setOfflineReport(rep);
    } catch {}
  }, []);

  useEffect(() => {
    if (activeSection === 'backup') {
      void refreshOfflineStorage();
    }
  }, [activeSection, refreshOfflineStorage]);

  useEffect(() => {
    if (!showJsonExportMenu && !showVaultExportMenu) return;
    const handleOutside = (e: MouseEvent) => {
      if (jsonExportMenuRef.current && !jsonExportMenuRef.current.contains(e.target as Node)) {
        setShowJsonExportMenu(false);
      }
      if (vaultExportMenuRef.current && !vaultExportMenuRef.current.contains(e.target as Node)) {
        setShowVaultExportMenu(false);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, [showJsonExportMenu, showVaultExportMenu]);

  useEffect(() => {
    return () => {
      if (noticeTimerRef.current !== null) {
        window.clearTimeout(noticeTimerRef.current);
      }
    };
  }, []);

  const openMobileSection = useCallback((sec: SettingsSection) => {
    triggerHaptic('selection', hapticsEnabled);
    setActiveSection(sec);
    setMobilePanel(sec);
  }, [hapticsEnabled]);

  const closeMobileSection = useCallback(() => {
    triggerHaptic('selection', hapticsEnabled);
    setMobilePanel('home');
  }, [hapticsEnabled]);

  useSystemBackLayer(
    !isDesktopMd && mobilePanel !== 'home' && !showPasteBackupModal,
    closeMobileSection,
    BACK_PRIORITY.SUB_VIEW,
    'settings-mobile-subpanel'
  );
  useSystemBackLayer(
    showPasteBackupModal,
    () => setShowPasteBackupModal(false),
    BACK_PRIORITY.INNER_OVERLAY,
    'settings-paste-backup'
  );

  const eventCountByCategory = useMemo(() => {
    const map: Record<string, number> = {};
    events.forEach((evt) => {
      map[evt.categoryId] = (map[evt.categoryId] || 0) + 1;
    });
    return map;
  }, [events]);

  // Keep cleanupCategoryId valid if its category gets deleted
  useEffect(() => {
    if (cleanupCategoryId !== 'all' && !categories.some((c) => c.id === cleanupCategoryId)) {
      setCleanupCategoryId('all');
      setSelectedCleanupIds(new Set());
    }
  }, [categories, cleanupCategoryId]);

  // 30-day backup reminder computation
  const backupReminderInfo = useMemo(() => {
    const now = Date.now();
    const thirtyDaysMs = 30 * 86400000;
    const lastBackupAt = settings.lastBackupAt ?? getLastBackupTimestamp();
    const firstSeenAt = getFirstSeenTimestamp();
    const latestEventUpdate = events.reduce(
      (maxTs, evt) => Math.max(maxTs, evt.updatedAt || evt.createdAt || 0),
      0
    );
    const earliestActivity = events.reduce(
      (minTs, evt) => (evt.createdAt > 0 ? Math.min(minTs, evt.createdAt) : minTs),
      firstSeenAt
    );

    const referenceTs = lastBackupAt ?? earliestActivity;
    const daysElapsed = Math.floor((now - referenceTs) / 86400000);
    const dataDeltaMs = latestEventUpdate > 0 ? latestEventUpdate - referenceTs : 0;

    const shouldRemind =
      events.length > 0 &&
      (now - referenceTs > thirtyDaysMs || dataDeltaMs > thirtyDaysMs);

    return {
      shouldRemind,
      daysElapsed,
      neverBackedUp: lastBackupAt === null,
    };
  }, [settings.lastBackupAt, events]);

  // Matching old/completed events for batch cleanup
  const cleanupCutoffDateStr = useMemo(() => {
    const d = new Date();
    if (cleanupRange === '1y') d.setFullYear(d.getFullYear() - 1);
    else if (cleanupRange === '6m') d.setMonth(d.getMonth() - 6);
    else if (cleanupRange === '3m') d.setMonth(d.getMonth() - 3);
    else return '';
    return toDateString(d);
  }, [cleanupRange]);

  // Guard against inverted custom date bounds
  const normalizedCustomDates = useMemo(() => {
    if (cleanupStartDate && cleanupEndDate && cleanupStartDate > cleanupEndDate) {
      return { start: cleanupEndDate, end: cleanupStartDate };
    }
    return { start: cleanupStartDate, end: cleanupEndDate };
  }, [cleanupStartDate, cleanupEndDate]);

  const cleanupCandidates = useMemo(() => {
    return events
      .filter((evt) => {
        if (cleanupOnlyCompleted && !evt.isCompleted) return false;
        if (cleanupCategoryId !== 'all' && evt.categoryId !== cleanupCategoryId) return false;
        const evtDate = evt.endDate || evt.startDate;
        if (cleanupRange === 'custom') {
          if (normalizedCustomDates.start && evtDate < normalizedCustomDates.start) return false;
          if (normalizedCustomDates.end && evtDate > normalizedCustomDates.end) return false;
        } else if (cleanupRange !== 'all' && cleanupCutoffDateStr) {
          if (evtDate >= cleanupCutoffDateStr) return false;
        }
        return true;
      })
      .sort((a, b) => (a.startDate || '').localeCompare(b.startDate || ''));
  }, [
    events,
    cleanupOnlyCompleted,
    cleanupCategoryId,
    cleanupRange,
    normalizedCustomDates,
    cleanupCutoffDateStr,
  ]);

  const estimatedCleanupKb = useMemo(() => {
    const targetEvents =
      selectedCleanupIds.size > 0
        ? cleanupCandidates.filter((e) => selectedCleanupIds.has(e.id))
        : cleanupCandidates;
    if (targetEvents.length === 0) return 0;
    const bytes = new Blob([JSON.stringify(targetEvents)]).size;
    return Math.max(1, Math.round(bytes / 1024));
  }, [cleanupCandidates, selectedCleanupIds]);

  const handleToggleCleanupId = (id: string) => {
    setSelectedCleanupIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const handleToggleSelectAllCleanup = () => {
    if (selectedCleanupIds.size === cleanupCandidates.length && cleanupCandidates.length > 0) {
      setSelectedCleanupIds(new Set());
    } else {
      setSelectedCleanupIds(new Set(cleanupCandidates.map((e) => e.id)));
    }
  };

  const handleExecuteBatchCleanup = () => {
    const idsToDelete =
      selectedCleanupIds.size > 0
        ? selectedCleanupIds
        : new Set(cleanupCandidates.map((e) => e.id));
    if (idsToDelete.size === 0) {
      showNotice(ui.cleanupToastNoMatch, 'warning', 2500);
      return;
    }
    triggerHaptic('warning', hapticsEnabled);
    onUpdateEvents(events.filter((e) => !idsToDelete.has(e.id)));
    setSelectedCleanupIds(new Set());
    showNotice(ui.cleanupToastDeleted.replace('{count}', String(idsToDelete.size)), 'success', 3500);
  };

  const handleAddCategory = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = newCatName.trim();
    if (!trimmed) return;

    const normalized = trimmed.toLowerCase();
    const isDuplicate = categories.some((c) => {
      const display = getCategoryDisplayName(c, settings.language).trim().toLowerCase();
      return c.name.trim().toLowerCase() === normalized || display === normalized;
    });

    if (isDuplicate) {
      triggerHaptic('warning', hapticsEnabled);
      showNotice(ui.categoryDuplicateNotice, 'warning', 2800);
      return;
    }

    const newCat: EventCategory = {
      id: 'cat-custom-' + Date.now(),
      name: trimmed,
      color: newCatColor,
    };

    triggerHaptic('selection', hapticsEnabled);
    onUpdateCategories([...categories, newCat]);
    setNewCatName('');
  };

  const handleDeleteCategory = (catId: string) => {
    const target = categories.find((c) => c.id === catId);
    if (!target || target.isDefault || categories.length <= 1) return;

    const remaining = categories.filter((c) => c.id !== catId);
    const fallbackCat = remaining.find((c) => c.isDefault) || remaining[0];
    const hasAffectedEvents = events.some((evt) => evt.categoryId === catId);

    triggerHaptic('warning', hapticsEnabled);
    if (hasAffectedEvents && fallbackCat) {
      onUpdateEvents(
        events.map((evt) =>
          evt.categoryId === catId ? { ...evt, categoryId: fallbackCat.id } : evt
        )
      );
    }
    onUpdateCategories(remaining);
  };

  const folderExportLabel =
    settings.language === 'zh-CN'
      ? '选择文件夹导出'
      : settings.language === 'zh-TW'
      ? '選擇資料夾匯出'
      : settings.language === 'ja'
      ? 'フォルダへ保存'
      : settings.language === 'ko'
      ? '폴더 선택 내보내기'
      : 'Save to Folder';

  const handleRequestSysPerm = async () => {
    const nextPerm = await requestSystemNotificationPermission();
    setSysPerm(nextPerm);
    if (nextPerm === 'granted') {
      triggerHaptic('selection', hapticsEnabled);
      onUpdateSettings({ ...settings, enableSystemNotifications: true });
      showNotice(sysUi.statusGranted, 'success', 2800);
    } else {
      showNotice(sysUi.testNeedPerm, 'warning', 3200);
    }
  };

  const handleTestSysNotif = async () => {
    const res = await sendTestSystemNotification(settings.language);
    const refreshed = await getSystemNotificationPermission();
    setSysPerm(refreshed);
    if (res === 'sent') {
      triggerHaptic('selection', hapticsEnabled);
      showNotice(sysUi.testSentOk, 'success', 2800);
    } else {
      showNotice(sysUi.testNeedPerm, 'warning', 3200);
    }
  };

  useSystemBackLayer(
    showPasteBackupModal,
    () => setShowPasteBackupModal(false),
    BACK_PRIORITY.MODAL,
    'settings-paste-backup'
  );

  const handleExportData = async () => {
    const nowTs = Date.now();
    const jsonStr = exportDatabaseBackup();
    const filename = formatLocalBackupFilename('LifeOS-Backup', 'json', new Date(nowTs));
    const res = await saveFileToDevice(filename, jsonStr, 'application/json;charset=utf-8');
    if (res.ok) {
      recordBackupTimestamp(nowTs);
      onUpdateSettings({ ...settings, lastBackupAt: nowTs });
      showNotice(
        res.pathHint ? `${ui.backupSavedMsg} (${res.pathHint})` : ui.backupSavedMsg,
        'success',
        3200
      );
    } else if (res.error !== 'cancelled') {
      showNotice(res.error || ui.backupInvalidMsg, 'warning', 3500);
    }
  };

  const handleExportDataToFolder = async () => {
    const nowTs = Date.now();
    const jsonStr = exportDatabaseBackup();
    const filename = formatLocalBackupFilename('LifeOS-Backup', 'json', new Date(nowTs));
    const res = await saveFileToChosenDirectory(
      filename,
      jsonStr,
      'application/json;charset=utf-8'
    );
    if (res.ok) {
      recordBackupTimestamp(nowTs);
      onUpdateSettings({ ...settings, lastBackupAt: nowTs });
      showNotice(
        res.pathHint ? `${ui.backupSavedMsg} (${res.pathHint})` : ui.backupSavedMsg,
        'success',
        3500
      );
    } else if (res.error !== 'cancelled') {
      showNotice(res.error || ui.backupInvalidMsg, 'warning', 3500);
    }
  };

  const processImportedJsonContent = (content: string) => {
    try {
      const res = importDatabaseBackup(content);
      if (res.success) {
        const loadedEvents = loadEventsFromStorage();
        const loadedCategories = loadCategoriesFromStorage();
        const loadedSettings = loadSettingsFromStorage();
        onUpdateEvents(loadedEvents);
        onUpdateCategories(loadedCategories);
        onUpdateSettings(loadedSettings);
        showNotice(ui.backupRestoredMsg, 'success', 3500);
      } else {
        showNotice(res.error || ui.backupInvalidMsg, 'warning', 4000);
      }
    } catch {
      showNotice(ui.backupInvalidMsg, 'warning', 4000);
    }
  };

  const handlePickAndImportJson = async () => {
    const file = await pickFileFromDevice({
      accept: 'application/json,text/plain,.json,.gz,*/*',
      mimeTypes: ['application/json', 'text/plain', 'application/gzip'],
      description: 'Calendar / Full Vault Backup (.json / .json.gz)',
    });
    if (!file) return;
    try {
      if (file.name.toLowerCase().endsWith('.gz') || file.size > 4 * 1024 * 1024) {
        setIsVaultBusy(true);
        const res = await importFullVaultBackup(file, (_pct, stage) => {
          setVaultProgressText(stage);
        });
        setVaultProgressText(null);
        setIsVaultBusy(false);
        if (res.ok) {
          onUpdateEvents(loadEventsFromStorage());
          onUpdateCategories(loadCategoriesFromStorage());
          onUpdateSettings(loadSettingsFromStorage());
          await refreshOfflineStorage();
          showNotice(res.message, 'success', 4200);
        } else {
          showNotice(res.message || ui.backupInvalidMsg, 'warning', 4200);
        }
        return;
      }
      const content = await file.text();
      if (content.includes('"smartcal_full_vault_v2"') || content.includes('"smartcal_opinions_backup_v')) {
        setIsVaultBusy(true);
        const res = await importFullVaultBackup(content, (_pct, stage) => {
          setVaultProgressText(stage);
        });
        setVaultProgressText(null);
        setIsVaultBusy(false);
        if (res.ok) {
          onUpdateEvents(loadEventsFromStorage());
          onUpdateCategories(loadCategoriesFromStorage());
          onUpdateSettings(loadSettingsFromStorage());
          await refreshOfflineStorage();
          showNotice(res.message, 'success', 4200);
        } else {
          showNotice(res.message || ui.backupInvalidMsg, 'warning', 4200);
        }
        return;
      }
      processImportedJsonContent(content);
    } catch {
      setVaultProgressText(null);
      setIsVaultBusy(false);
      showNotice(ui.backupInvalidMsg, 'warning', 4000);
    }
  };

  const formatBytesLabel = (bytes: number | null | undefined): string => {
    if (!bytes || !Number.isFinite(bytes) || bytes <= 0) return '0 KB';
    if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
    if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
    return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
  };

  const handleExportFullVault = async (compress: boolean, copyClipboard = false) => {
    if (isVaultBusy) return;
    setIsVaultBusy(true);
    try {
      const nowTs = Date.now();
      const { blob, compressed, totalRecords } = await exportFullVaultBackupBlob({
        compress,
        onProgress: (_pct, stage) => setVaultProgressText(stage),
      });
      if (copyClipboard) {
        const text = await blob.text();
        const copied = await copyTextToClipboardSafe(text);
        if (copied) {
          recordBackupTimestamp(nowTs);
          onUpdateSettings({ ...settings, lastBackupAt: nowTs });
          showNotice(`已复制完整 JSON 备份至剪贴板（${totalRecords} 项）`, 'success', 3800);
        } else {
          showNotice('剪贴板受限，请改用导出 .json 文件', 'warning', 3500);
        }
        return;
      }
      const ext = compressed ? 'json.gz' : 'json';
      const mime = compressed ? 'application/gzip' : 'application/json;charset=utf-8';
      const filename = formatLocalBackupFilename('LifeOS-Backup', ext, new Date(nowTs));
      const res = await saveFileToDevice(filename, blob, mime);
      if (res.ok) {
        recordBackupTimestamp(nowTs);
        onUpdateSettings({ ...settings, lastBackupAt: nowTs });
        showNotice(
          `全站备份已导出（${totalRecords} 项 · ${formatBytesLabel(blob.size)}${compressed ? ' · GZIP压缩' : ''}）`,
          'success',
          4200
        );
      } else if (res.error !== 'cancelled') {
        showNotice(res.error || ui.backupInvalidMsg, 'warning', 3500);
      }
    } catch {
      showNotice('导出全量离线备份失败，请重试', 'warning', 3800);
    } finally {
      setVaultProgressText(null);
      setIsVaultBusy(false);
    }
  };

  const handlePasteBackupRestore = async () => {
    const raw = pasteBackupText.trim();
    if (!raw || isVaultBusy) return;
    setIsVaultBusy(true);
    try {
      const res = await importFullVaultBackup(raw, (_pct, stage) => {
        setVaultProgressText(stage);
      });
      if (res.ok) {
        onUpdateEvents(loadEventsFromStorage());
        onUpdateCategories(loadCategoriesFromStorage());
        onUpdateSettings(loadSettingsFromStorage());
        await refreshOfflineStorage();
        setShowPasteBackupModal(false);
        setPasteBackupText('');
        showNotice(res.message, 'success', 4500);
      } else {
        showNotice(res.message || ui.backupInvalidMsg, 'warning', 4200);
      }
    } catch {
      showNotice(ui.backupInvalidMsg, 'warning', 4200);
    } finally {
      setVaultProgressText(null);
      setIsVaultBusy(false);
    }
  };

  const handleImportFullVault = async () => {
    if (isVaultBusy) return;
    const file = await pickFileFromDevice({
      accept: 'application/json,text/plain,.json,.gz,*/*',
      mimeTypes: ['application/json', 'text/plain', 'application/gzip'],
      description: 'Full Offline Vault Backup (.json / .json.gz)',
    });
    if (!file) return;
    setIsVaultBusy(true);
    try {
      const res = await importFullVaultBackup(file, (_pct, stage) => {
        setVaultProgressText(stage);
      });
      if (res.ok) {
        onUpdateEvents(loadEventsFromStorage());
        onUpdateCategories(loadCategoriesFromStorage());
        onUpdateSettings(loadSettingsFromStorage());
        await refreshOfflineStorage();
        showNotice(res.message, 'success', 4500);
      } else {
        showNotice(res.message || ui.backupInvalidMsg, 'warning', 4200);
      }
    } catch {
      showNotice(ui.backupInvalidMsg, 'warning', 4200);
    } finally {
      setVaultProgressText(null);
      setIsVaultBusy(false);
    }
  };

  const handleEnablePersistentStorage = async () => {
    const granted = await requestPersistentStorage();
    await refreshOfflineStorage();
    showNotice(
      granted ? '已开启浏览器持久化防清理存储保护' : '当前浏览器环境保持标准配额存储',
      granted ? 'success' : 'warning',
      3200
    );
  };

  const handleExportIcs = async () => {
    const activeEvents = events.filter((e) => !e.isInTrash);
    const icsContent = generateIcsCalendar(activeEvents, t.appName);
    const filename = `calendar-events-${toDateString(new Date())}.ics`;
    const res = await saveFileToDevice(filename, icsContent, 'text/calendar;charset=utf-8');
    if (res.ok) {
      showNotice(
        res.pathHint ? `${ui.backupSavedMsg} (${res.pathHint})` : ui.backupSavedMsg,
        'success',
        3200
      );
    } else if (res.error !== 'cancelled') {
      showNotice(res.error || ui.backupInvalidMsg, 'warning', 3500);
    }
  };

  const handlePickAndImportIcs = async () => {
    const file = await pickFileFromDevice({
      accept: '.ics,.ical',
      mimeTypes: ['text/calendar'],
      description: 'iCalendar (.ics)',
    });
    if (!file) return;
    try {
      const content = await file.text();
      const defaultCatId = categories.find((c) => c.isDefault)?.id || categories[0]?.id || 'cat-personal';
      const parsedEvents = parseIcsCalendar(content, defaultCatId);
      if (parsedEvents.length === 0) {
        showNotice(ui.backupInvalidMsg, 'warning', 3500);
        return;
      }
      onUpdateEvents([...parsedEvents, ...events]);
      triggerHaptic('selection', hapticsEnabled);
      showNotice(`${ui.backupRestoredMsg} (+${parsedEvents.length})`, 'success', 3500);
    } catch {
      showNotice(ui.backupInvalidMsg, 'warning', 4000);
    }
  };

  const handleSyncHolidays = async () => {
    if (settings.offlineMode) {
      showNotice(ui.syncOfflineNotice, 'warning', 3000);
      return;
    }
    setIsSyncingHolidays(true);
    try {
      const nextYear = Math.max(currentYear + 1, 2027);
      const results = await Promise.allSettled([
        fetchChineseHolidaysOnline(currentYear),
        fetchChineseHolidaysOnline(nextYear),
        syncRegionalHolidaysOnline(currentYear, settings.language, null, false),
        syncRegionalHolidaysOnline(nextYear, settings.language, null, false),
      ]);
      setLatestHolidayYear(getLatestAvailableHolidayYear(currentYear));
      const hasSyncedRecords = results.some(
        (res) => res.status === 'fulfilled' && Array.isArray(res.value) && res.value.length > 0
      );
      if (hasSyncedRecords) {
        triggerHaptic('selection', hapticsEnabled);
        showNotice(t.holidaySyncSuccess, 'success', 3000);
      } else {
        showNotice(ui.holidaySyncFailedNotice, 'warning', 3200);
      }
    } finally {
      setIsSyncingHolidays(false);
    }
  };

  const currentLangLabel = useMemo(
    () => LANGUAGES_LIST.find((l) => l.id === settings.language)?.label || settings.language,
    [settings.language]
  );

  const currentThemeLabel = useMemo(() => {
    if (settings.themeMode === 'light') return t.themeLight;
    if (settings.themeMode === 'dark') return t.themeDark;
    if (settings.themeMode === 'amoled') return t.themeAmoled;
    return t.themeSystem;
  }, [settings.themeMode, t.themeLight, t.themeDark, t.themeAmoled, t.themeSystem]);

  const sections: {
    id: SettingsSection;
    label: string;
    summary: string;
    icon: React.ComponentType<{ className?: string }>;
    iconBgClass: string;
  }[] = [
    {
      id: 'preferences',
      label: t.settingsTabPreferences,
      summary: `${settings.firstDayOfWeek === 1 ? ui.mondayShort : ui.sundayShort} · ${settings.use24HourFormat ? '24h' : '12h'}`,
      icon: Sliders,
      iconBgClass: 'bg-black/[0.05] dark:bg-white/[0.08] text-neutral-700 dark:text-neutral-200',
    },
    {
      id: 'appearance',
      label: t.settingsTabAppearance,
      summary: currentThemeLabel,
      icon: Palette,
      iconBgClass: 'bg-black/[0.05] dark:bg-white/[0.08] text-neutral-700 dark:text-neutral-200',
    },
    {
      id: 'language',
      label: t.settingsTabLanguage,
      summary: currentLangLabel,
      icon: Globe,
      iconBgClass: 'bg-black/[0.05] dark:bg-white/[0.08] text-neutral-700 dark:text-neutral-200',
    },
    {
      id: 'categories',
      label: t.settingsTabCategories,
      summary: `${categories.length}`,
      icon: Tag,
      iconBgClass: 'bg-black/[0.05] dark:bg-white/[0.08] text-neutral-700 dark:text-neutral-200',
    },
    {
      id: 'backup',
      label: t.settingsTabBackup,
      summary: `${events.length}`,
      icon: FolderSync,
      iconBgClass: 'bg-black/[0.05] dark:bg-white/[0.08] text-neutral-700 dark:text-neutral-200',
    },
  ];

  const activeSectionMeta = sections.find((s) => s.id === activeSection) || sections[0];

  const cardSurfaceClass =
    'rounded-2xl bg-white dark:bg-[#1C1C1E] [.amoled-mode_&]:bg-[#1C1C1E] border border-black/[0.06] dark:border-white/[0.08] [.amoled-mode_&]:border-white/[0.08] shadow-xs';

  const renderToggle = (
    checked: boolean,
    onToggle: () => void,
    ariaLabel: string,
    disabled: boolean = false
  ) => (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={ariaLabel}
      disabled={disabled}
      onClick={onToggle}
      className={`w-11 h-6 rounded-full transition-colors relative shrink-0 p-0.5 ${
        disabled ? 'opacity-45 cursor-not-allowed' : 'cursor-pointer'
      } ${checked ? 'bg-[var(--ios-accent)]' : 'bg-neutral-300 dark:bg-neutral-700'}`}
    >
      <span
        className={`block w-5 h-5 rounded-full bg-white shadow-sm transition-transform duration-200 ${
          checked
            ? isRtl
              ? '-translate-x-5'
              : 'translate-x-5'
            : 'translate-x-0'
        }`}
      />
    </button>
  );

  // Reusable active section detail renderer (shared across Mobile drill-down, Tablet, and Desktop)
  const renderActiveSectionContent = () => (
    <div className="space-y-3.5 animate-fade-in">
      {/* SECTION 1: Preferences */}
      {activeSection === 'preferences' && (
        <div className="space-y-3.5">
          <div className="grid grid-cols-1 xl:grid-cols-2 gap-3.5 items-start">
            {/* Group 1: Calendar & Time Display */}
            <div>
              <div className="px-3 pb-1.5 flex items-center gap-1.5 text-[11px] font-bold text-neutral-500 dark:text-neutral-400">
                <CalendarDays className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
                <span>{t.settingsTabDisplay}</span>
              </div>
              <div className={`${cardSurfaceClass} overflow-hidden divide-y divide-neutral-100 dark:divide-white/8`}>
                {/* First Day of Week */}
                <div className="px-3.5 py-2 min-h-[46px] flex flex-nowrap items-center justify-between gap-2.5">
                  <span className="text-[13px] font-bold text-neutral-900 dark:text-neutral-100 truncate min-w-0 flex-1">
                    {t.firstDayLabel}
                  </span>
                  <div className="flex items-center p-0.5 rounded-full bg-black/[0.06] dark:bg-white/[0.08] text-xs shrink-0">
                    <button
                      type="button"
                      onClick={() => {
                        triggerHaptic('selection', hapticsEnabled);
                        onUpdateSettings({ ...settings, firstDayOfWeek: 0 });
                      }}
                      className={`px-2.5 py-1 rounded-full transition-all cursor-pointer whitespace-nowrap ${
                        settings.firstDayOfWeek === 0
                          ? 'bg-white text-neutral-950 dark:bg-[#3A3A3C] dark:text-white shadow-[0_1px_4px_rgba(0,0,0,0.08),0_0_0_0.5px_rgba(0,0,0,0.04)] dark:shadow-[0_1px_4px_rgba(0,0,0,0.35),inset_0_1px_0_rgba(255,255,255,0.12)] font-bold'
                          : 'text-neutral-600 dark:text-neutral-400 hover:text-neutral-900 dark:hover:text-neutral-100 font-semibold'
                      }`}
                    >
                      {ui.sundayShort}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        triggerHaptic('selection', hapticsEnabled);
                        onUpdateSettings({ ...settings, firstDayOfWeek: 1 });
                      }}
                      className={`px-2.5 py-1 rounded-full transition-all cursor-pointer whitespace-nowrap ${
                        settings.firstDayOfWeek === 1
                          ? 'bg-white text-neutral-950 dark:bg-[#3A3A3C] dark:text-white shadow-[0_1px_4px_rgba(0,0,0,0.08),0_0_0_0.5px_rgba(0,0,0,0.04)] dark:shadow-[0_1px_4px_rgba(0,0,0,0.35),inset_0_1px_0_rgba(255,255,255,0.12)] font-bold'
                          : 'text-neutral-600 dark:text-neutral-400 hover:text-neutral-900 dark:hover:text-neutral-100 font-semibold'
                      }`}
                    >
                      {ui.mondayShort}
                    </button>
                  </div>
                </div>

                {/* 24-Hour Format */}
                <div className="px-3.5 py-2 min-h-[46px] flex flex-nowrap items-center justify-between gap-2.5">
                  <span className="text-[13px] font-bold text-neutral-900 dark:text-neutral-100 truncate min-w-0 flex-1">
                    {t.timeFormatLabel}
                  </span>
                  <div className="flex items-center p-0.5 rounded-full bg-black/[0.06] dark:bg-white/[0.08] text-xs font-mono shrink-0">
                    <button
                      type="button"
                      onClick={() => {
                        triggerHaptic('selection', hapticsEnabled);
                        onUpdateSettings({ ...settings, use24HourFormat: false });
                      }}
                      className={`px-2.5 py-1 rounded-full transition-all cursor-pointer ${
                        !settings.use24HourFormat
                          ? 'bg-white text-neutral-950 dark:bg-[#3A3A3C] dark:text-white shadow-[0_1px_4px_rgba(0,0,0,0.08),0_0_0_0.5px_rgba(0,0,0,0.04)] dark:shadow-[0_1px_4px_rgba(0,0,0,0.35),inset_0_1px_0_rgba(255,255,255,0.12)] font-bold'
                          : 'text-neutral-600 dark:text-neutral-400 hover:text-neutral-900 dark:hover:text-neutral-100 font-semibold'
                      }`}
                    >
                      12h
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        triggerHaptic('selection', hapticsEnabled);
                        onUpdateSettings({ ...settings, use24HourFormat: true });
                      }}
                      className={`px-2.5 py-1 rounded-full transition-all cursor-pointer ${
                        settings.use24HourFormat
                          ? 'bg-white text-neutral-950 dark:bg-[#3A3A3C] dark:text-white shadow-[0_1px_4px_rgba(0,0,0,0.08),0_0_0_0.5px_rgba(0,0,0,0.04)] dark:shadow-[0_1px_4px_rgba(0,0,0,0.35),inset_0_1px_0_rgba(255,255,255,0.12)] font-bold'
                          : 'text-neutral-600 dark:text-neutral-400 hover:text-neutral-900 dark:hover:text-neutral-100 font-semibold'
                      }`}
                    >
                      24h
                    </button>
                  </div>
                </div>

                {/* Week Numbers */}
                <div className="px-3.5 py-2 min-h-[46px] flex flex-nowrap items-center justify-between gap-2.5">
                  <span className="text-[13px] font-bold text-neutral-900 dark:text-neutral-100 truncate min-w-0 flex-1">
                    {ui.weekNumbersTitle}
                  </span>
                  {renderToggle(
                    settings.showWeekNumbers !== false,
                    () => {
                      triggerHaptic('selection', hapticsEnabled);
                      onUpdateSettings({
                        ...settings,
                        showWeekNumbers: !(settings.showWeekNumbers !== false),
                      });
                    },
                    ui.weekNumbersTitle
                  )}
                </div>

                {/* Statutory Holidays Toggle */}
                <div className="px-3.5 py-2 min-h-[46px] flex flex-nowrap items-center justify-between gap-2.5">
                  <span className="text-[13px] font-bold text-neutral-900 dark:text-neutral-100 truncate min-w-0 flex-1">
                    {t.showHolidaysLabel}
                  </span>
                  {renderToggle(
                    holidaysEnabled,
                    () => {
                      triggerHaptic('selection', hapticsEnabled);
                      onUpdateSettings({ ...settings, showHolidays: !holidaysEnabled });
                    },
                    t.showHolidaysLabel
                  )}
                </div>

                {/* Chinese Adjusted Workday Badges */}
                {showChineseWorkdaysOption && (
                  <div
                    className={`px-3.5 py-2 min-h-[46px] flex flex-nowrap items-center justify-between gap-2.5 transition-opacity ${
                      !holidaysEnabled ? 'opacity-50' : ''
                    }`}
                  >
                    <span className="text-[13px] font-bold text-neutral-900 dark:text-neutral-100 truncate min-w-0 flex-1">
                      {t.workdayOvertimeLabel}
                    </span>
                    {renderToggle(
                      holidaysEnabled && settings.enableChineseWorkdays !== false,
                      () => {
                        triggerHaptic('selection', hapticsEnabled);
                        onUpdateSettings({
                          ...settings,
                          enableChineseWorkdays: !(settings.enableChineseWorkdays !== false),
                        });
                      },
                      t.workdayOvertimeLabel,
                      !holidaysEnabled
                    )}
                  </div>
                )}

                {/* Lunar & Solar Terms Toggle */}
                <div className="px-3.5 py-2 min-h-[46px] flex flex-nowrap items-center justify-between gap-2.5">
                  <span className="text-[13px] font-bold text-neutral-900 dark:text-neutral-100 truncate min-w-0 flex-1">
                    {t.settingsShowLunarLabel}
                  </span>
                  {renderToggle(
                    settings.showLunarCalendar !== false,
                    () => {
                      triggerHaptic('selection', hapticsEnabled);
                      onUpdateSettings({
                        ...settings,
                        showLunarCalendar: !(settings.showLunarCalendar !== false),
                      });
                    },
                    t.settingsShowLunarLabel
                  )}
                </div>

                {/* Weather Icons Toggle */}
                <div className="px-3.5 py-2 min-h-[46px] flex flex-nowrap items-center justify-between gap-2.5">
                  <span className="text-[13px] font-bold text-neutral-900 dark:text-neutral-100 truncate min-w-0 flex-1">
                    {t.settingsShowWeatherLabel}
                  </span>
                  {renderToggle(
                    settings.showWeatherIcon !== false,
                    () => {
                      triggerHaptic('selection', hapticsEnabled);
                      onUpdateSettings({
                        ...settings,
                        showWeatherIcon: !(settings.showWeatherIcon !== false),
                      });
                    },
                    t.settingsShowWeatherLabel
                  )}
                </div>
              </div>
            </div>

            {/* Group 2: Reminders, Haptics & Privacy */}
            <div>
              <div className="px-3 pb-1.5 flex items-center gap-1.5 text-[11px] font-bold text-neutral-500 dark:text-neutral-400">
                <Bell className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400 shrink-0" />
                <span>{t.eventReminder}</span>
              </div>
              <div className={`${cardSurfaceClass} overflow-hidden divide-y divide-neutral-100 dark:divide-white/8`}>
                {/* System Native Notifications (Single compact row) */}
                <div className="px-3.5 py-2 min-h-[46px] flex flex-nowrap items-center justify-between gap-2">
                  <span className="text-[13px] font-bold text-neutral-900 dark:text-neutral-100 truncate min-w-0 flex-1">
                    {sysUi.toggleTitle}
                  </span>
                  <div className="flex items-center gap-1.5 shrink-0">
                    {sysPerm !== 'granted' && sysPerm !== 'unsupported' && (
                      <button
                        type="button"
                        onClick={handleRequestSysPerm}
                        className="h-7 px-2.5 rounded-full bg-[var(--ios-accent)] hover:opacity-90 text-white text-[11px] font-bold transition-opacity cursor-pointer whitespace-nowrap"
                      >
                        {sysUi.requestBtn}
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={handleTestSysNotif}
                      className="h-7 px-2.5 rounded-full bg-[#F2F2F7] dark:bg-[#2C2C2E] hover:opacity-90 border border-black/[0.06] dark:border-white/[0.08] text-neutral-700 dark:text-neutral-200 text-[11px] font-semibold transition-colors cursor-pointer whitespace-nowrap"
                    >
                      {sysUi.testBtn}
                    </button>
                    {renderToggle(
                      settings.enableSystemNotifications !== false,
                      async () => {
                        triggerHaptic('selection', hapticsEnabled);
                        const nextVal = !(settings.enableSystemNotifications !== false);
                        if (nextVal && sysPerm === 'default') {
                          const p = await requestSystemNotificationPermission();
                          setSysPerm(p);
                        }
                        onUpdateSettings({
                          ...settings,
                          enableSystemNotifications: nextVal,
                        });
                      },
                      sysUi.toggleTitle
                    )}
                  </div>
                </div>

                <div className="px-3.5 py-2 min-h-[46px] flex flex-nowrap items-center justify-between gap-2.5">
                  <span className="text-[13px] font-bold text-neutral-900 dark:text-neutral-100 truncate min-w-0 flex-1">
                    {ui.soundAlertsTitle}
                  </span>
                  {renderToggle(
                    Boolean(settings.enableSoundAlerts),
                    () => {
                      triggerHaptic('selection', hapticsEnabled);
                      onUpdateSettings({
                        ...settings,
                        enableSoundAlerts: !settings.enableSoundAlerts,
                      });
                    },
                    ui.soundAlertsTitle
                  )}
                </div>

                <div className="px-3.5 py-2 min-h-[46px] flex flex-nowrap items-center justify-between gap-2.5">
                  <span className="text-[13px] font-bold text-neutral-900 dark:text-neutral-100 truncate min-w-0 flex-1">
                    {ui.hapticsTitle}
                  </span>
                  {renderToggle(
                    settings.enableHaptics !== false,
                    () => {
                      const nextVal = !(settings.enableHaptics !== false);
                      if (nextVal) triggerHaptic('selection', true);
                      onUpdateSettings({ ...settings, enableHaptics: nextVal });
                    },
                    ui.hapticsTitle
                  )}
                </div>

                <div
                  className={`px-3.5 py-2 min-h-[46px] flex flex-nowrap items-center justify-between gap-2.5 transition-opacity ${
                    !holidaysEnabled ? 'opacity-50' : ''
                  }`}
                >
                  <span className="text-[13px] font-bold text-neutral-900 dark:text-neutral-100 truncate min-w-0 flex-1">
                    {ui.holidayMorningTitle}
                  </span>
                  {renderToggle(
                    holidaysEnabled && settings.enableHolidayMorningReminder !== false,
                    () => {
                      triggerHaptic('selection', hapticsEnabled);
                      onUpdateSettings({
                        ...settings,
                        enableHolidayMorningReminder: !(
                          settings.enableHolidayMorningReminder !== false
                        ),
                      });
                    },
                    ui.holidayMorningTitle,
                    !holidaysEnabled
                  )}
                </div>

                <div className="px-3.5 py-2 min-h-[46px] flex flex-nowrap items-center justify-between gap-2.5">
                  <div className="flex items-center gap-2 min-w-0 flex-1">
                    <div className="w-6 h-6 rounded-lg bg-emerald-500/12 text-emerald-600 dark:text-emerald-400 flex items-center justify-center shrink-0">
                      {settings.offlineMode ? (
                        <Shield className="w-3.5 h-3.5" />
                      ) : (
                        <WifiOff className="w-3.5 h-3.5" />
                      )}
                    </div>
                    <span className="text-[13px] font-bold text-neutral-900 dark:text-neutral-100 truncate">
                      {ui.offlineModeTitle}
                    </span>
                  </div>
                  {renderToggle(
                    Boolean(settings.offlineMode),
                    () => {
                      triggerHaptic('selection', hapticsEnabled);
                      onUpdateSettings({ ...settings, offlineMode: !settings.offlineMode });
                    },
                    ui.offlineModeTitle
                  )}
                </div>
              </div>
            </div>
          </div>

          {/* Group 3: Holiday Sync (Always single compact row across portrait & landscape) */}
          <div className="grid grid-cols-1 gap-3.5">
            <div className={`${cardSurfaceClass} px-3.5 py-2 min-h-[46px] flex flex-nowrap items-center justify-between gap-2.5`}>
              <div className="flex items-center gap-2 min-w-0 flex-1">
                <span className="text-[13px] font-extrabold text-neutral-900 dark:text-neutral-100 truncate">
                  {t.holidayCnLabel}
                </span>
                <span className="text-[11px] font-mono tabular-nums text-neutral-500 shrink-0 whitespace-nowrap">
                  {latestHolidayYear}{showChineseWorkdaysOption ? '年' : ''}
                </span>
              </div>
              <button
                type="button"
                onClick={handleSyncHolidays}
                disabled={isSyncingHolidays || Boolean(settings.offlineMode)}
                title={settings.offlineMode ? ui.syncOfflineNotice : t.holidaySyncNow}
                aria-label={t.holidaySyncNow}
                className="min-w-[34px] min-h-[34px] px-2.5 sm:px-3 rounded-xl bg-neutral-100 dark:bg-neutral-800 hover:bg-emerald-50 dark:hover:bg-emerald-950/40 text-neutral-700 dark:text-neutral-200 hover:text-emerald-700 dark:hover:text-emerald-300 border border-neutral-200 dark:border-neutral-700 inline-flex items-center justify-center gap-1.5 text-xs font-bold transition-all active:scale-95 cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed shrink-0"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${isSyncingHolidays ? 'animate-spin' : ''}`} />
                <span className="hidden sm:inline whitespace-nowrap">{ui.refreshLabel}</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* SECTION 2: Appearance */}
      {activeSection === 'appearance' && (
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-3.5 items-start">
          <div className={`${cardSurfaceClass} xl:col-span-7 p-3.5 sm:p-4 space-y-3`}>
            <div className="text-xs font-extrabold text-neutral-900 dark:text-neutral-100">
              {t.themeLabel}
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
              {[
                {
                  id: 'system',
                  label: t.themeSystem,
                  previewClass: 'bg-gradient-to-br from-neutral-100 via-neutral-200 to-neutral-900',
                },
                {
                  id: 'light',
                  label: t.themeLight,
                  previewClass: 'bg-gradient-to-br from-white to-neutral-100',
                },
                {
                  id: 'dark',
                  label: t.themeDark,
                  previewClass: 'bg-gradient-to-br from-neutral-800 to-neutral-900',
                },
                { id: 'amoled', label: t.themeAmoled, previewClass: 'bg-black' },
              ].map((item) => {
                const active = settings.themeMode === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      triggerHaptic('selection', hapticsEnabled);
                      onUpdateSettings({
                        ...settings,
                        themeMode: item.id as AppSettings['themeMode'],
                      });
                    }}
                    className={`p-2.5 min-h-[76px] rounded-2xl border text-start transition-all cursor-pointer space-y-2 ${
                      active
                        ? 'border-[var(--ios-accent)] bg-[var(--ios-accent-soft)] ring-2 ring-[var(--ios-accent-ring)]'
                        : 'border-black/[0.06] dark:border-white/[0.08] bg-[#F2F2F7] dark:bg-[#2C2C2E] hover:opacity-90'
                    }`}
                  >
                    <div
                      className={`h-8 w-full rounded-xl border border-black/[0.08] dark:border-white/[0.08] ${item.previewClass}`}
                    />
                    <div className="flex items-center justify-between gap-1">
                      <span
                        className={`text-xs font-bold truncate ${
                          active
                            ? 'text-[var(--ios-accent)]'
                            : 'text-neutral-700 dark:text-neutral-300'
                        }`}
                      >
                        {item.label}
                      </span>
                      {active && (
                        <Check className="w-3.5 h-3.5 text-[var(--ios-accent)] shrink-0" />
                      )}
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          <div className={`${cardSurfaceClass} xl:col-span-5 p-3.5 sm:p-4 space-y-3`}>
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-extrabold text-neutral-900 dark:text-neutral-100">
                {t.accentColorLabel}
              </span>
              <span className="text-[11px] font-mono text-neutral-400 truncate">
                {ACCENT_PALETTES.find((p) => p.color === settings.accentColor)?.name ||
                  settings.accentColor}
              </span>
            </div>
            <div className="flex flex-wrap items-center gap-3">
              {ACCENT_PALETTES.map((palette) => {
                const isSelected = settings.accentColor === palette.color;
                return (
                  <button
                    key={palette.color}
                    type="button"
                    onClick={() => {
                      triggerHaptic('selection', hapticsEnabled);
                      onUpdateSettings({ ...settings, accentColor: palette.color });
                    }}
                    className={`w-11 h-11 rounded-2xl transition-transform flex items-center justify-center cursor-pointer shadow-xs ${
                      isSelected
                        ? 'scale-105 ring-2 ring-offset-2 ring-[var(--ios-accent)] ring-offset-white dark:ring-offset-[#1C1C1E]'
                        : 'hover:scale-105'
                    }`}
                    style={{ backgroundColor: palette.color }}
                    title={palette.name}
                    aria-label={palette.name}
                  >
                    {isSelected && <Check className="w-4 h-4 text-white stroke-[3]" />}
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {/* SECTION 3: Language */}
      {activeSection === 'language' && (
        <div className="space-y-2.5">
          <div className="px-2 text-[11px] text-neutral-500 dark:text-neutral-400">
            {ui.languageAutoNote}
          </div>
          <div
            className={`${cardSurfaceClass} overflow-hidden grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 divide-y sm:divide-y-0 sm:gap-px sm:bg-black/[0.06] sm:dark:bg-white/[0.08]`}
          >
            {LANGUAGES_LIST.map((lang) => {
              const isSel = settings.language === lang.id;
              return (
                <button
                  key={lang.id}
                  type="button"
                  onClick={() => {
                    triggerHaptic('selection', hapticsEnabled);
                    onUpdateSettings({ ...settings, language: lang.id });
                  }}
                  className={`px-3.5 py-3 min-h-[54px] text-start flex items-center justify-between gap-2 transition-colors cursor-pointer ${
                    isSel
                      ? 'bg-[var(--ios-accent-soft)] text-[var(--ios-accent)]'
                      : 'bg-white dark:bg-[#1C1C1E] hover:bg-neutral-50 dark:hover:bg-[#2C2C2E] text-neutral-800 dark:text-neutral-200'
                  }`}
                >
                  <div className="min-w-0">
                    <div className="text-[13px] font-bold truncate">{lang.label}</div>
                    <div className="text-[10.5px] text-neutral-400 font-mono truncate">
                      {lang.nativeName} · {lang.code}
                    </div>
                  </div>
                  {isSel && (
                    <Check className="w-4 h-4 text-[var(--ios-accent)] shrink-0" />
                  )}
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* SECTION 4: Categories */}
      {activeSection === 'categories' && (
        <div className="space-y-3.5">
          <form
            onSubmit={handleAddCategory}
            className={`${cardSurfaceClass} p-3 flex items-center gap-2`}
          >
            <input
              type="color"
              value={newCatColor}
              onChange={(e) => setNewCatColor(e.target.value)}
              className="w-11 h-11 rounded-xl cursor-pointer border-0 bg-transparent shrink-0"
              aria-label="Category color"
            />
            <input
              type="text"
              value={newCatName}
              onChange={(e) => setNewCatName(e.target.value)}
              placeholder={t.newCategoryPlaceholder}
              className="flex-1 min-w-0 min-h-[44px] px-3 py-2 text-base sm:text-xs bg-[#F2F2F7] dark:bg-[#2C2C2E] rounded-xl border border-black/[0.06] dark:border-white/[0.08] focus:outline-none focus:border-[var(--ios-accent)] text-neutral-900 dark:text-neutral-100"
            />
            <button
              type="submit"
              disabled={!newCatName.trim()}
              className="min-h-[44px] px-4 py-2 rounded-full bg-[var(--ios-accent)] hover:opacity-90 text-white font-bold text-xs disabled:opacity-40 shrink-0 flex items-center gap-1 cursor-pointer transition-all active:scale-[0.98]"
            >
              <Plus className="w-3.5 h-3.5" />
              <span className="whitespace-nowrap">{t.add}</span>
            </button>
          </form>

          <div
            className={`${cardSurfaceClass} overflow-hidden grid grid-cols-1 lg:grid-cols-2 divide-y lg:divide-y-0 lg:gap-px lg:bg-black/[0.06] lg:dark:bg-white/[0.08]`}
          >
            {categories.map((cat) => {
              const count = eventCountByCategory[cat.id] || 0;
              const displayCatName = getCategoryDisplayName(cat, settings.language);
              return (
                <div
                  key={cat.id}
                  className="px-3.5 py-2.5 min-h-[52px] flex items-center justify-between gap-2 bg-white dark:bg-[#1C1C1E]"
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <span
                      className="w-3 h-3 rounded-full shrink-0"
                      style={{ backgroundColor: cat.color }}
                    />
                    <span className="text-[13px] font-bold text-neutral-800 dark:text-neutral-200 truncate">
                      {displayCatName}
                    </span>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <span className="text-[11px] text-neutral-400 font-mono tabular-nums">
                      {count} {ui.itemsUnit}
                    </span>
                    {!cat.isDefault && categories.length > 1 && (
                      <button
                        type="button"
                        onClick={() => handleDeleteCategory(cat.id)}
                        className="w-9 h-9 rounded-lg flex items-center justify-center text-neutral-400 hover:text-rose-500 hover:bg-rose-50 dark:hover:bg-rose-950/30 transition-colors cursor-pointer shrink-0"
                        aria-label={`${t.deleteEvent} ${displayCatName}`}
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* SECTION 5: Backup, Batch Data Cleanup & Storage Management */}
      {activeSection === 'backup' && (
        <div className="space-y-3.5">
          <div className={`${cardSurfaceClass} p-3.5 sm:p-4 space-y-3`}>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="min-w-0">
                <h3 className="text-[13px] font-extrabold text-neutral-900 dark:text-neutral-100">
                  {t.backupSectionLabel}
                </h3>
                <p className="text-[11px] text-neutral-400 mt-0.5">{t.privacyLocalStorageDesc}</p>
              </div>
              <span className="text-[11px] font-mono tabular-nums text-neutral-500 shrink-0">
                {ui.storedRecordsLabel.replace('{count}', String(events.length))} ·{' '}
                {categories.length} {ui.itemsUnit}
              </span>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-2 pt-0.5">
              {/* Merged: 下载备份 + 选择文件夹导出 */}
              <div ref={jsonExportMenuRef} className="relative min-w-0">
                <button
                  type="button"
                  onClick={() => setShowJsonExportMenu((prev) => !prev)}
                  title={`${t.downloadJson} / ${folderExportLabel}`}
                  aria-label={`${t.downloadJson} / ${folderExportLabel}`}
                  aria-expanded={showJsonExportMenu}
                  className="w-full min-h-[44px] flex items-center justify-center gap-1.5 px-2.5 py-2 rounded-full bg-[var(--ios-accent)] hover:opacity-90 text-white text-xs font-bold leading-tight text-center transition-all shadow-xs active:scale-[0.98] cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5 shrink-0" />
                  <span className="truncate max-w-full">
                    {settings.language === 'zh-TW'
                      ? '下載備份'
                      : showChineseWorkdaysOption
                      ? '下载备份'
                      : 'Backup'}
                  </span>
                </button>
                {showJsonExportMenu && (
                  <div className="absolute start-0 top-full mt-1.5 z-30 min-w-[176px] rounded-2xl bg-white dark:bg-[#2C2C2E] border border-black/[0.08] dark:border-white/[0.1] shadow-xl p-1 space-y-0.5">
                    <button
                      type="button"
                      onClick={() => {
                        setShowJsonExportMenu(false);
                        void handleExportData();
                      }}
                      className="w-full flex items-center gap-2 px-2.5 py-2 rounded-xl hover:bg-black/5 dark:hover:bg-white/10 text-start text-xs font-bold text-neutral-800 dark:text-neutral-100 cursor-pointer"
                    >
                      <Download className="w-3.5 h-3.5 text-[var(--ios-accent)] shrink-0" />
                      <span className="truncate">{t.downloadJson}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setShowJsonExportMenu(false);
                        void handleExportDataToFolder();
                      }}
                      className="w-full flex items-center gap-2 px-2.5 py-2 rounded-xl hover:bg-black/5 dark:hover:bg-white/10 text-start text-xs font-bold text-neutral-800 dark:text-neutral-100 cursor-pointer"
                    >
                      <FolderDown className="w-3.5 h-3.5 text-teal-600 dark:text-teal-400 shrink-0" />
                      <span className="truncate">{folderExportLabel}</span>
                    </button>
                  </div>
                )}
              </div>

              <button
                type="button"
                onClick={handlePickAndImportJson}
                title={t.restoreJson}
                aria-label={t.restoreJson}
                className="min-h-[44px] flex items-center justify-center gap-1.5 px-2.5 py-2 rounded-full bg-[#F2F2F7] dark:bg-[#2C2C2E] hover:opacity-90 text-neutral-800 dark:text-neutral-200 text-xs font-bold leading-tight text-center cursor-pointer transition-all border border-black/[0.06] dark:border-white/[0.08] min-w-0"
              >
                <Upload className="w-3.5 h-3.5 shrink-0" />
                <span className="truncate max-w-full">
                  {settings.language === 'zh-TW'
                    ? '還原備份'
                    : showChineseWorkdaysOption
                    ? '恢复备份'
                    : 'Restore'}
                </span>
              </button>

              <button
                type="button"
                onClick={handleExportIcs}
                title={t.exportIcs}
                aria-label={t.exportIcs}
                className="min-h-[44px] flex items-center justify-center gap-1.5 px-2.5 py-2 rounded-full bg-[#F2F2F7] dark:bg-[#2C2C2E] hover:opacity-90 text-neutral-800 dark:text-neutral-200 text-xs font-bold leading-tight text-center transition-all border border-black/[0.06] dark:border-white/[0.08] active:scale-[0.98] cursor-pointer min-w-0"
              >
                <Download className="w-3.5 h-3.5 shrink-0" />
                <span className="xl:hidden truncate max-w-full">
                  {settings.language === 'zh-TW'
                    ? '匯出ICS'
                    : showChineseWorkdaysOption
                    ? '导出ICS'
                    : 'Exp ICS'}
                </span>
                <span className="hidden xl:inline truncate">
                  {settings.language === 'zh-TW'
                    ? '匯出iCalendar'
                    : showChineseWorkdaysOption
                    ? '导出iCalendar'
                    : 'Export ICS'}
                </span>
              </button>

              <button
                type="button"
                onClick={handlePickAndImportIcs}
                title={t.importIcs}
                aria-label={t.importIcs}
                className="min-h-[44px] flex items-center justify-center gap-1.5 px-2.5 py-2 rounded-full bg-[#F2F2F7] dark:bg-[#2C2C2E] hover:opacity-90 text-neutral-800 dark:text-neutral-200 text-xs font-bold leading-tight text-center cursor-pointer transition-all border border-black/[0.06] dark:border-white/[0.08] min-w-0"
              >
                <Upload className="w-3.5 h-3.5 shrink-0" />
                <span className="xl:hidden truncate max-w-full">
                  {settings.language === 'zh-TW'
                    ? '匯入ICS'
                    : showChineseWorkdaysOption
                    ? '导入ICS'
                    : 'Imp ICS'}
                </span>
                <span className="hidden xl:inline truncate">
                  {settings.language === 'zh-TW'
                    ? '匯入iCalendar'
                    : showChineseWorkdaysOption
                    ? '导入iCalendar'
                    : 'Import ICS'}
                </span>
              </button>

              <button
                type="button"
                onClick={() => {
                  onResetSampleEvents();
                  showNotice(t.clearAll, 'success', 2500);
                }}
                title={t.clearAll}
                aria-label={t.clearAll}
                className="col-span-2 sm:col-span-1 min-h-[44px] flex items-center justify-center gap-1.5 px-2.5 py-2 rounded-full bg-[#F2F2F7] dark:bg-[#2C2C2E] hover:opacity-85 text-[#FF3B30] border border-black/[0.06] dark:border-white/[0.08] text-xs font-bold leading-tight text-center transition-all cursor-pointer min-w-0"
              >
                <RotateCcw className="w-3.5 h-3.5 shrink-0" />
                <span className="xl:hidden truncate max-w-full">
                  {showChineseWorkdaysOption ? '清空日程' : 'Clear'}
                </span>
                <span className="hidden xl:inline truncate">{t.clearAll}</span>
              </button>
            </div>
          </div>

          {/* Unlimited IndexedDB Offline Vault Expansion & Full-Site Backup */}
          <div className={`${cardSurfaceClass} p-3.5 sm:p-4 space-y-3`}>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 min-w-0">
                <HardDrive className="w-4 h-4 text-[var(--ios-accent)] shrink-0" />
                <div className="min-w-0">
                  <h3 className="text-[13px] font-extrabold text-neutral-900 dark:text-neutral-100">
                    全站离线库扩容与无上限备份
                  </h3>
                  <p className="text-[11px] text-neutral-400 mt-0.5">
                    包含 IndexedDB 雅思语料、法律法规全文、观点荟萃、人生指南、宏观档案及日程待办进度，支持流式大文件与 GZIP 高压缩。
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={() => void handleEnablePersistentStorage()}
                  className={`px-2.5 py-1 rounded-full text-[11px] font-bold border transition-colors cursor-pointer ${
                    offlineReport?.persisted
                      ? 'bg-[#30D158]/15 border-[#30D158]/25 text-emerald-700 dark:text-[#32D74B]'
                      : 'bg-[#F2F2F7] dark:bg-[#2C2C2E] border-black/[0.06] dark:border-white/[0.08] text-neutral-700 dark:text-neutral-200'
                  }`}
                >
                  {offlineReport?.persisted ? '持久化防清理：已启用' : '开启持久化保护'}
                </button>
                <button
                  type="button"
                  onClick={() => void refreshOfflineStorage()}
                  className="p-1.5 rounded-full bg-[#F2F2F7] dark:bg-[#2C2C2E] hover:opacity-80 text-neutral-600 dark:text-neutral-300 cursor-pointer"
                  aria-label="刷新离线存储配额"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>

            {offlineReport && (
              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-2 text-[11px]">
                <div className="rounded-xl bg-[#F2F2F7] dark:bg-[#2C2C2E] border border-black/[0.04] dark:border-white/[0.06] px-2.5 py-2">
                  <div className="text-neutral-400">IndexedDB 已用</div>
                  <div className="font-bold font-mono tabular-nums text-neutral-900 dark:text-neutral-100 mt-0.5">
                    {formatBytesLabel(offlineReport.totalIdbBytes)}
                  </div>
                </div>
                <div className="rounded-xl bg-[#F2F2F7] dark:bg-[#2C2C2E] border border-black/[0.04] dark:border-white/[0.06] px-2.5 py-2">
                  <div className="text-neutral-400">浏览器可用配额</div>
                  <div className="font-bold font-mono tabular-nums text-neutral-900 dark:text-neutral-100 mt-0.5">
                    {offlineReport.browserQuotaBytes
                      ? formatBytesLabel(offlineReport.browserQuotaBytes)
                      : '动态扩容'}
                  </div>
                </div>
                <div className="rounded-xl bg-[#F2F2F7] dark:bg-[#2C2C2E] border border-black/[0.04] dark:border-white/[0.06] px-2.5 py-2">
                  <div className="text-neutral-400">雅思 · 法规 · 指南</div>
                  <div className="font-bold font-mono tabular-nums text-neutral-900 dark:text-neutral-100 mt-0.5">
                    {formatBytesLabel(
                      offlineReport.englishBytes +
                        offlineReport.lawsPackBytes +
                        offlineReport.lawsFullTextBytes +
                        offlineReport.lifeGuideBytes
                    )}
                  </div>
                </div>
                <div className="rounded-xl bg-[#F2F2F7] dark:bg-[#2C2C2E] border border-black/[0.04] dark:border-white/[0.06] px-2.5 py-2">
                  <div className="text-neutral-400">观点 · 宏观 · 进度</div>
                  <div className="font-bold font-mono tabular-nums text-neutral-900 dark:text-neutral-100 mt-0.5">
                    {formatBytesLabel(
                      offlineReport.opinionsBytes +
                        offlineReport.macroBytes +
                        offlineReport.progressBytes
                    )}
                  </div>
                </div>
              </div>
            )}

            {vaultProgressText && (
              <div className="rounded-xl bg-[var(--ios-accent-soft)] border border-[var(--ios-accent-ring)] px-3 py-2 text-xs font-semibold text-[var(--ios-accent)]">
                {vaultProgressText}
              </div>
            )}

            <div className="grid grid-cols-2 gap-2 pt-0.5">
              {/* Merged: 全量离线库导出 (.json) + 全量压缩备份 (.json.gz) */}
              <div ref={vaultExportMenuRef} className="relative min-w-0">
                <button
                  type="button"
                  disabled={isVaultBusy}
                  onClick={() => setShowVaultExportMenu((prev) => !prev)}
                  aria-expanded={showVaultExportMenu}
                  className="w-full min-h-[44px] flex items-center justify-center gap-1.5 px-3 py-2 rounded-full bg-[var(--ios-accent)] hover:opacity-90 disabled:opacity-60 text-white text-xs font-bold transition-all shadow-xs active:scale-[0.98] cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5 shrink-0" />
                  <span className="truncate">全量离线库导出</span>
                  <ChevronDown
                    className={`w-3.5 h-3.5 shrink-0 transition-transform ${
                      showVaultExportMenu ? 'rotate-180' : ''
                    }`}
                  />
                </button>
                {showVaultExportMenu && (
                  <div className="absolute start-0 top-full mt-1.5 z-30 w-full min-w-[196px] rounded-2xl bg-white dark:bg-[#2C2C2E] border border-black/[0.08] dark:border-white/[0.1] shadow-xl p-1 space-y-0.5">
                    <button
                      type="button"
                      disabled={isVaultBusy}
                      onClick={() => {
                        setShowVaultExportMenu(false);
                        void handleExportFullVault(false);
                      }}
                      className="w-full flex items-center gap-2 px-2.5 py-2 rounded-xl hover:bg-black/5 dark:hover:bg-white/10 text-start text-xs font-bold text-neutral-800 dark:text-neutral-100 cursor-pointer"
                    >
                      <Download className="w-3.5 h-3.5 text-[var(--ios-accent)] shrink-0" />
                      <span className="truncate">全量离线库导出 (.json)</span>
                    </button>
                    <button
                      type="button"
                      disabled={isVaultBusy}
                      onClick={() => {
                        setShowVaultExportMenu(false);
                        void handleExportFullVault(true);
                      }}
                      className="w-full flex items-center gap-2 px-2.5 py-2 rounded-xl hover:bg-black/5 dark:hover:bg-white/10 text-start text-xs font-bold text-neutral-800 dark:text-neutral-100 cursor-pointer"
                    >
                      <Download className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400 shrink-0" />
                      <span className="truncate">全量压缩备份 (.json.gz)</span>
                    </button>
                    <button
                      type="button"
                      disabled={isVaultBusy}
                      onClick={() => {
                        setShowVaultExportMenu(false);
                        void handleExportFullVault(false, true);
                      }}
                      className="w-full flex items-center gap-2 px-2.5 py-2 rounded-xl hover:bg-black/5 dark:hover:bg-white/10 text-start text-xs font-bold text-neutral-800 dark:text-neutral-100 cursor-pointer"
                    >
                      <Check className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
                      <span className="truncate">复制完整 JSON 到剪贴板</span>
                    </button>
                  </div>
                )}
              </div>

              <button
                type="button"
                disabled={isVaultBusy}
                onClick={() => void handleImportFullVault()}
                className="min-h-[44px] flex items-center justify-center gap-1.5 px-3 py-2 rounded-full bg-[#F2F2F7] dark:bg-[#2C2C2E] hover:opacity-90 disabled:opacity-60 text-neutral-800 dark:text-neutral-200 text-xs font-bold cursor-pointer transition-all border border-black/[0.06] dark:border-white/[0.08] min-w-0"
              >
                <Upload className="w-3.5 h-3.5 shrink-0" />
                <span className="truncate">无上限恢复全量备份</span>
              </button>
            </div>

            <div className="flex justify-end">
              <button
                type="button"
                disabled={isVaultBusy}
                onClick={() => setShowPasteBackupModal(true)}
                className="text-[11px] font-bold text-blue-600 dark:text-blue-400 hover:underline cursor-pointer"
              >
                文件选择器异常？点此粘贴 JSON 文本恢复
              </button>
            </div>

            {showPasteBackupModal && (
              <div
                className="fixed inset-0 z-[130] bg-black/50 backdrop-blur-xs flex items-center justify-center p-4"
                onClick={() => setShowPasteBackupModal(false)}
              >
                <div
                  onClick={(e) => e.stopPropagation()}
                  className="w-full max-w-md rounded-2xl bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-white/15 p-4 shadow-2xl space-y-3"
                >
                  <div className="flex items-center justify-between gap-2">
                    <h4 className="text-sm font-extrabold text-neutral-900 dark:text-neutral-100">
                      粘贴 JSON 备份文本恢复
                    </h4>
                    <CircleCloseButton
                      dataBack={showPasteBackupModal}
                      onClick={() => setShowPasteBackupModal(false)}
                      ariaLabel="关闭"
                    />
                  </div>
                  <textarea
                    rows={6}
                    value={pasteBackupText}
                    onChange={(e) => setPasteBackupText(e.target.value)}
                    placeholder="在此粘贴导出的 .json 备份完整文本..."
                    className="w-full rounded-xl border border-black/[0.08] dark:border-white/[0.1] bg-[#F2F2F7] dark:bg-[#2C2C2E] p-2.5 text-base sm:text-xs font-mono text-neutral-900 dark:text-neutral-100 focus:outline-none focus:ring-2 focus:ring-[var(--ios-accent)]"
                  />
                  <div className="flex items-center justify-end gap-2">
                    <button
                      type="button"
                      onClick={() => setShowPasteBackupModal(false)}
                      className="px-3 py-1.5 rounded-full bg-[#F2F2F7] dark:bg-[#2C2C2E] text-xs font-bold text-neutral-700 dark:text-neutral-200 cursor-pointer"
                    >
                      取消
                    </button>
                    <button
                      type="button"
                      disabled={isVaultBusy || !pasteBackupText.trim()}
                      onClick={() => void handlePasteBackupRestore()}
                      className="px-3.5 py-1.5 rounded-full bg-[var(--ios-accent)] hover:opacity-90 disabled:opacity-50 text-xs font-bold text-white cursor-pointer"
                    >
                      立即原子恢复
                    </button>
                  </div>
                </div>
              </div>
            )}
          </div>

          {/* Batch Data Cleanup */}
          <div className={`${cardSurfaceClass} p-3.5 sm:p-4 space-y-3`}>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-1.5">
                <Trash2 className="w-3.5 h-3.5 text-rose-500 shrink-0" />
                <h3 className="text-[13px] font-extrabold text-neutral-900 dark:text-neutral-100">
                  {ui.batchCleanupTitle}
                </h3>
              </div>
              <span className="text-[11px] font-mono tabular-nums text-neutral-500">
                {ui.batchCleanupMatched
                  .replace('{count}', String(cleanupCandidates.length))
                  .replace('{kb}', String(estimatedCleanupKb))}
              </span>
            </div>

            {/* Time Range Options (Even multi-viewport frosted bar) */}
            <div className="grid grid-cols-3 sm:grid-cols-5 gap-1 p-1 rounded-2xl sm:rounded-full bg-black/[0.06] dark:bg-white/[0.08] w-full">
              {(
                [
                  { id: '1y', label: ui.cleanupRange1y },
                  { id: '6m', label: ui.cleanupRange6m },
                  { id: '3m', label: ui.cleanupRange3m },
                  { id: 'all', label: ui.cleanupRangeAll },
                  { id: 'custom', label: ui.cleanupRangeCustom },
                ] as const
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => {
                    setCleanupRange(opt.id);
                    setSelectedCleanupIds(new Set());
                  }}
                  className={`px-2 py-1 rounded-full text-[11px] text-center truncate transition-all cursor-pointer ${
                    cleanupRange === opt.id
                      ? 'bg-white text-neutral-950 dark:bg-[#3A3A3C] dark:text-white shadow-[0_1px_4px_rgba(0,0,0,0.08),0_0_0_0.5px_rgba(0,0,0,0.04)] dark:shadow-[0_1px_4px_rgba(0,0,0,0.35),inset_0_1px_0_rgba(255,255,255,0.12)] font-bold'
                      : 'text-neutral-600 dark:text-neutral-400 hover:text-neutral-900 dark:hover:text-neutral-100 font-semibold'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>

            {cleanupRange === 'custom' && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
                <input
                  type="date"
                  value={cleanupStartDate}
                  onChange={(e) => {
                    setCleanupStartDate(e.target.value);
                    setSelectedCleanupIds(new Set());
                  }}
                  className="w-full min-h-[42px] px-2.5 py-1.5 rounded-xl bg-[#F2F2F7] dark:bg-[#2C2C2E] border border-black/[0.06] dark:border-white/[0.08] text-base sm:text-xs font-mono text-neutral-800 dark:text-neutral-100"
                  aria-label={ui.cleanupStartDateAria}
                />
                <input
                  type="date"
                  value={cleanupEndDate}
                  onChange={(e) => {
                    setCleanupEndDate(e.target.value);
                    setSelectedCleanupIds(new Set());
                  }}
                  className="w-full min-h-[42px] px-2.5 py-1.5 rounded-xl bg-[#F2F2F7] dark:bg-[#2C2C2E] border border-black/[0.06] dark:border-white/[0.08] text-base sm:text-xs font-mono text-neutral-800 dark:text-neutral-100"
                  aria-label={ui.cleanupEndDateAria}
                />
              </div>
            )}

            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2">
                <select
                  value={cleanupCategoryId}
                  onChange={(e) => {
                    setCleanupCategoryId(e.target.value);
                    setSelectedCleanupIds(new Set());
                  }}
                  className="min-h-[40px] px-2.5 py-1.5 rounded-xl bg-[#F2F2F7] dark:bg-[#2C2C2E] border border-black/[0.06] dark:border-white/[0.08] text-base sm:text-xs font-semibold text-neutral-800 dark:text-neutral-100"
                  aria-label={ui.cleanupCategoryAria}
                >
                  <option value="all">{ui.cleanupAllCategories}</option>
                  {categories.map((cat) => (
                    <option key={cat.id} value={cat.id}>
                      {getCategoryDisplayName(cat, settings.language)}
                    </option>
                  ))}
                </select>

                <button
                  type="button"
                  onClick={() => {
                    setCleanupOnlyCompleted((prev) => !prev);
                    setSelectedCleanupIds(new Set());
                  }}
                  className={`min-h-[36px] inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl text-xs font-semibold border transition-colors cursor-pointer ${
                    cleanupOnlyCompleted
                      ? 'bg-emerald-500/12 border-emerald-500/30 text-emerald-700 dark:text-emerald-300'
                      : 'bg-neutral-100 dark:bg-neutral-800 border-neutral-200 dark:border-neutral-700 text-neutral-600 dark:text-neutral-300'
                  }`}
                >
                  {cleanupOnlyCompleted ? (
                    <CheckSquare className="w-3.5 h-3.5" />
                  ) : (
                    <Square className="w-3.5 h-3.5" />
                  )}
                  <span>{ui.cleanupCompletedOnly}</span>
                </button>
              </div>

              {cleanupCandidates.length > 0 && (
                <button
                  type="button"
                  onClick={handleToggleSelectAllCleanup}
                  className="min-h-[34px] px-1 text-[11px] font-bold text-blue-600 dark:text-blue-400 hover:underline cursor-pointer"
                >
                  {selectedCleanupIds.size === cleanupCandidates.length
                    ? ui.cleanupDeselectAll
                    : ui.cleanupSelectAll}
                </button>
              )}
            </div>

            {cleanupCandidates.length === 0 ? (
              <div className="py-3.5 text-center text-xs text-neutral-400 rounded-xl bg-neutral-100/60 dark:bg-neutral-800/40">
                {ui.cleanupNoMatch}
              </div>
            ) : (
              <div className="max-h-44 overflow-y-auto space-y-1.5 pe-1">
                {cleanupCandidates.map((evt) => {
                  const checked = selectedCleanupIds.has(evt.id);
                  const cat = categories.find((c) => c.id === evt.categoryId);
                  return (
                    <button
                      key={`clean_${evt.id}`}
                      type="button"
                      onClick={() => handleToggleCleanupId(evt.id)}
                      className={`w-full min-h-[42px] flex items-center justify-between gap-2 px-3 py-2 rounded-xl border text-start transition-colors cursor-pointer ${
                        checked
                          ? 'bg-rose-500/10 border-rose-500/30 text-neutral-900 dark:text-neutral-100'
                          : 'bg-neutral-50/90 dark:bg-neutral-800/60 border-neutral-200/70 dark:border-neutral-700/60 text-neutral-700 dark:text-neutral-200'
                      }`}
                    >
                      <div className="flex items-center gap-2 min-w-0 flex-1">
                        {checked ? (
                          <CheckSquare className="w-3.5 h-3.5 text-rose-500 shrink-0" />
                        ) : (
                          <Square className="w-3.5 h-3.5 text-neutral-400 shrink-0" />
                        )}
                        <span
                          className="w-2 h-2 rounded-full shrink-0"
                          style={{ backgroundColor: cat?.color || '#64748B' }}
                        />
                        <span className="text-xs font-semibold truncate">{evt.title}</span>
                      </div>
                      <span className="text-[10px] font-mono tabular-nums text-neutral-400 shrink-0">
                        {evt.startDate}
                        {evt.isCompleted ? ui.cleanupDoneTag : ''}
                      </span>
                    </button>
                  );
                })}
              </div>
            )}

            <div className="flex items-center justify-end">
              <button
                type="button"
                disabled={cleanupCandidates.length === 0}
                onClick={handleExecuteBatchCleanup}
                className="min-h-[40px] flex items-center gap-1.5 px-4 py-2 rounded-full bg-[#F2F2F7] dark:bg-[#2C2C2E] hover:opacity-85 disabled:opacity-40 text-[#FF3B30] border border-black/[0.06] dark:border-white/[0.08] text-xs font-bold transition-all active:scale-95 cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>
                  {selectedCleanupIds.size > 0
                    ? ui.cleanupDeleteSelected.replace('{count}', String(selectedCleanupIds.size))
                    : ui.cleanupDeleteAllMatched.replace(
                        '{count}',
                        String(cleanupCandidates.length)
                      )}
                </span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );

  const DrillChevron = isRtl ? ChevronLeft : ChevronRight;
  const headerTitle =
    !isDesktopMd && mobilePanel === 'home' ? t.settingsTitle : activeSectionMeta.label;
  const handleHeaderBack = () => {
    if (!isDesktopMd && mobilePanel !== 'home') {
      closeMobileSection();
      return;
    }
    onBack?.();
  };

  return (
    <div
      dir={isRtl ? 'rtl' : 'ltr'}
      className="flex-1 flex flex-col h-full overflow-y-auto select-none pb-[calc(env(safe-area-inset-bottom)+84px)] bg-[#F2F2F7] dark:bg-black"
    >
      <PushHeader
        title={headerTitle}
        onBack={handleHeaderBack}
        backAriaLabel={t.backButton}
        backDataBack={!isDesktopMd && mobilePanel !== 'home' && !showPasteBackupModal}
        rightSlot={
          onRefreshAll && !settings.offlineMode ? (
            <button
              type="button"
              onClick={onRefreshAll}
              disabled={isRefreshingAll}
              title={ui.refreshLabel}
              aria-label={ui.refreshLabel}
              className="relative w-8 h-8 rounded-full bg-transparent flex items-center justify-center text-[#3A3A3C] dark:text-white/85 hover:bg-black/[0.04] dark:hover:bg-white/[0.08] active:scale-90 transition-all cursor-pointer disabled:opacity-50 after:content-[''] after:absolute after:-inset-[6px] after:rounded-full"
            >
              <RefreshCw className={`w-[18px] h-[18px] stroke-[1.8] ${isRefreshingAll ? 'animate-spin' : ''}`} />
            </button>
          ) : undefined
        }
      />

      <div className="px-3 sm:px-5 lg:px-8 max-w-7xl mx-auto w-full space-y-3 pt-3">
        {/* 30-Day Unbacked-Up Gentle Reminder Banner */}
        {backupReminderInfo.shouldRemind && !dismissedBackupBanner && (
          <div className="px-3.5 py-2.5 rounded-2xl bg-white dark:bg-[#1C1C1E] border border-black/[0.06] dark:border-white/[0.08] text-neutral-800 dark:text-neutral-200 text-xs flex flex-wrap items-center justify-between gap-2 animate-fade-in">
            <div className="flex items-center gap-2 min-w-0">
              <AlertCircle className="w-4 h-4 text-amber-500 shrink-0" />
              <span className="font-medium leading-snug">
                {backupReminderInfo.neverBackedUp
                  ? ui.backupReminderNever
                  : ui.backupReminderBannerTitle.replace(
                      '{days}',
                      String(Math.max(30, backupReminderInfo.daysElapsed))
                    )}
              </span>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={handleExportData}
                className="min-h-[34px] px-3 py-1 rounded-full bg-[var(--ios-accent)] hover:opacity-90 text-white text-[11px] font-bold transition-colors cursor-pointer"
              >
                {ui.backupReminderAction}
              </button>
              <button
                type="button"
                onClick={() => setDismissedBackupBanner(true)}
                className="min-h-[34px] px-2 text-[11px] text-neutral-500 dark:text-neutral-400 hover:underline cursor-pointer"
              >
                {t.cancel}
              </button>
            </div>
          </div>
        )}

        {/* Action Feedback Banner */}
        {notice && (
          <div
            role="status"
            aria-live="polite"
            className={`px-3.5 py-2.5 rounded-2xl text-xs font-bold animate-fade-in flex items-center gap-2 border ${
              notice.tone === 'warning'
                ? 'bg-amber-500/15 border-amber-500/30 text-amber-800 dark:text-amber-200'
                : 'bg-[#30D158]/15 border-[#30D158]/25 text-emerald-700 dark:text-[#32D74B]'
            }`}
          >
            {notice.tone === 'warning' ? (
              <AlertCircle className="w-4 h-4 shrink-0" />
            ) : (
              <Check className="w-4 h-4 shrink-0" />
            )}
            <span>{notice.text}</span>
          </div>
        )}

        {/* ==================== MOBILE (< md / < 768px): Native iOS Inset-Grouped Master / Drill-Down ==================== */}
        <div className="md:hidden space-y-3">
          {mobilePanel === 'home' ? (
            <div className="space-y-3 animate-fade-in">
              {/* Primary Settings Group 1: General, Appearance, Language */}
              <div className={`${cardSurfaceClass} overflow-hidden divide-y divide-black/[0.06] dark:divide-white/[0.08]`}>
                {sections.slice(0, 3).map((sec) => {
                  const Icon = sec.icon;
                  return (
                    <button
                      key={sec.id}
                      type="button"
                      onClick={() => openMobileSection(sec.id)}
                      className="w-full px-3.5 py-3 min-h-[54px] flex items-center justify-between gap-3 text-start hover:bg-neutral-50/70 dark:hover:bg-white/[0.04] active:bg-neutral-100/80 dark:active:bg-white/[0.08] transition-colors cursor-pointer"
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <div
                          className={`w-8 h-8 rounded-xl flex items-center justify-center shrink-0 ${sec.iconBgClass}`}
                        >
                          <Icon className="w-4 h-4" />
                        </div>
                        <span className="text-[13.5px] font-bold text-neutral-900 dark:text-neutral-100 truncate">
                          {sec.label}
                        </span>
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        {sec.id === 'appearance' && (
                          <span
                            className="w-3 h-3 rounded-full border border-white/60 dark:border-black/40 shrink-0"
                            style={{ backgroundColor: settings.accentColor }}
                          />
                        )}
                        <span className="text-xs text-neutral-400 dark:text-neutral-500 truncate max-w-[120px]">
                          {sec.summary}
                        </span>
                        <DrillChevron className="w-4 h-4 text-neutral-400 shrink-0" strokeWidth={1.75} />
                      </div>
                    </button>
                  );
                })}
              </div>

              {/* Primary Settings Group 2: Categories & Backup */}
              <div className={`${cardSurfaceClass} overflow-hidden divide-y divide-black/[0.06] dark:divide-white/[0.08]`}>
                {sections.slice(3).map((sec) => {
                  const Icon = sec.icon;
                  return (
                    <button
                      key={sec.id}
                      type="button"
                      onClick={() => openMobileSection(sec.id)}
                      className="w-full px-3.5 py-3 min-h-[54px] flex items-center justify-between gap-3 text-start hover:bg-neutral-50/70 dark:hover:bg-white/[0.04] active:bg-neutral-100/80 dark:active:bg-white/[0.08] transition-colors cursor-pointer"
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <div
                          className={`w-8 h-8 rounded-xl flex items-center justify-center shrink-0 ${sec.iconBgClass}`}
                        >
                          <Icon className="w-4 h-4" />
                        </div>
                        <span className="text-[13.5px] font-bold text-neutral-900 dark:text-neutral-100 truncate">
                          {sec.label}
                        </span>
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <span className="text-xs font-mono tabular-nums text-neutral-400 dark:text-neutral-500">
                          {sec.summary}
                        </span>
                        <DrillChevron className="w-4 h-4 text-neutral-400 shrink-0" strokeWidth={1.75} />
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
          ) : (
            <div className="space-y-3 animate-fade-in">
              {renderActiveSectionContent()}
            </div>
          )}
        </div>

        {/* ==================== TABLET & DESKTOP (>= md / >= 768px): Split-Pane Master-Detail ==================== */}
        <div className="hidden md:block space-y-3.5">
          <div className="grid grid-cols-12 gap-4 lg:gap-5 items-start">
            {/* Sticky Master Sidebar */}
            <div className="col-span-4 xl:col-span-3 space-y-3 sticky top-16">
            <div className={`${cardSurfaceClass} overflow-hidden divide-y divide-black/[0.06] dark:divide-white/[0.08]`}>
              {sections.map((sec) => {
                const Icon = sec.icon;
                const isActive = activeSection === sec.id;
                return (
                  <button
                    key={sec.id}
                    type="button"
                    onClick={() => {
                      triggerHaptic('selection', hapticsEnabled);
                      setActiveSection(sec.id);
                    }}
                    className={`w-full px-3.5 py-2.5 min-h-[52px] flex items-center justify-between gap-2.5 text-start transition-colors cursor-pointer ${
                      isActive
                        ? 'bg-[var(--ios-accent)] text-white'
                        : 'text-neutral-800 dark:text-neutral-200 hover:bg-neutral-50/80 dark:hover:bg-white/[0.05]'
                    }`}
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <div
                        className={`w-7 h-7 rounded-lg flex items-center justify-center shrink-0 ${
                          isActive
                            ? 'bg-white/20 text-white'
                            : sec.iconBgClass
                        }`}
                      >
                        <Icon className="w-3.5 h-3.5" />
                      </div>
                      <span className="text-[13px] font-bold truncate">{sec.label}</span>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      {sec.id === 'appearance' && (
                        <span
                          className="w-2.5 h-2.5 rounded-full border border-white/50 dark:border-black/30 shrink-0"
                          style={{ backgroundColor: settings.accentColor }}
                        />
                      )}
                      <span
                        className={`text-[11px] font-mono tabular-nums truncate max-w-[90px] ${
                          isActive
                            ? 'text-white/80'
                            : 'text-neutral-400 dark:text-neutral-500'
                        }`}
                      >
                        {sec.summary}
                      </span>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

            {/* Detail Content Pane */}
            <div className="col-span-8 xl:col-span-9 min-w-0">
              {renderActiveSectionContent()}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
