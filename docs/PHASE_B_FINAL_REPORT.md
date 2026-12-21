# PHASE B FINAL REPORT — Data Integrity, Business Logic & Backup Security

> **Repository**: `rinaheart/tdytools-gplx`  
> **Branch**: `main` *(môi trường container không chứa thư mục `.git`; không thực hiện commit/push)*  
> **Ngày hoàn tất**: `2026-12-21`  
> **Trạng thái chung**: **PHASE B COMPLETED / PASS**  
> **Phạm vi**: Hoàn tất toàn bộ Phase B (`AUD-04` *(đã nghiệm thu trước đó, 0 regression)* + `AUD-05`, `AUD-06`, `AUD-07`, `AUD-08` + Phase 5 Integration & Browser QA).

---

## 1. Executive Summary

**Kết luận: PASS (PHASE B COMPLETED).**

Toàn bộ các mục tiêu bảo vệ tính toàn vẹn dữ liệu, độ ổn định vòng đời thi, đồng bộ phiên Cram-120 và an toàn sao lưu/khôi phục trong **Phase B (`AUD-04` → `AUD-08`)** đã được triển khai, kiểm thử đơn vị/tích hợp (`Vitest` + `fake-indexeddb`) và xác minh trên trình duyệt thật (`Headless Chromium` qua `playwright-cli` ở 3 kích thước viewport `1440×900`, `390×844`, `360×800`).

Các bất biến hệ thống được bảo toàn 100%:
- **Dexie Database**: Giữ nguyên tên `GplxDatabase_v1`, **schema version 3**, danh sách bảng, index và không thêm/sửa migration.
- **Dataset 600 câu hỏi & luật chấm thi chính thức**: Không sửa `data/*`, `scripts/validate_dataset.py` (10/10 PASS), `tests/test_golden_fixtures.py` (6/6 PASS), quy chế `B_2025_TRANSITION` (30 câu, 20 phút, đạt ≥27/30 và không sai điểm liệt).
- **Dependencies & CI**: Không thay đổi `package.json`, `bun.lock`, `.github/workflows/ci.yml`; `bun install --frozen-lockfile` PASS.
- **Chất lượng mã nguồn**: **15/15 test files, 168/168 tests PASS**; coverage `src/services/` đạt **99.63% Statements/Lines, 98.06% Branches, 100% Functions**; `tsc -b` **0 errors**; `ESLint` **0 errors, 2 warnings** *(giảm từ 8 xuống 2 nhờ khắc phục triệt để hook dependencies trong `Cram120Container.tsx` và `CramExamStage.tsx`, không dùng `eslint-disable`)*.

---

## 2. Trạng thái từng AUD trong Phase B

| AUD | Hạng mục | Trạng thái | Báo cáo chi tiết | Tóm tắt xác minh |
|---|---|---|---|---|
| **AUD-04** | Câu bỏ trống & Review Queue Integrity | **PASS** *(không regression)* | `docs/PHASE_B_AUD_04_REPORT.md` | Câu thường & điểm liệt bỏ trống vào Review Queue (`unansweredCount`, `lastUnansweredAt`), không tạo `AttemptRecord` giả; xác minh cả unit test, backup round-trip (`AUD-08`) và nhãn `"Bỏ trống"` trên trình duyệt. |
| **AUD-05** | Active Session Integrity, Storage Error Handling & Submit Idempotency | **PASS** | `docs/PHASE_B_AUD_05_REPORT.md` | `saveActiveSession` nguyên tử (`replace`/`update`) + FIFO serialization queue + deterministic legacy recovery; `submitExamAtomically` idempotent & reject payload conflict; xử lý `initDb()` fail & `QuotaExceededError` với rollback UI. |
| **AUD-06** | Exam Timer Lifecycle Stability | **PASS** | `docs/PHASE_B_AUD_06_REPORT.md` | Tách `src/utils/examTimer.ts` & ref cho `submitExam` trong `ExamView.tsx`; `setInterval` chỉ khởi tạo đúng 1 lần cho mỗi `session.examId` (xác nhận `0` lần tạo/hủy thêm khi chọn đáp án & gắn cờ trên trình duyệt). |
| **AUD-07** | Cram-120 Resume, Pause/Resume Timer Sync & `criticalMistakeFails` | **PASS** | `docs/PHASE_B_AUD_07_REPORT.md` | `CramDrillStage` khôi phục đúng `criticalRepairRemainingIds`; `CramExamStage` & `Cram120Container` đồng bộ `isPaused`/timing ref không tính trùng thời gian pause; `evaluateExam` tôn trọng `profile.criticalMistakeFails`. |
| **AUD-08** | Strict Backup Validation, Atomic Import/Export & 5 MiB Guard | **PASS** | `docs/PHASE_B_AUD_08_REPORT.md` | Tách `src/services/backupService.ts` (v1/v2 strict whitelist + chặn `__proto__`/`constructor`/`prototype` + UTF-8 byte guard + atomic rollback); `SettingsView.tsx` chặn file >5 MiB trước `FileReader.readAsText()`. |

