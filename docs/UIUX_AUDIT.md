# UI/UX & ACCESSIBILITY AUDIT — TdyTools GPLX

> **Phạm vi**: Đánh giá trải nghiệm người dùng trưởng thành ôn thi GPLX Hạng B (Desktop `1440×900`, Mobile `360×800` & `390×844`, Light & Dark Mode), tính nhất quán Design System và mức độ tuân thủ **WCAG 2.2 AA**.  
> **Phương pháp kiểm chứng**: Phân tích mã nguồn UI kết hợp chạy trực tiếp trên trình duyệt Chromium qua Playwright (chụp màn hình, đo bounding-box, kiểm tra overflow, cấu trúc heading, thao tác bàn phím `Tab` trên modal).

---

## 1. Tóm tắt Đánh giá Trải nghiệm (UX Overview)

### Điểm mạnh đã đạt được
- **Không tràn ngang (0 Horizontal Overflow)**: Toàn bộ các màn hình kiểm thử trên `360×800`, `390×844` và `1440×900` đều có `scrollWidth === innerWidth`.
- **Dark Mode đồng bộ & chống FOUC tốt**: Script nội tuyến trong `index.html` áp dụng class `.dark` trước khi React mount; giao diện tối có độ tách lớp rõ ràng, dễ nhìn khi ôn bài ban đêm.
- **Định hướng hành động rõ trên Dashboard**: Có khối "Next Best Action", banner Cram-120 nổi bật, và các chỉ số sẵn sàng thi trực quan.
- **Tôn trọng `prefers-reduced-motion` & có Skip Link**: `src/index.css:122-141`, `src/utils/quizUx.ts:3-5`, `src/App.tsx:39-44` đã cài đặt sẵn hỗ trợ giảm chuyển động và bỏ qua thanh điều hướng.

### Ma sát trải nghiệm chính (Confirmed UX Frictions)

| Mã | Màn hình / Luồng | Mức độ | Bằng chứng thực tế | Tác động người dùng |
|---|---|---|---|---|
| **UX-01** | `ExamView` Desktop (`1440×900`) — Phiếu câu hỏi cột phải | **P1 (Visual Bug)** | Đo Playwright (`ExamView.tsx:237-263`): hộp cha rộng `273px` chia `grid-cols-3`; tab `"Chưa làm (30)"` có `scrollW: 87 > clientW: 86` (**overflow**). Cả 3 tab (`Tất cả (30)`, `Chưa làm (30)`, `Đánh dấu (0)`) ép sát viền, khi số lượng tăng lên 2 chữ số sẽ cắt mất ký tự. | Lỗi hiển thị rõ rệt ngay màn hình cốt lõi nhất của ứng dụng (cũng lặp lại ở `CramExamStage.tsx:415-441`). |
| **UX-02** | Mobile (`360×800`, `390×844`) — Touch Targets < 44×44px | **P1** | Đo Playwright: Header mobile (`Sidebar.tsx:241, 249`) nút Dark Mode & Settings là `40×40px`, nút Brand cao `28px`; chip lọc `PracticeView.tsx:298-371` cao `36px`; nút `Thoát` (`ExamView.tsx:320`) cao `40px`, nút `Tự động chuyển câu` (`ExamView.tsx:460`) cao `36px`; nút Pause/Exit Cram (`Cram120Container.tsx:359, 373`) là `40×40px`; nút `Xem tất cả` (`Dashboard.tsx:351`) chỉ `92×24px`. | Người trưởng thành/lớn tuổi dễ bấm trượt hoặc bấm nhầm trên màn hình điện thoại nhỏ khi thao tác bằng một tay. |
| **UX-03** | Toàn ứng dụng — Nút Back trình duyệt / cử chỉ vuốt Back trên mobile | **P1** | `src/App.tsx` không dùng History API/Router. | Người dùng vuốt Back trên iOS/Android để quay từ "Ôn tập" về "Tổng quan" sẽ bị thoát hẳn khỏi ứng dụng; bấm F5 luôn rơi về Dashboard. |
| **UX-04** | `Dashboard.tsx:386` trên Mobile (`360px`) | **P1** | Cột hiển thị phần trăm hoàn thành từng chương đặt class `hidden sm:block`. Ngoài ra khối Hero + Banner Cram-120 chiếm trọn màn hình đầu tiên, đẩy KPI và 6 Chương xuống hoàn toàn dưới nếp gấp (below-the-fold). | Người dùng điện thoại không thấy tiến độ `%` của từng chương ngay trên Dashboard (chỉ thấy số câu/chương sau khi bấm vào). |
| **UX-05** | `PracticeView.tsx:30` — Mất vị trí câu đang học | **P1** | `currentIndex` lưu trong `useState(0)` nội bộ. | Đang ôn đến câu 78/185 Chương 5, chuyển sang xem "Câu sai" hoặc đóng app mở lại sẽ bị reset về câu 1, phải mở mục lục cuộn tìm lại. |
| **UX-06** | `PracticeView.tsx` trên Mobile (`360×800`) — Chật không gian nội dung | **P2** | Khi thanh bộ lọc mở rộng chiếm ~210px + Header 48px + Floating Bottom Nav phía dưới, đáp án số 4 thường bị đẩy xuống dưới thanh điều hướng nổi. | Người học phải cuộn lên xuống liên tục ở mỗi câu hỏi có hình ảnh sa hình/biển báo. |
| **UX-07** | `ExamView.tsx` trên Desktop (`1440×900`) — Chưa bật Focus Mode | **P2** | Thanh `Sidebar` trái rộng `256px` vẫn hiển thị đầy đủ khi đang làm bài thi (khác với mobile đã ẩn thanh điều hướng dưới). | Làm mất tập trung và bóp hẹp chiều rộng khu vực phiếu câu hỏi bên phải (gián tiếp gây ra lỗi tràn tab `UX-01`). |
| **UX-08** | `ExamRoomView.tsx:87` — Kỳ vọng sai lệch về 18 Đề Mẫu | **P0/P1** | UI ghi 18 đề *"phủ trọn vẹn toàn bộ ngân hàng 600 câu"*, thực tế chỉ phủ **341/600 câu (56.8%)**. | Tạo cảm giác an toàn giả cho thí sinh chỉ luyện 18 đề mẫu. |
| **UX-09** | `QuestionCard.tsx:324` — Chỉ hiện đáp án, thiếu giải thích quy tắc | **P2 (Needs Investigation)** | Khối phản hồi chỉ hiện *"Đáp án đúng: X — Nguồn chính thức: PDF trang Y"*, chưa có phần giải thích ngắn gọn (do quy tắc không AI đoán giải thích trong `SPEC.md`). | Thí sinh làm sai các câu sa hình/biển báo không hiểu *tại sao* chọn đáp án đó, dễ học vẹt. |

