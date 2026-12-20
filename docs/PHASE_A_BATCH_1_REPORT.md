# PHASE A — BATCH 1 REPORT: Test Foundation & Exam Engine Characterization

> **Phạm vi**: Thiết lập nền tảng kiểm thử tự động (`Vitest`), unit/characterization tests cho `src/services/examEngine.ts`, và GitHub Actions CI tối thiểu.  
> **Ràng buộc tuân thủ**: Không sửa logic sinh đề/chấm điểm, không sửa dữ liệu 600 câu, không sửa UI/UX, IndexedDB/Dexie schema, Service Worker, `vercel.json`, CSP, Router, `ErrorBoundary`, `AppContext`, không nâng cấp dependency hiện có, không cài `fake-indexeddb`, không thêm ESLint vào CI gate.

---

## 1. Files Created / Modified

| Thao tác | Đường dẫn | Mô tả ngắn |
|---|---|---|
| Modified | `package.json` | Thêm `vitest@3.2.7`, `@vitest/coverage-v8@3.2.7` vào `devDependencies` và 3 scripts: `test`, `test:run`, `test:coverage`. |
| Modified | `bun.lock` | Tự động cập nhật lockfile theo 2 devDependencies mới (không tạo `package-lock.json`). |
| Created | `vitest.config.ts` | Cấu hình Vitest độc lập (môi trường `node`, `globals: false`, coverage `v8` chỉ xuất text/text-summary). Không chỉnh sửa `vite.config.ts`. |
| Created | `src/services/__tests__/examEngine.test.ts` | 31 unit & characterization tests phủ toàn bộ hàm thuần trong `src/services/examEngine.ts`. |
| Created | `.github/workflows/ci.yml` | CI workflow tối thiểu (`bun install --frozen-lockfile` → Python validation → `tsc -b` → `vitest run` → `bun run build`). |
| Created | `docs/PHASE_A_BATCH_1_REPORT.md` | Báo cáo kết quả thực thi Batch 1 (tài liệu này). |

---

## 2. Dependency Changes & Lý do Chọn Phiên bản

- **Package manager & lockfile thực tế**: Repo sử dụng **`bun.lock`** (không có `package-lock.json`). Môi trường thực thi có `Node v22.24.0`, `npm 10.9.9`, `Bun 1.4.5`, `Python 3.11.2`.
- **Phiên bản thư viện cốt lõi đã xác minh trực tiếp từ `node_modules/`**:
  - `vite`: `6.4.6` (khai báo `^6.1.0` trong `package.json`)
  - `typescript`: `5.7.3` (khai báo `~5.7.2`)
  - `react`: `19.3.1` (khai báo `^19.0.0`)
  - `dexie`: `4.4.7` (khai báo `^4.0.11`)
- **Packages được thêm (`devDependencies`)**:
  - `vitest@3.2.7` — nhánh Vitest 3.x tương thích trực tiếp với Vite 6, TypeScript 5.7 và Node 22.
  - `@vitest/coverage-v8@3.2.7` — khớp chính xác peer dependency `vitest: "3.2.7"`.
- **Packages KHÔNG cài ở Batch 1**:
  - Không cài `fake-indexeddb` (chưa có test truy cập IndexedDB).
  - Không cài `eslint` / `typescript-eslint` (sẽ triển khai baseline lint ở Batch 2).
  - Không nâng cấp Vite, React, TypeScript, Dexie hay Tailwind.

---

## 3. Test Cases Đã Triển khai (`src/services/__tests__/examEngine.test.ts`)

