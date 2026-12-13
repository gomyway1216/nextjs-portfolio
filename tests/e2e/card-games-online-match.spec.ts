import { test, expect, type Locator, type Page } from './fixtures';

import {
  daifugoWire,
  doubtWire,
  playToEnd,
  shichinarabeWire,
  startDaifugo,
  startDoubt,
  startShichinarabe,
  stepDaifugo,
  stepDoubt,
  stepShichinarabe,
  withHiddenHands,
  type RoomWrite,
} from './cardGameEngine';
import { ME, daifugoRoom, doubtRoom, enterOnlineMatch, joinOnlineMatch, shichinarabeRoom } from './cardGameRooms';
import { fakeGameRoom, type FakeRoom, type FakeRoomOptions } from './fakeGameRoom';
import { arrived } from './streamedPage';
import { getDaifugoLobbyStrings } from '../../src/components/game/Daifugo/lobbyStrings';
import { getDoubtLobbyStrings, getDoubtStrings } from '../../src/components/game/Doubt/i18n';
import { getShichinarabeLobbyStrings, getShichinarabeStrings } from '../../src/components/game/Shichinarabe/i18n';

// The online match screens of Daifugo, Shichinarabe and Doubt, on a phone, with a room faked in the browser (no
// backend in CI: see fakeGameRoom). They used to be English only in the Japanese site, and Shichinarabe's board and
// Doubt's hand ran off the side of the phone, taking the whole page with them.

type Language = 'ja' | 'en';

test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, deviceScaleFactor: 2 });

async function openGame(page: Page, slug: string, room: FakeRoomOptions, language: Language): Promise<FakeRoom> {
  const fake = await fakeGameRoom(page, room);
  const site = test.info().project.use.baseURL ?? 'http://localhost:3000';
  await page.context().addCookies([{ name: 'i18nextLng', value: language, url: site }]);
  expect((await page.goto(`/games/${slug}`))?.status()).toBe(200);
  await arrived(page);
  return fake;
}

async function openMatch(page: Page, slug: string, room: FakeRoomOptions, language: Language, online: string, lobby: {
  createRoom: string; yourName: string; roomPassword: string; create: string;
}): Promise<FakeRoom> {
  const fake = await openGame(page, slug, room, language);
  await enterOnlineMatch(page, { online, ...lobby });
  return fake;
}

/** A three-player room hosted by Aki, which this browser joins as its second player. */
const AKI = { id: 'p-aki', name: 'Aki' };
const BEN = { id: 'p-ben', name: 'Benjamin' };
const SEATS = [AKI, ME, BEN];
const ORDER = SEATS.map((p) => p.id);
const guestRoom = (gameType: string, playerIdKey: string, write: RoomWrite): FakeRoomOptions => ({
  gameType, roomId: 'K7Q2', me: ME, playerIdKey, players: SEATS, hostId: AKI.id, status: 'playing', ...write,
});

/** Sends the room and the private views to the page, as the backend writes a move. */
const send = (fake: FakeRoom, write: RoomWrite) => fake.update(write.gameState, undefined, write.privateViews);

// As the backend writes these games now: hands (and Doubt's pile) out of the room, each player's in their private view.
let seq = 0;
const shichinarabeWrite = (state: Parameters<typeof shichinarabeWire>[0]) => withHiddenHands('shichinarabe', shichinarabeWire(state), ++seq);
const doubtWrite = (state: Parameters<typeof doubtWire>[0]) => withHiddenHands('doubt', doubtWire(state), ++seq);
const daifugoWrite = (state: Parameters<typeof daifugoWire>[0]) => withHiddenHands('daifugo', daifugoWire(state), ++seq);

/** None of the engines' English log details or move errors reach the page. */
const ENGINE_ENGLISH = /Game started|Game finished|Eliminated \(pass limit\)|Revealed on elimination|Player finished|Auto-accepted|doubter takes pile|claimant takes pile|Round finished|Not your turn|No claim to challenge/;

const sideways = (page: Page) =>
  page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

/** `target` is below the site toolbar and is what a tap at its centre hits. */
async function expectClearOfToolbar(target: Locator, what: string) {
  await expect
    .poll(() => target.evaluate((element) => {
      const toolbar = document.querySelector('div[class*="toolbar"].sticky.top-0');
      if (!toolbar) throw new Error('the site toolbar was not found on the page');
      const box = element.getBoundingClientRect();
      const hit = document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2);
      return {
        belowBar: box.top >= toolbar.getBoundingClientRect().bottom,
        onTop: hit !== null && element.contains(hit),
      };
    }), what)
    .toEqual({ belowBar: true, onTop: true });
}

