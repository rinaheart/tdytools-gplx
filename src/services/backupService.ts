import type {
  ActivityMode,
  AttemptRecord,
  BackupData,
  ExamBlueprintSlot,
  ExamRecord,
  ProfileSnapshot,
  Question,
  QuestionStatus,
  UserProgressItem
} from '../types/quiz';
import type {
  CramActiveExamDraft,
  CramBaseline,
  CramBudget,
  CramReadinessLevel,
  CramReadinessResult,
  CramSession,
  CramSessionStatus,
  CramStage
} from '../types/cram';
import { db } from '../db/dexie';
import { formatStorageErrorMessage } from '../utils/storageError';

export const MAX_BACKUP_FILE_BYTES = 5 * 1024 * 1024; // 5 MiB
export const BACKUP_APP_VERSION = '1.3.0';

const DANGEROUS_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

const VALID_QUESTION_STATUSES = new Set<QuestionStatus>([
  'unseen',
  'learning',
  'review',
  'mastered'
]);

const VALID_CATEGORIES = new Set<Question['category']>([
  'rules',
  'culture',
  'drivingTechnique',
  'structureRepair',
  'signs',
  'scenario'
]);

const VALID_ACTIVITY_MODES = new Set<ActivityMode>([
  'practice',
  'critical-review',
  'exam',
  'cram-120'
]);

const VALID_CRAM_STATUSES = new Set<CramSessionStatus>([
  'active',
  'completed',
  'expired',
  'abandoned'
]);

const VALID_CRAM_STAGES = new Set<CramStage>([
  'critical-triage',
  'critical-repair',
  'exam-1',
  'analysis',
  'weakness-sprint',
  'exam-2',
  'final-check'
]);

const VALID_READINESS_LEVELS = new Set<CramReadinessLevel>([
  'not-ready',
  'borderline',
  'good',
  'high'
]);

export interface SanitizedBackupPayload {
  schemaVersion: 1 | 2;
  progress: UserProgressItem[];
  examHistory: ExamRecord[];
  attempts: AttemptRecord[];
  cramSessions: CramSession[];
  darkMode?: boolean;
}

export type BackupValidationResult =
  | { valid: true; data: SanitizedBackupPayload }
  | { valid: false; message: string };

export type BackupFileCheckResult =
  | { valid: true }
  | { valid: false; message: string };

export interface ImportBackupResult {
  success: boolean;
  message: string;
  darkMode?: boolean;
  counts?: {
    progress: number;
    examHistory: number;
    attempts: number;
    cramSessions: number;
  };
}

class BackupValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'BackupValidationError';
  }
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return false;
  }
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0;
}

function isNonNegativeInt(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0;
}

function isPositiveInt(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value > 0;
}

function isFiniteInt(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && Number.isFinite(value);
}

function isValidTimestamp(value: unknown): value is string {
  if (typeof value !== 'string' || value.trim().length === 0) return false;
  const ms = Date.parse(value);
  return Number.isFinite(ms);
}

function assertNoDangerousKeys(node: unknown, path: string): void {
  if (Array.isArray(node)) {
    for (let i = 0; i < node.length; i++) {
      assertNoDangerousKeys(node[i], `${path}[${i}]`);
    }
    return;
  }
  if (typeof node === 'object' && node !== null) {
    for (const key of Object.keys(node)) {
      if (DANGEROUS_KEYS.has(key)) {
        throw new BackupValidationError(
          `File sao lưu chứa khóa không an toàn "${key}" tại "${path}".`
        );
      }
      assertNoDangerousKeys((node as Record<string, unknown>)[key], `${path}.${key}`);
    }
  }
}

function validateQuestionIdArray(
  value: unknown,
  fieldPath: string,
  questionMap: Map<string, Question>,
  options?: { allowEmpty?: boolean; requireUnique?: boolean }
): string[] {
  if (!Array.isArray(value)) {
    throw new BackupValidationError(`Trường "${fieldPath}" phải là danh sách mã câu hỏi.`);
  }
  if (options?.allowEmpty === false && value.length === 0) {
    throw new BackupValidationError(`Trường "${fieldPath}" không được rỗng.`);
  }

  const seen = new Set<string>();
  const out: string[] = [];
  for (let i = 0; i < value.length; i++) {
    const id = value[i];
    if (!isNonEmptyString(id) || !questionMap.has(id)) {
      throw new BackupValidationError(
        `Mã câu hỏi không tồn tại trong ngân hàng 600 câu tại "${fieldPath}[${i}]".`
      );
    }
    if (options?.requireUnique && seen.has(id)) {
      throw new BackupValidationError(
        `Phát hiện mã câu hỏi trùng lặp "${id}" tại "${fieldPath}[${i}]".`
      );
    }
    seen.add(id);
    out.push(id);
  }
  return out;
}

function sanitizeBlueprintSlot(raw: unknown, path: string): ExamBlueprintSlot {
  if (!isPlainObject(raw)) {
    throw new BackupValidationError(`Cấu trúc "${path}" phải là object hợp lệ.`);
  }
  if (!isNonEmptyString(raw.id)) {
    throw new BackupValidationError(`Thiếu hoặc sai "${path}.id".`);
  }
  if (!isNonNegativeInt(raw.questionCount)) {
    throw new BackupValidationError(`"${path}.questionCount" phải là số nguyên không âm.`);
  }
  if (!isPlainObject(raw.pool)) {
    throw new BackupValidationError(`"${path}.pool" phải là object hợp lệ.`);
  }

  if (raw.pool.type === 'category') {
    if (
      typeof raw.pool.category !== 'string' ||
      !VALID_CATEGORIES.has(raw.pool.category as Question['category'])
    ) {
      throw new BackupValidationError(`"${path}.pool.category" không hợp lệ.`);
    }
    return {
      id: raw.id,
      questionCount: raw.questionCount,
      pool: {
        type: 'category',
        category: raw.pool.category as Question['category']
      }
    };
  }

  if (raw.pool.type === 'critical') {
    if (!isNonEmptyString(raw.pool.criticalSetId)) {
      throw new BackupValidationError(`"${path}.pool.criticalSetId" không hợp lệ.`);
    }
    return {
      id: raw.id,
      questionCount: raw.questionCount,
      pool: {
        type: 'critical',
        criticalSetId: raw.pool.criticalSetId
      }
    };
  }

  throw new BackupValidationError(`"${path}.pool.type" không hợp lệ.`);
}

