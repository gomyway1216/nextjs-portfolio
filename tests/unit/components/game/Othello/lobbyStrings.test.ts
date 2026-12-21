import { describe, expect, it } from 'vitest';

import { getOthelloStrings, othelloLobbyError } from '@/components/game/Othello/i18n';

/** The fixed messages the room server returns to a lobby's create and join (src/lib/gameRoom.ts, the room API routes). */
const SERVER_ERRORS = ['Room not found', 'Incorrect password', 'Game already in progress', 'Room is full', 'Missing required fields', 'Failed to create room', 'Failed to join room'];

describe('Othello online lobby strings', () => {
  const en = getOthelloStrings('en').lobby;
  const ja = getOthelloStrings('ja').lobby;

  it('has every lobby string in both languages, and none of the Japanese ones left in English', () => {
    for (const key of Object.keys(en) as (keyof typeof en)[]) {
      if (key === 'errors' || key === 'httpError') continue;
      expect(ja[key], key).toBeTruthy();
      expect(ja[key], key).not.toBe(en[key]);
      expect(ja[key] as string, key).not.toMatch(/[A-Za-z]{3,}/);
    }
  });

  it("translates the lobby's own error messages into Japanese", () => {
    for (const message of ['Room was closed', 'Failed to create room', 'Failed to join room', 'Network error']) {
      expect(ja.errors[message], message).toBeTruthy();
    }
  });

  it("shows the room server's errors in Japanese, with no English left in them", () => {
    for (const message of SERVER_ERRORS) {
      const shown = othelloLobbyError(ja, message);
      expect(shown, message).not.toBe(message);
      expect(shown, message).not.toMatch(/[A-Za-z]{3,}/);
    }
    expect(othelloLobbyError(ja, 'Room not found')).toBe('このコードのルームは見つかりません');
    expect(othelloLobbyError(ja, 'HTTP 503')).toBe('サーバーでエラーが発生しました（HTTP 503）');
  });

  it("shows them in plain English in the English page", () => {
    expect(othelloLobbyError(en, 'Room not found')).toBe('No room has that code.');
    expect(othelloLobbyError(en, 'Incorrect password')).toBe("That password doesn't match the room.");
    expect(othelloLobbyError(en, 'HTTP 500')).toBe('The server replied with an error (HTTP 500).');
    expect(othelloLobbyError(en, 'Network error')).toBe('Network error');
  });

  it('shows the room function’s refusal of a player it could not sign in, in both languages', () => {
    // The live `gameAction` function's reply when the anonymous sign-in failed (HTTP 401).
    const refusal = 'Unauthorized: Missing or invalid authorization header (anonymous auth is accepted)';
    expect(othelloLobbyError(ja, refusal)).toBe('サーバーで本人確認ができませんでした。ページを再読み込みしてもう一度お試しください');
    expect(othelloLobbyError(en, refusal)).toBe("The server couldn't confirm who you are. Reload the page and try again.");
    expect(othelloLobbyError(ja, 'Unauthorizedly')).toBe('Unauthorizedly');
  });

  it('shows a message it does not know as the server wrote it, in either language', () => {
    for (const lobby of [en, ja]) {
      expect(othelloLobbyError(lobby, 'Too many requests, slow down')).toBe('Too many requests, slow down');
      expect(othelloLobbyError(lobby, 'HTTP 5000')).toBe('HTTP 5000');
      // A key inherited by every object is not a message the lobby knows.
      expect(othelloLobbyError(lobby, 'toString')).toBe('toString');
    }
  });
});
