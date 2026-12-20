# FULL CODEBASE AUDIT — TdyTools GPLX

> **Phạm vi**: Đánh giá toàn diện codebase ứng dụng PWA ôn thi lý thuyết GPLX Hạng B (600 câu Cục CSGT) trên 10 lĩnh vực kỹ thuật.  
> **Chế độ thực hiện**: Audit & Plan Only (không chỉnh sửa mã nguồn ứng dụng, không thay đổi dữ liệu 600 câu hay business logic).  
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
5. **Thiếu 100% kiểm thử tự động phía JS/TS và kiểm định đầu vào backup lỏng lẻo**: Toàn bộ logic TypeScript (`examEngine`, `learningEngine`, `attemptService`, `cramEngine`, `importBackup`) chưa có unit/integration test, chưa có ESLint và CI/CD. Hàm `importBackup` chấp nhận JSON cấu trúc nông và ép kiểu trực tiếp vào IndexedDB.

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

### 2.2. Số liệu Codebase Thực đo (Measured Metrics)

| Chỉ số | Giá trị thực đo | Nguồn đo / Ghi chú |
|---|---|---|
| Tổng file mã nguồn `src/` | **30 files** (`.ts`, `.tsx`, `.css`) | Kiểm kê filesystem |
| Tổng dòng mã nguồn `src/` | **8,156 LOC** | Đếm dòng toàn bộ `src/` |
| Số lượng React Components/Views | **18 files** (`11` trong `components/`, `6` trong `features/cram/`, `App.tsx`) | Kiểm kê `src/` |
| Top 5 file lớn nhất | `ExamView.tsx` (614), `AppContext.tsx` (572), `Cram120Container.tsx` (565), `PracticeView.tsx` (547), `CramExamStage.tsx` (537) | Tổng 5 file = 2,835 LOC (34.8% toàn `src/`) |
| Dependencies (runtime / dev) | **5 runtime** / **7 dev** | `package.json` |
| Lỗ hổng dependency (`bun audit`) | **0 vulnerabilities** (165 packages scanned) | Chạy `bun audit` |
| TypeScript check (`tsc -b`) | **0 errors** | Chạy `npm run build` |
| ESLint / JS Test Suite | **Không tồn tại** (0 config, 0 test `.ts/.tsx`) | Kiểm kê `package.json` & root |
| Python Data Validation & Fixtures | **PASS** (10/10 invariants, 6/6 fixtures, 1,000 đề Python sim) | Chạy `scripts/*.py`, `tests/test_golden_fixtures.py` |
| Production Build (`vite build`) | **PASS** (6.58s, 2,277 modules; cảnh báo chunk > 500 kB) | Chạy `npm run build` |
| Initial JS Bundle (đồng bộ) | **1,279.00 kB raw** / **288.26 kB gzip** | `vendor` 547.76 + `questions-data` 475.30 + `index` 255.94 kB |
| CSS Bundle | **97.55 kB raw** / **14.37 kB gzip** | `dist/assets/index-*.css` |
| Assets ảnh câu hỏi (`public/images/`) | **318 PNGs**, tổng **36.09 MB** (lớn nhất `q-575.png`: 405.8 KB) | Đo thực tế thư mục `public/images/` |
| Data files (`data/`) | `questions.json` (621 KB), `questions.csv` (300.8 KB), `chapters.json`, `manifest.json` | Đối chiếu 600/600 câu khớp 16 cột CSV ↔ JSON |
| Code quality markers | `any`: **0**, `as` assertions: **17**, `dangerouslySetInnerHTML`: **0**, `console.*`: **3**, `localStorage.*`: **13** | Quét tĩnh `src/` |
| Circular dependencies | **1 type-only cycle**: `src/types/quiz.ts` ↔ `src/types/cram.ts` | Phân tích import graph (max depth = 10) |

### 2.3. Kiểm kê Dependency (`package.json`)

