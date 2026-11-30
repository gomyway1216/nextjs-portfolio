import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  ensureAdmin: vi.fn(),
  getFirestore: vi.fn(),
}));

vi.mock('@/app/api/_lib/withActivityLog', () => ({
  withActivityLog: (_action: string, handler: unknown) => handler,
}));

vi.mock('@/lib/auth-utils', () => ({
  ensureAdmin: mocks.ensureAdmin,
}));

vi.mock('@/lib/firebase-admin', () => ({
  getFirestore: mocks.getFirestore,
}));

type Route = (request: never, context: never) => Promise<Response>;
const listRequest = () => new Request('https://example.com/api/contact', {
  headers: { Authorization: 'Bearer test-token' },
}) as never;

describe('GET /api/contact', () => {
  beforeEach(() => {
    vi.resetModules();
    mocks.ensureAdmin.mockReset();
    mocks.getFirestore.mockReset();
  });

  it('refuses a signed-in visitor who is not the admin (an anonymous game guest included), before reading anything', async () => {
    const { GET } = await import('@/app/api/contact/route');
    mocks.ensureAdmin.mockResolvedValue({
      user: null,
      response: Response.json({ error: 'Admin access required' }, { status: 403 }),
    });

    const response = await (GET as unknown as Route)(listRequest(), undefined as never);

    expect(response.status).toBe(403);
    expect(await response.json()).not.toHaveProperty('contacts');
    expect(mocks.ensureAdmin).toHaveBeenCalledTimes(1);
    expect(mocks.getFirestore).not.toHaveBeenCalled();
  });

  it('lists the messages for the admin', async () => {
    const { GET } = await import('@/app/api/contact/route');
    mocks.ensureAdmin.mockResolvedValue({ user: { uid: 'admin', isAdmin: true } });
    mocks.getFirestore.mockReturnValue({
      collection: () => ({
        get: async () => ({
          docs: [{ id: 'c1', data: () => ({ name: 'A', email: 'a@example.com', subject: 's', comment: 'c' }) }],
        }),
      }),
    });

    const response = await (GET as unknown as Route)(listRequest(), undefined as never);

    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ contacts: [{ id: 'c1', email: 'a@example.com' }] });
  });
});