---

## 3. Baseline Trước và Sau Phase B

| Chỉ số | Baseline sau Phase A (`AUD-03`) | Baseline sau `AUD-04` | Kết quả cuối Phase B (`AUD-08` + Phase 5) | Biến động |
|---|---|---|---|---|
| Vitest Test Files | 12/12 | 12/12 | **15/15** | +3 test files (`storageError`, `examTimer`, `backupService`) |
| Vitest Tests | 129/129 | 134/134 | **168/168** | **+39 tests** so với đầu Phase B (**+34 tests** trong `AUD-05..08`) |
| `src/services/` Statements | 100% (861/861) | 100% (891/891) | **99.63% (2171/2179)** | 4/5 service files đạt 100%; `backupService.ts` mới đạt **99.25%** |
| `src/services/` Branches | 96.68% (292/302) | 97.17% (310/319) | **98.06% (810/826)** | **+1.38 điểm %** (tăng cao dù thêm validator phức tạp) |
| `src/services/` Functions | 100% (33/33) | 100% (35/35) | **100% (69/69)** | Giữ vững **100%** |
| `src/services/` Lines | 100% (861/861) | 100% (891/891) | **99.63% (2171/2179)** | Tương ứng Statements |
| `tsc -b` | 0 errors | 0 errors | **0 errors** | Ổn định |
| `ESLint` | 0 errors, 8 warnings | 0 errors, 8 warnings | **0 errors, 2 warnings** | **Giảm 6 warnings** ở `Cram120Container` & `CramExamStage` |
| Production Build (`bun run build`) | PASS (5.78s) | PASS (5.38s) | **PASS (5.61s)** | `vendor` 548.06 kB (không đổi — thuộc Phase D) |
| Dataset Validation (Python) | 10/10 | 10/10 | **10/10** | Không đổi |
| Golden Fixtures (Python) | 6/6 | 6/6 | **6/6** | Không đổi |

> *Ghi chú 2 ESLint warnings còn lại (cố tình giữ nguyên theo roadmap Phase E)*: `src/context/AppContext.tsx:624` (`react-refresh/only-export-components`) và `src/features/cram/stages/FailureAnalysisStage.tsx:45` (`react-hooks/exhaustive-deps`).

---

## 4. Active-Session Policy và Legacy Recovery (`AUD-05`)

- **Chính sách đơn phiên nguyên tử (`Single Active Session`)**:
  - `saveActiveSession(session, { mode: 'replace' | 'update' })` trong `src/services/examEngine.ts` chạy trong Dexie `rw` transaction.
  - Khi bắt đầu đề mới (`mode: 'replace'`), hệ thống `clear()` toàn bộ bản ghi cũ rồi `put()` phiên mới trong cùng transaction, bảo đảm `db.activeSession.count() === 1`.
  - Khi cập nhật đáp án/gắn cờ (`mode: 'update'`), hệ thống kiểm tra phiên có khớp `examId` hiện hành và chưa bị dọn/thay thế; nếu đã bị thay hoặc đã nộp, cập nhật bị từ chối có kiểm soát để không ghi đè lại phiên đã kết thúc.
  - `clearActiveSession(examId?)` hỗ trợ xóa đích danh hoặc xóa toàn bộ an toàn.
- **Khôi phục đa bản ghi legacy (`getActiveSession()`)**:
  - Nếu DB hiện hữu từ phiên bản cũ có >1 bản ghi trong `activeSession`, `getActiveSession()` sắp xếp xác định (deterministic) theo `startedAt` mới nhất (xử lý an toàn cả chuỗi timestamp không hợp lệ, tránh comparator `NaN`) rồi tie-break theo `examId`, chọn đúng phiên mới nhất và dọn sạch các bản ghi dư thừa trong transaction.
