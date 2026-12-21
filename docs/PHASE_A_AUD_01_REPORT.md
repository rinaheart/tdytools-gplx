# Báo cáo Triển khai — Phase A / AUD-01: Offline Reliability, Complete Precache & AppErrorBoundary

- **Repository**: `rinaheart/tdytools-gplx`
- **Nhánh**: `main`
- **Hạng mục**: Phase A / AUD-01 (Độ ưu tiên: `P0`)
- **Trạng thái**: **PASS / Completed** (đã qua 1 vòng Self-Audit & Self-Refinement, tái kiểm chứng toàn bộ build/lint/test/dataset và trình duyệt Chromium offline thực tế)
- **Tài liệu liên quan**: `docs/DEPENDENCY_INVENTORY.md` (Pre-flight READ-ONLY)

---

## 12.1. Executive Summary

### Mục tiêu & kết quả tổng quát
AUD-01 khắc phục hai điểm yếu nghiêm trọng ở mức `P0` đã xác minh từ baseline:
1. **Lỗ hổng offline precache**: `public/sw.js` cũ chỉ precache 8 file tĩnh (`APP_SHELL`), hoàn toàn bỏ sót 6 hashed bundle trong `dist/assets/` (entry JS/CSS, vendor chunk, `questions-data` 600 câu hỏi, lazy chunk `Cram120Container`, và `confetti`). Ngoài ra nhánh `fetch()` fallback thiếu `.catch()`, dẫn đến unhandled promise rejection khi mất mạng.
2. **Thiếu Error Boundary**: `src/main.tsx` và `src/App.tsx` không có React Error Boundary, khiến lỗi render runtime hoặc lỗi tải lazy chunk `Cram120Container` gây màn hình trắng (white-screen crash) và không có lối thoát an toàn.

### Các vấn đề đã giải quyết
- **Pre-flight Dependency & Environment Inventory (READ-ONLY)**: Lập kiểm kê đầy đủ tại `docs/DEPENDENCY_INVENTORY.md` cho toàn bộ runtime & dev dependencies, đối chiếu `package.json`, `bun.lock`, `node_modules/`, npm registry, CI workflow và `bun audit` mà không cài đặt/nâng cấp/sửa lockfile.
- **Build-time Precache Manifest tự động (0 dependency mới)**: Triển khai plugin nội bộ `precacheManifestPlugin()` trong `vite.config.ts` cùng pure helpers tại `src/utils/swPrecache.ts`, tự động phát hiện mọi hashed chunk/CSS trong `dist/assets/` và app shell bắt buộc, sinh `dist/precache-manifest.json`, gắn nội dung hash `PRECACHE_VERSION` vào `dist/sw.js`, và chạy hậu kiểm `validatePrecacheManifest()` làm fail build ngay nếu thiếu entry JS/CSS/`Cram120Container`, sai đường dẫn hoặc file không tồn tại trên ổ đĩa.
- **Service Worker (`public/sw.js`) hoàn chỉnh chiến lược theo từng nhóm tài nguyên**:
  - Precache nguyên tử theo `precache-manifest.json`, kiểm tra chặt `status === 200`, không cache opaque/error, kiểm tra `Content-Type` chống bẫy SPA rewrite (`vercel.json` trả `index.html` 200 cho file `.js`/`.css` thiếu). Nếu bất kỳ asset bắt buộc nào lỗi khi `install`, xóa cache đích và fail `install` (không báo thành công giả).
  - Tách biệt chiến lược cho Navigation SPA, `/assets/*`, `/images/*` (runtime cache-first, không precache 318 PNG ~36 MB), Google Fonts stylesheet & font files, `/sw.js`, `/precache-manifest.json`, và bỏ qua toàn bộ Vite dev/HMR URL.
  - Mọi nhánh mạng đều có `try/catch` / `.catch()`, trả phản hồi lỗi rõ ràng (`503` hoặc CSS fallback rỗng `200` cho Google Fonts stylesheet không lưu cache), không để unhandled rejection.
  - Giữ nguyên chính sách vòng đời thuộc phạm vi AUD-02 (`self.skipWaiting()` trong `install`, `self.clients.claim()` trong `activate`, không xóa cache cũ quyết liệt khi có thể đang còn phiên thi dùng asset hash cũ).
- **`AppErrorBoundary` cấp toàn app và cục bộ cho `Cram120Container`**:
  - Tạo `src/components/AppErrorBoundary.tsx` và pure helpers `src/utils/errorRecovery.ts`, bọc top-level tại `src/main.tsx` (`scope="app"`) và bọc riêng `<Suspense><LazyCram120Container /></Suspense>` tại `src/App.tsx` (`scope="cram"`).
  - Giao diện fallback tiếng Việt tự chứa (không phụ thuộc context/hook ngoài), không lộ stack trace hay chi tiết nội bộ ra UI, tuyệt đối không xóa IndexedDB (`GplxDatabase_v1`), `localStorage` hay Cache Storage.
  - Tách hành vi phục hồi theo loại lỗi: `chunk-load` dùng guarded reload (`"Tải lại để thử lại"`, giới hạn tối đa 2 lần trong 60 giây qua `sessionStorage` để chống reload loop vô hạn) + `"Quay lại màn hình chính"`; lỗi `render` dùng in-place retry (`MAX_IN_PLACE_RETRIES = 2`) + `"Tải lại trang"` + `"Quay lại màn hình chính"`.
- **Kiểm thử tự động & Real Offline Browser QA**:
  - Bổ sung 17 unit test mới (nâng tổng từ 91 lên **108/108 tests PASS**, 9/9 test files) bảo vệ manifest generation, validation, SW install/fetch runtime, phân loại lỗi, và cơ chế chống reload loop.
  - Xác minh thực tế trên production build (`vite preview` + Playwright headless Chromium) qua full offline reload, mở Dashboard/Practice/Exam Room/Đề mẫu/Cram-120 lần đầu hoàn toàn offline, deep-link SPA offline, cache miss `503`, kích hoạt `AppErrorBoundary` thật khi thiếu chunk `Cram120Container`, quay lại màn hình chính offline, phục hồi thành công khi có mạng trở lại, và bảo toàn nguyên vẹn IndexedDB `GplxDatabase_v1`.

