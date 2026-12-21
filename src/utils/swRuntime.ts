import {
  PRECACHE_MANIFEST_URL,
  RUNTIME_CACHE_NAME,
  isCacheableResponse,
  isDevServerUrl,
  isExpectedContentTypeForUrl,
  validatePrecacheManifest,
  type PrecacheManifest
} from './swPrecache';

export interface SimpleResponse {
  ok: boolean;
  status: number;
  statusText?: string;
  type?: string;
  headers: {
    get(name: string): string | null;
  };
  body?: string;
  json?: () => Promise<unknown>;
  clone: () => SimpleResponse;
}

export interface SimpleCache {
  match(key: string): Promise<SimpleResponse | undefined>;
  put(key: string, response: SimpleResponse): Promise<void>;
}

export interface SimpleCacheStorage {
  open(cacheName: string): Promise<SimpleCache>;
  match(key: string): Promise<SimpleResponse | undefined>;
  delete(cacheName: string): Promise<boolean>;
}

export interface SimpleRequest {
  url: string;
  method: string;
  mode?: string;
}

export type FetchLike = (url: string, init?: { cache?: string }) => Promise<SimpleResponse>;

export interface SwRuntimeEnv {
  origin: string;
  precacheName: string;
  precacheVersion: string;
  runtimeCacheName?: string;
  caches: SimpleCacheStorage;
  fetch: FetchLike;
  logger?: {
    warn: (...args: unknown[]) => void;
    error: (...args: unknown[]) => void;
  };
}

export function createSimpleResponse(
  body: string,
  init: { status: number; statusText?: string; contentType?: string; type?: string }
): SimpleResponse {
  const headersMap = new Map<string, string>();
  if (init.contentType) {
    headersMap.set('content-type', init.contentType);
  }
  const makeResp = (): SimpleResponse => ({
    ok: init.status >= 200 && init.status < 300,
    status: init.status,
    statusText: init.statusText ?? '',
    type: init.type ?? 'basic',
    body,
    headers: {
      get: (name: string) => headersMap.get(name.toLowerCase()) ?? null
    },
    json: async () => JSON.parse(body),
    clone: () => makeResp()
  });
  return makeResp();
}

export const OFFLINE_FALLBACK_HTML =
  '<!doctype html><html lang="vi"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1.0"><title>Ngoại tuyến — GPLX Hạng B</title></head><body style="font-family:system-ui,sans-serif;padding:24px;max-width:520px;margin:40px auto;line-height:1.5"><h1>Đang ở chế độ ngoại tuyến</h1><p>Không tìm thấy bản lưu ngoại tuyến của ứng dụng. Vui lòng kết nối mạng và tải lại trang. Dữ liệu học tập và bài thi của bạn trong trình duyệt vẫn được giữ an toàn.</p></body></html>';

function getResponseContentType(res: SimpleResponse): string | null {
  return res.headers.get('content-type');
}

function isResponseCacheable(urlPath: string, res: SimpleResponse): boolean {
  return isCacheableResponse(urlPath, {
    ok: res.ok,
    status: res.status,
    type: res.type,
    contentType: getResponseContentType(res)
  });
}

/**
 * Thực thi luồng precache nguyên tử cho sự kiện install:
 * - Thiếu manifest / manifest sai cấu trúc / thiếu asset bắt buộc / 404 / sai MIME / lỗi ghi cache
 *   đều xóa precache dang dở và throw lỗi để SW không báo cài đặt offline thành công sai.
 */
