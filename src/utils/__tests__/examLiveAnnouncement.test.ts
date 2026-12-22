import { describe, expect, it } from 'vitest';
import {
  CRAM_SESSION_TIMER_MILESTONES,
  EXAM_TIMER_MILESTONES,
  createTimerMilestoneTracker
} from '../examLiveAnnouncement';

describe('examLiveAnnouncement (AUD-10 ARIA live timer milestones)', () => {
  it('announces 5m polite, 1m assertive, and 0s assertive once each without per-second spam', () => {
    const tracker = createTimerMilestoneTracker(EXAM_TIMER_MILESTONES);
    tracker.reset(1200);

    // Normal ticks above 5 minutes produce no announcements
    expect(tracker.evaluate(1199)).toBeNull();
    expect(tracker.evaluate(301)).toBeNull();

    // Crossing 5-minute mark fires polite announcement once
    expect(tracker.evaluate(300)).toEqual({
      politeness: 'polite',
      message: 'Còn 5 phút làm bài.'
    });
    expect(tracker.evaluate(299)).toBeNull();
    expect(tracker.evaluate(120)).toBeNull();

    // Crossing 1-minute mark fires assertive warning once
    expect(tracker.evaluate(60)).toEqual({
      politeness: 'assertive',
      message: 'Cảnh báo: Chỉ còn 1 phút làm bài.'
    });
    expect(tracker.evaluate(59)).toBeNull();
    expect(tracker.evaluate(1)).toBeNull();

    // Hitting 0 fires assertive expiry once
    expect(tracker.evaluate(0)).toEqual({
      politeness: 'assertive',
      message: 'Đã hết thời gian làm bài. Hệ thống đang tự động nộp bài.'
    });
    expect(tracker.evaluate(0)).toBeNull();
  });

  it('does not falsely announce already-passed milestones when resuming a session mid-way', () => {
    const tracker = createTimerMilestoneTracker(EXAM_TIMER_MILESTONES);
    // Resuming with 4 minutes left (240s) should skip 5m (300s)
    tracker.reset(240);

    expect(tracker.evaluate(240)).toBeNull();
    expect(tracker.evaluate(180)).toBeNull();

    // Should still announce 1m and 0s when crossed
    expect(tracker.evaluate(60)?.politeness).toBe('assertive');
    expect(tracker.evaluate(0)?.politeness).toBe('assertive');
  });

  it('announces Cram-120 milestones cleanly and resets cleanly for a new session', () => {
    const tracker = createTimerMilestoneTracker(CRAM_SESSION_TIMER_MILESTONES);
    tracker.reset(7200);

    expect(tracker.evaluate(601)).toBeNull();
    expect(tracker.evaluate(600)).toEqual({
      politeness: 'polite',
      message: 'Lộ trình cấp tốc còn 10 phút.'
    });
    expect(tracker.evaluate(599)).toBeNull();

    // Reset for a fresh session allows milestones again
    tracker.reset(7200);
    expect(tracker.evaluate(600)).toEqual({
      politeness: 'polite',
      message: 'Lộ trình cấp tốc còn 10 phút.'
    });
  });
});
