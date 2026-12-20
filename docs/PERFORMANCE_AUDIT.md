# PERFORMANCE AUDIT — TdyTools GPLX

> **Mục tiêu**: Đánh giá toàn diện hiệu năng tải trang, kích thước bundle, tài sản tĩnh (ảnh/font), chi phí runtime React/IndexedDB và đề xuất tối ưu có đo lường kiểm chứng.  
> **Lưu ý về dữ liệu đo**: Mọi số liệu kích thước file/bundle được đo trực tiếp từ `npm run build` (`dist/`) và filesystem. Thời gian tải (`FP`, `FCP`) được đo bằng Playwright trên `http://localhost:3000` (dev server) nhằm phát hiện bottleneck kiến trúc; **không thay thế** cho Lighthouse production trên mạng 4G thực tế.

---

## 1. Bundle Analysis (Production Build `dist/`)

Kết quả thực đo từ `npm run build` (`tsc -b && vite build`, thời gian build `6.58s`, `2,277` modules):

| Asset (`dist/assets/`) | Kích thước Raw | Kích thước Gzip | Tải khi khởi động? | Nhận xét kỹ thuật |
|---|---:|---:|:---:|---|
| `vendor-CUO2hBsy.js` | **547.76 kB** | **168.10 kB** | Có (đồng bộ) | Vượt cảnh báo `500 kB` của Vite; gộp chung React, ReactDOM, Dexie và icon `lucide-react`. |
| `questions-data-CoM07QVl.js` | **475.30 kB** | **76.10 kB** | Có (đồng bộ + `modulepreload`) | Chuyển toàn bộ 600 câu từ `data/questions.json` thành JS module parse ngay lúc khởi động dù Dashboard chưa cần render câu hỏi. |
| `index-D-04JAPR.js` | **255.94 kB** | **44.06 kB** | Có (đồng bộ) | Chứa toàn bộ 9 views (`Dashboard`, `PracticeView`, `ExamView`, `ExamResultView`, `ExamRoomView`, `FixedExamsView`, `ReviewQueueView`, `SearchView`, `SettingsView`) do chỉ duy nhất `Cram120Container` dùng `React.lazy`. |
| `index-DHcCol5-.css` | **97.55 kB** | **14.37 kB** | Có (render-blocking) | Bao gồm Tailwind CSS + dòng `@import url('https://fonts.googleapis.com/...')` ở đầu file. |
| `Cram120Container-DC6c-G3K.js` | 80.48 kB | 14.54 kB | Lazy | Chứa trọn 5 stages của Cram-120 + `cramEngine`. |
| `confetti-C2jkTI5u.js` | 10.70 kB | 4.29 kB | Lazy | Chỉ tải khi đạt điểm đỗ trong `ExamResultView`. |
| **Tổng tải đồng bộ ban đầu** | **1,376.55 kB** | **302.63 kB** | — | Trong đó **JS đồng bộ = 1,279.00 kB raw (288.26 kB gzip)**. |

### Đánh giá ngưỡng trên thiết bị di động tầm trung
- **288.26 kB gzip JS** + **14.37 kB gzip CSS** ngay tại màn hình Dashboard làm tăng thời gian tải, giải nén và parse JS trên các máy Android tầm trung/giá rẻ (đối tượng người dùng phổ biến khi ôn thi GPLX).
- Đặc biệt, chunk `questions-data` (**475 kB JS**) bị import tĩnh ở 2 nơi (`src/context/AppContext.tsx:41` và `src/services/attemptService.ts:13`), khiến bundler luôn phải tải và thực thi toàn bộ 600 đối tượng câu hỏi trước khi người dùng nhìn thấy Dashboard.

---

## 2. Assets & Media Audit

