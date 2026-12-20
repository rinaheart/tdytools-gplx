# PHASE A — BATCH 2A REPORT: Learning, Cram & IndexedDB Test Coverage

> **Phạm vi**: Mở rộng test foundation cho `learningEngine.ts`, `cramEngine.ts`, `attemptService.ts`, và các hàm async IndexedDB trong `examEngine.ts` bằng `fake-indexeddb`.  
> **Ràng buộc tuân thủ**: Không sửa business logic trong `src/services/`, không sửa UI/UX, dữ liệu 600 câu, Dexie/IndexedDB schema (`GplxDatabase_v1`, v3), Service Worker, `vercel.json`, `AppContext`, không cài ESLint, không nâng cấp dependency hiện có, không sửa findings `AUD-04`, `AUD-05`, `AUD-07`.

---

## 1. Files Created / Modified

| Thao tác | Đường dẫn | Mô tả ngắn |
|---|---|---|
| Modified | `package.json` | Thêm `fake-indexeddb@^6.2.9` vào `devDependencies`. |
| Modified | `bun.lock` | Tự động cập nhật theo dependency mới (giữ nguyên lockfile `bun.lock`). |
| Created | `src/services/__tests__/setup.ts` | Setup `fake-indexeddb/auto` cô lập + helpers `resetTestDatabase()` và `teardownTestDatabase()`. Chỉ import ở đầu các file test IndexedDB (không gắn `setupFiles` toàn cục trong `vitest.config.ts`). |
| Created | `src/services/__tests__/learningEngine.test.ts` | 17 unit tests cho toàn bộ hàm thuần của `learningEngine.ts`. |
| Created | `src/services/__tests__/cramEngine.test.ts` | 11 unit tests cho toàn bộ hàm thuần và hằng số của `cramEngine.ts`. |
| Created | `src/services/__tests__/examEngine.idb.test.ts` | 6 integration & characterization tests cho 3 hàm async IndexedDB của `examEngine.ts` (tách riêng file để giữ `examEngine.test.ts` 31 tests thuần của Batch 1 nguyên vẹn). |
| Created | `src/services/__tests__/attemptService.test.ts` | 10 integration & characterization tests cho `recordAttempt()` và `submitExamAtomically()` trong `attemptService.ts`. |
| Created | `docs/PHASE_A_BATCH_2A_REPORT.md` | Báo cáo kết quả thực thi Batch 2A. |

---

## 2. Dependency Changes

- **Thêm mới (`devDependencies`)**: `fake-indexeddb@^6.2.9` (không cài thêm bất kỳ runtime hay dev dependency nào khác).
- **Dependencies hiện hữu**: Giữ nguyên toàn bộ (`vite 6.4.6`, `typescript 5.7.3`, `react 19.3.1`, `dexie 4.4.7`, `vitest 3.2.7`, `@vitest/coverage-v8 3.2.7`).
- **Cô lập môi trường test**: `setup.ts` nạp `import 'fake-indexeddb/auto'` trước khi bất kỳ module nào import `db/dexie`; mỗi test reset toàn bộ bảng bằng `resetTestDatabase(db)` ở cả `beforeEach` và `afterEach`, và xóa hoàn toàn DB giả lập bằng `teardownTestDatabase(db)` ở `afterAll`.

---

## 3. Kiểm kê Exported Functions & Transaction Boundaries

