import { describe, it, expect, vi, afterEach } from 'vitest';
import type { ExamProfile, ExamRecord, Question, UserProgressItem } from '../../types/quiz';
import type { CramSession, CramStage } from '../../types/cram';
import { createDefaultProgress } from '../learningEngine';
import {
  DEFAULT_CRAM_BUDGET,
  startCramSession,
  pauseCramSession,
  resumeCramSession,
  getStageBudgetSeconds,
  advanceCramStage,
  analyzeExamRecord,
  selectWeaknessSprintIds,
  getCramDrillQuestions,
  resolveCriticalRepairInitialState,
  computeCramExamActiveElapsedSeconds,
  computeCramExamRemainingSeconds,
  computeCramSessionRemainingSeconds,
  calculateCramReadiness
} from '../cramEngine';

/**
 * Fixture tối giản độc lập cho kiểm thử các hàm thuần trong cramEngine.
 */
function makeQuestion(
  id: string,
  category: Question['category'],
  isCritical = false
): Question {
  return {
    id,
    questionNumber: 1,
    chapterId: 1,
    chapterName: 'Fixture',
    category,
    content: `Câu hỏi ${id}`,
    contentHash: `hash-${id}`,
    options: [
      { id: 1, text: 'A', isCorrect: true },
      { id: 2, text: 'B', isCorrect: false }
    ],
    isCritical,
    criticalSetId: isCritical ? 'CRITICAL_60_2025' : undefined,
    source: { document: 'FIXTURE', page: 1 }
  };
}

function makeProfile(): ExamProfile {
  return {
    id: 'B_2025_TRANSITION',
    status: 'active',
    licenseClass: 'B',
    title: 'Profile Cram fixture',
    questionBankVersionId: 'QB_600_2025',
    criticalSetId: 'CRITICAL_60_2025',
    effectiveFrom: '2025-06-01',
    questionCount: 30,
    durationMinutes: 20,
    passingScore: 27,
    criticalQuestionCount: 1,
    criticalMistakeFails: true,
    blueprint: []
  };
}

function makeQuestionBank(): Question[] {
  const list: Question[] = [];
  for (let i = 1; i <= 12; i++) list.push(makeQuestion(`crit-${i}`, 'rules', true));
  for (let i = 1; i <= 10; i++) list.push(makeQuestion(`rule-${i}`, 'rules'));
  for (let i = 1; i <= 10; i++) list.push(makeQuestion(`sign-${i}`, 'signs'));
  for (let i = 1; i <= 10; i++) list.push(makeQuestion(`scen-${i}`, 'scenario'));
  for (let i = 1; i <= 5; i++) list.push(makeQuestion(`cult-${i}`, 'culture'));
  return list;
}

