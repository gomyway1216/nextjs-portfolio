const PLACEHOLDER_ORIGIN = 'https://same-origin.invalid';

/**
 * The same-origin path to send a visitor to after signing in, or `fallback`.
 *
 * A prefix check on the raw value is not enough: the URL parser treats `\` as
 * `/` and drops tabs and newlines, so `/\host` or `/<tab>/host` pass a
 * "starts with `/` but not `//`" test and still navigate to another site. The
 * value is resolved the way the browser will resolve it, and kept only if it
 * stays on this origin.
 */
export function safeRedirectPath(raw: string | null | undefined, fallback = '/'): string {
  if (!raw || !raw.startsWith('/')) return fallback;
  let url: URL;
  try {
    url = new URL(raw, PLACEHOLDER_ORIGIN);
  } catch {
    return fallback;
  }
  if (url.origin !== PLACEHOLDER_ORIGIN) return fallback;
  return `${url.pathname}${url.search}${url.hash}`;
}
