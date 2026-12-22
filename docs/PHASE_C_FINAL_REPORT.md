# PHASE C FINAL REPORT — Accessibility (AUD-10) & Mobile UX / Visual Refinement (AUD-11)

> **Repository**: `rinaheart/tdytools-gplx` (branch `main`)  
> **Phạm vi**: Phase C (`AUD-10` + `AUD-11`)  
> **Ngày hoàn tất**: `2026-12-21`  
> **Kết luận tổng thể**: **PASS**

---

## 1. Tổng quan Kết quả Phase C

Phase C hoàn tất toàn bộ hai hạng mục P1 theo kế hoạch checkpoint:

| Checkpoint | Hạng mục | Trạng thái | Báo cáo chi tiết |
|---|---|---|---|
| **Checkpoint 1** | **AUD-10** — Accessibility / WCAG 2.2 AA (`AccessibleDialog`, heading semantics, ARIA live regions) | **PASS** | `docs/PHASE_C_AUD_10_REPORT.md` |
| **Checkpoint 2** | **AUD-11** — Mobile UX & Visual Refinement (Exam Sheet tabs, Desktop Focus Mode, Touch target ≥ 44px, Mobile Dashboard `%`, khôi phục `currentIndex`) | **PASS** | `docs/PHASE_C_AUD_11_REPORT.md` |

---

## 2. Tóm tắt Kỹ thuật Đã Triển khai

### 2.1 AUD-10 — Accessibility / WCAG 2.2 AA
1. **`AccessibleDialog` dựa trên native HTML `<dialog>` (`.showModal()`) + `sharedDialogManager`**:
   - Chọn native `<dialog>` kết hợp `src/utils/dialogManager.ts` (không thêm dependency ngoài) để tận dụng Top Layer & inertness tự nhiên của trình duyệt, đồng thời khắc phục giới hạn thực tế: khóa focus vòng lặp `Tab` / `Shift+Tab` cho đầy đủ `button`, `a[href]`, `input`, `select`, `textarea`, `[tabindex]` (kể cả khi dialog không có phần tử focusable), ghi nhận `previousActiveElement` **trước** `showModal()` để trả focus chính xác về trigger ban đầu, khóa body scroll theo reference-count an toàn với nhiều dialog lồng nhau, và cleanup sạch khi unmount.
   - Đã audit toàn bộ modal/overlay trong codebase: chuyển đổi **7/7 dialog thực tế** sang `<AccessibleDialog>` (`ExamView` Submit Confirm, `ExamView` Mobile Question Sheet, `PracticeView` Grid Drawer, `QuestionCard` Image Zoom Lightbox, `CramIntroModal`, `Cram120Container` Exit Confirm, `CramExamStage` Submit Confirm). Giữ nguyên màn hình full-view tạm dừng (`Cram120Container` Pause View) và inline state không phải modal dialog.
2. **Heading Semantics**:
   - `ExamRoomView.tsx`: sử dụng `useMediaQuery('(min-width: 768px)')` để chỉ render **đúng 1 thẻ `<h1>`** duy nhất trong DOM trên mọi viewport (Desktop và Mobile, trên cả 3 tab `hub`, `sample`, `random`), không còn dùng CSS ẩn để che lỗi trùng lặp `<h1>`.
   - Rà soát cấu trúc heading các view chính (`Dashboard`, `PracticeView`, `ExamView`, `ReviewQueueView`, `SearchView`, `SettingsView`, `Cram120Container`) đảm bảo thứ bậc `h1 → h2 → h3` nhất quán.
3. **ARIA Live Regions**:
   - `QuestionCard.tsx`: vùng `role="status" aria-live="polite" aria-atomic="true"` thông báo phản hồi đúng/sai ngay khi người dùng chọn đáp án.
   - `ExamView.tsx` & `CramExamStage.tsx`: tách `src/utils/examLiveAnnouncement.ts` (`TimerMilestoneTracker`) chỉ phát thông báo theo mốc `5 phút` (`polite`), `1 phút` (`assertive`) và `hết giờ` (`assertive`), tuyệt đối không phát mỗi giây.
   - `SearchView.tsx` (debounced 350ms polite status) & `Cram120Container.tsx` (trạng thái tạm dừng/tiếp tục polite status).