### 2.1. Kho 318 ảnh PNG (`public/images/`) — **36.09 MB**
- **Số lượng**: 318 file PNG (`q-36.png` đến `q-600.png`, tập trung ở Chương 5 Báo hiệu và Chương 6 Sa hình).
- **Tổng dung lượng**: **37,838,674 bytes (36.09 MB)** — trung bình ~119 KB/ảnh; nhiều ảnh sa hình vượt 300–405 KB (lớn nhất: `q-575.png` = **405.8 KB**).
- **Tác động**:
  1. Nếu triển khai full-offline precache cho toàn bộ ảnh PNG hiện tại, dung lượng cài đặt PWA sẽ phình thêm **36 MB** (nguy cơ chạm ngưỡng quota trên iOS Safari hoặc làm người dùng tốn data di động).
  2. Trên mạng 4G chập chờn, tải ảnh sa hình 350–400 KB khi bấm qua câu tiếp theo gây trễ hiển thị rõ rệt.
- **Thiếu kích thước nội tại (`width`/`height`) gây CLS**:
  - `src/components/QuestionCard.tsx:218-224` và `src/components/ExamResultView.tsx:196-202` render thẻ `<img>` chỉ với `max-h-72 w-auto object-contain`, **không có `width`, `height`, hay `aspect-ratio` container cố định**. Khi ảnh sa hình tải xong sau text câu hỏi, danh sách 4 đáp án phía dưới bị đẩy tụt xuống (Cumulative Layout Shift), dễ gây bấm nhầm đáp án trên mobile.
  - Hiện đã dùng `loading="lazy"` ở `ExamResultView.tsx:200` (tốt), nhưng chưa có `decoding="async"` và chưa prefetch ảnh câu kế tiếp (`currentIndex + 1`) trong `PracticeView` / `ExamView`.

### 2.2. Font Loading (Render-Blocking `@import`)
- **File & Line**: `src/index.css:1`
  ```css
  @import url('https://fonts.googleapis.com/css2?family=Be+Vietnam+Pro:wght@400;500;600;700;800&display=swap');
  ```
- **Bằng chứng thực đo (Chromium localhost)**:
  - `TTFB`: `10 ms` | `domInteractive`: `48 ms` | `First Paint (FP)`: `528 ms` | **`First Contentful Paint (FCP)`: `1,708 ms`**.
  - Khoảng trễ `> 1.1 giây` giữa FP và FCP xảy ra do chuỗi tải tuần tự: HTML → CSS → `@import` từ `fonts.googleapis.com` → tải file `.woff2` từ `fonts.gstatic.com`.
  - Khi offline hoàn toàn lần đầu chưa cache font, request ra ngoài Google Fonts sẽ chờ timeout/fail trước khi fallback về font hệ thống.

---

## 3. Runtime Performance & React Rendering Bottlenecks

### 3.1. Re-render Storm từ Monolithic `AppContext` (Confirmed — High)
- **File**: `src/context/AppContext.tsx:528-563`
- **Nguyên nhân**:
  1. Toàn bộ 11+ state (bao gồm `activeSession`, `cramSession`, `darkMode`, `currentView`, `practiceFilter`, `selectedExamResult`) và 18 action nằm chung trong một Context duy nhất.
  2. Object `value={{ ... }}` được tạo mới trực tiếp trong JSX mà **không có `useMemo`**.
  3. Toàn bộ hàm action (`submitExam`, `saveExamAnswer`, `recordPracticeAnswer`, `toggleFlagQuestion`, `navigate`,...) **không dùng `useCallback`**.
- **Hệ quả**: Mỗi lần người dùng chọn 1 đáp án hoặc gắn cờ trong bài thi, toàn bộ cây component đang gọi `useApp()` (bao gồm `App`, `Sidebar`, `ExamView`, `QuestionCard`) đều re-render đồng loạt.

### 3.2. `ExamView` Hủy & Khởi tạo lại Timer sau Mỗi Cú Click (Confirmed — High)
- **File**: `src/components/ExamView.tsx:116-135`
- **Bằng chứng**:
  ```ts
  useEffect(() => {
    // ...
    const timer = setInterval(updateRemaining, 1000);
    return () => clearInterval(timer);
  }, [activeExamSession, submitExam]);
  ```
