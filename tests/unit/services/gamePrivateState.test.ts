import { beforeEach, describe, expect, it, vi } from 'vitest';

// The database is faked: a listener per path, fed by `deliver`.
const listeners = new Map<string, (data: unknown) => void>();
const unsubscribed: string[] = [];
vi.mock('@/lib/firebaseRealtimeDb', () => ({
  subscribeToPath: (path: string, callback: (data: unknown) => void) => {
    listeners.set(path, callback);
    return () => {
      listeners.delete(path);
      unsubscribed.push(path);
    };
  },
}));

import {
  handsJsonFor,
  hiddenCards,
  hiddenGameIdOf,
  subscribeToRoomWithPrivate,
  type PrivateGameView,
} from '@/services/gamePrivateState';

const deliver = (path: string, data: unknown) => {
  const listener = listeners.get(path);
  if (!listener) throw new Error(`nothing listens to ${path}`);
  listener(data);
};

const ROOM = 'gameRooms/K7Q2';
const MINE = 'gameRoomPrivate/K7Q2/p-me/g1';

describe('subscribeToRoomWithPrivate', () => {
  beforeEach(() => {
    listeners.clear();
    unsubscribed.length = 0;
  });

  it('reads an older-format room without listening for a private view', () => {
    const seen: Array<[unknown, PrivateGameView | null]> = [];
    subscribeToRoomWithPrivate('K7Q2', 'p-me', (room, view) => seen.push([room, view]));
    deliver(ROOM, { status: 'playing', gameState: { handsJson: '{}' } });
    expect(listeners.has(MINE)).toBe(false);
    expect(seen).toEqual([[{ status: 'playing', gameState: { handsJson: '{}' } }, null]]);
  });

  it('follows this player\'s private view once the room holds a newer-format game, and only that game\'s', () => {
    const seen: Array<PrivateGameView | null> = [];
    const unsubscribe = subscribeToRoomWithPrivate('K7Q2', 'p-me', (_room, view) => seen.push(view));
    deliver(ROOM, { status: 'waiting' });
    expect(listeners.has(MINE)).toBe(false);

    deliver(ROOM, { status: 'playing', gameState: { gameId: 'g1', seq: 0 } });
    expect(listeners.has(MINE)).toBe(true);
    deliver(MINE, { gameId: 'g1', seq: 0, handJson: '[1]' });
    expect(seen.at(-1)).toEqual({ gameId: 'g1', seq: 0, handJson: '[1]' });

    // A view from another game is never this game's.
    deliver(MINE, { gameId: 'g0', seq: 0, handJson: '[9]' });
    expect(seen.at(-1)).toEqual({ gameId: 'g1', seq: 0, handJson: '[1]' });

    unsubscribe();
    expect(unsubscribed.sort()).toEqual([MINE, ROOM].sort());
  });

  it('pairs a move\'s private view with that move\'s room, whichever arrives first', () => {
    const seen: Array<PrivateGameView | null> = [];
    subscribeToRoomWithPrivate('K7Q2', 'p-me', (_room, view) => seen.push(view));
    deliver(ROOM, { status: 'playing', gameState: { gameId: 'g1', seq: 4 } });
    deliver(MINE, { gameId: 'g1', seq: 4, handJson: '[1,2,3]' });

    // Private first (the backend's order): the new hand waits for its room.
    deliver(MINE, { gameId: 'g1', seq: 5, handJson: '[1,2]' });
    expect(seen.at(-1)?.seq).toBe(4);
    deliver(ROOM, { status: 'playing', gameState: { gameId: 'g1', seq: 5 } });
    expect(seen.at(-1)?.seq).toBe(5);

    // Room first: the last hand stands in until its own arrives.
    deliver(ROOM, { status: 'playing', gameState: { gameId: 'g1', seq: 6 } });
    expect(seen.at(-1)?.seq).toBe(5);
    deliver(MINE, { gameId: 'g1', seq: 6, handJson: '[1]' });
    expect(seen.at(-1)).toEqual({ gameId: 'g1', seq: 6, handJson: '[1]' });
  });

  it('shows no view while the room is behind the only one there is', () => {
    const seen: Array<PrivateGameView | null> = [];
    subscribeToRoomWithPrivate('K7Q2', 'p-me', (_room, view) => seen.push(view));
    deliver(ROOM, { status: 'playing', gameState: { gameId: 'g1', seq: 2 } });
    deliver(MINE, { gameId: 'g1', seq: 3, handJson: '[1]' });
    expect(seen.at(-1)).toBeNull();
  });

  it('reports the room gone', () => {
    const seen: unknown[] = [];
    subscribeToRoomWithPrivate('K7Q2', 'p-me', (room) => seen.push(room));
    deliver(ROOM, null);
    expect(seen).toEqual([null]);
  });
});

describe('hidden hands', () => {
  it('knows a newer-format state by its game id', () => {
    expect(hiddenGameIdOf({ gameId: 'g1' })).toBe('g1');
    expect(hiddenGameIdOf({ handsJson: '{}' })).toBeNull();
    expect(hiddenGameIdOf(undefined)).toBeNull();
  });

  it('builds the older handsJson: own cards real, the others stand-ins of the right size', () => {
    const view = { gameId: 'g1', seq: 3, handJson: JSON.stringify([{ id: 'S4', suit: 'S', rank: 4 }]) };
    const hands = JSON.parse(handsJsonFor(JSON.stringify({ 'p-me': 1, 'p-aki': 3 }), view, 'p-me'));
    expect(hands['p-me']).toEqual([{ id: 'S4', suit: 'S', rank: 4 }]);
    expect(hands['p-aki']).toEqual(hiddenCards('p-aki', 3));
  });

  it('shows no cards of its own until the private view arrives', () => {
    const hands = JSON.parse(handsJsonFor(JSON.stringify({ 'p-me': 5, 'p-aki': 5 }), null, 'p-me'));
    expect(hands['p-me']).toEqual([]);
    expect(hands['p-aki']).toHaveLength(5);
  });
});
