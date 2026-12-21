import { NextRequest } from 'next/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { calculatePoints } from '@/types/kuizu';
import { FakeFirestore } from './medalFloor/fakeFirebase';

// POST /api/kuizu/results, POST /api/kuizu/questions and POST /api/kuizu/qrcode
// against an in-memory Firestore and made-up accounts: what is stored, and what is refused.

const fakes = vi.hoisted(() => ({
  db: null as unknown,
  accounts: {
    'fake-token-kai': { uid: 'test-uid-kai', firebase: { sign_in_provider: 'password' } },
    'fake-token-guest': { uid: 'test-uid-guest', firebase: { sign_in_provider: 'anonymous' } },
  } as Record<string, { uid: string }>,
}));

vi.mock('@/lib/firebase-admin', () => ({
  getFirestore: () => fakes.db,
  getServerTimestamp: () => 'fake-server-timestamp',
  getAuth: () => ({
    verifyIdToken: async (token: string) => {
      const account = fakes.accounts[token];
      if (!account) throw new Error('fake auth: not a token of these tests');
      return structuredClone(account);
    },
  }),
}));
vi.mock('@/app/api/_lib/withActivityLog', () => ({
  withActivityLog: (_action: string, handler: unknown) => handler,
}));

const db = () => fakes.db as FakeFirestore;
const docsIn = (collection: string) =>
  [...db().docs.entries()].filter(([path]) => path.startsWith(`${collection}/`)).map(([, data]) => data);

function post(path: string, body: unknown, init: { token?: string; ip?: string; raw?: string } = {}): NextRequest {
  const headers: Record<string, string> = { 'content-type': 'application/json', 'x-real-ip': init.ip ?? '198.51.100.30' };
  if (init.token) headers.authorization = `Bearer ${init.token}`;
  return new NextRequest(`https://kuizu.example.test${path}`, { method: 'POST', headers, body: init.raw ?? JSON.stringify(body) });
}

type Handler = (request: NextRequest, context: never) => Promise<Response | undefined>;
async function call(load: () => Promise<{ POST: Handler }>, request: NextRequest) {
  const { POST } = await load();
  const response = await POST(request, undefined as never);
  return { status: response!.status, body: (await response!.json()) as Record<string, unknown> };
}

const results = (body: unknown, init?: Parameters<typeof post>[2]) =>
  call(() => import('@/app/api/kuizu/results/route') as never, post('/api/kuizu/results', body, init));
const questions = (body: unknown, init?: Parameters<typeof post>[2]) =>
  call(() => import('@/app/api/kuizu/questions/route') as never, post('/api/kuizu/questions', body, init));
const qrcode = (body: unknown, init?: Parameters<typeof post>[2]) =>
  call(() => import('@/app/api/kuizu/qrcode/route') as never, post('/api/kuizu/qrcode', body, init));

/** A result as the solo play page sends it, scored as SoloQuizPlayer scores it. */
function soloResult(count = 10) {
  let streak = 0;
  const answers = Array.from({ length: count }, (_, i) => {
    const isCorrect = i % 3 !== 2;
    streak = isCorrect ? streak + 1 : 0;
    const timeTaken = 1_000 + i * 700;
    return {
      questionId: i % 2 ? `builtin_${i}` : `0b6f1d2e-9a3c-4f5e-8d7a-${String(i).padStart(12, '0')}`,
      ...(i % 4 === 3 ? { textAnswer: 'Tokyo' } : { selectedOptionId: i % 5 === 0 ? 'true' : 'b' }),
      isCorrect,
      timeTaken,
      points: calculatePoints(isCorrect, timeTaken, 30_000, streak),
    };
  });
  const correctCount = answers.filter((a) => a.isCorrect).length;
  return {
    quizId: '4c1e9d2a-7b3f-4e8a-9c6d-1f2e3a4b5c6d',
    userId: 'test-uid-kai',
    category: 'geography',
    difficulty: 'normal',
    answers,
    totalQuestions: count,
    correctCount,
    totalPoints: answers.reduce((sum, a) => sum + a.points, 0),
    maxPoints: count * 1500,
    accuracy: (correctCount / count) * 100,
    streak: 3,
    timeTaken: 95_000,
  };
}

