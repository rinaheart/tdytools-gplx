# SECURITY, PRIVACY & RELIABILITY AUDIT — TdyTools GPLX

> **Phạm vi**: Đánh giá bảo mật phía client, HTTP security headers, kiểm định dữ liệu nhập (Backup/Restore JSON), vòng đời Service Worker/PWA, độ tin cậy IndexedDB/Dexie, quyền riêng tư người dùng và bảo mật chuỗi cung ứng dependencies.  
> **Bối cảnh kiến trúc**: Ứng dụng là SPA thuần client-side (không có backend API, không lưu mật khẩu/tài khoản, không thu thập dữ liệu cá nhân). Mối đe dọa chính nằm ở: tiêm mã/tải tài nguyên không mong muốn (CSP yếu), làm hỏng trạng thái lưu trữ cục bộ qua file backup giả mạo, DoS bộ nhớ phía trình duyệt, rò rỉ siêu dữ liệu ra bên thứ 3 và lỗi vòng đời cache PWA.

---

## 1. Security Findings Summary

| Mức độ | Số lượng | Mã Finding |
|---|---:|---|
| **Critical** | 0 | — *(Không có lỗ hổng RCE/Auth bypass vì app thuần offline-first không có backend)* |
| **High** | 2 | `SEC-01`, `SEC-02` |
| **Medium** | 4 | `SEC-03`, `SEC-04`, `SEC-05`, `SEC-06` |
| **Low** | 2 | `SEC-07`, `SEC-08` |
| **Informational** | 2 | `SEC-09`, `SEC-10` |

---

## 2. Chi tiết Các Phát hiện Bảo mật & Độ tin cậy

### `SEC-01` — [HIGH] Kiểm định cấu trúc nông khi Import Backup JSON (Nguy cơ Data Corruption & Prototype Pollution)
- **File / Line**: `src/context/AppContext.tsx:384-504` (`importBackup`) và `src/components/SettingsView.tsx:27-39` (`handleFileImport`)
- **Evidence**:
  - `AppContext.tsx:419-477` chỉ kiểm tra bề mặt (`typeof p.questionId === 'string'`, `typeof e.score === 'number'`, `c.mode === 'cram-120'`) rồi ép kiểu trực tiếp `as UserProgressItem`, `as ExamRecord`, `as CramSession` và ghi thẳng bằng `db.*.bulkPut(...)` vào IndexedDB.
  - Không kiểm tra danh sách thuộc tính cho phép (whitelist), không loại bỏ khóa đặc biệt (`__proto__`, `constructor`, `prototype`), không kiểm tra giá trị hợp lệ của `status`, `Number.isFinite(score)`, `Array.isArray(e.questionIds)`, `typeof e.answers === 'object'`, hay `questionId` có tồn tại trong 600 câu chuẩn hay không.
  - `SettingsView.tsx:33-38` gọi `reader.readAsText(file)` **trước** khi kiểm tra `file.size` (ngưỡng 5 MB chỉ kiểm tra sau khi đã đọc toàn bộ file vào chuỗi JS trong RAM) và không xử lý `reader.onerror`.
- **Attack / Failure Scenario**:
  1. Người dùng nhập nhầm file JSON bị hỏng hoặc file backup bị sửa đổi ác ý chứa `{ "examHistory": [{ "examId": "x", "score": null, "questionIds": "bad" }] }` hoặc object lồng sâu có khóa `__proto__`. Dữ liệu hỏng ghi vào IndexedDB khiến `ExamResultView` / `Dashboard` crash liên tục mỗi lần mở app (persistent client-side DoS).
  2. Người dùng chọn nhầm file lớn (ví dụ video/file dump 500 MB) khiến `FileReader.readAsText()` làm treo hoặc crash tab di động trước khi hàm `importBackup` kịp từ chối giới hạn 5 MB.
- **Impact**: Mất quyền truy cập ứng dụng (persistent crash trên thiết bị), hỏng dữ liệu lịch sử ôn tập, tràn bộ nhớ trình duyệt.
- **Mitigation**:
  1. Tại `SettingsView.tsx`: kiểm tra `file.size > 5 * 1024 * 1024` và loại MIME/đuôi `.json` **trước** khi gọi `reader.readAsText(file)`; bổ sung `reader.onerror`.
  2. Tại `importBackup`: viết bộ validator & sanitizer chặt (dùng schema whitelist từng thuộc tính thay vì spread/cast nguyên object):
     - Chỉ lấy đúng các field đã định nghĩa cho `UserProgressItem`, `ExamRecord`, `CramSession`.
     - Xác thực `questionId` thuộc tập ID hợp lệ `1..600`, `Number.isFinite()` cho mọi chỉ số số học, `status` thuộc enum `'unseen' | 'learning' | 'review' | 'mastered'`.
     - Dùng `Object.create(null)` hoặc lọc bỏ rõ ràng `__proto__`, `constructor`, `prototype` khi duyệt `answers`/`results`.
     - Bọc toàn bộ quá trình restore vào **một Dexie transaction nguyên tử (`db.transaction('rw', ...)`)** để nếu bước sau lỗi sẽ rollback toàn bộ, không để DB ở trạng thái nửa cũ nửa mới.
