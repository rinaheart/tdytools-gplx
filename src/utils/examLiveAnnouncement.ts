export type LivePoliteness = 'polite' | 'assertive';

export interface TimerAnnouncement {
  politeness: LivePoliteness;
  message: string;
}

export interface TimerMilestoneConfig {
  thresholdSeconds: number;
  politeness: LivePoliteness;
  message: string;
}

export const EXAM_TIMER_MILESTONES: readonly TimerMilestoneConfig[] = [
  {
    thresholdSeconds: 300,
    politeness: 'polite',
    message: 'Còn 5 phút làm bài.'
  },
  {
    thresholdSeconds: 60,
    politeness: 'assertive',
    message: 'Cảnh báo: Chỉ còn 1 phút làm bài.'
  },
  {
    thresholdSeconds: 0,
    politeness: 'assertive',
    message: 'Đã hết thời gian làm bài. Hệ thống đang tự động nộp bài.'
  }
];

export const CRAM_SESSION_TIMER_MILESTONES: readonly TimerMilestoneConfig[] = [
  {
    thresholdSeconds: 600,
    politeness: 'polite',
    message: 'Lộ trình cấp tốc còn 10 phút.'
  },
  {
    thresholdSeconds: 60,
    politeness: 'assertive',
    message: 'Cảnh báo: Lộ trình cấp tốc chỉ còn 1 phút.'
  },
  {
    thresholdSeconds: 0,
    politeness: 'assertive',
    message: 'Đã hết thời gian lộ trình cấp tốc 120 phút.'
  }
];

export interface TimerMilestoneTracker {
  reset: (initialRemainingSeconds?: number) => void;
  evaluate: (remainingSeconds: number) => TimerAnnouncement | null;
}

/**
 * Theo dõi mốc thời gian đã đi qua để phát thông báo ARIA live đúng 1 lần cho mỗi mốc,
 * tránh spam trình đọc màn hình mỗi giây và tránh báo nhầm các mốc đã qua khi khôi phục phiên thi dở.
 */
export function createTimerMilestoneTracker(
  milestones: readonly TimerMilestoneConfig[] = EXAM_TIMER_MILESTONES
): TimerMilestoneTracker {
  const sorted = [...milestones].sort((a, b) => b.thresholdSeconds - a.thresholdSeconds);
  const announced = new Set<number>();

  const reset = (initialRemainingSeconds?: number) => {
    announced.clear();
    if (typeof initialRemainingSeconds === 'number' && Number.isFinite(initialRemainingSeconds)) {
      // Nếu khôi phục phiên đang chạy dở ở thời điểm đã dưới một mốc lớn hơn (vd còn 4 phút),
      // đánh dấu mốc 5 phút là đã qua để không thông báo sai lệch. Riêng mốc 0s vẫn cho phép báo nếu đang về 0.
      for (const m of sorted) {
        if (m.thresholdSeconds > 0 && initialRemainingSeconds < m.thresholdSeconds) {
          announced.add(m.thresholdSeconds);
        }
      }
    }
  };

  const evaluate = (remainingSeconds: number): TimerAnnouncement | null => {
    if (!Number.isFinite(remainingSeconds)) return null;

    // Chọn mốc nghiêm trọng nhất (nhỏ nhất) đã bị chạm mà chưa phát thông báo
    let triggered: TimerMilestoneConfig | null = null;
    for (const m of sorted) {
      if (remainingSeconds <= m.thresholdSeconds && !announced.has(m.thresholdSeconds)) {
        announced.add(m.thresholdSeconds);
        triggered = m;
      }
    }

    if (!triggered) return null;
    return {
      politeness: triggered.politeness,
      message: triggered.message
    };
  };

  return { reset, evaluate };
}
