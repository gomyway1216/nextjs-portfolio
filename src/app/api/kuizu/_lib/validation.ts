import {
  QuestionType,
  QuizCategory,
  QuizDifficulty,
  SCORING,
  type QuestionOption,
  type SoloAnswer,
} from '@/types/kuizu';

// Limits for what the Kuizu API stores. They are generous next to what the UI
// produces (solo quizzes of 5-20 questions, built-in questions of a sentence
// or two) so legitimate data is never refused, but bound what one request
// can write.

/** Ids the app generates: uuids, `builtin_<n>`, Firestore auto ids. */
export const KUIZU_ID_PATTERN = /^[A-Za-z0-9_-]{1,128}$/;

export const MAX_SOLO_ANSWERS = 200;
const MAX_STREAK_MULTIPLIER = Math.max(...Object.values(SCORING.STREAK_MULTIPLIERS));
/** The most calculatePoints can award for one answer. */
export const MAX_POINTS_PER_ANSWER = (SCORING.BASE_POINTS + SCORING.TIME_BONUS_MAX) * MAX_STREAK_MULTIPLIER;
const MAX_TEXT_ANSWER = 500;
const MAX_SHORT_ID = 128;
/** A result may be saved long after the quiz started (the results screen can stay open); longer is clamped, not refused. */
const MAX_TIME_TAKEN_MS = 7 * 24 * 60 * 60 * 1000;

const MAX_QUESTION_TEXT = 1_000;
const MAX_OPTIONS = 10;
const MAX_OPTION_TEXT = 500;
const MAX_CORRECT_TEXT = 500;
const MAX_ACCEPTABLE_ANSWERS = 20;
const MAX_ACCEPTABLE_ANSWER = 200;
const MAX_EXPLANATION = 2_000;
const MAX_HINT = 500;
const MAX_TAGS = 20;
const MAX_TAG = 50;
const MAX_IMAGE_URL = 2_048;

/** Hosts the app's own upload routes hand out download URLs on. */
export const KUIZU_IMAGE_HOSTS: ReadonlySet<string> = new Set([
  'storage.googleapis.com',
  'firebasestorage.googleapis.com',
]);

const CATEGORIES = new Set<string>(Object.values(QuizCategory));
const DIFFICULTIES = new Set<string>(Object.values(QuizDifficulty));
const QUESTION_TYPES = new Set<string>(Object.values(QuestionType));

export type Validation<T> = { ok: true; value: T } | { ok: false; error: string };

const fail = (error: string): { ok: false; error: string } => ({ ok: false, error });

const isRecord = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === 'object' && !Array.isArray(value);

const isBoundedString = (value: unknown, max: number, min = 0): value is string =>
  typeof value === 'string' && value.length >= min && value.length <= max;

const isBoundedNumber = (value: unknown, max: number): value is number =>
  typeof value === 'number' && Number.isFinite(value) && value >= 0 && value <= max;

export const isQuizCategory = (value: unknown): value is QuizCategory =>
  typeof value === 'string' && CATEGORIES.has(value);

export const isQuizDifficulty = (value: unknown): value is QuizDifficulty =>
  typeof value === 'string' && DIFFICULTIES.has(value);

export const isKuizuId = (value: unknown): value is string =>
  typeof value === 'string' && KUIZU_ID_PATTERN.test(value);

/** A stored image URL: https on one of the app's own storage hosts. */
export function isAllowedKuizuImageUrl(value: unknown): value is string {
  if (!isBoundedString(value, MAX_IMAGE_URL, 1)) return false;
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return false;
  }
  return url.protocol === 'https:' && !url.username && !url.password && !url.port && KUIZU_IMAGE_HOSTS.has(url.hostname);
}

export interface ValidSoloResult {
  quizId: string;
  category: QuizCategory;
  difficulty: QuizDifficulty;
  answers: SoloAnswer[];
  totalQuestions: number;
  correctCount: number;
  totalPoints: number;
  maxPoints: number;
  accuracy: number;
  streak: number;
  timeTaken: number;
}

