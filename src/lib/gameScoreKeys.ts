/**
 * Every key a game passes to useHighScore. The scores API stores only these;
 * add a key here when a new game starts keeping a high score.
 */
const TIMED_BUTTON_DIFFICULTIES = ['easy', 'medium', 'hard', 'expert', 'master'] as const;

export const HIGH_SCORE_GAME_KEYS: ReadonlySet<string> = new Set([
  'breakout',
  'chaos-breakout',
  'ghost-tetris',
  'jumpgame',
  'reverse-jump',
  'spaceinvaders',
  'tetris',
  ...TIMED_BUTTON_DIFFICULTIES.map((difficulty) => `timed-button-${difficulty}`),
]);

export function isHighScoreGameKey(value: unknown): value is string {
  return typeof value === 'string' && HIGH_SCORE_GAME_KEYS.has(value);
}

/**
 * The shape of the id getLocalPlayerId has always generated for a visitor
 * without a Firebase account: `player_<Date.now()>_<up to 9 base-36 chars>`.
 * Firebase uids never contain `_`, so this can never match an account's uid.
 */
const GUEST_PLAYER_ID = /^player_\d{1,16}_[a-z0-9]{0,16}$/;

export function isGuestPlayerId(value: unknown): value is string {
  return typeof value === 'string' && GUEST_PLAYER_ID.test(value);
}
