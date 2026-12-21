export const CACHE_PREFIX = 'tdytools-gplx-';
export const PRECACHE_PREFIX = 'tdytools-gplx-precache-';
export const RUNTIME_CACHE_NAME = 'tdytools-gplx-runtime-v1';
export const PRECACHE_MANIFEST_URL = '/precache-manifest.json';
export const PRECACHE_VERSION_PLACEHOLDER = '__PRECACHE_VERSION__';

/**
 * Giới hạn kích thước tối đa mỗi file precache đơn lẻ (2 MB) nhằm tránh vô tình
 * đưa tệp media/source-map quá lớn vào precache thiết yếu.
 */
export const MAX_PRECACHE_ASSET_BYTES = 2 * 1024 * 1024;

export const APP_SHELL_REQUIRED_URLS: readonly string[] = [
  '/',
  '/index.html',
  '/manifest.webmanifest',
  '/icon.svg',
  '/favicon-32x32.png',
  '/apple-touch-icon.png',
  '/icon-192.png',
  '/icon-512.png'
];

export interface PrecacheManifest {
  version: string;
  cacheName: string;
  generatedAt: string;
  required: string[];
  optional: string[];
}

export interface BundleAssetDescriptor {
  fileName: string;
  type: 'chunk' | 'asset';
  isEntry?: boolean;
  isDynamicEntry?: boolean;
  sizeBytes?: number;
  signature?: string;
}

export interface CollectPrecacheResult {
  required: string[];
  optional: string[];
  excluded: string[];
}

export interface ManifestValidationResult {
  valid: boolean;
  errors: string[];
}

export function isDevServerUrl(urlOrPath: string): boolean {
  const trimmed = urlOrPath.trim();
  if (!trimmed) return false;

  let pathname = trimmed;
  let hasHmrTimestamp = false;

  try {
    const parsed = new URL(trimmed, 'https://app.local');
    pathname = parsed.pathname;
    hasHmrTimestamp = parsed.searchParams.has('t');
  } catch {
    pathname = trimmed;
  }

  return (
    pathname.startsWith('/@') ||
    pathname.startsWith('/src/') ||
    pathname.includes('node_modules') ||
    hasHmrTimestamp
  );
}

export function isValidSameOriginPrecacheUrl(url: string): boolean {
  if (typeof url !== 'string') return false;
  const trimmed = url.trim();
  if (!trimmed || trimmed !== url) return false;
  if (!trimmed.startsWith('/') || trimmed.startsWith('//')) return false;
  if (trimmed.includes('..') || trimmed.includes('\\')) return false;
  if (/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(trimmed)) return false;
  if (isDevServerUrl(trimmed)) return false;

  const pathOnly = trimmed.split('?')[0].split('#')[0];
  if (pathOnly.endsWith('.map')) return false;
  if (pathOnly.startsWith('/images/')) return false;
  if (pathOnly === '/sw.js' || pathOnly === PRECACHE_MANIFEST_URL) return false;

  return true;
}

export function normalizeAssetUrl(fileName: string): string {
  const normalized = fileName.replace(/\\/g, '/').replace(/^\/+/, '');
  return `/${normalized}`;
}

export function collectPrecacheUrls(
  bundleAssets: readonly BundleAssetDescriptor[],
  appShellUrls: readonly string[] = APP_SHELL_REQUIRED_URLS
): CollectPrecacheResult {
  const requiredSet = new Set<string>();
  const excluded: string[] = [];

  for (const shellUrl of appShellUrls) {
    if (isValidSameOriginPrecacheUrl(shellUrl)) {
      requiredSet.add(shellUrl);
    } else {
      excluded.push(shellUrl);
    }
  }

  const candidateBundleUrls: string[] = [];
  for (const item of bundleAssets) {
    const url = normalizeAssetUrl(item.fileName);
    const pathOnly = url.split('?')[0];

    const isPrecacheableBundleExt =
      pathOnly.endsWith('.js') ||
      pathOnly.endsWith('.mjs') ||
      pathOnly.endsWith('.css');

    const exceedsLimit =
      typeof item.sizeBytes === 'number' && item.sizeBytes > MAX_PRECACHE_ASSET_BYTES;

    if (!isPrecacheableBundleExt || !isValidSameOriginPrecacheUrl(url) || exceedsLimit) {
      excluded.push(url);
      continue;
    }

    candidateBundleUrls.push(url);
  }

  candidateBundleUrls.sort((a, b) => a.localeCompare(b));
  for (const url of candidateBundleUrls) {
    requiredSet.add(url);
  }

  return {
    required: Array.from(requiredSet),
    optional: [],
    excluded
  };
}

