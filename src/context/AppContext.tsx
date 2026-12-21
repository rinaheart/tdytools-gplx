import React, { createContext, useContext, useEffect, useState, useMemo, useRef, useCallback } from 'react';
import type {
  Question,
  ExamProfile,
  UserProgressItem,
  ExamRecord,
  ActiveExamSession,
  ReadinessMetrics,
  NextBestAction,
  QuestionStatus,
  ActivityMode,
  CramSession
} from '../types/quiz';
import {
  toggleBookmark as dbToggleBookmark,
  calculateReadinessMetrics,
  resolveNextBestAction
} from '../services/learningEngine';
import {
  generateExam,
  generateFixedTrainingExam,
  getFixedExamNumber,
  saveActiveSession,
  getActiveSession,
  clearActiveSession,
  flushActiveSessionWrites
} from '../services/examEngine';
import {
  recordAttempt,
  submitExamAtomically
} from '../services/attemptService';
import {
  startCramSession,
  loadActiveCramSession,
  saveCramSession
} from '../services/cramEngine';
import {
  exportBackupData,
  importBackupData
} from '../services/backupService';
import { db } from '../db/dexie';
import { scrollToTop } from '../utils/quizUx';
import { formatStorageErrorMessage, type StorageErrorContext } from '../utils/storageError';

import rawQuestions from '../../data/questions.json';
import rawManifest from '../../data/manifest.json';
import rawChapters from '../../data/chapters.json';

export type AppView =
  | 'dashboard'
  | 'practice'
  | 'exam'
  | 'result'
  | 'review'
  | 'fixed-exams'
  | 'exam-room'
  | 'search'
  | 'settings'
  | 'cram';

export type DbInitStatus = 'loading' | 'ready' | 'error';

export interface StorageAlert {
  id: number;
  message: string;
  severity: 'error' | 'warning';
}

export interface PracticeFilter {
  chapterId?: number;
  status?: QuestionStatus | 'all';
  criticalOnly?: boolean;
  bookmarkedOnly?: boolean;
}

export interface AppContextType {
  questions: Question[];
  profile: ExamProfile;
  chapters: typeof rawChapters;
  progressMap: Map<string, UserProgressItem>;
  examHistory: ExamRecord[];
  activeSession: ActiveExamSession | null;
  cramSession: CramSession | null;
  currentView: AppView;
  darkMode: boolean;
  practiceFilter: PracticeFilter;
  selectedExamResult: ExamRecord | null;
  readiness: ReadinessMetrics;
  nextAction: NextBestAction;
  dbStatus: DbInitStatus;
  dbInitError: string | null;
  storageAlert: StorageAlert | null;

  setView: (view: AppView) => void;
  toggleDarkMode: () => void;
  setPracticeFilter: React.Dispatch<React.SetStateAction<PracticeFilter>>;
  retryInitDb: () => Promise<void>;
  dismissStorageAlert: () => void;
  answerQuestion: (
    questionId: string,
    selectedOptionId: number,
    context?: { mode?: ActivityMode; sessionId?: string; examId?: string }
  ) => Promise<void>;
  toggleBookmark: (questionId: string) => Promise<void>;
  startRandomExam: () => Promise<void>;
  startFixedExam: (examNumber: number) => Promise<void>;
  recordExamAnswer: (questionId: string, optionId: number | undefined) => void;
  toggleExamFlag: (questionId: string) => void;
  submitExam: () => Promise<void>;
  resumeExamSession: () => void;
  cancelActiveSession: () => Promise<void>;
  viewExamResult: (record: ExamRecord) => void;
  startCram: () => Promise<void>;
  exitCram: () => void;
  updateCramSession: (session: CramSession) => Promise<void>;
  resetAllProgress: () => Promise<void>;
  exportBackup: () => Promise<void>;
  importBackup: (jsonString: string) => Promise<{ success: boolean; message: string }>;
}

const AppContext = createContext<AppContextType | null>(null);

