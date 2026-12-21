# PHASE B / AUD-08 REPORT — Strict Backup Validation, Atomic Import/Export & File Size Guard

> **Repository**: `rinaheart/tdytools-gplx`  
> **Branch**: `main` *(workspace container không có metadata `.git`)*  
> **Ngày hoàn tất**: `2026-12-21`  
> **Kết luận**: **PASS**

---

## 1. Root Cause & Discovery

Trước khi sửa, chức năng Backup / Restore nằm rải rác trong `src/context/AppContext.tsx` và `src/components/SettingsView.tsx` với 4 rủi ro bảo mật & toàn vẹn dữ liệu:

1. **Không chặn kích thước file trước khi đọc vào RAM (`SettingsView.tsx:27-42`)**:
   - `handleFileChange` gọi thẳng `reader.readAsText(file)` mà không kiểm tra `file.size === 0` hay `file.size > 5 MiB`, không có `reader.onerror`/`reader.onabort`, không abort `FileReader` khi unmount, và không khóa nút khi đang import.
   - `AppContext.tsx:548` dùng `jsonString.length > 5 * 1024 * 1024` (đếm số ký tự UTF-16 thay vì byte UTF-8 thực tế).
2. **Ép kiểu không an toàn & bỏ qua bản ghi bẩn âm thầm (`AppContext.tsx:584-627`)**:
   - Dùng trực tiếp `item as UserProgressItem`, `exam as ExamRecord`, `att as AttemptRecord`, `cs as CramSession` sau khi kiểm tra rất sơ sài (`id` và `score`), không kiểm tra enum, số nguyên không âm, mốc thời gian, tồn tại `questionId`/`selectedOptionId` trong ngân hàng 600 câu, trùng ID, hay invariant ngân sách Cram-120 (`exam1: 1200`, `exam2: 1200`, `total: 7200`).
   - Vòng lặp `continue` âm thầm bỏ qua bản ghi lỗi rồi vẫn xóa sạch DB và nạp một phần dữ liệu.
   - Mutate trực tiếp object phân tích từ JSON (`progItem.isBookmarked = true`) thay vì dựng object sạch theo whitelist.
3. **Không chặn Prototype Pollution**:
   - Không kiểm tra các khóa nguy hiểm (`__proto__`, `constructor`, `prototype`) trong cây JSON đầu vào.
4. **Snapshot export chưa nằm trong readonly transaction**:
   - `exportBackup` chạy 4 truy vấn `Promise.all` rời rạc thay vì 1 Dexie `'r'` readonly transaction nhất quán.

---

## 2. Thiết kế & Giải pháp Kỹ thuật

### 2.1. Dịch vụ Backup độc lập (`src/services/backupService.ts`)
- **`MAX_BACKUP_FILE_BYTES = 5 * 1024 * 1024` (5 MiB)** & **`validateBackupFile(file)`**: chặn file 0 byte, `NaN`, hoặc `> 5 MiB` trước khi gọi `FileReader.readAsText`.
- **`validateAndSanitizeBackup(jsonString, questions)`**:
  - Kiểm tra dung lượng theo **byte UTF-8** qua `new TextEncoder().encode(jsonString).byteLength`.
  - Duyệt đệ quy toàn cây JSON từ chối mọi khóa `__proto__`, `constructor`, `prototype` ở bất kỳ cấp nào.
  - Hỗ trợ nghiêm ngặt `schemaVersion: 1 | 2` (tương thích ngược v1 không có `attempts`, `cramSessions`, `mode`, `examType`, `unansweredCount`, `lastUnansweredAt`, `settings`, `bookmarks`).
  - Kiểm định toàn diện và dựng object sạch hoàn toàn theo whitelist (không mutate input, loại bỏ toàn bộ field thừa):
    - `progress`: khớp `key === questionId`, `questionId` tồn tại trong 600 câu, counters nguyên không âm, `status` thuộc enum, `isBookmarked` boolean, timestamps hợp lệ, bảo toàn `unansweredCount?` & `lastUnansweredAt?` của AUD-04; hợp nhất `bookmarks` hợp lệ (tạo bản ghi mặc định sạch nếu bookmark chưa có trong `progress`).
    - `examHistory`: không trùng `id`, `profileSnapshot` & `blueprint` hợp lệ, `questionIds` tồn tại trong 600 câu và không trùng lặp, `answers[*].selectedOptionId` thuộc đúng danh sách `options` của câu tương ứng, counters/timestamps/boolean hợp lệ.
    - `attempts`: không trùng `id`, `questionId` và `selectedOptionId` tồn tại tương ứng, `mode` thuộc enum, `timestamp` hợp lệ.
    - `cramSessions`: không trùng `id`, `mode === 'cram-120'`, `status`/`currentStage` hợp lệ, budget invariants chính xác (`exam1 === 1200`, `exam2 === 1200`, `total === 7200`), toàn bộ mảng `questionId`, `baseline`, `activeCramExam` (kèm optionId hợp lệ) và `readiness` hợp lệ.
  - **All-or-nothing**: bất kỳ bản ghi/trường lỗi nào đều làm từ chối toàn bộ file kèm thông báo tiếng Việt rõ ràng, không chạm DB.
