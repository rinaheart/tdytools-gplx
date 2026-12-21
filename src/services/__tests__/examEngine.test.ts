import { describe, it, expect, vi, afterEach } from 'vitest';
import questionsData from '../../../data/questions.json';
import manifestData from '../../../data/manifest.json';
import type {
  ActiveExamSession,
  ExamProfile,
  ExamRecord,
  Question
} from '../../types/quiz';
import {
  createSeededRandom,
  sample,
  shuffleArray,
  generateExam,
  generateFixedTrainingExam,
  evaluateExam,
  getFixedExamNumber,
  isStandardRandomExam
} from '../examEngine';

const ALL_QUESTIONS = questionsData as Question[];
const EXAM_PROFILES = manifestData.examProfiles as ExamProfile[];
const ACTIVE_PROFILE = EXAM_PROFILES.find(p => p.id === 'B_2025_TRANSITION')!;
const PLACEHOLDER_PROFILE = EXAM_PROFILES.find(p => p.id === 'B_2027_PLACEHOLDER')!;
const QUESTION_BY_ID = new Map(ALL_QUESTIONS.map(q => [q.id, q]));

/**
 * Fixture tối giản độc lập (dùng cho test biên của generateExam/evaluateExam,
 * không sao chép ngân hàng 600 câu).
 */
function makeQuestion(
  id: string,
  category: Question['category'],
  options?: { isCritical?: boolean; criticalSetId?: string; correctOptionId?: number }
): Question {
  const correctId = options?.correctOptionId ?? 1;
  return {
    id,
    questionNumber: 1,
    chapterId: 1,
    chapterName: 'Fixture',
    category,
    content: `Câu hỏi fixture ${id}`,
    contentHash: `hash-${id}`,
    options: [
      { id: 1, text: 'Đáp án 1', isCorrect: correctId === 1 },
      { id: 2, text: 'Đáp án 2', isCorrect: correctId === 2 }
    ],
    isCritical: options?.isCritical ?? false,
    criticalSetId: options?.criticalSetId,
    source: { document: 'FIXTURE', page: 1 }
  };
}

function makeMiniProfile(overrides?: Partial<ExamProfile>): ExamProfile {
  return {
    id: 'TEST_MINI_PROFILE',
    status: 'active',
    licenseClass: 'B',
    title: 'Profile kiểm thử nội bộ',
    questionBankVersionId: 'QB_FIXTURE',
    criticalSetId: 'CRIT_FIXTURE',
    effectiveFrom: '2025-01-01',
    questionCount: 4,
    durationMinutes: 10,
    passingScore: 3,
    criticalQuestionCount: 1,
    criticalMistakeFails: true,
    blueprint: [
      { id: 'S_CRIT', pool: { type: 'critical', criticalSetId: 'CRIT_FIXTURE' }, questionCount: 1 },
      { id: 'S_RULES', pool: { type: 'category', category: 'rules' }, questionCount: 2 },
      { id: 'S_SIGNS', pool: { type: 'category', category: 'signs' }, questionCount: 1 }
    ],
    ...overrides
  };
}

function makeMiniQuestions(): Question[] {
  return [
    makeQuestion('f-crit-1', 'rules', { isCritical: true, criticalSetId: 'CRIT_FIXTURE', correctOptionId: 1 }),
    makeQuestion('f-crit-2', 'signs', { isCritical: true, criticalSetId: 'CRIT_FIXTURE', correctOptionId: 2 }),
    makeQuestion('f-crit-other', 'rules', { isCritical: true, criticalSetId: 'OTHER_SET', correctOptionId: 1 }),
    makeQuestion('f-rule-1', 'rules', { correctOptionId: 1 }),
    makeQuestion('f-rule-2', 'rules', { correctOptionId: 2 }),
    makeQuestion('f-rule-3', 'rules', { correctOptionId: 1 }),
    makeQuestion('f-sign-1', 'signs', { correctOptionId: 2 }),
    makeQuestion('f-sign-2', 'signs', { correctOptionId: 1 })
  ];
}

function getCorrectOptionId(question: Question): number {
  const found = question.options.find(o => o.isCorrect);
  if (!found) throw new Error(`Fixture question ${question.id} thiếu đáp án đúng`);
  return found.id;
}

function getWrongOptionId(question: Question): number {
  const found = question.options.find(o => !o.isCorrect);
  if (!found) throw new Error(`Fixture question ${question.id} thiếu đáp án sai`);
  return found.id;
}

