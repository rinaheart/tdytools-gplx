import { describe, it, expect, vi, afterEach } from 'vitest';
import type { ExamRecord, Question, UserProgressItem } from '../../types/quiz';
import {
  DEFAULT_REVIEW_WEIGHTS,
  createDefaultProgress,
  updateProgressOnAnswer,
  updateProgressOnUnanswered,
  getQuestionsNeedingReview,
  calculateReviewPriorityScore,
  calculateReadinessMetrics,
  resolveNextBestAction
} from '../learningEngine';

/**
 * Fixture tối giản độc lập cho kiểm thử các hàm thuần trong learningEngine.
 * Không sao chép ngân hàng 600 câu.
 */
function makeQuestion(
  id: string,
  options?: { isCritical?: boolean; category?: Question['category'] }
): Question {
  return {
    id,
    questionNumber: 1,
    chapterId: 1,
    chapterName: 'Fixture',
    category: options?.category ?? 'rules',
    content: `Nội dung ${id}`,
    contentHash: `hash-${id}`,
    options: [
      { id: 1, text: 'Đáp án A', isCorrect: true },
      { id: 2, text: 'Đáp án B', isCorrect: false }
    ],
    isCritical: options?.isCritical ?? false,
    criticalSetId: options?.isCritical ? 'CRITICAL_60_2025' : undefined,
    source: { document: 'FIXTURE', page: 1 }
  };
}

function makeExamRecord(overrides?: Partial<ExamRecord>): ExamRecord {
  return {
    id: 'exam-1',
    profileId: 'B_2025_TRANSITION',
    title: 'Đề thi fixture',
    questionBankVersionId: 'QB_600_2025',
    profileSnapshot: {
      questionCount: 30,
      durationMinutes: 20,
      passingScore: 27,
      criticalQuestionCount: 1,
      criticalMistakeFails: true,
      blueprint: []
    },
    questionIds: [],
    generatedAt: '2026-12-20T08:00:00.000Z',
    startedAt: '2026-12-20T08:00:00.000Z',
    completedAt: '2026-12-20T08:10:00.000Z',
    allocatedDurationSeconds: 1200,
    actualDurationSeconds: 600,
    score: 28,
    totalQuestions: 30,
    correctCount: 28,
    incorrectCount: 2,
    unansweredCount: 0,
    passed: true,
    hasCriticalMistake: false,
    answers: {},
    ...overrides
  };
}

afterEach(() => {
  vi.useRealTimers();
});