### Vấn đề còn mở (thuộc phạm vi batch sau / ngoài AUD-01)
- **AUD-02**: Chưa triển khai cơ chế cập nhật Service Worker có kiểm soát (prompt cập nhật, hoãn activate khi đang thi, dọn cache cũ an toàn theo client, và `Cache-Control` headers trên `vercel.json`).
- **AUD-03**: Chưa thay đổi logic 18 đề mẫu / copy độ phủ.
- **Dev advisories**: 9 dev-only advisories (0 runtime advisories) được ghi nhận trong `docs/DEPENDENCY_INVENTORY.md`, chưa nâng cấp theo nguyên tắc strict scope.
- **Thiết bị thật**: Chưa kiểm thử vật lý trên Safari iOS / Android Chrome thật (chỉ kiểm thử trên headless Chromium desktop).

### Mức độ tin cậy
**Cao** đối với toàn bộ luồng logic, build artifact, precache manifest, Service Worker offline trên Chromium production preview, `AppErrorBoundary` cho lỗi lazy chunk, và tính toàn vẹn IndexedDB `GplxDatabase_v1`.

---

## 12.2. Progress Timeline

| Giai đoạn | Nội dung thực hiện | Lỗi / Điểm bất thường gặp phải | Cách khắc phục & kết quả |
| :--- | :--- | :--- | :--- |
| **Pre-flight (READ-ONLY)** | Kiểm kê phiên bản runtime/dev, đối chiếu `package.json`, `bun.lock`, `node_modules/`, npm registry, CI workflow, `bun audit`. Lưu `docs/DEPENDENCY_INVENTORY.md`. | Ghi nhận 9 dev-only advisories (2 critical ở `tinypool@1.1.1` qua `vitest@3.2.7`, 7 moderate ở `vitest`/`@vitest/mocker`/`glob`/`minimatch`); 0 runtime advisories. | Ghi nhận nguyên trạng không sửa dependency hay lockfile theo strict scope. |
| **Phase 0 — Baseline** | Chạy toàn bộ 7 lệnh baseline (`bun install --frozen-lockfile`, `lint`, `tsc -b`, `test:coverage`, `build`, `validate_dataset.py`, `test_golden_fixtures.py`) và kiểm tra thực tế `public/sw.js`, `src/main.tsx`, `src/App.tsx`, `vite.config.ts`. | Xác nhận baseline: `public/sw.js` bỏ sót 6 hashed chunk trong `dist/assets/`, thiếu `.catch()` tại nhánh fetch, không có `ErrorBoundary`. | Đạt 7/7 lệnh `EXIT=0` (7 files / 91 tests PASS, ESLint 0 errors / 8 warnings, build `5.76s`). |
| **Phase 1 — Technical Design** | Đánh giá 3 phương án precache (`vite-plugin-pwa`, Vite `build.manifest`, Custom zero-dep Vite plugin + `precache-manifest.json`), thiết kế bảng cache strategy 10 nhóm tài nguyên và kiến trúc `AppErrorBoundary`. | — | Chọn phương án Custom zero-dep Vite plugin + pure helpers (0 dependency mới, tương thích Vite 6.4.6, có hậu kiểm manifest tự động). |
| **Phase 2 & 3 — Precache & SW** | Tạo `src/utils/swPrecache.ts`, `src/utils/swRuntime.ts`; thêm `precacheManifestPlugin()` vào `vite.config.ts`; viết lại `public/sw.js` theo per-resource cache strategy + MIME validation + atomic install. | Cần phòng tránh bẫy SPA rewrite (`vercel.json` trả `index.html` status 200 khi asset thiếu) và bảo đảm `dist/sw.js` đổi byte mỗi khi manifest đổi. | Thêm `isExpectedContentType` trong cả `swPrecache.ts` và `public/sw.js`; stamp `PRECACHE_VERSION` vào `dist/sw.js` lúc build. |
| **Phase 4 — AppErrorBoundary** | Tạo `src/utils/errorRecovery.ts` và `src/components/AppErrorBoundary.tsx`; tích hợp top-level tại `src/main.tsx` và cục bộ quanh `LazyCram120Container` tại `src/App.tsx`. | — | Tách pure helpers khỏi component để tránh warning `react-refresh` và tăng khả năng unit test. |
| **Phase 5 — Automated Tests** | Tạo `src/utils/__tests__/swPrecache.test.ts` (10 tests) và `src/utils/__tests__/errorRecovery.test.ts` (7 tests). Chạy kiểm chứng toàn bộ. | **Lỗi TS2769** khi chạy `bunx tsc -b` tại `errorRecovery.test.ts:94` (`Property 'children' is missing` khi gọi `React.createElement`). | Truyền `children` trực tiếp trong props object của `React.createElement` → `tsc -b`, `lint`, `test:coverage` (108/108), `build` đều `EXIT=0`. |
| **Phase 6 — Real Offline Browser QA (Lần 1–3)** | Dựng `bunx vite preview --port 4173 --strictPort` và chạy Playwright headless Chromium (1440×900) kiểm tra warm-up online, full offline reload, các màn hình chính, Cram-120 offline lần đầu, deep-link SPA, cache miss `503`, real `AppErrorBoundary`, IndexedDB. | 1) Shell mặc định là `/usr/bin/sh` báo `Illegal option -o pipefail`.<br>2) Locator regex `/Cấp tốc 120\|Cram/i` không khớp nhãn nút thật (`"Bắt đầu ôn 120 phút"`).<br>3) `require("node:fs")` trong `playwright-cli run-code` lỗi. | 1) Đổi sang `set -eu`.<br>2) Đối chiếu `Dashboard.tsx` & `CramIntroModal.tsx`, dùng đúng locator `/Bắt đầu ôn 120 phút/i` + duyệt ảnh chụp thực tế.<br>3) Gán JSON kết quả vào `window.__AUD01_REPORT__` và đọc qua `playwright-cli eval`. |
| **Phase 7 & 8 — Self-Audit & Self-Refinement Round 1** | Phân tích kết quả & ảnh chụp thực tế từ Chromium. | **Finding #1 (High)**: Bấm `"Thử lại"` (in-place remount) sau khi bật mạng online cho lỗi lazy chunk vẫn tiếp tục throw do ES Module Map của trình duyệt cache vĩnh viễn lỗi import của URL đó.<br>**Finding #2 (Medium)**: Reload offline tạo lỗi console `503` cho `fonts.googleapis.com` nếu stylesheet font chưa được cache. | 1) Sửa `AppErrorBoundary.tsx` để lỗi `chunk-load` dùng guarded reload (`"Tải lại để thử lại"`, giới hạn max 2/60s) + `"Quay lại màn hình chính"`, giữ in-place retry cho lỗi `render`; cập nhật `errorRecovery.test.ts`.<br>2) Sửa `public/sw.js` & `swRuntime.ts` trả CSS fallback rỗng `200` (không lưu cache) khi offline miss `fonts.googleapis.com`.<br>3) Rebuild (`ead92700b771`), chạy lại toàn bộ 7 lệnh kiểm tra (`EXIT=0`, 108/108 PASS) và chạy lại Chromium offline QA: **0 `pageErrors`, 0 `consoleErrorsNormalOffline`, `recoveredAfterGuardedReload: true`, `safeReturnWorked: true`**. |

