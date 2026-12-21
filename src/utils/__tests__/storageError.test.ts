import { describe, it, expect } from 'vitest';
import {
  isQuotaExceededError,
  classifyStorageError,
  formatStorageErrorMessage
} from '../storageError';
import { ExamSubmitConflictError } from '../../services/attemptService';

describe('storageError utilities (AUD-05)', () => {
  it('nhận diện QuotaExceededError trực tiếp, lồng trong Dexie inner và qua thông điệp', () => {
    const domQuota = Object.assign(new Error('Storage full'), { name: 'QuotaExceededError' });
    const firefoxQuota = Object.assign(new Error('Quota'), { name: 'NS_ERROR_DOM_QUOTA_REACHED' });
    const dexieWrapped = { name: 'AbortError', inner: domQuota, message: 'Transaction aborted' };
    const messageQuota = new Error('IndexedDB write failed: storage quota exceeded');

    expect(isQuotaExceededError(domQuota)).toBe(true);
    expect(isQuotaExceededError(firefoxQuota)).toBe(true);
    expect(isQuotaExceededError(dexieWrapped)).toBe(true);
    expect(isQuotaExceededError(messageQuota)).toBe(true);
    expect(isQuotaExceededError(new Error('Network timeout'))).toBe(false);
    expect(isQuotaExceededError('QuotaExceededError string')).toBe(true);
  });

  it('phân loại chính xác quota, conflict, unavailable và unknown', () => {
    expect(classifyStorageError(Object.assign(new Error('full'), { name: 'QuotaExceededError' }))).toBe('quota');
    expect(classifyStorageError(new ExamSubmitConflictError('exam-1', 'answers khác'))).toBe('conflict');
    expect(classifyStorageError(Object.assign(new Error('blocked'), { name: 'OpenFailedError' }))).toBe('unavailable');
    expect(classifyStorageError(Object.assign(new Error('private'), { name: 'SecurityError' }))).toBe('unavailable');
    expect(classifyStorageError(new Error('Random failure'))).toBe('unknown');
  });

  it('định dạng thông báo tiếng Việt thân thiện, không rò rỉ stack trace hay chi tiết lỗi nội bộ', () => {
    const quotaErr = Object.assign(new Error('Internal DOMException at line 42\n  at foo.ts:10'), {
      name: 'QuotaExceededError'
    });
    const initQuotaMsg = formatStorageErrorMessage(quotaErr, 'init');
    expect(initQuotaMsg).toContain('đầy');
    expect(initQuotaMsg).not.toContain('DOMException');
    expect(initQuotaMsg).not.toContain('foo.ts');

    const saveQuotaMsg = formatStorageErrorMessage(quotaErr, 'save-session');
    expect(saveQuotaMsg).toContain('đầy');
    expect(saveQuotaMsg).not.toContain('DOMException');

    const conflictMsg = formatStorageErrorMessage(
      new ExamSubmitConflictError('exam-1', 'internal detail'),
      'submit-exam'
    );
    expect(conflictMsg).toContain('đã được nộp trước đó');
    expect(conflictMsg).not.toContain('internal detail');

    const initMsg = formatStorageErrorMessage(new Error('IDBFactory.open failed'), 'init');
    expect(initMsg).toContain('IndexedDB');
    expect(initMsg).toContain('không bị xóa');
    expect(initMsg).not.toContain('IDBFactory');

    expect(formatStorageErrorMessage(new Error('x'), 'save-session')).toContain('tiến độ phiên thi');
    expect(formatStorageErrorMessage(new Error('x'), 'submit-exam')).toContain('kết quả bài thi');
    expect(formatStorageErrorMessage(new Error('x'), 'cancel-session')).toContain('hủy phiên thi');
    expect(formatStorageErrorMessage(new Error('x'), 'reset')).toContain('xóa dữ liệu');
    expect(formatStorageErrorMessage(new Error('x'), 'general')).toContain('bộ nhớ cục bộ');
  });
});