for (const language of ['ja', 'en'] as const) {
  test(`Shichinarabe online (${language}): the board fits inside its panel and the match speaks the page's language`, async ({ page }) => {
    const t = getShichinarabeStrings(language);
    const lobby = getShichinarabeLobbyStrings(language);
    await openMatch(page, 'shichinarabe', shichinarabeRoom(), language, t.menuOnline, lobby);

    const title = page.getByRole('heading', { name: lobby.matchTitle, exact: true });
    await expect(title).toBeVisible();
    await expectClearOfToolbar(title, 'the match title');
    await expect(page.getByTestId('shichinarabe-online-status')).toHaveText(`${lobby.playerCount(4)} · ${t.yourTurn}`);
    await expect(page.getByRole('button', { name: t.pass, exact: true })).toBeVisible();
    await expect(page.getByText(t.logStart, { exact: true })).toBeVisible();

    const board = page.getByTestId('shichinarabe-online-board');
    await expect(board).toBeVisible();
    const fit = await board.evaluate((element) => {
      const panel = element.parentElement!.getBoundingClientRect();
      const box = element.getBoundingClientRect();
      // The last column of every suit: the king's slot.
      const rows = [...element.children].map((row) => row.lastElementChild!.getBoundingClientRect().right);
      return {
        overflow: element.scrollWidth - element.clientWidth,
        inPanel: box.left >= panel.left && box.right <= panel.right,
        kingsInPanel: rows.every((right) => right <= panel.right),
        inWindow: box.right <= window.innerWidth,
      };
    });
    expect({ inPanel: fit.inPanel, kingsInPanel: fit.kingsInPanel, inWindow: fit.inWindow }).toEqual({ inPanel: true, kingsInPanel: true, inWindow: true });
    expect(fit.overflow, 'the board scrolls sideways inside its panel').toBeLessThanOrEqual(0);
    expect(await page.getByTestId('shichinarabe-online-hand').evaluate((e) => e.scrollWidth - e.clientWidth)).toBeLessThanOrEqual(0);
    expect(await sideways(page), 'the page scrolls sideways').toBeLessThanOrEqual(0);
  });
}

for (const format of ['hidden', 'older'] as const) {
  test(`Doubt online (ja, ${format} format): the hand wraps on a phone, and the log and results are in Japanese`, async ({ page }) => {
    const t = getDoubtStrings('ja');
    const lobby = getDoubtLobbyStrings('ja');
    await openMatch(page, 'doubt', doubtRoom(false, 'challenge', 'playing', format), 'ja', t.menuOnline, lobby);

    const title = page.getByRole('heading', { name: lobby.matchTitle, exact: true });
    await expect(title).toBeVisible();
    await expectClearOfToolbar(title, 'the match title');
    await expect(page.getByTestId('doubt-online-status')).toHaveText(t.yourTurn);
    await expect(page.getByRole('button', { name: t.doubt, exact: true })).toBeEnabled();
    // The log's first entry is the engine's "Game started", shown in the page's language.
    await expect(page.getByText(t.logStart, { exact: true })).toBeVisible();
    await expect(page.getByText('Game started')).toHaveCount(0);
    // This player's 14 cards (in the hidden format, from their private view).
    await expect(page.getByTestId('doubt-online-hand').locator(':scope > *')).toHaveCount(14);
    expect(await page.getByTestId('doubt-online-hand').evaluate((e) => e.scrollWidth - e.clientWidth)).toBeLessThanOrEqual(0);
    expect(await sideways(page), 'the page scrolls sideways').toBeLessThanOrEqual(0);
  });
}

test('Doubt online (ja): a finished room shows its results', async ({ page }) => {
  const t = getDoubtStrings('ja');
  const lobby = getDoubtLobbyStrings('ja');
  await openMatch(page, 'doubt', doubtRoom(true), 'ja', t.menuOnline, lobby);
  await expect(page.getByRole('heading', { name: t.results, exact: true })).toBeVisible();
  await expect(page.getByText(`${t.place(1)}: Yudai`, { exact: true })).toBeVisible();
  expect(await sideways(page), 'the page scrolls sideways').toBeLessThanOrEqual(0);
});

