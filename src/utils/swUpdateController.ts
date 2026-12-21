import { db } from '../db/dexie';
import { PRECACHE_VERSION_PLACEHOLDER } from './swPrecache';
import type { StorageLike } from './errorRecovery';
import {
  ACTIVATE_WEB_LOCK_NAME,
  HEARTBEAT_INTERVAL_MS,
  PING_TIMEOUT_MS,
  SW_MSG_CLEANUP_CACHES,
  SW_MSG_GET_VERSION,
  SW_MSG_SKIP_WAITING,
  SW_MSG_VERSION_REPLY,
  SW_SYNC_CHANNEL_NAME,
  TAB_LOCK_PREFIX,
  TAB_REGISTRY_KEY,
  evaluateControllerChangeReload,
  evaluateExamContinuity,
  evaluateMultiTabUpdateSafety,
  isValidBuildVersion,
  parseTabRegistry,
  pruneTabRegistry,
  recordControllerReload,
  releaseActivateLease,
  tryAcquireActivateLease,
  type ExamContinuityEvaluation,
  type TabPresenceRecord,
  type UpdateSafetyBlockReason
} from './swUpdateProtocol';

export interface SwCleanupReport {
  deleted: string[];
  kept: string[];
  skippedReason: string | null;
  checkedAtMs: number;
}

export interface SwUpdateSnapshot {
  tabId: string;
  clientBuildVersion: string;
  updateAvailable: boolean;
  waitingVersion: string | null;
  safeToActivate: boolean;
  blockReason: UpdateSafetyBlockReason;
  isActivating: boolean;
  dismissed: boolean;
  isOffline: boolean;
  liveTabCount: number;
  activeClientVersions: string[];
  lastCleanup: SwCleanupReport | null;
}

interface SyncChannelMessage {
  kind: 'PING' | 'PONG' | 'PRESENCE_CHANGED' | 'ACTIVATION_STARTING';
  senderTabId: string;
  pingId?: string;
  record?: TabPresenceRecord;
  targetVersion?: string;
}

type SnapshotListener = () => void;

function getWebLocks(): LockManager | null {
  if (typeof navigator === 'undefined') return null;
  const candidate = (navigator as unknown as { locks?: LockManager }).locks;
  return candidate && typeof candidate.request === 'function' ? candidate : null;
}

function getSafeStorage(kind: 'local' | 'session'): StorageLike | null {
  try {
    if (typeof window === 'undefined') return null;
    const target = kind === 'local' ? window.localStorage : window.sessionStorage;
    const probeKey = '__tdy_storage_probe__';
    target.setItem(probeKey, '1');
    target.removeItem(probeKey);
    return target;
  } catch {
    return null;
  }
}

export function readClientBuildVersion(): string {
  if (typeof document === 'undefined') return 'dev';
  const meta = document.querySelector('meta[name="tdy-build-version"]');
  const content = meta?.getAttribute('content')?.trim() ?? '';
  if (!content || content === PRECACHE_VERSION_PLACEHOLDER) {
    return 'dev';
  }
  return isValidBuildVersion(content) ? content : 'dev';
}

export async function inspectExamContinuityFromDb(
  nowMs: number = Date.now()
): Promise<ExamContinuityEvaluation | null> {
  try {
    const [activeSessions, cramSessions] = await Promise.all([
      db.activeSession.toArray(),
      db.cramSessions.where('status').equals('active').toArray()
    ]);

    const submittedExamIds = new Set<string>();
    if (activeSessions.length > 0) {
      const ids = activeSessions.map((s) => s.examId).filter(Boolean);
      if (ids.length > 0) {
        const existingRecords = await db.examHistory.where('id').anyOf(ids).toArray();
        for (const rec of existingRecords) {
          submittedExamIds.add(rec.id);
        }
      }
    }

    return evaluateExamContinuity({
      activeSessions,
      cramSessions,
      submittedExamIds,
      nowMs
    });
  } catch {
    return null;
  }
}

