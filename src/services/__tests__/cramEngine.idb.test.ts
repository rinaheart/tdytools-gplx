import './setup';
import { describe, it, expect, beforeEach, afterEach, afterAll, vi } from 'vitest';
import type { CramSession } from '../../types/cram';
import { db } from '../../db/dexie';
import {
  DEFAULT_CRAM_BUDGET,
  saveCramSession,
  loadActiveCramSession,
  abandonCramSession
} from '../cramEngine';
import { resetTestDatabase, teardownTestDatabase } from './setup';

function makeCramSession(overrides?: Partial<CramSession>): CramSession {
  return {
    id: 'cram-session-1',
    mode: 'cram-120',
    profileId: 'B_2025_TRANSITION',
    status: 'active',
    currentStage: 'critical-triage',
    stageCursor: 0,
    startedAt: '2026-12-20T10:00:00.000Z',
    deadlineAt: '2026-12-20T12:00:00.000Z',
    isPaused: false,
    totalPausedSeconds: 0,
    sessionSeed: 1000,
    exam1Seed: 1001,
    exam2Seed: 1002,
    budget: { ...DEFAULT_CRAM_BUDGET },
    stageStartedAt: '2026-12-20T10:00:00.000Z',
    triageAnsweredIds: [],
    triageMistakeIds: [],
    criticalRepairRemainingIds: ['q-19'],
    exam1MistakeIds: [],
    exam2MistakeIds: [],
    weakQuestionIds: [],
    finalCheckRemainingIds: [],
    ...overrides
  };
}

beforeEach(async () => {
  await resetTestDatabase(db);
});

afterEach(async () => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  await resetTestDatabase(db);
});

afterAll(async () => {
  await teardownTestDatabase(db);
});

describe('saveCramSession()', () => {
  it('lưu session mới và ghi đè khi cùng ID', async () => {
    const s1 = makeCramSession({ id: 'cram-1', stageCursor: 2 });
    await saveCramSession(s1);

    expect(await db.cramSessions.count()).toBe(1);
    expect(await db.cramSessions.get('cram-1')).toEqual(s1);

    const s1Updated = makeCramSession({ id: 'cram-1', stageCursor: 15, currentStage: 'critical-repair' });
    await saveCramSession(s1Updated);

    expect(await db.cramSessions.count()).toBe(1);
    expect(await db.cramSessions.get('cram-1')).toEqual(s1Updated);
  });

  it('bắt lỗi và ghi console.error khi ghi IndexedDB thất bại (không reject ra ngoài)', async () => {
    const err = new Error('Simulated cram put failure');
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.spyOn(db.cramSessions, 'put').mockRejectedValueOnce(err);

    await expect(saveCramSession(makeCramSession())).resolves.toBeUndefined();
    expect(errorSpy).toHaveBeenCalledTimes(1);
    expect(errorSpy).toHaveBeenCalledWith('Failed to save cram session to Dexie:', err);
  });
});

