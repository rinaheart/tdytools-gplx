# REMEDIATION & REFINEMENT ROADMAP — TdyTools GPLX

> **Mục tiêu**: Lộ trình khắc phục toàn bộ phát hiện từ Audit theo thứ tự ưu tiên rủi ro kinh doanh & kỹ thuật (`P0 → P3`), chia thành 6 giai đoạn độc lập có thể triển khai, kiểm thử và nghiệm thu gọn gàng từng PR.  
> **Ràng buộc bất biến**: Bảo toàn 100% nội dung 600 câu hỏi Cục CSGT, quy chế chấm điểm (≥27/30 & không sai điểm liệt), golden snapshots, và tương thích ngược dữ liệu IndexedDB của người dùng hiện có.

---

## 1. Bảng Phân loại Ưu tiên (P0 / P1 / P2 / P3)

| Mức ưu tiên | Mục tiêu trọng tâm | Danh sách Findings |
|---|---|---|
| **P0 — Critical** | Ngăn crash trắng trang khi offline, an toàn cập nhật SW giữa bài thi, xử lý sai lệch tuyên bố độ phủ 18 Đề Mẫu | `AUD-01`, `AUD-02`, `AUD-03` *(đã hoàn tất — Phase A)* |
| **P1 — High** | Sửa lỗi nghiệp vụ & lưu trữ (câu bỏ trống, `activeSession`, Cram resume, `ExamView` timer), siết bảo mật `importBackup`, sửa visual bug & WCAG 2.2 AA, hoàn thiện phần test/CI còn lại, thêm URL Routing | `AUD-04`, `AUD-05`, `AUD-06`, `AUD-07`, `AUD-08` *(đã hoàn tất — Phase B)*, `AUD-10`, `AUD-11` *(đã hoàn tất — Phase C)*, `AUD-09`, `AUD-12`, `AUD-13` *(partially resolved — Batch 1–2B2, Phase B & Phase C tests)* |
| **P2 — Medium** | Tái cấu trúc chia tách `AppContext` & gỡ trùng lặp `ExamView`/`CramExamStage`, nâng cấp CSP & Vercel headers, chuẩn hóa Design System & UI copy | `AUD-14`, `AUD-15`, `AUD-16` *(gom trọn vẹn về Phase F: `AUD-16A` copy/jargon + `AUD-16B` design tokens)* |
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

> **Trạng thái Phase A**: **Completed (mã nguồn & kiểm thử cục bộ — 2026-12-21).** Toàn bộ nền tảng kiểm thử/lint/CI cơ bản (`Batch 1 → 2B3`) và 3 hạng mục **P0 (`AUD-01`, `AUD-02`, `AUD-03`)** đều đã đạt **PASS**. *(Còn lại ngoài phạm vi cục bộ: xác minh GitHub Actions runner thật, deploy Vercel Edge thật, và thiết bị Safari iOS / Android Chrome thật.)*

#### Tiến độ theo Batch trong Phase A

| Batch | Nội dung | Trạng thái | Bằng chứng |
|---|---|---|---|
| **Batch 1** | Vitest foundation, `examEngine` tests (31 tests), CI ban đầu | **Completed** | `docs/PHASE_A_BATCH_1_REPORT.md` |
| **Batch 2A** | Learning/Cram/IndexedDB/`attemptService` tests (75/75 PASS) | **Completed** | `docs/PHASE_A_BATCH_2A_REPORT.md` |
| **Batch 2B1** | Mở rộng IndexedDB tests & coverage (91/91 PASS) | **Completed** | `docs/PHASE_A_BATCH_2B1_REPORT.md` |
| **Batch 2B2** | ESLint baseline (0 errors, 8 warnings) & CI stabilization (11 bước, Bun `1.4.5`) | **Completed** | `docs/PHASE_A_BATCH_2B2_REPORT.md` |
| **Batch 2B3** | Audit documentation correction & roadmap synchronization | **Completed** | `docs/PHASE_A_BATCH_2B3_REPORT.md` |
| **AUD-01 (P0)** | SW precache manifest đầy đủ, offline fallback & `AppErrorBoundary` | **Completed (PASS)** | `docs/PHASE_A_AUD_01_REPORT.md` |
| **AUD-02 (P0)** | Controlled SW update, multi-tab exam continuity, safe cache cleanup & `vercel.json` `Cache-Control` | **Completed (PASS)** | `docs/PHASE_A_AUD_02_REPORT.md` |
| **AUD-03 (P0)** | Kiểm định độ phủ 18 đề mẫu (`341/600` câu, `14/60` điểm liệt) & sửa toàn bộ copy UI trung thực | **Completed (PASS)** | `docs/PHASE_A_AUD_03_REPORT.md` |