/**
 * Tạo mã phiên bản 12 ký tự hex xác định (deterministic) từ danh sách URL và chữ ký nội dung,
 * không phụ thuộc module Node đặc thù để dùng chung giữa build plugin và unit test.
 */
export function computePrecacheVersion(
  entries: readonly { url: string; signature: string }[]
): string {
  const canonical = [...entries]
    .sort((a, b) => a.url.localeCompare(b.url))
    .map((e) => `${e.url}=${e.signature}`)
    .join('\n');

  let h1 = 0x811c9dc5;
  let h2 = 0x9e3779b9;
  for (let i = 0; i < canonical.length; i++) {
    const ch = canonical.charCodeAt(i);
    h1 ^= ch;
    h1 = Math.imul(h1, 0x01000193) >>> 0;
    h2 ^= ch + (i & 0xff);
    h2 = Math.imul(h2, 0x85ebca6b) >>> 0;
    h2 = ((h2 << 13) | (h2 >>> 19)) >>> 0;
  }

  const part1 = (h1 >>> 0).toString(16).padStart(8, '0');
  const part2 = (h2 >>> 0).toString(16).padStart(8, '0');
  return `${part1}${part2.slice(0, 4)}`;
}

export function buildPrecacheManifest(
  bundleAssets: readonly BundleAssetDescriptor[],
  generatedAt: string = new Date().toISOString(),
  appShellUrls: readonly string[] = APP_SHELL_REQUIRED_URLS
): PrecacheManifest {
  const { required, optional } = collectPrecacheUrls(bundleAssets, appShellUrls);

  const signatureByUrl = new Map<string, string>();
  for (const item of bundleAssets) {
    const url = normalizeAssetUrl(item.fileName);
    signatureByUrl.set(
      url,
      item.signature ?? `${item.type}:${item.sizeBytes ?? 0}`
    );
  }

  const versionEntries = required.map((url) => ({
    url,
    signature: signatureByUrl.get(url) ?? 'shell'
  }));
  const version = computePrecacheVersion(versionEntries);

  return {
    version,
    cacheName: `${PRECACHE_PREFIX}${version}`,
    generatedAt,
    required,
    optional
  };
}

export function urlToDistRelativePath(url: string): string {
  const pathOnly = url.split('?')[0].split('#')[0];
  if (pathOnly === '/') {
    return 'index.html';
  }
  return pathOnly.replace(/^\/+/, '');
}

