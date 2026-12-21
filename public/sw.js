const PRECACHE_VERSION = '__PRECACHE_VERSION__';
const UNSTAMPED_PLACEHOLDER = '__PRECACHE_' + 'VERSION__';
const PRECACHE_PREFIX = 'tdytools-gplx-precache-';
const PRECACHE_NAME = `${PRECACHE_PREFIX}${PRECACHE_VERSION}`;
const RUNTIME_CACHE_NAME = 'tdytools-gplx-runtime-v1';
const PRECACHE_MANIFEST_URL = '/precache-manifest.json';

const OFFLINE_FALLBACK_HTML =
  '<!doctype html><html lang="vi"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1.0"><title>Ngoại tuyến — GPLX Hạng B</title></head><body style="font-family:system-ui,sans-serif;padding:24px;max-width:520px;margin:40px auto;line-height:1.5;color:#0f172a;background:#f8fafc"><h1>Đang ở chế độ ngoại tuyến</h1><p>Không tìm thấy bản lưu ngoại tuyến của ứng dụng. Vui lòng kết nối mạng và tải lại trang. Dữ liệu học tập và bài thi trong trình duyệt vẫn được giữ an toàn.</p></body></html>';

function isDevServerUrl(url) {
  return (
    url.pathname.startsWith('/@') ||
    url.pathname.startsWith('/src/') ||
    url.pathname.includes('node_modules') ||
    url.searchParams.has('t')
  );
}

function isValidPrecacheUrl(rawUrl) {
  if (typeof rawUrl !== 'string' || !rawUrl || rawUrl.trim() !== rawUrl) return false;
  if (!rawUrl.startsWith('/') || rawUrl.startsWith('//')) return false;
  if (rawUrl.includes('..') || rawUrl.includes('\\')) return false;
  if (/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(rawUrl)) return false;

  const parsed = new URL(rawUrl, self.location.origin);
  if (parsed.origin !== self.location.origin) return false;
  if (isDevServerUrl(parsed)) return false;

  const p = parsed.pathname.toLowerCase();
  if (p.endsWith('.map') || p.startsWith('/images/')) return false;
  if (p === '/sw.js' || p === PRECACHE_MANIFEST_URL) return false;
  return true;
}

function isExpectedContentType(urlPath, contentType) {
  const pathOnly = urlPath.split('?')[0].split('#')[0].toLowerCase();
  const ct = (contentType || '').toLowerCase();

  if (pathOnly === '/' || pathOnly.endsWith('.html')) {
    return ct.includes('text/html');
  }
  if (pathOnly.endsWith('.js') || pathOnly.endsWith('.mjs')) {
    return ct.includes('javascript') && !ct.includes('text/html');
  }
  if (pathOnly.endsWith('.css')) {
    return ct.includes('text/css');
  }
  if (pathOnly.endsWith('.json') || pathOnly.endsWith('.webmanifest')) {
    return ct.includes('json') || ct.includes('manifest');
  }
  if (pathOnly.endsWith('.svg')) {
    return ct.includes('image/svg');
  }
  if (
    pathOnly.endsWith('.png') ||
    pathOnly.endsWith('.jpg') ||
    pathOnly.endsWith('.jpeg') ||
    pathOnly.endsWith('.webp') ||
    pathOnly.endsWith('.ico')
  ) {
    return ct.includes('image/');
  }
  if (pathOnly.startsWith('/assets/') || pathOnly.startsWith('/images/')) {
    return !ct.includes('text/html');
  }
  return true;
}

function isCacheableResponse(urlPath, response) {
  if (!response || !response.ok || response.status !== 200) return false;
  if (response.type === 'opaque' || response.type === 'opaqueredirect' || response.type === 'error') {
    return false;
  }
  return isExpectedContentType(urlPath, response.headers.get('content-type'));
}

