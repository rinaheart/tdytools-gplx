import './setup';
import { describe, it, expect, beforeEach, afterEach, afterAll, vi } from 'vitest';
import questionsData from '../../../data/questions.json';
import manifestData from '../../../data/manifest.json';
import type { ActiveExamSession, ExamProfile, Question, UserProgressItem } from '../../types/quiz';
import { db } from '../../db/dexie';
import { generateExam, saveActiveSession } from '../examEngine';
import { createDefaultProgress, getQuestionsNeedingReview } from '../learningEngine';
import { recordAttempt, submitExamAtomically, ExamSubmitConflictError } from '../attemptService';
import { resetTestDatabase, teardownTestDatabase } from './setup';

const ALL_QUESTIONS = questionsData as Question[];
const ACTIVE_PROFILE = (manifestData.examProfiles as ExamProfile[]).find(
  p => p.id === 'B_2025_TRANSITION'
)!;
const Q_MAP = new Map(ALL_QUESTIONS.map(q => [q.id, q]));

function getCorrectOptionId(q: Question): number {
  const opt = q.options.find(o => o.isCorrect);
  if (!opt) throw new Error(`Question ${q.id} thiếu đáp án đúng`);
  return opt.id;
}

function getWrongOptionId(q: Question): number {
  const opt = q.options.find(o => !o.isCorrect);
  if (!opt) throw new Error(`Question ${q.id} thiếu đáp án sai`);
  return opt.id;
}

function makeExamSession(
  examId: string,
  questionIds: string[],
  answers: Record<string, number | undefined>
): ActiveExamSession {
  return {
    examId,
    profileId: ACTIVE_PROFILE.id,
    title: `Đề kiểm thử ${examId}`,
    questionBankVersionId: ACTIVE_PROFILE.questionBankVersionId,
    questionIds,
    startedAt: '2026-12-20T10:00:00.000Z',
    allocatedDurationSeconds: ACTIVE_PROFILE.durationMinutes * 60,
    answers,
    isSubmitted: false
  };
}

beforeEach(async () => {
  await resetTestDatabase(db);
});

afterEach(async () => {
  vi.restoreAllMocks();
  await resetTestDatabase(db);
});

afterAll(async () => {
  await teardownTestDatabase(db);
});

