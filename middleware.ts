import { NextResponse } from 'next/server';
import type { NextRequest } from 'next/server';

const SESSION_COOKIE_NAME = '__session';

const AUTH_REQUIRED_ROUTES = [
  '/new-project',
  '/achievements',
];

const AUTH_REQUIRED_PATTERNS = [
  /^\/projects\/[^/]+\/edit$/,
];

const ADMIN_ROUTES = [
  '/admin',
  '/hobbies',
  '/memory',
];

function matchesRoutePrefix(pathname: string, route: string): boolean {
  return pathname === route || pathname.startsWith(`${route}/`);
}

export function isAuthRequired(pathname: string): boolean {
  if (AUTH_REQUIRED_ROUTES.some((route) => pathname.startsWith(route))) return true;
  if (AUTH_REQUIRED_PATTERNS.some((pattern) => pattern.test(pathname))) return true;
  return false;
}

export function isAdminRoute(pathname: string): boolean {
  return ADMIN_ROUTES.some((route) => matchesRoutePrefix(pathname, route));
}

// Legacy blog post URL: /blog/<category>/<20-char Firestore id> (optionally
// /ja-prefixed). Slugs are title-derived and effectively always contain a
// hyphen; a rare hyphenless 20-char slug resolves to itself and is not
// redirected, so a false match costs one cached lookup, never a wrong URL.
const LEGACY_POST_URL = /^(\/ja)?\/blog\/([^/]+)\/([A-Za-z0-9]{20})$/;

/** Whether the path has the shape of a legacy id blog URL (and so may be redirected). */
export function isLegacyBlogPostPath(pathname: string): boolean {
  return LEGACY_POST_URL.test(pathname);
}

// Real HTTP 308 for legacy id URLs. The page/layout tree can't produce
// one: loading.tsx streams the shell first, committing a 200, and the
// in-tree redirect downgrades to a meta refresh. Fails open — on any
// error the request proceeds and that meta-refresh fallback still runs.
async function legacyBlogRedirect(request: NextRequest, pathname: string) {
  const match = pathname.match(LEGACY_POST_URL);
  if (!match) return null;
  const [, jaPrefix = '', , param] = match;

  try {
    const resolveUrl = new URL('/api/blog/resolve-slug', request.url);
    resolveUrl.searchParams.set('param', param);
    // Bounded wait: a slow resolve (cold start, Firestore latency) must not
    // hold up TTFB — past the deadline we fail open to the page's fallback.
    const res = await fetch(resolveUrl, { signal: AbortSignal.timeout(2000) });
    if (!res.ok) return null;
    const data = (await res.json()) as { slug?: string; category?: string };
    if (!data.slug || !data.category || data.slug === param) return null;
    return NextResponse.redirect(
      new URL(
        `${jaPrefix}/blog/${encodeURIComponent(data.category)}/${encodeURIComponent(data.slug)}`,
        request.url,
      ),
      308,
    );
  } catch {
    return null;
  }
}

// Legacy project URL: /projects/<20-char Firestore id>. Same reasoning as
// the blog rule above: slugs are title-derived and effectively always
// contain a hyphen; a rare hyphenless 20-char slug resolves to itself and
// is not redirected, so a false match costs one cached lookup, never a
// wrong URL. /projects/<id>/edit does not match (admin stays id-addressed).
const LEGACY_PROJECT_URL = /^\/projects\/([A-Za-z0-9]{20})$/;

/** The legacy-id param of a project URL, or null when the path is not one. */
export function legacyProjectParam(pathname: string): string | null {
  return pathname.match(LEGACY_PROJECT_URL)?.[1] ?? null;
}

async function legacyProjectRedirect(request: NextRequest, pathname: string) {
  const param = legacyProjectParam(pathname);
  if (!param) return null;

  try {
    const resolveUrl = new URL('/api/projects/resolve-slug', request.url);
    resolveUrl.searchParams.set('param', param);
    const res = await fetch(resolveUrl, { signal: AbortSignal.timeout(2000) });
    if (!res.ok) return null;
    const data = (await res.json()) as { segment?: string };
    if (!data.segment || data.segment === param) return null;
    return NextResponse.redirect(
      new URL(`/projects/${encodeURIComponent(data.segment)}`, request.url),
      308,
    );
  } catch {
    return null;
  }
}

export async function middleware(request: NextRequest) {
  const { pathname } = request.nextUrl;

  const blogRedirect = await legacyBlogRedirect(request, pathname);
  if (blogRedirect) {
    return blogRedirect;
  }

  const projectRedirect = await legacyProjectRedirect(request, pathname);
  if (projectRedirect) {
    return projectRedirect;
  }

  if (!isAuthRequired(pathname) && !isAdminRoute(pathname)) {
    return NextResponse.next();
  }

  const sessionCookie = request.cookies.get(SESSION_COOKIE_NAME)?.value;

  const signInRedirect = () => {
    const signInUrl = new URL('/signin', request.url);
    signInUrl.searchParams.set('redirect', pathname);
    return NextResponse.redirect(signInUrl);
  };

  if (!sessionCookie) {
    return signInRedirect();
  }

  // Every protected route verifies the session cookie server-side. A
  // presence-only check is not authentication: any non-empty value for
  // the cookie would have passed the auth-required (non-admin) routes.
  try {
    const verifyUrl = new URL('/api/auth/verify', request.url);
    const res = await fetch(verifyUrl, {
      headers: { Cookie: `${SESSION_COOKIE_NAME}=${sessionCookie}` },
      // Never reuse a cached verdict across requests/users (matches the
      // client-side verify call in AuthProvider).
      cache: 'no-store',
    });

    if (!res.ok) {
      return signInRedirect();
    }

    if (isAdminRoute(pathname)) {
      const data = await res.json();
      if (!data.isAdmin) {
        return NextResponse.redirect(new URL('/', request.url));
      }
    }
  } catch {
    return signInRedirect();
  }

  return NextResponse.next();
}

// Only the paths the middleware can act on. Everything else (the home page,
// blog lists, games, tools, public/ files such as images, audio and the shogi
// weights, robots/sitemap/rss, Open Graph images, and every client-side
// prefetch of those) skipped straight to NextResponse.next() anyway, but each
// request was still a middleware invocation on Vercel.
// tests/unit/middleware.test.ts checks this list against the predicates above.
export const config = {
  matcher: [
    // isAuthRequired: a plain prefix match, so /new-project… and /achievements…
    '/((?:new-project|achievements).*)',
    // isAdminRoute: the route itself or anything under it
    '/((?:admin|hobbies|memory)(?:/.*)?)',
    // legacy project ids (LEGACY_PROJECT_URL) and /projects/<id>/edit
    '/projects/:id([A-Za-z0-9]{20})',
    '/projects/:id/edit',
    // legacy blog post ids (LEGACY_POST_URL), both languages
    '/blog/:category/:id([A-Za-z0-9]{20})',
    '/ja/blog/:category/:id([A-Za-z0-9]{20})',
  ],
};
