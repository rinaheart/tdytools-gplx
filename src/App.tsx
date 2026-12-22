import React, { Suspense, lazy, useCallback, useEffect, useState } from 'react';
import { AlertTriangle, RefreshCw, X } from 'lucide-react';
import { useApp } from './context/AppContext';
import { AppErrorBoundary } from './components/AppErrorBoundary';
import { SwUpdateBanner } from './components/SwUpdateBanner';
import { swUpdateController } from './utils/swUpdateController';
import { Sidebar } from './components/Sidebar';
import { Dashboard } from './components/Dashboard';
import { PracticeView } from './components/PracticeView';
import { ExamView } from './components/ExamView';
import { ExamResultView } from './components/ExamResultView';
import { ReviewQueueView } from './components/ReviewQueueView';
import { FixedExamsView } from './components/FixedExamsView';
import { ExamRoomView } from './components/ExamRoomView';
import { SearchView } from './components/SearchView';
import { SettingsView } from './components/SettingsView';

function createLazyCram120Container() {
  return lazy(() =>
    import('./features/cram/Cram120Container').then(m => ({ default: m.Cram120Container }))
  );
}

export const AppContent: React.FC = () => {
  const [LazyCram120Container, setLazyCram120Container] = useState(() =>
    createLazyCram120Container()
  );

  const handleRetryCramChunk = useCallback(() => {
    setLazyCram120Container(() => createLazyCram120Container());
  }, []);
  const {
    currentView,
    activeSession,
    resumeExamSession,
    cancelActiveSession,
    cramSession,
    questions,
    profile,
    progressMap,
    examHistory,
    answerQuestion,
    exitCram,
    updateCramSession,
    setView,
    dbStatus,
    dbInitError,
    retryInitDb,
    storageAlert,
    dismissStorageAlert
  } = useApp();

  // Desktop Focus Mode: tự động ẩn Sidebar khi đang ở phòng thi, có thể bật lại bất kỳ lúc nào mà không ảnh hưởng phiên thi
  const [desktopExamSidebarVisible, setDesktopExamSidebarVisible] = useState(false);

  useEffect(() => {
    if (currentView !== 'exam') {
      setDesktopExamSidebarVisible(false);
    }
  }, [currentView]);

  const isDesktopFocusMode = currentView === 'exam' && !desktopExamSidebarVisible;

  useEffect(() => {
    const isCramExamStage =
      cramSession?.status === 'active' &&
      (cramSession.currentStage === 'exam-1' || cramSession.currentStage === 'exam-2');
    const inExamView =
      currentView === 'exam' || (currentView === 'cram' && Boolean(isCramExamStage));

    // Chỉ gắn localActiveExamId khi chính tab hiện tại đang mở màn hình làm bài.
    // Phiên thi dở lưu trong IndexedDB vẫn luôn được chặn an toàn qua kiểm tra trực tiếp
    // GplxDatabase_v1 (db-active-exam), tránh stale React state ở tab khác sau khi tab thi đã nộp bài.
    let activeExamId: string | null = null;
    if (currentView === 'exam' && activeSession && !activeSession.isSubmitted) {
      activeExamId = activeSession.examId;
    } else if (currentView === 'cram' && isCramExamStage && cramSession?.activeCramExam) {
      activeExamId = `cram:${cramSession.id}`;
    }

    swUpdateController.setLocalExamState({
      activeExamId,
      inExamView
    });
  }, [activeSession, cramSession, currentView]);

  if (dbStatus === 'loading') {
    return (
      <div
        role="status"
        aria-live="polite"
        className="min-h-screen flex items-center justify-center bg-[var(--bg-app)] text-[var(--text-main)] p-6"
      >
        <div className="text-center space-y-3">
          <div className="w-8 h-8 mx-auto border-2 border-blue-600 border-t-transparent rounded-full animate-spin" aria-hidden="true" />
          <p className="text-sm font-semibold text-slate-600 dark:text-slate-300">
            Đang tải dữ liệu học tập cục bộ...
          </p>
        </div>
      </div>
    );
  }

  if (dbStatus === 'error') {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[var(--bg-app)] text-[var(--text-main)] p-4">
        <div
          role="alert"
          aria-live="assertive"
          className="max-w-md w-full bg-white dark:bg-[#121826] rounded-2xl border border-rose-200 dark:border-rose-900/60 p-6 shadow-sm space-y-4"
        >
          <div className="flex items-start gap-3">
            <AlertTriangle className="w-6 h-6 text-rose-600 dark:text-rose-400 shrink-0 mt-0.5" aria-hidden="true" />
            <div className="space-y-1.5">
              <h1 className="text-base font-bold text-slate-900 dark:text-white">
                Không thể khởi tạo bộ nhớ cục bộ
              </h1>
              <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
                {dbInitError ||
                  'Không thể kết nối cơ sở dữ liệu cục bộ (IndexedDB). Dữ liệu của bạn không bị xóa; vui lòng kiểm tra quyền lưu trữ rồi thử lại.'}
              </p>
            </div>
          </div>

          <div className="flex items-center justify-end gap-2 pt-1">
            <button
              type="button"
              onClick={() => void retryInitDb()}
              className="inline-flex items-center justify-center gap-2 min-h-[40px] px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-sm font-bold transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
            >
              <RefreshCw className="w-4 h-4" aria-hidden="true" />
              <span>Thử kết nối lại</span>
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen flex flex-col md:flex-row bg-[var(--bg-app)] text-[var(--text-main)] transition-colors duration-200">
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:top-4 focus:left-4 z-50 px-4 py-2.5 bg-blue-600 text-white font-bold rounded-2xl shadow-xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:ring-blue-500"
      >
        Bỏ qua đến nội dung chính
      </a>

      {currentView !== 'cram' && <Sidebar isFocusModeHidden={isDesktopFocusMode} />}

      <div className="flex-1 flex flex-col min-w-0 min-h-screen">
        {storageAlert && (
          <div
            role="alert"
            aria-live="assertive"
            className="bg-rose-600 text-white px-4 py-2 text-xs sm:text-sm font-semibold flex items-center justify-between gap-3 shadow-sm"
          >
            <div className="flex items-center gap-2 min-w-0">
              <AlertTriangle className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span>{storageAlert.message}</span>
            </div>
            <button
              type="button"
              onClick={dismissStorageAlert}
              aria-label="Đóng thông báo lỗi lưu trữ"
              className="min-h-[44px] min-w-[44px] inline-flex items-center justify-center rounded-lg hover:bg-white/15 shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
            >
              <X className="w-4 h-4" aria-hidden="true" />
            </button>
          </div>
        )}

        {activeSession && currentView !== 'exam' && currentView !== 'cram' && (
          <aside
            aria-label="Thông báo bài thi đang làm dở"
            className="bg-gradient-to-r from-amber-500 to-amber-600 text-slate-950 px-3 sm:px-4 py-1.5 text-xs sm:text-sm font-semibold flex items-center justify-between gap-2 shadow-sm"
          >
            <div className="flex items-center gap-2 min-w-0">
              <span className="relative flex h-2 w-2 flex-shrink-0" aria-hidden="true">
                <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-slate-950 opacity-75"></span>
                <span className="relative inline-flex rounded-full h-2 w-2 bg-slate-950"></span>
              </span>
              <span className="truncate">
                Đang thi dở: <strong className="font-bold">{activeSession.title}</strong>
              </span>
            </div>
            <div className="flex items-center gap-1.5 sm:gap-2 flex-shrink-0">
              <button
                type="button"
                onClick={resumeExamSession}
                className="bg-slate-950 text-amber-300 text-xs min-h-[44px] px-3 py-2 rounded-xl font-bold hover:bg-slate-900 active:scale-95 transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-950 focus-visible:ring-offset-1 focus-visible:ring-offset-amber-500 whitespace-nowrap"
              >
                Tiếp tục làm bài
              </button>
              <button
                type="button"
                onClick={cancelActiveSession}
                className="min-h-[44px] min-w-[44px] px-2.5 py-2 rounded-xl text-xs text-slate-950 hover:bg-slate-950/15 underline font-semibold transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-950"
              >
                Hủy
              </button>
            </div>
          </aside>
        )}

        <main
          id="main-content"
          tabIndex={-1}
          className={`flex-1 w-full mx-auto safe-area-bottom focus:outline-none ${
            currentView === 'cram'
              ? 'p-0'
              : currentView === 'exam'
                ? `${isDesktopFocusMode ? 'max-w-6xl' : 'max-w-5xl'} px-2 sm:px-6 lg:px-8 py-2.5 sm:py-5 pb-10 md:pb-8`
                : 'max-w-5xl px-2 sm:px-6 lg:px-8 py-2.5 sm:py-5 pb-24 md:pb-8'
          }`}
        >
          {currentView === 'dashboard' && <Dashboard />}
          {currentView === 'practice' && <PracticeView />}
          {currentView === 'exam' && (
            <ExamView
              isDesktopSidebarVisible={desktopExamSidebarVisible}
              onToggleDesktopSidebar={() => setDesktopExamSidebarVisible(prev => !prev)}
            />
          )}
          {currentView === 'result' && <ExamResultView />}
          {currentView === 'review' && <ReviewQueueView />}
          {currentView === 'fixed-exams' && <FixedExamsView />}
          {currentView === 'exam-room' && <ExamRoomView />}
          {currentView === 'search' && <SearchView />}
          {currentView === 'settings' && <SettingsView />}
          {currentView === 'cram' && cramSession && (
            <AppErrorBoundary
              scope="cram"
              onRetry={handleRetryCramChunk}
              onSafeReturn={exitCram}
            >
              <Suspense
                fallback={
                  <div className="p-12 text-center text-sm font-semibold text-slate-500">
                    Đang mở lộ trình Cấp tốc 120 phút...
                  </div>
                }
              >
                <LazyCram120Container
                  session={cramSession}
                  questions={questions}
                  profile={profile}
                  examHistory={examHistory}
                  progressMap={progressMap}
                  onRecordAnswer={answerQuestion}
                  onExitCram={exitCram}
                  onUpdateSession={updateCramSession}
                  onOpenReview={() => setView('review')}
                />
              </Suspense>
            </AppErrorBoundary>
          )}
        </main>
      </div>

      <SwUpdateBanner />
    </div>
  );
};

export default AppContent;