- **Cơ chế lỗi**: Khi chọn bất kỳ đáp án nào → `saveExamAnswer` cập nhật `activeExamSession` (reference mới) → `AppProvider` re-render → tạo hàm `submitExam` mới → `useEffect` chạy cleanup `clearInterval`, gọi ngay `updateRemaining()` và đăng ký lại `setInterval` mới. Với 30 câu hỏi + thao tác chuyển câu/gắn cờ, timer bị teardown/re-create 30–60 lần trong 1 bài thi.

### 3.3. Tính toán Lặp lại Không Memoize trong Các View Chính (Confirmed — Medium)
| File & Line | Vấn đề | Chi phí |
|---|---|---|
| `src/components/Dashboard.tsx:51-56, 359-362` | Tính lại `criticalMasteredCount`, `attemptedCount`, `masteredCount`, `reviewCount`, `fixedHistoryCount` và lặp 6 chương gọi `questions.filter(q => q.chapterId === ch.id)` trên mọi render. | `O(6 × 600)` + duyệt toàn bộ `progressMap` mỗi lần render. |
| `src/components/ExamResultView.tsx:47` | Tạo `new Map(questions.map(q => [q.id, q]))` mới mỗi lần render (khi bấm filter "Tất cả / Câu sai / Điểm liệt"). | Tạo lại Map 600 phần tử + re-render 30 card kết quả cùng lúc. |
| `src/components/FixedExamsView.tsx:23-32` & `ExamRoomView.tsx:25-32` | Tạo lại `Map` lịch sử thi và `.sort()` mảng `examHistory` mỗi lần render mà không bọc `useMemo`. | Tăng dần theo số bài thi người dùng tích lũy trong IndexedDB. |
| `src/components/PracticeView.tsx:529-560` | Khi mở "Mục lục câu hỏi" ở chế độ "Tất cả 600 câu", render cùng lúc **600 nút `<button>`** với style trạng thái động vào DOM. | Tăng layout/paint cost khi mở drawer trên smartphone cấu hình thấp. |
| `src/components/SearchView.tsx:24-39` | Chuẩn hóa Unicode (`normalize('NFD')`) cho toàn bộ câu hỏi và 4 đáp án trên mỗi lần gõ phím (`query` chưa debounce, không pre-compute search index). | Gọi `normalize()` hàng nghìn lần cho mỗi ký tự gõ. |

---

## 4. IndexedDB & Storage Performance

- **Khởi tạo tuần tự (`src/context/AppContext.tsx:144-156`)**: Dùng `Promise.all` cho 4 bảng `progress`, `examHistory`, `activeSession`, `cramSessions` — tốt. Tuy nhiên chưa đặt `limit` cho `examHistory` (nếu người dùng thi hàng trăm đề, toàn bộ `examHistory` kèm `answers` object được nạp vào RAM ngay lúc khởi động).
- **Ghi `activeSession` toàn bộ object (`src/services/examEngine.ts:221-223`)**: Mỗi lần chọn 1 đáp án sẽ serialize và ghi lại cả object `ActiveExamSession` (chấp nhận được vì chỉ 30 câu, kích thước ~2 KB), nhưng cần `await` + xử lý lỗi thay vì fire-and-forget.
- **Tối ưu tìm kiếm (`SearchView`)**: Pre-compute trường `normalizedSearchText` 1 lần duy nhất (hoặc lazy-init khi người dùng mở SearchView) giúp giảm chi phí tìm kiếm xuống dưới 2 ms/lần gõ.

---

## 5. Core Web Vitals Assessment