function makeExamRecord(overrides?: Partial<ExamRecord>): ExamRecord {
  return {
    id: 'cram-exam-1',
    profileId: 'B_2025_TRANSITION',
    title: 'Cram Exam',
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
    generatedAt: '2026-12-20T10:00:00.000Z',
    startedAt: '2026-12-20T10:00:00.000Z',
    completedAt: '2026-12-20T10:15:00.000Z',
    allocatedDurationSeconds: 1200,
    actualDurationSeconds: 900,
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

describe('DEFAULT_CRAM_BUDGET & startCramSession()', () => {
  it('DEFAULT_CRAM_BUDGET có tổng chính xác 7200 giây (120 phút) và đúng ngân sách từng stage', () => {
    const sum =
      DEFAULT_CRAM_BUDGET.criticalTriage +
      DEFAULT_CRAM_BUDGET.criticalRepair +
      DEFAULT_CRAM_BUDGET.analysis +
      DEFAULT_CRAM_BUDGET.weaknessSprint +
      DEFAULT_CRAM_BUDGET.finalCheck +
      DEFAULT_CRAM_BUDGET.exam1 +
      DEFAULT_CRAM_BUDGET.exam2;

    expect(DEFAULT_CRAM_BUDGET.exam1).toBe(1200);
    expect(DEFAULT_CRAM_BUDGET.exam2).toBe(1200);
    expect(DEFAULT_CRAM_BUDGET.total).toBe(7200);
    expect(sum).toBe(7200);
  });

  it('khởi tạo session đầy đủ, kiểm soát thời gian bằng fake timers và không mutate đầu vào', () => {
    vi.useFakeTimers();
    const fixedNow = new Date('2026-12-20T10:00:00.000Z');
    vi.setSystemTime(fixedNow);

    const profile = makeProfile();
    const questions = makeQuestionBank();
    const progressMap = new Map<string, UserProgressItem>([
      ['crit-1', { ...createDefaultProgress('crit-1'), attempts: 2, correctCount: 2, status: 'mastered' }],
      ['rule-1', { ...createDefaultProgress('rule-1'), attempts: 2, correctCount: 2, status: 'mastered' }],
      ['sign-1', { ...createDefaultProgress('sign-1'), attempts: 1, incorrectCount: 1, status: 'review' }]
    ]);

    const profileSnap = structuredClone(profile);
    const questionsSnap = structuredClone(questions);
    const progressSnap = new Map(structuredClone(Array.from(progressMap.entries())));

    const session = startCramSession(profile, questions, progressMap, [], 5000);

    expect(profile).toEqual(profileSnap);
    expect(questions).toEqual(questionsSnap);
    expect(progressMap).toEqual(progressSnap);

    expect(session.mode).toBe('cram-120');
    expect(session.status).toBe('active');
    expect(session.profileId).toBe(profile.id);
    expect(session.currentStage).toBe('critical-triage');
    expect(session.stageCursor).toBe(0);
    expect(session.startedAt).toBe('2026-12-20T10:00:00.000Z');
    expect(session.deadlineAt).toBe('2026-12-20T12:00:00.000Z');
    expect(session.stageStartedAt).toBe(session.startedAt);
    expect(session.isPaused).toBe(false);
    expect(session.totalPausedSeconds).toBe(0);

    expect(session.sessionSeed).toBe(5000);
    expect(session.exam1Seed).toBe(5001);
    expect(session.exam2Seed).toBe(5002);

    // Budget là bản sao độc lập
    expect(session.budget).toEqual(DEFAULT_CRAM_BUDGET);
    expect(session.budget).not.toBe(DEFAULT_CRAM_BUDGET);

    // Baseline: 1 critical mastered, 2 total mastered, reviewCount = 11 unseen critical + 1 review normal = 12
    expect(session.baseline).toEqual({
      criticalMastered: 1,
      masteredCount: 2,
      reviewCount: 12,
      readinessLevel: 'not-ready',
      readinessScore: 4
    });

    expect(session.criticalRepairRemainingIds).toHaveLength(12);
    expect(session.triageAnsweredIds).toEqual([]);
    expect(session.triageMistakeIds).toEqual([]);
    expect(session.exam1MistakeIds).toEqual([]);
    expect(session.exam2MistakeIds).toEqual([]);
    expect(session.weakQuestionIds).toEqual([]);
    expect(session.finalCheckRemainingIds).toEqual([]);
  });
});

describe('pauseCramSession() & resumeCramSession()', () => {
  it('pause session active, cộng đúng thời gian pause và dời deadline khi resume mà không mutate input', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-20T10:00:00.000Z'));

    const session = startCramSession(makeProfile(), makeQuestionBank(), new Map(), [], 100);
    const withExam: CramSession = {
      ...session,
      activeCramExam: {
        examNumber: 1,
        startedAt: '2026-12-20T10:10:00.000Z',
        totalPausedSeconds: 15,
        answers: { 'rule-1': 1 },
        currentIndex: 3
      }
    };

    vi.setSystemTime(new Date('2026-12-20T10:12:00.000Z'));
    const beforePauseSnap = structuredClone(withExam);
    const paused = pauseCramSession(withExam);

    expect(withExam).toEqual(beforePauseSnap);
    expect(paused.isPaused).toBe(true);
    expect(paused.pausedAt).toBe('2026-12-20T10:12:00.000Z');
    expect(paused.activeCramExam?.pausedAt).toBe('2026-12-20T10:12:00.000Z');

    // Pause thêm 1 lần nữa trả nguyên reference
    expect(pauseCramSession(paused)).toBe(paused);

    // Chờ 90 giây rồi resume
    vi.setSystemTime(new Date('2026-12-20T10:13:30.000Z'));
    const beforeResumeSnap = structuredClone(paused);
    const resumed = resumeCramSession(paused);

    expect(paused).toEqual(beforeResumeSnap);
    expect(resumed.isPaused).toBe(false);
    expect(resumed.pausedAt).toBeUndefined();
    expect(resumed.totalPausedSeconds).toBe(90);
    expect(resumed.deadlineAt).toBe('2026-12-20T12:01:30.000Z');
    expect(resumed.activeCramExam?.pausedAt).toBeUndefined();
    expect(resumed.activeCramExam?.totalPausedSeconds).toBe(105); // 15 + 90
  });

  it('không pause/resume session không active hoặc thiếu pausedAt', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-20T10:00:00.000Z'));
    const base = startCramSession(makeProfile(), makeQuestionBank(), new Map(), [], 1);

    const abandoned: CramSession = { ...base, status: 'abandoned' };
    expect(pauseCramSession(abandoned)).toBe(abandoned);
    expect(resumeCramSession(base)).toBe(base);

    const pausedNoTimestamp: CramSession = { ...base, isPaused: true, pausedAt: undefined };
    expect(resumeCramSession(pausedNoTimestamp)).toBe(pausedNoTimestamp);

    const pausedCompleted: CramSession = {
      ...base,
      status: 'completed',
      isPaused: true,
      pausedAt: '2026-12-20T10:00:00.000Z'
    };
    expect(resumeCramSession(pausedCompleted)).toBe(pausedCompleted);
  });

  it('[characterization] pause session không có activeCramExam giữ activeCramExam là undefined và không mutate input', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-20T10:00:00.000Z'));

    const session = startCramSession(makeProfile(), makeQuestionBank(), new Map(), [], 2);
    expect(session.activeCramExam).toBeUndefined();
    const snapshot = structuredClone(session);

    vi.setSystemTime(new Date('2026-12-20T10:05:00.000Z'));
    const paused = pauseCramSession(session);

    expect(session).toEqual(snapshot);
    expect(paused.isPaused).toBe(true);
    expect(paused.pausedAt).toBe('2026-12-20T10:05:00.000Z');
    expect(paused.activeCramExam).toBeUndefined();
  });

  it('dùng pausedDurationSeconds của session khi activeCramExam không có pausedAt riêng', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-20T10:00:00.000Z'));
    const base = startCramSession(makeProfile(), makeQuestionBank(), new Map(), [], 1);
    const paused: CramSession = {
      ...base,
      isPaused: true,
      pausedAt: '2026-12-20T10:00:00.000Z',
      activeCramExam: {
        examNumber: 2,
        startedAt: '2026-12-20T09:50:00.000Z',
        totalPausedSeconds: 5,
        answers: {},
        currentIndex: 0
      }
    };

    vi.setSystemTime(new Date('2026-12-20T10:00:40.000Z'));
    const resumed = resumeCramSession(paused);
    expect(resumed.totalPausedSeconds).toBe(40);
    expect(resumed.activeCramExam?.totalPausedSeconds).toBe(45);
  });
});