test('Daifugo online (ja): the title, room badge and log are in Japanese and the table fits', async ({ page }) => {
  const lobby = getDaifugoLobbyStrings('ja');
  await openMatch(page, 'daifugo', daifugoRoom(), 'ja', 'オンライン対戦 (3〜6人)', lobby);
  const title = page.getByRole('heading', { name: '大富豪オンライン', exact: true });
  await expect(title).toBeVisible();
  await expectClearOfToolbar(title, 'the match title');
  await expect(page.getByText(lobby.roomBadge('K7Q2'), { exact: true })).toBeVisible();
  await expect(page.getByText('ログ', { exact: true })).toBeVisible();
  await expect(page.getByText('Log', { exact: true })).toHaveCount(0);
  expect(await sideways(page), 'the page scrolls sideways').toBeLessThanOrEqual(0);
});

// The games' own engines (see cardGameEngine) make the states below, so the turns, the log and the end arrive the way a
// real match writes them, here to this browser as the room's second player.

test('Shichinarabe online (ja), as the second player: turns arrive, a refused pass is explained in Japanese, and the end shows the standings', async ({ page }) => {
  const t = getShichinarabeStrings('ja');
  const lobby = getShichinarabeLobbyStrings('ja');
  let state = startShichinarabe(ORDER);
  const fake = await openGame(page, 'shichinarabe', guestRoom('shichinarabe', 'shichinarabePlayerId', shichinarabeWrite(state)), 'ja');
  await joinOnlineMatch(page, { online: t.menuOnline, ...lobby });

  const status = page.getByTestId('shichinarabe-online-status');
  const pass = page.getByRole('button', { name: t.pass, exact: true });
  await expect(status).toHaveText(`${lobby.playerCount(3)} · ${t.waitingTurn('Aki')}`);
  await expect(pass).toBeDisabled();

  state = stepShichinarabe(state);
  send(fake, shichinarabeWrite(state));
  await expect(status).toHaveText(`${lobby.playerCount(3)} · ${t.yourTurn}`);
  await expect(pass).toBeEnabled();

  // The turn moved on before the pass got there: the server refuses it with the engine's words.
  fake.reject('submitAction', 'Not your turn');
  await pass.click();
  await expect(page.getByText(t.notYourTurn, { exact: true })).toBeVisible();
  fake.reject('submitAction', null);

  state = stepShichinarabe(state, 'pass');
  send(fake, shichinarabeWrite(state));
  await expect(status).toHaveText(`${lobby.playerCount(3)} · ${t.waitingTurn('Benjamin')}`);
  await expect(page.getByText(t.logPassed(ME.name, 1, 3), { exact: true })).toBeVisible();

  // The engine leaves the turn on the winner; the room may stay 'playing'. Nobody's turn is shown any more.
  state = playToEnd(state, (s) => stepShichinarabe(s));
  send(fake, shichinarabeWrite(state));
  await expect(page.getByRole('heading', { name: t.results, exact: true })).toBeVisible();
  await expect(status).toHaveText(lobby.playerCount(3));
  await expect(page.getByText(t.finished, { exact: true }).first()).toBeVisible();
  await expect(page.locator('body')).not.toContainText(ENGINE_ENGLISH);
  expect(await sideways(page), 'the page scrolls sideways').toBeLessThanOrEqual(0);
});

