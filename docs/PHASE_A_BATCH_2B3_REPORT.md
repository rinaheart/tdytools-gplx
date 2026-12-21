# Báo cáo Phase A / Batch 2B3 — Audit Documentation Correction & Roadmap Synchronization

- **Repository**: `rinaheart/tdytools-gplx`
- **Branch**: `main`
- **Chế độ**: Documentation-only (chỉ sửa 3 tài liệu audit/roadmap + tạo báo cáo này; không thay đổi mã nguồn ứng dụng).
- **Trạng thái**: **PASS** (đã đồng bộ 3 tài liệu, 0 chuỗi sai lệch còn sót, giữ nguyên `AUD-01`–`AUD-17` và giữ Phase A ở trạng thái chưa hoàn thành toàn bộ).

---

## 1. Các tài liệu đã cập nhật

1. `docs/FULL_CODEBASE_AUDIT.md`
2. `docs/ARCHITECTURE_RECOMMENDATIONS.md`
3. `docs/REMEDIATION_ROADMAP.md`

*(Báo cáo nghiệm thu mới: `docs/PHASE_A_BATCH_2B3_REPORT.md`.)*

---

## 2. Các sai lệch đã sửa

| Tài liệu | Sai lệch trước khi sửa | Nội dung sau khi sửa | Nguồn đối chiếu |
|---|---|---|---|
| `docs/FULL_CODEBASE_AUDIT.md` §2.2 | Ghi `5 runtime / 7 dev` dependencies | Sửa thành **`5 runtime / 18 dev`** dependencies | `package.json` |
| `docs/FULL_CODEBASE_AUDIT.md` §2.2 | Ghi `ESLint / JS Test Suite: Không tồn tại` | Cập nhật: **Vitest `7 test files, 91/91 tests PASS`**, coverage `src/services/**/*.ts` (**100% statements/lines, 100% functions, 96.67% branches**), **`fake-indexeddb`**, **ESLint `0 errors, 8 warnings`**, **CI 11 bước** (Bun `1.4.5`, Node `22`, Python `'3.11'`) | `docs/PHASE_A_BATCH_2B1_REPORT.md`, `docs/PHASE_A_BATCH_2B2_REPORT.md`, `.github/workflows/ci.yml` |
| `docs/FULL_CODEBASE_AUDIT.md` §2.2 | Trộn lẫn số liệu lịch sử với hiện tại | Gắn nhãn rõ **(Phase 0 baseline)** cho `30 files`, `8,156 LOC`, `18 views`, `Top 5`, `bun audit`, `CSS`, `318 PNGs / 36.09 MB`, `data/*`, `code quality markers`, `circular deps`, `Initial JS 1,279.00 kB / 288.26 kB gzip`, `1,000 đề Python sim`; ghi nhận **(Batch 2B2)** build `6.09s` và cảnh báo `vendor` chunk **`547.76 kB` > 500 kB** | `docs/PHASE_A_BATCH_2B2_REPORT.md` |
| `docs/FULL_CODEBASE_AUDIT.md` §2.3 | Sai lệch version (`react ^19.3.1`, `dexie ^4.4.7`, `lucide-react ^1.94.0`, `tailwindcss/^4.2.2`, `typescript ~6.0.2`, `vite ^8.0.3`, `@vitejs/plugin-react ^6.0.1`) | Đồng bộ chính xác **5 runtime + 18 devDependencies** từ `package.json`; tách cột **version range khai báo** và **version thực tế đã xác minh (Batch 2B2)** | `package.json`, `docs/PHASE_A_BATCH_2B2_REPORT.md` |
| `docs/FULL_CODEBASE_AUDIT.md` §2.4 (mới) | Chưa ghi nhận 8 ESLint warnings | Bổ sung bảng 8 warnings: **7 `react-hooks/exhaustive-deps`** (`Cram120Container.tsx`, `CramExamStage.tsx`, `FailureAnalysisStage.tsx`) và **1 `react-refresh/only-export-components`** (`AppContext.tsx:568`) | `docs/PHASE_A_BATCH_2B2_REPORT.md` |
| `docs/FULL_CODEBASE_AUDIT.md` §3 (`AUD-03`) | Sai số dòng `src/services/examEngine.ts:199-212` | Sửa thành **`src/services/examEngine.ts:115-122`**; ghi chú độ phủ `341/600 (56.83%)` và `14/60 (23.33%)` đã tái xác nhận ở Batch 1 | `src/services/examEngine.ts`, `docs/PHASE_A_BATCH_1_REPORT.md` |
| `docs/FULL_CODEBASE_AUDIT.md` §3 (`AUD-05`) | Sai số dòng `src/services/examEngine.ts:216-234` | Sửa thành **`src/services/examEngine.ts:212-223`**; ghi chú đã xác nhận qua `examEngine.idb.test.ts` (Batch 2A, **chưa sửa**) | `src/services/examEngine.ts`, `docs/PHASE_A_BATCH_2A_REPORT.md` |
| `docs/FULL_CODEBASE_AUDIT.md` §3 (`AUD-04`) | Chưa ghi chú xác nhận characterization test | Ghi chú đã xác nhận qua `attemptService.test.ts` (Batch 2A, **chưa sửa**) | `docs/PHASE_A_BATCH_2A_REPORT.md` |
| `docs/FULL_CODEBASE_AUDIT.md` §3 (`AUD-13`) & §1.5 | Ghi `0 test JS/TS`, chưa có ESLint/CI | Chuyển sang **Partially resolved (Batch 1–2B2)**; ghi rõ phần còn thiếu (`importBackup` tests, `@testing-library/react`, Playwright E2E CI, `actionlint`/YAML parser, bằng chứng chạy GitHub runner thật) | `docs/PHASE_A_BATCH_2B2_REPORT.md` |
| `docs/ARCHITECTURE_RECOMMENDATIONS.md` §1.7 | Ghi `0 test TypeScript` | Cập nhật phản ánh Vitest 91/91 PASS, coverage 100%/100%/96.67%, ESLint 0 errors / 8 warnings, CI 11 bước và phần còn thiếu | `docs/PHASE_A_BATCH_2B2_REPORT.md` |
| `docs/ARCHITECTURE_RECOMMENDATIONS.md` §3.6 | Sai tên IndexedDB `TdyToolsGplxDB` | Sửa thành **`GplxDatabase_v1`** (`src/db/dexie.ts:18`); bổ sung đầy đủ store `settings` của v3; giữ nguyên nguyên tắc không đổi tên DB, không xóa/viết lại migration `version 1 → 3` | `src/db/dexie.ts` |
| `docs/REMEDIATION_ROADMAP.md` §1, §3, §4 | Thiếu bảng tiến độ Batch 1–2B3, chưa phân công 8 ESLint warnings, mục “Next IDE Task” vẫn đề xuất cài Vitest/ESLint lần đầu | Thêm bảng tiến độ Phase A (**giữ Phase A là In progress** vì P0 `AUD-01`/`AUD-02`/`AUD-03` còn mở), gắn 8 ESLint warnings vào Phase B (6 warnings) & Phase E (2 warnings), đổi “Next IDE Task” sang ưu tiên `AUD-01` → `AUD-02` → `AUD-03` | `docs/PHASE_A_BATCH_1..2B2_REPORT.md` |

