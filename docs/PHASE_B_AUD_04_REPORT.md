# PHASE B / AUD-04 REPORT — Unanswered Questions & Review Queue Integrity

> **Repository**: `rinaheart/tdytools-gplx`  
> **Branch**: `main`  
> **Ngày hoàn tất**: `2026-12-21`  
> **Kết luận**: **PASS**

---

## 1. Root Cause & Discovery

Trước khi sửa, tại `src/services/attemptService.ts:105`, hàm `submitExamAtomically()` lọc chỉ xử lý các câu có `ans.selectedOptionId !== undefined`:

- `evaluateExam()` trong `src/services/examEngine.ts` vẫn ghi đầy đủ mọi câu hỏi trong `session.questionIds` vào `record.answers` (với `selectedOptionId: undefined` cho câu bỏ trống), chấm câu bỏ trống là không đúng (`isCorrect: false`), tăng `unansweredCount`, và đánh trượt nếu là câu điểm liệt (`hasCriticalMistake: true`, `passed: false`).
- Tuy nhiên `submitExamAtomically()` bỏ qua hoàn toàn các câu bỏ trống khi cập nhật `db.progress`.
- Ngoài ra, `getQuestionsNeedingReview()` và `calculateReviewPriorityScore()` trong `src/services/learningEngine.ts` chặn mọi bản ghi có `attempts === 0` như câu chưa từng gặp.
- Hệ quả: câu thường bỏ trống và câu điểm liệt bỏ trống trong bài thi không có `status: 'review'` và không xuất hiện trong Review Queue mặc định (`includeUnseenCritical = false`), gây lệch giữa kết quả phòng thi và hàng đợi ôn tập.

Các điểm sử dụng `progress` và Review Queue đã được truy vết đầy đủ:
- `src/components/ReviewQueueView.tsx`: gọi `getQuestionsNeedingReview(questions, progressMap, includeUnseenCritical)` và `calculateReviewPriorityScore(q, prog)`.
- `src/components/Sidebar.tsx`, `src/components/Dashboard.tsx`, `src/services/learningEngine.ts` (`resolveNextBestAction`), `src/features/cram/stages/CramResultStage.tsx`: cùng dùng `getQuestionsNeedingReview()` làm nguồn sự thật duy nhất.
- `src/components/Dashboard.tsx` & `resolveNextBestAction()`: tính `attemptedCount` dựa trên `(progress.attempts || 0) > 0`.
- `src/components/PracticeView.tsx`: lọc theo `prog.status` (`review`, `unseen`, ...).
- `src/services/cramEngine.ts`: `selectWeaknessSprintIds()` và `getCramDrillQuestions('critical-repair', ...)` chọn câu có `status === 'review'`; `analyzeExamRecord()` giữ nguyên `unansweredCount: record.unansweredCount`.
- `src/context/AppContext.tsx`: `exportBackup` / `importBackup` sao chép nguyên vẹn object `UserProgressItem` nên tương thích tự động với thuộc tính optional mới.

---

## 2. Thiết kế Semantics Dữ liệu (Trước / Sau)

Không tạo `AttemptRecord` giả, không dùng `selectedOptionId` giả (`0`, `-1`, ID không tồn tại), không thay đổi Dexie schema v3.

Bổ sung 2 thuộc tính tùy chọn, tương thích ngược trên `UserProgressItem` (`src/types/quiz.ts`):
- `unansweredCount?: number`: số lần câu hỏi xuất hiện trong đề thi nhưng không chọn đáp án.
- `lastUnansweredAt?: string`: thời điểm gần nhất câu hỏi bị bỏ trống trong đề thi.

