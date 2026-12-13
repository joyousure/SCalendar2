import React, { useState, useEffect, useRef } from 'react';
import { AppSettings, EventCategory, Language, ThemeMode } from '../types/calendar';
import { getTranslation, getExtraLabels, isChineseLocale, isRtlLanguage } from '../utils/i18n';
import {
  ACCENT_PALETTES,
  exportDatabaseBackup,
  importDatabaseBackup,
  getCategoryDisplayName,
} from '../utils/storage';
import {
  autoLoadChineseHolidays,
  fetchChineseHolidaysOnline,
  getLatestAvailableHolidayYear,
} from '../utils/holidayCn';
import { triggerHaptic } from '../utils/haptics';
import {
  saveFileToDevice,
  saveFileToChosenDirectory,
  pickFileFromDevice,
  formatLocalBackupFilename,
} from '../utils/fileTransfer';
import {
  getSystemNotificationPermission,
  requestSystemNotificationPermission,
  sendTestSystemNotification,
  getSystemNotifUi,
  SystemNotificationPermission,
} from '../utils/systemNotifications';
import {
  Palette,
  Globe,
  Sliders,
  FolderSync,
  Tag,
  Check,
  RefreshCw,
  Trash2,
  Bell,
  Download,
  FolderDown,
  Upload,
} from 'lucide-react';
import { CircleCloseButton } from './IosNavChrome';

interface SettingsModalProps {
  isOpen: boolean;
  onClose: () => void;
  settings: AppSettings;
  onUpdateSettings: (settings: AppSettings) => void;
  categories: EventCategory[];
  onUpdateCategories: (categories: EventCategory[]) => void;
  onResetSampleEvents: () => void;
  currentYear?: number;
}

type SettingsSection = 'preferences' | 'appearance' | 'language' | 'backup' | 'categories';

