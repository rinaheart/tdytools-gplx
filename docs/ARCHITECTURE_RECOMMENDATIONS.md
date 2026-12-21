# ARCHITECTURE RECOMMENDATIONS — TdyTools GPLX

> **Nguyên tắc thiết kế**: Cải tiến tiến hóa (incremental refactoring), **không viết lại từ đầu (no big-bang rewrite)**, **không over-engineer** (giữ hệ sinh thái React 19 + TypeScript + Vite + Dexie gọn nhẹ), bảo toàn tuyệt đối 100% logic nghiệp vụ ôn thi 600 câu và khả năng tương thích ngược với dữ liệu IndexedDB hiện có của người dùng.

---

## 1. Phân tích 7 Điểm yếu Kiến trúc Hiện tại

1. **God Context (`src/context/AppContext.tsx` — 572 LOC)**:
   - Ôm trọn 5 trách nhiệm khác nhau: (a) tải dữ liệu tĩnh 600 câu, (b) quản lý tiến độ & lịch sử IndexedDB, (c) điều phối phiên thi thử & Cram-120, (d) điều hướng màn hình + theme/filter UI, (e) export/import backup JSON.
   - Không dùng `useMemo`/`useCallback` cho `value` và actions → mọi thay đổi trạng thái nhỏ đều kích hoạt re-render toàn cây và phá vỡ `useEffect` timer của `ExamView`.
2. **Thiếu URL Routing (`currentView` chỉ nằm trong React State)**:
   - Không tích hợp History API khiến nút Back trên trình duyệt & thao tác vuốt Back trên smartphone thoát hẳn PWA, F5 luôn rơi về Dashboard, và không thể chia sẻ/bookmark trạng thái (ví dụ `/practice?chapter=5`).
3. **Nhân bản logic & giao diện phòng thi (`ExamView.tsx` 614 LOC vs `CramExamStage.tsx` 537 LOC)**:
   - ~70% logic giống hệt nhau: bộ đếm ngược, auto-advance, bộ lọc phiếu câu hỏi (`Tất cả / Chưa làm / Đánh dấu`), phím tắt `1–4` / mũi tên / `F`, modal xác nhận nộp bài. Khi sửa 1 lỗi (như focus trap, tab tràn, timer cleanup), phải sửa thủ công ở 2 nơi và rất dễ lệch hành vi/copy.
4. **Thiếu lớp Phòng thủ Lỗi (ErrorBoundary & Storage Error Handling)**:
   - Không có `ErrorBoundary` bọc ứng dụng hay `<Suspense><Cram120Container /></Suspense>`.
   - `initDb()` và các thao tác ghi `activeSession` / `cramSessions` không xử lý lỗi IndexedDB (`QuotaExceededError`, chế độ Private bị khóa).
5. **Truy cập Dữ liệu Không Tập trung (Dual Static Import `questions.json`)**:
   - `data/questions.json` (621 KB) được import tĩnh ở cả `AppContext.tsx:41` và `attemptService.ts:13`, gây khó khăn cho code-splitting (tải lazy dataset) và mocking khi viết unit test.
6. **Vòng phụ thuộc kiểu & Lưu trữ Settings Phân mảnh**:
   - `src/types/quiz.ts` ↔ `src/types/cram.ts` tạo type-only circular dependency.
   - Bảng `settings` trong Dexie v3 bị bỏ trống trong khi 5 cài đặt nằm rải rác ở `localStorage` với 2 prefix khác nhau (`tdy_*` và `gplx_*`).
7. **Khoảng trống Kiểm thử Giao diện & Backup (cập nhật sau Batch 2B2)**:
   - Tầng dịch vụ hiện đã được bảo vệ bằng **Vitest (`7 files, 91/91 tests PASS`)** và **`fake-indexeddb`** (coverage `src/services/**/*.ts`: **100% statements/lines, 100% functions, 96.67% branches**), cùng `ESLint` (**0 errors, 8 warnings**) và CI 11 bước (Bun `1.4.5`; *chưa validate YAML bằng parser chuyên dụng/`actionlint` và chưa có bằng chứng chạy trên GitHub Actions runner thật*). Phần còn thiếu là unit test cho `backupService` (sau khi tách khỏi `AppContext`), component/A11y tests (`@testing-library/react`) và Playwright E2E offline trên CI.

---

## 2. Kiến trúc Mục tiêu Đề xuất (Incremental Target Architecture)

