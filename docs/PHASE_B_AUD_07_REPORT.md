# PHASE B / AUD-07 REPORT — Cram-120 Resume, Pause/Resume Timer Sync & Critical Rule

> **Repository**: `rinaheart/tdytools-gplx`  
> **Branch**: `main` *(workspace container không có metadata `.git`)*  
> **Ngày hoàn tất**: `2026-12-21`  
> **Kết luận**: **PASS**

---

## 1. Root Cause & Discovery

AUD-07 xử lý 3 lỗi nghiệp vụ & vòng đời trạng thái độc lập nhưng liên quan trực tiếp đến luồng thi & Cram-120:

1. **Lỗi resume stage `critical-repair` (`src/features/cram/stages/CramDrillStage.tsx`, `src/services/cramEngine.ts`)**:
   - Trước đây, `getCramDrillQuestions('critical-repair', ...)` luôn lấy toàn bộ `session.triageMistakeIds`, còn `CramDrillStage.tsx:109` khởi tạo `mistakeIds` từ `drillQuestions.map(q => q.id)` thay vì `session.criticalRepairRemainingIds`.
   - Khi người dùng đã sửa đúng một số câu điểm liệt (được xóa khỏi `criticalRepairRemainingIds`) rồi tải lại trang, stage `critical-repair` nạp lại danh sách đầy đủ từ `triageMistakeIds`, **tự động thêm lại câu đã sửa** vào `mistakeIds` và lệch chỉ số `stageCursor`.
2. **Stale closure & lệch đồng bộ Pause/Resume tại `CramExamStage.tsx` & `Cram120Container.tsx`**:
   - `CramExamStage.tsx` đọc trực tiếp `session.isPaused` trong closure của `computeActiveElapsedSeconds()` và bỏ qua dependency trong 4 hook (`useMemo`/`useEffect`), khiến `draftTimingRef` và `isPaused` có nguy cơ không đồng bộ tại thời điểm bấm Pause/Resume.
   - `Cram120Container.tsx` không cập nhật `currentSessionRef.current` đồng bộ trong `handleTogglePause` và không đồng bộ `onUpdateSession(merged)` khi `handlePersistPatch` chạy; ngoài ra bộ đếm tổng 120 phút trên HUD dùng `deadlineMs - Date.now()` thay vì mốc `pausedAt` khi tải lại trang trong trạng thái đang tạm dừng.
3. **Bỏ qua `profile.criticalMistakeFails` trong `evaluateExam()` (`src/services/examEngine.ts:172`)**:
   - Công thức trước đây là `score >= profile.passingScore && !hasCriticalMistake`, luôn đánh trượt khi `hasCriticalMistake === true` ngay cả khi một `ExamProfile` cấu hình `criticalMistakeFails: false`.

---

## 2. Thiết kế & Giải pháp Kỹ thuật

### 2.1. Resume chính xác `critical-repair` (`src/services/cramEngine.ts`, `src/features/cram/stages/CramDrillStage.tsx`)
- Bổ sung hàm thuần **`resolveCriticalRepairInitialState(session, questions, progressMap)`**:
  - Khi `session.currentStage === 'critical-repair'` và `Array.isArray(session.criticalRepairRemainingIds)`: dùng trực tiếp `session.criticalRepairRemainingIds`, lọc bỏ an toàn các ID không tồn tại, không phải câu điểm liệt, sai kiểu, hoặc trùng lặp (không crash), và trả về `initialIndex = 0`.
  - Khi chưa vào stage `critical-repair` hoặc dữ liệu legacy thiếu mảng `criticalRepairRemainingIds`: giữ nguyên fallback an toàn về `triageMistakeIds` hoặc các câu điểm liệt có `status === 'review'`.
- `getCramDrillQuestions('critical-repair', ...)` ủy quyền trực tiếp cho `resolveCriticalRepairInitialState()`.
- `CramDrillStage.tsx` khởi tạo đồng bộ `drillQuestions`, `mistakeIds`, và `currentIndex` từ `resolveCriticalRepairInitialState` khi `mode === 'critical-repair'`, và không ghi đè `stageCursor` lệch trên danh sách co dần khi đã xóa câu sửa xong.

### 2.2. Đồng bộ Pause/Resume Timer & Dọn Stale Closure (`src/services/cramEngine.ts`, `CramExamStage.tsx`, `Cram120Container.tsx`)
- Trích xuất 3 hàm tính thời gian thuần trong `src/services/cramEngine.ts`:
  - `computeCramExamActiveElapsedSeconds(draft, isPaused, nowMs)`
  - `computeCramExamRemainingSeconds(draft, isPaused, allocatedSeconds, nowMs)`
  - `computeCramSessionRemainingSeconds(session, nowMs)`
  - Đóng băng chính xác tại mốc `pausedAt` khi đang tạm dừng (kể cả sau reload), xử lý an toàn timestamp không hợp lệ và bảo toàn invariant ngân sách Cram-120 (`total: 7200`, `exam1: 1200`, `exam2: 1200`).
- `CramExamStage.tsx`:
  - Tách 3 giá trị primitive (`activeStartedAt`, `activeTotalPausedSeconds`, `activePausedAt`) cho `activeTiming` để việc chọn đáp án/gắn cờ không bao giờ làm reset `setInterval`.
  - Đồng bộ `draftTimingRef` và `isPausedRef` trước timer `useEffect`; gọi `executeSubmitRef.current()` với điều kiện `!isPausedRef.current`; khi `session.isPaused === true` dừng interval ngay lập tức và khóa số giây còn lại tại mốc `pausedAt`.
  - Bọc các callback tương tác trong `useCallback`, xóa sạch toàn bộ 4 cảnh báo `react-hooks/exhaustive-deps` trong file mà không dùng `eslint-disable`.