*(Ghi chú: `AUD-07` tham chiếu `examEngine.ts:172` đã khớp chính xác với dòng `const passed = score >= profile.passingScore && !hasCriticalMistake;` nên được giữ nguyên.)*

---

## 3. Dependency Inventory & Nguồn xác minh

- **Môi trường runtime đã xác minh (Batch 2B2)**: `Node.js 22.24.0`, `Bun 1.4.5`, `Python 3.11.2`.
- **Số lượng dependency (`package.json`)**: **5 runtime dependencies**, **18 devDependencies**.
- **Version thực tế đã xác minh (chỉ liệt kê theo báo cáo Batch 2B2, không suy diễn các gói khác)**:
  - `vite`: `6.4.6` (`package.json`: `^6.1.0`)
  - `typescript`: `5.7.3` (`package.json`: `~5.7.2`)
  - `eslint`: `9.39.5` (`package.json`: `9.39.5`)
  - `vitest`: `3.2.7` (`package.json`: `3.2.7`)
- Toàn bộ 19 gói còn lại (`react`, `react-dom`, `dexie`, `lucide-react`, `canvas-confetti`, `@vitejs/plugin-react`, `tailwindcss`, `@tailwindcss/vite`, `@vitest/coverage-v8`, `fake-indexeddb`, `@eslint/js`, `typescript-eslint`, `eslint-plugin-react-hooks`, `eslint-plugin-react-refresh`, `globals`, `@types/canvas-confetti`, `@types/node`, `@types/react`, `@types/react-dom`) được ghi đúng range từ `package.json` và đánh dấu **Chưa xác minh riêng** trong `docs/FULL_CODEBASE_AUDIT.md` §2.3.