---

## 12.3. Technical Decisions

### 1. So sánh phương án sinh Precache Manifest

| Tiêu chí | Phương án A: `vite-plugin-pwa` / Workbox | Phương án B: Bật `build.manifest` sẵn có của Vite | Phương án C (Đã chọn): Custom zero-dependency Vite plugin + `/precache-manifest.json` + stamp `dist/sw.js` |
| :--- | :--- | :--- | :--- |
| Dependency mới / sửa `package.json` & `bun.lock` | Phải cài package mới (vi phạm strict scope AUD-01) | Không cần package mới | Không cần package mới (0 dependency mới) |
| Kiểm soát ranh giới AUD-02 | Workbox mặc định gắn nhiều hành vi lifecycle/cleanup khó cô lập AUD-02 | Tự viết SW đọc `manifest.json` nhưng phải tự ánh xạ entry/import/CSS ở runtime SW | SW đọc trực tiếp danh sách `required` đã chuẩn hóa, giữ ranh giới sạch tuyệt đối với AUD-02 |
| Phát hiện lỗi build sớm | Tốt | Không mặc định fail build nếu thiếu chunk quan trọng hoặc lộ dev URL | Hậu kiểm `validatePrecacheManifest()` trong `closeBundle` làm fail build ngay khi thiếu entry JS/CSS/`Cram120Container` hoặc file không tồn tại |
| Bảo đảm trình duyệt phát hiện SW mới | Tự động đổi nội dung `sw.js` | `sw.js` tĩnh không đổi byte khi chỉ `manifest.json` đổi | Stamp `PRECACHE_VERSION` (SHA-256 12 ký tự từ nội dung toàn bộ asset `required`) trực tiếp vào `dist/sw.js` |

**Lý do chọn Phương án C**: Tuân thủ 100% strict scope không thêm dependency và không sửa `package.json`/`bun.lock`; đơn giản, minh bạch, dễ audit; tách logic thuần sang `src/utils/swPrecache.ts` để unit test trực tiếp bằng Vitest; bảo đảm byte-change cho `dist/sw.js` mỗi khi bất kỳ asset precache nào thay đổi nội dung.

### 2. Bảng chiến lược cache theo từng nhóm tài nguyên

