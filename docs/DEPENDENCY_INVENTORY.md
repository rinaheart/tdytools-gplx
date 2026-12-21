# Dependency & Environment Inventory (Pre-flight READ-ONLY)

- **Repository**: `rinaheart/tdytools-gplx`
- **Ngày kiểm kê**: `2026-12-20`
- **Chế độ**: **READ-ONLY** — không cài đặt, không nâng cấp, không gỡ bỏ package, không chỉnh sửa `package.json`, `bun.lock`, CI workflow hay cấu hình build.
- **Nguồn đối chiếu**: `package.json`, `bun.lock`, `node_modules/*/package.json`, `.github/workflows/ci.yml`, `bun audit`, và npm registry (`https://registry.npmjs.org/<pkg>/latest`).

---

## 1. Runtime & Công cụ Môi trường

| Thành phần | Môi trường thực tế | CI Workflow (`.github/workflows/ci.yml`) | Trạng thái đối chiếu | Ghi chú |
|---|---|---|---|---|
| **Node.js** | `v22.24.0` (LTS) | `node-version: 22` | Khớp nhánh LTS 22 | Ổn định; tương thích toàn bộ dev/build toolchain. |
| **Bun** | `1.4.5` | `bun-version: 1.4.5` (pinned) | Khớp chính xác | `bun install --frozen-lockfile` pass (`27ms`, 346 packages). |
| **Python** | `3.11.2` | `python-version: '3.11'` | Khớp nhánh 3.11 | Dùng cho `scripts/validate_dataset.py` & `tests/test_golden_fixtures.py`. |

---

## 2. Runtime Dependencies (`dependencies`: 5 packages)

| Package | `package.json` | `bun.lock` / Installed | Latest Stable (npm) | Phân loại | Ghi chú rủi ro / tương thích |
|---|---|---|---|---|---|
| `react` | `^19.0.0` | `19.3.1` | `19.3.1` | **Current / Up-to-date** | 0 lỗ hổng (`bun audit`). |
| `react-dom` | `^19.0.0` | `19.3.1` | `19.3.1` | **Current / Up-to-date** | Khớp phiên bản với `react@19.3.1`. |
| `dexie` | `^4.0.11` | `4.4.7` | `4.4.7` | **Current / Up-to-date** | Ổn định với schema `GplxDatabase_v1` v3. |
| `lucide-react` | `^1.16.0` | `1.94.0` | `1.94.0` | **Current / Up-to-date** | Không có deprecation hay advisory. |
| `canvas-confetti` | `^1.9.4` | `1.9.4` | `1.9.4` | **Current / Up-to-date** | Lazy-loaded trong `ExamResultView.tsx`. |

> **Kết luận runtime**: 5/5 runtime dependencies đều **Up-to-date**, **0 vulnerabilities**, không có package deprecated.

---

## 3. Development Dependencies (`devDependencies`: 18 packages)

