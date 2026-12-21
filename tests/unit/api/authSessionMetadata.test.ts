import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';

const mocks = vi.hoisted(() => ({
  verifyIdToken: vi.fn(), verifySessionCookie: vi.fn(),
  createSessionCookie: vi.fn(), createCustomToken: vi.fn(), isAdmin: vi.fn(),
}));
vi.mock('@/lib/firebase-admin', () => ({ getAuth: () => mocks }));
vi.mock('@/lib/auth-utils', () => ({ isAdmin: mocks.isAdmin }));
vi.mock('@/app/api/_lib/withActivityLog', () => ({ withActivityLog: (_: string, fn: unknown) => fn }));
import { POST as sync, DELETE as signOut } from '@/app/api/auth/session/route';
import { POST as restore } from '@/app/api/auth/client-token/route';
import { GET as verify } from '@/app/api/auth/verify/route';
type Route = (req: NextRequest) => Promise<Response>;

beforeEach(() => {
  vi.clearAllMocks();
  mocks.verifyIdToken.mockResolvedValue({ uid: 'owner', admin: true });
  mocks.verifySessionCookie.mockResolvedValue({ uid: 'owner', admin: true });
  mocks.createSessionCookie.mockResolvedValue('test-session');
  mocks.createCustomToken.mockResolvedValue('test-custom');
  mocks.isAdmin.mockReturnValue(true);
});

describe('verified session UI metadata', () => {
  it('returns admin metadata with the synced cookie, retaining revocation checks', async () => {
    const response = await (sync as Route)(new NextRequest('https://example.com/api/auth/session', {
      method: 'POST', body: JSON.stringify({ idToken: 'test-id-token', isAdmin: false }),
    }));
    expect(mocks.verifyIdToken).toHaveBeenCalledWith('test-id-token', true);
    expect(mocks.isAdmin).toHaveBeenCalledWith({ uid: 'owner', admin: true });
    expect(await response.json()).toEqual({ status: 'ok', uid: 'owner', isAdmin: true });
    expect(response.headers.get('cache-control')).toBe('private, no-store');
    expect(response.headers.get('set-cookie')).toContain('HttpOnly');
  });
  it('returns the same verified metadata during cookie restoration without another verify request', async () => {
    mocks.isAdmin.mockReturnValue(false);
    const response = await (restore as Route)(new NextRequest('https://example.com/api/auth/client-token', {
      method: 'POST', headers: { cookie: '__session=test-session' },
    }));
    expect(mocks.verifySessionCookie).toHaveBeenCalledExactlyOnceWith('test-session', true);
    expect(await response.json()).toEqual({ customToken: 'test-custom', uid: 'owner', isAdmin: false });
    expect(response.headers.get('cache-control')).toBe('private, no-store');
  });
  it('does not mint a token or return admin metadata for a revoked session', async () => {
    mocks.verifySessionCookie.mockRejectedValueOnce(new Error('revoked'));
    const response = await (restore as Route)(new NextRequest('https://example.com/api/auth/client-token', {
      method: 'POST', headers: { cookie: '__session=revoked-session' },
    }));
    expect(response.status).toBe(401);
    expect(response.headers.get('cache-control')).toBe('private, no-store');
    expect(await response.json()).not.toHaveProperty('isAdmin');
    expect(mocks.createCustomToken).not.toHaveBeenCalled();
  });
  it('does not create a session cookie for a revoked ID token', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    mocks.verifyIdToken.mockRejectedValueOnce(Object.assign(new Error('revoked'), { code: 'auth/id-token-revoked' }));
    const response = await (sync as Route)(new NextRequest('https://example.com/api/auth/session', {
      method: 'POST', body: JSON.stringify({ idToken: 'revoked-id-token' }),
    }));
    expect(response.status).toBe(401);
    expect(await response.json()).toEqual({ error: 'Invalid or expired token' });
    expect(response.headers.get('cache-control')).toBe('private, no-store');
    expect(response.headers.get('set-cookie')).toBeNull();
    expect(mocks.createSessionCookie).not.toHaveBeenCalled();
  });
  it.each(['auth/id-token-revoked', 'auth/user-disabled', 'auth/argument-error', 'auth/id-token-expired'])(
    'answers 401 with a generic message, not 500, when the ID token fails with %s',
    async (code) => {
      vi.spyOn(console, 'warn').mockImplementation(() => {});
      mocks.verifyIdToken.mockRejectedValueOnce(Object.assign(new Error(`detail for ${code}`), { code }));
      const response = await (sync as Route)(new NextRequest('https://example.com/api/auth/session', {
        method: 'POST', body: JSON.stringify({ idToken: 'bad-id-token' }),
      }));
      expect(response.status).toBe(401);
      expect(JSON.stringify(await response.json())).not.toContain('detail');
      expect(response.headers.get('set-cookie')).toBeNull();
    },
  );
  it('answers 400 for a body that is not JSON or an idToken that is not text', async () => {
    const notJson = await (sync as Route)(new NextRequest('https://example.com/api/auth/session', { method: 'POST', body: 'not json' }));
    expect(notJson.status).toBe(400);
    const notText = await (sync as Route)(new NextRequest('https://example.com/api/auth/session', {
      method: 'POST', body: JSON.stringify({ idToken: { token: 'x' } }),
    }));
    expect(notText.status).toBe(400);
    expect(mocks.verifyIdToken).not.toHaveBeenCalled();
  });
  it.each([
    ['the key service is unreachable', Object.assign(new Error('fetch failed'), { code: 'auth/internal-error' })],
    ['an error without a Firebase code', new Error('socket hang up')],
  ])('answers 500, not 401, when %s', async (_case, error) => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    mocks.verifyIdToken.mockRejectedValueOnce(error);
    const response = await (sync as Route)(new NextRequest('https://example.com/api/auth/session', {
      method: 'POST', body: JSON.stringify({ idToken: 'test-id-token' }),
    }));
    expect(response.status).toBe(500);
    expect(response.headers.get('set-cookie')).toBeNull();
    expect(mocks.createSessionCookie).not.toHaveBeenCalled();
  });
  it('still answers 500 when the session cookie cannot be minted for a valid token', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    mocks.createSessionCookie.mockRejectedValueOnce(new Error('backend down'));
    const response = await (sync as Route)(new NextRequest('https://example.com/api/auth/session', {
      method: 'POST', body: JSON.stringify({ idToken: 'test-id-token' }),
    }));
    expect(response.status).toBe(500);
    expect(response.headers.get('set-cookie')).toBeNull();
  });
  it('never caches missing credentials, invalid tokens, or cookie deletion', async () => {
    const request = new NextRequest('https://example.com/api/auth/session', { method: 'POST', body: '{}' });
    const missingId = await (sync as Route)(request);
    expect(missingId.status).toBe(400);
    expect(missingId.headers.get('cache-control')).toBe('private, no-store');
    const missingCookie = await (restore as Route)(new NextRequest('https://example.com/api/auth/client-token', { method: 'POST' }));
    expect(missingCookie.status).toBe(401);
    expect(missingCookie.headers.get('cache-control')).toBe('private, no-store');
    mocks.verifyIdToken.mockResolvedValueOnce(null);
    const invalid = await (sync as Route)(new NextRequest('https://example.com/api/auth/session', {
      method: 'POST', body: JSON.stringify({ idToken: 'invalid' }),
    }));
    expect(invalid.status).toBe(401);
    expect(invalid.headers.get('cache-control')).toBe('private, no-store');
    const deleted = await (signOut as Route)(request);
    expect(deleted.headers.get('cache-control')).toBe('private, no-store');
    expect(deleted.headers.get('set-cookie')).toContain('Max-Age=0');
  });
});