export const SettingsModal: React.FC<SettingsModalProps> = ({
  isOpen,
  onClose,
  settings,
  onUpdateSettings,
  categories,
  onUpdateCategories,
  onResetSampleEvents,
  currentYear,
}) => {
  const t = getTranslation(settings.language);
  const ui = getExtraLabels(settings.language);
  const isRtl = isRtlLanguage(settings.language);
  const [activeSection, setActiveSection] = useState<SettingsSection>('preferences');
  const [newCatName, setNewCatName] = useState('');
  const [newCatColor, setNewCatColor] = useState('#2563EB');
  const [importMessage, setImportMessage] = useState<string | null>(null);
  const [isSyncingHolidays, setIsSyncingHolidays] = useState(false);
  const [sysPerm, setSysPerm] = useState<SystemNotificationPermission>('default');
  const [showExportMenu, setShowExportMenu] = useState(false);
  const exportMenuRef = useRef<HTMLDivElement | null>(null);
  const isZh = isChineseLocale(settings.language);
  const resolvedBaseYear = currentYear || new Date().getFullYear();
  const [latestHolidayYear, setLatestHolidayYear] = useState<number>(() =>
    getLatestAvailableHolidayYear(resolvedBaseYear)
  );

  useEffect(() => {
    if (!isOpen) return;
    getSystemNotificationPermission().then(setSysPerm).catch(() => {});
    setLatestHolidayYear(getLatestAvailableHolidayYear(resolvedBaseYear));
    if (!settings.offlineMode) {
      autoLoadChineseHolidays(resolvedBaseYear);
    }
    const handleHolidayUpdated = () => {
      setLatestHolidayYear(getLatestAvailableHolidayYear(resolvedBaseYear));
    };
    window.addEventListener('holiday-cn-updated', handleHolidayUpdated);
    return () => window.removeEventListener('holiday-cn-updated', handleHolidayUpdated);
  }, [isOpen, resolvedBaseYear, settings.offlineMode]);

  useEffect(() => {
    if (!showExportMenu) return;
    const handleOutside = (e: MouseEvent) => {
      if (exportMenuRef.current && !exportMenuRef.current.contains(e.target as Node)) {
        setShowExportMenu(false);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, [showExportMenu]);

  if (!isOpen) return null;

  const sysUi = getSystemNotifUi(settings.language);
  const folderExportLabel =
    settings.language === 'zh-CN'
      ? '选择文件夹导出'
      : settings.language === 'zh-TW'
      ? '選擇資料夾匯出'
      : 'Save to Folder';

  const handleExportJson = async () => {
    const jsonStr = exportDatabaseBackup();
    const filename = formatLocalBackupFilename('LifeOS-Backup', 'json');
    const res = await saveFileToDevice(filename, jsonStr, 'application/json;charset=utf-8');
    if (res.ok) {
      setImportMessage(
        res.pathHint ? `${ui.backupSavedMsg} (${res.pathHint})` : ui.backupSavedMsg
      );
    } else if (res.error !== 'cancelled') {
      setImportMessage(res.error || 'Export Failed');
    }
  };

  const handleExportToFolder = async () => {
    const jsonStr = exportDatabaseBackup();
    const filename = formatLocalBackupFilename('LifeOS-Backup', 'json');
    const res = await saveFileToChosenDirectory(filename, jsonStr, 'application/json;charset=utf-8');
    if (res.ok) {
      setImportMessage(
        res.pathHint ? `${ui.backupSavedMsg} (${res.pathHint})` : ui.backupSavedMsg
      );
    } else if (res.error !== 'cancelled') {
      setImportMessage(res.error || 'Export Failed');
    }
  };

  const handlePickAndImportJson = async () => {
    const file = await pickFileFromDevice({
      accept: 'application/json,text/plain,.json,*/*',
      mimeTypes: ['application/json', 'text/plain'],
      description: 'Calendar Backup JSON',
    });
    if (!file) return;
    try {
      const content = await file.text();
      const res = importDatabaseBackup(content);
      if (res.success) {
        setImportMessage(`${t.restoreJson} (${res.eventCount})`);
        setTimeout(() => window.location.reload(), 1000);
      } else {
        setImportMessage(res.error || ui.backupInvalidMsg);
      }
    } catch {
      setImportMessage(ui.backupInvalidMsg);
    }
  };

  const handleRequestSysPerm = async () => {
    const nextPerm = await requestSystemNotificationPermission();
    setSysPerm(nextPerm);
    if (nextPerm === 'granted') {
      onUpdateSettings({ ...settings, enableSystemNotifications: true });
      setImportMessage(sysUi.statusGranted);
    } else {
      setImportMessage(sysUi.testNeedPerm);
    }
  };

  const handleTestSysNotif = async () => {
    const res = await sendTestSystemNotification(settings.language);
    const refreshed = await getSystemNotificationPermission();
    setSysPerm(refreshed);
    setImportMessage(res === 'sent' ? sysUi.testSentOk : sysUi.testNeedPerm);
  };

  const handleAddCategory = () => {
    if (!newCatName.trim()) return;
    onUpdateCategories([
      ...categories,
      { id: 'cat-' + Date.now(), name: newCatName.trim(), color: newCatColor },
    ]);
    setNewCatName('');
  };

  const handleDeleteCategory = (id: string) => {
    onUpdateCategories(categories.filter((c) => c.id !== id));
  };

  const handleSyncHolidays = async () => {
    setIsSyncingHolidays(true);
    try {
      const y = resolvedBaseYear;
      const nextY = Math.max(y + 1, 2027);
      await Promise.allSettled([fetchChineseHolidaysOnline(y), fetchChineseHolidaysOnline(nextY)]);
      setLatestHolidayYear(getLatestAvailableHolidayYear(y));
      setImportMessage(t.holidaySyncSuccess);
    } catch {
      setImportMessage('Sync Failed');
    } finally {
      setIsSyncingHolidays(false);
    }
  };

  const sectionsList: { id: SettingsSection; label: string; icon: React.ComponentType<{ className?: string }> }[] = [
    { id: 'preferences', label: t.settingsTabPreferences, icon: Sliders },
    { id: 'appearance', label: t.settingsTabAppearance, icon: Palette },
    { id: 'language', label: t.settingsTabLanguage, icon: Globe },
    { id: 'backup', label: t.settingsTabBackup, icon: FolderSync },
    { id: 'categories', label: t.settingsTabCategories, icon: Tag },
  ];

  const languagesList: { id: Language; label: string; nativeName: string; note?: string }[] = [
    { id: 'zh-CN', label: '简体中文', nativeName: '简体中文' },
    { id: 'zh-TW', label: '繁體中文', nativeName: '繁體中文', note: '港澳台地區標準' },
    { id: 'en', label: 'English', nativeName: 'English' },
    { id: 'ja', label: '日本語', nativeName: '日本語' },
    { id: 'ko', label: '한국어', nativeName: '한국어' },
    { id: 'fr', label: 'Français', nativeName: 'Français' },
    { id: 'fa', label: 'فارسی', nativeName: 'فارسی' },
    { id: 'mn', label: 'Монгол хэл', nativeName: 'Монгол' },
    { id: 'ru', label: 'Русский', nativeName: 'Русский' },
    { id: 'ug', label: 'ئۇيغۇرچە', nativeName: 'ئۇيغۇر تىلى' },
  ];

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-3 pt-[max(0.75rem,env(safe-area-inset-top))] pb-[max(0.75rem,env(safe-area-inset-bottom))] sm:p-5 bg-black/60 backdrop-blur-md select-none animate-modal-backdrop"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        dir={isRtl ? 'rtl' : 'ltr'}
        className="w-full max-w-2xl max-h-[calc(100dvh-1.5rem-env(safe-area-inset-top)-env(safe-area-inset-bottom))] sm:max-h-[calc(90dvh-env(safe-area-inset-top)-env(safe-area-inset-bottom))] flex flex-col rounded-3xl sm:rounded-2xl bg-[#F2F2F7] dark:bg-[#1C1C1E] border border-black/[0.08] dark:border-white/[0.08] shadow-2xl overflow-hidden animate-modal-sheet"
        role="dialog"
        aria-modal="true"
      >
        {/* Header */}
        <div className="flex items-center justify-between px-5 sm:px-6 py-3.5 border-b border-black/[0.06] dark:border-white/[0.08] bg-white/80 dark:bg-[#1C1C1E]/85 backdrop-blur-2xl backdrop-saturate-180">
          <div className="flex items-center gap-2.5 min-w-0">
            <div
              className="w-7 h-7 rounded-xl flex items-center justify-center text-white shadow-xs shrink-0"
              style={{ backgroundColor: settings.accentColor }}
            >
              <Palette className="w-4 h-4" />
            </div>
            <h2 className="text-base font-bold text-neutral-900 dark:text-neutral-100 truncate">
              {t.settingsTitle}
            </h2>
          </div>
          <CircleCloseButton onClick={onClose} ariaLabel={t.backButton} dataBack />
        </div>

        {/* Tab Controls */}
        <div className="px-4 sm:px-6 py-2 bg-white/75 dark:bg-[#1C1C1E]/80 backdrop-blur-xl border-b border-black/[0.06] dark:border-white/[0.08]">
          <div className="grid grid-cols-3 sm:grid-cols-5 gap-1 p-1 rounded-2xl sm:rounded-full bg-black/[0.05] dark:bg-white/[0.08]">
            {sectionsList.map((sec) => {
              const Icon = sec.icon;
              const isActive = activeSection === sec.id;
              return (
                <button
                  key={sec.id}
                  type="button"
                  onClick={() => setActiveSection(sec.id)}
                  className={`flex items-center justify-center gap-1.5 px-2 py-1.5 rounded-full text-xs transition-all cursor-pointer min-w-0 ${
                    isActive
                      ? 'bg-white text-neutral-950 dark:bg-[#3A3A3C] dark:text-white shadow-[0_1px_4px_rgba(0,0,0,0.08),0_0_0_0.5px_rgba(0,0,0,0.04)] dark:shadow-[0_1px_4px_rgba(0,0,0,0.35),inset_0_1px_0_rgba(255,255,255,0.12)] font-bold'
                      : 'text-neutral-600 dark:text-neutral-400 hover:text-neutral-900 dark:hover:text-neutral-100 font-semibold'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5 shrink-0" />
                  <span className="truncate">{sec.label}</span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-6 space-y-5 pb-[calc(env(safe-area-inset-bottom)+24px)]">
          {importMessage && (
            <div className="p-3.5 rounded-2xl bg-[#30D158]/15 border border-[#30D158]/25 text-xs font-semibold text-emerald-700 dark:text-[#32D74B]">
              {importMessage}
            </div>
          )}

          {/* Section 1: Preferences */}
          {activeSection === 'preferences' && (
            <div className="space-y-2.5">
              {/* Start Week On */}
              <div className="flex flex-nowrap items-center justify-between gap-2.5 px-3.5 py-2.5 min-h-[48px] rounded-2xl bg-white dark:bg-[#2C2C2E] border border-black/[0.06] dark:border-white/[0.08]">
                <span className="text-xs font-bold text-neutral-900 dark:text-neutral-100 truncate min-w-0 flex-1">
                  {t.firstDayLabel}
                </span>
                <div className="flex p-0.5 rounded-full bg-[#F2F2F7] dark:bg-[#1C1C1E] border border-black/[0.06] dark:border-white/[0.08] text-xs shrink-0">
                  <button
                    type="button"
                    onClick={() => onUpdateSettings({ ...settings, firstDayOfWeek: 0 })}
                    className={`px-2.5 py-1 rounded-full transition-all cursor-pointer whitespace-nowrap ${
                      settings.firstDayOfWeek === 0 ? 'bg-white dark:bg-[#3A3A3C] text-neutral-950 dark:text-white font-bold shadow-sm' : 'text-neutral-600 dark:text-neutral-400 font-semibold'
                    }`}
                  >
                    {ui.sundayShort}
                  </button>
                  <button
                    type="button"
                    onClick={() => onUpdateSettings({ ...settings, firstDayOfWeek: 1 })}
                    className={`px-2.5 py-1 rounded-full transition-all cursor-pointer whitespace-nowrap ${
                      settings.firstDayOfWeek === 1 ? 'bg-white dark:bg-[#3A3A3C] text-neutral-950 dark:text-white font-bold shadow-sm' : 'text-neutral-600 dark:text-neutral-400 font-semibold'
                    }`}
                  >
                    {ui.mondayShort}
                  </button>
                </div>
              </div>

              {/* Time Format */}
              <div className="flex flex-nowrap items-center justify-between gap-2.5 px-3.5 py-2.5 min-h-[48px] rounded-2xl bg-white dark:bg-[#2C2C2E] border border-black/[0.06] dark:border-white/[0.08]">
                <span className="text-xs font-bold text-neutral-900 dark:text-neutral-100 truncate min-w-0 flex-1">
                  {t.timeFormatLabel}
                </span>
                <div className="flex p-0.5 rounded-full bg-[#F2F2F7] dark:bg-[#1C1C1E] border border-black/[0.06] dark:border-white/[0.08] text-xs shrink-0">
                  <button
                    type="button"
                    onClick={() => onUpdateSettings({ ...settings, use24HourFormat: false })}
                    className={`px-2.5 py-1 rounded-full transition-all cursor-pointer ${
                      !settings.use24HourFormat ? 'bg-white dark:bg-[#3A3A3C] text-neutral-950 dark:text-white font-bold shadow-sm' : 'text-neutral-600 dark:text-neutral-400 font-semibold'
                    }`}
                  >
                    12h
                  </button>
                  <button
                    type="button"
                    onClick={() => onUpdateSettings({ ...settings, use24HourFormat: true })}
                    className={`px-2.5 py-1 rounded-full transition-all cursor-pointer ${
                      settings.use24HourFormat ? 'bg-white dark:bg-[#3A3A3C] text-neutral-950 dark:text-white font-bold shadow-sm' : 'text-neutral-600 dark:text-neutral-400 font-semibold'
                    }`}
                  >
                    24h
                  </button>
                </div>
              </div>

              {/* Week Numbers Toggle */}
              <div className="flex flex-nowrap items-center justify-between gap-2.5 px-3.5 py-2.5 min-h-[48px] rounded-2xl bg-white dark:bg-[#2C2C2E] border border-black/[0.06] dark:border-white/[0.08]">
                <span className="text-xs font-bold text-neutral-900 dark:text-neutral-100 truncate min-w-0 flex-1">
                  {ui.weekNumbersTitle}
                </span>
                <button
                  type="button"
                  role="switch"
                  aria-checked={settings.showWeekNumbers !== false}
                  onClick={() => {
                    triggerHaptic('selection', settings.enableHaptics !== false);
                    onUpdateSettings({ ...settings, showWeekNumbers: !(settings.showWeekNumbers !== false) });
                  }}
                  className={`w-11 h-6 rounded-full transition-colors relative shrink-0 cursor-pointer ${
                    settings.showWeekNumbers !== false ? 'bg-[var(--ios-accent)]' : 'bg-neutral-300 dark:bg-neutral-700'
                  }`}
                >
                  <div
                    className={`w-5 h-5 rounded-full bg-white shadow-md absolute top-0.5 transition-all ${
                      settings.showWeekNumbers !== false ? 'start-5.5' : 'start-0.5'
                    }`}
                  />
                </button>
              </div>

              {/* System Native Notifications (Single compact row) */}
              <div className="flex flex-nowrap items-center justify-between gap-2 px-3.5 py-2.5 min-h-[48px] rounded-2xl bg-white dark:bg-[#2C2C2E] border border-black/[0.06] dark:border-white/[0.08]">
                <div className="flex items-center gap-2 min-w-0 flex-1">
                  <Bell className="w-4 h-4 text-[var(--ios-accent)] shrink-0" />
                  <span className="text-xs font-bold text-neutral-900 dark:text-neutral-100 truncate">
                    {sysUi.toggleTitle}
                  </span>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  {sysPerm !== 'granted' && sysPerm !== 'unsupported' && (
                    <button
                      type="button"
                      onClick={handleRequestSysPerm}
                      className="px-2.5 py-1 rounded-full bg-[var(--ios-accent)] hover:opacity-90 text-white text-[11px] font-bold cursor-pointer whitespace-nowrap"
                    >
                      {sysUi.requestBtn}
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={handleTestSysNotif}
                    className="px-2.5 py-1 rounded-full bg-[#F2F2F7] dark:bg-[#1C1C1E] border border-black/[0.06] dark:border-white/[0.08] text-neutral-800 dark:text-neutral-100 text-[11px] font-semibold cursor-pointer whitespace-nowrap"
                  >
                    {sysUi.testBtn}
                  </button>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={settings.enableSystemNotifications !== false}
                    onClick={async () => {
                      const nextEnabled = !(settings.enableSystemNotifications !== false);
                      if (nextEnabled && sysPerm === 'default') {
                        const grantedPerm = await requestSystemNotificationPermission();
                        setSysPerm(grantedPerm);
                      }
                      onUpdateSettings({ ...settings, enableSystemNotifications: nextEnabled });
                    }}
                    className={`w-11 h-6 rounded-full transition-colors relative shrink-0 cursor-pointer ${
                      settings.enableSystemNotifications !== false ? 'bg-[var(--ios-accent)]' : 'bg-neutral-300 dark:bg-neutral-700'
                    }`}
                  >
                    <div
                      className={`w-5 h-5 rounded-full bg-white shadow-md absolute top-0.5 transition-all ${
                        settings.enableSystemNotifications !== false ? 'start-5.5' : 'start-0.5'
                      }`}
                    />
                  </button>
                </div>
              </div>

              {/* Haptic Feedback Toggle */}
              <div className="flex flex-nowrap items-center justify-between gap-2.5 px-3.5 py-2.5 min-h-[48px] rounded-2xl bg-white dark:bg-[#2C2C2E] border border-black/[0.06] dark:border-white/[0.08]">
                <span className="text-xs font-bold text-neutral-900 dark:text-neutral-100 truncate min-w-0 flex-1">
                  {ui.hapticsTitle}
                </span>
                <button
                  type="button"
                  role="switch"
                  aria-checked={settings.enableHaptics !== false}
                  onClick={() => {
                    const nextVal = !(settings.enableHaptics !== false);
                    if (nextVal) triggerHaptic('selection', true);
                    onUpdateSettings({ ...settings, enableHaptics: nextVal });
                  }}
                  className={`w-11 h-6 rounded-full transition-colors relative shrink-0 cursor-pointer ${
                    settings.enableHaptics !== false ? 'bg-[var(--ios-accent)]' : 'bg-neutral-300 dark:bg-neutral-700'
                  }`}
                >
                  <div
                    className={`w-5 h-5 rounded-full bg-white shadow-md absolute top-0.5 transition-all ${
                      settings.enableHaptics !== false ? 'start-5.5' : 'start-0.5'
                    }`}
                  />
                </button>
              </div>

              {/* Statutory Holidays Sync */}
              <div className="flex flex-nowrap items-center justify-between gap-2.5 px-3.5 py-2.5 min-h-[48px] rounded-2xl bg-white dark:bg-[#2C2C2E] border border-black/[0.06] dark:border-white/[0.08]">
                <div className="flex items-center gap-2 min-w-0 flex-1">
                  <span className="text-xs font-bold text-neutral-900 dark:text-neutral-100 truncate">
                    {t.holidayCnLabel}
                  </span>
                  <span className="text-[11px] font-mono tabular-nums text-neutral-500 shrink-0 whitespace-nowrap">
                    {latestHolidayYear}{isZh ? '年' : ''}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={handleSyncHolidays}
                  disabled={isSyncingHolidays}
                  title={t.holidaySyncNow}
                  aria-label={t.holidaySyncNow}
                  className="w-9 h-9 rounded-full bg-[#F2F2F7] dark:bg-[#1C1C1E] hover:bg-[var(--ios-accent-soft)] text-neutral-700 dark:text-neutral-200 hover:text-[var(--ios-accent)] border border-black/[0.06] dark:border-white/[0.08] flex items-center justify-center transition-all active:scale-[0.98] cursor-pointer shrink-0"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${isSyncingHolidays ? 'animate-spin' : ''}`} />
                </button>
              </div>
            </div>
          )}

          {/* Section 2: Appearance */}
          {activeSection === 'appearance' && (
            <div className="space-y-4">
              {/* Theme Mode */}
              <div className="space-y-2">
                <div className="text-xs font-bold text-neutral-500 uppercase tracking-wider">
                  {t.themeLabel}
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                  {(
                    [
                      { id: 'system', label: t.themeSystem },
                      { id: 'light', label: t.themeLight },
                      { id: 'dark', label: t.themeDark },
                      { id: 'amoled', label: t.themeAmoled },
                    ] as { id: ThemeMode; label: string }[]
                  ).map((item) => (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => onUpdateSettings({ ...settings, themeMode: item.id })}
                      className={`p-3 rounded-2xl border text-xs font-bold text-center transition-all cursor-pointer ${
                        settings.themeMode === item.id
                          ? 'border-[var(--ios-accent)] bg-[var(--ios-accent-soft)] text-[var(--ios-accent)] ring-2 ring-[var(--ios-accent-ring)]'
                          : 'border-black/[0.06] dark:border-white/[0.08] bg-white dark:bg-[#2C2C2E] text-neutral-700 dark:text-neutral-200'
                      }`}
                    >
                      {item.label}
                    </button>
                  ))}
                </div>
              </div>

              {/* Accent Color Palette */}
              <div className="space-y-2">
                <div className="text-xs font-bold text-neutral-500 uppercase tracking-wider">
                  {t.accentColorLabel}
                </div>
                <div className="grid grid-cols-5 sm:grid-cols-9 gap-2">
                  {ACCENT_PALETTES.map((p) => {
                    const isSelected = settings.accentColor === p.color;
                    return (
                      <button
                        key={p.color}
                        type="button"
                        onClick={() => onUpdateSettings({ ...settings, accentColor: p.color })}
                        className={`h-10 rounded-2xl flex items-center justify-center text-white transition-transform active:scale-90 shadow-2xs cursor-pointer ${
                          isSelected ? 'ring-2 ring-offset-2 ring-[var(--ios-accent)] ring-offset-[#F2F2F7] dark:ring-offset-[#1C1C1E]' : ''
                        }`}
                        style={{ backgroundColor: p.color }}
                        title={p.name}
                      >
                        {isSelected && <Check className="w-5 h-5 stroke-[3]" />}
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>
          )}

          {/* Section 3: Language */}
          {activeSection === 'language' && (
            <div className="space-y-3">
              <div className="text-xs text-neutral-500 mb-2">
                {ui.languageAutoNote}
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                {languagesList.map((lang) => {
                  const isSel = settings.language === lang.id;
                  return (
                    <button
                      key={lang.id}
                      type="button"
                      onClick={() => onUpdateSettings({ ...settings, language: lang.id })}
                      className={`p-3.5 rounded-2xl border text-start flex items-center justify-between transition-all cursor-pointer ${
                        isSel
                          ? 'border-[var(--ios-accent)] bg-[var(--ios-accent-soft)] text-[var(--ios-accent)] ring-2 ring-[var(--ios-accent-ring)]'
                          : 'border-black/[0.06] dark:border-white/[0.08] bg-white dark:bg-[#2C2C2E] hover:bg-neutral-50 dark:hover:bg-[#3A3A3C] text-neutral-800 dark:text-neutral-200'
                      }`}
                    >
                      <div>
                        <div className="text-xs font-bold">{lang.label}</div>
                        <div className="text-[11px] text-neutral-400 mt-0.5 font-mono">{lang.nativeName}</div>
                      </div>
                      {lang.note && (
                        <span className="text-[10px] px-2 py-0.5 rounded-full bg-black/[0.05] dark:bg-white/[0.08] text-neutral-600 dark:text-neutral-300">
                          {lang.note}
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* Section 4: Backup */}
          {activeSection === 'backup' && (
            <div className="space-y-4">
              <div className="p-4 rounded-2xl bg-white dark:bg-[#2C2C2E] border border-black/[0.06] dark:border-white/[0.08] space-y-3">
                <div className="text-xs font-bold text-neutral-900 dark:text-neutral-100">
                  {t.backupSectionLabel}
                </div>
                <div className="grid grid-cols-3 gap-2">
                  <div ref={exportMenuRef} className="relative min-w-0">
                    <button
                      type="button"
                      onClick={() => setShowExportMenu((prev) => !prev)}
                      title={`${t.downloadJson} / ${folderExportLabel}`}
                      className="w-full min-h-[44px] inline-flex items-center justify-center gap-1.5 px-2.5 py-2 rounded-full bg-[var(--ios-accent)] text-white text-xs font-bold shadow-xs active:scale-[0.98] cursor-pointer"
                    >
                      <Download className="w-3.5 h-3.5 shrink-0" />
                      <span className="truncate">{isZh ? '下载备份' : 'Backup'}</span>
                    </button>
                    {showExportMenu && (
                      <div className="absolute start-0 top-full mt-1.5 z-30 min-w-[176px] rounded-2xl bg-white dark:bg-[#2C2C2E] border border-black/[0.08] dark:border-white/[0.1] shadow-xl p-1 space-y-0.5">
                        <button
                          type="button"
                          onClick={() => {
                            setShowExportMenu(false);
                            void handleExportJson();
                          }}
                          className="w-full flex items-center gap-2 px-2.5 py-2 rounded-xl hover:bg-black/5 dark:hover:bg-white/10 text-start text-xs font-bold text-neutral-800 dark:text-neutral-100 cursor-pointer"
                        >
                          <Download className="w-3.5 h-3.5 text-[var(--ios-accent)] shrink-0" />
                          <span className="truncate">{t.downloadJson}</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setShowExportMenu(false);
                            void handleExportToFolder();
                          }}
                          className="w-full flex items-center gap-2 px-2.5 py-2 rounded-xl hover:bg-black/5 dark:hover:bg-white/10 text-start text-xs font-bold text-neutral-800 dark:text-neutral-100 cursor-pointer"
                        >
                          <FolderDown className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
                          <span className="truncate">{folderExportLabel}</span>
                        </button>
                      </div>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={handlePickAndImportJson}
                    title={t.restoreJson}
                    className="min-h-[44px] inline-flex items-center justify-center gap-1.5 px-2.5 py-2 rounded-full bg-[#F2F2F7] dark:bg-[#1C1C1E] border border-black/[0.06] dark:border-white/[0.08] text-xs font-bold text-neutral-800 dark:text-neutral-200 cursor-pointer hover:opacity-90 min-w-0"
                  >
                    <Upload className="w-3.5 h-3.5 shrink-0" />
                    <span className="truncate">{isZh ? '恢复备份' : 'Restore'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      onResetSampleEvents();
                      setImportMessage(t.clearAll);
                    }}
                    title={t.clearAll}
                    className="min-h-[44px] inline-flex items-center justify-center px-2.5 py-2 rounded-full bg-[#F2F2F7] dark:bg-[#1C1C1E] border border-black/[0.06] dark:border-white/[0.08] text-xs font-semibold text-[#FF3B30] cursor-pointer min-w-0"
                  >
                    <span className="truncate">{isZh ? '清空日程' : 'Clear'}</span>
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* Section 5: Categories */}
          {activeSection === 'categories' && (
            <div className="space-y-4">
              <div className="flex items-center gap-2">
                <input
                  type="text"
                  value={newCatName}
                  onChange={(e) => setNewCatName(e.target.value)}
                  placeholder={t.newCategoryPlaceholder}
                  className="flex-1 min-w-0 min-h-[44px] px-3 py-2 rounded-xl bg-white dark:bg-[#2C2C2E] border border-black/[0.06] dark:border-white/[0.08] text-base sm:text-xs text-neutral-900 dark:text-neutral-100 focus:outline-none focus:border-[var(--ios-accent)]"
                />
                <input
                  type="color"
                  value={newCatColor}
                  onChange={(e) => setNewCatColor(e.target.value)}
                  className="w-11 h-11 rounded-xl border-none cursor-pointer p-1 bg-white dark:bg-[#2C2C2E] shrink-0"
                />
                <button
                  type="button"
                  onClick={handleAddCategory}
                  className="min-h-[44px] px-4 py-2 rounded-full bg-[var(--ios-accent)] text-white text-xs font-bold shrink-0 cursor-pointer active:scale-[0.98]"
                >
                  {t.add}
                </button>
              </div>

              <div className="space-y-2 max-h-60 overflow-y-auto">
                {categories.map((cat) => (
                  <div
                    key={cat.id}
                    className="p-3 rounded-2xl bg-white dark:bg-[#2C2C2E] border border-black/[0.06] dark:border-white/[0.08] flex items-center justify-between"
                  >
                    <div className="flex items-center gap-2">
                      <div className="w-3.5 h-3.5 rounded-full" style={{ backgroundColor: cat.color }} />
                      <span className="text-xs font-bold text-neutral-800 dark:text-neutral-200">
                        {getCategoryDisplayName(cat, settings.language)}
                      </span>
                    </div>
                    {!cat.isDefault && (
                      <button
                        type="button"
                        onClick={() => handleDeleteCategory(cat.id)}
                        className="text-neutral-400 hover:text-rose-500 cursor-pointer"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}

        </div>
      </div>
    </div>
  );
};
