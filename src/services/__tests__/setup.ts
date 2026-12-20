/**
 * Setup IndexedDB cô lập chỉ dành cho các file test tích hợp Dexie.
 * QUAN TRỌNG: Import file này ở dòng đầu tiên của test file IndexedDB
 * (trước mọi import tới `db/dexie` hoặc service có dùng `db`).
 * Không gắn vào `setupFiles` toàn cục trong `vitest.config.ts` để các
 * pure unit tests không phải tải `fake-indexeddb`.
 */
import 'fake-indexeddb/auto';
import type Dexie from 'dexie';

/**
 * Xóa sạch toàn bộ dữ liệu trong các bảng của database test để cô lập từng test case.
 * Nếu database bị đóng do test mô phỏng lỗi, hàm sẽ mở lại trước khi dọn.
 */
export async function resetTestDatabase(database: Dexie): Promise<void> {
  if (!database.isOpen()) {
    await database.open();
  }
  await database.transaction('rw', database.tables, async () => {
    for (const table of database.tables) {
      await table.clear();
    }
  });
}

/**
 * Hủy và xóa toàn bộ schema database giả lập khi hoàn tất suite (tránh rò rỉ state).
 */
export async function teardownTestDatabase(database: Dexie): Promise<void> {
  if (database.isOpen()) {
    database.close();
  }
  await database.delete();
}