export async function executePrecacheInstall(env: SwRuntimeEnv): Promise<{
  cachedRequired: number;
  cachedOptional: number;
  failedOptional: string[];
}> {
  const logger = env.logger ?? console;
  const manifestRes = await env.fetch(PRECACHE_MANIFEST_URL, { cache: 'no-store' });

  if (!manifestRes.ok || manifestRes.status !== 200) {
    throw new Error(`Không thể tải precache manifest (HTTP ${manifestRes.status}).`);
  }

  const manifestContentType = getResponseContentType(manifestRes);
  if (!isExpectedContentTypeForUrl(PRECACHE_MANIFEST_URL, manifestContentType)) {
    throw new Error(`Precache manifest trả về Content-Type không hợp lệ: ${manifestContentType ?? 'none'}`);
  }

  const parsedManifest = manifestRes.json
    ? await manifestRes.json()
    : JSON.parse(manifestRes.body ?? '');

  const validation = validatePrecacheManifest(parsedManifest);
  if (!validation.valid) {
    throw new Error(`Precache manifest không hợp lệ: ${validation.errors.join('; ')}`);
  }

  const manifest = parsedManifest as PrecacheManifest;
  if (
    env.precacheVersion !== '__PRECACHE_VERSION__' &&
    manifest.version !== env.precacheVersion
  ) {
    throw new Error(
      `Phiên bản precache manifest (${manifest.version}) không khớp Service Worker (${env.precacheVersion}).`
    );
  }

  const cache = await env.caches.open(env.precacheName);
  let cachedRequired = 0;

  try {
    for (const assetUrl of manifest.required) {
      const assetRes = await env.fetch(assetUrl, { cache: 'reload' });
      if (!isResponseCacheable(assetUrl, assetRes)) {
        throw new Error(
          `Asset bắt buộc không hợp lệ khi precache: ${assetUrl} (status=${assetRes.status}, type=${assetRes.type ?? 'unknown'}, ct=${getResponseContentType(assetRes) ?? 'none'})`
        );
      }
      await cache.put(assetUrl, assetRes.clone());
      cachedRequired++;
    }
  } catch (err) {
    logger.error('[SW] Precache thất bại, đang dọn cache dang dở:', err);
    try {
      await env.caches.delete(env.precacheName);
    } catch {
      /* Bỏ qua lỗi phụ khi xóa cache dang dở */
    }
    throw err;
  }

  let cachedOptional = 0;
  const failedOptional: string[] = [];
  for (const optionalUrl of manifest.optional) {
    try {
      const optRes = await env.fetch(optionalUrl, { cache: 'reload' });
      if (isResponseCacheable(optionalUrl, optRes)) {
        await cache.put(optionalUrl, optRes.clone());
        cachedOptional++;
      } else {
        failedOptional.push(optionalUrl);
        logger.warn('[SW] Bỏ qua asset tùy chọn không hợp lệ:', optionalUrl, optRes.status);
      }
    } catch (err) {
      failedOptional.push(optionalUrl);
      logger.warn('[SW] Bỏ qua asset tùy chọn lỗi mạng/cache:', optionalUrl, err);
    }
  }

  return { cachedRequired, cachedOptional, failedOptional };
}

/**
 * Định tuyến và xử lý fetch nhất quán với public/sw.js.
 * Trả về null khi Service Worker phải bỏ qua request (non-GET, dev server, third-party ngoài phạm vi).
 */
