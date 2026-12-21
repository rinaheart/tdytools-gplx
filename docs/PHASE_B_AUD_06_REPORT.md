# PHASE B / AUD-06 REPORT — Exam Timer Lifecycle Stability

> **Repository**: `rinaheart/tdytools-gplx`  
> **Branch**: `main` *(workspace container không có metadata `.git`)*  
> **Ngày hoàn tất**: `2026-12-21`  
> **Kết luận**: **PASS**

---

## 1. Root Cause & Discovery

Trước khi sửa, trong `src/components/ExamView.tsx`:

1. `useEffect` quản lý `setInterval` (trước đây ở dòng 118–137) khai báo dependency array là `[sessionId, isSubmitted, startedAtMs, allocatedSec, submitExam]`.
2. Hàm `submitExam` lấy từ `useApp()` (`AppContext.tsx`) đổi reference ở mỗi lần `AppProvider` re-render — bao gồm mọi lần người dùng chọn đáp án (`recordExamAnswer`), gắn cờ (`toggleExamFlag`) hoặc thay đổi trạng thái context bất kỳ.
3. Hệ quả:
   - Mỗi lần click chọn đáp án hoặc gắn cờ, `useEffect` chạy cleanup `clearInterval(timer)` và gọi lại `setInterval(updateRemaining, 1000)` — vừa gây nhiễu nhịp đếm, vừa tạo nguy cơ bỏ nhịp hiển thị giây.
   - `hasAutoSubmitted.current` không được reset khi chuyển sang `sessionId` mới nếu `ExamView` giữ nguyên mount, và không phối hợp với thao tác nộp bài thủ công (manual submit) tại mốc `0s`.

---

## 2. Thiết kế & Giải pháp Kỹ thuật

### 2.1. Trích xuất Timer Lifecycle Controller thuần (`src/utils/examTimer.ts`)
- **`computeRemainingSeconds(startedAtMs, allocatedSec, nowMs)`**: tính thời gian còn lại theo wall-clock, chống clock skew (`nowMs < startedAtMs` không vượt quá `allocatedSec`) và xử lý an toàn đầu vào không hợp lệ (`NaN`, `allocatedSec <= 0`).
- **`createExamTimerController(options)`**:
  - Khởi tạo tối đa 1 `setInterval` cho mỗi vòng đời phiên thi (`start()` idempotent, `stop()` dọn sạch `clearInterval`).
  - Đọc callback nộp bài mới nhất qua `getSubmitExam()` tại thời điểm hết giờ → triệt tiêu hoàn toàn stale closure.
  - Bảo đảm auto-submit chạy **tối đa 1 lần** (`autoSubmitted` + `submitted` guard) và dừng interval ngay sau khi kích hoạt.
  - Hỗ trợ `setManualSubmitInFlight(inFlight)` và `markSubmitted()`: khi người dùng nhấn nộp bài thủ công, auto-submit bị chặn xuyên suốt quá trình await; nếu manual submit thất bại khi vẫn còn thời gian (`left > 0`), timer tiếp tục đếm bình thường mà không bị đóng băng; nếu manual submit thất bại tại mốc `left <= 0`, timer tự dừng để tránh spam auto-submit lặp lại.

### 2.2. Tách `submitExam` ra khỏi dependency của timer effect (`src/components/ExamView.tsx`)
- Đồng bộ `submitExam` vào `submitExamRef` qua `useEffect(() => { submitExamRef.current = submitExam; }, [submitExam])`.
- Timer `useEffect` chỉ phụ thuộc vào `[sessionId, isSubmitted, startedAtMs, allocatedSec]` — **hoàn toàn tách biệt khỏi `submitExam`, `answers`, `flaggedQuestionIds`, và `currentIndex`**.
- Khi `sessionId` đổi sang đề mới: effect cũ dọn `controller.stop()`, effect mới tạo controller mới với `hasAutoSubmitted = false`, tính lại `remainingSeconds` theo `startedAtMs`/`allocatedSec` mới, đồng thời reset `currentIndex`, `showSubmitModal`, `showSheetDrawer`.
- Nút **"Nộp bài ngay"** bao bọc `await submitExam()` trong `setManualSubmitInFlight(true)` / `finally { setManualSubmitInFlight(false) }` để tránh race condition với auto-submit ở mốc `0s`.

---

## 3. Danh sách File Thay đổi

- `src/utils/examTimer.ts` *(mới)*: `computeRemainingSeconds`, `createExamTimerController`.
- `src/components/ExamView.tsx`: dùng `submitExamRef` + `createExamTimerController`, ổn định dependency array của timer effect, reset UI state khi đổi phiên, phối hợp manual submit với timer controller.
- `src/utils/__tests__/examTimer.test.ts` *(mới)*: 7 unit tests dùng Vitest fake timers bao phủ toàn bộ kịch bản vòng đời timer (single interval qua 30 lần đổi callback, latest submit callback không stale closure, auto-submit đúng 1 lần, manual submit chặn auto-submit, manual submit in-flight với lỗi lưu trữ, đổi phiên thi mới, và unmount cleanup).

Không thay đổi: `data/*`, Dexie schema v3, `package.json`, `bun.lock`, `.github/workflows/ci.yml`, `PHASE_B_AUD_04_REPORT.md`, `PHASE_B_AUD_05_REPORT.md`, và các báo cáo Phase A.

---

## 4. Quality Gates (so với Baseline sau AUD-05)

| Gate | Baseline (sau AUD-05) | Kết quả sau AUD-06 | Trạng thái |
|---|---|---|---|
| `bun install --frozen-lockfile` | 277 installs / 346 packages (no changes) | 277 installs / 346 packages (no changes) | **PASS** |
| `bunx tsc -b` | 0 errors | 0 errors | **PASS** |
| `bun run lint` | 0 errors, 8 warnings | 0 errors, 8 warnings | **PASS** |
| `bun run test:coverage` | 13/13 files, 143/143 tests | **14/14 files, 150/150 tests** | **PASS** |
| Service coverage (`src/services/`) | 100% Stmts/Funcs/Lines (1021/1021, 42/42), 96.83% Branches | **100% Stmts/Funcs/Lines (1021/1021, 42/42), 96.83% Branches (367/379)** | **PASS** |
| `bun run build` | PASS (`5.55s`, `vendor` `548.06 kB`) | PASS (`5.35s`, `vendor` `548.06 kB`) | **PASS** |
| `python3 scripts/validate_dataset.py` | 10/10 invariants PASS | 10/10 invariants PASS | **PASS** |
| `python3 tests/test_golden_fixtures.py` | 6/6 golden fixtures PASS | 6/6 golden fixtures PASS | **PASS** |

---

## 5. Rủi ro còn lại & Bước tiếp theo

- **Rủi ro còn lại**:
  - Xác minh trực tiếp số lần khởi tạo `setInterval` trên DOM thật của `ExamView` khi click nhiều đáp án và gắn cờ sẽ được bổ sung trong Browser QA tổng hợp ở Phase 5.
- **Bước tiếp theo**: **`AUD-07`** — Sửa resume `critical-repair` trong `CramDrillStage.tsx`, đồng bộ pause/resume timer tại `CramExamStage.tsx` & `Cram120Container.tsx`, và tôn trọng `profile.criticalMistakeFails` trong `evaluateExam()`.