| Service | Pure exports | Async / IndexedDB exports | Thao tác đọc/ghi & Transaction |
|---|---|---|---|
| `src/services/learningEngine.ts` | `ReviewWeights` (type), `DEFAULT_REVIEW_WEIGHTS`, `createDefaultProgress()`, `updateProgressOnAnswer()`, `getQuestionsNeedingReview()`, `calculateReviewPriorityScore()`, `calculateReadinessMetrics()`, `resolveNextBestAction()` | `toggleBookmark(questionId)` | `toggleBookmark` đọc/ghi trực tiếp `db.progress.get` + `db.progress.put` (không dùng explicit transaction). |
| `src/services/cramEngine.ts` | `DEFAULT_CRAM_BUDGET`, `startCramSession()`, `pauseCramSession()`, `resumeCramSession()`, `getStageBudgetSeconds()`, `advanceCramStage()`, `analyzeExamRecord()`, `selectWeaknessSprintIds()`, `getCramDrillQuestions()`, `calculateCramReadiness()` | `saveCramSession()`, `loadActiveCramSession()`, `abandonCramSession()` | Đọc/ghi `db.cramSessions` (`put`, `where('status').equals('active').toArray()`). `saveCramSession`/`loadActiveCramSession` bọc `try/catch` + `console.error`. |
| `src/services/examEngine.ts` | *(đã kiểm kê ở Batch 1)* | `saveActiveSession()`, `getActiveSession()`, `clearActiveSession()` | `db.activeSession.put`, `.toArray()`, `.delete(examId)`. Không có `try/catch`. |
| `src/services/attemptService.ts` | `RecordAttemptParams`, `SubmitExamAtomicallyParams` (types) | `recordAttempt()`, `submitExamAtomically()` | `recordAttempt`: `rw` tx trên `(db.attempts, db.progress)` (`add` + `get` + `put`). `submitExamAtomically`: `rw` tx trên `(db.examHistory, db.attempts, db.progress, db.activeSession)` (`put` + `where().anyOf()` + `bulkAdd` + `bulkPut` + `delete`). Nguồn câu hỏi validate qua `OFFICIAL_QUESTION_MAP` import tĩnh từ `data/questions.json`. |

---

## 4. Test Cases Theo Từng Service

### A. `learningEngine.test.ts` (17 tests — pure)
- `createDefaultProgress()` & `updateProgressOnAnswer()` (4 tests): giá trị mặc định; chuỗi `unseen → learning → mastered` không mutate input; trả lời sai → `review`, giữ `firstAttemptAt` và `lastCorrectAt`, reset `consecutiveCorrect`, tăng `consecutiveIncorrect`, hồi phục về `learning`; mặc định `nowIso` khi dùng fake timers.
- `getQuestionsNeedingReview()` (3 tests): `includeUnseenCritical = false` vs `true`; không mutate đầu vào; coi `attempts = 0` như chưa làm kể cả khi `status: 'review'`.
- `calculateReviewPriorityScore()` (3 tests): thiếu progress / `unseen`; cộng dồn `critical(100)`, `inReview(70)`, `veryLowAccuracy(50)` vs `lowAccuracy(30)`, `repeatedMistakes(30)`, recency `>7d(20)` vs `>3d(10)`; tùy biến `weights`.
- `calculateReadinessMetrics()` (4 tests): dữ liệu rỗng; chỉ lấy 5 bài gần nhất theo `completedAt` không mutate `examHistory`; cap điểm `75` khi `recentCriticalMistakes > 0`; phân biệt rating `'GẦN SẴN SÀNG'` khi `score = 95` nhưng `criticalMasteryRate = 0.9 < 0.95`.
- `resolveNextBestAction()` (3 tests): ưu tiên `critical-foundation` (characterization badge hardcode `/60`); `bank-foundation` khi `attemptedCount < 480`; tuần tự `topic-reinforcement → fixed-exams → random-exams → speed-training`.

