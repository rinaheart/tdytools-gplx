import './setup';
import { describe, it, expect, beforeEach, afterEach, afterAll, vi } from 'vitest';
import type { ActiveExamSession } from '../../types/quiz';
import { db } from '../../db/dexie';
import {
  saveActiveSession,
  getActiveSession,
  clearActiveSession
} from '../examEngine';
import { resetTestDatabase, teardownTestDatabase } from './setup';

function makeActiveSession(
  examId: string,
  startedAt: string,
  answers: Record<string, number | undefined> = {}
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

describe('examEngine async IndexedDB helpers', () => {
  it('trả về undefined khi chưa có activeSession trong DB', async () => {
    expect(await getActiveSession()).toBeUndefined();
    expect(await db.activeSession.count()).toBe(0);
  });

  it('lưu, đọc lại và cập nhật đúng session khi cùng examId', async () => {
    const s1 = makeActiveSession('exam-100', '2026-12-20T10:00:00.000Z', { 'q-1': 1 });
    await saveActiveSession(s1);

    expect(await db.activeSession.count()).toBe(1);
    expect(await getActiveSession()).toEqual(s1);

    const s1Updated = makeActiveSession('exam-100', '2026-12-20T10:00:00.000Z', { 'q-1': 1, 'q-2': 2 });
    await saveActiveSession(s1Updated);

    expect(await db.activeSession.count()).toBe(1);
    expect(await getActiveSession()).toEqual(s1Updated);
  });

  it('xóa đúng session theo examId', async () => {
    const s1 = makeActiveSession('exam-del', '2026-12-20T10:00:00.000Z');
    await saveActiveSession(s1);

    await clearActiveSession('exam-del');

    expect(await db.activeSession.count()).toBe(0);
    expect(await getActiveSession()).toBeUndefined();
  });

  /**
   * CHARACTERIZATION TEST (AUD-05):
   * `saveActiveSession` dùng `db.activeSession.put(session)` theo khóa chính `examId`
   * mà không xóa bản ghi cũ; `getActiveSession` lấy `sessions[0]` (theo thứ tự khóa chính
   * tăng dần trong IndexedDB, KHÔNG phải theo `startedAt`).
   */
  it('[characterization AUD-05] lưu nhiều examId giữ lại bản ghi cũ và getActiveSession() có thể trả về session cũ hơn', async () => {
    const olderSession = makeActiveSession('exam-2025-old', '2026-12-19T08:00:00.000Z', { 'q-1': 1 });
    const newerSession = makeActiveSession('exam-2026-new', '2026-12-20T10:00:00.000Z', { 'q-1': 2 });

    await saveActiveSession(olderSession);
    await saveActiveSession(newerSession);

    expect(await db.activeSession.count()).toBe(2);

    // IndexedDB sắp xếp primary key tăng dần: 'exam-2025-old' < 'exam-2026-new'
    const loaded = await getActiveSession();
    expect(loaded?.examId).toBe('exam-2025-old');
    expect(loaded?.startedAt).toBe('2026-12-19T08:00:00.000Z');

    // Xóa session mới vẫn còn sót session cũ
    await clearActiveSession('exam-2026-new');
    expect(await db.activeSession.count()).toBe(1);
    expect((await getActiveSession())?.examId).toBe('exam-2025-old');
  });

  it('[characterization AUD-05] thứ tự trả về phụ thuộc chuỗi examId (không phụ thuộc thứ tự ghi)', async () => {
    const firstSaved = makeActiveSession('exam-z', '2026-12-20T09:00:00.000Z');
    const secondSaved = makeActiveSession('exam-a', '2026-12-20T10:00:00.000Z');

    await saveActiveSession(firstSaved);
    await saveActiveSession(secondSaved);

    expect((await getActiveSession())?.examId).toBe('exam-a');
  });

  it('lan truyền lỗi khi thao tác ghi IndexedDB thất bại (không nuốt lỗi nội bộ)', async () => {
    const quotaError = new Error('QuotaExceededError simulated');
    vi.spyOn(db.activeSession, 'put').mockRejectedValueOnce(quotaError);

    await expect(
      saveActiveSession(makeActiveSession('exam-err', '2026-12-20T10:00:00.000Z'))
    ).rejects.toThrow('QuotaExceededError simulated');
  });
});