| # | Nhóm tài nguyên | Phạm vi | Precache? | Chiến lược trong `public/sw.js` | Xử lý khi cache miss + offline |
| :--- | :--- | :--- | :---: | :--- | :--- |
| 1 | Navigation SPA (`/`, `/index.html`, deep-link same-origin) | Same-origin `mode === 'navigate'` | Có (`/`, `/index.html`) | Network-First (cache-control nguyên bản, chỉ dùng mạng nếu `200` & `text/html`), fallback `PRECACHE_NAME` (`/index.html` → `/`), rồi cache precache cũ nếu có | Trả `OFFLINE_FALLBACK_HTML` tiếng Việt (`503`, `text/html; charset=utf-8`), không crash |
| 2 | Core app bundles (`/assets/index-*.js`, `vendor-*.js`, `questions-data-*.js`, `index-*.css`, `confetti-*.js`) | Same-origin `/assets/*` | Có (tự động từ build) | Cache-First trên `PRECACHE_NAME` (khớp đúng MIME) → fallback precache cũ → Network (chỉ ghi `PRECACHE_NAME` nếu `200`, non-opaque, đúng MIME) | Trả `503` `text/plain` rõ ràng (không trả HTML 200) |
| 3 | Lazy feature chunk (`/assets/Cram120Container-*.js`) | Same-origin `/assets/*` | Có (tự động từ build, bắt buộc qua validator) | Giống nhóm `/assets/*` — có sẵn ngay sau online warm-up kể cả khi user chưa mở Cram-120 | Trả `503` `text/plain`; UI được `AppErrorBoundary` (`scope="cram"`) bắt an toàn |
| 4 | Dataset 600 câu hỏi | Bundle trong `/assets/questions-data-*.js` | Có (qua nhóm `/assets/*`) | Không fetch runtime JSON riêng; được precache đầy đủ cùng bundle | Luôn sẵn sàng offline sau warm-up |
| 5 | Ảnh câu hỏi biển báo / sa hình (`/images/q-*.png`, 318 file ~36 MB) | Same-origin `/images/*` | **Không** (tránh phình quota cài đặt ban đầu trên mobile/iOS) | Runtime Cache-First trong `RUNTIME_CACHE_NAME` (`tdytools-gplx-runtime-v1`), chỉ cache phản hồi `200`, non-opaque, `image/*` | Trả `503` `text/plain` sạch, không crash UI |
| 6 | Metadata & Icons (`/manifest.webmanifest`, `/icon.svg`, `/favicon-32x32.png`, `/apple-touch-icon.png`, `/icon-192.png`, `/icon-512.png`) | Same-origin root assets | Có | Network-First (nếu `200`, non-opaque, đúng MIME thì cập nhật cache) → fallback `PRECACHE_NAME` | Trả `503` nếu không có trong cache |
| 7 | Google Fonts Stylesheet (`https://fonts.googleapis.com/*`) | Cross-origin whitelist | Không | Network-First → lưu `RUNTIME_CACHE_NAME` nếu `200` & `text/css` (không cache opaque) → fallback `RUNTIME_CACHE_NAME` | Trả CSS rỗng `200` (`text/css`, **không lưu cache**) để giao diện fallback sang system font êm và không xả lỗi console `503` |
| 8 | Google Fonts Binaries (`https://fonts.gstatic.com/*`) | Cross-origin whitelist | Không | Cache-First trên `RUNTIME_CACHE_NAME` → Network (chỉ lưu nếu `200` & non-opaque, tránh chiếm quota ẩn của opaque response) | Trả `503` sạch, fallback font hệ thống |
| 9 | Service Worker & Precache Manifest (`/sw.js`, `/precache-manifest.json`) | Same-origin control files | **Không** | Bỏ qua hoàn toàn trong `fetch` handler (luôn để trình duyệt lấy trực tiếp từ mạng với `cache: 'no-store'` khi install) | — |
| 10 | Vite Dev/HMR & Cross-origin khác (`/@*`, `/src/*`, `node_modules`, `?t=`, non-GET, non-HTTP, domain ngoài whitelist) | Ngoài phạm vi SW | **Không** | Bỏ qua hoàn toàn (`return;` không gọi `event.respondWith`) | Để trình duyệt tự xử lý |

### 3. Chiến lược Cache Versioning, Failure Handling & Ranh giới AUD-02
- **Versioning**: `PRECACHE_VERSION` được tính từ SHA-256 của toàn bộ đường dẫn + hash nội dung từng asset trong `required` (build hiện tại: `ead92700b771`). Tên cache là `tdytools-gplx-precache-<PRECACHE_VERSION>`.
- **Atomic Install**: Khi `install`, SW fetch `/precache-manifest.json` (`cache: 'no-store'`), kiểm tra cấu trúc, khớp `version === PRECACHE_VERSION`, xác thực từng URL cùng nguồn (`isValidPrecacheUrl`), fetch từng asset và xác thực `status === 200`, non-opaque, đúng MIME (`isExpectedContentType`). Nếu bất kỳ bước nào thất bại, SW xóa sạch `PRECACHE_NAME` mới mở và throw để `install` thất bại rõ ràng (tránh để lại cache bán phần gây lỗi offline sau này).
- **Ranh giới AUD-02 (được giữ nguyên nghiêm ngặt)**:
  - Giữ `self.skipWaiting()` trong `install` và `self.clients.claim()` trong `activate`.
  - **Không** triển khai prompt cập nhật UI, **không** trì hoãn activate khi đang thi, **không** sửa `vercel.json`.
  - Trong `activate`, **không** xóa cache precache cũ quyết liệt để tránh làm vỡ tab/phiên thi đang chạy với asset hash cũ; dọn cache theo client đang hoạt động được tách sang **AUD-02**.

---

## 12.4. Files Changed

### File tạo mới (8 file, gồm báo cáo này)
| Đường dẫn | Mục đích & phạm vi ảnh hưởng |
| :--- | :--- |
| `docs/DEPENDENCY_INVENTORY.md` | Kiểm kê READ-ONLY toàn bộ 5 runtime + 18 dev dependencies, runtime environment, CI workflow và `bun audit`. |
| `src/utils/swPrecache.ts` | Pure TypeScript helpers cho precache manifest: danh sách app shell bắt buộc, lọc URL dev/invalid, tính SHA-256 version, dựng và hậu kiểm `PrecacheManifest`, kiểm tra MIME & cacheability. Không phụ thuộc Node/DOM. |
| `src/utils/swRuntime.ts` | Pure TypeScript runtime model (`executePrecacheInstall`, `handleSwFetch`) đồng nhất hành vi với `public/sw.js` để kiểm thử tự động trong Vitest mà không cần môi trường ServiceWorkerGlobalScope. |
| `src/utils/errorRecovery.ts` | Pure TypeScript helpers cho `AppErrorBoundary`: phân loại lỗi (`chunk-load` vs `render`), bộ giới hạn reload chống lặp (`tdy_eb_reload_guard_v1`, max 2 lần / 60s trong `sessionStorage`), và ẩn thông tin nhạy cảm khi log. |
| `src/components/AppErrorBoundary.tsx` | React Error Boundary tự chứa tiếng Việt, hỗ trợ `scope="app"` và `scope="cram"`, tách hành vi recovery cho `chunk-load` (guarded reload + quay về màn hình chính) và `render` (in-place retry tối đa 2 lần + tải lại + quay về màn hình chính), không lộ stack trace, không chạm IndexedDB/storage. |
| `src/utils/__tests__/swPrecache.test.ts` | 10 unit tests Vitest kiểm tra build manifest, hậu kiểm thiếu chunk/dev URL/cross-origin/oversized asset, atomic install failure, SPA rewrite 200 HTML guard, offline fallback & Google Fonts fallback. |
| `src/utils/__tests__/errorRecovery.test.ts` | 7 unit tests Vitest kiểm tra `classifyRenderError`, cơ chế giới hạn reload loop trong `sessionStorage`, `sanitizeErrorForLog`, và render SSR fallback của `AppErrorBoundary` không lộ stack trace. |
| `docs/PHASE_A_AUD_01_REPORT.md` | Báo cáo tổng kết Phase A / AUD-01 (tài liệu này). |

