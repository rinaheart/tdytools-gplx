# FULL CODEBASE AUDIT — TdyTools GPLX

> **Phạm vi**: Đánh giá toàn diện codebase ứng dụng PWA ôn thi lý thuyết GPLX Hạng B (600 câu Cục CSGT) trên 10 lĩnh vực kỹ thuật.  
> **Chế độ thực hiện**: Audit & Plan Only (không chỉnh sửa mã nguồn ứng dụng, không thay đổi dữ liệu 600 câu hay business logic).  
> **Đồng bộ tài liệu**: Cập nhật sau Phase A / Batch 2B2 (`2026-12-20`) — đã hiệu chỉnh dependency inventory, trạng thái Testing/ESLint/CI, danh sách 8 ESLint warnings, bundle warning của `vendor` chunk và số dòng `src/services/examEngine.ts`. Các số liệu cấu trúc lịch sử chưa đo lại (LOC, số file, ảnh, CSS, FCP localhost, `bun audit`) được giữ nguyên dưới nhãn **Phase 0 baseline**.  
> **Phân loại bằng chứng**: Mọi phát hiện được phân tách rõ giữa **Confirmed** (đã xác minh qua đọc code trực tiếp, chạy build/test/script hoặc đo đạc trên trình duyệt Chromium) và **Needs Investigation** (cần đối chiếu pháp quy bên ngoài hoặc đo đạc trên hạ tầng production thực tế).

---

## 1. Executive Summary

**TdyTools GPLX** là một ứng dụng web offline-first sạch sẽ, gọn nhẹ về dependency (5 runtime packages, 0 lỗ hổng bảo mật đã biết theo `bun audit`), tuân thủ chặt chẽ tính toàn vẹn dữ liệu nguồn 600 câu (10/10 invariants và 6/6 golden fixtures PASS) và có định hướng UX tập trung cho người học trưởng thành (chế độ ôn điểm liệt, Cram-120, thi thử 30 câu).

Tuy nhiên, phân tích sâu codebase (`8,156 LOC` / `30` file `src/`) và kiểm thử runtime chỉ ra **5 nhóm rủi ro cấu trúc và vận hành ở mức P0–P1** cần xử lý trước khi mở rộng quy mô người dùng:

1. **PWA Offline không an toàn và dễ crash trắng màn hình**: `public/sw.js` chỉ precache 8 file gốc, không precache bundle JS/CSS đã hash hay ảnh; kết hợp với `React.lazy` cho `Cram120Container` không có `ErrorBoundary`, người dùng mất mạng trước khi vào Cram-120 sẽ gặp `ChunkLoadError` làm sập toàn ứng dụng. `skipWaiting()` + xóa cache ngay trong `activate` cũng đe dọa làm hỏng phiên thi đang chạy khi có bản deploy mới.
2. **Sai lệch nghiệp vụ & lỗi tính bền vững dữ liệu**:
   - UI `ExamRoomView.tsx` tuyên bố bộ 18 Đề Mẫu *"phủ trọn vẹn toàn bộ ngân hàng 600 câu"*, nhưng thực đo qua `generateFixedTrainingExam` chỉ phủ **341/600 câu (56.8%)** và **14/60 câu điểm liệt (23.3%)**.
   - `submitExamAtomically` bỏ qua các câu bị bỏ trống khi cập nhật `db.progress`, khiến câu điểm liệt bỏ trống trong đề thi không được đưa vào hàng đợi ôn câu sai (`ReviewQueueView`).
   - `AppContext` gọi `saveActiveSession` / `saveCramSession` kiểu fire-and-forget không `await` hay bắt lỗi, và không dọn `activeSession` cũ khi tạo đề mới.
   - `ExamView` đặt `submitExam` (không có `useCallback`) vào dependency array của `useEffect` timer, gây hủy và khởi tạo lại `setInterval` sau mỗi thao tác chọn đáp án.
3. **Nút thắt hiệu năng tải đầu (Initial Load)**: Tổng JS đồng bộ lên tới **1,279.00 kB raw (288.26 kB gzip)** do gộp tĩnh `questions.json` (475.30 kB JS), `vendor` (547.76 kB) và 9 màn hình chính vào chunk khởi động; `@import` Google Fonts trong `src/index.css` gây render-blocking kéo FCP lên **1,708 ms** (so với FP 528 ms trên localhost); 318 ảnh PNG chiếm **36.09 MB** và thiếu `width`/`height`.
4. **Kiến trúc `AppContext` đơn khối & thiếu URL Routing**: `AppContext.tsx` (572 LOC) gom toàn bộ state, tạo object `value` mới mỗi render không `useMemo`/`useCallback`, gây re-render diện rộng; điều hướng hoàn toàn bằng React state nên nút Back/vuốt quay lại trên mobile sẽ thoát ứng dụng và F5 luôn đưa về Dashboard.
5. **Khoảng trống kiểm thử & kiểm định dữ liệu đầu vào (cập nhật sau Batch 2B2)**: Đã hoàn thiện nền tảng `Vitest` (**7 test files, 91/91 tests PASS**, coverage `src/services/**/*.ts`: **100% statements/lines, 100% functions, 96.67% branches**), `ESLint` (**0 errors, 8 warnings**) và workflow CI 11 bước (Bun `1.4.5`, Node `22`, Python `'3.11'`; chưa validate YAML bằng parser chuyên dụng/`actionlint` và chưa có bằng chứng chạy end-to-end trên GitHub Actions runner thật). Tuy nhiên hàm `importBackup` vẫn chấp nhận JSON cấu trúc nông và ép kiểu trực tiếp vào IndexedDB, chưa có unit test cho backup validation, component test hay E2E Playwright trên CI.

---

## 2. Repository Discovery & Metrics (Phase 0)

### 2.1. Sơ đồ Kiến trúc Thực tế

