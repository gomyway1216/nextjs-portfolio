import { QuizQuestionType, type QuestionFeedback, type QuizQuestion } from '@/types/study';

/**
 * Text for the "Correct answer:" line on the quiz results screen.
 *
 * The grading result (`feedback.correctAnswer`, returned by submitQuizAttempt
 * and stored on each attempt) is preferred for every question type. It is
 * already display text: the expected answer, the correct option's text, or the
 * correct options' texts joined with ", ".
 *
 * When the grading result has no correct answer, it falls back to the quiz
 * data: `options[].isCorrect` for choice questions, `expectedAnswer` for the
 * rest. The public quiz payload may omit both, in which case this returns null
 * and the line is hidden.
 */
export function getCorrectAnswerText(
  question: QuizQuestion,
  feedback?: Pick<QuestionFeedback, 'correctAnswer'>,
): string | null {
  const fromFeedback = feedback?.correctAnswer;
  if (fromFeedback && fromFeedback.trim()) return fromFeedback;

  if (question.type === QuizQuestionType.MULTIPLE_CHOICE || question.type === QuizQuestionType.TRUE_FALSE) {
    return question.options?.find((o) => o.isCorrect)?.text || null;
  }

  if (question.type === QuizQuestionType.MULTIPLE_SELECT) {
    const correct = question.options?.filter((o) => o.isCorrect) ?? [];
    return correct.length > 0 ? correct.map((o) => o.text).join(', ') : null;
  }

  return question.expectedAnswer || null;
}