function sanitizeProfileSnapshot(raw: unknown, path: string): ProfileSnapshot {
  if (!isPlainObject(raw)) {
    throw new BackupValidationError(`"${path}" phải là object hợp lệ.`);
  }
  if (!isPositiveInt(raw.questionCount)) {
    throw new BackupValidationError(`"${path}.questionCount" phải là số nguyên dương.`);
  }
  if (!isPositiveInt(raw.durationMinutes)) {
    throw new BackupValidationError(`"${path}.durationMinutes" phải là số nguyên dương.`);
  }
  if (!isNonNegativeInt(raw.passingScore) || raw.passingScore > raw.questionCount) {
    throw new BackupValidationError(
      `"${path}.passingScore" phải là số nguyên từ 0 đến ${raw.questionCount}.`
    );
  }
  if (raw.criticalQuestionCount !== undefined && !isNonNegativeInt(raw.criticalQuestionCount)) {
    throw new BackupValidationError(`"${path}.criticalQuestionCount" phải là số nguyên không âm.`);
  }
  if (raw.criticalMistakeFails !== undefined && typeof raw.criticalMistakeFails !== 'boolean') {
    throw new BackupValidationError(`"${path}.criticalMistakeFails" phải là giá trị boolean.`);
  }
  if (!Array.isArray(raw.blueprint)) {
    throw new BackupValidationError(`"${path}.blueprint" phải là mảng.`);
  }

  const blueprint = raw.blueprint.map((slot, idx) =>
    sanitizeBlueprintSlot(slot, `${path}.blueprint[${idx}]`)
  );

  const snapshot: ProfileSnapshot = {
    questionCount: raw.questionCount,
    durationMinutes: raw.durationMinutes,
    passingScore: raw.passingScore,
    blueprint
  };

  if (raw.criticalQuestionCount !== undefined) {
    snapshot.criticalQuestionCount = raw.criticalQuestionCount;
  }
  if (raw.criticalMistakeFails !== undefined) {
    snapshot.criticalMistakeFails = raw.criticalMistakeFails;
  }

  return snapshot;
}

function sanitizeProgressItem(
  key: string,
  raw: unknown,
  questionMap: Map<string, Question>,
  bookmarkSet: Set<string>
): UserProgressItem {
  const path = `progress.${key}`;
  if (!isPlainObject(raw)) {
    throw new BackupValidationError(`Bản ghi "${path}" phải là object hợp lệ.`);
  }
  if (!isNonEmptyString(raw.questionId) || raw.questionId !== key) {
    throw new BackupValidationError(`"${path}.questionId" phải khớp với khóa "${key}".`);
  }
  if (!questionMap.has(raw.questionId)) {
    throw new BackupValidationError(
      `Mã câu hỏi "${raw.questionId}" trong "${path}" không tồn tại trong ngân hàng 600 câu.`
    );
  }

  if (!isNonNegativeInt(raw.attempts)) {
    throw new BackupValidationError(`"${path}.attempts" phải là số nguyên không âm.`);
  }
  if (!isNonNegativeInt(raw.correctCount)) {
    throw new BackupValidationError(`"${path}.correctCount" phải là số nguyên không âm.`);
  }
  if (!isNonNegativeInt(raw.incorrectCount)) {
    throw new BackupValidationError(`"${path}.incorrectCount" phải là số nguyên không âm.`);
  }
  if (!isNonNegativeInt(raw.consecutiveCorrect)) {
    throw new BackupValidationError(`"${path}.consecutiveCorrect" phải là số nguyên không âm.`);
  }
  if (!isNonNegativeInt(raw.consecutiveIncorrect)) {
    throw new BackupValidationError(`"${path}.consecutiveIncorrect" phải là số nguyên không âm.`);
  }
  if (
    typeof raw.status !== 'string' ||
    !VALID_QUESTION_STATUSES.has(raw.status as QuestionStatus)
  ) {
    throw new BackupValidationError(`"${path}.status" không hợp lệ.`);
  }
  if (typeof raw.isBookmarked !== 'boolean') {
    throw new BackupValidationError(`"${path}.isBookmarked" phải là giá trị boolean.`);
  }

  if (raw.firstAttemptAt !== undefined && !isValidTimestamp(raw.firstAttemptAt)) {
    throw new BackupValidationError(`"${path}.firstAttemptAt" không phải mốc thời gian hợp lệ.`);
  }
  if (raw.lastAttemptAt !== undefined && !isValidTimestamp(raw.lastAttemptAt)) {
    throw new BackupValidationError(`"${path}.lastAttemptAt" không phải mốc thời gian hợp lệ.`);
  }
  if (raw.lastCorrectAt !== undefined && !isValidTimestamp(raw.lastCorrectAt)) {
    throw new BackupValidationError(`"${path}.lastCorrectAt" không phải mốc thời gian hợp lệ.`);
  }
  if (raw.unansweredCount !== undefined && !isNonNegativeInt(raw.unansweredCount)) {
    throw new BackupValidationError(`"${path}.unansweredCount" phải là số nguyên không âm.`);
  }
  if (raw.lastUnansweredAt !== undefined && !isValidTimestamp(raw.lastUnansweredAt)) {
    throw new BackupValidationError(`"${path}.lastUnansweredAt" không phải mốc thời gian hợp lệ.`);
  }

  const item: UserProgressItem = {
    questionId: raw.questionId,
    attempts: raw.attempts,
    correctCount: raw.correctCount,
    incorrectCount: raw.incorrectCount,
    consecutiveCorrect: raw.consecutiveCorrect,
    consecutiveIncorrect: raw.consecutiveIncorrect,
    status: raw.status as QuestionStatus,
    isBookmarked: raw.isBookmarked || bookmarkSet.has(raw.questionId)
  };

  if (raw.firstAttemptAt !== undefined) item.firstAttemptAt = raw.firstAttemptAt;
  if (raw.lastAttemptAt !== undefined) item.lastAttemptAt = raw.lastAttemptAt;
  if (raw.lastCorrectAt !== undefined) item.lastCorrectAt = raw.lastCorrectAt;
  if (raw.unansweredCount !== undefined) item.unansweredCount = raw.unansweredCount;
  if (raw.lastUnansweredAt !== undefined) item.lastUnansweredAt = raw.lastUnansweredAt;

  return item;
}