afterEach(() => {
  vi.useRealTimers();
});

describe('createSeededRandom()', () => {
  it('cùng seed luôn sinh chuỗi số giống hệt nhau và độc lập giữa các instance', () => {
    const rngA = createSeededRandom(10001);
    const rngB = createSeededRandom(10001);

    const seqA = Array.from({ length: 50 }, () => rngA());
    const seqB = Array.from({ length: 50 }, () => rngB());

    expect(seqA).toEqual(seqB);
  });

  it('seed khác nhau tạo ra chuỗi số khác nhau', () => {
    const rngA = createSeededRandom(10001);
    const rngB = createSeededRandom(10002);

    const seqA = Array.from({ length: 20 }, () => rngA());
    const seqB = Array.from({ length: 20 }, () => rngB());

    expect(seqA).not.toEqual(seqB);
  });

  it('mọi giá trị sinh ra nằm trong nửa khoảng [0, 1) với nhiều dạng seed', () => {
    const seeds = [0, 1, -1, -999, 10001, 20260907, 0xffffffff, 123.789];
    for (const seed of seeds) {
      const rng = createSeededRandom(seed);
      for (let i = 0; i < 1000; i++) {
        const val = rng();
        expect(Number.isFinite(val)).toBe(true);
        expect(val).toBeGreaterThanOrEqual(0);
        expect(val).toBeLessThan(1);
      }
    }
  });

  it('cắt phần thập phân của seed (Math.floor) nhất quán', () => {
    const rngInt = createSeededRandom(42);
    const rngFloat = createSeededRandom(42.99);

    expect(Array.from({ length: 10 }, () => rngInt())).toEqual(
      Array.from({ length: 10 }, () => rngFloat())
    );
  });
});

describe('sample()', () => {
  it('lấy đúng số lượng, không trùng lặp và mọi phần tử thuộc pool gốc', () => {
    const pool = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'];
    const rng = createSeededRandom(777);

    const picked = sample(pool, 5, rng);

    expect(picked).toHaveLength(5);
    expect(new Set(picked).size).toBe(5);
    for (const item of picked) {
      expect(pool).toContain(item);
    }
  });

  it('xử lý pool rỗng với count = 0 và pool khác rỗng với count = 0', () => {
    const rng = createSeededRandom(1);
    expect(sample([], 0, rng)).toEqual([]);
    expect(sample([1, 2, 3], 0, rng)).toEqual([]);
  });

  it('count bằng độ dài pool trả về toàn bộ phần tử không trùng lặp', () => {
    const pool = [10, 20, 30, 40, 50];
    const picked = sample(pool, pool.length, createSeededRandom(99));

    expect(picked).toHaveLength(pool.length);
    expect(new Set(picked)).toEqual(new Set(pool));
  });

  it('ném lỗi khi count > pool.length (bao gồm cả pool rỗng)', () => {
    const rng = createSeededRandom(1);
    expect(() => sample([], 1, rng)).toThrow(/Không đủ phần tử/);
    expect(() => sample([1, 2], 3, rng)).toThrow(/Không đủ phần tử/);
  });

  it('không làm thay đổi mảng đầu vào', () => {
    const pool = [1, 2, 3, 4, 5, 6];
    const snapshot = [...pool];

    sample(pool, 4, createSeededRandom(55));

    expect(pool).toEqual(snapshot);
  });

  it('tính xác định khi dùng cùng RNG seed', () => {
    const pool = Array.from({ length: 30 }, (_, i) => i + 1);
    const first = sample(pool, 10, createSeededRandom(2025));
    const second = sample(pool, 10, createSeededRandom(2025));

    expect(first).toEqual(second);
  });
});

