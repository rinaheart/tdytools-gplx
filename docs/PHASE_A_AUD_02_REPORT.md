# PHASE A / AUD-02 REPORT — Controlled Service Worker Update & Exam Session Continuity

- **Repository**: `rinaheart/tdytools-gplx`
- **Branch**: `main`
- **Scope**: `AUD-02` — Cơ chế cập nhật Service Worker có kiểm soát, bảo toàn phiên thi đa tab (Exam Session Continuity), dọn dẹp cache phiên bản cũ an toàn, và cấu hình HTTP `Cache-Control` + bảo vệ SPA rewrite trong `vercel.json`.
- **Kết luận cuối cùng**: **PASS**

---

## 1. Baseline trước khi sửa

Trước khi triển khai `AUD-02` (ngay sau khi hoàn tất `AUD-01`):
- `public/sw.js` vẫn gọi `self.skipWaiting()` trực tiếp bên trong sự kiện `install` và xóa toàn bộ các cache `tdytools-gplx-precache-*` khác `PRECACHE_NAME` ngay trong sự kiện `activate`.
- Chưa có cơ chế đăng ký SW với `{ updateViaCache: 'none' }`, chưa lắng nghe `updatefound` / `registration.waiting`, và chưa có UI banner thông báo cập nhật cho người dùng.
- Chưa có cơ chế phối hợp đa tab (Web Locks, `BroadcastChannel`, `localStorage` registry) hoặc kiểm tra trạng thái phiên thi đang mở trong IndexedDB trước khi kích hoạt SW mới.
- Điều hướng `navigate` trong `public/sw.js` dùng Network-First và có thể nhận `index.html` của Build B đang `waiting` khi tab đang thi bấm F5 (gây rủi ro Split-Brain giữa `index.html` Build B và SW/assets Build A).
- `vercel.json` chỉ có rewrite toàn cục `/(.*) -> /index.html` (nguy cơ trả HTML 200 khi asset tĩnh thiếu) và 3 security headers cơ bản (`X-Content-Type-Options`, `X-Frame-Options`, `X-XSS-Protection`), chưa có chính sách `Cache-Control` phân tầng cho `/sw.js`, `/precache-manifest.json`, `/index.html`, `/manifest.webmanifest`, `/assets/*`, `/images/*`.
- Baseline kiểm chứng trước sửa: Vitest `9/9` file (`108/108` tests), ESLint `0 errors, 8 warnings`, Dataset QA `10/10 invariants`, Golden Fixtures `6/6`, IndexedDB `GplxDatabase_v1` schema Dexie v3 (native IndexedDB version `30`).

---

## 2. Phân tích Lifecycle cũ và mới

| Khía cạnh | Lifecycle cũ (sau AUD-01) | Lifecycle mới (sau AUD-02) |
|---|---|---|
| Đăng ký SW | Đăng ký inline trong `index.html`, không có `updateViaCache: 'none'` | `swUpdateController.start()` tại `src/main.tsx` gọi `navigator.serviceWorker.register('/sw.js', { updateViaCache: 'none' })` |
| Sự kiện `install` | Precache manifest rồi gọi ngay `self.skipWaiting()` | Chỉ `precacheFromManifest()`; **bỏ hoàn toàn `self.skipWaiting()`** trong `install` để SW mới dừng ở `waiting` |
| Kích hoạt bản mới | Tự động chiếm quyền ngay kể cả khi người dùng đang thi | Chỉ gọi `self.skipWaiting()` khi nhận message hợp lệ `TDY_SW_SKIP_WAITING` khớp `origin` và `targetVersion === PRECACHE_VERSION` |
| Sự kiện `activate` | Gọi `clients.claim()` và xóa ngay mọi precache cũ | Chỉ gọi `self.clients.claim()`; **không xóa precache cũ ngay trong `activate`** để tab build cũ đang reload không bị mất chunk |
| Điều hướng `navigate` | Network-First (dễ dính HTML của Build B đang `waiting` khi F5 giữa bài thi) | **Precache-First khóa chặt theo `PRECACHE_NAME`** của SW đang active → loại bỏ Split-Brain |
| Reload khi `controllerchange` | Không quản lý | `evaluateControllerChangeReload()` + `sessionStorage` guard (`tdy_sw_ctrl_reload_v1`): bỏ qua lần cài đầu, bỏ qua nếu tab đang thi, chỉ reload **đúng 1 lần** trong cửa sổ 30s |
| Dọn cache cũ | Xóa ngay lúc `activate` | Chỉ xóa theo lệnh `TDY_SW_CLEANUP_CACHES` sau khi mọi tab đều đã chuyển sang build mới và không còn phiên thi chặn |
| HTTP Cache-Control | Mặc định của platform | Phân tầng tường minh trong `vercel.json` + chặn SPA rewrite đối với `/sw.js`, `/precache-manifest.json`, `/manifest.webmanifest`, `/assets/*`, `/images/*` |