function sanitizeExamRecord(
  raw: unknown,
  index: number,
  seenExamIds: Set<string>,
  questionMap: Map<string, Question>,
  optionIdSets: Map<string, Set<number>>
): ExamRecord {
  const path = `examHistory[${index}]`;
  if (!isPlainObject(raw)) {
    throw new BackupValidationError(`Bản ghi "${path}" phải là object hợp lệ.`);
  }
  if (!isNonEmptyString(raw.id)) {
    throw new BackupValidationError(`Thiếu hoặc sai "${path}.id".`);
  }
  if (seenExamIds.has(raw.id)) {
    throw new BackupValidationError(`Phát hiện mã bài thi trùng lặp "${raw.id}" tại "${path}".`);
  }
  seenExamIds.add(raw.id);

  if (!isNonEmptyString(raw.profileId)) {
    throw new BackupValidationError(`Thiếu hoặc sai "${path}.profileId".`);
  }
  if (!isNonEmptyString(raw.title)) {
    throw new BackupValidationError(`Thiếu hoặc sai "${path}.title".`);
  }
  if (!isNonEmptyString(raw.questionBankVersionId)) {
    throw new BackupValidationError(`Thiếu hoặc sai "${path}.questionBankVersionId".`);
  }
  if (
    raw.fixedExamNumber !== undefined &&
    (!isPositiveInt(raw.fixedExamNumber) || raw.fixedExamNumber > 18)
  ) {
    throw new BackupValidationError(`"${path}.fixedExamNumber" phải là số nguyên từ 1 đến 18.`);
  }
  if (raw.mode !== undefined && raw.mode !== 'exam' && raw.mode !== 'cram-120') {
    throw new BackupValidationError(`"${path}.mode" không hợp lệ.`);
  }
  if (raw.examType !== undefined && raw.examType !== 'random' && raw.examType !== 'fixed') {
    throw new BackupValidationError(`"${path}.examType" không hợp lệ.`);
  }

  const profileSnapshot = sanitizeProfileSnapshot(raw.profileSnapshot, `${path}.profileSnapshot`);
  const questionIds = validateQuestionIdArray(raw.questionIds, `${path}.questionIds`, questionMap, {
    allowEmpty: false,
    requireUnique: true
  });

  if (!isValidTimestamp(raw.generatedAt)) {
    throw new BackupValidationError(`"${path}.generatedAt" không hợp lệ.`);
  }
  if (!isValidTimestamp(raw.startedAt)) {
    throw new BackupValidationError(`"${path}.startedAt" không hợp lệ.`);
  }
  if (!isValidTimestamp(raw.completedAt)) {
    throw new BackupValidationError(`"${path}.completedAt" không hợp lệ.`);
  }

  if (!isNonNegativeInt(raw.allocatedDurationSeconds)) {
    throw new BackupValidationError(`"${path}.allocatedDurationSeconds" phải là số nguyên không âm.`);
  }
  if (!isNonNegativeInt(raw.actualDurationSeconds)) {
    throw new BackupValidationError(`"${path}.actualDurationSeconds" phải là số nguyên không âm.`);
  }
  if (!isPositiveInt(raw.totalQuestions)) {
    throw new BackupValidationError(`"${path}.totalQuestions" phải là số nguyên dương.`);
  }
  if (!isNonNegativeInt(raw.score) || raw.score > raw.totalQuestions) {
    throw new BackupValidationError(`"${path}.score" không hợp lệ.`);
  }
  if (!isNonNegativeInt(raw.correctCount) || raw.correctCount > raw.totalQuestions) {
    throw new BackupValidationError(`"${path}.correctCount" không hợp lệ.`);
  }
  if (!isNonNegativeInt(raw.incorrectCount) || raw.incorrectCount > raw.totalQuestions) {
    throw new BackupValidationError(`"${path}.incorrectCount" không hợp lệ.`);
  }
  if (!isNonNegativeInt(raw.unansweredCount) || raw.unansweredCount > raw.totalQuestions) {
    throw new BackupValidationError(`"${path}.unansweredCount" không hợp lệ.`);
  }
  if (typeof raw.passed !== 'boolean') {
    throw new BackupValidationError(`"${path}.passed" phải là boolean.`);
  }
  if (typeof raw.hasCriticalMistake !== 'boolean') {
    throw new BackupValidationError(`"${path}.hasCriticalMistake" phải là boolean.`);
  }
  if (
    raw.criticalQuestionId !== undefined &&
    (!isNonEmptyString(raw.criticalQuestionId) || !questionMap.has(raw.criticalQuestionId))
  ) {
    throw new BackupValidationError(`"${path}.criticalQuestionId" không tồn tại trong ngân hàng câu hỏi.`);
  }
  if (!isPlainObject(raw.answers)) {
    throw new BackupValidationError(`"${path}.answers" phải là object hợp lệ.`);
  }

  const sanitizedAnswers: ExamRecord['answers'] = {};
  for (const [qId, rawAns] of Object.entries(raw.answers)) {
    if (!questionMap.has(qId)) {
      throw new BackupValidationError(
        `Mã câu hỏi "${qId}" tại "${path}.answers" không tồn tại trong ngân hàng 600 câu.`
      );
    }
    if (!isPlainObject(rawAns)) {
      throw new BackupValidationError(`"${path}.answers.${qId}" phải là object hợp lệ.`);
    }
    if (typeof rawAns.isCorrect !== 'boolean') {
      throw new BackupValidationError(`"${path}.answers.${qId}.isCorrect" phải là boolean.`);
    }
    if (typeof rawAns.isCritical !== 'boolean') {
      throw new BackupValidationError(`"${path}.answers.${qId}.isCritical" phải là boolean.`);
    }

    let selectedOptionId: number | undefined;
    if (rawAns.selectedOptionId !== undefined) {
      const validOpts = optionIdSets.get(qId);
      if (
        !isFiniteInt(rawAns.selectedOptionId) ||
        !validOpts ||
        !validOpts.has(rawAns.selectedOptionId)
      ) {
        throw new BackupValidationError(
          `Đáp án đã chọn không hợp lệ tại "${path}.answers.${qId}.selectedOptionId".`
        );
      }
      selectedOptionId = rawAns.selectedOptionId;
    }

    sanitizedAnswers[qId] = {
      ...(selectedOptionId !== undefined ? { selectedOptionId } : {}),
      isCorrect: rawAns.isCorrect,
      isCritical: rawAns.isCritical
    };
  }

  const record: ExamRecord = {
    id: raw.id,
    profileId: raw.profileId,
    title: raw.title,
    questionBankVersionId: raw.questionBankVersionId,
    profileSnapshot,
    questionIds,
    generatedAt: raw.generatedAt,
    startedAt: raw.startedAt,
    completedAt: raw.completedAt,
    allocatedDurationSeconds: raw.allocatedDurationSeconds,
    actualDurationSeconds: raw.actualDurationSeconds,
    score: raw.score,
    totalQuestions: raw.totalQuestions,
    correctCount: raw.correctCount,
    incorrectCount: raw.incorrectCount,
    unansweredCount: raw.unansweredCount,
    passed: raw.passed,
    hasCriticalMistake: raw.hasCriticalMistake,
    answers: sanitizedAnswers
  };

  if (raw.fixedExamNumber !== undefined) record.fixedExamNumber = raw.fixedExamNumber;
  if (raw.mode !== undefined) record.mode = raw.mode;
  if (raw.examType !== undefined) record.examType = raw.examType;
  if (raw.criticalQuestionId !== undefined) record.criticalQuestionId = raw.criticalQuestionId;

  return record;
}

