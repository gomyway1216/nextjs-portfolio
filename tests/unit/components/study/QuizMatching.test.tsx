import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { MatchingQuestionInput, MatchingReview } from '@/components/study/QuizMatching';
import { QuizDifficulty, QuizQuestionType, type QuizQuestion } from '@/types/study';

const base: QuizQuestion = {
  id: 'm1',
  type: QuizQuestionType.MATCHING,
  question: 'Match',
  explanation: '',
  difficulty: QuizDifficulty.BEGINNER,
  points: 2,
  tags: [],
  createdAt: '',
};

const noop = () => {};

function optionsOf(html: string): string[] {
  return [...html.matchAll(/<option value="([^"]*)"/g)].map((m) => m[1]).filter(Boolean);
}

describe('MatchingQuestionInput', () => {
  it('renders the current shape (matchingLeft / matchingRight)', () => {
    const html = renderToStaticMarkup(
      <MatchingQuestionInput
        question={{ ...base, matchingLeft: ['A', 'B'], matchingRight: ['two', 'one'] }}
        answer={['one', '']}
        onChange={noop}
      />,
    );
    expect(html).toContain('aria-label="Match for A"');
    expect(html).toContain('aria-label="Match for B"');
    expect(optionsOf(html)).toEqual(['two', 'one', 'two', 'one']);
    expect(html).toContain('<option value="one" selected="">one</option>');
  });

  it('renders the older shape (matchingPairs)', () => {
    const html = renderToStaticMarkup(
      <MatchingQuestionInput
        question={{ ...base, matchingPairs: [{ id: 'p1', left: 'A', right: 'one' }, { id: 'p2', left: 'B', right: 'two' }] }}
        answer={undefined}
        onChange={noop}
      />,
    );
    expect(html).toContain('aria-label="Match for A"');
    expect(html).toContain('aria-label="Match for B"');
    expect([...optionsOf(html)].sort()).toEqual(['one', 'one', 'two', 'two']);
    expect(html).not.toContain('p1');
  });
});

describe('MatchingReview', () => {
  it('marks each pair from the grading result', () => {
    const html = renderToStaticMarkup(
      <MatchingReview
        question={{ ...base, matchingLeft: ['A', 'B'], matchingRight: ['two', 'one'] }}
        feedback={{
          questionId: 'm1', isCorrect: false, pointsEarned: 1, feedback: '1 of 2',
          matchingResults: [
            { left: 'A', selected: 'one', correct: 'one', isCorrect: true },
            { left: 'B', selected: '', correct: 'two', isCorrect: false },
          ],
        }}
        answer={['one', '']}
      />,
    );
    expect(html).toContain('data-correct="true"');
    expect(html).toContain('data-correct="false"');
    expect(html).toContain('No answer');
    expect(html).toContain('(correct: two)');
  });

  it('marks each pair from matchingPairs with an older backend', () => {
    const html = renderToStaticMarkup(
      <MatchingReview
        question={{ ...base, matchingPairs: [{ id: 'p1', left: 'A', right: 'one' }, { id: 'p2', left: 'B', right: 'two' }] }}
        feedback={{ questionId: 'm1', isCorrect: false, pointsEarned: 0, feedback: 'Question type not graded' }}
        answer={['two', 'two']}
      />,
    );
    expect(html.match(/data-correct="false"/g)?.length).toBe(1);
    expect(html.match(/data-correct="true"/g)?.length).toBe(1);
  });
});