describe('createDefaultProgress() & updateProgressOnAnswer()', () => {
  it('khởi tạo đúng trạng thái mặc định cho câu hỏi chưa làm', () => {
    const progress = createDefaultProgress('q-1');
    expect(progress).toEqual({
      questionId: 'q-1',
      attempts: 0,
      correctCount: 0,
      incorrectCount: 0,
      consecutiveCorrect: 0,
      consecutiveIncorrect: 0,
      status: 'unseen',
      isBookmarked: false
    });
  });

  it('chuyển trạng thái unseen → learning → mastered khi trả lời đúng liên tiếp và không mutate input', () => {
    const initial = createDefaultProgress('q-1');
    const initialSnapshot = structuredClone(initial);

    const t1 = '2026-12-20T09:00:00.000Z';
    const afterFirst = updateProgressOnAnswer(initial, true, t1);

    expect(initial).toEqual(initialSnapshot);
    expect(afterFirst).toEqual({
      questionId: 'q-1',
      attempts: 1,
      correctCount: 1,
      incorrectCount: 0,
      consecutiveCorrect: 1,
      consecutiveIncorrect: 0,
      status: 'learning',
      isBookmarked: false,
      firstAttemptAt: t1,
      lastAttemptAt: t1,
      lastCorrectAt: t1
    });

    const firstSnapshot = structuredClone(afterFirst);
    const t2 = '2026-12-20T09:05:00.000Z';
    const afterSecond = updateProgressOnAnswer(afterFirst, true, t2);

    expect(afterFirst).toEqual(firstSnapshot);
    expect(afterSecond.attempts).toBe(2);
    expect(afterSecond.correctCount).toBe(2);
    expect(afterSecond.consecutiveCorrect).toBe(2);
    expect(afterSecond.consecutiveIncorrect).toBe(0);
    expect(afterSecond.status).toBe('mastered');
    expect(afterSecond.firstAttemptAt).toBe(t1);
    expect(afterSecond.lastAttemptAt).toBe(t2);
    expect(afterSecond.lastCorrectAt).toBe(t2);
  });

  it('trả lời sai chuyển sang review, reset consecutiveCorrect, tăng consecutiveIncorrect và giữ firstAttemptAt/lastCorrectAt', () => {
    const t1 = '2026-12-20T09:00:00.000Z';
    const t2 = '2026-12-20T09:10:00.000Z';
    const t3 = '2026-12-20T09:20:00.000Z';

    const mastered: UserProgressItem = {
      ...createDefaultProgress('q-2'),
      attempts: 2,
      correctCount: 2,
      consecutiveCorrect: 2,
      status: 'mastered',
      isBookmarked: true,
      firstAttemptAt: t1,
      lastAttemptAt: t1,
      lastCorrectAt: t1
    };
    const masteredSnapshot = structuredClone(mastered);

    const afterWrong1 = updateProgressOnAnswer(mastered, false, t2);
    expect(mastered).toEqual(masteredSnapshot);
    expect(afterWrong1).toEqual({
      questionId: 'q-2',
      attempts: 3,
      correctCount: 2,
      incorrectCount: 1,
      consecutiveCorrect: 0,
      consecutiveIncorrect: 1,
      status: 'review',
      isBookmarked: true,
      firstAttemptAt: t1,
      lastAttemptAt: t2,
      lastCorrectAt: t1
    });

    const afterWrong2 = updateProgressOnAnswer(afterWrong1, false, t3);
    expect(afterWrong2.consecutiveIncorrect).toBe(2);
    expect(afterWrong2.incorrectCount).toBe(2);
    expect(afterWrong2.status).toBe('review');

    // Trả lời đúng lại 1 lần -> reset consecutiveIncorrect, quay về learning
    const t4 = '2026-12-20T09:30:00.000Z';
    const recovered = updateProgressOnAnswer(afterWrong2, true, t4);
    expect(recovered.consecutiveIncorrect).toBe(0);
    expect(recovered.consecutiveCorrect).toBe(1);
    expect(recovered.status).toBe('learning');
    expect(recovered.lastCorrectAt).toBe(t4);
  });

  it('sử dụng thời gian hệ thống làm mặc định khi không truyền nowIso', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-20T12:00:00.000Z'));

    const updated = updateProgressOnAnswer(createDefaultProgress('q-3'), true);
    expect(updated.firstAttemptAt).toBe('2026-12-20T12:00:00.000Z');
    expect(updated.lastAttemptAt).toBe('2026-12-20T12:00:00.000Z');
    expect(updated.lastCorrectAt).toBe('2026-12-20T12:00:00.000Z');
  });

  it('updateProgressOnUnanswered() đưa vào review, không tăng attempts/incorrectCount và bảo toàn lịch sử cũ', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-20T14:00:00.000Z'));

    const fresh = createDefaultProgress('q-blank-1');
    const freshSnapshot = structuredClone(fresh);

    const afterFirstBlank = updateProgressOnUnanswered(fresh);
    expect(fresh).toEqual(freshSnapshot);
    expect(afterFirstBlank).toEqual({
      questionId: 'q-blank-1',
      attempts: 0,
      correctCount: 0,
      incorrectCount: 0,
      consecutiveCorrect: 0,
      consecutiveIncorrect: 0,
      status: 'review',
      isBookmarked: false,
      unansweredCount: 1,
      lastUnansweredAt: '2026-12-20T14:00:00.000Z'
    });

    const t2 = '2026-12-20T15:00:00.000Z';
    const afterSecondBlank = updateProgressOnUnanswered(afterFirstBlank, t2);
    expect(afterSecondBlank.unansweredCount).toBe(2);
    expect(afterSecondBlank.lastUnansweredAt).toBe(t2);
    expect(afterSecondBlank.attempts).toBe(0);
    expect(afterSecondBlank.incorrectCount).toBe(0);

    // Câu đã mastered + bookmarked bị bỏ trống: reset consecutiveCorrect, chuyển review, giữ nguyên lịch sử
    const mastered: UserProgressItem = {
      ...createDefaultProgress('q-blank-2'),
      attempts: 3,
      correctCount: 3,
      incorrectCount: 0,
      consecutiveCorrect: 3,
      consecutiveIncorrect: 0,
      status: 'mastered',
      isBookmarked: true,
      firstAttemptAt: '2026-12-10T08:00:00.000Z',
      lastAttemptAt: '2026-12-12T08:00:00.000Z',
      lastCorrectAt: '2026-12-12T08:00:00.000Z'
    };
    const t3 = '2026-12-20T16:00:00.000Z';
    const masteredBlank = updateProgressOnUnanswered(mastered, t3);
    expect(masteredBlank).toEqual({
      ...mastered,
      consecutiveCorrect: 0,
      status: 'review',
      unansweredCount: 1,
      lastUnansweredAt: t3
    });
  });
});

