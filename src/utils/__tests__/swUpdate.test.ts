import fs from 'node:fs';
import path from 'node:path';
import { describe, it, expect, vi } from 'vitest';
import type { ActiveExamSession, CramSession } from '../../types/quiz';
import type { StorageLike } from '../errorRecovery';
import {
  PRECACHE_MANIFEST_URL,
  PRECACHE_PREFIX,
  RUNTIME_CACHE_NAME,
  buildPrecacheManifest,
  type BundleAssetDescriptor
} from '../swPrecache';
import {
  createSimpleResponse,
  executePrecacheInstall,
  handleSwFetch,
  handleSwMessage,
  type SimpleCache,
  type SimpleCacheStorage,
  type SimpleResponse,
  type SwRuntimeEnv
} from '../swRuntime';
import {
  ACTIVATE_LOCK_TTL_MS,
  SW_MSG_CLEANUP_CACHES,
  SW_MSG_GET_VERSION,
  SW_MSG_SKIP_WAITING,
  SW_MSG_VERSION_REPLY,
  TAB_STALE_TTL_MS,
  classifyActiveExamSession,
  classifyCramExamContinuity,
  evaluateControllerChangeReload,
  evaluateExamContinuity,
  evaluateMultiTabUpdateSafety,
  planSafeCacheCleanup,
  pruneTabRegistry,
  recordControllerReload,
  releaseActivateLease,
  tryAcquireActivateLease,
  validateSkipWaitingMessage,
  type TabPresenceRecord
} from '../swUpdateProtocol';

function createMemoryStorage(): StorageLike {
  const map = new Map<string, string>();
  return {
    getItem: (key) => map.get(key) ?? null,
    setItem: (key, val) => {
      map.set(key, val);
    },
    removeItem: (key) => {
      map.delete(key);
    }
  };
}

function createMemoryCaches() {
  const stores = new Map<string, Map<string, SimpleResponse>>();

  const cachesApi: SimpleCacheStorage = {
    async open(cacheName: string): Promise<SimpleCache> {
      let map = stores.get(cacheName);
      if (!map) {
        map = new Map<string, SimpleResponse>();
        stores.set(cacheName, map);
      }
      return {
        async match(key: string) {
          return map!.get(key)?.clone();
        },
        async put(key: string, response: SimpleResponse) {
          map!.set(key, response.clone());
        }
      };
    },
    async match(key: string) {
      for (const map of stores.values()) {
        const hit = map.get(key);
        if (hit) return hit.clone();
      }
      return undefined;
    },
    async delete(cacheName: string) {
      return stores.delete(cacheName);
    },
    async keys() {
      return Array.from(stores.keys());
    }
  };

  return { stores, cachesApi };
}

function makeBundle(tag: string): BundleAssetDescriptor[] {
  return [
    { fileName: 'index.html', type: 'asset', sizeBytes: 2700, signature: `html-${tag}` },
    { fileName: `assets/index-${tag}.js`, type: 'chunk', isEntry: true, sizeBytes: 250000, signature: `entry-${tag}` },
    { fileName: `assets/vendor-${tag}.js`, type: 'chunk', sizeBytes: 540000, signature: `vendor-${tag}` },
    { fileName: `assets/questions-data-${tag}.js`, type: 'chunk', sizeBytes: 475000, signature: `qdata-${tag}` },
    { fileName: `assets/Cram120Container-${tag}.js`, type: 'chunk', isDynamicEntry: true, sizeBytes: 80000, signature: `cram-${tag}` },
    { fileName: `assets/confetti-${tag}.js`, type: 'chunk', isDynamicEntry: true, sizeBytes: 10000, signature: `confetti-${tag}` },
    { fileName: `assets/index-${tag}.css`, type: 'asset', sizeBytes: 98000, signature: `css-${tag}` }
  ];
}

function makeResponsesForManifest(manifest: ReturnType<typeof buildPrecacheManifest>, tag: string) {
  const map = new Map<string, SimpleResponse>();
  map.set(
    PRECACHE_MANIFEST_URL,
    createSimpleResponse(JSON.stringify(manifest), {
      status: 200,
      contentType: 'application/json'
    })
  );
  for (const url of manifest.required) {
    let ct = 'text/html; charset=utf-8';
    if (url.endsWith('.js')) ct = 'application/javascript; charset=utf-8';
    else if (url.endsWith('.css')) ct = 'text/css; charset=utf-8';
    else if (url.endsWith('.webmanifest')) ct = 'application/manifest+json';
    else if (url.endsWith('.svg')) ct = 'image/svg+xml';
    else if (url.endsWith('.png')) ct = 'image/png';
    map.set(url, createSimpleResponse(`${tag}:${url}`, { status: 200, contentType: ct }));
  }
  return map;
}

