import type { MatchingResult, QuestionFeedback, QuizQuestion } from '@/types/study';

/**
 * Matching questions arrive in one of two shapes:
 * - current: `matchingLeft` + `matchingRight` (right side already shuffled by
 *   the server, no pairing information);
 * - older: `matchingPairs` (left/right together).
 * Both are reduced to the same view. The answer is always an array of chosen
 * right items, where entry i is the match for left item i.
 */
export interface MatchingView {
  left: string[];
  right: string[];
}

/** One row of the per-pair review shown after submitting. */
export interface MatchingRow {
  left: string;
  selected: string;
  /** Unknown when the grading result has no per-pair data. */
  correct?: string;
  isCorrect?: boolean;
}

function hashString(value: string): number {
  let hash = 0x811c9dc5;
  for (let i = 0; i < value.length; i++) {
    hash ^= value.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return hash >>> 0;
}

/** Deterministic shuffle so the option order is stable across renders. */
export function stableShuffle<T>(items: readonly T[], seed: string): T[] {
  const out = [...items];
  let state = hashString(seed);
  const random = () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

function stringList(value: unknown): string[] | null {
  return Array.isArray(value) ? value.map((v) => (typeof v === 'string' ? v : String(v ?? ''))) : null;
}

export function getMatchingView(question: QuizQuestion): MatchingView {
  const left = stringList(question.matchingLeft);
  const right = stringList(question.matchingRight);
  if (left && right) return { left, right };

  const pairs = question.matchingPairs ?? [];
  return {
    left: pairs.map((p) => p.left),
    // Older responses list right items in pair order; shuffle so an option's
    // position does not point at its left item.
    right: stableShuffle(Array.from(new Set(pairs.map((p) => p.right))), question.id),
  };
}

/** Copy of `answer` with `value` chosen for left item `index`. */
export function setMatchingSelection(
  answer: unknown,
  leftCount: number,
  index: number,
  value: string,
): string[] {
  const current = Array.isArray(answer) ? answer : [];
  const next = Array.from({ length: leftCount }, (_, i) => (typeof current[i] === 'string' ? current[i] : ''));
  next[index] = value;
  return next;
}

/**
 * Per-pair review rows. Uses the grading result's `matchingResults` when the
 * server sent them; with an older server, which returned `matchingPairs` and
 * did not grade matching, the rows are worked out from those pairs.
 */
export function getMatchingRows(
  question: QuizQuestion,
  feedback: QuestionFeedback | undefined,
  answer: unknown,
): MatchingRow[] {
  const results: MatchingResult[] | undefined = feedback?.matchingResults;
  if (Array.isArray(results) && results.length > 0) {
    return results.map((r) => ({ left: r.left, selected: r.selected, correct: r.correct, isCorrect: r.isCorrect }));
  }

  const selections = Array.isArray(answer) ? answer : [];
  const selectedAt = (i: number) => (typeof selections[i] === 'string' ? (selections[i] as string) : '');

  if (question.matchingPairs && question.matchingPairs.length > 0) {
    return question.matchingPairs.map((pair, i) => ({
      left: pair.left,
      selected: selectedAt(i),
      correct: pair.right,
      isCorrect: selectedAt(i) !== '' && selectedAt(i) === pair.right,
    }));
  }

  return getMatchingView(question).left.map((left, i) => ({ left, selected: selectedAt(i) }));
}