export const AppProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const questions = useMemo(() => rawQuestions as Question[], []);
  const profile = useMemo(() => rawManifest.examProfiles[0] as ExamProfile, []);
  const chapters = useMemo(() => rawChapters, []);

  const [progressMap, setProgressMap] = useState<Map<string, UserProgressItem>>(new Map());
  const [examHistory, setExamHistory] = useState<ExamRecord[]>([]);
  const [activeSession, setActiveSession] = useState<ActiveExamSession | null>(null);
  const [cramSession, setCramSession] = useState<CramSession | null>(null);
  const [currentView, setCurrentView] = useState<AppView>('dashboard');
  const [dbStatus, setDbStatus] = useState<DbInitStatus>('loading');
  const [dbInitError, setDbInitError] = useState<string | null>(null);
  const [storageAlert, setStorageAlert] = useState<StorageAlert | null>(null);
  const [darkMode, setDarkMode] = useState<boolean>(() => {
    try {
      const saved = localStorage.getItem('tdy_theme');
      if (saved) return saved === 'dark';
      return window.matchMedia('(prefers-color-scheme: dark)').matches;
    } catch {
      return false;
    }
  });
  const [practiceFilter, setPracticeFilter] = useState<PracticeFilter>({
    status: 'all'
  });
  const [selectedExamResult, setSelectedExamResult] = useState<ExamRecord | null>(null);

  const isMountedRef = useRef<boolean>(true);
  const initRequestIdRef = useRef<number>(0);
  const activeSessionRef = useRef<ActiveExamSession | null>(null);
  const lastPersistedSessionRef = useRef<ActiveExamSession | null>(null);
  const sessionWriteSeqRef = useRef<number>(0);
  const isSubmittingExamRef = useRef<boolean>(false);

  const reportStorageError = useCallback((err: unknown, context: StorageErrorContext) => {
    console.error(`[StorageError:${context}]`, err);
    if (!isMountedRef.current) return;
    setStorageAlert({
      id: Date.now(),
      message: formatStorageErrorMessage(err, context),
      severity: 'error'
    });
  }, []);

  const dismissStorageAlert = useCallback(() => {
    setStorageAlert(null);
  }, []);

  const reloadGlobalStateFromDb = useCallback(async () => {
    const [allProgress, history] = await Promise.all([
      db.progress.toArray(),
      db.examHistory.toArray()
    ]);
    if (!isMountedRef.current) return;
    const pMap = new Map<string, UserProgressItem>();
    for (const p of allProgress) {
      pMap.set(p.questionId, p);
    }
    setProgressMap(pMap);
    setExamHistory(history.sort((a, b) => new Date(b.completedAt).getTime() - new Date(a.completedAt).getTime()));
  }, []);

  const initializeDb = useCallback(async () => {
    const requestId = ++initRequestIdRef.current;
    setDbStatus('loading');
    setDbInitError(null);

    try {
      await db.open();
      const [allProgress, history, session, activeCram] = await Promise.all([
        db.progress.toArray(),
        db.examHistory.toArray(),
        getActiveSession(),
        loadActiveCramSession()
      ]);

      if (!isMountedRef.current || initRequestIdRef.current !== requestId) {
        return;
      }

      const pMap = new Map<string, UserProgressItem>();
      for (const p of allProgress) {
        pMap.set(p.questionId, p);
      }
      setProgressMap(pMap);
      setExamHistory(
        history.sort((a, b) => new Date(b.completedAt).getTime() - new Date(a.completedAt).getTime())
      );

      const resumableSession = session && !session.isSubmitted ? session : null;
      activeSessionRef.current = resumableSession;
      lastPersistedSessionRef.current = resumableSession;
      setActiveSession(resumableSession);

      setCramSession(activeCram && activeCram.status === 'active' ? activeCram : null);
      setDbStatus('ready');
    } catch (err: unknown) {
      console.error('Failed to initialize IndexedDB:', err);
      if (!isMountedRef.current || initRequestIdRef.current !== requestId) {
        return;
      }
      setDbInitError(formatStorageErrorMessage(err, 'init'));
      setDbStatus('error');
    }
  }, []);

  useEffect(() => {
    isMountedRef.current = true;
    void initializeDb();
    return () => {
      isMountedRef.current = false;
    };
  }, [initializeDb]);

  useEffect(() => {
    scrollToTop('auto');
  }, [currentView]);

  useEffect(() => {
    try {
      if (darkMode) {
        document.documentElement.classList.add('dark');
        localStorage.setItem('tdy_theme', 'dark');
      } else {
        document.documentElement.classList.remove('dark');
        localStorage.setItem('tdy_theme', 'light');
      }
    } catch {
      /* Bỏ qua lỗi ghi localStorage ở chế độ riêng tư */
    }
  }, [darkMode]);

  const toggleDarkMode = () => setDarkMode(prev => !prev);

  const readiness = useMemo(() => {
    return calculateReadinessMetrics(questions, progressMap, examHistory);
  }, [questions, progressMap, examHistory]);

  const fixedExamsCompletedCount = useMemo(() => {
    const completedNums = new Set<number>();
    for (const record of examHistory) {
      const num = getFixedExamNumber(record);
      if (num !== null) completedNums.add(num);
    }
    return completedNums.size;
  }, [examHistory]);

  const nextAction = useMemo(() => {
    return resolveNextBestAction(questions, progressMap, examHistory, fixedExamsCompletedCount);
  }, [questions, progressMap, examHistory, fixedExamsCompletedCount]);

  const handleAnswerQuestion = async (
    questionId: string,
    selectedOptionId: number,
    context?: { mode?: ActivityMode; sessionId?: string; examId?: string }
  ) => {
    if (dbStatus !== 'ready') return;
    const mode: ActivityMode = context?.mode || 'practice';
    try {
      const updated = await recordAttempt({
        questionId,
        selectedOptionId,
        mode,
        sessionId: context?.sessionId,
        examId: context?.examId
      });

      if (!isMountedRef.current) return;
      setProgressMap(prev => {
        const next = new Map(prev);
        next.set(questionId, updated);
        return next;
      });
    } catch (err: unknown) {
      reportStorageError(err, 'save-progress');
    }
  };

  const handleToggleBookmark = async (questionId: string) => {
    if (dbStatus !== 'ready') return;
    try {
      await dbToggleBookmark(questionId);
      const item = await db.progress.get(questionId);
      if (item && isMountedRef.current) {
        setProgressMap(prev => {
          const next = new Map(prev);
          next.set(questionId, item);
          return next;
        });
      }
    } catch (err: unknown) {
      reportStorageError(err, 'save-progress');
    }
  };

  const startExamSession = async (newSession: ActiveExamSession) => {
    if (dbStatus !== 'ready') {
      reportStorageError(new Error('Database is not ready'), 'init');
      return;
    }
    try {
      const saved = await saveActiveSession(newSession, { mode: 'replace' });
      if (!saved || !isMountedRef.current) return;
      activeSessionRef.current = newSession;
      lastPersistedSessionRef.current = newSession;
      setActiveSession(newSession);
      setStorageAlert(null);
      setCurrentView('exam');
    } catch (err: unknown) {
      reportStorageError(err, 'save-session');
    }
  };

  const startRandomExam = async () => {
    const qIds = generateExam(profile, questions);
    const newSession: ActiveExamSession = {
      examId: `exam_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      profileId: profile.id,
      title: `Đề thi ngẫu nhiên #${Math.floor(100 + Math.random() * 900)}`,
      questionBankVersionId: profile.questionBankVersionId,
      questionIds: qIds,
      startedAt: new Date().toISOString(),
      allocatedDurationSeconds: profile.durationMinutes * 60,
      answers: {},
      isSubmitted: false
    };
    await startExamSession(newSession);
  };

  const startFixedExam = async (examNumber: number) => {
    const qIds = generateFixedTrainingExam(examNumber, profile, questions);
    const newSession: ActiveExamSession = {
      examId: `fixed_exam_${examNumber}_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      profileId: profile.id,
      title: `Đề luyện chuẩn số ${examNumber}/18`,
      fixedExamNumber: examNumber,
      questionBankVersionId: profile.questionBankVersionId,
      questionIds: qIds,
      startedAt: new Date().toISOString(),
      allocatedDurationSeconds: profile.durationMinutes * 60,
      answers: {},
      isSubmitted: false
    };
    await startExamSession(newSession);
  };

  const persistActiveSessionUpdate = (updated: ActiveExamSession) => {
    const writeSeq = ++sessionWriteSeqRef.current;
    activeSessionRef.current = updated;
    setActiveSession(updated);

    void saveActiveSession(updated, { mode: 'update' })
      .then(saved => {
        if (!saved || !isMountedRef.current) return;
        if (activeSessionRef.current?.examId === updated.examId) {
          lastPersistedSessionRef.current = updated;
        }
      })
      .catch((err: unknown) => {
        if (!isMountedRef.current) return;
        reportStorageError(err, 'save-session');
        if (sessionWriteSeqRef.current === writeSeq) {
          const rollback = lastPersistedSessionRef.current;
          if (rollback && rollback.examId === updated.examId) {
            activeSessionRef.current = rollback;
            setActiveSession(rollback);
          }
        }
      });
  };

  const recordExamAnswer = (questionId: string, optionId: number | undefined) => {
    const current = activeSessionRef.current;
    if (dbStatus !== 'ready' || !current || current.isSubmitted || isSubmittingExamRef.current) return;
    const updated: ActiveExamSession = {
      ...current,
      answers: {
        ...current.answers,
        [questionId]: optionId
      }
    };
    persistActiveSessionUpdate(updated);
  };

  const toggleExamFlag = (questionId: string) => {
    const current = activeSessionRef.current;
    if (dbStatus !== 'ready' || !current || current.isSubmitted || isSubmittingExamRef.current) return;
    const existing = current.flaggedQuestionIds ?? [];
    const nextFlags = existing.includes(questionId)
      ? existing.filter(id => id !== questionId)
      : [...existing, questionId];
    const updated: ActiveExamSession = {
      ...current,
      flaggedQuestionIds: nextFlags
    };
    persistActiveSessionUpdate(updated);
  };

  const submitExam = async () => {
    if (dbStatus !== 'ready' || isSubmittingExamRef.current) return;
    isSubmittingExamRef.current = true;

    try {
      await flushActiveSessionWrites();
      const sessionToSubmit = activeSessionRef.current;
      if (!sessionToSubmit) return;

      const isFixed =
        sessionToSubmit.fixedExamNumber !== undefined ||
        sessionToSubmit.examId.startsWith('fixed_');
      const resultRecord = await submitExamAtomically({
        activeSession: sessionToSubmit,
        profile,
        questions,
        mode: 'exam',
        examType: isFixed ? 'fixed' : 'random'
      });

      await reloadGlobalStateFromDb();
      if (!isMountedRef.current) return;
      activeSessionRef.current = null;
      lastPersistedSessionRef.current = null;
      setActiveSession(null);
      setSelectedExamResult(resultRecord);
      setStorageAlert(null);
      setCurrentView('result');
    } catch (err: unknown) {
      reportStorageError(err, 'submit-exam');
    } finally {
      isSubmittingExamRef.current = false;
    }
  };

  const resumeExamSession = () => {
    if (dbStatus === 'ready' && activeSessionRef.current && !activeSessionRef.current.isSubmitted) {
      setCurrentView('exam');
    }
  };

  const cancelActiveSession = async () => {
    const current = activeSessionRef.current;
    if (!current || dbStatus !== 'ready') return;
    try {
      await clearActiveSession(current.examId);
      if (!isMountedRef.current) return;
      activeSessionRef.current = null;
      lastPersistedSessionRef.current = null;
      setActiveSession(null);
      setCurrentView('dashboard');
    } catch (err: unknown) {
      reportStorageError(err, 'cancel-session');
    }
  };

  const viewExamResult = (record: ExamRecord) => {
    setSelectedExamResult(record);
    setCurrentView('result');
  };

  const resetAllProgress = async () => {
    if (dbStatus !== 'ready') return;
    try {
      await db.transaction(
        'rw',
        [db.progress, db.examHistory, db.activeSession, db.cramSessions, db.attempts],
        async () => {
          await db.progress.clear();
          await db.examHistory.clear();
          await db.activeSession.clear();
          await db.cramSessions.clear();
          await db.attempts.clear();
        }
      );
      if (!isMountedRef.current) return;
      activeSessionRef.current = null;
      lastPersistedSessionRef.current = null;
      setProgressMap(new Map());
      setExamHistory([]);
      setActiveSession(null);
      setCramSession(null);
      setSelectedExamResult(null);
      setCurrentView('dashboard');
    } catch (err: unknown) {
      reportStorageError(err, 'reset');
    }
  };

  const exportBackup = async () => {
    try {
      const backupData = await exportBackupData(darkMode);
      const blob = new Blob([JSON.stringify(backupData, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `tdytools-gplx-backup-${new Date().toISOString().slice(0, 10)}.json`;
      a.click();
      URL.revokeObjectURL(url);
    } catch (err: unknown) {
      reportStorageError(err, 'backup-export');
    }
  };

  const importBackup = async (jsonString: string): Promise<{ success: boolean; message: string }> => {
    const result = await importBackupData(jsonString, questions);
    if (!result.success) {
      return { success: false, message: result.message };
    }

    if (result.darkMode !== undefined) {
      setDarkMode(result.darkMode);
    }

    await reloadGlobalStateFromDb();
    activeSessionRef.current = null;
    lastPersistedSessionRef.current = null;
    setActiveSession(null);
    const activeCram = await loadActiveCramSession();
    setCramSession(activeCram && activeCram.status === 'active' ? activeCram : null);

    return {
      success: true,
      message: result.message
    };
  };

  const startCram = async () => {
    if (dbStatus !== 'ready') {
      reportStorageError(new Error('Database is not ready'), 'init');
      return;
    }
    try {
      const newSession = startCramSession(profile, questions, progressMap, examHistory);
      await saveCramSession(newSession);
      if (!isMountedRef.current) return;
      setCramSession(newSession);
      setCurrentView('cram');
    } catch (err: unknown) {
      reportStorageError(err, 'save-session');
    }
  };

  const exitCram = () => {
    setCurrentView('dashboard');
  };

  const updateCramSession = async (updated: CramSession) => {
    setCramSession(updated.status === 'abandoned' ? null : updated);
    try {
      await reloadGlobalStateFromDb();
    } catch (err) {
      console.warn('Lỗi khi đồng bộ examHistory/progressMap:', err);
    }
  };

  return (
    <AppContext.Provider
      value={{
        questions,
        profile,
        chapters,
        progressMap,
        examHistory,
        activeSession,
        cramSession,
        currentView,
        darkMode,
        practiceFilter,
        selectedExamResult,
        readiness,
        nextAction,
        dbStatus,
        dbInitError,
        storageAlert,
        setView: setCurrentView,
        toggleDarkMode,
        setPracticeFilter,
        retryInitDb: initializeDb,
        dismissStorageAlert,
        answerQuestion: handleAnswerQuestion,
        toggleBookmark: handleToggleBookmark,
        startRandomExam,
        startFixedExam,
        recordExamAnswer,
        toggleExamFlag,
        submitExam,
        resumeExamSession,
        cancelActiveSession,
        viewExamResult,
        startCram,
        exitCram,
        updateCramSession,
        resetAllProgress,
        exportBackup,
        importBackup
      }}
    >
      {children}
    </AppContext.Provider>
  );
};

export const useApp = () => {
  const ctx = useContext(AppContext);
  if (!ctx) throw new Error('useApp must be used within an AppProvider');
  return ctx;
};