| Nhóm kiểm thử | Số test | Nội dung bao phủ |
|---|---:|---|
| `createSeededRandom()` | 4 | Tính xác định cùng seed & độc lập instance; khác seed cho chuỗi khác; mọi giá trị trong `[0, 1)` qua 8 dạng seed (0, 1, âm, lớn, số thực) × 1,000 mẫu; hành vi `Math.floor(seed)`. |
| `sample()` | 6 | Lấy đúng số lượng không trùng; `pool = []` + `count = 0`; `count = 0` với pool khác rỗng; `count === pool.length`; ném lỗi khi `count > pool.length` (kể cả pool rỗng); không mutate mảng gốc; tính xác định cùng seed. |
| `shuffleArray()` | 3 | Bảo toàn phần tử & độ dài, không mutate mảng gốc; mảng rỗng & 1 phần tử; tính xác định cùng seed và tạo hoán vị khác với seed khác. |
| `generateExam()` | 6 | Fixture mini độc lập kiểm tra blueprint, `criticalSetId`, loại trừ câu điểm liệt khỏi slot category; dữ liệu thực tế `B_2025_TRANSITION` (600 câu → 30 câu đúng ma trận); tính xác định; lỗi `placeholder` (`B_2027_PLACEHOLDER`) & thiếu `blueprint`; lỗi thiếu câu điểm liệt đúng `criticalSetId`; lỗi thiếu câu category sau khi loại câu điểm liệt. |
| `generateFixedTrainingExam()` | 2 | Tính xác định của toàn bộ 18 đề và khớp `seedBase` `10001..10018` trong `data/manifest.json`; tái tạo độc lập phép đo độ phủ 18 đề trên 600 câu & 60 câu điểm liệt (assert bất biến toán học, không hardcode `341`/`14`). |
| `evaluateExam()` | 8 | Thống kê đúng/sai/bỏ trống, điểm số, thời gian, `profileSnapshot` trên đề đạt `27/30`; trượt `< 27/30` (`26/30`); sai câu điểm liệt (`29/30` → trượt); bỏ trống câu điểm liệt (`29/30` → trượt); kẹp `actualDurationSeconds >= 0` & giá trị mặc định `completedAtIso`; bỏ qua `questionId` không tồn tại nhưng giữ `totalQuestions`; thiếu `blueprint` → `[]`; **characterization test** cho `profile.criticalMistakeFails = false`. |
| `getFixedExamNumber()` & `isStandardRandomExam()` | 2 | Ưu tiên `fixedExamNumber` (`1..18`), ngoài biên (`0`, `19`), fallback regex `"Đề luyện chuẩn số X/18"`; loại trừ `mode: 'cram-120'`, `examType: 'fixed'`, và đề mẫu khỏi `isStandardRandomExam()`. |
| **Tổng** | **31** | **Tất cả 31/31 tests PASS**. |

---

## 4. Kết quả Từng Nhóm Test & Coverage

Chạy thực tế `npm run test:coverage` (`vitest run --coverage`) và `bun run test:run`:

- **`npm run test:coverage`**: **1 test file passed, 31/31 tests passed** (tổng thời gian `2.47s`, tests `733ms`).
- **`bun run test:run`**: **1 test file passed, 31/31 tests passed** (tổng thời gian `1.34s`, tests `442ms`).
- **V8 Coverage (`src/services/**/*.ts`)**:

| File | % Stmts | % Branch | % Funcs | % Lines | Uncovered Lines |
|---|---:|---:|---:|---:|---|
| `examEngine.ts` | **94.53%** | **98.41%** | **75.00%** | **94.53%** | `212-223` (`saveActiveSession`, `getActiveSession`, `clearActiveSession` — async IndexedDB, ngoài phạm vi Batch 1) |
| `attemptService.ts` | 0% | 100% | 100% | 0% | `10-140` (chưa viết test — Batch sau) |
| `cramEngine.ts` | 0% | 100% | 100% | 0% | `17-438` (chưa viết test — Batch sau) |
| `learningEngine.ts` | 0% | 100% | 100% | 0% | `9-283` (chưa viết test — Batch sau) |
| **All files (`src/services/`)** | **20.09%** | **98.48%** | **80.00%** | **20.09%** | — |

---

## 5. Kết quả Tái tạo Độc lập Độ phủ 18 Đề Mẫu

Thực thi trực tiếp `generateFixedTrainingExam(1..18, B_2025_TRANSITION, questions)` từ `src/services/examEngine.ts` trên `data/questions.json` bằng `bun -e`:

| Chỉ số | Giá trị thực đo |
|---|---:|
| Tổng số câu ngân hàng | **600** |
| Tổng lượt slot của 18 đề (`18 × 30`) | **540** |
| **Tổng số câu duy nhất được phủ** | **341 / 600** |
| **Tỷ lệ phủ trên 600 câu** | **56.83%** |
| Số câu chưa xuất hiện trong 18 đề | **259** |
| **Tổng số câu điểm liệt duy nhất được phủ** | **14 / 60** |
| **Tỷ lệ phủ trên 60 câu điểm liệt** | **23.33%** |
| Số câu điểm liệt chưa xuất hiện | **46** |
| Số câu bị lặp lại qua 18 đề (`freq > 1`) | **142** (lặp tối đa **5 lần**) |

