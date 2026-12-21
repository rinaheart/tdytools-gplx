import { describe, it, expect, vi } from 'vitest';
import {
  APP_SHELL_REQUIRED_URLS,
  MAX_PRECACHE_ASSET_BYTES,
  PRECACHE_MANIFEST_URL,
  PRECACHE_PREFIX,
  RUNTIME_CACHE_NAME,
  buildPrecacheManifest,
  collectPrecacheUrls,
  computePrecacheVersion,
  isCacheableResponse,
  isDevServerUrl,
  isExpectedContentTypeForUrl,
  isValidSameOriginPrecacheUrl,
  validatePrecacheManifest,
  type BundleAssetDescriptor
} from '../swPrecache';
import {
  OFFLINE_FALLBACK_HTML,
  createSimpleResponse,
  executePrecacheInstall,
  handleSwFetch,
  type FetchLike,
  type SimpleCache,
  type SimpleCacheStorage,
  type SimpleResponse,
  type SwRuntimeEnv
} from '../swRuntime';

function createMemoryCaches(options?: { failPutFor?: Set<string>; failAllPut?: boolean }) {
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
          if (options?.failAllPut || options?.failPutFor?.has(key)) {
            throw new Error('QuotaExceededError: cache storage full');
          }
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
    }
  };

  return { stores, cachesApi };
}

const SAMPLE_BUNDLE: BundleAssetDescriptor[] = [
  { fileName: 'index.html', type: 'asset', sizeBytes: 2730, signature: 'html-v1' },
  { fileName: 'assets/index-abc123.js', type: 'chunk', isEntry: true, sizeBytes: 256000, signature: 'entry-1' },
  { fileName: 'assets/vendor-def456.js', type: 'chunk', sizeBytes: 548000, signature: 'vendor-1' },
  { fileName: 'assets/questions-data-ghi789.js', type: 'chunk', sizeBytes: 475000, signature: 'qdata-1' },
  { fileName: 'assets/Cram120Container-jkl012.js', type: 'chunk', isDynamicEntry: true, sizeBytes: 80500, signature: 'cram-1' },
  { fileName: 'assets/confetti-mno345.js', type: 'chunk', isDynamicEntry: true, sizeBytes: 10700, signature: 'confetti-1' },
  { fileName: 'assets/index-pqr678.css', type: 'asset', sizeBytes: 97500, signature: 'css-1' }
];