---

## 2. Design System & Copy Consistency Audit

### 2.1. Thuật ngữ kỹ thuật rò rỉ ra giao diện người dùng (Technical Jargon Leaks)
Các cụm từ lập trình/nội bộ cần thay thế bằng ngôn ngữ thân thiện cho người học thi lái xe:

| File & Line | Copy hiện tại | Đề xuất thay thế chuẩn UX |
|---|---|---|
| `Dashboard.tsx:450` | `"Cấu trúc Blueprint 30 câu: Đạt ≥27/30..."` | `"Cấu trúc đề thi chuẩn 30 câu: Đạt từ 27/30 câu & không sai điểm liệt"` |
| `Dashboard.tsx:459` | `"18 đề thi cố định sinh từ Blueprint chuẩn với thuật toán seeded RNG."` | `"18 đề thi mẫu cố định chuẩn cấu trúc 30 câu giúp ôn luyện theo lộ trình."` |
| `Dashboard.tsx:483` | `"...theo thuật toán Spaced Learning."` | `"...ưu tiên ôn lại các câu sai nhiều và câu điểm liệt chưa vững."` *(Lưu ý: code hiện tại là priority scoring, chưa phải SM-2 Spaced Repetition)*. |
| `SettingsView.tsx:161` | Hiển thị mã kỹ thuật `B_2025_TRANSITION` / `B_2027_PLACEHOLDER` | Hiển thị tên quy chế tiếng Việt dễ hiểu (ví dụ: `"Quy chế Hạng B hiện hành (30 câu / 20 phút)"`). |

