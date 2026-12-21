# PHASE A — BATCH 2B1 REPORT: Complete Remaining IndexedDB Tests

> **Phạm vi**: Hoàn thiện kiểm thử toàn bộ hàm async IndexedDB còn thiếu trong `learningEngine.ts` (`toggleBookmark`) và `cramEngine.ts` (`saveCramSession`, `loadActiveCramSession`, `abandonCramSession`), cộng thêm nhánh characterization của `pauseCramSession()` khi không có `activeCramExam`.  
> **Ràng buộc tuân thủ**: Không thêm dependency mới, không sửa business logic trong `src/services/`, không sửa UI/UX, dữ liệu 600 câu, Dexie schema `GplxDatabase_v1` v3, Service Worker, `vite.config.ts`, không cài ESLint, không sửa các findings `AUD-04`/`AUD-05` hay các characterization findings.

---

## 1. Danh sách Files Tạo / Sửa

| Thao tác | Đường dẫn | Mô tả ngắn |
|---|---|---|
| Created | `src/services/__tests__/learningEngine.idb.test.ts` | 5 integration tests IndexedDB cô lập cho `toggleBookmark()`. |
| Created | `src/services/__tests__/cramEngine.idb.test.ts` | 10 integration tests IndexedDB cô lập cho `saveCramSession()`, `loadActiveCramSession()`, `abandonCramSession()`. |
| Modified | `src/services/__tests__/cramEngine.test.ts` | Thêm 1 characterization test cho `pauseCramSession()` khi không có `activeCramExam`. |
| Created | `docs/PHASE_A_BATCH_2B1_REPORT.md` | Báo cáo kết quả thực thi Batch 2B1. |

*Không chỉnh sửa `package.json`, `bun.lock`, `vitest.config.ts`, `vite.config.ts`, hay bất kỳ file nguồn nào ngoài `src/services/__tests__/`.*

---

## 2. Số Test Mới & Tổng Số Test

- **Batch 2A**: 5 test files, **75 tests**
- **Batch 2B1 thêm mới**: 2 test files, **16 tests**
  - `learningEngine.idb.test.ts`: **+5 tests**
  - `cramEngine.idb.test.ts`: **+10 tests**
  - `cramEngine.test.ts`: **+1 test**
- **Tổng sau Batch 2B1**: **7 test files, 91/91 tests PASS** (giữ nguyên toàn bộ 75 tests của Batch 1 & 2A).

---

## 3. Kết quả Từng Nhóm Test (`bun run test:run`)

| Test file | Số tests | Kết quả | Thời gian |
|---|---:|---|---:|
| `src/services/__tests__/examEngine.test.ts` | 31 | **PASS** | 1,457 ms |
| `src/services/__tests__/learningEngine.test.ts` | 17 | **PASS** | 89 ms |
| `src/services/__tests__/cramEngine.test.ts` | 12 | **PASS** | 98 ms |
| `src/services/__tests__/examEngine.idb.test.ts` | 6 | **PASS** | 287 ms |
| `src/services/__tests__/attemptService.test.ts` | 10 | **PASS** | 518 ms |
| `src/services/__tests__/learningEngine.idb.test.ts` | 5 | **PASS** | 192 ms |
| `src/services/__tests__/cramEngine.idb.test.ts` | 10 | **PASS** | 251 ms |
| **Tổng** | **91** | **91/91 PASS** | **5.38 s** |

### Ghi chú kỹ thuật phát sinh & cách xử lý
- Trong lần chạy đầu của `cramEngine.idb.test.ts`, gọi `vi.useFakeTimers()` mặc định đã làm đóng băng `setTimeout`/`setImmediate` nội bộ của `fake-indexeddb`, dẫn tới 7 test dùng fake timers bị timeout (`5000ms` / hook `10000ms`).
- **Cách khắc phục**: Chuyển sang `vi.useFakeTimers({ toFake: ['Date'] })` — chỉ đóng băng `Date` để kiểm soát `deadlineAt`/`completedAt` chính xác, trong khi scheduler của `fake-indexeddb` vẫn hoạt động bình thường. Sau khi sửa, toàn bộ 10/10 tests chạy xong trong `251 ms`.

---

## 4. Coverage Trước và Sau Batch 2B1 (`src/services/**/*.ts`)

| File | Trước (Batch 2A) — Stmts/Lines | Sau (Batch 2B1) — Stmts/Lines | Trước → Sau — Branch | Trước → Sau — Funcs | Uncovered Branches còn lại |
|---|---:|---:|---:|---:|---|
| `examEngine.ts` | 100.00% | **100.00%** | 98.55% → **98.55%** | 100.00% → **100.00%** | `72` (`seed === undefined` → `Math.random`) |
| `attemptService.ts` | 100.00% | **100.00%** | 100.00% → **100.00%** | 100.00% → **100.00%** | — |
| `learningEngine.ts` | 96.92% | **100.00%** | 98.82% → **98.87%** | 85.71% → **100.00%** | `131` (nhánh phòng thủ `progress.attempts > 0` trong `calculateReviewPriorityScore` khi đã check ở dòng 123) |
| `cramEngine.ts` | 89.77% | **100.00%** | 91.58% → **93.33%** | 75.00% → **100.00%** | `43, 48-49, 63-65, 317, 326` (nhánh tham số mặc định `seed`/`progressMap`/`examHistory`, mapping rating `high`/`good`/`borderline` của `startCramSession`, điều kiện break sớm `>= 25` / `>= 20` trong `selectWeaknessSprintIds`) |
| **All files (`src/services/`)** | **94.88%** (`817/861`) | **100.00%** (`861/861`) | 96.12% → **96.67%** (`291/301`) | 87.87% → **100.00%** (`33/33`) | — |