| Package | Version | Loại | Đánh giá & Rủi ro |
|---|---|---|---|
| `react` / `react-dom` | `^19.3.1` | Runtime | Cốt lõi, phiên bản mới nhất, không cần thay thế. |
| `dexie` | `^4.4.7` | Runtime | Phù hợp cho IndexedDB offline-first; dung lượng hợp lý. |
| `lucide-react` | `^1.94.0` | Runtime | Tree-shakeable icon set; đang gộp vào `vendor` chunk cùng React/Dexie. |
| `canvas-confetti` | `^1.9.4` | Runtime | Đã lazy-load trong `ExamResultView.tsx` (10.70 kB); giữ nguyên hoặc thay bằng CSS nhẹ nếu muốn cắt thêm. |
| `tailwindcss` / `@tailwindcss/vite` | `^4.2.2` | Dev | Tailwind v4 chuẩn Vite plugin, hoạt động ổn định. |
| `typescript` | `~6.0.2` | Dev | Lưu ý: TS 6.x rất mới, cần giám sát tương thích khi thêm ESLint/Vitest (`typescript-eslint`). |
| `vite` / `@vitejs/plugin-react` | `^8.0.3` / `^6.0.1` | Dev | Hoạt động ổn định, tạo warning chunk size > 500 kB ở `vendor`. |
| **Thiếu hụt quan trọng** | — | Dev | Thiếu `vitest`, `@testing-library/react`, `eslint`, `fake-indexeddb`, `vite-plugin-pwa` (hoặc Workbox build manifest). |

---

## 3. Master Findings Registry (Confirmed Issues)

> Ký hiệu mức độ ưu tiên: **P0** (Critical — sửa ngay), **P1** (High — sprint kế tiếp), **P2** (Medium — tối ưu hóa), **P3** (Low — chuẩn hóa).