### 2.2. Không nhất quán nhãn điều khiển & thành phần UI
- **Nhãn nút điều hướng câu hỏi**: `ExamView.tsx` và `PracticeView.tsx` dùng `"Câu tiếp"`, còn `CramExamStage.tsx` dùng `"Câu sau"`.
- **Nhãn chế độ tự chuyển câu**: `ExamView.tsx` dùng `"Tự động chuyển câu"`, còn `CramExamStage.tsx` dùng `"Tự chuyển câu"`.
- **Tên bảng danh sách câu**: `ExamView.tsx` gọi là `"Phiếu Câu Hỏi"`, còn `CramExamStage.tsx` gọi là `"Lưới Câu Hỏi"`.
- **Hệ bo góc (Border Radius)**: Trộn lẫn `rounded-xl`, `rounded-2xl`, `rounded-3xl` tùy hứng cho cùng một cấp độ card/modal (`ExamView` dùng `rounded-2xl`, `FixedExamsView`/`ReviewQueueView` dùng `rounded-3xl`).
- **Màu thương hiệu (Accent Color)**: Trong `CramResultStage.tsx:53` có ghi chú quy ước *"Tuân thủ Purple Ban"*, nhưng `Sidebar.tsx:93`, `ExamRoomView.tsx:182`, `SettingsView.tsx:113` vẫn dùng tông `indigo-600` / `indigo-700` (ánh tím). Cần chốt duy nhất một hệ màu chủ đạo (`blue-600` / `sky-600` + nền trung tính `slate` + trạng thái `emerald` / `amber` / `rose`).

---

## 3. Accessibility Audit (WCAG 2.2 AA)

> Phân loại minh bạch: **[Automated]** = xác minh qua DOM/Playwright; **[Manual Code]** = xác minh qua đọc code; **[Needs Human Verification]** = cần test thủ công bằng thiết bị hỗ trợ thực tế.

| Tiêu chí WCAG 2.2 | Mức độ | Phân loại | Hiện trạng & Bằng chứng | Khuyến nghị khắc phục |
|---|---|---|---|---|
| **2.4.3 Focus Order / Modal Focus Trap** | **Fail (P1)** | Automated + Manual | Kiểm thử Playwright trên Submit Modal (`ExamView.tsx:498`): ngay khi mở modal có `role="dialog" aria-modal="true"`, nhưng **`activeInsideDialog: false`** (focus vẫn ở nút `Nộp bài` phía sau). Nhấn `Tab` 5 lần đưa focus thẳng vào đáp án `"2Vi phạm."` đằng sau overlay. Lỗi tương tự trên tất cả 6 modal/drawer (`PracticeView`, `QuestionCard` Lightbox, `ExamView`, `CramIntroModal`, `Cram120Container`, `CramExamStage`). | Xây dựng component `<AccessibleDialog>` dùng chung: tự động chuyển focus vào phần tử đầu tiên/nút đóng khi mở, giữ vòng lặp `Tab`/`Shift+Tab` bên trong dialog, hỗ trợ phím `Escape`, khóa scroll `body` và trả focus về nút trigger khi đóng. |
| **1.3.1 Info & Relationships (Heading Hierarchy)** | **Fail (P1)** | Automated | Playwright đo tại `ExamRoomView.tsx:66, 113`: tồn tại **2 thẻ `<h1>`** cùng lúc trong DOM (`Chọn Chế Độ Thi Thử` có `visible: false` và `Thi Thử Ngẫu Nhiên & Lịch Sử Thi` có `visible: true`). | Hợp nhất cấu trúc heading responsive thành đúng **1 thẻ `<h1>`** duy nhất cho mỗi view. |
| **4.1.3 Status Messages (Live Regions)** | **Fail (P1)** | Manual | `QuestionCard.tsx:308-334` (kết quả đúng/sai ngay khi chọn đáp án) và các bộ đếm giờ thi (`ExamView.tsx:348`, `Cram120Container.tsx:343`, `CramExamStage.tsx:317`) không có `role="status"` / `aria-live`. | Thêm `role="status" aria-live="polite"` cho khối phản hồi đúng/sai; thêm phần tử `sr-only` có `aria-live="assertive"` chỉ phát thông báo ở các mốc **còn 5 phút**, **còn 1 phút** và **hết giờ** (tuyệt đối không gắn `aria-live` lên con số nhảy mỗi giây). |
| **2.5.8 Target Size (Minimum — 24px / Khuyến nghị Mobile 44px)** | **Partial (P1)** | Automated | Tất cả nút đều ≥ 24px (đạt mức AA tối thiểu 24×24px), nhưng nhiều nút quan trọng trên mobile chỉ `36–40px` (`Sidebar`, `PracticeView` chips, `ExamView` actions, `Dashboard` `Xem tất cả` cao `24px`) — chưa đạt chuẩn ergonomics `44×44px` cho ứng dụng thi trên di động. | Nâng toàn bộ nút tương tác chính trên mobile lên tối thiểu `44×44px` (`min-h-11`), đảm bảo khoảng cách ≥ `8px` giữa các nút gần nhau. |
| **2.1.1 Keyboard / ARIA Radiogroup Pattern** | **Partial (P2)** | Manual | `QuestionCard.tsx` dùng `role="radiogroup"` + `role="radio"`, nhưng `ArrowLeft`/`ArrowRight` lại chuyển câu hỏi thay vì chuyển option, và các radio button không dùng roving `tabIndex`. Lightbox ảnh (`QuestionCard.tsx:354`) dùng `onClick` đóng nền nhưng thiếu nút đóng dễ focus đầu tiên. | Hoặc giữ semantics `<button aria-pressed>` (phù hợp với bài thi có phím tắt 1–4 và mũi tên chuyển câu) thay vì ép `role="radio"`, hoặc triển khai đầy đủ roving `tabIndex` + phím mũi tên lên/xuống cho lựa chọn. |
| **2.4.1 Bypass Blocks & 2.3.3 Motion** | **Pass** | Automated + Manual | Đã có Skip Link `#main-content` (`App.tsx:39-44`) và hỗ trợ `prefers-reduced-motion` (`index.css`, `quizUx.ts`, `ExamResultView.tsx`). | Duy trì và kiểm thử tự động trong regression suite. |
| **1.4.3 Contrast (Minimum 4.5:1) & 1.1.1 Non-text Content** | **Needs Human Verification** | — | Hầu hết văn bản dùng `slate-900`/`white` trên nền tương phản tốt, nhưng cần kiểm tra định lượng các badge phụ (`amber-600` trên nền `amber-50`, `slate-400` trên nền `slate-900` ở Dark Mode) và kiểm tra `alt` text mô tả biển báo/sa hình với người dùng thực tế dùng NVDA/VoiceOver. | Chạy `axe-core` tự động trên toàn bộ views (Light + Dark) trong CI; bổ sung quy trình test thủ công VoiceOver/TalkBack. |

