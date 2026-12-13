import React from 'react';
import { RefreshCw, Download, RotateCcw, ShieldAlert } from 'lucide-react';
import { exportDatabaseBackup } from '../utils/storage';
import { saveFileToDevice } from '../utils/fileTransfer';
import { toDateString } from '../utils/dateUtils';

interface AppErrorBoundaryProps {
  children: React.ReactNode;
}

interface AppErrorBoundaryState {
  hasError: boolean;
  errorMessage: string;
  backupStatus: string | null;
}

export class AppErrorBoundary extends React.Component<
  AppErrorBoundaryProps,
  AppErrorBoundaryState
> {
  constructor(props: AppErrorBoundaryProps) {
    super(props);
    this.state = {
      hasError: false,
      errorMessage: '',
      backupStatus: null,
    };
  }

  static getDerivedStateFromError(error: Error): Partial<AppErrorBoundaryState> {
    return {
      hasError: true,
      errorMessage: error?.message ? String(error.message).slice(0, 180) : '界面渲染发生意外异常',
    };
  }

  componentDidCatch(error: Error): void {
    console.error('Captured UI boundary exception:', error?.message || error);
  }

  private handleReset = (): void => {
    this.setState({ hasError: false, errorMessage: '', backupStatus: null });
  };

  private handleReload = (): void => {
    try {
      window.location.reload();
    } catch {
      this.handleReset();
    }
  };

  private handleEmergencyBackup = async (): Promise<void> => {
    try {
      const json = exportDatabaseBackup();
      const filename = `calendar-emergency-backup-${toDateString(new Date())}.json`;
      const res = await saveFileToDevice(filename, json, 'application/json;charset=utf-8');
      this.setState({
        backupStatus: res.ok
          ? '已导出本地日程与设置应急备份。'
          : '导出未完成，请尝试刷新页面后在设置中导出。',
      });
    } catch {
      this.setState({
        backupStatus: '导出应急备份失败，请尝试重新加载应用。',
      });
    }
  };

  render(): React.ReactNode {
    if (!this.state.hasError) {
      return this.props.children;
    }

    return (
      <div className="min-h-screen w-full flex items-center justify-center bg-stone-50 dark:bg-neutral-950 text-neutral-900 dark:text-neutral-100 p-4 sm:p-6">
        <div className="w-full max-w-md rounded-2xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-neutral-900 shadow-xl p-6 space-y-4">
          <div className="flex items-start gap-3">
            <div className="w-10 h-10 rounded-xl bg-amber-500/15 text-amber-600 dark:text-amber-400 flex items-center justify-center shrink-0">
              <ShieldAlert className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h1 className="text-base font-bold tracking-tight">
                页面组件遇到异常，本地数据完好无损
              </h1>
              <p className="text-xs text-neutral-500 dark:text-neutral-400 mt-1 leading-relaxed">
                您的所有日程、待办、笔记与 IndexedDB 离线资料库均安全存储在本地。您可以直接恢复界面或先导出应急备份。
              </p>
            </div>
          </div>

          {this.state.errorMessage && (
            <div className="rounded-xl bg-neutral-100 dark:bg-neutral-800/80 px-3 py-2 text-[11px] font-mono text-neutral-600 dark:text-neutral-300 break-words">
              {this.state.errorMessage}
            </div>
          )}

          {this.state.backupStatus && (
            <div className="rounded-xl bg-emerald-500/10 border border-emerald-500/25 px-3 py-2 text-xs font-medium text-emerald-700 dark:text-emerald-300">
              {this.state.backupStatus}
            </div>
          )}

          <div className="flex flex-col gap-2 pt-1">
            <button
              type="button"
              onClick={this.handleReset}
              className="w-full min-h-[44px] inline-flex items-center justify-center gap-2 px-4 py-2 rounded-full bg-[var(--ios-accent)] text-white text-xs font-bold hover:brightness-110 active:scale-[0.98] transition-all cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>尝试恢复界面</span>
            </button>

            <button
              type="button"
              onClick={() => void this.handleEmergencyBackup()}
              className="w-full min-h-[40px] inline-flex items-center justify-center gap-2 px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold transition-colors cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              <span>一键导出当前日程应急备份 (.json)</span>
            </button>

            <button
              type="button"
              onClick={this.handleReload}
              className="w-full min-h-[40px] inline-flex items-center justify-center gap-2 px-4 py-2 rounded-xl border border-neutral-200 dark:border-neutral-700 bg-neutral-100 dark:bg-neutral-800 hover:bg-neutral-200 dark:hover:bg-neutral-700 text-neutral-800 dark:text-neutral-200 text-xs font-semibold transition-colors cursor-pointer"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              <span>重新加载应用</span>
            </button>
          </div>
        </div>
      </div>
    );
  }
}