```text
[index.html (inline theme + SW register)]
        │
        ▼
[src/main.tsx] ──► [AppProvider (src/context/AppContext.tsx — 572 LOC, God Context)]
                         │
                         ├── Static JSON imports: data/questions.json (621 KB), data/chapters.json, data/manifest.json
                         ├── LocalStorage trực tiếp (2 prefix: tdy_* & gplx_*)
                         ├── Services layer:
                         │     ├── src/services/examEngine.ts      (seeded RNG, blueprint generator, evaluation)
                         │     ├── src/services/learningEngine.ts  (readiness score, mastery, priority queue)
                         │     ├── src/services/attemptService.ts  (atomic Dexie tx + static import questions.json)
                         │     └── src/services/cramEngine.ts      (Cram-120 state machine & triage)
                         │                │
                         │                ▼
                         │     [src/db/dexie.ts — Dexie.js v4 / IndexedDB (schema v3)]
                         │       Stores: progress | attempts | examHistory | activeSession | cramSessions | settings (unused)
                         │
                         ▼
                   [src/App.tsx — State-based view switcher (không có Router, không có ErrorBoundary)]
                         ├── Sidebar (Desktop Rail + Mobile Top Header + Floating Bottom Nav)
                         ├── Dashboard (491 LOC)
                         ├── PracticeView (547 LOC) ──► QuestionCard (337 LOC)
                         ├── ExamRoomView (213 LOC) / FixedExamsView (193 LOC)
                         ├── ExamView (614 LOC)     ──► QuestionCard (337 LOC)
                         ├── ExamResultView (257 LOC) ──► canvas-confetti (dynamic import)
                         ├── ReviewQueueView (298 LOC) / SearchView (158 LOC) / SettingsView (227 LOC)
                         └── React.lazy ──► Cram120Container (565 LOC)
                                              ├── CramIntroModal (114 LOC)
                                              ├── CramDrillStage (380 LOC)
                                              ├── CramExamStage (537 LOC)
                                              ├── FailureAnalysisStage (132 LOC)
                                              └── CramResultStage (214 LOC)
```

### 2.2. Số liệu Codebase Thực đo (Phase 0 Baseline & Cập nhật sau Batch 2B2)

> Các dòng ghi nhãn **(Phase 0 baseline)** là số liệu lịch sử đo ở đợt audit ban đầu (chưa đo lại ở Batch 2B2/2B3). Các dòng ghi nhãn **(Batch 2B2)** hoặc **(Batch 2B1/2B2)** phản ánh trạng thái repository hiện tại.

| Chỉ số | Giá trị thực đo | Nguồn đo / Ghi chú |
|---|---|---|
| Tổng file mã nguồn `src/` | **30 files** (`.ts`, `.tsx`, `.css`) | **(Phase 0 baseline)** — Kiểm kê filesystem (chưa đo lại sau khi thêm `src/services/__tests__/`) |
| Tổng dòng mã nguồn `src/` | **8,156 LOC** | **(Phase 0 baseline)** — Đếm dòng toàn bộ `src/` (chưa đo lại) |
| Số lượng React Components/Views | **18 files** (`11` trong `components/`, `6` trong `features/cram/`, `App.tsx`) | **(Phase 0 baseline)** — Kiểm kê `src/` |
| Top 5 file lớn nhất | `ExamView.tsx` (614), `AppContext.tsx` (572), `Cram120Container.tsx` (565), `PracticeView.tsx` (547), `CramExamStage.tsx` (537) | **(Phase 0 baseline)** — Tổng 5 file = 2,835 LOC (34.8% toàn `src/`; Batch 2B2 chỉ chèn comment `catch` nhỏ) |
| Dependencies (runtime / dev) | **5 runtime** / **18 dev** | **(Batch 2B2)** — Kiểm kê trực tiếp `package.json` |
| Lỗ hổng dependency (`bun audit`) | **0 vulnerabilities** (165 packages scanned) | **(Phase 0 baseline)** — Chưa chạy lại `bun audit` sau khi thêm gói dev/test/lint |
| TypeScript check (`bunx tsc -b`) | **0 errors** | **(Batch 2B2)** — `EXIT=0` (`docs/PHASE_A_BATCH_2B2_REPORT.md`) |
| Vitest Test Suite & Coverage | **7 test files, 91/91 tests PASS**; `src/services/**/*.ts`: **100% statements/lines, 100% functions, 96.67% branches** (`291/301`) | **(Batch 2B1/2B2)** — Đã có `fake-indexeddb` integration tests cho IndexedDB |
| ESLint (`bun run lint`) | **0 errors, 8 warnings** (`7 react-hooks/exhaustive-deps`, `1 react-refresh/only-export-components`) | **(Batch 2B2)** — Flat config `eslint.config.js`, không thêm `eslint-disable` |
| GitHub Actions CI | **11 bước** (`bun install --frozen-lockfile`, `lint`, `tsc -b`, `test:run`, `validate_dataset.py`, `test_golden_fixtures.py`, `build`) | **(Batch 2B2)** — Pin Bun `1.4.5`, Node `22`, Python `'3.11'`. *Giới hạn: chưa kiểm tra YAML bằng parser chuyên dụng/`actionlint` và chưa có bằng chứng chạy end-to-end trên GitHub runner thật.* |
| Python Data Validation & Fixtures | **PASS** (10/10 invariants, 6/6 golden fixtures) | **(Batch 2B2)** — `validate_dataset.py` & `test_golden_fixtures.py`; `1,000 đề Python sim` là số liệu **(Phase 0 baseline)** |
| Production Build (`bun run build`) | **PASS** (`6.09s`, `vite v6.4.6`; cảnh báo chunk `vendor` **`547.76 kB` > 500 kB**) | **(Batch 2B2)** — `docs/PHASE_A_BATCH_2B2_REPORT.md` |
| Initial JS Bundle (đồng bộ) | **1,279.00 kB raw** / **288.26 kB gzip** (`vendor` 547.76 + `questions-data` 475.30 + `index` 255.94 kB) | **(Phase 0 baseline)** — Chưa đo lại tổng gzip; ở Batch 2B2 xác nhận `vendor` chunk là **547.76 kB** |
| CSS Bundle | **97.55 kB raw** / **14.37 kB gzip** | **(Phase 0 baseline)** — `dist/assets/index-*.css` (chưa đo lại ở báo cáo 2B2) |
| Assets ảnh câu hỏi (`public/images/`) | **318 PNGs**, tổng **36.09 MB** (lớn nhất `q-575.png`: 405.8 KB) | **(Phase 0 baseline)** — Đo thực tế thư mục `public/images/` |
| Data files (`data/`) | `questions.json` (621 KB), `questions.csv` (300.8 KB), `chapters.json`, `manifest.json` | **(Phase 0 baseline)** — 600/600 câu khớp 16 cột CSV ↔ JSON |
| Code quality markers | `any`: **0**, `as` assertions: **17**, `dangerouslySetInnerHTML`: **0**, `console.*`: **3**, `localStorage.*`: **13** | **(Phase 0 baseline)** — Quét tĩnh `src/` (chưa đo lại) |
| Circular dependencies | **1 type-only cycle**: `src/types/quiz.ts` ↔ `src/types/cram.ts` | **(Phase 0 baseline)** — Phân tích import graph (max depth = 10) |