- **Xử lý lỗi lưu trữ & khởi tạo DB (`src/utils/storageError.ts`, `AppContext.tsx`, `App.tsx`)**:
  - Phân loại lỗi lưu trữ (`QuotaExceededError`, `DatabaseClosedError`, `OpenFailedError`, `InvalidStateError`, `AbortError`) sang thông điệp tiếng Việt an toàn, không lộ stack trace thô.
  - `AppContext` thêm `dbStatus` (`loading` | `ready` | `error`), `dbInitError`, `storageAlert`, `retryInitDb()`, `dismissStorageAlert()`.
  - Khi khởi động đề thi mới, hệ thống ghi xuống IndexedDB trước khi mở màn hình thi (**persistence-first**); khi ghi đáp án/gắn cờ/Cram thất bại, UI rollback về trạng thái đã lưu trước đó và hiển thị cảnh báo `role="alert"` (không báo lưu thành công giả).

---

## 5. Race-Condition Protection và Submit Idempotency (`AUD-05`)

- **Serialization queue cho ghi phiên thi**: `examEngine.ts` duy trì chuỗi tuần tự hóa FIFO (`activeSessionWriteQueue`) và hàm `flushActiveSessionWrites()`, ngăn hai thao tác lưu đáp án/gắn cờ liên tiếp ghi đảo thứ tự hoặc chen vào giữa lúc xóa phiên.
- **Submit idempotency & conflict detection (`src/services/attemptService.ts`)**:
  - Trong `submitExamAtomically(record, activeSession)` (transaction `rw` trên `examHistory`, `attempts`, `progress`, `activeSession`):
    1. Kiểm tra bản ghi `existing = await db.examHistory.get(record.id)`.
    2. Nếu chưa tồn tại: ghi `examHistory`, ghi `attempts` (chỉ câu có `selectedOptionId`), cập nhật `progress` (cả câu trả lời và câu bỏ trống theo `AUD-04`), xóa `activeSession`.
    3. Nếu đã tồn tại và payload tương đương (`findExamSubmitConflict(existing, record) === null`): trả về bản ghi hiện hữu (idempotent no-op), **không ghi trùng `attempts`, không tăng trùng `progress`**, đồng thời dọn `activeSession` nếu còn sót.
    4. Nếu đã tồn tại nhưng payload mâu thuẫn (`score`, `passed`, `answers`, `questionIds`, ... khác nhau): ném `ExamSubmitConflictError` để bảo vệ lịch sử thi đã ghi.
- **Chống double-submit phía UI**: `AppContext.tsx` dùng `isSubmittingExamRef` kết hợp khóa đồng thời với cơ chế idempotent của `attemptService.ts`.

---

## 6. Timer Lifecycle Verification (`AUD-06`)

- **Kiến trúc `src/utils/examTimer.ts`**:
  - `computeRemainingSeconds(startedAtMs, allocatedSeconds, nowMs)` tính thời gian còn lại thuần túy theo đồng hồ hệ thống, chống drift khi tab ngủ nền.
  - `createExamTimerController(...)` quản lý `setInterval` tập trung với `start()`, `stop()`, `markSubmitted()`, `setManualSubmitInFlight(inFlight)`.
  - Đảm bảo auto-submit chỉ kích hoạt **đúng 1 lần** khi hết giờ, và bỏ qua auto-submit nếu manual submit đang in-flight hoặc bài đã nộp.
- **Tích hợp `src/components/ExamView.tsx`**:
  - Lưu `submitExam` qua `submitExamRef` được cập nhật đồng bộ.
  - `useEffect` khởi tạo timer chỉ phụ thuộc vào `[sessionId, isSubmitted, startedAtMs, allocatedSec]`.
  - Khi chuyển sang `sessionId` khác, state nội bộ (`currentIndex`, `showSubmitModal`, `filterMode`, ...) được reset sạch.
- **Bằng chứng kiểm thử**:
  - 7 unit tests fake-timer trong `src/utils/__tests__/examTimer.test.ts` (ổn định interval, chống drift, auto-submit 1 lần, manual submit race guard, cleanup khi unmount).
  - Browser QA trên `ExamView`: đo trực tiếp qua monkey-patch `window.setInterval`/`clearInterval` cho thấy trong suốt 5–6 thao tác chọn đáp án & gắn cờ, **`deltaCreatesDuringAnswersAndFlags === 0`** và **`deltaClearsDuringAnswersAndFlags === 0`**.

---

## 7. Cram-120 Resume / Pause Verification (`AUD-07`)

- **Khôi phục `critical-repair` (`src/services/cramEngine.ts` + `CramDrillStage.tsx`)**:
  - Thêm helper thuần túy `resolveCriticalRepairInitialState(session, allQuestions)` tính nhất quán `drillQuestions`, `mistakeIds` và `currentIndex` từ `session.criticalRepairRemainingIds` khi đang ở stage `critical-repair`.
  - `getCramDrillQuestions('critical-repair', ...)` đồng bộ dùng đúng danh sách câu điểm liệt còn lại, ngăn mất tiến độ sửa lỗi khi reload (F5).