```text
[index.html (không inline script, self-hosted font)]
        │
        ▼
[src/main.tsx]
  └── <AppErrorBoundary>
        └── <Router (History API nhẹ / wouter có navigation guard khi đang thi)>
              └── <UiProvider>          (theme, toast, sidebar collapsed, PWA update prompt)
                    └── <LearningDataProvider>  (lazy QuestionRepository + Dexie progress/history + init error state)
                          └── <SessionProvider> (activeExamSession + cramSession với write-queue an toàn)
                                │
                                ▼
                    [Views (React.lazy cho các view phụ + Suspense Fallback)]
                      ├── Dashboard (chỉ cần summary stats + chapters metadata nhẹ)
                      ├── PracticeView ──► QuestionCard + useQuestionKeyboard + usePracticePosition
                      ├── ExamView ──────► useExamRunner + ExamQuestionSheet + SubmitExamModal + AccessibleDialog
                      ├── Cram120Container ──► tái sử dụng ExamQuestionSheet + SubmitExamModal + AccessibleDialog
                      ├── ExamResultView / FixedExamsView / ExamRoomView / ReviewQueueView / SearchView
                      └── SettingsView ──► backupService.ts (strict schema validator + atomic Dexie restore)

[Data & Domain Layer (Pure TypeScript — 100% Unit-Testable với Vitest + fake-indexeddb)]
  ├── src/data/questionRepository.ts   (single source of truth: getQuestions, getQuestionMap, searchIndex)
  ├── src/services/examEngine.ts       (pure functions: nhận questions/profile qua tham số, không global import)
  ├── src/services/learningEngine.ts   (pure functions: readiness, priority queue, mastery)
  ├── src/services/cramEngine.ts       (pure state transitions + helper tính elapsed time)
  ├── src/services/attemptService.ts   (nhận questionMap qua DI/repository; atomic Dexie tx)
  ├── src/services/backupService.ts    (tách ra khỏi AppContext: export + strict validate/sanitize + atomic import)
  └── src/db/dexie.ts                  (giữ tương thích tuyệt đối schema v3, thêm singleton helper cho activeSession)
```

---

## 3. Chi tiết Quyết định Kiến trúc Cốt lõi

### 3.1. Phân tách `AppContext` thành 3 Context Gọn nhẹ (Không cần thêm Redux/Zustand)
- **`UiContext`**: `darkMode`, `toggleDarkMode`, `toast`, `pwaUpdateAvailable`. Thay đổi theme chỉ re-render các vùng cần thiết.
- **`LearningDataContext`**: `questions`, `chapters`, `manifest`, `progressMap`, `examHistory`, `readiness`, `nextAction`, `dbStatus` (`loading | ready | error`), `refreshData`. Memoize hoàn toàn `value` và `useCallback` các hành động.
- **`SessionContext`**: `activeExamSession`, `cramSession`, các hành động bắt đầu/trả lời/gắn cờ/nộp bài với `useCallback` ổn định và quản lý hàng đợi ghi IndexedDB an toàn.
- *Lý do không dùng Redux/Zustand*: Quy mô ứng dụng chỉ 30 file, tách 3 React Context chuyên biệt + `useMemo`/`useCallback` đã triệt tiêu 95% re-render thừa mà không tăng thêm runtime dependency.

### 3.2. Gỡ Trùng lặp giữa `ExamView` và `CramExamStage`
Trích xuất 3 module dùng chung trong `src/components/exam/` và `src/hooks/`:
- `src/hooks/useExamTimer.ts`: Quản lý bộ đếm ngược chính xác dựa trên timestamp (`startedAt`, `pausedSeconds`, `durationSeconds`), nhận callback `onTimeout` qua `useRef` để **tuyệt đối không reset `setInterval`** khi user chọn đáp án; tích hợp sẵn mốc thông báo `aria-live` ở `300s` và `60s`.
- `src/components/exam/ExamQuestionSheet.tsx`: Phiếu câu hỏi dùng chung (Desktop sidebar + Mobile drawer), sửa dứt điểm lỗi tràn tab `Tất cả / Chưa làm / Đánh dấu` và thống nhất thuật ngữ.
- `src/components/ui/AccessibleDialog.tsx`: Primitive modal chuẩn WCAG 2.2 AA (focus trap, return focus, Esc close, body scroll lock), thay thế toàn bộ 6 modal tự viết tay hiện tại.

### 3.3. Tách `backupService.ts` khỏi `AppContext`
- Chuyển 160 dòng logic `exportBackup` / `importBackup` từ `AppContext.tsx:346-504` sang `src/services/backupService.ts`.
- Giúp `AppContext` gọn đi ~30% ngay lập tức và cho phép viết unit test độc lập cho toàn bộ kịch bản dữ liệu backup hợp lệ/độc hại.