| ID | Domain | Severity | File & Line | Evidence | Impact | Root Cause | Proposed Fix | Effort | Risk | Dependencies | Verification |
|---|---|---|---|---|---|---|---|---|---|---|---|
| **AUD-01** | PWA / Offline | **P0** | `public/sw.js:3-12, 65-84`<br>`src/App.tsx:13-15` | `APP_SHELL` chỉ precache 8 file tĩnh; không precache `/assets/*.js`, `/assets/*.css`, `/images/*.png`. `fetch()` dòng 74 không có `.catch()`. `Cram120Container` dùng `React.lazy` không có `ErrorBoundary`. | Người dùng mất mạng lần đầu hoặc mở Cram-120 offline gặp `ChunkLoadError` làm crash trắng app; ảnh chưa cache gây unhandled rejection trong SW. | Viết tay `sw.js` tĩnh không sinh precache manifest từ output hash của Vite; thiếu lớp bảo vệ `ErrorBoundary`. | Tích hợp `vite-plugin-pwa` (Workbox `injectManifest` hoặc `generateSW`) để precache toàn bộ JS/CSS build + chiến lược runtime cache có fallback cho ảnh; bọc app & lazy chunks bằng `ErrorBoundary` có nút thử lại. | M | Trung bình | Vite build config | Test offline thật trên `vite preview` (DevTools Offline + điều hướng toàn bộ views & Cram-120). |
| **AUD-02** | PWA / Operational | **P0** | `public/sw.js:18, 21-29`<br>`vercel.json:1-39` | SW gọi `skipWaiting()` + `clients.claim()` vô điều kiện và xóa ngay mọi cache cũ trong `activate`. `vercel.json` không set `Cache-Control: no-cache` cho `/sw.js` và `/index.html`. | Khi deploy bản mới giữa lúc thí sinh đang thi, chunk lazy cũ (`confetti`, `Cram120Container`) bị xóa gây 404; hoặc CDN giữ `sw.js` cũ không cập nhật. | Thiếu vòng đời cập nhật SW có kiểm soát (controlled update) và cấu hình HTTP caching headers cho entry files. | Bỏ `skipWaiting()` tự động; lắng nghe `updatefound`, hiển thị toast "Có bản cập nhật mới" và chỉ kích hoạt khi không ở trong `activeSession`/Cram; thêm `Cache-Control: no-cache` cho `/sw.js`, `/index.html` và `immutable` cho `/assets/(.*)`. | S–M | Thấp | `AUD-01` | Deploy preview với 2 version nối tiếp, xác minh đang thi không bị ngắt và banner update hoạt động. |
| **AUD-03** | Data / Business Logic | **P0** | `src/components/ExamRoomView.tsx:87`<br>`src/services/examEngine.ts:199-212` | UI khẳng định 18 đề mẫu *"phủ trọn vẹn toàn bộ ngân hàng 600 câu"*. Thực đo qua `tsx` chạy `generateFixedTrainingExam(1..18)`: chỉ phủ **341/600 câu (56.8%)** và **14/60 câu điểm liệt (23.3%)**. Toán học: 18 × 30 = 540 < 600. | Gây hiểu lầm nghiêm trọng cho thí sinh ôn thi theo 18 đề mẫu, bỏ sót tới 43.2% ngân hàng câu hỏi và 76.7% câu điểm liệt. | Thuật toán sinh từng đề độc lập bằng `mulberry32(seed)` không có cơ chế phân hoạch không trùng lặp (stratified partitioning), trong khi copy UI tuyên bố sai thực tế. | **Ngắn hạn (an toàn nghiệp vụ)**: Sửa copy UI đúng thực tế hoặc bổ sung thuật toán phân bổ theo vòng quay (coverage-aware deterministic deck) nếu chủ sản phẩm duyệt tăng lên 20 đề/giữ 18 đề không trùng tối đa 540 câu. **Không tự ý đổi seed nếu muốn giữ tương thích lịch sử đề mẫu.** | S (copy) / M (algo) | Thấp (copy) / Cao (algo) | Quyết định sản phẩm | Unit test đo coverage thực tế của bộ đề mẫu và khớp 100% với mô tả UI. |
| **AUD-04** | Data Integrity / Logic | **P1** | `src/services/attemptService.ts:104-127` | Trong `submitExamAtomically`, vòng lặp `for` có `if (selectedOptionId === undefined) continue;` — chỉ ghi `AttemptRecord` và cập nhật `db.progress` cho câu đã chọn, bỏ qua câu bỏ trống. | Câu bị bỏ trống (đặc biệt là câu điểm liệt) bị chấm sai trong bài thi nhưng KHÔNG được chuyển `status: 'review'` vào `ReviewQueueView`. | Chỉ xét câu có `selectedOptionId` khi cập nhật mastery, tách rời khỏi logic chấm điểm trong `evaluateExam`. | Xác định rõ chính sách: đưa câu bỏ trống trong bài thi vào `db.progress` với `incorrectCount + 1`, `status: 'review'` (hoặc cờ `missedInExam`) để đảm bảo thí sinh ôn lại câu chưa làm kịp. | S | Thấp | Unit test `attemptService` | Unit test nộp bài có câu điểm liệt bỏ trống → xác minh câu xuất hiện trong `ReviewQueueView`. |
| **AUD-05** | Data Integrity / Concurrency | **P1** | `src/context/AppContext.tsx:240, 259, 273, 287, 509`<br>`src/services/examEngine.ts:216-234` | `saveActiveSession(updated)` và `saveCramSession(newSession)` được gọi fire-and-forget (không `await`, không `.catch()`). `startRandomExam`/`startFixedExam` tạo `examId` mới nhưng không xóa bản ghi `activeSession` cũ trong Dexie; `getActiveSession()` chỉ lấy `sessions[0]`. | Nếu có >1 bản ghi trong `db.activeSession`, reload trang có thể khôi phục nhầm bài thi cũ; lỗi `QuotaExceededError` làm mất đáp án âm thầm. | Thiết kế bảng `activeSession` theo `examId` thay vì singleton key `'current'`, đồng thời không xử lý Promise rejection khi ghi IDB. | Dùng key cố định (hoặc `clear()` trước khi `put()` trong 1 transaction) cho `activeSession`; thêm write-queue/error handler thông báo toast nếu ghi IndexedDB thất bại. | S | Thấp | — | Test tạo đề 1, thoát không nộp, tạo đề 2, F5 → phải khôi phục đúng đề 2 và `activeSession.count() === 1`. |
| **AUD-06** | Runtime Perf / React Bug | **P1** | `src/components/ExamView.tsx:116-135`<br>`src/context/AppContext.tsx:290, 528` | `ExamView` đưa `submitExam` vào dependency của `useEffect` bộ đếm giờ. `submitExam` không có `useCallback` và `AppProvider` tạo object `value={{...}}` mới mỗi render → mỗi lần chọn đáp án, `setInterval` bị clear và tạo lại liên tục. | Giật nhẹ UI, tăng rác bộ nhớ timer và re-render toàn bộ cây consumer trên mọi thao tác nhỏ (đổi theme, gắn cờ, chọn đáp án). | Monolithic `AppContext` không tách domain context và không memoize context value/actions. | Bọc handlers bằng `useCallback` và `value` bằng `useMemo` (bước 1); tách `AppContext` thành `DataContext`, `ProgressContext`, `ExamSessionContext`, `UiContext` (bước 2); dùng ref cho `submitExam` trong timer effect. | M | Trung bình | — | React DevTools Profiler / unit test xác nhận `setInterval` chỉ khởi tạo 1 lần duy nhất cho mỗi `session.examId`. |
| **AUD-07** | Business Logic / Cram | **P1** | `src/features/cram/stages/CramDrillStage.tsx:107-111`<br>`src/features/cram/stages/CramExamStage.tsx:146-160` | (1) `CramDrillStage` khởi tạo `mistakeIds` từ toàn bộ `drillQuestions.map(q => q.id)` bất kể `session.criticalRepairRemainingIds` khi resume stage `critical-repair`. (2) `CramExamStage` timer `useEffect` thiếu dependency và đọc `session.isPaused` qua closure cũ. (3) `evaluateExam` (`examEngine.ts:172`) bỏ qua cờ `profile.criticalMistakeFails`. | F5 giữa lúc sửa câu điểm liệt trong Cram-120 làm mất toàn bộ danh sách câu đã sửa xong; trạng thái pause timer trong CramExamStage có thể lệch thực tế; profile tương lai `B_2027_PLACEHOLDER` không tôn trọng `criticalMistakeFails`. | State local của stage chưa đồng bộ 2 chiều với `CramSession` đã persist; điều kiện `passed` hardcode `!hasCriticalMistake`. | Khởi tạo `mistakeIds` từ `session.criticalRepairRemainingIds` khi đang ở `critical-repair`; đồng bộ `isPaused` vào `sessionRef`; đổi điều kiện thành `!(profile.criticalMistakeFails && hasCriticalMistake)`. | S | Thấp | Unit test `cramEngine` & `examEngine` | Unit test resume `critical-repair` sau reload + test `evaluateExam` với `criticalMistakeFails: false`. |
| **AUD-08** | Security / Data Validation | **P1** | `src/context/AppContext.tsx:384-504`<br>`src/components/SettingsView.tsx:27-39` | `importBackup` chỉ kiểm tra 2–3 trường bề mặt rồi cast `as UserProgressItem`/`as ExamRecord`/`as CramSession` và `bulkPut` thẳng vào IndexedDB. `SettingsView` gọi `reader.readAsText(file)` trước khi kiểm tra `file.size` (không có `reader.onerror`). | File backup độc hại hoặc hỏng cấu trúc (ví dụ `score: NaN`, `questionIds: null`, `answers: "bad"`, key `__proto__`) sẽ làm hỏng IndexedDB và gây crash runtime ở `ExamResultView`/`CramResultStage`; chọn file cực lớn gây tràn RAM trình duyệt. | Thiếu schema validation chặt (whitelist thuộc tính + kiểm tra kiểu sâu) và thiếu guard kích thước file ở tầng input. | Kiểm tra `file.size <= 5 * 1024 * 1024` + `reader.onerror` trong `SettingsView`; viết strict sanitizer/validator (hoặc Zod schema) kiểm tra từng field hợp lệ, `Number.isFinite()`, chặn `__proto__`/`constructor` và chuẩn hóa `questionId` tồn tại trong bộ 600 câu. | M | Thấp | — | Unit test fuzzing `importBackup` với JSON malformed, `NaN`, thiếu mảng, `__proto__`, file >5MB. |
| **AUD-09** | Performance / Bundle & CWV | **P1** | `vite.config.ts:14-27`<br>`src/index.css:1`<br>`src/components/QuestionCard.tsx:218` | Initial JS đồng bộ **1,279 kB raw (288 kB gzip)** (`questions-data` 475 kB + `vendor` 548 kB + `index` 256 kB). `@import` Google Fonts trong CSS gây FP 528 ms → FCP **1,708 ms**. 318 ảnh PNG nặng **36.09 MB**, thiếu `width`/`height`. | Chậm thời gian tương tác trên smartphone 3G/4G tầm trung; gây CLS khi load ảnh biển báo/sa hình; tốn băng thông cài đặt offline. | Import tĩnh toàn bộ views & `questions.json` tại `AppContext`; tải font qua CSS `@import` chặn render; chưa nén ảnh sang WebP/AVIF. | Chuyển font sang `<link rel="preload">` hoặc self-host `@fontsource/be-vietnam-pro`; lazy-load các view phụ (`SettingsView`, `SearchView`, `ExamResultView`, `FixedExamsView`); chuyển đổi 318 PNG → WebP (giữ PNG fallback hoặc WebP 100% cho trình duyệt hiện đại) + thêm `width`/`height`/`aspect-ratio` trên `<img>`. | M–L | Trung bình | Kiểm định hiển thị ảnh sa hình sắc nét | Đo bundle size (< 180 kB gzip initial), kiểm tra FCP/CLS qua Lighthouse production preview. |
| **AUD-10** | Accessibility (WCAG 2.2 AA) | **P1** | `ExamView.tsx:498`, `PracticeView.tsx:495`, `QuestionCard.tsx:354`, `CramIntroModal.tsx`, `Cram120Container.tsx:419`, `CramExamStage.tsx:473`, `ExamRoomView.tsx:66,113` | Đo Playwright trên Submit Modal: `activeInsideDialog: false` khi mở và sau 5 phím `Tab`, focus thoát ra nút đáp án `"2Vi phạm."` phía sau nền. `ExamRoomView` render **2 thẻ `<h1>`** cùng lúc trong DOM (`Chọn Chế Độ Thi Thử` ẩn + `Thi Thử Ngẫu Nhiên & Lịch Sử Thi` hiện). Thiếu `aria-live` cho phản hồi đúng/sai & mốc cảnh báo giờ thi. | Người dùng bàn phím và trình đọc màn hình không thể vận hành an toàn các hộp thoại nộp bài/thoát; vi phạm cấu trúc heading và thông báo trạng thái WCAG 2.2 AA (SC 2.4.3, 1.3.1, 4.1.3). | Tự viết 6 modal overlay thủ công không có focus-trap, return-focus, scroll-lock; render song song DOM mobile & desktop cho header `ExamRoomView`. | Tạo primitive `<AccessibleDialog>` dùng chung (focus trap, Esc close, trả focus về trigger, khóa body scroll); hợp nhất 1 `<h1>` duy nhất ở `ExamRoomView`; thêm `aria-live="polite"` cho feedback đáp án và mốc 5 phút / 1 phút. | M | Thấp | — | Playwright keyboard test xác nhận Tab chỉ xoay vòng bên trong dialog; kiểm tra DOM mỗi view đúng 1 `<h1>`. |
| **AUD-11** | UI/UX & Mobile | **P1** | `ExamView.tsx:237-263`<br>`CramExamStage.tsx:415-441`<br>`Sidebar.tsx:241-249`<br>`PracticeView.tsx:298-371`<br>`Dashboard.tsx:351,386` | Playwright đo desktop 1440px: tab `"Chưa làm (30)"` có `scrollW: 87 > clientW: 86` (**overflow**) trong cột `273px`. Mobile 360px: nhiều nút chỉ `36–40px` (< 44px chuẩn cảm ứng); tiến độ % chương bị ẩn (`hidden sm:block`) ở Dashboard; `PracticeView` mất vị trí `currentIndex` khi rời tab. | Chữ tab bị cắt/chen sát trên desktop; khó bấm chính xác bằng ngón cái trên điện thoại; người học mobile không thấy tiến độ từng chương và phải tự tìm lại câu đang ôn dở. | Dùng `grid-cols-3` + `whitespace-nowrap` trong cột hẹp; padding nút nhỏ; chỉ giữ `currentIndex` trong local `useState`. | Chuyển tab phiếu câu hỏi sang nhãn ngắn hoặc layout flex wrap/segmented thoáng hơn; chuẩn hóa `min-h-[44px] min-w-[44px]` cho interactive targets trên mobile; hiển thị `%` chương trên mobile; persist vị trí câu ôn dở theo filter vào `localStorage`/Dexie. | S–M | Thấp | — | Playwright visual & bounding-box audit trên `360x800`, `390x844`, `1440x900` đạt 0 text overflow và 100% target chính ≥ 44px. |
| **AUD-12** | Architecture / Routing | **P1** | `src/App.tsx:20-95`<br>`src/context/AppContext.tsx:86` | Điều hướng hoàn toàn bằng `useState<AppView>('dashboard')`, không đồng bộ với `window.location` / History API. | Nhấn nút Back hoặc vuốt quay lại trên điện thoại sẽ thoát hẳn PWA thay vì về màn hình trước; F5 luôn quay về Dashboard. | Thiếu lớp URL routing (Hash/History router nhẹ). | Tích hợp router nhẹ (History API hoặc `react-router`/`wouter` có `popstate` guard khi đang trong `activeSession` hoặc Cram-120) kết hợp đồng bộ URL query cho `practice?chapter=5`. | M | Trung bình | — | Test nhấn Back trên mobile/desktop chuyển đúng về view trước; guard ngăn thoát nhầm khi đang thi. |
| **AUD-13** | Testing & CI/CD | **P1** | `package.json:6-11`<br>Toàn bộ `src/services/*` | 0 test JS/TS; `scripts/test_exam_generator.py` chỉ kiểm tra bản dịch Python chứ không chạy `src/services/examEngine.ts`. Không có `npm run lint`, `npm test`, hay `.github/workflows/`. | Nguy cơ regression cao khi chỉnh sửa `examEngine`, `cramEngine`, `attemptService`, `importBackup` hoặc nâng cấp React/Dexie/Vite. | Mới chỉ xây dựng pipeline kiểm định dữ liệu Python, chưa thiết lập bộ kiểm thử TypeScript và CI. | Thiết lập `vitest` + `fake-indexeddb` + `eslint` + GitHub Actions CI chạy `tsc -b`, `eslint`, `vitest`, Python dataset validation và `vite build` trên mọi PR. | M | Thấp | — | CI xanh 100%, coverage >= 85% cho `src/services/` và `importBackup`. |
| **AUD-14** | Security / Headers | **P2** | `index.html:12-13`<br>`vercel.json:9-26` | `index.html` dùng `script-src 'self' 'unsafe-inline'` và `<meta http-equiv="X-Content-Type-Options">` (trình duyệt bỏ qua). `vercel.json` dùng `X-XSS-Protection` (đã lỗi thời) và thiếu HTTP `Content-Security-Policy`, `Referrer-Policy`, `Permissions-Policy`, `HSTS`. | Giảm khả năng phòng thủ chiều sâu chống XSS/data injection; phát sinh cấu hình thừa/lỗi thời. | Đặt 2 script inline trong `index.html` và cấu hình header bảo mật chưa hoàn thiện trên Vercel. | Chuyển 2 inline script sang file tĩnh external nhỏ (hoặc hash SHA-256 trong CSP header), gỡ meta `X-Content-Type-Options` & header `X-XSS-Protection`, bổ sung HTTP CSP, `Referrer-Policy: strict-origin-when-cross-origin`, `Permissions-Policy` trong `vercel.json`. | S | Thấp | — | Kiểm tra `curl -I` / SecurityHeaders sau deploy không còn warning và không chặn app/SW/font. |
| **AUD-15** | Architecture / Maintainability | **P2** | `ExamView.tsx` (614) & `CramExamStage.tsx` (537)<br>`src/db/dexie.ts:24,31,39`<br>`src/types/quiz.ts` ↔ `cram.ts` | Trùng lặp ~70% code giữa `ExamView` và `CramExamStage`; bảng `settings` trong Dexie không dùng trong khi settings nằm rải rác 5 key `localStorage` (`tdy_*` và `gplx_*`); 1 type-only circular import; `AppContext` không bắt lỗi `initDb()`; `data/questions.json` import ở 2 nơi. | Khó bảo trì (sửa bug timer/sheet phải sửa 2 nơi); lỗi IndexedDB lúc khởi động gây unhandled rejection im lặng; cấu trúc cấu hình phân mảnh. | Phát triển tính năng Cram-120 bằng cách nhân bản `ExamView` thay vì trích xuất shared engine/primitives; chưa chuẩn hóa repository dữ liệu. | Trích xuất hook/component dùng chung (`useExamRunner`, `ExamQuestionSheet`, `SubmitExamModal`); tạo `src/data/questionRepository.ts`; thêm `try/catch` + trạng thái lỗi khi `initDb()` thất bại; tách `ExamProfileId` sang file type chung để gỡ cycle; thống nhất prefix storage. | M–L | Trung bình | `AUD-06`, `AUD-13` | `tsc -b` + `vitest` + kiểm tra 0 circular dependency. |
| **AUD-16** | UX / Copy & Design System | **P2** | `Dashboard.tsx:450,459,483`<br>`SettingsView.tsx:161`<br>`Sidebar.tsx:93`<br>`CramExamStage.tsx` vs `ExamView.tsx` | Rò rỉ jargon kỹ thuật lên UI (`"Blueprint 30 câu"`, `"seeded RNG"`, `"B_2025_TRANSITION"`, `"Spaced Learning"`). Thuật ngữ nút lệch nhau (`"Câu tiếp"` vs `"Câu sau"`, `"Phiếu Câu Hỏi"` vs `"Lưới Câu Hỏi"`). Bo góc trộn `rounded-xl/2xl/3xl`. Dùng `indigo-600` dù có quy tắc tránh tím ở `CramResultStage.tsx:53`. | Giảm tính gần gũi với người học phổ thông/trung niên và làm suy giảm tính nhất quán thương hiệu. | Thiếu bộ từ điển UI copy & design tokens thống nhất giữa các đợt phát triển tính năng. | Rà soát & Việt hóa toàn bộ thuật ngữ hướng người dùng; chuẩn hóa radius & palette tokens (xanh dương chuẩn `blue`/`sky`/`slate` + semantic `emerald`/`amber`/`rose`); đồng bộ nhãn điều khiển. | S | Rất thấp | — | Review bảng kiểm tra thuật ngữ & visual diff trên các view chính. |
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