| Package | `package.json` | `bun.lock` / Installed | Latest Stable (npm) | Phân loại | Ghi chú rủi ro / tương thích |
|---|---|---|---|---|---|
| `@tailwindcss/vite` | `^4.0.0` | `4.3.5` | `4.3.5` | **Current / Up-to-date** | Đồng bộ với `tailwindcss@4.3.5`. |
| `tailwindcss` | `^4.0.0` | `4.3.5` | `4.3.5` | **Current / Up-to-date** | Ổn định trên Vite 6. |
| `@types/canvas-confetti` | `^1.9.0` | `1.9.0` | `1.9.0` | **Current / Up-to-date** | Không có cập nhật mới. |
| `@types/react` | `^19.0.8` | `19.3.4` | `19.3.4` | **Current / Up-to-date** | Khớp React 19.3.x. |
| `@types/react-dom` | `^19.0.3` | `19.3.0` | `19.3.0` | **Current / Up-to-date** | Khớp React DOM 19.3.x. |
| `eslint-plugin-react-refresh` | `0.5.8` | `0.5.8` | `0.5.8` | **Current / Up-to-date** | Peer `eslint ^9 \|\| ^10`. |
| `fake-indexeddb` | `^6.2.9` | `6.2.9` | `6.2.9` | **Current / Up-to-date** | Dùng cho IndexedDB integration tests. |
| `globals` | `17.15.0` | `17.15.0` | `17.15.0` | **Current / Up-to-date** | Dùng cho `eslint.config.js`. |
| `typescript-eslint` | `8.76.0` | `8.76.0` | `8.76.0` | **Current / Up-to-date** | Transitive `minimatch` có moderate advisory (chỉ dev-time). Peer `typescript <6.1.0`. |
| `vite` | `^6.1.0` | `6.4.6` | `8.4.4` | **Major update available** / **Compatibility risk** | Nhảy 2 major (`6 → 8`); cần nâng đồng bộ `@vitejs/plugin-react` và `vitest`. Giữ `6.4.6` trong AUD-01. |
| `@vitejs/plugin-react` | `^4.3.4` | `4.7.0` | `6.3.1` | **Major update available** / **Compatibility risk** | `4.7.0` hỗ trợ `vite ^4..^7`; bản `6.x` gắn với Vite major mới. |
| `typescript` | `~5.7.2` | `5.7.3` | `7.1.2` | **Major update available** / **Compatibility risk** | `typescript-eslint@8.76.0` khai báo peer `typescript >=4.8.4 <6.1.0`; nâng major TS có nguy cơ xung đột linter/compiler. |
| `vitest` | `3.2.7` | `3.2.7` | `5.1.2` | **Major update available** / **Security concern (dev-only)** | `bun audit` báo 2 critical ở transitive `tinypool@1.1.1` (`GHSA-5gmw-xhrv-c9v3`, `GHSA-85c8-ppgw-ccpr`) + moderate ở `vitest`/`@vitest/mocker` (`GHSA-82fw-gwwq-j7x9`, `GHSA-qxg6-89mg-rqv8`). Chỉ chạy dev/CI, không bundle vào production. |
| `@vitest/coverage-v8` | `3.2.7` | `3.2.7` | `5.1.2` | **Major update available** / **Security concern (dev-only)** | Phải nâng cùng `vitest`; kéo theo transitive `glob@10.5.0` & `minimatch` (moderate advisories, dev-only). |
| `eslint` | `9.39.5` | `9.39.5` | `10.17.0` | **Major update available** / **Compatibility risk** | `eslint-plugin-react-hooks@5.2.0` peer chỉ tới `eslint ^9.0.0`; kéo theo transitive `minimatch` (moderate, dev-only). |
| `@eslint/js` | `9.39.5` | `9.39.5` | `10.0.1` | **Major update available** | Phải đi đồng bộ major với `eslint`. |
| `eslint-plugin-react-hooks` | `5.2.0` | `5.2.0` | `7.1.1` | **Major update available** / **Compatibility risk** | Bản `7.x` thêm các rule React Compiler mới có thể làm thay đổi baseline lint. |
| `@types/node` | `^22.13.0` | `22.20.8` | `26.6.12` | **Major update available** | Hiện đang khớp đúng `Node 22` LTS (`v22.24.0`); không nên nâng lên `@types/node@26` khi runtime vẫn là Node 22. |

---

## 4. Tóm tắt `bun audit` (READ-ONLY)

- **Tổng cộng**: `9 vulnerabilities` (`2 critical`, `7 moderate`) — **100% thuộc devDependencies** (không có package nào được đóng gói vào production bundle `dist/`):
  - `tinypool@1.1.1` (qua `vitest@3.2.7`): **2 critical** (`GHSA-5gmw-xhrv-c9v3`, `GHSA-85c8-ppgw-ccpr`).
  - `vitest@3.2.7` & `@vitest/mocker@3.2.7`: **3 moderate** (`GHSA-82fw-gwwq-j7x9`, `GHSA-qxg6-89mg-rqv8`).
  - `glob@10.5.0` (qua `@vitest/coverage-v8`): **2 moderate** (`GHSA-3g3m-2fjr-6pw4`, `GHSA-c6wh-w8c3-cv3g`).
  - `minimatch` (`3.1.5`, `9.0.9`, `10.2.6`, `11.0.20` qua `eslint`, `typescript-eslint`, `glob`): **2 moderate** (`GHSA-g3hv-75wg-m249`, `GHSA-c859-jr93-m5j4`).
- **Deprecated packages**: `0`.
- **Hành động trong AUD-01**: **Không thay đổi** `package.json` hay `bun.lock`. Đề xuất mở PR nâng cấp toolchain (`vite` + `vitest` + `eslint` + `typescript`) thành một đợt riêng sau khi hoàn tất các bản vá P0 (`AUD-01`, `AUD-02`, `AUD-03`).
