import React, { useState, useEffect, useRef } from 'react';
import { Mic, MicOff, Sparkles, CornerDownLeft } from 'lucide-react';
import { AppSettings } from '../types/calendar';
import { getTranslation, getExtraLabels, getLocaleCode } from '../utils/i18n';
import type { SpeechRecognitionEventLike, SpeechRecognitionInstance } from '../vite-env';
import { CircleCloseButton } from './IosNavChrome';

interface VoiceModalProps {
  isOpen: boolean;
  onClose: () => void;
  settings: AppSettings;
  onCommand: (action: string, param?: string) => void;
}

export const VoiceModal: React.FC<VoiceModalProps> = ({
  isOpen,
  onClose,
  settings,
  onCommand,
}) => {
  const t = getTranslation(settings.language);
  const ui = getExtraLabels(settings.language);
  const [isListening, setIsListening] = useState(false);
  const [transcript, setTranscript] = useState('');
  const [feedback, setFeedback] = useState<string | null>(null);
  const [manualInput, setManualInput] = useState('');
  const recognitionRef = useRef<SpeechRecognitionInstance | null>(null);
  const startingLockRef = useRef(false);
  const warmupTimerRef = useRef<number | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const isOpenRef = useRef(isOpen);
  isOpenRef.current = isOpen;

  // Check Web Speech API support
  const isSpeechSupported =
    typeof window !== 'undefined' &&
    ('SpeechRecognition' in window || 'webkitSpeechRecognition' in window);

  useEffect(() => {
    if (!isOpen) {
      stopListening();
      setTranscript('');
      setFeedback(null);
      return;
    }

    if (isSpeechSupported) {
      void startListening();
    }

    return () => {
      stopListening();
    };
  }, [isOpen]);

  const stopWarmupAndStream = () => {
    if (warmupTimerRef.current !== null) {
      window.clearTimeout(warmupTimerRef.current);
      warmupTimerRef.current = null;
    }
    if (streamRef.current) {
      try {
        streamRef.current.getTracks().forEach((track) => {
          try {
            track.stop();
          } catch {}
        });
      } catch {}
      streamRef.current = null;
    }
  };

  const startListening = async () => {
    if (!isSpeechSupported || startingLockRef.current) return;
    startingLockRef.current = true;

    try {
      try {
        window.speechSynthesis?.cancel();
      } catch {}

      if (navigator.mediaDevices?.getUserMedia) {
        try {
          const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
          streamRef.current = stream;
          stream.getTracks().forEach((track) => {
            try {
              track.stop();
            } catch {}
          });
          streamRef.current = null;
        } catch {
          // Proceed cleanly to SpeechRecognition which handles/reports permission error if needed
        }
      }

      if (!isOpenRef.current) {
        startingLockRef.current = false;
        return;
      }

      await new Promise<void>((resolve) => {
        if (warmupTimerRef.current !== null) {
          window.clearTimeout(warmupTimerRef.current);
        }
        warmupTimerRef.current = window.setTimeout(() => {
          warmupTimerRef.current = null;
          resolve();
        }, 100);
      });

      if (!isOpenRef.current) {
        startingLockRef.current = false;
        return;
      }

      const SpeechRecognitionCtor =
        window.SpeechRecognition || window.webkitSpeechRecognition;
      if (!SpeechRecognitionCtor) {
        startingLockRef.current = false;
        return;
      }

      const recognition = new SpeechRecognitionCtor();
      const speechLocaleMap: Record<string, string> = {
        'zh-CN': 'zh-CN',
        'zh-TW': 'zh-TW',
        en: 'en-US',
        ja: 'ja-JP',
        ko: 'ko-KR',
        fr: 'fr-FR',
        fa: 'fa-IR',
        mn: 'mn-MN',
        ru: 'ru-RU',
        ug: 'ug-CN',
      };
      recognition.lang = speechLocaleMap[settings.language] || getLocaleCode(settings.language);

      recognition.continuous = true;
      recognition.interimResults = true;

      recognition.onstart = () => {
        startingLockRef.current = false;
        setIsListening(true);
        setFeedback(t.voiceControlListening);
      };

      recognition.onresult = (event: SpeechRecognitionEventLike) => {
        let currentTranscript = '';
        for (let i = event.resultIndex; i < event.results.length; i++) {
          currentTranscript += event.results[i][0].transcript;
        }
        setTranscript(currentTranscript);
        processVoiceCommand(currentTranscript);
      };

      recognition.onerror = (event: Event) => {
        startingLockRef.current = false;
        stopWarmupAndStream();
        setIsListening(false);
        const errCode = String((event as unknown as { error?: string }).error || '').toLowerCase();
        if (errCode === 'network' || errCode === 'service-not-allowed' || errCode === 'not-allowed') {
          setFeedback('语音识别服务暂不可用或未获授权，请使用系统键盘语音输入或下方快捷指令');
        } else {
          setFeedback(ui.voiceRetryPrompt);
        }
      };

      recognition.onend = () => {
        startingLockRef.current = false;
        setIsListening(false);
      };

      recognitionRef.current = recognition;
      recognition.start();
    } catch {
      startingLockRef.current = false;
      stopWarmupAndStream();
      setIsListening(false);
      setFeedback('语音识别暂不可用，请点击下方输入框使用系统键盘语音输入');
    }
  };

  const stopListening = () => {
    startingLockRef.current = false;
    stopWarmupAndStream();
    if (recognitionRef.current) {
      try {
        recognitionRef.current.stop();
      } catch {}
      recognitionRef.current = null;
    }
    setIsListening(false);
  };

  const processVoiceCommand = (text: string) => {
    const raw = text.trim().toLowerCase();

    // 1. Navigation tabs
    if (
      raw.includes('日历') ||
      raw.includes('行事') ||
      raw.includes('カレンダー') ||
      raw.includes('달력') ||
      raw.includes('календар') ||
      raw.includes('calendrier') ||
      raw.includes('calendar') ||
      raw === t.navCalendar.toLowerCase()
    ) {
      executeAction('calendar', t.navCalendar);
    } else if (
      raw.includes('专注') ||
      raw.includes('專注') ||
      raw.includes('集中') ||
      raw.includes('집중') ||
      raw.includes('фокус') ||
      raw.includes('تمرکز') ||
      raw.includes('төвлөрөл') ||
      raw.includes('دىققەت') ||
      raw.includes('待办') ||
      raw.includes('清单') ||
      raw.includes('タスク') ||
      raw.includes('할 일') ||
      raw.includes('задач') ||
      raw.includes('tâche') ||
      raw.includes('todo') ||
      raw.includes('task') ||
      raw.includes('focus') ||
      raw === t.navAgenda.toLowerCase()
    ) {
      executeAction('agenda', t.navAgenda);
    } else if (
      raw.includes('雅思') ||
      raw.includes('ielts') ||
      raw === ui.fabExplore.toLowerCase()
    ) {
      executeAction('english', ui.fabExplore);
    } else if (
      raw.includes('探索') ||
      raw.includes('学习') ||
      raw.includes('课程') ||
      raw.includes('explore') ||
      raw.includes('study') ||
      raw.includes('learn') ||
      raw === (t.navFocus || '').toLowerCase()
    ) {
      executeAction('explore', t.navFocus || '探索');
    } else if (
      raw.includes('番茄') ||
      raw.includes('计时') ||
      raw.includes('pomodoro')
    ) {
      executeAction('focus', t.pomodoroTitle || t.pomoFocusSession);
    } else if (
      raw.includes('工具') ||
      raw.includes('ツール') ||
      raw.includes('도구') ||
      raw.includes('инструмент') ||
      raw.includes('outils') ||
      raw.includes('toolbox') ||
      raw.includes('tools') ||
      raw === t.navTools.toLowerCase()
    ) {
      executeAction('tools', t.navTools);
    } else if (
      raw.includes('设置') ||
      raw.includes('設定') ||
      raw.includes('설정') ||
      raw.includes('настрой') ||
      raw.includes('param') ||
      raw.includes('settings') ||
      raw === t.navSettings.toLowerCase()
    ) {
      executeAction('settings', t.settingsTitle);
    }
    // 2. Views
    else if (
      raw.includes('日视图') ||
      raw.includes('今天') ||
      raw.includes('今日') ||
      raw.includes('오늘') ||
      raw.includes('сегодня') ||
      raw.includes("aujourd") ||
      raw.includes('today') ||
      raw === t.today.toLowerCase() ||
      (raw.includes('日') && raw.length <= 2)
    ) {
      executeAction('view_day', t.today);
    } else if (raw.includes('周') || raw.includes('週') || raw.includes('주') || raw.includes('week')) {
      executeAction('view_week', t.viewWeek);
    } else if (raw.includes('月') || raw.includes('월') || raw.includes('month')) {
      executeAction('view_month', t.viewMonth);
    } else if (raw.includes('年') || raw.includes('년') || raw.includes('year')) {
      executeAction('view_year', t.viewYear);
    }
    // 3. Navigation
    else if (raw.includes('下一') || raw.includes('明天') || raw.includes('next')) {
      executeAction('next', t.tomorrow);
    } else if (raw.includes('上一') || raw.includes('昨天') || raw.includes('prev')) {
      executeAction('prev', t.yesterday);
    }
    // 4. Modals
    else if (
      raw.includes('天气') ||
      raw.includes('天気') ||
      raw.includes('날씨') ||
      raw.includes('погод') ||
      raw.includes('météo') ||
      raw.includes('weather') ||
      raw === t.weatherQuickBtn.toLowerCase()
    ) {
      executeAction('weather', t.weatherQuickBtn);
    } else if (
      raw.includes('时钟') ||
      raw.includes('時鐘') ||
      raw.includes('時計') ||
      raw.includes('시계') ||
      raw.includes('часы') ||
      raw.includes('clock') ||
      raw === t.worldClock.toLowerCase()
    ) {
      executeAction('world_clock', t.worldClock);
    } else if (
      raw.includes('法') ||
      raw.includes('法律') ||
      raw.includes('法规') ||
      raw.includes('案例') ||
      raw.includes('法令') ||
      raw.includes('判例') ||
      raw.includes('법률') ||
      raw.includes('판례') ||
      raw.includes('law') ||
      raw.includes('legal') ||
      raw.includes('statute') ||
      raw.includes('loi') ||
      raw.includes('قانون') ||
      raw.includes('хууль') ||
      raw.includes('закон') ||
      raw.includes('قانۇن') ||
      raw === ui.fabLaws.toLowerCase()
    ) {
      executeAction('laws', ui.fabLaws);
    } else if (raw.includes('搜索') || raw.includes('查找') || raw.includes('search')) {
      executeAction('search', t.viewDetails);
    } else if (raw.includes('返回') || raw.includes('关闭') || raw.includes('back') || raw.includes('close')) {
      onClose();
    }
  };

  const executeAction = (action: string, message: string) => {
    setFeedback(`✓ ${message}`);
    stopListening();
    setTimeout(() => {
      onCommand(action);
      onClose();
    }, 600);
  };

  const handleManualSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!manualInput.trim()) return;
    processVoiceCommand(manualInput);
    setManualInput('');
  };

  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 pt-[max(1rem,env(safe-area-inset-top))] pb-[max(1rem,env(safe-area-inset-bottom))] bg-black/60 backdrop-blur-md select-none animate-modal-backdrop"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-full max-w-md max-h-[calc(100dvh-2rem-env(safe-area-inset-top)-env(safe-area-inset-bottom))] overflow-y-auto rounded-3xl bg-white dark:bg-[#1C1C1E] border border-black/[0.08] dark:border-white/[0.12] shadow-2xl p-5 sm:p-6 text-center animate-modal-sheet" role="dialog" aria-modal="true">
        {/* Header */}
        <div className="flex items-center justify-between mb-4">
          <div className="flex items-center gap-2 text-xs font-bold text-[var(--ios-accent)]">
            <Sparkles className="w-4 h-4 stroke-[1.75]" />
            <span>{ui.voiceHeaderBadge}</span>
          </div>
          <CircleCloseButton onClick={onClose} ariaLabel={t.cancel} dataBack />
        </div>

        {/* Mic Visualizer */}
        <div className="my-6 flex flex-col items-center justify-center">
          <div className="relative">
            {isListening && (
              <span className="absolute -inset-2.5 rounded-full border-2 border-[var(--ios-accent)]/40 bg-[var(--ios-accent-soft)]" />
            )}
            <button
              type="button"
              onClick={isListening ? stopListening : startListening}
              className={`relative z-10 w-20 h-20 rounded-full flex items-center justify-center text-white transition-all shadow-xl active:scale-95 cursor-pointer ${
                isListening
                  ? 'bg-gradient-to-tr from-rose-500 to-amber-500 scale-105'
                  : 'bg-[var(--ios-accent)] hover:brightness-110'
              }`}
            >
              {isListening ? (
                <Mic className="w-9 h-9 stroke-[1.75]" />
              ) : (
                <MicOff className="w-9 h-9 stroke-[1.75]" />
              )}
            </button>
          </div>
          <p className="mt-4 text-xs font-bold text-neutral-500 dark:text-neutral-400">
            {isListening ? ui.voiceListeningPrompt : ui.voiceStartPrompt}
          </p>
        </div>

        {/* Live Transcript / Feedback */}
        <div className="p-3.5 rounded-2xl bg-[#F2F2F7] dark:bg-[#2C2C2E] border border-transparent dark:border-white/[0.08] min-h-[56px] flex items-center justify-center text-center mb-4">
          <p className="text-sm font-bold text-neutral-800 dark:text-[#F5F5F7]">
            {transcript || feedback || t.voiceControlHelp}
          </p>
        </div>

        {/* Manual Keyboard / TV Remote Text Input */}
        <form onSubmit={handleManualSubmit} className="relative flex items-center mb-4">
          <input
            type="text"
            value={manualInput}
            onChange={(e) => setManualInput(e.target.value)}
            placeholder={ui.voicePlaceholder}
            className="w-full ps-3.5 pe-12 py-2.5 rounded-2xl bg-[#F2F2F7] dark:bg-[#2C2C2E] border border-transparent dark:border-white/[0.08] text-base sm:text-xs focus:outline-none focus:ring-2 focus:ring-[var(--ios-accent)] text-neutral-800 dark:text-[#F5F5F7]"
          />
          <button
            type="submit"
            aria-label={t.done}
            className="absolute end-1.5 w-8 h-8 flex items-center justify-center rounded-xl bg-[var(--ios-accent)] text-white hover:brightness-110 transition-all cursor-pointer"
          >
            <CornerDownLeft className="w-3.5 h-3.5 stroke-[1.75]" />
          </button>
        </form>

        {/* Command chips for quick 1-tap/remote selection */}
        <div className="flex flex-wrap items-center justify-center gap-1.5 text-[11px]">
          {[
            { action: 'view_day', label: t.today },
            { action: 'calendar', label: t.navCalendar },
            { action: 'agenda', label: t.navAgenda },
            { action: 'explore', label: t.navFocus || '探索' },
            { action: 'tools', label: t.navTools },
            { action: 'laws', label: ui.fabLaws },
            { action: 'weather', label: t.weatherQuickBtn },
            { action: 'world_clock', label: t.worldClock },
          ].map((chip) => (
            <button
              key={chip.action}
              type="button"
              onClick={() => executeAction(chip.action, chip.label)}
              className="px-3 py-1.5 rounded-full bg-black/[0.05] dark:bg-white/[0.08] hover:bg-black/[0.09] dark:hover:bg-white/[0.14] text-neutral-800 dark:text-neutral-200 font-medium transition-colors cursor-pointer"
            >
              {chip.label}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
};