describe('loadActiveCramSession()', () => {
  it('trả về null khi không có session nào hoặc chỉ có session không active', async () => {
    expect(await loadActiveCramSession()).toBeNull();

    await saveCramSession(makeCramSession({ id: 'cram-done', status: 'completed' }));
    await saveCramSession(makeCramSession({ id: 'cram-abandoned', status: 'abandoned' }));
    await saveCramSession(makeCramSession({ id: 'cram-expired', status: 'expired' }));

    expect(await loadActiveCramSession()).toBeNull();
  });

  it('trả về đúng session active duy nhất khi chưa hết deadline', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-20T11:00:00.000Z'));

    const active = makeCramSession({
      id: 'cram-active',
      startedAt: '2026-12-20T10:00:00.000Z',
      deadlineAt: '2026-12-20T12:00:00.000Z'
    });
    await saveCramSession(active);

    const loaded = await loadActiveCramSession();
    expect(loaded).toEqual(active);
    expect((await db.cramSessions.get('cram-active'))?.status).toBe('active');
  });

  it('chọn session active có startedAt mới nhất khi có nhiều session active', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-20T11:30:00.000Z'));

    const older = makeCramSession({
      id: 'cram-a-old', // khóa chính nhỏ hơn để xác nhận sort theo startedAt chứ không phải id
      startedAt: '2026-12-20T09:00:00.000Z',
      deadlineAt: '2026-12-20T13:00:00.000Z'
    });
    const newest = makeCramSession({
      id: 'cram-z-new',
      startedAt: '2026-12-20T11:00:00.000Z',
      deadlineAt: '2026-12-20T13:00:00.000Z'
    });
    const middle = makeCramSession({
      id: 'cram-m-mid',
      startedAt: '2026-12-20T10:00:00.000Z',
      deadlineAt: '2026-12-20T13:00:00.000Z'
    });

    await saveCramSession(older);
    await saveCramSession(newest);
    await saveCramSession(middle);

    const loaded = await loadActiveCramSession();
    expect(loaded?.id).toBe('cram-z-new');
    expect(loaded?.startedAt).toBe('2026-12-20T11:00:00.000Z');
  });

  it('tự động chuyển trạng thái expired, gán completedAt và lưu lại DB khi quá deadline và chưa pause', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-20T12:00:01.000Z'));

    const overdue = makeCramSession({
      id: 'cram-overdue',
      status: 'active',
      isPaused: false,
      startedAt: '2026-12-20T10:00:00.000Z',
      deadlineAt: '2026-12-20T12:00:00.000Z'
    });
    await saveCramSession(overdue);

    const loaded = await loadActiveCramSession();
    expect(loaded?.status).toBe('expired');
    expect(loaded?.completedAt).toBe('2026-12-20T12:00:01.000Z');

    const persisted = await db.cramSessions.get('cram-overdue');
    expect(persisted?.status).toBe('expired');
    expect(persisted?.completedAt).toBe('2026-12-20T12:00:01.000Z');
  });

  it('không tự động chuyển expired nếu session đã quá deadline nhưng đang pause', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-20T15:00:00.000Z'));

    const pausedOverdue = makeCramSession({
      id: 'cram-paused-overdue',
      status: 'active',
      isPaused: true,
      pausedAt: '2026-12-20T11:00:00.000Z',
      startedAt: '2026-12-20T10:00:00.000Z',
      deadlineAt: '2026-12-20T12:00:00.000Z'
    });
    await saveCramSession(pausedOverdue);

    const loaded = await loadActiveCramSession();
    expect(loaded?.status).toBe('active');
    expect(loaded?.completedAt).toBeUndefined();
    expect((await db.cramSessions.get('cram-paused-overdue'))?.status).toBe('active');
  });

  it('bắt lỗi, ghi console.error và trả về null khi truy vấn IndexedDB thất bại', async () => {
    const err = new Error('Simulated cram query failure');
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.spyOn(db.cramSessions, 'where').mockImplementationOnce(() => {
      throw err;
    });

    const loaded = await loadActiveCramSession();
    expect(loaded).toBeNull();
    expect(errorSpy).toHaveBeenCalledTimes(1);
    expect(errorSpy).toHaveBeenCalledWith('Failed to load active cram session:', err);
  });
});

describe('abandonCramSession()', () => {
  it('chuyển trạng thái sang abandoned, gán completedAt, lưu DB và không mutate object đầu vào', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-20T10:45:00.000Z'));

    const session = makeCramSession({ id: 'cram-to-abandon', status: 'active' });
    const snapshot = structuredClone(session);
    await saveCramSession(session);

    await abandonCramSession(session);

    expect(session).toEqual(snapshot);
    const persisted = await db.cramSessions.get('cram-to-abandon');
    expect(persisted?.status).toBe('abandoned');
    expect(persisted?.completedAt).toBe('2026-12-20T10:45:00.000Z');
  });

  it('nuốt lỗi và ghi console.error (kế thừa saveCramSession) khi lưu trạng thái abandoned thất bại', async () => {
    const err = new Error('Simulated abandon write failure');
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.spyOn(db.cramSessions, 'put').mockRejectedValueOnce(err);

    await expect(abandonCramSession(makeCramSession({ id: 'cram-abandon-err' }))).resolves.toBeUndefined();
    expect(errorSpy).toHaveBeenCalledTimes(1);
    expect(errorSpy).toHaveBeenCalledWith('Failed to save cram session to Dexie:', err);
  });
});