describe('swPrecache — build-time manifest generation & validation', () => {
  it('sinh precache manifest hợp lệ bao gồm app shell, entry JS/CSS và dynamic chunks Cram-120/confetti', () => {
    const manifest = buildPrecacheManifest(SAMPLE_BUNDLE, '2026-12-20T00:00:00.000Z');
    const distFiles = new Set([
      'index.html',
      'manifest.webmanifest',
      'icon.svg',
      'favicon-32x32.png',
      'apple-touch-icon.png',
      'icon-192.png',
      'icon-512.png',
      'assets/index-abc123.js',
      'assets/vendor-def456.js',
      'assets/questions-data-ghi789.js',
      'assets/Cram120Container-jkl012.js',
      'assets/confetti-mno345.js',
      'assets/index-pqr678.css'
    ]);

    expect(manifest.version).toMatch(/^[a-f0-9]{12}$/);
    expect(manifest.cacheName).toBe(`${PRECACHE_PREFIX}${manifest.version}`);
    expect(manifest.required).toContain('/assets/index-abc123.js');
    expect(manifest.required).toContain('/assets/Cram120Container-jkl012.js');
    expect(manifest.required).toContain('/assets/confetti-mno345.js');
    expect(manifest.required).toContain('/assets/index-pqr678.css');

    const validation = validatePrecacheManifest(manifest, distFiles);
    expect(validation.valid).toBe(true);
    expect(validation.errors).toEqual([]);
  });

  it('tạo mã version xác định và thay đổi khi nội dung bundle thay đổi', () => {
    const v1 = computePrecacheVersion([
      { url: '/assets/index-a.js', signature: 'sig-1' },
      { url: '/index.html', signature: 'html-1' }
    ]);
    const v1Reordered = computePrecacheVersion([
      { url: '/index.html', signature: 'html-1' },
      { url: '/assets/index-a.js', signature: 'sig-1' }
    ]);
    const v2 = computePrecacheVersion([
      { url: '/assets/index-a.js', signature: 'sig-2' },
      { url: '/index.html', signature: 'html-1' }
    ]);

    expect(v1).toBe(v1Reordered);
    expect(v1).not.toBe(v2);
  });

  it('loại trừ source map, ảnh /images/*, dev URL, file vượt giới hạn kích thước và chống trùng lặp', () => {
    const collected = collectPrecacheUrls(
      [
        ...SAMPLE_BUNDLE,
        { fileName: 'assets/index-abc123.js', type: 'chunk', sizeBytes: 100 }, // trùng
        { fileName: 'assets/index-abc123.js.map', type: 'asset', sizeBytes: 200 },
        { fileName: 'images/q-227.png', type: 'asset', sizeBytes: 50000 },
        { fileName: 'assets/huge-video.js', type: 'asset', sizeBytes: MAX_PRECACHE_ASSET_BYTES + 1 },
        { fileName: 'src/main.tsx', type: 'asset', sizeBytes: 500 }
      ],
      [...APP_SHELL_REQUIRED_URLS, '/@vite/client', 'https://evil.example/a.js']
    );

    expect(new Set(collected.required).size).toBe(collected.required.length);
    expect(collected.required.some((u) => u.endsWith('.map'))).toBe(false);
    expect(collected.required.some((u) => u.startsWith('/images/'))).toBe(false);
    expect(collected.required).not.toContain('/assets/huge-video.js');
    expect(collected.required).not.toContain('/@vite/client');
    expect(collected.required).not.toContain('https://evil.example/a.js');
    expect(collected.excluded.length).toBeGreaterThanOrEqual(5);
  });

  it('phát hiện lỗi manifest thiếu entry JS/CSS/Cram120, URL trùng, ngoài origin, hoặc file không tồn tại trong dist', () => {
    const base = buildPrecacheManifest(SAMPLE_BUNDLE);

    const missingCram = {
      ...base,
      required: base.required.filter((u) => !u.includes('Cram120Container'))
    };
    expect(validatePrecacheManifest(missingCram).valid).toBe(false);

    const duplicateUrl = {
      ...base,
      required: [...base.required, '/index.html']
    };
    expect(validatePrecacheManifest(duplicateUrl).errors.some((e) => e.includes('trùng lặp'))).toBe(true);

    const crossOrigin = {
      ...base,
      optional: ['https://cdn.example.com/lib.js']
    };
    expect(validatePrecacheManifest(crossOrigin).valid).toBe(false);

    const missingInDist = validatePrecacheManifest(base, new Set(['index.html']));
    expect(missingInDist.valid).toBe(false);
    expect(missingInDist.errors.some((e) => e.includes('không tồn tại trong dist'))).toBe(true);
  });

  it('nhận diện chính xác dev server URL và quy tắc Content-Type chống nhầm HTML fallback', () => {
    expect(isDevServerUrl('/@vite/client')).toBe(true);
    expect(isDevServerUrl('/@react-refresh')).toBe(true);
    expect(isDevServerUrl('/src/main.tsx')).toBe(true);
    expect(isDevServerUrl('/node_modules/.vite/deps/react.js')).toBe(true);
    expect(isDevServerUrl('/index.html?t=1700000000')).toBe(true);
    expect(isDevServerUrl('/assets/index-abc.js')).toBe(false);

    expect(isValidSameOriginPrecacheUrl('/assets/Cram120Container-123.js')).toBe(true);
    expect(isValidSameOriginPrecacheUrl('//evil.com/a.js')).toBe(false);
    expect(isValidSameOriginPrecacheUrl('/../secret.js')).toBe(false);
    expect(isValidSameOriginPrecacheUrl('/sw.js')).toBe(false);
    expect(isValidSameOriginPrecacheUrl(PRECACHE_MANIFEST_URL)).toBe(false);

    expect(isExpectedContentTypeForUrl('/assets/app.js', 'application/javascript')).toBe(true);
    expect(isExpectedContentTypeForUrl('/assets/app.js', 'text/html; charset=utf-8')).toBe(false);
    expect(isExpectedContentTypeForUrl('/assets/style.css', 'text/css')).toBe(true);
    expect(isExpectedContentTypeForUrl('/assets/style.css', 'text/html')).toBe(false);
    expect(isExpectedContentTypeForUrl('/images/q-227.png', 'image/png')).toBe(true);
    expect(isExpectedContentTypeForUrl('/images/q-227.png', 'text/html')).toBe(false);

    expect(
      isCacheableResponse('/assets/app.js', {
        ok: true,
        status: 200,
        type: 'basic',
        contentType: 'application/javascript'
      })
    ).toBe(true);
    expect(
      isCacheableResponse('/assets/app.js', {
        ok: false,
        status: 404,
        type: 'basic',
        contentType: 'application/javascript'
      })
    ).toBe(false);
    expect(
      isCacheableResponse('/assets/app.js', {
        ok: true,
        status: 200,
        type: 'opaque',
        contentType: null
      })
    ).toBe(false);
  });
});