function sendSwMessageWithReply<T>(
  worker: ServiceWorker,
  payload: Record<string, unknown>,
  timeoutMs: number = 2_000
): Promise<T | null> {
  return new Promise((resolve) => {
    if (typeof MessageChannel === 'undefined') {
      try {
        worker.postMessage(payload);
      } catch {
        /* ignore */
      }
      resolve(null);
      return;
    }

    const channel = new MessageChannel();
    let settled = false;
    const timer = setTimeout(() => {
      if (!settled) {
        settled = true;
        resolve(null);
      }
    }, timeoutMs);

    channel.port1.onmessage = (event) => {
      if (!settled) {
        settled = true;
        clearTimeout(timer);
        resolve((event.data as T) ?? null);
      }
    };

    try {
      worker.postMessage(payload, [channel.port2]);
    } catch {
      if (!settled) {
        settled = true;
        clearTimeout(timer);
        resolve(null);
      }
    }
  });
}

export class SwUpdateController {
  private readonly tabId: string;
  private readonly clientBuildVersion: string;
  private readonly listeners = new Set<SnapshotListener>();

  private started = false;
  private hadControllerAtStartup = false;
  private hasReloadedForControllerChange = false;
  private expectedTargetVersion: string | null = null;

  private registration: ServiceWorkerRegistration | null = null;
  private waitingWorker: ServiceWorker | null = null;
  private channel: BroadcastChannel | null = null;
  private heartbeatTimer: ReturnType<typeof setInterval> | null = null;
  private cleanupTimer: ReturnType<typeof setTimeout> | null = null;
  private cleanupRetryCount = 0;
  private lastUpdateCheckMs = 0;

  private localActiveExamId: string | null = null;
  private localInExamView = false;

  private readonly pendingPongs = new Map<string, Map<string, TabPresenceRecord>>();
  private snapshot: SwUpdateSnapshot;