#### Kết quả xác minh Phase A (mới nhất sau `AUD-03`)
- **Vitest (`bun run test:coverage`)**: **12/12 test files, 129/129 tests PASS**.
- **Service Coverage (`src/services/**/*.ts`)**: **100% statements/lines (`861/861`)**, **100% functions (`33/33`)**, **96.68% branches (`292/302`)**.
- **ESLint (`bun run lint`)**: **0 errors, 8 warnings** (`7 react-hooks/exhaustive-deps`, `1 react-refresh/only-export-components` — giữ nguyên baseline).
- **CI workflow (`.github/workflows/ci.yml`)**: **11 bước**, Bun pin **`1.4.5`**, Node **`22`**, Python **`'3.11'`**. *Giới hạn lịch sử giữ nguyên: chưa có bằng chứng chạy thành công trên GitHub Actions runner thật.*
- **Python validation & fixtures**: Invariants **10/10 PASS**, golden fixtures **6/6 PASS**.
- **Production build (`bun run build`)**: PASS (`5.78s`, `vite v6.4.6`; cảnh báo `vendor` chunk **`548.06 kB` > 500 kB**).
- **Browser QA (Headless Chromium trên `dist/`)**: Đã xác minh offline/Cram-120/`AppErrorBoundary` (`AUD-01`), multi-tab controlled SW update 12/12 bước (`AUD-02`), và copy độ phủ `341/600` & `14/60` trên desktop/mobile (`AUD-03`).

- **Acceptance Criteria (đã đối chiếu đóng Phase A cục bộ)**:
  - Mở app lần đầu trên bản production → chuyển Offline → mở toàn bộ views kể cả Cram-120 không crash trắng trang (`AUD-01` **PASS**).
  - Deploy bản mới không làm gián đoạn tab đang thi dở và không xóa mất chunk cũ đang dùng (`AUD-02` **PASS**).
  - Mô tả UI của bộ 18 đề mẫu khớp 100% độ phủ thực tế `341/600` và `14/60` (`AUD-03` **PASS**).
  - *Còn mở ở hạ tầng ngoài container*: Xác nhận CI xanh trên GitHub Actions runner thật, `vercel.json` trên Vercel Edge thật, và thiết bị Safari iOS / Android Chrome thật.

---

### Phase B — Tính toàn vẹn Dữ liệu, Logic Nghiệp vụ & Bảo mật Backup (P1)

> **Trạng thái Phase B**: **Completed (PASS — mã nguồn, kiểm thử & Browser QA cục bộ — 2026-12-21).** Toàn bộ 5 hạng mục **P1 (`AUD-04`, `AUD-05`, `AUD-06`, `AUD-07`, `AUD-08`)** và Phase 5 Integration / Browser QA đều đã đạt **PASS**. Báo cáo tổng kết: **`docs/PHASE_B_FINAL_REPORT.md`**.

#### Tiến độ trong Phase B

