# REMEDIATION & REFINEMENT ROADMAP — TdyTools GPLX

> **Mục tiêu**: Lộ trình khắc phục toàn bộ phát hiện từ Audit theo thứ tự ưu tiên rủi ro kinh doanh & kỹ thuật (`P0 → P3`), chia thành 6 giai đoạn độc lập có thể triển khai, kiểm thử và nghiệm thu gọn gàng từng PR.  
> **Ràng buộc bất biến**: Bảo toàn 100% nội dung 600 câu hỏi Cục CSGT, quy chế chấm điểm (≥27/30 & không sai điểm liệt), golden snapshots, và tương thích ngược dữ liệu IndexedDB của người dùng hiện có.

---

## 1. Bảng Phân loại Ưu tiên (P0 / P1 / P2 / P3)

| Mức ưu tiên | Mục tiêu trọng tâm | Danh sách Findings |
|---|---|---|
| **P0 — Critical** | Ngăn crash trắng trang khi offline, an toàn cập nhật SW giữa bài thi, xử lý sai lệch tuyên bố độ phủ 18 Đề Mẫu | `AUD-01`, `AUD-02`, `AUD-03` |
| **P1 — High** | Sửa lỗi nghiệp vụ & lưu trữ (câu bỏ trống, `activeSession`, Cram resume, `ExamView` timer), siết bảo mật `importBackup`, sửa visual bug & WCAG 2.2 AA, thiết lập Vitest + ESLint + CI, thêm URL Routing | `AUD-04`, `AUD-05`, `AUD-06`, `AUD-07`, `AUD-08`, `AUD-09`, `AUD-10`, `AUD-11`, `AUD-12`, `AUD-13` |
| **P2 — Medium** | Tái cấu trúc chia tách `AppContext` & gỡ trùng lặp `ExamView`/`CramExamStage`, nâng cấp CSP & Vercel headers, chuẩn hóa Design System & UI copy | `AUD-14`, `AUD-15`, `AUD-16` |
| **P3 — Low** | Bổ sung SEO (OG/Twitter/robots/sitemap), tách icon maskable trong manifest, đồng bộ `package.json` version & tài liệu `SPEC.md` | `AUD-17` |

---

## 2. Quick Wins (Tác động cao — Effort thấp ≤ 0.5–1 ngày mỗi mục)

1. **Sửa lỗi tràn tab phiếu câu hỏi trên Desktop (`AUD-11` / `UX-01`)**: Cập nhật layout 3 tab `Tất cả / Chưa làm / Đánh dấu` trong `ExamView.tsx:237-263` và `CramExamStage.tsx:415-441` + bật Focus Mode thu gọn Sidebar khi thi trên Desktop.
2. **Sửa `ExamView` timer reset liên tục & `evaluateExam` (`AUD-06`, `AUD-07`)**: Dùng `useRef` cho `submitExam` trong `useEffect` timer của `ExamView.tsx:116-135` và tôn trọng `profile.criticalMistakeFails` trong `examEngine.ts:172`.
3. **Sửa câu bỏ trống vào hàng đợi ôn sai & `CramDrillStage` resume (`AUD-04`, `AUD-07`)**: Cập nhật `attemptService.ts:104-127` và `CramDrillStage.tsx:107-111`.
4. **Sửa copy 18 Đề Mẫu cho trung thực với độ phủ thực tế 341/600 (`AUD-03`)**: Cập nhật `ExamRoomView.tsx:87` trong khi chờ quyết định sản phẩm về thuật toán sinh đề phủ 100%.
5. **Chặn đọc file >5 MB trước khi nạp vào RAM (`AUD-08`)**: Kiểm tra `file.size` + `reader.onerror` tại `SettingsView.tsx:27-39`.
6. **Gỡ render-blocking Google Fonts `@import` (`AUD-09`, `SEC-06`)**: Self-host `Be Vietnam Pro`, cắt trực tiếp độ trễ FCP và loại bỏ request bên thứ 3.
7. **Sửa `Cache-Control` cho `/sw.js`, `/index.html`, `/assets/*` (`AUD-02`, `SEC-05`)**: Cập nhật `vercel.json`.