describe('getQuestionsNeedingReview()', () => {
  const qUnseenNormal = makeQuestion('q-unseen-n');
  const qUnseenCrit = makeQuestion('q-unseen-c', { isCritical: true });
  const qReviewNormal = makeQuestion('q-review-n');
  const qConsecWrong = makeQuestion('q-consec-w');
  const qCritLearning = makeQuestion('q-crit-learn', { isCritical: true });
  const qCritMastered = makeQuestion('q-crit-master', { isCritical: true });
  const qNormalLearning = makeQuestion('q-norm-learn');
  const qNormalMastered = makeQuestion('q-norm-master');

  const questions = [
    qUnseenNormal,
    qUnseenCrit,
    qReviewNormal,
    qConsecWrong,
    qCritLearning,
    qCritMastered,
    qNormalLearning,
    qNormalMastered
  ];

  function buildProgressMap(): Map<string, UserProgressItem> {
    return new Map<string, UserProgressItem>([
      ['q-review-n', { ...createDefaultProgress('q-review-n'), attempts: 1, incorrectCount: 1, status: 'review' }],
      ['q-consec-w', { ...createDefaultProgress('q-consec-w'), attempts: 2, incorrectCount: 2, consecutiveIncorrect: 2, status: 'learning' }],
      ['q-crit-learn', { ...createDefaultProgress('q-crit-learn'), attempts: 1, correctCount: 1, consecutiveCorrect: 1, status: 'learning' }],
      ['q-crit-master', { ...createDefaultProgress('q-crit-master'), attempts: 2, correctCount: 2, consecutiveCorrect: 2, status: 'mastered' }],
      ['q-norm-learn', { ...createDefaultProgress('q-norm-learn'), attempts: 1, correctCount: 1, consecutiveCorrect: 1, status: 'learning' }],
      ['q-norm-master', { ...createDefaultProgress('q-norm-master'), attempts: 2, correctCount: 2, consecutiveCorrect: 2, status: 'mastered' }]
    ]);
  }

  it('mặc định (includeUnseenCritical = false) chỉ gom câu đã làm cần ôn, bỏ qua câu chưa làm và không mutate đầu vào', () => {
    const progressMap = buildProgressMap();
    const questionsSnapshot = structuredClone(questions);
    const mapSizeBefore = progressMap.size;

    const result = getQuestionsNeedingReview(questions, progressMap);

    expect(result.map(q => q.id)).toEqual([
      'q-review-n',
      'q-consec-w',
      'q-crit-learn'
    ]);
    expect(questions).toEqual(questionsSnapshot);
    expect(progressMap.size).toBe(mapSizeBefore);
  });

  it('khi includeUnseenCritical = true bổ sung thêm câu điểm liệt chưa từng làm nhưng vẫn bỏ qua câu thường chưa làm', () => {
    const result = getQuestionsNeedingReview(questions, buildProgressMap(), true);

    expect(result.map(q => q.id)).toEqual([
      'q-unseen-c',
      'q-review-n',
      'q-consec-w',
      'q-crit-learn'
    ]);
  });

  it('coi progress có attempts = 0 như chưa làm (không lọt vào queue mặc định)', () => {
    const map = new Map<string, UserProgressItem>([
      ['q-unseen-n', { ...createDefaultProgress('q-unseen-n'), status: 'review', attempts: 0 }],
      ['q-unseen-c', createDefaultProgress('q-unseen-c')]
    ]);

    expect(getQuestionsNeedingReview([qUnseenNormal, qUnseenCrit], map, false)).toEqual([]);
    expect(getQuestionsNeedingReview([qUnseenNormal, qUnseenCrit], map, true).map(q => q.id)).toEqual(['q-unseen-c']);
  });

  it('bao gồm câu thường và câu điểm liệt bỏ trống (attempts = 0, unansweredCount > 0) trong Review Queue mặc định', () => {
    const map = new Map<string, UserProgressItem>([
      ['q-unseen-n', { ...createDefaultProgress('q-unseen-n'), status: 'review', unansweredCount: 1, lastUnansweredAt: '2026-12-20T10:00:00.000Z' }],
      ['q-unseen-c', { ...createDefaultProgress('q-unseen-c'), status: 'review', unansweredCount: 1, lastUnansweredAt: '2026-12-20T10:00:00.000Z' }]
    ]);

    expect(getQuestionsNeedingReview([qUnseenNormal, qUnseenCrit], map, false).map(q => q.id)).toEqual([
      'q-unseen-n',
      'q-unseen-c'
    ]);
  });
});

