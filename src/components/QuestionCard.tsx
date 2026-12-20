import React, { useState, useEffect, useRef } from 'react';
import type { Question, ExamModePolicy, UserProgressItem } from '../types/quiz';
import { Bookmark, Check, X, AlertTriangle, Maximize2, Flag } from 'lucide-react';
import { detectHorizontalSwipe } from '../utils/quizUx';

interface QuestionCardProps {
  question: Question;
  policy: ExamModePolicy;
  selectedOptionId?: number;
  onSelectOption: (optionId: number) => void;
  progress?: UserProgressItem;
  onToggleBookmark?: () => void;
  isFlagged?: boolean;
  onToggleFlag?: () => void;
  onSwipePrev?: () => void;
  onSwipeNext?: () => void;
  showIndex?: number;
  totalInList?: number;
  showImmediateAnswer?: boolean;
  lockSelectionAfterAnswer?: boolean;
}

export const QuestionCard: React.FC<QuestionCardProps> = ({
  question,
  policy,
  selectedOptionId,
  onSelectOption,
  progress,
  onToggleBookmark,
  isFlagged = false,
  onToggleFlag,
  onSwipePrev,
  onSwipeNext,
  showIndex,
  totalInList,
  showImmediateAnswer = false,
  lockSelectionAfterAnswer = false
}) => {
  const [isZoomed, setIsZoomed] = useState(false);
  const touchStartRef = useRef<{ x: number; y: number; ignore: boolean } | null>(null);

  const handleTouchStart = (e: React.TouchEvent<HTMLDivElement>) => {
    if (isZoomed || (!onSwipePrev && !onSwipeNext) || e.touches.length !== 1) return;
    const target = e.target as HTMLElement | null;
    const ignore = Boolean(target?.closest('table, pre, code, input, textarea, [data-no-swipe]'));
    touchStartRef.current = {
      x: e.touches[0].clientX,
      y: e.touches[0].clientY,
      ignore
    };
  };

  const handleTouchEnd = (e: React.TouchEvent<HTMLDivElement>) => {
    const start = touchStartRef.current;
    touchStartRef.current = null;
    if (!start || start.ignore || isZoomed || e.changedTouches.length !== 1) return;
    const dir = detectHorizontalSwipe(
      start.x,
      start.y,
      e.changedTouches[0].clientX,
      e.changedTouches[0].clientY
    );
    if (dir === 'next') onSwipeNext?.();
    else if (dir === 'prev') onSwipePrev?.();
  };

  useEffect(() => {
    if (!isZoomed) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setIsZoomed(false);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isZoomed]);

  const isAnswered = selectedOptionId !== undefined;
  const isBookmarked = progress?.isBookmarked || false;
  const isLocked = lockSelectionAfterAnswer && isAnswered;

  const correctOption = question.options.find(o => o.isCorrect);
  const imgSrc = question.image
    ? (question.image.src.startsWith('/') ? question.image.src : `/images/${question.image.src}`)
    : undefined;

  const getOptionClasses = (optId: number) => {
    const isSelected = selectedOptionId === optId;

    if (!policy.showExplanation) {
      if (isSelected) {
        return 'border-blue-600 dark:border-blue-500 bg-blue-50/90 dark:bg-blue-500/15 text-blue-950 dark:text-blue-100 ring-2 ring-blue-500/40 shadow-sm';
      }
      return 'border-slate-200/90 dark:border-slate-800/80 bg-slate-50/40 dark:bg-slate-900/50 text-slate-800 dark:text-slate-200 hover:border-slate-300 dark:hover:border-slate-700 hover:bg-slate-100/50 dark:hover:bg-slate-800/50';
    }

    if (showImmediateAnswer) {
      if (optId === correctOption?.id) {
        return 'border-emerald-500 bg-emerald-50/90 dark:bg-emerald-500/15 text-emerald-950 dark:text-emerald-100 ring-2 ring-emerald-500/40 shadow-sm';
      }
      if (isAnswered && isSelected && optId !== correctOption?.id) {
        return 'border-rose-500 bg-rose-50/90 dark:bg-rose-500/15 text-rose-950 dark:text-rose-100 ring-2 ring-rose-500/40 shadow-sm';
      }
      return 'border-slate-200/80 dark:border-slate-800/80 bg-slate-50/40 dark:bg-slate-900/40 text-slate-700 dark:text-slate-300 opacity-80 hover:opacity-100';
    }

    if (isAnswered) {
      if (optId === correctOption?.id) {
        return 'border-emerald-500 bg-emerald-50/90 dark:bg-emerald-500/15 text-emerald-950 dark:text-emerald-100 ring-2 ring-emerald-500/40 shadow-sm';
      }
      if (isSelected && optId !== correctOption?.id) {
        return 'border-rose-500 bg-rose-50/90 dark:bg-rose-500/15 text-rose-950 dark:text-rose-100 ring-2 ring-rose-500/40 shadow-sm';
      }
      return 'border-slate-200 dark:border-slate-800/60 bg-slate-50/50 dark:bg-slate-900/30 text-slate-600 dark:text-slate-400';
    }

    return 'border-slate-200/90 dark:border-slate-800/80 bg-slate-50/40 dark:bg-slate-900/50 text-slate-800 dark:text-slate-200 hover:border-slate-300 dark:hover:border-slate-700 hover:bg-slate-100/50 dark:hover:bg-slate-800/50';
  };

  return (
    <div
      onTouchStart={handleTouchStart}
      onTouchEnd={handleTouchEnd}
      className="bg-white dark:bg-[#121826] rounded-2xl p-3.5 sm:p-6 shadow-sm border border-slate-200/80 dark:border-slate-800 transition-colors"
    >
      {/* Top Header Information */}
      <div className="flex items-center justify-between gap-2 mb-3 pb-2.5 border-b border-slate-100 dark:border-slate-800/80">
        <div className="flex items-center gap-1.5 sm:gap-2 flex-wrap min-w-0">
          <span className="font-extrabold text-slate-900 dark:text-white text-sm sm:text-base tracking-tight shrink-0">
            {showIndex !== undefined ? `Câu ${showIndex}` : `Câu ${question.questionNumber}`}
            {totalInList !== undefined && (
              <span className="text-slate-600 dark:text-slate-400 font-normal text-[11px] sm:text-xs ml-0.5 font-mono tabular-nums">
                /{totalInList}
              </span>
            )}
            {showIndex !== undefined && policy.showExplanation && (
              <span className="text-slate-600 dark:text-slate-400 font-normal text-[11px] ml-1.5 font-mono tabular-nums">
                (#{question.questionNumber})
              </span>
            )}
          </span>

          {policy.showCriticalBadge && question.isCritical && (
            <span className="inline-flex items-center gap-1 text-[11px] sm:text-xs px-2 py-0.5 rounded-lg font-bold bg-rose-50 text-rose-700 dark:bg-rose-500/15 dark:text-rose-400 border border-rose-200 dark:border-rose-500/30 shrink-0">
              <AlertTriangle className="w-3 h-3 sm:w-3.5 sm:h-3.5" aria-hidden="true" />
              <span>Điểm liệt</span>
            </span>
          )}

          <span
            className="text-[11px] sm:text-xs px-2 sm:px-2.5 py-0.5 rounded-lg font-medium bg-slate-100 dark:bg-slate-800/80 text-slate-600 dark:text-slate-300 border border-slate-200/50 dark:border-slate-700/50 shrink-0 max-w-[220px] truncate"
            title={question.chapterName}
          >
            <span className="sm:hidden">Chương {question.chapterId}</span>
            <span className="hidden sm:inline">{question.chapterName}</span>
          </span>

          {progress && progress.status === 'mastered' && (
            <span className="text-[11px] px-1.5 sm:px-2 py-0.5 rounded-lg font-semibold bg-emerald-50 text-emerald-800 dark:bg-emerald-500/15 dark:text-emerald-400 border border-emerald-200 dark:border-emerald-500/30 shrink-0">
              ✓ Thành thạo
            </span>
          )}
        </div>

        {(onToggleFlag || onToggleBookmark) && (
          <div className="flex items-center gap-1.5 shrink-0">
            {onToggleFlag && (
              <button
                type="button"
                onClick={onToggleFlag}
                aria-pressed={isFlagged}
                title={isFlagged ? 'Bỏ gắn cờ xem lại (Phím F)' : 'Gắn cờ xem lại (Phím F)'}
                className={`inline-flex items-center gap-1.5 min-h-[40px] sm:min-h-[44px] px-2.5 sm:px-3 rounded-xl border text-xs font-bold transition active:scale-95 shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-500 ${
                  isFlagged
                    ? 'bg-amber-50 text-amber-800 border-amber-300 dark:bg-amber-500/15 dark:text-amber-300 dark:border-amber-500/40'
                    : 'text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800/80'
                }`}
              >
                <Flag className={`w-3.5 h-3.5 sm:w-4 sm:h-4 ${isFlagged ? 'fill-current' : ''}`} aria-hidden="true" />
                <span className="whitespace-nowrap">{isFlagged ? 'Đã gắn cờ' : 'Xem lại'}</span>
              </button>
            )}

            {onToggleBookmark && (
              <button
                type="button"
                onClick={onToggleBookmark}
                className={`p-2 min-w-[40px] min-h-[40px] sm:min-w-[44px] sm:min-h-[44px] flex items-center justify-center rounded-xl transition active:scale-90 shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-500 ${
                  isBookmarked
                    ? 'text-amber-600 bg-amber-50 dark:bg-amber-500/15 dark:text-amber-400 border border-amber-200 dark:border-amber-500/30'
                    : 'text-slate-500 dark:text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800/80'
                }`}
                title={isBookmarked ? 'Bỏ đánh dấu câu hỏi' : 'Lưu câu hỏi này để ôn sau'}
                aria-label={isBookmarked ? 'Bỏ đánh dấu câu hỏi này' : 'Đánh dấu câu hỏi này'}
                aria-pressed={isBookmarked}
              >
                <Bookmark className={`w-4 h-4 sm:w-5 sm:h-5 ${isBookmarked ? 'fill-current' : ''}`} aria-hidden="true" />
              </button>
            )}
          </div>
        )}
      </div>

      {/* Question Content */}
      <h2 className="text-sm sm:text-lg font-semibold text-slate-900 dark:text-slate-100 leading-snug sm:leading-relaxed tracking-tight mb-3 sm:mb-5">
        {question.content}
      </h2>

      {/* Image if any */}
      {imgSrc && (
        <div className="mb-4 sm:mb-6 relative group">
          <button
            type="button"
            onClick={() => setIsZoomed(true)}
            aria-label="Xem ảnh phóng to"
            className="w-full cursor-zoom-in rounded-xl sm:rounded-2xl overflow-hidden border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/60 p-2 sm:p-3 max-h-60 sm:max-h-80 flex items-center justify-center transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
          >
            <img
              src={imgSrc}
              alt={`Hình ảnh minh họa cho câu ${question.questionNumber}`}
              className="max-h-56 sm:max-h-72 w-auto object-contain transition-transform group-hover:scale-[1.02] duration-200"
              loading="lazy"
              decoding="async"
            />
            <div className="absolute bottom-2 right-2 sm:bottom-3 sm:right-3 bg-slate-950/70 text-white p-1.5 rounded-lg opacity-80 group-hover:opacity-100 transition-opacity">
              <Maximize2 className="w-3.5 h-3.5" aria-hidden="true" />
            </div>
          </button>
        </div>
      )}

      {/* Modal Lightbox for Zoomed Image */}
      {isZoomed && imgSrc && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Hình ảnh phóng to"
          className="fixed inset-0 z-50 bg-slate-950/90 backdrop-blur-sm flex items-center justify-center p-4 animate-fade-in"
          onClick={() => setIsZoomed(false)}
        >
          <div className="relative max-w-4xl max-h-[90vh] flex flex-col items-center" onClick={e => e.stopPropagation()}>
            <button
              type="button"
              aria-label="Đóng ảnh phóng to"
              onClick={() => setIsZoomed(false)}
              className="absolute -top-12 right-0 p-2 min-w-[40px] min-h-[40px] flex items-center justify-center text-white/90 hover:text-white bg-white/15 rounded-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
            >
              <X className="w-6 h-6" aria-hidden="true" />
            </button>
            <img
              src={imgSrc}
              alt={`Hình ảnh minh họa phóng to câu ${question.questionNumber}`}
              className="max-h-[85vh] w-auto object-contain rounded-xl shadow-2xl"
              decoding="async"
            />
          </div>
        </div>
      )}

      {/* Options List */}
      <div className="space-y-2 sm:space-y-3" role="radiogroup" aria-label={`Các phương án trả lời câu ${question.questionNumber}`}>
        {question.options.map((option) => {
          const isSelected = selectedOptionId === option.id;
          const isCorrect = option.id === correctOption?.id;

          return (
            <button
              type="button"
              role="radio"
              aria-checked={isSelected}
              disabled={isLocked}
              key={option.id}
              onClick={() => onSelectOption(option.id)}
              className={`w-full text-left p-3 sm:p-4 rounded-xl sm:rounded-2xl border text-xs sm:text-base flex items-start gap-2.5 sm:gap-3.5 transition-all select-none touch-target focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 ${
                isLocked ? 'cursor-default' : 'cursor-pointer active:scale-[0.99]'
              } ${getOptionClasses(option.id)}`}
            >
              <div
                aria-hidden="true"
                className={`w-6 h-6 sm:w-7 sm:h-7 rounded-lg sm:rounded-xl flex-shrink-0 flex items-center justify-center font-bold text-xs mt-0.5 transition-colors ${
                  policy.showExplanation && (isAnswered || showImmediateAnswer)
                    ? isCorrect
                      ? 'bg-emerald-600 text-white shadow-sm shadow-emerald-500/30'
                      : isSelected
                      ? 'bg-rose-600 text-white shadow-sm shadow-rose-500/30'
                      : 'bg-slate-100 dark:bg-slate-800/60 text-slate-400 dark:text-slate-500 border border-slate-200/40 dark:border-slate-800'
                    : isSelected
                    ? 'bg-blue-600 text-white shadow-sm shadow-blue-500/30'
                    : 'bg-slate-100 dark:bg-slate-800/80 text-slate-600 dark:text-slate-300 border border-slate-200/60 dark:border-slate-700/60'
                }`}
              >
                {policy.showExplanation && (isAnswered || showImmediateAnswer) ? (
                  isCorrect ? <Check className="w-3.5 h-3.5 sm:w-4 sm:h-4" /> : isSelected ? <X className="w-3.5 h-3.5 sm:w-4 sm:h-4" /> : option.id
                ) : (
                  option.id
                )}
              </div>

              <div className="flex-1 leading-snug sm:leading-relaxed pt-0.5">
                {option.text}
              </div>
            </button>
          );
        })}
      </div>

      {/* Phản hồi đáp án chuẩn xác & dẫn chiếu nguồn trang gốc (không hứa giả giải thích) */}
      {policy.showExplanation && isAnswered && !showImmediateAnswer && (
        <div className="mt-4 sm:mt-5 p-3.5 sm:p-4 rounded-2xl bg-slate-50 dark:bg-slate-900/70 border border-slate-200/80 dark:border-slate-800 text-sm animate-slide-up space-y-1.5">
          <div className="flex items-center justify-between gap-2 flex-wrap">
            {selectedOptionId === correctOption?.id ? (
              <span className="inline-flex items-center gap-1.5 text-emerald-700 dark:text-emerald-400 font-bold text-xs sm:text-sm">
                <Check className="w-4 h-4 shrink-0" aria-hidden="true" />
                <span>Chính xác! Đáp án số {correctOption?.id}</span>
              </span>
            ) : (
              <span className="inline-flex items-center gap-1.5 text-rose-700 dark:text-rose-400 font-bold text-xs sm:text-sm">
                <X className="w-4 h-4 shrink-0" aria-hidden="true" />
                <span>Chưa đúng — Đáp án đúng là phương án số {correctOption?.id}</span>
              </span>
            )}

            <span className="text-[11px] text-slate-600 dark:text-slate-400 font-mono tabular-nums">
              Chương {question.chapterId} • Trang {question.source.page} (CV 2262/CSGT-P5)
            </span>
          </div>

          {selectedOptionId !== correctOption?.id && correctOption && (
            <p className="text-slate-700 dark:text-slate-200 leading-relaxed text-xs sm:text-sm font-medium pt-0.5">
              “{correctOption.id}. {correctOption.text}”
            </p>
          )}
        </div>
      )}
    </div>
  );
};
