# PHASE C — AUD-10 REPORT: Accessibility / WCAG 2.2 AA

- **Hạng mục**: AUD-10 (Accessibility / WCAG 2.2 AA)
- **Nhánh**: `main`
- **Trạng thái**: **PASS** (Unit/Integration Tests + Quality Gates + Real Browser Playwright QA đều PASS)

---

## 1. Audit thực tế trên source code `main` (trước khi sửa)

### 1.1. Kiểm kê toàn bộ Modal / Dialog callsites
Audit trực tiếp toàn bộ `src/` xác nhận chính xác **7 modal/dialog thực sự trên 6 file** (không tính các inline confirmation / banner không phải dialog):

| # | File | Modal / Dialog | Trigger | Trước AUD-10 |
|---|---|---|---|---|
| 1 | `src/components/ExamView.tsx` | Mobile Exam Question Sheet Drawer (`showSheetDrawer`) | Nút `"Xem phiếu trả lời trắc nghiệm"` | `<div role="dialog">` thủ công, không có focus trap, không khóa scroll, không trả focus |
| 2 | `src/components/ExamView.tsx` | Exam Submit Confirmation (`showSubmitModal`) | Nút `"Nộp bài thi"` | `<div role="dialog">` thủ công, có `window` Esc riêng, không có focus trap / return focus |
| 3 | `src/components/PracticeView.tsx` | Practice Question Grid Drawer (`showGridDrawer`) | Nút `"Mở lưới danh sách câu hỏi"` | `<div role="dialog">` thủ công, không có focus trap / scroll lock / return focus |
| 4 | `src/components/QuestionCard.tsx` | Image Zoom Lightbox (`isZoomed && imgSrc`) | Nút `"Xem ảnh phóng to"` | `<div role="dialog">` thủ công, có `window` Esc riêng, không có focus trap / return focus |
| 5 | `src/features/cram/stages/CramIntroModal.tsx` | Cram-120 Intro Modal (`showCramIntro`) | Nút `"Bắt đầu ôn 120 phút"` | `<div role="dialog">` thủ công, không có focus trap / scroll lock / return focus |
| 6 | `src/features/cram/Cram120Container.tsx` | Cram-120 Exit / Abandon Confirm (`showExitConfirm`) | Nút `"Tùy chọn thoát lộ trình cấp tốc"` | `<div role="dialog">` thủ công, không có focus trap / scroll lock / return focus |
| 7 | `src/features/cram/stages/CramExamStage.tsx` | Cram Exam Submit Confirm (`showSubmitConfirm`) | Nút `"Nộp bài"` (khi còn câu chưa làm) | `<div role="dialog">` thủ công, không có focus trap / scroll lock / return focus |

Các component **không phải dialog** (giữ nguyên ngữ nghĩa hiện có, không chuyển đổi máy móc):
- `src/components/SettingsView.tsx` (inline reset confirmation nằm trực tiếp trong card cài đặt)
- `src/components/SwUpdateBanner.tsx` (status banner góc màn hình)
- `src/App.tsx` (storage alert banner và active exam resume bar)
- `src/features/cram/Cram120Container.tsx` (inline paused notice banner)

### 1.2. Audit Heading Semantics
- **Root cause nghiêm trọng nhất**: `src/components/ExamRoomView.tsx` render **đồng thời hai `<h1>`** trong DOM — một cho mobile selector hub (`md:hidden`) và một cho khối đề ngẫu nhiên (`hidden md:block`), chỉ ẩn bằng CSS thay vì render có điều kiện. Khi mobile mở chế độ `18 Đề Mẫu` (`FixedExamsView`), DOM tiếp tục tồn tại song song `<h1>` của `FixedExamsView` và `<h1>` bị ẩn bằng CSS của khối random exam.
- **Audit các view khác**:
  - `Dashboard.tsx`, `PracticeView.tsx`, `ExamResultView.tsx`, `ReviewQueueView.tsx`, `FixedExamsView.tsx`, `SearchView.tsx`, `SettingsView.tsx`, `Cram120Container.tsx`: đều có đúng 1 `<h1>` với phân cấp `h1 -> h2 -> h3` hợp lý.
  - `ExamView.tsx`: trạng thái active có đúng 1 `<h1>`; nhánh fallback empty-session trước đó chưa có `<h1>` đã được bổ sung.

