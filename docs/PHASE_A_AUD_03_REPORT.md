# PHASE A / AUD-03 REPORT — Fixed Exam Coverage Audit & Truthful Product Claims

- **Repository**: `rinaheart/tdytools-gplx`
- **Branch**: `main`
- **Scope**: `AUD-03` — Kiểm định tái lập được độ phủ ngân hàng câu hỏi và tính hợp lệ ma trận của 18 đề mẫu cố định (`B-TRAIN-001`..`B-TRAIN-018`), sửa toàn bộ tuyên bố sai lệch về độ phủ 600 câu trong giao diện người dùng, và lập bảng đánh giá các phương án thuật toán để chủ sản phẩm quyết định (không tự ý đổi thuật toán sinh đề hay dữ liệu câu hỏi).
- **Kết luận cuối cùng**: **PASS**

---

## 1. Nguồn sự thật & Baseline trước khi sửa

### 1.1. Nguồn sự thật (Authoritative Sources of Truth)
- **Ngân hàng câu hỏi**: `data/questions.json` (`600` câu hỏi chính thức, `60` câu điểm liệt `CRITICAL_60_2025`, `318` ảnh minh họa) — khớp `data/questions.csv` và `data/chapters.json`.
- **Cấu hình ma trận & đề mẫu**: `data/manifest.json` (`examProfiles[0]` = `B_2025_TRANSITION`, `fixedTrainingExams: { totalExams: 18, seedBase: 10001 }`).
- **Thuật toán sinh 18 đề mẫu**: `src/services/examEngine.ts` — hàm `generateFixedTrainingExam(examNumber, profile, allQuestions)` gọi `generateExam(profile, allQuestions, 10000 + examNumber)` dùng PRNG `mulberry32`.
- **Tuyên bố sai lệch phát hiện trước khi sửa**:
  - `src/components/ExamRoomView.tsx:87` (mobile hub): *"18 bộ đề cố định sinh theo thuật toán có hạt giống, **phủ trọn vẹn toàn bộ ngân hàng 600 câu** sát hạch Hạng B."*
  - `src/components/FixedExamsView.tsx:63` (header banner): *"…bằng thuật toán số ngẫu nhiên có hạt giống, **đảm bảo độ bao phủ ngân hàng đề thi**."*
  - `src/components/Dashboard.tsx:433`: *"18 đề thi cố định sinh từ Blueprint chuẩn với thuật toán seeded RNG."* (không sai trực tiếp nhưng để lộ jargon kỹ thuật và không làm rõ giới hạn độ phủ).
  - Các vị trí khác đã kiểm tra và **không** tuyên bố phủ 100%: `Sidebar.tsx:59`, `data/manifest.json:160`, `README.md:8`, `ExamRoomView.tsx:161` (đề ngẫu nhiên thực sự rút từ toàn bộ 600 câu).

### 1.2. Baseline kiểm chứng trước khi sửa
- `python3 scripts/validate_dataset.py`: **10/10 invariants PASS** (600 câu, 60 điểm liệt, 318 ảnh).
- `python3 tests/test_golden_fixtures.py`: **6/6 golden fixtures PASS**.
- `bun run test:run`: **11/11 test files, 124/124 tests PASS** (`src/services/` 100% Stmts/Funcs/Lines, 96.68% Branches).

---

## 2. Báo cáo kiểm định độ phủ đầy đủ (Reproducible Coverage Audit)

Mọi số liệu dưới đây được tính trực tiếp bằng tập hợp thực tế từ `data/questions.json`, `data/manifest.json`, và `generateFixedTrainingExam(1..18)` (tái lập 100% qua `src/utils/fixedExamCoverage.ts` và `src/utils/__tests__/fixedExamCoverage.test.ts`).

### 2.1. Tổng quan chỉ số

