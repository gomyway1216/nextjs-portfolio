import { describe, expect, it } from 'vitest';
import { getMatchingRows, getMatchingView, setMatchingSelection, stableShuffle } from '@/lib/quizMatching';
import { QuizDifficulty, QuizQuestionType, type QuizQuestion } from '@/types/study';

const base: QuizQuestion = {
  id: 'm1',
  type: QuizQuestionType.MATCHING,
  question: 'Match protocols to ports',
  explanation: '',
  difficulty: QuizDifficulty.BEGINNER,
  points: 4,
  tags: [],
  createdAt: '',
};

const pairs = [
  { id: 'p1', left: 'HTTP', right: 'Port 80' },
  { id: 'p2', left: 'HTTPS', right: 'Port 443' },
  { id: 'p3', left: 'SSH', right: 'Port 22' },
  { id: 'p4', left: 'DNS', right: 'Port 53' },
];

const legacyQuestion: QuizQuestion = { ...base, matchingPairs: pairs };
const currentQuestion: QuizQuestion = {
  ...base,
  matchingLeft: ['HTTP', 'HTTPS', 'SSH', 'DNS'],
  matchingRight: ['Port 22', 'Port 53', 'Port 80', 'Port 443'],
};

describe('getMatchingView', () => {
  it('uses matchingLeft / matchingRight as sent', () => {
    expect(getMatchingView(currentQuestion)).toEqual({
      left: ['HTTP', 'HTTPS', 'SSH', 'DNS'],
      right: ['Port 22', 'Port 53', 'Port 80', 'Port 443'],
    });
  });

  it('builds the same view from older matchingPairs, with the right side shuffled', () => {
    const view = getMatchingView(legacyQuestion);
    expect(view.left).toEqual(['HTTP', 'HTTPS', 'SSH', 'DNS']);
    expect([...view.right].sort()).toEqual(['Port 22', 'Port 443', 'Port 53', 'Port 80']);
    expect(getMatchingView(legacyQuestion).right).toEqual(view.right);
  });

  it('returns empty lists for a matching question without data', () => {
    expect(getMatchingView(base)).toEqual({ left: [], right: [] });
  });
});

describe('stableShuffle', () => {
  it('keeps every item and is stable for a seed', () => {
    const items = ['a', 'b', 'c', 'd', 'e'];
    expect([...stableShuffle(items, 's')].sort()).toEqual(items);
    expect(stableShuffle(items, 's')).toEqual(stableShuffle(items, 's'));
  });
});

describe('setMatchingSelection', () => {
  it('fills a full-length answer aligned with the left items', () => {
    expect(setMatchingSelection(undefined, 3, 1, 'x')).toEqual(['', 'x', '']);
    expect(setMatchingSelection(['a', 'b', 'c'], 3, 2, 'z')).toEqual(['a', 'b', 'z']);
  });
});

describe('getMatchingRows', () => {
  const answer = ['Port 80', 'Port 22', '', 'Port 53'];

  it('uses per-pair results from the grading response', () => {
    const rows = getMatchingRows(currentQuestion, {
      questionId: 'm1',
      isCorrect: false,
      pointsEarned: 2,
      feedback: '2 of 4 pairs matched correctly.',
      matchingResults: [
        { left: 'HTTP', selected: 'Port 80', correct: 'Port 80', isCorrect: true },
        { left: 'HTTPS', selected: 'Port 22', correct: 'Port 443', isCorrect: false },
        { left: 'SSH', selected: '', correct: 'Port 22', isCorrect: false },
        { left: 'DNS', selected: 'Port 53', correct: 'Port 53', isCorrect: true },
      ],
    }, answer);
    expect(rows.map((r) => r.isCorrect)).toEqual([true, false, false, true]);
    expect(rows[1]).toEqual({ left: 'HTTPS', selected: 'Port 22', correct: 'Port 443', isCorrect: false });
  });

  it('works the rows out from matchingPairs with an older backend', () => {
    const rows = getMatchingRows(legacyQuestion, {
      questionId: 'm1', isCorrect: false, pointsEarned: 0, feedback: 'Question type not graded',
    }, answer);
    expect(rows).toEqual([
      { left: 'HTTP', selected: 'Port 80', correct: 'Port 80', isCorrect: true },
      { left: 'HTTPS', selected: 'Port 22', correct: 'Port 443', isCorrect: false },
      { left: 'SSH', selected: '', correct: 'Port 22', isCorrect: false },
      { left: 'DNS', selected: 'Port 53', correct: 'Port 53', isCorrect: true },
    ]);
  });

  it('shows only the selections when neither per-pair results nor pairs are available', () => {
    expect(getMatchingRows(currentQuestion, undefined, answer)).toEqual([
      { left: 'HTTP', selected: 'Port 80' },
      { left: 'HTTPS', selected: 'Port 22' },
      { left: 'SSH', selected: '' },
      { left: 'DNS', selected: 'Port 53' },
    ]);
  });
});