describe('swRuntime — precache install & fetch failure handling', () => {
  function buildDefaultResponseMap(manifest = buildPrecacheManifest(SAMPLE_BUNDLE)) {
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
      map.set(url, createSimpleResponse(`body:${url}`, { status: 200, contentType: ct }));
    }
    return { manifest, map };
  }

  it('cài đặt precache thành công khi manifest và toàn bộ tài nguyên bắt buộc hợp lệ', async () => {
    const { manifest, map } = buildDefaultResponseMap();
    const { stores, cachesApi } = createMemoryCaches();
    const fetchFn: FetchLike = async (url) => {
      const hit = map.get(url);
      if (!hit) return createSimpleResponse('Not found', { status: 404, contentType: 'text/plain' });
      return hit.clone();
    };

    const env: SwRuntimeEnv = {
      origin: 'https://gplx.local',
      precacheName: manifest.cacheName,
      precacheVersion: manifest.version,
      caches: cachesApi,
      fetch: fetchFn
    };

    const result = await executePrecacheInstall(env);
    expect(result.cachedRequired).toBe(manifest.required.length);
    expect(stores.get(manifest.cacheName)?.size).toBe(manifest.required.length);
  });

  it('thất bại install và xóa cache dang dở khi asset bắt buộc trả 404, sai MIME HTML, lỗi mạng, hoặc lỗi ghi cache', async () => {
    const scenarios: Array<{
      name: string;
      mutateMap?: (map: Map<string, SimpleResponse>) => void;
      failUrl?: string;
      failPut?: boolean;
    }> = [
      {
        name: 'asset 404',
        mutateMap: (m) =>
          m.set(
            '/assets/Cram120Container-jkl012.js',
            createSimpleResponse('404', { status: 404, contentType: 'text/plain' })
          )
      },
      {
        name: 'asset JS trả HTML rewrite 200',
        mutateMap: (m) =>
          m.set(
            '/assets/Cram120Container-jkl012.js',
            createSimpleResponse('<html>SPA</html>', { status: 200, contentType: 'text/html' })
          )
      },
      {
        name: 'network failure',
        failUrl: '/assets/vendor-def456.js'
      },
      {
        name: 'cache quota error',
        failPut: true
      }
    ];

    for (const sc of scenarios) {
      const { manifest, map } = buildDefaultResponseMap();
      sc.mutateMap?.(map);
      const { stores, cachesApi } = createMemoryCaches({ failAllPut: sc.failPut });
      const logger = { warn: vi.fn(), error: vi.fn() };

      const env: SwRuntimeEnv = {
        origin: 'https://gplx.local',
        precacheName: manifest.cacheName,
        precacheVersion: manifest.version,
        caches: cachesApi,
        logger,
        fetch: async (url) => {
          if (url === sc.failUrl) throw new TypeError('Failed to fetch');
          return map.get(url)!.clone();
        }
      };

      await expect(executePrecacheInstall(env), sc.name).rejects.toThrow();
      expect(stores.has(manifest.cacheName), `${sc.name} phải dọn cache dang dở`).toBe(false);
    }
  });

  it('phục vụ dynamic chunk Cram-120 từ cache khi offline và trả 503 an toàn khi cache miss', async () => {
    const { manifest, map } = buildDefaultResponseMap();
    const { cachesApi } = createMemoryCaches();

    const onlineEnv: SwRuntimeEnv = {
      origin: 'https://gplx.local',
      precacheName: manifest.cacheName,
      precacheVersion: manifest.version,
      caches: cachesApi,
      fetch: async (url) => map.get(url)!.clone()
    };
    await executePrecacheInstall(onlineEnv);

    const offlineEnv: SwRuntimeEnv = {
      ...onlineEnv,
      fetch: async () => {
        throw new TypeError('Offline');
      }
    };

    const cramHit = await handleSwFetch(
      { url: 'https://gplx.local/assets/Cram120Container-jkl012.js', method: 'GET' },
      offlineEnv
    );
    expect(cramHit?.status).toBe(200);
    expect(cramHit?.body).toBe('body:/assets/Cram120Container-jkl012.js');

    const missingChunk = await handleSwFetch(
      { url: 'https://gplx.local/assets/non-existent-999.js', method: 'GET' },
      offlineEnv
    );
    expect(missingChunk?.status).toBe(503);
  });

  it('hỗ trợ navigation SPA fallback offline về index.html và trả HTML 503 an toàn nếu thiếu app shell', async () => {
    const { manifest, map } = buildDefaultResponseMap();
    const { stores, cachesApi } = createMemoryCaches();

    await executePrecacheInstall({
      origin: 'https://gplx.local',
      precacheName: manifest.cacheName,
      precacheVersion: manifest.version,
      caches: cachesApi,
      fetch: async (url) => map.get(url)!.clone()
    });

    const offlineEnv: SwRuntimeEnv = {
      origin: 'https://gplx.local',
      precacheName: manifest.cacheName,
      precacheVersion: manifest.version,
      caches: cachesApi,
      fetch: async () => {
        throw new TypeError('NetworkError');
      }
    };

    const navSpa = await handleSwFetch(
      { url: 'https://gplx.local/practice/chapter-5', method: 'GET', mode: 'navigate' },
      offlineEnv
    );
    expect(navSpa?.status).toBe(200);
    expect(navSpa?.body).toBe('body:/index.html');

    // Khi app shell bị xóa hoàn toàn khỏi Cache Storage
    stores.clear();
    const navNoCache = await handleSwFetch(
      { url: 'https://gplx.local/', method: 'GET', mode: 'navigate' },
      offlineEnv
    );
    expect(navNoCache?.status).toBe(503);
    expect(navNoCache?.body).toBe(OFFLINE_FALLBACK_HTML);
  });

  it('không cache phản hồi lỗi 404/500, không lỗi khi cache.put fail lúc runtime, và bỏ qua dev server / cross-origin', async () => {
    const { manifest } = buildDefaultResponseMap();
    const { stores, cachesApi } = createMemoryCaches({
      failPutFor: new Set(['/images/q-quota.png'])
    });

    const env: SwRuntimeEnv = {
      origin: 'https://gplx.local',
      precacheName: manifest.cacheName,
      precacheVersion: manifest.version,
      caches: cachesApi,
      fetch: async (url) => {
        if (url.endsWith('q-404.png')) {
          return createSimpleResponse('missing', { status: 404, contentType: 'text/plain' });
        }
        if (url.endsWith('q-quota.png')) {
          return createSimpleResponse('png-bytes', { status: 200, contentType: 'image/png' });
        }
        return createSimpleResponse('ok', { status: 200, contentType: 'image/png' });
      }
    };

    // 404 ảnh không được ghi vào runtime cache
    const res404 = await handleSwFetch(
      { url: 'https://gplx.local/images/q-404.png', method: 'GET' },
      env
    );
    expect(res404?.status).toBe(404);
    expect(stores.get(RUNTIME_CACHE_NAME)?.has('/images/q-404.png')).toBe(false);

    // Lỗi cache.put vẫn trả response mạng bình thường
    const resQuota = await handleSwFetch(
      { url: 'https://gplx.local/images/q-quota.png', method: 'GET' },
      env
    );
    expect(resQuota?.status).toBe(200);
    expect(resQuota?.body).toBe('png-bytes');

    // Bypass dev server, non-GET, sw.js, cross-origin ngoài phạm vi
    expect(await handleSwFetch({ url: 'https://gplx.local/@vite/client', method: 'GET' }, env)).toBeNull();
    expect(await handleSwFetch({ url: 'https://gplx.local/src/App.tsx?t=123', method: 'GET' }, env)).toBeNull();
    expect(await handleSwFetch({ url: 'https://gplx.local/sw.js', method: 'GET' }, env)).toBeNull();
    expect(await handleSwFetch({ url: 'https://gplx.local/assets/a.js', method: 'POST' }, env)).toBeNull();
    expect(await handleSwFetch({ url: 'https://api.thirdparty.example/data', method: 'GET' }, env)).toBeNull();
  });
});
