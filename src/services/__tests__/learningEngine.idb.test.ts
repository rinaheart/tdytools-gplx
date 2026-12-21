import './setup';
import { describe, it, expect, beforeEach, afterEach, afterAll, vi } from 'vitest';
import type { UserProgressItem } from '../../types/quiz';
import { db } from '../../db/dexie';
import { createDefaultProgress, toggleBookmark } from '../learningEngine';
import { resetTestDatabase, teardownTestDatabase } from './setup';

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

describe('toggleBookmark() — IndexedDB', () => {
  it('tạo progress mặc định và bật bookmark cho câu hỏi chưa có progress', async () => {
    const result = await toggleBookmark('q-10');

    expect(result).toBe(true);
    expect(await db.progress.get('q-10')).toEqual({
      ...createDefaultProgress('q-10'),
      isBookmarked: true
    });
  });

  it('toggle lần hai tắt bookmark về false và giữ nguyên bản ghi trong DB', async () => {
    const first = await toggleBookmark('q-11');
    const second = await toggleBookmark('q-11');

    expect(first).toBe(true);
    expect(second).toBe(false);
    expect(await db.progress.get('q-11')).toEqual({
      ...createDefaultProgress('q-11'),
      isBookmarked: false
    });
  });

  it('giữ nguyên toàn bộ thuộc tính progress hiện có khi bật/tắt bookmark', async () => {
    const existing: UserProgressItem = {
      ...createDefaultProgress('q-12'),
      attempts: 5,
      correctCount: 4,
      incorrectCount: 1,
      consecutiveCorrect: 2,
      consecutiveIncorrect: 0,
      status: 'mastered',
      isBookmarked: false,
      firstAttemptAt: '2026-12-01T08:00:00.000Z',
      lastAttemptAt: '2026-12-10T09:00:00.000Z',
      lastCorrectAt: '2026-12-10T09:00:00.000Z'
    };
    await db.progress.put(existing);

    expect(await toggleBookmark('q-12')).toBe(true);
    expect(await db.progress.get('q-12')).toEqual({ ...existing, isBookmarked: true });

    expect(await toggleBookmark('q-12')).toBe(false);
    expect(await db.progress.get('q-12')).toEqual({ ...existing, isBookmarked: false });
  });

  it('không làm thay đổi progress của các câu hỏi khác', async () => {
    const other: UserProgressItem = {
      ...createDefaultProgress('q-99'),
      attempts: 2,
      correctCount: 1,
      incorrectCount: 1,
      status: 'review',
      isBookmarked: true
    };
    await db.progress.put(other);

    await toggleBookmark('q-100');

    expect(await db.progress.get('q-99')).toEqual(other);
    expect((await db.progress.get('q-100'))?.isBookmarked).toBe(true);
    expect(await db.progress.count()).toBe(2);
  });

  it('lan truyền lỗi khi đọc hoặc ghi IndexedDB thất bại (không nuốt lỗi nội bộ)', async () => {
    vi.spyOn(db.progress, 'get').mockRejectedValueOnce(new Error('Simulated IDB read failure'));
    await expect(toggleBookmark('q-err-read')).rejects.toThrow('Simulated IDB read failure');

    vi.spyOn(db.progress, 'put').mockRejectedValueOnce(new Error('Simulated IDB write failure'));
    await expect(toggleBookmark('q-err-write')).rejects.toThrow('Simulated IDB write failure');
  });
});