| Chỉ số | Giá trị thực tế | Ghi chú / Kiểm tra chéo |
|---|---|---|
| Số lượng đề mẫu cố định | **18 đề** (`B-TRAIN-001`..`B-TRAIN-018`) | Seeds `10001`..`10018` |
| Số câu trên mỗi đề | **30 câu** | Đúng `B_2025_TRANSITION` |
| Tổng số lượt câu hỏi (occurrences) | **540 lượt** | `18 × 30 = 540` (nhỏ hơn 600 câu!) |
| Số câu hỏi duy nhất được phủ | **341 / 600 câu (`56.83%`)** | Trùng khớp phép đo sơ bộ audit cũ |
| Số câu hỏi bị bỏ sót (chưa xuất hiện) | **259 / 600 câu (`43.17%`)** | `341 + 259 = 600` |
| Số lượt câu trùng lặp giữa các đề | **199 lượt** | `540 - 341 = 199` |
| Số câu điểm liệt được phủ | **14 / 60 câu (`23.33%`)** | Tối đa lý thuyết của 18 đề chỉ là `18/60` (`30%`) |
| Số câu điểm liệt bị bỏ sót | **46 / 60 câu (`76.67%`)** | `14 + 46 = 60` |
| ID không tồn tại trong kho 600 câu | **0** | 100% ánh xạ hợp lệ vào `data/questions.json` |
| Đề bị trùng ID ngay bên trong 1 đề | **0 / 18 đề** | 100% có đúng 30 ID duy nhất/đề |
| Hợp lệ ma trận từng đề (`B_2025_TRANSITION`) | **18 / 18 đề PASS** | Đúng `1 critical + 8 rules + 1 culture + 1 drivingTechnique + 1 structureRepair + 9 signs + 9 scenario` |
| Độ trùng lặp giữa 153 cặp đề (`C(18, 2)`) | Min `0`, Max `6`, Trung bình **`1.76` câu/cặp** | Cho thấy hệ quả của chọn ngẫu nhiên độc lập theo seed |

### 2.2. Phân bố tần suất xuất hiện (Frequency Distribution)

**Toàn bộ 600 câu hỏi:**

| Số lần xuất hiện trong 18 đề | Số câu hỏi | Tỷ lệ | Đóng góp số lượt |
|---|---|---|---|
| `0` lần (bỏ sót) | **259** | 43.17% | 0 |
| `1` lần | **199** | 33.17% | 199 |
| `2` lần | **98** | 16.33% | 196 |
| `3` lần | **32** | 5.33% | 96 |
| `4` lần | **11** | 1.83% | 44 |
| `5` lần | **1** | 0.17% | 5 |
| **Tổng cộng** | **600** | **100%** | **540** |

**60 câu điểm liệt (`CRITICAL_60_2025`):**

| Số lần xuất hiện trong 18 đề | Số câu điểm liệt | Đóng góp số lượt | Danh sách ID |
|---|---|---|---|
| `0` lần (bỏ sót) | **46** | 0 | Xem mục 2.6 |
| `1` lần | **11** | 11 | `q-28, q-64, q-70, q-71, q-73, q-85, q-86, q-163, q-198, q-252, q-255` |
| `2` lần | **2** | 4 | `q-27` (đề 2, 11), `q-87` (đề 8, 18) |
| `3` lần | **1** | 3 | `q-58` (đề 4, 10, 12) |
| **Tổng cộng** | **60** | **18** | **14 câu điểm liệt duy nhất được phủ** |

### 2.3. Các câu xuất hiện nhiều bất thường (`>= 4` lần, tổng 12 câu)

| ID | Số câu | Nhóm (`category`) | Điểm liệt | Số lần xuất hiện |
|---|---|---|---|---|
| `q-116` | 116 | `rules` | Không | **5** |
| `q-59` | 59 | `rules` | Không | **4** |
| `q-99` | 99 | `rules` | Không | **4** |
| `q-123` | 123 | `rules` | Không | **4** |
| `q-191` | 191 | `culture` | Không | **4** |
| `q-304` | 304 | `signs` | Không | **4** |
| `q-487` | 487 | `scenario` | Không | **4** |
| `q-497` | 497 | `scenario` | Không | **4** |
| `q-507` | 507 | `scenario` | Không | **4** |
| `q-523` | 523 | `scenario` | Không | **4** |
| `q-562` | 562 | `scenario` | Không | **4** |
| `q-570` | 570 | `scenario` | Không | **4** |

