import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/firebaseConnect', () => ({ auth: { currentUser: null } }));

import * as kaimonoService from '@/services/kaimonoService';
import * as settliService from '@/services/settliService';
import { SharePasscodeRequiredError, subscribeSharePasscode } from '@/services/sharePasscodeStore';

const fetchMock = vi.fn();
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
const sentPasscodes = () =>
  fetchMock.mock.calls.map(([, init]) => (init.headers as Record<string, string>)['x-share-passcode']);

beforeEach(() => {
  fetchMock.mockReset();
  fetchMock.mockImplementation(async () => json({ ok: true }));
  vi.stubGlobal('fetch', fetchMock);
});
afterEach(() => {
  vi.unstubAllGlobals();
  kaimonoService.forgetListPasscode('list-1');
  settliService.forgetGroupPasscode('group-1');
});

describe('share passcode on every kaimono/settli request', () => {
  it('sends a remembered list passcode with reads and writes of that list only', async () => {
    kaimonoService.rememberListPasscode('list-1', 'secret');
    await kaimonoService.getList('list-1');
    await kaimonoService.addItems('list-1', [{ name: 'Eggs' } as never]);
    await kaimonoService.updateItem('list-1', 'i1', { name: 'x' });
    await kaimonoService.deleteItem('list-1', 'i1');
    await kaimonoService.toggleItem('list-1', 'i1');
    await kaimonoService.generateQRCode('list-1');
    await kaimonoService.getList('other-list');
    expect(sentPasscodes()).toEqual(['secret', 'secret', 'secret', 'secret', 'secret', 'secret', undefined]);
  });

  it('sends a remembered group passcode with payments, members and settlements', async () => {
    settliService.rememberGroupPasscode('group-1', 'secret');
    await settliService.getGroup('group-1');
    await settliService.getPayments('group-1');
    await settliService.createPayment({ groupId: 'group-1' } as never);
    await settliService.updatePayment('group-1', 'p1', {});
    await settliService.deletePayment('group-1', 'p1');
    await settliService.addMember('group-1', { name: 'Dan' });
    await settliService.updateMember('group-1', 'm1', { name: 'D' });
    await settliService.removeMember('group-1', 'm1');
    await settliService.calculateSettlements('group-1');
    await settliService.generateQRCode('group-1');
    expect(sentPasscodes().every((p) => p === 'secret')).toBe(true);
    expect(fetchMock).toHaveBeenCalledTimes(10);
  });

  it('asks for the passcode again when a mutation is refused', async () => {
    const events: string[] = [];
    const unsubscribe = subscribeSharePasscode((key, event) => events.push(`${key}:${event}`));
    kaimonoService.rememberListPasscode('list-1', 'old');
    fetchMock.mockImplementationOnce(async () =>
      json({ error: 'Passcode required', requiresPasscode: true, id: 'list-1', name: 'L', hasPasscode: true }, 401));
    await expect(kaimonoService.toggleItem('list-1', 'i1')).rejects.toBeInstanceOf(SharePasscodeRequiredError);
    expect(events).toEqual(['kaimono:list-1:set', 'kaimono:list-1:required']);
    // The refused passcode is no longer sent.
    await kaimonoService.getList('list-1');
    expect(sentPasscodes().at(-1)).toBeUndefined();
    unsubscribe();
  });

  it('keeps ordinary errors as plain errors', async () => {
    fetchMock.mockImplementationOnce(async () => json({ error: 'Only the creator can delete this group' }, 403));
    const error = await settliService.deleteGroup('group-1').catch((e) => e);
    expect(error).not.toBeInstanceOf(SharePasscodeRequiredError);
    expect(error.message).toBe('Only the creator can delete this group');
  });
});