### B. `cramEngine.test.ts` (11 tests — pure)
- `DEFAULT_CRAM_BUDGET` & `startCramSession()` (2 tests): tổng `7200s`, `exam1 = exam2 = 1200s`; `deadlineAt = startedAt + 7200s` (dùng fake timers); `exam1Seed = seed + 1`, `exam2Seed = seed + 2`; `baseline`, `criticalRepairRemainingIds`, không mutate `profile`/`questions`/`progressMap`.
- `pauseCramSession()` & `resumeCramSession()` (3 tests): pause active, cập nhật `activeCramExam.pausedAt`, idempotent khi pause lặp, cộng `totalPausedSeconds` và dời `deadlineAt` khi resume không mutate input; bỏ qua session không active hoặc thiếu `pausedAt`; fallback `pausedDurationSeconds` khi `activeCramExam` không có `pausedAt` riêng.
- `getStageBudgetSeconds()` & `advanceCramStage()` (2 tests): đủ 7 stage + `default` (`600s`); reset `stageCursor = 0`, xóa `activeCramExam`, cộng thời gian tiết kiệm chỉ từ `critical-triage`/`critical-repair` (cap `weaknessSprint = 2400`), giữ invariants `exam1 = exam2 = 1200`, `total = 7200`.
- `analyzeExamRecord()` (1 test): thống kê `byCategory`, `accuracy` (mặc định `100` khi category trống), gom cả câu sai & câu bỏ trống vào `mistakeQuestionIds`, bỏ qua `questionId` lạ.
- `selectWeaknessSprintIds()` & `getCramDrillQuestions()` (2 tests): thứ tự ưu tiên chọn 20 câu xác định theo `seed + 500`; cả 4 drill stages và các nhánh fallback (`critical-repair`, `weakness-sprint`, `final-check` lấy 10 câu điểm liệt với `seed + 900`).
- `calculateCramReadiness()` (1 test): đủ 4 mức `high`, `good`, `borderline`, `not-ready`.

### C. `examEngine.idb.test.ts` (6 tests — IndexedDB)
- Trả về `undefined` khi DB rỗng.
- Lưu, đọc và ghi đè khi cùng `examId`.
- Xóa đúng session theo `examId`.
- **`[characterization AUD-05]`** Lưu 2 `examId` khác nhau (`'exam-2025-old'` rồi `'exam-2026-new'`) → `count === 2`, `getActiveSession()` trả về bản ghi **cũ** `'exam-2025-old'`, và xóa `'exam-2026-new'` vẫn sót `'exam-2025-old'`.
- **`[characterization AUD-05]`** Thứ tự trả về phụ thuộc khóa chính `'exam-a' < 'exam-z'` (không phụ thuộc thứ tự ghi).
- Lan truyền lỗi khi `db.activeSession.put` reject (không nuốt lỗi).

### D. `attemptService.test.ts` (10 tests — IndexedDB)
- `recordAttempt()` (4 tests): luồng `learning → mastered → review`, lưu `sessionId`/`examId`/`timeSpentMs`; `selectedOptionId` không tồn tại được tính sai (`isCorrect: false`); ném `[IntegrityError]` khi `questionId` lạ hoặc `cram-120` thiếu `sessionId` (0 ghi DB); rollback toàn bộ `db.attempts` khi `db.progress.put` lỗi.
- `submitExamAtomically()` (6 tests): luồng hoàn chỉnh (`examHistory`, `attempts`, `progress` cộng dồn, `activeSession` bị xóa, `cramSessionId`); **`[characterization AUD-04]`** câu thường & câu điểm liệt bỏ trống không ghi vào `attempts`/`progress`/ReviewQueue mặc định dù `examHistory` đánh trượt; **`[characterization AUD-04]`** đối chiếu câu điểm liệt trả lời sai (có vào `attempts`/`progress`/ReviewQueue mặc định); nộp bài bỏ trống 30/30 câu; rollback toàn bộ khi `db.progress.bulkPut` lỗi; **`[characterization]`** resubmit cùng `examId` ghi đè `examHistory` nhưng tạo duplicate `attempts` và cộng dồn `progress.attempts`.

---

## 5. Kết quả Từng Nhóm Test

Chạy `bun run test:coverage` (`vitest run --coverage`):

