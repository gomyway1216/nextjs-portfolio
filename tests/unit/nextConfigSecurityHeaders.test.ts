import { describe, expect, it } from 'vitest';
import { hasRemoteMatch } from 'next/dist/shared/lib/match-remote-pattern';
import type { RemotePattern } from 'next/dist/shared/lib/image-config';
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

function headerMap(rule: HeaderRule | undefined): Record<string, string> {
  return Object.fromEntries((rule?.headers ?? []).map(({ key, value }) => [key.toLowerCase(), value]));
}

function directives(policy: string): Map<string, string[]> {
  return new Map(
    policy.split(';').map((part) => {
      const [name, ...sources] = part.trim().split(/\s+/);
      return [name, sources] as const;
    }),
  );
}

describe('next.config Content-Security-Policy (report-only)', () => {
  it('sends a report-only policy on every route, reporting to /api/csp-report', async () => {
    const site = headerMap((await rules()).find((rule) => rule.source === '/:path*'));
    const policy = directives(site['content-security-policy-report-only']);
    expect(policy.get('default-src')).toEqual(["'self'"]);
    expect(policy.get('object-src')).toEqual(["'none'"]);
    expect(policy.get('base-uri')).toEqual(["'self'"]);
    expect(policy.get('frame-ancestors')).toEqual(["'none'"]);
    expect(policy.get('script-src')).toContain("'wasm-unsafe-eval'");
    expect(policy.get('script-src')).not.toContain("'unsafe-eval'");
    // Study audio is served from the site's own storage bucket only.
    expect(policy.get('media-src')).toContain('https://storage.googleapis.com/yudai-portfolio.appspot.com/');
    expect(policy.get('media-src')).not.toContain('https://storage.googleapis.com');
    expect(policy.get('report-uri')).toEqual(['/api/csp-report']);
    // report-to would make Chromium ignore report-uri (see next.config.ts).
    expect(policy.has('report-to')).toBe(false);
  });

  it('enforces no policy beyond the Tomoshibi framing rule', async () => {
    const enforcing = (await rules()).flatMap((rule) =>
      rule.headers
        .filter(({ key }) => key.toLowerCase() === 'content-security-policy')
        .map(({ value }) => ({ source: rule.source, value })),
    );
    expect(enforcing).toEqual([{ source: '/games/tomoshibi/:path*', value: "frame-ancestors 'self'" }]);
  });

  it('reports same-origin framing of the Tomoshibi build as allowed, with the rest of the policy unchanged', async () => {
    const all = await rules();
    const site = directives(headerMap(all.find((rule) => rule.source === '/:path*'))['content-security-policy-report-only']);
    const tomoshibiRule = all.find((rule) => rule.source === '/games/tomoshibi/:path*');
    const tomoshibi = directives(headerMap(tomoshibiRule)['content-security-policy-report-only']);
    expect(tomoshibi.get('frame-ancestors')).toEqual(["'self'"]);
    site.delete('frame-ancestors');
    tomoshibi.delete('frame-ancestors');
    expect(tomoshibi).toEqual(site);
    expect(all.indexOf(tomoshibiRule!)).toBeGreaterThan(all.findIndex((rule) => rule.source === '/:path*'));
  });
});

describe('next.config image remotePatterns', () => {
  const patterns = (nextConfig.images?.remotePatterns ?? []) as RemotePattern[];
  const allowed = (href: string) => hasRemoteMatch(nextConfig.images?.domains ?? [], patterns, new URL(href));

  it('pins every Google Storage pattern to one of this site\'s buckets', () => {
    const google = patterns.filter(({ hostname }) => hostname.endsWith('.googleapis.com'));
    expect(google.length).toBeGreaterThan(0);
    for (const pattern of google) {
      expect(pattern.protocol).toBe('https');
      expect(pattern.pathname).toMatch(/^\/(v0\/b\/)?yudai-[a-z-]+\.appspot\.com\/(o\/)?\*\*$/);
    }
    expect(nextConfig.images?.domains ?? []).toEqual([]);
  });

  // Shapes of the URLs the live site renders through next/image (tokens shortened).
  it.each([
    'https://firebasestorage.googleapis.com/v0/b/yudai-portfolio.appspot.com/o/profile_image2.jpg?alt=media&token=24f54f49',
    'https://firebasestorage.googleapis.com/v0/b/yudai-portfolio.appspot.com/o/project%2Fundefined%2FOthello1.png?alt=media&token=abdcdbc9',
    'https://firebasestorage.googleapis.com/v0/b/yudai-blog.appspot.com/o/anime%2Fdragon-ball.jpg?alt=media&token=1',
    'https://storage.googleapis.com/yudai-portfolio.appspot.com/blog/undefined/exec-af1dde0a-926e-4611-bd23-af43bfe857c8.png',
    'https://storage.googleapis.com/yudai-portfolio.appspot.com/hobbies/anime/file.jpg',
    'https://picsum.photos/seed/fishcover/800/400',
    'https://upload.wikimedia.org/wikipedia/commons/a/a9/Example.jpg',
    'https://cdn.myanimelist.net/images/anime/1/1.jpg',
  ])('allows %s', (href) => {
    expect(allowed(href)).toBe(true);
  });

  it.each([
    'https://storage.googleapis.com/someone-elses-bucket/huge.png',
    'https://storage.googleapis.com/yudai-portfolio.appspot.com.evil/x.png',
    'https://storage.googleapis.com/download/storage/v1/b/other/o/x.png?alt=media',
    'https://firebasestorage.googleapis.com/v0/b/other-project.appspot.com/o/x.png?alt=media',
    'https://firebasestorage.googleapis.com/v0/b/yudai-portfolio.appspot.com.evil/o/x.png',
    'https://firebasestorage.googleapis.com/v0/b/yudai-portfolio.appspot.com/o/../../other.appspot.com/o/x.png',
    'https://storage.googleapis.com/yudai-portfolio-assets/shogi/weights.bin',
    'http://storage.googleapis.com/yudai-portfolio.appspot.com/x.png',
    'https://example.com/x.png',
  ])('refuses %s', (href) => {
    expect(allowed(href)).toBe(false);
  });
});
