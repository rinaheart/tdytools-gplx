import type { ExamProfile, Question } from '../types/quiz';
import { generateExam, generateFixedTrainingExam } from '../services/examEngine';

export interface FixedExamItemSummary {
  examNumber: number;
  code: string;
  seed: number;
  questionIds: string[];
  totalQuestions: number;
  uniqueQuestions: number;
  duplicateWithinExam: number;
  invalidQuestionIds: string[];
  criticalQuestionIds: string[];
  nonCriticalCategoryCounts: Record<string, number>;
  matrixValid: boolean;
}

export interface FixedExamCoverageReport {
  totalExams: number;
  seedBase: number;
  questionsPerExam: number;
  totalOccurrences: number;
  totalQuestions: number;
  totalCriticalQuestions: number;
  uniqueCoveredCount: number;
  uniqueCoveredIds: string[];
  uncoveredCount: number;
  uncoveredIds: string[];
  duplicateOccurrences: number;
  coveragePercent: number;
  coveredCriticalCount: number;
  coveredCriticalIds: string[];
  uncoveredCriticalCount: number;
  uncoveredCriticalIds: string[];
  criticalCoveragePercent: number;
  allExamsMatrixValid: boolean;
  invalidQuestionReferences: Array<{ examNumber: number; invalidIds: string[] }>;
  examsWithIntraDuplicates: number[];
  frequencyByQuestionId: Record<string, number>;
  frequencyDistribution: Record<number, number>;
  criticalFrequencyDistribution: Record<number, number>;
  maxFrequency: number;
  highFrequencyQuestions: Array<{
    id: string;
    questionNumber: number;
    category: Question['category'];
    isCritical: boolean;
    count: number;
  }>;
  pairOverlapStats: {
    min: number;
    max: number;
    average: number;
    totalPairs: number;
  };
  exams: FixedExamItemSummary[];
}

export const DEFAULT_FIXED_EXAM_COUNT = 18;
export const DEFAULT_FIXED_EXAM_SEED_BASE = 10001;

function roundTwoDecimals(value: number): number {
  return Math.round(value * 100) / 100;
}

/**
 * Phân tích độ phủ ngân hàng câu hỏi và tính hợp lệ ma trận của bộ đề mẫu cố định.
 * Hàm thuần, chỉ đọc dữ liệu hiện hành và không thay đổi thuật toán sinh đề hoặc chấm điểm.
 */