  constructor() {
    this.tabId = `tab_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
    this.clientBuildVersion = readClientBuildVersion();
    this.snapshot = {
      tabId: this.tabId,
      clientBuildVersion: this.clientBuildVersion,
      updateAvailable: false,
      waitingVersion: null,
      safeToActivate: false,
      blockReason: 'safe',
      isActivating: false,
      dismissed: false,
      isOffline: typeof navigator !== 'undefined' ? navigator.onLine === false : false,
      liveTabCount: 1,
      activeClientVersions: [this.clientBuildVersion],
      lastCleanup: null
    };
  }

  public getSnapshot = (): SwUpdateSnapshot => this.snapshot;

  public subscribe = (listener: SnapshotListener): (() => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  private emit(patch: Partial<SwUpdateSnapshot>): void {
    this.snapshot = { ...this.snapshot, ...patch };
    for (const listener of this.listeners) {
      listener();
    }
  }

  public start(): void {
    if (this.started || typeof window === 'undefined') return;
    this.started = true;

    this.hadControllerAtStartup = Boolean(navigator.serviceWorker?.controller);
    this.holdTabWebLock();
    this.setupChannel();
    this.writeSelfPresence();
    this.broadcast({
      kind: 'PRESENCE_CHANGED',
      senderTabId: this.tabId,
      record: this.buildSelfPresenceRecord()
    });

    window.addEventListener('storage', this.handleStorageEvent);
    window.addEventListener('pagehide', this.handlePageExit);
    window.addEventListener('beforeunload', this.handlePageExit);
    window.addEventListener('online', this.handleConnectivityChange);
    window.addEventListener('offline', this.handleConnectivityChange);
    document.addEventListener('visibilitychange', this.handleVisibilityChange);

    this.heartbeatTimer = setInterval(() => {
      this.writeSelfPresence();
      void this.refreshSafetyState();
    }, HEARTBEAT_INTERVAL_MS);

    void this.registerServiceWorker();
    void this.refreshSafetyState();
  }

  public setLocalExamState(params: { activeExamId: string | null; inExamView: boolean }): void {
    const changed =
      this.localActiveExamId !== params.activeExamId ||
      this.localInExamView !== params.inExamView;

    this.localActiveExamId = params.activeExamId;
    this.localInExamView = params.inExamView;

    if (!this.started) return;

    if (changed) {
      this.writeSelfPresence();
      this.broadcast({
        kind: 'PRESENCE_CHANGED',
        senderTabId: this.tabId,
        record: this.buildSelfPresenceRecord()
      });
      void this.refreshSafetyState();
    }
  }

  public dismissUpdatePrompt(): void {
    this.emit({ dismissed: true });
  }

  public async checkForUpdates(): Promise<void> {
    if (!this.registration) return;
    if (typeof navigator !== 'undefined' && navigator.onLine === false) return;
    const nowMs = Date.now();
    if (nowMs - this.lastUpdateCheckMs < 1_000) return;
    this.lastUpdateCheckMs = nowMs;

    try {
      await this.registration.update();
      if (this.registration.waiting) {
        await this.attachWaitingWorker(this.registration.waiting);
      }
    } catch {
      /* Bỏ qua lỗi mạng khi kiểm tra cập nhật định kỳ */
    }
  }

  private buildSelfPresenceRecord(nowMs: number = Date.now()): TabPresenceRecord {
    return {
      tabId: this.tabId,
      buildVersion: this.clientBuildVersion,
      activeExamId: this.localActiveExamId,
      inExamView: this.localInExamView,
      status: 'active',
      lastHeartbeatMs: nowMs,
      updatedAtMs: nowMs
    };
  }

  private writeSelfPresence(): void {
    const storage = getSafeStorage('local');
    if (!storage) return;
    const nowMs = Date.now();
    const current = parseTabRegistry(storage.getItem(TAB_REGISTRY_KEY));
    current[this.tabId] = this.buildSelfPresenceRecord(nowMs);
    const { liveRegistry } = pruneTabRegistry(current, nowMs);
    liveRegistry[this.tabId] = current[this.tabId];
    try {
      storage.setItem(TAB_REGISTRY_KEY, JSON.stringify(liveRegistry));
    } catch {
      /* Bỏ qua QuotaExceededError */
    }
  }

  private removeSelfPresence(): void {
    const storage = getSafeStorage('local');
    if (!storage) return;
    const current = parseTabRegistry(storage.getItem(TAB_REGISTRY_KEY));
    delete current[this.tabId];
    try {
      storage.setItem(TAB_REGISTRY_KEY, JSON.stringify(current));
    } catch {
      /* ignore */
    }
  }

  private holdTabWebLock(): void {
    const locks = getWebLocks();
    if (!locks) return;
    try {
      void locks.request(
        `${TAB_LOCK_PREFIX}${this.tabId}`,
        { mode: 'exclusive' },
        () => new Promise<void>(() => {
          // Giữ lock suốt vòng đời tab; trình duyệt tự giải phóng ngay khi tab đóng hoặc crash.
        })
      );
    } catch {
      /* Fallback bằng heartbeat TTL khi Web Locks bị hạn chế */
    }
  }

  private setupChannel(): void {
    if (typeof BroadcastChannel === 'undefined') return;
    try {
      this.channel = new BroadcastChannel(SW_SYNC_CHANNEL_NAME);
      this.channel.onmessage = (event: MessageEvent<SyncChannelMessage>) => {
        const msg = event.data;
        if (!msg || typeof msg !== 'object' || msg.senderTabId === this.tabId) return;

        if (msg.kind === 'PING' && msg.pingId) {
          const selfRec = this.buildSelfPresenceRecord();
          this.writeSelfPresence();
          this.broadcast({
            kind: 'PONG',
            senderTabId: this.tabId,
            pingId: msg.pingId,
            record: selfRec
          });
          return;
        }

        if (msg.kind === 'PONG' && msg.pingId && msg.record) {
          const bucket = this.pendingPongs.get(msg.pingId);
          if (bucket) {
            bucket.set(msg.record.tabId, msg.record);
          }
          return;
        }

        if (msg.kind === 'PRESENCE_CHANGED') {
          void this.refreshSafetyState();
          if (!this.waitingWorker && !this.registration?.waiting) {
            this.scheduleSafeCleanup(1_500);
          }
          return;
        }

        if (msg.kind === 'ACTIVATION_STARTING' && typeof msg.targetVersion === 'string') {
          this.expectedTargetVersion = msg.targetVersion;
          if (!this.localInExamView && this.localActiveExamId === null) {
            this.emit({ isActivating: true });
          }
        }
      };
    } catch {
      this.channel = null;
    }
  }

  private broadcast(message: SyncChannelMessage): void {
    try {
      this.channel?.postMessage(message);
    } catch {
      /* Bỏ qua nếu kênh đã đóng */
    }
  }

  private handleStorageEvent = (event: StorageEvent): void => {
    if (event.key === TAB_REGISTRY_KEY) {
      void this.refreshSafetyState();
    }
  };

  private handlePageExit = (): void => {
    if (this.heartbeatTimer) {
      clearInterval(this.heartbeatTimer);
      this.heartbeatTimer = null;
    }
    if (this.cleanupTimer) {
      clearTimeout(this.cleanupTimer);
      this.cleanupTimer = null;
    }
    this.removeSelfPresence();
    this.broadcast({
      kind: 'PRESENCE_CHANGED',
      senderTabId: this.tabId
    });
  };

  private handleConnectivityChange = (): void => {
    const isOffline = navigator.onLine === false;
    this.emit({ isOffline });
    if (!isOffline) {
      void this.checkForUpdates();
    }
  };

  private handleVisibilityChange = (): void => {
    if (document.visibilityState === 'visible') {
      this.writeSelfPresence();
      void this.refreshSafetyState();
      void this.checkForUpdates();
    }
  };

  private async probeLiveTabs(): Promise<{
    registry: Record<string, TabPresenceRecord>;
    confirmedDeadTabIds: Set<string>;
    confirmedAliveTabIds: Set<string>;
    storageAvailable: boolean;
  }> {
    const storage = getSafeStorage('local');
    const storageAvailable = storage !== null;
    const nowMs = Date.now();
    const registry = storage ? parseTabRegistry(storage.getItem(TAB_REGISTRY_KEY)) : {};
    registry[this.tabId] = this.buildSelfPresenceRecord(nowMs);

    const confirmedAliveTabIds = new Set<string>([this.tabId]);
    const confirmedDeadTabIds = new Set<string>();

    // 1. Ping/Pong tức thời qua BroadcastChannel (chống false-stale khi tab nền bị throttle timer)
    if (this.channel) {
      const pingId = `ping_${nowMs}_${Math.random().toString(36).slice(2, 6)}`;
      const responses = new Map<string, TabPresenceRecord>();
      this.pendingPongs.set(pingId, responses);
      this.broadcast({ kind: 'PING', senderTabId: this.tabId, pingId });

      await new Promise((resolve) => setTimeout(resolve, PING_TIMEOUT_MS));
      this.pendingPongs.delete(pingId);

      for (const [tabId, rec] of responses.entries()) {
        registry[tabId] = rec;
        confirmedAliveTabIds.add(tabId);
      }
    }

    // 2. Re-read storage sau khi chờ PING để gộp các tab vừa mở trong cửa sổ probe trước khi đối chiếu Web Locks
    if (storage) {
      const latestStorageRegistry = parseTabRegistry(storage.getItem(TAB_REGISTRY_KEY));
      for (const [tabId, latestRec] of Object.entries(latestStorageRegistry)) {
        if (tabId === this.tabId) continue;
        const existing = registry[tabId];
        if (!existing || latestRec.updatedAtMs > existing.updatedAtMs) {
          registry[tabId] = latestRec;
        }
      }
    }

    // 3. Truy vấn Web Locks API để phát hiện tức thời tab đóng đột ngột/crash
    const locks = getWebLocks();
    if (locks && typeof locks.query === 'function') {
      try {
        const lockState = await locks.query();
        const heldTabIds = new Set<string>();
        for (const held of lockState.held ?? []) {
          if (typeof held.name === 'string' && held.name.startsWith(TAB_LOCK_PREFIX)) {
            heldTabIds.add(held.name.slice(TAB_LOCK_PREFIX.length));
          }
        }
        // Chỉ dùng Web Locks để xác nhận chết khi bản thân lock của tab hiện tại đã được ghi nhận
        if (heldTabIds.has(this.tabId)) {
          for (const tabId of Object.keys(registry)) {
            if (tabId !== this.tabId && !heldTabIds.has(tabId) && !confirmedAliveTabIds.has(tabId)) {
              confirmedDeadTabIds.add(tabId);
            }
          }
          for (const heldId of heldTabIds) {
            confirmedAliveTabIds.add(heldId);
          }
        }
      } catch {
        /* Giữ fallback bằng TTL */
      }
    }

    const { liveRegistry } = pruneTabRegistry(
      registry,
      Date.now(),
      undefined,
      confirmedDeadTabIds,
      confirmedAliveTabIds
    );
    liveRegistry[this.tabId] = this.buildSelfPresenceRecord(Date.now());

    if (storage) {
      try {
        storage.setItem(TAB_REGISTRY_KEY, JSON.stringify(liveRegistry));
      } catch {
        /* ignore */
      }
    }

    return {
      registry: liveRegistry,
      confirmedDeadTabIds,
      confirmedAliveTabIds,
      storageAvailable
    };
  }

  public async refreshSafetyState(useActiveProbe: boolean = false) {
    const nowMs = Date.now();
    const dbContinuity = await inspectExamContinuityFromDb(nowMs);

    let registry: Record<string, TabPresenceRecord>;
    let confirmedDeadTabIds: Set<string> | undefined;
    let confirmedAliveTabIds: Set<string> | undefined;
    let storageAvailable: boolean;

    if (useActiveProbe) {
      const probed = await this.probeLiveTabs();
      registry = probed.registry;
      confirmedDeadTabIds = probed.confirmedDeadTabIds;
      confirmedAliveTabIds = probed.confirmedAliveTabIds;
      storageAvailable = probed.storageAvailable;
    } else {
      const storage = getSafeStorage('local');
      storageAvailable = storage !== null;
      registry = storage ? parseTabRegistry(storage.getItem(TAB_REGISTRY_KEY)) : {};
      registry[this.tabId] = this.buildSelfPresenceRecord(nowMs);
    }

    const safety = evaluateMultiTabUpdateSafety({
      selfTabId: this.tabId,
      selfInExamView: this.localInExamView,
      selfActiveExamId: this.localActiveExamId,
      registry,
      dbContinuity,
      storageAvailable,
      nowMs: Date.now(),
      confirmedDeadTabIds,
      confirmedAliveTabIds
    });

    const previouslyBlocked = !this.snapshot.safeToActivate;
    const nowSafeWithWaiting = safety.safeToActivate && this.snapshot.updateAvailable;

    this.emit({
      safeToActivate: safety.safeToActivate,
      blockReason: safety.reason,
      liveTabCount: safety.liveTabs.length,
      activeClientVersions: safety.activeClientVersions,
      // Nếu người dùng trước đó ẩn thông báo khi đang thi, hiện lại khi đã thoát sang trạng thái an toàn
      dismissed: previouslyBlocked && nowSafeWithWaiting ? false : this.snapshot.dismissed
    });

    return safety;
  }

  private async attachWaitingWorker(worker: ServiceWorker): Promise<void> {
    this.waitingWorker = worker;
    const reply = await sendSwMessageWithReply<{ type?: string; version?: string }>(worker, {
      type: SW_MSG_GET_VERSION
    });
    const waitingVersion =
      reply?.type === SW_MSG_VERSION_REPLY && typeof reply.version === 'string'
        ? reply.version
        : null;

    const isNewWaitingVersion = waitingVersion !== this.snapshot.waitingVersion;
    this.emit({
      updateAvailable: true,
      waitingVersion,
      dismissed: isNewWaitingVersion ? false : this.snapshot.dismissed
    });
    await this.refreshSafetyState(true);
  }

  private async registerServiceWorker(): Promise<void> {
    if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return;

    navigator.serviceWorker.addEventListener('controllerchange', this.handleControllerChange);

    try {
      const reg = await navigator.serviceWorker.register('/sw.js', {
        updateViaCache: 'none'
      });
      this.registration = reg;

      if (reg.waiting) {
        await this.attachWaitingWorker(reg.waiting);
      }

      reg.addEventListener('updatefound', () => {
        const installing = reg.installing;
        if (!installing) return;

        installing.addEventListener('statechange', () => {
          if (installing.state === 'installed') {
            if (navigator.serviceWorker.controller) {
              // Có bản SW mới đã precache hoàn chỉnh và đang ở trạng thái waiting
              void this.attachWaitingWorker(reg.waiting ?? installing);
            } else {
              // Lần cài SW đầu tiên: thiết lập mốc controller đã sẵn sàng cho các đợt update sau
              this.hadControllerAtStartup = true;
            }
          }
        });
      });

      this.scheduleSafeCleanup(2_000);
    } catch {
      /* Không làm hỏng ứng dụng nếu trình duyệt chặn SW */
    }
  }

  private handleControllerChange = (): void => {
    const decision = evaluateControllerChangeReload({
      hadControllerAtStartup: this.hadControllerAtStartup,
      isTabInExam: this.localInExamView || this.localActiveExamId !== null,
      hasAlreadyReloaded: this.hasReloadedForControllerChange,
      fromVersion: this.clientBuildVersion,
      toVersion: this.expectedTargetVersion ?? this.snapshot.waitingVersion,
      storage: getSafeStorage('session')
    });

    if (!this.hadControllerAtStartup) {
      this.hadControllerAtStartup = true;
    }

    if (!decision.shouldReload) {
      this.emit({ isActivating: false });
      return;
    }

    this.hasReloadedForControllerChange = true;
    recordControllerReload(
      getSafeStorage('session'),
      this.clientBuildVersion,
      this.expectedTargetVersion ?? this.snapshot.waitingVersion
    );
    window.location.reload();
  };

  private async runWithActivationLock<T>(
    targetVersion: string,
    fn: () => Promise<T>
  ): Promise<{ locked: boolean; result?: T }> {
    const locks = getWebLocks();
    if (locks) {
      let locked = false;
      let result: T | undefined;
      await locks.request(
        ACTIVATE_WEB_LOCK_NAME,
        { mode: 'exclusive', ifAvailable: true },
        async (lock) => {
          if (!lock) return;
          locked = true;
          result = await fn();
        }
      );
      return { locked, result };
    }

    const storage = getSafeStorage('local');
    const lease = tryAcquireActivateLease(storage, this.tabId, targetVersion);
    if (!lease.acquired) {
      return { locked: false };
    }
    try {
      const result = await fn();
      return { locked: true, result };
    } finally {
      releaseActivateLease(storage, this.tabId);
    }
  }

  public async requestUpdateActivation(): Promise<{ started: boolean; reason: string }> {
    const worker = this.registration?.waiting ?? this.waitingWorker;
    if (!worker) {
      this.emit({ updateAvailable: false, waitingVersion: null, isActivating: false });
      return { started: false, reason: 'NO_WAITING_WORKER' };
    }

    const targetVersion = this.snapshot.waitingVersion ?? 'unknown';
    const lockRun = await this.runWithActivationLock(targetVersion, async () => {
      // Kiểm chứng toàn diện đa tab + IndexedDB ngay trước khi gửi SKIP_WAITING
      const safety = await this.refreshSafetyState(true);
      if (!safety.safeToActivate) {
        return { started: false, reason: safety.reason };
      }

      let resolvedVersion = this.snapshot.waitingVersion;
      if (!resolvedVersion) {
        const verReply = await sendSwMessageWithReply<{ type?: string; version?: string }>(worker, {
          type: SW_MSG_GET_VERSION
        });
        resolvedVersion =
          verReply?.type === SW_MSG_VERSION_REPLY && typeof verReply.version === 'string'
            ? verReply.version
            : null;
      }

      if (!resolvedVersion) {
        return { started: false, reason: 'UNABLE_TO_VERIFY_WAITING_VERSION' };
      }

      this.expectedTargetVersion = resolvedVersion;
      this.emit({ isActivating: true, waitingVersion: resolvedVersion });
      this.broadcast({
        kind: 'ACTIVATION_STARTING',
        senderTabId: this.tabId,
        targetVersion: resolvedVersion
      });

      const ack = await sendSwMessageWithReply<{ ok?: boolean; reason?: string }>(worker, {
        type: SW_MSG_SKIP_WAITING,
        targetVersion: resolvedVersion
      });

      if (!ack || ack.ok !== true) {
        this.emit({ isActivating: false });
        return { started: false, reason: ack?.reason ?? 'SKIP_WAITING_REJECTED' };
      }

      return { started: true, reason: 'ACTIVATED' };
    });

    if (!lockRun.locked) {
      return { started: false, reason: 'ACTIVATION_IN_PROGRESS_IN_ANOTHER_TAB' };
    }
    return lockRun.result ?? { started: false, reason: 'UNKNOWN_ERROR' };
  }

  private scheduleSafeCleanup(delayMs: number): void {
    if (this.cleanupTimer) clearTimeout(this.cleanupTimer);
    this.cleanupTimer = setTimeout(() => {
      void this.triggerSafeCleanup();
    }, delayMs);
  }

  public async triggerSafeCleanup(retainUnusedCount: number = 0): Promise<SwCleanupReport | null> {
    if (typeof navigator === 'undefined' || !navigator.serviceWorker?.controller) return null;
    if (this.registration?.waiting || this.waitingWorker) return null;

    const safety = await this.refreshSafetyState(true);
    const allClientsVerified =
      !safety.hasUncertainState &&
      safety.reason !== 'storage-unavailable' &&
      safety.liveTabs.length > 0;

    const reply = await sendSwMessageWithReply<{
      ok?: boolean;
      deleted?: string[];
      kept?: string[];
      skippedReason?: string | null;
    }>(navigator.serviceWorker.controller, {
      type: SW_MSG_CLEANUP_CACHES,
      activeClientVersions: safety.activeClientVersions,
      reportedClientCount: safety.liveTabs.length,
      allClientsVerified,
      hasBlockingExam:
        !safety.safeToActivate &&
        (safety.reason === 'self-in-exam' ||
          safety.reason === 'other-tab-in-exam' ||
          safety.reason === 'db-active-exam'),
      retainUnusedCount
    });

    if (!reply || reply.ok !== true) return null;

    const report: SwCleanupReport = {
      deleted: reply.deleted ?? [],
      kept: reply.kept ?? [],
      skippedReason: reply.skippedReason ?? null,
      checkedAtMs: Date.now()
    };
    this.emit({ lastCleanup: report });

    const hasMixedClientVersion = safety.activeClientVersions.some(
      (ver) => ver !== this.clientBuildVersion
    );
    if ((report.skippedReason || hasMixedClientVersion) && this.cleanupRetryCount < 3) {
      this.cleanupRetryCount += 1;
      this.scheduleSafeCleanup(2_500);
    } else if (!report.skippedReason && !hasMixedClientVersion) {
      this.cleanupRetryCount = 0;
    }

    return report;
  }
}

export const swUpdateController = new SwUpdateController();