### 2.3. Kiểm kê Dependency (`package.json` & phiên bản đã xác minh)

**Môi trường runtime đã xác minh (Batch 2B2)**: `Node.js 22.24.0`, `Bun 1.4.5`, `Python 3.11.2`.  
*Ghi chú*: Cột **"Version thực tế đã xác minh"** chỉ liệt kê các gói có bằng chứng xác minh trong `docs/PHASE_A_BATCH_2B2_REPORT.md`; các gói còn lại ghi **Chưa xác minh riêng** (không tự suy diễn). Tổng cộng **5 runtime dependencies** và **18 devDependencies**.

| Package | `package.json` | Version thực tế đã xác minh (Batch 2B2) | Loại | Đánh giá & Ghi chú |
|---|---|---|---|---|
| `react` | `^19.0.0` | Chưa xác minh riêng | Runtime | Thư viện UI cốt lõi. |
| `react-dom` | `^19.0.0` | Chưa xác minh riêng | Runtime | Renderer DOM cho React 19. |
| `dexie` | `^4.0.11` | Chưa xác minh riêng | Runtime | IndexedDB offline-first (`GplxDatabase_v1`, schema v3). |
| `lucide-react` | `^1.16.0` | Chưa xác minh riêng | Runtime | Tree-shakeable icon set; đang đóng gói vào `vendor` chunk. |
| `canvas-confetti` | `^1.9.4` | Chưa xác minh riêng | Runtime | Lazy-load trong `ExamResultView.tsx`. |
| `vite` | `^6.1.0` | **`6.4.6`** | Dev | Build tool; báo warning `vendor` chunk `547.76 kB` > 500 kB. |
| `@vitejs/plugin-react` | `^4.3.4` | Chưa xác minh riêng | Dev | Vite plugin cho React Fast Refresh & JSX. |
| `typescript` | `~5.7.2` | **`5.7.3`** | Dev | Tương thích trực tiếp với `typescript-eslint@8.76.0` và `vitest@3.2.7`. |
| `tailwindcss` | `^4.0.0` | Chưa xác minh riêng | Dev | Tailwind CSS v4. |
| `@tailwindcss/vite` | `^4.0.0` | Chưa xác minh riêng | Dev | Plugin tích hợp Tailwind v4 cho Vite. |
| `vitest` | `3.2.7` | **`3.2.7`** | Dev | Test runner chính (7 files, 91/91 tests PASS). |
| `@vitest/coverage-v8` | `3.2.7` | Chưa xác minh riêng | Dev | Coverage provider cho Vitest (`bun run test:coverage`). |
| `fake-indexeddb` | `^6.2.9` | Chưa xác minh riêng | Dev | Giả lập IndexedDB cho integration tests dịch vụ lưu trữ. |
| `eslint` | `9.39.5` | **`9.39.5`** | Dev | Flat config linter (nhánh 9.x ổn định). |
| `@eslint/js` | `9.39.5` | Chưa xác minh riêng | Dev | Ruleset `js.configs.recommended` đồng bộ với ESLint 9. |
| `typescript-eslint` | `8.76.0` | Chưa xác minh riêng | Dev | Parser & recommended rules cho TypeScript `>=4.8.4 <6.1.0`. |
| `eslint-plugin-react-hooks` | `5.2.0` | Chưa xác minh riêng | Dev | Kiểm tra Rules of Hooks & `exhaustive-deps`. |
| `eslint-plugin-react-refresh` | `0.5.8` | Chưa xác minh riêng | Dev | Kiểm tra export tương thích Vite Fast Refresh. |
| `globals` | `17.15.0` | Chưa xác minh riêng | Dev | Định nghĩa globals `browser`/`node` cho `eslint.config.js`. |
| `@types/canvas-confetti` | `^1.9.0` | Chưa xác minh riêng | Dev | Type declarations cho `canvas-confetti`. |
| `@types/node` | `^22.13.0` | Chưa xác minh riêng | Dev | Type declarations cho Node.js 22. |
| `@types/react` | `^19.0.8` | Chưa xác minh riêng | Dev | Type declarations cho React 19. |
| `@types/react-dom` | `^19.0.3` | Chưa xác minh riêng | Dev | Type declarations cho React DOM 19. |
| **Vẫn còn thiếu** | — | — | Dev | `@testing-library/react`, `vite-plugin-pwa` (hoặc Workbox manifest), Playwright E2E trên CI. |

### 2.4. Ghi nhận ESLint Warnings Hiện tại (Batch 2B2)

`bun run lint` đạt **0 errors, 8 warnings** (không dùng `eslint-disable`; các warning được giữ nguyên làm technical debt để xử lý cùng các batch refactoring kiến trúc/lifecycle phù hợp):