### File chỉnh sửa (4 file)
| Đường dẫn | Thay đổi & phạm vi ảnh hưởng |
| :--- | :--- |
| `vite.config.ts` | Bổ sung plugin nội bộ `precacheManifestPlugin()` (`apply: 'build'`) tạo `dist/precache-manifest.json`, stamp `PRECACHE_VERSION` vào `dist/sw.js`, và hậu kiểm toàn bộ `dist/` trong `closeBundle`. Không thay đổi cấu hình dev server hay manualChunks hiện hữu. |
| `public/sw.js` | Nâng cấp từ precache tĩnh 8 file sang manifest-driven precache + chiến lược cache riêng theo nhóm tài nguyên + kiểm tra MIME + error handling đầy đủ mọi nhánh fetch. Giữ nguyên `skipWaiting`/`clients.claim` theo ranh giới AUD-02. |
| `src/main.tsx` | Bọc `<AppProvider><AppContent /></AppProvider>` bên trong `<AppErrorBoundary scope="app">`. Không thay đổi logic đăng ký SW hay khởi tạo app. |
| `src/App.tsx` | Bọc `<Suspense><LazyCram120Container ... /></Suspense>` bên trong `<AppErrorBoundary scope="cram" onRetry={...} onSafeReturn={...}>` để cô lập lỗi tải lazy chunk hoặc render của Cram-120 khỏi toàn bộ ứng dụng. |

---

## 12.5. Test Matrix

### 1. Kiểm chứng tự động (chạy sau vòng Self-Refinement cuối cùng)

| # | Lệnh thực thi | Exit Code | Kết quả thực tế |
| :--- | :--- | :---: | :--- |
| 1 | `bun install --frozen-lockfile` | `0` | `Checked 277 installs across 346 packages (no changes) [21.00ms]` — lockfile giữ nguyên 100%. |
| 2 | `bun run lint` | `0` | **0 errors, 8 warnings** (giữ nguyên số lượng warning baseline, không phát sinh warning mới). |
| 3 | `bunx tsc -b` | `0` | Biên dịch strict TypeScript sạch, 0 lỗi. |
| 4 | `bun run test:coverage` | `0` | **9/9 test files PASS, 108/108 tests PASS** (`4.03s`). Coverage `src/services/**/*.ts` giữ nguyên: **100% Statements (861/861), 96.67% Branches (291/301), 100% Functions (33/33), 100% Lines (861/861)**. |
| 5 | `bun run build` | `0` | `vite v6.4.6`, **`5.29s`**, `2279 modules`. Sinh `dist/precache-manifest.json` (`version: ead92700b771`, `cacheName: tdytools-gplx-precache-ead92700b771`, **14/14 required URLs**) và stamp `PRECACHE_VERSION = 'ead92700b771'` vào `dist/sw.js`; hậu kiểm `validatePrecacheManifest` PASS. |
| 6 | `python3 scripts/validate_dataset.py` | `0` | **10/10 invariants PASS** (600 câu hỏi, 60 câu điểm liệt, 0 sai lệch). |
| 7 | `python3 tests/test_golden_fixtures.py` | `0` | **6/6 golden fixtures PASS**. |

**Thông số bundle sau build (`ead92700b771`)**:
- `dist/assets/index-DWnj3Q_Q.js`: `265.88 kB` (gzip `46.72 kB`)
- `dist/assets/index-DqTjR2EH.css`: `99.38 kB` (gzip `14.57 kB`)
- `dist/assets/Cram120Container-CHT4-2e7.js`: `80.48 kB` (gzip `14.53 kB`)
- `dist/assets/confetti-C2jkTI5u.js`: `10.70 kB`
- `dist/assets/questions-data-CoM07QVl.js`: `475.30 kB`
- `dist/assets/vendor-CUO2hBsy.js`: `547.76 kB` (cảnh báo chunk > 500 kB tồn tại từ baseline, không thay đổi)
- Tổng 14/14 URL trong `dist/precache-manifest.json` (`required`): `/`, `/index.html`, `/manifest.webmanifest`, `/icon.svg`, `/favicon-32x32.png`, `/apple-touch-icon.png`, `/icon-192.png`, `/icon-512.png`, cùng toàn bộ 6 file trong `/assets/*`.

### 2. Real Offline Browser Verification (`vite preview` port 4173 + Playwright headless Chromium 1440×900)