- **Đồng bộ Pause/Resume timer (`CramExamStage.tsx` + `Cram120Container.tsx`)**:
  - Thêm các hàm thuần túy `computeCramExamActiveElapsedSeconds()`, `computeCramExamRemainingSeconds()`, `computeCramSessionRemainingSeconds()` trong `cramEngine.ts`.
  - Trong `CramExamStage.tsx`, `activeTiming` chỉ phụ thuộc vào 3 giá trị nguyên thủy (`activeStartedAt`, `activeTotalPausedSeconds`, `activePausedAt`) nên thao tác chọn đáp án/gắn cờ không reset bộ đếm.
  - Đồng bộ `isPausedRef`, `draftTimingRef`, `executeSubmitRef`; đóng băng đồng hồ khi `isPaused === true`, không auto-submit khi đang tạm dừng, cộng `pausedDuration` đúng 1 lần khi Resume kể cả sau khi reload giữa lúc đang Pause.
  - Trong `Cram120Container.tsx`, cập nhật `currentSessionRef` đồng bộ, dùng `computeCramSessionRemainingSeconds` đóng băng HUD tổng khi tạm dừng, dùng `loadedExamIdsRef` & `handleSessionExpiredRef` — đồng thời triệt tiêu sạch toàn bộ 6 ESLint hook warnings của Cram mà không dùng `eslint-disable`.

---

## 8. Critical Rule `true` / `false` Verification (`AUD-07`)

- Trong `evaluateExam()` (`src/services/examEngine.ts`):
  - `hasCriticalMistake` vẫn luôn được tính độc lập dựa trên việc có câu điểm liệt nào trả lời sai hoặc bỏ trống hay không (dữ liệu phân tích không đổi).
  - Điều kiện `passed` được cập nhật thành: `correctCount >= profile.passThreshold && !(criticalMistakeFails && hasCriticalMistake)` với `criticalMistakeFails = profile.criticalMistakeFails ?? true`.
- Với profile chính thức **`B_2025_TRANSITION`** (`criticalMistakeFails: true`), hành vi chấm thi giữ nguyên **100%** (golden fixtures 6/6 PASS).
- Với profile thử nghiệm/tương lai có **`criticalMistakeFails: false`**, bài thi đạt ngưỡng điểm vẫn `passed: true` trong khi `hasCriticalMistake: true` vẫn được ghi nhận chính xác.
- Đã thay thế characterization test cũ bằng 3 unit tests trực tiếp trong `src/services/__tests__/examEngine.test.ts`.

---

## 9. Backup v1 / v2 Compatibility (`AUD-08`)

- `src/services/backupService.ts` hỗ trợ tường minh cả hai định dạng:
  - **Schema v1 (legacy)**: không có `attempts` và `cramSessions` (tự động chuẩn hóa thành mảng rỗng khi import), tương thích ngược trường `UserProgressItem` chưa có metadata `AUD-04`.
  - **Schema v2 (hiện hành)**: đầy đủ `progress`, `bookmarks`, `examHistory`, `attempts`, `cramSessions`, `settings` (bao gồm `darkMode`) và giữ nguyên toàn bộ trường tùy chọn `unansweredCount`, `lastUnansweredAt` của `AUD-04`.
- **Export (`exportBackupData`)**: đọc snapshot nhất quán trong `readonly` Dexie transaction trên `progress`, `examHistory`, `attempts`, `cramSessions`; xuất `schemaVersion: 2`, `exportedAt`, `appVersion`, `data`, và **không xuất `activeSession`** đang thi dở.
- Xác minh round-trip `exportBackupData() → JSON.stringify → importBackupData()` bảo toàn nguyên vẹn toàn bộ bản ghi.

---

## 10. Strict Validation và Atomic Rollback (`AUD-08`)

- **Kiểm tra kích thước byte hai lớp**:
  - Tầng UI (`SettingsView.tsx`): `validateBackupFile(file)` kiểm tra `file.size === 0` và `file.size > MAX_BACKUP_FILE_BYTES (5 * 1024 * 1024 = 5 MiB)` **trước khi gọi `FileReader.readAsText()`**, có xử lý `onload`, `onerror`, `onabort`, abort khi unmount, reset `input.value` để chọn lại cùng file, và khóa nút trong lúc `isImporting`.
  - Tầng Service (`backupService.ts`): kiểm tra UTF-8 byte length thực qua `TextEncoder` (không chỉ dựa vào `string.length`), chống lách giới hạn bằng ký tự đa byte.
