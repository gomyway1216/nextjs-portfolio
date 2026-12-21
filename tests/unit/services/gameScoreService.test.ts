import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// Nobody is signed in and nothing is fetched: the users and the token are made up, and `fetch` is a stand-in.
const firebase = vi.hoisted(() => ({ auth: { currentUser: null as null | { uid: string; getIdToken: () => Promise<string> } } }));
vi.mock('@/lib/firebaseConnect', () => firebase);

import { getHighScores, migrateGuestScores, updateHighScore } from '@/services/gameScoreService';

const TOKEN = 'a-made-up-token';
const UID = 'AccountUidKai0000000000000001';
const GUEST = 'player_1767225600000_k3j9x0a2b';
const fetchMock = vi.fn();
const answer = (body: unknown) => ({ ok: true, status: 200, json: async () => body });

const headersOf = (call: unknown[]) => ((call[1] as RequestInit | undefined)?.headers ?? {}) as Record<string, string>;

const storage = new Map<string, string>();
const localStorage = {
  getItem: (key: string) => storage.get(key) ?? null,
  setItem: (key: string, value: string) => void storage.set(key, value),
};

beforeEach(() => {
  fetchMock.mockReset();
  storage.clear();
  vi.stubGlobal('fetch', fetchMock);
  vi.stubGlobal('localStorage', localStorage);
  vi.stubGlobal('window', { localStorage });
  firebase.auth.currentUser = null;
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('game score requests', () => {
  it('send the token with requests for the signed-in user’s own id', async () => {
    firebase.auth.currentUser = { uid: UID, getIdToken: async () => TOKEN };
    fetchMock.mockResolvedValue(answer({ scores: {} }));
    await getHighScores(UID);
    expect(headersOf(fetchMock.mock.calls[0]).Authorization).toBe(`Bearer ${TOKEN}`);

    fetchMock.mockResolvedValue(answer({ highScore: 5, isNewHighScore: true }));
    await updateHighScore('tetris', 5, UID);
    expect(headersOf(fetchMock.mock.calls[1])).toEqual({ 'Content-Type': 'application/json', Authorization: `Bearer ${TOKEN}` });
  });

  it('send no token for a guest id, signed in or not', async () => {
    fetchMock.mockResolvedValue(answer({ scores: {} }));
    await getHighScores(GUEST);
    firebase.auth.currentUser = { uid: UID, getIdToken: async () => TOKEN };
    await getHighScores(GUEST);
    for (const call of fetchMock.mock.calls) expect(headersOf(call).Authorization).toBeUndefined();
  });

  it('migrate guest scores of known games only, reading the guest id without the token', async () => {
    firebase.auth.currentUser = { uid: UID, getIdToken: async () => TOKEN };
    localStorage.setItem('game_player_id', GUEST);
    fetchMock.mockImplementation(async (url: string, init?: RequestInit) => {
      if (init?.method === 'PUT') return answer({ highScore: 0, isNewHighScore: true });
      return answer({ scores: url.includes(GUEST) ? { tetris: 900, 'retired-game': 50 } : { tetris: 100 } });
    });

    await migrateGuestScores(UID);

    const guestRead = fetchMock.mock.calls.find(([url]) => String(url).includes(GUEST))!;
    expect(headersOf(guestRead).Authorization).toBeUndefined();
    const puts = fetchMock.mock.calls.filter(([, init]) => (init as RequestInit | undefined)?.method === 'PUT');
    expect(puts).toHaveLength(1);
    expect(JSON.parse(String((puts[0][1] as RequestInit).body))).toEqual({ playerId: UID, gameKey: 'tetris', score: 900 });
    expect(headersOf(puts[0]).Authorization).toBe(`Bearer ${TOKEN}`);
  });
});
