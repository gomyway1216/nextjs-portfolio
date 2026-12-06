import type { NextRequest } from 'next/server';
import { clientIpFrom, isRateLimited } from '@/lib/rateLimit';

// Receives the browser's Content-Security-Policy violation reports (next.config.ts sends the policy report-only)
// and writes one compact line per request to the runtime log: no database, no activity log. Search the Vercel
// runtime logs for "[csp-report]".

const MAX_BODY_BYTES = 8 * 1024;
const PER_IP = { limit: 20, windowMs: 60_000 };
// Bounds the log volume of one instance however many addresses send reports.
const PER_INSTANCE = { limit: 300, windowMs: 60_000 };
const MAX_LOGGED_PER_REQUEST = 5;
const MAX_FIELD_LENGTH = 160;

const noContent = () => new Response(null, { status: 204 });

type BodyResult = { text: string } | 'too-large' | 'unreadable';

async function readCappedBody(request: NextRequest): Promise<BodyResult> {
  const declared = Number(request.headers.get('content-length'));
  if (Number.isFinite(declared) && declared > MAX_BODY_BYTES) return 'too-large';
  if (!request.body) return { text: '' };

  const reader = request.body.getReader();
  const body = new Uint8Array(MAX_BODY_BYTES);
  let size = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      if (size + value.byteLength > MAX_BODY_BYTES) {
        await reader.cancel().catch(() => {});
        return 'too-large';
      }
      body.set(value, size);
      size += value.byteLength;
    }
  } catch {
    // The client went away or the stream broke mid-body.
    return 'unreadable';
  }
  return { text: new TextDecoder().decode(body.subarray(0, size)) };
}

function clean(value: unknown): string {
  if (typeof value !== 'string') return '-';
  const text = value.replace(/[\u0000-\u001f\u007f\s]+/g, ' ').trim();
  return text ? text.slice(0, MAX_FIELD_LENGTH) : '-';
}

/** A URL without its query string and fragment; keywords such as "inline" or "eval" pass through. */
function withoutQuery(value: unknown): string {
  if (typeof value !== 'string') return '-';
  try {
    const url = new URL(value);
    if (url.protocol === 'http:' || url.protocol === 'https:' || url.protocol === 'wss:' || url.protocol === 'ws:') {
      return clean(`${url.protocol}//${url.host}${url.pathname}`);
    }
    return clean(url.protocol.replace(/:$/, ''));
  } catch {
    return clean(value.split(/[?#]/)[0]);
  }
}

// Extension ids are the same for every install of a Chrome or Safari extension, so they name the extension;
// Firefox's moz-extension host is a random id per install, so only its path is kept.
const EXTENSION_SCHEMES_WITH_HOST = new Set(['chrome-extension:', 'safari-web-extension:']);

/** Like withoutQuery, but keeps which extension (and which of its files) a source is. */
function sourceOf(value: unknown): string {
  if (typeof value !== 'string') return '-';
  try {
    const url = new URL(value);
    if (EXTENSION_SCHEMES_WITH_HOST.has(url.protocol)) return clean(`${url.protocol}//${url.host}${url.pathname}`);
    if (url.protocol === 'moz-extension:') return clean(`moz-extension://-${url.pathname}`);
  } catch {
    // Not a URL: withoutQuery handles it.
  }
  return withoutQuery(value);
}

function pathOnly(value: unknown): string {
  if (typeof value !== 'string') return '-';
  try {
    return clean(new URL(value).pathname);
  } catch {
    return '-';
  }
}

function browserFamily(userAgent: string | null): string {
  if (!userAgent) return 'unknown';
  if (/Edg\//.test(userAgent)) return 'edge';
  if (/Firefox\//.test(userAgent)) return 'firefox';
  if (/Chrome\/|CriOS\//.test(userAgent)) return 'chrome';
  if (/Safari\//.test(userAgent)) return 'safari';
  return 'other';
}

// `source` is the file the browser names as the origin of the violation (a script, or the page itself for inline
// code and inline styles); `-` when the report has none, as Chrome sends for a font requested by a stylesheet file
// or by a browser extension's injected CSS.
type Violation = { blocked: string; directive: string; document: string; source: string };

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** Both formats: report-uri's {"csp-report": {...}} and the Reporting API's [{type, body: {...}}]. */
function violationsFrom(payload: unknown): Violation[] {
  if (isObject(payload) && isObject(payload['csp-report'])) {
    const report = payload['csp-report'];
    return [{
      blocked: withoutQuery(report['blocked-uri']),
      directive: clean(report['effective-directive'] ?? report['violated-directive']),
      document: pathOnly(report['document-uri']),
      source: sourceOf(report['source-file']),
    }];
  }
  if (Array.isArray(payload)) {
    return payload
      .filter((entry): entry is Record<string, unknown> => isObject(entry) && entry.type === 'csp-violation' && isObject(entry.body))
      .map((entry) => {
        const body = entry.body as Record<string, unknown>;
        return {
          blocked: withoutQuery(body.blockedURL),
          directive: clean(body.effectiveDirective),
          document: pathOnly(body.documentURL ?? entry.url),
          source: sourceOf(body.sourceFile),
        };
      });
  }
  return [];
}

export async function POST(request: NextRequest): Promise<Response> {
  // The instance quota first: once it is spent, requests stop here without adding a per-IP key to the shared
  // limiter, whose oldest keys are evicted at its size cap (that could otherwise evict, and so reset, this quota).
  if (
    isRateLimited('csp-report:instance', PER_INSTANCE) ||
    isRateLimited(`csp-report:${clientIpFrom(request)}`, PER_IP)
  ) {
    return new Response(null, { status: 429 });
  }

  const body = await readCappedBody(request);
  if (body === 'too-large') return new Response(null, { status: 413 });
  if (body === 'unreadable') return new Response(null, { status: 400 });

  let payload: unknown;
  try {
    payload = JSON.parse(body.text);
  } catch {
    return new Response(null, { status: 400 });
  }

  const violations = violationsFrom(payload);
  if (violations.length === 0) return noContent();

  const shown = violations
    .slice(0, MAX_LOGGED_PER_REQUEST)
    .map(({ directive, blocked, document, source }) => `${directive} blocked=${blocked} page=${document} src=${source}`);
  const more = violations.length > MAX_LOGGED_PER_REQUEST ? ` (+${violations.length - MAX_LOGGED_PER_REQUEST} more)` : '';
  console.warn(`[csp-report] ${browserFamily(request.headers.get('user-agent'))} ${shown.join(' | ')}${more}`);
  return noContent();
}