describe('getStageBudgetSeconds() & advanceCramStage()', () => {
  it('trả đúng ngân sách cho 7 stage hợp lệ và fallback 600 giây ở nhánh default', () => {
    const b = DEFAULT_CRAM_BUDGET;
    expect(getStageBudgetSeconds(b, 'critical-triage')).toBe(900);
    expect(getStageBudgetSeconds(b, 'critical-repair')).toBe(1200);
    expect(getStageBudgetSeconds(b, 'exam-1')).toBe(1200);
    expect(getStageBudgetSeconds(b, 'analysis')).toBe(600);
    expect(getStageBudgetSeconds(b, 'weakness-sprint')).toBe(1500);
    expect(getStageBudgetSeconds(b, 'exam-2')).toBe(1200);
    expect(getStageBudgetSeconds(b, 'final-check')).toBe(600);
    expect(getStageBudgetSeconds(b, 'unknown-stage' as CramStage)).toBe(600);
  });

  it('chuyển stage, reset cursor, xóa activeCramExam, cộng thời gian tiết kiệm (cap 2400) và giữ invariants', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-20T10:00:00.000Z'));

    const session: CramSession = {
      ...startCramSession(makeProfile(), makeQuestionBank(), new Map(), [], 1),
      stageCursor: 17,
      activeCramExam: {
        examNumber: 1,
        startedAt: '2026-12-20T10:00:00.000Z',
        totalPausedSeconds: 0,
        answers: {},
        currentIndex: 5
      }
    };

    // Tiết kiệm 500s từ critical-triage (900 - 400) -> weaknessSprint = 1500 + 500 = 2000
    vi.setSystemTime(new Date('2026-12-20T10:06:40.000Z'));
    const next1 = advanceCramStage(session, 'critical-repair', 400);
    expect(next1.currentStage).toBe('critical-repair');
    expect(next1.stageCursor).toBe(0);
    expect(next1.activeCramExam).toBeUndefined();
    expect(next1.stageStartedAt).toBe('2026-12-20T10:06:40.000Z');
    expect(next1.budget.weaknessSprint).toBe(2000);
    expect(next1.budget.exam1).toBe(1200);
    expect(next1.budget.exam2).toBe(1200);
    expect(next1.budget.total).toBe(7200);

    // Tiết kiệm thêm 1000s từ critical-repair (1200 - 200) -> bị cap ở 2400
    const next2 = advanceCramStage(next1, 'exam-1', 200);
    expect(next2.budget.weaknessSprint).toBe(2400);
    expect(next2.budget.exam1).toBe(1200);
    expect(next2.budget.exam2).toBe(1200);
    expect(next2.budget.total).toBe(7200);

    // Không cộng thời gian tiết kiệm từ các stage khác (vd analysis)
    const inAnalysis: CramSession = {
      ...next1,
      currentStage: 'analysis',
      budget: { ...DEFAULT_CRAM_BUDGET }
    };
    const afterAnalysis = advanceCramStage(inAnalysis, 'weakness-sprint', 100);
    expect(afterAnalysis.budget.weaknessSprint).toBe(1500);
  });
});