function makeActiveExamSession(overrides: Partial<ActiveExamSession> = {}): ActiveExamSession {
  return {
    examId: 'exam_1001',
    profileId: 'B_2025_TRANSITION',
    title: 'Đề thi ngẫu nhiên #101',
    questionBankVersionId: 'qb-2025',
    questionIds: ['q-1', 'q-2', 'q-3'],
    startedAt: '2026-12-20T10:00:00.000Z',
    allocatedDurationSeconds: 1200,
    answers: {},
    isSubmitted: false,
    ...overrides
  };
}

function makeCramSession(overrides: Partial<CramSession> = {}): CramSession {
  return {
    id: 'cram_1001',
    mode: 'cram-120',
    profileId: 'B_2025_TRANSITION',
    status: 'active',
    currentStage: 'exam-1',
    startedAt: '2026-12-20T10:00:00.000Z',
    deadlineAt: '2026-12-20T12:00:00.000Z',
    isPaused: false,
    totalPausedSeconds: 0,
    sessionSeed: 100,
    exam1Seed: 101,
    exam2Seed: 102,
    budget: {
      criticalTriage: 900,
      criticalRepair: 1200,
      analysis: 600,
      weaknessSprint: 1500,
      finalCheck: 600,
      exam1: 1200,
      exam2: 1200,
      total: 7200
    },
    stageStartedAt: '2026-12-20T10:30:00.000Z',
    triageAnsweredIds: [],
    triageMistakeIds: [],
    criticalRepairRemainingIds: [],
    exam1MistakeIds: [],
    exam2MistakeIds: [],
    weakQuestionIds: [],
    finalCheckRemainingIds: [],
    activeCramExam: {
      examNumber: 1,
      startedAt: '2026-12-20T10:30:00.000Z',
      totalPausedSeconds: 0,
      answers: {},
      currentIndex: 0
    },
    ...overrides
  };
}