| Rule | Số lượng | File & Dòng | Hướng xử lý |
|---|---:|---|---|
| `react-hooks/exhaustive-deps` | **7** | `src/features/cram/Cram120Container.tsx` (`77`, `161`)<br>`src/features/cram/stages/CramExamStage.tsx` (`60`, `96`, `160`, `277`)<br>`src/features/cram/stages/FailureAnalysisStage.tsx` (`45`) | 6/7 warnings ở `Cram120Container` & `CramExamStage` đã được xử lý sạch tại `AUD-07` (Phase B); còn 1 warning ở `FailureAnalysisStage.tsx:45` xử lý ở Phase E. |
| `react-refresh/only-export-components` | **1** | `src/context/AppContext.tsx` (`568`) | Xử lý khi tách hook `useApp` khỏi `AppProvider` trong đợt phân tách `AppContext` (Phase E). |

---

## 3. Master Findings Registry (Confirmed Issues)

> Ký hiệu mức độ ưu tiên: **P0** (Critical — sửa ngay), **P1** (High — sprint kế tiếp), **P2** (Medium — tối ưu hóa), **P3** (Low — chuẩn hóa).

| ID | Domain | Severity | File & Line | Evidence | Impact | Root Cause | Proposed Fix | Effort | Risk | Dependencies | Verification |
|---|---|---|---|---|---|---|---|---|---|---|---|
| **AUD-01** | PWA / Offline | **P0** *(Resolved — `PHASE_A_AUD_01_REPORT.md`)* | `public/sw.js:3-12, 65-84`<br>`src/App.tsx:13-15` | `APP_SHELL` chỉ precache 8 file tĩnh; không precache `/assets/*.js`, `/assets/*.css`, `/images/*.png`. `fetch()` dòng 74 không có `.catch()`. `Cram120Container` dùng `React.lazy` không có `ErrorBoundary`. | Người dùng mất mạng lần đầu hoặc mở Cram-120 offline gặp `ChunkLoadError` làm crash trắng app; ảnh chưa cache gây unhandled rejection trong SW. | Viết tay `sw.js` tĩnh không sinh precache manifest từ output hash của Vite; thiếu lớp bảo vệ `ErrorBoundary`. | Tích hợp `vite-plugin-pwa` (Workbox `injectManifest` hoặc `generateSW`) để precache toàn bộ JS/CSS build + chiến lược runtime cache có fallback cho ảnh; bọc app & lazy chunks bằng `ErrorBoundary` có nút thử lại. | M | Trung bình | Vite build config | Test offline thật trên `vite preview` (DevTools Offline + điều hướng toàn bộ views & Cram-120). |
| **AUD-02** | PWA / Operational | **P0** *(Resolved — `PHASE_A_AUD_02_REPORT.md`)* | `public/sw.js:18, 21-29`<br>`vercel.json:1-39` | SW gọi `skipWaiting()` + `clients.claim()` vô điều kiện và xóa ngay mọi cache cũ trong `activate`. `vercel.json` không set `Cache-Control: no-cache` cho `/sw.js` và `/index.html`. | Khi deploy bản mới giữa lúc thí sinh đang thi, chunk lazy cũ (`confetti`, `Cram120Container`) bị xóa gây 404; hoặc CDN giữ `sw.js` cũ không cập nhật. | Thiếu vòng đời cập nhật SW có kiểm soát (controlled update) và cấu hình HTTP caching headers cho entry files. | Bỏ `skipWaiting()` tự động; lắng nghe `updatefound`, hiển thị toast "Có bản cập nhật mới" và chỉ kích hoạt khi không ở trong `activeSession`/Cram; thêm `Cache-Control: no-cache` cho `/sw.js`, `/index.html` và `immutable` cho `/assets/(.*)`. | S–M | Thấp | `AUD-01` | Deploy preview với 2 version nối tiếp, xác minh đang thi không bị ngắt và banner update hoạt động. |
| **AUD-03** | Data / Business Logic | **P0** *(Resolved — `PHASE_A_AUD_03_REPORT.md`)* | `src/components/ExamRoomView.tsx:87`<br>`src/services/examEngine.ts:115-122` | UI khẳng định 18 đề mẫu *"phủ trọn vẹn toàn bộ ngân hàng 600 câu"*. Thực đo qua `generateFixedTrainingExam(1..18)` (tái xác nhận ở Batch 1 & AUD-03): chỉ phủ **341/600 câu (56.83%)** và **14/60 câu điểm liệt (23.33%)**. Toán học: 18 × 30 = 540 < 600. | Gây hiểu lầm nghiêm trọng cho thí sinh ôn thi theo 18 đề mẫu, bỏ sót tới 43.2% ngân hàng câu hỏi và 76.7% câu điểm liệt. | Thuật toán sinh từng đề độc lập bằng `mulberry32(seed)` không có cơ chế phân hoạch không trùng lặp (stratified partitioning), trong khi copy UI tuyên bố sai thực tế. | **Ngắn hạn (đã thực hiện ở AUD-03)**: Sửa copy UI đúng thực tế trên `ExamRoomView`, `FixedExamsView`, `Dashboard` kèm module đo động `fixedExamCoverage.ts`. **Dài hạn (chờ quyết định sản phẩm)**: xem 4 phương án tại `PHASE_A_AUD_03_REPORT.md`. | S (copy) / M (algo) | Thấp (copy) / Cao (algo) | Quyết định sản phẩm | Unit test đo coverage thực tế của bộ đề mẫu và khớp 100% với mô tả UI. |
| **AUD-04** | Data Integrity / Logic | **P1** *(Resolved — `PHASE_B_AUD_04_REPORT.md`)* | `src/services/attemptService.ts:104-127` | Trong `submitExamAtomically`, vòng lặp `for` có `if (selectedOptionId === undefined) continue;` — chỉ ghi `AttemptRecord` và cập nhật `db.progress` cho câu đã chọn, bỏ qua câu bỏ trống (đã xác nhận qua `attemptService.test.ts`, Batch 2A — **đã sửa ở Phase B / AUD-04**). | Câu bị bỏ trống (đặc biệt là câu điểm liệt) bị chấm sai trong bài thi nhưng KHÔNG được chuyển `status: 'review'` vào `ReviewQueueView`. | Chỉ xét câu có `selectedOptionId` khi cập nhật mastery, tách rời khỏi logic chấm điểm trong `evaluateExam`. | Xác định rõ chính sách: đưa câu bỏ trống trong bài thi vào `db.progress` với `unansweredCount`/`lastUnansweredAt`, `status: 'review'` không tạo `AttemptRecord` giả. | S | Thấp | Unit test `attemptService` | Unit test nộp bài có câu điểm liệt bỏ trống → xác minh câu xuất hiện trong `ReviewQueueView` (`PASS`). |
| **AUD-05** | Data Integrity / Concurrency | **P1** *(Resolved — `PHASE_B_AUD_05_REPORT.md`)* | `src/context/AppContext.tsx:240, 259, 273, 287, 509`<br>`src/services/examEngine.ts:212-223` | `saveActiveSession(updated)` và `saveCramSession(newSession)` được gọi fire-and-forget (không `await`, không `.catch()`). `startRandomExam`/`startFixedExam` tạo `examId` mới nhưng không xóa bản ghi `activeSession` cũ trong Dexie; `getActiveSession()` chỉ lấy `sessions[0]` (**đã sửa ở Phase B / AUD-05**). | Nếu có >1 bản ghi trong `db.activeSession`, reload trang có thể khôi phục nhầm bài thi cũ; lỗi `QuotaExceededError` làm mất đáp án âm thầm. | Thiết kế bảng `activeSession` theo `examId` thay vì singleton key `'current'`, đồng thời không xử lý Promise rejection khi ghi IDB. | Dùng `saveActiveSession` nguyên tử (`clear()` + `put()` trong 1 transaction) + FIFO write-queue + legacy recovery + error handler/UI alert & submit idempotency. | S | Thấp | — | Test tạo đề 1, thoát không nộp, tạo đề 2, F5 → khôi phục đúng đề 2 và `activeSession.count() === 1` (`PASS`). |
| **AUD-06** | Runtime Perf / React Bug | **P1** *(Resolved — `PHASE_B_AUD_06_REPORT.md`; tách Context ở Phase E)* | `src/components/ExamView.tsx:116-135`<br>`src/context/AppContext.tsx:290, 528` | `ExamView` đưa `submitExam` vào dependency của `useEffect` bộ đếm giờ. `submitExam` không có `useCallback` và `AppProvider` tạo object `value={{...}}` mới mỗi render → mỗi lần chọn đáp án, `setInterval` bị clear và tạo lại liên tục (**timer đã sửa ở Phase B / AUD-06**; tách Context tiếp tục ở Phase E / AUD-15). | Giật nhẹ UI, tăng rác bộ nhớ timer và re-render toàn bộ cây consumer trên mọi thao tác nhỏ (đổi theme, gắn cờ, chọn đáp án). | Monolithic `AppContext` không tách domain context và không memoize context value/actions. | Đã tách `examTimer.ts` & dùng `submitExamRef` trong timer effect (`AUD-06`); tách `AppContext` thành domain contexts ở Phase E (`AUD-15`). | M | Trung bình | — | Unit test & Browser QA xác nhận `setInterval` chỉ khởi tạo 1 lần duy nhất cho mỗi `session.examId` (`PASS`). |
| **AUD-07** | Business Logic / Cram | **P1** *(Resolved — `PHASE_B_AUD_07_REPORT.md`)* | `src/features/cram/stages/CramDrillStage.tsx:107-111`<br>`src/features/cram/stages/CramExamStage.tsx:146-160` | (1) `CramDrillStage` khởi tạo `mistakeIds` từ toàn bộ `drillQuestions.map(q => q.id)` bất kể `session.criticalRepairRemainingIds` khi resume stage `critical-repair`. (2) `CramExamStage` timer `useEffect` thiếu dependency và đọc `session.isPaused` qua closure cũ. (3) `evaluateExam` (`examEngine.ts:172`) bỏ qua cờ `profile.criticalMistakeFails` (**đã sửa ở Phase B / AUD-07**). | F5 giữa lúc sửa câu điểm liệt trong Cram-120 làm mất toàn bộ danh sách câu đã sửa xong; trạng thái pause timer trong CramExamStage có thể lệch thực tế; profile tương lai `B_2027_PLACEHOLDER` không tôn trọng `criticalMistakeFails`. | State local của stage chưa đồng bộ 2 chiều với `CramSession` đã persist; điều kiện `passed` hardcode `!hasCriticalMistake`. | Khởi tạo `mistakeIds` từ `resolveCriticalRepairInitialState`; đồng bộ `isPaused`/timing vào ref & primitive deps; đổi điều kiện thành `!(criticalMistakeFails && hasCriticalMistake)`. | S | Thấp | Unit test `cramEngine` & `examEngine` | Unit test & Browser QA resume `critical-repair` sau reload + pause/resume + test `evaluateExam` với `criticalMistakeFails: false` (`PASS`). |
| **AUD-08** | Security / Data Validation | **P1** *(Resolved — `PHASE_B_AUD_08_REPORT.md`)* | `src/context/AppContext.tsx:384-504`<br>`src/components/SettingsView.tsx:27-39` | `importBackup` chỉ kiểm tra 2–3 trường bề mặt rồi cast `as UserProgressItem`/`as ExamRecord`/`as CramSession` và `bulkPut` thẳng vào IndexedDB. `SettingsView` gọi `reader.readAsText(file)` trước khi kiểm tra `file.size` (không có `reader.onerror`) (**đã sửa ở Phase B / AUD-08**). | File backup độc hại hoặc hỏng cấu trúc (ví dụ `score: NaN`, `questionIds: null`, `answers: "bad"`, key `__proto__`) sẽ làm hỏng IndexedDB và gây crash runtime ở `ExamResultView`/`CramResultStage`; chọn file cực lớn gây tràn RAM trình duyệt. | Thiếu schema validation chặt (whitelist thuộc tính + kiểm tra kiểu sâu) và thiếu guard kích thước file ở tầng input. | Đã tách `src/services/backupService.ts` strict whitelist + chống prototype pollution + atomic rollback + guard `file.size <= 5 MiB` trước `readAsText` tại `SettingsView.tsx`. | M | Thấp | — | Unit test fuzzing + Browser QA xác nhận file >5 MiB bị chặn trước `readAsText` và JSON lỗi không làm đổi DB (`PASS`). |
| **AUD-09** | Performance / Bundle & CWV | **P1** | `vite.config.ts:14-27`<br>`src/index.css:1`<br>`src/components/QuestionCard.tsx:218` | Initial JS đồng bộ **1,279 kB raw (288 kB gzip)** (`questions-data` 475 kB + `vendor` 548 kB + `index` 256 kB). `@import` Google Fonts trong CSS gây FP 528 ms → FCP **1,708 ms**. 318 ảnh PNG nặng **36.09 MB**, thiếu `width`/`height`. | Chậm thời gian tương tác trên smartphone 3G/4G tầm trung; gây CLS khi load ảnh biển báo/sa hình; tốn băng thông cài đặt offline. | Import tĩnh toàn bộ views & `questions.json` tại `AppContext`; tải font qua CSS `@import` chặn render; chưa nén ảnh sang WebP/AVIF. | Chuyển font sang `<link rel="preload">` hoặc self-host `@fontsource/be-vietnam-pro`; lazy-load các view phụ (`SettingsView`, `SearchView`, `ExamResultView`, `FixedExamsView`); chuyển đổi 318 PNG → WebP (giữ PNG fallback hoặc WebP 100% cho trình duyệt hiện đại) + thêm `width`/`height`/`aspect-ratio` trên `<img>`. | M–L | Trung bình | Kiểm định hiển thị ảnh sa hình sắc nét | Đo bundle size (< 180 kB gzip initial), kiểm tra FCP/CLS qua Lighthouse production preview. |
| **AUD-10** | Accessibility (WCAG 2.2 AA) | **P1** *(Resolved — `PHASE_C_AUD_10_REPORT.md`)* | `ExamView.tsx`, `PracticeView.tsx`, `QuestionCard.tsx`, `CramIntroModal.tsx`, `Cram120Container.tsx`, `CramExamStage.tsx`, `ExamRoomView.tsx` | Đo Playwright trước Phase C trên Submit Modal: `activeInsideDialog: false` khi mở và sau 5 phím `Tab`, focus thoát ra nền phía sau; `ExamRoomView` render **2 thẻ `<h1>`** cùng lúc; thiếu `aria-live` cho phản hồi đáp án & mốc giờ thi (**đã sửa ở Phase C / AUD-10**). | Người dùng bàn phím và trình đọc màn hình không thể vận hành an toàn các hộp thoại nộp bài/thoát; vi phạm cấu trúc heading và thông báo trạng thái WCAG 2.2 AA (SC 2.4.3, 1.3.1, 4.1.3). | Tự viết 7 modal overlay thủ công không có focus-trap, return-focus, scroll-lock; render song song DOM mobile & desktop cho header `ExamRoomView`. | Đã tạo `<AccessibleDialog>` dùng native `<dialog>` + `dialogManager.ts` thay thế **7/7** modal thực tế; hợp nhất đúng 1 `<h1>` duy nhất tại `ExamRoomView` qua `useMediaQuery`; thêm `aria-live` cho phản hồi đáp án, tìm kiếm, Cram pause/resume & mốc giờ thi `5p`/`1p`/`hết giờ`. | M | Thấp | — | Unit tests (`dialogManager` 8, `examLiveAnnouncement` 3) + Playwright keyboard/modal test trên 7/7 modal & headings (`PASS`). |
| **AUD-11** | UI/UX & Mobile | **P1** *(Resolved — `PHASE_C_AUD_11_REPORT.md`)* | `ExamView.tsx`, `CramExamStage.tsx`, `Sidebar.tsx`, `PracticeView.tsx`, `ReviewQueueView.tsx`, `Dashboard.tsx`, `App.tsx` | Playwright trước Phase C đo desktop 1440px: tab `"Chưa làm (30)"` bị tràn (`scrollW: 87 > clientW: 86`); mobile 360px nhiều nút `< 44px`; tiến độ `%` chương bị ẩn (`hidden sm:block`) trên Dashboard; `PracticeView`/`ReviewQueueView` mất vị trí `currentIndex` khi đổi filter/tab (**đã sửa ở Phase C / AUD-11**). | Chữ tab bị cắt/chen sát trên desktop; khó bấm chính xác bằng ngón cái trên điện thoại; người học mobile không thấy tiến độ từng chương và phải tự tìm lại câu đang ôn dở. | Dùng `grid-cols-3` + `whitespace-nowrap` 1 dòng trong cột hẹp; padding nút nhỏ; chỉ giữ `currentIndex` trong local `useState`. | Đã tạo `ExamSheetFilterTabs.tsx` (WAI-ARIA tablist 2 dòng gọn) dùng chung cho `ExamView` & `CramExamStage`; thêm Desktop Focus Mode ẩn/hiện Sidebar khi thi; chuẩn hóa 100% nút chính mobile `≥ 44×44px`; hiển thị `%` chương trên mobile Dashboard; thêm `practicePosition.ts` lưu vị trí theo bộ lọc vào `sessionStorage` (giữ nguyên Dexie v3). | S–M | Thấp | — | Unit tests (`practicePosition` 4) + Playwright bounding-box & visual audit trên `1440×900`, `390×844`, `360×800` Light/Dark đạt `0` overflow & 100% target chính `≥ 44px` (`PASS`). |
| **AUD-12** | Architecture / Routing | **P1** | `src/App.tsx:20-95`<br>`src/context/AppContext.tsx:86` | Điều hướng hoàn toàn bằng `useState<AppView>('dashboard')`, không đồng bộ với `window.location` / History API. | Nhấn nút Back hoặc vuốt quay lại trên điện thoại sẽ thoát hẳn PWA thay vì về màn hình trước; F5 luôn quay về Dashboard. | Thiếu lớp URL routing (Hash/History router nhẹ). | Tích hợp router nhẹ (History API hoặc `react-router`/`wouter` có `popstate` guard khi đang trong `activeSession` hoặc Cram-120) kết hợp đồng bộ URL query cho `practice?chapter=5`. | M | Trung bình | — | Test nhấn Back trên mobile/desktop chuyển đúng về view trước; guard ngăn thoát nhầm khi đang thi. |
| **AUD-13** | Testing & CI/CD | **P1** | `package.json`<br>`eslint.config.js`<br>`.github/workflows/ci.yml` | **Partially resolved (Batch 1–2B2)**: Đã thiết lập Vitest (**7 test files, 91/91 tests PASS**), `fake-indexeddb`, coverage `src/services/**/*.ts` đạt **100% statements/lines, 100% functions, 96.67% branches**; ESLint **0 errors, 8 warnings**; CI 11 bước (Bun `1.4.5`, Node `22`, Python `'3.11'`). **Còn thiếu**: test `importBackup`, `@testing-library/react`/E2E Playwright trên CI; YAML chưa qua parser chuyên dụng/`actionlint` và chưa có bằng chứng chạy end-to-end trên GitHub runner thật. | Nền tảng `src/services/` đã được bảo vệ; rủi ro regression còn tập trung ở tầng backup import, UI/A11y và luồng offline E2E. | Đã hoàn tất lớp unit/integration service & lint/CI cơ bản; chưa hoàn tất lớp UI/E2E test và chưa xác nhận CI trên runner GitHub. | Bổ sung unit test cho `backupService.ts` (Phase B), component/A11y tests (`@testing-library/react`, Phase C), Playwright E2E offline (Phase E) và kiểm chứng workflow trực tiếp trên GitHub Actions (kèm `actionlint`). | S–M (phần còn lại) | Thấp | Phase B / Phase C | `importBackup` coverage ≥ 85%, E2E pass trên `vite preview`, CI xanh end-to-end trên GitHub Actions. |
| **AUD-14** | Security / Headers | **P2** | `index.html:12-13`<br>`vercel.json:9-26` | `index.html` dùng `script-src 'self' 'unsafe-inline'` và `<meta http-equiv="X-Content-Type-Options">` (trình duyệt bỏ qua). `vercel.json` dùng `X-XSS-Protection` (đã lỗi thời) và thiếu HTTP `Content-Security-Policy`, `Referrer-Policy`, `Permissions-Policy`, `HSTS`. | Giảm khả năng phòng thủ chiều sâu chống XSS/data injection; phát sinh cấu hình thừa/lỗi thời. | Đặt 2 script inline trong `index.html` và cấu hình header bảo mật chưa hoàn thiện trên Vercel. | Chuyển 2 inline script sang file tĩnh external nhỏ (hoặc hash SHA-256 trong CSP header), gỡ meta `X-Content-Type-Options` & header `X-XSS-Protection`, bổ sung HTTP CSP, `Referrer-Policy: strict-origin-when-cross-origin`, `Permissions-Policy` trong `vercel.json`. | S | Thấp | — | Kiểm tra `curl -I` / SecurityHeaders sau deploy không còn warning và không chặn app/SW/font. |
| **AUD-15** | Architecture / Maintainability | **P2** | `ExamView.tsx` (614) & `CramExamStage.tsx` (537)<br>`src/db/dexie.ts:24,31,39`<br>`src/types/quiz.ts` ↔ `cram.ts` | Trùng lặp ~70% code giữa `ExamView` và `CramExamStage`; bảng `settings` trong Dexie không dùng trong khi settings nằm rải rác 5 key `localStorage` (`tdy_*` và `gplx_*`); 1 type-only circular import; `AppContext` không bắt lỗi `initDb()`; `data/questions.json` import ở 2 nơi. | Khó bảo trì (sửa bug timer/sheet phải sửa 2 nơi); lỗi IndexedDB lúc khởi động gây unhandled rejection im lặng; cấu trúc cấu hình phân mảnh. | Phát triển tính năng Cram-120 bằng cách nhân bản `ExamView` thay vì trích xuất shared engine/primitives; chưa chuẩn hóa repository dữ liệu. | Trích xuất hook/component dùng chung (`useExamRunner`, `ExamQuestionSheet`, `SubmitExamModal`); tạo `src/data/questionRepository.ts`; thêm `try/catch` + trạng thái lỗi khi `initDb()` thất bại; tách `ExamProfileId` sang file type chung để gỡ cycle; thống nhất prefix storage. | M–L | Trung bình | `AUD-06`, `AUD-13` | `tsc -b` + `vitest` + kiểm tra 0 circular dependency. |
| **AUD-16** | UX / Copy & Design System | **P2** *(Gom trọn vẹn về Phase F — xem `PHASE_C_FINAL_REPORT.md`)* | `Dashboard.tsx:450,459,483`<br>`SettingsView.tsx:161`<br>`Sidebar.tsx:93`<br>`CramExamStage.tsx` vs `ExamView.tsx` | Rò rỉ jargon kỹ thuật lên UI (`"Blueprint 30 câu"`, `"seeded RNG"`, `"B_2025_TRANSITION"`, `"Spaced Learning"`). Thuật ngữ nút lệch nhau (`"Câu tiếp"` vs `"Câu sau"`, `"Phiếu Câu Hỏi"` vs `"Lưới Câu Hỏi"`). Bo góc trộn `rounded-xl/2xl/3xl`. Dùng `indigo-600` dù có quy tắc tránh tím ở `CramResultStage.tsx:53`. | Giảm tính gần gũi với người học phổ thông/trung niên và làm suy giảm tính nhất quán thương hiệu. | Thiếu bộ từ điển UI copy & design tokens thống nhất giữa các đợt phát triển tính năng. | Rà soát & Việt hóa toàn bộ thuật ngữ hướng người dùng (`AUD-16A`) kết hợp chuẩn hóa radius & palette tokens (`AUD-16B`) trọn gói trong Phase F. | S | Rất thấp | — | Review bảng kiểm tra thuật ngữ & visual diff trên các view chính. |
| **AUD-17** | SEO & Web Standards | **P3** | `index.html`<br>`public/manifest.webmanifest`<br>`package.json:4` vs `AppContext.tsx:363` | Thiếu Open Graph (`og:*`), Twitter Card, `canonical`, `robots.txt`, `sitemap.xml`. Manifest gộp `"purpose": "any maskable"`. `package.json` version `1.0.0` lệch `appVersion: '1.3.0'` hardcode. `SPEC.md` ghi cache `v3` thay vì `v4`. | Chia sẻ link lên Zalo/Facebook không có thẻ xem trước đẹp; icon PWA trên Android dễ bị cắt viền; phiên bản và tài liệu kỹ thuật lệch nguồn sự thật. | Chưa bổ sung metadata chia sẻ và tách icon maskable riêng; chưa đồng bộ `APP_VERSION` từ `package.json` lúc build. | Bổ sung OG/Twitter tags + `robots.txt`/`sitemap.xml`; tách icon `any` và `maskable` trong `manifest.webmanifest`; inject `__APP_VERSION__` từ `package.json` qua `vite.config.ts`; cập nhật `SPEC.md`. | S | Rất thấp | — | Kiểm tra manifest trong Chrome DevTools Application tab + kiểm định OG meta tags. |

