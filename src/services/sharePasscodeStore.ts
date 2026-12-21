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
// Bumped on every verified passcode. A request records the generation it
// was sent under, so a refusal of a request sent before the passcode was
// verified (and answered late) can't clear the new passcode.
const generations = new Map<string, number>();
const listeners = new Set<Listener>();

function emit(key: string, event: SharePasscodeEvent) {
  listeners.forEach((listener) => listener(key, event));
}

export function getSharePasscode(key: string): string | undefined {
  return passcodes.get(key);
}

export function getSharePasscodeGeneration(key: string): number {
  return generations.get(key) ?? 0;
}

/** Whether a response to a request sent under `generation` is still current. */
export function isSharePasscodeGenerationCurrent(key: string, generation: number): boolean {
  return getSharePasscodeGeneration(key) === generation;
}

export function setSharePasscode(key: string, passcode: string) {
  passcodes.set(key, passcode);
  generations.set(key, getSharePasscodeGeneration(key) + 1);
  emit(key, 'set');
}

/**
 * Forget the passcode for `key`. With `generation`, only if no passcode was
 * verified since the refused request was sent. Returns whether it cleared.
 */
export function clearSharePasscode(key: string, generation?: number): boolean {
  if (generation !== undefined && !isSharePasscodeGenerationCurrent(key, generation)) return false;
  passcodes.delete(key);
  return true;
}

/**
 * The server refused a request for `key` sent under `generation`: forget the
 * passcode and ask again — unless a passcode was verified since it was sent.
 */
export function markSharePasscodeRequired(key: string, generation?: number): boolean {
  if (!clearSharePasscode(key, generation)) return false;
  emit(key, 'required');
  return true;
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
  generation?: number,
): never {
  if (key && (status === 401 || status === 403) && data?.requiresPasscode) {
    markSharePasscodeRequired(key, generation);
    throw new SharePasscodeRequiredError(data.error);
  }
  throw new Error(data?.error || 'API request failed');
}