describe('AUD-02 — Controlled Service Worker Update & Message Validation', () => {
  it('SW mới cài đặt xong nhưng không tự activate; chỉ gọi skipWaiting khi nhận message hợp lệ', async () => {
    const manifestA = buildPrecacheManifest(makeBundle('aaaa1111'));
    const manifestB = buildPrecacheManifest(makeBundle('bbbb2222'));
    const mapB = makeResponsesForManifest(manifestB, 'buildB');
    const { stores, cachesApi } = createMemoryCaches();

    // Pre-populate Build A cache + runtime cache
    const cacheA = await cachesApi.open(manifestA.cacheName);
    await cacheA.put('/index.html', createSimpleResponse('buildA:/index.html', { status: 200, contentType: 'text/html' }));
    const runtime = await cachesApi.open(RUNTIME_CACHE_NAME);
    await runtime.put('/images/q-301.png', createSimpleResponse('png', { status: 200, contentType: 'image/png' }));

    const events: string[] = [];
    const skipWaiting = vi.fn(async () => {
      events.push('skipWaiting');
    });

    // 1. Install Build B -> precache hoàn tất, KHÔNG gọi skipWaiting
    await executePrecacheInstall({
      origin: 'https://gplx.local',
      precacheName: manifestB.cacheName,
      precacheVersion: manifestB.version,
      caches: cachesApi,
      fetch: async (url) => mapB.get(url)!.clone()
    });
    events.push('installed-waiting');

    expect(skipWaiting).not.toHaveBeenCalled();
    expect(stores.has(manifestA.cacheName)).toBe(true);
    expect(stores.has(manifestB.cacheName)).toBe(true);

    // 2. Truy vấn version từ SW đang waiting
    const verReply = await handleSwMessage(
      { type: SW_MSG_GET_VERSION },
      'https://gplx.local',
      {
        origin: 'https://gplx.local',
        precacheVersion: manifestB.version,
        precacheName: manifestB.cacheName,
        caches: cachesApi,
        skipWaiting,
        getLiveWindowClientCount: async () => 1
      }
    );
    expect(verReply).toEqual({
      type: SW_MSG_VERSION_REPLY,
      version: manifestB.version,
      cacheName: manifestB.cacheName
    });

    // 3. Gửi yêu cầu kích hoạt hợp lệ -> gọi skipWaiting đúng thứ tự
    const ack = await handleSwMessage(
      { type: SW_MSG_SKIP_WAITING, targetVersion: manifestB.version },
      'https://gplx.local',
      {
        origin: 'https://gplx.local',
        precacheVersion: manifestB.version,
        precacheName: manifestB.cacheName,
        caches: cachesApi,
        skipWaiting,
        getLiveWindowClientCount: async () => 1
      }
    );
    expect(ack).toEqual({
      type: 'TDY_SW_ACK',
      ok: true,
      action: 'skipWaiting',
      version: manifestB.version
    });
    expect(skipWaiting).toHaveBeenCalledTimes(1);
    expect(events).toEqual(['installed-waiting', 'skipWaiting']);
  });

  it('từ chối tuyệt đối mọi message không hợp lệ (sai type, sai version, khác origin, payload rác)', async () => {
    const { cachesApi } = createMemoryCaches();
    const skipWaiting = vi.fn(async () => {});
    const ctx = {
      origin: 'https://gplx.local',
      precacheVersion: 'bbbb22223333',
      precacheName: `${PRECACHE_PREFIX}bbbb22223333`,
      caches: cachesApi,
      skipWaiting,
      getLiveWindowClientCount: async () => 1
    };

    const invalidCases: Array<{ data: unknown; origin: string | null }> = [
      { data: null, origin: 'https://gplx.local' },
      { data: 'SKIP_WAITING', origin: 'https://gplx.local' },
      { data: { type: 'SKIP_WAITING' }, origin: 'https://gplx.local' },
      { data: { type: SW_MSG_SKIP_WAITING }, origin: 'https://gplx.local' },
      { data: { type: SW_MSG_SKIP_WAITING, targetVersion: 'aaaa11119999' }, origin: 'https://gplx.local' },
      { data: { type: SW_MSG_SKIP_WAITING, targetVersion: 'bbbb22223333' }, origin: 'https://evil.example' },
      { data: { type: SW_MSG_GET_VERSION }, origin: 'https://evil.example' },
      { data: { type: SW_MSG_CLEANUP_CACHES, activeClientVersions: 'not-array' }, origin: 'https://gplx.local' }
    ];

    for (const c of invalidCases) {
      const reply = await handleSwMessage(c.data, c.origin, ctx);
      expect(reply.ok).toBe(false);
    }

    expect(skipWaiting).not.toHaveBeenCalled();
    expect(validateSkipWaitingMessage({ type: SW_MSG_SKIP_WAITING, targetVersion: 'bbbb22223333' }, 'bbbb22223333', 'https://evil.example', 'https://gplx.local').valid).toBe(false);
  });

  it('precache Build B thất bại không phá hủy cache Build A và runtime cache hiện tại', async () => {
    const manifestA = buildPrecacheManifest(makeBundle('aaaa1111'));
    const mapA = makeResponsesForManifest(manifestA, 'buildA');
    const manifestB = buildPrecacheManifest(makeBundle('bbbb2222'));
    const mapB = makeResponsesForManifest(manifestB, 'buildB');
    // Làm hỏng 1 asset bắt buộc của Build B (404)
    mapB.set(
      `/assets/Cram120Container-bbbb2222.js`,
      createSimpleResponse('missing', { status: 404, contentType: 'text/plain' })
    );

    const { stores, cachesApi } = createMemoryCaches();
    await executePrecacheInstall({
      origin: 'https://gplx.local',
      precacheName: manifestA.cacheName,
      precacheVersion: manifestA.version,
      caches: cachesApi,
      fetch: async (url) => mapA.get(url)!.clone()
    });
    const runtime = await cachesApi.open(RUNTIME_CACHE_NAME);
    await runtime.put('/images/q-301.png', createSimpleResponse('png-data', { status: 200, contentType: 'image/png' }));

    const logger = { warn: vi.fn(), error: vi.fn() };
    await expect(
      executePrecacheInstall({
        origin: 'https://gplx.local',
        precacheName: manifestB.cacheName,
        precacheVersion: manifestB.version,
        caches: cachesApi,
        logger,
        fetch: async (url) => mapB.get(url)!.clone()
      })
    ).rejects.toThrow();

    // Cache B dang dở bị dọn, Cache A và Runtime Cache còn nguyên vẹn 100%
    expect(stores.has(manifestB.cacheName)).toBe(false);
    expect(stores.has(manifestA.cacheName)).toBe(true);
    expect(stores.get(manifestA.cacheName)?.size).toBe(manifestA.required.length);
    expect(stores.get(RUNTIME_CACHE_NAME)?.has('/images/q-301.png')).toBe(true);
  });

  it('offline trong lúc SW Build B đang waiting: ứng dụng vẫn hoạt động bình thường trên cache Build A', async () => {
    const manifestA = buildPrecacheManifest(makeBundle('aaaa1111'));
    const mapA = makeResponsesForManifest(manifestA, 'buildA');
    const manifestB = buildPrecacheManifest(makeBundle('bbbb2222'));
    const mapB = makeResponsesForManifest(manifestB, 'buildB');
    const { cachesApi } = createMemoryCaches();

    await executePrecacheInstall({
      origin: 'https://gplx.local',
      precacheName: manifestA.cacheName,
      precacheVersion: manifestA.version,
      caches: cachesApi,
      fetch: async (url) => mapA.get(url)!.clone()
    });
    await executePrecacheInstall({
      origin: 'https://gplx.local',
      precacheName: manifestB.cacheName,
      precacheVersion: manifestB.version,
      caches: cachesApi,
      fetch: async (url) => mapB.get(url)!.clone()
    });

    // Offline khi controller vẫn là Build A (Build B đang waiting)
    const offlineEnvA: SwRuntimeEnv = {
      origin: 'https://gplx.local',
      precacheName: manifestA.cacheName,
      precacheVersion: manifestA.version,
      caches: cachesApi,
      fetch: async () => {
        throw new TypeError('Offline');
      }
    };

    const navRes = await handleSwFetch(
      { url: 'https://gplx.local/', method: 'GET', mode: 'navigate' },
      offlineEnvA
    );
    const cramRes = await handleSwFetch(
      { url: `https://gplx.local/assets/Cram120Container-aaaa1111.js`, method: 'GET' },
      offlineEnvA
    );

    expect(navRes?.status).toBe(200);
    expect(navRes?.body).toBe('buildA:/index.html');
    expect(cramRes?.status).toBe(200);
    expect(cramRes?.body).toBe('buildA:/assets/Cram120Container-aaaa1111.js');
  });

  it('chống Split-Brain khi F5 lúc Build B đang waiting: navigate trả HTML Build A từ precache A và không đầu độc cache A', async () => {
    const manifestA = buildPrecacheManifest(makeBundle('aaaa1111'));
    const mapA = makeResponsesForManifest(manifestA, 'buildA');
    const manifestB = buildPrecacheManifest(makeBundle('bbbb2222'));
    const mapB = makeResponsesForManifest(manifestB, 'buildB');
    const { stores, cachesApi } = createMemoryCaches();

    await executePrecacheInstall({
      origin: 'https://gplx.local',
      precacheName: manifestA.cacheName,
      precacheVersion: manifestA.version,
      caches: cachesApi,
      fetch: async (url) => mapA.get(url)!.clone()
    });
    await executePrecacheInstall({
      origin: 'https://gplx.local',
      precacheName: manifestB.cacheName,
      precacheVersion: manifestB.version,
      caches: cachesApi,
      fetch: async (url) => mapB.get(url)!.clone()
    });

    // Server lúc này đã phục vụ HTML Build B, nhưng SW đang active kiểm soát tab vẫn là Build A
    const networkFetch = vi.fn(async () => mapB.get('/index.html')!.clone());
    const onlineEnvA: SwRuntimeEnv = {
      origin: 'https://gplx.local',
      precacheName: manifestA.cacheName,
      precacheVersion: manifestA.version,
      caches: cachesApi,
      fetch: networkFetch
    };

    const navRes = await handleSwFetch(
      { url: 'https://gplx.local/exam-room', method: 'GET', mode: 'navigate' },
      onlineEnvA
    );

    expect(navRes?.status).toBe(200);
    expect(navRes?.body).toBe('buildA:/index.html');
    expect(networkFetch).not.toHaveBeenCalled();
    // Precache Build A tuyệt đối không bị ghi đè bằng HTML Build B
    expect(stores.get(manifestA.cacheName)?.get('/index.html')?.body).toBe('buildA:/index.html');
  });
});