### 3.4. Chiến lược Routing An toàn cho Bài thi
- Sử dụng History API router nhẹ (hoặc `wouter` ~2 KB gzip — phù hợp với `vercel.json` đã có rewrite `/(.*) -> /index.html`).
- Ánh xạ route rõ ràng: `/`, `/practice` (`?chapter=1&filter=critical`), `/exams`, `/exams/fixed`, `/exam/active`, `/exam/result/:examId`, `/review`, `/search`, `/settings`, `/cram`.
- Thêm **Navigation Guard**: khi người dùng đang ở `/exam/active` hoặc `/cram` và bấm nút Back, chặn chuyển trang và mở `<AccessibleDialog>` xác nhận thoát/tạm dừng, ngăn mất bài ngoài ý muốn.

### 3.5. Gỡ Circular Type Dependency & Chuẩn hóa Storage
- Tạo `src/types/common.ts` chứa `ExamProfileId`, `ChapterId`, `QuestionId`; cả `quiz.ts` và `cram.ts` chỉ import một chiều từ `common.ts` → đạt **0 circular dependencies**.
- Tạo `src/utils/storage.ts` hợp nhất đọc/ghi `localStorage` an toàn (có `try/catch`, fallback chuyển đổi tự động từ prefix cũ `gplx_*` sang `tdy_*`).
- Với bảng `settings` đang dư trong `src/db/dexie.ts`: **giữ nguyên khai báo store trong v3 để không làm thay đổi cấu trúc DB hiện có**, chỉ khai báo đầy đủ property trên class nếu dự kiến dùng sau này hoặc ghi chú rõ trạng thái reserved.

### 3.6. Chiến lược Tương thích Ngược IndexedDB (Zero Data Loss)
- Mọi bản cập nhật đều **giữ nguyên tên DB thực tế `GplxDatabase_v1`** (đối chiếu `src/db/dexie.ts:18`) và giữ nguyên schema hiện tại **version 3** cùng toàn bộ khóa/chỉ mục (`progress`, `examHistory`, `activeSession`, `cramSessions`, `attempts`, `settings`).
- **Không đổi tên database**, **không xóa hoặc viết lại chuỗi migration `version 1 → 3`** (`src/db/dexie.ts:20-49`) để bảo toàn tuyệt đối dữ liệu IndexedDB người dùng hiện hữu.
- Mọi thao tác ghi `activeSession` thực hiện `clear()` + `put()` trong 1 `rw` transaction để đảm bảo luôn chỉ tồn tại tối đa 1 phiên thi đang chạy mà không cần đổi khóa chính bảng `activeSession`.

---

## 4. Chiến lược Kim tự tháp Kiểm thử (Testing Strategy)

| Tầng | Công cụ đề xuất | Phạm vi ưu tiên | Mục tiêu |
|---|---|---|---|
| **1. Data Integrity (hiện có)** | Python `scripts/validate_dataset.py` + `tests/test_golden_fixtures.py` | 600 câu CSV/JSON, 60 điểm liệt, 318 ảnh, mở rộng lên 12+ golden fixtures (đủ cả 6 chương + `Q362`). | Giữ 100% PASS trên mọi thay đổi dữ liệu. |
| **2. Unit & Service Tests (mới)** | `vitest` + `fake-indexeddb` | `examEngine.ts` (blueprint 30 câu, seeded determinism, `evaluateExam`, `criticalMistakeFails`), `learningEngine.ts`, `cramEngine.ts`, `attemptService.ts` (bao gồm câu bỏ trống), `backupService.ts` (fuzzing validation). | Coverage ≥ **85%** cho toàn bộ `src/services/`. |
| **3. Component & A11y Tests (mới)** | `@testing-library/react` + `vitest` | `AccessibleDialog` (focus trap + Esc), `ExamView` (timer không bị reset khi chọn đáp án), `QuestionCard` (aria-live feedback). | Bảo vệ các hành vi UI/A11y nhạy cảm. |
| **4. E2E & Offline Smoke (mới)** | Playwright (CI trên `vite preview`) | 3 luồng vàng: (1) Practice + lưu vị trí, (2) Full Exam + nộp bài + ReviewQueue, (3) Offline mode bật Cram-120 không crash; kèm kiểm tra layout 360px & 1440px. | Ngăn chặn mọi regression nghiêm trọng trước khi deploy Vercel. |
