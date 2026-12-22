import React, { useRef } from 'react';

export type ExamSheetFilter = 'all' | 'unanswered' | 'flagged';

interface ExamSheetFilterTabsProps {
  value: ExamSheetFilter;
  onChange: (next: ExamSheetFilter) => void;
  totalCount: number;
  unansweredCount: number;
  flaggedCount: number;
  ariaLabel?: string;
}

const FILTER_ORDER: readonly ExamSheetFilter[] = ['all', 'unanswered', 'flagged'];

/**
 * Bộ lọc 3 tab cho Phiếu Câu Hỏi thi thử (Tất cả / Chưa làm / Đánh dấu).
 * Thiết kế 2 dòng gọn gàng (nhãn + số đếm) giúp:
 * - Không tràn ngang, không cắt chữ ở mọi viewport (360px, 390px, 1440px và cột bên hẹp)
 * - Đạt vùng chạm tối thiểu 44px chiều cao trên mobile
 * - Hỗ trợ đầy đủ keyboard navigation (ArrowLeft / ArrowRight / Home / End) theo chuẩn WAI-ARIA tablist
 */
export const ExamSheetFilterTabs: React.FC<ExamSheetFilterTabsProps> = ({
  value,
  onChange,
  totalCount,
  unansweredCount,
  flaggedCount,
  ariaLabel = 'Lọc danh sách câu hỏi'
}) => {
  const tabRefs = useRef<Array<HTMLButtonElement | null>>([]);

  const tabs: ReadonlyArray<{ id: ExamSheetFilter; label: string; count: number }> = [
    { id: 'all', label: 'Tất cả', count: totalCount },
    { id: 'unanswered', label: 'Chưa làm', count: unansweredCount },
    { id: 'flagged', label: 'Đánh dấu', count: flaggedCount }
  ];

  const handleKeyDown = (e: React.KeyboardEvent<HTMLButtonElement>, currentIdx: number) => {
    let nextIdx: number | null = null;
    if (e.key === 'ArrowRight') {
      nextIdx = (currentIdx + 1) % FILTER_ORDER.length;
    } else if (e.key === 'ArrowLeft') {
      nextIdx = (currentIdx - 1 + FILTER_ORDER.length) % FILTER_ORDER.length;
    } else if (e.key === 'Home') {
      nextIdx = 0;
    } else if (e.key === 'End') {
      nextIdx = FILTER_ORDER.length - 1;
    }

    if (nextIdx !== null) {
      e.preventDefault();
      e.stopPropagation();
      const nextId = FILTER_ORDER[nextIdx];
      onChange(nextId);
      tabRefs.current[nextIdx]?.focus();
    }
  };

  return (
    <div
      role="tablist"
      aria-label={ariaLabel}
      className="grid grid-cols-3 gap-1 p-1 rounded-xl bg-slate-100 dark:bg-slate-800/80 w-full"
    >
      {tabs.map((tab, idx) => {
        const active = value === tab.id;
        return (
          <button
            key={tab.id}
            ref={el => {
              tabRefs.current[idx] = el;
            }}
            type="button"
            role="tab"
            aria-selected={active}
            tabIndex={active ? 0 : -1}
            onClick={() => onChange(tab.id)}
            onKeyDown={e => handleKeyDown(e, idx)}
            className={`min-h-[44px] min-w-0 px-1.5 py-1.5 rounded-lg flex flex-col items-center justify-center gap-0.5 text-center transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 ${
              active
                ? 'bg-white dark:bg-[#121826] text-blue-700 dark:text-blue-300 shadow-sm ring-1 ring-blue-500/20'
                : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            <span className="text-[11px] font-bold leading-tight whitespace-nowrap">
              {tab.label}
            </span>
            <span
              className={`text-[11px] font-mono tabular-nums font-extrabold leading-tight ${
                active
                  ? 'text-blue-700 dark:text-blue-300'
                  : 'text-slate-500 dark:text-slate-400'
              }`}
            >
              ({tab.count})
            </span>
          </button>
        );
      })}
    </div>
  );
};