- **Verification**: Bộ unit test fuzzing `importBackup` với: file > 5 MB, JSON lỗi cú pháp, `NaN`/`Infinity`, thiếu `questionIds`, `questionId` lạ (`q-9999`), payload chứa `__proto__`, đảm bảo reject an toàn và không làm thay đổi DB hiện có.

---

### `SEC-02` — [HIGH] Service Worker Cache Lifecycle không an toàn & Thiếu xử lý lỗi mạng khi Offline
- **File / Line**: `public/sw.js:3-12, 18, 21-29, 65-84` và `src/App.tsx:13-15`
- **Evidence**:
  - `APP_SHELL` chỉ precache 8 file tĩnh; không precache `/assets/*.js` và `/assets/*.css` sinh bởi Vite.
  - `fetch(event.request)` tại `public/sw.js:74` không có `.catch()` fallback.
  - `install` gọi `self.skipWaiting()` và `activate` lập tức xóa sạch toàn bộ cache version cũ + gọi `self.clients.claim()`.
  - `src/App.tsx:13` lazy-load `Cram120Container` không có `ErrorBoundary`.
- **Attack / Failure Scenario**:
  1. Người dùng cài PWA, mở Dashboard lần đầu rồi mất kết nối mạng, sau đó bấm "Bắt đầu ôn 120 phút" → trình duyệt yêu cầu chunk `Cram120Container-*.js` chưa được precache → `ChunkLoadError` không được bắt → màn hình trắng hoàn toàn.
  2. Hệ thống phát hành bản cập nhật mới trong lúc thí sinh đang thi; SW mới kích hoạt ngay và xóa sạch cache cũ → khi nộp bài thi đạt ≥27/30, `import('canvas-confetti')` hoặc chunk cũ bị 404.
- **Impact**: Gián đoạn trực tiếp quá trình ôn thi offline, mất uy tín về tính năng cốt lõi "Hoạt động 100% offline".
- **Mitigation**:
  - Dùng `vite-plugin-pwa` (Workbox) sinh precache manifest tự động cho toàn bộ build output JS/CSS/HTML.
  - Thêm `.catch()` trả Response fallback hợp lệ (hoặc offline placeholder SVG cho ảnh) trong SW.
  - Bỏ `skipWaiting()` cưỡng bức; chuyển sang luồng thông báo cập nhật chủ động sau khi hoàn thành phiên thi.
  - Bọc `<App />` và `<Suspense>` bằng `ErrorBoundary` có nút tải lại an toàn.
- **Verification**: Chạy `npm run build && npx vite preview`, mở app lần đầu, bật chế độ Offline trong DevTools và kiểm thử toàn bộ 10 màn hình + Cram-120 + ảnh.

---

### `SEC-03` — [MEDIUM] Content Security Policy cho phép `'unsafe-inline'` & Thiếu HTTP Security Headers chuẩn trên Production
- **File / Line**: `index.html:12-13` và `vercel.json:9-26`
- **Evidence**:
  - `index.html:12`: `script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com;` — buộc phải mở `'unsafe-inline'` do có 2 thẻ `<script>` inline (chống FOUC dark mode và đăng ký SW).
  - `index.html:13`: `<meta http-equiv="X-Content-Type-Options" content="nosniff" />` — chuẩn trình duyệt **bỏ qua** `X-Content-Type-Options` trong thẻ `<meta>` (chỉ có hiệu lực ở HTTP Response Header).
  - `vercel.json:19-24`: Dùng header đã lỗi thời `X-XSS-Protection: 1; mode=block`; thiếu HTTP `Content-Security-Policy`, `Referrer-Policy`, `Permissions-Policy`, `Strict-Transport-Security`.