- `Cram120Container.tsx`:
  - Cập nhật `currentSessionRef.current` đồng bộ trong `handleTogglePause` & `handleSessionExpired`; gọi `onUpdateSession(merged)` trong `handlePersistPatch`; đóng băng HUD timer bằng `computeCramSessionRemainingSeconds()`.
  - Dùng `loadedExamIdsRef` và `handleSessionExpiredRef`, xóa sạch cả 2 cảnh báo `react-hooks/exhaustive-deps` trong file mà không dùng `eslint-disable`.

### 2.3. Tôn trọng `profile.criticalMistakeFails` (`src/services/examEngine.ts`)
- Cập nhật `evaluateExam()`:
  - `const criticalMistakeFails = profile.criticalMistakeFails ?? true;`
  - `const passed = score >= profile.passingScore && !(criticalMistakeFails && hasCriticalMistake);`
- `hasCriticalMistake` vẫn phản ánh độc lập việc có sai/bỏ trống câu điểm liệt hay không.
- `profileSnapshot.criticalMistakeFails` lưu chính xác cờ áp dụng; profile chính thức `B_2025_TRANSITION` (`criticalMistakeFails: true`, `passingScore: 27`, `questionCount: 30`) giữ nguyên 100%.

---

## 3. Danh sách File Thay đổi

- `src/services/examEngine.ts`: cập nhật `evaluateExam()` tôn trọng `profile.criticalMistakeFails ?? true`.
- `src/services/cramEngine.ts`: thêm `resolveCriticalRepairInitialState`, `computeCramExamActiveElapsedSeconds`, `computeCramExamRemainingSeconds`, `computeCramSessionRemainingSeconds`; cập nhật `getCramDrillQuestions('critical-repair', ...)`.
- `src/features/cram/stages/CramDrillStage.tsx`: khởi tạo & persist `critical-repair` nhất quán qua `resolveCriticalRepairInitialState`.
- `src/features/cram/stages/CramExamStage.tsx`: đồng bộ `isPausedRef`/`draftTimingRef`/`executeSubmitRef`, timer chỉ phụ thuộc trạng thái pause/timing primitive, dọn sạch 4 ESLint hook warnings.
- `src/features/cram/Cram120Container.tsx`: đồng bộ `currentSessionRef`, HUD timer chính xác khi reload lúc pause, dọn sạch 2 ESLint hook warnings.
- `src/services/__tests__/examEngine.test.ts`: thay thế characterization test bằng 3 regression tests `[AUD-07]` cho `criticalMistakeFails` (`false` đủ điểm, `false` thiếu điểm, `undefined` legacy + xác nhận `B_2025_TRANSITION` bất biến).
- `src/services/__tests__/cramEngine.test.ts`: bổ sung 3 bộ test `[AUD-07]` cho `resolveCriticalRepairInitialState` (mid-repair, all-repaired, dirty/invalid IDs, legacy fallback) và chu kỳ pause/reload/resume của `computeCramExamRemainingSeconds` / `computeCramSessionRemainingSeconds`.

Không thay đổi: `data/*`, Dexie schema v3, `package.json`, `bun.lock`, `.github/workflows/ci.yml`, `PHASE_B_AUD_04/05/06_REPORT.md`, và các báo cáo Phase A.

---

## 4. Quality Gates (so với Baseline sau AUD-06)

| Gate | Baseline (sau AUD-06) | Kết quả sau AUD-07 | Trạng thái |
|---|---|---|---|
| `bun install --frozen-lockfile` | 277 installs / 346 packages (no changes) | 277 installs / 346 packages (no changes) | **PASS** |
| `bunx tsc -b` | 0 errors | 0 errors | **PASS** |
| `bun run lint` | 0 errors, 8 warnings | **0 errors, 2 warnings** *(giảm 6/8 warnings gắn với Cram hooks theo Roadmap)* | **PASS** |
| `bun run test:coverage` | 14/14 files, 150/150 tests | **14/14 files, 155/155 tests** | **PASS** |
| Service coverage (`src/services/`) | 100% Stmts/Funcs/Lines (1021/1021, 42/42), 96.83% Branches | **100% Stmts/Funcs/Lines (1103/1103, 46/46), 97.09% Branches (401/413)** | **PASS** |
| `bun run build` | PASS (`5.35s`, `vendor` `548.06 kB`) | PASS (`5.54s`, `vendor` `548.06 kB`) | **PASS** |
| `python3 scripts/validate_dataset.py` | 10/10 invariants PASS | 10/10 invariants PASS | **PASS** |
| `python3 tests/test_golden_fixtures.py` | 6/6 golden fixtures PASS | 6/6 golden fixtures PASS | **PASS** |

---

## 5. Rủi ro còn lại & Bước tiếp theo

- **Rủi ro còn lại**:
  - Xác minh trực tiếp luồng pause → reload → resume và resume `critical-repair` trên trình duyệt thực sẽ được thực hiện trong Browser QA tổng hợp ở Phase 5.
  - 2 cảnh báo ESLint còn lại (`AppContext.tsx:746` và `FailureAnalysisStage.tsx:45`) thuộc phạm vi Phase E theo `docs/REMEDIATION_ROADMAP.md`.
- **Bước tiếp theo**: **`AUD-08`** — Tách `src/services/backupService.ts` với strict schema validation, chặn prototype pollution, atomic import/export bảo toàn metadata AUD-04, và guard `file.size <= 5 MiB` trước khi đọc trong `SettingsView.tsx`.