function sanitizeAttemptRecord(
  raw: unknown,
  index: number,
  seenAttemptIds: Set<string>,
  questionMap: Map<string, Question>,
  optionIdSets: Map<string, Set<number>>
): AttemptRecord {
  const path = `attempts[${index}]`;
  if (!isPlainObject(raw)) {
    throw new BackupValidationError(`Bản ghi "${path}" phải là object hợp lệ.`);
  }
  if (!isNonEmptyString(raw.id)) {
    throw new BackupValidationError(`Thiếu hoặc sai "${path}.id".`);
  }
  if (seenAttemptIds.has(raw.id)) {
    throw new BackupValidationError(`Phát hiện mã lượt trả lời trùng lặp "${raw.id}" tại "${path}".`);
  }
  seenAttemptIds.add(raw.id);

  if (!isNonEmptyString(raw.questionId) || !questionMap.has(raw.questionId)) {
    throw new BackupValidationError(
      `Mã câu hỏi tại "${path}.questionId" không tồn tại trong ngân hàng 600 câu.`
    );
  }

  const validOpts = optionIdSets.get(raw.questionId);
  if (
    !isFiniteInt(raw.selectedOptionId) ||
    !validOpts ||
    !validOpts.has(raw.selectedOptionId)
  ) {
    throw new BackupValidationError(
      `Đáp án tại "${path}.selectedOptionId" không thuộc câu hỏi "${raw.questionId}".`
    );
  }
  if (typeof raw.isCorrect !== 'boolean') {
    throw new BackupValidationError(`"${path}.isCorrect" phải là boolean.`);
  }
  if (
    typeof raw.mode !== 'string' ||
    !VALID_ACTIVITY_MODES.has(raw.mode as ActivityMode)
  ) {
    throw new BackupValidationError(`"${path}.mode" không hợp lệ.`);
  }
  if (!isValidTimestamp(raw.timestamp)) {
    throw new BackupValidationError(`"${path}.timestamp" không phải mốc thời gian hợp lệ.`);
  }
  if (raw.sessionId !== undefined && !isNonEmptyString(raw.sessionId)) {
    throw new BackupValidationError(`"${path}.sessionId" không hợp lệ.`);
  }
  if (raw.examId !== undefined && !isNonEmptyString(raw.examId)) {
    throw new BackupValidationError(`"${path}.examId" không hợp lệ.`);
  }
  if (
    raw.timeSpentMs !== undefined &&
    (typeof raw.timeSpentMs !== 'number' || !Number.isFinite(raw.timeSpentMs) || raw.timeSpentMs < 0)
  ) {
    throw new BackupValidationError(`"${path}.timeSpentMs" phải là số không âm.`);
  }

  const record: AttemptRecord = {
    id: raw.id,
    questionId: raw.questionId,
    selectedOptionId: raw.selectedOptionId,
    isCorrect: raw.isCorrect,
    mode: raw.mode as ActivityMode,
    timestamp: raw.timestamp
  };

  if (raw.sessionId !== undefined) record.sessionId = raw.sessionId;
  if (raw.examId !== undefined) record.examId = raw.examId;
  if (raw.timeSpentMs !== undefined) record.timeSpentMs = raw.timeSpentMs;

  return record;
}