describe('shuffleArray()', () => {
  it('bảo toàn số lượng và tập phần tử, không mutate mảng ban đầu', () => {
    const original = ['q-1', 'q-2', 'q-3', 'q-4', 'q-5', 'q-6', 'q-7'];
    const snapshot = [...original];

    const shuffled = shuffleArray(original, createSeededRandom(1234));

    expect(original).toEqual(snapshot);
    expect(shuffled).not.toBe(original);
    expect(shuffled).toHaveLength(original.length);
    expect(new Set(shuffled)).toEqual(new Set(original));
  });

  it('xử lý mảng rỗng và mảng 1 phần tử', () => {
    const rng = createSeededRandom(42);
    expect(shuffleArray([], rng)).toEqual([]);
    expect(shuffleArray(['only'], rng)).toEqual(['only']);
  });

  it('tính xác định với cùng seed và có thể khác nhau với seed khác nhau', () => {
    const arr = Array.from({ length: 20 }, (_, i) => i);
    const run1 = shuffleArray(arr, createSeededRandom(888));
    const run2 = shuffleArray(arr, createSeededRandom(888));
    const run3 = shuffleArray(arr, createSeededRandom(889));

    expect(run1).toEqual(run2);
    expect(run1).not.toEqual(run3);
  });
});

describe('generateExam()', () => {
  it('sinh đề đúng blueprint từ fixture mini, đúng criticalSetId và không đưa câu điểm liệt vào slot category', () => {
    const profile = makeMiniProfile();
    const pool = makeMiniQuestions();
    const poolSnapshot = [...pool];
    const qMap = new Map(pool.map(q => [q.id, q]));

    const ids = generateExam(profile, pool, 42);

    expect(pool).toEqual(poolSnapshot);
    expect(ids).toHaveLength(4);
    expect(new Set(ids).size).toBe(4);

    const chosen = ids.map(id => qMap.get(id)!);
    const criticals = chosen.filter(q => q.isCritical);
    const nonCriticals = chosen.filter(q => !q.isCritical);

    expect(criticals).toHaveLength(1);
    expect(criticals[0].criticalSetId).toBe('CRIT_FIXTURE');
    expect(ids).not.toContain('f-crit-other');
    expect(nonCriticals.filter(q => q.category === 'rules')).toHaveLength(2);
    expect(nonCriticals.filter(q => q.category === 'signs')).toHaveLength(1);
  });

  it('sinh đề 30 câu từ dữ liệu thực tế B_2025_TRANSITION khớp tuyệt đối blueprint', () => {
    const ids = generateExam(ACTIVE_PROFILE, ALL_QUESTIONS, 20260907);

    expect(ids).toHaveLength(30);
    expect(new Set(ids).size).toBe(30);

    const chosen = ids.map(id => QUESTION_BY_ID.get(id)!);
    const criticals = chosen.filter(q => q.isCritical);
    expect(criticals).toHaveLength(1);
    expect(criticals[0].criticalSetId).toBe(ACTIVE_PROFILE.criticalSetId);

    const nonCriticals = chosen.filter(q => !q.isCritical);
    const categoryCounts: Record<string, number> = {};
    for (const q of nonCriticals) {
      categoryCounts[q.category] = (categoryCounts[q.category] ?? 0) + 1;
    }

    expect(categoryCounts).toEqual({
      rules: 8,
      culture: 1,
      drivingTechnique: 1,
      structureRepair: 1,
      signs: 9,
      scenario: 9
    });
  });

  it('tính xác định khi dùng cùng seed và khác biệt khi dùng seed khác', () => {
    const first = generateExam(ACTIVE_PROFILE, ALL_QUESTIONS, 123456);
    const second = generateExam(ACTIVE_PROFILE, ALL_QUESTIONS, 123456);
    const third = generateExam(ACTIVE_PROFILE, ALL_QUESTIONS, 123457);

    expect(first).toEqual(second);
    expect(first).not.toEqual(third);
  });

  it('ném lỗi với profile placeholder hoặc thiếu blueprint', () => {
    expect(PLACEHOLDER_PROFILE.status).toBe('placeholder');
    expect(() => generateExam(PLACEHOLDER_PROFILE, ALL_QUESTIONS, 1)).toThrow(/placeholder/);

    const noBlueprint = makeMiniProfile({ blueprint: undefined });
    expect(() => generateExam(noBlueprint, makeMiniQuestions(), 1)).toThrow(/placeholder/);
  });

  it('ném lỗi khi pool điểm liệt thuộc criticalSetId không đủ câu', () => {
    const profile = makeMiniProfile();
    const withoutMatchingCritical = makeMiniQuestions().filter(
      q => !(q.isCritical && q.criticalSetId === 'CRIT_FIXTURE')
    );

    expect(() => generateExam(profile, withoutMatchingCritical, 1)).toThrow(
      /Không đủ câu điểm liệt thuộc set CRIT_FIXTURE/
    );
  });

  it('ném lỗi khi pool category (sau khi loại câu điểm liệt) không đủ câu', () => {
    const profile = makeMiniProfile();
    // Chỉ giữ 1 câu rules không điểm liệt (blueprint yêu cầu 2) + các câu rules điểm liệt
    const insufficientRules = [
      makeQuestion('c-1', 'rules', { isCritical: true, criticalSetId: 'CRIT_FIXTURE' }),
      makeQuestion('c-2', 'rules', { isCritical: true, criticalSetId: 'OTHER_SET' }),
      makeQuestion('r-1', 'rules'),
      makeQuestion('s-1', 'signs')
    ];

    expect(() => generateExam(profile, insufficientRules, 1)).toThrow(
      /Không đủ câu hỏi cho nhóm rules/
    );
  });
});