---

## 4. Trạng thái Phase A sau Batch 2B3

**Phase A: `In progress` (chưa hoàn thành toàn bộ).**

| Batch | Nội dung | Trạng thái |
|---|---|---|
| Batch 1 | Vitest foundation, `examEngine` tests, CI ban đầu | **Completed** |
| Batch 2A | Learning/Cram/IndexedDB/`attemptService` tests | **Completed** |
| Batch 2B1 | Mở rộng IndexedDB tests & coverage | **Completed** |
| Batch 2B2 | ESLint baseline & CI stabilization | **Completed** |
| Batch 2B3 | Audit documentation correction & roadmap synchronization | **Completed (nghiệm thu tài liệu)** |
| P0 còn lại | `AUD-01`, `AUD-02`, `AUD-03` + `AppErrorBoundary` | **Pending** |

Nền tảng đã xác minh tại Batch 2B1/2B2:
- **91/91 tests PASS** (7 test files).
- **Service coverage (`src/services/**/*.ts`)**: **100%** statements/lines, **100%** functions, **96.67%** branches.
- **ESLint**: **0 errors, 8 warnings**.
- **CI workflow**: **11 bước**, Bun **`1.4.5`**, Node **`22`**, Python **`'3.11'`**.
- **Python dataset**: Invariants **10/10 PASS**, golden fixtures **6/6 PASS**.

---

## 5. Các Findings còn mở

- **P0 (chưa xử lý — tuyệt đối không đánh dấu Completed)**: `AUD-01`, `AUD-02`, `AUD-03`.
- **P1**: `AUD-04`, `AUD-05`, `AUD-06`, `AUD-07`, `AUD-08`, `AUD-09`, `AUD-10`, `AUD-11`, `AUD-12`; `AUD-13` ở trạng thái **Partially resolved** (còn thiếu `importBackup` tests, `@testing-library/react`, Playwright E2E CI, `actionlint`/YAML parser, và bằng chứng chạy end-to-end trên GitHub runner thật).
- **P2**: `AUD-14`, `AUD-15`, `AUD-16`.
- **P3**: `AUD-17`.
- **8 ESLint warnings** đã được gắn vào backlog refactoring:
  - Phase B (**6 warnings**): `Cram120Container.tsx` (`77`, `161`), `CramExamStage.tsx` (`60`, `96`, `160`, `277`).
  - Phase E (**2 warnings**): `AppContext.tsx` (`568`), `FailureAnalysisStage.tsx` (`45`).

---

## 6. Kết quả kiểm tra diff & giới hạn kiểm chứng