| Finding | Nội dung | Trạng thái | Bằng chứng |
|---|---|---|---|
| **AUD-04 (P1)** | Đưa câu hỏi bỏ trống (thường & điểm liệt) vào Review Queue mà không tạo `AttemptRecord` giả, bảo toàn Dexie schema v3 & semantics chấm thi | **Completed (PASS)** | `docs/PHASE_B_AUD_04_REPORT.md` |
| **AUD-05 (P1)** | `saveActiveSession` nguyên tử & tuần tự hóa, khôi phục đa bản ghi legacy, xử lý `QuotaExceededError`/lỗi `initDb()`, submit idempotency & conflict detection | **Completed (PASS)** | `docs/PHASE_B_AUD_05_REPORT.md` |
| **AUD-06 (P1)** | Sửa timer `ExamView` tách `submitExam` qua ref & `examTimer` controller để không reset `setInterval` | **Completed (PASS)** | `docs/PHASE_B_AUD_06_REPORT.md` |
| **AUD-07 (P1)** | Sửa `CramDrillStage` resume `critical-repair`, sync `isPaused`/timing ref ở `CramExamStage` & `Cram120Container`, tôn trọng `profile.criticalMistakeFails` | **Completed (PASS)** | `docs/PHASE_B_AUD_07_REPORT.md` |
| **AUD-08 (P1)** | Tách `backupService.ts` strict validator + chặn prototype pollution + atomic import/export + guard `file.size <= 5 MiB` trước khi đọc tại `SettingsView.tsx` | **Completed (PASS)** | `docs/PHASE_B_AUD_08_REPORT.md` |
| **Phase 5 & Final** | Integration test toàn Phase B, Browser QA (1440×900, 390×844, 360×800), Quality Gates tổng hợp | **Completed (PASS)** | `docs/PHASE_B_FINAL_REPORT.md` |

- **Kết quả xác minh cuối Phase B**: Vitest **15/15 files, 168/168 tests PASS**; `src/services/`: **99.63% Stmts/Lines (`2171/2179`), 98.06% Branches (`810/826`), 100% Funcs (`69/69`)** (`backupService.ts`: **99.25% Stmts/Lines, 99.03% Branches, 100% Funcs**); ESLint **0 errors, 2 warnings** *(giảm từ 8 xuống 2, đã xử lý sạch 6/6 warnings của Cram trong `AUD-07`)*; Build **PASS (`5.61s`)**; Python invariants **10/10**; Golden fixtures **6/6**; Browser QA (`1440×900`, `390×844`, `360×800`): **PASS, 0 console errors, 0 horizontal overflow**.
- **Scope**: Sửa triệt để `AUD-04`, `AUD-05`, `AUD-06` (timer fix nhanh), `AUD-07`, `AUD-08`.
- **Files / Modules affected**:
  - `src/services/attemptService.ts`, `src/services/examEngine.ts`, `src/services/backupService.ts` (mới)
  - `src/context/AppContext.tsx`, `src/components/SettingsView.tsx`
  - `src/components/ExamView.tsx`, `src/features/cram/Cram120Container.tsx`, `src/features/cram/stages/CramDrillStage.tsx`, `src/features/cram/stages/CramExamStage.tsx`
- **Implementation Strategy**:
  1. Tách `exportBackup`/`importBackup` ra `src/services/backupService.ts` với strict schema validator + whitelist thuộc tính + atomic Dexie transaction; kiểm tra `file.size` trước khi `readAsText` tại `SettingsView`.
  2. ~~Cập nhật `submitExamAtomically` ghi nhận câu bỏ trống vào `db.progress` (`status: 'review'`).~~ *(Đã hoàn tất trong `AUD-04` với `unansweredCount?`/`lastUnansweredAt?`, không tạo `AttemptRecord` giả.)*
  3. Đảm bảo `saveActiveSession` xóa session cũ trong cùng transaction, bắt lỗi `QuotaExceededError` & lỗi `initDb()` có thông báo toast.
  4. Sửa `CramDrillStage` khởi tạo từ `criticalRepairRemainingIds`, sửa `CramExamStage` sync `isPaused` vào ref, sửa `ExamView` timer dùng ref cho `submitExam`, sửa `evaluateExam` tôn trọng `profile.criticalMistakeFails`.
  5. **ESLint warnings gắn kèm khi refactor lifecycle/hooks (6/8 warnings — không tạo task riêng chỉ để xóa warning)**:
     - `Cram120Container.tsx:77` (`react-hooks/exhaustive-deps`: `localExams`)
     - `Cram120Container.tsx:161` (`react-hooks/exhaustive-deps`: `handleSessionExpired`)
     - `CramExamStage.tsx:60` (`react-hooks/exhaustive-deps`: `session.activeCramExam`)
     - `CramExamStage.tsx:96` (`react-hooks/exhaustive-deps`: `initialDraft`, `onPersistDraft`, `session.activeCramExam`)
     - `CramExamStage.tsx:160` (`react-hooks/exhaustive-deps`: `computeActiveElapsedSeconds`, `executeSubmit`)
     - `CramExamStage.tsx:277` (`react-hooks/exhaustive-deps`: `handleSelectOption`, `handleToggleFlag`, `navigateToQuestion`)