describe('AUD-02 — Exam Continuity, Multi-Tab Coordination & Stale Handling', () => {
  const BASE_NOW = Date.parse('2026-12-20T10:10:00.000Z');

  it('phân biệt chính xác phiên thi đang diễn ra, đã submit, đã hết hạn và không hợp lệ', () => {
    const inProgress = makeActiveExamSession();
    const submittedFlag = makeActiveExamSession({ examId: 'exam_sub_1', isSubmitted: true });
    const submittedInHistory = makeActiveExamSession({ examId: 'exam_sub_2', isSubmitted: false });
    const expired = makeActiveExamSession({
      examId: 'exam_exp',
      startedAt: '2026-12-20T09:00:00.000Z',
      allocatedDurationSeconds: 1200
    });
    const invalid = makeActiveExamSession({ examId: '', questionIds: [] });

    const historySet = new Set(['exam_sub_2']);

    expect(classifyActiveExamSession(inProgress, historySet, BASE_NOW)).toBe('in-progress');
    expect(classifyActiveExamSession(submittedFlag, historySet, BASE_NOW)).toBe('submitted');
    expect(classifyActiveExamSession(submittedInHistory, historySet, BASE_NOW)).toBe('submitted');
    expect(classifyActiveExamSession(expired, historySet, BASE_NOW)).toBe('expired');
    expect(classifyActiveExamSession(invalid, historySet, BASE_NOW)).toBe('invalid');

    const cramActiveExam = makeCramSession();
    const cramDrillOnly = makeCramSession({ currentStage: 'critical-triage', activeCramExam: undefined });
    const cramCompleted = makeCramSession({ status: 'completed' });
    const cramPausedExam = makeCramSession({
      isPaused: true,
      pausedAt: '2026-12-20T10:35:00.000Z',
      deadlineAt: '2026-12-20T10:40:00.000Z'
    });
    const cramNow = Date.parse('2026-12-20T10:35:00.000Z');
    const laterNow = Date.parse('2026-12-20T15:00:00.000Z');

    expect(classifyCramExamContinuity(cramActiveExam, cramNow)).toBe('in-progress');
    expect(classifyCramExamContinuity(cramDrillOnly, cramNow)).toBe('submitted');
    expect(classifyCramExamContinuity(cramCompleted, cramNow)).toBe('submitted');
    expect(classifyCramExamContinuity(cramPausedExam, laterNow)).toBe('in-progress');
    expect(classifyCramExamContinuity(cramActiveExam, laterNow)).toBe('expired');
  });

  it('không cho phép cập nhật khi Tab A đang thi, và mở khóa cập nhật ngay khi Tab A kết thúc bài thi', () => {
    const tabAExam: TabPresenceRecord = {
      tabId: 'tab_A',
      buildVersion: 'aaaa11112222',
      activeExamId: 'exam_1001',
      inExamView: true,
      status: 'active',
      lastHeartbeatMs: BASE_NOW - 2_000,
      updatedAtMs: BASE_NOW - 2_000
    };
    const tabBDashboard: TabPresenceRecord = {
      tabId: 'tab_B',
      buildVersion: 'aaaa11112222',
      activeExamId: null,
      inExamView: false,
      status: 'active',
      lastHeartbeatMs: BASE_NOW,
      updatedAtMs: BASE_NOW
    };

    const dbActive = evaluateExamContinuity({
      activeSessions: [makeActiveExamSession()],
      cramSessions: [],
      submittedExamIds: new Set(),
      nowMs: BASE_NOW
    });

    // Tab B kiểm tra khi Tab A đang thi -> bị chặn (other-tab-in-exam)
    const duringExam = evaluateMultiTabUpdateSafety({
      selfTabId: 'tab_B',
      selfInExamView: false,
      selfActiveExamId: null,
      registry: { tab_A: tabAExam, tab_B: tabBDashboard },
      dbContinuity: dbActive,
      storageAvailable: true,
      nowMs: BASE_NOW
    });
    expect(duringExam.safeToActivate).toBe(false);
    expect(duringExam.reason).toBe('other-tab-in-exam');
    expect(duringExam.hasBlockingExamInOtherTab).toBe(true);

    // Tab A đóng đột ngột nhưng bài thi vẫn chưa nộp trong IndexedDB -> Tab B VẪN bị chặn (db-active-exam)
    const afterTabAClosedButExamSaved = evaluateMultiTabUpdateSafety({
      selfTabId: 'tab_B',
      selfInExamView: false,
      selfActiveExamId: null,
      registry: { tab_B: tabBDashboard },
      dbContinuity: dbActive,
      storageAvailable: true,
      nowMs: BASE_NOW
    });
    expect(afterTabAClosedButExamSaved.safeToActivate).toBe(false);
    expect(afterTabAClosedButExamSaved.reason).toBe('db-active-exam');

    // Tab A nộp bài xong -> IndexedDB trống + Tab A không còn activeExamId -> an toàn cập nhật!
    const dbEmpty = evaluateExamContinuity({
      activeSessions: [],
      cramSessions: [],
      submittedExamIds: new Set(['exam_1001']),
      nowMs: BASE_NOW + 5_000
    });
    const afterSubmit = evaluateMultiTabUpdateSafety({
      selfTabId: 'tab_B',
      selfInExamView: false,
      selfActiveExamId: null,
      registry: {
        tab_A: { ...tabAExam, activeExamId: null, inExamView: false, lastHeartbeatMs: BASE_NOW + 5_000 },
        tab_B: { ...tabBDashboard, lastHeartbeatMs: BASE_NOW + 5_000 }
      },
      dbContinuity: dbEmpty,
      storageAvailable: true,
      nowMs: BASE_NOW + 5_000
    });
    expect(afterSubmit.safeToActivate).toBe(true);
    expect(afterSubmit.reason).toBe('safe');
  });

  it('xử lý tab đóng bất thường/crash, stale TTL và không hiểu nhầm background tab còn sống đã trả PONG', () => {
    const crashedTab: TabPresenceRecord = {
      tabId: 'tab_crashed',
      buildVersion: 'aaaa11112222',
      activeExamId: 'exam_old',
      inExamView: true,
      status: 'active',
      lastHeartbeatMs: BASE_NOW - 3_000,
      updatedAtMs: BASE_NOW - 3_000
    };
    const staleTab: TabPresenceRecord = {
      tabId: 'tab_stale',
      buildVersion: 'aaaa11112222',
      activeExamId: 'exam_stale',
      inExamView: true,
      status: 'active',
      lastHeartbeatMs: BASE_NOW - TAB_STALE_TTL_MS - 5_000,
      updatedAtMs: BASE_NOW - TAB_STALE_TTL_MS - 5_000
    };
    const throttledAliveTab: TabPresenceRecord = {
      tabId: 'tab_bg_alive',
      buildVersion: 'aaaa11112222',
      activeExamId: 'exam_live',
      inExamView: true,
      status: 'active',
      lastHeartbeatMs: BASE_NOW - TAB_STALE_TTL_MS - 10_000,
      updatedAtMs: BASE_NOW - TAB_STALE_TTL_MS - 10_000
    };

    const pruned = pruneTabRegistry(
      { tab_crashed: crashedTab, tab_stale: staleTab, tab_bg_alive: throttledAliveTab },
      BASE_NOW,
      TAB_STALE_TTL_MS,
      new Set(['tab_crashed']), // Web Locks xác nhận tab_crashed đã chết
      new Set(['tab_bg_alive']) // BroadcastChannel PONG xác nhận tab_bg_alive vẫn sống
    );

    expect(pruned.prunedStaleTabIds.sort()).toEqual(['tab_crashed', 'tab_stale']);
    expect(Object.keys(pruned.liveRegistry)).toEqual(['tab_bg_alive']);

    // Khi storage không khả dụng hoặc trạng thái tab không chắc chắn -> fail-safe không kích hoạt
    const uncertain = evaluateMultiTabUpdateSafety({
      selfTabId: 'tab_B',
      selfInExamView: false,
      selfActiveExamId: null,
      registry: {},
      dbContinuity: evaluateExamContinuity({ activeSessions: [], cramSessions: [], submittedExamIds: new Set() }),
      storageAvailable: false,
      nowMs: BASE_NOW
    });
    expect(uncertain.safeToActivate).toBe(false);
    expect(uncertain.reason).toBe('storage-unavailable');
  });

  it('nhiều tab cùng phát hiện bản cập nhật: chỉ 1 tab giữ activation lease tại một thời điểm, lease hết hạn tự giải phóng', () => {
    const storage = createMemoryStorage();
    const t0 = 1_700_000_000_000;

    const tab1 = tryAcquireActivateLease(storage, 'tab_1', 'bbbb22223333', t0);
    const tab2 = tryAcquireActivateLease(storage, 'tab_2', 'bbbb22223333', t0 + 1_000);
    expect(tab1.acquired).toBe(true);
    expect(tab2.acquired).toBe(false);
    expect(tab2.holderTabId).toBe('tab_1');

    // Tab 1 crash không release -> sau ACTIVATE_LOCK_TTL_MS, Tab 2 tự tiếp quản được (không khóa vô hạn)
    const tab2AfterExpiry = tryAcquireActivateLease(
      storage,
      'tab_2',
      'bbbb22223333',
      t0 + ACTIVATE_LOCK_TTL_MS + 1
    );
    expect(tab2AfterExpiry.acquired).toBe(true);

    // Tab 1 cố release lease của Tab 2 -> không xóa nhầm
    releaseActivateLease(storage, 'tab_1');
    const tab3Blocked = tryAcquireActivateLease(storage, 'tab_3', 'bbbb22223333', t0 + ACTIVATE_LOCK_TTL_MS + 500);
    expect(tab3Blocked.acquired).toBe(false);

    releaseActivateLease(storage, 'tab_2');
    const tab3Acquired = tryAcquireActivateLease(storage, 'tab_3', 'bbbb22223333', t0 + ACTIVATE_LOCK_TTL_MS + 600);
    expect(tab3Acquired.acquired).toBe(true);
  });

  it('controllerchange không tạo reload loop (chặn initial claim, tab đang thi, duplicate transition và rate limit)', () => {
    const sessionStorage = createMemoryStorage();
    const t0 = 1_700_000_000_000;

    // 1. Lần cài SW đầu tiên -> không reload
    expect(
      evaluateControllerChangeReload({
        hadControllerAtStartup: false,
        isTabInExam: false,
        hasAlreadyReloaded: false,
        fromVersion: 'aaaa11112222',
        toVersion: 'bbbb22223333',
        storage: sessionStorage,
        nowMs: t0
      })
    ).toEqual({ shouldReload: false, reason: 'INITIAL_SW_CLAIM' });

    // 2. Tab đang thi -> tuyệt đối không reload
    expect(
      evaluateControllerChangeReload({
        hadControllerAtStartup: true,
        isTabInExam: true,
        hasAlreadyReloaded: false,
        fromVersion: 'aaaa11112222',
        toVersion: 'bbbb22223333',
        storage: sessionStorage,
        nowMs: t0
      })
    ).toEqual({ shouldReload: false, reason: 'TAB_IN_EXAM' });

    // 3. Controlled update hợp lệ lần đầu -> cho phép reload 1 lần
    const first = evaluateControllerChangeReload({
      hadControllerAtStartup: true,
      isTabInExam: false,
      hasAlreadyReloaded: false,
      fromVersion: 'aaaa11112222',
      toVersion: 'bbbb22223333',
      storage: sessionStorage,
      nowMs: t0
    });
    expect(first.shouldReload).toBe(true);
    recordControllerReload(sessionStorage, 'aaaa11112222', 'bbbb22223333', t0);

    // 4. Lặp lại cùng transition trong cửa sổ 30s -> chặn vòng lặp reload
    const duplicate = evaluateControllerChangeReload({
      hadControllerAtStartup: true,
      isTabInExam: false,
      hasAlreadyReloaded: false,
      fromVersion: 'aaaa11112222',
      toVersion: 'bbbb22223333',
      storage: sessionStorage,
      nowMs: t0 + 5_000
    });
    expect(duplicate).toEqual({ shouldReload: false, reason: 'DUPLICATE_TRANSITION_IN_WINDOW' });
  });
});