### Phân bố câu chưa phủ theo `category`

| Category | Chưa phủ / Tổng | Tỷ lệ chưa phủ |
|---|---:|---:|
| `rules` | 74 / 180 | 41.11% |
| `culture` | 12 / 25 | 48.00% |
| `drivingTechnique` | 41 / 58 | 70.69% |
| `structureRepair` | 23 / 37 | 62.16% |
| `signs` | 81 / 185 | 43.78% |
| `scenario` | 28 / 115 | 24.35% |

### Phân bố câu điểm liệt theo từng đề (`seed = 10001..10018`)

- Đề 1 (`10001`): `q-252` · Đề 2 (`10002`): `q-27` · Đề 3 (`10003`): `q-255` · Đề 4 (`10004`): `q-58` · Đề 5 (`10005`): `q-73` · Đề 6 (`10006`): `q-28`
- Đề 7 (`10007`): `q-86` · Đề 8 (`10008`): `q-87` · Đề 9 (`10009`): `q-64` · Đề 10 (`10010`): `q-58` · Đề 11 (`10011`): `q-27` · Đề 12 (`10012`): `q-58`
- Đề 13 (`10013`): `q-70` · Đề 14 (`10014`): `q-71` · Đề 15 (`10015`): `q-85` · Đề 16 (`10016`): `q-198` · Đề 17 (`10017`): `q-163` · Đề 18 (`10018`): `q-87`
- Câu điểm liệt lặp lại: `q-58` (3 lần), `q-27` (2 lần), `q-87` (2 lần).

### Danh sách 14 câu điểm liệt được phủ
`q-27, q-28, q-58, q-64, q-70, q-71, q-73, q-85, q-86, q-87, q-163, q-198, q-252, q-255`

### Danh sách 46 câu điểm liệt chưa xuất hiện
`q-19, q-20, q-21, q-22, q-23, q-24, q-25, q-26, q-30, q-32, q-34, q-35, q-47, q-48, q-52, q-53, q-55, q-63, q-65, q-66, q-67, q-68, q-72, q-74, q-88, q-89, q-90, q-91, q-92, q-93, q-97, q-98, q-102, q-117, q-165, q-167, q-197, q-206, q-215, q-226, q-234, q-245, q-246, q-253, q-254, q-260`

### Danh sách đầy đủ 259 câu chưa xuất hiện trong 18 đề
`q-1, q-2, q-6, q-10, q-13, q-15, q-19, q-20, q-21, q-22, q-23, q-24, q-25, q-26, q-30, q-31, q-32, q-33, q-34, q-35, q-36, q-38, q-42, q-43, q-47, q-48, q-49, q-51, q-52, q-53, q-55, q-56, q-60, q-62, q-63, q-65, q-66, q-67, q-68, q-72, q-74, q-78, q-83, q-88, q-89, q-90, q-91, q-92, q-93, q-96, q-97, q-98, q-102, q-111, q-117, q-118, q-120, q-121, q-122, q-125, q-126, q-129, q-134, q-135, q-136, q-140, q-148, q-149, q-159, q-160, q-165, q-166, q-167, q-168, q-181, q-182, q-183, q-184, q-186, q-193, q-194, q-195, q-197, q-199, q-203, q-204, q-206, q-207, q-208, q-209, q-210, q-211, q-213, q-214, q-215, q-217, q-218, q-219, q-220, q-224, q-225, q-226, q-227, q-228, q-229, q-231, q-233, q-234, q-235, q-239, q-240, q-241, q-242, q-244, q-245, q-246, q-247, q-248, q-250, q-253, q-254, q-257, q-258, q-259, q-260, q-262, q-263, q-264, q-265, q-267, q-268, q-271, q-272, q-273, q-274, q-275, q-276, q-278, q-281, q-282, q-283, q-284, q-291, q-292, q-294, q-295, q-296, q-297, q-298, q-300, q-302, q-303, q-305, q-312, q-314, q-315, q-316, q-319, q-320, q-321, q-325, q-326, q-327, q-336, q-339, q-341, q-346, q-347, q-352, q-355, q-358, q-360, q-361, q-364, q-369, q-371, q-372, q-374, q-377, q-378, q-379, q-380, q-385, q-386, q-387, q-389, q-390, q-391, q-398, q-399, q-404, q-406, q-410, q-411, q-414, q-418, q-419, q-424, q-425, q-426, q-427, q-429, q-430, q-437, q-439, q-440, q-442, q-443, q-444, q-445, q-446, q-450, q-451, q-453, q-454, q-455, q-457, q-459, q-462, q-464, q-468, q-470, q-471, q-472, q-473, q-474, q-475, q-476, q-479, q-481, q-484, q-486, q-508, q-509, q-513, q-515, q-519, q-520, q-522, q-524, q-530, q-533, q-539, q-543, q-545, q-548, q-551, q-554, q-555, q-559, q-565, q-566, q-577, q-580, q-590, q-595, q-597, q-598, q-599`

