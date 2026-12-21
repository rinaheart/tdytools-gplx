# PHASE B / AUD-05 REPORT — Active Session Integrity, Storage Error Handling & Submit Idempotency

> **Repository**: `rinaheart/tdytools-gplx`  
> **Branch**: `main` *(workspace container không có metadata `.git`)*  
> **Ngày hoàn tất**: `2026-12-21`  
> **Kết luận**: **PASS**

---

## 1. Root Cause & Discovery

Trước khi sửa, hệ thống tồn tại 4 lỗ hổng toàn vẹn dữ liệu & trạng thái lưu trữ tại `src/services/examEngine.ts`, `src/services/attemptService.ts`, `src/context/AppContext.tsx`, và `src/App.tsx`:

1. **`saveActiveSession()` không xóa phiên thi cũ & `getActiveSession()` lấy sai phiên**:
   - `saveActiveSession()` trước đây chỉ gọi `await db.activeSession.put(session)` đơn lẻ, không xóa các bản ghi `activeSession` cũ.
   - Khi người dùng tạo đề thi mới trong lúc đề cũ chưa nộp, `db.activeSession` tích tụ nhiều bản ghi; `getActiveSession()` gọi `db.activeSession.toArray()` rồi trả về `sessions[0]` (theo thứ tự primary key `examId`), khiến reload có thể khôi phục nhầm đề cũ thay vì đề mới nhất.
   - Các thao tác ghi (`recordExamAnswer`, `toggleExamFlag`, `startRandomExam`, `startFixedExam`, `clearActiveSession`) không tuần tự hóa và không bảo vệ chống stale write khi fire-and-forget.
2. **Lỗi `initDb()` và `QuotaExceededError` bị nuốt hoặc để app hoạt động sai trạng thái**:
   - `AppContext.tsx` chỉ gọi `console.error(...)` trong `initDb()` và không lưu trạng thái lỗi khởi tạo, khiến người dùng có thể tương tác như thể IndexedDB sẵn sàng dù DB mở thất bại.
   - Các lệnh ghi `saveActiveSession`, `recordExamAnswer`, `toggleExamFlag`, `submitExam`, `handleAnswerQuestion`, `handleToggleBookmark`, `resetAllProgress` không bắt/phân loại `QuotaExceededError` (kể cả dạng `NS_ERROR_DOM_QUOTA_REACHED` và lỗi bọc trong `DexieError.inner`/`cause`) và không có cơ chế rollback state lạc quan hay thông báo thân thiện `role="alert"`.
3. **Không có Submit Idempotency trong `submitExamAtomically()`**:
   - Trước đây, gọi `submitExamAtomically()` lặp lại cùng `examId` (double-click, auto-submit trùng manual submit, hoặc retry sau lỗi mạng/render) sẽ ghi đè `db.examHistory.put(record)`, nhân đôi `db.attempts.bulkAdd(...)`, và cộng dồn sai `db.progress` (`attempts`, `correctCount`, `incorrectCount`, `unansweredCount`).
4. **Phát hiện phụ trong kiểm thử**:
   - Khi sắp xếp `activeSession` theo `startedAt`, việc dùng phép trừ `bMs - aMs` khi cả hai timestamp không hợp lệ (`-Infinity - -Infinity`) sinh ra `NaN`, làm bỏ qua tie-breaker. Đã sửa sang so sánh tường minh `bMs > aMs ? 1 : -1`.

---

## 2. Thiết kế & Giải pháp Kỹ thuật

### 2.1. Active Session Nguyên tử, Tuần tự hóa & Chống Stale Write (`src/services/examEngine.ts`)
- **Transaction nguyên tử**: `saveActiveSession(session, { mode })` chạy trong `db.transaction('rw', db.activeSession, ...)`.
  - Khi `mode: 'replace'` (bắt đầu phiên mới): kiểm tra bản ghi đang có; nếu đang có phiên chưa nộp mới hơn (`existing.startedAt > incoming.startedAt`), bỏ qua stale write và trả về `false`; ngược lại xóa tất cả các `examId` khác bằng `bulkDelete` và `put(session)` trong cùng transaction. Nếu `put` lỗi (vd `QuotaExceededError`), toàn bộ transaction tự rollback — không mất phiên cũ.
  - Khi `mode: 'update'` (cập nhật đáp án/cờ): chỉ ghi khi `examId` vẫn tồn tại trong `db.activeSession` (ngăn thao tác ghi trễ ghi đè phiên mới hơn hoặc hồi sinh phiên đã nộp/hủy).