| Test file | Số tests | Kết quả | Thời gian |
|---|---:|---|---:|
| `src/services/__tests__/examEngine.test.ts` (Batch 1) | 31 | **PASS** | 1,114 ms |
| `src/services/__tests__/learningEngine.test.ts` | 17 | **PASS** | 69 ms |
| `src/services/__tests__/cramEngine.test.ts` | 11 | **PASS** | 111 ms |
| `src/services/__tests__/examEngine.idb.test.ts` | 6 | **PASS** | 208 ms |
| `src/services/__tests__/attemptService.test.ts` | 10 | **PASS** | 378 ms |
| **Tổng** | **75** | **75/75 PASS** | **4.06 s** |

`bun run test:run`: **5 test files passed, 75/75 tests passed**.

---

## 6. Coverage Trước và Sau Batch 2A (`src/services/**/*.ts`)

| File | Trước (Batch 1) | Sau (Batch 2A) — Stmts / Lines | Sau — Branch | Sau — Funcs | Uncovered Lines còn lại |
|---|---:|---:|---:|---:|---|
| `examEngine.ts` | 94.53% | **100.00%** | 98.55% | 100.00% | `72` (nhánh mặc định `Math.random`) |
| `attemptService.ts` | 0.00% | **100.00%** | 100.00% | 100.00% | — |
| `learningEngine.ts` | 0.00% | **96.92%** | 98.82% | 85.71% | `85–91` (`toggleBookmark` — async DB) |
| `cramEngine.ts` | 0.00% | **89.77%** | 91.58% | 75.00% | `111` (nhánh `pauseCramSession` không có `activeCramExam`), `144–185` (`saveCramSession`, `loadActiveCramSession`, `abandonCramSession` — async DB) |
| **All files (`src/services/`)** | **20.09%** | **94.88%** (`817/861`) | **96.12%** (`273/284`) | **87.87%** (`29/33`) | — |

---

## 7. Xác nhận Findings `AUD-04` và `AUD-05`

| Finding | Trạng thái | Bằng chứng thực nghiệm |
|---|---|---|
| **`AUD-04`** — Câu bỏ trống khi nộp bài thi không được cập nhật vào `progress`/`attempts`/ReviewQueue | **CONFIRMED** | Trong `attemptService.test.ts`: câu thường và câu điểm liệt bỏ trống đều tăng `record.unansweredCount` và (với câu điểm liệt) đặt `hasCriticalMistake = true`, `passed = false` trong `db.examHistory`; nhưng `attemptService.ts:105` lọc `selectedOptionId !== undefined` nên cả hai **không** tạo `AttemptRecord`, **không** ghi `db.progress`, và **không** xuất hiện trong `getQuestionsNeedingReview(..., false)`. Đối chiếu: câu điểm liệt trả lời sai lại **có** ghi đầy đủ vào `attempts`, `progress` (`status: 'review'`) và ReviewQueue mặc định. |
| **`AUD-05`** — `activeSession` không dọn bản ghi cũ và `getActiveSession()` có thể trả về session cũ | **CONFIRMED** | Trong `examEngine.idb.test.ts`: `saveActiveSession` lưu theo khóa `examId` mà không xóa bản ghi cũ; `getActiveSession` lấy `sessions[0]` theo thứ tự khóa chính IndexedDB tăng dần (`'exam-2025-old' < 'exam-2026-new'`), dẫn tới trả về phiên thi cũ hơn dù ghi sau. Xóa session mới vẫn để sót session cũ. |

---

## 8. Hành vi Characterization Chưa Rõ Nghiệp vụ (Chưa Tự Ý Sửa)