### 2.4. Phân tích độ phủ theo Nhóm (`category`) & Chương (`chapter`)

| Chương / Nhóm | Tổng câu | Đã phủ | Bỏ sót | Tỷ lệ phủ | Thường (phủ/tổng) | Điểm liệt (phủ/tổng) |
|---|---|---|---|---|---|---|
| Chương 1 (`rules`, 1–180) | 180 | 106 | 74 | 58.89% | 95 / 133 | 11 / 47 |
| Chương 2 (`culture`, 181–205) | 25 | 13 | 12 | 52.00% | 12 / 23 | 1 / 2 |
| Chương 3 (`drivingTechnique`, 206–263) | 58 | 17 | 41 | 29.31% | 15 / 47 | 2 / 11 |
| Chương 4 (`structureRepair`, 264–300) | 37 | 14 | 23 | 37.84% | 14 / 37 | 0 / 0 |
| Chương 5 (`signs`, 301–485) | 185 | 104 | 81 | 56.22% | 104 / 185 | 0 / 0 |
| Chương 6 (`scenario`, 486–600) | 115 | 87 | 28 | 75.65% | 87 / 115 | 0 / 0 |

### 2.5. Kiểm định từng đề mẫu (`B-TRAIN-001` .. `B-TRAIN-018`)

| Đề | Seed | Số câu / Duy nhất | Câu điểm liệt (nhóm) | Phân bổ câu thường (`rules/cul/tech/rep/signs/scen`) | Ma trận hợp lệ |
|---|---|---|---|---|---|
| `B-TRAIN-001` | 10001 | 30 / 30 | `q-252` (`drivingTechnique`) | 8 / 1 / 1 / 1 / 9 / 9 | **PASS** |
| `B-TRAIN-002` | 10002 | 30 / 30 | `q-27` (`rules`) | 8 / 1 / 1 / 1 / 9 / 9 | **PASS** |
| `B-TRAIN-003` | 10003 | 30 / 30 | `q-255` (`drivingTechnique`) | 8 / 1 / 1 / 1 / 9 / 9 | **PASS** |
| `B-TRAIN-004` | 10004 | 30 / 30 | `q-58` (`rules`) | 8 / 1 / 1 / 1 / 9 / 9 | **PASS** |
| `B-TRAIN-005` | 10005 | 30 / 30 | `q-73` (`rules`) | 8 / 1 / 1 / 1 / 9 / 9 | **PASS** |
| `B-TRAIN-006` | 10006 | 30 / 30 | `q-28` (`rules`) | 8 / 1 / 1 / 1 / 9 / 9 | **PASS** |
| `B-TRAIN-007` | 10007 | 30 / 30 | `q-86` (`rules`) | 8 / 1 / 1 / 1 / 9 / 9 | **PASS** |
| `B-TRAIN-008` | 10008 | 30 / 30 | `q-87` (`rules`) | 8 / 1 / 1 / 1 / 9 / 9 | **PASS** |
| `B-TRAIN-009` | 10009 | 30 / 30 | `q-64` (`rules`) | 8 / 1 / 1 / 1 / 9 / 9 | **PASS** |
| `B-TRAIN-010` | 10010 | 30 / 30 | `q-58` (`rules`) | 8 / 1 / 1 / 1 / 9 / 9 | **PASS** |
| `B-TRAIN-011` | 10011 | 30 / 30 | `q-27` (`rules`) | 8 / 1 / 1 / 1 / 9 / 9 | **PASS** |
| `B-TRAIN-012` | 10012 | 30 / 30 | `q-58` (`rules`) | 8 / 1 / 1 / 1 / 9 / 9 | **PASS** |
| `B-TRAIN-013` | 10013 | 30 / 30 | `q-70` (`rules`) | 8 / 1 / 1 / 1 / 9 / 9 | **PASS** |
| `B-TRAIN-014` | 10014 | 30 / 30 | `q-71` (`rules`) | 8 / 1 / 1 / 1 / 9 / 9 | **PASS** |
| `B-TRAIN-015` | 10015 | 30 / 30 | `q-85` (`rules`) | 8 / 1 / 1 / 1 / 9 / 9 | **PASS** |
| `B-TRAIN-016` | 10016 | 30 / 30 | `q-198` (`culture`) | 8 / 1 / 1 / 1 / 9 / 9 | **PASS** |
| `B-TRAIN-017` | 10017 | 30 / 30 | `q-163` (`rules`) | 8 / 1 / 1 / 1 / 9 / 9 | **PASS** |
| `B-TRAIN-018` | 10018 | 30 / 30 | `q-87` (`rules`) | 8 / 1 / 1 / 1 / 9 / 9 | **PASS** |

