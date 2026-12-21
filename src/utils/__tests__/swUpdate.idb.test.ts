import '../../services/__tests__/setup';
import { describe, it, expect, beforeEach, afterAll } from 'vitest';
import { db } from '../../db/dexie';
import { resetTestDatabase, teardownTestDatabase } from '../../services/__tests__/setup';
import {
  clearActiveSession,
  generateExam,
  saveActiveSession
} from '../../services/examEngine';
import { submitExamAtomically } from '../../services/attemptService';
import {
  abandonCramSession,
  saveCramSession,
  startCramSession
} from '../../services/cramEngine';
import { inspectExamContinuityFromDb } from '../swUpdateController';
import rawQuestions from '../../../data/questions.json';
import rawManifest from '../../../data/manifest.json';
import type { ActiveExamSession, ExamProfile, Question } from '../../types/quiz';

const questions = rawQuestions as Question[];
const profile = rawManifest.examProfiles[0] as ExamProfile;

describe('AUD-02 — Exam Session Continuity trên IndexedDB GplxDatabase_v1', () => {
  beforeEach(async () => {
    await resetTestDatabase(db);
  });

  afterAll(async () => {
    await teardownTestDatabase(db);
  });

  it('phát hiện phiên thi đang diễn ra trong GplxDatabase_v1 và mở khóa ngay sau submitExamAtomically mà vẫn giữ nguyên lịch sử & schema v3', async () => {
    const initial = await inspectExamContinuityFromDb();
    expect(initial?.hasBlockingExam).toBe(false);

    const qIds = generateExam(profile, questions, 2026);
    const startedAt = new Date().toISOString();
    const session: ActiveExamSession = {
      examId: 'exam_aud02_idb_1',
      profileId: profile.id,
      title: 'Đề thi thử kiểm chứng AUD-02',
      questionBankVersionId: profile.questionBankVersionId,
      questionIds: qIds,
      startedAt,
      allocatedDurationSeconds: 1200,
      answers: {
        [qIds[0]]: 1
      },
      isSubmitted: false
    };

    await saveActiveSession(session);

    const duringExam = await inspectExamContinuityFromDb();
    expect(duringExam?.hasBlockingExam).toBe(true);
    expect(duringExam?.blockingSource).toBe('activeSession');
    expect(duringExam?.blockingExamIds).toEqual(['exam_aud02_idb_1']);

    // Nộp bài qua submitExamAtomically (giữ nguyên business logic)
    const record = await submitExamAtomically({
      activeSession: session,
      profile,
      questions
    });

    const afterSubmit = await inspectExamContinuityFromDb();
    expect(afterSubmit?.hasBlockingExam).toBe(false);
    expect(afterSubmit?.blockingExamIds).toEqual([]);

    // Kiểm tra toàn vẹn dữ liệu & schema GplxDatabase_v1
    expect(db.verno).toBe(3);
    expect(await db.examHistory.get(record.id)).toBeDefined();
    expect((await db.attempts.toArray()).length).toBeGreaterThanOrEqual(1);
    expect((await db.activeSession.toArray()).length).toBe(0);
  });

  it('mở khóa sau khi hủy bài thi (clearActiveSession) và bảo vệ phiên thi Cram-120 khi có activeCramExam', async () => {
    const qIds = generateExam(profile, questions, 3030);
    const session: ActiveExamSession = {
      examId: 'exam_aud02_cancel',
      profileId: profile.id,
      title: 'Đề hủy kiểm chứng',
      questionBankVersionId: profile.questionBankVersionId,
      questionIds: qIds,
      startedAt: new Date().toISOString(),
      allocatedDurationSeconds: 1200,
      answers: {},
      isSubmitted: false
    };

    await saveActiveSession(session);
    expect((await inspectExamContinuityFromDb())?.hasBlockingExam).toBe(true);

    await clearActiveSession(session.examId);
    expect((await inspectExamContinuityFromDb())?.hasBlockingExam).toBe(false);

    // Cram-120 ở giai đoạn luyện tập không có activeCramExam -> không khóa
    const cram = startCramSession(profile, questions, new Map(), [], 4040);
    await saveCramSession(cram);
    expect((await inspectExamContinuityFromDb())?.hasBlockingExam).toBe(false);

    // Cram-120 bước vào exam-1 có activeCramExam -> khóa cập nhật
    const cramInExam = {
      ...cram,
      currentStage: 'exam-1' as const,
      activeCramExam: {
        examNumber: 1 as const,
        startedAt: new Date().toISOString(),
        totalPausedSeconds: 0,
        answers: {},
        currentIndex: 0
      }
    };
    await saveCramSession(cramInExam);
    const duringCramExam = await inspectExamContinuityFromDb();
    expect(duringCramExam?.hasBlockingExam).toBe(true);
    expect(duringCramExam?.blockingSource).toBe('cramSession');

    // Hủy bỏ lộ trình Cram -> mở khóa cập nhật
    await abandonCramSession(cramInExam);
    expect((await inspectExamContinuityFromDb())?.hasBlockingExam).toBe(false);
  });
});
