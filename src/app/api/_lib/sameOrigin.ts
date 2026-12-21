import type { NextRequest } from 'next/server';

/**
 * Whether a browser sent this request from another site. Browsers attach
 * `Origin` to every cross-site POST and DELETE (form posts included), so a
 * mismatch means another page is driving the visitor's browser. A request with
 * no Origin at all (curl, a server) is not a browser acting for a signed-in
 * visitor, and is left to the route's other checks.
 */
export function isCrossSiteRequest(request: NextRequest): boolean {
  const origin = request.headers.get('origin');
  return origin !== null && origin !== request.nextUrl.origin;
}