*(Kết luận độ phủ **khớp hoàn toàn** với audit: `341/600` = `56.83%`, `14/60` = `23.33%`.)*

---

## 6. Đối chiếu Findings từ Audit (Confirmed vs Refuted / Inaccurate)

| Hạng mục Audit | Trạng thái | Bằng chứng thực tế sau tái kiểm |
|---|---|---|
| `AUD-03`: Copy `ExamRoomView.tsx:87` tuyên bố phủ 600 câu, thực tế 341/600 & 14/60 điểm liệt | **CONFIRMED** | Đã kiểm chứng cả `ExamRoomView.tsx:87` và tái tạo phép đo bằng `bun -e` trực tiếp trên `examEngine.ts`. |
| `AUD-07` (phần `evaluateExam`): `src/services/examEngine.ts:172` bỏ qua cờ `profile.criticalMistakeFails` | **CONFIRMED** | Characterization test xác nhận: với `criticalMistakeFails: false`, `score = 3 >= passingScore (3)`, `hasCriticalMistake = true` → vẫn trả `passed: false`. |
| `AUD-05` (phần `getActiveSession`): `examEngine.ts` lấy `sessions[0]` và không dọn session cũ | **CONFIRMED (đọc code)** | Đã xác nhận tại `src/services/examEngine.ts:212-223` (chưa viết unit test vì không cài `fake-indexeddb`). |
| `FULL_CODEBASE_AUDIT.md` §2.3: ghi `vite ^8.0.3`, `typescript ~6.0.2`, `@vitejs/plugin-react ^6.0.1`, `@tailwindcss/vite ^4.2.2` | **REFUTED (sai lệch tài liệu)** | `package.json` & `node_modules/` thực tế là `vite ^6.1.0` (`6.4.6`), `typescript ~5.7.2` (`5.7.3`), `@vitejs/plugin-react ^4.3.4`, `@tailwindcss/vite ^4.0.0`. |
| `FULL_CODEBASE_AUDIT.md` dòng 110 & 112: số dòng `examEngine.ts:199-212` và `216-234` | **REFUTED (lệch số dòng)** | File `src/services/examEngine.ts` chỉ dài **224 dòng**: `generateFixedTrainingExam` nằm ở dòng `115-122`, và nhóm `saveActiveSession`/`getActiveSession`/`clearActiveSession` nằm ở dòng `212-223`. |
| `ARCHITECTURE_RECOMMENDATIONS.md` §3.6: ghi tên DB là `TdyToolsGplxDB` | **REFUTED (sai tên DB)** | Tên DB thực tế tại `src/db/dexie.ts:18` là `'GplxDatabase_v1'`. |

---

## 7. Vấn đề Nghiệp vụ Chưa Đủ Căn cứ để Thay đổi