describe('analyzeExamRecord()', () => {
  it('thống kê đúng từng category, accuracy, mistakeQuestionIds (cả sai & bỏ trống) và bỏ qua questionId lạ', () => {
    const questions = [
      makeQuestion('r-1', 'rules'),
      makeQuestion('r-2', 'rules'),
      makeQuestion('s-1', 'signs'),
      makeQuestion('c-1', 'culture')
    ];
    const record = makeExamRecord({
      score: 2,
      correctCount: 2,
      incorrectCount: 1,
      unansweredCount: 1,
      hasCriticalMistake: false,
      questionIds: ['r-1', 'r-2', 's-1', 'c-1', 'missing-id'],
      answers: {
        'r-1': { selectedOptionId: 1, isCorrect: true, isCritical: false },
        'r-2': { selectedOptionId: 2, isCorrect: false, isCritical: false },
        's-1': { selectedOptionId: 1, isCorrect: true, isCritical: false }
        // c-1 bỏ trống -> không có key trong answers
      }
    });

    const analysis = analyzeExamRecord(record, questions);

    expect(analysis.score).toBe(2);
    expect(analysis.mistakeQuestionIds).toEqual(['r-2', 'c-1']);
    expect(analysis.byCategory.rules).toEqual({ total: 2, correct: 1, incorrect: 1, accuracy: 50 });
    expect(analysis.byCategory.signs).toEqual({ total: 1, correct: 1, incorrect: 0, accuracy: 100 });
    expect(analysis.byCategory.culture).toEqual({ total: 1, correct: 0, incorrect: 1, accuracy: 0 });
    // Category không xuất hiện giữ accuracy mặc định 100
    expect(analysis.byCategory.scenario).toEqual({ total: 0, correct: 0, incorrect: 0, accuracy: 100 });
  });
});

