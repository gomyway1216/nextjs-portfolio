import { describe, expect, it, vi } from 'vitest';

// The hook's module reaches Firebase through these; none of it runs here.
vi.mock('@/lib/firebaseRealtimeDb', () => ({ subscribeToPath: () => () => undefined }));
vi.mock('@/services/gameActionClient', () => ({}));

import { withOwnPick } from '@/components/game/BiggerNumber/useBiggerNumberMultiplayer';

const view = (pick: unknown) => ({ gameId: 'g1', seq: 2, pickJson: JSON.stringify(pick) });
const picked = { actionId: 'a', playerId: 'p-me', round: 3, timestamp: 1 };

describe('Bigger Number: this player\'s own pick in a game that keeps picks out of the room', () => {
  it('fills in the card from the private view', () => {
    const raw = { gameId: 'g1', round: 3, pendingPicks: { 'p-me': picked, 'p-aki': { ...picked, playerId: 'p-aki' } } };
    const merged = withOwnPick(raw as never, view({ ...picked, card: 7 }), 'p-me');
    expect(merged?.pendingPicks?.['p-me']?.card).toBe(7);
    // The opponent's stays without one.
    expect(merged?.pendingPicks?.['p-aki']?.card).toBeUndefined();
  });

  it('ignores a private pick from another round, or none yet', () => {
    const raw = { gameId: 'g1', round: 3, pendingPicks: { 'p-me': picked } };
    expect(withOwnPick(raw as never, view({ ...picked, round: 2, card: 4 }), 'p-me')).toBe(raw);
    expect(withOwnPick(raw as never, null, 'p-me')).toBe(raw);
  });

  it('leaves an older-format state alone (its picks carry their cards)', () => {
    const raw = { round: 3, pendingPicks: { 'p-me': { ...picked, card: 'dragon' } } };
    expect(withOwnPick(raw as never, view({ ...picked, card: 1 }), 'p-me')).toBe(raw);
  });
});
