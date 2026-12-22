import React, { useState, useEffect, useMemo, useRef, useCallback } from 'react';
import { useApp } from '../context/AppContext';
import { QuestionCard } from './QuestionCard';
import { AccessibleDialog } from './ui/AccessibleDialog';
import { ExamSheetFilterTabs, type ExamSheetFilter } from './ui/ExamSheetFilterTabs';
import { EXAM_MODE_POLICY } from '../types/quiz';
import {
  formatUnansweredPreview,
  getOptionIndexFromKey,
  isShortcutBlocked,
  scrollToTop
} from '../utils/quizUx';
import {
  computeRemainingSeconds,
  createExamTimerController,
  type ExamTimerController
} from '../utils/examTimer';
import {
  EXAM_TIMER_MILESTONES,
  createTimerMilestoneTracker
} from '../utils/examLiveAnnouncement';
import {
  ArrowLeft,
  ChevronLeft,
  ChevronRight,
  Clock,
  Flag,
  Grid,
  PanelLeftClose,
  PanelLeftOpen,
  PanelRightClose,
  PanelRightOpen,
  Send,
  X
} from 'lucide-react';

type SheetFilter = ExamSheetFilter;

interface ExamViewProps {
  isDesktopSidebarVisible?: boolean;
  onToggleDesktopSidebar?: () => void;
}

