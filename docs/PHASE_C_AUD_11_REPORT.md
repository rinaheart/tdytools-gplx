# PHASE C — AUD-11 REPORT: Mobile UX, Responsive Layout & Visual Refinement

> **Repository**: `rinaheart/tdytools-gplx` (branch `main`)  
> **Checkpoint**: Phase C / `AUD-11` (P1 — UI/UX & Mobile)  
> **Ngày hoàn tất**: `2026-12-21`  
> **Kết luận Checkpoint**: **PASS** (100% Quality Gates + Real Browser QA trên `1440×900`, `390×844`, `360×800` Light & Dark mode)

---

## 1. Tóm tắt Audit & Root Causes

| Hạng mục | Thực trạng trước Phase C | Root Cause | Giải pháp đã triển khai |
|---|---|---|---|
| **4.1 Exam Question Sheet** (`ExamView.tsx`, `CramExamStage.tsx`) | Tab `"Chưa làm (30)"` bị tràn/cắt chữ (`scrollW: 87 > clientW: 86`) trong cột hẹp `273px` trên Desktop; logic 3 tab lặp ở 2 nơi và thiếu điều hướng phím mũi tên chuẩn WAI-ARIA. | Dùng `grid-cols-3` + nhãn dài 1 dòng `whitespace-nowrap` trong container hẹp; sự kiện phím mũi tên của phòng thi (`isShortcutBlocked`) chưa miễn trừ `[role="tablist"]`. | Tạo component dùng chung `ExamSheetFilterTabs.tsx` với `role="tablist"` / `role="tab"`, bố cục 2 dòng gọn (nhãn + bộ đếm `tabular-nums`), `min-h-[44px] min-w-0`, điều hướng `ArrowLeft`/`ArrowRight`/`Home`/`End` (có `e.preventDefault()`); cập nhật `isShortcutBlocked` bỏ qua `defaultPrevented` & phím điều hướng trong `[role="tablist"]`. |
| **4.2 Focus Mode khi thi Desktop** (`App.tsx`, `Sidebar.tsx`, `ExamView.tsx`) | Desktop luôn render Sidebar bên trái khi đang làm bài thi 30 câu, chiếm không gian ngang của câu hỏi + ảnh sa hình và gây phân tâm. | `App.tsx` chưa có trạng thái Focus Mode cho màn `exam`; `Sidebar.tsx` chỉ ẩn bottom nav trên mobile chứ chưa thu gọn desktop `<aside>`. | Bổ sung `desktopExamSidebarVisible` tại `App.tsx` (mặc định `false` khi `currentView === 'exam'`, tự reset khi rời phòng thi), truyền `isFocusModeHidden` tới `Sidebar` để bỏ khỏi DOM (không để lại link ẩn nhận focus), mở rộng `<main>` lên `max-w-6xl`, và thêm nút toggle rõ ràng (`Hiện menu` / `Tập trung`, `aria-expanded`) ngay header `ExamView` mà không tác động `activeSession`. |
| **4.3 Touch Target Mobile (≥ 44×44 CSS px)** | Nhiều nút chính trên mobile `360px` / `390px` chỉ cao/rộng `32–40px` (Mobile header, Flag/Bookmark, Practice pills & Mục lục, ExamView thoát/auto-advance, ReviewQueue tabs, Search clear, Cram HUD & sheet tiles). | Padding nhỏ (`p-1.5`, `py-1.5`) và không khóa `min-h-[44px]` / `min-w-[44px]` trên vùng bấm thực tế. | Nâng toàn bộ nút thao tác chính đạt tối thiểu `44×44 CSS px` tại `Sidebar.tsx`, `App.tsx`, `ExamView.tsx`, `ExamSheetFilterTabs.tsx`, `CramExamStage.tsx`, `Cram120Container.tsx`, `QuestionCard.tsx`, `PracticeView.tsx`, `ReviewQueueView.tsx`, `ExamRoomView.tsx`, `SearchView.tsx` mà không làm vỡ bố cục hay chồng lấn vùng chạm. |
| **4.4 Mobile Dashboard (% hoàn thành chương)** (`Dashboard.tsx`) | Tỷ lệ `%` hoàn thành từng chương bị ẩn hoàn toàn trên màn hình `< 640px`. | Class `hidden sm:block` đặt trên khối hiển thị `{percent}%` + `{chMastered}/{ch.totalQuestions}`. | Gỡ `hidden sm:block`, hiển thị `{percent}%` + `{chMastered}/{ch.totalQuestions}` (`tabular-nums`, `shrink-0`) trên cùng 1 hàng của mỗi thẻ chương cho cả mobile và desktop; giữ nguyên 100% logic tính tiến độ `chMastered / ch.totalQuestions`. |
| **4.5 Khôi phục `currentIndex` khi ôn tập** (`PracticeView.tsx`, `ReviewQueueView.tsx`) | Đổi bộ lọc chương/trạng thái hoặc chuyển tab rời khỏi `PracticeView` / `ReviewQueueView` luôn reset `currentIndex` về `0`. | Chỉ lưu `currentIndex` trong React `useState(0)` cục bộ và gọi cứng `setCurrentIndex(0)` ở các nút bộ lọc. | Tạo module thuần `src/utils/practicePosition.ts` (`getPracticeFilterKey`, `getReviewFilterKey`, `resolveRestoredIndex`, `createPositionStore`, `practicePositionStore`) lưu cặp `{ questionId, index }` theo từng canonical filter key vào `sessionStorage` (`gplx_ui_positions_v1`, giới hạn tối đa 32 khóa, có memory fallback, **không thay đổi Dexie schema v3**). Khi khôi phục, ưu tiên khớp chính xác `questionId` và clamp an toàn vào `[0, length - 1]` nếu câu cũ rời khỏi bộ lọc. |