- **Chống Prototype Pollution & Strict Whitelisting**:
  - Duyệt đệ quy từ chối mọi object có own property `__proto__`, `constructor`, hoặc `prototype`.
  - Kiểm tra chặt cấu trúc từng record trên cả 4 store + `bookmarks` + `settings`: `questionId` phải tồn tại trong ngân hàng 600 câu, `optionId` phải thuộc danh sách đáp án hợp lệ của đúng câu hỏi đó, mọi số đếm là integer không âm (`Number.isSafeInteger`), kiểm tra `Number.isFinite()`, enum hợp lệ, timestamp ISO hợp lệ, chặn trùng ID (`examHistory`, `attempts`, `cramSessions`), key `progress[key]` phải khớp `item.questionId`, và kiểm tra sâu các trường lồng nhau của `CramSession` (`activeCramExam`, `stage`, `triageMistakeIds`, `criticalRepairRemainingIds`, ...).
  - Bất kỳ record lỗi nào (kể cả ở cuối file) sẽ làm **reject toàn bộ** trước khi mở transaction ghi (**zero partial import**).
- **Atomic Import & Rollback**:
  - Chỉ mở `db.transaction('rw', db.progress, db.examHistory, db.attempts, db.cramSessions, db.activeSession, ...)` sau khi validate & sanitize đạt 100%.
  - Xóa và nạp nguyên tử trong cùng transaction (đồng thời dọn `activeSession` cũ để không lệch trạng thái).
  - Nếu có lỗi ghi (vd `QuotaExceededError` giả lập trong unit test), Dexie rollback toàn bộ — dữ liệu hiện có trong DB giữ nguyên 100%, không reset DB và không cập nhật `darkMode`/React state.

---

## 11. AUD-04 Metadata Round-Trip

- Khi câu hỏi thường hoặc câu điểm liệt bị bỏ trống trong đề thi (`AUD-04`), `db.progress` lưu `unansweredCount` và `lastUnansweredAt` mà không tạo `AttemptRecord` giả.
- `exportBackupData()` xuất đầy đủ `unansweredCount` và `lastUnansweredAt` trong `data.progress[questionId]`.
- `validateAndSanitizeBackup()` kiểm định `unansweredCount` (integer ≥ 0) và `lastUnansweredAt` (ISO timestamp hợp lệ) khi có mặt, đồng thời cho phép vắng mặt đối với backup v1/v2 cũ.
- Đã kiểm chứng cả trong unit test (`backupService.test.ts`) và trên trình duyệt thật (import backup v2 có `unansweredCount: 3`, reload trang, xác minh `progress` và badge `Câu sai 1` bảo toàn nguyên vẹn).

---

## 12. Danh sách File Thay đổi (Toàn Phase B: `AUD-04` → `AUD-08`)

### Mã nguồn tạo mới
- `src/utils/storageError.ts` — phân loại & định dạng lỗi IndexedDB / backup sang tiếng Việt an toàn.
- `src/utils/examTimer.ts` — bộ tính giờ chống drift & timer controller ổn định cho `ExamView`.
- `src/services/backupService.ts` — strict validator, chống prototype pollution, atomic import/export, pre-read file guard 5 MiB.

### Mã nguồn cập nhật
- `src/types/quiz.ts` — bổ sung `unansweredCount?`, `lastUnansweredAt?` trên `UserProgressItem` (`AUD-04`).
- `src/services/learningEngine.ts` — `updateProgressOnUnanswered()`, Review Queue & priority score cho câu bỏ trống (`AUD-04`).
- `src/services/attemptService.ts` — ghi nhận câu bỏ trống (`AUD-04`), idempotent submit & `ExamSubmitConflictError` (`AUD-05`).
- `src/services/examEngine.ts` — atomic `saveActiveSession`, FIFO queue, `flushActiveSessionWrites`, legacy multi-row recovery (`AUD-05`); `evaluateExam` tôn trọng `profile.criticalMistakeFails` (`AUD-07`).
- `src/services/cramEngine.ts` — `resolveCriticalRepairInitialState`, bộ hàm tính thời gian active/pause cho Cram (`AUD-07`).
- `src/context/AppContext.tsx` — `dbStatus`/`storageAlert`/`retryInitDb`, StrictMode-safe `initializeDb()`, persistence-first exam start, rollback khi ghi lỗi, `isSubmittingExamRef` (`AUD-05`); ủy thác backup cho `backupService.ts` (`AUD-08`).
- `src/App.tsx` — trạng thái đang tải `role="status"`, màn hình phục hồi lỗi DB `role="alert"` có nút thử lại, banner cảnh báo lưu trữ (`AUD-05`).
- `src/components/ReviewQueueView.tsx` — nhãn `"Bỏ trống"` cho câu bỏ trống có `attempts === 0` (`AUD-04`).
- `src/components/ExamView.tsx` — dùng `createExamTimerController` + `submitExamRef`, reset UI theo `sessionId` (`AUD-06`).
- `src/features/cram/stages/CramDrillStage.tsx` — khởi tạo `critical-repair` nhất quán từ `resolveCriticalRepairInitialState` (`AUD-07`).
- `src/features/cram/stages/CramExamStage.tsx` — primitive deps cho `activeTiming`, đồng bộ refs pause/submit, gỡ 4 ESLint hook warnings (`AUD-07`).
- `src/features/cram/Cram120Container.tsx` — đồng bộ `currentSessionRef`, đóng băng HUD timer khi pause, gỡ 2 ESLint hook warnings (`AUD-07`).
- `src/components/SettingsView.tsx` — `validateBackupFile(file)` trước `readAsText`, đầy đủ `onload`/`onerror`/`onabort`/unmount abort, `isImporting` lock (`AUD-08`).

