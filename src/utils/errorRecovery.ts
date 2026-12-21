export type RenderErrorCategory = 'chunk-load' | 'render';

export const RELOAD_GUARD_KEY = 'tdy_eb_reload_guard_v1';
export const MAX_IN_PLACE_RETRIES = 2;
export const MAX_RELOAD_ATTEMPTS = 2;
export const RELOAD_WINDOW_MS = 60_000;

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export interface ReloadGuardState {
  count: number;
  windowStartMs: number;
}

const CHUNK_ERROR_PATTERNS: readonly RegExp[] = [
  /failed to fetch dynamically imported module/i,
  /importing a module script failed/i,
  /error loading dynamically imported module/i,
  /loading chunk [\w-]+ failed/i,
  /loading css chunk [\w-]+ failed/i,
  /unable to preload css/i
];

export function classifyRenderError(error: unknown): RenderErrorCategory {
  if (!error) return 'render';

  const errObj = error as { name?: unknown; message?: unknown };
  const name = typeof errObj.name === 'string' ? errObj.name : '';
  const message =
    typeof errObj.message === 'string'
      ? errObj.message
      : typeof error === 'string'
        ? error
        : '';

  if (name === 'ChunkLoadError') {
    return 'chunk-load';
  }

  for (const pattern of CHUNK_ERROR_PATTERNS) {
    if (pattern.test(message)) {
      return 'chunk-load';
    }
  }

  return 'render';
}

export function getReloadGuardState(
  storage: StorageLike | null,
  nowMs: number = Date.now()
): ReloadGuardState {
  if (!storage) {
    return { count: 0, windowStartMs: nowMs };
  }

  try {
    const raw = storage.getItem(RELOAD_GUARD_KEY);
    if (!raw) {
      return { count: 0, windowStartMs: nowMs };
    }
    const parsed = JSON.parse(raw) as Partial<ReloadGuardState>;
    const count =
      typeof parsed.count === 'number' && Number.isInteger(parsed.count) && parsed.count >= 0
        ? parsed.count
        : 0;
    const windowStartMs =
      typeof parsed.windowStartMs === 'number' && Number.isFinite(parsed.windowStartMs)
        ? parsed.windowStartMs
        : nowMs;

    if (nowMs - windowStartMs > RELOAD_WINDOW_MS || nowMs < windowStartMs) {
      return { count: 0, windowStartMs: nowMs };
    }
    return { count, windowStartMs };
  } catch {
    return { count: 0, windowStartMs: nowMs };
  }
}

export function canReloadSafely(
  storage: StorageLike | null,
  nowMs: number = Date.now()
): boolean {
  const state = getReloadGuardState(storage, nowMs);
  return state.count < MAX_RELOAD_ATTEMPTS;
}

export function recordReloadAttempt(
  storage: StorageLike | null,
  nowMs: number = Date.now()
): { allowed: boolean; count: number; remaining: number } {
  const state = getReloadGuardState(storage, nowMs);
  if (state.count >= MAX_RELOAD_ATTEMPTS) {
    return { allowed: false, count: state.count, remaining: 0 };
  }

  const nextState: ReloadGuardState = {
    count: state.count + 1,
    windowStartMs: state.count === 0 ? nowMs : state.windowStartMs
  };

  if (storage) {
    try {
      storage.setItem(RELOAD_GUARD_KEY, JSON.stringify(nextState));
    } catch {
      /* Bỏ qua lỗi ghi sessionStorage (vd chế độ riêng tư) */
    }
  }

  return {
    allowed: true,
    count: nextState.count,
    remaining: Math.max(0, MAX_RELOAD_ATTEMPTS - nextState.count)
  };
}

export function sanitizeErrorForLog(
  error: unknown,
  scope: string
): { scope: string; category: RenderErrorCategory; name: string; message: string } {
  const errObj = (error && typeof error === 'object' ? error : {}) as {
    name?: unknown;
    message?: unknown;
  };
  const name = typeof errObj.name === 'string' && errObj.name ? errObj.name : 'Error';
  const rawMessage =
    typeof errObj.message === 'string'
      ? errObj.message
      : typeof error === 'string'
        ? error
        : 'Unknown render error';

  return {
    scope,
    category: classifyRenderError(error),
    name: name.slice(0, 80),
    message: rawMessage.slice(0, 300)
  };
}