async function precacheFromManifest() {
  if (typeof caches === 'undefined') {
    throw new Error('Cache Storage không khả dụng trong môi trường hiện tại.');
  }

  const manifestResponse = await fetch(new Request(PRECACHE_MANIFEST_URL, { cache: 'no-store' }));
  if (!manifestResponse.ok || manifestResponse.status !== 200) {
    throw new Error(`Không thể tải ${PRECACHE_MANIFEST_URL} (HTTP ${manifestResponse.status}).`);
  }

  const manifestCt = manifestResponse.headers.get('content-type');
  if (!isExpectedContentType(PRECACHE_MANIFEST_URL, manifestCt)) {
    throw new Error(`Content-Type của ${PRECACHE_MANIFEST_URL} không hợp lệ: ${manifestCt || 'none'}`);
  }

  const manifest = await manifestResponse.json();
  if (
    !manifest ||
    typeof manifest !== 'object' ||
    typeof manifest.version !== 'string' ||
    !Array.isArray(manifest.required) ||
    manifest.required.length === 0
  ) {
    throw new Error('Cấu trúc precache-manifest.json không hợp lệ hoặc rỗng.');
  }

  if (PRECACHE_VERSION !== UNSTAMPED_PLACEHOLDER && manifest.version !== PRECACHE_VERSION) {
    throw new Error(
      `Phiên bản precache manifest (${manifest.version}) không khớp Service Worker (${PRECACHE_VERSION}).`
    );
  }

  const seen = new Set();
  const requiredUrls = [];
  for (const url of manifest.required) {
    if (!isValidPrecacheUrl(url)) {
      throw new Error(`URL bắt buộc không hợp lệ trong precache manifest: ${String(url)}`);
    }
    if (seen.has(url)) {
      throw new Error(`URL trùng lặp trong precache manifest: ${url}`);
    }
    seen.add(url);
    requiredUrls.push(url);
  }

  const optionalUrls = Array.isArray(manifest.optional)
    ? manifest.optional.filter((u) => isValidPrecacheUrl(u) && !seen.has(u))
    : [];

  const cache = await caches.open(PRECACHE_NAME);

  try {
    for (const url of requiredUrls) {
      const response = await fetch(new Request(url, { cache: 'reload' }));
      if (!isCacheableResponse(url, response)) {
        throw new Error(
          `Asset bắt buộc không đạt yêu cầu precache: ${url} (HTTP ${response.status}, type=${response.type}, ct=${response.headers.get('content-type') || 'none'})`
        );
      }
      await cache.put(url, response.clone());
    }
  } catch (err) {
    console.error('[SW] Precache tài nguyên bắt buộc thất bại, hủy bỏ cài đặt bản SW mới:', err);
    await caches.delete(PRECACHE_NAME).catch(() => {});
    throw err;
  }

  for (const url of optionalUrls) {
    try {
      const response = await fetch(new Request(url, { cache: 'reload' }));
      if (isCacheableResponse(url, response)) {
        await cache.put(url, response.clone());
      } else {
        console.warn('[SW] Bỏ qua tài nguyên tùy chọn không hợp lệ:', url, response.status);
      }
    } catch (err) {
      console.warn('[SW] Bỏ qua tài nguyên tùy chọn lỗi tải/ghi cache:', url, err);
    }
  }
}

const SW_MSG_SKIP_WAITING = 'TDY_SW_SKIP_WAITING';
const SW_MSG_GET_VERSION = 'TDY_SW_GET_VERSION';
const SW_MSG_CLEANUP_CACHES = 'TDY_SW_CLEANUP_CACHES';
const SW_MSG_VERSION_REPLY = 'TDY_SW_VERSION';
const SW_MSG_ACK = 'TDY_SW_ACK';

function isValidBuildVersion(value) {
  if (typeof value !== 'string') return false;
  if (value === UNSTAMPED_PLACEHOLDER || value === 'dev') return true;
  return /^[a-f0-9]{8,32}$/.test(value);
}

function getMessageSourceOrigin(event) {
  try {
    if (event.source && typeof event.source.url === 'string' && event.source.url) {
      return new URL(event.source.url).origin;
    }
  } catch {
    return null;
  }
  return null;
}

function replyToMessage(event, payload) {
  try {
    if (event.ports && event.ports[0]) {
      event.ports[0].postMessage(payload);
      return;
    }
    if (event.source && typeof event.source.postMessage === 'function') {
      event.source.postMessage(payload);
    }
  } catch {
    /* Bỏ qua lỗi khi client đã đóng trước lúc nhận phản hồi */
  }
}

function validateSkipWaitingPayload(data, sourceOrigin) {
  if (sourceOrigin && sourceOrigin !== self.location.origin) {
    return { valid: false, reason: 'ORIGIN_MISMATCH' };
  }
  if (!data || typeof data !== 'object' || Array.isArray(data)) {
    return { valid: false, reason: 'INVALID_PAYLOAD' };
  }
  if (data.type !== SW_MSG_SKIP_WAITING) {
    return { valid: false, reason: 'INVALID_TYPE' };
  }
  if (typeof data.targetVersion !== 'string' || !data.targetVersion.trim()) {
    return { valid: false, reason: 'MISSING_TARGET_VERSION' };
  }
  if (PRECACHE_VERSION !== UNSTAMPED_PLACEHOLDER && data.targetVersion !== PRECACHE_VERSION) {
    return { valid: false, reason: 'VERSION_MISMATCH' };
  }
  return { valid: true };
}