### Kiểm thử tạo mới / cập nhật
- `src/utils/__tests__/storageError.test.ts` (mới — 3 tests)
- `src/utils/__tests__/examTimer.test.ts` (mới — 7 tests)
- `src/services/__tests__/backupService.test.ts` (mới — 13 tests)
- `src/services/__tests__/learningEngine.test.ts` (cập nhật — 25 tests)
- `src/services/__tests__/attemptService.test.ts` (cập nhật — 14 tests)
- `src/services/__tests__/examEngine.idb.test.ts` (cập nhật — 10 tests)
- `src/services/__tests__/examEngine.test.ts` (cập nhật — 33 tests)
- `src/services/__tests__/cramEngine.test.ts` (cập nhật — 15 tests)

### Tài liệu báo cáo & roadmap
- `docs/PHASE_B_AUD_04_REPORT.md` *(từ lượt trước — giữ nguyên không chỉnh sửa)*
- `docs/PHASE_B_AUD_05_REPORT.md` (mới)
- `docs/PHASE_B_AUD_06_REPORT.md` (mới)
- `docs/PHASE_B_AUD_07_REPORT.md` (mới)
- `docs/PHASE_B_AUD_08_REPORT.md` (mới)
- `docs/PHASE_B_FINAL_REPORT.md` (tài liệu này)
- `docs/REMEDIATION_ROADMAP.md` (đồng bộ trạng thái Phase B `Completed (PASS)` & đề xuất Phase C)
- `docs/FULL_CODEBASE_AUDIT.md` (đồng bộ trạng thái `AUD-04..08`, bảo toàn nguyên bản baseline Phase 0)

---

## 13. Regression Tests Tổng hợp (15/15 Files — 168/168 PASS)

| Nhóm kiểm thử | Files | Số tests | Trọng tâm bảo vệ |
|---|---|---:|---|
| Core Exam & Fixed Coverage | `examEngine.test.ts`, `fixedExamCoverage.test.ts` | 38 | Ma trận 30 câu, 60 câu điểm liệt, `criticalMistakeFails: true/false`, độ phủ 18 đề mẫu |
| Active Session & IDB Integrity | `examEngine.idb.test.ts`, `attemptService.test.ts`, `storageError.test.ts` | 27 | Atomic replace/update, FIFO queue, legacy multi-row recovery, `AUD-04` unanswered, idempotent submit, conflict error, rollback |
| Learning & Cram-120 | `learningEngine.test.ts`, `cramEngine.test.ts` | 40 | Mastery/Review Queue, unanswered priority, `critical-repair` resume, pause/reload/resume timing |
| Exam Timer Lifecycle | `examTimer.test.ts` | 7 | Fake timers, drift resistance, single auto-submit, manual submit race guard, unmount cleanup |
| Backup Security & Atomic Import | `backupService.test.ts` | 13 | v1/v2 round-trip, AUD-04 round-trip, UTF-8 >5 MiB, prototype pollution, fuzzing 4 stores, zero partial import, `QuotaExceededError` rollback |
| Phase A PWA / SW / ErrorBoundary | `swUpdateLifecycle.test.ts`, `swAssets.test.ts`, `appErrorBoundary.test.ts`, `pwaManifest.test.ts`, `vercelConfig.test.ts`, `swPrecacheIntegrity.test.ts` | 43 | Toàn bộ bảo vệ PWA & offline Phase A không regression |

