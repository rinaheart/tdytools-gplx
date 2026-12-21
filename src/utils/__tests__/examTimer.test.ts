import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { computeRemainingSeconds, createExamTimerController } from '../examTimer';

describe('examTimer (AUD-06)', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-21T10:00:00.000Z'));
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('computeRemainingSeconds tính đúng theo wall-clock và xử lý clock skew / input không hợp lệ', () => {
    const start = Date.now();
    expect(computeRemainingSeconds(start, 1200, start)).toBe(1200);
    expect(computeRemainingSeconds(start, 1200, start + 65_900)).toBe(1135);
    expect(computeRemainingSeconds(start, 1200, start + 1_300_000)).toBe(0);
    // Clock skew (now < startedAt) không làm thời gian vượt quá allocatedSec
    expect(computeRemainingSeconds(start, 1200, start - 5_000)).toBe(1200);
    // Input bất thường
    expect(computeRemainingSeconds(Number.NaN, 1200, start)).toBe(1200);
    expect(computeRemainingSeconds(start, 0, start)).toBe(0);
    expect(computeRemainingSeconds(start, -10, start)).toBe(0);
  });

  it('chỉ khởi tạo đúng 1 setInterval cho một phiên thi dù callback submitExam đổi reference liên tục (chọn đáp án / gắn cờ)', () => {
    const setIntervalSpy = vi.spyOn(globalThis, 'setInterval');
    const clearIntervalSpy = vi.spyOn(globalThis, 'clearInterval');
    const ticks: number[] = [];

    let latestSubmitVersion = 0;
    let submitRef = vi.fn(() => {
      latestSubmitVersion = 1;
    });

    const controller = createExamTimerController({
      sessionId: 'exam-stable-1',
      startedAtMs: Date.now(),
      allocatedSec: 10,
      getSubmitExam: () => submitRef,
      onTick: left => ticks.push(left)
    });

    controller.start();
    expect(setIntervalSpy).toHaveBeenCalledTimes(1);
    expect(clearIntervalSpy).toHaveBeenCalledTimes(0);
    expect(controller.isRunning()).toBe(true);

    // Giả lập người dùng chọn 30 câu & gắn cờ khiến submitExam đổi identity liên tục
    for (let i = 1; i <= 30; i++) {
      const version = i + 1;
      submitRef = vi.fn(() => {
        latestSubmitVersion = version;
      });
      if (i % 5 === 0) {
        vi.advanceTimersByTime(1000);
      }
    }

    // Interval KHÔNG bao giờ bị reset trong suốt phiên thi
    expect(setIntervalSpy).toHaveBeenCalledTimes(1);
    expect(clearIntervalSpy).toHaveBeenCalledTimes(0);
    expect(ticks[0]).toBe(10);
    expect(ticks[ticks.length - 1]).toBe(4);

    // Chạy đến hết giờ: auto-submit phải gọi ĐÚNG callback mới nhất (không stale closure)
    vi.advanceTimersByTime(4000);
    expect(latestSubmitVersion).toBe(31);
    expect(submitRef).toHaveBeenCalledTimes(1);
    expect(controller.hasAutoSubmitted()).toBe(true);
    expect(controller.isRunning()).toBe(false);
    expect(clearIntervalSpy).toHaveBeenCalledTimes(1);
  });

  it('auto-submit chỉ chạy tối đa 1 lần dù đồng hồ trôi thêm nhiều giây sau khi hết giờ', () => {
    const submitFn = vi.fn();
    const controller = createExamTimerController({
      sessionId: 'exam-auto-once',
      startedAtMs: Date.now(),
      allocatedSec: 3,
      getSubmitExam: () => submitFn,
      onTick: () => {}
    });

    controller.start();
    vi.advanceTimersByTime(10_000);

    expect(submitFn).toHaveBeenCalledTimes(1);
    expect(controller.hasAutoSubmitted()).toBe(true);
    expect(controller.isRunning()).toBe(false);
  });

  it('nộp bài thủ công (markSubmitted) ngăn auto-submit và dọn sạch interval', () => {
    const submitFn = vi.fn();
    const clearIntervalSpy = vi.spyOn(globalThis, 'clearInterval');

    const controller = createExamTimerController({
      sessionId: 'exam-manual',
      startedAtMs: Date.now(),
      allocatedSec: 5,
      getSubmitExam: () => submitFn,
      onTick: () => {}
    });

    controller.start();
    vi.advanceTimersByTime(2000);
    controller.markSubmitted();

    expect(controller.isRunning()).toBe(false);
    expect(clearIntervalSpy).toHaveBeenCalledTimes(1);

    // Thời gian tiếp tục trôi qua mốc 0 nhưng auto-submit không được kích hoạt
    vi.advanceTimersByTime(10_000);
    expect(submitFn).toHaveBeenCalledTimes(0);
    expect(controller.hasAutoSubmitted()).toBe(false);
  });

  it('chuyển sang phiên thi mới dọn timer cũ, reset trạng thái auto-submit và dùng startedAt/allocatedSec mới', () => {
    const submit1 = vi.fn();
    const submit2 = vi.fn();
    const ticks2: number[] = [];

    const controller1 = createExamTimerController({
      sessionId: 'exam-1',
      startedAtMs: Date.now(),
      allocatedSec: 2,
      getSubmitExam: () => submit1,
      onTick: () => {}
    });

    controller1.start();
    vi.advanceTimersByTime(2000);
    expect(submit1).toHaveBeenCalledTimes(1);
    controller1.stop();

    // Bắt đầu phiên thi mới với thời lượng 5 giây ở thời điểm mới
    const session2Start = Date.now();
    const controller2 = createExamTimerController({
      sessionId: 'exam-2',
      startedAtMs: session2Start,
      allocatedSec: 5,
      getSubmitExam: () => submit2,
      onTick: left => ticks2.push(left)
    });

    controller2.start();
    expect(ticks2[0]).toBe(5);
    expect(controller2.hasAutoSubmitted()).toBe(false);

    vi.advanceTimersByTime(5000);
    expect(submit2).toHaveBeenCalledTimes(1);
    expect(submit1).toHaveBeenCalledTimes(1);
    expect(ticks2[ticks2.length - 1]).toBe(0);
  });

  it('unmount (stop) dọn sạch interval và không phát sinh tick hoặc auto-submit trễ', () => {
    const submitFn = vi.fn();
    const onTick = vi.fn();

    const controller = createExamTimerController({
      sessionId: 'exam-unmount',
      startedAtMs: Date.now(),
      allocatedSec: 3,
      getSubmitExam: () => submitFn,
      onTick
    });

    controller.start();
    expect(onTick).toHaveBeenCalledTimes(1);

    controller.stop();
    vi.advanceTimersByTime(10_000);

    expect(onTick).toHaveBeenCalledTimes(1);
    expect(submitFn).toHaveBeenCalledTimes(0);
  });

  it('manual submit in-flight chặn auto-submit tại mốc 0 và giữ timer sống nếu lỗi khi còn thời gian', () => {
    const submitFn = vi.fn();
    const ticks: number[] = [];

    const controller = createExamTimerController({
      sessionId: 'exam-manual-inflight',
      startedAtMs: Date.now(),
      allocatedSec: 5,
      getSubmitExam: () => submitFn,
      onTick: left => ticks.push(left)
    });

    controller.start();
    // Manual submit thất bại khi vẫn còn 4s -> timer tiếp tục chạy bình thường
    controller.setManualSubmitInFlight(true);
    vi.advanceTimersByTime(1000);
    controller.setManualSubmitInFlight(false);
    expect(controller.isRunning()).toBe(true);
    expect(ticks[ticks.length - 1]).toBe(4);

    // Manual submit đang chạy xuyên qua mốc 0s -> không kích hoạt auto-submit song song
    controller.setManualSubmitInFlight(true);
    vi.advanceTimersByTime(4000);
    expect(submitFn).toHaveBeenCalledTimes(0);
    expect(controller.hasAutoSubmitted()).toBe(false);

    // Khi manual submit kết thúc ở mốc 0s (ví dụ lỗi lưu trữ), timer dừng để không spam auto-submit
    controller.setManualSubmitInFlight(false);
    vi.advanceTimersByTime(3000);
    expect(submitFn).toHaveBeenCalledTimes(0);
    expect(controller.isRunning()).toBe(false);
  });
});