- **Dependencies**: Nền tảng Vitest + `fake-indexeddb` (Batch 1–2B2) + hoàn tất Phase A P0.
- **Risk Assessment**: Thấp — mọi thay đổi đều có unit test bao phủ trực tiếp và giữ nguyên schema Dexie v3.
- **Regression Tests**: Unit test cho câu điểm liệt bỏ trống → xuất hiện trong `ReviewQueueView` *(đã có trong `AUD-04`)*; test tạo 2 đề liên tiếp + reload; test fuzzing 10 mẫu JSON backup độc hại/hỏng; test resume `critical-repair` sau reload.
- **Acceptance Criteria**:
  - 0 trường hợp mất dữ liệu hoặc crash khi import JSON lỗi/file >5 MB.
  - `setInterval` trong `ExamView` chỉ khởi tạo 1 lần/phiên thi dù click 30 câu liên tiếp.
  - Coverage `src/services/*` ≥ 85%.

---

### Phase C — Accessibility (WCAG 2.2 AA), Mobile UX & Sửa lỗi Hiển thị (P1)

> **Trạng thái Phase C**: **Completed (PASS — mã nguồn, kiểm thử & Browser QA cục bộ — 2026-12-21).** Toàn bộ 2 hạng mục **P1 (`AUD-10`, `AUD-11`)** đã đạt **PASS**. Báo cáo tổng kết: **`docs/PHASE_C_FINAL_REPORT.md`**.  
> **Ghi chú phân loại lại `AUD-16`**: Phần copy/jargon (`AUD-16`, xếp hạng P2) trước đây bị tách không nhất quán giữa Phase C và Phase F; đã được **gom trọn vẹn về Phase F (P2)** và không triển khai trong Phase C.

#### Tiến độ trong Phase C

| Finding | Nội dung | Trạng thái | Bằng chứng |
|---|---|---|---|
| **AUD-10 (P1)** | Primitive `<AccessibleDialog>` (native `<dialog>` + `dialogManager` focus trap, return focus, scroll lock, Esc close) cho 7/7 modal; hợp nhất đúng 1 `<h1>` tại `ExamRoomView.tsx`; ARIA live regions cho phản hồi đáp án, tìm kiếm, Cram pause/resume & mốc cảnh báo giờ thi (`5p`/`1p`/`hết giờ`) | **Completed (PASS)** | `docs/PHASE_C_AUD_10_REPORT.md` |
| **AUD-11 (P1)** | Sửa tràn tab phiếu câu hỏi (`ExamSheetFilterTabs` dùng chung cho `ExamView` & `CramExamStage` + điều hướng phím mũi tên WAI-ARIA); Desktop Focus Mode ẩn/hiện Sidebar khi thi không mất trạng thái; chuẩn hóa 100% touch target chính `≥ 44×44px` trên mobile; hiển thị `%` chương trên mobile Dashboard; khôi phục `currentIndex` theo bộ lọc qua `practicePosition.ts` (`sessionStorage`, giữ nguyên Dexie schema v3) | **Completed (PASS)** | `docs/PHASE_C_AUD_11_REPORT.md` |
| **Phase C Final** | Quality Gates tổng hợp, Browser QA (`1440×900`, `390×844`, `360×800`, Light & Dark mode), đề xuất phân loại lại `AUD-16` | **Completed (PASS)** | `docs/PHASE_C_FINAL_REPORT.md` |