function sanitizeCramBudget(raw: unknown, path: string): CramBudget {
  if (!isPlainObject(raw)) {
    throw new BackupValidationError(`"${path}" phải là object hợp lệ.`);
  }
  if (!isNonNegativeInt(raw.criticalTriage)) {
    throw new BackupValidationError(`"${path}.criticalTriage" phải là số nguyên không âm.`);
  }
  if (!isNonNegativeInt(raw.criticalRepair)) {
    throw new BackupValidationError(`"${path}.criticalRepair" phải là số nguyên không âm.`);
  }
  if (!isNonNegativeInt(raw.analysis)) {
    throw new BackupValidationError(`"${path}.analysis" phải là số nguyên không âm.`);
  }
  if (!isNonNegativeInt(raw.weaknessSprint)) {
    throw new BackupValidationError(`"${path}.weaknessSprint" phải là số nguyên không âm.`);
  }
  if (!isNonNegativeInt(raw.finalCheck)) {
    throw new BackupValidationError(`"${path}.finalCheck" phải là số nguyên không âm.`);
  }
  if (raw.exam1 !== 1200) {
    throw new BackupValidationError(`"${path}.exam1" phải bằng 1200 giây.`);
  }
  if (raw.exam2 !== 1200) {
    throw new BackupValidationError(`"${path}.exam2" phải bằng 1200 giây.`);
  }
  if (raw.total !== 7200) {
    throw new BackupValidationError(`"${path}.total" phải bằng 7200 giây.`);
  }

  return {
    criticalTriage: raw.criticalTriage,
    criticalRepair: raw.criticalRepair,
    analysis: raw.analysis,
    weaknessSprint: raw.weaknessSprint,
    finalCheck: raw.finalCheck,
    exam1: 1200,
    exam2: 1200,
    total: 7200
  };
}

function sanitizeCramBaseline(raw: unknown, path: string): CramBaseline {
  if (!isPlainObject(raw)) {
    throw new BackupValidationError(`"${path}" phải là object hợp lệ.`);
  }
  if (!isNonNegativeInt(raw.criticalMastered)) {
    throw new BackupValidationError(`"${path}.criticalMastered" không hợp lệ.`);
  }
  if (!isNonNegativeInt(raw.masteredCount)) {
    throw new BackupValidationError(`"${path}.masteredCount" không hợp lệ.`);
  }
  if (!isNonNegativeInt(raw.reviewCount)) {
    throw new BackupValidationError(`"${path}.reviewCount" không hợp lệ.`);
  }
  if (
    raw.readinessLevel !== undefined &&
    (typeof raw.readinessLevel !== 'string' ||
      !VALID_READINESS_LEVELS.has(raw.readinessLevel as CramReadinessLevel))
  ) {
    throw new BackupValidationError(`"${path}.readinessLevel" không hợp lệ.`);
  }
  if (
    raw.readinessScore !== undefined &&
    (typeof raw.readinessScore !== 'number' ||
      !Number.isFinite(raw.readinessScore) ||
      raw.readinessScore < 0 ||
      raw.readinessScore > 100)
  ) {
    throw new BackupValidationError(`"${path}.readinessScore" phải nằm trong khoảng 0..100.`);
  }

  const baseline: CramBaseline = {
    criticalMastered: raw.criticalMastered,
    masteredCount: raw.masteredCount,
    reviewCount: raw.reviewCount
  };
  if (raw.readinessLevel !== undefined) {
    baseline.readinessLevel = raw.readinessLevel as CramReadinessLevel;
  }
  if (raw.readinessScore !== undefined) {
    baseline.readinessScore = raw.readinessScore;
  }
  return baseline;
}

function sanitizeCramActiveExamDraft(
  raw: unknown,
  path: string,
  questionMap: Map<string, Question>,
  optionIdSets: Map<string, Set<number>>
): CramActiveExamDraft {
  if (!isPlainObject(raw)) {
    throw new BackupValidationError(`"${path}" phải là object hợp lệ.`);
  }
  if (raw.examNumber !== 1 && raw.examNumber !== 2) {
    throw new BackupValidationError(`"${path}.examNumber" phải là 1 hoặc 2.`);
  }
  if (!isValidTimestamp(raw.startedAt)) {
    throw new BackupValidationError(`"${path}.startedAt" không hợp lệ.`);
  }
  if (raw.pausedAt !== undefined && !isValidTimestamp(raw.pausedAt)) {
    throw new BackupValidationError(`"${path}.pausedAt" không hợp lệ.`);
  }
  if (!isNonNegativeInt(raw.totalPausedSeconds)) {
    throw new BackupValidationError(`"${path}.totalPausedSeconds" phải là số nguyên không âm.`);
  }
  if (!isNonNegativeInt(raw.currentIndex)) {
    throw new BackupValidationError(`"${path}.currentIndex" phải là số nguyên không âm.`);
  }
  if (!isPlainObject(raw.answers)) {
    throw new BackupValidationError(`"${path}.answers" phải là object hợp lệ.`);
  }

  const sanitizedAnswers: Record<string, number | undefined> = {};
  for (const [qId, optVal] of Object.entries(raw.answers)) {
    if (!questionMap.has(qId)) {
      throw new BackupValidationError(`"${path}.answers.${qId}" không tồn tại trong ngân hàng câu hỏi.`);
    }
    if (optVal === undefined) {
      sanitizedAnswers[qId] = undefined;
      continue;
    }
    const validOpts = optionIdSets.get(qId);
    if (!isFiniteInt(optVal) || !validOpts || !validOpts.has(optVal)) {
      throw new BackupValidationError(`"${path}.answers.${qId}" chứa đáp án không hợp lệ.`);
    }
    sanitizedAnswers[qId] = optVal;
  }

  let flaggedQuestionIds: string[] | undefined;
  if (raw.flaggedQuestionIds !== undefined) {
    flaggedQuestionIds = validateQuestionIdArray(
      raw.flaggedQuestionIds,
      `${path}.flaggedQuestionIds`,
      questionMap
    );
  }

  const draft: CramActiveExamDraft = {
    examNumber: raw.examNumber,
    startedAt: raw.startedAt,
    totalPausedSeconds: raw.totalPausedSeconds,
    answers: sanitizedAnswers,
    currentIndex: raw.currentIndex
  };
  if (raw.pausedAt !== undefined) draft.pausedAt = raw.pausedAt;
  if (flaggedQuestionIds !== undefined) draft.flaggedQuestionIds = flaggedQuestionIds;

  return draft;
}

