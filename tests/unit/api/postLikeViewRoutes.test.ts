import { NextRequest } from 'next/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({ getFirestore: vi.fn() }));
vi.mock('@/lib/firebase-admin', () => ({ getFirestore: mocks.getFirestore }));

type Route = (request: NextRequest, context: { params: Promise<{ id: string }> }) => Promise<Response>;
const params = { params: Promise.resolve({ id: 'post-1' }) };

describe('post like and view counters', () => {
  let likeCount: number;
  let update: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    vi.resetModules();
    likeCount = 5;
    update = vi.fn();
    const doc = { exists: true, data: () => ({ isPublic: true, likeCount }) };
    const docRef = { get: async () => doc, update };
    mocks.getFirestore.mockReturnValue({
      collection: () => ({ doc: () => docRef }),
      runTransaction: async (fn: (tx: unknown) => unknown) => fn({
        get: async () => ({ exists: true, data: () => ({ isPublic: true, likeCount }) }),
        update: (_ref: unknown, data: { likeCount: number }) => { likeCount = data.likeCount; },
      }),
    });
  });

  const fromIp = (path: string, ip: string, body?: unknown) => new NextRequest(`https://example.com${path}`, {
    method: 'POST',
    headers: { 'x-real-ip': ip },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });

  it('stops one address from driving the like counter down in a burst, without touching others', async () => {
    likeCount = 1_000;
    const { POST } = await import('@/app/api/post/[id]/like/route');
    const statuses: number[] = [];
    for (let i = 0; i < 40; i += 1) {
      statuses.push((await (POST as unknown as Route)(fromIp('/api/post/post-1/like', '203.0.113.7', { action: 'unlike' }), params)).status);
    }
    expect(statuses.filter((status) => status === 200)).toHaveLength(30);
    expect(statuses.slice(30).every((status) => status === 429)).toBe(true);
    expect(likeCount).toBe(970);

    const other = await (POST as unknown as Route)(fromIp('/api/post/post-1/like', '198.51.100.2', { action: 'like' }), params);
    expect(other.status).toBe(200);
    expect(await other.json()).toEqual({ likeCount: 971 });
  });

  it('drops a replayed view beacon past the per-address limit, still answering 204', async () => {
    const { POST } = await import('@/app/api/post/[id]/view/route');
    const statuses: number[] = [];
    for (let i = 0; i < 70; i += 1) {
      statuses.push((await (POST as unknown as Route)(fromIp('/api/post/post-1/view', '203.0.113.8'), params)).status);
    }
    expect(statuses.every((status) => status === 204)).toBe(true);
    expect(update).toHaveBeenCalledTimes(60);
  });
});
