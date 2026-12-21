/**
 * Online card-game states made by the games' own engines (`applyAction` in each ./gameLogic, which the backend's
 * handlers were ported from), written the way the backend writes them to the database, so a faked room (see
 * fakeGameRoom) can move from turn to turn with states a real match produces rather than hand-written ones.
 *
 * Every move is a simple legal one: Shichinarabe plays the first card that fits and passes otherwise; Doubt plays one
 * card (the asked-for rank when it has one) and accepts every claim (a doubt hands the pile back, so it is asked for
 * explicitly); Daifugo plays its weakest single that beats the pile and passes otherwise.
 */

import {
  applyAction as applyDaifugo,
  createInitialDaifugoState,
  sortHand as sortDaifugoHand,
} from '../../src/components/game/Daifugo/gameLogic';
import type { DaifugoNetworkState } from '../../src/components/game/Daifugo/multiplayerTypes';
import { applyAction as applyDoubt, createInitialDoubtState } from '../../src/components/game/Doubt/gameLogic';
import type { DoubtNetworkState } from '../../src/components/game/Doubt/multiplayerTypes';
import {
  applyAction as applyShichinarabe,
  createInitialShichinarabeState,
  getPlayableCardsForPlayer,
} from '../../src/components/game/Shichinarabe/gameLogic';
import type { ShichinarabeNetworkState } from '../../src/components/game/Shichinarabe/multiplayerTypes';

let actionCount = 0;
const stamp = () => {
  actionCount += 1;
  return { actionId: `a${actionCount}`, timestamp: actionCount };
};

function expectOk<T>(result: { ok: true; state: T } | { ok: false; error: unknown }): T {
  if (!result.ok) throw new Error(`the engine refused a test move: ${JSON.stringify(result.error)}`);
  return result.state;
}

// ---------- Shichinarabe ----------

export const startShichinarabe = (playerOrder: string[]) => createInitialShichinarabeState(playerOrder);

export function stepShichinarabe(state: ShichinarabeNetworkState, move: 'auto' | 'pass' = 'auto'): ShichinarabeNetworkState {
  const playerId = state.currentTurnPlayerId;
  const card = move === 'auto' ? getPlayableCardsForPlayer(state, playerId)[0] : undefined;
  return expectOk(applyShichinarabe(state, card
    ? { ...stamp(), type: 'play', playerId, cardId: card.id }
    : { ...stamp(), type: 'pass', playerId }));
}

export function shichinarabeWire(state: ShichinarabeNetworkState): Record<string, unknown> {
  const { hands, passCounts, finishedOrder, eliminatedOrder, resultOrder, ranks, log, ...plain } = state;
  return {
    ...plain,
    handsJson: JSON.stringify(hands),
    passCountsJson: JSON.stringify(passCounts),
    finishedOrderJson: JSON.stringify(finishedOrder),
    eliminatedOrderJson: JSON.stringify(eliminatedOrder),
    resultOrderJson: JSON.stringify(resultOrder),
    ranksJson: JSON.stringify(ranks),
    logJson: JSON.stringify(log),
  };
}

// ---------- Doubt ----------

export const startDoubt = (playerOrder: string[]) => createInitialDoubtState(playerOrder);

export function stepDoubt(state: DoubtNetworkState, move: 'auto' | 'accept' | 'doubt' = 'auto'): DoubtNetworkState {
  const playerId = state.currentTurnPlayerId;
  if (state.phase === 'challenge') {
    return expectOk(applyDoubt(state, { ...stamp(), type: move === 'doubt' ? 'doubt' : 'accept', playerId }));
  }
  const hand = state.hands[playerId] ?? [];
  const card = hand.find((c) => c.rank === state.requiredRank) ?? hand[0];
  if (!card) throw new Error(`${playerId} has no card to play`);
  return expectOk(applyDoubt(state, { ...stamp(), type: 'play', playerId, cardIds: [card.id] }));
}