function validateSoloAnswer(raw: unknown, index: number): Validation<SoloAnswer> {
  const where = `answers[${index}]`;
  if (!isRecord(raw)) return fail(`${where} must be an object`);
  const { questionId, selectedOptionId, textAnswer, isCorrect, timeTaken, points } = raw;
  if (!isBoundedString(questionId, MAX_SHORT_ID, 1)) return fail(`${where}.questionId is invalid`);
  if (selectedOptionId != null && !isBoundedString(selectedOptionId, MAX_SHORT_ID)) {
    return fail(`${where}.selectedOptionId is invalid`);
  }
  if (textAnswer != null && !isBoundedString(textAnswer, MAX_TEXT_ANSWER)) return fail(`${where}.textAnswer is invalid`);
  if (typeof isCorrect !== 'boolean') return fail(`${where}.isCorrect must be a boolean`);
  if (!isBoundedNumber(timeTaken, MAX_TIME_TAKEN_MS)) return fail(`${where}.timeTaken is invalid`);
  if (!isBoundedNumber(points, MAX_POINTS_PER_ANSWER)) return fail(`${where}.points is invalid`);

  const answer: SoloAnswer = { questionId, isCorrect, timeTaken, points };
  if (typeof selectedOptionId === 'string') answer.selectedOptionId = selectedOptionId;
  if (typeof textAnswer === 'string') answer.textAnswer = textAnswer;
  return { ok: true, value: answer };
}

/**
 * An optional number from the body: absent, null or 0 falls back (as the route
 * always has), anything else must be a finite number in [0, max].
 */
function optionalNumber(value: unknown, max: number, fallback: number): number | null {
  if (value === undefined || value === null || value === 0) return fallback;
  return isBoundedNumber(value, max) ? value : null;
}

export function validateSoloResult(body: Record<string, unknown>): Validation<ValidSoloResult> {
  const { quizId, category, difficulty, answers } = body;
  if (quizId === undefined || category === undefined || difficulty === undefined || answers === undefined) {
    return fail('Missing required fields: quizId, category, difficulty, answers');
  }
  if (!isKuizuId(quizId)) return fail('Invalid quizId');
  if (!isQuizCategory(category)) return fail('Invalid category');
  if (!isQuizDifficulty(difficulty)) return fail('Invalid difficulty');
  if (!Array.isArray(answers)) return fail('answers must be an array');
  if (answers.length > MAX_SOLO_ANSWERS) return fail(`At most ${MAX_SOLO_ANSWERS} answers`);

  const cleanAnswers: SoloAnswer[] = [];
  for (const [index, raw] of answers.entries()) {
    const answer = validateSoloAnswer(raw, index);
    if (!answer.ok) return answer;
    cleanAnswers.push(answer.value);
  }

  const maxTotal = MAX_SOLO_ANSWERS * MAX_POINTS_PER_ANSWER;
  const totalQuestions = optionalNumber(body.totalQuestions, MAX_SOLO_ANSWERS, cleanAnswers.length);
  const correctCount = optionalNumber(body.correctCount, MAX_SOLO_ANSWERS, cleanAnswers.filter((a) => a.isCorrect).length);
  const totalPoints = optionalNumber(body.totalPoints, maxTotal, cleanAnswers.reduce((sum, a) => sum + a.points, 0));
  const maxPoints = optionalNumber(body.maxPoints, maxTotal, 0);
  const accuracy = optionalNumber(body.accuracy, 100, 0);
  const streak = optionalNumber(body.streak, MAX_SOLO_ANSWERS, 0);
  const rawTime = body.timeTaken;
  const timeTaken =
    rawTime === undefined || rawTime === null
      ? 0
      : typeof rawTime === 'number' && Number.isFinite(rawTime) && rawTime >= 0
        ? Math.min(rawTime, MAX_TIME_TAKEN_MS)
        : null;

  if (totalQuestions === null) return fail('Invalid totalQuestions');
  if (correctCount === null) return fail('Invalid correctCount');
  if (totalPoints === null) return fail('Invalid totalPoints');
  if (maxPoints === null) return fail('Invalid maxPoints');
  if (accuracy === null) return fail('Invalid accuracy');
  if (streak === null) return fail('Invalid streak');
  if (timeTaken === null) return fail('Invalid timeTaken');

  return {
    ok: true,
    value: {
      quizId,
      category,
      difficulty,
      answers: cleanAnswers,
      totalQuestions,
      correctCount,
      totalPoints,
      maxPoints,
      accuracy,
      streak,
      timeTaken,
    },
  };
}

export interface ValidQuestionInput {
  type: QuestionType;
  category: QuizCategory;
  difficulty: QuizDifficulty;
  questionText: string;
  questionImageUrl: string | null;
  options: QuestionOption[];
  correctOptionId: string;
  correctText: string | null;
  acceptableAnswers: string[] | null;
  explanation: string | null;
  hint: string | null;
  tags: string[];
}

