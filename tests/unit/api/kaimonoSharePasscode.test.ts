import { createHash } from 'crypto';
import { NextRequest } from 'next/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { FakeShareFirestore } from './helpers/fakeShareFirestore';

const mocks = vi.hoisted(() => ({
  db: null as unknown,
  users: {} as Record<string, { uid: string; email?: string; emailVerified?: boolean }>,
}));

vi.mock('@/app/api/_lib/withActivityLog', () => ({
  withActivityLog: (_action: string, handler: unknown) => handler,
}));
vi.mock('@/lib/firebase-admin', () => ({
  getFirestore: () => mocks.db,
  getServerTimestamp: () => 'now',
}));
vi.mock('@/lib/auth-utils', () => ({
  getOptionalUser: async (request: NextRequest) =>
    mocks.users[request.headers.get('authorization') ?? ''] ?? null,
}));

const PASSCODE = 'open-sesame';
const LISTS = 'kaimono_lists';
const HISTORY = 'kaimono_user_history';
const CREATOR = 'Bearer creator';
const STRANGER = 'Bearer stranger';

const ITEMS = [
  { id: 'item-1', name: 'Milk', category: 'other', priority: 'must', quantity: 1, isPurchased: false, order: 0, price: 200 },
];
const MEMBERS = [{ id: 'm1', name: 'owner', userId: 'creator-uid', email: 'owner@example.com', joinedAt: 'x', isActive: true }];

function listDoc(protectedList: boolean) {
  return {
    name: 'Weekend shop',
    date: '2026-11-30',
    currency: 'JPY',
    createdBy: 'creator-uid',
    shareCode: 'SHARE1',
    hasPasscode: protectedList,
    passcodeHash: protectedList ? createHash('sha256').update(PASSCODE).digest('hex') : null,
    members: MEMBERS,
    items: ITEMS,
    stores: [],
    isCompleted: false,
    totalSpent: 0,
  };
}

type Handler = (request: NextRequest, context: never) => Promise<Response>;
const ctx = (params: Record<string, string>) => ({ params: Promise.resolve(params) }) as never;

interface RouteCase {
  name: string;
  module: string;
  method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  params: Record<string, string>;
  body?: unknown;
  /** Reads of the list itself answer a refused request with the prompt stub (200). */
  stub?: boolean;
  /** Owner-only: a passcode does not grant it. */
  creatorOnly?: boolean;
}

const LIST = { listId: 'list-1' };
const ITEM = { listId: 'list-1', itemId: 'item-1' };

// Every route under src/app/api/kaimono that reads or changes a list.
const ROUTES: RouteCase[] = [
  { name: 'GET list', module: '@/app/api/kaimono/lists/[listId]/route', method: 'GET', params: LIST, stub: true },
  { name: 'GET by share code', module: '@/app/api/kaimono/share/[shareCode]/route', method: 'GET', params: { shareCode: 'SHARE1' }, stub: true },
  { name: 'PUT list', module: '@/app/api/kaimono/lists/[listId]/route', method: 'PUT', params: LIST, body: { name: 'Renamed' } },
  { name: 'DELETE list', module: '@/app/api/kaimono/lists/[listId]/route', method: 'DELETE', params: LIST, creatorOnly: true },
  { name: 'POST items', module: '@/app/api/kaimono/lists/[listId]/items/route', method: 'POST', params: LIST, body: { items: [{ name: 'Eggs' }] } },
  { name: 'PUT item', module: '@/app/api/kaimono/lists/[listId]/items/[itemId]/route', method: 'PUT', params: ITEM, body: { name: 'Oat milk' } },
  { name: 'DELETE item', module: '@/app/api/kaimono/lists/[listId]/items/[itemId]/route', method: 'DELETE', params: ITEM },
  { name: 'PATCH toggle', module: '@/app/api/kaimono/lists/[listId]/items/[itemId]/toggle/route', method: 'PATCH', params: ITEM },
  { name: 'POST qrcode', module: '@/app/api/kaimono/qrcode/route', method: 'POST', params: {}, body: { groupId: 'list-1' } },
];

async function call(route: RouteCase, headers: Record<string, string> = {}, body = route.body) {
  const mod = (await import(route.module)) as Record<string, Handler>;
  const init: { method: string; headers: Record<string, string>; body?: string } = { method: route.method, headers };
  if (body !== undefined) init.body = JSON.stringify(body);
  return mod[route.method](new NextRequest('https://example.com/api/kaimono', init), ctx(route.params));
}

let db: FakeShareFirestore;
function seed(protectedList: boolean) {
  db = new FakeShareFirestore();
  db.seed(LISTS, 'list-1', listDoc(protectedList));
  mocks.db = db;
}

beforeEach(() => {
  mocks.users = {
    [CREATOR]: { uid: 'creator-uid', email: 'owner@example.com', emailVerified: true },
    [STRANGER]: { uid: 'stranger-uid', email: 'stranger@example.com', emailVerified: true },
  };
  vi.spyOn(console, 'error').mockImplementation(() => {});
});

describe('kaimono: a list without a passcode', () => {
  it.each(ROUTES.filter((r) => !r.creatorOnly).map((r) => [r.name, r] as const))('%s works without a passcode', async (_n, route) => {
    seed(false);
    const response = await call(route);
    expect(response.status).toBeLessThan(300);
    const body = await response.json();
    expect(body.requiresPasscode).toBeUndefined();
    if (route.stub) expect(body.items).toEqual(ITEMS);
  });
});