describe('AUD-02 — Safe Cache Cleanup & Runtime/Foreign Cache Protection', () => {
  const CACHE_A = `${PRECACHE_PREFIX}aaaa11112222`;
  const CACHE_B = `${PRECACHE_PREFIX}bbbb22223333`;
  const CACHE_C = `${PRECACHE_PREFIX}cccc33334444`;
  const FOREIGN_CACHE = 'other-app-cache-v1';

  it('không xóa cache đang được client sử dụng, runtime cache, cache ứng dụng khác, hoặc khi còn client chưa xác minh', async () => {
    // 1. Tab vẫn đang chạy Build A -> giữ nguyên CACHE_A
    const planWithClientOnA = planSafeCacheCleanup({
      cacheNames: [CACHE_A, CACHE_B, CACHE_C, RUNTIME_CACHE_NAME, FOREIGN_CACHE],
      currentVersion: 'cccc33334444',
      activeClientVersions: ['aaaa11112222', 'cccc33334444'],
      allClientsVerified: true,
      reportedClientCount: 2,
      liveWindowClientCount: 2,
      hasBlockingExam: false
    });
    expect(planWithClientOnA.toDelete).toEqual([CACHE_B]);
    expect(planWithClientOnA.toKeep).toContain(CACHE_A);
    expect(planWithClientOnA.toKeep).toContain(CACHE_C);
    expect(planWithClientOnA.toKeep).toContain(RUNTIME_CACHE_NAME);
    expect(planWithClientOnA.toKeep).toContain(FOREIGN_CACHE);

    // 2. Có window client chưa báo danh (reportedClientCount < liveWindowClientCount) -> KHÔNG xóa gì cả
    const planUnreported = planSafeCacheCleanup({
      cacheNames: [CACHE_A, CACHE_B, RUNTIME_CACHE_NAME],
      currentVersion: 'bbbb22223333',
      activeClientVersions: ['bbbb22223333'],
      allClientsVerified: true,
      reportedClientCount: 1,
      liveWindowClientCount: 2,
      hasBlockingExam: false
    });
    expect(planUnreported.toDelete).toEqual([]);
    expect(planUnreported.skippedReason).toBe('UNREPORTED_LIVE_WINDOW_CLIENT');

    // 3. Đang có phiên thi -> KHÔNG xóa gì cả
    const planDuringExam = planSafeCacheCleanup({
      cacheNames: [CACHE_A, CACHE_B, RUNTIME_CACHE_NAME],
      currentVersion: 'bbbb22223333',
      activeClientVersions: ['bbbb22223333'],
      allClientsVerified: true,
      reportedClientCount: 1,
      liveWindowClientCount: 1,
      hasBlockingExam: true
    });
    expect(planDuringExam.toDelete).toEqual([]);
    expect(planDuringExam.skippedReason).toBe('ACTIVE_EXAM_IN_PROGRESS');
  });

  it('xóa cache cũ không còn client sử dụng qua handleSwMessage và bảo toàn tuyệt đối runtime/foreign cache', async () => {
    const { stores, cachesApi } = createMemoryCaches();
    await (await cachesApi.open(CACHE_A)).put('/index.html', createSimpleResponse('A', { status: 200 }));
    await (await cachesApi.open(CACHE_B)).put('/index.html', createSimpleResponse('B', { status: 200 }));
    await (await cachesApi.open(RUNTIME_CACHE_NAME)).put('/images/q-301.png', createSimpleResponse('img', { status: 200 }));
    await (await cachesApi.open(FOREIGN_CACHE)).put('/x', createSimpleResponse('ext', { status: 200 }));

    const reply = await handleSwMessage(
      {
        type: SW_MSG_CLEANUP_CACHES,
        activeClientVersions: ['bbbb22223333'],
        reportedClientCount: 2,
        allClientsVerified: true,
        hasBlockingExam: false,
        retainUnusedCount: 0
      },
      'https://gplx.local',
      {
        origin: 'https://gplx.local',
        precacheVersion: 'bbbb22223333',
        precacheName: CACHE_B,
        caches: cachesApi,
        skipWaiting: async () => {},
        getLiveWindowClientCount: async () => 2
      }
    );

    expect(reply.ok).toBe(true);
    expect(reply.deleted).toEqual([CACHE_A]);
    expect(stores.has(CACHE_A)).toBe(false);
    expect(stores.has(CACHE_B)).toBe(true);
    expect(stores.has(RUNTIME_CACHE_NAME)).toBe(true);
    expect(stores.has(FOREIGN_CACHE)).toBe(true);
  });
});