### 1.3. Audit ARIA Live Regions
- `QuestionCard.tsx`: hộp phản hồi đúng/sai chưa gắn `role="status" aria-live="polite" aria-atomic="true"`, nên trình đọc màn hình không nhận được thông báo ngay khi chọn đáp án ở chế độ ôn tập.
- `ExamView.tsx`, `CramExamStage.tsx`, `Cram120Container.tsx`: bộ đếm ngược không có cơ chế thông báo mốc thời gian quan trọng cho trình đọc màn hình (và cần tránh tuyệt đối việc gắn `aria-live` trực tiếp lên đồng hồ gây spam mỗi giây).
- `SearchView.tsx`: số lượng kết quả tìm kiếm thay đổi theo bộ lọc/từ khóa chưa có live region lịch sự có debounce.

---

## 2. Thiết kế & Quyết định kỹ thuật

### 2.1. Quyết định sử dụng Native HTML `<dialog>` + Pure Focus/Stack Manager
- Đánh giá native `<dialog>` với `.showModal()`:
  - Cung cấp **Top Layer** thực thụ và **native inertness** chặn mọi tương tác chuột/bàn phím/screen reader với nội dung nền phía sau mà không cần thêm dependency mới.
  - Tuy nhiên native `<dialog>` không tự khóa `document.body` scroll, không chặn nhất quán `Tab` thoát ra chrome trình duyệt trong mọi tình huống, và cần quản lý stack cho nhiều dialog chồng nhau cũng như `closeOnEscape`.
  - **Root cause phát hiện qua Browser QA**: `dialogEl.showModal()` dịch chuyển `document.activeElement` vào bên trong dialog ngay khi được gọi, khiến `sharedDialogManager.open()` nếu đọc `document.activeElement` sau `showModal()` sẽ ghi nhầm phần tử bên trong dialog thay vì nút trigger ban đầu. Đã xử lý dứt điểm bằng cách chụp `triggerBeforeShowModal = document.activeElement` **trước** `dialogEl.showModal()` và truyền tường minh qua `previousActiveElement` vào `sharedDialogManager.open()`.
- Giải pháp triển khai (0 dependency mới):
  - `src/utils/dialogManager.ts`: Pure state machine quản lý stack đa dialog, danh sách phần tử focusable đầy đủ (`a[href]`, `button`, `input`, `select`, `textarea`, `summary`, `iframe`, `audio/video[controls]`, `[contenteditable]`, `[tabindex]`), loại bỏ `disabled`, `hidden`, `inert`, `fieldset[disabled]`, `aria-hidden="true"`, `display: none`, `visibility: hidden`, fallback về container (`tabIndex={-1}`) khi dialog có 0 focusable element, trap `Tab` / `Shift+Tab`, `Escape` theo `closeOnEscape`, ref-counted body scroll lock kèm scrollbar compensation, và khôi phục focus an toàn khi đóng/unmount.
  - `src/components/ui/AccessibleDialog.tsx`: Wrapper React quanh native `<dialog>` kết nối `sharedDialogManager`, xử lý native `cancel` event, backdrop click, kế thừa màu chữ dark mode (`text-[var(--text-main)]`), và cleanup chuẩn khi unmount.
  - `src/utils/quizUx.ts`: Cập nhật `isShortcutBlocked` nhận diện cả `dialog[open]` và `[role="dialog"][aria-modal="true"]` để phím tắt thi/ôn không kích hoạt khi dialog đang mở.