- **Kết quả xác minh cuối Phase C**: Vitest **18/18 files, 183/183 tests PASS** (`+15` tests: `8` `dialogManager`, `3` `examLiveAnnouncement`, `4` `practicePosition`); `src/services/`: **99.63% Stmts/Lines, 98.06% Branches, 100% Funcs**; ESLint **0 errors, 2 warnings**; TypeScript **0 errors**; Build **PASS (`5.61s`)**; Python invariants **10/10**; Golden fixtures **6/6**; Browser QA (`1440×900`, `390×844`, `360×800`, Light & Dark): **PASS** (`7/7` modal focus trap + return focus, `ExamRoomView` `h1 === 1`, `0` tab overflow, `0` horizontal overflow, `0` primary mobile targets `< 44×44px`, `0` console/page errors).
- **Files / Modules affected**:
  - Mới: `src/components/ui/AccessibleDialog.tsx`, `src/components/ui/ExamSheetFilterTabs.tsx`, `src/hooks/useMediaQuery.ts`, `src/utils/dialogManager.ts`, `src/utils/examLiveAnnouncement.ts`, `src/utils/practicePosition.ts` (+ 3 file unit test tương ứng)
  - Cập nhật: `src/App.tsx`, `src/utils/quizUx.ts`, `src/components/Sidebar.tsx`, `src/components/Dashboard.tsx`, `src/components/ExamView.tsx`, `src/components/ExamRoomView.tsx`, `src/components/PracticeView.tsx`, `src/components/ReviewQueueView.tsx`, `src/components/QuestionCard.tsx`, `src/components/SearchView.tsx`, `src/features/cram/Cram120Container.tsx`, `src/features/cram/stages/CramIntroModal.tsx`, `src/features/cram/stages/CramExamStage.tsx`
- **Acceptance Criteria (đã nghiệm thu PASS)**:
  - Nhấn `Tab` / `Shift+Tab` trong cả 7 modal không thoát ra nền phía sau; `Escape` đóng & trả focus chính xác về trigger (`7/7`).
  - `ExamRoomView` chỉ render đúng 1 `<h1>` trong DOM trên cả Desktop & Mobile.
  - 0 lỗi cắt chữ trên Exam Question Sheet (`1440px`, `390px`, `360px`); Focus Mode Desktop giữ nguyên tiến độ thi; 100% touch target chính trên mobile `≥ 44×44px`; giữ được vị trí `currentIndex` ôn tập theo bộ lọc khi đổi filter/tab.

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
  6. **ESLint warnings gắn kèm khi tách `AppContext` & chuẩn hóa domain helpers (2/8 warnings — không tạo task riêng chỉ để xóa warning)**:
     - `src/context/AppContext.tsx:568` (`react-refresh/only-export-components`: tách hook `useApp` khỏi component `AppProvider` khi chia Context)
     - `src/features/cram/stages/FailureAnalysisStage.tsx:45` (`react-hooks/exhaustive-deps`: `categoryNames` khi chuẩn hóa hằng số/repository)
- **Dependencies**: Phase A, B, C.
- **Risk Assessment**: Trung bình — thay đổi cấu trúc state & routing, đòi hỏi bộ test Phase A–C đã xanh đầy đủ.
- **Regression Tests**: Toàn bộ Vitest + Playwright E2E (đặc biệt test nút Back trình duyệt, F5 giữa trang ôn tập, F5 giữa phòng thi, kiểm tra 0 CSP error trên console).
- **Acceptance Criteria**:
  - `ExamView` & `CramExamStage` giảm ít nhất 40% mã trùng lặp; 0 circular dependencies.
  - Bấm Back trên trình duyệt/mobile điều hướng đúng lịch sử và có hộp thoại bảo vệ khi đang thi.
  - CSP production không còn `script-src 'unsafe-inline'`, 0 cảnh báo console.

---

### Phase F — Chuẩn hóa Design System, UI Copy, SEO & Hoàn thiện Vận hành (P2–P3)
- **Scope**: Triển khai trọn vẹn `AUD-16` (`AUD-16A` Việt hóa jargon kỹ thuật & đồng bộ nhãn điều khiển + `AUD-16B` chuẩn hóa design tokens màu/bo góc), `AUD-17` (SEO, manifest maskable, version sync, doc sync) và rà soát 2 điểm `Needs Investigation` với chủ sản phẩm.
- **Files / Modules affected**:
  - `src/index.css`, `index.html`, `public/manifest.webmanifest`, `public/robots.txt`, `public/sitemap.xml`
  - `src/components/Dashboard.tsx`, `src/components/SettingsView.tsx`, `src/components/Sidebar.tsx`, `src/components/ExamView.tsx`, `src/features/cram/stages/CramExamStage.tsx`, `CramResultStage.tsx`
  - `package.json`, `vite.config.ts`, `SPEC.md`, `README.md`
