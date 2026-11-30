import { NextRequest } from 'next/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  ensureAdmin: vi.fn(),
  getOptionalAdmin: vi.fn(),
}));

vi.mock('@/app/api/_lib/withActivityLog', () => ({
  withActivityLog: (_action: string, handler: unknown) => handler,
}));
vi.mock('@/lib/auth-utils', () => mocks);
vi.mock('@/lib/firebase-admin', () => ({ getFirestore: vi.fn(), getServerTimestamp: vi.fn() }));

type Route = (request: NextRequest, context: never) => Promise<Response>;

describe('GET /api/hobbies/items', () => {
  const fetchMock = vi.fn();

  beforeEach(() => {
    vi.resetModules();
    mocks.getOptionalAdmin.mockReset();
    fetchMock.mockReset();
    fetchMock.mockResolvedValue(Response.json({ success: true, items: [], total: 0, hasMore: false }));
    vi.stubGlobal('fetch', fetchMock);
    vi.spyOn(console, 'log').mockImplementation(() => {});
  });
  afterEach(() => vi.unstubAllGlobals());

  async function list(headers?: Record<string, string>) {
    const { GET } = await import('@/app/api/hobbies/items/route');
    await (GET as unknown as Route)(
      new NextRequest('https://example.com/api/hobbies/items?hobbyId=h1&includePrivate=true', { headers }),
      undefined as never,
    );
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    return { url: new URL(url), headers: (init?.headers ?? {}) as Record<string, string> };
  }

  it('does not ask for private items for a visitor who is not the admin', async () => {
    mocks.getOptionalAdmin.mockResolvedValue(null);
    const { url, headers } = await list({ authorization: 'Bearer visitor' });
    expect(url.searchParams.get('hobbyId')).toBe('h1');
    expect(url.searchParams.has('includePrivate')).toBe(false);
    expect(headers).not.toHaveProperty('Authorization');
  });

  it('does not ask for private items without a bearer token', async () => {
    mocks.getOptionalAdmin.mockResolvedValue({ uid: 'admin', isAdmin: true });
    const { url, headers } = await list();
    expect(url.searchParams.has('includePrivate')).toBe(false);
    expect(headers).not.toHaveProperty('Authorization');
  });

  it("asks for private items, with the admin's token, for the admin", async () => {
    mocks.getOptionalAdmin.mockResolvedValue({ uid: 'admin', isAdmin: true });
    const { url, headers } = await list({ authorization: 'Bearer admin-token' });
    expect(url.searchParams.get('includePrivate')).toBe('true');
    expect(headers.Authorization).toBe('Bearer admin-token');
  });
});
