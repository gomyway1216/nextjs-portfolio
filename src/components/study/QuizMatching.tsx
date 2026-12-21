import React from 'react';
import type { QuestionFeedback, QuizQuestion } from '@/types/study';
import { getMatchingRows, getMatchingView, setMatchingSelection } from '@/lib/quizMatching';

/** Matching question input: one select per left item, options from the right side. */
export function MatchingQuestionInput({
  question,
  answer,
  onChange,
}: {
  question: QuizQuestion;
  answer: unknown;
  onChange: (answer: string[]) => void;
}) {
  const { left, right } = getMatchingView(question);
  const selections = Array.isArray(answer) ? answer : [];

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
      <p style={{ fontSize: '14px', color: '#6b7280', marginBottom: '4px' }}>
        Match the items on the left with the correct items on the right.
      </p>
      {left.map((item, index) => (
        <div key={index} style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
          <div style={{ flex: 1, padding: '12px', backgroundColor: '#f9fafb', borderRadius: '8px', color: '#374151', fontSize: '14px', border: '1px solid #e5e7eb' }}>
            {item}
          </div>
          <span style={{ color: '#9ca3af', fontSize: '18px' }}>→</span>
          <select
            aria-label={`Match for ${item}`}
            value={typeof selections[index] === 'string' ? selections[index] : ''}
            onChange={(e) => onChange(setMatchingSelection(answer, left.length, index, e.target.value))}
            style={{
              flex: 1,
              padding: '12px',
              border: '1px solid #d1d5db',
              borderRadius: '8px',
              fontSize: '14px',
              backgroundColor: '#ffffff',
              cursor: 'pointer',
            }}
          >
            <option value="">Select match...</option>
            {right.map((option, optionIndex) => (
              <option key={optionIndex} value={option}>
                {option}
              </option>
            ))}
          </select>
        </div>
      ))}
    </div>
  );
}

/** Per-pair review of a submitted matching answer. */
export function MatchingReview({
  question,
  feedback,
  answer,
}: {
  question: QuizQuestion;
  feedback: QuestionFeedback | undefined;
  answer: unknown;
}) {
  const rows = getMatchingRows(question, feedback, answer);
  if (rows.length === 0) return null;

  return (
    <ul style={{ listStyle: 'none', padding: 0, margin: '0 0 8px 0', display: 'flex', flexDirection: 'column', gap: '6px', fontSize: '14px' }}>
      {rows.map((row, index) => {
        const color = row.isCorrect === undefined ? '#374151' : row.isCorrect ? '#166534' : '#991b1b';
        const mark = row.isCorrect === undefined ? '' : row.isCorrect ? '✓' : '✗';
        return (
          <li key={index} data-correct={row.isCorrect === undefined ? undefined : String(row.isCorrect)} style={{ color }}>
            {mark && <span aria-label={row.isCorrect ? 'Correct' : 'Incorrect'}>{mark} </span>}
            <span style={{ fontWeight: 500 }}>{row.left}</span>
            {' → '}
            <span>{row.selected || 'No answer'}</span>
            {row.isCorrect === false && row.correct !== undefined && (
              <span style={{ color: '#166534' }}> (correct: {row.correct})</span>
            )}
          </li>
        );
      })}
    </ul>
  );
}