describe('AUD-02 — Kiểm định đồng bộ public/sw.js & vercel.json', () => {
  it('public/sw.js không tự gọi self.skipWaiting() trong install và hỗ trợ đầy đủ message protocol', () => {
    const swSource = fs.readFileSync(path.resolve(process.cwd(), 'public/sw.js'), 'utf8');
    const installBlockMatch = swSource.match(
      /self\.addEventListener\('install',\s*\(event\)\s*=>\s*\{([\s\S]*?)\}\);/
    );
    expect(installBlockMatch).not.toBeNull();
    const installBodyWithoutComments = installBlockMatch![1]
      .replace(/\/\/[^\n]*/g, '')
      .replace(/\/\*[\s\S]*?\*\//g, '');
    expect(installBodyWithoutComments).not.toContain('skipWaiting');
    expect(swSource).toContain("self.addEventListener('message'");
    expect(swSource).toContain('TDY_SW_SKIP_WAITING');
    expect(swSource).toContain('TDY_SW_CLEANUP_CACHES');
    expect(swSource).toContain('TDY_SW_GET_VERSION');
    // Đảm bảo chỉ có đúng 1 placeholder __PRECACHE_VERSION__ (tại hằng PRECACHE_VERSION)
    // để vite.config.ts replaceAll không làm hỏng các câu điều kiện kiểm tra runtime
    const placeholderMatches = swSource.match(/__PRECACHE_VERSION__/g) ?? [];
    expect(placeholderMatches).toHaveLength(1);
  });

  it('vercel.json đặt Cache-Control đúng thứ tự ưu tiên, giữ security headers và không rewrite SW/manifest sang HTML', () => {
    const vercelConfig = JSON.parse(
      fs.readFileSync(path.resolve(process.cwd(), 'vercel.json'), 'utf8')
    ) as {
      rewrites: Array<{ source: string; destination: string }>;
      headers: Array<{ source: string; headers: Array<{ key: string; value: string }> }>;
    };

    // 1. Rewrite SPA không nuốt /sw.js, /precache-manifest.json, /assets/*, /images/*
    const spaRewrite = vercelConfig.rewrites[0];
    expect(spaRewrite.destination).toBe('/index.html');
    const re = new RegExp(`^${spaRewrite.source}$`);
    expect(re.test('/practice/chapter-5')).toBe(true);
    expect(re.test('/')).toBe(true);
    expect(re.test('/sw.js')).toBe(false);
    expect(re.test('/precache-manifest.json')).toBe(false);
    expect(re.test('/manifest.webmanifest')).toBe(false);
    expect(re.test('/assets/index-abc.js')).toBe(false);
    expect(re.test('/images/q-301.png')).toBe(false);

    // 2. Tính effective headers cho từng đường dẫn theo thứ tự ghi đè từ trên xuống dưới của Vercel
    const resolveHeaders = (pathname: string) => {
      const merged: Record<string, string> = {};
      for (const rule of vercelConfig.headers) {
        const ruleRegex = new RegExp(`^${rule.source}$`);
        if (ruleRegex.test(pathname)) {
          for (const h of rule.headers) {
            merged[h.key] = h.value;
          }
        }
      }
      return merged;
    };

    const swHeaders = resolveHeaders('/sw.js');
    expect(swHeaders['Cache-Control']).toBe('no-cache, no-store, must-revalidate');
    expect(swHeaders['X-Content-Type-Options']).toBe('nosniff');
    expect(swHeaders['X-Frame-Options']).toBe('DENY');

    const manifestJsonHeaders = resolveHeaders('/precache-manifest.json');
    expect(manifestJsonHeaders['Cache-Control']).toBe('no-cache, no-store, must-revalidate');

    const indexHeaders = resolveHeaders('/index.html');
    expect(indexHeaders['Cache-Control']).toBe('no-cache, must-revalidate');

    const spaRouteHeaders = resolveHeaders('/exam-room');
    expect(spaRouteHeaders['Cache-Control']).toBe('no-cache, must-revalidate');

    const hashedAssetHeaders = resolveHeaders('/assets/index-DWnj3Q_Q.js');
    expect(hashedAssetHeaders['Cache-Control']).toBe('public, max-age=31536000, immutable');

    const imageHeaders = resolveHeaders('/images/q-301.png');
    expect(imageHeaders['Cache-Control']).toBe('public, max-age=31536000, immutable');

    const webManifestHeaders = resolveHeaders('/manifest.webmanifest');
    expect(webManifestHeaders['Cache-Control']).toBe('public, max-age=0, must-revalidate');
  });
});