### 2.6. Danh sách ID bị bỏ sót

- **46 câu điểm liệt chưa xuất hiện trong 18 đề**:
  `q-19, q-20, q-21, q-22, q-23, q-24, q-25, q-26, q-30, q-32, q-34, q-35, q-47, q-48, q-52, q-53, q-55, q-63, q-65, q-66, q-67, q-68, q-72, q-74, q-88, q-89, q-90, q-91, q-92, q-93, q-97, q-98, q-102, q-117, q-165, q-167, q-197, q-206, q-215, q-226, q-234, q-245, q-246, q-253, q-254, q-260`
- **259 câu hỏi chưa xuất hiện (theo `questionNumber`)**:
  `1, 2, 6, 10, 13, 15, 19, 20, 21, 22, 23, 24, 25, 26, 30, 31, 32, 33, 34, 35, 36, 38, 42, 43, 47, 48, 49, 51, 52, 53, 55, 56, 60, 62, 63, 65, 66, 67, 68, 72, 74, 78, 83, 88, 89, 90, 91, 92, 93, 96, 97, 98, 102, 111, 117, 118, 120, 121, 122, 125, 126, 129, 134, 135, 136, 140, 148, 149, 159, 160, 165, 166, 167, 168, 181, 182, 183, 184, 186, 193, 194, 195, 197, 199, 203, 204, 206, 207, 208, 209, 210, 211, 213, 214, 215, 217, 218, 219, 220, 224, 225, 226, 227, 228, 229, 231, 233, 234, 235, 239, 240, 241, 242, 244, 245, 246, 247, 248, 250, 253, 254, 257, 258, 259, 260, 262, 263, 264, 265, 267, 268, 271, 272, 273, 274, 275, 276, 278, 281, 282, 283, 284, 291, 292, 294, 295, 296, 297, 298, 300, 302, 303, 305, 312, 314, 315, 316, 319, 320, 321, 325, 326, 327, 336, 339, 341, 346, 347, 352, 355, 358, 360, 361, 364, 369, 371, 372, 374, 377, 378, 379, 380, 385, 386, 387, 389, 390, 391, 398, 399, 404, 406, 410, 411, 414, 418, 419, 424, 425, 426, 427, 429, 430, 437, 439, 440, 442, 443, 444, 445, 446, 450, 451, 453, 454, 455, 457, 459, 462, 464, 468, 470, 471, 472, 473, 474, 475, 476, 479, 481, 484, 486, 508, 509, 513, 515, 519, 520, 522, 524, 530, 533, 539, 543, 545, 548, 551, 554, 555, 559, 565, 566, 577, 580, 590, 595, 597, 598, 599`

---

## 3. Phân biệt Độ phủ Ngân hàng câu hỏi vs Tính hợp lệ từng đề thi

- **Tính hợp lệ từng đề thi (Exam Validity)**: **18/18 đề ĐẠT TUYỆT ĐỐI** theo ma trận `B_2025_TRANSITION` (đủ 30 câu, 0 trùng nội bộ, đúng 1 câu điểm liệt `CRITICAL_60_2025`, đúng tỷ lệ `8/1/1/1/9/9`). Không có lỗi sinh đề sai quy chế.
- **Độ phủ toàn bộ ngân hàng câu hỏi (Question-Bank Coverage)**: **Chỉ đạt `341/600` (`56.83%`) và `14/60` (`23.33%`) câu điểm liệt**. Quan trọng hơn, do ràng buộc toán học của ma trận 30 câu (`18 × 30 = 540` lượt, chỉ `18` suất điểm liệt/18 đề), **kể cả một thuật toán phân hoạch không trùng lặp hoàn hảo cũng không thể phủ 100% 600 câu hay 60 câu điểm liệt chỉ trong 18 đề thi.** Để phủ 60/60 câu điểm liệt theo chuẩn 1 câu điểm liệt/đề cần tối thiểu **60 đề**; để phủ riêng 47 câu thường nhóm `drivingTechnique` (1 câu/đề) cần tối thiểu **47 đề**.

