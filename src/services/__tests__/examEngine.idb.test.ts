import './setup';
import { describe, it, expect, beforeEach, afterEach, afterAll, vi } from 'vitest';
import type { ActiveExamSession } from '../../types/quiz';
import type { CramSession } from '../../types/cram';
import { db } from '../../db/dexie';
import {
  saveActiveSession,
  getActiveSession,
  clearActiveSession,
  flushActiveSessionWrites
} from '../examEngine';
import { DEFAULT_CRAM_BUDGET } from '../cramEngine';
import { resetTestDatabase, teardownTestDatabase } from './setup';

function makeActiveSession(
  examId: string,
  startedAt: string,
  answers: Record<string, number | undefined> = {},
  overrides?: Partial<ActiveExamSession>
): ActiveExamSession {
  return {
    examId,
    profileId: 'B_2025_TRANSITION',
    title: `Đề thi ${examId}`,
    questionBankVersionId: 'QB_600_2025',
    questionIds: ['q-1', 'q-2', 'q-3'],
    startedAt,
    allocatedDurationSeconds: 1200,
    answers,
    isSubmitted: false,
    ...overrides
  };
}

function makeCramSessionStub(id = 'cram-independent'): CramSession {
  return {
    id,
    mode: 'cram-120',
    profileId: 'B_2025_TRANSITION',
    status: 'active',
    currentStage: 'critical-triage',
    stageCursor: 0,
    startedAt: '2026-12-20T09:00:00.000Z',
    deadlineAt: '2026-12-20T11:00:00.000Z',
    isPaused: false,
    totalPausedSeconds: 0,
    sessionSeed: 100,
    exam1Seed: 101,
    exam2Seed: 102,
    budget: { ...DEFAULT_CRAM_BUDGET },
    stageStartedAt: '2026-12-20T09:00:00.000Z',
    triageAnsweredIds: [],
    triageMistakeIds: [],
    criticalRepairRemainingIds: ['q-19'],
    exam1MistakeIds: [],
    exam2MistakeIds: [],
    weakQuestionIds: [],
    finalCheckRemainingIds: []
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

describe('examEngine async IndexedDB helpers (AUD-05)', () => {
  it('trả về undefined khi chưa có activeSession trong DB', async () => {
    expect(await getActiveSession()).toBeUndefined();
    expect(await db.activeSession.count()).toBe(0);
  });

  it('lưu, đọc lại và cập nhật cùng examId bảo toàn đầy đủ answers và flaggedQuestionIds', async () => {
    const s1 = makeActiveSession(
      'exam-100',
      '2026-12-20T10:00:00.000Z',
      { 'q-1': 1 },
      { flaggedQuestionIds: ['q-1'] }
    );
    expect(await saveActiveSession(s1)).toBe(true);

    expect(await db.activeSession.count()).toBe(1);
    expect(await getActiveSession()).toEqual(s1);

    const s1Updated = makeActiveSession(
      'exam-100',
      '2026-12-20T10:00:00.000Z',
      { 'q-1': 1, 'q-2': 2 },
      { flaggedQuestionIds: ['q-1', 'q-3'] }
    );
    expect(await saveActiveSession(s1Updated, { mode: 'update' })).toBe(true);

    expect(await db.activeSession.count()).toBe(1);
    expect(await getActiveSession()).toEqual(s1Updated);
  });

  it('[AUD-05] tạo đề mới thay thế session cũ trong cùng transaction, DB còn đúng 1 session và không chạm cramSessions', async () => {
    const cram = makeCramSessionStub();
    await db.cramSessions.put(cram);

    const olderSession = makeActiveSession('exam-2025-old', '2026-12-19T08:00:00.000Z', { 'q-1': 1 });
    const newerSession = makeActiveSession('exam-2026-new', '2026-12-20T10:00:00.000Z', { 'q-1': 2 });

    expect(await saveActiveSession(olderSession)).toBe(true);
    expect(await saveActiveSession(newerSession)).toBe(true);

    expect(await db.activeSession.count()).toBe(1);
    const loaded = await getActiveSession();
    expect(loaded).toEqual(newerSession);
    expect(await db.activeSession.get('exam-2025-old')).toBeUndefined();

    // Cram-120 phải hoàn toàn độc lập
    expect(await db.cramSessions.get(cram.id)).toEqual(cram);
  });

  it('[AUD-05] rollback toàn bộ nếu put() thất bại khi thay thế session cũ (không làm mất session cũ)', async () => {
    const existing = makeActiveSession('exam-keep', '2026-12-20T09:00:00.000Z', { 'q-1': 1 });
    await saveActiveSession(existing);

    const quotaError = Object.assign(new Error('QuotaExceededError simulated'), {
      name: 'QuotaExceededError'
    });
    vi.spyOn(db.activeSession, 'put').mockRejectedValueOnce(quotaError);

    const replacement = makeActiveSession('exam-new-fail', '2026-12-20T10:00:00.000Z');
    await expect(saveActiveSession(replacement)).rejects.toThrow('QuotaExceededError simulated');

    // Session cũ vẫn nguyên vẹn vì transaction rollback
    expect(await db.activeSession.count()).toBe(1);
    expect(await getActiveSession()).toEqual(existing);
  });

  it('[AUD-05] stale write đến trễ không ghi đè hoặc xóa session mới hơn (cả mode update và replace)', async () => {
    const newer = makeActiveSession('exam-new', '2026-12-20T10:00:00.000Z', { 'q-2': 2 });
    const staleOld = makeActiveSession('exam-old', '2026-12-20T09:00:00.000Z', { 'q-1': 1 });

    await saveActiveSession(newer);

    // 1. Stale update từ exam-old bị bỏ qua
    expect(await saveActiveSession(staleOld, { mode: 'update' })).toBe(false);
    // 2. Stale replace có startedAt cũ hơn bị bỏ qua
    expect(await saveActiveSession(staleOld, { mode: 'replace' })).toBe(false);

    expect(await db.activeSession.count()).toBe(1);
    expect(await getActiveSession()).toEqual(newer);

    // 3. Update sau khi session đã bị xóa không hồi sinh session cũ
    await clearActiveSession('exam-new');
    expect(await saveActiveSession(newer, { mode: 'update' })).toBe(false);
    expect(await db.activeSession.count()).toBe(0);
  });

  it('[AUD-05] tuần tự hóa ghi liên tiếp cùng examId theo đúng thứ tự gọi và hỗ trợ flushActiveSessionWrites()', async () => {
    const s0 = makeActiveSession('exam-seq', '2026-12-20T10:00:00.000Z', {});
    await saveActiveSession(s0);

    const p1 = saveActiveSession(
      makeActiveSession('exam-seq', '2026-12-20T10:00:00.000Z', { 'q-1': 1 }),
      { mode: 'update' }
    );
    const p2 = saveActiveSession(
      makeActiveSession('exam-seq', '2026-12-20T10:00:00.000Z', { 'q-1': 1, 'q-2': 2 }, { flaggedQuestionIds: ['q-2'] }),
      { mode: 'update' }
    );
    const p3 = saveActiveSession(
      makeActiveSession('exam-seq', '2026-12-20T10:00:00.000Z', { 'q-1': 1, 'q-2': 2, 'q-3': 3 }, { flaggedQuestionIds: ['q-2'] }),
      { mode: 'update' }
    );

    await flushActiveSessionWrites();
    expect(await Promise.all([p1, p2, p3])).toEqual([true, true, true]);

    const finalSession = await getActiveSession();
    expect(finalSession?.answers).toEqual({ 'q-1': 1, 'q-2': 2, 'q-3': 3 });
    expect(finalSession?.flaggedQuestionIds).toEqual(['q-2']);
  });

  it('[AUD-05] getActiveSession() khôi phục đúng phiên mới nhất theo startedAt từ DB legacy nhiều dòng và dọn bản ghi thừa', async () => {
    // Seed trực tiếp 3 dòng legacy vào IndexedDB (bỏ qua saveActiveSession để mô phỏng DB từ phiên bản cũ)
    const legacyOld = makeActiveSession('exam-a-old', '2026-12-19T08:00:00.000Z', { 'q-1': 1 });
    const legacyNewest = makeActiveSession('exam-z-new', '2026-12-20T10:00:00.000Z', { 'q-2': 2 });
    const legacySubmitted = makeActiveSession('exam-m-sub', '2026-12-20T12:00:00.000Z', {}, { isSubmitted: true });

    await db.activeSession.bulkPut([legacyOld, legacyNewest, legacySubmitted]);
    expect(await db.activeSession.count()).toBe(3);

    // Chọn đúng phiên chưa nộp có startedAt mới nhất ('exam-z-new'), không phụ thuộc khóa chính 'exam-a-old'
    const recovered = await getActiveSession();
    expect(recovered).toEqual(legacyNewest);

    // Legacy cleanup dọn sạch 2 dòng thừa
    expect(await db.activeSession.count()).toBe(1);
    expect(await db.activeSession.get('exam-z-new')).toEqual(legacyNewest);
  });

  it('[AUD-05] getActiveSession() xử lý tie-breaker deterministic và dọn bản ghi chỉ còn isSubmitted=true', async () => {
    // Cùng startedAt hoặc timestamp không hợp lệ -> tie-breaker theo examId giảm dần
    const sA = makeActiveSession('exam-a', 'invalid-date');
    const sB = makeActiveSession('exam-b', 'invalid-date');
    await db.activeSession.bulkPut([sA, sB]);

    const picked = await getActiveSession();
    expect(picked?.examId).toBe('exam-b');
    expect(await db.activeSession.count()).toBe(1);

    // Chỉ còn bản ghi isSubmitted=true -> trả về undefined và dọn sạch
    await db.activeSession.clear();
    await db.activeSession.put(makeActiveSession('exam-done', '2026-12-20T10:00:00.000Z', {}, { isSubmitted: true }));
    expect(await getActiveSession()).toBeUndefined();
    expect(await db.activeSession.count()).toBe(0);

    // Khi DB legacy chứa đồng thời bản ghi đã nộp (mới hơn) và chưa nộp (cũ hơn),
    // saveActiveSession vẫn chọn đúng bản ghi chưa nộp làm current và thay thế dọn sạch cả 2
    const legacySubmitted = makeActiveSession('exam-sub', '2026-12-20T12:00:00.000Z', {}, { isSubmitted: true });
    const legacyActive = makeActiveSession('exam-act', '2026-12-20T09:00:00.000Z', {}, { isSubmitted: false });
    await db.activeSession.bulkPut([legacySubmitted, legacyActive]);
    const fresh = makeActiveSession('exam-fresh', '2026-12-20T10:00:00.000Z');
    expect(await saveActiveSession(fresh)).toBe(true);
    expect(await db.activeSession.count()).toBe(1);
    expect(await getActiveSession()).toEqual(fresh);
  });

  it('[AUD-05] clearActiveSession(examId) chỉ xóa đúng session được yêu cầu', async () => {
    const s1 = makeActiveSession('exam-keep-me', '2026-12-20T10:00:00.000Z');
    await saveActiveSession(s1);

    // Xóa một ID khác không ảnh hưởng session hiện tại
    await clearActiveSession('exam-other-id');
    expect(await db.activeSession.count()).toBe(1);
    expect(await getActiveSession()).toEqual(s1);

    // Xóa đúng ID
    await clearActiveSession('exam-keep-me');
    expect(await db.activeSession.count()).toBe(0);
    expect(await getActiveSession()).toBeUndefined();
  });

  it('lan truyền lỗi khi thao tác ghi IndexedDB thất bại (không nuốt lỗi nội bộ)', async () => {
    const quotaError = new Error('QuotaExceededError simulated');
    vi.spyOn(db.activeSession, 'put').mockRejectedValueOnce(quotaError);

    await expect(
      saveActiveSession(makeActiveSession('exam-err', '2026-12-20T10:00:00.000Z'))
    ).rejects.toThrow('QuotaExceededError simulated');
  });
});
