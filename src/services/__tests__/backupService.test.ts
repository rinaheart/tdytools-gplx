import 'fake-indexeddb/auto';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { db } from '../../db/dexie';
import type {
  ActiveExamSession,
  AttemptRecord,
  BackupData,
  CramSession,
  ExamRecord,
  Question,
  UserProgressItem
} from '../../types/quiz';
import {
  MAX_BACKUP_FILE_BYTES,
  exportBackupData,
  importBackupData,
  validateAndSanitizeBackup,
  validateBackupFile
} from '../backupService';
import rawQuestions from '../../../data/questions.json';

const QUESTIONS = rawQuestions as Question[];
const Q1 = QUESTIONS[0];
const Q2 = QUESTIONS[1];
const Q_CRIT = QUESTIONS.find(q => q.isCritical)!;
const Q1_VALID_OPT = Q1.options[0].id;
const Q2_VALID_OPT = Q2.options[0].id;

function makeValidExamRecord(overrides: Partial<ExamRecord> = {}): ExamRecord {
  return {
    id: 'exam-backup-1',
    profileId: 'B_2025_TRANSITION',
    title: 'Đề luyện chuẩn số 1/18',
    fixedExamNumber: 1,
    mode: 'exam',
    examType: 'fixed',
    questionBankVersionId: 'csgt-600-2025',
    profileSnapshot: {
      questionCount: 30,
      durationMinutes: 20,
      passingScore: 27,
      criticalQuestionCount: 1,
      criticalMistakeFails: true,
      blueprint: [
        { id: 'slot-rules', pool: { type: 'category', category: 'rules' }, questionCount: 8 },
        { id: 'slot-crit', pool: { type: 'critical', criticalSetId: 'crit-60' }, questionCount: 1 }
      ]
    },
    questionIds: [Q1.id, Q_CRIT.id],
    generatedAt: '2026-12-21T08:00:00.000Z',
    startedAt: '2026-12-21T08:00:00.000Z',
    completedAt: '2026-12-21T08:10:00.000Z',
    allocatedDurationSeconds: 1200,
    actualDurationSeconds: 600,
    score: 1,
    totalQuestions: 2,
    correctCount: 1,
    incorrectCount: 0,
    unansweredCount: 1,
    passed: false,
    hasCriticalMistake: true,
    criticalQuestionId: Q_CRIT.id,
    answers: {
      [Q1.id]: { selectedOptionId: Q1_VALID_OPT, isCorrect: true, isCritical: Q1.isCritical },
      [Q_CRIT.id]: { isCorrect: false, isCritical: true }
    },
    ...overrides
  };
}

function makeValidAttempt(overrides: Partial<AttemptRecord> = {}): AttemptRecord {
  return {
    id: 'att-backup-1',
    questionId: Q1.id,
    selectedOptionId: Q1_VALID_OPT,
    isCorrect: true,
    mode: 'practice',
    sessionId: 'sess-1',
    examId: 'exam-backup-1',
    timestamp: '2026-12-21T08:05:00.000Z',
    timeSpentMs: 1200,
    ...overrides
  };
}