---

## 4. Các phương án chiến lược thuật toán & Trade-offs (Chờ quyết định sản phẩm)

Mặc định của batch `AUD-03` là **giữ nguyên thuật toán, dữ liệu, và sửa copy trung thực** (không tự ý redesign). Dưới đây là 4 phương án để chủ sản phẩm cân nhắc ở các giai đoạn sau:

| Phương án | Khả thi | Giá trị học tập | Tương thích dữ liệu cũ | Rủi ro hồi quy | Khuyến nghị |
|---|---|---|---|---|---|
| **A. Giữ 18 đề cố định & hiển thị đúng độ phủ thực tế** *(đã áp dụng trong AUD-03)* | Rất cao | Tốt nếu kết hợp mục Ôn tập 600 câu & 60 điểm liệt | 100% giữ nguyên seed `10001..10018` và lịch sử `examHistory` | Rất thấp | **Tốt nhất cho MVP hiện tại** |
| **B. Thiết kế lại 18 đề phân tầng không trùng (stratified deck)** | Trung bình | Tăng tối đa từ `341 → 540` câu (`90%`) và `14 → 18` điểm liệt (`30%`), vẫn **không thể** đạt 100% | Cần versioning (`fixedExamSetVersion`) để không làm lệch ý nghĩa điểm cũ | Cao | Chỉ cân nhắc trước release v2 nếu có migration phiên bản rõ ràng |
| **C. Thêm bộ đề/bài luyện phủ nốt phần còn thiếu (`259` câu / `46` điểm liệt)** | Cao | Rất cao — bù đúng phần thiếu mà vẫn giữ nguyên 18 đề mẫu | 100% giữ nguyên 18 đề cũ | Thấp | **Khuyến nghị số 1 sau MVP** |
| **D. Tách rõ vai trò "18 Đề mẫu chuẩn" và "Quét đủ 600 câu / 60 điểm liệt"** | Rất cao | Minh bạch lộ trình học, tránh hiểu lầm | 100% | Rất thấp | Nên áp dụng đồng bộ với phương án A (và C sau này) |

---

## 5. Các thay đổi đã thực hiện

### File mới (2 file)
- `src/utils/fixedExamCoverage.ts`: Hàm thuần `analyzeFixedExamCoverage()` tính xác định toàn bộ chỉ số độ phủ, danh sách ID thiếu, tần suất, độ trùng cặp đề, và kiểm tra hợp lệ ma trận của từng đề từ dữ liệu nguồn hiện hành.
- `src/utils/__tests__/fixedExamCoverage.test.ts`: 5 unit/contract tests kiểm tra tính xác định, tồn tại ID, không trùng nội bộ, hợp lệ ma trận 18/18, độ phủ câu thường & điểm liệt, phân bố tần suất, và chặn copy giao diện tuyên bố sai độ phủ.

### File cập nhật (4 file ứng dụng/đặc tả + 2 file tài liệu audit)
- `src/components/ExamRoomView.tsx`: Tính động `fixedCoverage` từ `useApp()` và thay tuyên bố *"phủ trọn vẹn toàn bộ ngân hàng 600 câu"* bằng *"18 bộ đề mẫu cố định chuẩn 30 câu (không phủ hết 600 câu). Bao gồm 341/600 câu hỏi và 14/60 câu điểm liệt."*
- `src/components/FixedExamsView.tsx`: Đổi tiêu đề thành *"18 Đề Mẫu Sát Hạch Cố Định"*, làm rõ hoàn thành cả 18 đề chỉ luyện **`341/600` câu (`56.83%`)** và **`14/60` câu điểm liệt (`23.33%`)**, khuyên kết hợp mục Ôn tập, và thêm thẻ gọn `Phủ thực tế: 341/600 câu`.
- `src/components/Dashboard.tsx`: Cập nhật mô tả thẻ *"18 Đề Mẫu Chuẩn Hạng B"* bỏ jargon `seeded RNG`/`Blueprint` và ghi rõ không bao phủ hết 600 câu.
- `SPEC.md`: Bổ sung ghi chú độ phủ thực tế `341/600` và `14/60` cạnh mô tả 18 đề mẫu cố định.
- `docs/REMEDIATION_ROADMAP.md` & `docs/FULL_CODEBASE_AUDIT.md`: Đồng bộ trạng thái `AUD-01`, `AUD-02`, `AUD-03` hoàn thành và đóng Phase A (giữ nguyên toàn bộ nội dung lịch sử trước đó).