1. **Ý nghĩa cờ `profile.criticalMistakeFails` (`examEngine.ts:172`)**: Đã khóa hành vi hiện tại bằng characterization test. Chưa tự ý sửa thành `!(profile.criticalMistakeFails && hasCriticalMistake)` cho đến khi Product Owner xác nhận quy tắc với các profile thiếu cờ (`undefined`, ví dụ `B_2027_PLACEHOLDER`) hoặc có `criticalMistakeFails: false`.
2. **Chiến lược xử lý độ phủ 18 Đề Mẫu (`AUD-03`)**: Cần quyết định sản phẩm: (a) giữ nguyên seed `10001..10018` và sửa copy `ExamRoomView.tsx:87` cho trung thực, hay (b) thiết kế bộ đề phân tầng mới (kèm versioning `fixedExamSetVersion` để không lệch lịch sử đã làm).
3. **Hành vi `evaluateExam` khi `session.questionIds` chứa `questionId` không tồn tại**: Hiện bỏ qua khi đếm `correct/incorrect/unanswered` nhưng vẫn giữ `totalQuestions = session.questionIds.length`. Đã characterization test, chưa sửa logic.

---

## 8. Kết quả Build & Python Validation

| Lệnh kiểm tra | Kết quả | Chi tiết |
|---|---|---|
| `npm run test:coverage` | **PASS** | `31/31 tests`, `examEngine.ts` đạt `94.53%` lines/stmts, `98.41%` branches. |
| `bun run test:run` | **PASS** | `31/31 tests` (`1.34s`). |
| `npm run build` (`tsc -b && vite build`) | **PASS** | `0` TS errors, built in `5.38s`, `2,277` modules. Kích thước bundle giữ nguyên (`vendor` `547.76 kB`, `questions-data` `475.30 kB`, `index` `255.94 kB`, `Cram120Container` `80.48 kB`, `confetti` `10.70 kB`, `index.css` `97.55 kB`). |
| `python3 scripts/validate_dataset.py` | **PASS** | `10/10 invariants` (600 câu, 60 điểm liệt, 318/318 ảnh, CSV UTF-8 BOM, blueprint sum = 30). |
| `python3 tests/test_golden_fixtures.py` | **PASS** | `6/6 golden fixtures` (`001, 019, 206, 301, 486, 600`). |

---

## 9. Known Limitations

- **3 hàm async IndexedDB của `examEngine.ts` (`lines 212-223`) chưa được unit test**: `saveActiveSession`, `getActiveSession`, `clearActiveSession` cần `fake-indexeddb` (không cài ở Batch 1 đúng theo phạm vi).
- **Chưa test các service còn lại**: `learningEngine.ts`, `cramEngine.ts`, `attemptService.ts` hiện `0%` coverage.
- **Chưa có ESLint gate** trong `.github/workflows/ci.yml` do chưa thiết lập baseline lint ổn định.
- **GitHub Actions CI chưa chạy trên runner GitHub thật** (vì Batch 1 không commit/push Git); các lệnh tương ứng đã được xác minh chạy xanh trên máy cục bộ.
- **Ghi chú nhỏ về `bun install --frozen-lockfile` trên CI**: cần kiểm chứng lại khi push lần đầu lên GitHub Actions để bảo đảm `bun.lock` tương thích với `bun-version: latest` (có thể pin version nếu phát sinh khác biệt).

---

## 10. Đề xuất Chính xác cho Phase A — Batch 2

1. **Bổ sung unit tests cho pure services còn lại**: `src/services/__tests__/learningEngine.test.ts` và `src/services/__tests__/cramEngine.test.ts` (không cần `fake-indexeddb`).
2. **Thiết lập `fake-indexeddb`** để kiểm thử tầng lưu trữ: `saveActiveSession` / `getActiveSession` / `clearActiveSession` (`examEngine.ts:212-223`) và `attemptService.ts` (bao gồm characterization test cho hành vi bỏ qua câu bỏ trống — `AUD-04`).
3. **Thiết lập ESLint flat config baseline** (`eslint.config.js` + script `lint` trong `package.json`), đảm bảo 0 error trước khi đưa vào `.github/workflows/ci.yml`.
4. **Cập nhật đính chính 3 sai lệch số liệu/tên DB** trong `docs/FULL_CODEBASE_AUDIT.md` và `docs/ARCHITECTURE_RECOMMENDATIONS.md` (phiên bản Vite/TS, số dòng `examEngine.ts`, tên DB `GplxDatabase_v1`).
5. **Tách riêng Batch 3 cho P0 Runtime/PWA**: `AppErrorBoundary`, Service Worker precache/update lifecycle (`AUD-01`/`AUD-02`), `vercel.json` `Cache-Control`, và sửa copy `ExamRoomView.tsx:87` sau khi chốt quyết định `AUD-03`.