function makeValidCramSession(overrides: Partial<CramSession> = {}): CramSession {
  return {
    id: 'cram-backup-1',
    mode: 'cram-120',
    profileId: 'B_2025_TRANSITION',
    status: 'active',
    currentStage: 'exam-1',
    stageCursor: 2,
    startedAt: '2026-12-21T08:00:00.000Z',
    deadlineAt: '2026-12-21T10:00:00.000Z',
    completedAt: '2026-12-21T09:50:00.000Z',
    baseline: {
      criticalMastered: 10,
      masteredCount: 100,
      reviewCount: 5,
      readinessLevel: 'good',
      readinessScore: 72
    },
    isPaused: true,
    pausedAt: '2026-12-21T08:15:00.000Z',
    totalPausedSeconds: 120,
    sessionSeed: 42,
    exam1Seed: 43,
    exam2Seed: 44,
    budget: {
      criticalTriage: 900,
      criticalRepair: 1200,
      analysis: 600,
      weaknessSprint: 1500,
      finalCheck: 600,
      exam1: 1200,
      exam2: 1200,
      total: 7200
    },
    stageStartedAt: '2026-12-21T08:10:00.000Z',
    triageAnsweredIds: [Q_CRIT.id],
    triageMistakeIds: [Q_CRIT.id],
    criticalRepairRemainingIds: [Q_CRIT.id],
    exam1Id: 'exam-backup-1',
    exam1MistakeIds: [Q_CRIT.id],
    exam2Id: 'exam-backup-2',
    exam2MistakeIds: [],
    weakQuestionIds: [Q1.id],
    finalCheckRemainingIds: [],
    activeCramExam: {
      examNumber: 1,
      startedAt: '2026-12-21T08:10:00.000Z',
      pausedAt: '2026-12-21T08:15:00.000Z',
      totalPausedSeconds: 60,
      answers: {
        [Q1.id]: Q1_VALID_OPT,
        [Q2.id]: undefined
      },
      flaggedQuestionIds: [Q1.id],
      currentIndex: 1
    },
    readiness: {
      level: 'good',
      exam1Score: 26,
      exam2Score: 28,
      criticalFinalErrors: 0,
      criticalRepairRemaining: 0,
      summaryText: 'Đạt chuẩn',
      nextActionRecommendation: 'Ôn thêm'
    },
    ...overrides
  };
}

function makeValidBackupV2(overrides: Partial<BackupData> = {}): BackupData {
  const prog1: UserProgressItem = {
    questionId: Q1.id,
    attempts: 2,
    correctCount: 2,
    incorrectCount: 0,
    consecutiveCorrect: 2,
    consecutiveIncorrect: 0,
    status: 'mastered',
    isBookmarked: true,
    firstAttemptAt: '2026-12-21T08:00:00.000Z',
    lastAttemptAt: '2026-12-21T08:05:00.000Z',
    lastCorrectAt: '2026-12-21T08:05:00.000Z'
  };
  const progBlank: UserProgressItem = {
    questionId: Q_CRIT.id,
    attempts: 0,
    correctCount: 0,
    incorrectCount: 0,
    consecutiveCorrect: 0,
    consecutiveIncorrect: 0,
    status: 'review',
    isBookmarked: false,
    unansweredCount: 2,
    lastUnansweredAt: '2026-12-21T08:10:00.000Z'
  };

  return {
    schemaVersion: 2,
    appVersion: '1.3.0',
    exportedAt: '2026-12-21T09:00:00.000Z',
    progress: {
      [Q1.id]: prog1,
      [Q_CRIT.id]: progBlank
    },
    examHistory: [makeValidExamRecord()],
    attempts: [makeValidAttempt()],
    cramSessions: [makeValidCramSession()],
    bookmarks: [Q1.id, Q2.id],
    settings: { darkMode: true },
    ...overrides
  };
}

async function seedExistingDb() {
  const existingProgress: UserProgressItem = {
    questionId: Q2.id,
    attempts: 1,
    correctCount: 1,
    incorrectCount: 0,
    consecutiveCorrect: 1,
    consecutiveIncorrect: 0,
    status: 'learning',
    isBookmarked: false
  };
  const existingExam = makeValidExamRecord({ id: 'existing-exam-keep' });
  const existingAttempt = makeValidAttempt({ id: 'existing-att-keep', questionId: Q2.id, selectedOptionId: Q2_VALID_OPT });
  const existingCram = makeValidCramSession({ id: 'existing-cram-keep' });
  const existingActive: ActiveExamSession = {
    examId: 'active-keep',
    profileId: 'B_2025_TRANSITION',
    title: 'Đề đang làm',
    questionBankVersionId: 'csgt-600-2025',
    questionIds: [Q1.id, Q2.id],
    startedAt: '2026-12-21T08:00:00.000Z',
    allocatedDurationSeconds: 1200,
    answers: { [Q1.id]: Q1_VALID_OPT },
    isSubmitted: false
  };

  await db.progress.put(existingProgress);
  await db.examHistory.put(existingExam);
  await db.attempts.put(existingAttempt);
  await db.cramSessions.put(existingCram);
  await db.activeSession.put(existingActive);
}

