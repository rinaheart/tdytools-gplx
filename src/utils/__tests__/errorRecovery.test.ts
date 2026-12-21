import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, it, expect, vi } from 'vitest';
import {
  MAX_IN_PLACE_RETRIES,
  MAX_RELOAD_ATTEMPTS,
  RELOAD_WINDOW_MS,
  canReloadSafely,
  classifyRenderError,
  getReloadGuardState,
  recordReloadAttempt,
  sanitizeErrorForLog,
  type StorageLike
} from '../errorRecovery';
import { AppErrorBoundary } from '../../components/AppErrorBoundary';

function createMemoryStorage(): StorageLike {
  const data = new Map<string, string>();
  return {
    getItem: (k) => data.get(k) ?? null,
    setItem: (k, v) => {
      data.set(k, v);
    },
    removeItem: (k) => {
      data.delete(k);
    }
  };
}

describe('errorRecovery — phân loại lỗi & chống reload loop', () => {
  it('phân biệt chính xác lỗi chunk loading và lỗi render thông thường', () => {
    const chunkByName = new Error('Something went wrong');
    chunkByName.name = 'ChunkLoadError';
    expect(classifyRenderError(chunkByName)).toBe('chunk-load');

    expect(
      classifyRenderError(new TypeError('Failed to fetch dynamically imported module: /assets/Cram120Container-x.js'))
    ).toBe('chunk-load');
    expect(
      classifyRenderError(new Error('Importing a module script failed.'))
    ).toBe('chunk-load');
    expect(classifyRenderError(new Error('Cannot read properties of undefined'))).toBe('render');
    expect(classifyRenderError(null)).toBe('render');
  });

  it('giới hạn số lần reload trong cửa sổ thời gian để chống vòng lặp vô hạn và reset sau khi hết hạn', () => {
    const storage = createMemoryStorage();
    const t0 = 1_700_000_000_000;

    expect(canReloadSafely(storage, t0)).toBe(true);
    const r1 = recordReloadAttempt(storage, t0);
    expect(r1).toEqual({ allowed: true, count: 1, remaining: MAX_RELOAD_ATTEMPTS - 1 });

    const r2 = recordReloadAttempt(storage, t0 + 5_000);
    expect(r2).toEqual({ allowed: true, count: 2, remaining: 0 });
    expect(canReloadSafely(storage, t0 + 6_000)).toBe(false);

    // Lần thứ 3 trong cùng cửa sổ bị chặn
    const r3 = recordReloadAttempt(storage, t0 + 10_000);
    expect(r3.allowed).toBe(false);

    // Sau khi qua RELOAD_WINDOW_MS thì được reset sạch
    expect(getReloadGuardState(storage, t0 + RELOAD_WINDOW_MS + 1).count).toBe(0);
    expect(canReloadSafely(storage, t0 + RELOAD_WINDOW_MS + 1)).toBe(true);
  });

  it('xử lý an toàn khi sessionStorage chứa JSON hỏng hoặc bị chặn ghi', () => {
    const brokenStorage: StorageLike = {
      getItem: () => '{bad-json',
      setItem: () => {
        throw new Error('SecurityError');
      },
      removeItem: () => {}
    };

    expect(getReloadGuardState(brokenStorage, 1000).count).toBe(0);
    expect(recordReloadAttempt(brokenStorage, 1000).allowed).toBe(true);
  });

  it('lọc gọn thông tin lỗi cho console log và cắt độ dài an toàn', () => {
    const longMsg = 'A'.repeat(500);
    const out = sanitizeErrorForLog(new Error(longMsg), 'cram');
    expect(out.scope).toBe('cram');
    expect(out.category).toBe('render');
    expect(out.message.length).toBe(300);
  });
});

describe('AppErrorBoundary — render & fallback semantics (Node SSR/lifecycle)', () => {
  it('render children bình thường khi không có lỗi', () => {
    const html = renderToStaticMarkup(
      React.createElement(AppErrorBoundary, {
        scope: 'app',
        children: React.createElement('div', null, 'Nội dung hoạt động bình thường')
      })
    );
    expect(html).toContain('Nội dung hoạt động bình thường');
  });

  it('chuyển trạng thái sang fallback tiếng Việt cho lỗi chunk-load và không lộ stack trace', () => {
    const err = new TypeError('Failed to fetch dynamically imported module: /assets/Cram120Container-abc.js');
    err.stack = 'SECRET_STACK_TRACE_LINE_999';

    const derived = AppErrorBoundary.getDerivedStateFromError(err);
    expect(derived).toEqual({ hasError: true, errorCategory: 'chunk-load' });

    const onSafeReturn = vi.fn();
    const instance = new AppErrorBoundary({
      scope: 'cram',
      onSafeReturn,
      children: React.createElement('div', null, 'Cram')
    });
    instance.state = {
      ...instance.state,
      ...derived
    };

    const fallbackHtml = renderToStaticMarkup(instance.render() as React.ReactElement);
    expect(fallbackHtml).toContain('Không thể tải mô-đun Cấp tốc 120 phút');
    expect(fallbackHtml).toContain('Dữ liệu học tập, tiến độ 600 câu và phiên thi đang lưu trên thiết bị vẫn được giữ nguyên');
    expect(fallbackHtml).toContain('Tải lại để thử lại');
    expect(fallbackHtml).toContain('Quay lại màn hình chính');
    expect(fallbackHtml).not.toContain('>Thử lại<');
    expect(fallbackHtml).not.toContain('SECRET_STACK_TRACE_LINE_999');

    // Lỗi render thông thường vẫn giữ nút Thử lại tại chỗ
    const renderInstance = new AppErrorBoundary({
      scope: 'app',
      children: React.createElement('div', null, 'App')
    });
    renderInstance.state = {
      ...renderInstance.state,
      ...AppErrorBoundary.getDerivedStateFromError(new Error('Transient UI error'))
    };
    const renderFallbackHtml = renderToStaticMarkup(renderInstance.render() as React.ReactElement);
    expect(renderFallbackHtml).toContain('Thử lại');
    expect(renderFallbackHtml).toContain('Tải lại trang');
  });

  it('ẩn nút thử lại tại chỗ khi đạt giới hạn MAX_IN_PLACE_RETRIES và ghi log qua console.error', () => {
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const instance = new AppErrorBoundary({
      scope: 'app',
      children: React.createElement('div', null, 'App')
    });

    instance.componentDidCatch(new Error('Boom render'), { componentStack: '\n    in Dashboard\n    in App' });
    expect(errorSpy).toHaveBeenCalledTimes(1);

    instance.state = {
      hasError: true,
      errorCategory: 'render',
      retryCount: MAX_IN_PLACE_RETRIES,
      retryKey: MAX_IN_PLACE_RETRIES,
      reloadBlocked: false
    };

    const html = renderToStaticMarkup(instance.render() as React.ReactElement);
    expect(html).toContain(`Đã thử khôi phục tại chỗ ${MAX_IN_PLACE_RETRIES} lần`);
    expect(html).not.toContain('>Thử lại<');
    expect(html).toContain('Tải lại trang');
  });
});