describe('calculateReviewPriorityScore()', () => {
  const now = '2026-12-20T12:00:00.000Z';

  it('trả về trọng số mặc định cho câu thiếu progress hoặc chưa làm', () => {
    const normal = makeQuestion('q-n');
    const critical = makeQuestion('q-c', { isCritical: true });

    expect(calculateReviewPriorityScore(normal, undefined, now)).toBe(DEFAULT_REVIEW_WEIGHTS.unseen);
    expect(calculateReviewPriorityScore(critical, undefined, now)).toBe(DEFAULT_REVIEW_WEIGHTS.criticalUnseen);
    expect(
      calculateReviewPriorityScore(critical, { ...createDefaultProgress('q-c'), status: 'unseen', attempts: 0 }, now)
    ).toBe(DEFAULT_REVIEW_WEIGHTS.criticalUnseen);
  });

  it('cộng dồn đúng các trọng số critical, inReview, accuracy (<0.5 vs <0.7), repeatedMistakes và recency (>3 ngày vs >7 ngày)', () => {
    const critical = makeQuestion('q-c', { isCritical: true });
    const progressHighPriority: UserProgressItem = {
      ...createDefaultProgress('q-c'),
      attempts: 4,
      correctCount: 1, // acc = 0.25 < 0.5 -> +50
      incorrectCount: 3,
      consecutiveIncorrect: 2, // >=2 -> +30
      status: 'review', // +70
      lastAttemptAt: '2026-12-10T12:00:00.000Z' // 10 ngày trước -> +20
    };
    const progressSnapshot = structuredClone(progressHighPriority);

    const score = calculateReviewPriorityScore(critical, progressHighPriority, now);
    // critical(100) + inReview(70) + veryLowAccuracy(50) + repeatedMistakes(30) + >7days(20) = 270
    expect(score).toBe(270);
    expect(progressHighPriority).toEqual(progressSnapshot);

    const mediumAccuracy4Days: UserProgressItem = {
      ...createDefaultProgress('q-c'),
      attempts: 5,
      correctCount: 3, // acc = 0.6 -> <0.7 (+30)
      incorrectCount: 2,
      consecutiveIncorrect: 1, // <2 (+0)
      status: 'learning', // +0
      lastAttemptAt: '2026-12-16T11:00:00.000Z' // > 4 ngày -> +10
    };
    // critical(100) + lowAccuracy(30) + >3days(10) = 140
    expect(calculateReviewPriorityScore(critical, mediumAccuracy4Days, now)).toBe(140);

    const highAccuracyRecent: UserProgressItem = {
      ...createDefaultProgress('q-n'),
      attempts: 10,
      correctCount: 8, // acc = 0.8 >= 0.7 -> +0
      incorrectCount: 2,
      consecutiveIncorrect: 0,
      status: 'mastered',
      lastAttemptAt: '2026-12-19T12:00:00.000Z' // 1 ngày -> +0
    };
    expect(calculateReviewPriorityScore(makeQuestion('q-n'), highAccuracyRecent, now)).toBe(0);
  });

  it('hỗ trợ tùy biến weights', () => {
    const score = calculateReviewPriorityScore(
      makeQuestion('q-n'),
      undefined,
      now,
      { ...DEFAULT_REVIEW_WEIGHTS, unseen: 5 }
    );
    expect(score).toBe(5);
  });

  it('tính điểm ưu tiên trung thực cho câu bỏ trống (không gán phạt accuracy 0% sai thực tế) và xét mốc mới nhất giữa lastAttemptAt/lastUnansweredAt', () => {
    const normalBlank: UserProgressItem = {
      ...createDefaultProgress('q-n'),
      status: 'review',
      unansweredCount: 1,
      lastUnansweredAt: '2026-12-19T12:00:00.000Z' // 1 ngày trước -> +0 recency
    };
    // Chỉ inReview(70), không cộng veryLowAccuracy(50)
    expect(calculateReviewPriorityScore(makeQuestion('q-n'), normalBlank, now)).toBe(70);

    const criticalBlankOld: UserProgressItem = {
      ...createDefaultProgress('q-c'),
      status: 'review',
      unansweredCount: 1,
      lastUnansweredAt: '2026-12-10T12:00:00.000Z' // 10 ngày trước -> +20 recency
    };
    // critical(100) + inReview(70) + >7days(20) = 190
    expect(calculateReviewPriorityScore(makeQuestion('q-c', { isCritical: true }), criticalBlankOld, now)).toBe(190);

    // lastUnansweredAt mới hơn lastAttemptAt (1 ngày vs 10 ngày) -> không cộng +20
    const answeredThenBlank: UserProgressItem = {
      ...createDefaultProgress('q-n'),
      attempts: 2,
      correctCount: 2,
      status: 'review',
      unansweredCount: 1,
      lastAttemptAt: '2026-12-10T12:00:00.000Z',
      lastUnansweredAt: '2026-12-19T12:00:00.000Z'
    };
    expect(calculateReviewPriorityScore(makeQuestion('q-n'), answeredThenBlank, now)).toBe(70);

    // lastAttemptAt mới hơn lastUnansweredAt (1 ngày vs 10 ngày) -> lấy lastAttemptAt (không cộng +20)
    const blankThenAnswered: UserProgressItem = {
      ...createDefaultProgress('q-n'),
      attempts: 2,
      correctCount: 2,
      status: 'review',
      unansweredCount: 1,
      lastUnansweredAt: '2026-12-10T12:00:00.000Z',
      lastAttemptAt: '2026-12-19T12:00:00.000Z'
    };
    expect(calculateReviewPriorityScore(makeQuestion('q-n'), blankThenAnswered, now)).toBe(70);
  });
});