| Chỉ số | Trạng thái hiện tại | Nguyên nhân chính | Mục tiêu sau tối ưu |
|---|---|---|---|
| **FCP** | Đo localhost: **1,708 ms** (FP 528 ms) — **Cần cải thiện** | `@import` Google Fonts render-blocking + 288 kB gzip JS đồng bộ. | `< 1.0s` (Desktop), `< 1.8s` (Mobile 4G) |
| **LCP** | *Needs Investigation* (cần đo Lighthouse production 4G) | Bị ảnh hưởng trực tiếp bởi font blocking & JS parse trên Dashboard; ảnh sa hình lớn ở Practice/Exam. | `< 2.5s` (Mobile 4G) |
| **CLS** | **Rủi ro trung bình–cao** (Confirmed từ code) | Toàn bộ `<img>` câu hỏi thiếu `width`/`height` hoặc khung tỷ lệ cố định (`aspect-ratio`). | `< 0.05` (mục tiêu `0.00`) |
| **INP** | Tốt trên Desktop; *Needs Investigation* trên Android yếu | Re-render toàn cây từ `AppContext`, mở drawer 600 nút, gõ phím không debounce ở `SearchView`. | `< 100 ms` |

---

## 6. Kế hoạch Tối ưu Hóa Ưu tiên (Actionable Optimization Plan)

1. **Loại bỏ Render-Blocking Font (Quick Win — Effort: S, Tác động: Cao)**:
   - Cài `@fontsource-variable/be-vietnam-pro` (hoặc self-host 2 subset Latin + Vietnamese `.woff2` kèm `font-display: swap` trong `public/fonts/`), xóa `@import url('https://fonts.googleapis.com/...')` khỏi `src/index.css:1`.
   - Lợi ích kép: cắt >800 ms FCP, hoạt động 100% offline không phụ thuộc Google, loại bỏ hoàn toàn kết nối bên thứ 3 (tăng quyền riêng tư).
2. **Tối ưu Code-Splitting & Tải Dữ liệu Thông minh (Effort: M, Tác động: Cao)**:
   - `React.lazy()` cho `PracticeView`, `ExamView`, `ExamResultView`, `ExamRoomView`, `FixedExamsView`, `ReviewQueueView`, `SearchView`, `SettingsView`.
   - Chuyển `data/questions.json` sang tải qua dynamic `import()` hoặc `fetch('/data/questions.json')` đã được Service Worker precache, chỉ giữ bản tóm tắt metadata nhẹ (~5 KB) cho lần paint đầu của Dashboard.
   - Tách `vendor` trong `vite.config.ts` thành `react-vendor`, `dexie-vendor`, `icons-vendor` để tối ưu tỷ lệ cache hit khi nâng cấp từng thư viện.
3. **Nén 318 Ảnh PNG sang WebP + Chống CLS (Effort: M, Tác động: Rất cao cho Offline/Mobile)**:
   - Chuyển đổi batch 318 ảnh PNG sang WebP lossless/near-lossless (chất lượng 85–90, giữ sắc nét tuyệt đối cho chữ nhỏ trên biển báo và vạch kẻ sa hình). Dự kiến giảm từ **36.09 MB → ~6–10 MB** (cần kiểm chứng trực quan trên 20 ảnh đại diện sau nén).
   - Lưu kích thước `width`/`height` của từng ảnh vào manifest ảnh (hoặc đặt khung `aspect-[16/10]` / `min-h-[220px]` kết hợp `decoding="async"`) để triệt tiêu hoàn toàn CLS.
   - Prefetch ảnh của câu `currentIndex + 1` khi đang ở câu `currentIndex` trong `PracticeView`/`ExamView`.
4. **Tối ưu Runtime React (Effort: M, Tác động: Trung bình–Cao)**:
   - Tách `AppContext` + `useMemo`/`useCallback`; sửa `ExamView` timer `useEffect` chỉ phụ thuộc `activeExamSession.examId` & `startedAt`.
   - Thêm `useMemo` cho các phép tính trong `Dashboard`, `ExamResultView`, `FixedExamsView`, `ExamRoomView`.
   - Pre-index chuỗi đã bỏ dấu cho `SearchView` + debounce `150ms`.
   - Phân trang/nhóm theo chương hoặc virtualization cho Grid Drawer 600 câu trong `PracticeView`.
