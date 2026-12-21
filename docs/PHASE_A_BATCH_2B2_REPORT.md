# Báo cáo Phase A / Batch 2B2 — ESLint Baseline & CI Stabilization

- **Repository**: `rinaheart/tdytools-gplx`
- **Phạm vi**: Thiết lập ESLint flat config, đánh giá baseline mã nguồn, xử lý lỗi lint an toàn không đổi hành vi để đạt **0 errors**, ổn định `.github/workflows/ci.yml` và chạy đầy đủ bộ kiểm chứng.
- **Trạng thái**: **PASS** (`0 errors, 8 warnings`; 7/7 lệnh kiểm chứng `EXIT=0`).

---

## 1. Môi trường & Phiên bản Dependency ESLint

### 1.1. Môi trường thực tế đã xác minh
| Thành phần | Phiên bản thực đo | Lệnh kiểm tra |
| :--- | :--- | :--- |
| Node.js | `v22.24.0` (LTS) | `node -v` |
| Bun | `1.4.5` | `bun -v` |
| Python | `3.11.2` | `python3 --version` |

### 1.2. Dependency ESLint mới thêm (`devDependencies`)
Tất cả được ghim phiên bản cụ thể, **không** dùng `latest`, tương thích trực tiếp với React 19, TypeScript `~5.7.2` (`5.7.3`), Vite `^6.1.0` (`6.4.6`) và Vitest `3.2.7`:

| Package | Version đã cài | Lý do lựa chọn |
| :--- | :--- | :--- |
| `eslint` | `9.39.5` | Nhánh 9.x ổn định, hỗ trợ flat config gốc, tương thích Node `>=21.1.0` và toàn bộ plugin bên dưới. |
| `@eslint/js` | `9.39.5` | Khớp phiên bản major/minor với `eslint` cho `js.configs.recommended`. |
| `typescript-eslint` | `8.76.0` | Hỗ trợ `eslint ^8.57 \|\| ^9 \|\| ^10` và `typescript >=4.8.4 <6.1.0`. |
| `eslint-plugin-react-hooks` | `5.2.0` | Hỗ trợ ESLint 9 và React 19 (`rules-of-hooks`, `exhaustive-deps`). |
| `eslint-plugin-react-refresh` | `0.5.8` | Hỗ trợ ESLint 9, phát hiện export lẫn non-component ảnh hưởng Fast Refresh. |
| `globals` | `17.15.0` | Cung cấp global definitions chuẩn cho môi trường `browser` và `node`. |

### 1.3. Giải trình về việc không nâng cấp dependency hiện hữu
Yêu cầu Batch 2B2 quy định rõ: **không nâng cấp** các dependency hiện hữu (`vite`, `react`, `typescript`, `vitest`, `dexie`, `tailwindcss`, `fake-indexeddb`) và **không** dùng `latest` mặc định. Vì vậy, dù dòng mở đầu tin nhắn đề cập việc cập nhật env/package lên bản mới nhất/LTS, batch này giữ nguyên toàn bộ package hiện hữu và phiên bản `node-version: 22` / `python-version: '3.11'` để bảo đảm tính tái lập và an toàn hồi quy. Việc nâng cấp các gói runtime/build hiện hữu nên được tách thành một task/PR riêng sau khi hoàn tất đồng bộ tài liệu audit (Batch 2B3).

---

## 2. Cấu hình `eslint.config.js`

