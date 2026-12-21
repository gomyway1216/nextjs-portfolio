import { NextRequest, NextResponse } from 'next/server';
import { getOptionalUser } from '@/lib/auth-utils';
import { isPasscodeSatisfied } from './sharePasscode';

/**
 * Access control for passcode-protected shared resources (kaimono lists,
 * settli groups). Every route that reads or changes one of those resources
 * — including its items, members, payments, settlements and QR code — goes
 * through `checkShareAccess` (or `requireShareCreator` for owner-only
 * actions). tests/unit/api/shareAccessCoverage.test.ts enforces that.
 */

export const SHARE_PASSCODE_HEADER = 'x-share-passcode';

export interface ShareCaller {
  uid: string;
  email?: string;
  emailVerified?: boolean;
}

export interface ShareProtectedData {
  createdBy?: string | null;
  hasPasscode?: boolean;
  passcodeHash?: unknown;
  members?: Array<{ userId?: string | null } | null | undefined>;
  name?: unknown;
}

export function isShareCreator(data: ShareProtectedData, caller: ShareCaller | null | undefined): boolean {
  return !!caller
    && typeof data.createdBy === 'string'
    && data.createdBy.length > 0
    && data.createdBy === caller.uid;
}

/** A member already linked to the caller's account (by uid, never by email). */
export function isLinkedShareMember(data: ShareProtectedData, caller: ShareCaller | null | undefined): boolean {
  if (!caller || !Array.isArray(data.members)) return false;
  return data.members.some(
    (m) => !!m && typeof m.userId === 'string' && m.userId.length > 0 && m.userId === caller.uid,
  );
}

/**
 * Access is granted when the resource has no passcode, the caller is the
 * authenticated creator or an already-linked member, or the request carries
 * the right passcode (constant-time compare, fail-closed).
 */
export function hasShareAccess(
  data: ShareProtectedData,
  caller: ShareCaller | null | undefined,
  suppliedPasscode: string | null | undefined,
): boolean {
  if (!data.hasPasscode) return true;
  if (isShareCreator(data, caller) || isLinkedShareMember(data, caller)) return true;
  return isPasscodeSatisfied(true, data.passcodeHash, suppliedPasscode);
}

/** The limited view of a protected resource: just enough for the passcode prompt. */
export function passcodePromptBody(id: string, data: ShareProtectedData) {
  return {
    id,
    name: typeof data.name === 'string' ? data.name : '',
    hasPasscode: true as const,
    requiresPasscode: true as const,
  };
}

export function passcodeRequiredResponse(id: string, data: ShareProtectedData): NextResponse {
  return NextResponse.json(
    { error: 'Passcode required', ...passcodePromptBody(id, data) },
    { status: 401 },
  );
}

export type ShareAccessResult =
  | { ok: true; caller: ShareCaller | null }
  | { ok: false; caller: ShareCaller | null; response: NextResponse };

/**
 * Check access to one resource. Pass `caller` when the route has already
 * resolved the signed-in user; leave it undefined to resolve it here.
 */
export async function checkShareAccess(
  request: NextRequest,
  resource: { id: string; data: ShareProtectedData },
  caller?: ShareCaller | null,
): Promise<ShareAccessResult> {
  const resolved = caller === undefined ? await getOptionalUser(request) : caller;
  const supplied = request.headers.get(SHARE_PASSCODE_HEADER);
  if (hasShareAccess(resource.data, resolved, supplied)) {
    return { ok: true, caller: resolved };
  }
  return { ok: false, caller: resolved, response: passcodeRequiredResponse(resource.id, resource.data) };
}

/**
 * Owner-only actions (delete, changing/removing the passcode): the
 * authenticated creator only. Resources created anonymously have no owner,
 * so these actions are refused for them.
 */
export function requireShareCreator(
  data: ShareProtectedData,
  caller: ShareCaller | null | undefined,
  message = 'Only the creator can do this',
): NextResponse | null {
  if (!caller) {
    return NextResponse.json({ error: 'Authentication required' }, { status: 401 });
  }
  if (!isShareCreator(data, caller)) {
    return NextResponse.json({ error: message }, { status: 403 });
  }
  return null;
}
