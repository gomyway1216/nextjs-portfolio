import { test, expect, type BrowserContext, type Page } from '@playwright/test';
import type { RoomView } from '../../src/lib/ogiri/types';
import { CHARACTERS } from '../../src/lib/ogiri/characters';

for (const count of [3, 4, 10, 12])
  test(`${count} players + TV: anonymous answers, simultaneous votes, refresh, offline and rematch`, async ({
    browser,
    baseURL,
  }, testInfo) => {
    const contexts: BrowserContext[] = [];
    const errors: string[] = [];
    const reloading = new WeakSet<Page>();
    async function reload(page: Page) {
      reloading.add(page);
      try {
        await page.reload({ waitUntil: 'domcontentloaded' });
      } finally {
        reloading.delete(page);
      }
    }
    const partyHeaders: Record<string, string> = process.env.OGIRI_TEST_URL ? {} : { 'x-real-ip': `198.51.100.${count}` };
    async function phone() {
      const context = await browser.newContext({
        baseURL,
        viewport: { width: 390, height: 844 },
        extraHTTPHeaders: partyHeaders,
      });
      contexts.push(context);
      const page = await context.newPage();
      // Game-flow tests need stationary controls under multi-page WebKit load.
      // Character motion has its own presentation coverage.
      await page.emulateMedia({ reducedMotion: 'reduce' });
      page.on('pageerror', (e) => {
        const url = new URL(page.url());
        const room = url.pathname.match(/^\/games\/ogiri\/([A-Z2-9]{6})(?:\/tv)?$/);
        const api = room && new URL(`/api/ogiri/${room[1]}`, url);
        // During reload, WebKit can report the old document's cancelled poll as a
        // native access-control error. Its serialized name/message split the URL
        // at "http:"; also require the intact stack line to match this room's origin.
        if (browser.browserType().name() === 'webkit' && reloading.has(page) && api &&
          e.name === `Fetch API cannot load ${api.protocol.slice(0, -1)}` &&
          e.message === `/${api.host}${api.pathname} due to access control checks.` &&
          e.stack?.split('\n')[0] === `Fetch API cannot load ${api.href} due to access control checks.`)
          return;
        errors.push(e.message);
      });
      page.on('dialog', (d) => d.accept());
      return page;
    }
    const host = await phone();
    try {
      await host.goto('/games/ogiri'); // A click before the page's scripts run is lost.
      await host.getByRole('button', { name: '主催する', exact: true }).click();
      await host.getByLabel('主催者もこの端末で回答する').check();
      await host.getByRole('textbox', { name: 'ニックネーム' }).fill('あ'.repeat(17));
      await expect(
        host.getByRole('button', { name: 'ルームを作成 →', exact: true }),
      ).toBeDisabled();
      await host.getByRole('textbox', { name: 'ニックネーム' }).fill('😀'.repeat(16));
      await expect(host.getByRole('button', { name: 'ルームを作成 →', exact: true })).toBeEnabled();
      await host.getByRole('textbox', { name: 'ニックネーム' }).fill('主催者🌟');
      await host.getByRole('button', { name: 'ルームを作成 →', exact: true }).click();
      await expect(host).toHaveURL(/\/games\/ogiri\/[A-Z2-9]{6}$/);
      const code = host.url().split('/').at(-1)!;
      const pages = [
        host,
        ...(await Promise.all(Array.from({ length: count - 1 }, () => phone()))),
      ];
      await Promise.all(
        pages.slice(1).map(async (page, i) => {
          await page.goto(`/games/ogiri/${code}`, { waitUntil: 'domcontentloaded' });
          const name = count === 12 ? `長い日本語の名前です長い日本${String(i).padStart(2, '0')}` : `参加者${i + 1}🐱`;
          const nickname = page.getByRole('textbox', { name: 'ニックネーム' });
          await nickname.fill(name);
          // `fill` focuses the field, then has the browser insert the text as a separate step. Once, under the
          // 12-page load in WebKit, that text never reached the field: it stayed focused and empty, the page's own
          // state never saw a change, and the form was not rebuilt (join-form.spec.ts covers the form across room
          // reads). The empty required field then blocked "join" without a request, reported 15 s later as a form
          // that never went away. Check the value here so such a run fails at the step that went wrong.
          await expect(nickname).toHaveValue(name);
          await expect(page.getByText(`${[...name.normalize('NFKC')].length} / 16文字`, { exact: true })).toBeVisible();
          await page
            .getByRole('button', {
              name: `キャラクター ${CHARACTERS[(i + 1) % CHARACTERS.length].name}`,
              exact: true,
            })
            .click();
          await page.getByRole('button', { name: 'ルームに参加 →', exact: true }).click();
          await expect(nickname).toHaveCount(0);
        }),
      );
      const tvContext = await browser.newContext({
        baseURL,
        extraHTTPHeaders: partyHeaders,
        viewport: { width: 1920, height: 1080 },
        reducedMotion: 'reduce',
      });
      contexts.push(tvContext);
      const tv = await tvContext.newPage();
      await tv.goto(`/games/ogiri/${code}/tv`, { waitUntil: 'domcontentloaded' });
      await expect(tv.getByRole('heading', { name: `ただいま ${count} 人` })).toBeVisible();
      await expect(tv.getByText('主催者の操作')).toHaveCount(0);
      const view = async (page: Page): Promise<RoomView> =>
        // Retry one reset connection on a read; never replay answers or votes.
        (await page.request.get(`/api/ogiri/${code}`, { maxRetries: 1 })).json();
      const tvRead = await tv.request.get(`/api/ogiri/${code}?view=tv`);
      expect((await tvRead.json()).isHost).toBe(false);
      const attack = await tv.request.post(`/api/ogiri/${code}`, { data: { type: 'finish' } });
      expect(attack.status()).toBe(401);
      const csrf = await host.request.post(`/api/ogiri/${code}`, {
        data: { type: 'finish' },
        headers: { Origin: 'https://evil.example' },
      });
      expect(csrf.status()).toBe(403);
      const impostor = await pages[1].request.post(`/api/ogiri/${code}`, {
        data: { type: 'finish', playerId: (await view(host)).me },
      });
      expect(impostor.status()).toBe(403);
      // A second real room cannot read this room's guest session or affect its membership.
      const other = await tv.request.post('/api/ogiri', {
        data: { name: '別の部屋', avatar: '🐸' },
      });
      expect(other.ok()).toBe(true);
      expect((await other.json()).code).not.toBe(code);
      expect((await view(host)).players).toHaveLength(count);
      if (count === 12) {
        const overflow = await tv.request.post(`/api/ogiri/${code}`, {
          data: { type: 'join', name: '13人目', avatar: '🐸' },
        });
        expect(overflow.status()).toBe(409);
        expect((await overflow.json()).error).toContain('満員');
      }
      await tv.screenshot({ path: testInfo.outputPath('tv-lobby-1080p.png'), fullPage: true });
      expect(await tv.evaluate(() => document.documentElement.scrollHeight <= innerHeight + 2)).toBe(true);
      await host.getByLabel('ラウンド数', { exact: true }).selectOption('1');
      await host.getByLabel('回答時間（秒）', { exact: true }).selectOption('180');
      await host.getByLabel('投票時間（秒）', { exact: true }).selectOption('45');
      await host.getByRole('button', { name: '設定を保存', exact: true }).click();
      await expect(host.getByRole('status')).toContainText('設定を保存');
      await host.getByRole('button', { name: 'ゲーム開始 →', exact: true }).click();
      await expect(host.getByTestId('answer-form')).toHaveCount(2);
      await expect(tv.getByLabel('回答の確定状況')).toBeVisible();
      expect(await tv.evaluate(() => document.documentElement.scrollHeight <= innerHeight + 2)).toBe(true);
      // A locally saved Japanese IME-style draft survives a real page reload.
      await pages[1]
        .getByTestId('answer-form')
        .first()
        .getByRole('textbox', { name: '回答', exact: true })
        .fill('更新しても残る日本語😀');
      await reload(pages[1]);
      await expect(
        pages[1]
          .getByTestId('answer-form')
          .first()
          .getByRole('textbox', { name: '回答', exact: true }),
      ).toHaveValue('更新しても残る日本語😀');
      await reload(host);
      await reload(tv);
      await expect(host.getByText('主催者の操作')).toBeVisible();
      await expect(tv.getByTestId('answer-form')).toHaveCount(0);
      const late = await tv.request.post(`/api/ogiri/${code}`, {
        data: { type: 'join', name: '途中参加', avatar: '🐸' },
      });
      expect(late.status()).toBe(409);
      const hostForm = host.getByTestId('answer-form').first();
      await hostForm.getByRole('textbox', { name: '回答', exact: true }).fill('あ'.repeat(101));
      await expect(hostForm.locator('button[type="submit"]')).toBeDisabled();
      await hostForm.getByRole('textbox', { name: '回答', exact: true }).fill('😀'.repeat(100));
      await expect(hostForm.locator('button[type="submit"]')).toBeEnabled();
      await Promise.all(
        pages.map(async (page, i) => {
          for (let j = 0; j < 2; j++) {
            const form = page.getByTestId('answer-form').nth(j);
            await form
              .getByRole('textbox', { name: '回答', exact: true })
              .fill(i === 0 ? '大爆笑の日本語😀🎃'.repeat(10) : `大爆笑の日本語回答 ${i}-${j} 🎃`);
            await form.getByRole('button', { name: 'この回答を送る', exact: true }).click();
            await expect(
              form.getByRole('button', { name: '送信済み ✓', exact: true }),
            ).toBeVisible();
          }
        }),
      );
      const privateTv = await (await tv.request.get(`/api/ogiri/${code}?view=tv`)).json();
      expect(JSON.stringify(privateTv)).not.toContain('大爆笑');
      expect(privateTv.assignments).toEqual([]);
      await host.getByText('主催者の操作').click();
      await host.getByRole('button', { name: '一時停止', exact: true }).click();
      await expect(tv.getByRole('status').filter({ hasText: '一時停止' })).toBeVisible();
      await host.getByRole('button', { name: '再開', exact: true }).click();
      await host.getByRole('button', { name: '次へ進む', exact: true }).click();
      let totalPoints = 0;
      for (let i = 0; i < count; i++) {
        await expect.poll(async () => (await view(host)).phase).toBe('voting');
        // API state can lead a phone/TV by one polling interval. Observe this
        // match on both screens before clicking controls or reading a result.
        for (const page of [host, tv]) {
          await expect(
            page.getByRole('heading', { name: 'どっちで笑った？', exact: true }),
          ).toBeVisible();
          await expect(page.getByText(`お題 ${i + 1} / ${count}`, { exact: true })).toBeVisible();
        }
        const states = await Promise.all(pages.map(view));
        expect(states[0].match?.index).toBe(i + 1);
        expect(states.filter((v) => v.match?.canVote)).toHaveLength(count - 2);
        const author = pages[states.findIndex((v) => !v.match?.canVote)];
        const selfVote = await author.request.post(`/api/ogiri/${code}`, {
          data: { type: 'vote', matchId: states[0].match!.id, choice: 0 },
        });
        expect(selfVote.status()).toBe(403);
        if (i === 0) {
          await contexts[1].setOffline(true);
          await pages[1].waitForTimeout(2000);
          await contexts[1].setOffline(false);
          await reload(pages[1]);
          await expect(
            pages[1].getByRole('heading', { name: 'どっちで笑った？', exact: true }),
          ).toBeVisible();
          await expect
            .poll(async () =>
              Number((await pages[1].getByRole('timer').innerText()).replace(/\D/g, '')),
            )
            .toBeLessThanOrEqual(45);
          await tv.screenshot({ path: testInfo.outputPath('tv-voting-1080p.png'), fullPage: true });
          await pages[1].screenshot({
            path: testInfo.outputPath('phone-voting.png'),
            fullPage: true,
          });
        }
        const voterIndices = states.flatMap((s, index) => (s.match?.canVote ? [index] : []));
        // Real touch buttons, separate cookie jars, near-simultaneous requests.
        await Promise.all(
          voterIndices.map(async (index, j) => {
            const page = pages[index];
            const choice = j % 2;
            await expect(page.getByText(`お題 ${i + 1} / ${count}`, { exact: true })).toBeVisible();
            const response = page.waitForResponse((response) => {
              if (response.request().method() !== 'POST' || !response.url().endsWith(`/api/ogiri/${code}`)) return false;
              return response.request().postDataJSON()?.type === 'vote';
            });
            await page.getByRole('button', { name: `${choice ? 'B' : 'A'} に投票`, exact: true }).click();
            expect((await response).ok()).toBe(true);
          }),
        );
        await expect.poll(async () => (await view(host)).phase).toBe('reveal');
        const result = (await view(host)).match!.result!;
        expect(result.counts.reduce((a, b) => a + b, 0)).toBe(count - 2);
        expect(result.counts).toEqual([Math.ceil((count - 2) / 2), Math.floor((count - 2) / 2)]);
        expect(result.points).toEqual(
          result.counts.map((n, index) => n * 100 + (n > result.counts[1 - index] ? 200 : 0)),
        );
        totalPoints += result.points.reduce((a, b) => a + b, 0);
        const duplicate = await pages[voterIndices[0]].request.post(`/api/ogiri/${code}`, {
          data: { type: 'vote', matchId: states[0].match!.id, choice: 1 },
        });
        expect(duplicate.status()).toBe(409);
        await expect(
          host.getByRole('heading', { name: 'これ書いたの、だれ？', exact: true }),
        ).toBeVisible();
        if (count % 2 === 0) await expect(tv.getByText('引き分け！').first()).toBeVisible();
        else await expect(tv.getByText('この対戦の勝者 👑', { exact: true })).toBeVisible();
        await host.getByRole('button', { name: '次へ進む', exact: true }).click();
      }
      await expect.poll(async () => (await view(host)).phase).toBe('ranking');
      expect((await view(host)).players.reduce((sum, p) => sum + p.score, 0)).toBe(totalPoints);
      await expect(
        host.getByRole('heading', { name: 'いま、こうなってます。', exact: true }),
      ).toBeVisible();
      await host.getByRole('button', { name: '次へ進む', exact: true }).click();
      await expect(
        tv.getByRole('heading', { name: '結果、出ました。', exact: true }),
      ).toBeVisible();
      await tv.screenshot({ path: testInfo.outputPath('tv-results-1080p.png'), fullPage: true });
      expect(await tv.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
        true,
      );
      expect(
        await tv.evaluate(() => document.documentElement.scrollHeight <= innerHeight + 2),
      ).toBe(true);
      await tv.getByRole('button', { name: 'パーティー総合', exact: true }).click();
      expect(
        await tv.evaluate(() => document.documentElement.scrollHeight <= innerHeight + 2),
      ).toBe(true);
      await tv.setViewportSize({ width: 3840, height: 2160 });
      expect(
        await tv.evaluate(() => document.documentElement.scrollHeight <= innerHeight + 2),
      ).toBe(true);
      await tv.getByRole('button', { name: 'このゲーム', exact: true }).click();
      expect(
        await tv.evaluate(() => document.documentElement.scrollHeight <= innerHeight + 2),
      ).toBe(true);
      await host.getByRole('button', { name: 'みんなの大喜利王で次のゲームへ', exact: true }).click();
      await expect(tv.getByRole('heading', { name: `ただいま ${count} 人` })).toBeVisible();
      expect((await view(host)).players.every((p) => p.score === 0)).toBe(true);
      expect(errors).toEqual([]);
    } finally {
      await Promise.all(contexts.map((c) => c.close()));
    }
  });

test('Firestore security rules reject anonymous raw reads and writes', async ({ request }) => {
  const url =
    'http://127.0.0.1:8088/v1/projects/demo-ogiri/databases/(default)/documents/ogiri_party_rooms/ABC234';
  expect((await request.get(url)).status()).toBe(403);
  expect(
    (
      await request.patch(url, { data: { fields: { hostId: { stringValue: 'attacker' } } } })
    ).status(),
  ).toBe(403);
});