```js
import js from '@eslint/js';
import globals from 'globals';
import reactHooks from 'eslint-plugin-react-hooks';
import reactRefresh from 'eslint-plugin-react-refresh';
import tseslint from 'typescript-eslint';

export default tseslint.config(
  {
    ignores: [
      'dist/**',
      'node_modules/**',
      'coverage/**',
      'data/**',
      'public/**',
      'scripts/**',
      'tests/**',
      'docs/**',
      '.playwright-cli/**',
      '.aistudio/**',
      '*.min.js'
    ]
  },
  js.configs.recommended,
  {
    files: ['eslint.config.js'],
    languageOptions: {
      ecmaVersion: 2022,
      sourceType: 'module',
      globals: globals.node
    }
  },
  {
    files: ['vite.config.ts', 'vitest.config.ts'],
    extends: [...tseslint.configs.recommended],
    languageOptions: {
      ecmaVersion: 2022,
      globals: globals.node
    }
  },
  {
    files: ['src/**/*.{ts,tsx}'],
    extends: [...tseslint.configs.recommended],
    languageOptions: {
      ecmaVersion: 2022,
      globals: globals.browser
    },
    plugins: {
      'react-hooks': reactHooks,
      'react-refresh': reactRefresh
    },
    rules: {
      'react-hooks/rules-of-hooks': 'error',
      'react-hooks/exhaustive-deps': 'warn',
      'react-refresh/only-export-components': [
        'warn',
        { allowConstantExport: true }
      ],
      '@typescript-eslint/no-unused-vars': [
        'error',
        { argsIgnorePattern: '^_', varsIgnorePattern: '^_' }
      ]
    }
  },
  {
    files: ['src/**/*.test.{ts,tsx}', 'src/**/__tests__/**/*.{ts,tsx}'],
    languageOptions: {
      globals: {
        ...globals.browser,
        ...globals.node
      }
    }
  }
);
```

`package.json` bổ sung đúng 1 script:

```json
"lint": "eslint ."
```

---

## 3. Baseline Trước / Sau & Phân loại Chi tiết

| Chỉ số | Trước khi sửa | Sau khi sửa |
| :--- | :---: | :---: |
| Tổng vấn đề | **13** | **8** |
| Errors | **5** | **0** |
| Warnings | **8** | **8** |
| `eslint-disable` được thêm | 0 | 0 |

### 3.1. Phân loại theo Rule

| Rule | Mức độ | Trước | Sau | Hướng xử lý |
| :--- | :---: | :---: | :---: | :--- |
| `no-empty` | `error` | 5 | **0** | Đã sửa an toàn bằng comment giải thích trong block `catch`. |
| `react-hooks/exhaustive-deps` | `warn` | 7 | 7 | Giữ nguyên — cần refactor callback/memo/lifecycle ở batch sau. |
| `react-refresh/only-export-components` | `warn` | 1 | 1 | Giữ nguyên — cần tách hook `useApp` khỏi `AppContext.tsx` ở batch kiến trúc. |

### 3.2. Phân loại theo File (Errors đã sửa)

| File | Dòng (trước → sau) | Rule | Loại thay đổi | Lý do |
| :--- | :---: | :---: | :--- | :--- |
| `src/components/ExamView.tsx` | `80 → 81` | `no-empty` | Sửa an toàn | Thêm comment giải thích bỏ qua lỗi ghi `localStorage` (`tdy_auto_advance_exam`). |
| `src/components/PracticeView.tsx` | `45 → 46` | `no-empty` | Sửa an toàn | Thêm comment giải thích bỏ qua lỗi ghi `localStorage` (`gplx_show_immediate_answer`). |
| `src/components/PracticeView.tsx` | `63 → 66` | `no-empty` | Sửa an toàn | Thêm comment giải thích bỏ qua lỗi ghi `localStorage` (`gplx_filter_collapsed`). |
| `src/components/Sidebar.tsx` | `48 → 49` | `no-empty` | Sửa an toàn | Thêm comment giải thích bỏ qua lỗi ghi `localStorage` (`gplx_sidebar_collapsed`). |
| `src/features/cram/stages/CramExamStage.tsx` | `178 → 179` | `no-empty` | Sửa an toàn | Thêm comment giải thích bỏ qua lỗi ghi `localStorage` (`tdy_auto_advance_exam`). |

Comment chuẩn đã chèn (không thay đổi luồng thực thi, không thêm `eslint-disable`):

```ts
/* Bỏ qua lỗi ghi localStorage (vd chế độ riêng tư hoặc hết quota) */
```

### 3.3. Phân loại theo File (Warnings còn lại — chưa sửa)