beforeEach(() => {
  vi.resetModules(); // a fresh rate limiter for every test
  fakes.db = new FakeFirestore();
  vi.spyOn(console, 'error').mockImplementation(() => {});
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('POST /api/kuizu/results', () => {
  it.each([5, 10, 20])('stores a real %i-question result and counts it for the signed-in player', async (count) => {
    const sent = soloResult(count);
    const { status } = await results(sent, { token: 'fake-token-kai' });
    expect(status).toBe(201);
    const [saved] = docsIn('kuizu_solo_results');
    expect(saved).toMatchObject({ userId: 'test-uid-kai', category: 'geography', answers: sent.answers, totalPoints: sent.totalPoints });
    expect(db().read('kuizu_user_stats/test-uid-kai')).toMatchObject({ totalQuizzesTaken: 1, totalPoints: sent.totalPoints });
  });

  it('stores a result sent without a token, with no user', async () => {
    const { status } = await results(soloResult());
    expect(status).toBe(201);
    expect(docsIn('kuizu_solo_results')[0]).toMatchObject({ userId: null });
  });

  it('keeps only the known fields of each answer', async () => {
    const sent = soloResult(2);
    (sent.answers[0] as Record<string, unknown>).extra = 'x'.repeat(1_000);
    expect((await results(sent)).status).toBe(201);
    expect(JSON.stringify(docsIn('kuizu_solo_results')[0])).not.toContain('extra');
  });

  it('clamps a very long time taken instead of refusing the result', async () => {
    expect((await results({ ...soloResult(), timeTaken: 60 * 24 * 60 * 60 * 1000 })).status).toBe(201);
    expect(docsIn('kuizu_solo_results')[0].timeTaken).toBe(7 * 24 * 60 * 60 * 1000);
  });

  it.each([
    ['a category outside the list (would be a stats field path)', { category: 'geography.hacked' }],
    ['an unknown difficulty', { difficulty: 'nightmare' }],
    ['a quiz id with a slash', { quizId: 'a/b' }],
    ['answers that are not an array', { answers: 'all right' }],
    ['too many answers', { answers: Array.from({ length: 201 }, (_, i) => ({ questionId: `q${i}`, isCorrect: true, timeTaken: 1, points: 1 })) }],
    ['an answer worth more than any answer can be', { answers: [{ questionId: 'q', isCorrect: true, timeTaken: 1, points: 3_001 }] }],
    ['an answer with a huge text', { answers: [{ questionId: 'q', textAnswer: 'x'.repeat(501), isCorrect: false, timeTaken: 1, points: 0 }] }],
    ['an answer without isCorrect', { answers: [{ questionId: 'q', timeTaken: 1, points: 0 }] }],
    ['an accuracy over 100', { accuracy: 101 }],
    ['a negative total', { totalPoints: -5 }],
    ['a total as text', { totalPoints: '9999' }],
  ])('refuses %s', async (_case, change) => {
    const { status } = await results({ ...soloResult(), ...change }, { token: 'fake-token-kai' });
    expect(status).toBe(400);
    expect(db().writes).toBe(0);
  });

  it('refuses a missing required field', async () => {
    const { quizId: _quizId, ...rest } = soloResult();
    expect((await results(rest)).status).toBe(400);
  });

  it('refuses a body over 64 KB', async () => {
    expect((await results({ ...soloResult(), pad: 'x'.repeat(70_000) })).status).toBe(413);
  });

  it('limits how many results one address can save', async () => {
    const statuses: number[] = [];
    for (let i = 0; i < 31; i += 1) statuses.push((await results(soloResult(5), { ip: '203.0.113.31' })).status);
    expect(statuses.filter((status) => status === 201)).toHaveLength(30);
    expect(statuses[30]).toBe(429);
  });
});

const QUESTION = {
  type: 'four_choice',
  category: 'geography',
  difficulty: 'easy',
  questionText: '日本で一番高い山は？',
  questionImageUrl: 'https://firebasestorage.googleapis.com/v0/b/example-bucket/o/kuizu%2Ffuji.jpg?alt=media&token=abc',
  options: [
    { id: 'a', text: '富士山' },
    { id: 'b', text: '北岳' },
    { id: 'c', text: '奥穂高岳', imageUrl: 'https://storage.googleapis.com/example-bucket/kuizu/hotaka.png' },
    { id: 'd', text: '間ノ岳' },
  ],
  correctOptionId: 'a',
  explanation: 'Mount Fuji is 3,776 m.',
  tags: ['japan', 'mountains'],
};

describe('POST /api/kuizu/questions', () => {
  it('stores a question from a signed-in account', async () => {
    const { status } = await questions(QUESTION, { token: 'fake-token-kai' });
    expect(status).toBe(201);
    expect(docsIn('kuizu_questions')[0]).toMatchObject({ ...QUESTION, createdBy: 'test-uid-kai', isBuiltIn: false, hint: null });
  });

  it('stores a fill-in-the-blank question with no options and no image', async () => {
    const { status } = await questions(
      { type: 'fill_in_blank', category: 'english_vocab', difficulty: 'hard', questionText: 'Ephemeral means ___', correctOptionId: '', correctText: 'short-lived', acceptableAnswers: ['brief'] },
      { token: 'fake-token-kai' },
    );
    expect(status).toBe(201);
    expect(docsIn('kuizu_questions')[0]).toMatchObject({ questionImageUrl: null, options: [], correctText: 'short-lived' });
  });

  it('refuses an anonymous guest and a request without a token', async () => {
    expect((await questions(QUESTION, { token: 'fake-token-guest' })).status).toBe(403);
    expect((await questions(QUESTION)).status).toBe(401);
    expect(db().writes).toBe(0);
  });

  it.each([
    ['an http image', { questionImageUrl: 'http://storage.googleapis.com/example-bucket/x.png' }],
    ['an image on another host', { questionImageUrl: 'https://evil.example/x.png' }],
    ['a javascript: image', { questionImageUrl: 'javascript:alert(1)' }],
    ['a look-alike host', { questionImageUrl: 'https://storage.googleapis.com.evil.example/x.png' }],
    ['an option image on another host', { options: [{ id: 'a', text: 'A', imageUrl: 'https://evil.example/a.png' }] }],
    ['an unknown type', { type: 'essay' }],
    ['an unknown category', { category: 'secret' }],
    ['a huge question', { questionText: 'x'.repeat(1_001) }],
    ['too many options', { options: Array.from({ length: 11 }, (_, i) => ({ id: `o${i}`, text: 'x' })) }],
    ['an option without an id', { options: [{ text: 'A' }] }],
    ['a correct answer that is none of the options', { correctOptionId: 'z' }],
    ['too many tags', { tags: Array.from({ length: 21 }, (_, i) => `t${i}`) }],
    ['a tag that is not text', { tags: [{ nested: true }] }],
  ])('refuses %s', async (_case, change) => {
    const { status } = await questions({ ...QUESTION, ...change }, { token: 'fake-token-kai' });
    expect(status).toBe(400);
    expect(db().writes).toBe(0);
  });

  it('refuses a body over 32 KB', async () => {
    expect((await questions({ ...QUESTION, pad: 'x'.repeat(40_000) }, { token: 'fake-token-kai' })).status).toBe(413);
  });
});

describe('POST /api/kuizu/qrcode', () => {
  it.each(['Xq3vB9kLm2Pn7Rt5Ws8Y', '4c1e9d2a-7b3f-4e8a-9c6d-1f2e3a4b5c6d'])('makes a QR code for the quiz id %s', async (quizId) => {
    const { status, body } = await qrcode({ quizId });
    expect(status).toBe(200);
    expect(body.shareUrl).toMatch(new RegExp(`/tools/kuizu/custom/${quizId}$`));
    expect(String(body.qrCodeDataUrl)).toMatch(/^data:image\/png;base64,/);
  });

  it.each(['../../admin', 'a/b', 'x?y=1', 'id with spaces', 'x'.repeat(129), 42])('refuses the id %s', async (quizId) => {
    expect((await qrcode({ quizId })).status).toBe(400);
  });

  it('limits how many codes one address can make', async () => {
    const statuses: number[] = [];
    for (let i = 0; i < 31; i += 1) statuses.push((await qrcode({ quizId: 'Xq3vB9kLm2Pn7Rt5Ws8Y' }, { ip: '203.0.113.32' })).status);
    expect(statuses[29]).toBe(200);
    expect(statuses[30]).toBe(429);
  });
});