| Kịch bản kiểm thử | Phương pháp | Kết quả | Bằng chứng / Ghi chú |
| :--- | :--- | :---: | :--- |
| Online warm-up & kiểm tra Cache Storage | Truy cập `http://127.0.0.1:4173/`, chờ SW active & controlling | **PASS** | `tdytools-gplx-precache-ead92700b771` chứa đủ **14/14** URL khớp `precache-manifest.json` (`missingFromCache: []`). |
| Tạo dữ liệu học tập + phiên thi dở + ảnh runtime | Mở Practice Chương 5 (tải `/images/q-301.png`), tạo đề thi thử lưu `activeSession` (`exam_1797822783154`). **Cố tình không mở Cram-120 lúc online**. | **PASS** | `/images/q-301.png` hiển thị thật (`naturalWidth: 687`) và được lưu vào `tdytools-gplx-runtime-v1`. |
| True Offline Full Reload Dashboard | `context.setOffline(true)` → `page.reload()` | **PASS** | `rendered: true`, vẫn hiển thị banner `"Đang thi dở"` (`hasActiveExamBanner: true`). |
| Mở các màn hình cốt lõi khi Offline | Điều hướng Practice, Exam Room (tiếp tục đề đang thi), Đề mẫu (`Fixed Exams`) | **PASS** | Tất cả render hoàn chỉnh, tương tác bình thường. |
| Mở **Cram-120 lần đầu hoàn toàn Offline** | Bấm `"Bắt đầu ôn 120 phút"` trên Dashboard + modal khi vẫn offline | **PASS** | `rendered: true`; ảnh `.playwright-cli/r2-offline-cram.png` hiển thị `"CẤP TỐC 120 PHÚT • Giai đoạn 1/7 • Chẩn đoán 60 câu điểm liệt"`. |
| SPA Deep-link Offline | Điều hướng trực tiếp `/practice/offline-spa-route` khi offline | **PASS** | `status: 200`, `rendered: true` (SW phục vụ `/index.html` từ precache). |
| Sạch lỗi Console & Runtime trong toàn luồng offline bình thường | Theo dõi `pageerror` và `console.error` trong toàn bộ kịch bản offline trên | **PASS** | **`pageErrors: []`**, **`consoleErrorsNormalOffline: []`** (0 lỗi). |
| Cache miss offline (`/assets/*` & `/images/*`) | `fetch('/assets/non-existent-chunk-999.js')`, `fetch('/images/q-575.png')`, `fetch('/images/q-301.png')` khi offline | **PASS** | Asset/ảnh chưa cache trả `503` (`text/plain; charset=utf-8`), không trả HTML 200, không crash; ảnh đã cache `/images/q-301.png` trả `200` (`image/png`). |
| Real `AppErrorBoundary` khi lỗi lazy chunk `Cram120Container` | Xóa `/assets/Cram120Container-CHT4-2e7.js` khỏi Cache Storage khi offline → mở Cram-120 | **PASS** | `boundaryVisible: true`, `hasVietnameseTitle: true`, `hasReloadRetryBtn: true`, `hasSafeReturnBtn: true`, `leaksStackTrace: false` (ảnh `.playwright-cli/r3-error-boundary.png`). |
| Lối thoát an toàn khi đang offline | Bấm `"Quay lại màn hình chính"` trên fallback của `AppErrorBoundary` khi vẫn offline | **PASS** | `safeReturnWorked: true`, quay về Dashboard mượt mà không cần mạng. |
| Phục hồi thực sự khi mạng trở lại | Kích hoạt lại lỗi chunk → `context.setOffline(false)` → bấm `"Tải lại để thử lại"` → mở lại Cram-120 | **PASS** | `recoveredAfterGuardedReload: true` (ảnh `.playwright-cli/r3-recovered-cram.png`). |
| Bảo toàn dữ liệu IndexedDB `GplxDatabase_v1` | So sánh trạng thái IndexedDB trước offline, sau offline reload, và sau phục hồi `AppErrorBoundary` | **PASS** | `GplxDatabase_v1` giữ nguyên schema `version: 30` (= Dexie `this.version(3)`), đủ 6 object stores (`activeSession`, `attempts`, `cramSessions`, `examHistory`, `progress`, `settings`), `activeSessionCount: 1`, `activeExamIds: ["exam_1797822783154"]` nguyên vẹn 100%. |

*Lưu ý về Dexie version*: Dexie nhân số version khai báo trong `this.version(3)` lên 10 khi tạo schema trên IndexedDB native API nên `IDBDatabase.version === 30` là hành vi chuẩn của Dexie, xác nhận schema `v3` không bị thay đổi hay reset.

### 3. Giới hạn kiểm thử đã ghi nhận trung thực
- **Thiết bị di động & Safari iOS**: Chưa chạy thực nghiệm trên Safari iOS hoặc Android Chrome vật lý (chỉ kiểm chứng trên headless Chromium desktop).
- **Unit test `AppErrorBoundary` dạng DOM tương tác**: Dự án không cài `@testing-library/react` hay `jsdom` (giữ strict scope không thêm dependency), nên unit test trong `errorRecovery.test.ts` kiểm tra fallback HTML bằng `react-dom/server` + logic `errorRecovery.ts`, còn hành vi crash/recovery thực tế trong DOM trình duyệt được kiểm chứng bằng Chromium thật ở mục 2.
- **Lỗi render runtime tổng quát (`scope="app"`) trong browser**: Kịch bản browser QA đã kích hoạt lỗi thật trên `scope="cram"` (xóa lazy chunk); luồng render error (`scope="app"`) được kiểm chứng qua `errorRecovery.test.ts` (phân loại lỗi + render fallback + in-place retry logic) chứ không inject lỗi nhân tạo vào bundle production.

---

## 12.6. Self-Audit Findings

Thực hiện **1 vòng Self-Audit & Self-Refinement** dựa trên kết quả chạy Chromium thực tế:

| # | Mức độ | Vấn đề phát hiện trong Self-Audit | Nguyên nhân gốc rễ | Khắc phục ở Self-Refinement Round 1 & tái kiểm chứng |
| :--- | :---: | :--- | :--- | :--- |
| 1 | **High** | Khi xóa chunk `Cram120Container` lúc offline để kích hoạt `AppErrorBoundary`, sau đó bật mạng online trở lại và bấm nút `"Thử lại"` (in-place remount `React.lazy`), component vẫn tiếp tục báo lỗi `Failed to fetch dynamically imported module`. | ES Module Map của trình duyệt Chromium cache kết quả thất bại cho URL dynamic `import()` trong suốt vòng đời Document hiện tại; remount React trong cùng trang không ép trình duyệt fetch lại module lỗi đó. | Cập nhật `src/components/AppErrorBoundary.tsx`: với lỗi `chunk-load`, hành động chính là `"Tải lại để thử lại"` dùng guarded reload (giới hạn max 2 lần/60s qua `sessionStorage` để tránh vòng lặp vô hạn) kèm `"Quay lại màn hình chính"`; chỉ giữ in-place remount (`MAX_IN_PLACE_RETRIES = 2`) cho lỗi `render` tạm thời. Cập nhật `errorRecovery.test.ts`. Tái kiểm chứng Chromium: `recoveredAfterGuardedReload: true`, `safeReturnWorked: true`. |
| 2 | **Medium** | Khi full reload ở chế độ offline, Console phát sinh 1 lỗi `Failed to load resource: the server responded with a status of 503` cho stylesheet `https://fonts.googleapis.com/...` nếu tài nguyên font chưa nằm trong `RUNTIME_CACHE_NAME`. | Nhánh offline cache-miss của `fonts.googleapis.com` trong `public/sw.js` trước đó trả `503`. | Cập nhật `public/sw.js` và `src/utils/swRuntime.ts`: trả về phản hồi CSS rỗng `200` (`text/css; charset=utf-8`, không lưu vào cache) khi offline miss `fonts.googleapis.com`. Tái kiểm chứng Chromium: `consoleErrorsNormalOffline: []` (0 lỗi console). |

---

## 12.7. Scope Integrity

Xác nhận tuân thủ 100% ranh giới phạm vi của AUD-01:
- **Không sửa dữ liệu câu hỏi**: `data/questions.json`, `data/chapters.json`, `data/manifest.json`, `data/questions.csv` và 318 ảnh trong `public/images/` giữ nguyên (xác minh qua `validate_dataset.py` 10/10 PASS và `test_golden_fixtures.py` 6/6 PASS).
- **Không sửa business logic**: Toàn bộ `src/services/*` (`examEngine.ts`, `learningEngine.ts`, `cramEngine.ts`, `attemptService.ts`) và UI nghiệp vụ giữ nguyên; 91/91 test hiện hữu tiếp tục PASS với 100% Stmts/Lines/Funcs coverage trên `src/services/`.
- **Không thay đổi IndexedDB**: `src/db/dexie.ts` không chỉnh sửa; giữ nguyên tên `GplxDatabase_v1`, schema version 3 (native IDB version 30), migration `1 → 3`; browser QA xác nhận phiên thi dở không mất.
- **Không đụng dependency / lockfile / CI / hosting config**: `package.json`, `bun.lock`, `eslint.config.js`, `vitest.config.ts`, `.github/workflows/ci.yml`, `vercel.json` không chỉnh sửa (`bun install --frozen-lockfile` xác nhận `no changes`).
- **Không lấn sang AUD-02 & AUD-03**: Không thêm SW update banner/prompt, không trì hoãn activate theo phiên thi, không sửa `Cache-Control` trong `vercel.json`, không sửa logic 18 đề mẫu hay copy độ phủ.
- **Lưu ý môi trường**: Workspace hiện tại không chứa thư mục `.git` nên không chạy được `git status` / `git diff`; phạm vi thay đổi được theo dõi và đối chiếu trực tiếp qua danh sách file và các lệnh kiểm tra. Không thực hiện `git commit` hay `git push`.

---

## 12.8. Remaining Risks

1. **Vòng đời cập nhật SW & tích tụ cache cũ (AUD-02)**: Do AUD-01 giữ nguyên `skipWaiting()` + `clients.claim()` và không xóa cache precache cũ quyết liệt trong `activate`, người dùng có thể bị chuyển SW đột ngột giữa phiên hoặc tích tụ nhiều bản `tdytools-gplx-precache-*` sau nhiều đợt deploy cho tới khi AUD-02 triển khai cơ chế cập nhật có kiểm soát và dọn cache cũ an toàn theo client.
2. **Cache-Control phía Hosting (AUD-02)**: `vercel.json` chưa thiết lập header `Cache-Control: no-cache` tường minh cho `/sw.js` và `/precache-manifest.json` hoặc `immutable` cho `/assets/*`.
3. **Dung lượng cache trên di động / Safari iOS**: Ảnh biển báo/sa hình (`/images/*`, 318 file ~36 MB) được cache theo nhu cầu vào `RUNTIME_CACHE_NAME` chưa có chính sách eviction/giới hạn số mục; nếu người dùng duyệt toàn bộ 318 ảnh trên thiết bị có hạn mức lưu trữ chặt (Safari iOS), trình duyệt có thể tự đẩy cache cũ.
4. **9 Dev-Only Security Advisories**: Được ghi nhận đầy đủ tại `docs/DEPENDENCY_INVENTORY.md` (chủ yếu ở chuỗi `vitest@3.2.7` / `tinypool@1.1.1` / `glob` / `minimatch`), không ảnh hưởng runtime bundle production nhưng nên có batch bảo trì dependency riêng.
5. **Chưa kiểm thử trên thiết bị thật**: Cần kiểm tra bổ sung trên Safari iOS (PWA standalone) và Android Chrome sau khi deploy bản preview.

---

## 12.9. Next Task

Đề xuất batch tiếp theo: **Phase A / AUD-02 — Controlled Service Worker Update & Exam Session Continuity** (tách hoàn toàn khỏi AUD-03):
- Bỏ `skipWaiting()` tự động mù quáng, triển khai luồng cập nhật SW có kiểm soát (`waiting` worker + thông báo cập nhật nhẹ cho người dùng khi rảnh, tuyệt đối không làm gián đoạn hoặc reload giữa phiên thi thử / Cram-120 đang chạy).
- Dọn dẹp các cache `tdytools-gplx-precache-*` cũ một cách an toàn khi không còn client nào sử dụng.
- Bổ sung `Cache-Control` phù hợp trong `vercel.json` cho `/sw.js`, `/precache-manifest.json`, `/index.html`, và `/assets/*` (immutable).