function sanitizeCramReadiness(raw: unknown, path: string): CramReadinessResult {
  if (!isPlainObject(raw)) {
    throw new BackupValidationError(`"${path}" phải là object hợp lệ.`);
  }
  if (
    typeof raw.level !== 'string' ||
    !VALID_READINESS_LEVELS.has(raw.level as CramReadinessLevel)
  ) {
    throw new BackupValidationError(`"${path}.level" không hợp lệ.`);
  }
  if (raw.exam1Score !== undefined && !isNonNegativeInt(raw.exam1Score)) {
    throw new BackupValidationError(`"${path}.exam1Score" không hợp lệ.`);
  }
  if (raw.exam2Score !== undefined && !isNonNegativeInt(raw.exam2Score)) {
    throw new BackupValidationError(`"${path}.exam2Score" không hợp lệ.`);
  }
  if (!isNonNegativeInt(raw.criticalFinalErrors)) {
    throw new BackupValidationError(`"${path}.criticalFinalErrors" không hợp lệ.`);
  }
  if (!isNonNegativeInt(raw.criticalRepairRemaining)) {
    throw new BackupValidationError(`"${path}.criticalRepairRemaining" không hợp lệ.`);
  }
  if (typeof raw.summaryText !== 'string') {
    throw new BackupValidationError(`"${path}.summaryText" phải là chuỗi.`);
  }
  if (typeof raw.nextActionRecommendation !== 'string') {
    throw new BackupValidationError(`"${path}.nextActionRecommendation" phải là chuỗi.`);
  }

  const result: CramReadinessResult = {
    level: raw.level as CramReadinessLevel,
    criticalFinalErrors: raw.criticalFinalErrors,
    criticalRepairRemaining: raw.criticalRepairRemaining,
    summaryText: raw.summaryText,
    nextActionRecommendation: raw.nextActionRecommendation
  };
  if (raw.exam1Score !== undefined) result.exam1Score = raw.exam1Score;
  if (raw.exam2Score !== undefined) result.exam2Score = raw.exam2Score;
  return result;
}

function sanitizeCramSession(
  raw: unknown,
  index: number,
  seenCramIds: Set<string>,
  questionMap: Map<string, Question>,
  optionIdSets: Map<string, Set<number>>
): CramSession {
  const path = `cramSessions[${index}]`;
  if (!isPlainObject(raw)) {
    throw new BackupValidationError(`Bản ghi "${path}" phải là object hợp lệ.`);
  }
  if (!isNonEmptyString(raw.id)) {
    throw new BackupValidationError(`Thiếu hoặc sai "${path}.id".`);
  }
  if (seenCramIds.has(raw.id)) {
    throw new BackupValidationError(`Phát hiện mã phiên Cram trùng lặp "${raw.id}" tại "${path}".`);
  }
  seenCramIds.add(raw.id);

  if (raw.mode !== 'cram-120') {
    throw new BackupValidationError(`"${path}.mode" phải là "cram-120".`);
  }
  if (!isNonEmptyString(raw.profileId)) {
    throw new BackupValidationError(`Thiếu hoặc sai "${path}.profileId".`);
  }
  if (
    typeof raw.status !== 'string' ||
    !VALID_CRAM_STATUSES.has(raw.status as CramSessionStatus)
  ) {
    throw new BackupValidationError(`"${path}.status" không hợp lệ.`);
  }
  if (
    typeof raw.currentStage !== 'string' ||
    !VALID_CRAM_STAGES.has(raw.currentStage as CramStage)
  ) {
    throw new BackupValidationError(`"${path}.currentStage" không hợp lệ.`);
  }
  if (raw.stageCursor !== undefined && !isNonNegativeInt(raw.stageCursor)) {
    throw new BackupValidationError(`"${path}.stageCursor" phải là số nguyên không âm.`);
  }
  if (!isValidTimestamp(raw.startedAt)) {
    throw new BackupValidationError(`"${path}.startedAt" không hợp lệ.`);
  }
  if (!isValidTimestamp(raw.deadlineAt)) {
    throw new BackupValidationError(`"${path}.deadlineAt" không hợp lệ.`);
  }
  if (raw.completedAt !== undefined && !isValidTimestamp(raw.completedAt)) {
    throw new BackupValidationError(`"${path}.completedAt" không hợp lệ.`);
  }
  if (typeof raw.isPaused !== 'boolean') {
    throw new BackupValidationError(`"${path}.isPaused" phải là boolean.`);
  }
  if (raw.pausedAt !== undefined && !isValidTimestamp(raw.pausedAt)) {
    throw new BackupValidationError(`"${path}.pausedAt" không hợp lệ.`);
  }
  if (!isNonNegativeInt(raw.totalPausedSeconds)) {
    throw new BackupValidationError(`"${path}.totalPausedSeconds" phải là số nguyên không âm.`);
  }
  if (!isFiniteInt(raw.sessionSeed) || !isFiniteInt(raw.exam1Seed) || !isFiniteInt(raw.exam2Seed)) {
    throw new BackupValidationError(`Các giá trị seed tại "${path}" phải là số nguyên hợp lệ.`);
  }
  if (!isValidTimestamp(raw.stageStartedAt)) {
    throw new BackupValidationError(`"${path}.stageStartedAt" không hợp lệ.`);
  }
  if (raw.exam1Id !== undefined && !isNonEmptyString(raw.exam1Id)) {
    throw new BackupValidationError(`"${path}.exam1Id" không hợp lệ.`);
  }
  if (raw.exam2Id !== undefined && !isNonEmptyString(raw.exam2Id)) {
    throw new BackupValidationError(`"${path}.exam2Id" không hợp lệ.`);
  }

  const budget = sanitizeCramBudget(raw.budget, `${path}.budget`);
  const triageAnsweredIds = validateQuestionIdArray(
    raw.triageAnsweredIds,
    `${path}.triageAnsweredIds`,
    questionMap
  );
  const triageMistakeIds = validateQuestionIdArray(
    raw.triageMistakeIds,
    `${path}.triageMistakeIds`,
    questionMap
  );
  const criticalRepairRemainingIds = validateQuestionIdArray(
    raw.criticalRepairRemainingIds,
    `${path}.criticalRepairRemainingIds`,
    questionMap
  );
  const exam1MistakeIds = validateQuestionIdArray(
    raw.exam1MistakeIds,
    `${path}.exam1MistakeIds`,
    questionMap
  );
  const exam2MistakeIds = validateQuestionIdArray(
    raw.exam2MistakeIds,
    `${path}.exam2MistakeIds`,
    questionMap
  );
  const weakQuestionIds = validateQuestionIdArray(
    raw.weakQuestionIds,
    `${path}.weakQuestionIds`,
    questionMap
  );
  const finalCheckRemainingIds = validateQuestionIdArray(
    raw.finalCheckRemainingIds,
    `${path}.finalCheckRemainingIds`,
    questionMap
  );

  const session: CramSession = {
    id: raw.id,
    mode: 'cram-120',
    profileId: raw.profileId,
    status: raw.status as CramSessionStatus,
    currentStage: raw.currentStage as CramStage,
    startedAt: raw.startedAt,
    deadlineAt: raw.deadlineAt,
    isPaused: raw.isPaused,
    totalPausedSeconds: raw.totalPausedSeconds,
    sessionSeed: raw.sessionSeed,
    exam1Seed: raw.exam1Seed,
    exam2Seed: raw.exam2Seed,
    budget,
    stageStartedAt: raw.stageStartedAt,
    triageAnsweredIds,
    triageMistakeIds,
    criticalRepairRemainingIds,
    exam1MistakeIds,
    exam2MistakeIds,
    weakQuestionIds,
    finalCheckRemainingIds
  };

  if (raw.stageCursor !== undefined) session.stageCursor = raw.stageCursor;
  if (raw.completedAt !== undefined) session.completedAt = raw.completedAt;
  if (raw.pausedAt !== undefined) session.pausedAt = raw.pausedAt;
  if (raw.exam1Id !== undefined) session.exam1Id = raw.exam1Id;
  if (raw.exam2Id !== undefined) session.exam2Id = raw.exam2Id;
  if (raw.baseline !== undefined) {
    session.baseline = sanitizeCramBaseline(raw.baseline, `${path}.baseline`);
  }
  if (raw.activeCramExam !== undefined) {
    session.activeCramExam = sanitizeCramActiveExamDraft(
      raw.activeCramExam,
      `${path}.activeCramExam`,
      questionMap,
      optionIdSets
    );
  }
  if (raw.readiness !== undefined) {
    session.readiness = sanitizeCramReadiness(raw.readiness, `${path}.readiness`);
  }

  return session;
}