function optionalText(value: unknown, max: number): Validation<string | null> {
  if (value === undefined || value === null || value === '') return { ok: true, value: null };
  return isBoundedString(value, max) ? { ok: true, value } : fail('invalid');
}

function stringList(value: unknown, maxItems: number, maxLength: number): Validation<string[] | null> {
  if (value === undefined || value === null) return { ok: true, value: null };
  if (!Array.isArray(value) || value.length > maxItems) return fail('invalid');
  if (!value.every((item) => isBoundedString(item, maxLength))) return fail('invalid');
  return { ok: true, value: value as string[] };
}

function validateOption(raw: unknown, index: number): Validation<QuestionOption> {
  const where = `options[${index}]`;
  if (!isRecord(raw)) return fail(`${where} must be an object`);
  const { id, text, imageUrl } = raw;
  if (!isBoundedString(id, MAX_SHORT_ID, 1)) return fail(`${where}.id is invalid`);
  if (!isBoundedString(text, MAX_OPTION_TEXT)) return fail(`${where}.text is invalid`);
  const option: QuestionOption = { id, text };
  if (imageUrl !== undefined && imageUrl !== null && imageUrl !== '') {
    if (!isAllowedKuizuImageUrl(imageUrl)) return fail(`${where}.imageUrl must be an https URL from this site's storage`);
    option.imageUrl = imageUrl;
  }
  return { ok: true, value: option };
}

export function validateQuestionInput(body: Record<string, unknown>): Validation<ValidQuestionInput> {
  const { type, category, difficulty, questionText } = body;
  if (!questionText || !type || !category || !difficulty) {
    return fail('Missing required fields: questionText, type, category, difficulty');
  }
  if (typeof type !== 'string' || !QUESTION_TYPES.has(type)) return fail('Invalid type');
  if (!isQuizCategory(category)) return fail('Invalid category');
  if (!isQuizDifficulty(difficulty)) return fail('Invalid difficulty');
  if (!isBoundedString(questionText, MAX_QUESTION_TEXT, 1)) return fail(`questionText must be at most ${MAX_QUESTION_TEXT} characters`);

  let questionImageUrl: string | null = null;
  const rawImage = body.questionImageUrl;
  if (rawImage !== undefined && rawImage !== null && rawImage !== '') {
    if (!isAllowedKuizuImageUrl(rawImage)) return fail("questionImageUrl must be an https URL from this site's storage");
    questionImageUrl = rawImage;
  }

  const rawOptions = body.options ?? [];
  if (!Array.isArray(rawOptions) || rawOptions.length > MAX_OPTIONS) return fail(`options must be an array of at most ${MAX_OPTIONS}`);
  const options: QuestionOption[] = [];
  for (const [index, raw] of rawOptions.entries()) {
    const option = validateOption(raw, index);
    if (!option.ok) return option;
    options.push(option.value);
  }

  const rawCorrect = body.correctOptionId ?? '';
  if (!isBoundedString(rawCorrect, MAX_SHORT_ID)) return fail('Invalid correctOptionId');
  if (options.length > 0 && !options.some((option) => option.id === rawCorrect)) {
    return fail('correctOptionId must match one of the options');
  }

  const correctText = optionalText(body.correctText, MAX_CORRECT_TEXT);
  if (!correctText.ok) return fail('Invalid correctText');
  const acceptableAnswers = stringList(body.acceptableAnswers, MAX_ACCEPTABLE_ANSWERS, MAX_ACCEPTABLE_ANSWER);
  if (!acceptableAnswers.ok) return fail('Invalid acceptableAnswers');
  const explanation = optionalText(body.explanation, MAX_EXPLANATION);
  if (!explanation.ok) return fail('Invalid explanation');
  const hint = optionalText(body.hint, MAX_HINT);
  if (!hint.ok) return fail('Invalid hint');
  const tags = stringList(body.tags, MAX_TAGS, MAX_TAG);
  if (!tags.ok) return fail('Invalid tags');

  return {
    ok: true,
    value: {
      type: type as QuestionType,
      category,
      difficulty,
      questionText,
      questionImageUrl,
      options,
      correctOptionId: rawCorrect,
      correctText: correctText.value,
      acceptableAnswers: acceptableAnswers.value,
      explanation: explanation.value,
      hint: hint.value,
      tags: tags.value ?? [],
    },
  };
}