test.describe('on a desktop', () => {
  test.use({ viewport: { width: 1280, height: 800 }, hasTouch: false, deviceScaleFactor: 1 });

  test('Doubt online (en), as the second player: a claim comes to me, a refused doubt is explained, my doubt resolves, and the end shows the results', async ({ page }) => {
    const t = getDoubtStrings('en');
    const lobby = getDoubtLobbyStrings('en');
    // Play on until a claim waits on this browser's player.
    let state = startDoubt(ORDER);
    while (!(state.phase === 'challenge' && state.currentTurnPlayerId === ME.id)) state = stepDoubt(state);
    const claimant = SEATS.find((p) => p.id === state.pendingClaim!.playerId)!.name;
    const fake = await openGame(page, 'doubt', guestRoom('doubt', 'doubtPlayerId', doubtWrite(state)), 'en');
    await joinOnlineMatch(page, { online: t.menuOnline, ...lobby });

    const status = page.getByTestId('doubt-online-status');
    const doubt = page.getByRole('button', { name: t.doubt, exact: true });
    await expect(status).toHaveText(t.yourTurn);
    await expect(doubt).toBeEnabled();

    fake.reject('submitAction', 'No claim to challenge');
    await doubt.click();
    await expect(page.getByText(lobby.errors['No claim to challenge']!, { exact: true })).toBeVisible();
    fake.reject('submitAction', null);

    state = stepDoubt(state, 'doubt');
    send(fake, doubtWrite(state));
    const resolved = state.log[state.log.length - 1]!;
    const taker = SEATS.find((p) => p.id === resolved.pileTakerId)!.name;
    await expect(page.getByText(t.logDoubt(ME.name), { exact: true })).toBeVisible();
    await expect(page.getByText(resolved.claimTruth ? t.logTruth(taker) : t.logLie(claimant), { exact: true })).toBeVisible();
    await expect(status).toHaveText(state.currentTurnPlayerId === ME.id ? t.yourTurn : t.turnOf(taker));

    state = playToEnd(state, (s) => stepDoubt(s));
    send(fake, doubtWrite(state));
    await expect(page.getByRole('heading', { name: t.results, exact: true })).toBeVisible();
    await expect(status).toHaveText(t.finished);
    await expect(page.locator('body')).not.toContainText(ENGINE_ENGLISH);
  });
});

test.describe('in two browsers', () => {
  test.use({ viewport: { width: 1280, height: 800 }, hasTouch: false, deviceScaleFactor: 1 });

  test('Doubt online (en): each player\'s browser shows that player\'s own hand, and both follow a move', async ({ browser }) => {
    const t = getDoubtStrings('en');
    const lobby = getDoubtLobbyStrings('en');
    let state = startDoubt(ORDER);
    const write = doubtWrite(state);
    const seats = [];
    for (const me of [AKI, ME]) {
      const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
      const page = await context.newPage();
      const fake = await openGame(page, 'doubt', { ...guestRoom('doubt', 'doubtPlayerId', write), me }, 'en');
      await joinOnlineMatch(page, { online: t.menuOnline, ...lobby });
      seats.push({ me, page, fake, hand: page.getByTestId('doubt-online-hand').locator(':scope > *') });
    }
    // Dealt in seat order, so Aki holds 18 cards and this player 17: each browser shows its own.
    for (const seat of seats) await expect(seat.hand).toHaveCount(state.hands[seat.me.id]!.length);
    expect(seats.map((seat) => state.hands[seat.me.id]!.length)).toEqual([18, 17]);

    state = stepDoubt(state);
    const next = doubtWrite(state);
    for (const seat of seats) send(seat.fake, next);
    for (const seat of seats) await expect(seat.hand).toHaveCount(state.hands[seat.me.id]!.length);
    for (const seat of seats) await seat.page.context().close();
  });
});

test('Daifugo online (ja), as the second player: a finished round shows the results and no one\'s turn, in a room still marked playing', async ({ page }) => {
  const lobby = getDaifugoLobbyStrings('ja');
  let state = startDaifugo(ORDER);
  const fake = await openGame(page, 'daifugo', guestRoom('daifugo', 'daifugoPlayerId', daifugoWrite(state)), 'ja');

  // A wrong password first: the server's refusal is in Japanese.
  fake.reject('joinRoom', 'Incorrect password');
  await joinOnlineMatch(page, { online: 'オンライン対戦 (3〜6人)', ...lobby });
  await expect(page.getByText(lobby.errors['Incorrect password']!, { exact: true }).first()).toBeVisible();
  fake.reject('joinRoom', null);
  await page.getByRole('button', { name: lobby.join, exact: true }).click();

  await expect(page.getByRole('heading', { name: '大富豪オンライン', exact: true })).toBeVisible();
  const status = page.getByText(/^ラウンド 1 · 3 人 · /);
  await expect(status).toHaveText(state.currentTurnPlayerId === ME.id ? 'ラウンド 1 · 3 人 · あなたのターン' : /のターン$/);

  state = playToEnd(state, (s) => stepDaifugo(s));
  send(fake, daifugoWrite(state));
  await expect(page.getByText(/^結果: /)).toBeVisible();
  await expect(page.getByText('ラウンド 1 · 3 人', { exact: true })).toBeVisible();
  await expect(page.locator('body')).not.toContainText(ENGINE_ENGLISH);
  expect(await sideways(page), 'the page scrolls sideways').toBeLessThanOrEqual(0);
});