function validateCleanupPayload(data, sourceOrigin) {
  if (sourceOrigin && sourceOrigin !== self.location.origin) {
    return { valid: false, reason: 'ORIGIN_MISMATCH' };
  }
  if (!data || typeof data !== 'object' || Array.isArray(data)) {
    return { valid: false, reason: 'INVALID_PAYLOAD' };
  }
  if (data.type !== SW_MSG_CLEANUP_CACHES) {
    return { valid: false, reason: 'INVALID_TYPE' };
  }
  if (!Array.isArray(data.activeClientVersions)) {
    return { valid: false, reason: 'INVALID_ACTIVE_VERSIONS' };
  }
  const activeClientVersions = [];
  for (const item of data.activeClientVersions) {
    if (!isValidBuildVersion(item)) {
      return { valid: false, reason: 'INVALID_VERSION_ENTRY' };
    }
    activeClientVersions.push(item);
  }
  if (
    typeof data.reportedClientCount !== 'number' ||
    !Number.isInteger(data.reportedClientCount) ||
    data.reportedClientCount < 0
  ) {
    return { valid: false, reason: 'INVALID_CLIENT_COUNT' };
  }
  if (typeof data.allClientsVerified !== 'boolean') {
    return { valid: false, reason: 'INVALID_VERIFIED_FLAG' };
  }
  if (typeof data.hasBlockingExam !== 'boolean') {
    return { valid: false, reason: 'INVALID_BLOCKING_EXAM_FLAG' };
  }
  const retainUnusedCount =
    typeof data.retainUnusedCount === 'number' &&
    Number.isInteger(data.retainUnusedCount) &&
    data.retainUnusedCount >= 0
      ? data.retainUnusedCount
      : 0;

  return {
    valid: true,
    message: {
      activeClientVersions,
      reportedClientCount: data.reportedClientCount,
      allClientsVerified: data.allClientsVerified,
      hasBlockingExam: data.hasBlockingExam,
      retainUnusedCount
    }
  };
}

async function runSafeCacheCleanup(msg) {
  const allCacheNames = await caches.keys();
  const uniqueNames = Array.from(new Set(allCacheNames));

  if (!isValidBuildVersion(PRECACHE_VERSION) || PRECACHE_VERSION === UNSTAMPED_PLACEHOLDER) {
    return { deleted: [], kept: uniqueNames, skippedReason: 'INVALID_CURRENT_VERSION' };
  }
  if (msg.hasBlockingExam) {
    return { deleted: [], kept: uniqueNames, skippedReason: 'ACTIVE_EXAM_IN_PROGRESS' };
  }
  if (!msg.allClientsVerified) {
    return { deleted: [], kept: uniqueNames, skippedReason: 'CLIENTS_NOT_FULLY_VERIFIED' };
  }

  const liveClients = await self.clients.matchAll({
    type: 'window',
    includeUncontrolled: true
  });
  if (msg.reportedClientCount < liveClients.length) {
    return { deleted: [], kept: uniqueNames, skippedReason: 'UNREPORTED_LIVE_WINDOW_CLIENT' };
  }

  const protectedNames = new Set([PRECACHE_NAME, RUNTIME_CACHE_NAME]);
  for (const ver of msg.activeClientVersions) {
    if (isValidBuildVersion(ver)) {
      protectedNames.add(`${PRECACHE_PREFIX}${ver}`);
    }
  }

  const toKeep = [];
  const unusedPrecaches = [];
  for (const name of uniqueNames) {
    if (!name.startsWith(PRECACHE_PREFIX) || protectedNames.has(name)) {
      toKeep.push(name);
    } else {
      unusedPrecaches.push(name);
    }
  }

  const retainCount = Math.max(0, msg.retainUnusedCount || 0);
  const toDelete =
    retainCount > 0
      ? unusedPrecaches.slice(0, Math.max(0, unusedPrecaches.length - retainCount))
      : unusedPrecaches;
  const retained = retainCount > 0 ? unusedPrecaches.slice(-retainCount) : [];

  const deleted = [];
  for (const name of toDelete) {
    try {
      const ok = await caches.delete(name);
      if (ok) deleted.push(name);
    } catch {
      /* Giữ nguyên nếu xóa thất bại */
    }
  }

  return {
    deleted,
    kept: [...toKeep, ...retained],
    skippedReason: null
  };
}