export function validatePrecacheManifest(
  manifest: unknown,
  existingFilesInDist?: ReadonlySet<string>
): ManifestValidationResult {
  const errors: string[] = [];

  if (!manifest || typeof manifest !== 'object') {
    return { valid: false, errors: ['Manifest không phải đối tượng JSON hợp lệ.'] };
  }

  const m = manifest as Partial<PrecacheManifest>;

  if (typeof m.version !== 'string' || !/^[a-f0-9]{8,32}$/.test(m.version)) {
    errors.push('Trường version không hợp lệ hoặc bị thiếu.');
  }

  if (typeof m.cacheName !== 'string' || !m.cacheName.startsWith(PRECACHE_PREFIX)) {
    errors.push(`Trường cacheName phải bắt đầu bằng "${PRECACHE_PREFIX}".`);
  } else if (typeof m.version === 'string' && m.cacheName !== `${PRECACHE_PREFIX}${m.version}`) {
    errors.push('Trường cacheName không khớp với version.');
  }

  if (!Array.isArray(m.required) || m.required.length === 0) {
    errors.push('Danh sách required trống hoặc không hợp lệ.');
  }

  if (!Array.isArray(m.optional)) {
    errors.push('Danh sách optional phải là một mảng.');
  }

  const seen = new Set<string>();
  const validateUrlList = (list: unknown[], listName: string) => {
    for (const item of list) {
      if (typeof item !== 'string') {
        errors.push(`Phần tử không phải chuỗi trong ${listName}.`);
        continue;
      }
      if (!isValidSameOriginPrecacheUrl(item)) {
        errors.push(`URL không hợp lệ trong ${listName}: ${item}`);
        continue;
      }
      if (seen.has(item)) {
        errors.push(`Phát hiện URL trùng lặp: ${item}`);
        continue;
      }
      seen.add(item);

      if (existingFilesInDist) {
        const rel = urlToDistRelativePath(item);
        if (!existingFilesInDist.has(rel)) {
          errors.push(`Asset tham chiếu không tồn tại trong dist: ${item} (${rel})`);
        }
      }
    }
  };

  if (Array.isArray(m.required)) {
    validateUrlList(m.required, 'required');

    if (!m.required.includes('/')) {
      errors.push('Thiếu đường dẫn gốc "/" trong required.');
    }
    if (!m.required.includes('/index.html')) {
      errors.push('Thiếu "/index.html" trong required.');
    }
    const hasEntryJs = m.required.some((u) => /^\/assets\/index-[^/]+\.js$/.test(u));
    if (!hasEntryJs) {
      errors.push('Thiếu entry JS chunk (/assets/index-*.js) trong required.');
    }
    const hasCss = m.required.some((u) => /^\/assets\/[^/]+\.css$/.test(u));
    if (!hasCss) {
      errors.push('Thiếu CSS bundle (/assets/*.css) trong required.');
    }
    const hasCramChunk = m.required.some((u) => /^\/assets\/Cram120Container-[^/]+\.js$/.test(u));
    if (!hasCramChunk) {
      errors.push('Thiếu dynamic chunk Cram120Container (/assets/Cram120Container-*.js) trong required.');
    }
  }

  if (Array.isArray(m.optional)) {
    validateUrlList(m.optional, 'optional');
  }

  return {
    valid: errors.length === 0,
    errors
  };
}

export function isExpectedContentTypeForUrl(
  urlPath: string,
  contentType: string | null
): boolean {
  const pathOnly = urlPath.split('?')[0].split('#')[0].toLowerCase();
  const normalizedType = (contentType ?? '').toLowerCase();

  if (pathOnly === '/' || pathOnly.endsWith('.html')) {
    return normalizedType.includes('text/html');
  }
  if (pathOnly.endsWith('.js') || pathOnly.endsWith('.mjs')) {
    return normalizedType.includes('javascript') && !normalizedType.includes('text/html');
  }
  if (pathOnly.endsWith('.css')) {
    return normalizedType.includes('text/css');
  }
  if (pathOnly.endsWith('.json') || pathOnly.endsWith('.webmanifest')) {
    return normalizedType.includes('json') || normalizedType.includes('manifest');
  }
  if (pathOnly.endsWith('.svg')) {
    return normalizedType.includes('image/svg');
  }
  if (
    pathOnly.endsWith('.png') ||
    pathOnly.endsWith('.jpg') ||
    pathOnly.endsWith('.jpeg') ||
    pathOnly.endsWith('.webp') ||
    pathOnly.endsWith('.ico')
  ) {
    return normalizedType.includes('image/');
  }

  // Các đường dẫn /assets/ hoặc /images/ không bao giờ được phép nhận HTML fallback
  if (pathOnly.startsWith('/assets/') || pathOnly.startsWith('/images/')) {
    return !normalizedType.includes('text/html');
  }

  return true;
}

export interface ResponseLike {
  ok: boolean;
  status: number;
  type?: string;
  contentType: string | null;
}

export function isCacheableResponse(
  urlPath: string,
  response: ResponseLike
): boolean {
  if (!response.ok || response.status !== 200) return false;
  if (response.type === 'opaque' || response.type === 'opaqueredirect' || response.type === 'error') {
    return false;
  }
  return isExpectedContentTypeForUrl(urlPath, response.contentType);
}
