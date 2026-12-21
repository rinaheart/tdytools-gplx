import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import questionsData from '../../../data/questions.json';
import manifestData from '../../../data/manifest.json';
import type { ExamProfile, Question } from '../../types/quiz';
import { analyzeFixedExamCoverage } from '../fixedExamCoverage';

const ALL_QUESTIONS = questionsData as Question[];
const ACTIVE_PROFILE = (manifestData.examProfiles as ExamProfile[]).find(
  p => p.id === 'B_2025_TRANSITION'
)!;

describe('analyzeFixedExamCoverage() — AUD-03 fixed exam coverage audit', () => {
  it('tính toán xác định (deterministic) và khớp tuyệt đối giữa hai lần chạy độc lập', () => {
    const run1 = analyzeFixedExamCoverage({
      profile: ACTIVE_PROFILE,
      allQuestions: ALL_QUESTIONS,
      totalExams: manifestData.fixedTrainingExams.totalExams,
      seedBase: manifestData.fixedTrainingExams.seedBase
    });
    const run2 = analyzeFixedExamCoverage({
      profile: ACTIVE_PROFILE,
      allQuestions: ALL_QUESTIONS,
      totalExams: manifestData.fixedTrainingExams.totalExams,
      seedBase: manifestData.fixedTrainingExams.seedBase
    });

    expect(run1).toEqual(run2);
  });

  it('mọi ID trong cả 18 đề mẫu đều tồn tại trong ngân hàng 600 câu, không trùng nội bộ và đạt ma trận 30 câu', () => {
    const officialIds = new Set(ALL_QUESTIONS.map(q => q.id));
    const report = analyzeFixedExamCoverage({
      profile: ACTIVE_PROFILE,
      allQuestions: ALL_QUESTIONS
    });

    expect(report.totalExams).toBe(18);
    expect(report.exams).toHaveLength(18);
    expect(report.invalidQuestionReferences).toEqual([]);
    expect(report.examsWithIntraDuplicates).toEqual([]);
    expect(report.allExamsMatrixValid).toBe(true);

    for (const exam of report.exams) {
      expect(exam.totalQuestions).toBe(30);
      expect(exam.uniqueQuestions).toBe(30);
      expect(exam.duplicateWithinExam).toBe(0);
      expect(exam.invalidQuestionIds).toEqual([]);
      expect(exam.criticalQuestionIds).toHaveLength(1);
      expect(exam.matrixValid).toBe(true);
      for (const qid of exam.questionIds) {
        expect(officialIds.has(qid)).toBe(true);
      }
      expect(exam.nonCriticalCategoryCounts).toEqual({
        rules: 8,
        culture: 1,
        drivingTechnique: 1,
        structureRepair: 1,
        signs: 9,
        scenario: 9
      });
    }
  });

  it('tái tạo chính xác độ phủ ngân hàng câu hỏi, câu điểm liệt và phân bố tần suất thực tế', () => {
    const report = analyzeFixedExamCoverage({
      profile: ACTIVE_PROFILE,
      allQuestions: ALL_QUESTIONS
    });

    // Độ phủ tổng thể
    expect(report.totalQuestions).toBe(600);
    expect(report.totalOccurrences).toBe(540);
    expect(report.uniqueCoveredCount).toBe(341);
    expect(report.uncoveredCount).toBe(259);
    expect(report.duplicateOccurrences).toBe(199);
    expect(report.coveragePercent).toBe(56.83);
    expect(report.uniqueCoveredCount + report.uncoveredCount).toBe(600);
    expect(report.uniqueCoveredCount + report.duplicateOccurrences).toBe(540);

    // Độ phủ câu điểm liệt
    expect(report.totalCriticalQuestions).toBe(60);
    expect(report.coveredCriticalCount).toBe(14);
    expect(report.uncoveredCriticalCount).toBe(46);
    expect(report.criticalCoveragePercent).toBe(23.33);
    expect(report.coveredCriticalCount + report.uncoveredCriticalCount).toBe(60);

    // Phân bố tần suất toàn bộ 600 câu và tổng số lượt xuất hiện
    expect(report.frequencyDistribution).toEqual({
      0: 259,
      1: 199,
      2: 98,
      3: 32,
      4: 11,
      5: 1
    });
    const distQuestionSum = Object.values(report.frequencyDistribution).reduce((a, b) => a + b, 0);
    const distOccurrenceSum = Object.entries(report.frequencyDistribution).reduce(
      (acc, [freq, count]) => acc + Number(freq) * count,
      0
    );
    expect(distQuestionSum).toBe(600);
    expect(distOccurrenceSum).toBe(540);

    // Phân bố tần suất câu điểm liệt (tổng 60 câu, tổng 18 lượt)
    expect(report.criticalFrequencyDistribution).toEqual({
      0: 46,
      1: 11,
      2: 2,
      3: 1
    });
    const critOccurrenceSum = Object.entries(report.criticalFrequencyDistribution).reduce(
      (acc, [freq, count]) => acc + Number(freq) * count,
      0
    );
    expect(critOccurrenceSum).toBe(18);

    // Câu xuất hiện nhiều nhất
    expect(report.maxFrequency).toBe(5);
    expect(report.highFrequencyQuestions).toHaveLength(12);
    expect(report.highFrequencyQuestions[0]).toMatchObject({
      id: 'q-116',
      count: 5,
      isCritical: false
    });
    expect(report.frequencyByQuestionId['q-58']).toBe(3);

    // Trùng lặp theo cặp đề
    expect(report.pairOverlapStats).toEqual({
      min: 0,
      max: 6,
      average: 1.76,
      totalPairs: 153
    });
  });

  it('hỗ trợ tùy biến seedBase khác mặc định khi phân tích giả lập', () => {
    const customReport = analyzeFixedExamCoverage({
      profile: ACTIVE_PROFILE,
      allQuestions: ALL_QUESTIONS,
      totalExams: 3,
      seedBase: 20001
    });

    expect(customReport.totalExams).toBe(3);
    expect(customReport.seedBase).toBe(20001);
    expect(customReport.totalOccurrences).toBe(90);
    expect(customReport.allExamsMatrixValid).toBe(true);
    expect(customReport.exams.map(e => e.seed)).toEqual([20001, 20002, 20003]);
  });

  it('copy giao diện không còn tuyên bố sai về độ phủ 100% của 18 đề mẫu cố định', () => {
    const rootDir = resolve(__dirname, '../../..');
    const examRoomSource = readFileSync(resolve(rootDir, 'src/components/ExamRoomView.tsx'), 'utf8');
    const fixedExamsSource = readFileSync(resolve(rootDir, 'src/components/FixedExamsView.tsx'), 'utf8');
    const dashboardSource = readFileSync(resolve(rootDir, 'src/components/Dashboard.tsx'), 'utf8');

    const forbiddenClaims = [
      /phủ trọn vẹn toàn bộ ngân hàng 600 câu/i,
      /đảm bảo độ bao phủ ngân hàng đề thi/i,
      /bao phủ toàn bộ 600 câu.*đề mẫu/i,
      /18 đề.*phủ đủ 600/i
    ];

    for (const source of [examRoomSource, fixedExamsSource, dashboardSource]) {
      for (const pattern of forbiddenClaims) {
        expect(source).not.toMatch(pattern);
      }
    }

    // Xác nhận UI dùng hàm tính động từ dữ liệu thật và nêu rõ không phủ toàn bộ
    expect(examRoomSource).toContain('analyzeFixedExamCoverage');
    expect(examRoomSource).toMatch(/không phủ hết/i);
    expect(fixedExamsSource).toContain('analyzeFixedExamCoverage');
    expect(fixedExamsSource).toMatch(/không bao phủ toàn bộ ngân hàng câu hỏi/i);
    expect(dashboardSource).toMatch(/không bao phủ hết 600 câu/i);
  });
});