export async function handleSwFetch(
  request: SimpleRequest,
  env: SwRuntimeEnv
): Promise<SimpleResponse | null> {
  if (request.method !== 'GET') return null;

  let url: URL;
  try {
    url = new URL(request.url);
  } catch {
    return null;
  }

  if (url.protocol !== 'http:' && url.protocol !== 'https:') return null;

  const isSameOrigin = url.origin === env.origin;
  const runtimeCacheName = env.runtimeCacheName ?? RUNTIME_CACHE_NAME;

  if (isSameOrigin) {
    if (isDevServerUrl(`${url.pathname}${url.search}`)) {
      return null;
    }
    if (url.pathname === '/sw.js' || url.pathname === PRECACHE_MANIFEST_URL) {
      return null;
    }
  }

  // 1. Điều hướng SPA (chỉ áp dụng same-origin): Network-First, fallback về index.html trong PRECACHE_NAME
  if (request.mode === 'navigate' && isSameOrigin) {
    try {
      const networkRes = await env.fetch(request.url);
      if (isResponseCacheable('/index.html', networkRes)) {
        try {
          const precache = await env.caches.open(env.precacheName);
          await precache.put('/index.html', networkRes.clone());
        } catch {
          /* Không làm hỏng điều hướng nếu ghi cache thất bại (vd hết quota) */
        }
        return networkRes;
      }
    } catch {
      /* Offline hoặc lỗi mạng -> chuyển sang fallback precache */
    }

    const precache = await env.caches.open(env.precacheName);
    const cachedIndex =
      (await precache.match('/index.html')) ??
      (await precache.match('/')) ??
      (await env.caches.match('/index.html'));

    if (cachedIndex && isExpectedContentTypeForUrl('/index.html', getResponseContentType(cachedIndex))) {
      return cachedIndex;
    }

    return createSimpleResponse(OFFLINE_FALLBACK_HTML, {
      status: 503,
      statusText: 'Offline - App Shell Unavailable',
      contentType: 'text/html; charset=utf-8'
    });
  }

  // 2. Build assets bất biến có hash (/assets/*): Cache-First (ưu tiên PRECACHE_NAME, giữ fallback cache cũ)
  if (isSameOrigin && url.pathname.startsWith('/assets/')) {
    const cacheKey = `${url.pathname}${url.search}`;
    const precache = await env.caches.open(env.precacheName);
    const cached =
      (await precache.match(cacheKey)) ??
      (await env.caches.match(cacheKey));
    if (cached) return cached;

    try {
      const networkRes = await env.fetch(request.url);
      if (isResponseCacheable(url.pathname, networkRes)) {
        try {
          await precache.put(cacheKey, networkRes.clone());
        } catch {
          /* Không chặn phản hồi mạng nếu cache write thất bại */
        }
      }
      return networkRes;
    } catch {
      return createSimpleResponse('', {
        status: 503,
        statusText: 'Offline - Asset Unavailable',
        contentType: 'text/plain; charset=utf-8'
      });
    }
  }

  // 3. Ảnh câu hỏi (/images/*): Runtime Cache-First với fallback 503 an toàn (không precache 318 PNG)
  if (isSameOrigin && url.pathname.startsWith('/images/')) {
    const cacheKey = `${url.pathname}${url.search}`;
    const runtimeCache = await env.caches.open(runtimeCacheName);
    const cached =
      (await runtimeCache.match(cacheKey)) ??
      (await env.caches.match(cacheKey));
    if (cached) return cached;

    try {
      const networkRes = await env.fetch(request.url);
      if (isResponseCacheable(url.pathname, networkRes)) {
        try {
          await runtimeCache.put(cacheKey, networkRes.clone());
        } catch {
          /* Bỏ qua lỗi ghi runtime cache ảnh khi hết quota */
        }
      }
      return networkRes;
    } catch {
      return createSimpleResponse('', {
        status: 503,
        statusText: 'Offline - Image Unavailable',
        contentType: 'text/plain; charset=utf-8'
      });
    }
  }

  // 4. Google Fonts (chỉ whitelisted hosts; không lưu opaque response)
  if (url.hostname === 'fonts.gstatic.com') {
    const runtimeCache = await env.caches.open(runtimeCacheName);
    const cached = await runtimeCache.match(request.url);
    if (cached) return cached;

    try {
      const networkRes = await env.fetch(request.url);
      if (networkRes.ok && networkRes.status === 200 && networkRes.type !== 'opaque') {
        try {
          await runtimeCache.put(request.url, networkRes.clone());
        } catch {
          /* Bỏ qua lỗi ghi cache font */
        }
      }
      return networkRes;
    } catch {
      return createSimpleResponse('', {
        status: 503,
        statusText: 'Offline - Font Unavailable',
        contentType: 'text/plain; charset=utf-8'
      });
    }
  }

  if (url.hostname === 'fonts.googleapis.com') {
    const runtimeCache = await env.caches.open(runtimeCacheName);
    try {
      const networkRes = await env.fetch(request.url);
      if (networkRes.ok && networkRes.status === 200 && networkRes.type !== 'opaque') {
        try {
          await runtimeCache.put(request.url, networkRes.clone());
        } catch {
          /* Bỏ qua lỗi ghi cache stylesheet font */
        }
      }
      return networkRes;
    } catch {
      const cached = await runtimeCache.match(request.url);
      if (cached) return cached;
      return createSimpleResponse('/* offline system font fallback */', {
        status: 200,
        contentType: 'text/css; charset=utf-8'
      });
    }
  }

  // 5. Tài nguyên gốc same-origin khác (manifest, icon): Network-First kèm fallback PRECACHE_NAME
  if (isSameOrigin) {
    const cacheKey = `${url.pathname}${url.search}`;
    const precache = await env.caches.open(env.precacheName);
    try {
      const networkRes = await env.fetch(request.url);
      if (isResponseCacheable(url.pathname, networkRes)) {
        try {
          await precache.put(cacheKey, networkRes.clone());
        } catch {
          /* Bỏ qua lỗi ghi cache metadata */
        }
      }
      return networkRes;
    } catch {
      const cached =
        (await precache.match(cacheKey)) ??
        (await env.caches.match(cacheKey));
      if (cached) return cached;
      return createSimpleResponse('', {
        status: 503,
        statusText: 'Offline - Resource Unavailable',
        contentType: 'text/plain; charset=utf-8'
      });
    }
  }

  // 6. Các request cross-origin không thuộc ứng dụng: bỏ qua hoàn toàn
  return null;
}
