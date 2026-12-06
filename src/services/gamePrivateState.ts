/**
 * What only this player may see of an online card game.
 *
 * The room at `gameRooms/$roomId` is readable by anyone, so for games started
 * by the current backend the hidden parts (each hand, Doubt's face-down pile,
 * Bigger Number's unrevealed pick) are not in it. The room's `gameState`
 * carries a `gameId`, public counts instead of the cards (`handCountsJson`,
 * `pileCount`), and each player's own part is at
 * `gameRoomPrivate/$roomId/$playerId/$gameId`, readable only by the signed-in
 * user that seat belongs to. A `gameState` without `gameId` is the older format
 * with everything in the room; the hooks read it as before.
 *
 * Backend: Yudai-new-portfolio-backend-ts:functions/src/gameRoom/hiddenState.ts
 */

'use client';

import { subscribeToPath } from '@/lib/firebaseRealtimeDb';

export interface PrivateGameView {
  gameId: string;
  seq: number;
  /** Daifugo / Doubt / Shichinarabe: this player's hand, JSON. */
  handJson?: string;
  /** Bigger Number: this player's pending pick for the round (or null), JSON. */
  pickJson?: string;
}

/** The game id of a state whose hidden parts are kept out of the room, or null (older format, or no game). */
export function hiddenGameIdOf(gameState: unknown): string | null {
  if (!gameState || typeof gameState !== 'object') return null;
  const gameId = (gameState as { gameId?: unknown }).gameId;
  return typeof gameId === 'string' && gameId.length > 0 ? gameId : null;
}

/**
 * Follows the room and, while it holds a game in the newer format, this
 * player's private view of it. `onChange` gets the room (null once it is
 * gone) and the private view that belongs to the room's current game (null
 * until it has arrived, or for an older-format game).
 */
export function subscribeToRoomWithPrivate<R extends { gameState?: unknown }>(
  roomId: string,
  playerId: string,
  onChange: (room: R | null, privateView: PrivateGameView | null) => void,
): () => void {
  let room: R | null = null;
  let view: PrivateGameView | null = null;
  let followedGameId: string | null = null;
  let unsubscribePrivate: (() => void) | null = null;

  const emit = () => {
    const gameId = hiddenGameIdOf(room?.gameState);
    onChange(room, gameId && view?.gameId === gameId ? view : null);
  };

  const unsubscribeRoom = subscribeToPath<R>(`gameRooms/${roomId}`, (data) => {
    room = data;
    const gameId = hiddenGameIdOf(data?.gameState);
    if (gameId !== followedGameId) {
      unsubscribePrivate?.();
      unsubscribePrivate = null;
      view = null;
      followedGameId = gameId;
      if (gameId) {
        unsubscribePrivate = subscribeToPath<PrivateGameView>(
          `gameRoomPrivate/${roomId}/${playerId}/${gameId}`,
          (next) => {
            view = next;
            emit();
          },
        );
      }
    }
    emit();
  });

  return () => {
    unsubscribeRoom();
    unsubscribePrivate?.();
  };
}

function parseJson<T>(s: string | undefined, fallback: T): T {
  if (typeof s !== 'string') return fallback;
  try { return JSON.parse(s) as T; } catch { return fallback; }
}

/**
 * Stand-ins for cards this player may not see. They carry only how many
 * there are, so the screens that show other players' card counts (or the
 * pile's) keep reading `hands[id].length` / `pile.length`.
 */
export function hiddenCards(owner: string, count: number): Array<{ id: string; suit: 'S'; rank: number }> {
  return Array.from({ length: Math.max(0, Math.floor(count)) }, (_, i) => ({ id: `hidden-${owner}-${i}`, suit: 'S', rank: 0 }));
}

/**
 * A `handsJson` as the older format had it, built from the public counts and
 * this player's own hand: their cards are real, everyone else's are stand-ins.
 * Until the private view arrives this player's hand is empty rather than
 * stand-ins, so no fake card is ever offered to play.
 */
export function handsJsonFor(
  handCountsJson: string | undefined,
  privateView: PrivateGameView | null,
  playerId: string,
): string {
  const counts = parseJson<Record<string, number>>(handCountsJson, {});
  const hands: Record<string, unknown[]> = {};
  for (const [id, count] of Object.entries(counts)) {
    if (id !== playerId) hands[id] = hiddenCards(id, count);
  }
  hands[playerId] = parseJson<unknown[]>(privateView?.handJson, []);
  return JSON.stringify(hands);
}