describe('kaimono: a protected list', () => {
  beforeEach(() => seed(true));

  it.each(ROUTES.map((r) => [r.name, r] as const))('%s is refused without the passcode', async (_n, route) => {
    const before = structuredClone(db.get(LISTS, 'list-1'));
    const response = await call(route);
    const body = await response.json();
    if (route.stub) {
      expect(response.status).toBe(200);
      expect(body).toEqual({ id: 'list-1', name: 'Weekend shop', hasPasscode: true, requiresPasscode: true });
    } else if (route.creatorOnly) {
      expect(response.status).toBe(401);
    } else {
      expect(response.status).toBe(401);
      expect(body).toMatchObject({ requiresPasscode: true, hasPasscode: true, id: 'list-1' });
      expect(body).not.toHaveProperty('items');
    }
    expect(db.get(LISTS, 'list-1')).toEqual(before);
  });

  it.each(ROUTES.map((r) => [r.name, r] as const))('%s is refused with a wrong passcode', async (_n, route) => {
    const response = await call(route, { 'x-share-passcode': 'guess' });
    const body = await response.json();
    if (route.stub) expect(body.requiresPasscode).toBe(true);
    else expect(response.status).toBeGreaterThanOrEqual(400);
    expect(body).not.toHaveProperty('items');
  });

  it.each(ROUTES.filter((r) => !r.creatorOnly).map((r) => [r.name, r] as const))('%s works with the right passcode', async (_n, route) => {
    const response = await call(route, { 'x-share-passcode': PASSCODE });
    expect(response.status).toBeLessThan(300);
    const body = await response.json();
    expect(body.requiresPasscode).toBeUndefined();
    if (route.stub) expect(body.items).toEqual(ITEMS);
  });

  it.each(ROUTES.filter((r) => !r.creatorOnly).map((r) => [r.name, r] as const))('%s works for the signed-in creator without the passcode', async (_n, route) => {
    const response = await call(route, { authorization: CREATOR });
    expect(response.status).toBeLessThan(300);
    expect((await response.json()).requiresPasscode).toBeUndefined();
  });

  it('does not let a signed-in stranger in without the passcode', async () => {
    const response = await call(ROUTES[2], { authorization: STRANGER });
    expect(response.status).toBe(401);
  });

  it('lets a linked member in by uid, not by matching email', async () => {
    const list = db.get(LISTS, 'list-1')!;
    db.seed(LISTS, 'list-1', { ...list, members: [...MEMBERS, { id: 'm2', name: 'friend', email: 'stranger@example.com', joinedAt: 'x', isActive: true }] });
    expect((await call(ROUTES[2], { authorization: STRANGER })).status).toBe(401);
    db.seed(LISTS, 'list-1', { ...list, members: [...MEMBERS, { id: 'm2', name: 'friend', userId: 'stranger-uid', joinedAt: 'x', isActive: true }] });
    expect((await call(ROUTES[2], { authorization: STRANGER })).status).toBe(200);
  });

  it('only lets the creator change or remove the passcode', async () => {
    const put = ROUTES[2];
    for (const passcode of [null, 'new-code']) {
      const withPasscode = await call(put, { 'x-share-passcode': PASSCODE }, { passcode });
      expect(withPasscode.status).toBe(401);
      const stranger = await call(put, { 'x-share-passcode': PASSCODE, authorization: STRANGER }, { passcode });
      expect(stranger.status).toBe(403);
    }
    expect(db.get(LISTS, 'list-1')!.hasPasscode).toBe(true);

    const removed = await call(put, { authorization: CREATOR }, { passcode: null });
    expect(removed.status).toBe(200);
    expect(db.get(LISTS, 'list-1')).toMatchObject({ hasPasscode: false, passcodeHash: null });
  });

  it('only lets the signed-in creator delete the list', async () => {
    const del = ROUTES[3];
    expect((await call(del, { 'x-share-passcode': PASSCODE })).status).toBe(401);
    expect((await call(del, { 'x-share-passcode': PASSCODE, authorization: STRANGER })).status).toBe(403);
    expect(db.get(LISTS, 'list-1')).toBeDefined();
    expect((await call(del, { authorization: CREATOR })).status).toBe(200);
    expect(db.get(LISTS, 'list-1')).toBeUndefined();
  });

  it('lists a protected list from history without its contents for a non-member', async () => {
    db.seed(HISTORY, 'h1', { userId: 'stranger-uid', listId: 'list-1', updatedAt: 1 });
    const { GET } = (await import('@/app/api/kaimono/lists/route')) as Record<string, Handler>;
    const response = await GET(new NextRequest('https://example.com/api/kaimono/lists', { headers: { authorization: STRANGER } }), undefined as never);
    const { lists } = await response.json();
    expect(lists).toHaveLength(1);
    expect(lists[0]).toMatchObject({ id: 'list-1', name: 'Weekend shop', requiresPasscode: true, items: [], members: [] });
    expect(JSON.stringify(lists)).not.toContain('owner@example.com');
    expect(JSON.stringify(lists)).not.toContain('Milk');
  });
});