- **FIFO Serialization Queue**: Các thao tác `saveActiveSession`, `clearActiveSession`, `getActiveSession` đi qua hàng đợi tuần tự `enqueueActiveSessionOp` và cung cấp `flushActiveSessionWrites()` để đồng bộ hóa trước khi nộp bài.
- **Khôi phục đa bản ghi legacy (`getActiveSession`)**: Lọc phiên chưa nộp (`!isSubmitted`), sắp xếp theo `startedAt` mới nhất với tie-breaker deterministic `b.examId.localeCompare(a.examId)`, và dọn các bản ghi dư thừa/đã nộp trong một transaction nguyên tử (kiểm tra lại danh sách mới nhất bên trong transaction để an toàn trước ghi song song).
- **Cô lập Cram-120**: Không chạm vào bảng `db.cramSessions`.

### 2.2. Submit Idempotency & Phát hiện Xung đột (`src/services/attemptService.ts`)
- Trong cùng transaction `rw` (`db.examHistory, db.attempts, db.progress, db.activeSession`), `submitExamAtomically()` kiểm tra `const existingRecord = await db.examHistory.get(activeSession.examId)`.
- **Trường hợp trùng lặp hợp lệ (retry cùng bài thi)**: Hàm `findExamSubmitConflict(existingRecord, incomingRecord)` đối chiếu `profileId`, `startedAt`, `questionIds`, và `answers[*].selectedOptionId` (không yêu cầu trùng `completedAt` hay `actualDurationSeconds`). Nếu khớp: xóa `activeSession` còn sót (nếu có) và trả về `existingRecord` mà không ghi thêm `attempts` hay cập nhật lại `progress` (bảo toàn 100% ngữ nghĩa AUD-04 `unansweredCount`).
- **Trường hợp xung đột dữ liệu cùng `examId`**: Nếu payload khác `profileId`/`startedAt`/`questionIds`/`answers`, ném `ExamSubmitConflictError` mà không ghi đè `examHistory`, không nhân đôi `attempts`/`progress`, và không xóa `activeSession`.

### 2.3. Phân loại Lỗi Lưu trữ & Khôi phục `initDb()` (`src/utils/storageError.ts`, `src/context/AppContext.tsx`, `src/App.tsx`)
- **`src/utils/storageError.ts`**: Cung cấp hàm thuần `isQuotaExceededError()`, `classifyStorageError()`, `formatStorageErrorMessage()` xử lý trực tiếp `DOMException`, `NS_ERROR_DOM_QUOTA_REACHED`, `DexieError.inner`/`cause`, `OpenFailedError`/`SecurityError`/`InvalidStateError`, và `ExamSubmitConflictError`; luôn trả về thông báo tiếng Việt dễ hiểu, không rò rỉ stack trace.
- **`AppContext.tsx`**:
  - Quản lý `dbStatus: 'loading' | 'ready' | 'error'`, `dbInitError`, `storageAlert`, `retryInitDb()`, `dismissStorageAlert()`.
  - `initializeDb()` an toàn với React StrictMode (`isMountedRef` + `initRequestIdRef`), gọi `await db.open()` trong `try/catch` và tuyệt đối không xóa/reset DB khi mở thất bại.
  - `startRandomExam` / `startFixedExam` dùng persistence-first (`await saveActiveSession` trước khi chuyển state/view) và suffix duy nhất cho `examId`.
  - `recordExamAnswer` / `toggleExamFlag` dùng `activeSessionRef` + `lastPersistedSessionRef` + `sessionWriteSeqRef` để rollback UI nếu ghi thất bại và hiển thị cảnh báo `role="alert"`.
  - `submitExam` khóa tái nhập bằng `isSubmittingExamRef`, đợi `flushActiveSessionWrites()`, và báo lỗi thân thiện khi gặp quota/conflict.
