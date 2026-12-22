import type { QuestionStatus } from '../types/quiz';

export interface PracticeFilterKeyInput {
  chapterId?: number;
  status?: QuestionStatus | 'all';
  criticalOnly?: boolean;
  bookmarkedOnly?: boolean;
}

export interface SavedQuestionPosition {
  questionId: string;
  index: number;
}

export interface PositionStorageLike {
  getItem: (key: string) => string | null;
  setItem: (key: string, value: string) => void;
}

const STORAGE_KEY = 'gplx_ui_positions_v1';
const MAX_STORED_KEYS = 32;

export function getPracticeFilterKey(filter: PracticeFilterKeyInput): string {
  const ch = filter.chapterId !== undefined ? String(filter.chapterId) : 'all';
  const crit = filter.criticalOnly ? '1' : '0';
  const bm = filter.bookmarkedOnly ? '1' : '0';
  const st = filter.status ?? 'all';
  return `practice:ch=${ch}|crit=${crit}|bm=${bm}|st=${st}`;
}

export function getReviewFilterKey(includeUnseenCritical: boolean): string {
  return `review:unseen=${includeUnseenCritical ? '1' : '0'}`;
}

/**
 * Khôi phục chỉ số hợp lệ cho một danh sách câu hỏi dựa trên vị trí đã lưu:
 * 1. Ưu tiên khớp chính xác `questionId` (an toàn khi danh sách thêm/bớt phần tử ở phía trước).
 * 2. Nếu câu đó không còn thuộc bộ lọc (vd vừa trả lời ở bộ lọc "Chưa học"), clamp `index` vào phạm vi hợp lệ.
 * 3. Trả về 0 nếu danh sách rỗng hoặc chưa có vị trí đã lưu.
 */
export function resolveRestoredIndex(
  orderedQuestionIds: readonly string[],
  saved?: SavedQuestionPosition | null
): number {
  if (orderedQuestionIds.length === 0 || !saved) return 0;

  if (saved.questionId) {
    const exactIndex = orderedQuestionIds.indexOf(saved.questionId);
    if (exactIndex !== -1) {
      return exactIndex;
    }
  }

  if (!Number.isFinite(saved.index)) return 0;
  return Math.max(0, Math.min(orderedQuestionIds.length - 1, Math.floor(saved.index)));
}

export interface PositionStore {
  get: (filterKey: string) => SavedQuestionPosition | undefined;
  set: (filterKey: string, position: SavedQuestionPosition) => void;
  clear: (filterKey?: string) => void;
}

function isValidSavedPosition(value: unknown): value is SavedQuestionPosition {
  if (!value || typeof value !== 'object') return false;
  const candidate = value as Record<string, unknown>;
  return (
    typeof candidate.questionId === 'string' &&
    candidate.questionId.length > 0 &&
    typeof candidate.index === 'number' &&
    Number.isFinite(candidate.index) &&
    candidate.index >= 0
  );
}

export function createPositionStore(storage?: PositionStorageLike | null): PositionStore {
  const memoryMap = new Map<string, SavedQuestionPosition>();

  const getStorage = (): PositionStorageLike | null => {
    if (storage !== undefined) return storage;
    try {
      return typeof window !== 'undefined' ? window.sessionStorage : null;
    } catch {
      return null;
    }
  };

  const hydrate = () => {
    if (memoryMap.size > 0) return;
    const store = getStorage();
    if (!store) return;
    try {
      const raw = store.getItem(STORAGE_KEY);
      if (!raw) return;
      const parsed: unknown = JSON.parse(raw);
      if (!parsed || typeof parsed !== 'object') return;
      for (const [k, v] of Object.entries(parsed as Record<string, unknown>)) {
        if (isValidSavedPosition(v)) {
          memoryMap.set(k, {
            questionId: v.questionId,
            index: Math.floor(v.index)
          });
        }
      }
    } catch {
      // Bỏ qua nếu sessionStorage bị vô hiệu hóa hoặc dữ liệu hỏng
    }
  };

  const persist = () => {
    const store = getStorage();
    if (!store) return;
    try {
      const serialized: Record<string, SavedQuestionPosition> = {};
      for (const [k, v] of memoryMap.entries()) {
        serialized[k] = v;
      }
      store.setItem(STORAGE_KEY, JSON.stringify(serialized));
    } catch {
      // Không làm gián đoạn trải nghiệm UI nếu hết quota sessionStorage
    }
  };

  const get = (filterKey: string): SavedQuestionPosition | undefined => {
    hydrate();
    return memoryMap.get(filterKey);
  };

  const set = (filterKey: string, position: SavedQuestionPosition) => {
    hydrate();
    if (!isValidSavedPosition(position)) return;

    // Refresh recency ordering & bound size
    memoryMap.delete(filterKey);
    memoryMap.set(filterKey, {
      questionId: position.questionId,
      index: Math.floor(position.index)
    });

    while (memoryMap.size > MAX_STORED_KEYS) {
      const oldestKey = memoryMap.keys().next().value;
      if (oldestKey === undefined) break;
      memoryMap.delete(oldestKey);
    }

    persist();
  };

  const clear = (filterKey?: string) => {
    hydrate();
    if (filterKey !== undefined) {
      memoryMap.delete(filterKey);
    } else {
      memoryMap.clear();
    }
    persist();
  };

  return { get, set, clear };
}

export const practicePositionStore = createPositionStore();