beforeEach(async () => {
  await Promise.all([
    db.progress.clear(),
    db.examHistory.clear(),
    db.attempts.clear(),
    db.cramSessions.clear(),
    db.activeSession.clear()
  ]);
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('validateBackupFile() — pre-read file size guard (AUD-08)', () => {
  it('chấp nhận file hợp lệ (1 byte..5 MiB) và từ chối file 0 byte, >5 MiB hoặc size lỗi', () => {
    expect(validateBackupFile({ size: 1, name: 'small.json' })).toEqual({ valid: true });
    expect(validateBackupFile({ size: MAX_BACKUP_FILE_BYTES, name: 'exact.json' })).toEqual({
      valid: true
    });

    const zero = validateBackupFile({ size: 0, name: 'empty.json' });
    expect(zero.valid).toBe(false);

    const tooLarge = validateBackupFile({ size: MAX_BACKUP_FILE_BYTES + 1, name: 'huge.json' });
    expect(tooLarge.valid).toBe(false);
    if (!tooLarge.valid) expect(tooLarge.message).toContain('5 MB');

    expect(validateBackupFile({ size: -10 }).valid).toBe(false);
    expect(validateBackupFile({ size: Number.NaN }).valid).toBe(false);
  });
});

describe('validateAndSanitizeBackup() — strict validation & sanitization (AUD-08)', () => {
  it('chấp nhận backup v2 đầy đủ, làm sạch extra fields và giữ nguyên metadata AUD-04 + bookmark-only', () => {
    const raw = makeValidBackupV2() as unknown as Record<string, unknown>;
    raw.unexpectedRootField = 'strip-me';
    (raw.progress as Record<string, Record<string, unknown>>)[Q1.id].extraProp = 'malicious';

    const res = validateAndSanitizeBackup(JSON.stringify(raw), QUESTIONS);
    expect(res.valid).toBe(true);
    if (!res.valid) return;

    expect(res.data.schemaVersion).toBe(2);
    expect(res.data.darkMode).toBe(true);
    // Q1, Q_CRIT, và Q2 (tạo sạch từ bookmarks)
    expect(res.data.progress).toHaveLength(3);
    const q1Item = res.data.progress.find(p => p.questionId === Q1.id)!;
    expect('extraProp' in q1Item).toBe(false);
    const blankItem = res.data.progress.find(p => p.questionId === Q_CRIT.id)!;
    expect(blankItem.unansweredCount).toBe(2);
    expect(blankItem.lastUnansweredAt).toBe('2026-12-21T08:10:00.000Z');
    const bookmarkOnly = res.data.progress.find(p => p.questionId === Q2.id)!;
    expect(bookmarkOnly.isBookmarked).toBe(true);
    expect(bookmarkOnly.status).toBe('unseen');
  });

  it('tương thích ngược hoàn toàn với backup schemaVersion 1 không có attempts/cramSessions/AUD-04/settings', () => {
    const v1 = {
      schemaVersion: 1,
      appVersion: '1.0.0',
      exportedAt: '2026-01-01T00:00:00.000Z',
      progress: {
        [Q1.id]: {
          questionId: Q1.id,
          attempts: 1,
          correctCount: 1,
          incorrectCount: 0,
          consecutiveCorrect: 1,
          consecutiveIncorrect: 0,
          status: 'learning',
          isBookmarked: false
        }
      },
      examHistory: [
        makeValidExamRecord({
          fixedExamNumber: undefined,
          mode: undefined,
          examType: undefined,
          criticalQuestionId: undefined,
          profileSnapshot: {
            questionCount: 30,
            durationMinutes: 20,
            passingScore: 27,
            blueprint: []
          }
        })
      ]
    };

    const res = validateAndSanitizeBackup(JSON.stringify(v1), QUESTIONS);
    expect(res.valid).toBe(true);
    if (!res.valid) return;
    expect(res.data.schemaVersion).toBe(1);
    expect(res.data.attempts).toEqual([]);
    expect(res.data.cramSessions).toEqual([]);
    expect(res.data.darkMode).toBeUndefined();
  });

  it('từ chối chuỗi rỗng, vượt quá 5 MiB theo byte UTF-8, cú pháp JSON lỗi và kiểu root sai', () => {
    expect(validateAndSanitizeBackup('', QUESTIONS).valid).toBe(false);
    expect(validateAndSanitizeBackup('   ', QUESTIONS).valid).toBe(false);
    expect(validateAndSanitizeBackup('{bad json', QUESTIONS).valid).toBe(false);
    expect(validateAndSanitizeBackup('null', QUESTIONS).valid).toBe(false);
    expect(validateAndSanitizeBackup('[]', QUESTIONS).valid).toBe(false);
    expect(validateAndSanitizeBackup('"hello"', QUESTIONS).valid).toBe(false);

    // Ký tự UTF-8 2 byte: length = 2_700_000 (< 5 MiB), nhưng byteLength = 5_400_000 (> 5 MiB)
    const multiByteOver5MiB = 'á'.repeat(2_700_000);
    expect(multiByteOver5MiB.length).toBeLessThan(MAX_BACKUP_FILE_BYTES);
    const overRes = validateAndSanitizeBackup(multiByteOver5MiB, QUESTIONS);
    expect(overRes.valid).toBe(false);
  });

  it('chặn prototype pollution (__proto__, constructor, prototype) ở mọi cấp lồng nhau', () => {
    const base = makeValidBackupV2();
    const withRootProto = `{"__proto__":{"polluted":true},${JSON.stringify(base).slice(1)}`;
    const res1 = validateAndSanitizeBackup(withRootProto, QUESTIONS);
    expect(res1.valid).toBe(false);
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();

    const withNestedConstructor = JSON.stringify({
      ...base,
      settings: { darkMode: false, constructor: { prototype: { x: 1 } } }
    });
    expect(validateAndSanitizeBackup(withNestedConstructor, QUESTIONS).valid).toBe(false);

    const withNestedPrototype = JSON.stringify({
      ...base,
      progress: {
        [Q1.id]: { ...base.progress[Q1.id], prototype: { bad: true } }
      }
    });
    expect(validateAndSanitizeBackup(withNestedPrototype, QUESTIONS).valid).toBe(false);
  });

  it('từ chối schemaVersion/appVersion/exportedAt/settings/bookmarks không hợp lệ', () => {
    const base = makeValidBackupV2();
    const invalidPayloads: unknown[] = [
      { ...base, schemaVersion: 3 },
      { ...base, schemaVersion: '2' },
      { ...base, appVersion: '' },
      { ...base, exportedAt: 'not-a-date' },
      { ...base, progress: [] },
      { ...base, examHistory: {} },
      { ...base, bookmarks: 'not-array' },
      { ...base, bookmarks: ['q-9999'] },
      { ...base, attempts: 'not-array' },
      { ...base, cramSessions: {} },
      { ...base, settings: [] },
      { ...base, settings: { darkMode: 'yes' } }
    ];

    for (const payload of invalidPayloads) {
      const res = validateAndSanitizeBackup(JSON.stringify(payload), QUESTIONS);
      expect(res.valid).toBe(false);
    }
  });

  it('từ chối mọi trường không hợp lệ trong progress (key mismatch, questionId lạ, số âm/float, enum/timestamp lỗi)', () => {
    const base = makeValidBackupV2();
    const validItem = base.progress[Q1.id];

    const badProgressVariants: Record<string, unknown>[] = [
      { [Q1.id]: null },
      { [Q1.id]: { ...validItem, questionId: Q2.id } },
      { 'q-not-real': { ...validItem, questionId: 'q-not-real' } },
      { [Q1.id]: { ...validItem, attempts: -1 } },
      { [Q1.id]: { ...validItem, correctCount: 1.5 } },
      { [Q1.id]: { ...validItem, incorrectCount: '0' } },
      { [Q1.id]: { ...validItem, consecutiveCorrect: -2 } },
      { [Q1.id]: { ...validItem, consecutiveIncorrect: -1 } },
      { [Q1.id]: { ...validItem, status: 'hacked' } },
      { [Q1.id]: { ...validItem, isBookmarked: 1 } },
      { [Q1.id]: { ...validItem, firstAttemptAt: 'invalid' } },
      { [Q1.id]: { ...validItem, lastAttemptAt: 'invalid' } },
      { [Q1.id]: { ...validItem, lastCorrectAt: 'invalid' } },
      { [Q1.id]: { ...validItem, unansweredCount: -1 } },
      { [Q1.id]: { ...validItem, lastUnansweredAt: 'invalid' } }
    ];

    for (const badProgress of badProgressVariants) {
      const res = validateAndSanitizeBackup(
        JSON.stringify({ ...base, progress: badProgress }),
        QUESTIONS
      );
      expect(res.valid).toBe(false);
    }
  });

  it('từ chối mọi trường không hợp lệ trong examHistory (trùng id, optionId sai, profileSnapshot/blueprint sai, counters sai)', () => {
    const base = makeValidBackupV2();
    const validExam = makeValidExamRecord();

    const badExams: unknown[] = [
      null,
      { ...validExam, id: '' },
      { ...validExam, profileId: '' },
      { ...validExam, title: '' },
      { ...validExam, questionBankVersionId: '' },
      { ...validExam, fixedExamNumber: 19 },
      { ...validExam, mode: 'invalid' },
      { ...validExam, examType: 'invalid' },
      { ...validExam, profileSnapshot: null },
      { ...validExam, profileSnapshot: { ...validExam.profileSnapshot, questionCount: 0 } },
      { ...validExam, profileSnapshot: { ...validExam.profileSnapshot, durationMinutes: 0 } },
      { ...validExam, profileSnapshot: { ...validExam.profileSnapshot, passingScore: 31 } },
      { ...validExam, profileSnapshot: { ...validExam.profileSnapshot, criticalQuestionCount: -1 } },
      { ...validExam, profileSnapshot: { ...validExam.profileSnapshot, criticalMistakeFails: 'yes' } },
      { ...validExam, profileSnapshot: { ...validExam.profileSnapshot, blueprint: 'bad' } },
      { ...validExam, profileSnapshot: { ...validExam.profileSnapshot, blueprint: [null] } },
      { ...validExam, profileSnapshot: { ...validExam.profileSnapshot, blueprint: [{ id: '', questionCount: 1, pool: { type: 'category', category: 'rules' } }] } },
      { ...validExam, profileSnapshot: { ...validExam.profileSnapshot, blueprint: [{ id: 's1', questionCount: -1, pool: { type: 'category', category: 'rules' } }] } },
      { ...validExam, profileSnapshot: { ...validExam.profileSnapshot, blueprint: [{ id: 's1', questionCount: 1, pool: null }] } },
      { ...validExam, profileSnapshot: { ...validExam.profileSnapshot, blueprint: [{ id: 's1', questionCount: 1, pool: { type: 'category', category: 'bad-cat' } }] } },
      { ...validExam, profileSnapshot: { ...validExam.profileSnapshot, blueprint: [{ id: 's1', questionCount: 1, pool: { type: 'critical', criticalSetId: '' } }] } },
      { ...validExam, profileSnapshot: { ...validExam.profileSnapshot, blueprint: [{ id: 's1', questionCount: 1, pool: { type: 'other' } }] } },
      { ...validExam, questionIds: [] },
      { ...validExam, questionIds: [Q1.id, Q1.id] },
      { ...validExam, questionIds: ['q-9999'] },
      { ...validExam, generatedAt: 'bad' },
      { ...validExam, startedAt: 'bad' },
      { ...validExam, completedAt: 'bad' },
      { ...validExam, allocatedDurationSeconds: -1 },
      { ...validExam, actualDurationSeconds: -1 },
      { ...validExam, totalQuestions: 0 },
      { ...validExam, score: 99 },
      { ...validExam, correctCount: 99 },
      { ...validExam, incorrectCount: 99 },
      { ...validExam, unansweredCount: 99 },
      { ...validExam, passed: 'true' },
      { ...validExam, hasCriticalMistake: 0 },
      { ...validExam, criticalQuestionId: 'q-9999' },
      { ...validExam, answers: [] },
      { ...validExam, answers: { 'q-9999': { isCorrect: false, isCritical: false } } },
      { ...validExam, answers: { [Q1.id]: null } },
      { ...validExam, answers: { [Q1.id]: { isCorrect: 'true', isCritical: false } } },
      { ...validExam, answers: { [Q1.id]: { isCorrect: true, isCritical: 'false' } } },
      { ...validExam, answers: { [Q1.id]: { selectedOptionId: 999, isCorrect: false, isCritical: false } } }
    ];

    for (const badExam of badExams) {
      const res = validateAndSanitizeBackup(
        JSON.stringify({ ...base, examHistory: [badExam] }),
        QUESTIONS
      );
      expect(res.valid).toBe(false);
    }

    // Trùng id trong examHistory
    const dupRes = validateAndSanitizeBackup(
      JSON.stringify({ ...base, examHistory: [validExam, validExam] }),
      QUESTIONS
    );
    expect(dupRes.valid).toBe(false);
  });

  it('từ chối mọi trường không hợp lệ trong attempts (trùng id, optionId sai, mode/timestamp lỗi)', () => {
    const base = makeValidBackupV2();
    const validAtt = makeValidAttempt();

    const badAttempts: unknown[] = [
      null,
      { ...validAtt, id: '' },
      { ...validAtt, questionId: 'q-9999' },
      { ...validAtt, selectedOptionId: 999 },
      { ...validAtt, isCorrect: 'yes' },
      { ...validAtt, mode: 'unknown-mode' },
      { ...validAtt, timestamp: 'bad-date' },
      { ...validAtt, sessionId: '' },
      { ...validAtt, examId: '' },
      { ...validAtt, timeSpentMs: -5 }
    ];

    for (const badAtt of badAttempts) {
      const res = validateAndSanitizeBackup(
        JSON.stringify({ ...base, attempts: [badAtt] }),
        QUESTIONS
      );
      expect(res.valid).toBe(false);
    }

    const dupRes = validateAndSanitizeBackup(
      JSON.stringify({ ...base, attempts: [validAtt, validAtt] }),
      QUESTIONS
    );
    expect(dupRes.valid).toBe(false);
  });

  it('từ chối mọi trường không hợp lệ trong cramSessions (budget invariant, activeCramExam, baseline, readiness, duplicate id)', () => {
    const base = makeValidBackupV2();
    const validCram = makeValidCramSession();

    const badCrams: unknown[] = [
      null,
      { ...validCram, id: '' },
      { ...validCram, mode: 'other' },
      { ...validCram, profileId: '' },
      { ...validCram, status: 'bad' },
      { ...validCram, currentStage: 'bad' },
      { ...validCram, stageCursor: -1 },
      { ...validCram, startedAt: 'bad' },
      { ...validCram, deadlineAt: 'bad' },
      { ...validCram, completedAt: 'bad' },
      { ...validCram, isPaused: 'no' },
      { ...validCram, pausedAt: 'bad' },
      { ...validCram, totalPausedSeconds: -1 },
      { ...validCram, sessionSeed: 1.5 },
      { ...validCram, stageStartedAt: 'bad' },
      { ...validCram, exam1Id: '' },
      { ...validCram, exam2Id: '' },
      { ...validCram, budget: null },
      { ...validCram, budget: { ...validCram.budget, criticalTriage: -1 } },
      { ...validCram, budget: { ...validCram.budget, criticalRepair: -1 } },
      { ...validCram, budget: { ...validCram.budget, analysis: -1 } },
      { ...validCram, budget: { ...validCram.budget, weaknessSprint: -1 } },
      { ...validCram, budget: { ...validCram.budget, finalCheck: -1 } },
      { ...validCram, budget: { ...validCram.budget, exam1: 600 } },
      { ...validCram, budget: { ...validCram.budget, exam2: 600 } },
      { ...validCram, budget: { ...validCram.budget, total: 3600 } },
      { ...validCram, triageAnsweredIds: ['q-9999'] },
      { ...validCram, baseline: null },
      { ...validCram, baseline: { ...validCram.baseline!, criticalMastered: -1 } },
      { ...validCram, baseline: { ...validCram.baseline!, masteredCount: -1 } },
      { ...validCram, baseline: { ...validCram.baseline!, reviewCount: -1 } },
      { ...validCram, baseline: { ...validCram.baseline!, readinessLevel: 'invalid' } },
      { ...validCram, baseline: { ...validCram.baseline!, readinessScore: 101 } },
      { ...validCram, activeCramExam: null },
      { ...validCram, activeCramExam: { ...validCram.activeCramExam!, examNumber: 3 } },
      { ...validCram, activeCramExam: { ...validCram.activeCramExam!, startedAt: 'bad' } },
      { ...validCram, activeCramExam: { ...validCram.activeCramExam!, pausedAt: 'bad' } },
      { ...validCram, activeCramExam: { ...validCram.activeCramExam!, totalPausedSeconds: -1 } },
      { ...validCram, activeCramExam: { ...validCram.activeCramExam!, currentIndex: -1 } },
      { ...validCram, activeCramExam: { ...validCram.activeCramExam!, answers: [] } },
      { ...validCram, activeCramExam: { ...validCram.activeCramExam!, answers: { 'q-9999': 1 } } },
      { ...validCram, activeCramExam: { ...validCram.activeCramExam!, answers: { [Q1.id]: 999 } } },
      { ...validCram, activeCramExam: { ...validCram.activeCramExam!, flaggedQuestionIds: ['q-9999'] } },
      { ...validCram, readiness: null },
      { ...validCram, readiness: { ...validCram.readiness!, level: 'invalid' } },
      { ...validCram, readiness: { ...validCram.readiness!, exam1Score: -1 } },
      { ...validCram, readiness: { ...validCram.readiness!, exam2Score: -1 } },
      { ...validCram, readiness: { ...validCram.readiness!, criticalFinalErrors: -1 } },
      { ...validCram, readiness: { ...validCram.readiness!, criticalRepairRemaining: -1 } },
      { ...validCram, readiness: { ...validCram.readiness!, summaryText: 123 } },
      { ...validCram, readiness: { ...validCram.readiness!, nextActionRecommendation: 123 } }
    ];

    for (const badCram of badCrams) {
      const res = validateAndSanitizeBackup(
        JSON.stringify({ ...base, cramSessions: [badCram] }),
        QUESTIONS
      );
      expect(res.valid).toBe(false);
    }

    const dupRes = validateAndSanitizeBackup(
      JSON.stringify({ ...base, cramSessions: [validCram, validCram] }),
      QUESTIONS
    );
    expect(dupRes.valid).toBe(false);
  });
});

describe('exportBackupData() & importBackupData() — IndexedDB atomic round-trip & rollback (AUD-08)', () => {
  it('exportBackupData() chụp snapshot nhất quán (giữ metadata AUD-04, không export activeSession) và import round-trip chính xác', async () => {
    const valid = makeValidBackupV2();
    const firstImport = await importBackupData(JSON.stringify(valid), QUESTIONS);
    expect(firstImport.success).toBe(true);
    expect(firstImport.darkMode).toBe(true);

    // Tạo thêm activeSession để xác nhận exportBackupData KHÔNG xuất activeSession
    await db.activeSession.put({
      examId: 'active-not-exported',
      profileId: 'B_2025_TRANSITION',
      title: 'Phiên tạm',
      questionBankVersionId: 'csgt-600-2025',
      questionIds: [Q1.id],
      startedAt: '2026-12-21T09:00:00.000Z',
      allocatedDurationSeconds: 1200,
      answers: {},
      isSubmitted: false
    });

    const exported = await exportBackupData(true);
    expect(exported.schemaVersion).toBe(2);
    expect('activeSession' in exported).toBe(false);
    expect(exported.progress[Q_CRIT.id].unansweredCount).toBe(2);
    expect(exported.progress[Q_CRIT.id].lastUnansweredAt).toBe('2026-12-21T08:10:00.000Z');
    expect(exported.bookmarks).toContain(Q1.id);
    expect(exported.bookmarks).toContain(Q2.id);

    // Import lại bản vừa export -> xóa activeSession và khôi phục nguyên vẹn 4 bảng
    const secondImport = await importBackupData(JSON.stringify(exported), QUESTIONS);
    expect(secondImport.success).toBe(true);
    expect(await db.activeSession.count()).toBe(0);
    expect(await db.progress.count()).toBe(3);
    expect(await db.examHistory.count()).toBe(1);
    expect(await db.attempts.count()).toBe(1);
    expect(await db.cramSessions.count()).toBe(1);

    const restoredBlank = await db.progress.get(Q_CRIT.id);
    expect(restoredBlank?.unansweredCount).toBe(2);
    expect(restoredBlank?.lastUnansweredAt).toBe('2026-12-21T08:10:00.000Z');
  });

  it('từ chối toàn bộ backup có bản ghi bẩn mà KHÔNG chạm hay xóa dữ liệu hiện có trong DB', async () => {
    await seedExistingDb();

    const mixedBadBackup = makeValidBackupV2({
      attempts: [
        makeValidAttempt({ id: 'att-good' }),
        makeValidAttempt({ id: 'att-bad', selectedOptionId: 9999 })
      ]
    });

    const res = await importBackupData(JSON.stringify(mixedBadBackup), QUESTIONS);
    expect(res.success).toBe(false);

    // Toàn bộ 5 bảng gốc vẫn nguyên vẹn 100%
    expect((await db.progress.toArray()).map(p => p.questionId)).toEqual([Q2.id]);
    expect((await db.examHistory.toArray()).map(e => e.id)).toEqual(['existing-exam-keep']);
    expect((await db.attempts.toArray()).map(a => a.id)).toEqual(['existing-att-keep']);
    expect((await db.cramSessions.toArray()).map(c => c.id)).toEqual(['existing-cram-keep']);
    expect((await db.activeSession.toArray()).map(s => s.examId)).toEqual(['active-keep']);
  });

  it('rollback nguyên tử toàn bộ 5 bảng nếu transaction ghi DB gặp QuotaExceededError giữa chừng', async () => {
    await seedExistingDb();

    const quotaErr = new Error('QuotaExceededError: storage full');
    quotaErr.name = 'QuotaExceededError';
    vi.spyOn(db.attempts, 'bulkPut').mockRejectedValueOnce(quotaErr);

    const valid = makeValidBackupV2();
    const res = await importBackupData(JSON.stringify(valid), QUESTIONS);

    expect(res.success).toBe(false);
    expect(res.message).toContain('đầy');

    // Toàn bộ 5 bảng gốc phải được rollback nguyên vẹn
    expect((await db.progress.toArray()).map(p => p.questionId)).toEqual([Q2.id]);
    expect((await db.examHistory.toArray()).map(e => e.id)).toEqual(['existing-exam-keep']);
    expect((await db.attempts.toArray()).map(a => a.id)).toEqual(['existing-att-keep']);
    expect((await db.cramSessions.toArray()).map(c => c.id)).toEqual(['existing-cram-keep']);
    expect((await db.activeSession.toArray()).map(s => s.examId)).toEqual(['active-keep']);
  });
});