---

## 3. Lộ trình Thực thi Theo Giai đoạn (Phase A → Phase F)

### Phase A — Nền tảng Kiểm thử, Linting & An toàn Offline/PWA (P0 + Foundation)
- **Scope**: Dựng lưới an toàn `Vitest` + `ESLint` + CI trước khi chạm code nghiệp vụ; xử lý dứt điểm 3 lỗi P0 (`AUD-01`, `AUD-02`, `AUD-03`) và bổ sung `AppErrorBoundary`.
- **Files / Modules affected**:
  - `package.json`, `eslint.config.js`, `vitest.config.ts`, `.github/workflows/ci.yml`
  - `vite.config.ts`, `public/sw.js` (hoặc cấu hình `vite-plugin-pwa`), `vercel.json`
  - `src/components/AppErrorBoundary.tsx`, `src/App.tsx`, `src/components/ExamRoomView.tsx`
  - `src/services/__tests__/examEngine.test.ts`, `learningEngine.test.ts`, `cramEngine.test.ts`
- **Implementation Strategy**:
  1. Cài `vitest`, `fake-indexeddb`, `eslint` + cấu hình CI chạy đồng thời Python validation + `tsc -b` + `eslint` + `vitest` + `vite build`.
  2. Viết unit test phủ hiện trạng cho `examEngine.ts` (xác nhận determinism `mulberry32`, 30 câu đúng ma trận, độ phủ 18 đề mẫu).
  3. Bọc `<App />` và `<Suspense>` bằng `AppErrorBoundary`.
  4. Cấu hình precache đầy đủ cho toàn bộ JS/CSS build chunks + chiến lược runtime cache có fallback cho ảnh + luồng cập nhật SW không cắt ngang phiên thi; thêm `Cache-Control` vào `vercel.json`.
  5. Cập nhật copy `ExamRoomView.tsx:87` trung thực với thực tế (hoặc trao đổi Product Owner nếu muốn đổi thuật toán đề mẫu).
- **Dependencies**: Không có (là nền tảng cho mọi phase sau).
- **Risk Assessment**: Trung bình — cần test kỹ vòng đời SW trên `vite preview` để tránh vòng lặp reload.
- **Regression Tests**: Python 10/10 invariants + 6/6 fixtures + Vitest `examEngine` + Playwright offline test mở Cram-120 khi ngắt mạng.
- **Acceptance Criteria**:
  - CI xanh 100% (`lint`, `typecheck`, `vitest`, `python validate`, `build`).
  - Mở app lần đầu trên `vite preview` → chuyển Offline → mở toàn bộ views kể cả Cram-120 không crash trắng trang, 0 unhandled rejection trong SW.
  - Deploy bản mới không xóa mất chunk của tab đang thi dở.

---

### Phase B — Tính toàn vẹn Dữ liệu, Logic Nghiệp vụ & Bảo mật Backup (P1)
- **Scope**: Sửa triệt để `AUD-04`, `AUD-05`, `AUD-06` (timer fix nhanh), `AUD-07`, `AUD-08`.
- **Files / Modules affected**:
  - `src/services/attemptService.ts`, `src/services/examEngine.ts`, `src/services/backupService.ts` (mới)
  - `src/context/AppContext.tsx`, `src/components/SettingsView.tsx`
  - `src/components/ExamView.tsx`, `src/features/cram/stages/CramDrillStage.tsx`, `src/features/cram/stages/CramExamStage.tsx`