describe('generateFixedTrainingExam() & độ phủ 18 đề thực tế', () => {
  it('18 đề mẫu cố định hoàn toàn xác định và khớp seedBase 10001..10018 trong manifest', () => {
    expect(manifestData.fixedTrainingExams.totalExams).toBe(18);
    expect(manifestData.fixedTrainingExams.seedBase).toBe(10001);

    for (let examNumber = 1; examNumber <= 18; examNumber++) {
      const run1 = generateFixedTrainingExam(examNumber, ACTIVE_PROFILE, ALL_QUESTIONS);
      const run2 = generateFixedTrainingExam(examNumber, ACTIVE_PROFILE, ALL_QUESTIONS);
      const viaDirectSeed = generateExam(
        ACTIVE_PROFILE,
        ALL_QUESTIONS,
        manifestData.fixedTrainingExams.seedBase + (examNumber - 1)
      );

      expect(run1).toEqual(run2);
      expect(run1).toEqual(viaDirectSeed);
      expect(run1).toHaveLength(30);
      expect(new Set(run1).size).toBe(30);
    }
  });

  it('tái tạo độc lập phép đo độ phủ của 18 đề trên ngân hàng 600 câu hiện hành', () => {
    const allIds = ALL_QUESTIONS.map(q => q.id);
    const allCriticalIds = ALL_QUESTIONS.filter(q => q.isCritical).map(q => q.id);

    expect(allIds).toHaveLength(600);
    expect(allCriticalIds).toHaveLength(60);

    const coveredIds = new Set<string>();
    const coveredCriticalIds = new Set<string>();
    let totalSlots = 0;

    for (let examNumber = 1; examNumber <= 18; examNumber++) {
      const examIds = generateFixedTrainingExam(examNumber, ACTIVE_PROFILE, ALL_QUESTIONS);
      totalSlots += examIds.length;
      const critInExam = examIds.filter(id => QUESTION_BY_ID.get(id)?.isCritical);
      expect(critInExam).toHaveLength(1);

      for (const id of examIds) {
        coveredIds.add(id);
        if (QUESTION_BY_ID.get(id)?.isCritical) {
          coveredCriticalIds.add(id);
        }
      }
    }

    const uncoveredIds = allIds.filter(id => !coveredIds.has(id));
    const uncoveredCriticalIds = allCriticalIds.filter(id => !coveredCriticalIds.has(id));

    const questionCoverageRatio = coveredIds.size / allIds.length;
    const criticalCoverageRatio = coveredCriticalIds.size / allCriticalIds.length;

    // Bất biến toán học & tính nhất quán tập hợp
    expect(totalSlots).toBe(540);
    expect(coveredIds.size).toBeLessThanOrEqual(totalSlots);
    expect(coveredIds.size).toBeGreaterThan(0);
    expect(coveredIds.size + uncoveredIds.length).toBe(600);
    expect(coveredIds.size).toBeLessThan(600); // 18 * 30 = 540 < 600: không thể phủ trọn 600 câu

    expect(coveredCriticalIds.size).toBeLessThanOrEqual(18);
    expect(coveredCriticalIds.size).toBeGreaterThan(0);
    expect(coveredCriticalIds.size + uncoveredCriticalIds.length).toBe(60);
    expect(coveredCriticalIds.size).toBeLessThan(60); // tối đa 18 câu điểm liệt qua 18 đề

    // Xác nhận phép đo độ phủ tỷ lệ nằm trong khoảng hợp lệ
    expect(questionCoverageRatio).toBeGreaterThan(0);
    expect(questionCoverageRatio).toBeLessThan(1);
    expect(criticalCoverageRatio).toBeGreaterThan(0);
    expect(criticalCoverageRatio).toBeLessThan(1);
  });
});

