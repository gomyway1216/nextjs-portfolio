import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

import { HIGH_SCORE_GAME_KEYS, isGuestPlayerId, isHighScoreGameKey } from '@/lib/gameScoreKeys';

function sourceFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return sourceFiles(path);
    return /\.tsx?$/.test(name) ? [path] : [];
  });
}

describe('high score game keys', () => {
  it('include every key a game passes to useHighScore, so no game has its scores refused', () => {
    const used = new Set<string>();
    for (const file of sourceFiles(join(process.cwd(), 'src/components'))) {
      const source = readFileSync(file, 'utf8');
      for (const match of source.matchAll(/useHighScore\(\s*(['"`])([^'"`]+)\1\s*\)/g)) {
        const key = match[2];
        if (key.includes('${difficulty}')) {
          for (const difficulty of ['easy', 'medium', 'hard', 'expert', 'master']) used.add(key.replace('${difficulty}', difficulty));
        } else {
          expect(key).not.toContain('${');
          used.add(key);
        }
      }
    }
    expect(used.size).toBeGreaterThan(5);
    for (const key of used) expect(HIGH_SCORE_GAME_KEYS.has(key), key).toBe(true);
  });

  it('refuse keys no game uses', () => {
    expect(isHighScoreGameKey('tetris')).toBe(true);
    expect(isHighScoreGameKey('timed-button-master')).toBe(true);
    expect(isHighScoreGameKey('timed-button-impossible')).toBe(false);
    expect(isHighScoreGameKey('../tetris')).toBe(false);
    expect(isHighScoreGameKey(1)).toBe(false);
  });
});

describe('guest player ids', () => {
  it('accept the ids getLocalPlayerId generates', () => {
    for (let i = 0; i < 50; i += 1) {
      const id = `player_${Date.now()}_${Math.random().toString(36).substring(2, 11)}`;
      expect(isGuestPlayerId(id), id).toBe(true);
    }
  });

  it('never accept a Firebase uid or anything else', () => {
    for (const id of ['AccountUidKai0000000000000001', 'aB3dE5gH7jK9mN1pQ3sT5vX7zA9c', 'player_', 'player_abc_def', 'player_1_ABC', 'player_1_x/y', 'Player_1_x', '']) {
      expect(isGuestPlayerId(id), id).toBe(false);
    }
  });
});