describe('recordAttempt()', () => {
  it('ghi attempt và cập nhật progress nguyên tử khi trả lời đúng (learning → mastered) và sai (review)', async () => {
    const q1 = Q_MAP.get('q-1')!;
    const correctId = getCorrectOptionId(q1);
    const wrongId = getWrongOptionId(q1);

    const p1 = await recordAttempt({
      questionId: q1.id,
      selectedOptionId: correctId,
      mode: 'practice',
      timestamp: '2026-12-20T10:00:00.000Z',
      timeSpentMs: 3200
    });
    expect(p1.status).toBe('learning');
    expect(p1.attempts).toBe(1);
    expect(p1.correctCount).toBe(1);

    const p2 = await recordAttempt({
      questionId: q1.id,
      selectedOptionId: correctId,
      mode: 'cram-120',
      sessionId: 'cram-s1',
      examId: 'cram-e1',
      timestamp: '2026-12-20T10:01:00.000Z'
    });
    expect(p2.status).toBe('mastered');
    expect(p2.consecutiveCorrect).toBe(2);

    const p3 = await recordAttempt({
      questionId: q1.id,
      selectedOptionId: wrongId,
      mode: 'critical-review',
      timestamp: '2026-12-20T10:02:00.000Z'
    });
    expect(p3.status).toBe('review');
    expect(p3.incorrectCount).toBe(1);

    const attempts = await db.attempts.toArray();
    expect(attempts).toHaveLength(3);
    expect(attempts.find(a => a.mode === 'cram-120')?.sessionId).toBe('cram-s1');
    expect(attempts.find(a => a.mode === 'cram-120')?.examId).toBe('cram-e1');
    expect(attempts.find(a => a.mode === 'practice')?.timeSpentMs).toBe(3200);
    expect(await db.progress.get(q1.id)).toEqual(p3);
  });

  it('coi selectedOptionId không tồn tại trong question.options là trả lời sai', async () => {
    const updated = await recordAttempt({
      questionId: 'q-1',
      selectedOptionId: 999,
      mode: 'practice',
      timestamp: '2026-12-20T10:00:00.000Z'
    });
    expect(updated.status).toBe('review');
    expect(updated.incorrectCount).toBe(1);

    const attempts = await db.attempts.toArray();
    expect(attempts[0].isCorrect).toBe(false);
    expect(attempts[0].selectedOptionId).toBe(999);
  });

  it('ném IntegrityError và không ghi DB khi questionId không hợp lệ hoặc cram-120 thiếu sessionId', async () => {
    await expect(
      recordAttempt({
        questionId: 'q-not-exist-9999',
        selectedOptionId: 1,
        mode: 'practice'
      })
    ).rejects.toThrow(/\[IntegrityError\]/);

    await expect(
      recordAttempt({
        questionId: 'q-1',
        selectedOptionId: 1,
        mode: 'cram-120'
      })
    ).rejects.toThrow(/\[IntegrityError\]/);

    expect(await db.attempts.count()).toBe(0);
    expect(await db.progress.count()).toBe(0);
  });

  it('rollback toàn bộ transaction khi ghi db.progress thất bại giữa chừng', async () => {
    vi.spyOn(db.progress, 'put').mockRejectedValueOnce(new Error('Simulated progress write failure'));

    await expect(
      recordAttempt({
        questionId: 'q-1',
        selectedOptionId: getCorrectOptionId(Q_MAP.get('q-1')!),
        mode: 'practice',
        timestamp: '2026-12-20T10:00:00.000Z'
      })
    ).rejects.toThrow('Simulated progress write failure');

    expect(await db.attempts.count()).toBe(0);
    expect(await db.progress.count()).toBe(0);
  });
});