---

## 4. Hạng mục Cần Điều tra Thêm (Needs Investigation)

Các hạng mục sau **chưa thể kết luận tuyệt đối chỉ từ mã nguồn** và cần xác minh bổ sung:

1. **Đối chiếu tính pháp lý hiện hành của bộ đề & thông tư (`data/manifest.json`)**: Metadata khai báo `DOC_TT_108_2026` (*Thông tư 108/2026/TT-BCA*) và `CV 2262/CSGT-P5`, cũng như cấu trúc `B_2025_TRANSITION` (30 câu, 20 phút, đạt ≥27/30, sai 1 điểm liệt rớt). Cần đối chiếu trực tiếp với văn bản quy phạm pháp luật hiện hành của Bộ Công an/Cục CSGT tại thời điểm phát hành.
2. **Thiếu lời giải thích (`explanation`) cho 600 câu**: Toàn bộ `data/questions.json` cố tình không chứa trường `explanation` theo nguyên tắc `SPEC.md §C` (không dùng AI bịa giải thích pháp luật). Cần xác nhận lại với Product Owner xem chỉ hiển thị đáp án đúng + trích dẫn trang PDF gốc có đáp ứng yêu cầu "Hiển thị đáp án và giải thích" hay cần bổ sung bộ giải thích chuẩn hóa theo từng điều luật (biên tập thủ công có kiểm duyệt).
3. **Chỉ số Core Web Vitals thực tế trên mạng 4G & thiết bị di động thật**: Trong môi trường audit chỉ chạy được dev server cục bộ (`http://localhost:3000`). Cần đo Lighthouse trên bản build production (`vite preview` hoặc URL Vercel thật) với mô phỏng Slow 4G + CPU 4x slowdown để xác nhận chính xác LCP, INP, CLS.
4. **Kiểm thử trình đọc màn hình thực tế (NVDA / VoiceOver / TalkBack)**: Đã kiểm tra cấu trúc DOM, heading, ARIA attributes và focus trap tự động; cần kiểm thử thủ công với VoiceOver trên iOS Safari và TalkBack trên Android để xác nhận trải nghiệm đọc câu hỏi có hình ảnh biển báo/sa hình.
5. **Tính xác thực của 318 ảnh sau khi trích xuất PDF**: `scripts/extract_questions.py:237` có xử lý cắt khung đặc thù (ví dụ ngoại lệ cho câu `Q362`). Cần rà soát mẫu ảnh ở Chương 5 & Chương 6 trên thiết bị thật để đảm bảo không có ảnh bị cắt mất chi tiết biển báo hay mũi tên.