describe('evaluateExam()', () => {
  function buildSessionFromQuestions(
    examId: string,
    questionIds: string[],
    answers: Record<string, number | undefined>,
    overrides?: Partial<ActiveExamSession>
  ): ActiveExamSession {
    return {
      examId,
      profileId: ACTIVE_PROFILE.id,
      title: 'Đề thi kiểm thử',
      questionBankVersionId: ACTIVE_PROFILE.questionBankVersionId,
      questionIds,
      startedAt: '2026-12-20T10:00:00.000Z',
      allocatedDurationSeconds: ACTIVE_PROFILE.durationMinutes * 60,
      answers,
      isSubmitted: true,
      ...overrides
    };
  }

  it('thống kê chính xác câu đúng, sai, bỏ trống, điểm số, thời gian và profileSnapshot', () => {
    const qIds = generateExam(ACTIVE_PROFILE, ALL_QUESTIONS, 10001);
    const critId = qIds.find(id => QUESTION_BY_ID.get(id)!.isCritical)!;
    const nonCritIds = qIds.filter(id => id !== critId);

    const answers: Record<string, number | undefined> = {};
    // Câu điểm liệt đúng
    answers[critId] = getCorrectOptionId(QUESTION_BY_ID.get(critId)!);
    // 26 câu thường đúng (tổng 27 đúng -> đạt)
    for (let i = 0; i < 26; i++) {
      const q = QUESTION_BY_ID.get(nonCritIds[i])!;
      answers[q.id] = getCorrectOptionId(q);
    }
    // 2 câu thường sai
    for (let i = 26; i < 28; i++) {
      const q = QUESTION_BY_ID.get(nonCritIds[i])!;
      answers[q.id] = getWrongOptionId(q);
    }
    // 1 câu còn lại bỏ trống (không có trong answers)

    const session = buildSessionFromQuestions('exam-pass-27', qIds, answers);
    const record = evaluateExam(
      session,
      ACTIVE_PROFILE,
      ALL_QUESTIONS,
      '2026-12-20T10:12:35.900Z'
    );

    expect(record.id).toBe('exam-pass-27');
    expect(record.profileId).toBe(ACTIVE_PROFILE.id);
    expect(record.questionBankVersionId).toBe(ACTIVE_PROFILE.questionBankVersionId);
    expect(record.totalQuestions).toBe(30);
    expect(record.correctCount).toBe(27);
    expect(record.incorrectCount).toBe(2);
    expect(record.unansweredCount).toBe(1);
    expect(record.score).toBe(27);
    expect(record.hasCriticalMistake).toBe(false);
    expect(record.criticalQuestionId).toBe(critId);
    expect(record.passed).toBe(true);
    expect(record.actualDurationSeconds).toBe(755); // floor(755.9)
    expect(record.answers[critId]).toEqual({
      selectedOptionId: answers[critId],
      isCorrect: true,
      isCritical: true
    });
    expect(record.answers[nonCritIds[28]]).toEqual({
      selectedOptionId: undefined,
      isCorrect: false,
      isCritical: false
    });

    expect(record.profileSnapshot).toEqual({
      questionCount: ACTIVE_PROFILE.questionCount,
      durationMinutes: ACTIVE_PROFILE.durationMinutes,
      passingScore: ACTIVE_PROFILE.passingScore,
      criticalQuestionCount: ACTIVE_PROFILE.criticalQuestionCount,
      criticalMistakeFails: ACTIVE_PROFILE.criticalMistakeFails,
      blueprint: ACTIVE_PROFILE.blueprint
    });
  });

  it('trượt khi điểm < passingScore dù đúng câu điểm liệt (26/30)', () => {
    const qIds = generateExam(ACTIVE_PROFILE, ALL_QUESTIONS, 10002);
    const critId = qIds.find(id => QUESTION_BY_ID.get(id)!.isCritical)!;
    const nonCritIds = qIds.filter(id => id !== critId);

    const answers: Record<string, number | undefined> = {
      [critId]: getCorrectOptionId(QUESTION_BY_ID.get(critId)!)
    };
    for (let i = 0; i < 25; i++) {
      answers[nonCritIds[i]] = getCorrectOptionId(QUESTION_BY_ID.get(nonCritIds[i])!);
    }
    for (let i = 25; i < nonCritIds.length; i++) {
      answers[nonCritIds[i]] = getWrongOptionId(QUESTION_BY_ID.get(nonCritIds[i])!);
    }

    const record = evaluateExam(
      buildSessionFromQuestions('exam-fail-26', qIds, answers),
      ACTIVE_PROFILE,
      ALL_QUESTIONS,
      '2026-12-20T10:05:00.000Z'
    );

    expect(record.score).toBe(26);
    expect(record.hasCriticalMistake).toBe(false);
    expect(record.passed).toBe(false);
  });

  it('xác định sai câu điểm liệt (29/30 nhưng sai câu điểm liệt => trượt)', () => {
    const qIds = generateExam(ACTIVE_PROFILE, ALL_QUESTIONS, 10003);
    const critId = qIds.find(id => QUESTION_BY_ID.get(id)!.isCritical)!;
    const answers: Record<string, number | undefined> = {};

    for (const id of qIds) {
      const q = QUESTION_BY_ID.get(id)!;
      answers[id] = id === critId ? getWrongOptionId(q) : getCorrectOptionId(q);
    }

    const record = evaluateExam(
      buildSessionFromQuestions('exam-crit-wrong', qIds, answers),
      ACTIVE_PROFILE,
      ALL_QUESTIONS,
      '2026-12-20T10:08:00.000Z'
    );

    expect(record.score).toBe(29);
    expect(record.incorrectCount).toBe(1);
    expect(record.unansweredCount).toBe(0);
    expect(record.hasCriticalMistake).toBe(true);
    expect(record.criticalQuestionId).toBe(critId);
    expect(record.passed).toBe(false);
  });

  it('xác định bỏ trống câu điểm liệt (29/30 nhưng bỏ trống câu điểm liệt => trượt)', () => {
    const qIds = generateExam(ACTIVE_PROFILE, ALL_QUESTIONS, 10004);
    const critId = qIds.find(id => QUESTION_BY_ID.get(id)!.isCritical)!;
    const answers: Record<string, number | undefined> = {};

    for (const id of qIds) {
      if (id === critId) continue;
      answers[id] = getCorrectOptionId(QUESTION_BY_ID.get(id)!);
    }

    const record = evaluateExam(
      buildSessionFromQuestions('exam-crit-blank', qIds, answers),
      ACTIVE_PROFILE,
      ALL_QUESTIONS,
      '2026-12-20T10:09:00.000Z'
    );

    expect(record.score).toBe(29);
    expect(record.incorrectCount).toBe(0);
    expect(record.unansweredCount).toBe(1);
    expect(record.hasCriticalMistake).toBe(true);
    expect(record.criticalQuestionId).toBe(critId);
    expect(record.passed).toBe(false);
    expect(record.answers[critId]).toEqual({
      selectedOptionId: undefined,
      isCorrect: false,
      isCritical: true
    });
  });

  it('kẹp actualDurationSeconds về 0 nếu completedAt nhỏ hơn startedAt và dùng thời gian hiện tại khi bỏ trống completedAtIso', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-20T10:03:20.000Z'));

    const qIds = generateExam(ACTIVE_PROFILE, ALL_QUESTIONS, 10005);
    const session = buildSessionFromQuestions('exam-clock', qIds, {});

    const negativeDurationRecord = evaluateExam(
      session,
      ACTIVE_PROFILE,
      ALL_QUESTIONS,
      '2026-12-20T09:59:00.000Z'
    );
    expect(negativeDurationRecord.actualDurationSeconds).toBe(0);

    const defaultNowRecord = evaluateExam(session, ACTIVE_PROFILE, ALL_QUESTIONS);
    expect(defaultNowRecord.completedAt).toBe('2026-12-20T10:03:20.000Z');
    expect(defaultNowRecord.actualDurationSeconds).toBe(200);
  });

  it('xử lý dữ liệu không đầy đủ: bỏ qua questionId không tồn tại trong allQuestions nhưng giữ nguyên totalQuestions', () => {
    const miniQuestions = makeMiniQuestions();
    const miniProfile = makeMiniProfile();
    const session: ActiveExamSession = {
      examId: 'exam-incomplete',
      profileId: miniProfile.id,
      title: 'Thiếu dữ liệu',
      questionBankVersionId: miniProfile.questionBankVersionId,
      questionIds: ['f-rule-1', 'q-missing-999', 'f-sign-1'],
      startedAt: '2026-12-20T10:00:00.000Z',
      allocatedDurationSeconds: 600,
      answers: {
        'f-rule-1': 1,
        'f-sign-1': undefined
      },
      isSubmitted: true
    };

    const record = evaluateExam(session, miniProfile, miniQuestions, '2026-12-20T10:01:00.000Z');

    expect(record.totalQuestions).toBe(3);
    expect(record.correctCount).toBe(1);
    expect(record.incorrectCount).toBe(0);
    expect(record.unansweredCount).toBe(1);
    expect(record.answers['q-missing-999']).toBeUndefined();
    expect(record.passed).toBe(false);
  });

  it('xử lý profile thiếu blueprint trong profileSnapshot bằng mảng rỗng', () => {
    const miniProfile = makeMiniProfile({ blueprint: undefined });
    const session: ActiveExamSession = {
      examId: 'exam-no-bp',
      profileId: miniProfile.id,
      title: 'Không có blueprint',
      questionBankVersionId: miniProfile.questionBankVersionId,
      questionIds: ['f-rule-1'],
      startedAt: '2026-12-20T10:00:00.000Z',
      allocatedDurationSeconds: 600,
      answers: { 'f-rule-1': 1 },
      isSubmitted: true
    };

    const record = evaluateExam(session, miniProfile, makeMiniQuestions(), '2026-12-20T10:00:30.000Z');
    expect(record.profileSnapshot.blueprint).toEqual([]);
  });

  it('[AUD-07] tôn trọng profile.criticalMistakeFails = false khi đủ điểm nhưng vẫn giữ hasCriticalMistake = true', () => {
    const profileWithFlagFalse = makeMiniProfile({
      criticalMistakeFails: false,
      passingScore: 3
    });
    const miniQuestions = makeMiniQuestions();
    const session: ActiveExamSession = {
      examId: 'exam-aud07-flag-false-pass',
      profileId: profileWithFlagFalse.id,
      title: 'AUD-07 criticalMistakeFails=false đủ điểm',
      questionBankVersionId: profileWithFlagFalse.questionBankVersionId,
      questionIds: ['f-crit-1', 'f-rule-1', 'f-rule-2', 'f-sign-1'],
      startedAt: '2026-12-20T10:00:00.000Z',
      allocatedDurationSeconds: 600,
      answers: {
        'f-crit-1': 2, // Sai câu điểm liệt (đáp án đúng là 1)
        'f-rule-1': 1, // Đúng
        'f-rule-2': 2, // Đúng
        'f-sign-1': 2  // Đúng => score = 3 >= passingScore (3)
      },
      isSubmitted: true
    };

    const record = evaluateExam(
      session,
      profileWithFlagFalse,
      miniQuestions,
      '2026-12-20T10:02:00.000Z'
    );

    expect(record.score).toBe(3);
    expect(record.hasCriticalMistake).toBe(true);
    expect(record.profileSnapshot.criticalMistakeFails).toBe(false);
    expect(record.passed).toBe(true);
  });

  it('[AUD-07] vẫn đánh trượt khi profile.criticalMistakeFails = false nhưng điểm < passingScore', () => {
    const profileWithFlagFalse = makeMiniProfile({
      criticalMistakeFails: false,
      passingScore: 3
    });
    const session: ActiveExamSession = {
      examId: 'exam-aud07-flag-false-fail-score',
      profileId: profileWithFlagFalse.id,
      title: 'AUD-07 criticalMistakeFails=false thiếu điểm',
      questionBankVersionId: profileWithFlagFalse.questionBankVersionId,
      questionIds: ['f-crit-1', 'f-rule-1', 'f-rule-2', 'f-sign-1'],
      startedAt: '2026-12-20T10:00:00.000Z',
      allocatedDurationSeconds: 600,
      answers: {
        'f-crit-1': 2, // Sai điểm liệt
        'f-rule-1': 1, // Đúng
        'f-rule-2': 2, // Đúng
        'f-sign-1': 1  // Sai => score = 2 < passingScore (3)
      },
      isSubmitted: true
    };

    const record = evaluateExam(
      session,
      profileWithFlagFalse,
      makeMiniQuestions(),
      '2026-12-20T10:02:00.000Z'
    );

    expect(record.score).toBe(2);
    expect(record.hasCriticalMistake).toBe(true);
    expect(record.profileSnapshot.criticalMistakeFails).toBe(false);
    expect(record.passed).toBe(false);
  });

  it('[AUD-07] mặc định criticalMistakeFails = true nếu profile legacy thiếu cờ này, và profile B_2025_TRANSITION không đổi', () => {
    const legacyProfile = makeMiniProfile({
      passingScore: 3
    }) as Omit<ExamProfile, 'criticalMistakeFails'> & { criticalMistakeFails?: boolean };
    delete legacyProfile.criticalMistakeFails;

    const session: ActiveExamSession = {
      examId: 'exam-aud07-legacy-undefined',
      profileId: legacyProfile.id,
      title: 'AUD-07 legacy profile thiếu criticalMistakeFails',
      questionBankVersionId: legacyProfile.questionBankVersionId,
      questionIds: ['f-crit-1', 'f-rule-1', 'f-rule-2', 'f-sign-1'],
      startedAt: '2026-12-20T10:00:00.000Z',
      allocatedDurationSeconds: 600,
      answers: {
        // Bỏ trống câu điểm liệt f-crit-1
        'f-rule-1': 1,
        'f-rule-2': 2,
        'f-sign-1': 2
      },
      isSubmitted: true
    };

    const record = evaluateExam(
      session,
      legacyProfile as ExamProfile,
      makeMiniQuestions(),
      '2026-12-20T10:02:00.000Z'
    );

    expect(record.score).toBe(3);
    expect(record.hasCriticalMistake).toBe(true);
    expect(record.profileSnapshot.criticalMistakeFails).toBe(true);
    expect(record.passed).toBe(false);

    // Xác nhận profile chính thức B_2025_TRANSITION không bị thay đổi
    expect(ACTIVE_PROFILE.id).toBe('B_2025_TRANSITION');
    expect(ACTIVE_PROFILE.criticalMistakeFails).toBe(true);
    expect(ACTIVE_PROFILE.passingScore).toBe(27);
    expect(ACTIVE_PROFILE.questionCount).toBe(30);
  });
});

