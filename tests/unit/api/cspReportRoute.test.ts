import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { NextRequest } from 'next/server';
import { config as middlewareConfig } from '../../../middleware';

let ipCounter = 0;
const freshIp = () => `203.0.113.${++ipCounter}`;

function post(body: string | ReadableStream<Uint8Array>, { ip = freshIp(), type = 'application/csp-report' } = {}) {
  return new Request('https://www.meetyudai.com/api/csp-report', {
    method: 'POST',
    headers: {
      'content-type': type,
      'x-real-ip': ip,
      'user-agent': 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
      cookie: '__session=secret-session',
    },
    body,
    // Needed by undici for a stream body.
    duplex: 'half',
  } as RequestInit) as unknown as NextRequest;
}

const legacyReport = JSON.stringify({
  'csp-report': {
    'document-uri': 'https://www.meetyudai.com/games/shogi?room=abc&token=secret#x',
    'blocked-uri': 'https://evil.example/collect.js?user=alice',
    'violated-directive': 'script-src-elem',
    'effective-directive': 'script-src-elem',
    'source-file': 'https://www.meetyudai.com/_next/static/chunks/app.js?v=secret',
    'original-policy': "default-src 'self'",
  },
});

describe('POST /api/csp-report', () => {
  let warn: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    vi.resetModules();
    warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
  });

  afterEach(() => {
    warn.mockRestore();
  });

  it('logs one compact line per request, without query strings, fragments, cookies or the full user agent', async () => {
    const { POST } = await import('@/app/api/csp-report/route');
    const response = await POST(post(legacyReport));
    expect(response.status).toBe(204);
    expect(warn).toHaveBeenCalledTimes(1);
    const line = String(warn.mock.calls[0][0]);
    expect(line).toBe('[csp-report] chrome script-src-elem blocked=https://evil.example/collect.js page=/games/shogi src=https://www.meetyudai.com/_next/static/chunks/app.js');
    expect(line).not.toMatch(/secret|alice|token|Mozilla|room=/);
  });

  it('reads the Reporting API format (report-to) and caps how many reports one line carries', async () => {
    const { POST } = await import('@/app/api/csp-report/route');
    const reports = Array.from({ length: 7 }, (_, i) => ({
      type: 'csp-violation',
      url: `https://www.meetyudai.com/blog/post-${i}?q=1`,
      body: {
        documentURL: `https://www.meetyudai.com/blog/post-${i}?q=1`,
        blockedURL: 'inline',
        effectiveDirective: 'style-src-attr',
      },
    }));
    const response = await POST(post(JSON.stringify([{ type: 'deprecation', body: {} }, ...reports]), { type: 'application/reports+json' }));
    expect(response.status).toBe(204);
    expect(warn).toHaveBeenCalledTimes(1);
    const line = String(warn.mock.calls[0][0]);
    expect(line.match(/style-src-attr blocked=inline page=\/blog\/post-\d src=-/g)).toHaveLength(5);
    expect(line).toMatch(/\(\+2 more\)$/);
    expect(line).not.toContain('?q=1');
  });

  it('logs the source file of the Reporting API format, and src=- when a report has none', async () => {
    const { POST } = await import('@/app/api/csp-report/route');
    const reports = [
      {
        type: 'csp-violation',
        body: {
          documentURL: 'https://www.meetyudai.com/blog/a',
          blockedURL: 'https://fonts.example/a.woff2',
          effectiveDirective: 'font-src',
          sourceFile: 'https://www.meetyudai.com/blog/a?x=1',
        },
      },
      {
        type: 'csp-violation',
        body: { documentURL: 'https://www.meetyudai.com/blog/a', blockedURL: 'https://fonts.example/b.woff2', effectiveDirective: 'font-src' },
      },
    ];
    expect((await POST(post(JSON.stringify(reports), { type: 'application/reports+json' }))).status).toBe(204);
    expect(String(warn.mock.calls[0][0])).toBe(
      '[csp-report] chrome font-src blocked=https://fonts.example/a.woff2 page=/blog/a src=https://www.meetyudai.com/blog/a'
        + ' | font-src blocked=https://fonts.example/b.woff2 page=/blog/a src=-',
    );
  });

  it.each([
    ['chrome-extension://abcdefghijklmnopabcdefghijklmnop/content/style.css?v=2#x', 'chrome-extension://abcdefghijklmnopabcdefghijklmnop/content/style.css'],
    ['moz-extension://0d4c6a3e-1111-2222-3333-444455556666/inject.js?x=1', 'moz-extension://-/inject.js'],
    ['data:text/css,secret', 'data'],
  ])('logs an extension or opaque source file (%s) as %s', async (sourceFile, expected) => {
    const { POST } = await import('@/app/api/csp-report/route');
    const report = { type: 'csp-violation', body: { documentURL: 'https://www.meetyudai.com/', blockedURL: 'inline', effectiveDirective: 'style-src-elem', sourceFile } };
    expect((await POST(post(JSON.stringify([report]), { type: 'application/reports+json' }))).status).toBe(204);
    expect(String(warn.mock.calls[0][0])).toBe(`[csp-report] chrome style-src-elem blocked=inline page=/ src=${expected}`);
  });

  it('refuses an oversized body by its declared length, before reading it', async () => {
    const { POST } = await import('@/app/api/csp-report/route');
    const request = post(legacyReport);
    request.headers.set('content-length', String(64 * 1024));
    const response = await POST(request);
    expect(response.status).toBe(413);
    expect(warn).not.toHaveBeenCalled();
  });

  it('stops reading an oversized body sent without a length', async () => {
    const { POST } = await import('@/app/api/csp-report/route');
    let pulled = 0;
    const stream = new ReadableStream<Uint8Array>({
      pull(controller) {
        pulled += 1;
        if (pulled > 1000) controller.close();
        else controller.enqueue(new Uint8Array(1024).fill(0x20));
      },
    });
    const response = await POST(post(stream));
    expect(response.status).toBe(413);
    expect(pulled).toBeLessThan(20);
    expect(warn).not.toHaveBeenCalled();
  });

  it.each(['{not json', '', 'null', '"text"', '{"csp-report": "nope"}', '[1, null, {"type": "csp-violation"}]'])(
    'handles a malformed body (%s) without logging',
    async (body) => {
      const { POST } = await import('@/app/api/csp-report/route');
      const response = await POST(post(body));
      expect([204, 400]).toContain(response.status);
      expect(warn).not.toHaveBeenCalled();
    },
  );

  it('answers bad JSON with 400', async () => {
    const { POST } = await import('@/app/api/csp-report/route');
    expect((await POST(post('{not json'))).status).toBe(400);
  });

  it('rate-limits one address', async () => {
    const { POST } = await import('@/app/api/csp-report/route');
    const ip = freshIp();
    const statuses: number[] = [];
    for (let i = 0; i < 25; i += 1) statuses.push((await POST(post(legacyReport, { ip }))).status);
    expect(statuses.slice(0, 20).every((status) => status === 204)).toBe(true);
    expect(statuses.slice(20).every((status) => status === 429)).toBe(true);
    expect(warn).toHaveBeenCalledTimes(20);
    // Another address is unaffected.
    expect((await POST(post(legacyReport))).status).toBe(204);
  });

  it('checks the instance quota before touching the per-address one, so a spent quota adds no limiter keys', async () => {
    const calls: string[] = [];
    vi.doMock('@/lib/rateLimit', () => ({
      clientIpFrom: () => '198.51.100.7',
      isRateLimited: (key: string) => {
        calls.push(key);
        return key === 'csp-report:instance';
      },
    }));
    try {
      const { POST } = await import('@/app/api/csp-report/route');
      expect((await POST(post(legacyReport))).status).toBe(429);
      expect(calls).toEqual(['csp-report:instance']);
      expect(warn).not.toHaveBeenCalled();
    } finally {
      vi.doUnmock('@/lib/rateLimit');
    }
  });

  it('stops answering every address once the instance quota is spent', async () => {
    const { POST } = await import('@/app/api/csp-report/route');
    let accepted = 0;
    for (let i = 0; i < 300; i += 1) if ((await POST(post('{}', { ip: `10.0.${i >> 8}.${i & 255}` }))).status === 204) accepted += 1;
    expect(accepted).toBe(300);
    expect((await POST(post(legacyReport, { ip: '10.9.9.9' }))).status).toBe(429);
    expect(warn).not.toHaveBeenCalled();
  });

  it('answers 400 when the body stream breaks mid-read', async () => {
    const { POST } = await import('@/app/api/csp-report/route');
    let sent = false;
    const stream = new ReadableStream<Uint8Array>({
      pull(controller) {
        if (!sent) {
          sent = true;
          controller.enqueue(new TextEncoder().encode('{"csp-report":'));
        } else {
          controller.error(new Error('client went away'));
        }
      },
    });
    expect((await POST(post(stream))).status).toBe(400);
    expect(warn).not.toHaveBeenCalled();
  });

  it('accepts POST only', async () => {
    const route = await import('@/app/api/csp-report/route');
    expect(Object.keys(route).filter((name) => /^[A-Z]+$/.test(name))).toEqual(['POST']);
  });

  it('is not behind the auth middleware', () => {
    for (const pattern of middlewareConfig.matcher) {
      expect(pattern.startsWith('/api')).toBe(false);
      expect(pattern).not.toMatch(/^\/\(\(\?!|^\/:path\*|^\/\(\.\*\)/);
    }
  });
});
