import { test, expect, type APIRequestContext, type Route } from '@playwright/test';

test.use({
  extraHTTPHeaders: process.env.OGIRI_TEST_URL ? {} : { 'x-real-ip': '198.51.100.247' },
  viewport: { width: 390, height: 844 },
  contextOptions: { reducedMotion: 'reduce' },
});

// A slow phone can take seconds between the join form appearing and the player pressing "join". Room reads keep
// arriving meanwhile, and each one can change the lobby. None of them may rebuild the form: the name typed so far, the
// chosen character and the focused field must stay as they are.
test('a room read that changes the lobby keeps the join form the player is filling in', async ({ page, playwright, baseURL }) => {
  const clients: APIRequestContext[] = [];
  const client = async (n: number) => {
    const context = await playwright.request.newContext({
      baseURL, extraHTTPHeaders: process.env.OGIRI_TEST_URL ? {} : { 'x-real-ip': `198.51.100.${n}` },
    });
    clients.push(context);
    return context;
  };
  try {
    await joinWhileRoomChanges(await client(248), await client(249), await client(250));
  } finally {
    await Promise.all(clients.map(context => context.dispose()));
  }

  async function joinWhileRoomChanges(host: APIRequestContext, other: APIRequestContext, third: APIRequestContext) {
    const created = await host.post('/api/ogiri', { data: { name: '主催者', avatar: 'rabbit' } });
    expect(created.ok()).toBe(true);
    const path = `/api/ogiri/${(await created.json()).code}`;

    let reads = 0;
    let held: Route[] | null = null;
    await page.route(`**${path}`, route => {
      if (route.request().method() !== 'GET') return route.continue();
      reads++;
      if (held) held.push(route);
      else return route.continue();
    });
    await page.goto(path.replace('/api/', '/games/'), { waitUntil: 'domcontentloaded' });
    const nickname = page.getByRole('textbox', { name: 'ニックネーム' });
    await expect(nickname).toBeVisible();
    const lobby = page.getByRole('heading', { name: /^ただいま \d+ 人$/ });
    const before = Number((await lobby.textContent())!.match(/\d+/)![0]);
    await nickname.evaluate(input => { (input as HTMLInputElement & { original?: true }).original = true; });

    // The next read is held until the player has typed; another player joins in between, so it brings a new lobby.
    held = [];
    const readsBefore = reads;
    await expect.poll(() => reads).toBeGreaterThan(readsBefore);
    await nickname.fill('ゆっくり入力');
    await expect(nickname).toHaveValue('ゆっくり入力');
    expect((await other.post(path, { data: { type: 'join', name: '先に入った人', avatar: 'pudding' } })).ok()).toBe(true);
    const release = held;
    held = null;
    await Promise.all(release.map(route => route.continue()));
    await expect(lobby).toHaveText(`ただいま ${before + 1} 人`);

    expect(await nickname.evaluate(input => (input as HTMLInputElement & { original?: true }).original)).toBe(true);
    await expect(nickname).toBeFocused();
    await expect(nickname).toHaveValue('ゆっくり入力');
    await expect(page.getByText('6 / 16文字', { exact: true })).toBeVisible();

    // The chosen character must also survive a read that changes the lobby.
    await page.getByRole('button', { name: 'キャラクター ぺんた', exact: true }).click();
    expect((await third.post(path, { data: { type: 'join', name: '三人目', avatar: 'pudding' } })).ok()).toBe(true);
    await expect(lobby).toHaveText(`ただいま ${before + 2} 人`);
    await expect(page.getByRole('button', { name: 'キャラクター ぺんた', exact: true })).toHaveAttribute('aria-pressed', 'true');
    await expect(nickname).toHaveValue('ゆっくり入力');

    await page.getByRole('button', { name: 'ルームに参加 →', exact: true }).click();
    await expect(nickname).toHaveCount(0);
    await expect(lobby).toHaveText(`ただいま ${before + 3} 人`);
  }
});
