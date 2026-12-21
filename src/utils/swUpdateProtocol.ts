import type { ActiveExamSession, CramSession } from '../types/quiz';
import { PRECACHE_PREFIX, PRECACHE_VERSION_PLACEHOLDER, RUNTIME_CACHE_NAME } from './swPrecache';
import type { StorageLike } from './errorRecovery';

export const SW_MSG_SKIP_WAITING = 'TDY_SW_SKIP_WAITING';
export const SW_MSG_GET_VERSION = 'TDY_SW_GET_VERSION';
export const SW_MSG_CLEANUP_CACHES = 'TDY_SW_CLEANUP_CACHES';
export const SW_MSG_VERSION_REPLY = 'TDY_SW_VERSION';
export const SW_MSG_ACK = 'TDY_SW_ACK';

export const TAB_REGISTRY_KEY = 'tdy_sw_tabs_v1';
export const ACTIVATE_LOCK_KEY = 'tdy_sw_activate_lock_v1';
export const CONTROLLER_RELOAD_GUARD_KEY = 'tdy_sw_ctrl_reload_v1';
export const SW_SYNC_CHANNEL_NAME = 'tdy-gplx-sw-sync-v1';
export const TAB_LOCK_PREFIX = 'tdy-gplx-tab-';
export const ACTIVATE_WEB_LOCK_NAME = 'tdy-gplx-sw-activate';

export const HEARTBEAT_INTERVAL_MS = 5_000;
export const TAB_STALE_TTL_MS = 90_000;
export const PING_TIMEOUT_MS = 350;
export const ACTIVATE_LOCK_TTL_MS = 15_000;
export const CONTROLLER_RELOAD_WINDOW_MS = 30_000;
export const EXAM_EXPIRY_GRACE_SECONDS = 60;

export interface SkipWaitingMessage {
  type: typeof SW_MSG_SKIP_WAITING;
  targetVersion: string;
}

export interface CleanupCachesMessage {
  type: typeof SW_MSG_CLEANUP_CACHES;
  activeClientVersions: string[];
  reportedClientCount: number;
  allClientsVerified: boolean;
  hasBlockingExam: boolean;
  retainUnusedCount?: number;
}

export interface TabPresenceRecord {
  tabId: string;
  buildVersion: string;
  activeExamId: string | null;
  inExamView: boolean;
  status: 'active' | 'unknown';
  lastHeartbeatMs: number;
  updatedAtMs: number;
}

export type ExamSessionContinuityState = 'in-progress' | 'submitted' | 'expired' | 'invalid';

export interface ClassifiedActiveExam {
  examId: string;
  state: ExamSessionContinuityState;
  source: 'activeSession' | 'cramSession';
}

export interface ExamContinuityEvaluation {
  hasBlockingExam: boolean;
  blockingExamIds: string[];
  blockingSource: 'none' | 'activeSession' | 'cramSession';
  details: ClassifiedActiveExam[];
}

export type UpdateSafetyBlockReason =
  | 'safe'
  | 'self-in-exam'
  | 'other-tab-in-exam'
  | 'db-active-exam'
  | 'uncertain-tab-state'
  | 'storage-unavailable';

export interface MultiTabUpdateSafetyResult {
  safeToActivate: boolean;
  reason: UpdateSafetyBlockReason;
  activeClientVersions: string[];
  liveTabs: TabPresenceRecord[];
  prunedStaleTabIds: string[];
  hasBlockingExamInOtherTab: boolean;
  hasBlockingExamInDb: boolean;
  hasUncertainState: boolean;
}

export interface SafeCacheCleanupInput {
  cacheNames: readonly string[];
  currentVersion: string;
  activeClientVersions: readonly string[];
  allClientsVerified: boolean;
  reportedClientCount: number;
  liveWindowClientCount: number;
  hasBlockingExam: boolean;
  retainUnusedCount?: number;
}

export interface SafeCacheCleanupPlan {
  toDelete: string[];
  toKeep: string[];
  skippedReason: string | null;
}

export interface ActivateLeaseRecord {
  ownerTabId: string;
  targetVersion: string;
  acquiredAtMs: number;
  expiresAtMs: number;
}