export function analyzeFixedExamCoverage(params: {
  profile: ExamProfile;
  allQuestions: readonly Question[];
  totalExams?: number;
  seedBase?: number;
}): FixedExamCoverageReport {
  const { profile, allQuestions } = params;
  const totalExams = params.totalExams ?? DEFAULT_FIXED_EXAM_COUNT;
  const seedBase = params.seedBase ?? DEFAULT_FIXED_EXAM_SEED_BASE;

  const mutableQuestions = [...allQuestions];
  const questionById = new Map<string, Question>();
  for (const q of allQuestions) {
    questionById.set(q.id, q);
  }

  const expectedNonCriticalCounts: Record<string, number> = {};
  let expectedCriticalCount = 0;
  let requiredCriticalSetId = profile.criticalSetId;

  for (const slot of profile.blueprint ?? []) {
    if (slot.pool.type === 'critical') {
      expectedCriticalCount += slot.questionCount;
      requiredCriticalSetId = slot.pool.criticalSetId;
    } else if (slot.pool.type === 'category') {
      expectedNonCriticalCounts[slot.pool.category] =
        (expectedNonCriticalCounts[slot.pool.category] ?? 0) + slot.questionCount;
    }
  }

  const frequencyMap = new Map<string, number>();
  const exams: FixedExamItemSummary[] = [];
  const examSets: Array<Set<string>> = [];
  const invalidQuestionReferences: Array<{ examNumber: number; invalidIds: string[] }> = [];
  const examsWithIntraDuplicates: number[] = [];

  for (let examNumber = 1; examNumber <= totalExams; examNumber++) {
    const seed = seedBase + (examNumber - 1);
    const questionIds =
      seedBase === DEFAULT_FIXED_EXAM_SEED_BASE
        ? generateFixedTrainingExam(examNumber, profile, mutableQuestions)
        : generateExam(profile, mutableQuestions, seed);

    const uniqueSet = new Set(questionIds);
    examSets.push(uniqueSet);

    const duplicateWithinExam = questionIds.length - uniqueSet.size;
    if (duplicateWithinExam > 0) {
      examsWithIntraDuplicates.push(examNumber);
    }

    const invalidQuestionIds: string[] = [];
    const criticalQuestionIds: string[] = [];
    const nonCriticalCategoryCounts: Record<string, number> = {};

    for (const qid of questionIds) {
      const q = questionById.get(qid);
      if (!q) {
        invalidQuestionIds.push(qid);
        continue;
      }
      frequencyMap.set(qid, (frequencyMap.get(qid) ?? 0) + 1);
      if (q.isCritical) {
        criticalQuestionIds.push(qid);
      } else {
        nonCriticalCategoryCounts[q.category] =
          (nonCriticalCategoryCounts[q.category] ?? 0) + 1;
      }
    }

    if (invalidQuestionIds.length > 0) {
      invalidQuestionReferences.push({ examNumber, invalidIds: invalidQuestionIds });
    }

    const criticalValid =
      criticalQuestionIds.length === expectedCriticalCount &&
      criticalQuestionIds.every(id => {
        const q = questionById.get(id);
        return q !== undefined && (!requiredCriticalSetId || q.criticalSetId === requiredCriticalSetId);
      });

    const categoriesValid =
      Object.entries(expectedNonCriticalCounts).every(
        ([category, expected]) => (nonCriticalCategoryCounts[category] ?? 0) === expected
      ) &&
      Object.keys(nonCriticalCategoryCounts).every(
        category => category in expectedNonCriticalCounts
      );

    const matrixValid =
      questionIds.length === profile.questionCount &&
      duplicateWithinExam === 0 &&
      invalidQuestionIds.length === 0 &&
      criticalValid &&
      categoriesValid;

    exams.push({
      examNumber,
      code: `B-TRAIN-${String(examNumber).padStart(3, '0')}`,
      seed,
      questionIds,
      totalQuestions: questionIds.length,
      uniqueQuestions: uniqueSet.size,
      duplicateWithinExam,
      invalidQuestionIds,
      criticalQuestionIds,
      nonCriticalCategoryCounts,
      matrixValid
    });
  }

  const frequencyByQuestionId: Record<string, number> = {};
  const frequencyDistribution: Record<number, number> = {};
  const criticalFrequencyDistribution: Record<number, number> = {};

  const uniqueCoveredIds: string[] = [];
  const uncoveredIds: string[] = [];
  const coveredCriticalIds: string[] = [];
  const uncoveredCriticalIds: string[] = [];

  let totalCriticalQuestions = 0;
  let maxFrequency = 0;

  for (const q of allQuestions) {
    const count = frequencyMap.get(q.id) ?? 0;
    frequencyByQuestionId[q.id] = count;
    frequencyDistribution[count] = (frequencyDistribution[count] ?? 0) + 1;

    if (count > maxFrequency) {
      maxFrequency = count;
    }

    if (count > 0) {
      uniqueCoveredIds.push(q.id);
    } else {
      uncoveredIds.push(q.id);
    }

    if (q.isCritical) {
      totalCriticalQuestions++;
      criticalFrequencyDistribution[count] = (criticalFrequencyDistribution[count] ?? 0) + 1;
      if (count > 0) {
        coveredCriticalIds.push(q.id);
      } else {
        uncoveredCriticalIds.push(q.id);
      }
    }
  }

  const highFrequencyQuestions = allQuestions
    .map(q => ({
      id: q.id,
      questionNumber: q.questionNumber,
      category: q.category,
      isCritical: q.isCritical,
      count: frequencyMap.get(q.id) ?? 0
    }))
    .filter(item => item.count >= 4)
    .sort((a, b) => b.count - a.count || a.questionNumber - b.questionNumber);

  let overlapMin = Number.POSITIVE_INFINITY;
  let overlapMax = 0;
  let overlapSum = 0;
  let totalPairs = 0;

  for (let i = 0; i < examSets.length; i++) {
    for (let j = i + 1; j < examSets.length; j++) {
      let overlap = 0;
      for (const id of examSets[i]) {
        if (examSets[j].has(id)) overlap++;
      }
      if (overlap < overlapMin) overlapMin = overlap;
      if (overlap > overlapMax) overlapMax = overlap;
      overlapSum += overlap;
      totalPairs++;
    }
  }

  const totalOccurrences = exams.reduce((acc, e) => acc + e.totalQuestions, 0);
  const totalQuestions = allQuestions.length;
  const uniqueCoveredCount = uniqueCoveredIds.length;
  const coveredCriticalCount = coveredCriticalIds.length;

  return {
    totalExams,
    seedBase,
    questionsPerExam: profile.questionCount,
    totalOccurrences,
    totalQuestions,
    totalCriticalQuestions,
    uniqueCoveredCount,
    uniqueCoveredIds,
    uncoveredCount: uncoveredIds.length,
    uncoveredIds,
    duplicateOccurrences: totalOccurrences - uniqueCoveredCount,
    coveragePercent: totalQuestions > 0 ? roundTwoDecimals((uniqueCoveredCount / totalQuestions) * 100) : 0,
    coveredCriticalCount,
    coveredCriticalIds,
    uncoveredCriticalCount: uncoveredCriticalIds.length,
    uncoveredCriticalIds,
    criticalCoveragePercent:
      totalCriticalQuestions > 0
        ? roundTwoDecimals((coveredCriticalCount / totalCriticalQuestions) * 100)
        : 0,
    allExamsMatrixValid: exams.every(e => e.matrixValid),
    invalidQuestionReferences,
    examsWithIntraDuplicates,
    frequencyByQuestionId,
    frequencyDistribution,
    criticalFrequencyDistribution,
    maxFrequency,
    highFrequencyQuestions,
    pairOverlapStats: {
      min: totalPairs > 0 ? overlapMin : 0,
      max: overlapMax,
      average: totalPairs > 0 ? roundTwoDecimals(overlapSum / totalPairs) : 0,
      totalPairs
    },
    exams
  };
}
