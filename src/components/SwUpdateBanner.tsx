import React, { useSyncExternalStore } from 'react';
import { RefreshCw, Clock, X } from 'lucide-react';
import { swUpdateController } from '../utils/swUpdateController';
import type { UpdateSafetyBlockReason } from '../utils/swUpdateProtocol';

function getBlockedExplanation(reason: UpdateSafetyBlockReason): string {
  switch (reason) {
    case 'self-in-exam':
      return 'Đang làm bài thi. Bạn có thể cập nhật sau khi nộp bài hoặc thoát an toàn.';
    case 'other-tab-in-exam':
      return 'Một tab khác đang làm bài thi. Cập nhật sẽ mở ngay khi bài thi kết thúc.';
    case 'db-active-exam':
      return 'Đang có bài thi làm dở. Hãy nộp hoặc hủy bài thi trước khi cập nhật.';
    case 'storage-unavailable':
    case 'uncertain-tab-state':
      return 'Đang chờ xác nhận an toàn từ các tab khác trước khi cập nhật.';
    default:
      return 'Phiên bản mới đã sẵn sàng để áp dụng.';
  }
}

export const SwUpdateBanner: React.FC = () => {
  const state = useSyncExternalStore(
    swUpdateController.subscribe,
    swUpdateController.getSnapshot,
    swUpdateController.getSnapshot
  );

  // Không hiển thị nếu không có SW mới đang ở trạng thái waiting hoặc người dùng đã hoãn
  if (!state.updateAvailable || state.dismissed) {
    return null;
  }

  const canApplyNow = state.safeToActivate && !state.isActivating;

  return (
    <aside
      role="status"
      aria-live="polite"
      data-testid="sw-update-banner"
      data-update-safe={state.safeToActivate ? 'true' : 'false'}
      data-block-reason={state.blockReason}
      className="fixed bottom-[4.5rem] md:bottom-5 right-3 left-3 sm:left-auto sm:right-5 sm:max-w-sm z-40 rounded-2xl border border-slate-200/90 dark:border-slate-700/80 bg-white/95 dark:bg-slate-900/95 backdrop-blur-md shadow-xl px-3.5 py-2.5 sm:px-4 sm:py-3 text-slate-900 dark:text-slate-100 transition-all"
    >
      <div className="flex items-start gap-3">
        <div
          className={`mt-0.5 flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-xl ${
            state.safeToActivate
              ? 'bg-blue-100 text-blue-700 dark:bg-blue-500/20 dark:text-blue-300'
              : 'bg-amber-100 text-amber-800 dark:bg-amber-500/20 dark:text-amber-300'
          }`}
          aria-hidden="true"
        >
          {state.safeToActivate ? (
            <RefreshCw className={`h-4 w-4 ${state.isActivating ? 'animate-spin' : ''}`} />
          ) : (
            <Clock className="h-4 w-4" />
          )}
        </div>

        <div className="min-w-0 flex-1">
          <div className="flex items-start justify-between gap-2">
            <p className="text-xs sm:text-sm font-bold leading-snug">
              {state.safeToActivate
                ? 'Đã có phiên bản mới'
                : 'Có phiên bản mới (đang tạm hoãn)'}
            </p>
            <button
              type="button"
              onClick={() => swUpdateController.dismissUpdatePrompt()}
              aria-label="Ẩn thông báo cập nhật"
              className="-mt-1 -mr-1.5 inline-flex h-7 w-7 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 hover:text-slate-700 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-200 transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
            >
              <X className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </div>

          <p className="mt-1 text-xs leading-relaxed text-slate-600 dark:text-slate-300">
            {state.safeToActivate
              ? 'Dữ liệu học tập và lịch sử thi của bạn được giữ nguyên khi tải lại.'
              : getBlockedExplanation(state.blockReason)}
          </p>

          <div className="mt-2.5 flex items-center gap-2">
            {state.safeToActivate && (
              <button
                type="button"
                disabled={!canApplyNow}
                onClick={() => void swUpdateController.requestUpdateActivation()}
                className="inline-flex min-h-[36px] items-center justify-center gap-1.5 rounded-xl bg-blue-600 px-3.5 py-1.5 text-xs font-bold text-white shadow-sm hover:bg-blue-700 active:scale-[0.98] disabled:opacity-60 transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:ring-offset-1"
              >
                <RefreshCw
                  className={`h-3.5 w-3.5 ${state.isActivating ? 'animate-spin' : ''}`}
                  aria-hidden="true"
                />
                <span>{state.isActivating ? 'Đang cập nhật...' : 'Cập nhật ngay'}</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => swUpdateController.dismissUpdatePrompt()}
              className="inline-flex min-h-[36px] items-center justify-center rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 py-1.5 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700 transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-500"
            >
              Để sau
            </button>
          </div>
        </div>
      </div>
    </aside>
  );
};
