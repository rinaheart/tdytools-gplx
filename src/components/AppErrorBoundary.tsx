import React from 'react';
import {
  MAX_IN_PLACE_RETRIES,
  canReloadSafely,
  classifyRenderError,
  recordReloadAttempt,
  sanitizeErrorForLog,
  type RenderErrorCategory,
  type StorageLike
} from '../utils/errorRecovery';

export interface AppErrorBoundaryProps {
  children: React.ReactNode;
  scope?: 'app' | 'cram';
  onRetry?: () => void;
  onSafeReturn?: () => void;
}

interface AppErrorBoundaryState {
  hasError: boolean;
  errorCategory: RenderErrorCategory;
  retryCount: number;
  retryKey: number;
  reloadBlocked: boolean;
}

function getSafeSessionStorage(): StorageLike | null {
  try {
    if (typeof window !== 'undefined' && window.sessionStorage) {
      return window.sessionStorage;
    }
  } catch {
    /* Bỏ qua nếu sessionStorage bị chặn */
  }
  return null;
}

export class AppErrorBoundary extends React.Component<
  AppErrorBoundaryProps,
  AppErrorBoundaryState
> {
  constructor(props: AppErrorBoundaryProps) {
    super(props);
    this.state = {
      hasError: false,
      errorCategory: 'render',
      retryCount: 0,
      retryKey: 0,
      reloadBlocked: false
    };
  }

  static getDerivedStateFromError(error: unknown): Partial<AppErrorBoundaryState> {
    return {
      hasError: true,
      errorCategory: classifyRenderError(error)
    };
  }

  componentDidCatch(error: Error, errorInfo: React.ErrorInfo): void {
    const scope = this.props.scope ?? 'app';
    const sanitized = sanitizeErrorForLog(error, scope);
    const shortStack = (errorInfo.componentStack ?? '')
      .split('\n')
      .map((line) => line.trim())
      .filter(Boolean)
      .slice(0, 4)
      .join(' > ');

    // Chỉ ghi nhận log kỹ thuật cục bộ; không gửi dữ liệu người dùng hay bài thi ra bên ngoài
    console.error('[AppErrorBoundary]', sanitized, shortStack ? { componentPath: shortStack } : {});
  }

  private handleInPlaceRetry = (): void => {
    if (this.state.retryCount >= MAX_IN_PLACE_RETRIES) return;

    this.props.onRetry?.();
    this.setState((prev) => ({
      hasError: false,
      retryCount: prev.retryCount + 1,
      retryKey: prev.retryKey + 1,
      reloadBlocked: false
    }));
  };

  private handleSafeReturn = (): void => {
    if (this.props.onSafeReturn) {
      this.setState((prev) => ({
        hasError: false,
        retryCount: 0,
        retryKey: prev.retryKey + 1,
        reloadBlocked: false
      }));
      this.props.onSafeReturn();
      return;
    }

    const storage = getSafeSessionStorage();
    const attempt = recordReloadAttempt(storage);
    if (!attempt.allowed) {
      this.setState({ reloadBlocked: true });
      return;
    }
    if (typeof window !== 'undefined') {
      window.location.assign('/');
    }
  };

  private handleReloadPage = (): void => {
    const storage = getSafeSessionStorage();
    const attempt = recordReloadAttempt(storage);
    if (!attempt.allowed) {
      this.setState({ reloadBlocked: true });
      return;
    }
    if (typeof window !== 'undefined') {
      window.location.reload();
    }
  };

  render(): React.ReactNode {
    if (!this.state.hasError) {
      return <React.Fragment key={this.state.retryKey}>{this.props.children}</React.Fragment>;
    }

    const scope = this.props.scope ?? 'app';
    const isChunkError = this.state.errorCategory === 'chunk-load';
    // Với lỗi chunk-load, ES Module Map của trình duyệt ghi nhớ URL lỗi cho đến khi tải lại tài liệu,
    // nên chỉ hiển thị in-place retry cho lỗi render tạm thời; chunk-load dùng tải lại có giới hạn chống loop.
    const canRetryInPlace = !isChunkError && this.state.retryCount < MAX_IN_PLACE_RETRIES;
    const isReloadBlocked = this.state.reloadBlocked || !canReloadSafely(getSafeSessionStorage());

    const title = isChunkError
      ? scope === 'cram'
        ? 'Không thể tải mô-đun Cấp tốc 120 phút'
        : 'Không thể tải tài nguyên ứng dụng'
      : scope === 'cram'
        ? 'Đã xảy ra sự cố hiển thị trong chế độ Cấp tốc'
        : 'Đã xảy ra sự cố hiển thị';

    const description = isChunkError
      ? 'Trình duyệt không tải được phần mã cần thiết (có thể do thiết bị đang ngoại tuyến khi chưa kịp lưu bộ nhớ đệm hoặc có phiên bản mới). Bạn có thể tải lại trang để thử lại hoặc quay về màn hình chính.'
      : 'Một lỗi hiển thị tạm thời đã xảy ra. Bạn có thể thử khôi phục lại màn hình này mà không làm mất tiến độ ôn luyện.';

    const containerClass =
      scope === 'cram'
        ? 'min-h-[60vh] flex items-center justify-center p-4 sm:p-8'
        : 'min-h-screen flex items-center justify-center p-4 sm:p-8 bg-[var(--bg-app)] text-[var(--text-main)]';

    return (
      <div className={containerClass} role="alert" aria-live="assertive">
        <div className="w-full max-w-md rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-6 shadow-lg">
          <div className="flex items-start gap-3">
            <div
              className="flex h-10 w-10 flex-shrink-0 items-center justify-center rounded-xl bg-amber-100 text-amber-700 dark:bg-amber-900/40 dark:text-amber-300"
              aria-hidden="true"
            >
              <svg
                className="h-5 w-5"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <path d="M10.29 3.86 1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z" />
                <line x1="12" y1="9" x2="12" y2="13" />
                <line x1="12" y1="17" x2="12.01" y2="17" />
              </svg>
            </div>
            <div className="min-w-0 flex-1">
              <h1 className="text-base sm:text-lg font-bold text-slate-900 dark:text-white">
                {title}
              </h1>
              <p className="mt-1.5 text-sm leading-relaxed text-slate-600 dark:text-slate-300">
                {description}
              </p>
            </div>
          </div>

          <div className="mt-4 rounded-xl bg-blue-50 dark:bg-blue-950/40 border border-blue-200/80 dark:border-blue-800/60 px-3.5 py-2.5 text-xs text-blue-900 dark:text-blue-200">
            Dữ liệu học tập, tiến độ 600 câu và phiên thi đang lưu trên thiết bị vẫn được giữ nguyên.
          </div>

          {!isChunkError && !canRetryInPlace && (
            <div className="mt-3 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800/60 px-3.5 py-2.5 text-xs text-amber-900 dark:text-amber-200">
              Đã thử khôi phục tại chỗ {MAX_IN_PLACE_RETRIES} lần nhưng vẫn gặp lỗi. Hãy quay về màn hình an toàn hoặc kiểm tra lại kết nối mạng.
            </div>
          )}

          {isReloadBlocked && (
            <div className="mt-3 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800/60 px-3.5 py-2.5 text-xs text-rose-900 dark:text-rose-200">
              Đã tạm dừng tải lại tự động để tránh vòng lặp tải trang liên tục. Vui lòng kiểm tra kết nối mạng rồi mở lại ứng dụng sau ít giây.
            </div>
          )}

          <div className="mt-5 flex flex-col sm:flex-row gap-2.5">
            {canRetryInPlace && (
              <button
                type="button"
                onClick={this.handleInPlaceRetry}
                className="flex-1 min-h-[44px] rounded-xl bg-blue-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-blue-700 active:scale-[0.99] transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:ring-offset-2"
              >
                {this.state.retryCount > 0
                  ? `Thử lại (${MAX_IN_PLACE_RETRIES - this.state.retryCount} lần còn lại)`
                  : 'Thử lại'}
              </button>
            )}

            {!isReloadBlocked && (
              <button
                type="button"
                onClick={this.handleReloadPage}
                className={`${
                  canRetryInPlace
                    ? 'border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-800 text-slate-800 dark:text-slate-100 hover:bg-slate-50 dark:hover:bg-slate-700'
                    : 'bg-blue-600 text-white hover:bg-blue-700'
                } flex-1 min-h-[44px] rounded-xl px-4 py-2.5 text-sm font-semibold transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:ring-offset-2`}
              >
                {isChunkError ? 'Tải lại để thử lại' : 'Tải lại trang'}
              </button>
            )}

            {this.props.onSafeReturn && (
              <button
                type="button"
                onClick={this.handleSafeReturn}
                className="flex-1 min-h-[44px] rounded-xl border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-800 px-4 py-2.5 text-sm font-semibold text-slate-800 dark:text-slate-100 hover:bg-slate-50 dark:hover:bg-slate-700 transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:ring-offset-2"
              >
                Quay lại màn hình chính
              </button>
            )}
          </div>
        </div>
      </div>
    );
  }
}