| Khía cạnh | Trước AUD-04 | Sau AUD-04 |
|---|---|---|
| `examHistory` (chấm điểm, `unansweredCount`, `incorrectCount`, `hasCriticalMistake`, `passed`) | Ghi nhận đầy đủ câu bỏ trống, không tính đúng, bỏ trống điểm liệt → trượt | **Giữ nguyên 100%** |
| `db.attempts` cho câu bỏ trống | Không ghi | **Không ghi** (0 `AttemptRecord` giả) |
| `db.progress` cho câu bỏ trống mới (`unseen`) | Không tạo bản ghi | Tạo bản ghi: `attempts: 0`, `correctCount: 0`, `incorrectCount: 0`, `consecutiveCorrect: 0`, `consecutiveIncorrect: 0`, `status: 'review'`, `unansweredCount: 1`, `lastUnansweredAt: completedAt` |
| `db.progress` cho câu bỏ trống đã có lịch sử (vd `mastered`, `isBookmarked: true`) | Không cập nhật | Giữ nguyên `attempts`, `correctCount`, `incorrectCount`, `consecutiveIncorrect`, `isBookmarked`, `firstAttemptAt`, `lastAttemptAt`, `lastCorrectAt`; reset `consecutiveCorrect: 0`; đặt `status: 'review'`; tăng `unansweredCount` (+1) và cập nhật `lastUnansweredAt` |
| `db.progress` & `db.attempts` cho câu trả lời đúng/sai | Ghi `AttemptRecord` và gọi `updateProgressOnAnswer()` | **Giữ nguyên 100%** (mỗi câu xử lý đúng 1 lần trong `Object.entries(record.answers)`) |
| `getQuestionsNeedingReview(..., false)` | Bỏ sót câu bỏ trống (`attempts === 0`) | **Bao gồm cả câu thường và câu điểm liệt bỏ trống** (`status === 'review'` & `unansweredCount > 0`); vẫn loại trừ bản ghi legacy/corrupt `{ status: 'review', attempts: 0 }` không có `unansweredCount` |
| `calculateReviewPriorityScore()` | Trả về `unseen` (`20`) / `criticalUnseen` (`90`) khi `attempts === 0` | Câu thường bỏ trống: `inReview` (`70`); câu điểm liệt bỏ trống: `critical + inReview` (`170`); không phạt giả `veryLowAccuracy (+50)` khi `attempts === 0`; xét recency theo mốc mới nhất giữa `lastAttemptAt` và `lastUnansweredAt` |
| Tác động lên `attemptedCount` (Dashboard & `resolveNextBestAction`) | Chỉ đếm câu đã trả lời | **Giữ nguyên ý nghĩa** (chỉ đếm câu có `attempts > 0`, không tính câu bỏ trống là đã làm) |
| Tác động lên Cram-120 | Không thấy câu bỏ trống | `Weakness Sprint` & `Critical Repair` tự động nhận diện các câu có `status === 'review'` |
| Hiển thị trên `ReviewQueueView` | Hiện `Chưa làm` khi `attempts === 0` | Hiện `Bỏ trống` khi `attempts === 0 && (unansweredCount ?? 0) > 0`; vẫn hiện `x/y đúng` nếu đã từng trả lời, và `Chưa làm` cho câu điểm liệt chưa từng gặp |

---

## 3. Transaction & Tính Nguyên tử

Trong `submitExamAtomically()` (`src/services/attemptService.ts`), toàn bộ thao tác vẫn nằm trong một transaction `db.transaction('rw', db.examHistory, db.attempts, db.progress, db.activeSession, ...)`:
1. `await db.examHistory.put(record)`.
2. Duyệt `Object.entries(record.answers)` (mỗi `questionId` xuất hiện duy nhất một lần):
   - `selectedOptionId !== undefined`: thêm `AttemptRecord` + cập nhật progress bằng `updateProgressOnAnswer()`.
   - `selectedOptionId === undefined`: không tạo `AttemptRecord` + cập nhật progress bằng `updateProgressOnUnanswered()`.
3. `if (attemptsToInsert.length > 0) await db.attempts.bulkAdd(attemptsToInsert)`.
4. `await db.progress.bulkPut(progressToPut)`.
5. `await db.activeSession.delete(activeSession.examId)`.

Khi `db.progress.bulkPut` lỗi (kể cả bài thi bỏ trống toàn bộ 30 câu), Dexie rollback toàn bộ `examHistory`, `attempts`, `progress` và giữ nguyên `activeSession`. Cơ chế idempotency / duplicate submit (AUD-05) không được thay đổi.

---

## 4. Danh sách File Thay đổi

- `src/types/quiz.ts`: thêm `unansweredCount?` và `lastUnansweredAt?` vào `UserProgressItem`.
- `src/services/learningEngine.ts`: thêm `updateProgressOnUnanswered()` và helper nội bộ `getLatestReviewEventAt()`; cập nhật `getQuestionsNeedingReview()` và `calculateReviewPriorityScore()`.
- `src/services/attemptService.ts`: cập nhật `submitExamAtomically()` để xử lý toàn bộ `record.answers` (trả lời thực tế vs bỏ trống) trong cùng transaction.
- `src/components/ReviewQueueView.tsx`: cập nhật đúng 1 biểu thức nhãn phụ (`Bỏ trống` thay vì `Chưa làm` khi `attempts === 0 && (unansweredCount ?? 0) > 0`).
- `src/services/__tests__/learningEngine.test.ts`: thêm unit tests cho `updateProgressOnUnanswered()`, `getQuestionsNeedingReview()` và `calculateReviewPriorityScore()` với câu bỏ trống.
- `src/services/__tests__/attemptService.test.ts`: thay thế characterization tests AUD-04 cũ bằng regression tests xác nhận hành vi mới.
- `docs/PHASE_B_AUD_04_REPORT.md`: báo cáo này.
- `docs/REMEDIATION_ROADMAP.md`: cập nhật trạng thái AUD-04 và bước tiếp theo (`AUD-05`).

Không thay đổi: `data/*`, Dexie schema/version/migration (`GplxDatabase_v1` v3), `examEngine.ts`, `cramEngine.ts`, `AppContext.tsx`, `package.json`, `bun.lock`, `eslint.config.js`, `vitest.config.ts`, `.github/workflows/ci.yml`, và báo cáo lịch sử Phase A.

---

## 5. Regression Tests & Bằng chứng Review Queue

Đã cập nhật và bổ sung kiểm thử trực tiếp qua `getQuestionsNeedingReview(ALL_QUESTIONS, progressMap, false)` (hàm nguồn sự thật của `ReviewQueueView`):