### 2.2 AUD-11 — Mobile UX & Visual Refinement
1. **Exam Question Sheet (`ExamSheetFilterTabs.tsx`)**: Sửa dứt điểm lỗi tràn/cắt chữ tab `Tất cả / Chưa làm / Đánh dấu` ở cả `ExamView.tsx` và `CramExamStage.tsx`; bổ sung WAI-ARIA `tablist`/`tab` với điều hướng phím `ArrowLeft`/`ArrowRight`/`Home`/`End` độc lập với phím tắt chuyển câu hỏi (`quizUx.ts`).
2. **Desktop Focus Mode (`App.tsx`, `Sidebar.tsx`, `ExamView.tsx`)**: Mặc định ẩn Sidebar khi vào phòng thi Desktop để tối ưu vùng hiển thị câu hỏi/sa hình (`max-w-6xl`), có nút chuyển đổi rõ ràng `Hiện menu` ↔ `Tập trung` không làm mất đáp án, thời gian hay cờ đánh dấu, không ảnh hưởng trải nghiệm mobile.
3. **Mobile Touch Targets (≥ 44×44 CSS px)**: Chuẩn hóa toàn bộ điều khiển chính trên mobile (Header, Bottom Nav, Practice, Review, Search, Exam, Exam Sheet, Modal Close, Cram-120 HUD & tiles) đạt 100% `≥ 44×44 px` với `0` chồng lấn.
4. **Mobile Dashboard**: Hiển thị tỷ lệ `%` hoàn thành 6 chương học ngay trên màn hình mobile (`Dashboard.tsx`) trong cùng 1 hàng gọn gàng, bảo toàn nguyên vẹn công thức tính tiến độ.
5. **Khôi phục `currentIndex` khi ôn tập (`practicePosition.ts`)**: Lưu vị trí `{ questionId, index }` theo từng khóa bộ lọc chuẩn hóa vào `sessionStorage` (`gplx_ui_positions_v1`, tối đa 32 khóa, có fallback khi storage lỗi, **không đụng Dexie schema v3**). Khôi phục chính xác câu đang xem khi đổi filter hoặc chuyển tab ở cả `PracticeView` và `ReviewQueueView`, tự động clamp an toàn nếu danh sách thay đổi.

---

## 3. Quality Gates Tổng hợp cuối Phase C

| Quality Gate | Lệnh | Kết quả |
|---|---|---|
| Frozen install | `bun install --frozen-lockfile` | **PASS** (277 installs, 0 changes) |
| TypeScript | `bunx tsc -b` | **PASS** (`0` errors) |
| ESLint | `bun run lint` | **PASS** (`0` errors, `2` warnings baseline Phase B) |
| Vitest & Coverage | `bun run test:coverage` | **PASS** — **18/18 files, 183/183 tests PASS** (`+15` tests mới so với cuối Phase B: `8` `dialogManager`, `3` `examLiveAnnouncement`, `4` `practicePosition`). Coverage `src/services/`: **99.63%** Stmts/Lines, **98.06%** Branches, **100%** Funcs |
| Production build | `bun run build` | **PASS** (`5.61s`, `vite v6.4.6`) |
| Python dataset invariants | `python3 scripts/validate_dataset.py` | **PASS** (`10/10`) |
| Python golden fixtures | `python3 tests/test_golden_fixtures.py` | **PASS** (`6/6`) |

---

## 4. Browser QA Tổng hợp (`1440×900`, `390×844`, `360×800` — Light & Dark)