---

## 13. Final Self-Check

1. **Pre-flight Dependency & Environment Inventory đã thực hiện READ-ONLY và lưu lại chưa?**
   - **Có**. Đã kiểm kê toàn bộ runtime & dev dependencies, đối chiếu `package.json`, `bun.lock`, `node_modules/`, npm registry, CI workflow và `bun audit`, lưu tại `docs/DEPENDENCY_INVENTORY.md` mà không cài/nâng cấp/sửa bất kỳ file cấu hình nào.
2. **Mọi asset cần cho offline (entry JS/CSS, vendor, dataset 600 câu, lazy chunk `Cram120Container`, confetti, app shell) đã nằm trong precache manifest tự động mà không hardcode hash chưa?**
   - **Có**. `precacheManifestPlugin()` trong `vite.config.ts` tự quét output bundle `dist/` và sinh `dist/precache-manifest.json` với 14/14 URL (bao gồm cả 6 hashed asset trong `dist/assets/`), đồng thời hậu kiểm bằng `validatePrecacheManifest()` làm fail build nếu thiếu bất kỳ thành phần bắt buộc nào.
3. **`dist/sw.js` có tự đổi nội dung khi manifest đổi để trình duyệt phát hiện bản SW mới không?**
   - **Có**. Build plugin thay thế `'__PRECACHE_VERSION__'` bằng SHA-256 12 ký tự (`ead92700b771`) trực tiếp vào `dist/sw.js`.
4. **SW có xử lý nguyên tử khi `install` thất bại và chống bẫy SPA rewrite trả HTML 200 cho file JS/CSS không?**
   - **Có**. `public/sw.js` kiểm tra `status === 200`, non-opaque, và `isExpectedContentType`; nếu bất kỳ asset `required` nào lỗi khi `install`, cache đích bị xóa (`caches.delete(PRECACHE_NAME)`) và `install` throw lỗi rõ ràng.
5. **Ứng dụng có mở được Dashboard, Practice, Exam Room, Đề mẫu, SPA deep-link và Cram-120 lần đầu hoàn toàn offline sau warm-up online không?**
   - **Có**. Đã xác minh thực tế trên production preview (`vite preview` + Chromium headless) ở trạng thái `setOffline(true)` với 0 `pageErrors` và 0 `consoleErrorsNormalOffline`, bao gồm mở Cram-120 lần đầu tiên khi chưa từng mở lúc online.
6. **Cache miss offline cho `/assets/*` và `/images/*` có trả lỗi sạch không gây crash hay unhandled rejection không?**
   - **Có**. Browser QA xác nhận `/assets/non-existent-chunk-999.js` và `/images/q-575.png` (chưa cache) trả `503` (`text/plain; charset=utf-8`), không trả HTML 200 và không gây crash; `/images/q-301.png` đã cache trả `200` (`image/png`).
7. **Có `AppErrorBoundary` bọc cấp toàn app (`src/main.tsx`) và cục bộ cho `Cram120Container` (`src/App.tsx`) với UI tiếng Việt tự chứa, không lộ stack trace không?**
   - **Có**. Đã kiểm chứng cả qua unit test SSR (`errorRecovery.test.ts`) và real Chromium browser test (`.playwright-cli/r3-error-boundary.png`, `leaksStackTrace: false`).
8. **Cơ chế phục hồi trên `AppErrorBoundary` có thực sự hoạt động và chống vòng lặp reload vô hạn không?**
   - **Có**. Lỗi `chunk-load` dùng guarded reload giới hạn max 2 lần / 60 giây (`tdy_eb_reload_guard_v1` trong `sessionStorage`) và đã phục hồi thật trên Chromium (`recoveredAfterGuardedReload: true`) kèm nút `"Quay lại màn hình chính"` hoạt động cả khi đang offline (`safeReturnWorked: true`); lỗi `render` dùng in-place retry tối đa 2 lần.
9. **Dữ liệu IndexedDB `GplxDatabase_v1` và phiên thi đang làm có được bảo toàn tuyệt đối qua offline reload và lỗi `AppErrorBoundary` không?**
   - **Có**. Browser QA xác nhận `GplxDatabase_v1` giữ nguyên schema `v3` (native IDB `version: 30`), đủ 6 object stores và giữ nguyên `activeSession` (`exam_1797822783154`) trước/sau offline reload và sau phục hồi lỗi.
10. **Toàn bộ unit tests, coverage, lint, TypeScript, build và dataset validation có PASS 100% không?**
    - **Có**. 7/7 lệnh kiểm tra đều `EXIT=0`: `bun install --frozen-lockfile`, `bun run lint` (0 errors, 8 warnings), `bunx tsc -b`, `bun run test:coverage` (9/9 files, 108/108 PASS; `src/services/` 100% Stmts/Lines/Funcs, 96.67% Branches), `bun run build` (`5.29s`), `validate_dataset.py` (10/10), `test_golden_fixtures.py` (6/6).
11. **Ranh giới phạm vi AUD-01 (không sửa 600 câu, không sửa `package.json`/`bun.lock`/`vercel.json`, không triển khai AUD-02/AUD-03, không commit/push) có được giữ nguyên không?**
    - **Có**. Đã giữ nguyên nghiêm ngặt toàn bộ các ranh giới trên.
12. **Những giới hạn nào chưa được kiểm chứng thực tế và cần minh bạch?**
    - Chưa kiểm thử vật lý trên Safari iOS / Android Chrome; workspace không có `.git` nên không chạy được `git diff`; unit test `AppErrorBoundary` chạy qua `react-dom/server` do không cài `jsdom`/`@testing-library/react` (được bù bằng real Chromium QA cho luồng lazy chunk failure & recovery).
