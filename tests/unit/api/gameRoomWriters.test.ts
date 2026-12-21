import { existsSync, readdirSync, readFileSync, statSync } from 'fs';
import path from 'path';
import { describe, expect, it } from 'vitest';

const ROOT = path.resolve(import.meta.dirname, '../../..');
const API = path.join(ROOT, 'src/app/api');

function routeFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const full = path.join(dir, name);
    if (statSync(full).isDirectory()) return routeFiles(full);
    return name.endsWith('.ts') ? [full] : [];
  });
}

// Multiplayer rooms live at gameRooms/* in the Realtime Database. The
// `gameAction` Cloud Function is their only server-side writer: it verifies the
// caller's ID token and checks the action against the room. A Next route that
// wrote there with the Admin SDK would skip both checks and the database rules.
describe('game room writers', () => {
  it('has no Next.js room API left', () => {
    expect(existsSync(path.join(API, 'game/room'))).toBe(false);
    expect(existsSync(path.join(ROOT, 'src/lib/gameRoom.ts'))).toBe(false);
  });

  it('has no API route that touches gameRooms/* with the Admin SDK', () => {
    const offenders = routeFiles(API).filter((file) => {
      const source = readFileSync(file, 'utf8');
      return /getRealtimeDatabase/.test(source) && /gameRooms/.test(source);
    });
    expect(offenders.map((file) => path.relative(ROOT, file))).toEqual([]);
  });

  it('keeps the room service to shared types and helpers, with no calls to the removed routes', () => {
    const source = readFileSync(path.join(ROOT, 'src/services/gameRoomService.ts'), 'utf8');
    expect(source).not.toMatch(/\/api\/game\/room/);
    expect(source).not.toMatch(/\bfetch\(/);
  });
});
