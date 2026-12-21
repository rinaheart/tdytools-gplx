export type StorageErrorKind =
  | 'quota'
  | 'unavailable'
  | 'conflict'
  | 'unknown';

export type StorageErrorContext =
  | 'init'
  | 'save-session'
  | 'submit-exam'
  | 'cancel-session'
  | 'save-progress'
  | 'backup-import'
  | 'backup-export'
  | 'reset'
  | 'general';

function extractErrorMeta(err: unknown): { names: string[]; messages: string[] } {
  const names: string[] = [];
  const messages: string[] = [];
  const visited = new Set<unknown>();

  let current: unknown = err;
  while (current && typeof current === 'object' && !visited.has(current)) {
    visited.add(current);
    const rec = current as Record<string, unknown>;
    if (typeof rec.name === 'string' && rec.name.length > 0) {
      names.push(rec.name);
    }
    if (typeof rec.message === 'string' && rec.message.length > 0) {
      messages.push(rec.message);
    }
    current = rec.inner ?? rec.cause;
  }

  if (typeof err === 'string' && err.length > 0) {
    messages.push(err);
  }

  return { names, messages };
}

export function isQuotaExceededError(err: unknown): boolean {
  const { names, messages } = extractErrorMeta(err);
  if (
    names.some(
      n =>
        n === 'QuotaExceededError' ||
        n === 'NS_ERROR_DOM_QUOTA_REACHED' ||
        n === 'QUOTA_EXCEEDED_ERR'
    )
  ) {
    return true;
  }
  return messages.some(m =>
    /quota\s*exceeded|quotaexceedederror|disk\s*full|storage\s*quota/i.test(m)
  );
}

export function classifyStorageError(err: unknown): StorageErrorKind {
  if (isQuotaExceededError(err)) {
    return 'quota';
  }

  const { names, messages } = extractErrorMeta(err);
  if (
    names.includes('ExamSubmitConflictError') ||
    messages.some(m => m.includes('[IntegrityConflict]'))
  ) {
    return 'conflict';
  }

  if (
    names.some(
      n =>
        n === 'OpenFailedError' ||
        n === 'DatabaseClosedError' ||
        n === 'InvalidStateError' ||
        n === 'SecurityError' ||
        n === 'VersionError' ||
        n === 'UnknownError' ||
        n === 'BlockedError'
    )
  ) {
    return 'unavailable';
  }

  return 'unknown';
}

export function formatStorageErrorMessage(
  err: unknown,
  context: StorageErrorContext = 'general'
): string {
  const kind = classifyStorageError(err);

  if (kind === 'quota') {
    if (context === 'init') {
      return 'Bộ nhớ lưu trữ của trình duyệt đã đầy nên không thể khởi tạo dữ liệu cục bộ. Dữ liệu cũ vẫn được giữ nguyên; vui lòng giải phóng dung lượng trình duyệt rồi thử lại.';
    }
    if (context === 'backup-import') {
      return 'Bộ nhớ lưu trữ của trình duyệt đã đầy nên không thể nhập bản sao lưu. Dữ liệu hiện tại vẫn được giữ nguyên.';
    }
    return 'Bộ nhớ lưu trữ của trình duyệt đã đầy nên thay đổi mới nhất chưa được lưu. Vui lòng giải phóng dung lượng hoặc sao lưu dữ liệu trước khi tiếp tục.';
  }

  if (kind === 'conflict') {
    return 'Bài thi này đã được nộp trước đó với nội dung khác. Hệ thống đã giữ nguyên kết quả gốc để bảo vệ lịch sử thi.';
  }

  if (context === 'init') {
    return 'Không thể kết nối cơ sở dữ liệu cục bộ (IndexedDB). Dữ liệu của bạn không bị xóa; vui lòng kiểm tra chế độ riêng tư hoặc quyền lưu trữ trình duyệt rồi bấm thử lại.';
  }

  if (context === 'save-session') {
    return 'Không thể lưu tiến độ phiên thi vào bộ nhớ cục bộ. Vui lòng kiểm tra dung lượng hoặc quyền lưu trữ của trình duyệt trước khi tiếp tục.';
  }

  if (context === 'submit-exam') {
    return 'Không thể hoàn tất lưu kết quả bài thi vào bộ nhớ cục bộ. Bài thi chưa bị mất; vui lòng kiểm tra dung lượng trình duyệt và thử nộp lại.';
  }

  if (context === 'cancel-session') {
    return 'Không thể hủy phiên thi đang lưu trong bộ nhớ cục bộ. Vui lòng thử lại.';
  }

  if (context === 'backup-import') {
    return 'Không thể ghi dữ liệu sao lưu vào bộ nhớ cục bộ. Toàn bộ dữ liệu trước đó đã được giữ nguyên.';
  }

  if (context === 'backup-export') {
    return 'Không thể đọc dữ liệu từ bộ nhớ cục bộ để xuất file sao lưu. Vui lòng thử lại.';
  }

  if (context === 'reset') {
    return 'Không thể xóa dữ liệu trong bộ nhớ cục bộ lúc này. Vui lòng thử lại.';
  }

  return 'Không thể lưu dữ liệu vào bộ nhớ cục bộ lúc này. Vui lòng kiểm tra quyền lưu trữ của trình duyệt và thử lại.';
}