---

## 14. Quality Gates Cuối cùng

| Gate | Lệnh chạy | Kết quả đo thực tế | Trạng thái |
|---|---|---|---|
| Frozen Install | `bun install --frozen-lockfile` | 277 installs / 346 packages, no changes | **PASS** |
| TypeScript | `bunx tsc -b` | 0 errors | **PASS** |
| ESLint | `bun run lint` | **0 errors, 2 warnings** *(giảm từ 8)* | **PASS** |
| Vitest Suite | `bun run test:coverage` | **15/15 test files, 168/168 tests PASS** | **PASS** |
| Service Coverage | `src/services/**/*.ts` | **99.63% Stmts (`2171/2179`), 98.06% Branches (`810/826`), 100% Funcs (`69/69`), 99.63% Lines (`2171/2179`)** | **PASS** |
| Production Build | `bun run build` | PASS (`5.61s`; `vendor` 548.06 kB / 168.20 kB gzip; `index` 331.55 kB / 63.66 kB gzip; `Cram120Container` 81.21 kB / 14.81 kB gzip) | **PASS** |
| Dataset Invariants | `python3 scripts/validate_dataset.py` | **10/10 invariants PASS** | **PASS** |
| Golden Fixtures | `python3 tests/test_golden_fixtures.py` | **6/6 golden fixtures PASS** | **PASS** |

Chi tiết coverage từng file trong `src/services/`:
- `attemptService.ts`: **100% / 100% / 100% / 100%**
- `backupService.ts`: **99.25% / 99.03% / 100% / 99.25%**
- `cramEngine.ts`: **100% / 94.73% / 100% / 100%**
- `examEngine.ts`: **100% / 96.49% / 100% / 100%**
- `learningEngine.ts`: **100% / 100% / 100% / 100%**

---

## 15. Browser QA và Môi trường Thực hiện

- **Môi trường**: Headless Chromium thông qua `playwright-cli` chạy trực tiếp trên ứng dụng đang phục vụ tại `http://localhost:3000` sau khi compile & khởi động lại server với toàn bộ mã nguồn Phase B.
- **Kết quả kiểm chứng các luồng nghiệp vụ**:
  1. **Exam Timer Stability (`AUD-06`)**: Theo dõi trực tiếp `window.setInterval` / `window.clearInterval` trong `ExamView`; qua 5–6 thao tác chọn đáp án và gắn cờ liên tiếp, số lần tạo mới thêm là `0` (`deltaCreatesDuringAnswersAndFlags === 0`) và số lần clear thêm là `0` (`deltaClearsDuringAnswersAndFlags === 0`).
  2. **Active Session & Replace / Reload (`AUD-05`)**: Reload khi đang làm đề hiển thị nút `"Tiếp tục bài thi"` (`activeSessionCount === 1`); mở Đề mẫu #1 thay thế nguyên tử phiên ngẫu nhiên cũ (`["exam_..."] → ["fixed_exam_1_..."]`, `replacedCleanly: true`); nộp bài xóa sạch `activeSession` (`afterSubmitIdsCount === 0`).
  3. **AUD-04 Blank Questions → Review Queue**: Nộp bài còn câu bỏ trống → mở tab `Câu sai` → xác nhận hiển thị badge `"Bỏ trống"` (`hasBlankBadge: true`).
  4. **Cram-120 `critical-repair` Resume & `exam-1` Pause/Reload/Resume (`AUD-07`)**:
     - Import phiên Cram có `triageMistakeIds: ["q-19","q-20","q-21"]` và `criticalRepairRemainingIds: ["q-20","q-21"]` → resume chỉ hiển thị đúng `Câu 1 / 2` (`showsOnlyRemaining2: true`).
     - Bấm Tạm dừng → Reload → giữ nguyên trạng thái `TẠM DỪNG` (`stillPausedAfterReload: true`) và vẫn `Câu 1 / 2` → bấm Tiếp tục hoạt động sạch (`resumedCleanly: true`).
     - Chuyển sang `exam-1`, bấm Tạm dừng tại `18:56`, chờ `2.2s` → đồng hồ đóng băng ở `18:56` (`frozenWhilePaused: true`), bấm Tiếp tục → vẫn `18:56` (không bị tính trùng thời gian tạm dừng).
  5. **Backup Pre-Read Guard & Strict Validation (`AUD-08`)**:
     - Theo dõi `FileReader.prototype.readAsText`: chọn file `>5 MiB` (`5*1024*1024 + 2048` bytes) bị từ chối với **`readCallsAfterBig === 0`** và hiển thị `role="alert"` (`"Dung lượng file sao lưu vượt quá giới hạn tối đa 5 MB. Hệ thống đã từ chối đọc file này."`).
     - Chọn file JSON lỗi cú pháp (`{bad json`) bị từ chối với `role="alert"` (`"File sao lưu không đúng cú pháp JSON hợp lệ."`), dữ liệu DB hiện tại không đổi (`progressCountAfterBad: 30, examCountAfterBad: 1`).
     - Import bản sao lưu v2 hợp lệ có `unansweredCount: 3` thành công (`role="status"`), tồn tại bền vững sau reload (`progressCountAfterValid: 1`, badge `Câu sai 1`).
