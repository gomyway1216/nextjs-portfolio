import { describe, expect, it } from 'vitest';
import { getCorrectAnswerText } from '@/lib/quizCorrectAnswer';
import { QuizDifficulty, QuizQuestionType, type QuizOption, type QuizQuestion } from '@/types/study';

const base: QuizQuestion = {
  id: 'q1',
  type: QuizQuestionType.MULTIPLE_CHOICE,
  question: 'Which port does HTTPS use?',
  explanation: '',
  difficulty: QuizDifficulty.BEGINNER,
  points: 1,
  tags: [],
  createdAt: '',
};

const withIsCorrect: QuizOption[] = [
  { id: 'a', text: 'Port 80', isCorrect: false },
  { id: 'b', text: 'Port 443', isCorrect: true },
  { id: 'c', text: 'Port 22', isCorrect: true },
];

// Public quiz payload once option-level answer fields are no longer sent.
const withoutIsCorrect = withIsCorrect.map(({ id, text }) => ({ id, text })) as QuizOption[];

describe('getCorrectAnswerText', () => {
  describe('server feedback present', () => {
    it.each([
      [QuizQuestionType.MULTIPLE_CHOICE, 'Port 443'],
      [QuizQuestionType.TRUE_FALSE, 'True'],
      [QuizQuestionType.MULTIPLE_SELECT, 'Port 443, Port 22'],
      [QuizQuestionType.SHORT_ANSWER, 'A secure transport protocol'],
    ])('uses feedback.correctAnswer for %s', (type, correctAnswer) => {
      const question = { ...base, type, options: withoutIsCorrect };
      expect(getCorrectAnswerText(question, { correctAnswer })).toBe(correctAnswer);
    });

    it('prefers feedback.correctAnswer over option isCorrect flags', () => {
      const question = { ...base, options: withIsCorrect };
      expect(getCorrectAnswerText(question, { correctAnswer: 'Port 443' })).toBe('Port 443');
    });

    it('prefers feedback.correctAnswer over expectedAnswer', () => {
      const question = { ...base, type: QuizQuestionType.SHORT_ANSWER, expectedAnswer: 'stale' };
      expect(getCorrectAnswerText(question, { correctAnswer: 'graded' })).toBe('graded');
    });
  });

  describe('fallback to quiz data', () => {
    it('uses the first isCorrect option for multiple choice', () => {
      const question = { ...base, options: withIsCorrect };
      expect(getCorrectAnswerText(question, {})).toBe('Port 443');
    });

    it('uses the isCorrect option for true/false', () => {
      const question = {
        ...base,
        type: QuizQuestionType.TRUE_FALSE,
        options: [
          { id: 't', text: 'True', isCorrect: false },
          { id: 'f', text: 'False', isCorrect: true },
        ],
      };
      expect(getCorrectAnswerText(question)).toBe('False');
    });

    it('joins all isCorrect options for multiple select', () => {
      const question = { ...base, type: QuizQuestionType.MULTIPLE_SELECT, options: withIsCorrect };
      expect(getCorrectAnswerText(question, undefined)).toBe('Port 443, Port 22');
    });

    it('uses expectedAnswer for free-form questions', () => {
      const question = { ...base, type: QuizQuestionType.SHORT_ANSWER, expectedAnswer: 'TLS over TCP' };
      expect(getCorrectAnswerText(question, {})).toBe('TLS over TCP');
    });

    it('ignores a blank feedback.correctAnswer', () => {
      const question = { ...base, options: withIsCorrect };
      expect(getCorrectAnswerText(question, { correctAnswer: '   ' })).toBe('Port 443');
    });
  });

  describe('no answer available', () => {
    it.each([
      QuizQuestionType.MULTIPLE_CHOICE,
      QuizQuestionType.TRUE_FALSE,
      QuizQuestionType.MULTIPLE_SELECT,
    ])('returns null for %s without feedback or isCorrect flags', (type) => {
      const question = { ...base, type, options: withoutIsCorrect };
      expect(getCorrectAnswerText(question, {})).toBeNull();
    });

    it('returns null when there are no options', () => {
      expect(getCorrectAnswerText(base)).toBeNull();
    });

    it('returns null for a free-form question without expectedAnswer', () => {
      expect(getCorrectAnswerText({ ...base, type: QuizQuestionType.LONG_ANSWER })).toBeNull();
    });
  });
});