export interface ControllerReloadGuardRecord {
  fromVersion: string;
  toVersion: string;
  reloadedAtMs: number;
  count: number;
}

export function isValidBuildVersion(value: unknown): value is string {
  if (typeof value !== 'string') return false;
  if (value === PRECACHE_VERSION_PLACEHOLDER || value === 'dev') return true;
  return /^[a-f0-9]{8,32}$/.test(value);
}

/**
 * Xác thực message kích hoạt skipWaiting gửi tới Service Worker.
 * Chặn tuyệt đối payload sai định dạng, khác origin, hoặc không khớp targetVersion của SW đang waiting.
 */
export function validateSkipWaitingMessage(
  data: unknown,
  currentSwVersion: string,
  sourceOrigin?: string | null,
  expectedOrigin?: string | null
): { valid: boolean; reason?: string } {
  if (expectedOrigin && sourceOrigin && sourceOrigin !== expectedOrigin) {
    return { valid: false, reason: 'ORIGIN_MISMATCH' };
  }
  if (!data || typeof data !== 'object' || Array.isArray(data)) {
    return { valid: false, reason: 'INVALID_PAYLOAD' };
  }
  const msg = data as Record<string, unknown>;
  if (msg.type !== SW_MSG_SKIP_WAITING) {
    return { valid: false, reason: 'INVALID_TYPE' };
  }
  if (typeof msg.targetVersion !== 'string' || !msg.targetVersion.trim()) {
    return { valid: false, reason: 'MISSING_TARGET_VERSION' };
  }
  if (
    currentSwVersion !== PRECACHE_VERSION_PLACEHOLDER &&
    msg.targetVersion !== currentSwVersion
  ) {
    return { valid: false, reason: 'VERSION_MISMATCH' };
  }
  return { valid: true };
}

/**
 * Xác thực message yêu cầu dọn cache cũ gửi tới Service Worker.
 */
export function validateCleanupCachesMessage(
  data: unknown,
  sourceOrigin?: string | null,
  expectedOrigin?: string | null
): { valid: boolean; message?: CleanupCachesMessage; reason?: string } {
  if (expectedOrigin && sourceOrigin && sourceOrigin !== expectedOrigin) {
    return { valid: false, reason: 'ORIGIN_MISMATCH' };
  }
  if (!data || typeof data !== 'object' || Array.isArray(data)) {
    return { valid: false, reason: 'INVALID_PAYLOAD' };
  }
  const msg = data as Record<string, unknown>;
  if (msg.type !== SW_MSG_CLEANUP_CACHES) {
    return { valid: false, reason: 'INVALID_TYPE' };
  }
  if (!Array.isArray(msg.activeClientVersions)) {
    return { valid: false, reason: 'INVALID_ACTIVE_VERSIONS' };
  }
  const activeClientVersions: string[] = [];
  for (const item of msg.activeClientVersions) {
    if (typeof item !== 'string' || !isValidBuildVersion(item)) {
      return { valid: false, reason: 'INVALID_VERSION_ENTRY' };
    }
    activeClientVersions.push(item);
  }
  if (
    typeof msg.reportedClientCount !== 'number' ||
    !Number.isInteger(msg.reportedClientCount) ||
    msg.reportedClientCount < 0
  ) {
    return { valid: false, reason: 'INVALID_CLIENT_COUNT' };
  }
  if (typeof msg.allClientsVerified !== 'boolean') {
    return { valid: false, reason: 'INVALID_VERIFIED_FLAG' };
  }
  if (typeof msg.hasBlockingExam !== 'boolean') {
    return { valid: false, reason: 'INVALID_BLOCKING_EXAM_FLAG' };
  }
  const retainUnusedCount =
    typeof msg.retainUnusedCount === 'number' &&
    Number.isInteger(msg.retainUnusedCount) &&
    msg.retainUnusedCount >= 0
      ? msg.retainUnusedCount
      : 0;

  return {
    valid: true,
    message: {
      type: SW_MSG_CLEANUP_CACHES,
      activeClientVersions,
      reportedClientCount: msg.reportedClientCount,
      allClientsVerified: msg.allClientsVerified,
      hasBlockingExam: msg.hasBlockingExam,
      retainUnusedCount
    }
  };
}