- **Attack / Failure Scenario**: Nếu xuất hiện điểm tiêm HTML/XSS trong tương lai (hoặc qua tiện ích mở rộng/supply-chain), `script-src 'unsafe-inline'` vô hiệu hóa lớp phòng thủ quan trọng nhất của CSP.
- **Impact**: Giảm phòng thủ chiều sâu (Defense in Depth) chống XSS và clickjacking/MIME sniffing.
- **Mitigation**:
  - Tách 2 script inline trong `index.html` thành file tĩnh (ví dụ `/theme-init.js` và `/sw-register.js` hoặc dùng SHA-256 hash trong CSP), xóa `'unsafe-inline'` khỏi `script-src`.
  - Xóa `<meta http-equiv="X-Content-Type-Options">` trong `index.html` và xóa `X-XSS-Protection` trong `vercel.json`.
  - Cấu hình đầy đủ HTTP headers trong `vercel.json`: `Content-Security-Policy`, `Referrer-Policy: strict-origin-when-cross-origin`, `Permissions-Policy: camera=(), microphone=(), geolocation=()`, `Strict-Transport-Security: max-age=31536000; includeSubDomains`.
  - Lưu ý: Giữ `X-Frame-Options: DENY` (hoặc `frame-ancestors 'none'` trong CSP) cho production độc lập, nhưng cần lưu ý nếu triển khai trong môi trường preview iframe sẽ cần chính sách riêng theo môi trường.
- **Verification**: Kiểm tra HTTP headers sau deploy bằng `curl -I` và kiểm tra Console trình duyệt đạt 0 CSP violation.

---

### `SEC-04` — [MEDIUM] Ghi IndexedDB không `await` / Không bắt lỗi & Dư bản ghi `activeSession`
- **File / Line**: `src/context/AppContext.tsx:143-158, 240, 259, 273, 287, 509` và `src/services/examEngine.ts:216-234`
- **Evidence**:
  - `initDb()` ở `AppContext.tsx:143` không có `try/catch` (nếu Safari Private/trình duyệt khóa IndexedDB sẽ phát sinh unhandled rejection và UI im lặng).
  - Các hàm `saveActiveSession(updated)` và `saveCramSession(newSession)` được gọi fire-and-forget không `await`, không `.catch()`.
  - `startRandomExam` / `startFixedExam` tạo `examId` mới và `put` vào `db.activeSession` mà không xóa bản ghi cũ; `getActiveSession()` chỉ lấy `sessions[0]`.
- **Attack / Failure Scenario**: Trên iOS/Android bộ nhớ đầy (`QuotaExceededError`) hoặc trình duyệt ẩn danh nghiêm ngặt, người dùng làm xong 25/30 câu mà không hề biết dữ liệu không được lưu; hoặc sau khi thoát và tạo đề mới rồi F5, app mở lại bài thi cũ nằm ở vị trí `sessions[0]`.
- **Impact**: Mất dữ liệu học tập cục bộ và hành vi khôi phục sai phiên thi.
- **Mitigation**:
  - Bọc `initDb()` bằng `try/catch`, hiển thị banner cảnh báo rõ ràng nếu IndexedDB không khả dụng (chuyển sang chế độ chỉ lưu RAM có thông báo).
  - Xóa bản ghi cũ (`db.activeSession.clear()` + `put()` trong 1 transaction) hoặc dùng khóa singleton cố định; bắt lỗi `.catch()` khi ghi IDB và báo toast cho người dùng.
- **Verification**: Unit test với `fake-indexeddb` mô phỏng tạo 2 đề liên tiếp + test giả lập `QuotaExceededError`.

---

### `SEC-05` — [MEDIUM] Thiếu Cache-Control Headers cho `/sw.js` và `/index.html` trên Vercel
- **File / Line**: `vercel.json:1-39`
- **Evidence**: `vercel.json` chỉ set `Cache-Control: public, max-age=31536000, immutable` cho `/images/(.*)`; không cấu hình `Cache-Control` cho `/sw.js`, `/index.html`, và `/assets/(.*)`.
- **Attack / Failure Scenario**: Nếu proxy/trình duyệt giữ bản cache cũ của `/sw.js` hoặc `/index.html`, bản vá bảo mật hoặc bản sửa lỗi nghiệp vụ sẽ chậm đến tay người dùng (stale app shell), gây lệch hash giữa `index.html` cũ và file `/assets/` mới sau deploy.
- **Impact**: Lỗi trắng trang sau deploy và trì hoãn vá lỗi trên thiết bị người dùng.
- **Mitigation**:
  - Thêm header `Cache-Control: no-cache, no-store, must-revalidate` (hoặc `public, max-age=0, must-revalidate`) cho `/sw.js` và `/index.html`.
  - Thêm `Cache-Control: public, max-age=31536000, immutable` cho `/assets/(.*)`.
