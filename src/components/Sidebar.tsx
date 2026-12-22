import React, { useState } from 'react';
import { useApp } from '../context/AppContext';
import { getQuestionsNeedingReview } from '../services/learningEngine';
import {
  Award,
  BookOpen,
  ChevronLeft,
  ChevronRight,
  Compass,
  Flame,
  History,
  Moon,
  Search,
  Settings,
  Sun
} from 'lucide-react';

interface SidebarProps {
  isFocusModeHidden?: boolean;
}

export const Sidebar: React.FC<SidebarProps> = ({ isFocusModeHidden = false }) => {
  const {
    currentView,
    setView,
    darkMode,
    toggleDarkMode,
    activeSession,
    resumeExamSession,
    questions,
    progressMap
  } = useApp();

  const reviewCount = React.useMemo(() => {
    if (!questions || !progressMap) return 0;
    return getQuestionsNeedingReview(questions, progressMap).length;
  }, [questions, progressMap]);

  const [isCollapsed, setIsCollapsed] = useState<boolean>(() => {
    try {
      return localStorage.getItem('gplx_sidebar_collapsed') === 'true';
    } catch {
      return false;
    }
  });

  const toggleSidebarCollapse = () => {
    setIsCollapsed(prev => {
      const next = !prev;
      try {
        localStorage.setItem('gplx_sidebar_collapsed', String(next));
      } catch {
        /* Bỏ qua lỗi ghi localStorage (vd chế độ riêng tư hoặc hết quota) */
      }
      return next;
    });
  };

  // Desktop: 6 tabs riêng biệt
  const desktopNavLinks = [
    { id: 'dashboard', label: 'Tổng quan', icon: Compass },
    { id: 'practice', label: 'Ôn tập', icon: BookOpen },
    { id: 'fixed-exams', label: 'Đề mẫu', icon: Award },
    { id: 'exam-room', label: 'Phòng thi', icon: Flame },
    { id: 'review', label: 'Câu sai', icon: History },
    { id: 'search', label: 'Tìm kiếm', icon: Search }
  ] as const;

  // Mobile: 5 tabs, Phòng thi dẫn tới Selector Hub
  const mobileNavLinks = [
    { id: 'dashboard', label: 'Tổng quan', icon: Compass },
    { id: 'practice', label: 'Ôn tập', icon: BookOpen },
    { id: 'exam-room', label: 'Phòng thi', icon: Flame },
    { id: 'review', label: 'Câu sai', icon: History },
    { id: 'search', label: 'Tìm kiếm', icon: Search }
  ] as const;

  return (
    <>
      {/* ─────────────────────────────────────────────────────────────
          1. DESKTOP SIDEBAR (md:flex) - Ẩn hoàn toàn khi đang ở Desktop Focus Mode phòng thi
      ───────────────────────────────────────────────────────────── */}
      {!isFocusModeHidden && (
      <aside
        aria-label="Thanh điều hướng bên trái"
        className={`hidden md:flex flex-col justify-between sticky top-0 h-screen bg-white dark:bg-[#090d16] border-r border-slate-200 dark:border-slate-800 transition-all duration-200 z-30 select-none flex-shrink-0 ${isCollapsed ? 'w-18' : 'w-56 lg:w-60'
          }`}
      >
        {/* Top Header & Brand */}
        <div>
          <div className={`p-3.5 border-b border-slate-100 dark:border-slate-800/80 flex items-center ${isCollapsed ? 'flex-col gap-2.5 justify-center' : 'justify-between'}`}>
            <button
              type="button"
              onClick={() => setView('dashboard')}
              className="flex items-center gap-2.5 text-left group focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 rounded-xl"
              aria-label={isCollapsed ? 'Về trang chủ GPLX Hạng B' : undefined}
              title="Về trang chủ GPLX Hạng B"
            >
              <div
                className="w-9 h-9 rounded-xl bg-gradient-to-tr from-blue-600 to-indigo-600 text-white flex items-center justify-center shadow-md shadow-blue-500/20 group-hover:scale-105 transition-transform flex-shrink-0"
                aria-hidden="true"
              >
                <svg viewBox="-1 0 19 19" xmlns="http://www.w3.org/2000/svg" className="w-6 h-6 fill-current" aria-hidden="true">
                  <path d="M16.417 9.583A7.917 7.917 0 1 1 8.5 1.666a7.917 7.917 0 0 1 7.917 7.917m-3.948-1.455-.758-1.955a.82.82 0 0 0-.726-.498H6.054a.82.82 0 0 0-.727.498L4.57 8.128a1.43 1.43 0 0 0-1.052 1.375v2.046a.32.32 0 0 0 .317.317h.496v1.147a.24.24 0 0 0 .238.237h.892a.24.24 0 0 0 .237-.237v-1.147h5.644v1.147a.24.24 0 0 0 .237.237h.892a.24.24 0 0 0 .238-.237v-1.147h.496a.32.32 0 0 0 .317-.317V9.503a1.43 1.43 0 0 0-1.052-1.375zm-7.445.582a.792.792 0 1 0 .792.792.79.79 0 0 0-.792-.792m5.96-2.402a.2.2 0 0 1 .137.094l.65 1.676H5.267l.65-1.676a.2.2 0 0 1 .136-.094zm1.04 2.402a.792.792 0 1 0 .792.792.79.79 0 0 0-.791-.792z" />
                </svg>
              </div>
              {!isCollapsed && (
                <div className="overflow-hidden">
                  <div className="text-sm font-bold tracking-tight text-slate-900 dark:text-white truncate">
                    GPLX Hạng B
                  </div>
                  <p className="text-[11px] text-slate-600 dark:text-slate-400 font-medium truncate">
                    600 câu CSGT • CV 2262
                  </p>
                </div>
              )}
            </button>

            {/* Nút thu gọn / mở rộng đặt ở TOP */}
            <button
              type="button"
              onClick={toggleSidebarCollapse}
              title={isCollapsed ? 'Mở rộng thanh bên' : 'Thu gọn thanh bên'}
              aria-label={isCollapsed ? 'Mở rộng thanh bên' : 'Thu gọn thanh bên'}
              aria-expanded={!isCollapsed}
              className="p-2 min-w-[36px] min-h-[36px] flex items-center justify-center rounded-xl text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
            >
              {isCollapsed ? (
                <ChevronRight className="w-4 h-4" aria-hidden="true" />
              ) : (
                <ChevronLeft className="w-4 h-4" aria-hidden="true" />
              )}
            </button>
          </div>

          {/* Nav Links List */}
          <nav aria-label="Menu chức năng" className="p-2 space-y-1 mt-2">
            {desktopNavLinks.map(({ id, label, icon: Icon }) => {
              const isActive = currentView === id;
              return (
                <button
                  key={id}
                  type="button"
                  onClick={() => setView(id)}
                  aria-current={isActive ? 'page' : undefined}
                  title={isCollapsed ? label : undefined}
                  className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-xl text-xs font-semibold transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 ${isCollapsed ? 'justify-center' : 'justify-start'
                    } ${isActive
                      ? 'bg-blue-50 dark:bg-blue-500/15 text-blue-600 dark:text-blue-400 font-bold border border-blue-200/50 dark:border-blue-500/30 shadow-sm'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100/70 dark:hover:bg-slate-800/60'
                    }`}
                >
                  <Icon className={`w-4 h-4 flex-shrink-0 ${isActive ? 'text-blue-600 dark:text-blue-400' : ''}`} aria-hidden="true" />
                  {!isCollapsed && <span className="truncate flex-1 text-left">{label}</span>}
                  {!isCollapsed && id === 'review' && reviewCount > 0 && (
                    <span className="bg-rose-500/15 text-rose-700 dark:text-rose-400 font-mono text-[11px] font-bold px-1.5 py-0.5 rounded-md">
                      {reviewCount}
                    </span>
                  )}
                </button>
              );
            })}
          </nav>
        </div>

        {/* Bottom Actions: Active session indicator, Dark Mode, Settings, Collapse toggle */}
        <div className="p-2 border-t border-slate-100 dark:border-slate-800/80 space-y-1">
          {/* Active Exam Session Mini Badge */}
          {activeSession && currentView !== 'exam' && (
            <button
              type="button"
              onClick={resumeExamSession}
              title={`Đang thi dở: ${activeSession.title}`}
              className={`w-full mb-2 bg-amber-500/15 border border-amber-500/30 text-amber-800 dark:text-amber-300 rounded-xl p-2 flex items-center gap-2 hover:bg-amber-500/25 transition text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 ${isCollapsed ? 'justify-center' : ''
                }`}
            >
              <span className="relative flex h-2.5 w-2.5 flex-shrink-0" aria-hidden="true">
                <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-amber-500 opacity-75"></span>
                <span className="relative inline-flex rounded-full h-2.5 w-2.5 bg-amber-600"></span>
              </span>
              {!isCollapsed && (
                <div className="overflow-hidden">
                  <div className="text-[11px] font-bold truncate">Tiếp tục bài thi</div>
                  <div className="text-[11px] text-amber-800 dark:text-amber-300 truncate">{activeSession.title}</div>
                </div>
              )}
            </button>
          )}

          {/* Dark Mode Toggle */}
          <button
            type="button"
            onClick={toggleDarkMode}
            title={darkMode ? 'Chuyển sang giao diện Sáng' : 'Chuyển sang giao diện Tối'}
            className={`w-full flex items-center gap-3 px-3 py-2 rounded-xl text-xs font-semibold text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 ${isCollapsed ? 'justify-center' : 'justify-start'
              }`}
          >
            {darkMode ? (
              <Sun className="w-4 h-4 text-amber-400 flex-shrink-0" aria-hidden="true" />
            ) : (
              <Moon className="w-4 h-4 text-slate-600 flex-shrink-0" aria-hidden="true" />
            )}
            {!isCollapsed && <span>{darkMode ? 'Giao diện Sáng' : 'Giao diện Tối'}</span>}
          </button>

          {/* Settings Button */}
          <button
            type="button"
            onClick={() => setView('settings')}
            title="Cài đặt & Sao lưu"
            aria-current={currentView === 'settings' ? 'page' : undefined}
            className={`w-full flex items-center gap-3 px-3 py-2 rounded-xl text-xs font-semibold transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 ${isCollapsed ? 'justify-center' : 'justify-start'
              } ${currentView === 'settings'
                ? 'bg-blue-50 dark:bg-blue-500/15 text-blue-600 dark:text-blue-400 font-bold'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800'
              }`}
          >
            <Settings className="w-4 h-4 flex-shrink-0" aria-hidden="true" />
            {!isCollapsed && <span>Cài đặt & Sao lưu</span>}
          </button>
        </div>
      </aside>
      )}

      {/* ─────────────────────────────────────────────────────────────
          2. MOBILE TOP SLIM BAR (md:hidden) - Gọn gàng, đạt chuẩn vùng chạm 44x44px
      ───────────────────────────────────────────────────────────── */}
      <header className="md:hidden bg-white dark:bg-[#090d16] border-b border-slate-200 dark:border-slate-800 px-3 h-14 flex items-center justify-between flex-shrink-0">
        <button
          type="button"
          onClick={() => setView('dashboard')}
          className="flex items-center gap-2 min-h-[44px] pr-1 font-bold text-xs text-slate-900 dark:text-white rounded-xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
        >
          <div aria-hidden="true" className="w-7 h-7 rounded-lg bg-blue-600 text-white flex items-center justify-center shadow-sm">
            <svg viewBox="-1 0 19 19" xmlns="http://www.w3.org/2000/svg" className="w-5 h-5 fill-current" aria-hidden="true">
              <path d="M16.417 9.583A7.917 7.917 0 1 1 8.5 1.666a7.917 7.917 0 0 1 7.917 7.917m-3.948-1.455-.758-1.955a.82.82 0 0 0-.726-.498H6.054a.82.82 0 0 0-.727.498L4.57 8.128a1.43 1.43 0 0 0-1.052 1.375v2.046a.32.32 0 0 0 .317.317h.496v1.147a.24.24 0 0 0 .238.237h.892a.24.24 0 0 0 .237-.237v-1.147h5.644v1.147a.24.24 0 0 0 .237.237h.892a.24.24 0 0 0 .238-.237v-1.147h.496a.32.32 0 0 0 .317-.317V9.503a1.43 1.43 0 0 0-1.052-1.375zm-7.445.582a.792.792 0 1 0 .792.792.79.79 0 0 0-.792-.792m5.96-2.402a.2.2 0 0 1 .137.094l.65 1.676H5.267l.65-1.676a.2.2 0 0 1 .136-.094zm1.04 2.402a.792.792 0 1 0 .792.792.79.79 0 0 0-.791-.792z" />
            </svg>
          </div>
          <span>GPLX Hạng B</span>
          <span className="text-[11px] px-1.5 py-0.5 rounded bg-blue-50 dark:bg-blue-500/20 text-blue-700 dark:text-blue-300 font-mono font-bold">
            CV 2262
          </span>
        </button>

        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={toggleDarkMode}
            className="p-2.5 min-w-[44px] min-h-[44px] flex items-center justify-center rounded-xl text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
            aria-label={darkMode ? 'Chuyển sang giao diện Sáng' : 'Chuyển sang giao diện Tối'}
          >
            {darkMode ? <Sun className="w-4 h-4 text-amber-400" aria-hidden="true" /> : <Moon className="w-4 h-4 text-slate-600" aria-hidden="true" />}
          </button>
          <button
            type="button"
            onClick={() => setView('settings')}
            className={`p-2.5 min-w-[44px] min-h-[44px] flex items-center justify-center rounded-xl hover:bg-slate-100 dark:hover:bg-slate-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 ${currentView === 'settings' ? 'text-blue-600 dark:text-blue-400' : 'text-slate-600 dark:text-slate-300'}`}
            aria-label="Cài đặt"
          >
            <Settings className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>
      </header>

      {/* ─────────────────────────────────────────────────────────────
          3. MOBILE BOTTOM NAVIGATION (Floating Island Dock - Thumb-Zone)
          Ẩn khi đang làm bài thi để tối đa không gian tập trung (Focus Mode)
      ───────────────────────────────────────────────────────────── */}
      {currentView !== 'exam' && (
      <nav
        aria-label="Điều hướng di động"
        className="md:hidden fixed bottom-2.5 inset-x-2.5 sm:inset-x-4 max-w-lg mx-auto z-40 bg-white/95 dark:bg-[#0c1220]/95 backdrop-blur-xl border border-slate-200/90 dark:border-white/10 rounded-2xl p-1 shadow-[0_12px_32px_-8px_rgba(0,0,0,0.18)] dark:shadow-[0_12px_36px_-8px_rgba(0,0,0,0.7)] flex items-center justify-between gap-1 transition-all duration-300 before:absolute before:inset-x-6 before:top-0 before:h-[1px] before:bg-gradient-to-r before:from-transparent before:via-white/60 dark:before:via-white/15 before:to-transparent pointer-events-auto"
      >
        {mobileNavLinks.map(({ id, label, icon: Icon }) => {
          const isActive = id === 'exam-room'
            ? (currentView === 'exam-room' || currentView === 'fixed-exams')
            : (currentView === id);
          const isReview = id === 'review';
          const isExam = id === 'exam-room';
          const hasReviewItems = isReview && reviewCount > 0;
          const hasActiveExam = isExam && !!activeSession;

          return (
            <button
              key={id}
              type="button"
              onClick={() => setView(id)}
              aria-current={isActive ? 'page' : undefined}
              className={`flex-1 flex flex-col items-center justify-center min-h-[46px] py-1 px-1 rounded-xl transition-all duration-200 relative group active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 ${isActive
                  ? 'bg-blue-600 text-white shadow-md shadow-blue-600/35 font-bold scale-[1.02]'
                  : 'text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100 hover:bg-slate-100/60 dark:hover:bg-slate-800/50'
                }`}
            >
              {/* Icon Container with Badge */}
              <div className="relative flex items-center justify-center">
                <Icon
                  className={`w-5 h-5 mb-0.5 transition-transform duration-200 ${isActive ? 'scale-105 stroke-[2.2]' : 'stroke-[1.8] group-hover:scale-105'
                    }`}
                  aria-hidden="true"
                />

                {/* Review Queue Badge */}
                {hasReviewItems && (
                  <span
                    className={`absolute -top-1 -right-2.5 min-w-[16px] h-[16px] px-1 rounded-full text-[11px] font-mono font-extrabold flex items-center justify-center leading-none shadow-sm ${isActive
                        ? 'bg-white text-rose-700'
                        : 'bg-rose-700 text-white'
                      }`}
                    title={`${reviewCount} câu cần ôn lại`}
                  >
                    {reviewCount > 99 ? '99+' : reviewCount}
                  </span>
                )}

                {/* Active Exam Pulse Dot */}
                {hasActiveExam && (
                  <span className="absolute -top-0.5 -right-1.5 flex h-2 w-2" title="Đang có bài thi dở">
                    <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-amber-400 opacity-75"></span>
                    <span className="relative inline-flex rounded-full h-2 w-2 bg-amber-500"></span>
                  </span>
                )}
              </div>

              {/* Label */}
              <span
                className={`text-[11px] tracking-tight leading-none ${isActive ? 'text-white font-bold' : 'font-medium'
                  }`}
              >
                {label}
              </span>
            </button>
          );
        })}
      </nav>
      )}
    </>
  );
};