- **`exportBackupData(darkMode)`**: chụp snapshot nhất quán trong 1 Dexie `'r'` readonly transaction (`progress`, `examHistory`, `attempts`, `cramSessions`), giữ nguyên metadata AUD-04, **không** export `activeSession`.
- **`importBackupData(jsonString, questions)`**: chỉ mở transaction `'rw'` nguyên tử (`progress`, `examHistory`, `attempts`, `cramSessions`, `activeSession`) sau khi validation đạt 100%; nếu ghi lỗi (vd `QuotaExceededError`), Dexie tự rollback toàn bộ 5 bảng, giữ nguyên 100% dữ liệu trước đó.

### 2.2. Tích hợp `AppContext.tsx` & `SettingsView.tsx`
- `AppContext.tsx`: ủy quyền hoàn toàn `exportBackup` & `importBackup` cho `backupService.ts`; chỉ cập nhật `darkMode`, `reloadGlobalStateFromDb()`, `activeSession` và `cramSession` khi transaction nhập thành công.
- `SettingsView.tsx`:
  - Gọi `validateBackupFile(file)` trước khi tạo `FileReader` (chặn đọc file 0 byte hoặc >5 MiB vào RAM).
  - Bắt đầy đủ `onload`, `onerror`, `onabort`, lỗi đồng bộ; abort `FileReader` khi unmount; khóa các nút khi `isImporting`; reset `fileInputRef.current.value = ''` để cho phép chọn lại cùng file.
  - Hiển thị phản hồi truy cập tốt với `role="status"` (thành công) / `role="alert" aria-live="assertive"` (lỗi).

---

## 3. Danh sách File Thay đổi

- `src/services/backupService.ts` *(mới)*: `MAX_BACKUP_FILE_BYTES`, `validateBackupFile`, `validateAndSanitizeBackup`, `exportBackupData`, `importBackupData`.
- `src/utils/storageError.ts`: thêm ngữ cảnh `backup-import` và `backup-export`.
- `src/context/AppContext.tsx`: ủy quyền `exportBackup` & `importBackup` sang `backupService.ts`.
- `src/components/SettingsView.tsx`: guard `file.size <= 5 MiB` trước khi đọc, xử lý `onerror`/`onabort`/unmount và trạng thái `isImporting`.
- `src/services/__tests__/backupService.test.ts` *(mới)*: 13 bộ test chuyên sâu bao phủ `validateBackupFile`, round-trip v2 (kèm metadata AUD-04 & kiểm chứng không export `activeSession`), tương thích ngược v1, giới hạn 5 MiB theo byte UTF-8, chặn prototype pollution (`__proto__`, `constructor`, `prototype`), fuzzing trường bẩn cho cả 4 bảng, chặn partial import giữ nguyên DB, và rollback nguyên tử khi `QuotaExceededError`.

Không thay đổi: `data/*`, Dexie schema v3, `package.json`, `bun.lock`, `.github/workflows/ci.yml`, các báo cáo Phase A và `PHASE_B_AUD_04..07_REPORT.md`.

---

## 4. Quality Gates (so với Baseline sau AUD-07)

| Gate | Baseline (sau AUD-07) | Kết quả sau AUD-08 | Trạng thái |
|---|---|---|---|
| `bun install --frozen-lockfile` | 277 installs / 346 packages (no changes) | 277 installs / 346 packages (no changes) | **PASS** |
| `bunx tsc -b` | 0 errors | 0 errors | **PASS** |
| `bun run lint` | 0 errors, 2 warnings | 0 errors, 2 warnings | **PASS** |
| `bun run test:coverage` | 14/14 files, 155/155 tests | **15/15 files, 168/168 tests** | **PASS** |
| Service coverage (`src/services/`) | 100% Stmts/Funcs/Lines, 97.09% Branches | **99.63% Stmts/Lines (2171/2179), 98.06% Branches (810/826), 100% Funcs (69/69)** (`backupService.ts`: **99.25% Stmts/Lines, 99.03% Branches, 100% Funcs**) | **PASS** |
| `bun run build` | PASS (`5.54s`, `vendor` `548.06 kB`) | PASS (`5.61s`, `vendor` `548.06 kB`) | **PASS** |
| `python3 scripts/validate_dataset.py` | 10/10 invariants PASS | 10/10 invariants PASS | **PASS** |
| `python3 tests/test_golden_fixtures.py` | 6/6 golden fixtures PASS | 6/6 golden fixtures PASS | **PASS** |

---

## 5. Rủi ro còn lại & Bước tiếp theo

- **Rủi ro còn lại**:
  - Xác minh trực tiếp nút Export/Import, từ chối JSON lỗi và file >5 MiB trước khi đọc trên giao diện `SettingsView` thật sẽ được thực hiện tại Phase 5 Browser QA.
- **Bước tiếp theo**: **Phase 5 — Tích hợp toàn Phase B, Browser QA (Desktop `1440×900`, Mobile `390×844`, Narrow Mobile `360×800`), Final Quality Gates & Báo cáo tổng kết `docs/PHASE_B_FINAL_REPORT.md`.**