- `attemptService.test.ts`:
  1. `[AUD-04] câu thường và câu điểm liệt bỏ trống được đưa vào Review Queue mà không tạo AttemptRecord giả` (đồng thời kiểm tra câu đúng không vào queue, câu sai xử lý bình thường, mỗi câu chỉ cập nhật 1 lần, không có ID ngoài đề thi, và `examHistory` giữ nguyên `score=27`, `correctCount=27`, `incorrectCount=1`, `unansweredCount=2`, `hasCriticalMistake=true`, `passed=false`).
  2. `[AUD-04] câu bỏ trống đã có progress trước đó giữ nguyên lịch sử tích lũy, bookmark và chuyển về review` (đồng thời pre-seed câu điểm liệt ở `consecutiveCorrect: 1` trả lời đúng lên `mastered` để chứng minh `getQuestionsNeedingReview` chỉ trả về đúng `[blankMasteredId]`).
  3. `[AUD-04] câu điểm liệt trả lời SAI vẫn ghi vào attempts/progress (incorrectCount=1) khác biệt rõ với câu bỏ trống`.
  4. `[AUD-04] nộp bài khi bỏ trống toàn bộ 30 câu: 0 attempts giả, 30 câu vào Review Queue và xóa activeSession`.
  5. `[AUD-04] rollback toàn bộ transaction nếu cập nhật progress cho câu bỏ trống thất bại`.
  6. Test `[characterization] submit lặp lại cùng examId` (AUD-05) vẫn giữ nguyên và PASS.
- `learningEngine.test.ts`:
  1. `updateProgressOnUnanswered()` với default timestamp, bỏ trống lặp lại nhiều lần, câu đã `mastered` + `isBookmarked`, và tính bất biến không mutate input.
  2. `getQuestionsNeedingReview()` với `{ status: 'review', attempts: 0 }` không có `unansweredCount` (vẫn bị loại) vs có `unansweredCount > 0` (được đưa vào queue mặc định).
  3. `calculateReviewPriorityScore()` kiểm tra điểm ưu tiên không phạt `veryLowAccuracy` giả và chọn mốc mới nhất giữa `lastAttemptAt` và `lastUnansweredAt`.

---

## 6. Quality Gates (so với Baseline sau AUD-03)

| Gate | Baseline (sau AUD-03) | Kết quả sau AUD-04 | Trạng thái |
|---|---|---|---|
| `bun install --frozen-lockfile` | 277 installs / 346 packages (no changes) | 277 installs / 346 packages (no changes) | **PASS** |
| `bunx tsc -b` | 0 errors | 0 errors | **PASS** |
| `bun run lint` | 0 errors, 8 warnings | 0 errors, 8 warnings | **PASS** |
| `bun run test:coverage` | 12/12 files, 129/129 tests | **12/12 files, 134/134 tests** | **PASS** |
| Service coverage (`src/services/`) | 100% Stmts/Funcs/Lines (861/861, 33/33), 96.68% Branches (292/302) | **100% Stmts/Funcs/Lines (891/891, 35/35), 97.17% Branches (310/319)** (`attemptService.ts` & `learningEngine.ts`: **100% cả 4 chỉ số**) | **PASS** |
| `bun run build` | PASS (`5.78s`, cảnh báo `vendor` `548.06 kB`) | PASS (`5.38s`, cảnh báo `vendor` `548.06 kB`) | **PASS** |
| `python3 scripts/validate_dataset.py` | 10/10 invariants PASS | 10/10 invariants PASS | **PASS** |
| `python3 tests/test_golden_fixtures.py` | 6/6 golden fixtures PASS | 6/6 golden fixtures PASS | **PASS** |

---

## 7. Rủi ro còn lại & Đề xuất bước tiếp theo

- **Rủi ro còn lại**:
  - Chưa xử lý duplicate submit / idempotency khi gọi lặp `submitExamAtomically()` cùng `examId` (thuộc phạm vi `AUD-05`).
  - Trong `ReviewQueueView`, nếu một câu bỏ trống lặp lại nhiều lần và đã từng có `attempts > 0`, UI vẫn hiển thị `x/y đúng` để tránh clutter (dữ liệu `unansweredCount` vẫn được lưu đầy đủ trong `db.progress` và backup).
  - Chưa có test E2E Playwright kiểm tra riêng nhãn `Bỏ trống` trên `ReviewQueueView` sau khi nộp đề thực tế trên trình duyệt (logic truy xuất đã được xác minh đầy đủ qua `getQuestionsNeedingReview()` và `fake-indexeddb`).
  - Trong backup v2 cũ không có `unansweredCount`/`lastUnansweredAt`, hệ thống đọc mặc định là `0`/`undefined` nên tương thích hoàn toàn.
- **Đề xuất AUD tiếp theo**: **`AUD-05`** (đảm bảo `saveActiveSession` nguyên tử, dọn session cũ đúng cách, xử lý `QuotaExceededError` / lỗi `initDb()`, và xử lý submit idempotency).
