import { describe, expect, it } from 'vitest';
import nextConfig from '../../next.config';

type HeaderRule = { source: string; headers: { key: string; value: string }[] };

async function rules(): Promise<HeaderRule[]> {
  return (await nextConfig.headers!()) as HeaderRule[];
}

describe('next.config security headers', () => {
  it('does not send X-Powered-By', () => {
    expect(nextConfig.poweredByHeader).toBe(false);
  });

  it('sends the baseline headers on every route', async () => {
    const site = (await rules()).find((rule) => rule.source === '/:path*');
    const headers = Object.fromEntries(site!.headers.map(({ key, value }) => [key.toLowerCase(), value]));
    expect(headers['x-frame-options']).toBe('DENY');
    expect(headers['x-content-type-options']).toBe('nosniff');
    expect(headers['referrer-policy']).toBe('strict-origin-when-cross-origin');
    expect(headers['strict-transport-security']).toMatch(/max-age=\d{8,}/);
    expect(headers['permissions-policy']).toContain('camera=()');
  });

  it('lets only the same-origin Tomoshibi build be framed, and only by this site', async () => {
    const all = await rules();
    const framed = all.filter((rule) => rule.headers.some(({ key, value }) => key === 'X-Frame-Options' && value !== 'DENY'));
    expect(framed.map((rule) => rule.source)).toEqual(['/games/tomoshibi/:path*']);
    const csp = framed[0].headers.find(({ key }) => key === 'Content-Security-Policy')?.value;
    expect(csp).toBe("frame-ancestors 'self'");
    // Later rules override earlier ones for the same header, so the exception must come after the site-wide DENY.
    expect(all.indexOf(framed[0])).toBeGreaterThan(all.findIndex((rule) => rule.source === '/:path*'));
  });
});