/**
 * Phân loại một bản ghi ActiveExamSession trong IndexedDB:
 * - invalid: thiếu cấu trúc tối thiểu
 * - submitted: isSubmitted === true hoặc đã xuất hiện trong examHistory
 * - expired: đã quá thời lượng phân bổ + grace period (không chặn update vô hạn nếu user bỏ quên)
 * - in-progress: phiên thi đang diễn ra hợp lệ
 */
export function classifyActiveExamSession(
  session: ActiveExamSession | null | undefined,
  submittedExamIds: ReadonlySet<string>,
  nowMs: number = Date.now(),
  graceSeconds: number = EXAM_EXPIRY_GRACE_SECONDS
): ExamSessionContinuityState {
  if (!session || typeof session !== 'object') return 'invalid';
  if (typeof session.examId !== 'string' || !session.examId.trim()) return 'invalid';
  if (!Array.isArray(session.questionIds) || session.questionIds.length === 0) return 'invalid';
  if (
    typeof session.allocatedDurationSeconds !== 'number' ||
    !Number.isFinite(session.allocatedDurationSeconds) ||
    session.allocatedDurationSeconds <= 0
  ) {
    return 'invalid';
  }
  const startedAtMs = Date.parse(session.startedAt);
  if (!Number.isFinite(startedAtMs)) return 'invalid';

  if (session.isSubmitted === true || submittedExamIds.has(session.examId)) {
    return 'submitted';
  }

  const deadlineMs = startedAtMs + (session.allocatedDurationSeconds + graceSeconds) * 1000;
  if (nowMs >= deadlineMs) {
    return 'expired';
  }

  return 'in-progress';
}

/**
 * Đánh giá một CramSession có đang trong bài thi thử (exam-1 / exam-2) chưa nộp hay không.
 * Không làm thay đổi dữ liệu IndexedDB; chỉ đọc để quyết định an toàn cập nhật SW.
 */
export function classifyCramExamContinuity(
  session: CramSession | null | undefined,
  nowMs: number = Date.now(),
  graceSeconds: number = EXAM_EXPIRY_GRACE_SECONDS
): ExamSessionContinuityState {
  if (!session || typeof session !== 'object') return 'invalid';
  if (typeof session.id !== 'string' || !session.id.trim()) return 'invalid';
  if (session.status === 'completed' || session.status === 'abandoned') {
    return 'submitted';
  }
  if (session.status === 'expired') {
    return 'expired';
  }
  if (session.status !== 'active') {
    return 'invalid';
  }

  const isExamStage = session.currentStage === 'exam-1' || session.currentStage === 'exam-2';
  if (!isExamStage || !session.activeCramExam) {
    return 'submitted';
  }

  const cramDeadlineMs = Date.parse(session.deadlineAt);
  if (!session.isPaused && Number.isFinite(cramDeadlineMs) && nowMs >= cramDeadlineMs + graceSeconds * 1000) {
    return 'expired';
  }

  const examStartedMs = Date.parse(session.activeCramExam.startedAt);
  if (!Number.isFinite(examStartedMs)) return 'invalid';

  if (!session.isPaused) {
    const totalPausedMs = Math.max(0, session.activeCramExam.totalPausedSeconds || 0) * 1000;
    const examBudgetSec = session.activeCramExam.examNumber === 1
      ? session.budget?.exam1 ?? 1200
      : session.budget?.exam2 ?? 1200;
    const examDeadlineMs = examStartedMs + totalPausedMs + (examBudgetSec + graceSeconds) * 1000;
    if (nowMs >= examDeadlineMs) {
      return 'expired';
    }
  }

  return 'in-progress';
}