export function doubtWire(state: DoubtNetworkState): Record<string, unknown> {
  const { hands, pile, pendingClaim, finishedOrder, ranks, log, ...plain } = state;
  return {
    ...plain,
    handsJson: JSON.stringify(hands),
    pileJson: JSON.stringify(pile),
    pendingClaimJson: JSON.stringify(pendingClaim),
    finishedOrderJson: JSON.stringify(finishedOrder),
    ranksJson: JSON.stringify(ranks),
    logJson: JSON.stringify(log),
  };
}

// ---------- Daifugo ----------

export const startDaifugo = (playerOrder: string[]) => createInitialDaifugoState(playerOrder);

export function stepDaifugo(state: DaifugoNetworkState, move: 'auto' | 'pass' = 'auto'): DaifugoNetworkState {
  const playerId = state.currentTurnPlayerId;
  if (move === 'auto') {
    for (const card of sortDaifugoHand(state.hands[playerId] ?? [])) {
      const result = applyDaifugo(state, { ...stamp(), type: 'play', playerId, cardIds: [card.id] });
      if (result.ok) return result.state;
    }
  }
  return expectOk(applyDaifugo(state, { ...stamp(), type: 'pass', playerId }));
}

export function daifugoWire(state: DaifugoNetworkState): Record<string, unknown> {
  const { hands, pile, passes, finishedOrder, forbiddenFinishers, ranks, log, ...plain } = state;
  return {
    ...plain,
    handsJson: JSON.stringify(hands),
    pileJson: JSON.stringify(pile),
    passesJson: JSON.stringify(passes),
    finishedOrderJson: JSON.stringify(finishedOrder),
    forbiddenFinishersJson: JSON.stringify(forbiddenFinishers),
    ranksJson: JSON.stringify(ranks),
    logJson: JSON.stringify(log),
  };
}

// ---------- what the backend writes ----------

export interface RoomWrite {
  /** The room's `gameState`. */
  gameState: Record<string, unknown>;
  /** Each player's `gameRoomPrivate/<room>/<id>/<gameId>`, keyed by player id. */
  privateViews: Record<string, Record<string, unknown>>;
}

export type HiddenHandGame = 'daifugo' | 'doubt' | 'shichinarabe';

/**
 * A game state as the backend writes it for a game whose hands are kept out of the room (its `HIDDEN_*` projections
 * in functions/src/gameRoom/games): the room gets a `gameId`, each player's card count instead of the hands and, in
 * Doubt, the pile's size instead of the pile and the pending claim without its card ids; every player's own hand goes
 * to their private view. `wire` is the older format, with everything in the room (the `…Wire` functions above).
 */
export function withHiddenHands(gameType: HiddenHandGame, wire: Record<string, unknown>, seq = 0): RoomWrite {
  const gameId = 'g-test';
  const { handsJson, pileJson, pendingClaimJson, ...rest } = wire as Record<string, unknown> & {
    handsJson: string; pileJson?: string; pendingClaimJson?: string;
  };
  const hands = JSON.parse(handsJson) as Record<string, unknown[]>;
  const counts = Object.fromEntries(Object.entries(hands).map(([id, hand]) => [id, hand.length]));
  const gameState: Record<string, unknown> = { ...rest, handCountsJson: JSON.stringify(counts), gameId, seq };
  if (gameType === 'doubt') {
    const claim = JSON.parse(pendingClaimJson ?? 'null') as ({ cardIds?: string[] } & Record<string, unknown>) | null;
    if (claim) delete claim.cardIds;
    gameState.pileCount = (JSON.parse(pileJson ?? '[]') as unknown[]).length;
    gameState.pendingClaimJson = JSON.stringify(claim);
  } else if (pileJson !== undefined) {
    gameState.pileJson = pileJson; // Daifugo's pile is face up
  }
  const privateViews = Object.fromEntries(
    Object.entries(hands).map(([id, hand]) => [id, { gameId, seq, handJson: JSON.stringify(hand) }]),
  );
  return { gameState, privateViews };
}

/** Steps until the game is over (with a cap, so a bug in a step can't spin forever). */
export function playToEnd<S extends { finished: boolean }>(state: S, step: (s: S) => S, cap = 5000): S {
  let current = state;
  for (let i = 0; i < cap && !current.finished; i += 1) current = step(current);
  if (!current.finished) throw new Error(`the game was not over after ${cap} moves`);
  return current;
}