describe('getFixedExamNumber() & isStandardRandomExam()', () => {
  it('nhận diện số đề mẫu từ fixedExamNumber (1..18) hoặc fallback theo title cũ', () => {
    expect(getFixedExamNumber({ fixedExamNumber: 5, title: 'Bất kỳ' })).toBe(5);
    expect(getFixedExamNumber({ fixedExamNumber: 0, title: 'Đề luyện chuẩn số 12/18' })).toBe(12);
    expect(getFixedExamNumber({ fixedExamNumber: 19, title: 'Đề ngẫu nhiên' })).toBeNull();
    expect(getFixedExamNumber({ title: 'Đề luyện chuẩn số 18/18 - Hạng B' })).toBe(18);
    expect(getFixedExamNumber({ title: 'Đề thi thử ngẫu nhiên' })).toBeNull();
  });

  it('loại trừ cram-120, examType=fixed và đề mẫu khỏi isStandardRandomExam()', () => {
    const base = {
      id: 'rec-1',
      profileId: ACTIVE_PROFILE.id,
      title: 'Thi thử ngẫu nhiên',
      questionBankVersionId: ACTIVE_PROFILE.questionBankVersionId,
      profileSnapshot: {
        questionCount: 30,
        durationMinutes: 20,
        passingScore: 27,
        blueprint: []
      },
      questionIds: [],
      generatedAt: '2026-12-20T10:00:00.000Z',
      startedAt: '2026-12-20T10:00:00.000Z',
      completedAt: '2026-12-20T10:05:00.000Z',
      allocatedDurationSeconds: 1200,
      actualDurationSeconds: 300,
      score: 28,
      totalQuestions: 30,
      correctCount: 28,
      incorrectCount: 2,
      unansweredCount: 0,
      passed: true,
      hasCriticalMistake: false,
      answers: {}
    } satisfies ExamRecord;

    expect(isStandardRandomExam(base)).toBe(true);
    expect(isStandardRandomExam({ ...base, mode: 'cram-120' })).toBe(false);
    expect(isStandardRandomExam({ ...base, examType: 'fixed' })).toBe(false);
    expect(isStandardRandomExam({ ...base, fixedExamNumber: 3 })).toBe(false);
    expect(isStandardRandomExam({ ...base, title: 'Đề luyện chuẩn số 7/18' })).toBe(false);
  });
});
