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
const GROUPS = 'settli_groups';
const PAYMENTS = 'settli_payments';
const HISTORY = 'settli_user_history';
const CREATOR = 'Bearer creator';
const STRANGER = 'Bearer stranger';
const UNVERIFIED = 'Bearer unverified';

const MEMBERS = [
  { id: 'm1', name: 'owner', userId: 'creator-uid', email: 'owner@example.com', weight: 1, joinedAt: 'x', isActive: true },
  { id: 'm2', name: 'friend', email: 'friend@example.com', weight: 1, joinedAt: 'x', isActive: true },
];

function groupDoc(protectedGroup: boolean) {
  return {
    name: 'Trip',
    description: '',
    currency: 'JPY',
    exchangeRates: {},
    createdBy: 'creator-uid',
    shareCode: 'SHARE1',
    hasPasscode: protectedGroup,
    passcodeHash: protectedGroup ? createHash('sha256').update(PASSCODE).digest('hex') : null,
    members: MEMBERS,
    isSettled: false,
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
  stub?: boolean;
  /** Group settings: creator or linked member only (unchanged). */
  memberOnly?: boolean;
  creatorOnly?: boolean;
}

const G = { groupId: 'group-1' };
const PAYMENT = { groupId: 'group-1', paymentId: 'pay-1' };
const NEW_PAYMENT = {
  groupId: 'group-1', payerId: 'm1', amount: 1000, description: 'Taxi', splitType: 'equal',
  participants: [{ memberId: 'm1' }, { memberId: 'm2' }],
};

// Every route under src/app/api/settli that reads or changes a group.
const ROUTES: RouteCase[] = [
  { name: 'GET group', module: '@/app/api/settli/groups/[groupId]/route', method: 'GET', params: G, stub: true },
  { name: 'GET by share code', module: '@/app/api/settli/groups/share/[shareCode]/route', method: 'GET', params: { shareCode: 'SHARE1' }, stub: true },
  { name: 'PUT group', module: '@/app/api/settli/groups/[groupId]/route', method: 'PUT', params: G, body: { name: 'Trip 2' }, memberOnly: true },
  { name: 'DELETE group', module: '@/app/api/settli/groups/[groupId]/route', method: 'DELETE', params: G, creatorOnly: true },
  { name: 'POST member', module: '@/app/api/settli/groups/[groupId]/members/route', method: 'POST', params: G, body: { name: 'Dan' } },
  { name: 'PUT member', module: '@/app/api/settli/groups/[groupId]/members/[memberId]/route', method: 'PUT', params: { groupId: 'group-1', memberId: 'm2' }, body: { name: 'Pal' } },
  { name: 'DELETE member', module: '@/app/api/settli/groups/[groupId]/members/[memberId]/route', method: 'DELETE', params: { groupId: 'group-1', memberId: 'm2' } },
  { name: 'GET payments', module: '@/app/api/settli/groups/[groupId]/payments/route', method: 'GET', params: G },
  { name: 'POST payment', module: '@/app/api/settli/groups/[groupId]/payments/route', method: 'POST', params: G, body: NEW_PAYMENT },
  { name: 'GET payment', module: '@/app/api/settli/groups/[groupId]/payments/[paymentId]/route', method: 'GET', params: PAYMENT },
  { name: 'PUT payment', module: '@/app/api/settli/groups/[groupId]/payments/[paymentId]/route', method: 'PUT', params: PAYMENT, body: { amount: 2000 } },
  { name: 'DELETE payment', module: '@/app/api/settli/groups/[groupId]/payments/[paymentId]/route', method: 'DELETE', params: PAYMENT },
  { name: 'GET settlements', module: '@/app/api/settli/groups/[groupId]/settlements/route', method: 'GET', params: G },
  { name: 'POST qrcode', module: '@/app/api/settli/qrcode/route', method: 'POST', params: {}, body: { groupId: 'group-1' } },
];
const byName = (name: string) => ROUTES.find((r) => r.name === name)!;

async function call(route: RouteCase, headers: Record<string, string> = {}, body = route.body) {
  const mod = (await import(route.module)) as Record<string, Handler>;
  const init: { method: string; headers: Record<string, string>; body?: string } = { method: route.method, headers };
  if (body !== undefined) init.body = JSON.stringify(body);
  return mod[route.method](new NextRequest('https://example.com/api/settli', init), ctx(route.params));
}

let db: FakeShareFirestore;
function seed(protectedGroup: boolean) {
  db = new FakeShareFirestore();
  db.seed(GROUPS, 'group-1', groupDoc(protectedGroup));
  db.seed(PAYMENTS, 'pay-1', {
    groupId: 'group-1', payerId: 'm1', amount: 500, currency: 'JPY', description: 'Lunch',
    splitType: 'equal', participants: [{ memberId: 'm1' }], date: '2026-11-29',
  });
  mocks.db = db;
}

function snapshot() {
  return structuredClone({ group: db.get(GROUPS, 'group-1'), payments: db.all(PAYMENTS), history: db.all(HISTORY) });
}

beforeEach(() => {
  mocks.users = {
    [CREATOR]: { uid: 'creator-uid', email: 'owner@example.com', emailVerified: true },
    [STRANGER]: { uid: 'stranger-uid', email: 'stranger@example.com', emailVerified: true },
    [UNVERIFIED]: { uid: 'unverified-uid', email: 'friend@example.com', emailVerified: false },
  };
  vi.spyOn(console, 'error').mockImplementation(() => {});
});

describe('settli: a group without a passcode', () => {
  it.each(ROUTES.filter((r) => !r.creatorOnly && !r.memberOnly).map((r) => [r.name, r] as const))('%s works without a passcode', async (_n, route) => {
    seed(false);
    const response = await call(route);
    expect(response.status).toBeLessThan(300);
    const body = await response.json();
    expect(body.requiresPasscode).toBeUndefined();
    if (route.stub) expect(body.members).toEqual(MEMBERS);
  });
});

describe('settli: a protected group', () => {
  beforeEach(() => seed(true));

  it.each(ROUTES.map((r) => [r.name, r] as const))('%s is refused without the passcode', async (_n, route) => {
    const before = snapshot();
    const response = await call(route);
    const body = await response.json();
    if (route.stub) {
      expect(response.status).toBe(200);
      expect(body).toEqual({ id: 'group-1', name: 'Trip', hasPasscode: true, requiresPasscode: true });
    } else {
      expect(response.status).toBe(401);
      expect(body).not.toHaveProperty('members');
      expect(body).not.toHaveProperty('payments');
    }
    expect(snapshot()).toEqual(before);
  });

  it.each(ROUTES.map((r) => [r.name, r] as const))('%s is refused for a signed-in stranger with a wrong passcode', async (_n, route) => {
    const before = snapshot();
    const response = await call(route, { 'x-share-passcode': 'guess', authorization: STRANGER });
    const body = await response.json();
    if (route.stub) expect(body.requiresPasscode).toBe(true);
    else expect([401, 403]).toContain(response.status);
    expect(JSON.stringify(body)).not.toContain('friend@example.com');
    expect(snapshot()).toEqual(before);
  });

  it.each(ROUTES.filter((r) => !r.creatorOnly && !r.memberOnly).map((r) => [r.name, r] as const))('%s works with the right passcode', async (_n, route) => {
    const response = await call(route, { 'x-share-passcode': PASSCODE });
    expect(response.status).toBeLessThan(300);
    const body = await response.json();
    expect(body.requiresPasscode).toBeUndefined();
    if (route.stub) expect(body.members).toEqual(MEMBERS);
  });

  it.each(ROUTES.filter((r) => !r.creatorOnly).map((r) => [r.name, r] as const))('%s works for the signed-in creator without the passcode', async (_n, route) => {
    const response = await call(route, { authorization: CREATOR });
    expect(response.status).toBeLessThan(300);
    expect((await response.json()).requiresPasscode).toBeUndefined();
  });

  it('keeps group settings for the creator and linked members, and delete for the creator', async () => {
    expect((await call(byName('PUT group'), { 'x-share-passcode': PASSCODE, authorization: STRANGER })).status).toBe(403);
    expect((await call(byName('DELETE group'), { 'x-share-passcode': PASSCODE, authorization: STRANGER })).status).toBe(403);
    expect(db.get(GROUPS, 'group-1')!.name).toBe('Trip');
    expect((await call(byName('DELETE group'), { authorization: CREATOR })).status).toBe(200);
    expect(db.get(GROUPS, 'group-1')).toBeUndefined();
  });

  it('does not let an edited member email link a visitor without access', async () => {
    // Without the passcode the email can't be changed at all.
    const edit = await call(byName('PUT member'), { authorization: STRANGER }, { email: 'stranger@example.com' });
    expect(edit.status).toBe(401);
    expect(db.get(GROUPS, 'group-1')!.members).toEqual(MEMBERS);

    // Even if the stored email matched, a share-link visit without access
    // neither links nor records history, and reveals no members.
    const members = structuredClone(MEMBERS);
    members[1].email = 'stranger@example.com';
    db.seed(GROUPS, 'group-1', { ...groupDoc(true), members });
    const visit = await call(byName('GET by share code'), { authorization: STRANGER });
    expect(await visit.json()).toEqual({ id: 'group-1', name: 'Trip', hasPasscode: true, requiresPasscode: true });
    expect((db.get(GROUPS, 'group-1')!.members as Array<{ userId?: string }>)[1].userId).toBeUndefined();
    expect(db.all(HISTORY)).toEqual([]);

    // So the stranger still has no member access afterwards.
    expect((await call(byName('GET payments'), { authorization: STRANGER })).status).toBe(401);
  });

  it('links on a share visit only with access and a verified matching email', async () => {
    // Unverified token email: no link even with the passcode.
    await call(byName('GET by share code'), { authorization: UNVERIFIED, 'x-share-passcode': PASSCODE });
    expect((db.get(GROUPS, 'group-1')!.members as Array<{ userId?: string }>)[1].userId).toBeUndefined();

    // Verified and with access: the unlinked member with that email is linked.
    mocks.users[UNVERIFIED] = { uid: 'friend-uid', email: 'friend@example.com', emailVerified: true };
    await call(byName('GET by share code'), { authorization: UNVERIFIED, 'x-share-passcode': PASSCODE });
    expect((db.get(GROUPS, 'group-1')!.members as Array<{ userId?: string }>)[1].userId).toBe('friend-uid');
  });

  it('does not link a visitor who is already linked to another member', async () => {
    const members = [...structuredClone(MEMBERS), { id: 'm3', name: 'dup', email: 'owner@example.com', weight: 1, joinedAt: 'x', isActive: true }];
    db.seed(GROUPS, 'group-1', { ...groupDoc(true), members });
    await call(byName('GET by share code'), { authorization: CREATOR });
    expect((db.get(GROUPS, 'group-1')!.members as Array<{ userId?: string }>)[2].userId).toBeUndefined();
  });

  it('records history and links a signed-in visitor once the passcode is accepted on the group page', async () => {
    const friend = 'Bearer friend';
    mocks.users[friend] = { uid: 'friend-uid', email: 'friend@example.com', emailVerified: true };

    // Share link without the passcode: prompt only, nothing recorded.
    const visit = await call(byName('GET by share code'), { authorization: friend });
    expect((await visit.json()).requiresPasscode).toBe(true);
    expect(db.all(HISTORY)).toEqual([]);

    // The group page then reads the group with the verified passcode.
    const read = await call(byName('GET group'), { authorization: friend, 'x-share-passcode': PASSCODE });
    const body = await read.json();
    expect(body.members[1]).toMatchObject({ id: 'm2', userId: 'friend-uid' });
    expect((db.get(GROUPS, 'group-1')!.members as Array<{ userId?: string }>)[1].userId).toBe('friend-uid');
    expect(db.all(HISTORY).map((h) => h.data)).toEqual([
      expect.objectContaining({ userId: 'friend-uid', groupId: 'group-1', role: 'member' }),
    ]);

    // Reading again does not add a second history row; now linked, the
    // visitor needs no passcode.
    await call(byName('GET group'), { authorization: friend, 'x-share-passcode': PASSCODE });
    expect(db.all(HISTORY)).toHaveLength(1);
    expect((await call(byName('GET payments'), { authorization: friend })).status).toBe(200);
  });

  it('records history but does not link on the group page for an unverified email', async () => {
    await call(byName('GET group'), { authorization: UNVERIFIED, 'x-share-passcode': PASSCODE });
    expect(db.all(HISTORY)).toHaveLength(1);
    expect((db.get(GROUPS, 'group-1')!.members as Array<{ userId?: string }>)[1].userId).toBeUndefined();
  });

  it('records nothing on a group read with a wrong passcode', async () => {
    mocks.users['Bearer friend'] = { uid: 'friend-uid', email: 'friend@example.com', emailVerified: true };
    await call(byName('GET group'), { authorization: 'Bearer friend', 'x-share-passcode': 'guess' });
    expect(db.all(HISTORY)).toEqual([]);
    expect(db.get(GROUPS, 'group-1')!.members).toEqual(MEMBERS);
  });

  it('lists a protected group from history without members for a non-member', async () => {
    db.seed(HISTORY, 'h1', { userId: 'stranger-uid', groupId: 'group-1', updatedAt: 1 });
    const { GET } = (await import('@/app/api/settli/groups/route')) as Record<string, Handler>;
    const response = await GET(new NextRequest('https://example.com/api/settli/groups', { headers: { authorization: STRANGER } }), undefined as never);
    const { groups } = await response.json();
    expect(groups).toHaveLength(1);
    expect(groups[0]).toMatchObject({ id: 'group-1', name: 'Trip', requiresPasscode: true, members: [] });
    expect(JSON.stringify(groups)).not.toContain('@example.com');
  });
});
