import { describe, expect, it } from 'vitest';
import {
  createPositionStore,
  getPracticeFilterKey,
  getReviewFilterKey,
  resolveRestoredIndex,
  type PositionStorageLike
} from '../practicePosition';

function createMockStorage(): PositionStorageLike & { dump: () => Record<string, string> } {
  const data = new Map<string, string>();
  return {
    getItem: (k: string) => data.get(k) ?? null,
    setItem: (k: string, v: string) => {
      data.set(k, v);
    },
    dump: () => Object.fromEntries(data.entries())
  };
}

describe('practicePosition (AUD-11 restore currentIndex per filter)', () => {
  it('generates distinct canonical keys per filter combination without leaking across filters', () => {
    const kAll = getPracticeFilterKey({ status: 'all' });
    const kCh1 = getPracticeFilterKey({ chapterId: 1, status: 'all' });
    const kCh2 = getPracticeFilterKey({ chapterId: 2, status: 'all' });
    const kCrit = getPracticeFilterKey({ criticalOnly: true, status: 'all' });
    const kCh1Crit = getPracticeFilterKey({ chapterId: 1, criticalOnly: true, status: 'all' });
    const kUnseen = getPracticeFilterKey({ status: 'unseen' });
    const kBookmarked = getPracticeFilterKey({ bookmarkedOnly: true, status: 'all' });

    const unique = new Set([kAll, kCh1, kCh2, kCrit, kCh1Crit, kUnseen, kBookmarked]);
    expect(unique.size).toBe(7);

    // Equivalent filter shapes produce identical keys
    expect(getPracticeFilterKey({})).toBe(kAll);
    expect(getPracticeFilterKey({ chapterId: undefined, criticalOnly: false, bookmarkedOnly: false, status: 'all' })).toBe(kAll);

    expect(getReviewFilterKey(false)).not.toBe(getReviewFilterKey(true));
  });

  it('restores exact questionId even if the filtered list shifts or reorders', () => {
    const ids = ['q10', 'q11', 'q12', 'q13', 'q14'];
    // User was at q13 (originally index 4 before an earlier item was removed)
    expect(resolveRestoredIndex(ids, { questionId: 'q13', index: 4 })).toBe(3);
  });

  it('safely clamps saved index when saved questionId is no longer in the filtered list', () => {
    const remainingIds = ['q1', 'q2', 'q3'];
    // q99 was removed from "unseen" filter; saved index 5 clamps to last valid index 2
    expect(resolveRestoredIndex(remainingIds, { questionId: 'q99', index: 5 })).toBe(2);
    // Saved index 1 stays at 1 (the next item in list)
    expect(resolveRestoredIndex(remainingIds, { questionId: 'q99', index: 1 })).toBe(1);
    // Empty list always returns 0
    expect(resolveRestoredIndex([], { questionId: 'q1', index: 3 })).toBe(0);
    // Undefined saved position returns 0
    expect(resolveRestoredIndex(remainingIds, undefined)).toBe(0);
  });

  it('persists separate positions per filter across store reloads and survives broken storage', () => {
    const storage = createMockStorage();
    const store1 = createPositionStore(storage);

    const kCh1 = getPracticeFilterKey({ chapterId: 1, status: 'all' });
    const kCh5 = getPracticeFilterKey({ chapterId: 5, status: 'all' });

    store1.set(kCh1, { questionId: 'q12', index: 11 });
    store1.set(kCh5, { questionId: 'q310', index: 9 });

    // Simulate returning to PracticeView (new store reading same sessionStorage)
    const store2 = createPositionStore(storage);
    expect(store2.get(kCh1)).toEqual({ questionId: 'q12', index: 11 });
    expect(store2.get(kCh5)).toEqual({ questionId: 'q310', index: 9 });

    // Broken storage (private mode / quota error) falls back cleanly to memory
    const throwingStorage: PositionStorageLike = {
      getItem: () => {
        throw new Error('SecurityError');
      },
      setItem: () => {
        throw new Error('QuotaExceededError');
      }
    };
    const safeStore = createPositionStore(throwingStorage);
    safeStore.set(kCh1, { questionId: 'q5', index: 4 });
    expect(safeStore.get(kCh1)).toEqual({ questionId: 'q5', index: 4 });
  });
});
