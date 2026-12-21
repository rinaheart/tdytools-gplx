import type {
  Question,
  UserProgressItem,
  ExamRecord,
  ActiveExamSession,
  ExamProfile,
  AttemptRecord,
  ActivityMode
} from '../types/quiz';
import { db } from '../db/dexie';
import {
  createDefaultProgress,
  updateProgressOnAnswer,
  updateProgressOnUnanswered
} from './learningEngine';
import { evaluateExam } from './examEngine';
import rawQuestions from '../../data/questions.json';

const OFFICIAL_QUESTION_MAP = new Map<string, Question>(
  (rawQuestions as Question[]).map(q => [q.id, q])
);

export interface RecordAttemptParams {
  questionId: string;
  selectedOptionId: number;
  mode: ActivityMode;
  sessionId?: string;
  examId?: string;
  timestamp?: string;
  timeSpentMs?: number;
}

/**
 * Ghi nhận một lượt trả lời câu hỏi nguyên tử:
 * - Xác định đúng/sai trực tiếp từ ngân hàng câu hỏi gốc (Official Truth).
 * - Lưu phương án thực tế selectedOptionId vào db.attempts và cập nhật db.progress trong 1 transaction.
 */
export async function recordAttempt({
  questionId,
  selectedOptionId,
  mode,
  sessionId,
  examId,
  timestamp = new Date().toISOString(),
  timeSpentMs
}: RecordAttemptParams): Promise<UserProgressItem> {
  const question = OFFICIAL_QUESTION_MAP.get(questionId);
  if (!question) {
    throw new Error(`[IntegrityError] Câu hỏi không tồn tại trong ngân hàng chính thức: ${questionId}`);
  }

  if (mode === 'cram-120' && !sessionId) {
    throw new Error('[IntegrityError] Attempt trong mode cram-120 bắt buộc phải có sessionId');
  }

  const chosenOption = question.options.find(o => o.id === selectedOptionId);
  const isCorrect = chosenOption ? chosenOption.isCorrect : false;

  return await db.transaction('rw', db.attempts, db.progress, async () => {
    const attempt: AttemptRecord = {
      id: `att_${Date.now()}_${Math.random().toString(36).substring(2, 8)}`,
      questionId,
      selectedOptionId,
      isCorrect,
      mode,
      sessionId,
      examId,
      timestamp,
      timeSpentMs
    };

    await db.attempts.add(attempt);

    const existing = await db.progress.get(questionId);
    const base = existing || createDefaultProgress(questionId);
    const updated = updateProgressOnAnswer(base, isCorrect, timestamp);

    await db.progress.put(updated);
    return updated;
  });
}

export class ExamSubmitConflictError extends Error {
  readonly examId: string;

  constructor(examId: string, reason: string) {
    super(`[IntegrityConflict] Xung đột dữ liệu khi nộp lại đề ${examId}: ${reason}`);
    this.name = 'ExamSubmitConflictError';
    this.examId = examId;
  }
}

function findExamSubmitConflict(existing: ExamRecord, incoming: ExamRecord): string | null {
  if (existing.profileId !== incoming.profileId) {
    return 'profileId không khớp với bản ghi đã lưu';
  }
  if (existing.startedAt !== incoming.startedAt) {
    return 'startedAt không khớp với bản ghi đã lưu';
  }
  if (
    existing.questionIds.length !== incoming.questionIds.length ||
    existing.questionIds.some((qId, idx) => qId !== incoming.questionIds[idx])
  ) {
    return 'danh sách questionIds không khớp với bản ghi đã lưu';
  }

  const allKeys = new Set([
    ...Object.keys(existing.answers),
    ...Object.keys(incoming.answers)
  ]);
  for (const qId of allKeys) {
    const prevSelected = existing.answers[qId]?.selectedOptionId;
    const nextSelected = incoming.answers[qId]?.selectedOptionId;
    if (prevSelected !== nextSelected) {
      return `đáp án câu ${qId} không khớp với bản ghi đã lưu`;
    }
  }

  return null;
}

export interface SubmitExamAtomicallyParams {
  activeSession: ActiveExamSession;
  profile: ExamProfile;
  questions: Question[];
  completedAt?: string;
  mode?: 'exam' | 'cram-120';
  examType?: 'random' | 'fixed';
  cramSessionId?: string;
}

export async function submitExamAtomically({
  activeSession,
  profile,
  questions,
  completedAt = new Date().toISOString(),
  mode = 'exam',
  examType = 'random',
  cramSessionId
}: SubmitExamAtomicallyParams): Promise<ExamRecord> {
  const record = evaluateExam(activeSession, profile, questions, completedAt);
  record.mode = mode;
  record.examType = examType;

  return await db.transaction(
    'rw',
    db.examHistory,
    db.attempts,
    db.progress,
    db.activeSession,
    async () => {
      const existingRecord = await db.examHistory.get(activeSession.examId);
      if (existingRecord) {
        const conflictReason = findExamSubmitConflict(existingRecord, record);
        if (conflictReason) {
          throw new ExamSubmitConflictError(activeSession.examId, conflictReason);
        }
        // Idempotent retry: đảm bảo dọn sạch activeSession nếu còn sót, không lặp lại attempts/progress
        await db.activeSession.delete(activeSession.examId);
        return existingRecord;
      }

      await db.examHistory.put(record);

      const answerEntries = Object.entries(record.answers);

      if (answerEntries.length > 0) {
        const qIds = answerEntries.map(([qId]) => qId);
        const existingItems = await db.progress.where('questionId').anyOf(qIds).toArray();
        const existingMap = new Map(existingItems.map(item => [item.questionId, item]));

        const attemptsToInsert: AttemptRecord[] = [];
        const progressToPut: UserProgressItem[] = [];

        for (const [qId, ans] of answerEntries) {
          const base = existingMap.get(qId) || createDefaultProgress(qId);

          if (ans.selectedOptionId !== undefined) {
            attemptsToInsert.push({
              id: `att_${Date.now()}_${Math.random().toString(36).substring(2, 8)}`,
              questionId: qId,
              selectedOptionId: ans.selectedOptionId,
              isCorrect: ans.isCorrect,
              mode,
              sessionId: cramSessionId,
              examId: record.id,
              timestamp: completedAt
            });
            progressToPut.push(updateProgressOnAnswer(base, ans.isCorrect, completedAt));
          } else {
            // Không tạo AttemptRecord giả cho câu bỏ trống; chỉ đánh dấu cần ôn tập trong db.progress
            progressToPut.push(updateProgressOnUnanswered(base, completedAt));
          }
        }

        if (attemptsToInsert.length > 0) {
          await db.attempts.bulkAdd(attemptsToInsert);
        }
        await db.progress.bulkPut(progressToPut);
      }

      await db.activeSession.delete(activeSession.examId);
      return record;
    }
  );
}