export function evaluateExamContinuity(params: {
  activeSessions: readonly ActiveExamSession[];
  cramSessions: readonly CramSession[];
  submittedExamIds: ReadonlySet<string>;
  nowMs?: number;
  graceSeconds?: number;
}): ExamContinuityEvaluation {
  const nowMs = params.nowMs ?? Date.now();
  const graceSeconds = params.graceSeconds ?? EXAM_EXPIRY_GRACE_SECONDS;
  const details: ClassifiedActiveExam[] = [];
  const blockingExamIds: string[] = [];
  let blockingSource: 'none' | 'activeSession' | 'cramSession' = 'none';

  for (const s of params.activeSessions) {
    const state = classifyActiveExamSession(s, params.submittedExamIds, nowMs, graceSeconds);
    details.push({
      examId: typeof s?.examId === 'string' ? s.examId : 'unknown',
      state,
      source: 'activeSession'
    });
    if (state === 'in-progress') {
      blockingExamIds.push(s.examId);
      blockingSource = 'activeSession';
    }
  }

  for (const c of params.cramSessions) {
    const state = classifyCramExamContinuity(c, nowMs, graceSeconds);
    if (c?.activeCramExam) {
      details.push({
        examId: `cram:${c.id}:exam-${c.activeCramExam.examNumber}`,
        state,
        source: 'cramSession'
      });
    }
    if (state === 'in-progress') {
      blockingExamIds.push(`cram:${c.id}`);
      if (blockingSource === 'none') {
        blockingSource = 'cramSession';
      }
    }
  }

  return {
    hasBlockingExam: blockingExamIds.length > 0,
    blockingExamIds,
    blockingSource,
    details
  };
}

export function parseTabRegistry(raw: string | null): Record<string, TabPresenceRecord> {
  if (!raw) return {};
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    const result: Record<string, TabPresenceRecord> = {};
    for (const [tabId, value] of Object.entries(parsed as Record<string, unknown>)) {
      if (!value || typeof value !== 'object' || Array.isArray(value)) continue;
      const rec = value as Partial<TabPresenceRecord>;
      if (
        typeof rec.tabId === 'string' &&
        rec.tabId === tabId &&
        typeof rec.buildVersion === 'string' &&
        typeof rec.lastHeartbeatMs === 'number' &&
        Number.isFinite(rec.lastHeartbeatMs)
      ) {
        result[tabId] = {
          tabId: rec.tabId,
          buildVersion: rec.buildVersion,
          activeExamId: typeof rec.activeExamId === 'string' ? rec.activeExamId : null,
          inExamView: Boolean(rec.inExamView),
          status: rec.status === 'active' ? 'active' : 'unknown',
          lastHeartbeatMs: rec.lastHeartbeatMs,
          updatedAtMs:
            typeof rec.updatedAtMs === 'number' && Number.isFinite(rec.updatedAtMs)
              ? rec.updatedAtMs
              : rec.lastHeartbeatMs
        };
      }
    }
    return result;
  } catch {
    return {};
  }
}

export function pruneTabRegistry(
  registry: Readonly<Record<string, TabPresenceRecord>>,
  nowMs: number,
  staleTtlMs: number = TAB_STALE_TTL_MS,
  confirmedDeadTabIds?: ReadonlySet<string>,
  confirmedAliveTabIds?: ReadonlySet<string>
): {
  liveRegistry: Record<string, TabPresenceRecord>;
  prunedStaleTabIds: string[];
} {
  const liveRegistry: Record<string, TabPresenceRecord> = {};
  const prunedStaleTabIds: string[] = [];

  for (const [tabId, rec] of Object.entries(registry)) {
    if (confirmedDeadTabIds?.has(tabId)) {
      prunedStaleTabIds.push(tabId);
      continue;
    }

    const ageMs = nowMs - rec.lastHeartbeatMs;
    const isConfirmedAlive = confirmedAliveTabIds?.has(tabId) ?? false;

    // Xóa tab đã quá hạn TTL (hoặc đồng hồ bị lệch âm > 5 phút) nếu không xác nhận còn sống
    if (!isConfirmedAlive && (ageMs > staleTtlMs || ageMs < -300_000)) {
      prunedStaleTabIds.push(tabId);
      continue;
    }

    liveRegistry[tabId] = rec;
  }

  return { liveRegistry, prunedStaleTabIds };
}