/**
 * Kiểm tra kích thước file trước khi gọi FileReader.readAsText() để chặn OOM/DoS.
 */
export function validateBackupFile(file: { size: number; name?: string }): BackupFileCheckResult {
  if (!Number.isFinite(file.size) || file.size <= 0) {
    return {
      valid: false,
      message: 'File sao lưu trống (0 byte). Vui lòng chọn file sao lưu JSON hợp lệ.'
    };
  }
  if (file.size > MAX_BACKUP_FILE_BYTES) {
    return {
      valid: false,
      message: 'Dung lượng file sao lưu vượt quá giới hạn tối đa 5 MB. Hệ thống đã từ chối đọc file này.'
    };
  }
  return { valid: true };
}

/**
 * Kiểm định toàn diện và làm sạch payload backup (hỗ trợ schemaVersion 1 & 2).
 * Từ chối toàn bộ file nếu có bất kỳ trường/bản ghi nào không hợp lệ (không bỏ qua âm thầm).
 */
export function validateAndSanitizeBackup(
  jsonString: string,
  questions: Question[]
): BackupValidationResult {
  if (typeof jsonString !== 'string' || jsonString.trim().length === 0) {
    return {
      valid: false,
      message: 'Nội dung file sao lưu trống hoặc không hợp lệ.'
    };
  }

  const byteLength = new TextEncoder().encode(jsonString).byteLength;
  if (byteLength > MAX_BACKUP_FILE_BYTES) {
    return {
      valid: false,
      message: 'Dung lượng dữ liệu sao lưu vượt quá giới hạn tối đa 5 MB.'
    };
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(jsonString);
  } catch {
    return {
      valid: false,
      message: 'File sao lưu không đúng cú pháp JSON hợp lệ.'
    };
  }

  try {
    if (!isPlainObject(parsed)) {
      throw new BackupValidationError('File sao lưu không hợp lệ (gốc phải là JSON object).');
    }

    assertNoDangerousKeys(parsed, 'root');

    if (parsed.schemaVersion !== 1 && parsed.schemaVersion !== 2) {
      throw new BackupValidationError(
        'Phiên bản schema sao lưu không được hỗ trợ (chỉ hỗ trợ v1 và v2).'
      );
    }

    if (parsed.appVersion !== undefined && !isNonEmptyString(parsed.appVersion)) {
      throw new BackupValidationError('Trường "appVersion" không hợp lệ.');
    }
    if (parsed.exportedAt !== undefined && !isValidTimestamp(parsed.exportedAt)) {
      throw new BackupValidationError('Trường "exportedAt" không phải mốc thời gian hợp lệ.');
    }

    if (!isPlainObject(parsed.progress)) {
      throw new BackupValidationError(
        'Dữ liệu tiến độ học ("progress") bị thiếu hoặc không phải object hợp lệ.'
      );
    }
    if (!Array.isArray(parsed.examHistory)) {
      throw new BackupValidationError('Dữ liệu lịch sử thi ("examHistory") phải là danh sách.');
    }

    const questionMap = new Map<string, Question>();
    const optionIdSets = new Map<string, Set<number>>();
    for (const q of questions) {
      questionMap.set(q.id, q);
      optionIdSets.set(q.id, new Set(q.options.map(o => o.id)));
    }

    const bookmarkSet = new Set<string>();
    if (parsed.bookmarks !== undefined) {
      const validBookmarks = validateQuestionIdArray(parsed.bookmarks, 'bookmarks', questionMap);
      for (const bId of validBookmarks) {
        bookmarkSet.add(bId);
      }
    }

    const progressItems: UserProgressItem[] = [];
    const seenProgressIds = new Set<string>();
    for (const [key, rawItem] of Object.entries(parsed.progress)) {
      const sanitized = sanitizeProgressItem(key, rawItem, questionMap, bookmarkSet);
      seenProgressIds.add(sanitized.questionId);
      progressItems.push(sanitized);
    }

    // Nếu bookmark hợp lệ chưa có entry tương ứng trong progress, tạo bản ghi mặc định sạch
    for (const bId of bookmarkSet) {
      if (!seenProgressIds.has(bId)) {
        progressItems.push({
          questionId: bId,
          attempts: 0,
          correctCount: 0,
          incorrectCount: 0,
          consecutiveCorrect: 0,
          consecutiveIncorrect: 0,
          status: 'unseen',
          isBookmarked: true
        });
      }
    }

    const seenExamIds = new Set<string>();
    const examHistory = parsed.examHistory.map((rawExam, idx) =>
      sanitizeExamRecord(rawExam, idx, seenExamIds, questionMap, optionIdSets)
    );

    const attempts: AttemptRecord[] = [];
    if (parsed.attempts !== undefined) {
      if (!Array.isArray(parsed.attempts)) {
        throw new BackupValidationError('Dữ liệu lượt trả lời ("attempts") phải là danh sách.');
      }
      const seenAttemptIds = new Set<string>();
      for (let i = 0; i < parsed.attempts.length; i++) {
        attempts.push(
          sanitizeAttemptRecord(parsed.attempts[i], i, seenAttemptIds, questionMap, optionIdSets)
        );
      }
    }

    const cramSessions: CramSession[] = [];
    if (parsed.cramSessions !== undefined) {
      if (!Array.isArray(parsed.cramSessions)) {
        throw new BackupValidationError('Dữ liệu phiên Cram ("cramSessions") phải là danh sách.');
      }
      const seenCramIds = new Set<string>();
      for (let i = 0; i < parsed.cramSessions.length; i++) {
        cramSessions.push(
          sanitizeCramSession(parsed.cramSessions[i], i, seenCramIds, questionMap, optionIdSets)
        );
      }
    }

    let darkMode: boolean | undefined;
    if (parsed.settings !== undefined) {
      if (!isPlainObject(parsed.settings)) {
        throw new BackupValidationError('Trường "settings" phải là object hợp lệ.');
      }
      if (parsed.settings.darkMode !== undefined) {
        if (typeof parsed.settings.darkMode !== 'boolean') {
          throw new BackupValidationError('Trường "settings.darkMode" phải là boolean.');
        }
        darkMode = parsed.settings.darkMode;
      }
    }

    return {
      valid: true,
      data: {
        schemaVersion: parsed.schemaVersion,
        progress: progressItems,
        examHistory,
        attempts,
        cramSessions,
        darkMode
      }
    };
  } catch (err: unknown) {
    if (err instanceof BackupValidationError) {
      return { valid: false, message: err.message };
    }
    return {
      valid: false,
      message: 'File sao lưu có cấu trúc không hợp lệ và đã bị từ chối.'
    };
  }
}