---

## 3. Sơ đồ luồng Update (Controlled SW Update Flow)

```text
[Server deploy Build B]
         │
         ▼
[Browser check /sw.js (updateViaCache: 'none', Cache-Control: no-cache, no-store)]
         │
         ▼
[SW Build B: install]
  ├─ Fetch /precache-manifest.json (no-store) & verify version === PRECACHE_VERSION
  ├─ Fetch & put toàn bộ required assets vào tdytools-gplx-precache-<VER_B>
  │    └─ Lỗi bất kỳ required asset -> xóa precache-<VER_B>, reject install (Build A vẫn active)
  └─ Hoàn tất install -> DỪNG Ở TRẠNG THÁI `waiting` (KHÔNG gọi skipWaiting)
         │
         ▼
[Client SwUpdateController (mọi tab)]
  ├─ Phát hiện reg.waiting -> hỏi TDY_SW_GET_VERSION -> nhận waitingVersion = VER_B
  ├─ Probe an toàn đa tab:
  │    1. BroadcastChannel PING/PONG (350ms)
  │    2. Hợp nhất localStorage registry (tdy_sw_tabs_v1)
  │    3. Đối chiếu Web Locks API (tdy-gplx-tab-<tabId>) loại tab chết tức thời
  │    4. Đọc read-only IndexedDB GplxDatabase_v1 (activeSession + cramSessions + examHistory)
  │
  ├─ [KHÔNG AN TOÀN: self-in-exam / other-tab-in-exam / db-active-exam / uncertain]
  │    └─ SwUpdateBanner hiện trạng thái tạm hoãn (ẩn nút "Cập nhật ngay"), không gián đoạn bài thi
  │       Tab đang thi bấm F5 -> SW Build A phục vụ /index.html từ precache-<VER_A> (0 Split-Brain)
  │
  └─ [AN TOÀN: safeToActivate === true]
       └─ SwUpdateBanner bật nút "Cập nhật ngay"
            │ (Người dùng bấm)
            ▼
       [Acquire exclusive lock: Web Locks `tdy-gplx-sw-activate` (fallback localStorage lease 15s)]
            │
            ├─ Re-verify đa tab + IndexedDB ngay trước lúc kích hoạt
            ├─ Broadcast `ACTIVATION_STARTING` tới các tab khác
            └─ Gửi `TDY_SW_SKIP_WAITING { targetVersion: VER_B }` tới SW waiting
                 │
                 ▼
       [SW Build B validate origin + targetVersion -> self.skipWaiting() -> activate -> clients.claim()]
                 │
                 ▼
       [Mọi tab nhận `controllerchange`]
            └─ evaluateControllerChangeReload() -> mỗi tab reload ĐÚNG 1 LẦN lên Build B
                 │
                 ▼
       [Sau khi các tab chạy ổn định trên Build B (không còn reg.waiting)]
            └─ scheduleSafeCleanup() -> probe đa tab -> gửi `TDY_SW_CLEANUP_CACHES`
                 └─ SW Build B đối chiếu `clients.matchAll()` + `activeClientVersions`
                    -> CHỈ xóa `tdytools-gplx-precache-<VER_A>`
                    -> GIỮ NGUYÊN `precache-<VER_B>`, `tdytools-gplx-runtime-v1`, và mọi foreign cache
```