---

## 2. Danh sách File Tạo mới & Cập nhật (AUD-11)

### Tạo mới
- `src/utils/practicePosition.ts` — Bộ quản lý & khôi phục vị trí câu hỏi theo bộ lọc (pure logic + `sessionStorage` có giới hạn & fallback).
- `src/utils/__tests__/practicePosition.test.ts` — 4 unit tests kiểm định cô lập khóa bộ lọc, khớp chính xác `questionId` khi danh sách dịch chuyển, clamp an toàn khi phần tử biến mất/rỗng và fallback khi storage lỗi.
- `src/components/ui/ExamSheetFilterTabs.tsx` — Component tab lọc phiếu câu hỏi (`Tất cả`, `Chưa làm`, `Đánh dấu`) chuẩn WAI-ARIA `tablist`/`tab` dùng chung cho `ExamView` và `CramExamStage`.

### Cập nhật
- `src/utils/quizUx.ts` — Chặn global exam shortcut khi `event.defaultPrevented` hoặc khi phím điều hướng đang ở trong `[role="tablist"]`.
- `src/App.tsx` — Desktop Focus Mode state (`desktopExamSidebarVisible`), mở rộng vùng `<main>` khi thi Desktop, nâng nút banner resume/alert lên `min-h-[44px]`.
- `src/components/Sidebar.tsx` — Hỗ trợ `isFocusModeHidden` ẩn `<aside>` khi thi Desktop; chuẩn hóa mobile top bar `h-14` với các nút `≥ 44×44px`.
- `src/components/ExamView.tsx` — Dùng `<ExamSheetFilterTabs>`, thêm nút toggle Desktop Focus Mode (`Hiện menu` / `Tập trung`), chuẩn hóa touch target nút thoát & switch `autoAdvance`.
- `src/features/cram/stages/CramExamStage.tsx` — Dùng `<ExamSheetFilterTabs>`, chuẩn hóa `autoAdvance` switch (`min-h-[44px]`) và mobile sheet tiles (`h-11 lg:h-10`).
- `src/features/cram/Cram120Container.tsx` — Chuẩn hóa nút Pause/Exit HUD (`min-w-[44px] min-h-[44px]`) và nút Resume (`min-h-[44px]`).
- `src/components/Dashboard.tsx` — Hiển thị `%` hoàn thành 6 chương học ngay trên mobile Dashboard (không tăng chiều cao hàng).
- `src/components/QuestionCard.tsx` — Nâng nút Flag và Bookmark lên `min-h-[44px] min-w-[44px]`.
- `src/components/PracticeView.tsx` — Tích hợp `practicePositionStore` theo `filterKey` (khôi phục vị trí khi đổi filter hoặc chuyển tab); nâng nút `Mục lục` và các nút lọc trạng thái lên `min-h-[44px]`.
- `src/components/ReviewQueueView.tsx` — Tích hợp `practicePositionStore` (`getReviewFilterKey`) khôi phục vị trí khi chuyển tab `Danh sách ưu tiên` ↔ `Luyện tập trực tiếp` hoặc đổi bộ lọc; nâng tabs & nút lọc lên `min-h-[44px]`.
- `src/components/ExamRoomView.tsx` — Nâng nút hành động lịch sử thi (`Xem lại bài làm`, `Thi đề khác`) lên `min-h-[44px]`.
- `src/components/SearchView.tsx` — Nâng nút xóa từ khóa tìm kiếm lên `min-w-[44px] min-h-[44px]`.

---

## 3. Kết quả Quality Gates (sau hoàn tất AUD-11)

| Quality Gate | Lệnh | Kết quả |
|---|---|---|
| Frozen install | `bun install --frozen-lockfile` | **PASS** (277 installs, no changes) |
| TypeScript | `bunx tsc -b` | **PASS** (0 errors) |
| ESLint | `bun run lint` | **PASS** (0 errors, 2 warnings pre-existing) |
| Vitest + Coverage | `bun run test:coverage` | **PASS** — **18/18 files, 183/183 tests PASS** (`src/services/`: **99.63%** Stmts/Lines, **98.06%** Branches, **100%** Funcs) |
| Production build | `bun run build` | **PASS** (`5.61s`, `vite v6.4.6`) |
| Dataset invariants | `python3 scripts/validate_dataset.py` | **PASS** (10/10 invariants) |
| Golden fixtures | `python3 tests/test_golden_fixtures.py` | **PASS** (6/6 fixtures) |