*Không thay đổi: `data/*`, `src/services/*`, scoring/pass-fail, critical rules, IndexedDB schema, `package.json`, `bun.lock`, `vitest.config.ts`, `eslint.config.js`, `.github/workflows/ci.yml`.*

---

## 6. Kết quả kiểm thử (7 Quality Gates & Browser QA)

### 6.1. So sánh 7 Quality Gates (Baseline trước sửa vs Sau sửa)

| Gate | Baseline trước AUD-03 | Sau AUD-03 | Trạng thái |
|---|---|---|---|
| `bun install --frozen-lockfile` | `no changes` | `no changes` (277 installs / 346 packages) | **PASS** |
| `bunx tsc -b` | `0 errors` | `0 errors` | **PASS** |
| `bun run lint` | `0 errors, 8 warnings` | `0 errors, 8 warnings` (giữ nguyên baseline) | **PASS** |
| `bun run test:coverage` | `11 files, 124/124 tests` | **`12 files, 129/129 tests`** (`src/services/`: 100% Stmts/Funcs/Lines, 96.68% Branches `292/302`) | **PASS** |
| `bun run build` | `5.86s` | `5.78s` (2284 modules) | **PASS** |
| `python3 scripts/validate_dataset.py` | `10/10 invariants` | `10/10 invariants` | **PASS** |
| `python3 tests/test_golden_fixtures.py` | `6/6 golden fixtures` | `6/6 golden fixtures` | **PASS** |

### 6.2. Production Browser QA (Headless Chromium trên `dist/`)
- **Desktop (`1440×900`)**: `Dashboard` hiển thị đúng `"không bao phủ hết 600 câu"`; `FixedExamsView` hiển thị đúng tiêu đề, `341/600` (`56.83%`), `14/60` (`23.33%`), pill `Phủ thực tế: 341/600 câu`, không còn bất kỳ tuyên bố phủ 100% nào.
- **Mobile (`390×844`)**: `ExamRoomView` Selector Hub hiển thị đúng `341/600` và `14/60`, `mobileHasHorizontalOverflow: false`, `pageErrors: []`.

---

## 7. Hạn chế còn lại
- Vì giữ nguyên thuật toán sinh 18 đề mẫu theo seed `10001..10018`, **259 câu hỏi** (gồm **46 câu điểm liệt**) vẫn không xuất hiện trong 18 đề mẫu; người học cần dùng mục Ôn tập / 60 câu điểm liệt / đề ngẫu nhiên để bao phủ đủ ngân hàng câu hỏi.
- Các bước `AUD-04` → `AUD-17` (Phase B → F), kiểm chứng GitHub Actions runner thật và deploy Vercel Edge thật chưa thuộc phạm vi `AUD-03`.

---

## Kết luận

- **Trạng thái nghiệm thu AUD-03**: **PASS**
- **Phase A (P0 `AUD-01`, `AUD-02`, `AUD-03` + Test/Lint/CI foundation)**: **HOÀN TẤT** ở phạm vi mã nguồn và toàn bộ kiểm thử cục bộ. Mốc **MVP tối thiểu** đã mở khóa; khuyến nghị hoàn tất thêm **Phase B (`AUD-04` → `AUD-08`)** để đảm bảo an toàn dữ liệu và logic ôn thi trước khi phát hành rộng rãi.