---

## 4. Cơ chế đồng bộ nhiều tab và bảo vệ phiên thi

1. **Định danh & giữ sống theo tab (Multi-layer Presence)**:
   - Mỗi tab tạo `tabId` duy nhất khi khởi động, giữ exclusive **Web Lock** `tdy-gplx-tab-<tabId>` trong suốt vòng đời (trình duyệt tự giải phóng ngay lập tức khi tab đóng đột ngột hoặc crash).
   - Ghi nhận trạng thái (`tabId`, `buildVersion`, `activeExamId`, `inExamView`, `status`, `lastHeartbeatMs`, `updatedAtMs`) vào `localStorage` (`tdy_sw_tabs_v1`) theo chu kỳ heartbeat `5s` (TTL stale `90s` cho môi trường không có Web Locks).
   - **BroadcastChannel Ping/Pong** (`tdy-gplx-sw-sync-v1`, timeout `350ms`): xác nhận tức thời các tab nền bị trình duyệt throttle timer để không bao giờ đánh nhầm tab đang thi thành stale.
2. **Kiểm tra IndexedDB Read-Only (`inspectExamContinuityFromDb`)**:
   - Truy vấn trực tiếp `GplxDatabase_v1` (giữ nguyên schema Dexie v3 / native version `30`, không ghi/đổi bảng) trên 3 store `activeSession`, `cramSessions`, và `examHistory`.
   - Phân loại phiên thi qua `classifyActiveExamSession()` và `classifyCramExamContinuity()` thành `in-progress | submitted | expired | invalid` (có grace period `60s` để bài thi bỏ quên đã hết giờ không khóa cập nhật vĩnh viễn).
   - Nhờ kiểm tra IndexedDB độc lập với state UI, ngay cả khi người dùng thoát khỏi `ExamView` về Trang chủ mà chưa nộp bài, `db-active-exam` vẫn chặn kích hoạt SW mới cho đến khi bài thi được nộp hoặc hủy.
3. **Scoping trạng thái thi tại UI (`src/App.tsx`)**:
   - `localActiveExamId` chỉ gắn khi tab thực sự ở `currentView === 'exam'` hoặc đang ở giai đoạn `exam-1`/`exam-2` của Cram-120, tránh hiện tượng tab dashboard giữ stale React state từ IndexedDB lúc mount và tự khóa nhầm sau khi tab khác đã nộp bài.
4. **Chống race-condition khi kích hoạt đồng thời**:
   - Dùng `navigator.locks.request('tdy-gplx-sw-activate', { mode: 'exclusive', ifAvailable: true })` (kèm fallback lease trên `localStorage` `tdy_sw_activate_lock_v1` có TTL `15s`) bảo đảm chỉ một tab duy nhất điều phối `TDY_SW_SKIP_WAITING`.
5. **Chống vòng lặp reload (`evaluateControllerChangeReload`)**:
   - Bỏ qua khi `hadControllerAtStartup === false` (lần đầu cài SW), khi tab đang làm bài thi, khi trang đã reload trong phiên, hoặc khi cùng chuyển đổi `fromVersion -> toVersion` lặp lại trong cửa sổ `30s` (`sessionStorage` key `tdy_sw_ctrl_reload_v1`).

---

## 5. Chiến lược Cache Retention & Safe Cleanup