/**
 * Đánh giá tổng hợp tính an toàn kích hoạt bản cập nhật SW trên toàn bộ các tab và IndexedDB.
 * Nguyên tắc fail-safe: bất kỳ sự không chắc chắn nào (storage lỗi, tab ở trạng thái unknown) -> KHÔNG kích hoạt.
 */
export function evaluateMultiTabUpdateSafety(params: {
  selfTabId: string;
  selfInExamView: boolean;
  selfActiveExamId: string | null;
  registry: Readonly<Record<string, TabPresenceRecord>>;
  dbContinuity: ExamContinuityEvaluation | null;
  storageAvailable: boolean;
  nowMs?: number;
  staleTtlMs?: number;
  confirmedDeadTabIds?: ReadonlySet<string>;
  confirmedAliveTabIds?: ReadonlySet<string>;
}): MultiTabUpdateSafetyResult {
  const nowMs = params.nowMs ?? Date.now();
  const { liveRegistry, prunedStaleTabIds } = pruneTabRegistry(
    params.registry,
    nowMs,
    params.staleTtlMs ?? TAB_STALE_TTL_MS,
    params.confirmedDeadTabIds,
    params.confirmedAliveTabIds
  );

  const liveTabs = Object.values(liveRegistry);
  const activeVersionsSet = new Set<string>();
  let hasBlockingExamInOtherTab = false;
  let hasUncertainState = false;

  for (const tab of liveTabs) {
    if (isValidBuildVersion(tab.buildVersion)) {
      activeVersionsSet.add(tab.buildVersion);
    } else {
      hasUncertainState = true;
    }

    if (tab.status !== 'active') {
      hasUncertainState = true;
    }

    if (tab.tabId !== params.selfTabId && (tab.inExamView || tab.activeExamId !== null)) {
      hasBlockingExamInOtherTab = true;
    }
  }

  const hasBlockingExamInDb = params.dbContinuity?.hasBlockingExam ?? true;
  if (params.dbContinuity === null) {
    hasUncertainState = true;
  }

  let reason: UpdateSafetyBlockReason = 'safe';
  if (!params.storageAvailable) {
    reason = 'storage-unavailable';
  } else if (params.selfInExamView || params.selfActiveExamId !== null) {
    reason = 'self-in-exam';
  } else if (hasBlockingExamInOtherTab) {
    reason = 'other-tab-in-exam';
  } else if (hasBlockingExamInDb) {
    reason = 'db-active-exam';
  } else if (hasUncertainState) {
    reason = 'uncertain-tab-state';
  }

  return {
    safeToActivate: reason === 'safe',
    reason,
    activeClientVersions: Array.from(activeVersionsSet).sort(),
    liveTabs,
    prunedStaleTabIds,
    hasBlockingExamInOtherTab,
    hasBlockingExamInDb,
    hasUncertainState
  };
}

/**
 * Lập kế hoạch dọn dẹp cache precache cũ tuyệt đối an toàn:
 * - Chỉ xét cache thuộc prefix `tdytools-gplx-precache-`.
 * - Không bao giờ chạm RUNTIME_CACHE_NAME hay cache của ứng dụng khác.
 * - Không bao giờ xóa cache của `currentVersion` hoặc bất kỳ version nào còn client sử dụng.
 * - Nếu không chứng minh được toàn bộ window clients đã báo danh (reportedClientCount < liveWindowClientCount)
 *   hoặc có phiên thi đang diễn ra -> giữ lại toàn bộ cache cũ thay vì xóa mạo hiểm.
 */
