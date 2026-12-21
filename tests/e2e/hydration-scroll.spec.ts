import { expect, test } from './fixtures';

import { holdScripts, painted, recordShifts } from './layoutShift';
import { arrived } from './streamedPage';

/**
 * The site takes the window to the top when a link opens another page (RouteScrollBehaviorFix). The page the browser
 * opened is no such change. On a slow phone its HTML is up, and scrolled, before the scripts wake it, and a press then
 * is what makes React finish waking it: had that moved the page, the finger would come up over something else and the
 * tap would be lost (the Ogiri "主催する" tap in WebKit CI).
 */
test('waking the page leaves it where the reader scrolled, and a tap there counts', async ({ browser, browserName }) => {
  test.skip(browserName !== 'chromium', 'WebKit paints none of this page while its scripts are held');
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, reducedMotion: 'reduce' });
  try {
    await recordShifts(context);
    const page = await context.newPage();
    const scripts = await holdScripts(page);
    await page.goto('/games/ogiri', { waitUntil: 'commit' });
    await arrived(page);
    await painted(page);
    const host = page.getByRole('button', { name: '主催する', exact: true });
    await host.scrollIntoViewIfNeeded();
    const scrolled = await page.evaluate(() => scrollY);
    expect(scrolled, 'the button is below the first screen').toBeGreaterThan(0);
    const box = (await host.boundingBox())!;
    scripts.release();
    await page.waitForLoadState('load');
    // A tap where the button is on the screen, as a finger makes it: nothing scrolls it into view first.
    await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
    expect(await page.evaluate(() => scrollY), 'waking the page scrolled it').toBe(scrolled);
    await expect(host).toHaveAttribute('aria-pressed', 'true');
    await expect(page.getByLabel('主催者もこの端末で回答する')).toBeVisible();
  } finally {
    await context.close();
  }
});