Hàm `planSafeCacheCleanup()` (trong `src/utils/swUpdateProtocol.ts`) và `runSafeCacheCleanup()` (trong `public/sw.js` & `src/utils/swRuntime.ts`) áp dụng các điều kiện cứng **fail-safe**:
1. **Không xóa ngay trong `activate`**: Khi SW Build B vừa `activate`, `tdytools-gplx-precache-<VER_A>` vẫn còn nguyên cho đến khi các tab hoàn tất chuyển đổi.
2. **Ngưỡng từ chối xóa an toàn**: Nếu bất kỳ điều kiện nào sau đây xảy ra, SW **giữ nguyên toàn bộ cache** và trả về `skippedReason`:
   - `INVALID_CURRENT_VERSION`: `PRECACHE_VERSION` chưa được stamp hoặc không hợp lệ.
   - `ACTIVE_EXAM_IN_PROGRESS`: còn bài thi đang diễn ra ở bất kỳ tab nào hoặc trong IndexedDB.
   - `CLIENTS_NOT_FULLY_VERIFIED`: còn tab ở trạng thái `unknown` hoặc storage không khả dụng.
   - `UNREPORTED_LIVE_WINDOW_CLIENT`: số `reportedClientCount` nhỏ hơn `self.clients.matchAll({ type: 'window', includeUncontrolled: true }).length` (tồn tại tab thật chưa kịp báo danh).
3. **Danh sách bảo vệ tuyệt đối**:
   - Luôn giữ `tdytools-gplx-precache-<PRECACHE_VERSION>` (build hiện tại).
   - Luôn giữ mọi `tdytools-gplx-precache-<ver>` có mặt trong `activeClientVersions` của các tab đang sống.
   - **Không bao giờ chạm** `tdytools-gplx-runtime-v1` (ảnh câu hỏi 318 PNG + font runtime) hay bất kỳ cache nào không bắt đầu bằng prefix `tdytools-gplx-precache-` (foreign caches).
4. **Cơ chế retry giới hạn cho tab reload lệch nhịp**:
   - Khi `triggerSafeCleanup()` gặp `skippedReason` hoặc còn hỗn hợp build (`hasMixedClientVersion`), controller tự lên lịch retry tối đa **3 lần** cách nhau `2.5s` và dừng lại khi dọn sạch.

---

## 6. Bảng `Cache-Control` & Quy tắc SPA Rewrite trong `vercel.json`

### 6.1. Bảo vệ SPA Rewrite
```json
{
  "source": "/((?!sw\\.js$|precache-manifest\\.json$|manifest\\.webmanifest$|assets/|images/).*)",
  "destination": "/index.html"
}
```
- Các đường dẫn thực sự thuộc SPA route được rewrite về `/index.html`.
- Các yêu cầu thiếu file trong `/assets/*`, `/images/*`, `/sw.js`, `/precache-manifest.json`, `/manifest.webmanifest` **không bị rewrite sang HTML 200**, trả đúng HTTP `404`, ngăn nhiễm HTML vào cache JS/CSS/ảnh.

### 6.2. Bảng HTTP Headers & `Cache-Control`

