import { Component, ErrorInfo, ReactNode } from 'react';
import { AlertTriangle, RotateCcw } from 'lucide-react';

interface ModuleErrorBoundaryProps {
  moduleName: string;
  children: ReactNode;
  onResetCache?: () => void;
}

interface ModuleErrorBoundaryState {
  hasError: boolean;
  errorMessage: string;
}

export class ModuleErrorBoundary extends Component<
  ModuleErrorBoundaryProps,
  ModuleErrorBoundaryState
> {
  constructor(props: ModuleErrorBoundaryProps) {
    super(props);
    this.state = { hasError: false, errorMessage: '' };
  }

  static getDerivedStateFromError(error: Error): ModuleErrorBoundaryState {
    return {
      hasError: true,
      errorMessage: error?.message || 'Unexpected rendering error',
    };
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    if (import.meta.env.DEV) {
      console.error(`[ModuleErrorBoundary:${this.props.moduleName}]`, error, info);
    }
  }

  private handleResetModule = () => {
    try {
      this.props.onResetCache?.();
    } catch {}
    this.setState({ hasError: false, errorMessage: '' });
  };

  render() {
    if (!this.state.hasError) {
      return this.props.children;
    }

    return (
      <div className="flex-1 flex items-center justify-center p-6 bg-[#F2F2F7] dark:bg-black min-h-[260px]">
        <div className="w-full max-w-sm rounded-2xl bg-white dark:bg-[#1C1C1E] border border-black/[0.06] dark:border-white/[0.08] p-6 text-center space-y-4">
          <div className="w-11 h-11 rounded-2xl bg-black/[0.05] dark:bg-white/[0.08] text-[#FF3B30] flex items-center justify-center mx-auto">
            <AlertTriangle className="w-5 h-5 stroke-[1.75]" />
          </div>
          <div className="space-y-1">
            <h3 className="text-[15px] font-bold text-neutral-950 dark:text-white">
              {this.props.moduleName} 渲染异常
            </h3>
            <p className="text-xs text-neutral-500 dark:text-neutral-400 break-words leading-relaxed">
              该模块发生局部异常，其余应用功能不受影响。
            </p>
          </div>
          <div className="flex items-center justify-center gap-2 pt-1">
            <button
              type="button"
              onClick={() => this.setState({ hasError: false, errorMessage: '' })}
              className="px-4 py-2 rounded-full bg-black/[0.05] dark:bg-white/[0.08] text-xs font-semibold text-neutral-900 dark:text-white cursor-pointer active:scale-[0.98] transition-transform"
            >
              重新加载
            </button>
            <button
              type="button"
              onClick={this.handleResetModule}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-[var(--ios-accent)] text-white text-xs font-bold cursor-pointer active:scale-[0.98] transition-transform"
            >
              <RotateCcw className="w-3.5 h-3.5 stroke-[1.8]" />
              <span>重置该模块缓存</span>
            </button>
          </div>
        </div>
      </div>
    );
  }
}
