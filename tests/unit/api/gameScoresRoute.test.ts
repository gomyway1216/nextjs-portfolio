import { NextRequest } from 'next/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { FakeFirestore } from './medalFloor/fakeFirebase';

// GET/PUT /api/game/scores against an in-memory Firestore and made-up accounts.
// What matters: whose record a request reaches, and what it may store there.

const fakes = vi.hoisted(() => ({
  db: null as unknown,
  accounts: {
    'fake-token-kai': { uid: 'AccountUidKai0000000000000001', firebase: { sign_in_provider: 'password' } },
    'fake-token-mio': { uid: 'AccountUidMio0000000000000002', firebase: { sign_in_provider: 'google.com' } },
    'fake-token-anon': { uid: 'AnonUidGuest00000000000000003', firebase: { sign_in_provider: 'anonymous' } },
  } as Record<string, { uid: string }>,
}));

vi.mock('@/lib/firebase-admin', () => ({
  getFirestore: () => fakes.db,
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

const KAI = 'AccountUidKai0000000000000001';
const MIO = 'AccountUidMio0000000000000002';
const ANON = 'AnonUidGuest00000000000000003';
// The shape getLocalPlayerId generates.
const GUEST = 'player_1767225600000_k3j9x0a2b';

const db = () => fakes.db as FakeFirestore;
const stored = (playerId: string, gameKey: string) => db().read(`game_scores/${playerId}/scores/${gameKey}`);

function put(body: unknown, init: { token?: string; ip?: string; raw?: string } = {}): NextRequest {
  const headers: Record<string, string> = { 'content-type': 'application/json', 'x-real-ip': init.ip ?? '198.51.100.20' };
  if (init.token) headers.authorization = `Bearer ${init.token}`;
  return new NextRequest('https://scores.example.test/api/game/scores', {
    method: 'PUT',
    headers,
    body: init.raw ?? JSON.stringify(body),
  });
}

function get(playerId: string, token?: string): NextRequest {
  const headers: Record<string, string> = {};
  if (token) headers.authorization = `Bearer ${token}`;
  return new NextRequest(`https://scores.example.test/api/game/scores?playerId=${encodeURIComponent(playerId)}`, { headers });
}

async function callPut(request: NextRequest) {
  const { PUT } = await import('@/app/api/game/scores/route');
  const response = await PUT(request, undefined as never);
  return { status: response!.status, body: (await response!.json()) as Record<string, unknown> };
}

async function callGet(request: NextRequest) {
  const { GET } = await import('@/app/api/game/scores/route');
  const response = await GET(request, undefined as never);
  return { status: response!.status, body: (await response!.json()) as Record<string, unknown> };
}

beforeEach(() => {
  vi.resetModules(); // a fresh rate limiter for every test
  fakes.db = new FakeFirestore();
  vi.spyOn(console, 'error').mockImplementation(() => {});
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('PUT /api/game/scores', () => {
  it('saves a guest score under the guest id, with no token', async () => {
    const { status, body } = await callPut(put({ playerId: GUEST, gameKey: 'tetris', score: 1200 }));
    expect(status).toBe(200);
    expect(body).toEqual({ highScore: 1200, isNewHighScore: true });
    expect(stored(GUEST, 'tetris')).toMatchObject({ gameKey: 'tetris', highScore: 1200 });
  });

  it('saves a signed-in score under the token uid', async () => {
    const { status } = await callPut(put({ playerId: KAI, gameKey: 'timed-button-expert', score: 88 }, { token: 'fake-token-kai' }));
    expect(status).toBe(200);
    expect(stored(KAI, 'timed-button-expert')).toMatchObject({ highScore: 88 });
  });

  it('keeps using the record an anonymous Firebase guest already has under its uid', async () => {
    db().docs.set(`game_scores/${ANON}/scores/breakout`, { gameKey: 'breakout', highScore: 50 });
    const { body } = await callPut(put({ playerId: ANON, gameKey: 'breakout', score: 70 }, { token: 'fake-token-anon' }));
    expect(body).toEqual({ highScore: 70, isNewHighScore: true });
    expect(stored(ANON, 'breakout')).toMatchObject({ highScore: 70 });
  });

  it("ignores another player's id in the body when a token is sent: the token's uid is the record", async () => {
    db().docs.set(`game_scores/${MIO}/scores/tetris`, { gameKey: 'tetris', highScore: 10 });
    const { status } = await callPut(put({ playerId: MIO, gameKey: 'tetris', score: 999_999 }, { token: 'fake-token-kai' }));
    expect(status).toBe(200);
    expect(stored(MIO, 'tetris')).toMatchObject({ highScore: 10 });
    expect(stored(KAI, 'tetris')).toMatchObject({ highScore: 999_999 });
  });

  it.each([KAI, ANON, 'someArbitraryId', 'player_x'])('refuses to write id %s without a token', async (playerId) => {
    const { status } = await callPut(put({ playerId, gameKey: 'tetris', score: 1 }));
    expect(status).toBe(403);
    expect(db().writes).toBe(0);
  });

  it('refuses a token that does not verify, instead of treating it as a guest', async () => {
    const { status } = await callPut(put({ playerId: GUEST, gameKey: 'tetris', score: 1 }, { token: 'forged' }));
    expect(status).toBe(401);
    expect(db().writes).toBe(0);
  });

  it.each([
    ['an unknown game', { gameKey: 'not-a-game', score: 1 }],
    ['a path in the game key', { gameKey: '../other', score: 1 }],
    ['a negative score', { gameKey: 'tetris', score: -1 }],
    ['NaN as text', { gameKey: 'tetris', score: 'NaN' }],
    ['a score past the cap', { gameKey: 'tetris', score: 1_000_000_001 }],
    ['a score as text', { gameKey: 'tetris', score: '100' }],
  ])('refuses %s', async (_case, fields) => {
    const { status } = await callPut(put({ playerId: GUEST, ...fields }));
    expect(status).toBe(400);
    expect(db().writes).toBe(0);
  });

  it('refuses a body over the size cap', async () => {
    const { status } = await callPut(put({ playerId: GUEST, gameKey: 'tetris', score: 1, pad: 'x'.repeat(2_000) }));
    expect(status).toBe(413);
  });

  it('refuses a body that is not JSON', async () => {
    const { status } = await callPut(put(null, { raw: 'not json' }));
    expect(status).toBe(400);
  });

  it('does not lower a stored high score', async () => {
    db().docs.set(`game_scores/${GUEST}/scores/jumpgame`, { gameKey: 'jumpgame', highScore: 500 });
    const { body } = await callPut(put({ playerId: GUEST, gameKey: 'jumpgame', score: 100 }));
    expect(body).toEqual({ highScore: 500, isNewHighScore: false });
  });

  it('limits how often one address can write', async () => {
    const statuses: number[] = [];
    for (let i = 0; i < 121; i += 1) {
      statuses.push((await callPut(put({ playerId: GUEST, gameKey: 'tetris', score: i }, { ip: '203.0.113.9' }))).status);
    }
    expect(statuses.slice(0, 120).every((status) => status === 200)).toBe(true);
    expect(statuses[120]).toBe(429);
    // Another address is not affected.
    expect((await callPut(put({ playerId: GUEST, gameKey: 'tetris', score: 1 }, { ip: '203.0.113.10' }))).status).toBe(200);
  });
});

describe('GET /api/game/scores', () => {
  beforeEach(() => {
    db().docs.set(`game_scores/${KAI}/scores/tetris`, { gameKey: 'tetris', highScore: 4000 });
    db().docs.set(`game_scores/${GUEST}/scores/breakout`, { gameKey: 'breakout', highScore: 30 });
  });

  it('reads a guest record without a token', async () => {
    expect(await callGet(get(GUEST))).toEqual({ status: 200, body: { scores: { breakout: 30 } } });
  });

  it("reads the signed-in player's own record", async () => {
    expect(await callGet(get(KAI, 'fake-token-kai'))).toEqual({ status: 200, body: { scores: { tetris: 4000 } } });
  });

  it("refuses to read an account's record without a token", async () => {
    const { status, body } = await callGet(get(KAI));
    expect(status).toBe(403);
    expect(body).not.toHaveProperty('scores');
  });

  it("gives another signed-in player their own record, not the one they asked for", async () => {
    expect(await callGet(get(KAI, 'fake-token-mio'))).toEqual({ status: 200, body: { scores: {} } });
  });

  it('refuses a missing playerId without a token', async () => {
    const { GET } = await import('@/app/api/game/scores/route');
    const response = await GET(new NextRequest('https://scores.example.test/api/game/scores'), undefined as never);
    expect(response!.status).toBe(400);
  });
});