| File | Dòng (sau khi sửa) | Rule | Thiếu dependency / chi tiết | Phân loại |
| :--- | :---: | :--- | :--- | :--- |
| `src/context/AppContext.tsx` | `568:14` | `react-refresh/only-export-components` | Export `useApp` cùng file với component `AppProvider`. | Kiến trúc (tách hook file riêng). |
| `src/features/cram/Cram120Container.tsx` | `77:6` | `react-hooks/exhaustive-deps` | Thiếu `localExams` trong `useEffect`. | Refactor hook/lifecycle. |
| `src/features/cram/Cram120Container.tsx` | `161:6` | `react-hooks/exhaustive-deps` | Thiếu `handleSessionExpired` trong `useEffect`. | Refactor hook/lifecycle (`useCallback`). |
| `src/features/cram/stages/CramExamStage.tsx` | `60:6` | `react-hooks/exhaustive-deps` | Thiếu `session.activeCramExam` trong `useMemo`. | Refactor dependency array. |
| `src/features/cram/stages/CramExamStage.tsx` | `96:6` | `react-hooks/exhaustive-deps` | Thiếu `initialDraft`, `onPersistDraft`, `session.activeCramExam` trong `useEffect`. | Refactor đồng bộ draft & `useCallback`. |
| `src/features/cram/stages/CramExamStage.tsx` | `160:6` | `react-hooks/exhaustive-deps` | Thiếu `computeActiveElapsedSeconds`, `executeSubmit` trong `useEffect`. | Refactor timer/submit handler. |
| `src/features/cram/stages/CramExamStage.tsx` | `277:6` | `react-hooks/exhaustive-deps` | Thiếu `handleSelectOption`, `handleToggleFlag`, `navigateToQuestion` trong `useEffect` (dịch từ `275` do chèn comment ở dòng `179`). | Refactor keyboard listener & `useCallback`. |
| `src/features/cram/stages/FailureAnalysisStage.tsx` | `45:6` | `react-hooks/exhaustive-deps` | Thiếu `categoryNames` trong `useMemo`. | Refactor hằng số/memo. |

> **Ghi chú**: `ExamView.tsx` không phát sinh warning `react-hooks/exhaustive-deps` vì `submitExam` đã nằm trong dependency array — tuy nhiên rủi ro unstable reference khi chạy thật (`AUD-06`) vẫn còn nguyên.

---

## 4. Cập nhật `.github/workflows/ci.yml`

- Đã pin `bun-version: 1.4.5` khớp `bun -v` thực tế.
- Giữ nguyên `node-version: 22` và `python-version: '3.11'`.
- Tổng cộng **11 bước** theo đúng thứ tự:
  1. `Checkout repository` (`actions/checkout@v4`)
  2. `Setup Node.js` (`actions/setup-node@v4`, `node-version: 22`)
  3. `Setup Bun` (`oven-sh/setup-bun@v2`, `bun-version: 1.4.5`)
  4. `Setup Python` (`actions/setup-python@v5`, `python-version: '3.11'`)
  5. `Install dependencies (frozen lockfile)` — `bun install --frozen-lockfile`
  6. `ESLint` — `bun run lint`
  7. `TypeScript typecheck` — `bunx tsc -b`
  8. `Run unit tests (Vitest)` — `bun run test:run`
  9. `Python dataset validation` — `python3 scripts/validate_dataset.py`
  10. `Golden fixtures` — `python3 tests/test_golden_fixtures.py`
  11. `Production build` — `bun run build`

**Kiểm tra YAML**: Môi trường hiện tại không cài `pyyaml` (`ModuleNotFoundError: No module named 'yaml'`), nên đã xác minh cấu trúc bằng script Python: `51` dòng, `0` ký tự tab, đủ top-level keys (`name: CI`, `on:`, `jobs:`), đúng `4` action `uses:` và `11` bước `name:` / `7` lệnh `run:` theo thứ tự chuẩn. Chưa chạy thực tế trên GitHub Actions runner.

---

## 5. Kết quả 7 Lệnh Kiểm chứng Bắt buộc

