import { createHash } from 'crypto';
import { NextRequest } from 'next/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  getFirestore: vi.fn(),
  getOptionalUser: vi.fn(),
  getRandomQuestions: vi.fn(),
}));

vi.mock('@/app/api/_lib/withActivityLog', () => ({
  withActivityLog: (_action: string, handler: unknown) => handler,
}));
vi.mock('@/lib/firebase-admin', () => ({
  getFirestore: mocks.getFirestore,
  getServerTimestamp: () => 'now',
}));
vi.mock('@/lib/auth-utils', () => ({ getOptionalUser: mocks.getOptionalUser }));
vi.mock('@/lib/kuizuQuestionBank', () => ({ getRandomQuestions: mocks.getRandomQuestions }));

const PASSCODE = 'open-sesame';
const QUESTIONS = [{ id: 'q1', questionText: 'Q?', correctOptionId: 'a' }];
const protectedQuiz = {
  title: 'Private quiz',
  description: 'd',
  category: 'general',
  difficulty: 'easy',
  questionCount: 1,
  questions: QUESTIONS,
  timePerQuestion: 30,
  createdBy: 'owner',
  isCustom: true,
  shareCode: 'ABC123',
  hasPasscode: true,
  passcodeHash: createHash('sha256').update(PASSCODE).digest('hex'),
};

function firestoreWith(data: Record<string, unknown>) {
  const doc = { id: 'quiz-1', exists: true, data: () => data, ref: {} };
  return {
    collection: () => ({
      doc: () => ({ get: async () => doc }),
      where: () => ({ limit: () => ({ get: async () => ({ empty: false, docs: [doc] }) }) }),
    }),
  };
}

type Route = (request: NextRequest, context: never) => Promise<Response>;
const context = (params: Record<string, string>) => ({ params: Promise.resolve(params) }) as never;

describe('passcode-protected custom quizzes', () => {
  beforeEach(() => {
    vi.resetModules();
    Object.values(mocks).forEach((mock) => mock.mockReset());
    mocks.getFirestore.mockReturnValue(firestoreWith(protectedQuiz));
  });

  async function getQuiz(url: string, headers?: Record<string, string>) {
    const { GET } = await import('@/app/api/kuizu/custom/[quizId]/route');
    const response = await (GET as unknown as Route)(new NextRequest(url, { headers }), context({ quizId: 'quiz-1' }));
    return response.json();
  }

  it('does not hand out the questions for a ?verified=true claim', async () => {
    const body = await getQuiz('https://example.com/api/kuizu/custom/quiz-1?verified=true');
    expect(body).toEqual({ requiresPasscode: true, id: 'quiz-1', title: 'Private quiz' });
  });

  it('does not hand out the questions for a wrong passcode', async () => {
    const body = await getQuiz('https://example.com/api/kuizu/custom/quiz-1', { 'x-share-passcode': 'guess' });
    expect(body).not.toHaveProperty('questions');
    expect(body.requiresPasscode).toBe(true);
  });

  it('returns the whole quiz for the right passcode', async () => {
    const body = await getQuiz('https://example.com/api/kuizu/custom/quiz-1', { 'x-share-passcode': PASSCODE });
    expect(body.questions).toEqual(QUESTIONS);
    expect(body).not.toHaveProperty('passcodeHash');
  });

  it('returns a quiz without a passcode to anyone', async () => {
    mocks.getFirestore.mockReturnValue(firestoreWith({ ...protectedQuiz, hasPasscode: false, passcodeHash: null }));
    const body = await getQuiz('https://example.com/api/kuizu/custom/quiz-1');
    expect(body.questions).toEqual(QUESTIONS);
  });

  it('shows the card but not the questions of a protected quiz by share code', async () => {
    const { GET } = await import('@/app/api/kuizu/share/[shareCode]/route');
    const response = await (GET as unknown as Route)(
      new NextRequest('https://example.com/api/kuizu/share/ABC123'),
      context({ shareCode: 'ABC123' }),
    );
    const body = await response.json();
    expect(body).toMatchObject({ id: 'quiz-1', title: 'Private quiz', questionCount: 1, hasPasscode: true, questions: [] });
    expect(body).not.toHaveProperty('passcodeHash');
  });

  it('still returns the questions of an open quiz by share code', async () => {
    mocks.getFirestore.mockReturnValue(firestoreWith({ ...protectedQuiz, hasPasscode: false, passcodeHash: null }));
    const { GET } = await import('@/app/api/kuizu/share/[shareCode]/route');
    const response = await (GET as unknown as Route)(
      new NextRequest('https://example.com/api/kuizu/share/ABC123'),
      context({ shareCode: 'ABC123' }),
    );
    expect((await response.json()).questions).toEqual(QUESTIONS);
  });

  it('verifies the passcode against the stored hash', async () => {
    const { POST } = await import('@/app/api/kuizu/custom/[quizId]/verify/route');
    const verify = async (passcode: unknown) => (POST as unknown as Route)(
      new NextRequest('https://example.com/api/kuizu/custom/quiz-1/verify', {
        method: 'POST',
        body: JSON.stringify({ passcode }),
      }),
      context({ quizId: 'quiz-1' }),
    );
    expect((await verify(PASSCODE)).status).toBe(200);
    expect((await verify('guess')).status).toBe(401);
    expect((await verify(['not', 'a', 'string'])).status).toBe(400);
    const malformed = await (POST as unknown as Route)(
      new NextRequest('https://example.com/api/kuizu/custom/quiz-1/verify', { method: 'POST', body: '{not json' }),
      context({ quizId: 'quiz-1' }),
    );
    expect(malformed.status).toBe(400);
  });
});

describe('kuizu error responses', () => {
  beforeEach(() => {
    vi.resetModules();
    Object.values(mocks).forEach((mock) => mock.mockReset());
  });

  it('keeps the internal error message out of a public 500', async () => {
    mocks.getRandomQuestions.mockImplementation(() => {
      throw new Error('internal detail: projects/secret-project/databases');
    });
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const { POST } = await import('@/app/api/kuizu/generate/route');
    const response = await (POST as unknown as Route)(
      new NextRequest('https://example.com/api/kuizu/generate', {
        method: 'POST',
        body: JSON.stringify({ category: 'general', difficulty: 'easy' }),
      }),
      undefined as never,
    );
    expect(response.status).toBe(500);
    expect(await response.json()).toEqual({ error: 'Failed to generate quiz' });
  });
});

describe('kuizuService.getCustomQuiz', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('sends the verified passcode as a header, never a verified flag', async () => {
    vi.doMock('@/lib/firebaseConnect', () => ({ auth: { currentUser: null } }));
    const fetchMock = vi.fn(async () => Response.json({ id: 'quiz-1' }));
    vi.stubGlobal('fetch', fetchMock);
    const { getCustomQuiz } = await import('@/services/kuizuService');

    await getCustomQuiz('quiz-1', PASSCODE);

    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('/api/kuizu/custom/quiz-1');
    expect((init.headers as Record<string, string>)['x-share-passcode']).toBe(PASSCODE);
  });
});