- **Verification**: Kiểm tra `curl -I` cho `/`, `/sw.js`, và `/assets/*.js` trên Vercel preview.

---

### `SEC-06` — [MEDIUM] Rò rỉ siêu dữ liệu kết nối tới bên thứ 3 qua Google Fonts
- **File / Line**: `src/index.css:1`, `index.html:12`
- **Evidence**: Ứng dụng cam kết privacy-first / offline-first, nhưng CSS tải font từ `https://fonts.googleapis.com` và `https://fonts.gstatic.com`.
- **Attack / Failure Scenario**: Mỗi lần tải trang khi online, IP và User-Agent của người dùng được gửi đến máy chủ Google Fonts; khi offline lần đầu, request này bị lỗi và làm chậm FCP.
- **Impact**: Giảm mức độ riêng tư tuyệt đối (zero third-party requests) và làm chậm FCP.
- **Mitigation**: Self-host font `Be Vietnam Pro` trong bundle/public (ví dụ `@fontsource/be-vietnam-pro`), đồng thời thu hẹp CSP `font-src 'self'` và `style-src 'self'`.
- **Verification**: Kiểm tra tab Network trong DevTools: 0 request ra domain bên ngoài.

---

### `SEC-07` — [LOW] Trộn lẫn 2 Prefix `localStorage` & Bảng `settings` thừa trong Dexie
- **File / Line**: `src/db/dexie.ts:24, 31, 39` và 13 chỗ gọi `localStorage` trên 5 file (`AppContext`, `Sidebar`, `PracticeView`, `ExamView`, `CramExamStage`).
- **Evidence**: Schema Dexie khai báo store `settings: 'key'` nhưng không định nghĩa `Table` trên class `GplxDatabase` và không sử dụng; các tuỳ chọn UI dùng 2 prefix lẫn lộn (`tdy_theme`, `tdy_auto_advance_exam` vs `gplx_sidebar_collapsed`, `gplx_show_immediate_answer`, `gplx_filter_collapsed`). Ngoài ra, khi người dùng nhấn "Xóa toàn bộ dữ liệu" trong `SettingsView`, một số key `localStorage` không được dọn đồng bộ.
- **Mitigation**: Chuẩn hóa một wrapper `src/utils/storage.ts` có `try/catch` an toàn (chống lỗi `SecurityError` trên môi trường chặn storage) và thống nhất 1 prefix duy nhất (giữ fallback đọc key cũ để không mất thiết lập của người dùng hiện có).

---

### `SEC-08` — [LOW] Script Windows cục bộ `run-gplx.cmd` dùng `taskkill /F /T` diện rộng
- **File / Line**: `run-gplx.cmd:1-25`
- **Evidence**: Script dùng `netstat` + `taskkill /F /T /PID` để cưỡng bức dừng bất kỳ tiến trình nào đang giữ port `3000`.
- **Impact**: Nếu lập trình viên có dịch vụ khác chạy trên port 3000, chạy file này có thể chấm dứt đột ngột tiến trình không liên quan.
- **Mitigation**: Ghi chú rõ hoặc di chuyển vào thư mục `scripts/dev/` (không đặt ở root repo) và thêm bước kiểm tra tên tiến trình (`node.exe`) trước khi dừng.

---

### `SEC-09` — [INFORMATIONAL] XSS Surface & DOM Injection (An toàn)
- **Evidence**: Toàn bộ `src/` có **0** lần dùng `dangerouslySetInnerHTML`, **0** `innerHTML`, **0** `eval`/`new Function`, **0** `window.open`/`window.alert`. Toàn bộ dữ liệu 600 câu được render qua React JSX auto-escaping.
- **Kết luận**: Bề mặt tấn công XSS hiện tại rất nhỏ; cần duy trì quy tắc cấm tuyệt đối `dangerouslySetInnerHTML` bằng ESLint rule `react/no-danger`.

---

### `SEC-10` — [INFORMATIONAL] Chuỗi cung ứng Dependencies (Sạch)
- **Evidence**: Chạy `bun audit` trên `bun.lock` (165 packages): **0 vulnerabilities**. Chỉ có 5 runtime dependencies (`react`, `react-dom`, `dexie`, `lucide-react`, `canvas-confetti`).
- **Khuyến nghị**: Bổ sung bước chạy `bun audit` / `npm audit --audit-level=high` định kỳ trong GitHub Actions CI.