---

## 5. Các Tình huống Lỗi IndexedDB Đã Kiểm tra

| Hàm | Kịch bản lỗi mô phỏng | Hành vi thực tế đã xác nhận |
|---|---|---|
| `toggleBookmark()` | `db.progress.get` reject; `db.progress.put` reject | Lan truyền lỗi (reject) thẳng ra caller, không nuốt lỗi nội bộ. |
| `saveCramSession()` | `db.cramSessions.put` reject | Bắt lỗi nội bộ, gọi `console.error('Failed to save cram session to Dexie:', err)`, resolve `undefined`. |
| `loadActiveCramSession()` | `db.cramSessions.where` ném lỗi | Bắt lỗi nội bộ, gọi `console.error('Failed to load active cram session:', err)`, trả về `null`. |
| `abandonCramSession()` | `db.cramSessions.put` reject | Kế thừa `saveCramSession()`: bắt lỗi, gọi `console.error('Failed to save cram session to Dexie:', err)`, resolve `undefined`. |
| `saveActiveSession()` *(Batch 2A)* | `db.activeSession.put` reject | Lan truyền lỗi (reject) ra caller. |
| `recordAttempt()` / `submitExamAtomically()` *(Batch 2A)* | `db.progress.put` / `bulkPut` reject | Rollback toàn bộ transaction (không lưu dở dang `attempts`/`examHistory`, giữ nguyên `activeSession`). |

*Nhận xét characterization*: Tầng service hiện chưa đồng nhất cơ chế xử lý lỗi IndexedDB (`saveCramSession`/`loadActiveCramSession`/`abandonCramSession` nuốt lỗi + `console.error`, trong khi `toggleBookmark` và `saveActiveSession` ném lỗi lên caller). Chưa thay đổi ở batch này.

---

## 6. Những Nhánh Chưa Được Test & Lý do

- `examEngine.ts:72`: nhánh mặc định `seed === undefined` (gọi `Math.random`) — không có giá trị deterministic để assert mà không mock `Math.random`.
- `learningEngine.ts:131`: nhánh ternary phòng thủ `progress.attempts > 0 ? ... : 0` — thực tế không thể chạm tới vì dòng `123` đã return sớm khi `progress.attempts === 0`.
- `cramEngine.ts:43, 48-49, 63-65`: nhánh tham số tùy chọn (`seed`/`progressMap`/`examHistory` không truyền) và ánh xạ rating `'high'`/`'good'`/`'borderline'` sang `CramReadinessLevel` trong `startCramSession`.
- `cramEngine.ts:317, 326`: nhánh `break` sớm khi `exam1MistakeIds` + `review` vượt ngưỡng `25`/`20` trong `selectWeaknessSprintIds`.
- *Lưu ý*: Không thêm test nhân tạo chỉ để ép branch coverage lên 100%; các nhánh còn lại đều nhỏ và không chứa rủi ro hồi quy cao.

---

## 7. Kết quả Kiểm chứng Tổng thể & Xác nhận Phạm vi

| Lệnh kiểm chứng | Kết quả | Chi tiết |
|---|---|---|
| `bun run test:run` | **PASS** | `7/7` test files, `91/91` tests passed (`5.38s`). |
| `bun run test:coverage` | **PASS** | `100%` Stmts/Lines/Funcs, `96.67%` Branches (`src/services/`). |
| `bun run build` (`tsc -b && vite build`) | **PASS** | `0` TS errors, built cleanly. |
| `python3 scripts/validate_dataset.py` | **PASS** | `10/10 invariants`. |
| `python3 tests/test_golden_fixtures.py` | **PASS** | `6/6 golden fixtures`. |

**Xác nhận ràng buộc**:
- Không sửa business logic trong `src/services/`.
- Không sửa dữ liệu 600 câu (`data/*`, `public/images/*`).
- Không thay đổi schema Dexie `GplxDatabase_v1` (v3).
- Không sửa UI/UX, Service Worker, `vite.config.ts`, `vercel.json`, hay `package.json`/`bun.lock`.
- Không cài ESLint và không commit/push Git.

---

## 8. Đề xuất Batch 2B2: ESLint Baseline & CI Stabilization

1. **Thiết lập ESLint flat config baseline**: Cài `eslint`, `@eslint/js`, `typescript-eslint`, `eslint-plugin-react-hooks`, `eslint-plugin-react-refresh` (tương thích TS 5.7 + Vite 6 + React 19), tạo `eslint.config.js` và script `"lint": "eslint ."` trong `package.json`.
2. **Đánh giá baseline hiện trạng**: Chạy `bun run lint`, phân loại errors vs warnings (đặc biệt kiểm tra `react-hooks/exhaustive-deps` ở `ExamView.tsx` & `CramExamStage.tsx` đã nêu trong audit), không refactor diện rộng ngoài phạm vi lỗi cú pháp/lint rõ ràng.
3. **Ổn định `.github/workflows/ci.yml`**: Thêm bước `bun run lint` vào CI gate khi baseline đạt 0 error; ghim phiên bản Bun ổn định nếu cần.
4. **Đính chính tài liệu audit cũ**: Cập nhật 3 sai lệch số liệu đã xác nhận ở Batch 1 trong `docs/FULL_CODEBASE_AUDIT.md` và `docs/ARCHITECTURE_RECOMMENDATIONS.md`.