- **`App.tsx`**: Hiển thị màn hình đang tải (`role="status"`), màn hình lỗi khởi tạo DB (`role="alert"`) kèm nút **"Thử kết nối lại"** (chặn tương tác sai khi DB lỗi), và banner cảnh báo lưu trữ (`role="alert" aria-live="assertive"`) có nút đóng.

---

## 3. Danh sách File Thay đổi

- `src/utils/storageError.ts` *(mới)*: bộ phân loại và định dạng thông báo lỗi IndexedDB / quota / conflict.
- `src/services/examEngine.ts`: `saveActiveSession`, `getActiveSession`, `clearActiveSession`, `flushActiveSessionWrites`, serialization queue và comparator deterministic.
- `src/services/attemptService.ts`: `ExamSubmitConflictError`, `findExamSubmitConflict`, kiểm tra idempotency trong `submitExamAtomically()`.
- `src/context/AppContext.tsx`: `dbStatus`, `dbInitError`, `storageAlert`, `retryInitDb`, `dismissStorageAlert`, persistence-first cho phiên thi, rollback ghi lỗi, guard submit.
- `src/App.tsx`: giao diện loading, màn hình khôi phục lỗi DB, banner cảnh báo lưu trữ.
- `src/services/__tests__/examEngine.idb.test.ts`: 10 integration tests (single-session replacement, Cram independence, tx rollback khi `put` lỗi, chặn stale write, FIFO queue, khôi phục đa bản ghi legacy, tie-breaker & mixed `isSubmitted`, `clearActiveSession`, lan truyền `QuotaExceededError`).
- `src/services/__tests__/attemptService.test.ts`: 14 tests (giữ toàn bộ AUD-04 + thêm idempotency tuần tự, concurrent `Promise.all`, và 4 trường hợp `ExamSubmitConflictError`).
- `src/utils/__tests__/storageError.test.ts` *(mới)*: 3 unit tests phân loại và định dạng lỗi lưu trữ.

Không thay đổi: `data/*`, Dexie DB name/schema v3/migrations, `package.json`, `bun.lock`, `.github/workflows/ci.yml`, `PHASE_B_AUD_04_REPORT.md`, và các báo cáo Phase A.

---

## 4. Quality Gates (so với Baseline sau AUD-04)

| Gate | Baseline (sau AUD-04) | Kết quả sau AUD-05 | Trạng thái |
|---|---|---|---|
| `bun install --frozen-lockfile` | 277 installs / 346 packages (no changes) | 277 installs / 346 packages (no changes) | **PASS** |
| `bunx tsc -b` | 0 errors | 0 errors | **PASS** |
| `bun run lint` | 0 errors, 8 warnings | 0 errors, 8 warnings | **PASS** |
| `bun run test:coverage` | 12/12 files, 134/134 tests | **13/13 files, 143/143 tests** | **PASS** |
| Service coverage (`src/services/`) | 100% Stmts/Funcs/Lines (891/891, 35/35), 97.17% Branches | **100% Stmts/Funcs/Lines (1021/1021, 42/42), 96.83% Branches (367/379)** (`attemptService.ts`: **100%** cả 4 chỉ số; `examEngine.ts`: **100% Stmts/Funcs/Lines**) | **PASS** |
| `bun run build` | PASS (`5.38s`, `vendor` `548.06 kB`) | PASS (`5.55s`, `vendor` `548.06 kB`) | **PASS** |
| `python3 scripts/validate_dataset.py` | 10/10 invariants PASS | 10/10 invariants PASS | **PASS** |
| `python3 tests/test_golden_fixtures.py` | 6/6 golden fixtures PASS | 6/6 golden fixtures PASS | **PASS** |

---

## 5. Rủi ro còn lại & Bước tiếp theo

- **Rủi ro còn lại**:
  - Xác minh giao diện lỗi DB / reload phiên thi trên trình duyệt thực sẽ được thực hiện đầy đủ tại Browser QA tổng hợp của Phase 5.
  - `cramEngine.ts` giữ nguyên contract hiện tại cho `saveCramSession()` / `loadActiveCramSession()` theo bộ test `cramEngine.idb.test.ts` đang có.
- **Bước tiếp theo**: **`AUD-06`** — Ổn định vòng đời timer trong `ExamView.tsx` để không reset `setInterval` mỗi khi chọn đáp án, gắn cờ hoặc re-render.