describe('submitExamAtomically()', () => {
  it('lưu examHistory, attempts, cập nhật progress tích lũy và xóa activeSession trong 1 transaction', async () => {
    const qIds = generateExam(ACTIVE_PROFILE, ALL_QUESTIONS, 10001);
    const critId = qIds.find(id => Q_MAP.get(id)!.isCritical)!;
    const nonCritIds = qIds.filter(id => id !== critId);

    // Giả lập câu critId đang learning (consecutiveCorrect: 1) để kiểm tra cộng dồn lên mastered
    const preProgress: UserProgressItem = {
      ...createDefaultProgress(critId),
      attempts: 1,
      correctCount: 1,
      consecutiveCorrect: 1,
      status: 'learning',
      firstAttemptAt: '2026-12-19T08:00:00.000Z',
      lastAttemptAt: '2026-12-19T08:00:00.000Z',
      lastCorrectAt: '2026-12-19T08:00:00.000Z'
    };
    await db.progress.put(preProgress);

    const answers: Record<string, number | undefined> = {};
    for (const id of qIds) {
      answers[id] = getCorrectOptionId(Q_MAP.get(id)!);
    }
    // Cho 1 câu thường sai
    answers[nonCritIds[0]] = getWrongOptionId(Q_MAP.get(nonCritIds[0])!);

    const session = makeExamSession('exam-happy-1', qIds, answers);
    await saveActiveSession(session);

    const record = await submitExamAtomically({
      activeSession: session,
      profile: ACTIVE_PROFILE,
      questions: ALL_QUESTIONS,
      completedAt: '2026-12-20T10:12:00.000Z',
      mode: 'cram-120',
      examType: 'fixed',
      cramSessionId: 'cram-99'
    });

    expect(record.mode).toBe('cram-120');
    expect(record.examType).toBe('fixed');
    expect(record.score).toBe(29);
    expect(record.passed).toBe(true);

    // DB checks
    expect(await db.activeSession.get('exam-happy-1')).toBeUndefined();
    expect(await db.examHistory.get('exam-happy-1')).toEqual(record);

    const attempts = await db.attempts.toArray();
    expect(attempts).toHaveLength(30);
    expect(attempts.every(a => a.examId === 'exam-happy-1' && a.sessionId === 'cram-99')).toBe(true);

    const updatedCrit = await db.progress.get(critId);
    expect(updatedCrit?.status).toBe('mastered');
    expect(updatedCrit?.attempts).toBe(2);

    const updatedWrong = await db.progress.get(nonCritIds[0]);
    expect(updatedWrong?.status).toBe('review');
    expect(updatedWrong?.incorrectCount).toBe(1);
  });

  /**
   * REGRESSION TESTS (AUD-04 — Unanswered Questions & Review Queue Integrity):
   * - Câu thường và câu điểm liệt bỏ trống KHÔNG tạo AttemptRecord giả và KHÔNG tăng attempts/incorrectCount.
   * - Chúng được cập nhật status='review', unansweredCount+1, lastUnansweredAt trong cùng transaction.
   * - `getQuestionsNeedingReview(ALL_QUESTIONS, progressMap, false)` trả về cả câu sai thực tế lẫn câu bỏ trống.
   */
  it('[AUD-04] câu thường và câu điểm liệt bỏ trống được đưa vào Review Queue mà không tạo AttemptRecord giả', async () => {
    const qIds = generateExam(ACTIVE_PROFILE, ALL_QUESTIONS, 10004);
    const critId = qIds.find(id => Q_MAP.get(id)!.isCritical)!;
    const nonCritIds = qIds.filter(id => id !== critId);
    const blankNormalId = nonCritIds[0];
    const wrongNormalId = nonCritIds[1];
    const correctNormalId = nonCritIds[2];
    const completedAt = '2026-12-20T10:15:00.000Z';

    const answers: Record<string, number | undefined> = {};
    for (const id of qIds) {
      if (id === critId || id === blankNormalId) continue; // bỏ trống 1 câu điểm liệt & 1 câu thường
      if (id === wrongNormalId) {
        answers[id] = getWrongOptionId(Q_MAP.get(id)!);
      } else {
        answers[id] = getCorrectOptionId(Q_MAP.get(id)!);
      }
    }

    const session = makeExamSession('exam-aud04-blank', qIds, answers);
    await saveActiveSession(session);

    const record = await submitExamAtomically({
      activeSession: session,
      profile: ACTIVE_PROFILE,
      questions: ALL_QUESTIONS,
      completedAt
    });

    // Semantics chấm thi giữ nguyên tuyệt đối
    expect(record.score).toBe(27);
    expect(record.correctCount).toBe(27);
    expect(record.incorrectCount).toBe(1);
    expect(record.unansweredCount).toBe(2);
    expect(record.hasCriticalMistake).toBe(true);
    expect(record.passed).toBe(false);
    expect(record.answers[critId].selectedOptionId).toBeUndefined();
    expect(record.answers[blankNormalId].selectedOptionId).toBeUndefined();

    // Chỉ có 28 AttemptRecord cho 28 câu thực sự trả lời (KHÔNG tạo AttemptRecord giả cho 2 câu bỏ trống)
    const attempts = await db.attempts.toArray();
    expect(attempts).toHaveLength(28);
    expect(attempts.find(a => a.questionId === critId)).toBeUndefined();
    expect(attempts.find(a => a.questionId === blankNormalId)).toBeUndefined();
    expect(attempts.find(a => a.questionId === wrongNormalId)?.isCorrect).toBe(false);
    expect(attempts.find(a => a.questionId === correctNormalId)?.isCorrect).toBe(true);

    // Progress của 2 câu bỏ trống: status='review', unansweredCount=1, attempts/incorrectCount giữ 0
    const critProg = await db.progress.get(critId);
    expect(critProg).toEqual({
      ...createDefaultProgress(critId),
      status: 'review',
      unansweredCount: 1,
      lastUnansweredAt: completedAt
    });
    const blankProg = await db.progress.get(blankNormalId);
    expect(blankProg).toEqual({
      ...createDefaultProgress(blankNormalId),
      status: 'review',
      unansweredCount: 1,
      lastUnansweredAt: completedAt
    });

    // Câu trả lời sai và câu trả lời đúng được xử lý đúng 1 lần duy nhất
    const wrongProg = await db.progress.get(wrongNormalId);
    expect(wrongProg?.attempts).toBe(1);
    expect(wrongProg?.incorrectCount).toBe(1);
    expect(wrongProg?.consecutiveIncorrect).toBe(1);
    expect(wrongProg?.status).toBe('review');
    expect(wrongProg?.unansweredCount).toBeUndefined();

    const correctProg = await db.progress.get(correctNormalId);
    expect(correctProg?.attempts).toBe(1);
    expect(correctProg?.correctCount).toBe(1);
    expect(correctProg?.status).toBe('learning');
    expect(correctProg?.unansweredCount).toBeUndefined();

    // Kiểm tra kết quả thực tế qua getQuestionsNeedingReview() mà ReviewQueueView sử dụng
    const progressRows = await db.progress.toArray();
    expect(progressRows).toHaveLength(30);
    const progressMap = new Map(progressRows.map(p => [p.questionId, p]));
    const reviewIds = getQuestionsNeedingReview(ALL_QUESTIONS, progressMap, false).map(q => q.id);

    expect(reviewIds).toHaveLength(3);
    expect(reviewIds).toEqual(expect.arrayContaining([critId, blankNormalId, wrongNormalId]));
    expect(reviewIds.every(id => qIds.includes(id))).toBe(true);
    expect(reviewIds).not.toContain(correctNormalId);
  });

  it('[AUD-04] câu bỏ trống đã có progress trước đó giữ nguyên lịch sử tích lũy, bookmark và chuyển về review', async () => {
    const qIds = generateExam(ACTIVE_PROFILE, ALL_QUESTIONS, 10008);
    const critId = qIds.find(id => Q_MAP.get(id)!.isCritical)!;
    const blankMasteredId = qIds.find(id => !Q_MAP.get(id)!.isCritical)!;
    const preProgress: UserProgressItem = {
      ...createDefaultProgress(blankMasteredId),
      attempts: 4,
      correctCount: 3,
      incorrectCount: 1,
      consecutiveCorrect: 2,
      consecutiveIncorrect: 0,
      status: 'mastered',
      isBookmarked: true,
      firstAttemptAt: '2026-12-10T08:00:00.000Z',
      lastAttemptAt: '2026-12-15T09:00:00.000Z',
      lastCorrectAt: '2026-12-15T09:00:00.000Z'
    };
    // Đưa câu điểm liệt lên consecutiveCorrect=1 để khi trả lời đúng trong đề này sẽ lên 'mastered'
    const preCritProgress: UserProgressItem = {
      ...createDefaultProgress(critId),
      attempts: 1,
      correctCount: 1,
      consecutiveCorrect: 1,
      status: 'learning',
      firstAttemptAt: '2026-12-10T08:00:00.000Z',
      lastAttemptAt: '2026-12-15T09:00:00.000Z',
      lastCorrectAt: '2026-12-15T09:00:00.000Z'
    };
    await db.progress.bulkPut([preProgress, preCritProgress]);

    const answers: Record<string, number | undefined> = {};
    for (const id of qIds) {
      if (id === blankMasteredId) continue; // bỏ trống câu đã mastered
      answers[id] = getCorrectOptionId(Q_MAP.get(id)!);
    }

    const completedAt = '2026-12-20T11:00:00.000Z';
    const session = makeExamSession('exam-aud04-existing', qIds, answers);
    await saveActiveSession(session);
    const record = await submitExamAtomically({
      activeSession: session,
      profile: ACTIVE_PROFILE,
      questions: ALL_QUESTIONS,
      completedAt
    });

    expect(record.unansweredCount).toBe(1);
    expect(record.score).toBe(29);
    expect(record.passed).toBe(true);
    expect(await db.attempts.count()).toBe(29);

    const updated = await db.progress.get(blankMasteredId);
    expect(updated).toEqual({
      ...preProgress,
      consecutiveCorrect: 0,
      status: 'review',
      unansweredCount: 1,
      lastUnansweredAt: completedAt
    });

    const progressMap = new Map((await db.progress.toArray()).map(p => [p.questionId, p]));
    expect(getQuestionsNeedingReview(ALL_QUESTIONS, progressMap, false).map(q => q.id)).toEqual([blankMasteredId]);
  });

  it('[AUD-04] câu điểm liệt trả lời SAI vẫn ghi vào attempts/progress (incorrectCount=1) khác biệt rõ với câu bỏ trống', async () => {
    const qIds = generateExam(ACTIVE_PROFILE, ALL_QUESTIONS, 10003);
    const critId = qIds.find(id => Q_MAP.get(id)!.isCritical)!;

    const answers: Record<string, number | undefined> = {};
    for (const id of qIds) {
      const q = Q_MAP.get(id)!;
      answers[id] = id === critId ? getWrongOptionId(q) : getCorrectOptionId(q);
    }

    const session = makeExamSession('exam-aud04-wrong-crit', qIds, answers);
    await submitExamAtomically({
      activeSession: session,
      profile: ACTIVE_PROFILE,
      questions: ALL_QUESTIONS,
      completedAt: '2026-12-20T10:15:00.000Z'
    });

    const critProgress = await db.progress.get(critId);
    expect(critProgress?.status).toBe('review');
    expect(critProgress?.attempts).toBe(1);
    expect(critProgress?.incorrectCount).toBe(1);
    expect(critProgress?.unansweredCount).toBeUndefined();

    const progressMap = new Map((await db.progress.toArray()).map(p => [p.questionId, p]));
    expect(getQuestionsNeedingReview(ALL_QUESTIONS, progressMap, false).map(q => q.id)).toEqual([critId]);
  });

  it('[AUD-04] nộp bài khi bỏ trống toàn bộ 30 câu: 0 attempts giả, 30 câu vào Review Queue và xóa activeSession', async () => {
    const qIds = generateExam(ACTIVE_PROFILE, ALL_QUESTIONS, 10005);
    const session = makeExamSession('exam-all-blank', qIds, {});
    await saveActiveSession(session);

    const completedAt = '2026-12-20T10:20:00.000Z';
    const record = await submitExamAtomically({
      activeSession: session,
      profile: ACTIVE_PROFILE,
      questions: ALL_QUESTIONS,
      completedAt
    });

    expect(record.unansweredCount).toBe(30);
    expect(record.incorrectCount).toBe(0);
    expect(record.score).toBe(0);
    expect(record.hasCriticalMistake).toBe(true);
    expect(record.passed).toBe(false);
    expect(await db.examHistory.count()).toBe(1);
    expect(await db.attempts.count()).toBe(0);
    expect(await db.progress.count()).toBe(30);
    expect(await db.activeSession.count()).toBe(0);

    const progressMap = new Map((await db.progress.toArray()).map(p => [p.questionId, p]));
    const reviewIds = getQuestionsNeedingReview(ALL_QUESTIONS, progressMap, false).map(q => q.id);
    expect(reviewIds).toHaveLength(30);
    expect(new Set(reviewIds)).toEqual(new Set(qIds));
  });

  it('[AUD-04] rollback toàn bộ transaction nếu cập nhật progress cho câu bỏ trống thất bại', async () => {
    const qIds = generateExam(ACTIVE_PROFILE, ALL_QUESTIONS, 10009);
    const session = makeExamSession('exam-aud04-blank-rollback', qIds, {});
    await saveActiveSession(session);

    vi.spyOn(db.progress, 'bulkPut').mockRejectedValueOnce(new Error('Simulated blank progress failure'));

    await expect(
      submitExamAtomically({
        activeSession: session,
        profile: ACTIVE_PROFILE,
        questions: ALL_QUESTIONS,
        completedAt: '2026-12-20T10:25:00.000Z'
      })
    ).rejects.toThrow('Simulated blank progress failure');

    expect(await db.examHistory.count()).toBe(0);
    expect(await db.attempts.count()).toBe(0);
    expect(await db.progress.count()).toBe(0);
    expect(await db.activeSession.get('exam-aud04-blank-rollback')).toBeDefined();
  });

  it('rollback toàn bộ examHistory, attempts, progress và giữ nguyên activeSession khi transaction thất bại', async () => {
    const qIds = generateExam(ACTIVE_PROFILE, ALL_QUESTIONS, 10006);
    const answers: Record<string, number | undefined> = {
      [qIds[0]]: getCorrectOptionId(Q_MAP.get(qIds[0])!)
    };
    const session = makeExamSession('exam-tx-fail', qIds, answers);
    await saveActiveSession(session);

    vi.spyOn(db.progress, 'bulkPut').mockRejectedValueOnce(new Error('Simulated bulkPut error'));

    await expect(
      submitExamAtomically({
        activeSession: session,
        profile: ACTIVE_PROFILE,
        questions: ALL_QUESTIONS,
        completedAt: '2026-12-20T10:05:00.000Z'
      })
    ).rejects.toThrow('Simulated bulkPut error');

    expect(await db.examHistory.count()).toBe(0);
    expect(await db.attempts.count()).toBe(0);
    expect(await db.progress.count()).toBe(0);
    expect(await db.activeSession.get('exam-tx-fail')).toBeDefined();
  });

  /**
   * REGRESSION TESTS (AUD-05 — Submit Idempotency & Conflict Protection):
   * - Gọi lặp lại submitExamAtomically() cùng examId (tuần tự hoặc đồng thời) phải trả về bản ghi gốc,
   *   không nhân đôi AttemptRecord, không tăng lặp progress.attempts hay unansweredCount (AUD-04).
   * - Payload xung đột cùng examId không được overwrite examHistory/attempts/progress đã lưu.
   */
  it('[AUD-05] submit cùng examId hai lần tuần tự (khác completedAt) là idempotent, không nhân đôi attempts/progress', async () => {
    const qIds = generateExam(ACTIVE_PROFILE, ALL_QUESTIONS, 10007);
    const firstQ = Q_MAP.get(qIds[0])!;
    const secondQ = Q_MAP.get(qIds[1])!; // bỏ trống để xác nhận AUD-04 không bị tăng lặp
    const session = makeExamSession('exam-dup-submit', qIds, {
      [firstQ.id]: getCorrectOptionId(firstQ)
    });
    await saveActiveSession(session);

    const firstRecord = await submitExamAtomically({
      activeSession: session,
      profile: ACTIVE_PROFILE,
      questions: ALL_QUESTIONS,
      completedAt: '2026-12-20T10:05:00.000Z'
    });

    // Retry với completedAt mới -> vẫn trả về bản ghi gốc và không thêm side effects
    const secondRecord = await submitExamAtomically({
      activeSession: session,
      profile: ACTIVE_PROFILE,
      questions: ALL_QUESTIONS,
      completedAt: '2026-12-20T10:06:30.000Z'
    });

    expect(secondRecord).toEqual(firstRecord);
    expect(secondRecord.completedAt).toBe('2026-12-20T10:05:00.000Z');
    expect(await db.examHistory.count()).toBe(1);
    expect(await db.attempts.count()).toBe(1);
    expect((await db.progress.get(firstQ.id))?.attempts).toBe(1);
    expect((await db.progress.get(secondQ.id))?.unansweredCount).toBe(1);
    expect(await db.activeSession.count()).toBe(0);
  });

  it('[AUD-05] submit cùng examId đồng thời (Promise.all) được bảo vệ bởi transaction, không nhân đôi side effects', async () => {
    const qIds = generateExam(ACTIVE_PROFILE, ALL_QUESTIONS, 10011);
    const answeredQ = Q_MAP.get(qIds[0])!;
    const blankQ = Q_MAP.get(qIds[1])!;
    const session = makeExamSession('exam-concurrent-submit', qIds, {
      [answeredQ.id]: getCorrectOptionId(answeredQ)
    });
    await saveActiveSession(session);

    const [recA, recB] = await Promise.all([
      submitExamAtomically({
        activeSession: session,
        profile: ACTIVE_PROFILE,
        questions: ALL_QUESTIONS,
        completedAt: '2026-12-20T10:10:00.000Z'
      }),
      submitExamAtomically({
        activeSession: session,
        profile: ACTIVE_PROFILE,
        questions: ALL_QUESTIONS,
        completedAt: '2026-12-20T10:10:01.000Z'
      })
    ]);

    expect(recA).toEqual(recB);
    expect(await db.examHistory.count()).toBe(1);
    expect(await db.attempts.count()).toBe(1);
    expect((await db.progress.get(answeredQ.id))?.attempts).toBe(1);
    expect((await db.progress.get(blankQ.id))?.unansweredCount).toBe(1);
    expect(await db.activeSession.count()).toBe(0);
  });

  it('[AUD-05] payload xung đột cùng examId ném ExamSubmitConflictError và không overwrite dữ liệu đã lưu', async () => {
    const qIds = generateExam(ACTIVE_PROFILE, ALL_QUESTIONS, 10012);
    const firstQ = Q_MAP.get(qIds[0])!;
    const originalSession = makeExamSession('exam-conflict-id', qIds, {
      [firstQ.id]: getCorrectOptionId(firstQ)
    });

    const saved = await submitExamAtomically({
      activeSession: originalSession,
      profile: ACTIVE_PROFILE,
      questions: ALL_QUESTIONS,
      completedAt: '2026-12-20T10:12:00.000Z'
    });

    // 1. Khác đáp án
    const diffAnswersSession: ActiveExamSession = {
      ...originalSession,
      answers: { [firstQ.id]: getWrongOptionId(firstQ) }
    };
    await expect(
      submitExamAtomically({
        activeSession: diffAnswersSession,
        profile: ACTIVE_PROFILE,
        questions: ALL_QUESTIONS,
        completedAt: '2026-12-20T10:13:00.000Z'
      })
    ).rejects.toThrow(ExamSubmitConflictError);

    // 2. Khác startedAt
    const diffStartedSession: ActiveExamSession = {
      ...originalSession,
      startedAt: '2026-12-20T09:00:00.000Z'
    };
    await expect(
      submitExamAtomically({
        activeSession: diffStartedSession,
        profile: ACTIVE_PROFILE,
        questions: ALL_QUESTIONS
      })
    ).rejects.toThrow(/startedAt/);

    // 3. Khác questionIds
    const diffQuestionsSession: ActiveExamSession = {
      ...originalSession,
      questionIds: [...qIds].reverse()
    };
    await expect(
      submitExamAtomically({
        activeSession: diffQuestionsSession,
        profile: ACTIVE_PROFILE,
        questions: ALL_QUESTIONS
      })
    ).rejects.toThrow(/questionIds/);

    // 4. Khác profileId
    const otherProfile: ExamProfile = { ...ACTIVE_PROFILE, id: 'OTHER_PROFILE' };
    await expect(
      submitExamAtomically({
        activeSession: originalSession,
        profile: otherProfile,
        questions: ALL_QUESTIONS
      })
    ).rejects.toThrow(/profileId/);

    // Dữ liệu gốc trong DB hoàn toàn không bị thay đổi
    expect(await db.examHistory.get('exam-conflict-id')).toEqual(saved);
    expect(await db.attempts.count()).toBe(1);
    expect((await db.progress.get(firstQ.id))?.attempts).toBe(1);
  });
});