export function planSafeCacheCleanup(input: SafeCacheCleanupInput): SafeCacheCleanupPlan {
  const {
    cacheNames,
    currentVersion,
    activeClientVersions,
    allClientsVerified,
    reportedClientCount,
    liveWindowClientCount,
    hasBlockingExam,
    retainUnusedCount = 0
  } = input;

  const uniqueNames = Array.from(new Set(cacheNames));

  if (!isValidBuildVersion(currentVersion) || currentVersion === PRECACHE_VERSION_PLACEHOLDER) {
    return {
      toDelete: [],
      toKeep: uniqueNames,
      skippedReason: 'INVALID_CURRENT_VERSION'
    };
  }

  if (hasBlockingExam) {
    return {
      toDelete: [],
      toKeep: uniqueNames,
      skippedReason: 'ACTIVE_EXAM_IN_PROGRESS'
    };
  }

  if (!allClientsVerified) {
    return {
      toDelete: [],
      toKeep: uniqueNames,
      skippedReason: 'CLIENTS_NOT_FULLY_VERIFIED'
    };
  }

  if (reportedClientCount < liveWindowClientCount) {
    return {
      toDelete: [],
      toKeep: uniqueNames,
      skippedReason: 'UNREPORTED_LIVE_WINDOW_CLIENT'
    };
  }

  const protectedCacheNames = new Set<string>([
    `${PRECACHE_PREFIX}${currentVersion}`,
    RUNTIME_CACHE_NAME
  ]);
  for (const version of activeClientVersions) {
    if (isValidBuildVersion(version)) {
      protectedCacheNames.add(`${PRECACHE_PREFIX}${version}`);
    }
  }

  const toKeep: string[] = [];
  const unusedPrecaches: string[] = [];

  for (const name of uniqueNames) {
    // Tuyệt đối không chạm cache không thuộc precache của ứng dụng
    if (!name.startsWith(PRECACHE_PREFIX)) {
      toKeep.push(name);
      continue;
    }

    if (protectedCacheNames.has(name)) {
      toKeep.push(name);
      continue;
    }

    unusedPrecaches.push(name);
  }

  // Giữ lại lớp bảo vệ phụ retainUnusedCount bản gần nhất (cuối danh sách) nếu được yêu cầu
  const safeRetainCount = Math.max(0, retainUnusedCount);
  if (safeRetainCount > 0 && unusedPrecaches.length > 0) {
    const retained = unusedPrecaches.slice(-safeRetainCount);
    const deletable = unusedPrecaches.slice(0, Math.max(0, unusedPrecaches.length - safeRetainCount));
    return {
      toDelete: deletable,
      toKeep: [...toKeep, ...retained],
      skippedReason: null
    };
  }

  return {
    toDelete: unusedPrecaches,
    toKeep,
    skippedReason: null
  };
}

/**
 * Fallback lease lock trên localStorage khi navigator.locks không khả dụng.
 * Có TTL tự hết hạn (ACTIVATE_LOCK_TTL_MS) để tab crash không bao giờ khóa update vĩnh viễn.
 */
export function tryAcquireActivateLease(
  storage: StorageLike | null,
  ownerTabId: string,
  targetVersion: string,
  nowMs: number = Date.now(),
  ttlMs: number = ACTIVATE_LOCK_TTL_MS
): { acquired: boolean; holderTabId: string | null } {
  if (!storage) {
    return { acquired: false, holderTabId: null };
  }

  try {
    const raw = storage.getItem(ACTIVATE_LOCK_KEY);
    if (raw) {
      const existing = JSON.parse(raw) as Partial<ActivateLeaseRecord>;
      if (
        typeof existing.ownerTabId === 'string' &&
        typeof existing.expiresAtMs === 'number' &&
        existing.expiresAtMs > nowMs &&
        existing.ownerTabId !== ownerTabId
      ) {
        return { acquired: false, holderTabId: existing.ownerTabId };
      }
    }

    const nextLease: ActivateLeaseRecord = {
      ownerTabId,
      targetVersion,
      acquiredAtMs: nowMs,
      expiresAtMs: nowMs + ttlMs
    };
    storage.setItem(ACTIVATE_LOCK_KEY, JSON.stringify(nextLease));

    // Read-back xác nhận quyền sở hữu
    const confirmedRaw = storage.getItem(ACTIVATE_LOCK_KEY);
    const confirmed = confirmedRaw ? (JSON.parse(confirmedRaw) as Partial<ActivateLeaseRecord>) : null;
    if (confirmed?.ownerTabId === ownerTabId) {
      return { acquired: true, holderTabId: ownerTabId };
    }
    return { acquired: false, holderTabId: confirmed?.ownerTabId ?? null };
  } catch {
    return { acquired: false, holderTabId: null };
  }
}

