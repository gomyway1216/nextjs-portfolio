// Any origin works as the base: only whether the target stays on it matters.
const BASE = 'https://same-origin.invalid';

/**
 * The same-origin path (with query and hash) a `?redirect=` value points at, or `fallback`.
 *
 * Checking the raw string (`startsWith('/') && !startsWith('//')`) is not enough: the URL parser
 * treats `\` as `/` and drops tabs and newlines, so `/\evil.example` and `/\t/evil.example` both
 * resolve to another host. Resolving the value the way the browser will and comparing origins
 * catches those. The resolved path is checked too: dot segments collapse, so `/.//evil.example`
 * resolves on this origin to the path `//evil.example`, which is itself protocol-relative.
 */
export function safeRedirectPath(raw: string | null | undefined, fallback = '/'): string {
  if (!raw || !raw.startsWith('/')) return fallback;
  let url: URL;
  try {
    url = new URL(raw, BASE);
  } catch {
    return fallback;
  }
  if (url.origin !== BASE || url.pathname.startsWith('//')) return fallback;
  return `${url.pathname}${url.search}${url.hash}`;
}