| Route (`source`) | `Cache-Control` | Mục đích |
|---|---|---|
| `/(.*)` | `no-cache, must-revalidate` *(kèm giữ nguyên 3 security headers: `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `X-XSS-Protection: 1; mode=block`)* | Mặc định an toàn cho mọi route SPA và giữ nguyên baseline bảo mật |
| `/index.html` | `no-cache, must-revalidate` | Luôn revalidate HTML entry point khi online |
| `/sw.js` | `no-cache, no-store, must-revalidate` | Trình duyệt luôn kiểm tra bản SW mới nhất, không bị kẹt CDN/HTTP cache |
| `/precache-manifest.json` | `no-cache, no-store, must-revalidate` | Bảo đảm manifest luôn khớp phiên bản SW mới nhất |
| `/manifest.webmanifest` | `public, max-age=0, must-revalidate` | Cập nhật metadata PWA kịp thời |
| `/(icon\.svg\|favicon-32x32\.png\|apple-touch-icon\.png\|icon-192\.png\|icon-512\.png)` | `public, max-age=86400, must-revalidate` | Cache 24h cho icon tĩnh không có hash |
| `/assets/(.*)` | `public, max-age=31536000, immutable` | Cache 1 năm bất biến cho bundle JS/CSS đã có content hash của Vite |
| `/images/(.*)` | `public, max-age=31536000, immutable` | Cache dài hạn cho 318 ảnh câu hỏi tĩnh |

---

## 7. Danh sách file thay đổi

### File mới (5 file)
- `src/utils/swUpdateProtocol.ts`: Logic thuần cho protocol message validation, exam continuity classification, multi-tab update safety, safe cache cleanup planning, activation lease fallback, và controllerchange reload guard.
- `src/utils/swUpdateController.ts`: Bộ điều phối vòng đời SW phía client (đăng ký `updateViaCache: 'none'`, Web Locks, BroadcastChannel Ping/Pong, `localStorage` registry, đọc IndexedDB read-only, activation lock, safe cleanup retry).
- `src/components/SwUpdateBanner.tsx`: Banner thông báo cập nhật tối giản, mobile-first (`role="status"`), chỉ xuất hiện khi có `registration.waiting`; hiển thị trạng thái tạm hoãn khi có bài thi hoặc nút `Cập nhật ngay` khi an toàn.
- `src/utils/__tests__/swUpdate.test.ts`: 14 unit/contract tests bảo vệ protocol, multi-tab safety, cache cleanup, reload guard, Navigation Precache-First chống Split-Brain, và bất biến placeholder `__PRECACHE_VERSION__` duy nhất trong `public/sw.js`.
- `src/utils/__tests__/swUpdate.idb.test.ts`: 2 integration tests trên `fake-indexeddb` cho `inspectExamContinuityFromDb()` (active/submitted/expired/cram-exam) mà không sửa đổi dữ liệu hay schema Dexie v3.

### File chỉnh sửa (7 file)
- `public/sw.js`: Bỏ `self.skipWaiting()` trong `install`; bỏ xóa cache ngay trong `activate`; bổ sung handler `message` (`TDY_SW_GET_VERSION`, `TDY_SW_SKIP_WAITING`, `TDY_SW_CLEANUP_CACHES`); đổi `navigate` sang Precache-First theo `PRECACHE_NAME`; tách `UNSTAMPED_PLACEHOLDER = '__PRECACHE_' + 'VERSION__'` để bước stamp build không ghi đè nhánh kiểm tra runtime.
- `src/utils/swRuntime.ts`: Đồng bộ mô phỏng runtime SW trong Vitest với `public/sw.js` (controlled activation, message protocol, Precache-First navigate, safe cleanup).
- `vite.config.ts`: Inject `<meta name="tdy-build-version" content="<version>">` vào `dist/index.html` đồng bộ với `dist/precache-manifest.json` và `dist/sw.js`.
- `index.html`: Thêm `<meta name="tdy-build-version" content="__PRECACHE_VERSION__">`; gỡ đoạn inline `serviceWorker.register('/sw.js')` cũ để nhường toàn quyền điều phối cho `swUpdateController`.
- `src/main.tsx`: Khởi chạy `swUpdateController.start()` khi ứng dụng boot.
- `src/App.tsx`: Gắn `<SwUpdateBanner />` và đồng bộ `setLocalExamState()` chính xác theo view thi thực tế (`currentView === 'exam'` hoặc Cram exam stage).
- `vercel.json`: Bổ sung `Cache-Control` phân tầng và loại trừ asset/SW/manifest khỏi SPA rewrite.

*Không thay đổi: `data/*`, `src/services/*`, `src/context/AppContext.tsx`, `src/db/dexie.ts`, `package.json`, `bun.lock`, `vitest.config.ts`, `eslint.config.js`, `.github/workflows/ci.yml`.*

---

## 8. Kết quả kiểm thử (7 Quality Gates & Multi-Tab Production Browser QA)

### 8.1. 7 Quality Gates (xác minh lại sau bản sửa cuối)

| Gate | Lệnh kiểm chứng | Kết quả |
|---|---|---|
| 1. Lockfile integrity | `bun install --frozen-lockfile` | **PASS** (`no changes`, 277 installs / 346 packages) |
| 2. TypeScript strict build | `bunx tsc -b` | **PASS** (`0 errors`) |
| 3. ESLint | `bun run lint` | **PASS** (`0 errors, 8 warnings` — giữ nguyên baseline) |
| 4. Unit/Integration + Coverage | `bun run test:coverage` | **PASS** (**11/11 test files, 124/124 tests**; `src/services/`: **100% Stmts/Funcs/Lines, 96.68% Branches `292/302`**) |
| 5. Production build | `bun run build` | **PASS** (`5.86s`, `dist/precache-manifest.json` stamped version `a19957ef1e83`) |
| 6. Dataset invariants | `python3 scripts/validate_dataset.py` | **PASS** (`10/10 invariants`, 600 câu, 60 điểm liệt, 318 ảnh) |
| 7. Golden fixtures | `python3 tests/test_golden_fixtures.py` | **PASS** (`6/6 golden fixtures`) |

### 8.2. Multi-Tab Production Browser QA (Headless Chromium trên bản `dist/` thật)

Toàn bộ **12/12 kịch bản đạt `allPassed: true`**, `pageErrors: []`:

| Bước | Kịch bản kiểm chứng | Bằng chứng thực tế | Trạng thái |
|---|---|---|---|
| 1 | Boot Build A (`a19957ef1e83`), kích hoạt SW, nạp ảnh runtime & foreign cache | `meta: "a19957ef1e83"`, `hasController: true`, `waiting: false`, đủ 3 cache (`precache-a19957ef1e83`, `runtime-v1`, `foreign-third-party-cache-v1`) | **PASS** |
| 2–4 | Tab A vào thi thử 30 câu; deploy Build B (`b2b2b2b2b2b2`); Tab B phát hiện `waiting` nhưng bị chặn kích hoạt | `hasWaiting: true`, `tabAReloadDuringExam: 0`, Tab B hiện banner tạm hoãn (ẩn nút `Cập nhật ngay`), cả 2 tab vẫn ở `a19957ef1e83` | **PASS** |
| 5 | Tab A bấm F5 giữa bài thi khi Build B đang `waiting` | `tabAVerAfterReload: "a19957ef1e83"`, `cacheAContainsVerB: false`, `stillHasWaiting: true` (**0 Split-Brain**) | **PASS** |
| 5b | Tab A đang ở Trang chủ (thoát `ExamView`), bài thi chưa nộp vẫn còn trong IndexedDB | Tab B tiếp tục hiện banner tạm hoãn theo `db-active-exam` (ẩn nút `Cập nhật ngay`) | **PASS** |
| 6–7 | Tab A tiếp tục & nộp bài → Tab B bật nút `Cập nhật ngay` → bấm cập nhật → kiểm tra reload & dọn cache tự động | `tabAReloadCount: 1`, `tabBReloadCount: 1`, cả 2 tab lên `b2b2b2b2b2b2`, `waitingAfter: false`, `oldCacheCleaned: true` (sau ~`5.97s`), giữ nguyên `precache-b2b2b2b2b2b2`, `runtime-v1`, `foreign-third-party-cache-v1`, `liveRegistryCount: 2`, `heldLockCount: 2` | **PASS** |
| 8 | Mở Tab C rồi đóng đột ngột (mô phỏng crash) | Web Locks giảm tức thời `3 → 2`, `tdy_sw_tabs_v1` giảm `3 → 2` | **PASS** |
| 9 | Ngắt mạng (`setOffline(true)`) trên Build B và tải lại trang | Ứng dụng boot hoàn chỉnh ngoại tuyến với `offlineVersion: "b2b2b2b2b2b2"` | **PASS** |
| 10 | Deploy Broken Build C (`c3c3c3c3c3c3`) thiếu required asset `/assets/missing-required-c.js` | `waitingAfterBrokenC: false`, `precacheCExists: false`, `precacheBIntact: true`, active SW giữ nguyên `b2b2b2b2b2b2` | **PASS** |
| 11 | Gửi message sai version, unknown action, và cleanup payload hỏng tới SW | Từ chối sạch với `ok: false` (`VERSION_MISMATCH`, `UNKNOWN_MESSAGE`, `INVALID_ACTIVE_VERSIONS`) | **PASS** |
| 12 | Kiểm tra toàn vẹn IndexedDB & HTTP headers / SPA rewrite protection | `GplxDatabase_v1` native version `30` (Dexie v3), đủ 6 stores, `examHistoryCount: 1`, `activeSessionCount: 0`; đủ 6 header `Cache-Control` + 3 security headers; `/assets/nonexistent-404.js` trả `404` | **PASS** |

- **Kiểm tra trực quan (Visual QA)**: Đã đối chiếu trực tiếp ảnh chụp `SwUpdateBanner` trên Desktop (`1440×900` ở trạng thái blocked & ready) và Mobile (`390×844` ở trạng thái ready) — hiển thị rõ ràng, độ tương phản cao, không che nút điều hướng đáy.

---

## 9. Các giới hạn chưa kiểm chứng

1. **Thiết bị thật Safari iOS (WebKit) & Android Chrome**: Chưa kiểm chứng hành vi thực tế của iOS Safari BFCache / giới hạn `BroadcastChannel` trên iOS cũ hoặc WebView (dù đã có cơ chế fallback `localStorage` heartbeat + `storage` event + activation lease).
2. **Hạ tầng Vercel Edge thật**: Các rule `rewrites` và `headers` trong `vercel.json` đã được xác minh qua production server mô phỏng bám sát cấu trúc `vercel.json`, nhưng chưa được deploy và probe trực tiếp qua `curl -I` trên domain Vercel production.
3. **Git history / GitHub Actions runner thật**: Workspace container không có `.git` và không kết nối GitHub Actions runner thật; toàn bộ các bước kiểm tra tương đương CI đã được chạy cục bộ và đạt 100%.

---

## 10. Self-Audit Findings và cách xử lý

Trong quá trình chạy Multi-Tab Production Browser QA, vòng tự kiểm toán đã phát hiện và khắc phục dứt điểm **5 lỗi thực tế** (kèm bổ sung test chống hồi quy):

1. **[Critical — Đã fix & verify] Stamp `.replaceAll('__PRECACHE_VERSION__', ...)` ghi đè cả logic kiểm tra runtime trong `dist/sw.js`**:
   - *Nguyên nhân*: `vite.config.ts` thay mọi chuỗi `'__PRECACHE_VERSION__'` trong `dist/sw.js`, làm các điều kiện `PRECACHE_VERSION !== '__PRECACHE_VERSION__'` trở thành `false` sau build, khiến `validateSkipWaitingPayload` bỏ qua lỗi `VERSION_MISMATCH` và `runSafeCacheCleanup` luôn thoát sớm với `INVALID_CURRENT_VERSION`.
   - *Cách xử lý*: Tách `const UNSTAMPED_PLACEHOLDER = '__PRECACHE_' + 'VERSION__'` trong `public/sw.js` + thêm unit test ép `public/sw.js` chỉ chứa đúng 1 lần xuất hiện chuỗi `__PRECACHE_VERSION__`. Đã xác minh ở Bước 6–7 và Bước 11.
2. **[High — Đã fix & verify] Navigation Split-Brain khi tab đang thi F5 lúc Build B đang `waiting`**:
   - *Nguyên nhân*: Chiến lược Network-First cho `navigate` tải `index.html` của Build B từ mạng trong khi SW Build A vẫn đang kiểm soát tab.
   - *Cách xử lý*: Chuyển `navigate` trong `public/sw.js` & `src/utils/swRuntime.ts` sang **Precache-First khóa chặt theo `PRECACHE_NAME`**, kèm unit test và xác minh tại Bước 5 (`tabAVerAfterReload === VER_A`, `cacheAContainsVerB === false`).
3. **[High — Đã fix & verify] Cross-tab stale React state ở `src/App.tsx` khóa nhầm banner cập nhật**:
   - *Nguyên nhân*: Tab B trên Dashboard nạp `activeSession` lúc mount từ IndexedDB và gán `localActiveExamId` mãi mãi (`self-in-exam`), không tự mở khóa sau khi Tab A nộp bài.
   - *Cách xử lý*: Chỉ gắn `localActiveExamId` khi tab thực sự ở `currentView === 'exam'` hoặc Cram exam stage; phiên thi dở khi rời màn hình luôn được bảo vệ bởi truy vấn IndexedDB trực tiếp (`db-active-exam`, xác minh tại Bước 5b).
4. **[Medium — Đã fix & verify] Race-condition ghi đè `localStorage` registry trong `probeLiveTabs()` và cleanup chỉ chạy 1 lần**:
   - *Nguyên nhân*: Ghi đè `localStorage` sau `350ms` chờ `PING` có thể làm rơi tab vừa mở; cleanup chạy một lần duy nhất ở `2000ms` dễ bị bỏ lỡ nếu 2 tab reload lệch nhịp.
   - *Cách xử lý*: Đọc lại và hợp nhất `latestStorageRegistry` trước bước đối chiếu Web Locks, phát `PRESENCE_CHANGED` ngay trong `start()`, và thêm cơ chế retry giới hạn tối đa 3 lần (`2.5s`/lần) khi gặp `skippedReason` hoặc `hasMixedClientVersion`.
5. **[Low — Đã fix & verify] Khoảng cách `SwUpdateBanner` trên Mobile (`390×844`) hơi sát thanh điều hướng đáy**:
   - *Cách xử lý*: Tinh chỉnh `bottom-[4.5rem] px-3.5 py-2.5 sm:px-4 sm:py-3` trong `src/components/SwUpdateBanner.tsx` và xác minh lại qua ảnh chụp mobile.

---

## 11. Hạng mục còn mở & Đánh giá sẵn sàng Release MVP

### Còn mở cho các đợt tiếp theo
- **Phase A / `AUD-03` (P0 — Bắt buộc trước khi release MVP)**: Sửa tuyên bố độ phủ 18 Đề Mẫu tại `src/components/ExamRoomView.tsx:87` cho trung thực với độ phủ thực tế (`341/600` câu, `14/60` điểm liệt) hoặc cập nhật chiến lược bộ đề mẫu theo quyết định sản phẩm.
- **Phase B (`AUD-04` → `AUD-08`, P1 — Khuyến nghị cao trước khi mở rộng người dùng)**: Ghi nhận câu bỏ trống vào hàng đợi ôn sai, atomic `saveActiveSession`, fix `ExamView` timer `useEffect` reset & `CramDrillStage` resume, siết bảo mật/validate `importBackup` + kiểm tra kích thước file.
- **Phase C–F (`AUD-09` → `AUD-17`, P1–P3)**: Accessibility (`AccessibleDialog` focus trap, sửa tràn tab phiếu câu hỏi Desktop), tối ưu bundle/self-host font `Be Vietnam Pro`/nén 318 ảnh WebP (loại bỏ luôn độ trễ mạng ra `fonts.googleapis.com`), URL routing, tách `AppContext`, CSP chặt hơn và SEO.

### Xác nhận mốc Release MVP
- **Chưa nên release MVP ở thời điểm hiện tại** vì còn **1 hạng mục P0 (`AUD-03`)** trong Phase A chưa xử lý.
- **Mốc MVP tối thiểu có thể release**: ngay sau khi hoàn tất **`AUD-03`** (khép kín 100% P0 của Phase A).
- **Mốc MVP ổn định khuyến nghị cho người dùng cuối**: hoàn tất **`AUD-03` + Phase B (`AUD-04` → `AUD-08`)** để bảo đảm tuyệt đối không mất câu bỏ trống trong hàng đợi ôn sai, không lỗi resume Cram-120 và an toàn dữ liệu backup/restore.

---

## Kết luận

- **Trạng thái nghiệm thu AUD-02**: **PASS**
- Toàn bộ 7/7 Quality Gates (124/124 Vitest tests, 100% Stmts/Funcs/Lines coverage `src/services/`, 0 TS errors, 0 ESLint errors, 10/10 dataset invariants, 6/6 golden fixtures) và 12/12 kịch bản Multi-Tab Production Browser QA đều đạt yêu cầu với `0` page errors.