- **Implementation Strategy**:
  1. Tách `exportBackup`/`importBackup` ra `src/services/backupService.ts` với strict schema validator + whitelist thuộc tính + atomic Dexie transaction; kiểm tra `file.size` trước khi `readAsText` tại `SettingsView`.
  2. Cập nhật `submitExamAtomically` ghi nhận câu bỏ trống vào `db.progress` (`status: 'review'`).
  3. Đảm bảo `saveActiveSession` xóa session cũ trong cùng transaction, bắt lỗi `QuotaExceededError` & lỗi `initDb()` có thông báo toast.
  4. Sửa `CramDrillStage` khởi tạo từ `criticalRepairRemainingIds`, sửa `CramExamStage` sync `isPaused` vào ref, sửa `ExamView` timer dùng ref cho `submitExam`, sửa `evaluateExam` tôn trọng `profile.criticalMistakeFails`.
- **Dependencies**: Phase A (Vitest + `fake-indexeddb`).
- **Risk Assessment**: Thấp — mọi thay đổi đều có unit test bao phủ trực tiếp và giữ nguyên schema Dexie v3.
- **Regression Tests**: Unit test cho câu điểm liệt bỏ trống → xuất hiện trong `ReviewQueueView`; test tạo 2 đề liên tiếp + reload; test fuzzing 10 mẫu JSON backup độc hại/hỏng; test resume `critical-repair` sau reload.
- **Acceptance Criteria**:
  - 0 trường hợp mất dữ liệu hoặc crash khi import JSON lỗi/file >5 MB.
  - `setInterval` trong `ExamView` chỉ khởi tạo 1 lần/phiên thi dù click 30 câu liên tiếp.
  - Coverage `src/services/*` ≥ 85%.

---

### Phase C — Accessibility (WCAG 2.2 AA), Mobile UX & Sửa lỗi Hiển thị (P1)
- **Scope**: Sửa dứt điểm `AUD-10`, `AUD-11` và phần copy rõ ràng của `AUD-16`.
- **Files / Modules affected**:
  - `src/components/ui/AccessibleDialog.tsx` (mới)
  - `src/components/ExamView.tsx`, `src/components/PracticeView.tsx`, `src/components/QuestionCard.tsx`, `src/components/ExamRoomView.tsx`, `src/components/Dashboard.tsx`, `src/components/Sidebar.tsx`
  - `src/features/cram/Cram120Container.tsx`, `CramIntroModal.tsx`, `CramExamStage.tsx`
- **Implementation Strategy**:
  1. Tạo `<AccessibleDialog>` (focus trap, return focus, Esc close, scroll lock) và thay thế cả 6 modal hiện có.
  2. Hợp nhất 1 thẻ `<h1>` duy nhất tại `ExamRoomView.tsx`.
  3. Thêm `role="status" aria-live="polite"` cho khối đáp án ở `QuestionCard.tsx` và mốc cảnh báo `aria-live="assertive"` ở 5 phút / 1 phút / hết giờ.
  4. Sửa tràn tab phiếu câu hỏi trên Desktop + bật Focus Mode ẩn/thu gọn Sidebar khi thi Desktop.
  5. Nâng các nút tương tác chính trên mobile lên `≥ 44×44px`; hiển thị `%` hoàn thành chương trên mobile Dashboard; lưu `currentIndex` ôn tập theo bộ lọc để khôi phục khi quay lại.
  6. Loại bỏ jargon kỹ thuật (`Blueprint`, `seeded RNG`, `Spaced Learning`, `B_2025_TRANSITION`) và đồng bộ nhãn (`Câu tiếp`, `Phiếu câu hỏi`, `Tự động chuyển câu`).
- **Dependencies**: Phase A.
- **Risk Assessment**: Thấp — chủ yếu cập nhật UI/A11y, không thay đổi logic chấm điểm.
- **Regression Tests**: Playwright test trên `360×800`, `390×844`, `1440×900` (Light + Dark) kiểm tra: focus trap ở mọi modal, `h1Count === 1`, 0 tab overflow, touch target ≥ 44px, 0 horizontal scroll.
- **Acceptance Criteria**:
  - Nhấn `Tab` liên tục trong mọi modal không bao giờ thoát ra nền phía sau.
  - 0 lỗi cắt chữ trên Desktop Exam Sheet; giữ được vị trí câu đang ôn sau khi chuyển tab/reload.