- **Implementation Strategy**:
  1. Việt hóa toàn bộ jargon kỹ thuật (`Blueprint`, `seeded RNG`, `Spaced Learning`, `B_2025_TRANSITION`) và đồng bộ nhãn điều khiển (`Câu tiếp`, `Phiếu câu hỏi`, `Tự động chuyển câu`) — `AUD-16A`.
  2. Chuẩn hóa radius (`rounded-xl`/`rounded-2xl`) và loại bỏ màu `indigo` lệch quy ước trong `Sidebar`, `ExamRoomView`, `SettingsView` — `AUD-16B`.
  3. Thêm OG/Twitter meta tags, `canonical`, `robots.txt`, `sitemap.xml`; tạo icon `maskable` riêng có vùng đệm an toàn trong `manifest.webmanifest`.
  4. Inject `__APP_VERSION__` từ `package.json` vào `vite.config.ts` thay vì hardcode `'1.3.0'` trong `AppContext`; đồng bộ `SPEC.md`.
  5. Đối chiếu lại văn bản pháp lý (`DOC_TT_108_2026` / `CV 2262`) và quyết định sản phẩm về phần `explanation` 600 câu + chiến lược 18 Đề Mẫu.
- **Dependencies**: Phase E.
- **Risk Assessment**: Rất thấp.
- **Regression Tests**: Lighthouse PWA + SEO audit trên production preview, kiểm tra Chrome DevTools Manifest không còn warning.
- **Acceptance Criteria**:
  - Manifest hợp lệ 100% không có cảnh báo `any maskable`.
  - Meta OG hiển thị đầy đủ khi chia sẻ link; version app, `package.json`, và `SPEC.md` đồng nhất.

---

## 4. Next IDE Task Đề xuất Thực hiện Ngay

Phase A (`Batch 1 → 2B3` + P0 `AUD-01`, `AUD-02`, `AUD-03`), **Phase B (`AUD-04`–`AUD-08`)** và **Phase C (`AUD-10` Accessibility + `AUD-11` Mobile UX & Visual Refinement)** đều đã **Completed (PASS)** ở phạm vi mã nguồn, kiểm thử và Browser QA cục bộ. Bước tiếp theo chuyển sang **Phase D — Tối ưu Hiệu năng Bundle, Font & Kho 318 Ảnh (P1 — `AUD-09`)**:

1. **Self-host Font (`SEC-06` / `AUD-09`)**: Gỡ render-blocking `@import` Google Fonts khỏi `src/index.css`, chuyển sang self-host `Be Vietnam Pro` cục bộ để loại bỏ external request và giảm FCP.
2. **Code-splitting & Tách `questions.json` (`AUD-09`)**: Lazy-load các view phụ và tách tải dữ liệu câu hỏi (`questionRepository.ts`) nhằm đưa initial JS đồng bộ từ **288 kB gzip → < 160 kB gzip** và hết cảnh báo `vendor` chunk > 500 kB (đồng bộ SW precache manifest).
3. **Tối ưu 318 ảnh PNG → WebP (`AUD-09`)**: Chuyển đổi 318 ảnh câu hỏi giảm ít nhất **60%** dung lượng (từ 36.09 MB) kèm manifest `width`/`height` chống CLS (`< 0.05`) và kiểm định trực quan độ sắc nét biển báo/sa hình.

*Ghi chú: `AUD-16` (chuẩn hóa UI copy/jargon + design tokens, P2) đã được gom trọn vẹn về **Phase F**. Đợt nâng cấp dependency hiện hữu (`vite`, `react`, `typescript`, `vitest`, `dexie`, `tailwindcss`, `fake-indexeddb`) nếu thực hiện cần tách thành task/PR riêng sau các bản sửa ưu tiên P1.*
