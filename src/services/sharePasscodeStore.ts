/**
 * In-memory store of verified share passcodes (kaimono lists, settli
 * groups) for the current page session. Nothing is persisted: a reload
 * asks for the passcode again, as before. Every request for a stored
 * resource sends the passcode in `x-share-passcode`, and a request the
 * server refuses for lack of it notifies subscribers so the page can show
 * the passcode prompt again.
 */

export const SHARE_PASSCODE_HEADER = 'x-share-passcode';

export type SharePasscodeEvent = 'set' | 'required';
type Listener = (key: string, event: SharePasscodeEvent) => void;

const passcodes = new Map<string, string>();
const listeners = new Set<Listener>();

function emit(key: string, event: SharePasscodeEvent) {
  listeners.forEach((listener) => listener(key, event));
}

export function getSharePasscode(key: string): string | undefined {
  return passcodes.get(key);
}

export function setSharePasscode(key: string, passcode: string) {
  passcodes.set(key, passcode);
  emit(key, 'set');
}

export function clearSharePasscode(key: string) {
  passcodes.delete(key);
}

/** The server refused a request for `key`: forget the passcode and ask again. */
export function markSharePasscodeRequired(key: string) {
  passcodes.delete(key);
  emit(key, 'required');
}

export function subscribeSharePasscode(listener: Listener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function sharePasscodeHeaders(key: string | undefined): Record<string, string> {
  if (!key) return {};
  const passcode = passcodes.get(key);
  return passcode ? { [SHARE_PASSCODE_HEADER]: passcode } : {};
}

export class SharePasscodeRequiredError extends Error {
  constructor(message = 'Passcode required') {
    super(message);
    this.name = 'SharePasscodeRequiredError';
  }
}

/**
 * Throw for a failed response; a refusal that asks for the passcode marks
 * the resource as needing it again.
 */
export function throwForResponse(
  key: string | undefined,
  status: number,
  data: { error?: string; requiresPasscode?: boolean } | null,
): never {
  if (key && (status === 401 || status === 403) && data?.requiresPasscode) {
    markSharePasscodeRequired(key);
    throw new SharePasscodeRequiredError(data.error);
  }
  throw new Error(data?.error || 'API request failed');
}