1. **Quét chuỗi sai lệch** trên 3 file (`docs/FULL_CODEBASE_AUDIT.md`, `docs/ARCHITECTURE_RECOMMENDATIONS.md`, `docs/REMEDIATION_ROADMAP.md`):
   - Mẫu kiểm tra: `TdyToolsGplxDB`, `19.3.1`, `4.4.7`, `8.0.3`, `6.0.2`, `4.2.2`, `6.0.1`, `1.94.0`, `0 test TypeScript`, `0 test JS/TS`, `no ESLint`, `no CI`, `Không tồn tại`, `chưa có ESLint`, `chưa có CI`, `5 runtime.*7 dev`, `examEngine.ts:199`, `examEngine.ts:216`.
   - Kết quả: **`NONE_FOUND`** (0 kết quả sai lệch còn sót).
2. **Bảo toàn findings**: Tìm thấy đủ **`17`** ID duy nhất (`AUD-01` → `AUD-17`) trong `docs/FULL_CODEBASE_AUDIT.md`.
3. **Đối chiếu số lượng `package.json`**: `runtime: 5`, `dev: 18`.
4. **Kiểm tra tham chiếu tài liệu nội bộ**: `12` tham chiếu `docs/*.md`, `missing=[]`.
5. **Giới hạn kiểm chứng**:
   - Thư mục làm việc hiện không chứa `.git` (`fatal: not a git repository`), nên **không thể chạy `git diff` / `git status`** để xuất danh sách file thay đổi bằng Git; phạm vi chỉnh sửa được kiểm soát trực tiếp qua các lệnh ghi file chỉ nhắm vào 3 tài liệu Markdown và báo cáo này.
   - Không chạy lại bộ test/build vì Batch 2B3 là documentation-only; số liệu test/build/coverage kế thừa trực tiếp từ `docs/PHASE_A_BATCH_2B1_REPORT.md` và `docs/PHASE_A_BATCH_2B2_REPORT.md`.
   - YAML của `.github/workflows/ci.yml` vẫn chưa được kiểm tra bằng parser chuyên dụng/`actionlint` và chưa có bằng chứng chạy thành công trên GitHub Actions runner thật.

---

## 7. Xác nhận tuân thủ ràng buộc

- **Không** sửa source code ứng dụng, `package.json`, `bun.lock`, `eslint.config.js`, `.github/workflows/ci.yml`.
- **Không** thay đổi business logic, UI, dữ liệu 600 câu, golden fixtures.
- **Không** thay đổi IndexedDB schema (`GplxDatabase_v1` v3) hoặc chuỗi migration `version 1 → 3`.
- **Không** nâng cấp dependency, **không** thêm `eslint-disable`, **không** commit/push.
- **Không** tuyên bố `AUD-01` hoặc `AUD-02` đã được xử lý; **không** đánh dấu toàn bộ Phase A là Completed.

---

## 8. Đề xuất Batch tiếp theo

Ưu tiên xử lý **P0 còn mở của Phase A**, **tách riêng từng phạm vi** để giảm rủi ro hồi quy:

1. **Batch P0-1 (`AUD-01`)**: Triển khai precache đầy đủ JS/CSS build chunks + runtime cache & offline fallback cho ảnh/navigation trong Service Worker, đồng thời bọc `<App />` và `<Suspense>` (`Cram120Container`) bằng `AppErrorBoundary`. Kiểm chứng chế độ Offline trên `vite preview`.
2. **Batch P0-2 (`AUD-02`, tách riêng sau `AUD-01`)**: Chuyển sang vòng đời cập nhật SW có kiểm soát (không làm gián đoạn phiên thi đang chạy) và bổ sung `Cache-Control` cho `/sw.js`, `/index.html`, `/assets/*` trong `vercel.json`.
3. **Batch P0-3 (`AUD-03`)**: Sửa tuyên bố độ phủ 18 đề mẫu tại `src/components/ExamRoomView.tsx:87` khớp thực tế (`341/600` câu, `14/60` điểm liệt) hoặc quyết định chiến lược sản phẩm mới.