---

## 4. Đề xuất Chuẩn hóa Design System (Giữ Nguyên Bản Sắc Thương Hiệu)

1. **Tokens hóa trong `src/index.css` (`@theme`)**:
   - **Radius scale thống nhất**: `rounded-lg` (input/badge nhỏ), `rounded-xl` (button/control), `rounded-2xl` (card/panel/modal) — loại bỏ tình trạng pha trộn `rounded-3xl` ngẫu hứng.
   - **Color tokens nhất quán**: Primary `blue-600/700` (thay thế `indigo` rải rác), Semantic `emerald` (đúng/đạt), `amber` (cảnh báo/đánh dấu), `rose` (sai/điểm liệt).
2. **Bố cục Responsive thông minh**:
   - **Desktop Exam Focus Mode**: Tự động thu gọn hoặc ẩn `Sidebar` khi đang ở màn hình `ExamView` để mở rộng khu vực câu hỏi và giúp cột Phiếu câu hỏi đủ rộng (`>= 320px`), giải quyết dứt điểm lỗi tràn tab `UX-01`.
   - **Mobile Practice Compact Header**: Thu gọn mặc định thanh bộ lọc thành 1 dòng chip tóm tắt + nút mở drawer lọc, ưu tiên hiển thị trọn vẹn câu hỏi + ảnh + 4 đáp án phía trên thanh điều hướng.
   - **Mobile Dashboard Progressive Disclosure**: Hiện `%` hoàn thành chương dạng badge nhỏ gọn bên phải mỗi chương trên mobile; rút gọn chiều cao Hero + Cram banner để KPI xuất hiện ngay above-the-fold.
3. **Component Primitives cần chuẩn hóa**:
   - `<AccessibleDialog>` (thay cho 6 modal tự viết tay).
   - `<ExamQuestionSheet>` (dùng chung cho `ExamView` và `CramExamStage` với tab thoáng, thống nhất thuật ngữ `"Phiếu câu hỏi"`).
   - `<ActionToast>` (thông báo lưu lỗi IndexedDB, cập nhật PWA, khôi phục phiên học).