---

## 4. Kết quả Browser QA (Headless Chromium / Playwright CLI)

Chạy kiểm thử trực tiếp trên bản chạy thực (`http://localhost:3000`) qua **3 viewport** (`1440×900`, `390×844`, `360×800`), **Light Mode & Dark Mode**, kiểm tra trực quan ảnh chụp màn hình và đo `getBoundingClientRect()`:

### 4.1 Desktop `1440×900` (Light & Dark Mode)
- **Focus Mode**: Vào phòng thi từ Dashboard/Phòng thi tự ẩn `aside[aria-label="Thanh điều hướng bên trái"]` (`count === 0`). Chọn đáp án câu 1 + gắn cờ (`Đã làm: 1/30`, `Đánh dấu (1)`), bấm `Hiện menu` → Sidebar hiện (`count === 1`) và giữ nguyên 100% đáp án & cờ. Chuyển Dark Mode (`html.dark`), bấm `Tập trung` → Sidebar ẩn lại (`count === 0`), đáp án & cờ vẫn giữ nguyên.
- **Exam Question Sheet Tabs & Keyboard**:
  - `scrollWidth: 1440 === innerWidth: 1440` (0 horizontal overflow).
  - Cả 3 tab (`Tất cả (30)`, `Chưa làm (30)`, `Đánh dấu (0)`): kích thước `93×44 px`, `clipped: false`.
  - Nhấn `ArrowRight` / `ArrowRight` / `Home` trên `[role="tablist"]` chuyển đúng `aria-selected="true"` qua từng tab mà **không** làm nhảy câu hỏi đang thi (`questionUnchangedOnTabKey: true`).
- **Khôi phục `currentIndex`**:
  - `PracticeView`: `Chương 1` → `Câu 5/180` → chuyển `Chương 2` → `Câu 3/25` → quay lại `Chương 1` khôi phục `Câu 5/180` → sang `Tổng quan` và quay lại `Ôn tập` vẫn giữ `Câu 5/180` → chuyển lại `Chương 2` khôi phục `Câu 3/25` (`5/5 PASS`).
  - `ReviewQueueView`: bật `Kèm điểm liệt chưa học` → vào `Luyện tập trực tiếp` đi tới `4 / 60` → sang `Danh sách ưu tiên` → quay lại `Luyện tập trực tiếp` khôi phục đúng `4 / 60` (`PASS`).

### 4.2 Mobile `390×844` & Narrow Mobile `360×800` (Light & Dark Mode)
- **Horizontal Overflow**: `scrollWidth === innerWidth` trên **100%** các màn hình (`Dashboard`, `Practice`, `Review`, `Search`, `Exam`, `Exam Sheet Dialog`, `Cram-120`, cả Light & Dark mode) ở cả `390px` và `360px`.
- **Mobile Dashboard**: Cả `6/6` chương hiển thị rõ tỷ lệ `%` (`0%` + `0/180`, ..., `0%` + `0/115`), kiểm tra trực quan ảnh chụp `360×800` không cắt chữ và không tăng chiều cao thẻ.
- **Mobile Exam Question Sheet (`390×844` & `360×800`)**:
  - `390×844`: 3 tab `111×44 px` (`clipped: false`), nút đóng `44×44 px`, tile nhỏ nhất `51×44 px`, `dlgOverflowX: false`.
  - `360×800`: 3 tab `101×44 px` (`clipped: false`), nút đóng `44×44 px`, tile nhỏ nhất `46×44 px`, `dlgOverflowX: false`, kiểm tra trực quan ảnh chụp `360×800` sắc nét, rõ trạng thái đang chọn.
- **Mobile Touch Targets (`>= 44×44 CSS px`) & Overlap**:
  - Mobile Header (`3/3`), Bottom Nav (`5/5`), Practice (`21/21`), Review (`4/4`), Search (`135/135`), Exam Main (`10/10`), Cram-120 HUD (`5/5`): **`0` nút dưới `44×44 px`, `0` vùng chạm chồng lấn (`overlaps: 0`)** ở cả `390×844` và `360×800`.
- **Console / Page Errors**: `0` console errors, `0` page errors.

---

## 5. Phạm vi bảo toàn & Giới hạn

- **Không thay đổi**: Dexie schema v3 (`GplxDatabase_v1`), dataset 600 câu / 60 điểm liệt, ma trận đề / logic chấm điểm (`B_2025_TRANSITION`), semantics `AUD-04`–`AUD-08`, và không triển khai `AUD-16` (copy/jargon).
- **Giới hạn môi trường**: Kiểm thử trên Headless Chromium trong container (chưa kiểm thử vật lý trên Safari iOS / Android Chrome thật).