describe('cross-site requests', () => {
  const evil = { origin: 'https://evil.example' };
  it('refuses to set a session cookie from another site', async () => {
    const response = await (sync as Route)(new NextRequest('https://example.com/api/auth/session', {
      method: 'POST', headers: evil, body: JSON.stringify({ idToken: 'attacker-id-token' }),
    }));
    expect(response.status).toBe(403);
    expect(response.headers.get('set-cookie')).toBeNull();
    expect(mocks.verifyIdToken).not.toHaveBeenCalled();
    expect(mocks.createSessionCookie).not.toHaveBeenCalled();
  });
  it('refuses to clear the session cookie from another site', async () => {
    const response = await (signOut as Route)(new NextRequest('https://example.com/api/auth/session', {
      method: 'DELETE', headers: evil,
    }));
    expect(response.status).toBe(403);
    expect(response.headers.get('set-cookie')).toBeNull();
  });
  it('refuses to mint a token from the session cookie for another site', async () => {
    const response = await (restore as Route)(new NextRequest('https://example.com/api/auth/client-token', {
      method: 'POST', headers: { ...evil, cookie: '__session=test-session' },
    }));
    expect(response.status).toBe(403);
    expect(mocks.createCustomToken).not.toHaveBeenCalled();
  });
  it("accepts the site's own requests", async () => {
    const response = await (sync as Route)(new NextRequest('https://example.com/api/auth/session', {
      method: 'POST', headers: { origin: 'https://example.com' }, body: JSON.stringify({ idToken: 'test-id-token' }),
    }));
    expect(response.status).toBe(200);
    expect(response.headers.get('set-cookie')).toContain('HttpOnly');
  });
});

describe('/api/auth/verify', () => {
  it('marks every answer private and uncacheable', async () => {
    const ok = await (verify as Route)(new NextRequest('https://example.com/api/auth/verify', {
      headers: { cookie: '__session=test-session' },
    }));
    expect(ok.status).toBe(200);
    expect(ok.headers.get('cache-control')).toBe('private, no-store');
    const missing = await (verify as Route)(new NextRequest('https://example.com/api/auth/verify'));
    expect(missing.status).toBe(401);
    expect(missing.headers.get('cache-control')).toBe('private, no-store');
    mocks.verifySessionCookie.mockRejectedValueOnce(new Error('revoked'));
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const invalid = await (verify as Route)(new NextRequest('https://example.com/api/auth/verify', {
      headers: { cookie: '__session=revoked' },
    }));
    expect(invalid.status).toBe(401);
    expect(invalid.headers.get('cache-control')).toBe('private, no-store');
  });
});