---

## 5. Risk Assessment Tổng hợp

| Rủi ro | Xác suất | Mức tác động | Ghi chú kiểm soát |
|---|---|---|---|
| Crash trắng màn hình khi dùng offline & bấm Cram-120 | **Cao** | **Nghiêm trọng** | Xảy ra chắc chắn nếu người dùng cài PWA, mở Dashboard rồi vào khu vực không có mạng trước khi từng bấm Cram-120. |
| Mất dữ liệu tiến độ hoặc hỏng DB khi import file backup lỗi | **Trung bình** | **Cao** | Không có rollback transaction khi dữ liệu bên trong sai schema runtime. |
| Phá vỡ dữ liệu người dùng hiện hữu khi sửa schema Dexie | **Thấp (nếu giữ v3)** | **Nghiêm trọng** | Mọi thay đổi DB sau này bắt buộc tăng version Dexie kèm `upgrade()` migration test trên dữ liệu thật. |
| Thay đổi ngẫu nhiên bộ 18 đề mẫu làm lệch lịch sử đã làm | **Cao (nếu đổi seed)** | **Trung bình** | Nếu cải thiện coverage 18 đề mẫu, cần versioning `fixedExamSetVersion` hoặc chỉ đổi copy ở bản hiện tại. |

---

## 6. Tài liệu Liên quan trong Bộ Báo cáo Audit

- Chi tiết hiệu năng & bundle: `/docs/PERFORMANCE_AUDIT.md`
- Chi tiết UI/UX, Mobile & WCAG 2.2 AA: `/docs/UIUX_AUDIT.md`
- Chi tiết bảo mật, quyền riêng tư & độ tin cậy dữ liệu: `/docs/SECURITY_AUDIT.md`
- Đề xuất tái cấu trúc kiến trúc tiến hóa: `/docs/ARCHITECTURE_RECOMMENDATIONS.md`
- Lộ trình khắc phục theo giai đoạn & tiêu chí nghiệm thu: `/docs/REMEDIATION_ROADMAP.md`