| # | Lệnh | Exit Code | Kết quả thực tế |
| :---: | :--- | :---: | :--- |
| 1 | `bun install --frozen-lockfile` | `0` | `Checked 277 installs across 346 packages (no changes) [25.00ms]` |
| 2 | `bun run lint` | `0` | `8 problems (0 errors, 8 warnings)` |
| 3 | `bunx tsc -b` | `0` | Không có lỗi TypeScript |
| 4 | `bun run test:run` | `0` | `Test Files 7 passed (7)`, `Tests 91 passed (91)`, `Duration 4.54s` |
| 5 | `bun run build` | `0` | `vite v6.4.6`, `✓ built in 6.09s` (cảnh báo bundle `vendor-CUO2hBsy.js 547.76 kB`) |
| 6 | `python3 scripts/validate_dataset.py` | `0` | Đạt 10/10 invariants (gồm 9a & 9b): `TẤT CẢ INVARIANTS ĐẠT 100% (PASS)` |
| 7 | `python3 tests/test_golden_fixtures.py` | `0` | `6/6` golden fixtures (`001, 019, 206, 301, 486, 600`) PASS |

---

## 6. Xác nhận Giới hạn Phạm vi & Tính Toàn vẹn

- **Không** sửa business logic trong `src/services/*` hay UI hành vi.
- **Không** sửa `AppContext`, Service Worker, `vercel.json`, `vite.config.ts`.
- **Không** sửa dữ liệu 600 câu hỏi (đã xác nhận qua `validate_dataset.py` & `test_golden_fixtures.py`).
- **Không** sửa Dexie schema `GplxDatabase_v1` v3.
- **Không** sửa `AUD-04`, `AUD-05` hoặc tài liệu audit cũ.
- **Không** thực hiện `git commit`/`git push` (thư mục hiện tại cũng không chứa `.git`).

---

## 7. Vấn đề Còn Tồn tại

1. **7 warnings `react-hooks/exhaustive-deps`** tại `Cram120Container.tsx`, `CramExamStage.tsx`, `FailureAnalysisStage.tsx`.
2. **1 warning `react-refresh/only-export-components`** tại `src/context/AppContext.tsx:568`.
3. **Unstable reference `submitExam`** trong `ExamView.tsx` (`AUD-06`, ESLint không phát hiện vì biến đã có trong deps array).
4. **Bundle chunk warning**: `dist/assets/vendor-CUO2hBsy.js` (`547.76 kB`) vượt ngưỡng 500 kB của Vite.
5. **Chưa validate YAML bằng parser chuẩn (`pyyaml`/`actionlint`) và chưa chạy CI trên GitHub runner thực tế**.
6. **Chưa nâng cấp dependency hiện hữu**: `vite`, `react`, `typescript`, `vitest`, `dexie`, `tailwindcss`, `fake-indexeddb` vẫn giữ nguyên phiên bản hiện tại theo ràng buộc Batch 2B2.

---

## 8. Đề xuất Bước Tiếp theo — Batch 2B3

**Batch 2B3: Audit Documentation Correction & Roadmap Synchronization**

- Đồng bộ số liệu phiên bản thực tế (`vite 6.4.6`, `typescript 5.7.3`, `@vitejs/plugin-react ^4.3.4`, `@tailwindcss/vite ^4.0.0`) thay cho số liệu lệch trong `docs/FULL_CODEBASE_AUDIT.md` §2.3.
- Cập nhật lại số dòng chính xác của `src/services/examEngine.ts` trong `docs/FULL_CODEBASE_AUDIT.md`.
- Đính chính tên database IndexedDB từ `TdyToolsGplxDB` thành `GplxDatabase_v1` trong `docs/ARCHITECTURE_RECOMMENDATIONS.md` §3.6.
- Cập nhật trạng thái hoàn thành của Phase A (Batch 1, 2A, 2B1, 2B2) vào `docs/REMEDIATION_ROADMAP.md` và liên kết danh sách 8 ESLint warnings vào các batch xử lý tiếp theo.
- Nếu cần nâng cấp `vite`/`react`/`typescript`/`vitest`/`dexie` lên bản LTS/mới nhất, tách thành task riêng sau Batch 2B3 để đảm bảo cô lập thay đổi và dễ kiểm chứng hồi quy.