- **Kiểm tra đa kích thước màn hình & Console**:
  - Desktop `1440×900`: `scrollWidth === clientWidth` (`1440/1440`, 0 horizontal overflow).
  - Mobile `390×844`: `scrollWidth === clientWidth` (`390/390`, 0 horizontal overflow).
  - Mobile hẹp `360×800` (Cram-120 Exam & Dashboard): `scrollWidth === clientWidth` (`360/360`, 0 horizontal overflow).
  - Console / Page Errors: **0 Console Errors, 0 Console Warnings, 0 Page Errors**.

---

## 16. Kiểm chứng Chưa Thực hiện (Ngoài Container) & Rủi ro Còn lại

### Kiểm chứng ngoài môi trường cục bộ chưa thực hiện
1. Chạy end-to-end workflow `.github/workflows/ci.yml` trực tiếp trên **GitHub Actions runner** thật.
2. Kiểm tra hành vi HTTP headers/caching trên **Vercel Edge** production thật.
3. Kiểm thử thủ công trên thiết bị di động thật (**Safari iOS**, **Android Chrome** phổ thông) với quota bộ nhớ thật của trình duyệt.
4. Đối chiếu `git status` / `git diff` (môi trường container không có thư mục `.git`).

### Rủi ro còn lại (đã nằm trong phạm vi các Phase kế tiếp)
1. **Accessibility & Mobile UX (`AUD-10`, `AUD-11` — Phase C)**: Các modal hiện tại vẫn chưa dùng `<AccessibleDialog>` có focus-trap; tab phiếu câu hỏi trên Desktop và kích thước touch target trên mobile sẽ được chuẩn hóa ở Phase C.
2. **Kích thước bundle & kho ảnh (`AUD-09` — Phase D)**: `vendor` chunk vẫn là `548.06 kB` (>500 kB) và 318 ảnh PNG vẫn là `36.09 MB`; dự kiến xử lý ở Phase D.
3. **Kiến trúc `AppContext` & 2 ESLint warnings còn lại (`AUD-12`, `AUD-14`, `AUD-15` — Phase E)**: `AppContext.tsx:624` (`react-refresh/only-export-components`) và `FailureAnalysisStage.tsx:45` (`react-hooks/exhaustive-deps`) cùng việc chia tách Context và URL routing thuộc phạm vi Phase E.
4. **Giới hạn nghiệp vụ bộ 18 đề mẫu (`AUD-03`)**: Copy UI đã trung thực (`341/600` câu, `14/60` điểm liệt); phương án thuật toán dài hạn vẫn chờ quyết định sản phẩm.

---

## 17. Đề xuất Task Tiếp theo

Chuyển sang **Phase C — Accessibility (WCAG 2.2 AA), Mobile UX & Sửa lỗi Hiển thị (P1)** theo `docs/REMEDIATION_ROADMAP.md`:
1. **`AUD-10`**: Xây dựng primitive `<AccessibleDialog>` (focus trap, return focus, Esc close, body scroll lock) thay thế toàn bộ 6 modal hiện có; hợp nhất còn đúng 1 `<h1>` tại `ExamRoomView.tsx`; bổ sung `aria-live` cho phản hồi đáp án và mốc cảnh báo thời gian thi.
2. **`AUD-11`**: Khắc phục tràn tab phiếu câu hỏi trên Desktop (`ExamView`, `CramExamStage`), bật Focus Mode thu gọn Sidebar khi thi Desktop, chuẩn hóa touch target `≥ 44×44px` trên mobile, hiển thị `%` tiến độ chương trên mobile Dashboard và lưu `currentIndex` ôn tập theo bộ lọc.
3. **`AUD-16` (phần copy rõ ràng)**: Loại bỏ jargon kỹ thuật (`Blueprint`, `seeded RNG`, `Spaced Learning`, `B_2025_TRANSITION`) và đồng bộ thuật ngữ điều khiển trên toàn ứng dụng.