export function releaseActivateLease(storage: StorageLike | null, ownerTabId: string): void {
  if (!storage) return;
  try {
    const raw = storage.getItem(ACTIVATE_LOCK_KEY);
    if (!raw) return;
    const existing = JSON.parse(raw) as Partial<ActivateLeaseRecord>;
    if (existing.ownerTabId === ownerTabId) {
      storage.removeItem(ACTIVATE_LOCK_KEY);
    }
  } catch {
    /* Bỏ qua lỗi xóa lock */
  }
}

/**
 * Chống vòng lặp reload khi nhận sự kiện controllerchange:
 * - Không reload nếu đây là lần cài SW đầu tiên (hadControllerAtStartup === false).
 * - Không reload nếu tab hiện đang làm bài thi.
 * - Không reload lặp lại trong cùng trang (hasAlreadyReloaded === true).
 * - Không reload lặp lại cùng transition (fromVersion -> toVersion) hoặc quá 1 lần trong 30s.
 */
export function evaluateControllerChangeReload(params: {
  hadControllerAtStartup: boolean;
  isTabInExam: boolean;
  hasAlreadyReloaded: boolean;
  fromVersion: string;
  toVersion: string | null;
  storage: StorageLike | null;
  nowMs?: number;
}): { shouldReload: boolean; reason: string } {
  const nowMs = params.nowMs ?? Date.now();

  if (!params.hadControllerAtStartup) {
    return { shouldReload: false, reason: 'INITIAL_SW_CLAIM' };
  }
  if (params.isTabInExam) {
    return { shouldReload: false, reason: 'TAB_IN_EXAM' };
  }
  if (params.hasAlreadyReloaded) {
    return { shouldReload: false, reason: 'ALREADY_RELOADED_IN_SESSION' };
  }
  if (params.toVersion && params.toVersion === params.fromVersion) {
    return { shouldReload: false, reason: 'SAME_VERSION' };
  }

  if (params.storage) {
    try {
      const raw = params.storage.getItem(CONTROLLER_RELOAD_GUARD_KEY);
      if (raw) {
        const rec = JSON.parse(raw) as Partial<ControllerReloadGuardRecord>;
        const withinWindow =
          typeof rec.reloadedAtMs === 'number' &&
          nowMs >= rec.reloadedAtMs &&
          nowMs - rec.reloadedAtMs < CONTROLLER_RELOAD_WINDOW_MS;

        if (withinWindow) {
          if (
            rec.fromVersion === params.fromVersion &&
            rec.toVersion === (params.toVersion ?? 'unknown')
          ) {
            return { shouldReload: false, reason: 'DUPLICATE_TRANSITION_IN_WINDOW' };
          }
          if (typeof rec.count === 'number' && rec.count >= 2) {
            return { shouldReload: false, reason: 'RELOAD_RATE_LIMIT' };
          }
        }
      }
    } catch {
      /* Bỏ qua JSON lỗi */
    }
  }

  return { shouldReload: true, reason: 'CONTROLLED_UPDATE_APPLIED' };
}

export function recordControllerReload(
  storage: StorageLike | null,
  fromVersion: string,
  toVersion: string | null,
  nowMs: number = Date.now()
): void {
  if (!storage) return;
  try {
    let nextCount = 1;
    const raw = storage.getItem(CONTROLLER_RELOAD_GUARD_KEY);
    if (raw) {
      const prev = JSON.parse(raw) as Partial<ControllerReloadGuardRecord>;
      if (
        typeof prev.reloadedAtMs === 'number' &&
        nowMs >= prev.reloadedAtMs &&
        nowMs - prev.reloadedAtMs < CONTROLLER_RELOAD_WINDOW_MS &&
        typeof prev.count === 'number'
      ) {
        nextCount = prev.count + 1;
      }
    }
    const record: ControllerReloadGuardRecord = {
      fromVersion,
      toVersion: toVersion ?? 'unknown',
      reloadedAtMs: nowMs,
      count: nextCount
    };
    storage.setItem(CONTROLLER_RELOAD_GUARD_KEY, JSON.stringify(record));
  } catch {
    /* Bỏ qua lỗi sessionStorage */
  }
}