describe('selectWeaknessSprintIds() & getCramDrillQuestions()', () => {
  it('ưu tiên exam1MistakeIds, câu review nhóm yếu, câu review nhóm khác, rồi fill đủ 20 câu xác định theo seed', () => {
    const questions = makeQuestionBank();
    const progressMap = new Map<string, UserProgressItem>([
      ['sign-1', { ...createDefaultProgress('sign-1'), status: 'review', attempts: 1 }],
      ['cult-1', { ...createDefaultProgress('cult-1'), status: 'review', attempts: 1 }],
      ['scen-1', { ...createDefaultProgress('scen-1'), status: 'mastered', attempts: 2 }]
    ]);

    const run1 = selectWeaknessSprintIds(questions, progressMap, ['rule-1'], ['signs', 'scenario'], 77);
    const run2 = selectWeaknessSprintIds(questions, progressMap, ['rule-1'], ['signs', 'scenario'], 77);

    expect(run1).toEqual(run2);
    expect(run1).toHaveLength(20);
    expect(new Set(run1).size).toBe(20);
    expect(run1[0]).toBe('rule-1');
    expect(run1).toContain('sign-1');
    expect(run1).toContain('cult-1');
    expect(run1).not.toContain('scen-1'); // đã mastered nên không bị bù vào bước 3
  });

  it('xây dựng đúng danh sách câu hỏi cho cả 4 drill stages và fallback đúng khi rỗng', () => {
    const questions = makeQuestionBank();
    const progressMap = new Map<string, UserProgressItem>([
      ['crit-2', { ...createDefaultProgress('crit-2'), status: 'review', attempts: 1 }]
    ]);
    const session = startCramSession(makeProfile(), questions, progressMap, [], 300);

    // 1. critical-triage => toàn bộ 12 câu điểm liệt
    expect(getCramDrillQuestions('critical-triage', session, questions, progressMap)).toHaveLength(12);

    // 2. critical-repair: ưu tiên triageMistakeIds; nếu rỗng -> fallback critical đang review
    expect(getCramDrillQuestions('critical-repair', session, questions, progressMap).map(q => q.id)).toEqual(['crit-2']);
    const withTriageMistakes: CramSession = { ...session, triageMistakeIds: ['crit-3', 'crit-5'] };
    expect(getCramDrillQuestions('critical-repair', withTriageMistakes, questions, progressMap).map(q => q.id)).toEqual([
      'crit-3',
      'crit-5'
    ]);

    // 3. weakness-sprint: ưu tiên weakQuestionIds; nếu rỗng -> gọi selectWeaknessSprintIds
    const withWeakIds: CramSession = { ...session, weakQuestionIds: ['sign-1', 'sign-2'] };
    expect(getCramDrillQuestions('weakness-sprint', withWeakIds, questions, progressMap).map(q => q.id)).toEqual([
      'sign-1',
      'sign-2'
    ]);
    expect(getCramDrillQuestions('weakness-sprint', session, questions, progressMap)).toHaveLength(20);

    // 4. final-check: gộp exam2MistakeIds + exam1MistakeIds + criticalRepairRemainingIds (không trùng)
    const withMistakes: CramSession = {
      ...session,
      exam2MistakeIds: ['rule-1'],
      exam1MistakeIds: ['rule-1', 'sign-1'],
      criticalRepairRemainingIds: ['crit-1']
    };
    expect(getCramDrillQuestions('final-check', withMistakes, questions, progressMap).map(q => q.id)).toEqual([
      'rule-1',
      'sign-1',
      'crit-1'
    ]);

    // Fallback final-check khi không có lỗi nào => 10 câu điểm liệt ngẫu nhiên xác định theo sessionSeed + 900
    const cleanSession: CramSession = {
      ...session,
      exam1MistakeIds: [],
      exam2MistakeIds: [],
      criticalRepairRemainingIds: []
    };
    const fc1 = getCramDrillQuestions('final-check', cleanSession, questions, progressMap);
    const fc2 = getCramDrillQuestions('final-check', cleanSession, questions, progressMap);
    expect(fc1).toHaveLength(10);
    expect(fc1.every(q => q.isCritical)).toBe(true);
    expect(fc1.map(q => q.id)).toEqual(fc2.map(q => q.id));
  });
});

describe('calculateCramReadiness()', () => {
  it('phân loại đúng cả 4 mức high / good / borderline / not-ready', () => {
    const base = startCramSession(makeProfile(), makeQuestionBank(), new Map(), [], 1);
    const cleanSession: CramSession = {
      ...base,
      criticalRepairRemainingIds: [],
      finalCheckRemainingIds: []
    };

    // high: exam2 >= 28 && passed && 0 final errors && 0 repair remaining
    expect(
      calculateCramReadiness(
        cleanSession,
        makeExamRecord({ score: 25 }),
        makeExamRecord({ score: 28, passed: true })
      ).level
    ).toBe('high');

    // good: score = 27 && passed && 0 final errors (hoặc score >= 28 nhưng còn repair remaining)
    expect(
      calculateCramReadiness(
        cleanSession,
        makeExamRecord({ score: 25 }),
        makeExamRecord({ score: 27, passed: true })
      ).level
    ).toBe('good');

    expect(
      calculateCramReadiness(
        { ...cleanSession, criticalRepairRemainingIds: ['crit-1'] },
        makeExamRecord({ score: 25 }),
        makeExamRecord({ score: 29, passed: true })
      ).level
    ).toBe('good');

    // borderline: score >= 27 nhưng không đạt điều kiện good (vd trượt điểm liệt hoặc còn final errors)
    expect(
      calculateCramReadiness(
        cleanSession,
        makeExamRecord({ score: 25 }),
        makeExamRecord({ score: 29, passed: false, hasCriticalMistake: true })
      ).level
    ).toBe('borderline');

    expect(
      calculateCramReadiness(
        { ...cleanSession, finalCheckRemainingIds: ['crit-2'] },
        makeExamRecord({ score: 25 }),
        makeExamRecord({ score: 28, passed: true })
      ).level
    ).toBe('borderline');

    // not-ready: score < 27 hoặc chưa có exam2Record
    expect(
      calculateCramReadiness(
        cleanSession,
        makeExamRecord({ score: 25 }),
        makeExamRecord({ score: 26, passed: false })
      ).level
    ).toBe('not-ready');

    expect(calculateCramReadiness(cleanSession).level).toBe('not-ready');
  });
});