---

### Phase D — Tối ưu Hiệu năng Bundle, Font & Kho 318 Ảnh (P1)
- **Scope**: Xử lý toàn bộ `AUD-09` và `SEC-06` (self-host font).
- **Files / Modules affected**:
  - `src/index.css`, `index.html`, `vite.config.ts`, `src/App.tsx`
  - `src/data/questionRepository.ts` (mới), `src/components/QuestionCard.tsx`, `src/components/ExamResultView.tsx`, `src/components/Dashboard.tsx`, `src/components/SearchView.tsx`, `src/components/PracticeView.tsx`
  - `public/images/` (chuyển đổi WebP + sinh manifest kích thước ảnh) & script tối ưu trong `scripts/`
- **Implementation Strategy**:
  1. Self-host `Be Vietnam Pro` (xóa `@import` Google Fonts khỏi `src/index.css`).
  2. Lazy-load các view phụ (`PracticeView`, `ExamView`, `ExamResultView`, `ExamRoomView`, `FixedExamsView`, `ReviewQueueView`, `SearchView`, `SettingsView`) và tách `vendor` chunk hợp lý trong `vite.config.ts`.
  3. Tạo `questionRepository.ts` tải `questions.json` động (hoặc precache JSON tách khỏi initial JS bundle), giữ metadata chương nhẹ cho Dashboard.
  4. Chạy pipeline chuyển đổi 318 ảnh PNG → WebP chất lượng cao + xuất bản đồ `width/height` giúp đặt kích thước nội tại trên `<img>` (CLS = 0) + prefetch ảnh câu `currentIndex + 1`.
  5. Thêm `useMemo` cho `Dashboard`, `ExamResultView`, `FixedExamsView`, `ExamRoomView`; pre-index search text + debounce 150ms ở `SearchView`; nhóm/phân trang Grid Drawer 600 câu ở `PracticeView`.
- **Dependencies**: Phase A (SW precache cập nhật theo danh sách chunk mới).
- **Risk Assessment**: Trung bình — cần kiểm tra trực quan độ sắc nét của biển báo & vạch kẻ sa hình sau khi nén WebP (đặc biệt ảnh nhỏ có số tốc độ).
- **Regression Tests**: So sánh kích thước bundle & thư mục ảnh trước/sau; kiểm tra 20 ảnh đại diện Chương 5–6; chạy Lighthouse trên `vite preview` (Desktop + Mobile Slow 4G).
- **Acceptance Criteria**:
  - Initial JS đồng bộ giảm từ **288 kB gzip → < 160 kB gzip** (không còn cảnh báo Vite > 500 kB).
  - Tổng dung lượng 318 ảnh giảm ít nhất **60%** (từ 36.09 MB xuống < 14 MB) mà không mất nét chữ trên biển báo.
  - 0 request ra domain bên ngoài (`fonts.googleapis.com`), CLS `< 0.05`.

---

### Phase E — Tái cấu trúc Kiến trúc & Bảo mật Headers (P1–P2)
- **Scope**: Xử lý `AUD-12` (URL Routing), `AUD-14` (CSP không `'unsafe-inline'` & Security Headers), `AUD-15` (tách `AppContext`, trích xuất `useExamTimer` & `ExamQuestionSheet`, gỡ circular type, chuẩn hóa `storage.ts`).
- **Files / Modules affected**:
  - `src/context/UiContext.tsx`, `LearningDataContext.tsx`, `SessionContext.tsx` (thay thế `AppContext` đơn khối)
  - `src/hooks/useExamTimer.ts`, `src/components/exam/ExamQuestionSheet.tsx`, `src/utils/storage.ts`, `src/types/common.ts`
  - `src/App.tsx`, `index.html`, `vercel.json`