/**
 * Tạo snapshot sao lưu nhất quán từ IndexedDB bằng readonly transaction.
 * Không export `activeSession`; giữ nguyên metadata AUD-04 (`unansweredCount`, `lastUnansweredAt`).
 */
export async function exportBackupData(darkMode: boolean): Promise<BackupData> {
  const { allProgress, history, attempts, cramSessions } = await db.transaction(
    'r',
    [db.progress, db.examHistory, db.attempts, db.cramSessions],
    async () => {
      const [p, h, a, c] = await Promise.all([
        db.progress.toArray(),
        db.examHistory.toArray(),
        db.attempts.toArray(),
        db.cramSessions.toArray()
      ]);
      return { allProgress: p, history: h, attempts: a, cramSessions: c };
    }
  );

  const progressRecord: Record<string, UserProgressItem> = {};
  const bookmarks: string[] = [];
  for (const p of allProgress) {
    progressRecord[p.questionId] = { ...p };
    if (p.isBookmarked) bookmarks.push(p.questionId);
  }

  return {
    schemaVersion: 2,
    appVersion: BACKUP_APP_VERSION,
    exportedAt: new Date().toISOString(),
    progress: progressRecord,
    examHistory: history,
    attempts,
    cramSessions,
    bookmarks,
    settings: {
      darkMode
    }
  };
}

/**
 * Kiểm định toàn bộ backup trước khi ghi, sau đó khôi phục nguyên tử trong 1 Dexie rw transaction.
 * Nếu kiểm định hoặc transaction thất bại, dữ liệu hiện có trong DB được giữ nguyên 100%.
 */
export async function importBackupData(
  jsonString: string,
  questions: Question[]
): Promise<ImportBackupResult> {
  const validation = validateAndSanitizeBackup(jsonString, questions);
  if (!validation.valid) {
    return {
      success: false,
      message: validation.message
    };
  }

  const { progress, examHistory, attempts, cramSessions, darkMode } = validation.data;

  try {
    await db.transaction(
      'rw',
      [db.progress, db.examHistory, db.attempts, db.cramSessions, db.activeSession],
      async () => {
        await db.progress.clear();
        await db.examHistory.clear();
        await db.attempts.clear();
        await db.cramSessions.clear();
        await db.activeSession.clear();

        if (progress.length > 0) await db.progress.bulkPut(progress);
        if (examHistory.length > 0) await db.examHistory.bulkPut(examHistory);
        if (attempts.length > 0) await db.attempts.bulkPut(attempts);
        if (cramSessions.length > 0) await db.cramSessions.bulkPut(cramSessions);
      }
    );

    return {
      success: true,
      darkMode,
      counts: {
        progress: progress.length,
        examHistory: examHistory.length,
        attempts: attempts.length,
        cramSessions: cramSessions.length
      },
      message: `Khôi phục thành công ${progress.length} tiến độ câu hỏi, ${attempts.length} lượt trả lời và ${examHistory.length} bài thi!`
    };
  } catch (err: unknown) {
    return {
      success: false,
      message: formatStorageErrorMessage(err, 'backup-import')
    };
  }
}
