export interface ExamTimerOptions {
  sessionId: string;
  startedAtMs: number;
  allocatedSec: number;
  getSubmitExam: () => () => void | Promise<void>;
  onTick: (remainingSeconds: number) => void;
  intervalMs?: number;
  now?: () => number;
}

export interface ExamTimerController {
  readonly sessionId: string;
  start: () => void;
  stop: () => void;
  markSubmitted: () => void;
  setManualSubmitInFlight: (inFlight: boolean) => void;
  isRunning: () => boolean;
  hasAutoSubmitted: () => boolean;
}

export function computeRemainingSeconds(
  startedAtMs: number,
  allocatedSec: number,
  nowMs: number = Date.now()
): number {
  const safeAllocated =
    Number.isFinite(allocatedSec) && allocatedSec > 0 ? Math.floor(allocatedSec) : 0;
  if (safeAllocated === 0) return 0;
  if (!Number.isFinite(startedAtMs) || !Number.isFinite(nowMs)) {
    return safeAllocated;
  }

  const elapsedSec = Math.max(0, Math.floor((nowMs - startedAtMs) / 1000));
  return Math.max(0, safeAllocated - elapsedSec);
}

export function createExamTimerController(options: ExamTimerOptions): ExamTimerController {
  const {
    sessionId,
    startedAtMs,
    allocatedSec,
    getSubmitExam,
    onTick,
    intervalMs = 1000,
    now = () => Date.now()
  } = options;

  let timerId: ReturnType<typeof setInterval> | null = null;
  let stopped = false;
  let submitted = false;
  let manualSubmitInFlight = false;
  let autoSubmitted = false;

  const stop = () => {
    stopped = true;
    if (timerId !== null) {
      clearInterval(timerId);
      timerId = null;
    }
  };

  const tick = () => {
    if (stopped) return;

    const left = computeRemainingSeconds(startedAtMs, allocatedSec, now());
    onTick(left);

    if (left <= 0 && !submitted && !manualSubmitInFlight && !autoSubmitted) {
      autoSubmitted = true;
      submitted = true;
      stop();
      const submitFn = getSubmitExam();
      void submitFn();
    }
  };

  const start = () => {
    if (timerId !== null) return;
    stopped = false;
    tick();
    if (!stopped) {
      timerId = setInterval(tick, intervalMs);
    }
  };

  const markSubmitted = () => {
    submitted = true;
    stop();
  };

  const setManualSubmitInFlight = (inFlight: boolean) => {
    if (stopped) return;
    manualSubmitInFlight = inFlight;
    if (!inFlight && computeRemainingSeconds(startedAtMs, allocatedSec, now()) <= 0) {
      // Nếu đã hết giờ trong lúc manual submit thất bại, dừng để tránh spam auto-submit lặp lại
      submitted = true;
      stop();
    }
  };

  return {
    sessionId,
    start,
    stop,
    markSubmitted,
    setManualSubmitInFlight,
    isRunning: () => timerId !== null,
    hasAutoSubmitted: () => autoSubmitted
  };
}