self.addEventListener('install', (event) => {
  // AUD-02: KHÔNG gọi self.skipWaiting() trong install.
  // SW mới dừng ở trạng thái waiting sau khi precache xong để tránh gián đoạn phiên thi đang chạy.
  event.waitUntil(precacheFromManifest());
});

self.addEventListener('activate', (event) => {
  // AUD-02: Không xóa cache cũ ngay khi activate vì các tab đang mở có thể còn tải asset build cũ
  // trước khi reload an toàn. Cleanup được thực hiện có kiểm chứng qua TDY_SW_CLEANUP_CACHES.
  event.waitUntil(self.clients.claim());
});

self.addEventListener('message', (event) => {
  const data = event.data;
  const sourceOrigin = getMessageSourceOrigin(event);

  if (data && typeof data === 'object' && data.type === SW_MSG_GET_VERSION) {
    if (sourceOrigin && sourceOrigin !== self.location.origin) {
      replyToMessage(event, { type: SW_MSG_ACK, ok: false, reason: 'ORIGIN_MISMATCH' });
      return;
    }
    replyToMessage(event, {
      type: SW_MSG_VERSION_REPLY,
      version: PRECACHE_VERSION,
      cacheName: PRECACHE_NAME
    });
    return;
  }

  if (data && typeof data === 'object' && data.type === SW_MSG_SKIP_WAITING) {
    const check = validateSkipWaitingPayload(data, sourceOrigin);
    if (!check.valid) {
      replyToMessage(event, {
        type: SW_MSG_ACK,
        ok: false,
        action: 'skipWaiting',
        reason: check.reason
      });
      return;
    }
    event.waitUntil(
      self.skipWaiting().then(() => {
        replyToMessage(event, {
          type: SW_MSG_ACK,
          ok: true,
          action: 'skipWaiting',
          version: PRECACHE_VERSION
        });
      })
    );
    return;
  }

  if (data && typeof data === 'object' && data.type === SW_MSG_CLEANUP_CACHES) {
    const check = validateCleanupPayload(data, sourceOrigin);
    if (!check.valid) {
      replyToMessage(event, {
        type: SW_MSG_ACK,
        ok: false,
        action: 'cleanupCaches',
        reason: check.reason
      });
      return;
    }
    event.waitUntil(
      runSafeCacheCleanup(check.message).then((result) => {
        replyToMessage(event, {
          type: SW_MSG_ACK,
          ok: true,
          action: 'cleanupCaches',
          ...result
        });
      })
    );
    return;
  }

  replyToMessage(event, {
    type: SW_MSG_ACK,
    ok: false,
    reason: 'UNKNOWN_MESSAGE'
  });
});

