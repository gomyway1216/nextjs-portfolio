import { describe, expect, it } from 'vitest';

import { getSpaceInvadersStrings, spaceInvadersLobbyError } from '@/components/game/SpaceInvaders/i18n';

/** The fixed messages the room server returns to a lobby's create and join (src/lib/gameRoom.ts, the room API routes). */
const SERVER_ERRORS = ['Room not found', 'Incorrect password', 'Game already in progress', 'Room is full', 'Missing required fields', 'Failed to create room', 'Failed to join room'];

describe('Space Invaders online lobby errors', () => {
  const en = getSpaceInvadersStrings('en').lobby;
  const ja = getSpaceInvadersStrings('ja').lobby;

  it("shows the lobby's own and the room server's errors in Japanese, with no English left in them", () => {
    for (const message of [...SERVER_ERRORS, 'Room was closed', 'Network error']) {
      const shown = spaceInvadersLobbyError(ja, message);
      expect(shown, message).not.toBe(message);
      expect(shown, message).not.toMatch(/[A-Za-z]{3,}/);
    }
    expect(spaceInvadersLobbyError(ja, 'Incorrect password')).toBe('パスワードが違います');
    expect(spaceInvadersLobbyError(ja, 'HTTP 502')).toBe('サーバーでエラーが発生しました（HTTP 502）');
  });

  it('shows them in plain English in the English page', () => {
    expect(spaceInvadersLobbyError(en, 'Room is full')).toBe('That room is full.');
    expect(spaceInvadersLobbyError(en, 'HTTP 429')).toBe('The server replied with an error (HTTP 429).');
    expect(spaceInvadersLobbyError(en, 'Room was closed')).toBe('Room was closed');
  });

  it('shows the room function’s refusal of a player it could not sign in, in both languages', () => {
    // The live `gameAction` function's reply when the anonymous sign-in failed (HTTP 401).
    const refusal = 'Unauthorized: Missing or invalid authorization header (anonymous auth is accepted)';
    expect(spaceInvadersLobbyError(ja, refusal)).toBe('サーバーで本人確認ができませんでした。ページを再読み込みしてもう一度お試しください');
    expect(spaceInvadersLobbyError(en, refusal)).toBe("The server couldn't confirm who you are. Reload the page and try again.");
  });

  it('shows a message it does not know as the server wrote it, in either language', () => {
    for (const lobby of [en, ja]) {
      expect(spaceInvadersLobbyError(lobby, 'Too many requests, slow down')).toBe('Too many requests, slow down');
      expect(spaceInvadersLobbyError(lobby, 'constructor')).toBe('constructor');
    }
  });
});