describe('AUD-07: critical-repair resume & Cram pause/resume timer calculations', () => {
  it('resolveCriticalRepairInitialState() khôi phục đúng danh sách criticalRepairRemainingIds, không thêm lại câu đã sửa', () => {
    const questions = makeQuestionBank();
    const progressMap = new Map<string, UserProgressItem>();
    const base = startCramSession(makeProfile(), questions, progressMap, [], 701);

    // Triage sai 3 câu, nhưng người dùng đã sửa đúng crit-1 trước khi reload
    const midRepairSession: CramSession = {
      ...base,
      currentStage: 'critical-repair',
      stageCursor: 1,
      triageMistakeIds: ['crit-1', 'crit-2', 'crit-3'],
      criticalRepairRemainingIds: ['crit-2', 'crit-3']
    };

    const resolved = resolveCriticalRepairInitialState(midRepairSession, questions, progressMap);
    expect(resolved.remainingIds).toEqual(['crit-2', 'crit-3']);
    expect(resolved.questions.map(q => q.id)).toEqual(['crit-2', 'crit-3']);
    expect(resolved.initialIndex).toBe(0);
    expect(
      getCramDrillQuestions('critical-repair', midRepairSession, questions, progressMap).map(
        q => q.id
      )
    ).toEqual(['crit-2', 'crit-3']);
  });

  it('resolveCriticalRepairInitialState() trả về rỗng khi đã sửa xong toàn bộ và lọc an toàn ID lỗi/trùng lặp/không phải điểm liệt', () => {
    const questions = makeQuestionBank();
    const progressMap = new Map<string, UserProgressItem>();
    const base = startCramSession(makeProfile(), questions, progressMap, [], 702);

    // Đã sửa xong toàn bộ trước khi reload
    const allRepaired: CramSession = {
      ...base,
      currentStage: 'critical-repair',
      triageMistakeIds: ['crit-1', 'crit-2'],
      criticalRepairRemainingIds: []
    };
    const emptyResolved = resolveCriticalRepairInitialState(allRepaired, questions, progressMap);
    expect(emptyResolved.remainingIds).toEqual([]);
    expect(emptyResolved.questions).toEqual([]);

    // Chứa ID không tồn tại, ID không phải điểm liệt, trùng lặp và kiểu dữ liệu bẩn
    const dirtyRepair: CramSession = {
      ...base,
      currentStage: 'critical-repair',
      triageMistakeIds: ['crit-1', 'crit-2'],
      criticalRepairRemainingIds: [
        'crit-2',
        'non-existent-id',
        'rule-1',
        'crit-2',
        'crit-4',
        123 as unknown as string
      ]
    };
    const cleaned = resolveCriticalRepairInitialState(dirtyRepair, questions, progressMap);
    expect(cleaned.remainingIds).toEqual(['crit-2', 'crit-4']);
    expect(cleaned.questions.map(q => q.id)).toEqual(['crit-2', 'crit-4']);

    // Dữ liệu legacy trong critical-repair thiếu mảng criticalRepairRemainingIds -> fallback an toàn
    const legacyRepair = {
      ...base,
      currentStage: 'critical-repair',
      triageMistakeIds: ['crit-3', 'non-existent'],
      criticalRepairRemainingIds: undefined
    } as unknown as CramSession;
    const legacyResolved = resolveCriticalRepairInitialState(legacyRepair, questions, progressMap);
    expect(legacyResolved.remainingIds).toEqual(['crit-3']);
  });

  it('computeCramExamRemainingSeconds() & computeCramSessionRemainingSeconds() đóng băng chính xác khi pause và chỉ cộng 1 lần thời gian pause khi resume', () => {
    vi.useFakeTimers();
    try {
      vi.setSystemTime(new Date('2026-12-21T08:00:00.000Z'));
      const questions = makeQuestionBank();
      const base = startCramSession(makeProfile(), questions, new Map(), [], 703);

      // Bắt đầu exam-1 tại 08:00:00
      const examSession: CramSession = {
        ...advanceCramStage(base, 'exam-1'),
        activeCramExam: {
          examNumber: 1,
          startedAt: '2026-12-21T08:00:00.000Z',
          totalPausedSeconds: 0,
          answers: { 'rule-1': 1 },
          flaggedQuestionIds: ['rule-1'],
          currentIndex: 3
        }
      };

      // Làm bài 2 phút (120s) -> còn 1080s bài thi và 7080s tổng
      vi.advanceTimersByTime(120_000);
      expect(
        computeCramExamRemainingSeconds(examSession.activeCramExam!, false, 1200)
      ).toBe(1080);
      expect(computeCramSessionRemainingSeconds(examSession)).toBe(7080);

      // Pause tại 08:02:00
      const paused = pauseCramSession(examSession);
      expect(paused.isPaused).toBe(true);
      expect(paused.activeCramExam?.pausedAt).toBe('2026-12-21T08:02:00.000Z');

      // Trôi qua 10 phút trong trạng thái pause (giả lập reload khi đang pause)
      vi.advanceTimersByTime(600_000);
      expect(
        computeCramExamRemainingSeconds(paused.activeCramExam!, true, 1200)
      ).toBe(1080);
      expect(computeCramSessionRemainingSeconds(paused)).toBe(7080);

      // Resume tại 08:12:00 -> chỉ cộng 600s đúng 1 lần
      const resumed = resumeCramSession(paused);
      expect(resumed.isPaused).toBe(false);
      expect(resumed.totalPausedSeconds).toBe(600);
      expect(resumed.activeCramExam?.totalPausedSeconds).toBe(600);
      expect(resumed.activeCramExam?.pausedAt).toBeUndefined();
      expect(resumed.activeCramExam?.answers).toEqual({ 'rule-1': 1 });
      expect(resumed.activeCramExam?.flaggedQuestionIds).toEqual(['rule-1']);
      expect(resumed.activeCramExam?.currentIndex).toBe(3);

      // Ngay lúc resume vẫn đúng 1080s bài thi và 7080s tổng
      expect(
        computeCramExamRemainingSeconds(resumed.activeCramExam!, false, 1200)
      ).toBe(1080);
      expect(computeCramSessionRemainingSeconds(resumed)).toBe(7080);

      // Làm tiếp 30s -> còn 1050s bài thi và 7050s tổng
      vi.advanceTimersByTime(30_000);
      expect(
        computeCramExamRemainingSeconds(resumed.activeCramExam!, false, 1200)
      ).toBe(1050);
      expect(computeCramSessionRemainingSeconds(resumed)).toBe(7050);

      // Bảo toàn budget invariants
      expect(resumed.budget.total).toBe(7200);
      expect(resumed.budget.exam1).toBe(1200);
      expect(resumed.budget.exam2).toBe(1200);

      // Edge cases: timestamp không hợp lệ / totalPausedSeconds âm / allocatedSeconds <= 0
      expect(
        computeCramExamActiveElapsedSeconds(
          { startedAt: 'invalid-date', totalPausedSeconds: -5 },
          false
        )
      ).toBe(0);
      expect(
        computeCramExamActiveElapsedSeconds(
          { startedAt: '2026-12-21T08:00:00.000Z', totalPausedSeconds: -5, pausedAt: 'invalid' },
          true
        )
      ).toBeGreaterThanOrEqual(0);
      expect(
        computeCramExamRemainingSeconds(
          { startedAt: '2026-12-21T08:00:00.000Z', totalPausedSeconds: 0 },
          false,
          0
        )
      ).toBe(0);
      expect(
        computeCramSessionRemainingSeconds({
          deadlineAt: 'invalid',
          isPaused: false
        })
      ).toBe(0);
      expect(
        computeCramSessionRemainingSeconds({
          deadlineAt: resumed.deadlineAt,
          isPaused: true,
          pausedAt: 'invalid'
        })
      ).toBe(7050);
    } finally {
      vi.useRealTimers();
    }
  });
});