self.addEventListener('fetch', (event) => {
  if (event.request.method !== 'GET') return;

  const url = new URL(event.request.url);
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return;

  const isSameOrigin = url.origin === self.location.origin;

  // Bỏ qua hoàn toàn Vite dev server / HMR, tệp SW và precache manifest
  if (isSameOrigin) {
    if (isDevServerUrl(url)) return;
    if (url.pathname === '/sw.js' || url.pathname === PRECACHE_MANIFEST_URL) return;
  }

  // 1. Điều hướng SPA (same-origin): Precache-First khóa chặt theo PRECACHE_NAME của SW đang active
  // (tránh lấy nhầm index.html của bản Build B đang waiting khi tab đang thi F5 -> zero split-brain).
  if (event.request.mode === 'navigate' && isSameOrigin) {
    event.respondWith(
      (async () => {
        const precache = await caches.open(PRECACHE_NAME);
        const cachedIndex =
          (await precache.match('/index.html')) ||
          (await precache.match('/'));

        if (cachedIndex && isExpectedContentType('/index.html', cachedIndex.headers.get('content-type'))) {
          return cachedIndex;
        }

        try {
          const networkResponse = await fetch(event.request);
          if (isCacheableResponse('/index.html', networkResponse)) {
            return networkResponse;
          }
        } catch {
          // Rơi xuống fallback cache cũ hoặc trang ngoại tuyến
        }

        const anyCachedIndex = await caches.match('/index.html');
        if (anyCachedIndex && isExpectedContentType('/index.html', anyCachedIndex.headers.get('content-type'))) {
          return anyCachedIndex;
        }

        return new Response(OFFLINE_FALLBACK_HTML, {
          status: 503,
          statusText: 'Offline - App Shell Unavailable',
          headers: { 'Content-Type': 'text/html; charset=utf-8' }
        });
      })()
    );
    return;
  }

  // 2. Build assets bất biến có hash (/assets/*: entry JS, static chunks, dynamic Cram-120/confetti, CSS): Cache-First
  if (isSameOrigin && url.pathname.startsWith('/assets/')) {
    event.respondWith(
      (async () => {
        const cacheKey = `${url.pathname}${url.search}`;
        const precache = await caches.open(PRECACHE_NAME);
        const cached = (await precache.match(cacheKey)) || (await caches.match(cacheKey));
        if (cached) return cached;

        try {
          const networkResponse = await fetch(event.request);
          if (isCacheableResponse(url.pathname, networkResponse)) {
            const copy = networkResponse.clone();
            precache.put(cacheKey, copy).catch(() => {});
          }
          return networkResponse;
        } catch {
          return new Response('', {
            status: 503,
            statusText: 'Offline - Asset Unavailable',
            headers: { 'Content-Type': 'text/plain; charset=utf-8' }
          });
        }
      })()
    );
    return;
  }

  // 3. Ảnh câu hỏi (/images/*): Runtime Cache-First riêng (không precache 318 PNG 36 MB)
  if (isSameOrigin && url.pathname.startsWith('/images/')) {
    event.respondWith(
      (async () => {
        const cacheKey = `${url.pathname}${url.search}`;
        const runtimeCache = await caches.open(RUNTIME_CACHE_NAME);
        const cached = (await runtimeCache.match(cacheKey)) || (await caches.match(cacheKey));
        if (cached) return cached;

        try {
          const networkResponse = await fetch(event.request);
          if (isCacheableResponse(url.pathname, networkResponse)) {
            const copy = networkResponse.clone();
            runtimeCache.put(cacheKey, copy).catch(() => {});
          }
          return networkResponse;
        } catch {
          return new Response('', {
            status: 503,
            statusText: 'Offline - Image Unavailable',
            headers: { 'Content-Type': 'text/plain; charset=utf-8' }
          });
        }
      })()
    );
    return;
  }

  // 4. Google Fonts (chỉ whitelisted hosts; không lưu opaque response)
  if (url.hostname === 'fonts.gstatic.com') {
    event.respondWith(
      (async () => {
        const runtimeCache = await caches.open(RUNTIME_CACHE_NAME);
        const cached = await runtimeCache.match(event.request);
        if (cached) return cached;

        try {
          const networkResponse = await fetch(event.request);
          if (networkResponse.ok && networkResponse.status === 200 && networkResponse.type !== 'opaque') {
            const copy = networkResponse.clone();
            runtimeCache.put(event.request, copy).catch(() => {});
          }
          return networkResponse;
        } catch {
          return new Response('', {
            status: 503,
            statusText: 'Offline - Font Unavailable',
            headers: { 'Content-Type': 'text/plain; charset=utf-8' }
          });
        }
      })()
    );
    return;
  }

  if (url.hostname === 'fonts.googleapis.com') {
    event.respondWith(
      (async () => {
        const runtimeCache = await caches.open(RUNTIME_CACHE_NAME);
        try {
          const networkResponse = await fetch(event.request);
          if (networkResponse.ok && networkResponse.status === 200 && networkResponse.type !== 'opaque') {
            const copy = networkResponse.clone();
            runtimeCache.put(event.request, copy).catch(() => {});
          }
          return networkResponse;
        } catch {
          const cached = await runtimeCache.match(event.request);
          if (cached) return cached;
          // Font Google là tùy chọn hiển thị: trả CSS fallback rỗng (không lưu cache) để dùng font hệ thống mà không tạo lỗi console 503
          return new Response('/* offline system font fallback */', {
            status: 200,
            headers: { 'Content-Type': 'text/css; charset=utf-8' }
          });
        }
      })()
    );
    return;
  }

  // 5. Tài nguyên gốc same-origin khác (manifest, icon): Network-First kèm fallback PRECACHE_NAME
  if (isSameOrigin) {
    event.respondWith(
      (async () => {
        const cacheKey = `${url.pathname}${url.search}`;
        const precache = await caches.open(PRECACHE_NAME);
        try {
          const networkResponse = await fetch(event.request);
          if (isCacheableResponse(url.pathname, networkResponse)) {
            const copy = networkResponse.clone();
            precache.put(cacheKey, copy).catch(() => {});
          }
          return networkResponse;
        } catch {
          const cached = (await precache.match(cacheKey)) || (await caches.match(cacheKey));
          if (cached) return cached;
          return new Response('', {
            status: 503,
            statusText: 'Offline - Resource Unavailable',
            headers: { 'Content-Type': 'text/plain; charset=utf-8' }
          });
        }
      })()
    );
  }
});