| Nhóm kiểm thử | Kết quả thực đo trên Headless Chromium |
|---|---|
| **7/7 Modal thực tế** | 100% `<dialog open aria-modal="true">`, có accessible name, focus vào trong khi mở, `body.style.overflow` khóa/khôi phục đúng, `0` focus escape qua `8 Tab + 8 Shift+Tab`, `Escape` đóng & trả focus về trigger (`7/7 focusReturned: true`). |
| **Heading Semantics** | `ExamRoomView` có đúng `1` `<h1>` ở Desktop & Mobile trên cả 3 tab (`hub`, `sample`, `random`). |
| **ARIA Live Regions** | Đã xác nhận vùng live cho phản hồi đáp án (`QuestionCard`), tìm kiếm (`SearchView`), tạm dừng/tiếp tục (`Cram120Container`), mốc cảnh báo giờ thi (`ExamView`, `CramExamStage`). |
| **Exam Sheet Tabs & Keyboard** | `0` text clipping (`clipped: false`) trên `1440px` (`93×44`), `390px` (`111×44`), `360px` (`101×44`); `ArrowRight`/`ArrowLeft`/`Home` chuyển tab mà không làm nhảy câu hỏi thi. |
| **Desktop Focus Mode (`1440×900`)** | Tự ẩn desktop `<aside>` khi vào phòng thi, toggle `Hiện menu` ↔ `Tập trung` bảo toàn 100% đáp án (`Đã làm: 1/30`) và cờ đánh dấu (`Đánh dấu (1)`), hoạt động sạch trên cả Light & Dark mode. |
| **Mobile Touch Targets & Overflow** | `390×844` và `360×800`: `0` horizontal overflow (`scrollWidth === innerWidth`), `0` nút chính dưới `44×44 px` (Header `3/3`, Bottom Nav `5/5`, Practice `21/21`, Review `4/4`, Search `135/135`, Exam `10/10`, Cram `5/5`, Sheet Close `44×44`, Sheet Tiles `≥ 46×44`), `0` overlaps. |
| **Mobile Dashboard `%`** | `6/6` chương hiển thị rõ tỷ lệ `%` và số câu ở cả `390×844` và `360×800`. |
| **Khôi phục `currentIndex`** | `PracticeView` (`Chương 1` ↔ `Chương 2` ↔ `Tổng quan`) và `ReviewQueueView` (`Danh sách ưu tiên` ↔ `Luyện tập trực tiếp`) khôi phục chính xác 100%. |
| **Console / Page Errors** | `0` console errors, `0` page errors xuyên suốt toàn bộ kịch bản. |

---

## 5. Ghi nhận Inconsistency của `AUD-16` & Đề xuất Phân loại lại

- **Vấn đề phát hiện trong tài liệu trước Phase C**:
  - Tại `docs/REMEDIATION_ROADMAP.md §1` và `docs/FULL_CODEBASE_AUDIT.md §3`, `AUD-16` (*UX / Copy & Design System*) được xếp loại **P2 — Medium** và gom ở **Phase F**.
  - Tuy nhiên tại `docs/REMEDIATION_ROADMAP.md §3 (Phase C)` và `§4 (Next IDE Task)`, một phần của `AUD-16` (*"phần copy rõ ràng: Việt hóa jargon kỹ thuật & đồng bộ nhãn"*) lại bị gộp vào **Phase C (P1)** trong khi phần design tokens màu/bo góc vẫn để ở **Phase F (P2)**.
- **Xử lý trong Phase C**: **Không triển khai `AUD-16`** trong Phase C theo đúng ranh giới phạm vi.
- **Đề xuất phân loại lại (đã đồng bộ trong `docs/REMEDIATION_ROADMAP.md`)**:
  - Tách rõ **Phase C** chỉ gồm các hạng mục **P1** (`AUD-10` Accessibility & `AUD-11` Mobile UX/Visual Refinement).
  - Gom trọn vẹn `AUD-16` về **Phase F (P2)** (hoặc tách thành 2 sub-items cùng nằm trong Phase F: `AUD-16A` chuẩn hóa copy/Việt hóa jargon và `AUD-16B` chuẩn hóa design tokens màu/radius) để tránh chia cắt ownership giữa P1 và P2.

---

## 6. Rủi ro còn lại & Giới hạn môi trường

1. **Thiết bị & trình đọc màn hình vật lý**: Browser QA thực hiện trên Headless Chromium trong container Linux; chưa có kiểm thử thủ công trực tiếp trên **VoiceOver (iOS Safari)**, **TalkBack (Android Chrome)** và **NVDA (Windows)** để xác nhận cách đọc thực tế các ảnh biển báo/sa hình.
2. **Chưa chạy CI trên GitHub Actions runner thật** trong phiên này (không thực hiện commit/push theo quy trình).
3. **2 ESLint warnings pre-existing** (`AppContext.tsx:624` `react-refresh/only-export-components`, `FailureAnalysisStage.tsx:45` `react-hooks/exhaustive-deps`) vẫn giữ nguyên theo kế hoạch giải quyết ở Phase E (`AUD-15`).
4. **Cảnh báo kích thước chunk `vendor` (`548.56 kB > 500 kB`)**: thuộc phạm vi tối ưu bundle của Phase D (`AUD-09`), không thay đổi trong Phase C.