describe('calculateReadinessMetrics()', () => {
  it('trả về 0% và rating "CẦN HỌC NỀN TẢNG" khi dữ liệu rỗng', () => {
    expect(calculateReadinessMetrics([], new Map(), [])).toEqual({
      score: 0,
      rating: 'CẦN HỌC NỀN TẢNG',
      criticalMasteryRate: 0,
      examPassRateLast5: 0,
      bankMasteryRate: 0,
      recentCriticalMistakes: 0
    });
  });

  it('chỉ xét 5 bài thi gần nhất theo completedAt mà không mutate mảng examHistory đầu vào', () => {
    const crit = makeQuestion('q-c', { isCritical: true });
    const norm = makeQuestion('q-n');
    const questions = [crit, norm];
    const progressMap = new Map<string, UserProgressItem>([
      ['q-c', { ...createDefaultProgress('q-c'), status: 'mastered', attempts: 2, correctCount: 2 }],
      ['q-n', { ...createDefaultProgress('q-n'), status: 'mastered', attempts: 2, correctCount: 2 }]
    ]);

    // 1 bài cũ (ngày 01) trượt + sai điểm liệt; 5 bài mới (ngày 10..14) đều đỗ sạch
    const history: ExamRecord[] = [
      makeExamRecord({ id: 'old-fail', completedAt: '2026-12-01T10:00:00.000Z', passed: false, hasCriticalMistake: true }),
      makeExamRecord({ id: 'e2', completedAt: '2026-12-11T10:00:00.000Z', passed: true }),
      makeExamRecord({ id: 'e5', completedAt: '2026-12-14T10:00:00.000Z', passed: true }),
      makeExamRecord({ id: 'e1', completedAt: '2026-12-10T10:00:00.000Z', passed: true }),
      makeExamRecord({ id: 'e4', completedAt: '2026-12-13T10:00:00.000Z', passed: true }),
      makeExamRecord({ id: 'e3', completedAt: '2026-12-12T10:00:00.000Z', passed: true })
    ];
    const historyOrderBefore = history.map(h => h.id);

    const metrics = calculateReadinessMetrics(questions, progressMap, history);

    expect(history.map(h => h.id)).toEqual(historyOrderBefore);
    expect(metrics).toEqual({
      score: 100,
      rating: 'MỨC ĐỘ SẴN SÀNG: CAO',
      criticalMasteryRate: 1,
      examPassRateLast5: 1,
      bankMasteryRate: 1,
      recentCriticalMistakes: 0
    });
  });

  it('giới hạn điểm readiness tối đa 75 và hạ rating xuống "ĐANG CỦNG CỐ" khi có lỗi điểm liệt trong 5 đề gần nhất', () => {
    const questions = [makeQuestion('q-c', { isCritical: true }), makeQuestion('q-n')];
    const progressMap = new Map<string, UserProgressItem>([
      ['q-c', { ...createDefaultProgress('q-c'), status: 'mastered', attempts: 2 }],
      ['q-n', { ...createDefaultProgress('q-n'), status: 'mastered', attempts: 2 }]
    ]);
    // 4/5 đỗ (32) + critical 100% (40) + bank 100% (20) = 92 => bị cap về 75
    const history: ExamRecord[] = [
      makeExamRecord({ id: 'e1', completedAt: '2026-12-10T10:00:00.000Z', passed: true }),
      makeExamRecord({ id: 'e2', completedAt: '2026-12-11T10:00:00.000Z', passed: true }),
      makeExamRecord({ id: 'e3', completedAt: '2026-12-12T10:00:00.000Z', passed: true }),
      makeExamRecord({ id: 'e4', completedAt: '2026-12-13T10:00:00.000Z', passed: true }),
      makeExamRecord({ id: 'e5', completedAt: '2026-12-14T10:00:00.000Z', passed: false, hasCriticalMistake: true })
    ];

    const metrics = calculateReadinessMetrics(questions, progressMap, history);
    expect(metrics.score).toBe(75);
    expect(metrics.recentCriticalMistakes).toBe(1);
    expect(metrics.rating).toBe('ĐANG CỦNG CỐ');
  });

  it('phân biệt nhánh rating "GẦN SẴN SÀNG" khi score >= 90 nhưng criticalMasteryRate < 0.95', () => {
    // 10 câu điểm liệt, 9 mastered (0.9 < 0.95), cộng 10 câu thường mastered => bank 19/20 = 0.95
    const questions = [
      ...Array.from({ length: 10 }, (_, i) => makeQuestion(`c-${i}`, { isCritical: true })),
      ...Array.from({ length: 10 }, (_, i) => makeQuestion(`n-${i}`))
    ];
    const progressMap = new Map<string, UserProgressItem>();
    for (let i = 0; i < 9; i++) {
      progressMap.set(`c-${i}`, { ...createDefaultProgress(`c-${i}`), status: 'mastered', attempts: 2 });
    }
    for (let i = 0; i < 10; i++) {
      progressMap.set(`n-${i}`, { ...createDefaultProgress(`n-${i}`), status: 'mastered', attempts: 2 });
    }
    const history = [makeExamRecord({ passed: true })];

    // 0.9*40 + 1*40 + 0.95*20 = 36 + 40 + 19 = 95
    const metrics = calculateReadinessMetrics(questions, progressMap, history);
    expect(metrics.score).toBe(95);
    expect(metrics.criticalMasteryRate).toBe(0.9);
    expect(metrics.rating).toBe('GẦN SẴN SÀNG');
  });
});

