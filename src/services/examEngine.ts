import type {
  Question,
  ExamProfile,
  ActiveExamSession,
  ExamRecord,
  ProfileSnapshot
} from '../types/quiz';
import { db } from '../db/dexie';

export function createSeededRandom(seed: number): () => number {
  let s = Math.floor(seed) >>> 0;
  return function mulberry32(): number {
    s = (s + 0x6D2B79F5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function sample<T>(pool: T[], count: number, rng: () => number): T[] {
  if (count > pool.length) {
    throw new Error(`Không đủ phần tử trong pool để lấy ${count} mẫu (có ${pool.length})`);
  }
  const cloned = [...pool];
  const result: T[] = [];
  for (let i = 0; i < count; i++) {
    const idx = Math.floor(rng() * cloned.length);
    result.push(cloned[idx]);
    cloned.splice(idx, 1);
  }
  return result;
}

export function shuffleArray<T>(array: T[], rng: () => number): T[] {
  const result = [...array];
  for (let i = result.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [result[i], result[j]] = [result[j], result[i]];
  }
  return result;
}

/**
 * Xác định số thứ tự Đề mẫu chuẩn (1..18), tương thích ngược với bản ghi cũ của khách hàng chỉ lưu trong title.
 */
export function getFixedExamNumber(record: Pick<ExamRecord, 'fixedExamNumber' | 'title'>): number | null {
  if (typeof record.fixedExamNumber === 'number' && record.fixedExamNumber >= 1 && record.fixedExamNumber <= 18) {
    return record.fixedExamNumber;
  }
  const match = record.title?.match(/Đề luyện chuẩn số (\d+)\/18/);
  return match ? parseInt(match[1], 10) : null;
}

/**
 * Xác định bài thi ngẫu nhiên độc lập (loại trừ 18 đề mẫu cố định và các bài thi nằm trong phiên Cram 120).
 */
export function isStandardRandomExam(record: ExamRecord): boolean {
  if (record.mode === 'cram-120') return false;
  if (record.examType === 'fixed') return false;
  return getFixedExamNumber(record) === null;
}

export function generateExam(
  profile: ExamProfile,
  allQuestions: Question[],
  seed?: number
): string[] {
  if (profile.status === 'placeholder' || !profile.blueprint) {
    throw new Error(`Profile ${profile.id} là placeholder, chưa thể sinh đề.`);
  }

  const rng = seed !== undefined ? createSeededRandom(seed) : Math.random;
  const selectedIds = new Set<string>();
  const examQuestionIds: string[] = [];

  // Rút slot critical trước và bắt buộc khớp criticalSetId
  for (const slot of profile.blueprint) {
    if (slot.pool.type === 'critical') {
      const requiredSetId = slot.pool.criticalSetId;
      const criticalCandidates = allQuestions.filter(
        q => q.isCritical && q.criticalSetId === requiredSetId && !selectedIds.has(q.id)
      );
      if (criticalCandidates.length < slot.questionCount) {
        throw new Error(`Không đủ câu điểm liệt thuộc set ${requiredSetId}`);
      }
      const chosen = sample(criticalCandidates, slot.questionCount, rng);
      for (const q of chosen) {
        selectedIds.add(q.id);
        examQuestionIds.push(q.id);
      }
    }
  }

  // Rút các slot category (loại trừ toàn bộ câu điểm liệt để đảm bảo đúng 1 câu điểm liệt duy nhất)
  for (const slot of profile.blueprint) {
    if (slot.pool.type === 'category') {
      const targetCategory = slot.pool.category;
      const categoryCandidates = allQuestions.filter(
        q => q.category === targetCategory && !q.isCritical && !selectedIds.has(q.id)
      );
      if (categoryCandidates.length < slot.questionCount) {
        throw new Error(`Không đủ câu hỏi cho nhóm ${targetCategory}`);
      }
      const chosen = sample(categoryCandidates, slot.questionCount, rng);
      for (const q of chosen) {
        selectedIds.add(q.id);
        examQuestionIds.push(q.id);
      }
    }
  }

  return shuffleArray(examQuestionIds, rng);
}

export function generateFixedTrainingExam(
  examNumber: number,
  profile: ExamProfile,
  allQuestions: Question[]
): string[] {
  const seed = 10000 + examNumber;
  return generateExam(profile, allQuestions, seed);
}

export function evaluateExam(
  session: ActiveExamSession,
  profile: ExamProfile,
  allQuestions: Question[],
  completedAtIso: string = new Date().toISOString()
): ExamRecord {
  const qMap = new Map(allQuestions.map(q => [q.id, q]));
  let correctCount = 0;
  let incorrectCount = 0;
  let unansweredCount = 0;
  let hasCriticalMistake = false;
  let criticalQuestionId: string | undefined = undefined;

  const answersRecord: ExamRecord['answers'] = {};

  for (const qid of session.questionIds) {
    const q = qMap.get(qid);
    if (!q) continue;

    const selectedOptionId = session.answers[qid];
    const isAnswered = selectedOptionId !== undefined;
    const correctOption = q.options.find(o => o.isCorrect);

    let isCorrect = false;
    if (isAnswered && correctOption && selectedOptionId === correctOption.id) {
      isCorrect = true;
      correctCount++;
    } else if (isAnswered) {
      incorrectCount++;
    } else {
      unansweredCount++;
    }

    if (q.isCritical) {
      criticalQuestionId = q.id;
      if (!isCorrect) {
        hasCriticalMistake = true;
      }
    }

    answersRecord[qid] = {
      selectedOptionId,
      isCorrect,
      isCritical: q.isCritical
    };
  }

  const score = correctCount;
  const criticalMistakeFails = profile.criticalMistakeFails ?? true;
  const passed = score >= profile.passingScore && !(criticalMistakeFails && hasCriticalMistake);

  const startedTime = new Date(session.startedAt).getTime();
  const completedTime = new Date(completedAtIso).getTime();
  const actualDurationSeconds = Math.max(0, Math.floor((completedTime - startedTime) / 1000));

  const profileSnapshot: ProfileSnapshot = {
    questionCount: profile.questionCount,
    durationMinutes: profile.durationMinutes,
    passingScore: profile.passingScore,
    criticalQuestionCount: profile.criticalQuestionCount,
    criticalMistakeFails,
    blueprint: profile.blueprint || []
  };

  return {
    id: session.examId,
    profileId: profile.id,
    title: session.title,
    fixedExamNumber: session.fixedExamNumber,
    questionBankVersionId: profile.questionBankVersionId,
    profileSnapshot,
    questionIds: session.questionIds,
    generatedAt: session.startedAt,
    startedAt: session.startedAt,
    completedAt: completedAtIso,
    allocatedDurationSeconds: session.allocatedDurationSeconds,
    actualDurationSeconds,
    score,
    totalQuestions: session.questionIds.length,
    correctCount,
    incorrectCount,
    unansweredCount,
    passed,
    hasCriticalMistake,
    criticalQuestionId,
    answers: answersRecord
  };
}

export interface SaveActiveSessionOptions {
  /**
   * - `'replace'` (mặc định): bắt đầu phiên mới hoặc cập nhật phiên hiện tại; thay thế mọi phiên cũ hơn trong cùng transaction.
   *   Nếu DB đã có phiên chưa nộp mới hơn (`startedAt` lớn hơn), coi như stale write và bỏ qua.
   * - `'update'`: chỉ cập nhật nếu phiên đang lưu trong DB khớp đúng `session.examId` (không hồi sinh phiên đã xóa/nộp hoặc ghi đè phiên mới).
   */
  mode?: 'replace' | 'update';
}

let activeSessionWriteTail: Promise<void> = Promise.resolve();

function enqueueActiveSessionOp<T>(task: () => Promise<T>): Promise<T> {
  const run = activeSessionWriteTail.then(task, task);
  activeSessionWriteTail = run.then(
    () => undefined,
    () => undefined
  );
  return run;
}

/**
 * Đợi toàn bộ các thao tác ghi/xóa activeSession đang xếp hàng hoàn tất trước khi submit.
 */
export async function flushActiveSessionWrites(): Promise<void> {
  await activeSessionWriteTail;
}

function parseSessionTimestampMs(iso: string | undefined): number {
  if (!iso) return -Infinity;
  const ms = Date.parse(iso);
  return Number.isFinite(ms) ? ms : -Infinity;
}

function compareActiveSessionsByRecency(a: ActiveExamSession, b: ActiveExamSession): number {
  if (a.isSubmitted !== b.isSubmitted) {
    return a.isSubmitted ? 1 : -1;
  }
  const aMs = parseSessionTimestampMs(a.startedAt);
  const bMs = parseSessionTimestampMs(b.startedAt);
  if (aMs !== bMs) {
    return bMs > aMs ? 1 : -1;
  }
  return b.examId.localeCompare(a.examId);
}

/**
 * Lưu ordinary active exam session nguyên tử trong một Dexie transaction:
 * - Bảo đảm tối đa 1 phiên ordinary active trong `db.activeSession` (không chạm `db.cramSessions`).
 * - Thay thế phiên cũ trong cùng transaction để nếu `put()` thất bại sẽ rollback toàn bộ, không làm mất phiên cũ.
 * - Chặn stale write cũ ghi đè hoặc xóa phiên mới hơn.
 * - Trả về `true` nếu đã lưu, `false` nếu bị bỏ qua do stale write.
 */
export async function saveActiveSession(
  session: ActiveExamSession,
  options?: SaveActiveSessionOptions
): Promise<boolean> {
  const mode = options?.mode ?? 'replace';

  return await enqueueActiveSessionOp(async () => {
    return await db.transaction('rw', db.activeSession, async () => {
      const existing = await db.activeSession.toArray();
      const sorted = [...existing].sort(compareActiveSessionsByRecency);
      const current = sorted[0];

      if (mode === 'update') {
        if (!current || current.examId !== session.examId) {
          return false;
        }
      } else if (current && current.examId !== session.examId && !current.isSubmitted) {
        const incomingMs = parseSessionTimestampMs(session.startedAt);
        const currentMs = parseSessionTimestampMs(current.startedAt);
        if (incomingMs < currentMs) {
          return false;
        }
      }

      const staleIds = existing
        .map(item => item.examId)
        .filter(id => id !== session.examId);

      if (staleIds.length > 0) {
        await db.activeSession.bulkDelete(staleIds);
      }

      await db.activeSession.put(session);
      return true;
    });
  });
}

/**
 * Khôi phục đúng 1 phiên thi đang dở theo thời gian `startedAt` mới nhất (không phụ thuộc thứ tự primary key).
 * Chính sách legacy recovery: nếu tồn tại nhiều bản ghi cũ hoặc bản ghi đã nộp còn sót trong `db.activeSession`,
 * chỉ giữ lại phiên chưa nộp mới nhất và dọn các bản ghi thừa trong một transaction nguyên tử.
 */
export async function getActiveSession(): Promise<ActiveExamSession | undefined> {
  const sessions = await db.activeSession.toArray();
  if (sessions.length === 0) return undefined;

  const resumable = sessions
    .filter(s => !s.isSubmitted)
    .sort(compareActiveSessionsByRecency);
  const chosen = resumable[0];

  if (sessions.length > 1 || (!chosen && sessions.length > 0)) {
    await enqueueActiveSessionOp(async () => {
      await db.transaction('rw', db.activeSession, async () => {
        const latestRows = await db.activeSession.toArray();
        const latestChosen = latestRows
          .filter(s => !s.isSubmitted)
          .sort(compareActiveSessionsByRecency)[0];
        const staleIds = latestRows
          .map(s => s.examId)
          .filter(id => id !== latestChosen?.examId);
        if (staleIds.length > 0) {
          await db.activeSession.bulkDelete(staleIds);
        }
      });
    });
  }

  return chosen;
}

export async function clearActiveSession(examId: string): Promise<void> {
  await enqueueActiveSessionOp(async () => {
    await db.activeSession.delete(examId);
  });
}
