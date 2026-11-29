import { describe, expect, it } from 'vitest';

import { formatDaifugoLogCards, formatDaifugoLogDetail } from '@/components/game/Daifugo/errorMessages';
import type { DaifugoLogEntry } from '@/components/game/Daifugo/multiplayerTypes';
import { applyAction, createInitialDaifugoState } from '@/components/game/Daifugo/gameLogic';
import en from '@/locales/en/common.json';
import ja from '@/locales/ja/common.json';

type Dictionary = { [key: string]: string | Dictionary };

/** A stand-in for i18next's `t`: looks the dotted key up in one language's file. */
function translator(dictionary: unknown) {
  return (key: string): string => {
    const value = key.split('.').reduce<string | Dictionary | undefined>(
      (node, part) => (node && typeof node === 'object' ? node[part] : undefined),
      dictionary as Dictionary,
    );
    if (typeof value !== 'string') throw new Error(`missing translation: ${key}`);
    return value;
  };
}

const ENGINE_DETAILS = ['Round 2 started', 'Round finished', 'Revolution toggled', 'Eleven-back active'];

describe('formatDaifugoLogDetail', () => {
  it('shows the engine\'s fixed log details in Japanese', () => {
    const t = translator(ja);
    expect(ENGINE_DETAILS.map((detail) => formatDaifugoLogDetail(t, detail))).toEqual([
      'ラウンド 2',
      'ラウンド終了',
      '革命',
      '11バック',
    ]);
  });

  it('leaves no English engine wording in the Japanese log', () => {
    const t = translator(ja);
    for (const detail of ENGINE_DETAILS) {
      expect(formatDaifugoLogDetail(t, detail)).not.toMatch(/[A-Za-z]{3,}/);
    }
  });

  it('shows them in English too', () => {
    const t = translator(en);
    expect(ENGINE_DETAILS.map((detail) => formatDaifugoLogDetail(t, detail))).toEqual([
      'Round 2',
      'round end',
      'Revolution',
      '11-Back',
    ]);
  });

  it('passes an unknown detail through unchanged', () => {
    expect(formatDaifugoLogDetail(translator(ja), 'something else')).toBe('something else');
  });

  it('covers the detail a next round really starts with', () => {
    const state = createInitialDaifugoState(['a', 'b', 'c'], { round: 3 });
    const detail = state.log[0]?.detail;
    expect(detail).toBeDefined();
    expect(formatDaifugoLogDetail(translator(ja), detail!)).toBe('ラウンド 3');
  });

  it('covers the detail a jack really writes (eleven-back)', () => {
    const start = createInitialDaifugoState(['a', 'b', 'c']);
    const leader = start.currentTurnPlayerId;
    const jack = { id: 'jack', suit: 'S' as const, rank: 11 };
    const state = { ...start, hands: { ...start.hands, [leader]: [jack, ...start.hands[leader]] } };
    const result = applyAction(state, {
      actionId: 'act',
      type: 'play',
      playerId: leader,
      cardIds: [jack.id],
      timestamp: 1,
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const details = result.state.log.map((entry) => entry.detail).filter((detail): detail is string => !!detail);
    expect(details).toContain('Eleven-back active');
    for (const detail of details) {
      expect(formatDaifugoLogDetail(translator(ja), detail)).not.toMatch(/[A-Za-z]{3,}/);
    }
  });
});

describe('formatDaifugoLogCards', () => {
  /** The log line as the match screens build it, with i18next's {{…}} filled in. */
  const line = (dictionary: unknown, entry: DaifugoLogEntry) => {
    const t = translator(dictionary);
    const key = entry.playKind === 'straight' ? 'logStraight' : 'logPlayed';
    const params: Record<string, unknown> = { cards: formatDaifugoLogCards(entry), count: entry.cardCount };
    return t(`games.daifugo.ui.${key}`).replace(/\{\{(\w+)\}\}/g, (_, name: string) => String(params[name]));
  };

  /** The play log entry the engine writes for `cards`, read back as an online room's state is (its log is JSON). */
  const played = (cards: { id: string; suit: 'S' | 'H' | 'D' | 'C'; rank: number }[]): DaifugoLogEntry => {
    const start = createInitialDaifugoState(['a', 'b', 'c']);
    const leader = start.currentTurnPlayerId;
    const state = { ...start, hands: { ...start.hands, [leader]: [...cards, ...start.hands[leader]] } };
    const result = applyAction(state, { actionId: 'act', type: 'play', playerId: leader, cardIds: cards.map((c) => c.id), timestamp: 1 });
    expect(result.ok).toBe(true);
    if (!result.ok) throw new Error('not played');
    const log = JSON.parse(JSON.stringify(result.state.log)) as DaifugoLogEntry[];
    return log.filter((entry) => entry.type === 'play' && !entry.detail).at(-1)!;
  };

  it('shows every card of a pair the engine logged, with its suit, in English and Japanese', () => {
    const entry = played([
      { id: 'x-s6', suit: 'S', rank: 6 },
      { id: 'x-h6', suit: 'H', rank: 6 },
    ]);
    expect(entry.signature).toBe('HS');
    expect(formatDaifugoLogCards(entry)).toBe('♥6♠6');
    expect(line(en, entry)).toBe('played ♥6♠6');
    expect(line(ja, entry)).toBe('♥6♠6 を2枚出した');
  });

  it('shows a straight the engine logged with its suit', () => {
    const entry = played([
      { id: 'x-d7', suit: 'D', rank: 7 },
      { id: 'x-d8', suit: 'D', rank: 8 },
      { id: 'x-d9', suit: 'D', rank: 9 },
    ]);
    expect(formatDaifugoLogCards(entry)).toBe('♦7-♦9');
    expect(line(en, entry)).toBe('played a straight ♦7-♦9');
  });

  it('shows only the rank of an entry written without suits, which is all such an entry holds', () => {
    expect(formatDaifugoLogCards({ id: 'l1', type: 'play', playerId: 'p', playKind: 'group', cardCount: 2, rankKey: 6, timestamp: 1 })).toBe('6');
  });
});