- **Implementation Strategy**:
  1. Tách `AppContext` thành 3 Context có `useMemo`/`useCallback`.
  2. Hợp nhất logic phòng thi giữa `ExamView` và `CramExamStage` qua `useExamTimer` và `ExamQuestionSheet`.
  3. Tích hợp router nhẹ đồng bộ URL với guard xác nhận khi bấm Back trong lúc đang làm bài thi/Cram.
  4. Tách 2 inline script ở `index.html` ra file tĩnh external → xóa `'unsafe-inline'` trong `script-src`, cập nhật đầy đủ HTTP Security Headers trong `vercel.json` (gỡ `X-XSS-Protection` và meta `nosniff`).
  5. Gỡ cycle `quiz.ts` ↔ `cram.ts`, chuẩn hóa `storage.ts` (giữ migrate tự động key cũ `gplx_*`).
- **Dependencies**: Phase A, B, C.
- **Risk Assessment**: Trung bình — thay đổi cấu trúc state & routing, đòi hỏi bộ test Phase A–C đã xanh đầy đủ.
- **Regression Tests**: Toàn bộ Vitest + Playwright E2E (đặc biệt test nút Back trình duyệt, F5 giữa trang ôn tập, F5 giữa phòng thi, kiểm tra 0 CSP error trên console).
- **Acceptance Criteria**:
  - `ExamView` & `CramExamStage` giảm ít nhất 40% mã trùng lặp; 0 circular dependencies.
  - Bấm Back trên trình duyệt/mobile điều hướng đúng lịch sử và có hộp thoại bảo vệ khi đang thi.
  - CSP production không còn `script-src 'unsafe-inline'`, 0 cảnh báo console.

---

### Phase F — Chuẩn hóa Design System, SEO & Hoàn thiện Vận hành (P2–P3)
- **Scope**: Hoàn thiện `AUD-16` (design tokens màu/bo góc), `AUD-17` (SEO, manifest maskable, version sync, doc sync) và rà soát 2 điểm `Needs Investigation` với chủ sản phẩm.
- **Files / Modules affected**:
  - `src/index.css`, `index.html`, `public/manifest.webmanifest`, `public/robots.txt`, `public/sitemap.xml`
  - `package.json`, `vite.config.ts`, `SPEC.md`, `README.md`
- **Implementation Strategy**:
  1. Chuẩn hóa radius (`rounded-xl`/`rounded-2xl`) và loại bỏ màu `indigo` lệch quy ước trong `Sidebar`, `ExamRoomView`, `SettingsView`.
  2. Thêm OG/Twitter meta tags, `canonical`, `robots.txt`, `sitemap.xml`; tạo icon `maskable` riêng có vùng đệm an toàn trong `manifest.webmanifest`.
  3. Inject `__APP_VERSION__` từ `package.json` vào `vite.config.ts` thay vì hardcode `'1.3.0'` trong `AppContext`; đồng bộ `SPEC.md`.
  4. Đối chiếu lại văn bản pháp lý (`DOC_TT_108_2026` / `CV 2262`) và quyết định sản phẩm về phần `explanation` 600 câu + chiến lược 18 Đề Mẫu.
- **Dependencies**: Phase E.
- **Risk Assessment**: Rất thấp.
- **Regression Tests**: Lighthouse PWA + SEO audit trên production preview, kiểm tra Chrome DevTools Manifest không còn warning.
- **Acceptance Criteria**:
  - Manifest hợp lệ 100% không có cảnh báo `any maskable`.
  - Meta OG hiển thị đầy đủ khi chia sẻ link; version app, `package.json`, và `SPEC.md` đồng nhất.

---

## 4. Next IDE Task Đề xuất Thực hiện Ngay

**Task ưu tiên số 1 (Phase A — Batch 1)**: Thiết lập `Vitest` + `fake-indexeddb` + `ESLint` + `AppErrorBoundary`, viết bộ unit test đầu tiên cho `src/services/examEngine.ts` và nâng cấp chiến lược precache/update của Service Worker (`vite-plugin-pwa` + `vercel.json` `Cache-Control`), sau đó chạy kiểm chứng offline thật trên `vite preview`.