describe('resolveNextBestAction()', () => {
  it('ưu tiên critical-foundation khi còn câu điểm liệt chưa mastered (và phản ánh badge hardcode /60)', () => {
    const questions = [
      makeQuestion('c-1', { isCritical: true }),
      makeQuestion('c-2', { isCritical: true })
    ];
    const progressMap = new Map<string, UserProgressItem>([
      ['c-1', { ...createDefaultProgress('c-1'), status: 'mastered', attempts: 2 }]
    ]);

    const action = resolveNextBestAction(questions, progressMap, []);
    expect(action.stage).toBe('critical-foundation');
    expect(action.targetMode).toBe('practice');
    expect(action.filterParam).toBe('critical');
    expect(action.actionText).toContain('1 câu điểm liệt');
    // Characterization: công thức hiện tại hardcode mẫu số 60 (60 - unmastered)/60
    expect(action.badge).toBe('Ưu tiên cao nhất (59/60)');
  });

  it('ưu tiên bank-foundation khi đã mastered hết điểm liệt nhưng attemptedCount < 480', () => {
    const questions = [makeQuestion('c-1', { isCritical: true }), makeQuestion('n-1')];
    const progressMap = new Map<string, UserProgressItem>([
      ['c-1', { ...createDefaultProgress('c-1'), status: 'mastered', attempts: 2 }]
    ]);

    const action = resolveNextBestAction(questions, progressMap, []);
    expect(action.stage).toBe('bank-foundation');
    expect(action.filterParam).toBe('unseen');
  });

  it('đi qua tuần tự topic-reinforcement → fixed-exams → random-exams → speed-training', () => {
    // 480 câu thường (đã làm) để vượt ngưỡng attemptedCount >= 480
    const questions = Array.from({ length: 480 }, (_, i) => makeQuestion(`n-${i}`));
    const progressWith10Review = new Map<string, UserProgressItem>();
    for (let i = 0; i < 480; i++) {
      progressWith10Review.set(`n-${i}`, {
        ...createDefaultProgress(`n-${i}`),
        attempts: 1,
        status: i < 10 ? 'review' : 'mastered'
      });
    }

    // 1. >= 10 câu review
    expect(resolveNextBestAction(questions, progressWith10Review, []).stage).toBe('topic-reinforcement');

    // Clear review
    const progressClean = new Map<string, UserProgressItem>();
    for (let i = 0; i < 480; i++) {
      progressClean.set(`n-${i}`, {
        ...createDefaultProgress(`n-${i}`),
        attempts: 2,
        status: 'mastered'
      });
    }

    // 2. Chưa đủ 18 đề mẫu
    const fixedAction = resolveNextBestAction(questions, progressClean, [], 5);
    expect(fixedAction.stage).toBe('fixed-exams');
    expect(fixedAction.actionText).toContain('6/18');

    // 3. Đủ 18 đề mẫu nhưng pass streak < 5
    const mixedHistory = [
      makeExamRecord({ id: 'r1', completedAt: '2026-12-15T10:00:00.000Z', passed: true }),
      makeExamRecord({ id: 'r2', completedAt: '2026-12-14T10:00:00.000Z', passed: true }),
      makeExamRecord({ id: 'r3', completedAt: '2026-12-13T10:00:00.000Z', passed: false }),
      makeExamRecord({ id: 'r4', completedAt: '2026-12-12T10:00:00.000Z', passed: true })
    ];
    const randomAction = resolveNextBestAction(questions, progressClean, mixedHistory, 18);
    expect(randomAction.stage).toBe('random-exams');
    expect(randomAction.actionText).toContain('2/5');

    // 4. Đủ 18 đề mẫu & 5 đề gần nhất đều đỗ
    const streak5History = Array.from({ length: 5 }, (_, i) =>
      makeExamRecord({
        id: `s-${i}`,
        completedAt: `2026-12-1${i}T10:00:00.000Z`,
        passed: true
      })
    );
    expect(resolveNextBestAction(questions, progressClean, streak5History, 18).stage).toBe('speed-training');
  });
});