### 2.2. Heading Semantics
- Tạo `src/hooks/useMediaQuery.ts` (SSR-safe `matchMedia` hook).
- Cập nhật `src/components/ExamRoomView.tsx` chỉ mount **duy nhất một nhánh DOM** tại mỗi thời điểm (`mobileSelection === 'sample'` vs `mobileSelection === 'hub'` trên `< 768px` vs khối đề ngẫu nhiên trên desktop / `mobileSelection === 'random'`), loại bỏ hoàn toàn `<h1>` ẩn bằng CSS.

### 2.3. ARIA Live Regions
- Tạo `src/utils/examLiveAnnouncement.ts` (`createTimerMilestoneTracker`, `EXAM_TIMER_MILESTONES`, `CRAM_SESSION_TIMER_MILESTONES`):
  - Thi thử 20 phút (`ExamView`, `CramExamStage`): mốc `5 phút` (`polite`), `1 phút` (`assertive`), `0 giây` (`assertive`).
  - Lộ trình 120 phút (`Cram120Container`): mốc `10 phút` (`polite`), `1 phút` (`assertive`), `0 giây` (`assertive`), kèm thông báo `polite` khi tạm dừng/tiếp tục.
  - Phát đúng **1 lần duy nhất** mỗi mốc; khi khôi phục phiên thi dở dưới một mốc đã qua (vd còn 4 phút), không phát nhầm mốc 5 phút.
- `QuestionCard.tsx`: gắn persistent `<div role="status" aria-live="polite" aria-atomic="true">` quanh vùng phản hồi đáp án đúng/sai.
- `SearchView.tsx`: gắn `sr-only` polite live region với debounce 350ms sau tương tác lọc/tìm kiếm.

---

## 3. Danh sách file thay đổi (AUD-10)

### File mới
- `src/utils/dialogManager.ts`
- `src/utils/examLiveAnnouncement.ts`
- `src/hooks/useMediaQuery.ts`
- `src/components/ui/AccessibleDialog.tsx`
- `src/utils/__tests__/dialogManager.test.ts`
- `src/utils/__tests__/examLiveAnnouncement.test.ts`

### File cập nhật
- `src/utils/quizUx.ts`
- `src/components/QuestionCard.tsx`
- `src/components/PracticeView.tsx`
- `src/components/ExamView.tsx`
- `src/components/ExamRoomView.tsx`
- `src/components/SearchView.tsx`
- `src/features/cram/stages/CramIntroModal.tsx`
- `src/features/cram/Cram120Container.tsx`
- `src/features/cram/stages/CramExamStage.tsx`

---

## 4. Kết quả kiểm thử & Quality Gates (AUD-10)

### 4.1. Unit Tests mới (11 tests)
- `src/utils/__tests__/dialogManager.test.ts` (**8 tests PASS**):
  1. Open chuyển focus vào phần tử focusable đầu tiên; lọc đúng `disabled`, `hidden`, `display:none`, `inert`, `fieldset[disabled]`; hỗ trợ đầy đủ `input`, `select`, `textarea`, `a[href]`, `button`.
  2. `Tab` và `Shift+Tab` vòng khép kín trong dialog; `handleFocusIn` kéo focus trở lại nếu cố thoát ra nền.
  3. Tôn trọng `closeOnEscape: false` và `true`.
  4. Khôi phục focus về trigger ban đầu và mở khóa `body.style.overflow` + `paddingRight` khi đóng hoặc unmount.
  5. Xử lý an toàn dialog có 0 focusable element (focus fallback vào container `tabIndex=-1`).
  6. Quản lý nhiều dialog chồng nhau (stack) không xung đột focus hoặc scroll lock.
  7. Hỗ trợ `initialFocusElement` và bỏ qua an toàn nếu trigger đã bị ngắt khỏi DOM (`isConnected: false`).
  8. Khôi phục đúng `previousActiveElement` khi native `<dialog>.showModal()` dịch chuyển `activeElement` trước `open()`.