1. **`attemptService.ts` — Resubmit cùng `examId`**: `db.examHistory.put` ghi đè theo `id`, nhưng `db.attempts.bulkAdd` sinh ID ngẫu nhiên → gọi lại `submitExamAtomically` cùng `examId` tạo **duplicate attempts** và tăng gấp đôi `progress.attempts`. Cần xác nhận có cần guard idempotency hay kiểm tra `activeSession` còn tồn tại trong transaction.
2. **`learningEngine.ts:219` — `resolveNextBestAction()`**: Badge hardcode mẫu số `60` (`${60 - criticalUnmastered.length}/60`) và ngưỡng `attemptedCount < 480` (phù hợp bộ 600 câu hiện hành nhưng không tự thích nghi nếu profile tương lai đổi số câu như `B_2027_PLACEHOLDER`).
3. **`learningEngine.ts:72-82` — `updateProgressOnAnswer()` khi sai**: Giữ nguyên `lastCorrectAt` cũ (có thể hợp lý nếu muốn lưu mốc đúng gần nhất, cần giữ rõ quy ước khi refactor).
4. **`cramEngine.ts:285` — `analyzeExamRecord()`**: Category không có câu nào trong đề trả `accuracy: 100` mặc định, và câu bỏ trống được gộp chung vào `incorrect` + `mistakeQuestionIds` (khác với `submitExamAtomically` bỏ qua câu bỏ trống — hai service đang có quy ước khác nhau về câu bỏ trống).
5. **`attemptService.ts:52-53` — `selectedOptionId` không tồn tại**: Được chấp nhận và ghi `isCorrect: false` thay vì ném `[IntegrityError]`.

---

## 9. Kết quả Build, Python Validation & Golden Fixtures

| Lệnh | Kết quả | Chi tiết |
|---|---|---|
| `bun run test:run` | **PASS** | `5/5` test files, `75/75` tests passed. |
| `bun run test:coverage` | **PASS** | `94.88%` statements/lines (`src/services/`). |
| `bun run build` (`tsc -b && vite build`) | **PASS** | `0` TS errors, built in `5.67s`, `2,277` modules. *(Lưu ý nhỏ: hash `index-Dedhor1M.js` và `index-BHhMYerX.css` thay đổi nhẹ 20 bytes ở CSS do Tailwind v4 quét các chuỗi mới trong file test dưới `src/`; kích thước JS giữ nguyên `255.94 kB`).* |
| `python3 scripts/validate_dataset.py` | **PASS** | `10/10 invariants`. |
| `python3 tests/test_golden_fixtures.py` | **PASS** | `6/6 golden fixtures`. |

---

## 10. Known Limitations

- **Chưa test 4 hàm async IndexedDB còn lại**:
  - `learningEngine.ts`: `toggleBookmark()` (lines `85–91`).
  - `cramEngine.ts`: `saveCramSession()`, `loadActiveCramSession()`, `abandonCramSession()` (lines `144–185`), bao gồm nhánh tự chuyển trạng thái `expired` khi quá `deadlineAt` và nhánh bắt lỗi `console.error`.
- Chưa test nhánh `pauseCramSession` khi không có `activeCramExam` (`cramEngine.ts:111`).
- Chưa có ESLint baseline và chưa test tầng UI/component/hooks (`ExamView`, `CramDrillStage`, `CramExamStage`).

---

## 11. Đề xuất Batch 2B

1. **Hoàn thiện test async IndexedDB còn sót** (~10 tests nhỏ): `toggleBookmark()` trong `learningEngine.idb.test.ts` và `saveCramSession`/`loadActiveCramSession` (bao gồm auto-expire + chọn session mới nhất)/`abandonCramSession` trong `cramEngine.idb.test.ts`.
2. **Thiết lập ESLint flat config baseline** (`eslint.config.js` + script `lint`), rà soát warnings/errors hiện hữu mà chưa refactor diện rộng, sau đó đưa vào `.github/workflows/ci.yml` khi baseline ổn định.
3. **Đính chính 3 sai lệch số liệu tài liệu audit** đã phát hiện ở Batch 1 (`FULL_CODEBASE_AUDIT.md` §2.3 & số dòng `examEngine.ts`, `ARCHITECTURE_RECOMMENDATIONS.md` §3.6 tên DB `GplxDatabase_v1`).
4. Sau khi xong Batch 2B mới chuyển sang **Batch 3 (P0 fixes)**: `AppErrorBoundary`, Service Worker precache/update lifecycle (`AUD-01`/`AUD-02`), `vercel.json` caching, và chốt xử lý `AUD-03`/`AUD-04`/`AUD-05`.