export const ExamView: React.FC<ExamViewProps> = ({
  isDesktopSidebarVisible = false,
  onToggleDesktopSidebar
}) => {
  const {
    activeSession,
    questions,
    recordExamAnswer,
    toggleExamFlag,
    submitExam,
    cancelActiveSession,
    setView
  } = useApp();

  const [currentIndex, setCurrentIndex] = useState<number>(0);
  const [showSubmitModal, setShowSubmitModal] = useState<boolean>(false);
  const [showSheetDrawer, setShowSheetDrawer] = useState<boolean>(false);
  const [desktopGridOpen, setDesktopGridOpen] = useState<boolean>(true);
  const [sheetFilter, setSheetFilter] = useState<SheetFilter>('all');

  // Question lookup
  const qMap = useMemo(() => new Map(questions.map(q => [q.id, q])), [questions]);

  const examQuestions = useMemo(() => {
    if (!activeSession) return [];
    return activeSession.questionIds.map(qid => qMap.get(qid)!).filter(Boolean);
  }, [activeSession, qMap]);

  const startedAtMs = activeSession ? new Date(activeSession.startedAt).getTime() : 0;
  const allocatedSec = activeSession?.allocatedDurationSeconds ?? 1200;
  const sessionId = activeSession?.examId;
  const isSubmitted = activeSession?.isSubmitted;

  // Timer logic: Wall-clock calculation không phụ thuộc vào các mutation của selected answers
  const [remainingSeconds, setRemainingSeconds] = useState<number>(() => {
    if (!activeSession) return 1200;
    return computeRemainingSeconds(startedAtMs, allocatedSec);
  });

  const submitExamRef = useRef(submitExam);
  useEffect(() => {
    submitExamRef.current = submitExam;
  }, [submitExam]);

  const timerControllerRef = useRef<ExamTimerController | null>(null);
  const milestoneTrackerRef = useRef(createTimerMilestoneTracker(EXAM_TIMER_MILESTONES));
  const [politeTimerMessage, setPoliteTimerMessage] = useState<string>('');
  const [assertiveTimerMessage, setAssertiveTimerMessage] = useState<string>('');

  // Trạng thái Tự động chuyển câu (lưu localStorage) - khai báo trước early return theo Rules of Hooks
  const [autoAdvance, setAutoAdvance] = useState<boolean>(() => {
    try {
      const saved = localStorage.getItem('tdy_auto_advance_exam');
      return saved !== null ? saved === 'true' : true;
    } catch {
      return true;
    }
  });

  const toggleAutoAdvance = () => {
    setAutoAdvance(prev => {
      const next = !prev;
      try {
        localStorage.setItem('tdy_auto_advance_exam', String(next));
      } catch {
        /* Bỏ qua lỗi ghi localStorage (vd chế độ riêng tư hoặc hết quota) */
      }
      return next;
    });
  };

  const autoAdvanceTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => {
    return () => {
      if (autoAdvanceTimerRef.current) {
        clearTimeout(autoAdvanceTimerRef.current);
      }
    };
  }, []);

  const navigateToQuestion = useCallback(
    (nextIdx: number) => {
      if (examQuestions.length === 0) return;
      const clamped = Math.max(0, Math.min(examQuestions.length - 1, nextIdx));
      setCurrentIndex(clamped);
      scrollToTop('smooth');
    },
    [examQuestions.length]
  );

  useEffect(() => {
    setCurrentIndex(0);
    setShowSubmitModal(false);
    setShowSheetDrawer(false);
    setPoliteTimerMessage('');
    setAssertiveTimerMessage('');
  }, [sessionId]);

  useEffect(() => {
    if (!sessionId || isSubmitted) {
      timerControllerRef.current = null;
      return;
    }

    const initialLeft = computeRemainingSeconds(startedAtMs, allocatedSec);
    milestoneTrackerRef.current.reset(initialLeft);

    const controller = createExamTimerController({
      sessionId,
      startedAtMs,
      allocatedSec,
      getSubmitExam: () => submitExamRef.current,
      onTick: nextRemaining => {
        setRemainingSeconds(nextRemaining);
        const announcement = milestoneTrackerRef.current.evaluate(nextRemaining);
        if (announcement) {
          if (announcement.politeness === 'assertive') {
            setAssertiveTimerMessage(announcement.message);
          } else {
            setPoliteTimerMessage(announcement.message);
          }
        }
      }
    });

    timerControllerRef.current = controller;
    controller.start();

    return () => {
      controller.stop();
      if (timerControllerRef.current === controller) {
        timerControllerRef.current = null;
      }
    };
  }, [sessionId, isSubmitted, startedAtMs, allocatedSec]);

  const currentQ = examQuestions[currentIndex];

  const handleSelectOption = useCallback(
    (optId: number) => {
      if (!currentQ) return;
      recordExamAnswer(currentQ.id, optId);

      // Tự động chuyển sang câu tiếp theo sau 250ms nếu bật autoAdvance
      if (autoAdvance && currentIndex < examQuestions.length - 1) {
        if (autoAdvanceTimerRef.current) clearTimeout(autoAdvanceTimerRef.current);
        autoAdvanceTimerRef.current = setTimeout(() => {
          navigateToQuestion(currentIndex + 1);
        }, 250);
      }
    },
    [currentQ, recordExamAnswer, autoAdvance, currentIndex, examQuestions.length, navigateToQuestion]
  );

  // Keyboard navigation: 1-4 / A-D chọn đáp án, ← → chuyển câu, F gắn cờ xem lại
  useEffect(() => {
    if (!activeSession || examQuestions.length === 0 || showSheetDrawer || showSubmitModal) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (isShortcutBlocked(e)) return;
      if (e.key === 'ArrowRight') {
        e.preventDefault();
        navigateToQuestion(currentIndex + 1);
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        navigateToQuestion(currentIndex - 1);
      } else if (e.key.toLowerCase() === 'f' && currentQ) {
        e.preventDefault();
        toggleExamFlag(currentQ.id);
      } else if (currentQ) {
        const optIdx = getOptionIndexFromKey(e.key);
        if (optIdx !== undefined && currentQ.options[optIdx]) {
          e.preventDefault();
          handleSelectOption(currentQ.options[optIdx].id);
        }
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [
    activeSession,
    examQuestions.length,
    showSheetDrawer,
    showSubmitModal,
    currentIndex,
    currentQ,
    navigateToQuestion,
    toggleExamFlag,
    handleSelectOption
  ]);

  if (!activeSession || examQuestions.length === 0) {
    return (
      <div className="max-w-md mx-auto my-16 p-8 bg-white dark:bg-[#121826] rounded-2xl border border-slate-200/80 dark:border-slate-800 text-center space-y-4 shadow-sm">
        <h1 className="text-lg font-bold text-slate-900 dark:text-white">Phòng thi thử</h1>
        <p className="text-base text-slate-600 dark:text-slate-400 font-medium">Không có bài thi nào đang diễn ra.</p>
        <button
          type="button"
          onClick={() => cancelActiveSession()}
          className="px-6 py-3 bg-blue-600 text-white rounded-2xl font-bold text-sm hover:bg-blue-700 transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
        >
          Về trang chủ
        </button>
      </div>
    );
  }

  const selectedOptId = activeSession.answers[currentQ?.id];
  const flaggedIds = activeSession.flaggedQuestionIds ?? [];
  const isCurrentFlagged = currentQ ? flaggedIds.includes(currentQ.id) : false;

  const answeredCount = examQuestions.filter(q => activeSession.answers[q.id] !== undefined).length;
  const unansweredNumbers = examQuestions
    .map((q, idx) => (activeSession.answers[q.id] === undefined ? idx + 1 : null))
    .filter((n): n is number => n !== null);
  const unansweredCount = unansweredNumbers.length;
  const unansweredPreviewText = formatUnansweredPreview(unansweredNumbers);
  const flaggedCount = examQuestions.filter(q => flaggedIds.includes(q.id)).length;

  const filteredSheetItems = examQuestions
    .map((q, idx) => ({ q, idx }))
    .filter(({ q }) => {
      if (sheetFilter === 'unanswered') return activeSession.answers[q.id] === undefined;
      if (sheetFilter === 'flagged') return flaggedIds.includes(q.id);
      return true;
    });

  // Format time mm:ss
  const minutes = Math.floor(remainingSeconds / 60);
  const seconds = remainingSeconds % 60;
  const formattedTime = `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;
  const isTimeCritical = remainingSeconds <= 180; // Dưới 3 phút

  const renderSheetContent = (closeOnSelect: boolean) => (
    <div className="space-y-3.5">
      <ExamSheetFilterTabs
        value={sheetFilter}
        onChange={setSheetFilter}
        totalCount={examQuestions.length}
        unansweredCount={unansweredCount}
        flaggedCount={flaggedCount}
      />

      {filteredSheetItems.length > 0 ? (
        <div className="grid grid-cols-6 sm:grid-cols-10 lg:grid-cols-5 gap-2">
          {filteredSheetItems.map(({ q, idx }) => {
            const isAnswered = activeSession.answers[q.id] !== undefined;
            const isFlaggedItem = flaggedIds.includes(q.id);
            const isCurrent = idx === currentIndex;
            return (
              <button
                type="button"
                key={q.id}
                aria-label={`Câu ${idx + 1}${isAnswered ? ', Đã chọn' : ', Chưa chọn'}${isFlaggedItem ? ', Đã gắn cờ' : ''}`}
                onClick={() => {
                  navigateToQuestion(idx);
                  if (closeOnSelect) setShowSheetDrawer(false);
                }}
                className={`relative h-11 lg:h-10 rounded-xl text-xs font-mono tabular-nums font-bold transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 ${
                  isCurrent
                    ? 'ring-2 ring-blue-600 bg-blue-600 text-white shadow-md'
                    : isAnswered
                    ? 'bg-blue-100 text-blue-900 dark:bg-blue-500/20 dark:text-blue-200 border border-blue-300/40 dark:border-blue-500/30'
                    : 'bg-slate-100 text-slate-700 dark:bg-slate-800/80 dark:text-slate-300 border border-slate-200/70 dark:border-slate-700/60 hover:bg-slate-200/70 dark:hover:bg-slate-700'
                }`}
              >
                {idx + 1}
                {isFlaggedItem && (
                  <span
                    className="absolute -top-1 -right-1 w-3.5 h-3.5 rounded-full bg-amber-500 text-slate-950 flex items-center justify-center shadow-sm"
                    aria-hidden="true"
                  >
                    <Flag className="w-2 h-2 fill-current" />
                  </span>
                )}
              </button>
            );
          })}
        </div>
      ) : (
        <p className="text-xs text-slate-600 dark:text-slate-400 text-center py-6 bg-slate-50 dark:bg-slate-900/50 rounded-xl border border-slate-200/60 dark:border-slate-800">
          {sheetFilter === 'flagged'
            ? 'Chưa có câu hỏi nào được gắn cờ xem lại.'
            : 'Đã trả lời đủ 30 câu hỏi.'}
        </p>
      )}
    </div>
  );

  return (
    <div className="max-w-5xl mx-auto space-y-4 sm:space-y-5 pb-12 animate-fade-in">
      {/* Screen-reader milestone announcements (chỉ phát ở mốc 5 phút / 1 phút / hết giờ, không spam mỗi giây) */}
      <div role="status" aria-live="polite" aria-atomic="true" className="sr-only">
        {politeTimerMessage}
      </div>
      <div role="alert" aria-live="assertive" aria-atomic="true" className="sr-only">
        {assertiveTimerMessage}
      </div>

      {/* 1. Exam Header Bar */}
      <div className="sticky top-2 sm:top-3 z-30 bg-white/95 dark:bg-[#121826]/95 backdrop-blur p-3.5 sm:p-4 rounded-2xl border border-slate-200/80 dark:border-slate-800 shadow-sm flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 sm:gap-3">
        <div className="flex items-center gap-2 sm:gap-2.5 min-w-0">
          {onToggleDesktopSidebar && (
            <button
              type="button"
              onClick={onToggleDesktopSidebar}
              aria-expanded={isDesktopSidebarVisible}
              aria-label={isDesktopSidebarVisible ? 'Thu gọn thanh điều hướng (Chế độ tập trung)' : 'Hiện thanh điều hướng bên trái'}
              title={isDesktopSidebarVisible ? 'Ẩn thanh điều hướng để tập trung làm bài' : 'Hiện thanh điều hướng bên trái'}
              className={`hidden md:inline-flex items-center justify-center gap-1.5 min-h-[44px] px-2.5 rounded-xl border text-xs font-bold shrink-0 transition active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 ${
                isDesktopSidebarVisible
                  ? 'border-blue-300 dark:border-blue-500/40 bg-blue-50 dark:bg-blue-500/15 text-blue-700 dark:text-blue-300'
                  : 'border-slate-200/80 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800'
              }`}
            >
              {isDesktopSidebarVisible ? (
                <PanelLeftClose className="w-4 h-4 shrink-0" aria-hidden="true" />
              ) : (
                <PanelLeftOpen className="w-4 h-4 shrink-0" aria-hidden="true" />
              )}
              <span className="hidden xl:inline">{isDesktopSidebarVisible ? 'Tập trung' : 'Hiện menu'}</span>
            </button>
          )}

          <button
            type="button"
            onClick={() => setView('dashboard')}
            title="Lưu tiến độ và quay về Tổng quan"
            className="inline-flex items-center justify-center gap-1 min-h-[44px] min-w-[44px] px-3 rounded-xl border border-slate-200/80 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 text-xs font-bold shrink-0 transition active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
          >
            <ArrowLeft className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span className="sm:hidden">Thoát</span>
            <span className="hidden sm:inline">Lưu & thoát</span>
          </button>

          <div className="min-w-0">
            <h1 className="font-black text-sm sm:text-base text-slate-900 dark:text-white flex flex-wrap items-center gap-1.5 sm:gap-2">
              <span className="truncate">{activeSession.title}</span>
              <span className="text-[11px] font-bold px-2 py-0.5 rounded-full bg-blue-100 text-blue-800 dark:bg-blue-950 dark:text-blue-300 whitespace-nowrap shrink-0">
                Hạng B (30 câu)
              </span>
            </h1>
            <div className="text-xs text-slate-600 dark:text-slate-400 font-medium mt-0.5">
              Đã làm: <strong className="text-slate-900 dark:text-white font-mono tabular-nums">{answeredCount}</strong>/30
              {flaggedCount > 0 && (
                <span className="ml-2 text-amber-800 dark:text-amber-300 font-semibold">
                  • {flaggedCount} gắn cờ
                </span>
              )}
            </div>
          </div>
        </div>

        {/* Timer & Buttons */}
        <div className="flex items-center justify-between sm:justify-end gap-2 shrink-0">
          {/* Countdown timer */}
          <div
            aria-label={`Thời gian làm bài còn lại: ${formattedTime}`}
            className={`flex items-center gap-1.5 px-3.5 py-2 rounded-2xl font-mono tabular-nums font-bold text-sm sm:text-base tracking-wide ${
              isTimeCritical
                ? 'bg-rose-100 text-rose-700 dark:bg-rose-950 dark:text-rose-300 animate-pulse'
                : 'bg-slate-100 text-slate-800 dark:bg-slate-800 dark:text-slate-200'
            }`}
          >
            <Clock className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span>{formattedTime}</span>
          </div>

          <div className="flex items-center gap-2">
            {/* Mobile/Tablet Question Sheet Drawer Trigger */}
            <button
              type="button"
              aria-label="Xem phiếu trả lời trắc nghiệm"
              aria-expanded={showSheetDrawer}
              aria-haspopup="dialog"
              onClick={() => setShowSheetDrawer(true)}
              className="lg:hidden p-2.5 rounded-xl border border-slate-200/80 dark:border-slate-800 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-300 transition touch-target flex items-center justify-center focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
              title="Phiếu trả lời"
            >
              <Grid className="w-5 h-5" aria-hidden="true" />
            </button>

            {/* Desktop Right-Panel Toggle */}
            <button
              type="button"
              aria-label={desktopGridOpen ? 'Ẩn bảng câu hỏi bên phải' : 'Hiện bảng câu hỏi bên phải'}
              aria-expanded={desktopGridOpen}
              onClick={() => setDesktopGridOpen(prev => !prev)}
              className="hidden lg:flex p-2.5 rounded-xl border border-slate-200/80 dark:border-slate-800 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-300 transition touch-target items-center justify-center focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
              title={desktopGridOpen ? 'Ẩn phiếu câu hỏi' : 'Hiện phiếu câu hỏi'}
            >
              {desktopGridOpen ? (
                <PanelRightClose className="w-5 h-5" aria-hidden="true" />
              ) : (
                <PanelRightOpen className="w-5 h-5" aria-hidden="true" />
              )}
            </button>

            <button
              type="button"
              aria-label="Nộp bài thi"
              aria-haspopup="dialog"
              onClick={() => setShowSubmitModal(true)}
              className="flex items-center justify-center gap-1.5 bg-blue-600 hover:bg-blue-700 text-white px-4 py-2.5 rounded-2xl text-xs sm:text-sm font-bold shadow-md shadow-blue-500/20 active:scale-[0.97] transition touch-target whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
            >
              <Send className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span>Nộp bài</span>
            </button>
          </div>
        </div>
      </div>

      {/* 2. Question Sheet Drawer Modal (Mobile & Tablet) */}
      <AccessibleDialog
        open={showSheetDrawer}
        onClose={() => setShowSheetDrawer(false)}
        ariaLabelledBy="exam-sheet-drawer-title"
        ariaDescribedBy="exam-sheet-drawer-desc"
        backdropClassName="bg-slate-950/60 backdrop-blur-sm"
        overlayClassName="flex items-end sm:items-center justify-center p-0 sm:p-4"
        panelClassName="w-full sm:max-w-xl bg-white dark:bg-[#121826] rounded-t-2xl sm:rounded-2xl border border-slate-200/80 dark:border-slate-800 p-5 sm:p-6 shadow-2xl space-y-4 max-h-[82vh] overflow-y-auto"
      >
        <div className="flex items-center justify-between pb-3 border-b border-slate-100 dark:border-slate-800">
          <div>
            <h2 id="exam-sheet-drawer-title" className="font-bold text-base text-slate-900 dark:text-white">
              Phiếu làm bài (30 câu)
            </h2>
            <p id="exam-sheet-drawer-desc" className="text-xs text-slate-600 dark:text-slate-400 mt-0.5">
              Đã làm: {answeredCount}/30 • Chưa làm: {unansweredCount}
            </p>
          </div>
          <button
            type="button"
            aria-label="Đóng phiếu làm bài"
            onClick={() => setShowSheetDrawer(false)}
            className="p-2 min-w-[44px] min-h-[44px] flex items-center justify-center rounded-xl hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-600 dark:text-slate-300 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
          >
            <X className="w-5 h-5" aria-hidden="true" />
          </button>
        </div>

        {renderSheetContent(true)}
      </AccessibleDialog>

      {/* 2.5. Tool bar: Gợi ý phím tắt & Toggle tự động chuyển câu */}
      <div className="flex items-center justify-between gap-2 text-xs text-slate-600 dark:text-slate-400 px-1">
        <span className="hidden sm:inline-flex flex-wrap items-center gap-1.5">
          Phím tắt:
          <kbd className="font-mono text-[11px] px-1.5 py-0.5 bg-slate-100 dark:bg-slate-800 rounded border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300">1–4</kbd>
          /
          <kbd className="font-mono text-[11px] px-1.5 py-0.5 bg-slate-100 dark:bg-slate-800 rounded border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300">A–D</kbd>
          chọn •
          <kbd className="font-mono text-[11px] px-1.5 py-0.5 bg-slate-100 dark:bg-slate-800 rounded border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300">←</kbd>
          <kbd className="font-mono text-[11px] px-1.5 py-0.5 bg-slate-100 dark:bg-slate-800 rounded border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300">→</kbd>
          chuyển •
          <kbd className="font-mono text-[11px] px-1.5 py-0.5 bg-slate-100 dark:bg-slate-800 rounded border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300">F</kbd>
          gắn cờ
        </span>
        <button
          type="button"
          role="switch"
          aria-checked={autoAdvance}
          onClick={toggleAutoAdvance}
          className={`inline-flex items-center gap-1.5 min-h-[44px] px-3 py-1.5 rounded-xl text-xs font-bold transition-all border ml-auto focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 ${
            autoAdvance
              ? 'bg-blue-50 text-blue-700 border-blue-200 dark:bg-blue-500/10 dark:text-blue-300 dark:border-blue-500/30'
              : 'bg-slate-100 text-slate-600 border-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700'
          }`}
          title="Tự động chuyển sang câu tiếp theo sau khi chọn đáp án"
        >
          <span className={`w-2 h-2 rounded-full ${autoAdvance ? 'bg-blue-600 dark:bg-blue-400' : 'bg-slate-500'}`} aria-hidden="true" />
          <span>Tự động chuyển câu: {autoAdvance ? 'BẬT' : 'TẮT'}</span>
        </button>
      </div>

      {/* 3. Main Content Grid (Question + Collapsible Desktop Sheet Panel) */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        <div className={desktopGridOpen ? 'lg:col-span-8 space-y-4 min-w-0' : 'lg:col-span-12 max-w-3xl mx-auto w-full space-y-4 min-w-0'}>
          {currentQ && (
            <>
              <QuestionCard
                question={currentQ}
                policy={EXAM_MODE_POLICY}
                selectedOptionId={selectedOptId}
                onSelectOption={handleSelectOption}
                isFlagged={isCurrentFlagged}
                onToggleFlag={() => toggleExamFlag(currentQ.id)}
                onSwipePrev={() => navigateToQuestion(currentIndex - 1)}
                onSwipeNext={() => navigateToQuestion(currentIndex + 1)}
                showIndex={currentIndex + 1}
                totalInList={examQuestions.length}
              />

              {/* Nav Controls */}
              <div className="flex items-center justify-between gap-3 pt-1">
                <button
                  type="button"
                  onClick={() => navigateToQuestion(currentIndex - 1)}
                  disabled={currentIndex === 0}
                  title="Phím mũi tên trái (←)"
                  className="inline-flex items-center justify-center gap-2 px-5 py-3 rounded-2xl font-bold text-sm bg-white dark:bg-[#121826] border border-slate-200/80 dark:border-slate-800 text-slate-800 dark:text-slate-200 disabled:opacity-30 disabled:cursor-not-allowed hover:bg-slate-50 dark:hover:bg-slate-800/80 transition active:scale-[0.97] shadow-sm touch-target focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
                >
                  <ChevronLeft className="w-4 h-4" aria-hidden="true" />
                  <span>Câu trước</span>
                  <kbd className="hidden sm:inline-block px-1.5 py-0.5 text-[11px] font-mono bg-slate-100 dark:bg-slate-800 rounded border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300">←</kbd>
                </button>

                <span className="text-xs font-mono tabular-nums font-bold text-slate-600 dark:text-slate-400">
                  {currentIndex + 1} / {examQuestions.length}
                </span>

                <button
                  type="button"
                  onClick={() => navigateToQuestion(currentIndex + 1)}
                  disabled={currentIndex === examQuestions.length - 1}
                  title="Phím mũi tên phải (→)"
                  className="inline-flex items-center justify-center gap-2 px-6 py-3 rounded-2xl font-bold text-sm bg-slate-900 text-white dark:bg-white dark:text-slate-900 disabled:opacity-30 disabled:cursor-not-allowed hover:bg-slate-800 dark:hover:bg-slate-100 transition active:scale-[0.97] shadow-sm touch-target focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-900 dark:focus-visible:ring-white"
                >
                  <span>Câu tiếp</span>
                  <kbd className="hidden sm:inline-block px-1.5 py-0.5 text-[11px] font-mono bg-slate-800 dark:bg-slate-200 text-white dark:text-slate-900 rounded">→</kbd>
                  <ChevronRight className="w-4 h-4" aria-hidden="true" />
                </button>
              </div>
            </>
          )}
        </div>

        {/* Desktop Right-Hand Sticky Question Sheet */}
        {desktopGridOpen && (
          <aside
            aria-label="Phiếu làm bài 30 câu"
            className="hidden lg:block lg:col-span-4 sticky top-24 bg-white dark:bg-[#121826] rounded-2xl border border-slate-200/80 dark:border-slate-800 p-4 shadow-sm space-y-3"
          >
            <div className="flex items-center justify-between pb-2 border-b border-slate-100 dark:border-slate-800">
              <h2 className="text-xs font-bold uppercase tracking-wider text-slate-700 dark:text-slate-300">
                Phiếu Câu Hỏi (30)
              </h2>
              <span className="text-xs font-mono tabular-nums font-bold text-blue-700 dark:text-blue-400">
                {answeredCount}/30
              </span>
            </div>

            {renderSheetContent(false)}
          </aside>
        )}
      </div>

      {/* 4. Submit Confirmation Modal */}
      <AccessibleDialog
        open={showSubmitModal}
        onClose={() => setShowSubmitModal(false)}
        ariaLabelledBy="exam-submit-modal-title"
        ariaDescribedBy="exam-submit-modal-summary"
        backdropClassName="bg-slate-950/70 backdrop-blur-sm"
        overlayClassName="flex items-center justify-center p-4"
        panelClassName="max-w-md w-full bg-white dark:bg-[#121826] p-6 rounded-2xl shadow-2xl border border-slate-200/80 dark:border-slate-800 space-y-5"
      >
        <h2 id="exam-submit-modal-title" className="text-xl font-black text-slate-900 dark:text-white">
          Xác nhận nộp bài thi?
        </h2>

        <div id="exam-submit-modal-summary" className="bg-slate-50 dark:bg-slate-800/50 p-4 rounded-2xl space-y-2 text-sm">
          <div className="flex justify-between text-slate-600 dark:text-slate-300">
            <span>Số câu đã trả lời:</span>
            <strong className="text-blue-700 dark:text-blue-400 font-mono tabular-nums">{answeredCount} / 30 câu</strong>
          </div>
          {unansweredCount > 0 && (
            <div className="flex justify-between text-rose-700 dark:text-rose-400 font-medium">
              <span>Số câu chưa trả lời:</span>
              <strong className="font-mono tabular-nums">{unansweredCount} câu</strong>
            </div>
          )}
          {flaggedCount > 0 && (
            <div className="flex justify-between text-amber-800 dark:text-amber-300 font-medium">
              <span>Số câu đang gắn cờ xem lại:</span>
              <strong className="font-mono tabular-nums">{flaggedCount} câu</strong>
            </div>
          )}
          <div className="flex justify-between text-slate-600 dark:text-slate-300">
            <span>Thời gian còn lại:</span>
            <strong className="font-mono tabular-nums">{formattedTime}</strong>
          </div>
        </div>

        {unansweredCount > 0 && (
          <p className="text-xs text-rose-700 dark:text-rose-300 bg-rose-50 dark:bg-rose-950/40 border border-rose-200/70 dark:border-rose-900/50 p-3 rounded-xl leading-relaxed">
            Chưa trả lời ({unansweredCount} câu): <strong>{unansweredPreviewText}</strong>. Các câu bỏ trống sẽ tính là sai.
          </p>
        )}

        <div className="flex items-center justify-end gap-3 pt-2">
          <button
            type="button"
            onClick={() => setShowSubmitModal(false)}
            className="min-h-[44px] px-4 py-2.5 rounded-xl text-sm font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-500"
          >
            Tiếp tục làm bài
          </button>
          <button
            type="button"
            onClick={async () => {
              setShowSubmitModal(false);
              const controller = timerControllerRef.current;
              controller?.setManualSubmitInFlight(true);
              try {
                await submitExam();
              } finally {
                controller?.setManualSubmitInFlight(false);
              }
            }}
            className="min-h-[44px] px-5 py-2.5 rounded-xl text-sm font-bold bg-blue-600 hover:bg-blue-700 text-white shadow-md shadow-blue-500/20 active:scale-95 transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
          >
            Nộp bài ngay
          </button>
        </div>
      </AccessibleDialog>
    </div>
  );
};