- `src/utils/__tests__/examLiveAnnouncement.test.ts` (**3 tests PASS**):
  1. Phát đúng `polite` ở 5 phút, `assertive` ở 1 phút và 0 giây, tuyệt đối không lặp mỗi giây.
  2. Không phát nhầm mốc đã qua khi khôi phục phiên thi dở ở giữa thời gian.
  3. Hỗ trợ cấu hình mốc `CRAM_SESSION_TIMER_MILESTONES` và reset sạch giữa các phiên.

### 4.2. Full Quality Gates
| Gate | Lệnh | Kết quả |
|---|---|---|
| Frozen Install | `bun install --frozen-lockfile` | **PASS** (no changes) |
| TypeScript | `bunx tsc -b` | **PASS** (0 errors) |
| ESLint | `bun run lint` | **PASS** (0 errors, 2 warnings pre-existing) |
| Vitest + Coverage | `bun run test:coverage` | **PASS** (17/17 files, **179/179 tests**; Services: **99.63% stmts/lines, 98.06% branches, 100% functions**) |
| Production Build | `bun run build` | **PASS** |
| Python Dataset QA | `python3 scripts/validate_dataset.py` | **PASS** (10/10 invariants) |
| Golden Fixtures | `python3 tests/test_golden_fixtures.py` | **PASS** (6/6 snapshots) |

### 4.3. Real Browser QA (Playwright CLI / Headless Chromium)
Chạy trực tiếp trên `http://localhost:3000` ở Desktop (`1440×900`) và Mobile (`390×844`):
- **Tất cả 7/7 modal thực tế** (`CramIntroModal`, `PracticeGridDrawer`, `QuestionCardImageZoom`, `ExamViewSubmitConfirm`, `ExamViewMobileSheet`, `Cram120ExitConfirm`, `CramExamStageSubmitConfirm`):
  - Render native `<DIALOG open aria-modal="true">` với accessible name (`aria-labelledby` / `aria-label`).
  - Focus chuyển vào trong dialog khi mở (`focusInside: true`).
  - Khóa scroll nền (`body.style.overflow === 'hidden'`) và khôi phục (`''`) khi đóng.
  - Nhấn `Tab` 8 lần liên tiếp và `Shift+Tab` 8 lần liên tiếp: **0 focus escape** (`escapedTab: false`, `escapedShiftTab: false`).
  - Nhấn `Escape` đóng dialog sạch sẽ và **trả focus chính xác về nút trigger ban đầu** trên **7/7 modal** (`focusReturned: true`).
- **Heading semantics**:
  - `ExamRoomView` Desktop: `h1Count === 1` (`"Thi Thử Ngẫu Nhiên & Lịch Sử Thi"`).
  - `ExamRoomView` Mobile: `hub` = **1**, `sample` = **1**, `random` = **1** (`h1` duy nhất, không có `h1` ẩn bằng CSS).
  - `Dashboard`, `PracticeView`: `h1Count === 1`.
- **ARIA live regions**:
  - `QuestionCard`: phản hồi đáp án nằm trong persistent `[role="status"][aria-live="polite"][aria-atomic="true"]`.
  - `SearchView`: thông báo số lượng kết quả sau debounce 350ms (`announced: true`).
  - `Cram120Container`: thông báo `polite` khi tạm dừng/tiếp tục (`announced: true`).
  - `ExamView` / `CramExamStage`: tách riêng vùng `polite` và `assertive` theo mốc thời gian, không cập nhật mỗi giây.
- **Console / Page errors**: **0 errors**.

---

## 5. Phạm vi bảo toàn
- Không thêm dependency mới.
- Không thay đổi Dexie schema v3 (`GplxDatabase_v1`), dataset 600 câu, 60 câu điểm liệt, logic chấm điểm hay semantics AUD-04 đến AUD-08.
- Sẵn sàng chuyển sang **Checkpoint 2 — AUD-11**.
